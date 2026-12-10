"""mycloud_pull.py on made-up files (no real customer):  warehouse/.venv/Scripts/python warehouse/tests/test_mycloud_pull.py"""
import json
import pathlib
import sys
import tempfile

import openpyxl

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / 'ingest'))
import mycloud_pull as mp  # noqa: E402

HEAD = ['Shop Name', 'Order No', 'Shop Order No', 'Sales Channel Order No', 'Shop Sale Channel Name', 'Order Status',
        'MKP Order Status', 'Shipment Status', 'Payment Status', 'Order Total Quantity', 'Order Total Price', 'Shipping Name',
        'Shipping Address', 'Shipping Postcode', 'Shipping Phone', 'Shipping Email', 'Delivery Mode', 'Created At', 'Paid At',
        'Fulfilled At', 'Shipping At', 'Shipped At', 'Delivered At', 'Note To Shop', 'Tracking Number', 'Product Name',
        'Product Quantity', 'Tag[Source]']


def mc_row(mc, shop, status, ship_status, mode, price, delivered='N/A'):
    return ['Shop', mc, shop, 'N/A', 'Facebook', status, 'N/A', ship_status, 'N/A', 3, price, 'ทดสอบ ใจดี',
            '1 ถนนสมมติ เขตทดสอบ', 73999, '0811111111', 'N/A', mode, '2026-11-02T10:00:00+07:00', 'N/A',
            '2026-11-02T11:00:00+07:00', '2026-11-02T12:00:00+07:00', '2026-11-02T15:00:00+07:00', delivered,
            'โทร 0811111111', 'TH0000000001A', 'Olive Oil', 3, 'import']


def write_mycloud(path, rows):
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = 'outbound-orders-expand'
    ws.append(HEAD)
    for r in rows:
        ws.append(r)
    wb.create_sheet('Guideline').append(['หัวข้อ', 'คำอธิบาย'])
    wb.save(path)


def write_returns(path):
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = 'ต.ค.69'                       # header on row 1
    ws.append(['ลำดับ', 'การจัดส่งอีกครั้ง', 'คีย์ออเดอร์ใหม่', 'วันที่', 'MC', 'ชื่อ', 'ช่องทางสั่งซื้อ', 'สินค้า', 'โปรโมชั่น',
               'จำนวน', 'ยอดขาย Sale', 'ช่องทางชำระ', 'ผู้ขาย', 'หมายเหตุ', 'การติดตาม', 'หมายเหตุการติดตาม',
               'หมายเหตุจากคนอนุมัติ'])
    ws.append([1, 'จัดส่งอีกครั้ง', 'คีย์ออเดอร์ใหม่', '2026-10-05', 'MC26100100000001\t', 'ทดสอบ ใจดี 1 ถนนสมมติ 0811111111',
               'เพจ', 'Olive Oil', 'Olive Oil 3', 3, 690, 'COD', 'ทีม', 'ขนส่ง - ปฏิเสธการรับ', 'ติดตามแล้ว',
               'ลูกค้าให้ส่งใหม่ โทร 081-111-1111', None])
    ws2 = wb.create_sheet('พ.ย.69')            # title row first, header on row 2 (CRM V3 read_log misses this)
    ws2.append([None, None, None, 'ออเดอร์ตรวจสอบการตีกลับ'])
    ws2.append(['ลำดับ', 'การจัดส่งอีกครั้ง', 'คีย์ออเดอร์ใหม่', 'วันที่', 'MC', 'หมายเลขคำสั่งซื้อร้านค้า', 'ชื่อ',
                'ช่องทางสั่งซื้อ', 'สินค้า', 'โปรโมชั่น', 'จำนวน', 'ยอดขาย Sale', 'ช่องทางชำระ', 'ผู้ขาย', 'หมายเหตุ',
                'การติดตาม', 'หมายเหตุการติดตาม', 'หมายเหตุจากคนอนุมัติ', None, 'MC'])
    ws2.append([None, None, None, '2026-11-03', 'MC26110200000002', 'PK-1', 'ทดสอบ สอง 0822222222', 'เพจ', 'Olive Oil',
                'Olive Oil 1', 1, 500, 'COD', 'ทีม', 'ขนส่ง - ปฏิเสธการรับ', 'ติดตามแล้ว', 'ลูกค้ายกเลิก ไม่รับสินค้า', None,
                None, 'MC26119999999999'])
    ws2.append([2, None, None, None, None, None, None, None, None, None, None, None, None, None, None, None, None, None])
    wb.save(path)


def check(cond, msg):
    if not cond:
        raise AssertionError(msg)
    print('ok -', msg)


