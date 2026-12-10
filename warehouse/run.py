"""Build the Hylme warehouse (phase 1): private/warehouse/hylme.duckdb

    warehouse/.venv/Scripts/python warehouse/run.py            # skips when the round and the admin site have not changed
    warehouse/.venv/Scripts/python warehouse/run.py --force    # rebuild anyway

Steps: dashboard export (Node) -> admin-site pull -> load raw.* into hylme.next.duckdb -> dbt build (models + tests)
-> build_info -> swap into hylme.duckdb. Any failure keeps the previous hylme.duckdb. One JSON line per run goes to
private/warehouse/logs/run-YYYY-MM.log. Exit 0 = built or nothing to do, 1 = failed (old file kept).
"""
import datetime as dt
import json
import os
import pathlib
import shutil
import subprocess
import sys
import time

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parent
DW = ROOT / 'private' / 'warehouse'
RAW = DW / 'raw'
LIVE = DW / 'hylme.duckdb'
NEXT = DW / 'next' / 'hylme.duckdb'   # same file name as LIVE: DuckDB names the catalog after the file and dbt views refer to it
STATE = DW / 'state.json'
LOCK = DW / 'run.lock'
LOGS = DW / 'logs'
HISTORY = DW / 'history'               # one snapshot of the orders per ISO week, kept forever (owner 3 Dec 2026)
LOCK_STALE_S = 15 * 60
KEEP_ROUNDS = 3
sys.path.insert(0, str(HERE / 'ingest'))


def now():
    return dt.datetime.now().astimezone().isoformat(timespec='seconds')


def log(entry):
    LOGS.mkdir(parents=True, exist_ok=True)
    entry = {'at': now(), **entry}
    with open(LOGS / f"run-{dt.date.today():%Y-%m}.log", 'a', encoding='utf-8') as f:
        f.write(json.dumps(entry, ensure_ascii=False) + '\n')
    print(json.dumps(entry, ensure_ascii=False))
    return entry


