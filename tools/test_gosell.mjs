// node tools/test_gosell.mjs — Export GoSell (owner 10 Dec 2026): ship Olive Oil through GoSell in the Pancake order-export layout
//   only GoSell products go in the file (mixed orders: GoSell lines only, rest ships from another warehouse) ·
//   each order ticked confirmed / not confirmed (default: not confirmed when the MC hold rules apply) — not confirmed =
//   status "ใหม่" + note "⛔ ยังไม่ยืนยัน" · ship-date note -> บันทึกการจัดส่ง · COD = Pancake's COD (transfer = 0)
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
let bad = 0;
const ok = (c, m) => { if (!c) { bad++; console.log('FAIL', m); } else console.log('ok  ', m); };
const i0 = html.indexOf('/* GOSELL START'), i1 = html.indexOf('/* GOSELL END */');
ok(i0 > 0 && i1 > i0, 'GoSell block present');
ok(i1 < html.indexOf('(async function init(){'), 'block defined before init (only declarations — the CRM runtime loads it)');

// helpers the block uses from the page — simple stand-ins (the real ones are covered by their own tests)
const ctx = {
  isMarketplaceOrder: (l) => /shopee|mycloud/i.test(l['Lead Intro'] + ' ' + l['Source']),
  orderPayEdit: () => null,
  paymentMethod: (s) => /COD/.test(s) ? 'COD (เก็บเงินปลายทาง)' : /โอน/.test(s) ? 'โอนเงิน' : 'ไม่ระบุ',
  buildRecipientName: (l) => l['Lead Name'],
  cleanPhone: (p) => String(p || '').replace(/^\+66/, '0'),
  buildAddress: (a) => (a ? a['Address Line 1'] : ''),
  resolveProvince: (a) => ({ province: (a && a['Province']) || '', source: 'field' }),
  mcNoteShipHold: (n) => (/จัดส่ง 25/.test(n) ? { text: 'นัดส่ง 25/12/2569', label: '25/12/2569' } : String(n).includes('จัดส่ง') ? { text: 'หมายเหตุมีคำว่า "จัดส่ง"', label: '' } : null),
  mcRepeatOf: () => null,
  isSkuApproved: (p) => p['Product Code'] !== 'HM-PRE-01',
  isPreorderItem: () => false,
  itemGross: (p) => p.__grossIncl, orderGross: (l) => l.__grossIncl,
  shortProductName: (s) => s, isMaskedText: (v) => /\*/.test(String(v)),
  fmtNum: (n) => Number(n || 0).toLocaleString('en-US'),
  lookupThaiZip: () => ({ sub: 'ตำบลจากตาราง', district: 'อำเภอจากตาราง' }),
};
vm.createContext(ctx);
try { vm.runInContext(html.slice(i0, i1).replace(/^const /gm, 'var ') + '\nthis.B = buildGoSellRows; this.A = gosellAddrParts; this.S = gosellSource; this.X = gosellAoa; this.F = gosellFiles;', ctx); }
catch (e) { bad++; console.log('FAIL block does not run:', e.message); }
if (typeof ctx.B !== 'function') { console.log(`${bad} FAILED`); process.exit(1); }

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

