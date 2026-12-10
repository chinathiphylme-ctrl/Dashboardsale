"""CRM V3 call / message log -> raw NDJSON for the warehouse (read-only, local).

Source: HYLME_CRM_V3/data/crm_activity.sqlite (current version of every entry the staff saved: calls + messages).
Output: <out_dir>/raw_crm_activity.ndjson — one row per entry, WITH the phone (raw stays under private/).
The phone -> customer_id mapping is done by dash_export.mjs with the dashboard's own phone rules, and the marts
keep only customer_id (no phone, no note text).
"""
import json
import os
import pathlib
import shutil
import sqlite3

HERE = pathlib.Path(__file__).resolve().parent
DEFAULT_DB = HERE.parents[2] / 'HYLME_CRM_V3' / 'data' / 'crm_activity.sqlite'   # Downloads/HYLME_CRM_V3 next to "data sec"
KEEP = ('round', 'lead', 'prod', 'tpl', 'amt', 'appt', 'apptT', 'snooze', 'stay', 'unwon', 'via')


def db_path():
    return pathlib.Path(os.environ.get('HYLME_CRM_ACTIVITY') or DEFAULT_DB)


def _connect(path):
    if not pathlib.Path(path).exists():
        raise FileNotFoundError(f'CRM activity database not found: {path}')
    return sqlite3.connect(f'file:{pathlib.Path(path).as_posix()}?mode=ro', uri=True, timeout=10)


def fingerprint(path=None):
    """Changes whenever an entry is added or edited -> run.py rebuilds."""
    con = _connect(path or db_path())
    try:
        n, last = con.execute('select count(*), max(updated_at) from activity_current').fetchone()
        return f'{n}:{last}'
    finally:
        con.close()


def rows(path=None):
    con = _connect(path or db_path())
    try:
        cur = con.execute('''select c.entry_id, v.kind, v.at, v.by_name, v.outcome, v.entry_json, c.updated_at
                             from activity_current c join activity_version v on v.version_id = c.version_id
                             order by v.at''')
        for entry_id, kind, at, by_name, outcome, entry_json, updated_at in cur:
            e = json.loads(entry_json)
            f = e.get('f') if isinstance(e.get('f'), dict) else {}
            yield {'entry_id': entry_id, 'kind': kind, 'at': at, 'staff': by_name, 'outcome': outcome,
                   'phone': str(e.get('ph') or ''), 'note': e.get('note'), 'f_json': json.dumps(f, ensure_ascii=False),
                   'updated_at': updated_at, **{k: (json.dumps(e[k], ensure_ascii=False) if isinstance(e.get(k), (dict, list)) else e.get(k)) for k in KEEP}}
    finally:
        con.close()


def pull(out_dir, path=None):
    """Write to <out_dir>.tmp then rename, so a failure leaves the previous pull in place. Returns {table: rows}."""
    out_dir = pathlib.Path(out_dir)
    tmp = out_dir.with_name(out_dir.name + '.tmp')
    shutil.rmtree(tmp, ignore_errors=True)
    tmp.mkdir(parents=True)
    n = 0
    with open(tmp / 'raw_crm_activity.ndjson', 'w', encoding='utf-8') as f:
        for r in rows(path):
            f.write(json.dumps(r, ensure_ascii=False) + '\n')
            n += 1
    (tmp / 'manifest.json').write_text(json.dumps({'rows': {'crm_activity': n}, 'fingerprint': fingerprint(path)}), encoding='utf-8')
    shutil.rmtree(out_dir, ignore_errors=True)
    tmp.rename(out_dir)
    return {'crm_activity': n}


if __name__ == '__main__':
    import sys
    print(pull(sys.argv[1] if len(sys.argv) > 1 else HERE.parents[1] / 'private' / 'warehouse' / 'raw' / 'crm'))
