"""Admin-site follow-up tables (ระบบติดตาม 7 รอบ) -> raw NDJSON, read as the dw_writer role.

These tables are readable only by logged-in staff, so the anon key used by admin_pull.py cannot see them.
Supabase grants dw_writer SELECT on the columns below only (migration warehouse_read_followups):
never the customer name, notes, chat link or event note.
Config: private/supabase_dw.json (same file as publish_supabase.py). No config = empty tables (warning in run.py).
"""
import datetime as dt
import decimal
import json
import pathlib
import shutil
import uuid

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parents[1]
CFG = ROOT / 'private' / 'supabase_dw.json'
TABLES = {
    'fu_leads': 'id, product, owner_id, first_day, page_id, objection, status, version, created_at, created_by, updated_at, updated_by, conversation_id, source',
    'fu_events': 'id, lead_id, kind, round_no, result, due_day, order_id, at, by',
    'fu_orders': 'order_id, lead_id, linked_at, linked_by',
    'staff': 'id, name, role, active',
}


def _plain(v):
    if isinstance(v, (dt.datetime, dt.date)):
        return v.isoformat()
    if isinstance(v, (uuid.UUID, decimal.Decimal)):
        return str(v) if isinstance(v, uuid.UUID) else float(v)
    return v


def connect(cfg):
    import psycopg
    return psycopg.connect(host=cfg['host'], port=cfg.get('port', 5432), dbname=cfg.get('dbname', 'postgres'), user=cfg['user'],
                           password=cfg['password'], sslmode=cfg.get('sslmode', 'require'), connect_timeout=20,
                           application_name='hylme-warehouse-pull')


def configured(cfg_path=CFG):
    return pathlib.Path(cfg_path).exists()


def pull(out_dir, cfg_path=CFG, connect_fn=None):
    """Write raw_admin_<table>.ndjson to <out_dir>.tmp then rename. Returns {table: rows}."""
    cfg = json.loads(pathlib.Path(cfg_path).read_text(encoding='utf-8'))
    out_dir = pathlib.Path(out_dir)
    tmp = out_dir.with_name(out_dir.name + '.tmp')
    shutil.rmtree(tmp, ignore_errors=True)
    tmp.mkdir(parents=True)
    rows = {}
    with (connect_fn or connect)(cfg) as pg, pg.cursor() as cur:
        for t, cols in TABLES.items():
            cur.execute(f'select {cols} from public.{t}')
            names = [d[0] for d in cur.description]
            n = 0
            with open(tmp / f'raw_admin_{t}.ndjson', 'w', encoding='utf-8', newline='\n') as f:
                for r in cur:
                    f.write(json.dumps({k: _plain(v) for k, v in zip(names, r)}, ensure_ascii=False) + '\n')
                    n += 1
            rows[t] = n
    (tmp / 'manifest.json').write_text(json.dumps({'rows': rows}), encoding='utf-8')
    shutil.rmtree(out_dir, ignore_errors=True)
    tmp.rename(out_dir)
    return rows
