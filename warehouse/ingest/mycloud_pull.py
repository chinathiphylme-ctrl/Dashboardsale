"""MyCloud parcels + the team's MC return log (ตีคืน MC) -> raw NDJSON for the warehouse (read-only, local).

Why here: CRM V3 stopped importing MyCloud after the 24 Oct 2026 switch to the dashboard source (its database has no
November parcel, no return row, no COD settlement), and the dashboard's return page lags the team's workbook. This pull
reads the files the team already downloads, the same way the CRM feed does (crm_feed.mycloud_files): every MyCloud export,
one row per parcel, the NEWEST export wins for a parcel found in several files.

Sources (folders: private/warehouse/mycloud_dirs.txt, one per line, else env HYLME_MYCLOUD_DIRS (';'-separated), else
Downloads):
  * excel-order-list-expand-report-*.xlsx / outbound-orders-expand*.xlsx (sheet outbound-orders-expand)
  * the newest "ตีคืน MC*.xlsx" (by file time): every sheet whose header (found in the first 5 rows) has ลำดับ / วันที่ / MC
    and a follow-up column. CRM V3's returns.read_log only looks at row 1, so it misses the พ.ย.69 / ธ.ค.69 sheets.

Customer data: NOT kept. MyCloud rows keep order numbers, status, times, carrier, amount — no name / address / phone /
e-mail / postcode / tracking / notes. Return-log rows keep no name or address; notes go through CRM V3's _digits_out
(phone numbers -> [เบอร์]). The return class is CRM V3's owner-approved classifier (official/mc_returns.classify, 18 Sep 2026).

Output: <out_dir>/raw_mycloud_orders.ndjson, raw_mc_return_log.ndjson, manifest.json
"""
import datetime as dt
import hashlib
import json
import os
import pathlib
import re
import shutil
import sys

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parents[1]                                   # data sec
DOWNLOADS = HERE.parents[2]                              # Downloads (data sec sits in it)
CRM_V3 = pathlib.Path(os.environ.get('HYLME_CRM_V3') or DOWNLOADS / 'HYLME_CRM_V3')
DIRS_FILE = ROOT / 'private' / 'warehouse' / 'mycloud_dirs.txt'
CACHE_DIR = ROOT / 'private' / 'warehouse' / 'raw' / 'mycloud_cache'
PARSE_REV = '2026-12-08.3'                              # bump when the parsed fields change -> cache is rebuilt

MC_FILE_RE = re.compile(r'^(?:excel-order-list-expand-report|outbound-orders-expand).*\.xlsx$', re.I)
RETURN_FILE_RE = re.compile(r'^ตีคืน\s*MC.*\.xlsx$', re.I)
STAMP_RE = re.compile(r'(\d{8}T\d{6})')
MC_RE = re.compile(r'MC\d{14}')
NA_RE = re.compile(r'^(?:|n/?a|-|none|null)$', re.I)
PREORDER_RE = re.compile(r'pre\s*-?\s*order|พรีออเดอร์|พรี|จอง', re.I)
# 'PRE-ORDER (สินค้าพรีออเดอร์): Magnesium Bisglycinate, GABA' / 'Pre-order: GABA' -> the product names only
PREORDER_ITEM_RE = re.compile(r'pre\s*-?\s*order[^:;·]*:\s*([^;·|\n]+)', re.I)
CARRIERS = (('EMS', re.compile(r'\bEMS\b|thailand\s*post|ไปรษณีย์', re.I)), ('DHL', re.compile(r'DHL', re.I)),
            ('SPX', re.compile(r'SPX', re.I)), ('J&T', re.compile(r'J\s*&\s*T', re.I)), ('Flash', re.compile(r'flash', re.I)),
            ('Kerry', re.compile(r'kerry|KEX', re.I)), ('LEX', re.compile(r'\bLEX\b', re.I)))
