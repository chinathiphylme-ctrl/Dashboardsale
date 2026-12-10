// node tools/test_stock.mjs — owner 9 Dec 2026: stock card from our own stock ledger (Excel -> sync -> pub.stock), not Pancake's stock
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { parseStockRows, stockDate, stockType, stockQty, sameStock } from './stock_ledger.mjs';
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const sync = readFileSync(new URL('./pancake_sync.mjs', import.meta.url), 'utf8');
let bad = 0;
const ok = (c, m) => { if (!c) { bad++; console.log('FAIL', m); } else console.log('ok  ', m); };

// --- ledger file reader
ok(stockDate(46365) === '2026-12-09', 'Excel date number');
ok(stockDate('9/12/2569') === '2026-12-09' && stockDate('09/12/2026') === '2026-12-09' && stockDate('2026-12-09') === '2026-12-09', 'Thai d/m/y (B.E. or A.D.) and ISO');
ok(stockDate('31/02/2026') === null && stockDate('abc') === null, 'bad dates rejected');
ok(stockType('นับสต็อก') === 'count' && stockType('ของเข้า') === 'in' && stockType('ปรับ') === 'adj' && stockType('อื่นๆ') === null, 'types');
ok(stockQty('8,191') === 8191 && stockQty(-196) === -196 && stockQty('x') === null, 'quantities');
const aoa = [
  ['สมุดสต็อก Hylme'],
  ['วันที่', 'สินค้า', 'ประเภท', 'จำนวน', 'หมายเหตุ'],
  [46365, 'Daily Oils Blend', 'นับสต็อก', 8191, 'จากรายงาน'],
  [null, null, null, null, null],
  ['10/12/2569', 'Magnesium Bisglycinate', 'ของเข้า', '500', 'ลูกค้า 0811111111'],
  [46366, '', 'ของเข้า', 5, ''],
];
const res = parseStockRows(aoa);
ok(res.rows.length === 2 && res.bad.length === 1 && /แถว 6/.test(res.bad[0]), 'bad row skipped with its row number, blank row ignored');
ok(JSON.stringify(res.rows[1]) === JSON.stringify({ d: '2026-12-10', p: 'Magnesium Bisglycinate', t: 'in', q: 500 }), 'only date/product/type/qty go out — no notes');
ok(!JSON.stringify(res).includes('0811111111'), 'notes (could hold a phone) never published');
ok(parseStockRows([['a', 'b']]).bad.length === 1, 'no header -> warning, no rows');
ok(sameStock({ at: 'x', rows: res.rows }, { at: 'y', rows: res.rows }) && !sameStock({ rows: res.rows }, { rows: [] }), 'only a re-save (same rows) is not a change');