def main():
    with tempfile.TemporaryDirectory() as t:
        d = pathlib.Path(t)
        mp.CACHE_DIR = d / 'cache'
        write_mycloud(d / 'excel-order-list-expand-report-1-20261201T090000+0700.xlsx',
                      [mc_row('MC26110200000002', 'PK-1', 'Shipped', 'SHIP_TO_DROP_POINT', 'EMS COD (MC)', 500),
                       mc_row('MC26110200000003', 'PK-2', 'Shipped', 'IN_PROGRESS', 'DHL (MC)', 690)])
        newer = mc_row('MC26110200000002', 'PK-1', 'Delivered', 'COMPLETE', 'EMS COD (MC)', 500, '2026-11-04T10:00:00+07:00')
        write_mycloud(d / 'excel-order-list-expand-report-1-20261208T090000+0700.xlsx',
                      [newer, newer, mc_row('MC26110200000004', 'PK-3', 'Canceled', 'N/A', 'EMS COD (MC)', 300)])
        pre = mc_row('MC26112000000005', 'PK-4', 'On hold', 'N/A', 'DHL COD (MC)', 950)
        pre[HEAD.index('Note To Shop')] = 'หมายเหตุภายใน: Pre-Order; PRE-ORDER (สินค้าพรีออเดอร์): Magnesium Bisglycinate, GABA 2 กระปุก โทร 0833333333'
        write_mycloud(d / 'excel-order-list-expand-report-1-20261205T090000+0700.xlsx', [pre])
        write_returns(d / 'ตีคืน MC(6).xlsx')
        (d / 'notes.xlsx').write_bytes(b'')                           # not a source file: ignored

        info = mp.pull(d / 'out', dirs=[d])
        orders = [json.loads(l) for l in (d / 'out' / 'raw_mycloud_orders.ndjson').read_text(encoding='utf-8').splitlines()]
        rets = [json.loads(l) for l in (d / 'out' / 'raw_mc_return_log.ndjson').read_text(encoding='utf-8').splitlines()]
        by = {o['mc_no']: o for o in orders}
        check(info['rows'] == {'mycloud_orders': 4, 'mc_return_log': 2}, f"rows {info['rows']}")
        check(by['MC26110200000002']['order_status'] == 'Delivered' and by['MC26110200000002']['source_file'].endswith('20261208T090000+0700.xlsx'),
              'a parcel in two exports takes the newest export')
        check(by['MC26110200000003']['order_status'] == 'Shipped', 'a parcel only in the older export is kept')
        check(by['MC26110200000002']['is_cod'] and by['MC26110200000002']['carrier'] == 'EMS'
              and not by['MC26110200000003']['is_cod'] and by['MC26110200000003']['carrier'] == 'DHL', 'COD flag + carrier')
        check(by['MC26110200000002']['delivered_at'] == '2026-11-04T10:00:00+07:00' and by['MC26110200000003']['delivered_at'] == '',
              'N/A becomes empty')
        p = by['MC26112000000005']
        check(p['is_preorder'] and p['preorder_item'] == 'GABA, Magnesium Bisglycinate' and not by['MC26110200000002']['is_preorder'],
              f"pre-order flag + items from the note ({p['preorder_item']})")
        check(mp._item('Vitamin D3 + K2') == 'Vitamin D3 + K2' and mp._item('Pocket EVOO 3 ขวด') == 'Pocket EVOO', 'item names keep D3/K2, drop quantity')
        check('0833333333' not in json.dumps(orders, ensure_ascii=False) and 'หมายเหตุภายใน' not in json.dumps(orders, ensure_ascii=False),
              'note text itself is not kept')
        blob = (d / 'out' / 'raw_mycloud_orders.ndjson').read_text(encoding='utf-8') + \
               (d / 'out' / 'raw_mc_return_log.ndjson').read_text(encoding='utf-8')
        for bad in ('0811111111', '081-111-1111', '0822222222', 'ทดสอบ ใจดี', 'ถนนสมมติ', 'TH0000000001A', '73999'):
            check(bad not in blob, f'no personal data in raw output: {bad}')
        r = {x['mc']: x for x in rets}
        check(set(r) == {'MC26100100000001', 'MC26110200000002'}, 'return rows from both sheets, header row 1 and row 2; MC cell cleaned')
        check(r['MC26110200000002']['sheet_month'] == '2026-11' and r['MC26100100000001']['sheet_month'] == '2026-10', 'sheet month')
        check('[เบอร์]' in r['MC26100100000001']['followup_note'], 'phone in a note is masked')
        check(r['MC26100100000001']['classification'] == 'RETURNED_BUT_RESALE_CONTINUES', 'CRM V3 classifier: re-keyed')
        check(r['MC26110200000002']['classification'] == 'CANCELLED', 'CRM V3 classifier: cancelled')
        check('MC26119999999999' not in blob, 'side-table column with the same name is not read')
        fp1 = mp.fingerprint([d])
        write_mycloud(d / 'excel-order-list-expand-report-1-20261209T090000+0700.xlsx', [newer])
        check(mp.fingerprint([d]) != fp1, 'a new export changes the fingerprint')
        check(mp.sheet_month('ก.ค.') == '2026-07' and mp.sheet_month('ธ.ค.69') == '2026-12', 'sheet_month without / with year')
    print('all ok')


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    main()
