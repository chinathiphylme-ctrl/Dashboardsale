// node tools/test_gosell_day.mjs — GoSell one file per day (owner 17 Dec 2026): every order confirmed that day goes in one file,
//   the first words of the note say what to do, the team approves one by one in GoSell. An order is in one file only.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
let bad = 0;
const ok = (c, m) => { if (!c) { bad++; console.log('FAIL', m); } else console.log('ok  ', m); };
const i0 = html.indexOf('/* GOSELL START'), i1 = html.indexOf('/* GOSELL END */');
const d0 = html.indexOf('const MC_TH_MONTHS = '), d1 = html.indexOf('// -> { date: Date, label:', d0);
const ctx = {
  isMarketplaceOrder: (l) => /shopee/i.test(l['Lead Intro']), orderPayEdit: () => null,
  paymentMethod: (s) => /COD/.test(s) ? 'COD (เก็บเงินปลายทาง)' : /โอน/.test(s) ? 'โอนเงิน' : 'ไม่ระบุ',
  buildRecipientName: (l) => l['Lead Name'], cleanPhone: (p) => String(p || ''), buildAddress: () => '',
  resolveProvince: (a) => ({ province: (a && a.Province) || '' }), mcRepKey: (n) => String(n || ''),
  mcRepeatOf: (l) => l.__rep ? { hold: true, text: '⚠ ลูกค้าสั่งซ้ำ: PK-1 14/12' } : null,
  isSkuApproved: (p) => p['Product Code'] !== 'HM-PRE-01', isPreorderItem: (p) => p['Product Code'] === 'HM-PRE-01',
  itemGross: (p) => p.__grossIncl, orderGross: (l) => l.__grossIncl, shortProductName: (s) => s, isMaskedText: () => false,
  fmtNum: (n) => Number(n || 0).toLocaleString('en-US'), lookupThaiZip: () => null,
};
vm.createContext(ctx);
vm.runInContext((html.slice(d0, d1) + html.slice(i0, i1)).replace(/^const /gm, 'var '), ctx);
ok(typeof ctx.gosellDayFile === 'function', 'gosellDayFile exists');
if (typeof ctx.gosellDayFile !== 'function') { console.log('FAILED'); process.exit(1); }

