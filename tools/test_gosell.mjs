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
    + '\nthis.B = buildGoSellRows; this.A = gosellAddrParts; this.S = gosellSource; this.X = gosellAoa; this.F = gosellFileRows; this.T = gosellOpsText; this.D = gosellNoteShipDate;', ctx);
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
];
leads.forEach((l, i) => add(l['Lead ID'], 'บ้าน' + i));
const products = [
  item('PK-101', 'HM-OL-01', 3, 450), item('PK-102', 'HM-OL-01', 1, 450),
  item('PK-103', 'HM-OL-01', 2, 450), item('PK-103', 'HM-GC-01', 1, 490),
  item('PK-104', 'HM-GC-01', 1, 490), item('PK-105', 'HM-OL-01', 1, 450),
  item('PK-106', 'HM-OL-01', 1, 450), item('PK-107', 'HM-OL-01', 1, 450),
  item('PK-108', 'HM-OL-01', 2, undefined, { __grossIncl: 950 }),
  item('PK-109', 'HM-OL-01', 1, 450), item('PK-110', 'HM-OL-01', 1, 450), item('PK-111', 'HM-OL-01', 1, 450),
];
delete products.find((p) => p['Lead ID'] === 'PK-108').__unitList;
const b = ctx.B(leads, products, cab, null, P);
const row = (id) => b.rows.find((r) => r.leadId === id);
const ids = (rs) => [...new Set(rs.map((r) => r.leadId))].join();
ok(ids(b.rows) === 'PK-101,PK-102,PK-103,PK-108,PK-109,PK-111', 'rows for 10 Dec: ' + ids(b.rows));
let r = row('PK-101');
ok(r.orderNo === 101 && r.confirmed && r.status === 'ยืนยันแล้ว' && r.unit === 450 && r.qty === 3 && r.disc === 135 && r.cod === 1315, 'COD order: Pancake price, discount and COD');
ok(r.product === 'Hylme Organic Extra Virgin Olive Oil' && r.sku === 'HM-OL-01' && r.source === 'Facebook / Hylme (100379779472465)', 'product name / code / source');
ok(r.phone === '0811111111' && r.sub === 'บ้าน0' && r.dist === 'เมืองเลย' && r.province === 'เลย', 'phone cleaned, address split');
ok(row('PK-102').cod === 0, 'transfer -> COD 0');
r = row('PK-103');
ok(r && r.qty === 2 && b.rows.filter((x) => x.leadId === 'PK-103').length === 1, 'mixed order: only the olive line');
ok(r.cod === Math.round(1440 * 900 / 1390) && /แยกส่ง/.test(r.notes) && /HM-GC-01/.test(r.notes), 'mixed order: COD share of the olive part + split note: ' + r.cod);
ok(!row('PK-104') && !row('PK-107'), 'no GoSell product / marketplace -> not in the card');
ok(!row('PK-106') && b.skipped.some((s) => s.leadId === 'PK-106'), 'payment unknown -> skipped and listed');
r = row('PK-108');
ok(r && r.unit === 475 && r.disc === 0 && r.cod === 950, 'old rows without Pancake fields: price from the order total, COD = order total');
// ship day
ok(!row('PK-105') && b.later.length === 1 && b.later[0].leadId === 'PK-105' && b.later[0].shipDate === '2026-12-25', 'ordered today for 25 Dec -> On hold list, not a row');
r = row('PK-109');
ok(r && r.confirmed && r.scheduled && r.shipNote === 'จัดส่งวันที่ 10/12/2569' && /นัดส่ง 10 ธ\.ค\. \(สั่ง 1 ธ\.ค\.\)/.test(r.notes), 'ordered 1 Dec for today -> today, ticked, ship note: ' + (r && r.notes));
ok(!row('PK-110'), "yesterday's order without a date is yesterday's work");
r = row('PK-111');
ok(r && !r.confirmed && /ไม่มีวันส่ง/.test(r.why) && r.notes.startsWith('⛔ ยังไม่ยืนยัน'), '"จัดส่ง" without a date -> unticked by default');
ok(b.nHold === 1 && b.nCarried === 1, 'counts: 1 not confirmed, 1 carried in');