# MyCloud column -> raw field. Only these are read; personal columns (Shipping Name/Address/Phone/Email/Postcode, Note To
# Shop/Warehouse, Tracking Number, Sales Person, Created/Updated/Instructed By) are never copied. The two note columns
# are read only to set is_preorder + preorder_item (product names after 'Pre-order:', digits removed); the text is not kept.
MC_FIELDS = {'Order No': 'mc_no', 'Shop Order No': 'shop_order_no', 'Sales Channel Order No': 'channel_order_no',
             'Shop Sale Channel Name': 'sale_channel', 'Order Status': 'order_status', 'MKP Order Status': 'mkp_status',
             'Shipment Status': 'shipment_status', 'Payment Status': 'payment_status', 'Order Total Quantity': 'qty',
             'Order Total Price': 'amount', 'Delivery Mode': 'delivery_mode', 'Created At': 'created_at',
             'Paid At': 'paid_at', 'Fulfilled At': 'fulfilled_at', 'Shipping At': 'shipping_at', 'Shipped At': 'shipped_at',
             'Delivered At': 'delivered_at', 'Tag[Source]': 'tag_source'}
THAI_MONTH = {'ม.ค.': 1, 'ก.พ.': 2, 'มี.ค.': 3, 'เม.ย.': 4, 'พ.ค.': 5, 'มิ.ย.': 6, 'ก.ค.': 7, 'ส.ค.': 8, 'ก.ย.': 9,
              'ต.ค.': 10, 'พ.ย.': 11, 'ธ.ค.': 12}


def _v3():
    """CRM V3's stdlib XLSX reader, masking helpers and the owner-approved return classifier."""
    if str(CRM_V3) not in sys.path:
        sys.path.insert(0, str(CRM_V3))
    from phase1 import xlsx_reader
    from official import mc_returns
    return xlsx_reader, mc_returns


# ---------------------------------------------------------------- files
def source_dirs():
    if DIRS_FILE.exists():
        dirs = [l.strip() for l in DIRS_FILE.read_text(encoding='utf-8').splitlines() if l.strip() and not l.startswith('#')]
    elif os.environ.get('HYLME_MYCLOUD_DIRS'):
        dirs = [d for d in os.environ['HYLME_MYCLOUD_DIRS'].split(';') if d.strip()]
    else:
        dirs = [str(DOWNLOADS)]
    return [pathlib.Path(d) for d in dirs]


def _listing(dirs, rx):
    seen, out = set(), []
    for d in dirs:
        if not d.is_dir():
            continue
        for p in d.iterdir():
            if p.is_file() and rx.match(p.name) and not p.name.startswith('~$'):
                rp = str(p.resolve()).lower()
                if rp not in seen:
                    seen.add(rp)
                    out.append(p)
    return out


def mycloud_files(dirs=None):
    """MyCloud exports, newest first (export time in the file name, else the file time)."""
    def key(p):
        m = STAMP_RE.search(p.name)
        return (m.group(1) if m else dt.datetime.fromtimestamp(p.stat().st_mtime).strftime('%Y%m%dT%H%M%S'), p.stat().st_mtime)
    return sorted(_listing(dirs or source_dirs(), MC_FILE_RE), key=key, reverse=True)


def return_log_file(dirs=None):
    """The newest ตีคืน MC workbook (the team keeps editing one workbook and downloads it again)."""
    files = _listing(dirs or source_dirs(), RETURN_FILE_RE)
    return max(files, key=lambda p: p.stat().st_mtime) if files else None


def fingerprint(dirs=None):
    """Changes when an export or the return workbook is added / replaced -> run.py rebuilds."""
    files = mycloud_files(dirs)
    ret = return_log_file(dirs)
    sig = [f'{p.name}:{p.stat().st_size}:{int(p.stat().st_mtime)}' for p in files + ([ret] if ret else [])]
    return hashlib.sha256(('\n'.join([PARSE_REV] + sig)).encode('utf-8')).hexdigest()[:16]


# ---------------------------------------------------------------- MyCloud exports
def _clean(v):
    v = '' if v is None else str(v).strip()
    return '' if NA_RE.match(v) else v


def _num(v):
    try:
        return float(str(v).replace(',', ''))
    except (TypeError, ValueError):
        return None


