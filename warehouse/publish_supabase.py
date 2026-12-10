"""Copy the warehouse marts (NO customer PII) to Supabase schema `warehouse` for Looker Studio.

    warehouse/.venv/Scripts/python warehouse/publish_supabase.py          # run.py calls this after every successful build

Config (local, not in git): private/supabase_dw.json
    {"host": "aws-...pooler.supabase.com", "port": 5432, "dbname": "postgres",
     "user": "dw_writer.<project-ref>", "password": "<set by the owner>"}
No config file = nothing to do (exit 0).

Safety: only the tables/columns in PUBLISH go up; a column named like name/phone/address/note stops the publish;
every text column is scanned for Thai phone numbers first (any hit = nothing is sent).
Each table is loaded into <t>__new and swapped in one transaction, so Looker never sees a half-loaded table.
"""
import datetime as dt
import json
import pathlib
import re
import sys

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parent
CFG = ROOT / 'private' / 'supabase_dw.json'
LIVE = ROOT / 'private' / 'warehouse' / 'hylme.duckdb'
SCHEMA = 'warehouse'
READER = 'looker_ro'

# table -> columns (None = all columns of the mart). customer_pii, stg_* and raw.* are never listed.
PUBLISH = {
    'fct_orders': None,
    'fct_order_items': None,
    'dim_customers': None,
    'dim_products': None,
    'fct_cancellations': None,
    'fct_returns': ['return_row', 'mc_no', 'return_date', 'order_date', 'customer_id', 'status', 'reason', 'amount', 'page', 'product', 'qty'],
    'fct_conversations': None,
    'fct_tag_daily': None,
    'fct_crm_calls': None,
    'fct_crm_answers': None,
    'fct_crm_messages': None,
    'fct_ads_daily': None,
    'fct_product_ads_daily': None,
    'rpt_daily_kpis': None,
    'build_info': ['round', 'built_at', 'orders', 'sales_incl_vat'],
}
FORBIDDEN_COL = re.compile(r'(^|_)(name|phone|address|note|tel|email)$', re.I)
ALLOWED_NAME_COLS = {'product_name'}          # product names are not personal data
PHONE_RX = r'(^|[^0-9])0[689][0-9]{8}([^0-9]|$)'
PG_TYPE = {'VARCHAR': 'text', 'INTEGER': 'integer', 'BIGINT': 'bigint', 'HUGEINT': 'numeric', 'DOUBLE': 'double precision',
           'FLOAT': 'real', 'BOOLEAN': 'boolean', 'DATE': 'date', 'TIMESTAMP': 'timestamp',
           'TIMESTAMP WITH TIME ZONE': 'timestamptz', 'VARCHAR[]': 'text'}


def plan(con):
    """[(table, [(col, duck_type, pg_type, select_expr)])] — raises on a forbidden column or unknown type."""
    out = []
    for t, wanted in PUBLISH.items():
        cols = con.execute(f'describe main."{t}"').fetchall()
        have = {c[0]: c[1] for c in cols}
        names = wanted or [c[0] for c in cols]
        spec = []
        for n in names:
            if n not in have:
                raise ValueError(f'{t}.{n} does not exist')
            ty = have[n].upper()
            if FORBIDDEN_COL.search(n) and n not in ALLOWED_NAME_COLS and 'CHAR' in ty:   # text only: has_phone (boolean) is fine
                raise ValueError(f'{t}.{n}: column name looks like personal data - not published')
            if ty not in PG_TYPE:
                raise ValueError(f'{t}.{n}: no Postgres type for {ty}')
            expr = f"array_to_string(\"{n}\", ', ')" if ty.endswith('[]') else f'"{n}"'
            spec.append((n, ty, PG_TYPE[ty], expr))
        out.append((t, spec))
    return out


def phone_hits(con, plan_):
    """[(table, column, rows)] with a Thai phone number in a text column (should always be empty)."""
    hits = []
    for t, spec in plan_:
        for n, ty, pg, expr in spec:
            if pg == 'text' and not n.endswith('_id'):
                k = con.execute(f"select count(*) from main.\"{t}\" where regexp_matches(cast({expr} as varchar), '{PHONE_RX}')").fetchone()[0]
                if k:
                    hits.append((t, n, k))
    return hits


