"""All numbers for the weekly CRM deck (counts only, no customer data).
Usage: python deck_numbers.py [WEEK_START] [CUTOFF_DAY]   e.g. 2026-11-30 2026-12-03 = Mon–Thu only (same days compared)"""
import glob, json, os, re, sys
import duckdb, pandas as pd
sys.stdout.reconfigure(encoding='utf-8')
WS = sys.argv[1] if len(sys.argv) > 1 else '2026-11-30'
c = duckdb.connect(r'C:\Users\HP05\Downloads\data sec\private\warehouse\hylme.duckdb', read_only=True)
out = {}
last = c.sql('select max(order_date) from fct_orders').fetchone()[0]
if len(sys.argv) > 2:
    last = min(last, pd.Timestamp(sys.argv[2]).date())
CUT = str(last)
d = (pd.Timestamp(last) - pd.Timestamp(WS)).days
out['round'], out['last_day'], out['days_done'] = c.sql('select round from build_info').fetchone()[0], str(last), d
out['weekly'] = c.sql(f'''
    select strftime(date_trunc('week', order_date), '%d/%m') wk,
           count(*) filter (where datediff('day', date_trunc('week', order_date), order_date) <= {d}) orders,
           round(sum(sales_incl_vat) filter (where datediff('day', date_trunc('week', order_date), order_date) <= {d})) sales,
           round(sum(sales_incl_vat) filter (where is_returning and datediff('day', date_trunc('week', order_date), order_date) <= {d})) ret_sales
    from fct_orders where order_date >= date '{WS}' - interval 7 week and order_date <= date '{WS}' + 6
    group by date_trunc('week', order_date) order by date_trunc('week', order_date)''').df().to_dict('records')
out['channels'] = c.sql(f'''
    select channel, count(*) filter (where order_date >= date '{WS}') orders,
           round(sum(sales_incl_vat) filter (where order_date >= date '{WS}')) sales,
           round(sum(sales_incl_vat) filter (where order_date < date '{WS}')) prev
    from fct_orders where order_date between date '{WS}' - 7 and date '{WS}' + {d}
      and (order_date >= date '{WS}' or order_date <= date '{WS}' - 7 + {d})
    group by 1 order by sales desc nulls last''').df().fillna(0).to_dict('records')
out['products'] = c.sql(f'''select coalesce(i.product_short, i.product_name) product, sum(i.qty) qty, round(sum(i.line_incl_vat)) sales
    from fct_order_items i join fct_orders o using (order_id) where o.order_date between date '{WS}' and date '{CUT}' group by 1 order by sales desc limit 7''').df().to_dict('records')
k = c.sql(f'''select count(*) calls, count(*) filter (where talked) talked, count(*) filter (where outcome='won') won,
    coalesce(sum(won_amount),0) won_amt, count(*) filter (where outcome='noans') noans, count(*) filter (where outcome='lost') lost
    from fct_crm_calls where day between date '{WS}' and date '{CUT}' ''').fetchone()
out['calls'] = dict(zip(['calls', 'talked', 'won', 'won_amt', 'noans', 'lost'], k))
out['msgs'] = c.sql(f"select count(*) from fct_crm_messages where day between date '{WS}' and date '{CUT}' and outcome='sent'").fetchone()[0]
out['call_trend'] = c.sql(f'''select strftime(week,'%d/%m') wk, count(*) calls, count(*) filter (where talked) talked, count(*) filter (where outcome='won') won
    from fct_crm_calls where week >= date '{WS}' - interval 5 week and day <= date '{CUT}' group by week order by week''').df().to_dict('records')
for f in ['talkwhy', 'lostwhy', 'adh', 'res', 'tags', 'wonwhy']:
    out['ans_' + f] = c.sql(f'''select answer_full a, count(*) n from fct_crm_answers where field='{f}' and day between date '{WS}' and date '{CUT}'
                               group by 1 order by n desc limit 9''').df().to_dict('records')
out['followups'] = c.sql(f'''select count(*) filter (where kind='round') rounds, count(*) filter (where kind='round' and result='won') won,
    count(distinct lead_id) leads from fct_followups where day between date '{WS}' and date '{CUT}' ''').df().to_dict('records')[0]
# chats from the Pancake exports of the week
w0 = pd.Timestamp(WS).timestamp()
files = [f for f in glob.glob(r'C:\Users\HP05\Downloads\EXPORT_MESSAGE_*.xlsx') if w0 <= os.path.getmtime(f) < w0 + 8 * 86400 and os.path.getsize(f) < 10e6]
parts = []
for f in files:
    for name, df in pd.read_excel(f, sheet_name=None, dtype=str).items():
        parts.append(df)
m = pd.concat(parts).drop_duplicates('ID ข้อความ')
m['at'] = pd.to_datetime(m['แทรกที่'], dayfirst=True, errors='coerce')
m = m[(m['at'] >= pd.Timestamp(WS)) & (m['at'] < pd.Timestamp(CUT) + pd.Timedelta(days=1)) & (m['ลบออก'].astype(str).str.lower() != 'true')]
t = m.dropna(subset=['เนื้อหาข้อความ'])
TH = {'สนใจ / สั่งซื้อ': r'สั่ง|สนใจ|จอง|ซื้อ|cf', 'ราคา / โปร': r'ราคา|เท่าไร|เท่าไหร่|โปร|แถม|ส่วนลด', 'ปลายทาง / โอน': r'ปลายทาง|โอน|สลิป|cod',
      'จัดส่ง / ยังไม่ได้รับ': r'จัดส่ง|พัสดุ|ได้รับ|เลขพัสดุ|ขนส่ง', 'ทานคู่ยา / โรค': r'ยา|หมอ|ความดัน|เบาหวาน|ไต|ตับ|หัวใจ|ผลข้างเคียง|แพ้|ปลอดภัย|ตั้งครรภ์',
      'วิธีทาน / กี่เม็ด': r'ทานยังไง|กินยังไง|วิธีทาน|กี่เม็ด|ทานตอน|กินตอน|ก่อนนอน', 'ผลลัพธ์ / รีวิว': r'ดีขึ้น|เห็นผล|ได้ผล|รีวิว|ช่วยได้',
      'ยกเลิก / ปัญหา': r'ยกเลิก|แตก|ส่งผิด|ไม่ได้รับ|หมดอายุ'}
out['chats'] = {'messages': len(m), 'chats': int(m['ID การสนทนา (conversation_id)'].nunique()), 'files': len(files),
                'from': str(m['at'].min())[:16], 'to': str(m['at'].max())[:16],
                'themes': {k: int(t[t['เนื้อหาข้อความ'].str.contains(rx, case=False, regex=True)]['ID การสนทนา (conversation_id)'].nunique()) for k, rx in TH.items()}}
tags = m.drop_duplicates('ID การสนทนา (conversation_id)', keep='last')['แท็ก'].dropna().str.split(',').explode().str.strip()
out['chat_tags'] = tags[tags.isin(['ไม่เปิดอ่าน', 'อ่านไม่ตอบ', 'ทักซ้ำไม่ซื้อ', 'ติดตาม', 'ติดตาม2', 'ติดตาม3'])].value_counts().to_dict()
print(json.dumps(out, ensure_ascii=False, default=str, indent=1))
