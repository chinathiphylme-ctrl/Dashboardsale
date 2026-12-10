"""Fix list -> CSV for the dashboard's own "นำเข้าผลตรวจ (CSV)" on the ตีคืน/ยกเลิก page (owner uploads it himself).

    warehouse/.venv/Scripts/python analysis/2026-12-mycloud-recon/make_import_csv.py [dashboard_fix_list_*.xlsx]

Columns the page reads (index.html cxlParseReviewCsv): Order ID, Review decision (ยืนยันหักยอด / ยืนยันคงยอด),
Review reason, Replacement order. Writes private/analysis/return_review_import_<today>.csv (LOCAL ONLY) and prints
the effect per order month.
"""
import datetime as dt
import pathlib
import re
import sys

import duckdb
import pandas as pd

ROOT = pathlib.Path(__file__).resolve().parents[2]
OUT_DIR = ROOT / 'private' / 'analysis'
DB = ROOT / 'private' / 'warehouse' / 'hylme.duckdb'


def main(src=None):
    src = pathlib.Path(src) if src else max(OUT_DIR.glob('dashboard_fix_list_*.xlsx'), key=lambda p: p.stat().st_mtime)
    stamp = f'กระทบยอด MyCloud {dt.date.today():%d/%m/%Y}'
    rows = []
    for sheet, label, sign in [('หัก', 'ยืนยันหักยอด', -1), ('คืนยอด', 'ยืนยันคงยอด', 1)]:
        d = pd.read_excel(src, sheet_name=sheet)
        for _, r in d.iterrows():
            why = str(r['เหตุผล'])
            m = re.search(r'ส่งใหม่เป็นบิล (\S+) ที่ dashboard นับแล้ว', why)
            rows.append({'Order ID': r['เลขออเดอร์'], 'Review decision': label,
                         'Review reason': f"{stamp}: {why} | MC {r['MC']}",
                         'Replacement order': m.group(1) if m else '',
                         '_amount': sign * float(r['ยอดใน dashboard'] or 0)})
    out = pd.DataFrame(rows)
    assert out['Order ID'].is_unique, 'an order is in both lists'
    path = OUT_DIR / f'return_review_import_{dt.date.today():%Y-%m-%d}.csv'
    out.drop(columns='_amount').to_csv(path, index=False, encoding='utf-8-sig')

    con = duckdb.connect(str(DB), read_only=True)
    try:
        dates = con.execute("""select order_id, order_date from fct_orders
                               union all select order_id, order_date from raw.legacy_cancelled""").df()
    finally:
        con.close()
    dates = dates.drop_duplicates('order_id').rename(columns={'order_id': 'Order ID'})
    eff = out.merge(dates, on='Order ID', how='left')
    eff['เดือนออเดอร์'] = pd.to_datetime(eff['order_date']).dt.strftime('%Y-%m')
    eff['การทำ'] = eff['Review decision']
    tab = eff.pivot_table(index='เดือนออเดอร์', columns='การทำ', values='_amount', aggfunc=['count', 'sum'], fill_value=0)
    tab[('sum', 'ผลต่อยอด dashboard')] = eff.groupby('เดือนออเดอร์')['_amount'].sum()
    print(path)
    print(len(out), 'แถว')
    print(tab.round(0).to_string())
    return path


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    main(sys.argv[1] if len(sys.argv) > 1 else None)
