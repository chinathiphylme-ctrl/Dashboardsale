"""ตีคืนที่ "ควรหัก": ส่งใหม่ไปแล้วจริงไหม แม้ไม่ได้ผูกเลขออเดอร์ (owner 8 Dec 2026)

    warehouse/.venv/Scripts/python analysis/2026-12-mycloud-recon/check_resend_by_address.py [recon.xlsx]

For every row of sheet ตรวจยกเลิก with ควรทำ = หัก, look in EVERY MyCloud export for another parcel to the same customer
created after the returned one LEFT THE WAREHOUSE (up to 120 days) with at least one of the same products:
  * same Shop Order No, other MC                      -> re-sent on the same bill
  * same phone (last 9 digits, unmasked only)
  * same postcode + address >= 85% alike (spaces / punctuation / the postcode itself removed)
  * same postcode + same name (คุณ / spaces removed)
Name / phone / address are compared in memory only; the output keeps MC + order numbers and WHICH field matched.

Output: private/analysis/resend_check_<today>.xlsx (LOCAL ONLY)
"""
import datetime as dt
import difflib
import pathlib
import re
import sys

import duckdb
import pandas as pd

ROOT = pathlib.Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'warehouse' / 'ingest'))
import mycloud_pull as mp  # noqa: E402

DB = ROOT / 'private' / 'warehouse' / 'hylme.duckdb'
OUT_DIR = ROOT / 'private' / 'analysis'
PII = {'Order No': 'mc_no', 'Shop Order No': 'shop', 'Shipping Name': 'name', 'Shipping Address': 'addr',
       'Shipping Postcode': 'zip', 'Shipping Phone': 'phone', 'Created At': 'created_at', 'Order Status': 'status'}
WINDOW_DAYS = 120
ADDR_MIN = 0.85


def read_all():
    """mc_no -> contact fields + product set from every MyCloud export (newest export wins). In memory only."""
    xlsx_reader, _ = mp._v3()
    out = {}
    for p in mp.mycloud_files():                       # newest first
        for name, rows in xlsx_reader.sheets(p):
            if not rows:
                continue
            head = {c: str(v).strip() for c, v in rows[0][1].items() if v is not None}
            if 'Order No' not in head.values() or 'Shipping Address' not in head.values():
                continue
            col = {h: c for c, h in head.items()}
            seen = set()
            for _n, cells in rows[1:]:
                mc = mp._clean(cells.get(col['Order No']))
                if not mp.MC_RE.fullmatch(mc) or (mc in out and mc not in seen):
                    continue
                if mc not in out:
                    seen.add(mc)
                    out[mc] = {f: mp._clean(cells.get(col[h])) if h in col else '' for h, f in PII.items()}
                    out[mc]['items'] = set()
                if 'Product Name' in col:
                    it = product_key(mp._clean(cells.get(col['Product Name'])))
                    if it:
                        out[mc]['items'].add(it)
            break
    return pd.DataFrame(out.values())


def product_key(name):
    """'(จ่ายชิ้น) Hylme GABA 60 Capsules' -> 'gaba'; 'Vitamin D3 + K2' / 'D3K2 กระปุก' -> 'd3k2'; olive oils -> 'evoo'.
    Freebies / shipping lines -> ''."""
    name = name or ''
    if re.search(r'ฟรี|free|gift|แถม|shipping|ค่าส่ง', name.lower()):
        return ''
    words = re.findall(r'[a-z][a-z0-9+]*', re.sub(r'\([^)]*\)', ' ', name).lower())
    words = [w for w in words if w not in {'hylme', 'softgel', 'softgels', 'capsule', 'capsules', 'caps', 'mg', 'tablets'}]
    k = ' '.join(words)
    if 'd3' in k and 'k2' in k:
        return 'd3k2'
    if 'evoo' in k or 'olive' in k:
        return 'evoo'
    return k


