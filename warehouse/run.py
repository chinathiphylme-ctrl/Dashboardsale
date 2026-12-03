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
        if not force and LIVE.exists() and state.get('round') == rnd and fp is not None and state.get('admin_fp') == fp:
            log({'status': 'skip', 'round': rnd, 'msg': 'ไม่มีอะไรใหม่ (round and admin site unchanged)'})
            return 0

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

        raw_rows = load_raw(NEXT, [out, admin_dir])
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
        STATE.write_text(json.dumps({'round': rnd, 'admin_fp': fp, 'built_at': info['built_at']}, ensure_ascii=False), encoding='utf-8')
        prune_rounds(out)
        log({'status': 'ok', 'round': rnd, 'orders': info['orders'], 'sales_incl_vat': info['sales_incl_vat'], 'dbt': summary,
             'seconds': round(time.time() - t0, 1), 'warnings': warnings})
        return 0
    except Exception as e:
        log({'status': 'fail', 'error': str(e)[-500:], 'warnings': warnings})
        return 1
    finally:
        release_lock()


if __name__ == '__main__':
    sys.exit(main())
