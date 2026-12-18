// node tools/test_gosell.mjs — Export GoSell (owner 10 Dec 2026): ship Olive Oil through GoSell in the Pancake order-export layout
//   only GoSell products go in the file (mixed orders: GoSell lines only, rest ships from another warehouse) ·
//   orders show up on their real ship day (ship date in the internal note, else the order day) · the file holds only
//   ticked (confirmed) orders — GoSell ignores the status column · summary text for the operations team
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
let bad = 0;
const ok = (c, m) => { if (!c) { bad++; console.log('FAIL', m); } else console.log('ok  ', m); };
const i0 = html.indexOf('/* GOSELL START'), i1 = html.indexOf('/* GOSELL END */');
ok(i0 > 0 && i1 > i0, 'GoSell block present');
ok(i1 < html.indexOf('(async function init(){'), 'block defined before init (only declarations — the CRM runtime loads it)');
// the page's Thai ship-date pattern (same one the MC card uses)
const d0 = html.indexOf('const MC_TH_MONTHS = '), d1 = html.indexOf('// -> { date: Date, label:', d0);
ok(d0 > 0 && d1 > d0, 'MC ship-date pattern present');

// helpers the block uses from the page — simple stand-ins (the real ones are covered by their own tests)
const ctx = {
  isMarketplaceOrder: (l) => /shopee|mycloud/i.test(l['Lead Intro'] + ' ' + l['Source']),
  orderPayEdit: () => null,
  paymentMethod: (s) => /COD/.test(s) ? 'COD (เก็บเงินปลายทาง)' : /โอน/.test(s) ? 'โอนเงิน' : 'ไม่ระบุ',
  buildRecipientName: (l) => l['Lead Name'],
  cleanPhone: (p) => String(p || '').replace(/^\+66/, '0'),
  buildAddress: (a) => (a ? a['Address Line 1'] : ''),
  resolveProvince: (a) => ({ province: (a && a['Province']) || '', source: 'field' }),
  mcRepeatOf: () => null, mcRepKey: (n) => String(n || '').trim() || '(ไม่ระบุ)',
  isSkuApproved: (p) => p['Product Code'] !== 'HM-PRE-01',
  isPreorderItem: () => false,
  itemGross: (p) => p.__grossIncl, orderGross: (l) => l.__grossIncl,
  shortProductName: (s) => s, isMaskedText: (v) => /\*/.test(String(v)),
  fmtNum: (n) => Number(n || 0).toLocaleString('en-US'),
  lookupThaiZip: () => ({ sub: 'ตำบลจากตาราง', district: 'อำเภอจากตาราง' }),
};
vm.createContext(ctx);
try {
  vm.runInContext((html.slice(d0, d1) + html.slice(i0, i1)).replace(/^const /gm, 'var ')
    + '\nthis.B = buildGoSellRows; this.A = gosellAddrParts; this.S = gosellSource; this.X = gosellAoa; this.F = gosellFileRows; this.M = gosellMail; this.D = gosellNoteShipDate; this.ST = gosellStats; this.H = typeof gosellHoldRows === "function" ? gosellHoldRows : () => [];', ctx);
} catch (e) { bad++; console.log('FAIL block does not run:', e.message); }
if (typeof ctx.B !== 'function') { console.log(`${bad} FAILED`); process.exit(1); }

// ---- ship date from the internal note ----
ok(ctx.D('จัดส่ง 21 ธ.ค.', '2026-12-08') === '2026-12-21', 'จัดส่ง 21 ธ.ค. -> 2026-12-21');
ok(ctx.D('จัดส่งวันที่ 4 ม.ค. 70 (โทรก่อนจัดส่ง)', '2026-12-08') === '2027-01-04', 'Buddhist year 70 -> 2027');
ok(ctx.D('จัดส่ง 6 ม.ค.', '2026-12-08') === '2027-01-06', 'January typed in December = next year');
ok(ctx.D('ส่ง 10/12', '2026-12-08') === '2026-12-10', 'd/m form');
ok(ctx.D('รอคอนเฟิร์มวันจัดส่งอีกที', '2026-12-08') === '' && ctx.D('', '2026-12-08') === '', 'no date -> empty');

// ---- address parts ----
const a1 = ctx.A('99/1 ม.2, ทรัพย์ทวี/ Sap Thawi, บ้านนาเดิม, สุราษฎร์ธานี, 84240', 'สุราษฎร์ธานี');
ok(a1 && a1.sub === 'ทรัพย์ทวี' && a1.dist === 'บ้านนาเดิม', 'Pancake address -> sub-district / district, English part dropped: ' + JSON.stringify(a1));
const a2 = ctx.A('12 ซ.สุขุมวิท 1, แขวงคลองเตย, เขตคลองเตย, กรุงเทพมหานคร', 'กรุงเทพมหานคร');
ok(a2 && a2.sub === 'คลองเตย' && a2.dist === 'คลองเตย', 'no postcode + แขวง/เขต prefixes removed');
ok(ctx.A('บ้านเลขที่ 5 หมู่ 3 ไม่มีจุลภาค', 'เลย').sub === 'ตำบลจากตาราง', 'free text -> falls back to the Thai zip table');

// ---- source ----
ok(ctx.S('Facebook / Hylme') === 'Facebook / Hylme (100379779472465)', 'known page gets its page id like the Pancake export');
ok(ctx.S('Facebook / Hylme ครบจบเรื่องนอน') === 'Facebook / Hylme ครบจบเรื่องนอน', 'unknown page: name only');
ok(ctx.S('Facebook / Hylme (100379779472465)') === 'Facebook / Hylme (100379779472465)', 'id already there: unchanged');