// ---- the file: ticked orders only, numbered 1..N ----
const file = ctx.F(b.rows);
ok(ids(file) === 'PK-101,PK-102,PK-103,PK-108,PK-109' && file.map((x) => x.seq).join() === '1,2,3,4,5', 'file = ticked orders, numbered 1..N');
const ov = { 'PK-111': true, 'PK-101': false };
const b3 = ctx.B(leads, products, cab, null, P, (id) => ov[id]);
const r3 = (id) => b3.rows.find((x) => x.leadId === id);
ok(r3('PK-111').confirmed && !r3('PK-111').notes.startsWith('⛔'), 'ticked -> confirmed');
ok(!r3('PK-101').confirmed && r3('PK-101').notes.startsWith('⛔ ยังไม่ยืนยัน — ยังไม่ส่ง (เลือกเอง)'), 'unticked -> On hold "(เลือกเอง)"');
ok(ids(ctx.F(b3.rows)) === 'PK-102,PK-103,PK-108,PK-109,PK-111', 'file follows the ticks');

// ---- rep filter ----
const b5 = ctx.B(leads, products, cab, null, P, null, (rep) => rep !== 'ทีมโทร บี');
ok(!b5.rows.some((x) => x.leadId === 'PK-111') && b5.repCounts['ทีมโทร บี'] === 1 && b5.repCounts['แอดมิน เอ'] >= 6, 'rep filter drops the order, counts still list every rep');

// ---- operations summary ----
const txt = ctx.T(b, 'วันนี้');
ok(/ออเดอร์เข้า 7 ออเดอร์/.test(txt), 'orders in: 7 placed today (101,102,103,105,106,108,111): ' + txt.split('\n')[1]);
ok(/✅ ส่ง \(อยู่ในไฟล์\) 5 ออเดอร์ · 9 ชิ้น/.test(txt), 'ship line: ' + txt.split('\n')[2]);
ok(/นัดส่งที่ถึงวัน 1 ออเดอร์/.test(txt), 'carried-in scheduled order mentioned');
ok(/⛔ On hold 2 ออเดอร์/.test(txt) && /นัดส่งตามวัน 1 — 25 ธ\.ค\. 1/.test(txt) && /ยังไม่ยืนยัน 1 — หมายเหตุมีคำว่า "จัดส่ง" แต่ไม่มีวันส่ง 1/.test(txt), 'On hold split by scheduled / not confirmed');
ok(/ไม่ใส่ไฟล์ 1 ออเดอร์/.test(txt), 'skipped mentioned');

// ---- file layout ----
const aoa = ctx.X(file);
ok(aoa.every((x) => x.length === 33), 'every row has the 33 columns of the template');
const H = vm.runInContext('GOSELL_HEADERS', ctx);
ok(H.length === 33 && H[0] === 'ลำดับตัวเลข' && H[20] === 'หมายเหตุภายใน' && H[31] === 'COD', 'header order matches the Pancake layout');
const r101 = aoa.find((x) => x[1] === 101), r109 = aoa.find((x) => x[1] === 109);
ok(r101[H.indexOf('ส่วนลด')] === 135 && r101[H.indexOf('COD')] === 1315 && r101[H.indexOf('ตำบล/แขวง')] === 'บ้าน0' && r101[H.indexOf('รหัสรุ่น')] === 'Hylme Organic Extra Virgin Olive Oil', 'values land in the right columns');
ok(r109[H.indexOf('บันทึกการจัดส่ง')] === 'จัดส่งวันที่ 10/12/2569' && r109[H.indexOf('สถานะ')] === 'ยืนยันแล้ว', 'บันทึกการจัดส่ง / สถานะ columns');

