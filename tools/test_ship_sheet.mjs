// node tools/test_ship_sheet.mjs — daily shipping sheet (owner 17 Dec 2026): print the right orders of the day + how many per day, the packers count and tick
//   an order ships the day after it was confirmed, or on the ship date in its note — one day only · cancelled orders never · doubtful ones start unticked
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
  mcRepeatOf: (l) => l.__rep ? { hold: true, text: '⚠ ลูกค้าสั่งซ้ำ' } : null,
  isSkuApproved: (p) => p['Product Code'] !== 'HM-PRE-01', isPreorderItem: (p) => p['Product Code'] === 'HM-PRE-01',
  itemGross: (p) => p.__grossIncl, orderGross: (l) => l.__grossIncl, shortProductName: (s) => s, isMaskedText: () => false,
  cpEsc: (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;'),
  fmtNum: (n) => Number(n || 0).toLocaleString('en-US'), lookupThaiZip: () => null,
};
vm.createContext(ctx);
vm.runInContext((html.slice(d0, d1) + html.slice(i0, i1)).replace(/^const /gm, 'var '), ctx);
ok(typeof ctx.shipSheet === 'function', 'shipSheet exists');
if (typeof ctx.shipSheet !== 'function') { console.log('FAILED'); process.exit(1); }

const T = '2026-12-18';
const lead = (id, d, note = '', x = {}) => ({ 'Lead ID': 'PK-' + id, 'Lead Name': 'ทดสอบ <b>' + id, 'Lead Intro': 'Facebook, COD', 'Internal Notes': note, __date: d, __grossIncl: 990, __cod: 990, __disc: 0, ...x });
const item = (id, code = 'HM-OL-01', q = 2) => ({ 'Lead ID': 'PK-' + id, 'Product Code': code, 'Product Name': code, Quantity: q, __unitList: 495, __grossIncl: 990 });
const leads = [
  lead(1, '2026-12-17'), lead(2, '2026-12-17', '', { 'Lead Intro': 'Facebook, โอน', __cod: 0 }), lead(3, '2026-12-11', 'จัดส่ง 18 ธ.ค.'), lead(4, '2026-12-17', 'จัดส่ง 21 ธ.ค.'),
  lead(5, '2026-12-17', 'รอคอนเฟิร์มวันจัดส่ง'), lead(6, '2026-12-17'), lead(7, '2026-12-17', '', { __rep: true }), lead(8, '2026-12-17'), lead(9, '2026-12-18'),
  lead(10, '2026-12-16'), lead(11, '2026-12-17', '', { __grossIncl: 1590, __cod: 1590 }), lead(12, '2026-12-12', 'จัดส่ง 21 ธ.ค.'), lead(13, '2026-12-12', 'จัดส่ง 18 ธ.ค.'), lead(14, '2026-12-17', '', { 'Lead Intro': 'Shopee' }),
];
const items = [1, 2, 3, 4, 5, 7, 8, 9, 10, 12, 14].map((n) => item(n)).concat([item(1, 'HM-GC-01', 1), item(6, 'HM-PRE-01', 1), item(11, 'HM-OL-01', 4), item(13, 'HM-PRE-01', 1)]);
const cab = new Map(leads.map((l) => [l['Lead ID'], { contact: { Phone: '0811111111' }, account: { 'Address Line 1': '1 ม.1, ก, เมืองเลย, เลย, 42000', Province: 'เลย' } }]));
const gone = (id) => (id === 'PK-8' ? 'cancelled' : '');
const orders = ctx.shipOrders(leads, items, cab, {}, gone);
const run = (day, pick = {}, printed = {}) => ctx.shipSheet(orders, day, pick, printed);
const ids = (a) => a.map((o) => o.leadId.slice(3)).join();
const s = run(T);
ok(ids(s.ship) === '1,2,3', 'today = confirmed yesterday + due today: ' + ids(s.ship));
ok(ids(s.check) === '7,13', 'repeat order and dated pre-order start unticked, to be checked: ' + ids(s.check));
ok(s.units === 7 && s.cod === 1980 && s.codN === 2 && s.paidN === 1, 'pieces, COD total, COD orders, paid orders');
ok(JSON.stringify(s.products.map((p) => [p.sku, p.qty])) === '[["HM-OL-01",6],["HM-GC-01",1]]', 'pieces per product');
ok(JSON.stringify(s.upcoming) === '[{"day":"2026-12-21","n":2}]', 'later ship dates counted per day: ' + JSON.stringify(s.upcoming));
ok(s.noDate === 1 && s.waitStock === 1 && s.gift === 1, 'no date yet / waiting for stock / baskets counted apart');
ok(![...s.ship, ...s.check].some((o) => ['PK-8', 'PK-14'].includes(o.leadId)), 'cancelled and marketplace orders never show');
// an order is on one day only
const all = ['2026-12-17', T, '2026-12-19', '2026-12-20', '2026-12-21'].flatMap((d) => { const x = run(d); return [...x.ship, ...x.check].map((o) => o.leadId); });
ok(all.length === new Set(all).size && all.includes('PK-4') && all.includes('PK-9') && all.includes('PK-10'), 'five days in a row: no order twice');
// the owner's own ticks
const t = run(T, { 'PK-7': true, 'PK-2': false, 'PK-6': true });
ok(ids(t.ship) === '1,3,6,7' && ids(t.check) === '2,13', 'tick a checked order in, untick one, add one by number: ' + ids(t.ship) + ' / ' + ids(t.check));
ok(run(T, { 'PK-8': true }).ship.every((o) => o.leadId !== 'PK-8'), 'a cancelled order cannot be added');
// printed before on another day
const p = run(T, {}, { '2026-12-16': { ids: ['PK-3'] } });
ok(ids(p.check).includes('3') && /พิมพ์ไปแล้ว 16 ธ\.ค\./.test(p.check.find((o) => o.leadId === 'PK-3').why), 'already printed on another day -> unticked with the day');
ok(ids(run(T, {}, { [T]: { ids: ['PK-1', 'PK-2'] } }).ship) === '1,2,3', 'printing the same day again changes nothing');
ok(run(T, {}, { [T]: { ids: ['PK-1', 'PK-8'] } }).dropped.join() === 'PK-8', 'cancelled after printing -> pull the parcel out');
// nothing falls through: left over from a printed day comes back unticked, a day nobody printed (Sunday) comes in as normal orders
const done17 = { '2026-12-17': { ids: [] } };
const c1 = run(T, {}, done17);
ok(ids(c1.check).includes('10') && /ค้างจาก 17 ธ\.ค\./.test((c1.check.find((o) => o.leadId === 'PK-10') || {}).why), 'not on the printed sheet of the 17th -> comes back on the 18th, unticked');
const c2 = run('2026-12-20', {}, { [T]: { ids: ['PK-1', 'PK-2', 'PK-3'] } });
ok(ids(c2.ship) === '9' && ids(c2.check) === '7,13', 'the 19th was never printed -> its orders are on the sheet of the 20th; leftovers of the 18th to check: ' + ids(c2.ship) + ' / ' + ids(c2.check));
ok(!ids(run('2026-12-20').ship), 'before the first printed sheet nothing is carried (those days went out the old way)');
// where did yesterday's orders go: every one is in exactly one group (owner: "39 orders yesterday, the sheet says 27")
const R = (st, day = T) => ctx.shipRecon(leads, orders, st, day, gone);
const rc = R(s);
ok(rc.total === 9 && rc.groups.reduce((a, g) => a + g.n, 0) === 9, 'groups add up to all orders confirmed yesterday: ' + rc.groups.map((g) => g.key + '=' + g.n).join(' '));
ok(rc.groups.map((g) => g.key + '=' + g.n).join() === 'ship=2,check=1,later=1,stock=1,nodate=1,mkp=1,gift=1,gone=1', 'each group counted, empty ones left out');
ok(rc.fromBefore === 1 && rc.groups[0].n + rc.fromBefore === s.ship.length, 'from yesterday + from earlier days = the sheet');
ok(/21 ธ\.ค\./.test(rc.groups.find((g) => g.key === 'later').list[0].why) && rc.groups.find((g) => g.key === 'check').list[0].no === 7, 'order number and reason for each one that is not on the sheet');
const rt = R(run(T, { 'PK-7': true, 'PK-6': true }));
ok(rt.groups[0].n === 4 && !rt.groups.some((g) => g.key === 'stock' || g.key === 'check'), 'ticked in by the owner -> moves to the sheet group');
// the GoSell file = every order of the day (owner: "send them all, the ones not due just wait, approve the ones that are due")
//   on the sheet = [ส่งได้] first, the rest tagged with what they wait for · an order is uploaded once, on its ship day it is only approved
const FROM = '2026-12-17';
const F = (st, sheet = s, day = T) => ctx.shipFile(orders, sheet, day, st, FROM);
const fids = (f) => [...new Set(f.rows.map((r) => r.leadId))].map((x) => x.slice(3)).join();
const tagOf = (f, n) => f.rows.find((r) => r.leadId === 'PK-' + n && r.first).notes.split(']')[0] + ']';
const f1 = F({});
ok(fids(f1) === '1,2,3,4,5,6,7' && f1.mode === 'first' && f1.nOk === 3 && f1.nHold === 4, 'every order confirmed yesterday + due today, due ones first: ' + fids(f1));
ok([1, 2, 3].every((n) => tagOf(f1, n) === '[ส่งได้]') && tagOf(f1, 4) === '[นัดส่ง 21 ธ.ค.]' && tagOf(f1, 5) === '[รอ]' && tagOf(f1, 6) === '[รอ]' && tagOf(f1, 7) === '[เช็กก่อน]', 'first word of the note says approve or wait');
ok(f1.rows.map((r) => r.seq).join() === '1,1,2,3,4,5,6,7' && ctx.gosellAoa(f1.rows).every((r) => r.length === 33), 'numbered 1..N, same 33 columns');
ok(!['8', '11', '14', '12', '10', '13'].some((n) => fids(f1).split(',').includes(n)), 'no cancelled, basket, marketplace or older waiting orders');
const rec1 = { ids: [], file: ['PK-1', 'PK-2', 'PK-3', 'PK-4', 'PK-5', 'PK-6', 'PK-7'], ok: ['PK-1', 'PK-2', 'PK-3'] };
ok(F({ [T]: rec1 }).mode === 'again' && F({ [T]: rec1 }).approve.length === 0, 'nothing new -> same file again, nothing extra to approve');
const f2 = F({ [T]: { ids: [], file: ['PK-1', 'PK-2'], ok: ['PK-1', 'PK-2'] } });
ok(fids(f2) === '3,4,5,6,7' && f2.mode === 'more' && f2.rows[0].seq === 1, 'file already downloaded -> only the new ones');
// on the ship day: in an earlier file already -> approve it, not upload it
const D21 = '2026-12-21', s21 = run(D21), f21 = F({ [T]: rec1 }, s21, D21);
ok(ids(s21.ship) === '4,12' && f21.approve.join() === 'PK-4' && !fids(f21).split(',').includes('4') && fids(f21).split(',').includes('12'), 'due on the 21st: the one uploaded on the 18th is only approved, the older one is in the new file: ' + fids(f21));
ok(fids(f21).split(',').includes('9') && tagOf(f21, 9) === '[เช็กก่อน]' , 'a day without a file is caught up, past its ship day = to check');
const s7 = run(T, { 'PK-7': true, 'PK-2': false }), f7 = F({ [T]: rec1 }, s7);
ok(f7.approve.join() === 'PK-7' && f7.stop.join() === 'PK-2', 'ticked in after the download -> approve too; unticked -> do not approve');
const fc = F({ '2026-12-17': { ids: [], file: ['PK-8', 'PK-5'], ok: [] } });
ok(fc.cancel.join() === 'PK-8', 'in an earlier file, cancelled in Pancake now -> cancel it in GoSell');
ok(F({ '2026-12-17': { ids: [], file: ['PK-8'], ok: [], done: ['PK-8'] } }).cancel.length === 0, 'marked as handled -> no longer shown');
const fo = ctx.shipFile(orders, s, T, { '2026-12-17': { ids: [], file: ['PK-900', 'PK-901'], ok: [] } }, FROM, new Set(['PK-900']));
ok(fo.cancel.join() === 'PK-901', 'an old order outside the 120 days the page reads is not called cancelled');
// print page and report
const h = ctx.shipSheetHtml(s, T);
ok(/3 ออเดอร์/.test(h) && (h.match(/class="box"/g) || []).length === 3 && /21 ธ\.ค\./.test(h) && /นับได้/.test(h), 'print page: total, one tick box per order, later days, space for the count');
ok(!/0811111111/.test(h) && !/ทดสอบ <b>/.test(h) && /ทดสอบ &lt;b>/.test(h), 'no phone numbers on the sheet, names escaped');
const m = ctx.shipSheetReport(s, T);
ok(/3 ออเดอร์/.test(m.subject) && /21 ธ\.ค\.: 2 ออเดอร์/.test(m.body) && !/ทดสอบ|0811/.test(m.body), 'report text: totals per day only');
console.log(bad ? `${bad} FAILED` : 'all passed');
process.exit(bad ? 1 : 0);
