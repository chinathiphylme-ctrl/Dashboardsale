// node tools/test_channel_fb_total.mjs — channel table: "รวม Facebook" row (owner 11 Dec 2026: "ถ้า 2 เพจรวมกัน ได้ประมาณเท่าไหร่")
// ratios come from the summed totals, not an average of the pages
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
let bad = 0;
const ok = (c, m) => { if (!c) { bad++; console.log('FAIL', m); } else console.log('ok  ', m); };
const i = html.indexOf('function chanFbTotal(');
const code = i < 0 ? '' : html.slice(i, html.indexOf('\n}\n', i) + 2);
ok(!!code, 'chanFbTotal present');
ok(/const fbT = chanFbTotal\(stats\)/.test(html) && /s\.channel === fbT\.after/.test(html), 'table adds the row after the last Facebook page');
const ctx = {};
vm.createContext(ctx);
try { vm.runInContext(code + '\nthis.T = chanFbTotal;', ctx); } catch (e) { bad++; console.log('FAIL runs:', e.message); }
const near = (a, b) => Math.abs(a - b) < 1e-6;
const S = [
  { channel: 'Facebook Hylme', orders: 10, sales: 10000, units: 20, mktCost: 4000, mktInq: 40 },
  { channel: 'Facebook Hylme ครบจบเรื่องไขมัน', orders: 20, sales: 20000, units: 60, mktCost: 5000, mktInq: 50 },
  { channel: 'Instagram', orders: 3, sales: 2000, units: 3, mktCost: null, mktInq: null },
  { channel: 'CRM (LINE)', orders: 30, sales: 40000, units: 70, mktCost: null, mktInq: null },
];
const t = ctx.T(S);
ok(t && t.after === 'Facebook Hylme ครบจบเรื่องไขมัน' && t.row.channel === 'รวม Facebook ที่มีค่าโฆษณา (2 เพจ)', 'only Facebook pages, placed after the last one');
ok(t.row.orders === 30 && t.row.sales === 30000 && t.row.units === 80 && t.row.mktCost === 9000 && t.row.mktInq === 90, 'sums');
ok(near(t.row.mktPct, 30) && near(t.row.cpi, 100) && near(t.row.cpo, 300) && near(t.row.roas, 30000 / 9000), '%cost / cost per inquiry / CPO / ROAS from the totals');
ok(near(t.row.aov, 1000) && near(t.row.upo, 80 / 30), 'sales per order / units per order from the totals');
ok(ctx.T([S[0], S[3]]) === null, 'one Facebook page: no total row');
// owner 11 Dec 2026: "มันต้องรวมแค่ 2 เพจที่มี cost" — a page without ads cost (นอน) is left out of the total
const NON = { channel: 'Facebook Hylme ครบจบเรื่องนอน', orders: 3, sales: 3000, units: 3, mktCost: null, mktInq: null };
const w = ctx.T([S[0], S[1], NON, S[3]]);
ok(w && w.row.channel === 'รวม Facebook ที่มีค่าโฆษณา (2 เพจ)' && w.row.orders === 30 && w.row.sales === 30000 && w.row.units === 80,
  'page without ads cost is not summed');
ok(w.after === 'Facebook Hylme ครบจบเรื่องนอน', 'row still sits under the last Facebook row');
ok(ctx.T([S[0], NON]) === null, 'only one page with ads cost: no total row');
ok(ctx.T([S[0], { ...S[1], mktCost: 0 }]) === null, 'cost 0 counts as no ads');
ok(ctx.T([{ ...S[0], mktCost: null, mktInq: null }, { ...S[1], mktCost: null, mktInq: null }]) === null, 'no ads data at all: no total row');
console.log(bad ? `${bad} FAILED` : 'all passed');
process.exit(bad ? 1 : 0);