// --- sync wiring
ok(/readStockLedger\(XLSX/.test(sync) && /masked\.stock = stock/.test(sync) && /pipeSame && stockSame/.test(sync), 'sync reads the ledger, publishes it, and a ledger change alone triggers a round');
ok(/stockSame \? \(pub\.stock \|\| null\)/.test(sync), 'unreadable / missing file keeps the previous round\'s ledger');

// --- page wiring
const i0 = html.indexOf('/* STOCK START */'), i1 = html.indexOf('/* STOCK END */');
ok(i0 > 0 && i1 > i0, 'stock code present');
ok((html.match(/stockLoad\(pub\.stock\)/g) || []).length === 2, 'loaded from both kinds of round load');
ok(html.includes("masked.stock = STOCK_LEDGER"), 'saving a round from the page keeps the ledger');
ok(html.includes('id="stockRow"') && /renderSalesTarget\(\);\n\s*renderStock\(\);/.test(html), 'card drawn with the KPIs');
ok(html.includes('STOCK_LINES = identityHistoryProducts;'), 'sales = all orders after cancellations, before product/team filters');

// --- calculation
const ctx = {};
vm.createContext(ctx);
vm.runInContext(html.slice(i0, i1) + '\nthis.S=stockSummary;this.A=stockAddDays;', ctx);
const L = (p, d, q) => ({ __short: p, __date: d, Quantity: q });
const ledger = { rows: [
  { d: '2026-12-01', p: 'Daily Oils Blend', t: 'count', q: 9000 },        // older count, replaced
  { d: '2026-12-09', p: 'Daily Oils Blend', t: 'count', q: 8191 },
  { d: '2026-12-09', p: 'Daily Oils Blend', t: 'in', q: 100 },            // same day, after the count in the file -> applied
  { d: '2026-12-09', p: 'Magnesium Bisglycinate', t: 'count', q: -196 },  // pre-order
  { d: '2026-12-12', p: 'Magnesium Bisglycinate', t: 'in', q: 300 },
  { d: '2026-12-09', p: 'Gluta Collagen', t: 'count', q: 40 },
  { d: '2026-12-11', p: 'Gluta Collagen', t: 'adj', q: -2 },
] };
const lines = [
  L('Daily Oils Blend', '2026-12-09', 50),     // count day: already in the count
  L('Daily Oils Blend', '2026-12-10', 30),
  L('Daily Oils Blend', '2026-12-12', '20'),
  L('Daily Oils Blend', '2026-12-14', 99),     // after today: ignored
  L('Magnesium Bisglycinate', '2026-12-10', 10),
  L('Gluta Collagen', '2026-12-11', 28),
  L('GABA', '2026-12-05', 4),                  // sold, no ledger row
  L('Pocket EVOO', '2026-10-01', 3),           // no ledger row, not sold in 28 days -> hidden
];
const r = Object.fromEntries(ctx.S(ledger, lines, '2026-12-13').map((o) => [o.p, o]));
const dob = r['Daily Oils Blend'];
ok(dob.count === 8191 && dob.countDate === '2026-12-09' && dob.ins === 100 && dob.sold === 50 && dob.left === 8241, 'left = latest count + goods in after it − sold after the count day');
ok(dob.s7 === 100 && dob.mtd === 100 && Math.abs(dob.avg - 100 / 28) < 1e-9 && dob.status === 'ok', 'sold 7 days / this month / average per day');
ok(r['Magnesium Bisglycinate'].left === 94 && r['Magnesium Bisglycinate'].status !== 'pre', 'pre-order filled by goods in');
const g = r['Gluta Collagen'];
ok(g.left === 10 && g.status === 'low' && Math.abs(g.days - 10 / (28 / 28)) < 1e-9, 'adjustment counted; under 14 days left = low');
ok(r.GABA && r.GABA.status === 'nocount' && r.GABA.left === undefined, 'sold but never counted -> shown as "no count yet"');
ok(!r['Pocket EVOO'], 'not counted and not sold lately -> hidden');
// 9 Dec 2026 owner: "ยาวๆ แปลกๆ" — old product sold last month only drops off; one line per product; pre-order number shown once
ok(!ctx.S(ledger, [L('Magnesium Glycinate', '2026-11-24', 2)], '2026-12-09').some((o) => o.p === 'Magnesium Glycinate'), 'never counted, sold only last month (before the last 7 days) -> hidden');
ok(!html.includes('class="sk-how"') && html.includes('<tr title="${E(how)}"><td class="sk-name">${E(o.p)}</td>'), 'how-it-was-counted text only in the hover tooltip');
ok(html.includes(`'<span class="sk-tag sk-bad">พรีออเดอร์ รอของเข้า</span>'`), 'pre-order tag without repeating the number');
ok(/\.ov-pair\{[^}]*align-items:stretch/.test(html) && /\.ov-pair \.st-grid\{[^}]*grid-template-columns:1fr/.test(html) && /@container \(min-width:620px\)/.test(html), 'target and stock same height (target items stacked); target full row -> 3 across');
const pre = ctx.S({ rows: [{ d: '2026-12-09', p: 'GABA', t: 'count', q: -116 }] }, [L('GABA', '2026-12-10', 4)], '2026-12-10')[0];
ok(pre.left === -120 && pre.status === 'pre', 'negative = pre-order waiting for stock');
ok(ctx.S({ rows: [{ d: '2026-12-09', p: 'X', t: 'count', q: 0 }] }, [], '2026-12-10')[0].status === 'out', 'zero = out');
ok(ctx.S(null, lines, '2026-12-13').every((o) => o.status === 'nocount'), 'no ledger -> nothing counted');
ok(ctx.A('2026-12-01', -1) === '2026-11-30', 'date math across months');

// --- withdrawals (เบิก, owner 10 Dec 2026): no Pancake order, subtract from what is left after the count day
const led2 = { rows: [{ d: '2026-12-09', p: 'Olive', t: 'count', q: 100 }, { d: '2026-12-11', p: 'Olive', t: 'in', q: 20 }] };
const mv = [
  { id: 1, d: '2026-12-08', p: 'Olive', q: 5, reason: 'ของตัวอย่าง' },      // before the count: already in the count
  { id: 2, d: '2026-12-10', p: 'Olive', q: 3, reason: 'แจก / ของแถม' },
  { id: 3, d: '2026-12-12', p: 'Olive', q: 2, reason: 'ของเสีย / แตก' },     // same day as the second count below
  { id: 4, d: '2026-12-20', p: 'Olive', q: 9, reason: 'อื่น ๆ' },            // future date: not yet
];
const w = ctx.S(led2, [L('Olive', '2026-12-10', 4)], '2026-12-13', mv)[0];
ok(w.out === 5 && w.ins === 20 && w.left === 100 + 20 - 5 - 4, 'withdrawals after the count are subtracted, before it / future ones are not: ' + JSON.stringify({ out: w.out, left: w.left }));
ok(w.s7 === 4 && w.mtd === 4, 'withdrawals are not sales');
const w2 = ctx.S({ rows: [{ d: '2026-12-09', p: 'Olive', t: 'count', q: 100 }, { d: '2026-12-12', p: 'Olive', t: 'count', q: 90 }] }, [], '2026-12-13', mv)[0];
ok(w2.left === 90 && w2.out === 0, 'a new count replaces earlier withdrawals (count = end of day, so a withdrawal on the count day is already in it)');
ok(ctx.S(led2, [], '2026-12-13')[0].left === 120, 'no withdrawals argument -> same as before');
ok(/'stockRow', 'stockRowOps'/.test(html) && /e\.id === 'stockRowOps' \? html \+ stockMovesHtml/.test(html), 'withdraw form only in the Operation page stock tab');
ok(/stockMoves:\{\n\s*load:\(\) => api\('\/stock-moves'/.test(html) && /stockMovesLoad\(\);\n\s*const list = stockSummary\(STOCK_LEDGER, STOCK_LINES, stDateTH\(new Date\(\)\), STOCK_MOVES\)/.test(html), 'moves loaded from the API and used in the card');
ok(/addEventListener\('click', stockMoveClick\)/.test(html), 'withdraw buttons wired');
const fn = readFileSync(new URL('../supabase/functions/hylme-dash/index.ts', import.meta.url), 'utf8');
ok(/path === '\/stock-moves'/.test(fn) && /'smove-set', vault, \['admin', 'viewer'\]/.test(fn) && /SET deleted_at = now\(\)/.test(fn), 'API: staff and admin can add, delete = hide');
console.log(bad ? `${bad} FAILED` : 'all passed');
process.exit(bad ? 1 : 0);
