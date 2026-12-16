// node tools/test_meta_ads.mjs — import a Meta Ads Manager CSV (ad level, per day): spend per product + spend/inquiries per page
// (owner 23 Nov 2026: took over the daily ads sheet; rules found from the owner's own sheet 1–22 Nov)
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
let bad = 0;
const ok = (c, m) => { if (!c) { bad++; console.log('FAIL', m); } else console.log('ok  ', m); };
const grab = (start, end) => { const i = html.indexOf(start); if (i < 0) return ''; const j = html.indexOf(end, i); return j < 0 ? '' : html.slice(i, j); };
const items = grab('const PRODUCT_ADS_ITEMS', '\n/* ลำดับด้านบน');
const core = grab('/* ---- นำเข้าไฟล์ CSV จาก Meta Ads Manager', '// ---- /meta ads core');
ok(!!core && /function metaAdsBuild\(/.test(core), 'Meta Ads import core present');
ok(/\{key:'การรับรู้'/.test(items), 'product list has การรับรู้ (awareness) at the end, like the sheet');
ok(/id="metaAdsFile"/.test(html) && /onclick="metaAdsSave\(\)"/.test(html), 'file picker + save button on the backend page');
const ctx = { ADS_CHANNELS: { 'Hylme': 'Facebook Hylme', 'ไขมัน': 'Facebook Hylme ครบจบเรื่องไขมัน', 'นอน': 'x', 'ผิว': 'y' } };
vm.createContext(ctx);
vm.runInContext(items.replace(/^const /gm, 'var ') + '\n' + core.replace(/^const /gm, 'var ') +
  '\nthis.parse = metaCsvParse; this.build = metaAdsBuild; this.split = metaAdsSplitRow;', ctx);
if (!ctx.build) { console.log(`${bad + 1} FAILED`); process.exit(1); }

const H = 'เริ่มการรายงาน,สิ้นสุดการรายงาน,ชื่อโฆษณา,ชื่อชุดโฆษณา,ชื่อแคมเปญ,จำนวนเงินที่ใช้จ่ายไป (THB),การสนทนาผ่านการส่งข้อความที่เริ่มขึ้น';
const L = (d, ad, set, camp, v, inq = '') => [d, d, ad, set, camp, v, inq].map((x) => (/[",]/.test(String(x)) ? '"' + String(x).replace(/"/g, '""') + '"' : x)).join(',');
const csv = '﻿' + [H,
  L('2026-11-10', 'Daily Oils อบอุ่น', 'น้ำมันมะกอก', 'OP - MSG - เพจ ไขมัน - Daily', 232.58, 5),
  L('2026-11-10', 'เหมาะกับใคร', 'บรอด', 'RE - MSG - เพจ ไขมัน - ภาพเปิดขาย', 100, 2),
  L('2026-11-10', 'วิดีโอ 3+1/6+2', 'Inbox 365D', 'RE - MSG - เพจ ไขมัน - คลิปโปรใหม่ 3+1/6+2', 903.18, 4),
  L('2026-11-10', 'ทองคำเหลว', 'บรอด - น้ำมันมะกอก', 'OP - MSG - เพจ Hylme - EVOO', 1118.33, 6),
  L('2026-11-10', 'New GABA', 'GABA กลุ่มที่ 1', 'Pre-Order - เพจ Hylme - Hylme GABA', 761.08, 1),
  L('2026-11-10', 'EVOO ซอง', 'EVOO ซอง 1', 'Pre-Order - เพจ Hylme - Hylme Pocket EVOO', 727.61, 0),
  L('2026-11-10', 'New GABA', 'คนที่ซื้อแล้วเพจ นอน - GABA', 'RE - MSG - Pre Order - เพจ Hylme - คนที่เคยซื้อแล้ว 365D', 121.07, 0),
  L('2026-11-10', 'New Magnesium', 'คนที่ซื้อแล้วเพจ นอน - MAG', 'RE - MSG - Pre Order - เพจ Hylme - คนที่เคยซื้อแล้ว 365D', 106.43, 0),
  L('2026-11-10', 'D3K2', 'D3K2 1', 'Pre-Order - เพจ Hylme - Hylme D3K2', 95.12, 0),
  L('2026-11-10', 'Marketing Manager', 'สนใจการตลาด', 'HYLME is Hiring | Marketing Manager', 13.03, 0),
  L('2026-11-10', 'Marketing Manager', 'สนใจการตลาด', 'เพจ Hylme - HYLME is Hiring | Marketing Manager', 147.33, 0),
  L('2026-11-10', 'ไม่มีเงิน', 'x', 'OP - MSG - เพจ Hylme - Daily', 0, 0),
  L('2026-11-11', 'a, "quoted"', 'x', 'OP - MSG - เพจ Hylme - Daily', 50.5, 3),
].join('\r\n') + '\r\n';
ok(ctx.parse('a,"b, c","d ""e"""\r\n1,2,3')[0][1] === 'b, c' && ctx.parse('a,"b, c","d ""e"""')[0][2] === 'd "e"', 'CSV: quoted commas and quotes');
const r = ctx.build(csv, {});
const P = (d, k) => (r.productRows.find((x) => x.date === d && x.product === k) || {}).cost;
const G = (d, p) => r.pageRows.find((x) => x.date === d && x.page === p) || {};
ok(r.dates.join() === '2026-11-10,2026-11-11', 'one result per day in the file');
// 3 ธ.ค. 69 (owner): โปรหลายสินค้า (3+1/6+2/คละ) = แถว โปรคละ ทั้งก้อน — เดิมแบ่งครึ่ง Daily/Gluta
ok(Math.abs(P('2026-11-10', 'Daily Oils') - (232.58 + 100)) < 0.011, 'Daily = Daily campaigns + campaigns without a product name (3+1 not included)');
ok(Math.abs(P('2026-11-10', 'โปรคละ') - 903.18) < 0.011 && !P('2026-11-10', 'Gluta'), '3+1/6+2 promo: whole campaign to โปรคละ, nothing to Gluta');
ok(P('2026-11-10', 'EVOO(ข)') === 1118.33, 'EVOO / Olive campaigns = EVOO(ข)');
ok(Math.abs(P('2026-11-10', 'GABA') - (761.08 + 121.07)) < 0.011, 'Pre-Order GABA + GABA ads inside the 365D campaign');
ok(P('2026-11-10', 'Mag 60') === 106.43 && P('2026-11-10', 'D3K2') === 95.12 && P('2026-11-10', 'EVOO(ซ)') === 727.61, 'Mag 60 / D3K2 / Pocket EVOO = EVOO(ซ)');
ok(Math.abs(P('2026-11-10', 'การรับรู้') - 160.36) < 0.011, 'Hiring campaigns = การรับรู้');
ok(P('2026-11-10', 'Mag 30') === 0 && P('2026-11-10', 'Fiber') === 0, 'products with no spend get 0 (old numbers replaced)');
const sum = r.productRows.filter((x) => x.date === '2026-11-10').reduce((n, x) => n + x.cost, 0);
ok(Math.abs(sum - r.total['2026-11-10']) < 0.05, 'products add up to the file total');
ok(Math.abs(G('2026-11-10', 'ไขมัน').cost - (232.58 + 100 + 903.18 + 13.03)) < 0.011, 'page from campaign name; Hiring campaign without a page name = ไขมัน (owner sheet)');
ok(Math.abs(G('2026-11-10', 'Hylme').cost - (1118.33 + 761.08 + 727.61 + 121.07 + 106.43 + 95.12 + 147.33)) < 0.011, 'Hylme page: ad set naming another page does not move it');
ok(G('2026-11-10', 'ไขมัน').inq === 11 && G('2026-11-10', 'Hylme').inq === 7, 'ยอดทัก = messaging conversations started, per page');
ok(G('2026-11-10', 'นอน').cost === 0 && G('2026-11-10', 'นอน').inq === 0, 'pages with no spend get 0');
ok(r.defaults.some(([c]) => /ภาพเปิดขาย/.test(c)) && !r.defaults.some(([c]) => /Daily/.test(c)), 'campaigns counted as Daily only because they name no product are listed for review');
ok(!r.unknownPage.length && !r.unknownProd.length && !r.errors.length, 'nothing unresolved');
ok(Math.abs(P('2026-11-11', 'Daily Oils') - 50.5) < 0.011 && G('2026-11-11', 'Hylme').inq === 3, 'second day');

const r2 = ctx.build(csv.replace('OP - MSG - เพจ Hylme - EVOO', 'OP - MSG - EVOO ใหม่'), {});
ok(r2.unknownPage.length === 1 && r2.unknownPage[0][0] === 'OP - MSG - EVOO ใหม่', 'campaign with no page name: asked, not guessed');
const r3 = ctx.build(csv.replace('OP - MSG - เพจ Hylme - EVOO', 'OP - MSG - EVOO ใหม่'), { 'OP - MSG - EVOO ใหม่': 'Hylme' });
ok(!r3.unknownPage.length && Math.abs(G.call(null, '2026-11-10', 'Hylme').cost - (r3.pageRows.find((x) => x.date === '2026-11-10' && x.page === 'Hylme') || {}).cost) < 0.011, 'the chosen page is remembered and used');
const r4 = ctx.build(csv.replace(/New Magnesium/, 'ภาพใหม่').replace('คนที่ซื้อแล้วเพจ นอน - MAG', 'กลุ่มใหม่'), {});
ok(r4.unknownProd.length === 1, 'pre-order ad that names no product: reported, not guessed');
let threw = '';
try { ctx.build(csv.replace(/2026-11-11,2026-11-11/, '2026-11-11,2026-11-12'), {}); } catch (e) { threw = e.message; }
ok(/แยกรายวัน/.test(threw), 'a range summary (not per day) is refused');
threw = '';
try { ctx.build(csv.replace(',ชื่อแคมเปญ,', ',x,'), {}); } catch (e) { threw = e.message; }
ok(/ชื่อแคมเปญ/.test(threw), 'missing campaign name column: says which column');
const r5 = ctx.build(csv.replace(',การสนทนาผ่านการส่งข้อความที่เริ่มขึ้น', ',อื่น'), {});
ok(G.call(null) && r5.pageRows.every((x) => x.inq === null), 'no inquiries column: ยอดทัก left as before (null)');

// ---- 24 Nov 2026: MKT cost แยกสินค้า per page (owner: pick a page at the top, see that page's table)
{
  const PP = (rr, d, p, k) => (rr.productPageRows.find((x) => x.date === d && x.page === p && x.product === k) || {}).cost;
  ok(Array.isArray(r.productPageRows) && r.productPageRows.length === 2 * 4 * r.productRows.length / 2, 'page × product rows for every day, page and product');
  ok(Math.abs(PP(r, '2026-11-10', 'Hylme', 'GABA') - (761.08 + 121.07)) < 0.01 && PP(r, '2026-11-10', 'ไขมัน', 'GABA') === 0, 'GABA spend lands on the page in the campaign name');
  ok(Math.abs(PP(r, '2026-11-10', 'ไขมัน', 'การรับรู้') - 13.03) < 0.01 && Math.abs(PP(r, '2026-11-10', 'Hylme', 'การรับรู้') - 147.33) < 0.01, 'Hiring: old campaign on ไขมัน (fixed), new one on Hylme');
  const sumBy = (rr, f) => { const m = {}; rr.productPageRows.forEach((x) => { const k = f(x); m[k] = (m[k] || 0) + x.cost; }); return m; };
  const byPage = sumBy(r, (x) => x.date + '|' + x.page), byProd = sumBy(r, (x) => x.date + '|' + x.product);
  ok(r.pageRows.every((x) => Math.abs((byPage[x.date + '|' + x.page] || 0) - x.cost) < 0.05), 'per page: product split adds up to the page spend');
  ok(r.productRows.every((x) => Math.abs((byProd[x.date + '|' + x.product] || 0) - x.cost) < 0.05), 'per product: pages add up to the brand-level product spend');
  // the owner's real file of 23 Nov, when it is on this computer
  let real = '';
  try { real = readFileSync('C:/Users/HP05/Downloads/Ads---_-_-2-_-_-23-_._.-2026-23-_._.-2026.csv', 'utf8'); } catch (e) {}
  if (real) {
    const rr = ctx.build(real, {});
    const bp = sumBy(rr, (x) => x.page), tot = rr.dates.reduce((a, d) => a + rr.total[d], 0);
    ok(!rr.unknownPage.length && Math.abs(Object.values(bp).reduce((a, v) => a + v, 0) - tot) < 0.5, `real 23 Nov file: every baht lands on a page and a product (total ${tot.toFixed(2)})`);
  }
  // the table: a Facebook page picked at the top uses that page's costs
  const rp = grab('function renderProductAds(p){', '\ndocument.getElementById(\'prodAdsText\')');
  ok(/const pageKey=state\.channel\?Object\.keys\(ADS_CHANNELS\)/.test(rp), 'table picks the page from the filter at the top');
  const el = { innerHTML: '' }, sub = { textContent: '' };
  const tctx = { ...ctx, document: { getElementById: (id) => (id === 'prodAds' ? el : id === 'prodAdsSub' ? sub : null) }, prodAdsHistory() {},
    state: { person: '', channel: 'Facebook Hylme ครบจบเรื่องไขมัน' }, MKT_COST_LIMIT: 40, MKT_COST_FULL_RED: 100, mktOverLimit: (v) => v != null && v > 40,
    fmtNum: String, adsMoney: (v) => '฿' + Number(v).toFixed(2),
    productAdsRecords: [{ date: '2026-11-10', product: 'GABA', cost: 999 }],
    productAdsPageRecords: r.productPageRows,
    DATA: { days: [{ date: '2026-11-10', adSkuStats: { 'HM-GB-01': { revenue: 1000, orders: 2 } } }] } };
  vm.createContext(tctx);
  vm.runInContext(items.replace(/^const /gm, 'var ') + '\nvar PROD_HEAT_COLS=' + (grab('const PROD_HEAT_COLS = ', '\nfunction renderProductAds').replace('const PROD_HEAT_COLS = ', '')) + '\n' + rp + '\nthis.run=renderProductAds;', tctx);
  tctx.run({ dates: ['2026-11-10'] });
  ok(/Daily Oils/.test(el.innerHTML) && !/฿999/.test(el.innerHTML) && /เพจ Facebook Hylme ครบจบเรื่องไขมัน/.test(sub.textContent), 'page picked: the page\'s own costs, not the brand-level ones');
  tctx.run({ dates: ['2026-09-10'] });
  ok(/ข้อมูลแยกเพจมีเฉพาะวันที่นำเข้าจากไฟล์ CSV/.test(el.innerHTML), 'page picked, day without page data: says why the table is empty');
  tctx.state = { person: '', channel: 'Shopee' }; tctx.run({ dates: ['2026-11-10'] });
  ok(/มีเฉพาะเพจ Facebook/.test(sub.textContent) && el.innerHTML === '', 'non-Facebook channel: no table, says why');
  tctx.state = { person: '', channel: '' }; tctx.run({ dates: ['2026-11-10'] });
  ok(/฿999/.test(el.innerHTML), 'no page picked: brand-level table as before');
  // page buttons on the table itself (owner 16 Dec 2026): only this table changes, sales come from that page only
  const seg = { innerHTML: '', style: {} }, get0 = tctx.document.getElementById;
  tctx.document.getElementById = (id) => (id === 'prodAdsPages' ? seg : get0(id));
  tctx.DATA = { days: [{ date: '2026-11-10', adSkuStats: { 'HM-GB-01': { revenue: 1000, orders: 2 } },
    adSkuStatsByPage: { 'Facebook Hylme': { 'HM-GB-01': { revenue: 700, orders: 1 } }, 'Facebook Hylme ครบจบเรื่องไขมัน': { 'HM-GB-01': { revenue: 300, orders: 1 } } } }] };
  tctx.run({ dates: ['2026-11-10'] });
  ok(/฿1000\.00/.test(el.innerHTML) && ['', 'Hylme', 'ไขมัน', 'นอน', 'ผิว'].every((k) => seg.innerHTML.includes(`data-prodpage="${k}"`)), 'ทุกเพจ + one button per page');
  vm.runInContext("prodAdsPage = 'Hylme'", tctx); tctx.run({ dates: ['2026-11-10'] });
  ok(/฿700\.00/.test(el.innerHTML) && /฿882\.15/.test(el.innerHTML) && !/฿1000\.00|฿999/.test(el.innerHTML), 'Hylme picked on the table: its own sales and its own ad cost');
  ok(/data-prodpage="Hylme" class="active"/.test(seg.innerHTML) && /^เพจ Facebook Hylme •/.test(sub.textContent), 'button marked, page named in the note');
  vm.runInContext("prodAdsPage = 'ไขมัน'", tctx); tctx.run({ dates: ['2026-11-10'] });
  ok(/฿300\.00/.test(el.innerHTML) && !/฿700\.00/.test(el.innerHTML), 'ไขมัน picked: the other page is not mixed in');
  tctx.state = { person: '', channel: 'Facebook Hylme' }; tctx.run({ dates: ['2026-11-10'] });
  ok(/^เพจ Facebook Hylme •/.test(sub.textContent) && seg.style.display === 'none', 'page filter at the top wins over the table buttons (buttons hidden)');
  ok(/adSkuStats, adSkuStatsByPage, reps:/.test(html) && html.includes('id="prodAdsPages"'), 'per-page product sales on every day + button row on the page');
}
console.log(bad ? `${bad} FAILED` : 'all passed');
process.exit(bad ? 1 : 0);
