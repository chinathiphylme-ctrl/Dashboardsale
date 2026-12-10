"""ไฟล์ตรวจกระทบยอด MyCloud x ตีคืน x dashboard (owner 8 Dec 2026)

    warehouse/.venv/Scripts/python analysis/2026-12-mycloud-recon/build_recon_file.py [YYYY-MM]

Reads the local warehouse (private/warehouse/hylme.duckdb, read-only) and writes
private/analysis/mycloud_recon_<month>_<today>.xlsx  (LOCAL ONLY — order numbers + masked notes, no name/phone/address).

Sheets
  สรุป              — the numbers
  ตรวจยกเลิก         — every parcel in the ตีคืน MC workbook: should the sale be cut? vs what the dashboard does now
  dashboard_vs_MC   — every dashboard order of the month (counted or cut) next to its MyCloud parcel(s)
  MC_ไม่อยู่ใน_dash  — MyCloud parcels of the month that match no dashboard order
  preorder_ค้าง      — pre-order parcels not shipped yet (COD = money not collected)

Rules used (owner):
  * ส่งถึง = shipped and not in the return log (MyCloud Shipped is not reliable)
  * ตีคืน -> cut the sale when: customer cancelled; re-keyed as a new order (sale moves to the new bill);
    COD and not re-sent yet = money did not come in (the dashboard's own decisions: "ตีคืน ไม่ได้ส่งใหม่",
    "ตีคืนแล้ว ลูกค้าไม่ได้ของ (COD เงินไม่เข้า)", "ออเดอร์ตีคืนที่ไม่รับสายให้ยกเลิก") — restore if it is re-sent later
  * keep the sale when: re-sent on the same bill, customer received / paid, duplicate parcel / charged twice,
    paid by transfer (money is in — the parcel must be re-sent or refunded)
  * a dashboard cut whose reason says the sale sits on another bill (ส่งแทน / ส่งซ้ำ / บิลเดียวหลังตีคืน) = ตรง
  * every 'หัก' is re-checked by customer (phone / name / address, in memory — check_resend_by_address.py): a later
    delivered parcel on the same bill or with no counted bill = ไม่หัก; on a new counted bill = หัก (else counted twice).
    --no-resend skips this (it reads every MyCloud export, ~2-4 min).
"""
import datetime as dt
import pathlib
import re
import sys

import duckdb
import pandas as pd

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from check_resend_by_address import adjust, find_resends  # noqa: E402

ROOT = pathlib.Path(__file__).resolve().parents[2]
DB = ROOT / 'private' / 'warehouse' / 'hylme.duckdb'
OUT_DIR = ROOT / 'private' / 'analysis'
DECISIONS = OUT_DIR / 'owner_decisions.csv'      # order_id,ควรทำ,เหตุผล,วันที่ — the owner's call wins over every rule
NO_ANSWER = re.compile(r'ไม่รับสาย|ปิดเครื่อง|ติดต่อไม่ได้|เบอร์ติดต่อ|ไม่ตอบ|ไม่มีสัญญาณ|ไม่สามารถติดต่อ')
TWICE = re.compile(r'ส่งซ้ำ|เก็บเงินซ้ำ|สั่งซ้ำ|ออเดอร์ซ้ำ|เรียกเก็บเงินซ้ำ')
OTHER_BILL = re.compile(r'ส่งแทน|ส่งซ้ำ|บิลของลูกค้ารายเดียวกัน|ย้ายไปออเดอร์ใหม่|คีย์ออเดอร์ใหม่|สั่งใหม่เป็น|ลูกค้าสั่งใหม่|บิลใหม่')
CLASS_TH = {'CANCELLED': 'ลูกค้ายกเลิก/ไม่รับ', 'RESHIP': 'ส่งใหม่', 'RETURNED_BUT_RESALE_CONTINUES': 'คีย์ออเดอร์ใหม่ส่งแทน',
            'DAMAGED_REPLACEMENT': 'สินค้าเสียหาย ส่งใหม่', 'DUPLICATE_SHIPMENT': 'พัสดุส่งซ้ำ',
            'FOLLOW_UP_PENDING': 'ยังติดตามไม่จบ', 'DELIVERED_PAID_NO_ADJUSTMENT': 'ลูกค้าได้รับ/จ่ายแล้ว', 'UNKNOWN': 'สรุปไม่ได้'}