def norm_phone(s):
    if '*' in s:
        return ''
    d = re.sub(r'\D', '', s)
    return d[-9:] if len(d) >= 9 else ''


def norm_name(s):
    if '*' in s:
        return ''
    return re.sub(r'^(คุณ|นาย|นางสาว|นาง|น\.ส\.)', '', re.sub(r'[\s.]+', '', s))


def norm_addr(s, z):
    if '*' in s:
        return ''
    s = re.sub(r'\bTH\b', '', s)
    if z:
        s = s.replace(z, '')
    return re.sub(r'[\s,./()\-:]+', '', s)


def find_resends(mcs, db=DB):
    """For each returned MC: the first later, non-cancelled parcel to the same customer (or None).
    Returns DataFrame: MC, พบส่งใหม่, ตรงกันด้วย, MC ใหม่, เลขออเดอร์ใหม่, วันสร้าง MC ใหม่, สถานะ MC ใหม่, ยอด MC ใหม่,
    บิลใหม่นับใน dashboard, จำนวนพัสดุที่เจอ, MC อื่นที่เจอ. No contact data in the result."""
    c = read_all()
    c['zip'] = c['zip'].str.replace(r'\.0$', '', regex=True)
    c['p'] = c['phone'].map(norm_phone)
    c['n'] = c['name'].map(norm_name)
    c['a'] = [norm_addr(a, z) for a, z in zip(c['addr'], c['zip'])]
    c['created'] = pd.to_datetime(c['created_at'].str[:19], errors='coerce')

    con = duckdb.connect(str(db), read_only=True)
    try:
        st = con.execute("""select mc_no, state, amount, left_warehouse_at from fct_shipments""").df()
        counted = set(con.execute('select order_id from fct_orders').df()['order_id'])
        mc2order = con.execute("""select mc_no, case when shop_order_no is not null then shop_order_no
                                  else 'MC-' || channel_order_no end as order_id from stg_mycloud__orders""").df()
    finally:
        con.close()
    c = c.merge(st, on='mc_no', how='left').merge(mc2order, on='mc_no', how='left')
    c = c.drop(columns=['name', 'addr', 'phone'])          # keep only the normalised keys from here on
    by_mc = c.set_index('mc_no')
    by_phone = c[c['p'] != ''].groupby('p')
    by_zip = c[c['zip'] != ''].groupby('zip')
    by_shop = c[c['shop'] != ''].groupby('shop')
    window = pd.Timedelta(days=WINDOW_DAYS)

    rows = []
    for mc in dict.fromkeys(mcs):
        if mc not in by_mc.index:
            rows.append({'MC': mc, 'พบส่งใหม่': 'ไม่มีข้อมูลที่อยู่ของ MC นี้'})
            continue
        o = by_mc.loc[mc]
        # a re-send comes after the returned parcel left the warehouse (owner 8 Dec 2026: L0000003283)
        t0 = o['left_warehouse_at'] if pd.notna(o['left_warehouse_at']) else o['created']
        cands = {}

        def take(df, why):
            if pd.isna(t0):
                return
            df = df[(df['mc_no'] != mc) & (df['created'] > t0) & (df['created'] <= t0 + window)]
            for _, x in df.iterrows():
                cands.setdefault(x['mc_no'], [x, set()])[1].add(why)
        if o['shop'] and o['shop'] in by_shop.groups:
            take(by_shop.get_group(o['shop']), 'เลขออเดอร์เดียวกัน')
        if o['p'] and o['p'] in by_phone.groups:
            take(by_phone.get_group(o['p']), 'เบอร์ตรง')
        if o['zip'] and o['zip'] in by_zip.groups:
            z = by_zip.get_group(o['zip'])
            if o['n']:
                take(z[z['n'] == o['n']], 'ชื่อตรง (รหัสไปรษณีย์เดียวกัน)')
            if o['a']:
                sim = z[z['a'] != ''].copy()
                sim['s'] = [difflib.SequenceMatcher(None, o['a'], a).ratio() for a in sim['a']]
                take(sim[sim['s'] >= ADDR_MIN], 'ที่อยู่ตรง (รหัสไปรษณีย์เดียวกัน)')
        # a later parcel with other products is a new purchase (often a pre-order), not a re-send (owner 8 Dec 2026)
        live = [(x, w) for x, w in cands.values() if x['status'] != 'Canceled'
                and (not o['items'] or not x['items'] or o['items'] & x['items'])]
        if not live:
            rows.append({'MC': mc, 'พบส่งใหม่': 'ไม่พบ'})
            continue
        live.sort(key=lambda t: t[0]['created'])
        x, why = live[0]
        rows.append({'MC': mc, 'พบส่งใหม่': 'พบ', 'ตรงกันด้วย': ', '.join(sorted(why)),
                     'MC ใหม่': x['mc_no'], 'เลขออเดอร์ใหม่': x['order_id'], 'วันสร้าง MC ใหม่': x['created'].date(),
                     'สถานะ MC ใหม่': x['state'], 'ยอด MC ใหม่': x['amount'],
                     'บิลใหม่นับใน dashboard': bool(x['order_id'] in counted),
                     'จำนวนพัสดุที่เจอ': len(live), 'MC อื่นที่เจอ': ', '.join(y['mc_no'] for y, _ in live[1:])})
    return pd.DataFrame(rows)