// ---- orders (made-up customers), period = 10 Dec 2026 ----
const DAY = '2026-12-10';
const P = { has: (d) => d === DAY, last: DAY };
// every product ships through GoSell (owner 11 Dec 2026); before GOSELL_ALL_FROM only pre-order orders (owner 15 Dec 2026: MC held them,
// MC is no longer used) — the main cases run with the start moved back so 10 Dec is a normal "every product" day
const REAL_FROM = vm.runInContext('GOSELL_ALL_FROM', ctx);
vm.runInContext("GOSELL_ALL_FROM = '2026-12-01'", ctx);
const ADDR = (sub) => `1 ม.1, ${sub}, เมืองเลย, เลย, 42000`;
const lead = (id, intro, extra = {}) => ({ 'Lead ID': id, 'Lead Name': 'สมชาย ทดสอบ', 'Lead Intro': intro, Source: 'Pancake', 'Internal Notes': '', __pkSrc: 'Facebook / Hylme', __date: DAY, 'Current User Name': 'แอดมิน เอ', ...extra });
const item = (id, code, qty, unit, extra = {}) => ({ 'Lead ID': id, 'Product Code': code, 'Product Name': code, Quantity: qty, __unitList: unit, ...extra });
const cab = new Map();
const add = (id, sub) => cab.set(id, { contact: { Phone: '+66811111111' }, account: { 'Address Line 1': ADDR(sub), Province: 'เลย' } });
const leads = [
  lead('PK-101', 'Facebook, COD', { __cod: 1315, __disc: 135 }),                 // olive x3 COD with discount
  lead('PK-102', 'Facebook, โอน', { __cod: 0, __disc: 0 }),                       // olive x1 transfer
  lead('PK-103', 'Facebook, COD', { __cod: 1440, __disc: 0 }),                    // olive x2 + gluta x1 -> split
  lead('PK-104', 'Facebook, COD', { __cod: 990, __disc: 0 }),                     // gluta only -> not GoSell
  lead('PK-105', 'Facebook, COD', { __cod: 500, __disc: 0, 'Internal Notes': 'จัดส่ง 25 ธ.ค.' }),   // ordered today, ships 25 Dec
  lead('PK-106', 'Facebook', { __cod: 500, __disc: 0 }),                          // payment unknown
  lead('PK-107', 'Shopee', { __cod: 500, __disc: 0 }),                            // marketplace
  lead('PK-108', 'Facebook, COD', { __grossIncl: 950 }),                          // old row: no raw Pancake fields
  lead('PK-109', 'Facebook, COD', { __cod: 500, __disc: 0, __date: '2026-12-01', 'Internal Notes': 'จัดส่ง 10 ธ.ค.' }),   // ordered 1 Dec, due today
  lead('PK-110', 'Facebook, COD', { __cod: 500, __disc: 0, __date: '2026-12-09' }),                                       // yesterday, no date -> not today
  lead('PK-111', 'Facebook, COD', { __cod: 500, __disc: 0, 'Internal Notes': 'รอคอนเฟิร์มวันจัดส่งอีกที', 'Current User Name': 'ทีมโทร บี' }),  // today, no date yet
  lead('PK-112', 'Facebook, COD', { __cod: 500, __disc: 0, __date: '2026-11-20', 'Internal Notes': 'รอคอนเฟิร์มวันจัดส่งปลายเดือน' }),  // 20 days waiting for a date
  lead('PK-113', 'Facebook, COD', { __cod: 500, __disc: 0, __date: '2026-10-20', 'Internal Notes': 'รอคอนเฟิร์มวันจัดส่ง' }),           // 51 days: dropped
  lead('PK-114', 'Facebook, COD', { __cod: 500, __disc: 0, __date: '2026-12-02', 'Internal Notes': 'จัดส่ง 4 ม.ค.' }),                  // ordered before, ships later
];
leads.forEach((l, i) => add(l['Lead ID'], 'บ้าน' + i));
const products = [
  item('PK-101', 'HM-OL-01', 3, 450), item('PK-102', 'HM-OL-01', 1, 450),
  item('PK-103', 'HM-OL-01', 2, 450), item('PK-103', 'HM-GC-01', 1, 490),
  item('PK-104', 'HM-GC-01', 1, 490), item('PK-105', 'HM-OL-01', 1, 450),
  item('PK-106', 'HM-OL-01', 1, 450), item('PK-107', 'HM-OL-01', 1, 450),
  item('PK-108', 'HM-OL-01', 2, undefined, { __grossIncl: 950 }),
  item('PK-109', 'HM-OL-01', 1, 450), item('PK-110', 'HM-OL-01', 1, 450), item('PK-111', 'HM-OL-01', 1, 450),
  item('PK-112', 'HM-OL-01', 1, 450), item('PK-113', 'HM-OL-01', 1, 450), item('PK-114', 'HM-OL-01', 2, 450),
];
delete products.find((p) => p['Lead ID'] === 'PK-108').__unitList;
const b = ctx.B(leads, products, cab, null, P);
const row = (id) => b.rows.find((r) => r.leadId === id);
const ids = (rs) => [...new Set(rs.map((r) => r.leadId))].join();
ok(ids(b.rows) === 'PK-101,PK-102,PK-103,PK-104,PK-108,PK-109,PK-111,PK-112', 'rows for 10 Dec: ' + ids(b.rows));
let r = row('PK-101');
ok(r.orderNo === 101 && r.confirmed && r.status === 'ยืนยันแล้ว' && r.unit === 450 && r.qty === 3 && r.disc === 135 && r.cod === 1315, 'COD order: Pancake price, discount and COD');
ok(r.product === 'Hylme Organic Extra Virgin Olive Oil' && r.sku === 'HM-OL-01' && r.source === 'Facebook / Hylme (100379779472465)', 'product name / code / source');
ok(r.phone === '0811111111' && r.sub === 'บ้าน0' && r.dist === 'เมืองเลย' && r.province === 'เลย', 'phone cleaned, address split');
ok(row('PK-102').cod === 0, 'transfer -> COD 0');
r = row('PK-103');
ok(r && r.qty === 2 && b.rows.filter((x) => x.leadId === 'PK-103').length === 2 && b.nSplit === 0, 'mixed order ships whole');
ok(r.cod === 1440 && !/แยกส่ง/.test(r.notes), 'mixed order: whole COD, no split note: ' + r.cod);
ok(row('PK-104') && !row('PK-107'), 'every product is in the card / marketplace is not');
ok(!row('PK-106') && b.skipped.some((s) => s.leadId === 'PK-106'), 'payment unknown -> skipped and listed');
r = row('PK-108');
ok(r && r.unit === 475 && r.disc === 0 && r.cod === 950, 'old rows without Pancake fields: price from the order total, COD = order total');
// ship day
ok(!row('PK-105') && b.later.map((x) => x.leadId).join() === 'PK-105,PK-114' && b.later[0].shipDate === '2026-12-25', 'scheduled after today -> นัดส่งตามวัน (also ones ordered before today), sorted by ship date');
ok(b.later[0].fromPeriod && !b.later[1].fromPeriod && b.later[1].units === 2 && b.later[1].cod === 500, 'later list keeps order day / units / COD');
r = row('PK-109');
ok(r && r.confirmed && r.scheduled && r.shipNote === 'จัดส่งวันที่ 10/12/2569' && /นัดส่ง 10 ธ\.ค\. \(สั่ง 1 ธ\.ค\.\)/.test(r.notes), 'ordered 1 Dec for today -> today, ticked, ship note: ' + (r && r.notes));
ok(!row('PK-110'), "yesterday's order without a date is yesterday's work");
r = row('PK-111');
ok(r && !r.confirmed && r.group === 'nodate' && r.noDate && !r.notes.includes('⛔'), '"จัดส่ง" without a date -> รอนัดวันส่ง, no ⛔ text in the notes');
ok(row('PK-112') && row('PK-112').group === 'nodate' && !row('PK-112').fromPeriod, 'waiting for a date stays visible for 30 days after the order day');
ok(!row('PK-113') && !b.later.some((x) => x.leadId === 'PK-113'), 'after 30 days it drops off');
ok(['PK-101', 'PK-102', 'PK-103', 'PK-104', 'PK-108', 'PK-109'].every((id) => row(id).group === 'ship'), 'ticked orders are in group ship');
ok(b.nHold === 2 && b.nCarried === 1, 'counts: 2 not ticked, 1 carried in');
ok(b.rows.every((x) => !/⛔/.test(x.notes)), 'no ⛔ label in any note (the file only has ticked orders)');