// ---- orders (made-up customers) ----
const ADDR = (sub) => `1 ม.1, ${sub}, เมืองเลย, เลย, 42000`;
const lead = (id, intro, extra = {}) => ({ 'Lead ID': id, 'Lead Name': 'สมชาย ทดสอบ', 'Lead Intro': intro, Source: 'Pancake', 'Internal Notes': '', __pkSrc: 'Facebook / Hylme', ...extra });
const item = (id, code, qty, unit, extra = {}) => ({ 'Lead ID': id, 'Product Code': code, 'Product Name': code, Quantity: qty, __unitList: unit, ...extra });
const cab = new Map();
const add = (id, sub) => cab.set(id, { contact: { Phone: '+66811111111' }, account: { 'Address Line 1': ADDR(sub), Province: 'เลย' } });
const leads = [
  lead('PK-101', 'Facebook, COD', { __cod: 1315, __disc: 135 }),                 // olive x3 COD with discount
  lead('PK-102', 'Facebook, โอน', { __cod: 0, __disc: 0 }),                       // olive x1 transfer
  lead('PK-103', 'Facebook, COD', { __cod: 1440, __disc: 0 }),                    // olive x2 + gluta x1 -> split
  lead('PK-104', 'Facebook, COD', { __cod: 990, __disc: 0 }),                     // gluta only -> not GoSell
  lead('PK-105', 'Facebook, COD', { __cod: 500, __disc: 0, 'Internal Notes': 'จัดส่ง 25 ธ.ค.' }),   // held
  lead('PK-106', 'Facebook', { __cod: 500, __disc: 0 }),                          // payment unknown
  lead('PK-107', 'Shopee', { __cod: 500, __disc: 0 }),                            // marketplace
  lead('PK-108', 'Facebook, COD', { __grossIncl: 950 }),                          // old row: no raw Pancake fields
];
['PK-101', 'PK-102', 'PK-103', 'PK-104', 'PK-105', 'PK-106', 'PK-107', 'PK-108'].forEach((id, i) => add(id, 'บ้าน' + i));
const products = [
  item('PK-101', 'HM-OL-01', 3, 450), item('PK-102', 'HM-OL-01', 1, 450),
  item('PK-103', 'HM-OL-01', 2, 450), item('PK-103', 'HM-GC-01', 1, 490),
  item('PK-104', 'HM-GC-01', 1, 490), item('PK-105', 'HM-OL-01', 1, 450),
  item('PK-106', 'HM-OL-01', 1, 450), item('PK-107', 'HM-OL-01', 1, 450),
  item('PK-108', 'HM-OL-01', 2, undefined, { __grossIncl: 950 }),
];
delete products[products.length - 1].__unitList;
const b = ctx.B(leads, products, cab, null, new Date(2026, 11, 10));
const row = (id) => b.rows.find((r) => r.leadId === id);
ok(b.orders === 5 && b.rows.length === 5, `5 orders in the file (got ${b.orders} / ${b.rows.length} lines)`);
ok(b.rows.map((r) => r.seq).join(',') === '1,2,3,4,5', 'ลำดับตัวเลข runs 1..N');
let r = row('PK-101');
ok(r.orderNo === 101 && r.status === 'ยืนยันแล้ว' && r.unit === 450 && r.qty === 3 && r.disc === 135 && r.cod === 1315, 'COD order: Pancake price, discount and COD');
ok(r.product === 'Hylme Organic Extra Virgin Olive Oil' && r.sku === 'HM-OL-01' && r.source === 'Facebook / Hylme (100379779472465)', 'product name / code / source');
ok(r.phone === '0811111111' && r.sub === 'บ้าน0' && r.dist === 'เมืองเลย' && r.province === 'เลย', 'phone cleaned, address split');
ok(row('PK-102').cod === 0, 'transfer -> COD 0');
r = row('PK-103');
ok(r && r.qty === 2 && b.rows.filter((x) => x.leadId === 'PK-103').length === 1, 'mixed order: only the olive line');
ok(r.cod === Math.round(1440 * 900 / 1390) && /แยกส่ง/.test(r.notes) && /HM-GC-01/.test(r.notes), 'mixed order: COD share of the olive part + split note: ' + r.cod);
ok(b.nSplit === 1 && b.flagged.some((f) => f.leadId === 'PK-103'), 'mixed order listed for checking');
ok(!row('PK-104'), 'order without GoSell products is not in the file');
r = row('PK-105');
ok(r && r.hold && !r.confirmed && r.status === 'ใหม่' && r.notes.startsWith('⛔ ยังไม่ยืนยัน') && /จัดส่ง 25 ธ.ค\./.test(r.notes), 'scheduled order: in the file, not confirmed (status ใหม่), mark + internal note');
ok(r.shipNote === 'จัดส่งวันที่ 25/12/2569', 'scheduled date goes to บันทึกการจัดส่ง: ' + r.shipNote);
ok(b.nHold === 1 && b.nSched === 1 && b.flagged.some((f) => f.leadId === 'PK-105' && f.hold), 'not-confirmed order listed for checking');
ok(row('PK-101').confirmed && row('PK-101').status === 'ยืนยันแล้ว' && row('PK-101').shipNote === '', 'normal order confirmed by default');
// ticks override the default
const ov = { 'PK-105': true, 'PK-101': false };
const b3 = ctx.B(leads, products, cab, null, new Date(2026, 11, 10), (id) => ov[id]);
const r3 = (id) => b3.rows.find((x) => x.leadId === id);
ok(r3('PK-105').confirmed && r3('PK-105').status === 'ยืนยันแล้ว' && !r3('PK-105').notes.startsWith('⛔'), 'ticked scheduled order -> confirmed, no mark');
ok(!r3('PK-101').confirmed && r3('PK-101').status === 'ใหม่' && r3('PK-101').notes.startsWith('⛔ ยังไม่ยืนยัน — ยังไม่ส่ง (เลือกเอง)'), 'unticked order -> ใหม่ + "(เลือกเอง)"');
ok(b3.nHold === 1, 'count follows the ticks');
ok(!row('PK-106') && b.skipped.some((s) => s.leadId === 'PK-106'), 'payment unknown -> skipped and listed');
ok(!row('PK-107'), 'marketplace order is not in the file');
r = row('PK-108');
ok(r && r.unit === 475 && r.disc === 0 && r.cod === 950, 'old rows without Pancake fields: price from the order total, COD = order total');