def recommend(r):
    """-> (กลุ่ม หัก/ไม่หัก/รอตาม, เหตุผล)"""
    c = r['return_class']
    keyed = 'คีย์ออเดอร์ใหม่' in str(r['new_order_keyed_flag'] or '') and 'ไม่คีย์' not in str(r['new_order_keyed_flag'] or '')
    text = f"{r['followup_note'] or ''} {r['approver_note'] or ''}"
    if c == 'CANCELLED':
        return 'หัก', 'ลูกค้ายกเลิก / ไม่รับสินค้า'
    if c == 'RETURNED_BUT_RESALE_CONTINUES' or (c in ('RESHIP', 'DAMAGED_REPLACEMENT') and keyed):
        return 'หัก', 'คีย์ออเดอร์ใหม่ส่งแทน — ยอดย้ายไปบิลใหม่ (หักบิลเดิม)'
    if c in ('RESHIP', 'DAMAGED_REPLACEMENT'):
        return 'ไม่หัก', 'ส่งใหม่ในบิลเดิม — ยอดเดิมยังอยู่'
    if c == 'DELIVERED_PAID_NO_ADJUSTMENT':
        return 'ไม่หัก', 'ลูกค้าได้รับของ / จ่ายแล้ว'
    if c == 'DUPLICATE_SHIPMENT':
        return 'ไม่หัก', 'พัสดุส่งซ้ำ — ยอดขายอยู่ที่พัสดุอีกใบ'
    if TWICE.search(re.sub(r'(.)\1+', r'\1', text)):              # 'ส่่งซ้ำ' -> 'ส่งซ้ำ'
        return 'ไม่หัก', 'ส่งซ้ำ / เก็บเงินซ้ำ — ยอดขายอยู่อีกบิล (ตรวจว่ามีบิลจริง)'
    if r['pay_type'] == 'Marketplace':                            # the platform refunds a parcel that comes back
        return 'หัก', 'Marketplace ตีคืน — แพลตฟอร์มคืนเงินลูกค้า เงินไม่เข้า'
    if r['pay_type'] == 'โอน':
        return 'ไม่หัก', 'จ่ายก่อนส่งแล้ว — เงินเข้าแล้ว ต้องส่งใหม่หรือคืนเงิน'
    why = 'ไม่รับสาย/ติดต่อไม่ได้' if NO_ANSWER.search(text) else 'ยังติดตามไม่จบ'
    return 'หัก', f'ตีคืน COD ยังไม่ได้ส่งใหม่ — เงินไม่เข้า ({why}) · คืนยอดถ้าส่งใหม่ภายหลัง'


def compare(group, dash_state, dash_reason=''):
    if dash_state == 'ไม่อยู่ใน dashboard':
        return 'ไม่อยู่ใน dashboard'
    if group == 'หัก':
        return 'ตรง' if dash_state.startswith('หัก') else '⚠ dashboard นับเกิน — ควรหัก'
    if dash_state == 'นับยอด':
        return 'ตรง'
    if OTHER_BILL.search(str(dash_reason or '')):
        return 'ตรง (ยอดอยู่บิลอื่น)'
    return '⚠ dashboard หักเกิน — ควรคืนยอด'


