// node tools/test_y12.mjs — owner 25 Nov 2026: the 12-month sales chart moved here from the CRM. Actual sales and the CRM pipeline
// are separate bars (not stacked together); company or CRM team; totals only (no customer data)
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const sync = readFileSync(new URL('./pancake_sync.mjs', import.meta.url), 'utf8');
let bad = 0;
const ok = (c, m) => { if (!c) { bad++; console.log('FAIL', m); } else console.log('ok  ', m); };
const i0 = html.indexOf('/* Y12 START */'), i1 = html.indexOf('/* Y12 END */');
ok(i0 > 0 && i1 > i0, 'chart code present');
const code = html.slice(i0, i1);
const store = {};
const ctx = {
  DATA: { months: [{ key: '2026-09', sales: 250000 }, { key: '2026-10', sales: 120000 }, { key: '2026-11', sales: 160901 }] },
  localStorage: { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); } },
  document: { getElementById: () => null },
};
vm.createContext(ctx);
vm.runInContext(code, ctx);
const NOW = new Date(2026, 10, 25);
ctx.CRM_PIPE = { '2026-11': { appt: 4133, talk: 266228, noans: 201268, new: 394331, won: 90000 }, '2026-10': { won: 70000 } };
let R = ctx.y12Rows(NOW);
ok(R.length === 12 && R[0].mk === '2025-12' && R[11].mk === '2026-11' && R[11].cur && R[11].label === 'พ.ย. 69', 'last 12 months, this month last');
ok(R[10].sale === 120000 && R[9].sale === 250000 && R[11].sale === 160901 && R[0].sale === 0, 'company: actual sales from the dashboard');
ok(R[11].pipe === 4133 + 266228 + 201268 + 394331 && R[10].pipe === 0, 'pipeline per month from the CRM totals');
ctx.y12SetScope('crm');
R = ctx.y12Rows(NOW);
ok(R[11].sale === 90000 && R[10].sale === 70000 && R[0].sale === null, 'CRM team: the CRM sales it sent (none = no bar)');
ctx.y12SetScope('all');
const svg = ctx.y12Svg(ctx.y12Rows(NOW));
ok((svg.match(/data-y12m="/g) || []).length === 12, '12 months drawn');
ok((svg.match(/data-y12s="2026-11:sale"/g) || []).length === 1 && (svg.match(/data-y12s="2026-11:(appt|talk|noans|new)"/g) || []).length === 4, 'this month: one sales bar + a separate pipeline bar of 4 stages');
ok(!/data-y12s="2026-10:(appt|talk|noans|new)"/.test(svg), 'no pipeline bar where the CRM kept none');
ok(svg.includes('1.6 แสน') && svg.includes('8.7 แสน'), 'labels: sales on each bar, this month\'s pipeline total');
ok(!svg.includes('class="y12-tgt"'), 'no target line until one is set');
ctx.y12SetTarget(200000);
ok(ctx.y12Svg(ctx.y12Rows(NOW)).includes('class="y12-tgt"'), 'target line once set (kept on this device)');
ctx.y12LoadTargets({ all: 3000000, crm: 500000, pipe: 900000 });
ok(ctx.y12Target() === 3000000, 'team target from the CRM wins over this device');
let sv2 = ctx.y12Svg(ctx.y12Rows(NOW));
ok((sv2.match(/class="y12-tgt/g) || []).length === 2 && sv2.includes('เป้า pipeline'), 'sales target + pipeline target lines');
ok(ctx.y12Card(NOW).includes('ตั้งจาก CRM') && !ctx.y12Card(NOW).includes('id="y12Tgt"'), 'shared target: no local input, says where it is set');
ctx.y12LoadTargets({ all: -5, crm: 'x' });
ok(ctx.y12Target() === 200000, 'bad shared targets ignored (back to this device)');
const card = ctx.y12Card(NOW);
ok(card.includes('ยอดขายจริง') && card.includes('พร้อมซื้อ') && card.includes('ยังไม่เคยติดต่อ'), 'legend: actual sales + the 4 stages');
ok(card.includes('data-y12w="all"') && card.includes('data-y12w="crm"') && card.includes('ไม่ใช่ยอดขาย'), 'switch company / CRM team; says pipeline is not sales');
ok((card.match(/<tr data-y12r=/g) || []).length === 12, 'table view: one row per month');
// owner 8 Dec 2026: "คาดว่าจะได้" — the CRM sends x_<stage> (value x the real buy share after a call); bars use it, the full value stays in the text
ctx.y12LoadTargets(null); ctx.y12SetTarget(0);
ctx.CRM_PIPE = { '2026-11': { appt: 10000, talk: 400000, noans: 300000, new: 500000, won: 90000, x_appt: 1000, x_talk: 40000, x_noans: 21000, x_new: 35000 },
  '2026-10': { appt: 2000, talk: 100000, noans: 50000, new: 80000 } };
R = ctx.y12Rows(NOW);
ok(R[11].pipe === 1000 + 40000 + 21000 + 35000 && R[11].full === 1210000 && R[11].est, 'expected: this month uses x_ values, full value kept');
ok(R[10].pipe === Math.round(2000 * 0.1) + Math.round(100000 * 0.1) + Math.round(50000 * 0.07) + Math.round(80000 * 0.07) && R[10].full === 232000,
  'a month without x_ uses the newest shares');
let ec = ctx.y12Card(NOW);
ok(ec.includes('คาดว่าจะได้ ฿97,000') && ec.includes('ลูกค้าในคิวทั้งหมด ฿1,210,000'), 'headline: expected first, full value second');
ok(ec.includes('ยังไม่ตกลง 10%') && ec.includes('เงียบไปแล้ว 7%'), 'note shows the real buy shares');
ok(ctx.y12Svg(R).includes('8.7 หมื่น') === false && ctx.y12Svg(R).includes('9.7 หมื่น'), 'bar label = expected total');
ctx.CRM_PIPE = { '2026-11': { appt: 4133, talk: 266228, noans: 201268, new: 394331 } };
R = ctx.y12Rows(NOW);
ok(R[11].pipe === R[11].full && !R[11].est && !ctx.y12Card(NOW).includes('คาดว่าจะได้'), 'no x_ anywhere: full value as before');
ctx.CRM_PIPE = { 'bad': { appt: 1 } };
ok(ctx.y12Rows(NOW)[11].pipe === 0 && /data-y12w="crm"[^>]*disabled/.test(ctx.y12Card(NOW)), 'bad or missing CRM data: no pipeline, CRM switch off');
// wiring
ok(html.includes("if(typeof renderY12 === 'function') renderY12();"), 'drawn with the rest of the sales page');
ok(html.includes('id="y12Card"') && html.indexOf('id="y12Card"') > html.indexOf('id="productChart"'), 'card sits under the product chart (not at the top)');
ok((html.match(/if\(pub\.crmPipe !== undefined && typeof y12Load === 'function'\) y12Load\(pub\.crmPipe\);/g) || []).length === 2, 'loaded from both kinds of round load');
ok(html.includes("if(typeof CRM_PIPE !== 'undefined' && CRM_PIPE) masked.crmPipe = CRM_PIPE;") && html.includes("if(typeof CRM_TGT !== 'undefined' && CRM_TGT) masked.crmTargets = CRM_TGT;"), 'a save from the web keeps them');
ok((html.match(/if\(pub\.crmTargets !== undefined && typeof y12LoadTargets === 'function'\) y12LoadTargets\(pub\.crmTargets\);/g) || []).length === 2 && /crm_team_cfg\.json/.test(sync) && /masked\.crmTargets = crmTargets/.test(sync), 'targets carried by the sync and loaded');
ok(/crm_pipe_snap\.json/.test(sync) && /masked\.crmPipe = crmPipe/.test(sync) && /\['orderEdits', 'ads', 'productAds', 'productAdsPage'\]/.test(sync), 'the 30-minute sync carries the CRM totals (and keeps productAdsPage)');
console.log(bad ? `${bad} FAILED` : 'all passed');
process.exit(bad ? 1 : 0);