// held status is one constant
ok(/const GOSELL_HOLD_STATUS = '[^']+';/.test(html), 'hold status is a single constant');

// ---- file layout ----
const aoa = ctx.X(b.rows);
ok(aoa.every((x) => x.length === 33), 'every row has the 33 columns of the template');
const H = vm.runInContext('GOSELL_HEADERS', ctx);
ok(H.length === 33 && H[0] === 'ลำดับตัวเลข' && H[20] === 'หมายเหตุภายใน' && H[31] === 'COD', 'header order matches the Pancake layout');
const r101 = aoa.find((x) => x[1] === 101);
ok(aoa.find((x) => x[1] === 105)[H.indexOf('บันทึกการจัดส่ง')] === 'จัดส่งวันที่ 25/12/2569' && aoa.find((x) => x[1] === 105)[H.indexOf('สถานะ')] === 'ใหม่', 'บันทึกการจัดส่ง / สถานะ columns');
ok(r101[H.indexOf('ส่วนลด')] === 135 && r101[H.indexOf('COD')] === 1315 && r101[H.indexOf('ตำบล/แขวง')] === 'บ้าน0' && r101[H.indexOf('รหัสรุ่น')] === 'Hylme Organic Extra Virgin Olive Oil', 'values land in the right columns');

// ---- split order with a bill discount: the GoSell share is whole baht (GoSell showed 1,571.14) ----
const b4 = ctx.B([lead('PK-301', 'Facebook, COD', { __cod: 2370, __disc: 400 })], [item('PK-301', 'HM-OL-01', 4, 450), item('PK-301', 'HM-PEVO-01', 2, 490)], new Map([['PK-301', cab.get('PK-101')]]), null, new Date());
ok(b4.rows[0].disc === Math.round(400 * 1800 / 2780) && Number.isInteger(b4.rows[0].disc), 'split discount rounded to whole baht: ' + b4.rows[0].disc);

// ---- two files: ticked -> อนุมัติ, the rest -> ยังไม่ส่ง; numbering restarts in each ----
const fz = ctx.F(b.rows);
ok(fz.ok.map((x) => x.leadId).join() === 'PK-101,PK-102,PK-103,PK-108' && fz.wait.map((x) => x.leadId).join() === 'PK-105', 'confirmed vs not-confirmed files: ' + fz.ok.map((x) => x.leadId) + ' | ' + fz.wait.map((x) => x.leadId));
ok(fz.ok.map((x) => x.seq).join() === '1,2,3,4' && fz.wait[0].seq === 1, 'ลำดับตัวเลข restarts at 1 in each file');
ok(fz.ok.every((x) => x.status === 'ยืนยันแล้ว') && fz.wait.every((x) => x.notes.startsWith('⛔')), 'statuses / marks per file');