// ---- the file: ticked orders only, numbered 1..N ----
const file = ctx.F(b.rows);
ok(ids(file) === 'PK-101,PK-102,PK-103,PK-104,PK-108,PK-109' && file.map((x) => x.seq).join() === '1,2,3,3,4,5,6', 'file = ticked orders, numbered 1..N');
const ov = { 'PK-111': true, 'PK-101': false };
const b3 = ctx.B(leads, products, cab, null, P, (id) => ov[id]);
const r3 = (id) => b3.rows.find((x) => x.leadId === id);
ok(r3('PK-111').confirmed && r3('PK-111').group === 'ship', 'moved to ship -> confirmed');
ok(!r3('PK-101').confirmed && r3('PK-101').group === 'review' && r3('PK-101').why === 'ติ๊กออกเอง', 'unticked -> ต้องตรวจ "ติ๊กออกเอง"');
ok(ids(ctx.F(b3.rows)) === 'PK-102,PK-103,PK-104,PK-108,PK-109,PK-111', 'file follows the ticks');
const rv = ctx.B(leads, products, cab, null, P, () => undefined).rows;
ok(rv.find((x) => x.leadId === 'PK-111').group === 'nodate', 'back to default -> รอนัดวันส่ง again');

// ---- rep filter ----
const b5 = ctx.B(leads, products, cab, null, P, null, (rep) => rep !== 'ทีมโทร บี');
ok(!b5.rows.some((x) => x.leadId === 'PK-111') && b5.repCounts['ทีมโทร บี'] === 1 && b5.repCounts['แอดมิน เอ'] >= 6, 'rep filter drops the order, counts still list every rep');

// ---- operations summary ----
const st = ctx.ST(b);
ok(st.inPeriod === 8 && st.ship === 6 && st.shipUnits === 11 && st.carried === 1, 'stats: in 8 (101,102,103,104,105,106,108,111), ship 6 / 11 units, 1 carried in: ' + JSON.stringify({ i: st.inPeriod, s: st.ship, u: st.shipUnits, c: st.carried }));
ok(st.review.length === 0 && st.nodate.length === 2 && st.later.length === 2, 'stats: review 0, waiting for date 2, scheduled 2');
// summary = an e-mail to the operations team (owner 16 Dec 2026): subject + body, totals only
const MF = { from: DAY, to: DAY, shipFile: 'SHIP.xlsx', holdFile: 'HOLD.xlsx' };
const mail = ctx.M(b, MF), txt = mail.body;
ok(mail.subject === '[HYLME] ส่งของ GoSell 10 ธ.ค. 2569 — ส่ง 6 ออเดอร์ / ยังไม่ส่ง 5', 'mail subject: ' + mail.subject);
ok(txt.startsWith('เรียน ทีม Operation\n\nรบกวนจัดส่งออเดอร์ GoSell ของวันพฤหัสบดีที่ 10 ธ.ค. 2569') && txt.endsWith('ขอบคุณครับ'), 'greeting, weekday, sign-off');
ok(/■ ส่งเลย 6 ออเดอร์ \(11 ชิ้น\)\nไฟล์แนบ: SHIP\.xlsx/.test(txt) && /ถึงวันนัดส่งแล้ว 1 ออเดอร์/.test(txt) && /Hylme Organic Extra Virgin Olive Oil: 9 ชิ้น/.test(txt), 'ship part: orders, units per product, file name');
ok(/■ ยังไม่ส่ง 5 ออเดอร์[^\n]*\nไฟล์แนบ: HOLD\.xlsx — ไว้ดูเท่านั้น อย่านำเข้า GoSell/.test(txt) && /รอลูกค้านัดวันส่ง: 2 /.test(txt) && /นัดส่งวันหลัง: 2 ออเดอร์(\n|$)/.test(txt) && /ไม่รู้ว่า COD หรือโอน รอตรวจ: 1/.test(txt), 'hold part: ' + txt.split('■')[2]);
ok(!/สมชาย|081111/.test(txt), 'no customer name or phone in the mail');
ok(/- ติ๊กออกเอง: 1 ออเดอร์/.test(ctx.M(b3, MF).body), 'unticked order listed with its reason');
ok(/นัดส่งวันหลัง: 2 ออเดอร์ \(7 วันข้างหน้า: 25 ธ\.ค\. = 1\)/.test(ctx.M(b, { ...MF, to: '2026-12-20' }).body), 'dates only for the next 7 days');
const mE = ctx.M({ ...b, rows: [], later: [], skipped: [] }, { ...MF, gift: true });
ok(/ไม่มีออเดอร์ กระเช้า 1,590 \(messenger\) ที่ต้องส่ง/.test(mE.body) && !/ไฟล์แนบ/.test(mE.body), 'nothing to ship: says so, no file named');

// ---- file layout ----
const aoa = ctx.X(file);
ok(aoa.every((x) => x.length === 33), 'every row has the 33 columns of the template');
const H = vm.runInContext('GOSELL_HEADERS', ctx);
ok(H.length === 33 && H[0] === 'ลำดับตัวเลข' && H[20] === 'หมายเหตุภายใน' && H[31] === 'COD', 'header order matches the Pancake layout');
const r101 = aoa.find((x) => x[1] === 101), r109 = aoa.find((x) => x[1] === 109);
ok(r101[H.indexOf('ส่วนลด')] === 135 && r101[H.indexOf('COD')] === 1315 && r101[H.indexOf('ตำบล/แขวง')] === 'บ้าน0' && r101[H.indexOf('รหัสรุ่น')] === 'Hylme Organic Extra Virgin Olive Oil', 'values land in the right columns');
ok(r109[H.indexOf('บันทึกการจัดส่ง')] === 'จัดส่งวันที่ 10/12/2569' && r109[H.indexOf('สถานะ')] === 'ยืนยันแล้ว', 'บันทึกการจัดส่ง / สถานะ columns');