def adjust(group, reason, f):
    """Re-decide a 'หัก' row with the re-send found (f = one row of find_resends, or None)."""
    if group != 'หัก' or f is None or f.get('พบส่งใหม่') != 'พบ':
        return group, reason
    new_st = str(f['สถานะ MC ใหม่'])
    tag = f"MC ใหม่ {f['MC ใหม่']}"
    if new_st.startswith('ตีคืน') or new_st in ('ยกเลิก', 'ยังไม่ส่ง', 'nan'):
        return 'หัก', f'{reason} · มีพัสดุใหม่ถึงคนเดิมแต่ {new_st} ({tag}) — ถ้ายังไม่ส่งอาจเป็นออเดอร์ใหม่ ไม่ใช่ส่งแทน'
    if 'เลขออเดอร์เดียวกัน' in str(f['ตรงกันด้วย']):
        return 'ไม่หัก', f'ส่งใหม่ในบิลเดิมแล้ว ส่งถึง ({tag}) — ยอดบิลเดิมนับต่อ'
    if f['บิลใหม่นับใน dashboard']:
        return 'หัก', f"ส่งใหม่เป็นบิล {f['เลขออเดอร์ใหม่']} ที่ dashboard นับแล้ว ({tag}) — หักบิลเดิม ไม่งั้นนับซ้ำ"
    return 'ไม่หัก', f"ส่งใหม่ถึงแล้วแต่ไม่ได้ผูกเลขออเดอร์ ({tag}, ตรงด้วย {f['ตรงกันด้วย']}) — ยอดบิลเดิมนับต่อ"