ITEM_RE = re.compile(r'[A-Za-z][A-Za-z0-9+&./ -]*')


def _item(text):
    """'GABA 2 กระปุก ...' -> 'GABA' · 'Vitamin D3 + K2' stays: the leading Latin product name, no quantity, no long numbers."""
    m = ITEM_RE.match(text.strip())
    if not m:
        return ''
    name = re.sub(r'(?:\s+\d+)+\s*$', '', re.sub(r'\d{6,}', '', m.group(0))).strip(' -./')
    return 'GABA' if name.lower() == 'gaba' else name


def parse_mycloud(path):
    """One MyCloud export -> {mc_no: row} (expand files repeat the order fields on every product line)."""
    xlsx_reader, _ = _v3()
    for name, rows in xlsx_reader.sheets(path):
        if not rows:
            continue
        head = {col: str(v).strip() for col, v in rows[0][1].items() if v is not None}
        if 'Order No' not in head.values() or 'Shipment Status' not in head.values():
            continue
        col = {h: c for c, h in head.items()}
        out = {}
        for _n, cells in rows[1:]:
            mc = _clean(cells.get(col['Order No']))
            if not MC_RE.fullmatch(mc) or mc in out:
                continue
            r = {field: _clean(cells.get(col[h])) if h in col else '' for h, field in MC_FIELDS.items()}
            r['qty'], r['amount'] = _num(r['qty']), _num(r['amount'])
            mode = r['delivery_mode']
            r['is_cod'] = 'COD' in mode.upper()
            r['carrier'] = next((n for n, rx in CARRIERS if rx.search(mode)), mode.split(' ')[0] if mode else '')
            notes = ' ; '.join(_clean(cells.get(col[h])) for h in ('Note To Shop', 'Note To Warehouse') if h in col)
            r['is_preorder'] = bool(PREORDER_RE.search(notes))
            items = sorted({_item(x) for m in PREORDER_ITEM_RE.finditer(notes) for x in m.group(1).split(',')} - {''})
            r['preorder_item'] = ', '.join(items)
            out[mc] = r
        return out
    raise ValueError(f'{path.name}: no outbound-orders sheet (needs Order No + Shipment Status)')


def _cached_parse(path):
    """Parse once per file version: cache by name + size + time (cache holds no personal data)."""
    st = path.stat()
    key = hashlib.sha256(f'{PARSE_REV}|{path.name}|{st.st_size}|{int(st.st_mtime)}'.encode('utf-8')).hexdigest()[:20]
    f = CACHE_DIR / f'{key}.json'
    if f.exists():
        return json.loads(f.read_text(encoding='utf-8'))
    rows = parse_mycloud(path)
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    f.write_text(json.dumps(rows, ensure_ascii=False), encoding='utf-8')
    return rows


def mycloud_rows(dirs=None, errors=None):
    """Every export merged, newest file first wins per parcel."""
    merged = {}
    for p in mycloud_files(dirs):
        try:
            rows = _cached_parse(p)
        except Exception as e:                      # one broken download must not stop the others
            if errors is not None:
                errors.append(f'{p.name}: {e}')
            continue
        m = STAMP_RE.search(p.name)
        for mc, r in rows.items():
            if mc not in merged:
                merged[mc] = {**r, 'source_file': p.name, 'file_stamp': m.group(1) if m else ''}
    return list(merged.values())


# ---------------------------------------------------------------- return log
def _is_return_header(vals):
    return {'ลำดับ', 'วันที่', 'MC'} <= vals and ('การติดตาม' in vals or 'หมายเหตุการติดตาม' in vals)


def sheet_month(name):
    """'พ.ย.69' -> '2026-11' · 'ก.ค.' -> '2026-07' (no year = 2569/2026)."""
    for th, m in THAI_MONTH.items():
        if name.strip().startswith(th):
            y = re.search(r'(\d{2})\s*$', name)
            return f'{(int(y.group(1)) + 1957) if y else 2026}-{m:02d}'
    return ''