// ---- mixed order with a bill discount: the whole discount on the first line ----
const b4 = ctx.B([lead('PK-301', 'Facebook, COD', { __cod: 2370, __disc: 400 })], [item('PK-301', 'HM-OL-01', 4, 450), item('PK-301', 'HM-GT-01', 2, 490)], new Map([['PK-301', cab.get('PK-101')]]), null, P);
ok(b4.rows.length === 2 && b4.rows[0].disc === 400 && b4.rows[1].disc === 0, 'whole bill discount on the first line: ' + b4.rows[0].disc);

// ---- every product (owner 11 Dec 2026: the file uploaded that day = orders of 10 Dec): ship day on/after GOSELL_ALL_FROM -> whole order ----
ok(REAL_FROM === '2026-12-10', 'all products from orders of 10 Dec 2026: ' + REAL_FROM);
vm.runInContext("GOSELL_ALL_FROM = '2026-12-11'", ctx);   // same cases as before, on 11 Dec
const cab11 = (ids) => new Map(ids.map((id) => [id, cab.get('PK-101')]));
const D11 = '2026-12-11', P11 = { has: (d) => d === D11, last: D11 };
const L11 = [
  lead('PK-501', 'Facebook, COD', { __cod: 1440, __disc: 0, __date: D11 }),                                   // olive x2 + gluta x1
  lead('PK-502', 'Facebook, COD', { __cod: 990, __disc: 0, __date: D11 }),                                    // gluta only
  lead('PK-503', 'Facebook, COD', { __cod: 1440, __disc: 0, __date: '2026-12-05', 'Internal Notes': 'จัดส่ง 11 ธ.ค.' }),   // ordered before, ships 11 Dec
  lead('PK-504', 'Facebook, COD', { __cod: 1440, __disc: 0, __date: '2026-12-09', 'Internal Notes': 'รอคอนเฟิร์มวันจัดส่ง' }),  // waiting for a date
  lead('PK-505', 'Facebook, COD', { __cod: 990, __disc: 0, __date: D11 }),                                    // one line has no product code
];
const I11 = [
  item('PK-501', 'HM-OL-01', 2, 450), item('PK-501', 'HM-GC-01', 1, 490), item('PK-502', 'HM-GC-01', 1, 490),
  item('PK-503', 'HM-OL-01', 2, 450), item('PK-503', 'HM-GC-01', 1, 490),
  item('PK-504', 'HM-OL-01', 2, 450), item('PK-504', 'HM-GC-01', 1, 490),
  item('PK-505', 'HM-GC-01', 1, 490), { 'Lead ID': 'PK-505', 'Product Code': '', 'Product Name': 'ของแถมไม่มีรหัส', Quantity: 1 },
];
const b11 = ctx.B(L11, I11, cab11(L11.map((l) => l['Lead ID'])), null, P11);
const r11 = (id) => b11.rows.filter((x) => x.leadId === id);
ok(r11('PK-501').map((x) => x.sku).join() === 'HM-OL-01,HM-GC-01' && b11.nSplit === 0 && !/แยกส่ง/.test(r11('PK-501')[0].notes), 'mixed order ships whole: both lines, no split note');
ok(r11('PK-501')[0].cod === 1440 && r11('PK-501')[1].cod === 0 && r11('PK-501')[0].ship === 50, 'whole-order COD on the first line, shipping = 1440 - 1390 = 50: ' + r11('PK-501')[0].ship);
ok(r11('PK-501')[1].product === 'HM-GC-01' && r11('PK-501')[0].product === 'Hylme Organic Extra Virgin Olive Oil', 'product name: known name, else the Pancake product name');
ok(r11('PK-502').length === 1 && r11('PK-502')[0].confirmed, 'order without olive is in the card now');
ok(r11('PK-503').length === 2 && r11('PK-503')[0].scheduled, 'ordered before 11 Dec, ships 11 Dec -> whole order');
ok(r11('PK-504').length === 2 && r11('PK-504')[0].group === 'nodate', 'waiting for a ship date (not shipped yet) -> whole order');
ok(b11.flagged.some((f) => f.leadId === 'PK-505' && /ไม่มีรหัสสินค้า/.test(f.notes) && /ของแถมไม่มีรหัส/.test(f.notes)) && /ไม่มีรหัสสินค้า/.test(r11('PK-505')[0].notes), 'line without a product code is called out (not silently dropped)');
// ---- one order, 2 products (owner 11 Dec 2026: GoSell imported PK with Daily Oils + Gluta as 2 orders) ----
// like Pancake's own export: the 1st row carries the order, the next rows only the product columns
{ const A2 = ctx.X(ctx.F(r11('PK-501'))), PROD = ['สินค้า', 'รหัสสินค้า', 'รหัสรุ่น', 'จำนวน', 'ราคาต่อหน่วย'].map((h) => H.indexOf(h));
  ok(A2.length === 2 && A2[0][H.indexOf('รหัสคำสั่งซื้อ')] === r11('PK-501')[0].orderNo && A2[0][H.indexOf('หมายเลขโทรศัพท์')] && A2[0][H.indexOf('COD')] === 1440, '1st row = the whole order');
  ok(A2[1].every((v, i) => PROD.includes(i) ? v !== '' && v != null : v === '' || v == null), '2nd row = product columns only (no seq / order code / customer / COD): ' + JSON.stringify(A2[1]));
  ok(A2[1][H.indexOf('รหัสสินค้า')] === 'HM-GC-01' && A2[1][H.indexOf('จำนวน')] === 1 && A2[1][H.indexOf('ราคาต่อหน่วย')] === 490, '2nd row keeps its product, quantity and price');
  const A1 = ctx.X(ctx.F(r11('PK-502')));
  ok(A1.length === 1 && A1[0][H.indexOf('รหัสคำสั่งซื้อ')] === r11('PK-502')[0].orderNo, 'one-product order unchanged'); }
