"""Pull the admin-site tables (Supabase hylme-admin, read-only anon key) into NDJSON — warehouse phase 1.

    warehouse/.venv/Scripts/python warehouse/ingest/admin_pull.py <outDir>

Reads url + anonKey from private/hylme_admin.json (already on this machine). GET only; nothing is sent.
Writes <outDir>.tmp first and renames it at the end, so a failed pull leaves the previous pull untouched.
"""
import json
import pathlib
import shutil
import sys

import requests

ROOT = pathlib.Path(__file__).resolve().parents[2]
PAGE = 1000
# table -> column to order by (stable paging)
TABLES = {
    'conversations': 'day,conversation_id',
    'tag_daily': 'day,page_id,tag',
    'tag_groups': '',
    'order_chats': 'order_id,conversation_id',
    'pancake_orders': 'order_id',
    'customer_quotes': 'id',
    'uploads': 'id',
    'conv_tag_seen': 'conversation_id,tag',   # 3 Dec 2026: first day each chat got each tag (anon-readable)
}
# fingerprint: has anything changed since the last pull?
LATEST = {'uploads': 'uploaded_at', 'order_chats': 'updated_at', 'pancake_orders': 'confirmed_at'}


def load_cfg(root=ROOT):
    return json.loads((root / 'private' / 'hylme_admin.json').read_text(encoding='utf-8'))


def _headers(cfg, extra=None):
    h = {'apikey': cfg['anonKey'], 'Authorization': 'Bearer ' + cfg['anonKey'], 'Accept': 'application/json'}
    h.update(extra or {})
    return h


def _get(session, cfg, table, params, headers=None, timeout=60):
    r = session.get(f"{cfg['url'].rstrip('/')}/rest/v1/{table}", params=params, headers=_headers(cfg, headers), timeout=timeout)
    if r.status_code not in (200, 206):
        raise RuntimeError(f'admin_pull: {table} HTTP {r.status_code}')
    return r


def fetch_table(session, cfg, table, order):
    rows, start = [], 0
    while True:
        params = {'select': '*'}
        if order:
            params['order'] = order
        r = _get(session, cfg, table, params, {'Range-Unit': 'items', 'Range': f'{start}-{start + PAGE - 1}'})
        page = r.json()
        rows.extend(page)
        if len(page) < PAGE:
            return rows
        start += PAGE


def count(session, cfg, table):
    r = _get(session, cfg, table, {'select': '*'}, {'Prefer': 'count=exact', 'Range-Unit': 'items', 'Range': '0-0'}, timeout=30)
    cr = r.headers.get('content-range', '*/0')
    return int(cr.split('/')[-1]) if cr.split('/')[-1].isdigit() else 0


def fingerprint(cfg, session=requests):
    fp = {t: count(session, cfg, t) for t in TABLES}
    for t, col in LATEST.items():
        r = _get(session, cfg, t, {'select': col, 'order': f'{col}.desc.nullslast', 'limit': '1'}, timeout=30).json()
        fp[t + '.' + col] = (r[0] or {}).get(col) if r else None
    return fp


def pull(out_dir, cfg, session=requests):
    out_dir = pathlib.Path(out_dir)
    tmp = out_dir.with_name(out_dir.name + '.tmp')
    shutil.rmtree(tmp, ignore_errors=True)
    tmp.mkdir(parents=True)
    rows = {}
    try:
        for t, order in TABLES.items():
            data = fetch_table(session, cfg, t, order)
            with open(tmp / f'raw_admin_{t}.ndjson', 'w', encoding='utf-8', newline='\n') as f:
                for row in data:
                    f.write(json.dumps(row, ensure_ascii=False) + '\n')
            rows[t] = len(data)
        (tmp / 'manifest.json').write_text(json.dumps({'rows': rows}, ensure_ascii=False), encoding='utf-8')
    except Exception:
        shutil.rmtree(tmp, ignore_errors=True)
        raise
    old = out_dir.with_name(out_dir.name + '.old')
    shutil.rmtree(old, ignore_errors=True)
    if out_dir.exists():
        out_dir.rename(old)
    tmp.rename(out_dir)
    shutil.rmtree(old, ignore_errors=True)
    return rows


if __name__ == '__main__':
    out = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / 'private' / 'warehouse' / 'raw' / 'admin'
    print(json.dumps(pull(out, load_cfg()), ensure_ascii=False))