def return_rows(path):
    """Every return-log row with an MC number. Header row = first row (of the first 5) that has the return-log columns;
    columns to the right with the same names + ' 2' (side tables) are not read."""
    xlsx_reader, mc = _v3()
    out = []
    for name, rows in xlsx_reader.sheets(path):
        hdr_at = next((i for i, (_n, cells) in enumerate(rows[:5])
                       if _is_return_header({mc._flat(v) for v in cells.values() if mc._flat(v)})), None)
        if hdr_at is None:
            continue
        header = {col: mc._flat(v) for col, v in rows[hdr_at][1].items() if mc._flat(v)}
        for number, cells in rows[hdr_at + 1:]:
            rec = {}
            for col, val in cells.items():
                h = header.get(col)
                if h and h not in rec:                # first column of a name wins (side tables repeat names)
                    rec[h] = val
            m = MC_RE.search(mc._norm(rec.get('MC')))
            if not m:
                continue
            r = {'sheet': name, 'sheet_month': sheet_month(name), 'row': number, 'seq': mc._flat(rec.get('ลำดับ')),
                 'record_date': mc._excel_date(rec.get('วันที่')), 'mc': m.group(0),
                 'channel_page': mc._flat(rec.get('ช่องทางสั่งซื้อ')), 'product': mc._flat(rec.get('สินค้า')),
                 'promotion': mc._flat(rec.get('โปรโมชั่น')), 'qty': mc._flat(rec.get('จำนวน')),
                 'amount_sheet': _num(rec.get('ยอดขาย Sale')) or 0.0, 'payment': mc._flat(rec.get('ช่องทางชำระ')),
                 'seller': mc._flat(rec.get('ผู้ขาย')), 'note': mc._digits_out(rec.get('หมายเหตุ')),
                 'followup_state': mc._flat(rec.get('การติดตาม')),
                 'followup_note': mc._digits_out(rec.get('หมายเหตุการติดตาม')),
                 'approver_note': mc._digits_out(rec.get('หมายเหตุจากคนอนุมัติ')),
                 'reshipped_flag': mc._flat(rec.get('การจัดส่งอีกครั้ง')),
                 'new_order_keyed_flag': mc._flat(rec.get('คีย์ออเดอร์ใหม่'))}
            r['classification'], r['classification_reason'] = mc.classify(r)
            r['source_file'] = path.name
            out.append(r)
    return out


# ---------------------------------------------------------------- pull
def pull(out_dir, dirs=None):
    """Write to <out_dir>.tmp then rename, so a failure leaves the previous pull in place. Returns {table: rows}."""
    out_dir = pathlib.Path(out_dir)
    tmp = out_dir.with_name(out_dir.name + '.tmp')
    shutil.rmtree(tmp, ignore_errors=True)
    tmp.mkdir(parents=True)
    errors = []
    orders = mycloud_rows(dirs, errors)
    if not orders:
        raise RuntimeError('no MyCloud export found in ' + ', '.join(str(d) for d in (dirs or source_dirs())))
    ret_file = return_log_file(dirs)
    returns = return_rows(ret_file) if ret_file else []
    for name, rows in (('mycloud_orders', orders), ('mc_return_log', returns)):
        with open(tmp / f'raw_{name}.ndjson', 'w', encoding='utf-8') as f:
            for r in rows:
                f.write(json.dumps(r, ensure_ascii=False) + '\n')
    info = {'rows': {'mycloud_orders': len(orders), 'mc_return_log': len(returns)}, 'fingerprint': fingerprint(dirs),
            'mycloud_files': len(mycloud_files(dirs)), 'return_file': ret_file.name if ret_file else None, 'errors': errors}
    (tmp / 'manifest.json').write_text(json.dumps(info, ensure_ascii=False), encoding='utf-8')
    shutil.rmtree(out_dir, ignore_errors=True)
    tmp.rename(out_dir)
    return info


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    print(json.dumps(pull(sys.argv[1] if len(sys.argv) > 1 else ROOT / 'private' / 'warehouse' / 'raw' / 'mycloud'),
                     ensure_ascii=False))
