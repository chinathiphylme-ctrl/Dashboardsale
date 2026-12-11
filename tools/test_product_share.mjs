// node tools/test_product_share.mjs — pie of sales by product (owner 11 Dec 2026) · made-up numbers only
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
let bad = 0;
const ok = (c, m) => { if (!c) { bad++; console.log('FAIL', m); } else console.log('ok  ', m); };
const a = html.indexOf('/* PRODUCT SHARE START'), b = html.indexOf('/* PRODUCT SHARE END */');
ok(a > 0 && b > a, 'block present');
// 11 Dec 2026: the page already had a donutArc (channel pie, radians) declared later — it silently replaced ours
const names = [...html.slice(a, b).matchAll(/function\s+([A-Za-z_$][\w$]*)\s*\(/g)].map(m => m[1]);
const count = (n) => [...html.matchAll(/function\s+([A-Za-z_$][\w$]*)\s*\(/g)].filter(m => m[1] === n).length;
names.forEach(n => ok(count(n) === 1, `function ${n} declared once in the page`));
ok(/data-view="share"[^>]*>สัดส่วน</.test(html) && /data-view="units"[^>]*>ชิ้น</.test(html), 'short toggle labels (no wrap on phones)');
const ctx = {};
vm.createContext(ctx);
vm.runInContext(html.slice(a, b) + '\nthis.S = productShareSlices; this.arc = psArc; this.pct = psPct; this.esc = psEsc;', ctx);
const r = ctx.S([
  { product: 'Gluta Collagen', revenue: 1000, units: 2 },
  { product: 'Daily Oils Blend', revenue: 3000, units: 6 },
  { product: 'เอกสาร / ของแถม', revenue: 0, units: 5 },
  { product: 'GABA', revenue: -50, units: 0 },
]);
ok(r.total === 4000, 'total = paid revenue only');
ok(r.rows.map(x => x.product).join('|') === 'Daily Oils Blend|Gluta Collagen', 'best seller first, zero / negative out');
ok(r.rows[0].share === 0.75 && r.rows[0].a0 === 0 && r.rows[0].a1 === 270 && r.rows[1].a1 === 360, 'shares and angles add up to 360');
ok(r.zero.join() === 'เอกสาร / ของแถม', 'zero-baht products with units listed under the pie');
ok(ctx.S([]).rows.length === 0 && ctx.S(null).total === 0, 'empty period');
ok(/^M100\.00 8\.00A92 92 0 1 1 /.test(ctx.arc(100, 100, 92, 58, 0, 270)), 'arc starts at 12 o\'clock, large-arc flag for > 180°');
ok(/ 0 0 1 /.test(ctx.arc(100, 100, 92, 58, 0, 90)), 'small arc flag for < 180°');
ok(ctx.pct(0.75) === '75%' && ctx.pct(0.034) === '3.4%', 'percent: whole above 10%, one decimal below');
ok(ctx.esc('<b>"x"&') === '&lt;b&gt;&quot;x&quot;&amp;', 'names escaped');
console.log(bad ? `${bad} FAILED` : 'all passed');
process.exit(bad ? 1 : 0);