SESSION_TIMEOUT = "set statement_timeout = '10min'"


def load_table(pg, con, t, spec, cols, names):
    """Load one mart into <t>__new and swap it in. Returns rows loaded; the caller commits."""
    with pg.cursor() as cur:
        cur.execute(f'drop table if exists {SCHEMA}."{t}__new"')
        cur.execute(f'create table {SCHEMA}."{t}__new" ({cols})')
        res = con.execute(f'select {", ".join(e for *_, e in spec)} from main."{t}"')
        n = 0
        with cur.copy(f'copy {SCHEMA}."{t}__new" ({names}) from stdin') as cp:
            while True:
                batch = res.fetchmany(5000)
                if not batch:
                    break
                for row in batch:
                    cp.write_row(row)
                n += len(batch)
        cur.execute(f'drop table if exists {SCHEMA}."{t}"')
        cur.execute(f'alter table {SCHEMA}."{t}__new" rename to "{t}"')
        cur.execute(f'grant select on {SCHEMA}."{t}" to {READER}')
    return n


def publish(db_path=LIVE, cfg_path=CFG, connect=None):
    """Returns {table: rows} published, or None when there is no config."""
    if not pathlib.Path(cfg_path).exists():
        return None
    import duckdb
    cfg = json.loads(pathlib.Path(cfg_path).read_text(encoding='utf-8'))
    if cfg.get('publish') is not True:      # the same file also lets admin_db_pull read the follow-up tables;
        return None                         # uploading for Looker stays off until "publish": true (owner paused Looker 3 Dec)
    con = duckdb.connect(str(db_path), read_only=True)
    try:
        p = plan(con)
        bad = phone_hits(con, p)
        if bad:
            raise RuntimeError(f'phone numbers found, nothing published: {bad}')
        rnd = con.execute('select round from main.build_info').fetchone()[0]
        if connect is None:
            import psycopg
            connect = lambda: psycopg.connect(host=cfg['host'], port=cfg.get('port', 5432), dbname=cfg.get('dbname', 'postgres'),
                                              user=cfg['user'], password=cfg['password'], sslmode=cfg.get('sslmode', 'require'),
                                              connect_timeout=20, application_name='hylme-warehouse-publish')
        done, failed = {}, {}
        with connect() as pg:
            with pg.cursor() as cur:            # dw_writer's own limit is 120 s; a slow upload (10 Dec: 9k rows > 120 s) must not kill it
                cur.execute(SESSION_TIMEOUT)
            pg.commit()                         # a SET inside a transaction that later rolls back would be undone
            for t, spec in p:
                cols = ', '.join(f'"{n}" {pgt}' for n, _, pgt, _ in spec)
                names = ', '.join(f'"{n}"' for n, *_ in spec)
                try:
                    n = load_table(pg, con, t, spec, cols, names)
                except Exception as e:          # this table keeps its previous copy; the rest still go up
                    pg.rollback()
                    failed[t] = str(e).splitlines()[0][:120]
                    with pg.cursor() as cur:
                        cur.execute(SESSION_TIMEOUT)
                    pg.commit()
                    continue
                pg.commit()                                  # one table at a time: each swap is atomic
                done[t] = n
            with pg.cursor() as cur:
                cur.execute(f'''create table if not exists {SCHEMA}._published (
                                  table_name text primary key, rows bigint, round integer, published_at timestamptz)''')
                for t, n in done.items():
                    cur.execute(f'''insert into {SCHEMA}._published values (%s, %s, %s, now())
                                    on conflict (table_name) do update set rows = excluded.rows, round = excluded.round,
                                    published_at = excluded.published_at''', (t, n, rnd))
                cur.execute(f'grant select on {SCHEMA}._published to {READER}')
            pg.commit()
        if failed:
            raise RuntimeError(f'published {len(done)}/{len(p)} tables; not updated: ' + '; '.join(f'{t}: {m}' for t, m in failed.items()))
        return done
    finally:
        con.close()


if __name__ == '__main__':
    t0 = dt.datetime.now()
    r = publish()
    print(json.dumps({'published': r, 'seconds': round((dt.datetime.now() - t0).total_seconds(), 1)} if r is not None
                     else {'published': None, 'msg': f'no {CFG.name} - nothing to do'}, ensure_ascii=False))