// ---- split order with a bill discount: the GoSell share is whole baht (GoSell showed 1,571.14) ----
const b4 = ctx.B([lead('PK-301', 'Facebook, COD', { __cod: 2370, __disc: 400 })], [item('PK-301', 'HM-OL-01', 4, 450), item('PK-301', 'HM-PEVO-01', 2, 490)], new Map([['PK-301', cab.get('PK-101')]]), null, P);
ok(b4.rows[0].disc === Math.round(400 * 1800 / 2780) && Number.isInteger(b4.rows[0].disc), 'split discount rounded to whole baht: ' + b4.rows[0].disc);

// ---- multi-line: discount / COD only on the first line, one number ----
const b2 = ctx.B([lead('PK-201', 'Facebook, COD', { __cod: 900, __disc: 0 })], [item('PK-201', 'HM-OL-01', 1, 450), item('PK-201', 'HM-OL-01', 1, 450)], new Map([['PK-201', cab.get('PK-101')]]), null, P);
ok(b2.rows.length === 2 && b2.rows[0].cod === 900 && b2.rows[1].cod === 0 && b2.rows[1].disc === 0 && b2.rows[1].seq === 1, 'second line of an order: same number, COD/discount 0');
ok(ctx.F(b2.rows).every((x) => x.seq === 1), 'multi-line order keeps one number in the file');

// ---- converter keeps the raw Pancake values ----
ok(/\.\.\.pkRawNum\(head, 'COD', '__cod'\), \.\.\.pkRawNum\(head, 'ส่วนลด', '__disc'\)/.test(html) && /'__pkSrc': /.test(html), 'Pancake converter keeps COD / discount / source on the order');
ok(/\.\.\.pkRawNum\(r, 'ราคาต่อหน่วย', '__unitList'\)/.test(html), 'Pancake converter keeps the unit price on the line');
const pk = html.slice(html.indexOf('/* ==================== PANCAKE IMPORT'), html.indexOf('/* ==================== MYCLOUD (MC) EXPORT CONVERTER'));
ok(/function pkRawNum\(/.test(pk), 'pkRawNum lives in the PANCAKE IMPORT block (the sync runs only that block)');
const c2 = {}; vm.createContext(c2);
vm.runInContext(pk.slice(pk.indexOf('function pkField('), pk.indexOf('function pkInternalNotes(')) + ';this.R = pkRawNum;', c2);
ok(JSON.stringify(c2.R({ COD: 0 }, 'COD', '__cod')) === '{"__cod":0}' && JSON.stringify(c2.R({}, 'COD', '__cod')) === '{}', 'COD 0 kept, missing column left out');

// ---- page wiring ----
for (const id of ['gosellCard', 'gosellSummary', 'gosellRepFilter', 'btnExportGoSell', 'btnGoSellPreview', 'btnGoSellFlagged', 'gosellPreviewWrap', 'gosellFlaggedWrap'])
  ok(html.includes(`id="${id}"`), 'element #' + id);
ok(!html.includes('btnExportGoSellWait'), 'no second "not yet" file any more');
ok(html.indexOf('id="gosellCard"') > html.indexOf('id="mcCard"'), 'GoSell card sits right after the MC card');
const mcBody = html.slice(html.indexOf('function renderMcCard(){'), html.indexOf('/* GOSELL CARD START'));
ok(/renderGoSellCard\(\);\s*\}\s*$/.test(mcBody), 'refreshes with the MC card');
ok(/buildGoSellRows\(DATA\.historyLeads/.test(html), 'card reads all orders (scheduled ones from earlier days come back on their date)');
ok(/data-gsok="\$\{r\.leadId\}"/.test(html) && /gosellConfirm\[cb\.dataset\.gsok\] = cb\.checked/.test(html), 'per-order confirm tick');
ok(/gosellExcludedReps\.has\(r\)/.test(html), 'own rep filter');
ok(/id="gsOpsCopy"/.test(html) && /writeText\(GOSELL_OPS_TEXT\)/.test(html), 'copy button for the operations summary');
ok(/getElementById\('btnExportGoSell'\)\.addEventListener\('click', exportGoSell\)/.test(html), 'download button wired');
console.log(bad ? `${bad} FAILED` : 'all passed');
process.exit(bad ? 1 : 0);