ok(b11.scope === 'ทุกสินค้า' && b.scope === 'ทุกสินค้า', 'scope label: ทุกสินค้า: ' + b11.scope);
ok(b11.scope === 'ทุกสินค้า', 'scope says ทุกสินค้า');
ok(b11.rows.filter((x) => x.first).every((x) => { const o = b11.rows.filter((y) => y.leadId === x.leadId); return o.reduce((a, y) => a + y.unit * y.qty, 0) - x.disc + x.ship === x.cod; }), 'GoSell total = COD for whole orders');
const b10 = ctx.B([lead('PK-506', 'Facebook, COD', { __cod: 1440, __disc: 0 })], [item('PK-506', 'HM-OL-01', 2, 450), item('PK-506', 'HM-GC-01', 1, 490)], cab11(['PK-506']), null, P);
ok(b10.rows.length === 0, 'days before the start: already shipped (MC / GoSell) -> not in the card');
vm.runInContext('GOSELL_ALL_FROM = ' + JSON.stringify(REAL_FROM), ctx);   // the real start date
const D9 = '2026-12-09', P9 = { has: (d) => d === D9, last: D9 };
const b10r = ctx.B([lead('PK-507', 'Facebook, COD', { __cod: 1440, __disc: 0 })], [item('PK-507', 'HM-OL-01', 2, 450), item('PK-507', 'HM-GC-01', 1, 490)], cab11(['PK-507']), null, P);
ok(b10r.rows.length === 2 && b10r.nSplit === 0 && b10r.scope === 'ทุกสินค้า', 'real rule: the 10 Dec tab has every product (mixed order whole)');
const b9 = ctx.B([lead('PK-508', 'Facebook, COD', { __cod: 1440, __disc: 0, __date: D9 })], [item('PK-508', 'HM-OL-01', 2, 450), item('PK-508', 'HM-GC-01', 1, 490)], cab11(['PK-508']), null, P9);
ok(b9.rows.length === 0 && b9.scope === 'เฉพาะออเดอร์พรีออเดอร์ (ก่อน 10 ธ.ค.)', 'real rule: 9 Dec is done except pre-orders: ' + b9.scope);
// ---- MC era (owner 18 Dec 2026: PK-11753 of 7 Dec never shipped): orders before the start are listed as 'mc', not in the file, move = ship whole ----
ok(b9.mc.length === 1 && b9.mc[0].leadId === 'PK-508' && b9.mc[0].cod === 1440 && b9.mc[0].items.join() === 'HM-OL-01 × 2,HM-GC-01 × 1', 'MC era order is listed with its items and COD');
ok(ctx.ST(b9).mc.length === 1 && ctx.F(b9.rows).length === 0, 'MC era order is counted but not in the file');
const b9m = ctx.B([lead('PK-508', 'Facebook, COD', { __cod: 1440, __disc: 0, __date: D9 })], [item('PK-508', 'HM-OL-01', 2, 450), item('PK-508', 'HM-GC-01', 1, 490)], cab11(['PK-508']), null, P9, (id) => (id === 'PK-508' ? true : undefined));
ok(b9m.mc.length === 0 && ctx.F(b9m.rows).length === 2 && b9m.rows[0].confirmed && b9m.rows[0].cod === 1440 && /ช่วง MC/.test(b9m.rows[0].notes), 'moved by hand -> whole order in the file, note says MC era: ' + b9m.rows[0].notes);
const b9g = ctx.B([lead('PK-509', 'Facebook, COD', { __cod: 1440, __disc: 0, __date: D9 })], [item('PK-509', 'HM-OL-01', 2, 450)], cab11(['PK-509']), null, P9, () => true, null, undefined, () => 'cancelled');
ok(b9g.mc.length === 0 && b9g.gone.length === 1 && ctx.F(b9g.rows).length === 0, 'cancelled MC era order: never in the file even when moved');
ok(ctx.B([lead('PK-510', 'Facebook, COD', { __cod: 1440, __disc: 0, __date: D9 })], [item('PK-510', 'HM-OL-01', 2, 450)], cab11(['PK-510']), null, P11).mc.length === 0, 'MC era order outside the chosen days: not listed');
// ---- by order day (owner 18 Dec 2026, MC style: "no scheduled days, I handle those myself") ----
vm.runInContext("GOSELL_ALL_FROM = '2026-12-01'", ctx);
{ const D = '2026-12-17', PO = { has: (d) => d === D, first: D, last: D, byOrderDay: true }, PS = { has: (d) => d === D, first: D, last: D };
  const LS = [lead('PK-701', 'Facebook, COD', { __cod: 990, __disc: 0, __date: D }), lead('PK-702', 'Facebook, COD', { __cod: 990, __disc: 0, __date: D, 'Internal Notes': 'จัดส่ง 21 ธ.ค.' }),
    lead('PK-703', 'Facebook, COD', { __cod: 990, __disc: 0, __date: '2026-12-11', 'Internal Notes': 'จัดส่ง 17 ธ.ค.' }), lead('PK-704', 'Facebook, COD', { __cod: 990, __disc: 0, __date: '2026-12-12', 'Internal Notes': 'จัดส่ง 25 ธ.ค.' }),
    lead('PK-705', 'Facebook, COD', { __cod: 990, __disc: 0, __date: '2026-12-10', 'Internal Notes': 'รอคอนเฟิร์มวันจัดส่ง' })];
  const IS = LS.map((l) => item(l['Lead ID'], 'HM-OL-01', 2, 450)), cabS = cab11(LS.map((l) => l['Lead ID']));
  const bo = ctx.B(LS, IS, cabS, null, PO), bs = ctx.B(LS, IS, cabS, null, PS), on = (b) => ids(ctx.F(b.rows));
  ok(on(bo) === 'PK-701' && on(bs) === 'PK-701,PK-703', 'by order day: only orders of that day ship, a scheduled one due today does not come in: ' + on(bo));
  const r702 = bo.rows.find((x) => x.leadId === 'PK-702' && x.first);
  ok(r702 && !r702.confirmed && /นัดส่ง 21 ธ.ค. \(จัดการเอง\)/.test(r702.why), 'scheduled order of that day: held, not in the file: ' + (r702 && r702.why));
  ok(bo.later.length === 0 && bs.later.length === 2 && !bo.rows.some((x) => ['PK-703', 'PK-704', 'PK-705'].includes(x.leadId)), 'by order day: older scheduled / waiting orders are not pulled into the day'); }
vm.runInContext("GOSELL_ALL_FROM = '2026-12-01'", ctx);