def main(recon=None):
    recon = pathlib.Path(recon) if recon else max(OUT_DIR.glob('mycloud_recon_*.xlsx'), key=lambda p: p.stat().st_mtime)
    chk = pd.read_excel(recon, sheet_name='ตรวจยกเลิก')
    cut = chk[chk['ควรทำ'] == 'หัก'].copy()
    found = find_resends(cut['MC'])
    res = cut.merge(found, on='MC', how='left')

    def verdict(x):
        dash_counts = x['dashboard ตอนนี้'] == 'นับยอด'
        if x['dashboard ตอนนี้'] == 'ไม่อยู่ใน dashboard':
            return 'ไม่อยู่ใน dashboard' + (' (พบส่งใหม่)' if x['พบส่งใหม่'] == 'พบ' else '')
        if x['พบส่งใหม่'] != 'พบ':
            return 'หัก (ยืนยัน: ไม่พบการส่งใหม่)' if dash_counts else 'ตรง: หักแล้ว ไม่พบการส่งใหม่'
        new_st = str(x['สถานะ MC ใหม่'])
        if new_st.startswith('ตีคืน') or new_st in ('ยกเลิก', 'ยังไม่ส่ง'):
            return f'หัก (ส่งใหม่แล้วแต่ใบใหม่ {new_st})' if dash_counts else f'ตรง: หักแล้ว (ใบใหม่ {new_st})'
        same_bill = 'เลขออเดอร์เดียวกัน' in str(x['ตรงกันด้วย'])
        if same_bill:
            return '⚠ ไม่ควรหัก: ส่งใหม่ในบิลเดิมแล้ว ส่งถึง' if dash_counts else '⚠ หักเกิน: ส่งใหม่ในบิลเดิมแล้ว ส่งถึง → คืนยอด'
        if x['บิลใหม่นับใน dashboard']:
            return 'หัก (ยอดย้ายไปบิลใหม่ ที่ dashboard นับแล้ว — ไม่หักจะนับซ้ำ)' if dash_counts else 'ตรง: หักบิลเดิม บิลใหม่นับแล้ว'
        return ('⚠ ไม่ควรหัก: ส่งใหม่ถึงแล้ว แต่บิลใหม่ไม่อยู่ใน dashboard (ยอดขายควรอยู่บิลเดิม)' if dash_counts
                else '⚠ หักเกิน: ส่งใหม่ถึงแล้ว บิลใหม่ไม่นับ → คืนยอดบิลเดิม')
    res['ผลตรวจที่อยู่'] = res.apply(verdict, axis=1)
    keep = ['ชีตตีคืน', 'MC', 'เลขออเดอร์', 'วันส่ง', 'วิธีจ่าย', 'ยอด MyCloud', 'หมายเหตุการติดตาม', 'คีย์ออเดอร์ใหม่', 'เหตุผล',
            'dashboard ตอนนี้', 'ยอดใน dashboard', 'ผลเทียบ', 'พบส่งใหม่', 'ตรงกันด้วย', 'MC ใหม่', 'เลขออเดอร์ใหม่',
            'วันสร้าง MC ใหม่', 'สถานะ MC ใหม่', 'ยอด MC ใหม่', 'บิลใหม่นับใน dashboard', 'จำนวนพัสดุที่เจอ', 'MC อื่นที่เจอ', 'ผลตรวจที่อยู่']
    res = res[[k for k in keep if k in res.columns]].sort_values(['ผลตรวจที่อยู่', 'ชีตตีคืน'])
    summ = (res.groupby(['dashboard ตอนนี้', 'ผลตรวจที่อยู่']).agg(ใบ=('MC', 'size'), ยอด_dashboard=('ยอดใน dashboard', 'sum'))
            .round(0).reset_index())
    summ['dashboard ตอนนี้'] = summ['dashboard ตอนนี้'].str.split(':').str[0]
    summ = summ.groupby(['dashboard ตอนนี้', 'ผลตรวจที่อยู่'], as_index=False).sum()

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    out = OUT_DIR / f'resend_check_{dt.date.today():%Y-%m-%d}.xlsx'
    with pd.ExcelWriter(out, engine='openpyxl') as xw:
        for name, df in [('สรุป', summ), ('ตรวจส่งใหม่', res)]:
            df.to_excel(xw, sheet_name=name, index=False)
            ws = xw.sheets[name]
            ws.freeze_panes = 'A2'
            ws.auto_filter.ref = ws.dimensions
            for col in ws.columns:
                w = max(len(str(v.value or '')) for v in list(col)[:200])
                ws.column_dimensions[col[0].column_letter].width = min(max(10, w + 2), 50)
    print(out)
    print(summ.to_string(index=False))
    return out


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    main(sys.argv[1] if len(sys.argv) > 1 else None)