const D = '2026-12-17', T = '2026-12-18';   // file of the 17th, downloaded on the morning of the 18th
const lead = (id, extra = {}) => ({ 'Lead ID': id, 'Lead Name': 'สมชาย ทดสอบ', 'Lead Intro': 'Facebook, COD', 'Internal Notes': '', __pkSrc: 'Facebook / Hylme', __date: D, 'Current User Name': 'a', __grossIncl: 990, __cod: 990, __disc: 0, ...extra });
const item = (id, code = 'HM-OL-01', q = 2) => ({ 'Lead ID': id, 'Product Code': code, 'Product Name': code || 'ไม่มีรหัส', Quantity: q, __unitList: 495, __grossIncl: 990 });
const leads = [
  lead('PK-1', { __rep: true }), lead('PK-2'), lead('PK-3', { 'Internal Notes': 'จัดส่ง 21 ธ.ค.' }), lead('PK-4', { 'Internal Notes': 'จัดส่ง 18 ธ.ค.' }),
  lead('PK-5', { 'Internal Notes': 'รอคอนเฟิร์มวันจัดส่ง' }), lead('PK-6'), lead('PK-7', { 'Lead Intro': 'Facebook' }), lead('PK-8'), lead('PK-9', { 'Lead Intro': 'Shopee' }),
  lead('PK-10', { __date: '2026-12-16', 'Internal Notes': 'จัดส่ง 17 ธ.ค.' }), lead('PK-11', { __grossIncl: 1590, __cod: 1590 }), lead('PK-12'), lead('PK-13', { __date: '2026-12-18' }),
  lead('PK-14', { 'Internal Notes': 'จัดส่ง 20 ธ.ค.' }),
];
const items = [1, 2, 3, 4, 5, 7, 8, 9, 10, 13, 14].map((n) => item('PK-' + n)).concat([item('PK-2', 'HM-GC-01', 1), item('PK-6', 'HM-PRE-01', 1), item('PK-11', 'HM-OL-01', 4), item('PK-12', '', 1)]);
const cab = new Map(leads.map((l) => [l['Lead ID'], { contact: { Phone: '0811111111' }, account: { 'Address Line 1': '1 ม.1, ก, เมืองเลย, เลย, 42000', Province: 'เลย' } }]));
const gone = (id) => (id === 'PK-8' ? 'cancelled' : '');
const run = (day, sent = new Set()) => ctx.gosellDayFile(leads, items, cab, null, day, T, gone, sent);
const ids = (a) => a.map((x) => x.leadId).join();
// mcRepeatOf only runs with a repeat context
const f = ctx.gosellDayFile(leads, items, cab, {}, D, T, gone, new Set());
const by = (id) => f.orders.find((o) => o.leadId === id) || { tag: '', notes: '' };
ok(ids(f.orders) === 'PK-2,PK-4,PK-14,PK-3,PK-5,PK-6,PK-1,PK-7', 'whole day, ready first, then by ship day, waiting, to check: ' + ids(f.orders));
ok(by('PK-2').kind === 'ok' && by('PK-2').notes.startsWith('[ส่งได้]'), 'normal order -> [ส่งได้]');
ok(by('PK-4').kind === 'ok', 'ship date already reached on the download day -> ready');
ok(by('PK-3').kind === 'date' && by('PK-3').notes.startsWith('[นัดส่ง 21 ธ.ค.]'), 'later ship date -> [นัดส่ง 21 ธ.ค.]: ' + by('PK-3').notes);
ok(by('PK-5').kind === 'wait' && by('PK-5').notes.startsWith('[รอ] รอนัดวันส่ง'), 'no date yet -> [รอ]');
ok(by('PK-6').kind === 'wait' && /^\[รอ\] จอง HM-PRE-01/.test(by('PK-6').notes), 'pre-order product -> [รอ]: ' + by('PK-6').notes);
ok(by('PK-1').kind === 'check' && by('PK-1').notes.startsWith('[เช็กก่อน] ลูกค้าสั่งซ้ำ'), 'repeat order -> [เช็กก่อน]');
ok(by('PK-7').kind === 'check' && /ไม่รู้ว่า COD หรือโอน/.test(by('PK-7').notes) && by('PK-7').cod === '', 'payment unknown -> [เช็กก่อน], COD left blank, not 0');
ok(ids(f.gone) === 'PK-8' && ids(f.noCode) === 'PK-12' && f.giftOut === 1, 'cancelled, no product code and basket are out of the file but counted');
ok(f.rows.filter((r) => r.leadId === 'PK-2').length === 2 && f.rows[1].seq === 1 && f.rows[2].seq === 2, 'two products stay together under one number');
ok(ctx.gosellAoa(f.rows).every((r) => r.length === 33), 'same 33 columns');
ok(f.n.ok === 2 && f.n.date === 2 && f.n.wait === 2 && f.n.check === 2 && f.orders.length === 8, 'counts per label');
// no phone / address / name: never "ready"
const cabBad = new Map(cab); cabBad.set('PK-2', { contact: { Phone: '' }, account: { 'Address Line 1': '', Province: '' } });
const bad2 = ctx.gosellDayFile(leads, items, cabBad, {}, D, T, gone, new Set()).orders.find((o) => o.leadId === 'PK-2');
ok(bad2.kind === 'check' && bad2.notes.startsWith('[เช็กก่อน] ไม่มีเบอร์, ไม่มีที่อยู่'), 'no phone or address -> [เช็กก่อน], not [ส่งได้]: ' + bad2.notes.slice(0, 60));
// one order = one file
const days = ['2026-12-16', D, '2026-12-18'].map((d) => run(d).orders.map((o) => o.leadId)).flat();
ok(days.length === new Set(days).size && days.includes('PK-10'), 'three days in a row: no order twice, ship dates do not move an order');
ok(ids(run(D, new Set(['PK-2'])).already) === 'PK-2' && !ids(run(D, new Set(['PK-2'])).orders).includes('PK-2,'), 'order already in another day\'s file stays out');
// after the download
const live = new Set(['PK-2', 'PK-3']);
const c = ctx.gosellDayAfter({ [D]: { at: 1, ids: ['PK-2', 'PK-99', 'PK-98'], done: ['PK-98'] } }, D, f, live);
ok(c.late.length === 7 && !c.late.includes('PK-2'), 'orders that came in after the download are listed');
ok(c.dropped.map((x) => x.id).join() === 'PK-99', 'order gone after the download -> cancel it in GoSell too (handled ones hidden)');
ok(ctx.gosellDayAfter({}, D, f, live).late.length === 0, 'nothing downloaded yet -> no "late" orders');
// mail: totals only
const m = ctx.gosellDayMail(f, D, 'HYLME_GoSell_17Dec.xlsx');
ok(/8 ออเดอร์/.test(m.subject) && /21 ธ\.ค\./.test(m.body) && !/สมชาย|0811/.test(m.subject + m.body), 'mail has totals and ship days, no names or phones');
// wiring
const card = html.slice(html.indexOf('/* GOSELL CARD START'), html.indexOf('/* GOSELL CARD END */'));
ok(/HylmeVault\.isLocked\(\)/.test(card.slice(card.indexOf('function exportGoSellDay('), card.indexOf('function exportGoSellDay(') + 400)), 'staff login cannot download');
ok(/day < GOSELL_DAY_FROM/.test(card) && /day >= ymd\(new Date\(\)\)/.test(card), 'days before the start and a day that is not over cannot be downloaded');
console.log(bad ? `${bad} FAILED` : 'all passed');
process.exit(bad ? 1 : 0);
