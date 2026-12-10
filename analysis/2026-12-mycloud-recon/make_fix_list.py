"""รายการที่ต้องแก้ใน dashboard: หัก (dashboard ยังนับ) / คืนยอด (dashboard หักไปแล้ว) — one row per order.

    warehouse/.venv/Scripts/python analysis/2026-12-mycloud-recon/make_fix_list.py [mycloud_recon_*.xlsx]

Reads sheet ตรวจยกเลิก of the newest recon file (build_recon_file.py) and writes
private/analysis/dashboard_fix_list_<today>.xlsx (LOCAL ONLY): สรุป, หัก, คืนยอด, with an empty "ทำแล้ว" column to tick.
"""
import datetime as dt
import pathlib
import re
import sys

import pandas as pd

ROOT = pathlib.Path(__file__).resolve().parents[2]
OUT_DIR = ROOT / 'private' / 'analysis'
COLS = ['เดือนตีคืน', 'เลขออเดอร์', 'MC', 'วันส่ง', 'วิธีจ่าย', 'ยอดใน dashboard', 'หมายเหตุการติดตาม',
        'ส่งใหม่ (เช็กจากที่อยู่)', 'MC ใหม่', 'เลขออเดอร์ใหม่', 'สถานะ MC ใหม่', 'เหตุผล', 'dashboard ตอนนี้',
        'เหตุผลที่ dashboard หัก']


def group(reason):
    s = str(reason).split(' · ')[0]
    return re.sub(r'\s*\((MC ใหม่|ไม่รับสาย|ยังติดตาม).*$', '', s).strip()


def main(src=None):
    src = pathlib.Path(src) if src else max(OUT_DIR.glob('mycloud_recon_*.xlsx'), key=lambda p: p.stat().st_mtime)
    x = pd.read_excel(src, sheet_name='ตรวจยกเลิก')
    lists = {}
    for name, key in [('หัก', '⚠ dashboard นับเกิน — ควรหัก'), ('คืนยอด', '⚠ dashboard หักเกิน — ควรคืนยอด')]:
        d = x[x['ผลเทียบ'] == key][COLS].copy()
        d = d.groupby('เลขออเดอร์', as_index=False).agg(               # 2 parcels of one order = one fix
            {c: (lambda s: ', '.join(dict.fromkeys(s.dropna().astype(str)))) if c == 'MC' else 'first'
             for c in COLS if c != 'เลขออเดอร์'})[COLS]
        d.insert(0, 'กลุ่มเหตุผล', d['เหตุผล'].map(group))
        d['วันส่ง'] = pd.to_datetime(d['วันส่ง']).dt.date
        d = d.sort_values(['กลุ่มเหตุผล', 'เดือนตีคืน', 'เลขออเดอร์'])
        d.insert(0, 'ทำแล้ว', '')
        lists[name] = d
    summ = (pd.concat([d.assign(รายการ=n) for n, d in lists.items()])
            .groupby(['รายการ', 'กลุ่มเหตุผล']).agg(ใบ=('เลขออเดอร์', 'size'), ยอด=('ยอดใน dashboard', 'sum'))
            .round(0).reset_index())
    out = OUT_DIR / f'dashboard_fix_list_{dt.date.today():%Y-%m-%d}.xlsx'
    with pd.ExcelWriter(out, engine='openpyxl') as xw:
        for name, df in [('สรุป', summ), *lists.items()]:
            df.to_excel(xw, sheet_name=name, index=False)
            ws = xw.sheets[name]
            ws.freeze_panes = 'A2'
            ws.auto_filter.ref = ws.dimensions
            for col in ws.columns:
                w = max(len(str(v.value or '')) for v in list(col)[:300])
                ws.column_dimensions[col[0].column_letter].width = min(max(9, w + 2), 45)
    print(out)
    print(summ.to_string(index=False))
    for n, d in lists.items():
        print(f'===== {n} {len(d)} ใบ ฿{d["ยอดใน dashboard"].sum():,.0f}')
        for g, gg in d.groupby('กลุ่มเหตุผล', sort=False):
            print(f'## {g} — {len(gg)} ใบ ฿{gg["ยอดใน dashboard"].sum():,.0f}')
            for m, mm in gg.groupby('เดือนตีคืน'):
                print('  ', m, len(mm), ', '.join(f'{o} ({a:,.0f})' for o, a in zip(mm['เลขออเดอร์'], mm['ยอดใน dashboard'])))
    return out


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    main(sys.argv[1] if len(sys.argv) > 1 else None)