// ---- multi-line: discount / COD only on the first line ----
const b2 = ctx.B([lead('PK-201', 'Facebook, COD', { __cod: 900, __disc: 0 })], [item('PK-201', 'HM-OL-01', 1, 450), item('PK-201', 'HM-OL-01', 1, 450)], new Map([['PK-201', cab.get('PK-101')]]), null, new Date());
ok(b2.rows.length === 2 && b2.rows[0].cod === 900 && b2.rows[1].cod === 0 && b2.rows[1].disc === 0 && b2.rows[1].seq === 1, 'second line of an order: same number, COD/discount 0');
const fz2 = ctx.F(b2.rows);
ok(fz2.ok.length === 2 && fz2.ok.every((x) => x.seq === 1), 'multi-line order keeps one number in its file');

// ---- converter keeps the raw Pancake values ----
ok(/\.\.\.pkRawNum\(head, 'COD', '__cod'\), \.\.\.pkRawNum\(head, 'ส่วนลด', '__disc'\)/.test(html) && /'__pkSrc': /.test(html), 'Pancake converter keeps COD / discount / source on the order');
ok(/\.\.\.pkRawNum\(r, 'ราคาต่อหน่วย', '__unitList'\)/.test(html), 'Pancake converter keeps the unit price on the line');
const pk = html.slice(html.indexOf('/* ==================== PANCAKE IMPORT'), html.indexOf('/* ==================== MYCLOUD (MC) EXPORT CONVERTER'));
ok(/function pkRawNum\(/.test(pk), 'pkRawNum lives in the PANCAKE IMPORT block (the sync runs only that block)');
const c2 = {}; vm.createContext(c2);
vm.runInContext(pk.slice(pk.indexOf('function pkField('), pk.indexOf('function pkInternalNotes(')) + ';this.R = pkRawNum;', c2);
ok(JSON.stringify(c2.R({ COD: 0 }, 'COD', '__cod')) === '{"__cod":0}' && JSON.stringify(c2.R({}, 'COD', '__cod')) === '{}', 'COD 0 kept, missing column left out');

// ---- page wiring ----
for (const id of ['gosellCard', 'gosellSummary', 'gosellRepFilter', 'btnExportGoSell', 'btnExportGoSellWait', 'btnGoSellPreview', 'btnGoSellFlagged', 'gosellPreviewWrap', 'gosellFlaggedWrap'])
  ok(html.includes(`id="${id}"`), 'element #' + id);
ok(html.indexOf('id="gosellCard"') > html.indexOf('id="mcCard"'), 'GoSell card sits right after the MC card');
const mcBody = html.slice(html.indexOf('function renderMcCard(){'), html.indexOf('/* GOSELL CARD START'));
ok(/renderGoSellCard\(\);\s*\}\s*$/.test(mcBody), 'refreshes with the MC card (same filters)');
ok(/data-gsok="\$\{r\.leadId\}"/.test(html) && /gosellConfirm\[cb\.dataset\.gsok\] = cb\.checked/.test(html), 'per-order confirm tick');
ok(/gosellExcludedReps\.has\(mcRepKey/.test(html), 'own rep filter');
ok(/getElementById\('btnExportGoSell'\)\.addEventListener\('click', \(\) => exportGoSell\('ok'\)\)/.test(html) && /getElementById\('btnExportGoSellWait'\)\.addEventListener\('click', \(\) => exportGoSell\('wait'\)\)/.test(html), 'two download buttons wired');
console.log(bad ? `${bad} FAILED` : 'all passed');
process.exit(bad ? 1 : 0);