// ---- pre-orders before GOSELL_ALL_FROM (owner 15 Dec 2026): MC held them (MC no longer used) -> whole order, held until the product is ticked ----
vm.runInContext('GOSELL_ALL_FROM = ' + JSON.stringify(REAL_FROM), ctx);
const stubPre = ctx.isPreorderItem, stubOk = ctx.isSkuApproved;
let pevoOn = false;
ctx.isPreorderItem = (p) => String(p['Product Code']).toUpperCase() === 'HM-PEVO-01';
ctx.isSkuApproved = (p) => (String(p['Product Code']).toUpperCase() === 'HM-PEVO-01' ? pevoOn : true);
const PR = { has: (d) => d >= '2026-11-07' && d <= '2026-12-15', first: '2026-11-07', last: '2026-12-15' };
const LP = [
  lead('PK-601', 'Facebook, COD', { __cod: 990, __disc: 0, __date: '2026-11-07' }),   // pocket x1 + olive x1, 38 days before the range end
  lead('PK-602', 'Facebook, COD', { __cod: 500, __disc: 0, __date: '2026-11-20' }),   // olive only, before the start: shipped by MC
  lead('PK-603', 'Facebook, โอน', { __cod: 0, __disc: 0, __date: '2026-12-12' }),    // pocket after the start
];
const IP = [item('PK-601', 'HM-PEVO-01', 1, 490), item('PK-601', 'HM-OL-01', 1, 450), item('PK-602', 'HM-OL-01', 1, 450), item('PK-603', 'HM-PEVO-01', 2, 490)];
const cabP = cab11(LP.map((l) => l['Lead ID']));
let bp = ctx.B(LP, IP, cabP, null, PR);
const rpo = (id) => bp.rows.filter((x) => x.leadId === id);
ok(rpo('PK-601').length === 2 && rpo('PK-602').length === 0 && rpo('PK-603').length === 1, 'range 7 Nov - 15 Dec: pre-order order before the start = whole order; olive-only before the start = not in the card');
ok(!rpo('PK-601')[0].confirmed && rpo('PK-601')[0].why === 'จอง HM-PEVO-01' && !rpo('PK-603')[0].confirmed && rpo('PK-603')[0].group === 'review', 'pocket not ticked -> held with the product name: ' + rpo('PK-601')[0].why);
ok(ctx.F(bp.rows).length === 0, 'held orders are not in the file');
pevoOn = true;
bp = ctx.B(LP, IP, cabP, null, PR);
ok(ids(ctx.F(bp.rows)) === 'PK-601,PK-603' && ctx.F(bp.rows).length === 3 && rpo('PK-601')[0].cod === 990, 'pocket ticked -> both orders, whole (pocket + olive), one file');
ok(bp.scope === 'ทุกสินค้า (ก่อน 10 ธ.ค. เฉพาะพรีออเดอร์)', 'scope label for a range across the start: ' + bp.scope);
const bn = ctx.B([lead('PK-604', 'Facebook, COD', { __cod: 980, __disc: 0, __date: '2026-11-08', 'Internal Notes': 'จัดส่งเมื่อสินค้าเข้า' })], [item('PK-604', 'HM-PEVO-01', 2, 490)], cab11(['PK-604']), null, PR);
ok(bn.rows.length === 1 && bn.rows[0].group === 'nodate', 'waiting for a date, order day inside the range -> listed even after 30 days');
ctx.isPreorderItem = stubPre; ctx.isSkuApproved = stubOk;
vm.runInContext("GOSELL_ALL_FROM = '2026-12-01'", ctx);

// ---- shipping fee column (10 Dec: GoSell added its own ฿50 per bottle -> 2 bottles showed 1,000 instead of 990) ----
const SHIP = H.findIndex((h) => h.startsWith('ค่าขนส่งเก็บจาก'));
ok(SHIP === 29, 'shipping-fee column is column 30: ' + SHIP);
const cabS = (ids) => new Map(ids.map((id) => [id, cab.get('PK-101')]));
const bs = ctx.B([
  lead('PK-401', 'Facebook, COD', { __cod: 990, __disc: 0 }),                       // 2 bottles 900 + shipping 90
  lead('PK-402', 'Facebook, โอน', { __cod: 0, __disc: 0, __grossIncl: 500 }),        // transfer: 1 bottle 450 + shipping 50
  lead('PK-403', 'Facebook, COD', { __cod: 2430, __disc: 270 }),                    // 6 bottles, free shipping
], [item('PK-401', 'HM-OL-01', 2, 450), item('PK-402', 'HM-OL-01', 1, 450), item('PK-403', 'HM-OL-01', 6, 450)], cabS(['PK-401', 'PK-402', 'PK-403']), null, P);
const rs = (id) => bs.rows.find((x) => x.leadId === id);
ok(rs('PK-401').ship === 90 && rs('PK-402').ship === 50 && rs('PK-403').ship === 0, 'shipping = what the customer pays - items after discount: ' + ['PK-401', 'PK-402', 'PK-403'].map((id) => rs(id).ship).join());
ok(bs.rows.every((x) => x.unit * x.qty - x.disc + x.ship === (x.cod || ({ 'PK-402': 500 })[x.leadId])), 'GoSell total (price x qty - discount + shipping) = the amount the customer pays');
const aoaS = ctx.X(ctx.F(bs.rows));
ok(aoaS.find((x) => x[1] === 401)[SHIP] === 90 && aoaS.find((x) => x[1] === 403)[SHIP] === 0, 'shipping lands in column 30, free shipping is written as 0 (not left blank)');
ok(row('PK-101').ship === 100 && row('PK-103').ship === 50 && row('PK-108').ship === 0, 'existing orders: 1315-1215=100, whole mixed order 1440-1390=50, old rows 0');

// ---- multi-line: discount / COD only on the first line, one number ----
const b2 = ctx.B([lead('PK-201', 'Facebook, COD', { __cod: 900, __disc: 0 })], [item('PK-201', 'HM-OL-01', 1, 450), item('PK-201', 'HM-OL-01', 1, 450)], new Map([['PK-201', cab.get('PK-101')]]), null, P);
ok(b2.rows.length === 2 && b2.rows[0].cod === 900 && b2.rows[1].cod === 0 && b2.rows[1].disc === 0 && b2.rows[1].ship === 0 && b2.rows[1].seq === 1, 'second line of an order: same number, COD/discount 0');
ok(ctx.F(b2.rows).every((x) => x.seq === 1), 'multi-line order keeps one number in the file');

