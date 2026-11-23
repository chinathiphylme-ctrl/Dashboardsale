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
ok(Math.abs(P('2026-11-10', 'Daily Oils') - (232.58 + 100 + 451.59)) < 0.011, 'Daily = Daily campaigns + campaigns without a product name + half of 3+1');
ok(Math.abs(P('2026-11-10', 'Gluta') - 451.59) < 0.011, '3+1 promo: other half to Gluta (owner sheet 10/11)');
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
console.log(bad ? `${bad} FAILED` : 'all passed');
process.exit(bad ? 1 : 0);