# ---------------------------------------------------------------- lock
def take_lock():
    DW.mkdir(parents=True, exist_ok=True)
    for _ in range(2):
        try:
            fd = os.open(LOCK, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
            os.write(fd, str(os.getpid()).encode())
            os.close(fd)
            return True
        except FileExistsError:
            if time.time() - LOCK.stat().st_mtime > LOCK_STALE_S:
                LOCK.unlink(missing_ok=True)
                continue
            return False
    return False


def release_lock():
    LOCK.unlink(missing_ok=True)


# ---------------------------------------------------------------- steps (patched in tests)
def current_round():
    with open(ROOT / 'private' / 'round_cache.json', encoding='utf-8') as f:
        return int(json.load(f)['id'])


def admin_fingerprint():
    import admin_pull
    return admin_pull.fingerprint(admin_pull.load_cfg(ROOT))


def crm_fingerprint():
    import crm_pull
    return crm_pull.fingerprint()


def pull_crm(out_dir):
    import crm_pull
    return crm_pull.pull(out_dir)


def mycloud_fingerprint():
    import mycloud_pull
    return mycloud_pull.fingerprint()


def pull_mycloud(out_dir):
    """MyCloud exports + the ตีคืน MC workbook from the folders in private/warehouse/mycloud_dirs.txt (no customer data)."""
    import mycloud_pull
    return mycloud_pull.pull(out_dir)


def pull_admin_db(out_dir):
    """Follow-up tables via the dw_writer login. None = not configured yet (private/supabase_dw.json missing)."""
    import admin_db_pull
    if not admin_db_pull.configured():
        return None
    return admin_db_pull.pull(out_dir)


# typed empty tables when a source has not been pulled yet, so the dbt models still build
EMPTY_RAW = {
    'admin_fu_leads': 'id varchar, product varchar, owner_id varchar, first_day date, page_id varchar, objection varchar, status varchar, '
                      'version integer, created_at timestamptz, created_by varchar, updated_at timestamptz, updated_by varchar, '
                      'conversation_id varchar, source varchar',
    'admin_fu_events': 'id varchar, lead_id varchar, kind varchar, round_no integer, result varchar, due_day date, order_id varchar, '
                       '"at" timestamptz, "by" varchar',
    'admin_fu_orders': 'order_id varchar, lead_id varchar, linked_at timestamptz, linked_by varchar',
    'admin_staff': 'id varchar, name varchar, role varchar, active boolean',
    'admin_conv_tag_seen': 'conversation_id varchar, tag varchar, first_day date, baseline boolean',
    'mycloud_orders': 'mc_no varchar, shop_order_no varchar, channel_order_no varchar, sale_channel varchar, order_status varchar, '
                      'mkp_status varchar, shipment_status varchar, payment_status varchar, qty double, amount double, '
                      'delivery_mode varchar, created_at varchar, paid_at varchar, fulfilled_at varchar, shipping_at varchar, '
                      'shipped_at varchar, delivered_at varchar, tag_source varchar, is_cod boolean, carrier varchar, '
                      'source_file varchar, file_stamp varchar, is_preorder boolean, preorder_item varchar',
    'mc_return_log': 'sheet varchar, sheet_month varchar, "row" integer, seq varchar, record_date varchar, mc varchar, '
                     'channel_page varchar, product varchar, promotion varchar, qty varchar, amount_sheet double, payment varchar, '
                     'seller varchar, note varchar, followup_state varchar, followup_note varchar, approver_note varchar, '
                     'reshipped_flag varchar, new_order_keyed_flag varchar, classification varchar, classification_reason varchar, '
                     'source_file varchar',
}


def export_dash(out_dir):
    shutil.rmtree(out_dir, ignore_errors=True)
    p = subprocess.run(['node', str(HERE / 'ingest' / 'dash_export.mjs'), str(ROOT), str(out_dir)],
                       capture_output=True, text=True, encoding='utf-8', errors='replace', timeout=300)
    if p.returncode != 0 or not (out_dir / 'manifest.json').exists():
        raise RuntimeError(f'dash_export exit {p.returncode}: {(p.stderr or p.stdout).strip()[-400:]}')
    return json.loads((out_dir / 'manifest.json').read_text(encoding='utf-8'))


def pull_admin(out_dir):
    import admin_pull
    return admin_pull.pull(out_dir, admin_pull.load_cfg(ROOT))


def load_raw(db_path, dirs):
    """Every *.ndjson in dirs -> table raw.<name without raw_ prefix>; manifest -> raw.dash_manifest."""
    import duckdb
    pathlib.Path(db_path).parent.mkdir(parents=True, exist_ok=True)
    pathlib.Path(db_path).unlink(missing_ok=True)
    pathlib.Path(str(db_path) + '.wal').unlink(missing_ok=True)
    con = duckdb.connect(str(db_path))
    try:
        con.execute('create schema raw')
        rows = {}
        for d in dirs:
            for f in sorted(pathlib.Path(d).glob('*.ndjson')):
                name = f.stem[4:] if f.stem.startswith('raw_') else f.stem
                if f.stat().st_size == 0:
                    con.execute(f'create table raw."{name}" (_empty boolean)')
                else:
                    src = str(f).replace('\\', '/').replace("'", "''")
                    con.execute(f"""create table raw."{name}" as select * from read_json_auto('{src}',
                                    format='newline_delimited', union_by_name=true, sample_size=-1, maximum_object_size=67108864)""")
                rows[name] = con.execute(f'select count(*) from raw."{name}"').fetchone()[0]
        for name, ddl in EMPTY_RAW.items():
            have = [c[0] for c in con.execute(f"select column_name from information_schema.columns where table_schema='raw' and table_name='{name}'").fetchall()]
            if not have or have == ['_empty']:
                con.execute(f'drop table if exists raw."{name}"')
                con.execute(f'create table raw."{name}" ({ddl})')
                rows[name] = 0
        snaps = sorted(HISTORY.glob('orders_*.parquet'))
        if snaps:
            glob = str(HISTORY / 'orders_*.parquet').replace('\\', '/').replace("'", "''")
            con.execute(f"create table raw.history_orders as select * from read_parquet('{glob}', union_by_name=true)")
        else:
            con.execute('''create table raw.history_orders (snapshot_week varchar, snapshot_date date, state varchar, order_id varchar,
                           order_date date, sales_incl_vat double, channel varchar, team varchar, customer_id varchar)''')
        rows['history_orders'] = con.execute('select count(*) from raw.history_orders').fetchone()[0]
        m = json.loads((pathlib.Path(dirs[0]) / 'manifest.json').read_text(encoding='utf-8'))
        con.execute('create table raw.dash_manifest as select ?::integer as round, ?::bigint as all_orders, ?::double as all_sales, ?::varchar as exported_at',
                    [m['round'], m['all_totals']['orders'], m['all_totals']['sales'], m['exported_at']])
        return rows
    finally:
        con.close()


def previous_orders():
    if not LIVE.exists():
        return 0
    import duckdb
    try:
        con = duckdb.connect(str(LIVE), read_only=True)
        try:
            return int(con.execute('select orders from main.build_info').fetchone()[0])
        finally:
            con.close()
    except Exception:
        return 0


def dbt_build(db_path, prev_orders):
    exe = pathlib.Path(sys.executable).with_name('dbt.exe' if os.name == 'nt' else 'dbt')
    env = {**os.environ, 'HYLME_DW_PATH': str(db_path), 'DBT_SEND_ANONYMOUS_USAGE_STATS': 'false',
           'DBT_TARGET_PATH': str(DW / 'dbt_target'), 'DBT_LOG_PATH': str(LOGS / 'dbt'), 'PYTHONIOENCODING': 'utf-8'}
    p = subprocess.run([str(exe), 'build', '--project-dir', str(HERE / 'dbt'), '--profiles-dir', str(HERE / 'dbt'),
                        '--vars', json.dumps({'prev_orders': prev_orders}), '--no-use-colors'],
                       capture_output=True, text=True, encoding='utf-8', errors='replace', env=env, timeout=900)
    LOGS.mkdir(parents=True, exist_ok=True)
    (LOGS / 'dbt_last.txt').write_text(p.stdout + '\n' + p.stderr, encoding='utf-8')
    lines = p.stdout.splitlines()
    done = [l.split('Done. ')[-1] for l in lines if 'Done. PASS=' in l]
    errs = [l.strip() for l in lines if ' FAIL ' in l or ' ERROR ' in l or 'Error' in l][:6]
    return p.returncode, ' | '.join(done + errs)[:800] or (p.stderr or p.stdout).strip()[-300:]


def write_build_info(db_path, info):
    import duckdb
    con = duckdb.connect(str(db_path))
    try:
        t = con.execute('select count(*), coalesce(sum(sales_incl_vat), 0) from main.fct_orders').fetchone()
        info = {**info, 'orders': int(t[0]), 'sales_incl_vat': round(float(t[1]), 2)}
        con.execute('''create or replace table main.build_info as select ?::integer as round, ?::varchar as built_at,
                       ?::bigint as orders, ?::double as sales_incl_vat, ?::varchar as raw_rows_json, ?::varchar as admin_json,
                       ?::varchar as dbt_summary, ?::varchar as warnings_json''',
                    [info['round'], info['built_at'], info['orders'], info['sales_incl_vat'], json.dumps(info.get('raw_rows', {})),
                     json.dumps(info.get('admin', {}), ensure_ascii=False), info.get('dbt', ''), json.dumps(info.get('warnings', []), ensure_ascii=False)])
        con.execute('checkpoint')
        return info
    finally:
        con.close()


def snapshot_week(live_path, today=None):
    """First good build of each ISO week saves counted + cancelled orders to history/orders_<YYYY>-W<ww>.parquet.
    Returns the file written, or None when this week already has one."""
    import duckdb
    today = today or dt.date.today()
    y, w, _ = today.isocalendar()
    f = HISTORY / f'orders_{y}-W{w:02d}.parquet'
    if f.exists():
        return None
    HISTORY.mkdir(parents=True, exist_ok=True)
    tmp = f.with_suffix('.tmp')
    con = duckdb.connect(str(live_path), read_only=True)
    try:
        con.execute(f'''copy (
            select '{y}-W{w:02d}' as snapshot_week, date '{today}' as snapshot_date, 'counted' as state, order_id, order_date,
                   sales_incl_vat, channel, team, customer_id from main.fct_orders
            union all
            select '{y}-W{w:02d}', date '{today}', 'cancelled', order_id, order_date, sales_incl_vat, null, team, customer_id
            from main.fct_cancellations
        ) to '{str(tmp).replace(chr(92), "/")}' (format parquet)''')
    finally:
        con.close()
    os.replace(tmp, f)
    return f


def publish_supabase():
    """Marts (no PII) -> Supabase schema warehouse for Looker Studio. None = no private/supabase_dw.json yet."""
    import publish_supabase as ps
    return ps.publish()


def swap(next_path, live_path):
    """Replace the live file. False when a reader (Jupyter, DuckDB CLI) holds it open on Windows."""
    try:
        os.replace(next_path, live_path)
        return True
    except PermissionError:
        return False


def prune_rounds(keep_dir):
    dirs = sorted((d for d in RAW.glob('round-*') if d.is_dir()), key=lambda d: d.stat().st_mtime, reverse=True)
    for d in dirs[KEEP_ROUNDS:]:
        if d != keep_dir:
            shutil.rmtree(d, ignore_errors=True)


def try_publish(warnings):
    """Upload the marts. Returns (published dict or None, ok) - ok False means try again on the next run."""
    try:
        return publish_supabase(), True
    except Exception as e:              # Looker shows the previous copy; the local build is still good
        warnings.append(f'publish to Supabase failed: {str(e)[-300:]}')
        return None, False


def mark_publish(ok):
    st = load_state()
    st['publish_ok'] = ok
    STATE.write_text(json.dumps(st, ensure_ascii=False), encoding='utf-8')


def load_state():
    try:
        return json.loads(STATE.read_text(encoding='utf-8'))
    except Exception:
        return {}


# ---------------------------------------------------------------- main
def main(argv=None):
    argv = sys.argv[1:] if argv is None else argv
    force = '--force' in argv
    if not take_lock():
        log({'status': 'busy', 'msg': 'another build is running'})
        return 0
    t0 = time.time()
    warnings = []
    try:
        state = load_state()
        rnd = current_round()
        try:
            fp = admin_fingerprint()
        except Exception as e:
            fp = None
            warnings.append(f'admin site not reachable: {e}')
        try:
            cfp = crm_fingerprint()
        except Exception as e:
            cfp = None
            warnings.append(f'CRM activity not readable: {e}')
        try:
            mfp = mycloud_fingerprint()
        except Exception as e:
            mfp = None
            warnings.append(f'MyCloud files not readable: {e}')
        if (not force and LIVE.exists() and state.get('round') == rnd and fp is not None and state.get('admin_fp') == fp
                and state.get('crm_fp') == cfp and state.get('mycloud_fp') == mfp):
            retry = {}
            if state.get('publish_ok') is False and '--no-publish' not in argv:     # last upload did not finish: send again
                published, ok = try_publish(warnings)
                mark_publish(ok)
                retry = {'published': sum(published.values()) if published else published, 'warnings': warnings}
            log({'status': 'skip', 'round': rnd, 'msg': 'ไม่มีอะไรใหม่ (round, admin site, CRM log and MyCloud files unchanged)', **retry})
            return 0

        crm_dir = RAW / 'crm'                    # before the dashboard export: it maps CRM phones to customer_id
        if cfp is not None and (cfp != state.get('crm_fp') or not crm_dir.exists()):
            try:
                pull_crm(crm_dir)
            except Exception as e:
                warnings.append(f'CRM pull failed, using the previous pull: {e}')
        if not (crm_dir / 'manifest.json').exists():
            raise RuntimeError('no CRM activity pull yet')

        out = RAW / f'round-{rnd}'
        manifest = export_dash(out)
        warnings += [f'page: {w}' for w in manifest.get('warnings', [])[:20]]

        admin_dir = RAW / 'admin'
        admin_info = {'fingerprint': fp}
        if fp is None or fp != state.get('admin_fp') or not admin_dir.exists():
            try:
                admin_info['rows'] = pull_admin(admin_dir)
            except Exception as e:
                warnings.append(f'admin pull failed, using the previous pull: {e}')
                admin_info['stale'] = True
        if not (admin_dir / 'manifest.json').exists():
            raise RuntimeError('no admin-site data yet (first pull failed)')

        admin_db_dir = RAW / 'admin_db'           # follow-up tables (needs the dw_writer login)
        try:
            if pull_admin_db(admin_db_dir) is None:
                warnings.append('follow-up tables not pulled: private/supabase_dw.json missing (dw_writer login)')
        except Exception as e:
            warnings.append(f'follow-up pull failed, using the previous pull: {str(e)[-200:]}')
        mycloud_dir = RAW / 'mycloud'             # MyCloud parcels + ตีคืน MC (optional: models build on empty tables)
        if mfp is not None and (mfp != state.get('mycloud_fp') or not (mycloud_dir / 'manifest.json').exists()):
            try:
                pull_mycloud(mycloud_dir)
            except Exception as e:
                warnings.append(f'MyCloud pull failed, using the previous pull: {str(e)[-200:]}')
        dirs = [out, admin_dir, crm_dir] + ([admin_db_dir] if (admin_db_dir / 'manifest.json').exists() else []) \
            + ([mycloud_dir] if (mycloud_dir / 'manifest.json').exists() else [])
        raw_rows = load_raw(NEXT, dirs)
        prev = previous_orders()
        rc, summary = dbt_build(NEXT, prev)
        if rc != 0:
            log({'status': 'fail', 'round': rnd, 'step': 'dbt', 'dbt': summary, 'prev_orders': prev,
                 'msg': 'tests failed - kept the previous hylme.duckdb; see private/warehouse/logs/dbt_last.txt', 'warnings': warnings})
            return 1
        info = write_build_info(NEXT, {'round': rnd, 'built_at': now(), 'raw_rows': raw_rows, 'admin': admin_info,
                                        'dbt': summary, 'warnings': warnings})
        if not swap(NEXT, LIVE):
            log({'status': 'fail', 'round': rnd, 'step': 'swap', 'msg': 'hylme.duckdb is open in another program - close it; the new build is in private/warehouse/next/hylme.duckdb'})
            return 1
        STATE.write_text(json.dumps({'round': rnd, 'admin_fp': fp, 'crm_fp': cfp, 'mycloud_fp': mfp, 'built_at': info['built_at']},
                                    ensure_ascii=False), encoding='utf-8')
        prune_rounds(out)
        snap = None
        try:
            snap = snapshot_week(LIVE)
        except Exception as e:
            warnings.append(f'weekly snapshot failed: {e}')
        published = None
        if '--no-publish' not in argv:
            published, ok = try_publish(warnings)
            mark_publish(ok)
        log({'status': 'ok', 'round': rnd, 'orders': info['orders'], 'sales_incl_vat': info['sales_incl_vat'], 'dbt': summary,
             'published': sum(published.values()) if published else published,
             **({'snapshot': snap.name} if snap else {}),
             'seconds': round(time.time() - t0, 1), 'warnings': warnings})
        return 0
    except Exception as e:
        log({'status': 'fail', 'error': str(e)[-500:], 'warnings': warnings})
        return 1
    finally:
        release_lock()


if __name__ == '__main__':
    sys.exit(main())