// ---- converter keeps the raw Pancake values ----
ok(/\.\.\.pkRawNum\(head, 'COD', '__cod'\), \.\.\.pkRawNum\(head, 'ส่วนลด', '__disc'\)/.test(html) && /'__pkSrc': /.test(html), 'Pancake converter keeps COD / discount / source on the order');
ok(/\.\.\.pkRawNum\(r, 'ราคาต่อหน่วย', '__unitList'\)/.test(html), 'Pancake converter keeps the unit price on the line');
const pk = html.slice(html.indexOf('/* ==================== PANCAKE IMPORT'), html.indexOf('/* ==================== MYCLOUD (MC) EXPORT CONVERTER'));
ok(/function pkRawNum\(/.test(pk), 'pkRawNum lives in the PANCAKE IMPORT block (the sync runs only that block)');
const c2 = {}; vm.createContext(c2);
vm.runInContext(pk.slice(pk.indexOf('function pkField('), pk.indexOf('function pkInternalNotes(')) + ';this.R = pkRawNum;', c2);
ok(JSON.stringify(c2.R({ COD: 0 }, 'COD', '__cod')) === '{"__cod":0}' && JSON.stringify(c2.R({}, 'COD', '__cod')) === '{}', 'COD 0 kept, missing column left out');

// ---- cancelled / deleted in Pancake (owner 16 Dec 2026): never in the ship file, even when ticked; listed in the HOLD file ----
{
  const ls = [lead('PK-901', 'Facebook, COD', { __cod: 1390, __disc: 0 }), lead('PK-902', 'Facebook, COD', { __cod: 1390, __disc: 0 }), lead('PK-903', 'Facebook, COD', { __cod: 1390, __disc: 0, 'Internal Notes': 'จัดส่ง 21 ธ.ค.' })];
  const its = ls.map((l) => item(l['Lead ID'], 'HM-OL-01', 4, 347.5)), gone = { 'PK-901': 'missing', 'PK-903': 'cancelled' };
  ls.forEach((l) => add(l['Lead ID'], 'นาอ้อ'));
  const b = ctx.B(ls, its, cab, null, P, () => true, null, undefined, (id) => gone[id]);
  ok([...new Set(ctx.F(b.rows).map((r) => r.leadId))].join() === 'PK-902', 'gone orders are out of the ship file even when ticked');
  const st = ctx.ST(b), h = ctx.H(b);
  ok(st.ship === 1 && st.gone.length === 2 && st.later.length === 0 && st.inPeriod === 3, 'counted on their own: ' + JSON.stringify([st.ship, st.gone.length, st.later.length, st.inPeriod]));
  ok(h.length === 2 && h.every((r) => r.notes.startsWith('⛔ ห้ามส่ง: ')) && /ลบ/.test(h[0].notes) && /ยกเลิก/.test(h[1].notes), 'HOLD file says do not ship + why: ' + h.map((r) => r.notes).join(' | '));
  const m = ctx.M(b, { from: DAY, to: DAY, gift: false, shipFile: 'a.xlsx', holdFile: 'b.xlsx' });
  ok(/ยังไม่ส่ง 2 ออเดอร์/.test(m.body) && /ยกเลิก \/ ลบใน Pancake แล้ว: 2 ออเดอร์/.test(m.body), 'mail lists them, total = HOLD file');
}

// ---- page wiring: workspace in the Operation page (menu "returns") ----
for (const id of ['gosellCard', 'gosellSub', 'gosellSummary', 'gosellRepFilter', 'gosellSkuFilter', 'gosellPreviewWrap', 'gosellBarText', 'btnExportGoSell', 'gsFrom', 'gsTo', 'gsShowShip', 'gsShowHold', 'gsOpsCopy', 'opsSeg', 'opsShip'])
  ok(html.includes(`id="${id}"`), 'element #' + id);
const rp = html.indexOf('<div id="returnsPage">'), bk = html.indexOf('<div id="backendBody"');
ok(rp > 0 && html.indexOf('id="gosellCard"') > rp && html.indexOf('id="rtBody"') > html.indexOf('id="gosellCard"'), 'GoSell workspace sits in the Operation page, before the returns report');
ok(!html.slice(bk, html.indexOf('<div id="backendSlot">')).includes('gosellCard'), 'no GoSell card left in the back office');
ok(!html.includes('btnExportGoSellWait') && !html.includes('btnGoSellFlagged'), 'old buttons gone');
ok(/data-page="returns"[^>]*>[\s\S]{0,600}?Operation\r?\n\s*<\/button>/.test(html), 'menu item renamed to Operation');
ok(/renderReturnsPage\(\)\{[\s\S]{0,200}renderGoSellCard\(\)/.test(html), 'opening the page renders the workspace');
ok(/^gosellWire\(\);$/m.test(html), 'listeners wired once at load');
const mcBody = html.slice(html.indexOf('function renderMcCard(){'), html.indexOf('/* GOSELL CARD START'));
ok(/renderGoSellCard\(\);\s*\}\s*$/.test(mcBody), 'refreshes with the MC card (data reload)');
ok(/buildGoSellRows\(DATA\.historyLeads/.test(html), 'workspace reads all orders (scheduled ones come back on their date)');
ok(/data-gsoff=/.test(html) && /data-gsmove=/.test(html) && /gosellSetConfirm\(/.test(html), 'untick / move-to-ship controls');
ok(/localStorage\.setItem\(GOSELL_CONFIRM_KEY/.test(html), 'ticks remembered on this device');
ok(/HylmeVault\.isLocked\(\)/.test(html.slice(html.indexOf('function exportGoSell(')).slice(0, 400)), 'staff login (masked data) cannot download the file');
ok(/gosellExcludedReps\.has\(r\)/.test(html), 'own rep filter');
ok(/writeText\(GOSELL_MAIL\[part\]\)/.test(html) && html.includes('id="gsOpsSubject"'), 'copy buttons for the mail subject and body');
ok(!/_Olive\.xlsx/.test(html) && /gosellSub'\)\.textContent = gift \?[\s\S]{0,200}: `\$\{label\} · \$\{b\.scope\}/.test(html), 'card label = range + scope (no fixed "Olive")');
// ---- MC-style card (owner 15 Dec 2026): own date range, product ticks ship / hold, remembered on this device ----
ok(/\{ has: d => d >= from && d <= to, first: from, last: to[,}]/.test(html), 'card reads a date range (from..to), not one day');
ok(/data-gssku=/.test(html) && /mcApproval\[t\.dataset\.gssku\] = t\.checked; gosellSaveSku\(\)/.test(html), 'product ticks set ship / hold and are saved');
ok(/localStorage\.getItem\(GOSELL_SKU_KEY\)/.test(html), 'product ticks loaded back on this device');
ok(/data-gsq="today"/.test(html) && /data-gsq="7"/.test(html) && /data-gsq="month"/.test(html), 'quick range buttons');
ok(!html.includes('id="gosellCal"') && !html.includes('id="gosellTabs"'), 'old daily calendar / tabs gone');
ok(html.includes('id="stockRowOps"') && html.includes('data-ops="stock"') && /\['stockRow', 'stockRowOps'\]/.test(html), 'stock table also drawn in the Operation page (tab สต็อก)');
// ---- gift basket 1,590 (owner 15 Dec 2026): messenger orders, their own file; out of the GoSell file ----
vm.runInContext('GOSELL_ALL_FROM = ' + JSON.stringify(REAL_FROM), ctx);
ctx.isPreorderItem = () => false; ctx.isSkuApproved = () => true;
const PG = { has: (d) => d === '2026-12-12', first: '2026-12-12', last: '2026-12-12' };
const LG = [
  lead('PK-701', 'Facebook, COD', { __cod: 1590, __disc: 0, __grossIncl: 1590, __date: '2026-12-12' }),   // olive x4 at 1,590 = basket
  lead('PK-702', 'Facebook, COD', { __cod: 1390, __disc: 0, __grossIncl: 1390, __date: '2026-12-12' }),   // olive x4 at 1,390 = not a basket
  lead('PK-703', 'Facebook, COD', { __cod: 2080, __disc: 0, __grossIncl: 2080, __date: '2026-12-12' }),   // olive x4 + daily x1 = not a basket
  lead('PK-704', 'Facebook, โอน', { __cod: 0, __disc: 0, __grossIncl: 3180, __date: '2026-12-12' }),      // olive x8 at 3,180 = 2 baskets
];
const IG = [item('PK-701', 'HM-OL-01', 4, 500), item('PK-702', 'HM-OL-01', 4, 500), item('PK-703', 'HM-OL-01', 4, 500), item('PK-703', 'HM-DOB-01', 1, 490), item('PK-704', 'HM-OL-01', 8, 500)];
const cabG = cab11(LG.map((l) => l['Lead ID']));
const gIds = (b) => [...new Set(b.rows.map((r) => r.leadId))].join(',');
const gAll = ctx.B(LG, IG, cabG, null, PG);
ok(gIds(gAll) === 'PK-701,PK-702,PK-703,PK-704' && gAll.rows.filter((r) => r.gift).map((r) => r.leadId).join(',') === 'PK-701,PK-704', 'basket = olive only, 4 bottles per 1,590 (x4 and x8); 1,390 and mixed orders are not baskets');
const gNo = ctx.B(LG, IG, cabG, null, PG, undefined, undefined, 'nogift');
ok(gIds(gNo) === 'PK-702,PK-703' && gNo.giftOut === 2, 'GoSell view: baskets left out and counted: ' + gNo.giftOut);
const gOnly = ctx.B(LG, IG, cabG, null, PG, undefined, undefined, 'gift');
ok(gIds(gOnly) === 'PK-701,PK-704' && ctx.F(gOnly.rows).length === 2 && gOnly.giftOut === 0, 'basket view: only baskets, all in the file');
ok(/data-gsmode="gift"/.test(html) && /data-gsmode="gosell"/.test(html), 'card switch GoSell / กระเช้า');
ok(html.includes("`HYLME_${gosellMode === 'gift' ? 'Gift1590' : 'GoSell'}${hold ? '_HOLD' : ''}_") && /gosellMode === 'gift' \? 'gift' : 'nogift'/.test(html), 'basket file has its own name; the GoSell file never has baskets');
ctx.isPreorderItem = stubPre; ctx.isSkuApproved = stubOk;
// ---- second file: orders that do not ship yet (owner 16 Dec 2026) — ship file + hold file = every order once ----
vm.runInContext("GOSELL_ALL_FROM = '2026-12-01'", ctx);
const bh = ctx.B(leads, products, cab, null, P, (id) => (id === 'PK-102' ? false : undefined));
const hf = ctx.H(bh), sf = ctx.F(bh.rows), hs = ctx.ST(bh);
const hrow = (id) => hf.find((x) => x.leadId === id) || { notes: '' };
ok(ids(hf) === 'PK-102,PK-111,PK-112,PK-105,PK-114,PK-106', 'hold file: held, waiting for a date, scheduled later (by ship day), payment unknown: ' + ids(hf));
ok(sf.length > 0 && !sf.some((x) => hf.some((y) => y.leadId === x.leadId)), 'no order is in both files');
ok(new Set(hf.map((x) => x.leadId)).size === hs.review.length + hs.nodate.length + hs.later.length + hs.skipped.length, 'hold file = every order the card counts as not shipping');
ok(hrow('PK-102').notes.startsWith('⛔ ยังไม่ส่ง: ติ๊กออกเอง') && hrow('PK-111').notes.startsWith('⛔ ยังไม่ส่ง: รอนัดวันส่ง') && hrow('PK-105').notes.startsWith('⛔ ยังไม่ส่ง: นัดส่ง 25 ธ.ค.'), 'reason comes first in the internal note: ' + hrow('PK-105').notes);
ok(hrow('PK-105').shipNote === 'จัดส่งวันที่ 25/12/2569' && hrow('PK-105').cod === 500 && hrow('PK-105').phone === '0811111111', 'scheduled order: ship date, COD and phone filled in');
ok(hrow('PK-106').cod === '' && /ไม่รู้ว่า COD หรือโอน/.test(hrow('PK-106').notes), 'payment unknown: COD left blank, not 0');
ok(hf.every((x) => x.status === 'ใหม่') && [...new Set(hf.map((x) => x.seq))].join() === hf.filter((x) => x.first).map((_, i) => i + 1).join(), 'status ใหม่, numbered 1..N');
ok(ctx.X(hf).every((x) => x.length === ctx.X(sf)[0].length), 'same 33 columns as the ship file');
ok(bh.rows.every((x) => !['PK-105', 'PK-114', 'PK-106'].includes(x.leadId)), 'the card rows (tiles, product ticks) are unchanged');
ok(html.includes('id="btnExportGoSellHold"') && /HylmeVault\.isLocked\(\)/.test(html.slice(html.indexOf('function exportGoSell(')).slice(0, 400)) && /exportGoSell\(true\)/.test(html), 'second download button, same staff lock');
ok(/hold \? '_HOLD' : ''/.test(html), 'hold file has HOLD in its name');
console.log(bad ? `${bad} FAILED` : 'all passed');
process.exit(bad ? 1 : 0);