def main(month=None, resend=True):
    today = dt.date.today()
    month = month or (today.replace(day=1) - dt.timedelta(days=1)).strftime('%Y-%m')
    con = duckdb.connect(str(DB), read_only=True)
    try:
        q = lambda s, *a: con.execute(s, list(a)).df()
        dash = q("""select order_id, order_date, 'นับยอด' as dash_state, sales_incl_vat as dash_amount, channel, payment_method
                    from fct_orders
                    union all
                    select order_id, order_date, 'หักแล้ว: ' || coalesce(how, '') , sales_incl_vat, null, null
                    from raw.legacy_cancelled""").drop_duplicates('order_id')
        reasons = q("""select order_id, any_value(reason) as dash_reason from raw.dash_return_decisions
                        where action = 'deduct' group by 1""")
        mc = q("""select o.mc_no, o.shop_order_no, o.channel_order_no, s.pay_type, s.carrier, s.mycloud_status, s.state,
                         s.delivery_basis, s.money_state, s.created_date, s.ship_date, s.amount, s.is_preorder, s.preorder_item,
                         s.return_class, s.dash_order_id
                  from stg_mycloud__orders o join fct_shipments s using (mc_no)""")
        ret = q("""select * exclude (rn) from (
                     select *, row_number() over (partition by mc_no order by sheet_month desc nulls last, sheet_row desc) rn
                     from stg_mycloud__returns) where rn = 1""")
    finally:
        con.close()

    # MC -> dashboard order: Shop Order No (PK-/L.../OLD-), else MC-<sales channel order no> (marketplace)
    ids = set(dash['order_id'])
    mc['order_id'] = [s if s in ids else (f'MC-{c}' if f'MC-{c}' in ids else (s or (f'MC-{c}' if c else None)))
                      for s, c in zip(mc['shop_order_no'], mc['channel_order_no'])]
    dash = dash.merge(reasons, on='order_id', how='left')
    mc = mc.merge(dash[['order_id', 'dash_state', 'dash_amount', 'order_date', 'dash_reason']], on='order_id', how='left')
    mc['dash_state'] = mc['dash_state'].fillna('ไม่อยู่ใน dashboard')

    # ---------------------------------------------------------------- ตรวจยกเลิก
    r = ret.merge(mc, on='mc_no', how='left', suffixes=('', '_mc'))
    rec = r.apply(recommend, axis=1, result_type='expand')
    r['ควรทำ'], r['เหตุผล'] = rec[0], rec[1]
    # a 'หัก' may already be re-sent without the order number: look for a later parcel to the same customer
    # (phone / name / address, compared in memory only — check_resend_by_address.py)
    if resend:
        found = find_resends(r.loc[r['ควรทำ'] == 'หัก', 'mc_no']).set_index('MC')
        adj = [adjust(g, why, found.loc[m] if m in found.index else None)
               for g, why, m in zip(r['ควรทำ'], r['เหตุผล'], r['mc_no'])]
        r['ควรทำ'], r['เหตุผล'] = [a for a, _ in adj], [b for _, b in adj]
        r = r.merge(found[['พบส่งใหม่', 'MC ใหม่', 'เลขออเดอร์ใหม่', 'สถานะ MC ใหม่']], left_on='mc_no', right_index=True, how='left')
    else:
        r['พบส่งใหม่'] = r['MC ใหม่'] = r['เลขออเดอร์ใหม่'] = r['สถานะ MC ใหม่'] = None
    if DECISIONS.exists():
        dec = pd.read_csv(DECISIONS, dtype=str).fillna('').set_index('order_id')
        hit = r['order_id'].isin(dec.index)
        r.loc[hit, 'ควรทำ'] = r.loc[hit, 'order_id'].map(dec['ควรทำ'])
        r.loc[hit, 'เหตุผล'] = [f"เจ้าของยืนยัน {dec.at[o, 'วันที่']}: {dec.at[o, 'เหตุผล']}" for o in r.loc[hit, 'order_id']]
    r['ผลเทียบ'] = [compare(g, d, why) for g, d, why in zip(r['ควรทำ'], r['dash_state'], r['dash_reason'])]
    check = pd.DataFrame({
        'ชีตตีคืน': r['sheet'], 'เดือนตีคืน': r['sheet_month'], 'MC': r['mc_no'], 'เลขออเดอร์': r['order_id'],
        'วันส่ง': r['ship_date'], 'วิธีจ่าย': r['pay_type'], 'ขนส่ง': r['carrier'], 'ยอด MyCloud': r['amount'],
        'หมายเหตุ': r['note'], 'การติดตาม': r['followup_state'], 'หมายเหตุการติดตาม': r['followup_note'],
        'หมายเหตุผู้อนุมัติ': r['approver_note'], 'จัดส่งอีกครั้ง': r['reshipped_flag'], 'คีย์ออเดอร์ใหม่': r['new_order_keyed_flag'],
        'กลุ่ม (กฎ V3)': r['return_class'].map(CLASS_TH),
        'ส่งใหม่ (เช็กจากที่อยู่)': r['พบส่งใหม่'], 'MC ใหม่': r['MC ใหม่'], 'เลขออเดอร์ใหม่': r['เลขออเดอร์ใหม่'],
        'สถานะ MC ใหม่': r['สถานะ MC ใหม่'], 'ควรทำ': r['ควรทำ'], 'เหตุผล': r['เหตุผล'],
        'dashboard ตอนนี้': r['dash_state'], 'เหตุผลที่ dashboard หัก': r['dash_reason'],
        'ยอดใน dashboard': r['dash_amount'].round(2), 'ผลเทียบ': r['ผลเทียบ']})
    check = check.sort_values(['ผลเทียบ', 'เดือนตีคืน', 'MC'], ascending=[True, False, True])

    # ---------------------------------------------------------------- dashboard of the month vs MyCloud
    rank = {'ส่งถึง': 0, 'ตีคืน-ส่งใหม่': 1, 'ตีคืน-ส่งซ้ำ': 2, 'ตีคืน-รอติดตาม': 3, 'ตีคืน-ลูกค้ายกเลิก': 4, 'ยังไม่ส่ง': 5, 'ยกเลิก': 6}
    per_order = (mc.assign(_r=mc['state'].map(rank)).sort_values('_r')
                 .groupby('order_id').agg(MC=('mc_no', lambda s: ', '.join(s)), พัสดุ=('mc_no', 'size'), สถานะMC=('state', 'first'),
                                          ส่งถึงจาก=('delivery_basis', 'first'), preorder=('is_preorder', 'max'),
                                          สินค้าpreorder=('preorder_item', 'first'), วันส่ง=('ship_date', 'max'))
                 .reset_index())
    dm = dash[dash['order_date'].astype(str).str[:7] == month].merge(per_order, on='order_id', how='left')
    rec_by_order = check.dropna(subset=['เลขออเดอร์']).drop_duplicates('เลขออเดอร์').set_index('เลขออเดอร์')['ควรทำ']
    why_by_order = dash.set_index('order_id')['dash_reason']

    def flag(x):
        st, counted = x['สถานะMC'], x['dash_state'] == 'นับยอด'
        if pd.isna(st):
            return 'ไม่พบใน MyCloud' if counted else 'หักแล้ว / ไม่พบใน MyCloud'
        if st == 'ยกเลิก':
            return '⚠ นับยอดแต่ MyCloud ยกเลิก' if counted else 'ตรง (ยกเลิกทั้งคู่)'
        if st == 'ยังไม่ส่ง':
            what = 'pre-order ยังไม่ส่ง' if x['preorder'] else 'On hold ยังไม่ส่ง'
            return f'{what} — นับยอดแล้วแต่ยังไม่ได้เงิน' if counted else f'{what} (หักแล้ว)'
        if st.startswith('ตีคืน'):
            return compare(rec_by_order.get(x['order_id'], 'หัก'), x['dash_state'], why_by_order.get(x['order_id']))
        return 'ตรง' if counted else '⚠ หักแล้วแต่ MyCloud ส่งถึง (ไม่อยู่ในตีคืน) — ตรวจ'
    dm['ผลเทียบ'] = dm.apply(flag, axis=1)
    dvm = dm.rename(columns={'order_id': 'เลขออเดอร์', 'order_date': 'วันนับยอด', 'dash_state': 'dashboard ตอนนี้',
                             'dash_amount': 'ยอด dashboard (รวม VAT)', 'channel': 'ช่องทาง', 'payment_method': 'วิธีจ่าย'})
    dvm['ยอด dashboard (รวม VAT)'] = dvm['ยอด dashboard (รวม VAT)'].round(2)
    dvm = dvm.sort_values(['ผลเทียบ', 'วันนับยอด'])

    in_month = (mc['created_date'].astype(str).str[:7] == month) | (mc['ship_date'].astype(str).str[:7] == month)
    orphan = mc[in_month & (mc['dash_state'] == 'ไม่อยู่ใน dashboard')][
        ['mc_no', 'order_id', 'pay_type', 'carrier', 'mycloud_status', 'state', 'created_date', 'ship_date', 'amount', 'return_class']]
    orphan = orphan.rename(columns={'mc_no': 'MC', 'order_id': 'เลขออเดอร์ (Shop Order No)', 'state': 'สถานะ'})

    pre = mc[mc['is_preorder'] & (mc['state'] == 'ยังไม่ส่ง')].copy()
    pre['สถานะเงิน'] = pre['pay_type'].map({'COD': 'ยังไม่ได้เงิน (เก็บปลายทางตอนส่ง)'}).fillna('ได้เงินแล้ว (โอน) — เราค้างส่งของ')
    pre['เดือนสร้าง'] = pre['created_date'].astype(str).str[:7]
    pre_out = pre[['mc_no', 'order_id', 'created_date', 'preorder_item', 'pay_type', 'amount', 'สถานะเงิน', 'dash_state', 'order_date']] \
        .rename(columns={'mc_no': 'MC', 'order_id': 'เลขออเดอร์', 'created_date': 'วันสร้างใน MyCloud', 'preorder_item': 'สินค้า pre-order',
                         'amount': 'ยอด', 'dash_state': 'dashboard ตอนนี้', 'order_date': 'วันนับยอดใน dashboard'}) \
        .sort_values(['pay_type', 'วันสร้างใน MyCloud'])

    # ---------------------------------------------------------------- summary
    ship_m = mc[mc['ship_date'].astype(str).str[:7] == month]
    s = []
    add = lambda k, n='', amt='': s.append({'หัวข้อ': k, 'จำนวน': n, 'ยอด (บาท)': amt})
    add(f'== พัสดุที่ส่งออกใน {month} (MyCloud)')
    add('ส่งออกทั้งหมด', len(ship_m), round(ship_m['amount'].sum()))
    for st_ in ['ส่งถึง', 'ตีคืน-ลูกค้ายกเลิก', 'ตีคืน-ส่งใหม่', 'ตีคืน-ส่งซ้ำ', 'ตีคืน-รอติดตาม']:
        x = ship_m[ship_m['state'] == st_]
        add('  ' + st_, len(x), round(x['amount'].sum()))
    for m_ in ['ได้เงินแล้ว', 'ไม่ได้เงิน']:
        x = ship_m[ship_m['money_state'] == m_]
        add('  เงิน: ' + m_, len(x), round(x['amount'].sum()))
    add('')
    add('== ตรวจยกเลิก (ทุกแถวในไฟล์ตีคืน)')
    for k, g in check.groupby('ผลเทียบ'):
        g = g[g['เลขออเดอร์'].isna() | ~g.duplicated('เลขออเดอร์')]       # 2 parcels of one order = one sale
        add('  ' + k, len(g), round(g['ยอดใน dashboard'].fillna(0).sum()))
    add('')
    add(f'== dashboard {month} เทียบ MyCloud (ยอดรวม VAT ตาม dashboard)')
    cnt = dvm[dvm['dashboard ตอนนี้'] == 'นับยอด']
    add('dashboard นับยอดอยู่', len(cnt), round(cnt['ยอด dashboard (รวม VAT)'].sum()))
    for k, g in cnt.groupby('ผลเทียบ'):
        add('  ' + k, len(g), round(g['ยอด dashboard (รวม VAT)'].sum()))
    over = cnt[cnt['ผลเทียบ'].str.startswith('⚠ dashboard นับเกิน') | cnt['ผลเทียบ'].str.startswith('⚠ นับยอดแต่ MyCloud ยกเลิก')]
    add('→ ควรหักเพิ่ม (นับเกิน)', len(over), round(over['ยอด dashboard (รวม VAT)'].sum()))
    back = dvm[dvm['ผลเทียบ'].str.startswith('⚠ dashboard หักเกิน')]
    add('→ ควรคืนยอด (หักเกิน)', len(back), round(back['ยอด dashboard (รวม VAT)'].sum()))
    add('')
    add('== pre-order ที่ยังไม่ส่ง (ทุกเดือน)')
    for k, g in pre_out.groupby('สถานะเงิน'):
        add('  ' + k, len(g), round(g['ยอด'].sum()))
    for k, g in pre[pre['pay_type'] == 'COD'].groupby('เดือนสร้าง'):
        add(f'    COD สร้างเดือน {k}', len(g), round(g['amount'].sum()))
    for k, g in pre_out[pre_out['pay_type'] == 'COD'].groupby('สินค้า pre-order'):
        add('    COD · ' + (k or 'ไม่ระบุสินค้า'), len(g), round(g['ยอด'].sum()))
    summary = pd.DataFrame(s)

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    out = OUT_DIR / f'mycloud_recon_{month}_{today:%Y-%m-%d}.xlsx'
    with pd.ExcelWriter(out, engine='openpyxl') as xw:
        for name, df in [('สรุป', summary), ('ตรวจยกเลิก', check), ('dashboard_vs_MC', dvm), ('MC_ไม่อยู่ใน_dash', orphan),
                         ('preorder_ค้าง', pre_out)]:
            df.to_excel(xw, sheet_name=name, index=False)
            ws = xw.sheets[name]
            ws.freeze_panes = 'A2'
            ws.auto_filter.ref = ws.dimensions
            for col in ws.columns:
                w = max(len(str(c.value or '')) for c in list(col)[:200])
                ws.column_dimensions[col[0].column_letter].width = min(max(10, w + 2), 60)
    print(out)
    print(summary.to_string(index=False))
    return out


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    main(args[0] if args else None, resend='--no-resend' not in sys.argv)
