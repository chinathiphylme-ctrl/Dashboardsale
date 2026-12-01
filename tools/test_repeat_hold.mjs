// node tools/test_repeat_hold.mjs — Export MC: same customer orders again within 7 days (owner 1 Dec 2026: was 14)
// (owner 28 Nov 2026: telesales order day 1 + page order day 2 for the same products -> 2 parcels, customer takes 1)
//   shared Product Code -> OnHold (จอง) + note · other products -> warning only · "ยืนยันซ้ำ" in the internal note -> never held
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
let bad = 0;
const ok = (c, m) => { if (!c) { bad++; console.log('FAIL', m); } else console.log('ok  ', m); };
const i = html.indexOf('/* ==================== MC REPEAT ORDERS');
const code = i < 0 ? '' : html.slice(i, html.indexOf('function buildMcRows(', i));
ok(code.length > 0, 'MC REPEAT ORDERS block present before buildMcRows');
ok(/function buildMcRows\(leads, products, contactAccountByLead, repeatCtx\)/.test(html), 'buildMcRows takes repeatCtx');
const body = html.slice(html.indexOf('function buildMcRows('), html.indexOf('\n}\n', html.indexOf('function buildMcRows(')));
ok(/mcRepeatOf\(/.test(body), 'buildMcRows calls mcRepeatOf');

const ctx = { channelLabel: (l) => l.ch || '', shortProductName: (s) => s };
vm.createContext(ctx);
try { vm.runInContext(code.replace(/^const /gm, 'var ') + '\nthis.idx = mcRepeatIndex; this.of = mcRepeatOf;', ctx); }
catch (e) { console.log('FAIL block does not run:', e.message); bad++; }
if (typeof ctx.of !== 'function') { console.log(`${bad} FAILED`); process.exit(1); }

const L = (id, date, at, extra = {}) => ({ 'Lead ID': id, __date: date, 'Lead Purchase Date': `${date} ${at}:00`, ch: 'เพจ', ...extra });
const P = (id, code, qty = 1) => ({ 'Lead ID': id, 'Product Code': code, 'Product Name': code, Quantity: qty });
function judge(history, keys, target, targetItems, histItems) {
  const custKeyByLead = new Map(Object.entries(keys));
  const index = ctx.idx(history, histItems, custKeyByLead);
  return ctx.of(target, targetItems, { index, custKeyByLead });
}
const T = L('PK-2', '2026-11-27', '09:00');
const TI = [P('PK-2', 'HM-DO-01', 2)];
let r;

r = judge([L('PK-1', '2026-11-26', '10:00', { ch: 'Telesales' }), T], { 'PK-1': 'K1', 'PK-2': 'K1' }, T, TI, [P('PK-1', 'HM-DO-01', 2), ...TI]);
ok(r && r.hold === true && r.shared === true, 'previous day, same SKU -> hold');
ok(r && /^⚠ ลูกค้าสั่งซ้ำ: PK-1/.test(r.text) && /ตรวจกับลูกค้าก่อนปล่อย/.test(r.text), 'hold note text: ' + (r && r.text));

r = judge([L('PK-1', '2026-11-27', '08:00')], { 'PK-1': 'K1', 'PK-2': 'K1' }, T, TI, [P('PK-1', 'HM-DO-01')]);
ok(r && r.hold, 'same day, earlier time -> hold');
r = judge([L('PK-1', '2026-11-27', '10:00')], { 'PK-1': 'K1', 'PK-2': 'K1' }, T, TI, [P('PK-1', 'HM-DO-01')]);
ok(r === null, 'same day, the other one is later -> not this one');

const A = L('PK-10', '2026-11-27', '09:00'), B = L('PK-11', '2026-11-27', '09:00');
const AB = [P('PK-10', 'HM-DO-01'), P('PK-11', 'HM-DO-01')], kAB = { 'PK-10': 'K1', 'PK-11': 'K1' };
ok(judge([A, B], kAB, A, [AB[0]], AB) === null, 'same time: smaller Lead ID is the first one (not held)');
r = judge([A, B], kAB, B, [AB[1]], AB);
ok(r && r.hold, 'same time: larger Lead ID is held (same export batch -> only the later one)');

const big = L('PK-9', '2026-11-27', '09:00'), small = L('PK-10', '2026-11-27', '09:00');
const bs = [P('PK-9', 'HM-DO-01'), P('PK-10', 'HM-DO-01')], kbs = { 'PK-9': 'K1', 'PK-10': 'K1' };
ok(judge([big, small], kbs, big, [bs[0]], bs) === null && judge([big, small], kbs, small, [bs[1]], bs)?.hold, 'Lead ID tie compares numbers (PK-9 before PK-10)');

r = judge([L('PK-1', '2026-11-26', '10:00')], { 'PK-1': 'K1', 'PK-2': 'K1' }, T, TI, [P('PK-1', 'HM-V9-01')]);
ok(r && r.hold === false && r.shared === false && /\(สินค้าอื่น\)/.test(r.text), 'other products -> warning only');

ok(judge([L('PK-1', '2026-11-20', '10:00')], { 'PK-1': 'K1', 'PK-2': 'K1' }, T, TI, [P('PK-1', 'HM-DO-01')])?.hold === true, '7 days before -> counted');
ok(judge([L('PK-1', '2026-11-19', '10:00')], { 'PK-1': 'K1', 'PK-2': 'K1' }, T, TI, [P('PK-1', 'HM-DO-01')]) === null, '8 days before -> ignored');

const TN = L('PK-2', '2026-11-27', '09:00', { 'Internal Notes': 'ลูกค้ายืนยันซ้ำ ต้องการ 2 ชุด' });
r = judge([L('PK-1', '2026-11-26', '10:00')], { 'PK-1': 'K1', 'PK-2': 'K1' }, TN, TI, [P('PK-1', 'HM-DO-01')]);
ok(r && r.hold === false && r.confirmed === true && /ยืนยันแล้ว/.test(r.text), '"ยืนยันซ้ำ" in the internal note -> not held, listed as confirmed');

ok(judge([L('PK-1', '2026-11-26', '10:00')], { 'PK-1': 'K1' }, T, TI, [P('PK-1', 'HM-DO-01')]) === null, 'no customer key for the order -> no verdict');
ok(judge([L('PK-1', '2026-11-26', '10:00')], { 'PK-1': 'K2', 'PK-2': 'K1' }, T, TI, [P('PK-1', 'HM-DO-01')]) === null, 'other customer -> no verdict');
ok(judge([L('PK-1', '2026-11-26', '10:00')], { 'PK-1': 'K1', 'PK-2': 'K1' }, T, TI, [P('PK-1', ' hm-do-01 ')])?.hold === true, 'SKU compare trims + ignores case');
ok(judge([], { 'PK-2': 'K1' }, T, TI, []) === null, 'no history -> no verdict');

r = judge([L('PK-1', '2026-11-20', '10:00'), L('PK-3', '2026-11-25', '10:00')], { 'PK-1': 'K1', 'PK-3': 'K1', 'PK-2': 'K1' }, T, TI,
  [P('PK-1', 'HM-V9-01'), P('PK-3', 'HM-DO-01')]);
ok(r && r.hold && r.prev.length === 2 && r.prev[0].id === 'PK-3', 'several earlier orders: newest first, any shared SKU -> hold');

console.log(bad ? `${bad} FAILED` : 'all passed');
process.exit(bad ? 1 : 0);
