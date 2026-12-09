// node tools/test_layout.mjs — owner 9 Dec 2026: tidy the sales page (5 Thai sections, jump bar, target+stock pair, folded detail cards)
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
let bad = 0;
const ok = (c, m) => { if (!c) { bad++; console.log('FAIL', m); } else console.log('ok  ', m); };
const a = html.indexOf('id="productFocusBar"'), b = html.indexOf('id="customerPage"');
const page = html.slice(a, b);
ok(a > 0 && b > a, 'sales page markup found');

const titles = [...page.matchAll(/class="ps-title">([^<]+)</g)].map((m) => m[1]);
ok(JSON.stringify(titles) === JSON.stringify(['ภาพรวมวันนี้', 'ยอดขาย &amp; สินค้า', 'ช่องทาง &amp; ทีม', 'ลูกค้า', 'รายละเอียด']), 'five Thai sections in order: ' + titles.join(' / '));
ok(!/Executive Overview|Detailed Data/.test(page), 'old English sections gone (incl. the empty Detailed Data one)');

const jumps = ['sec-overview', 'sec-sales', 'sec-channel', 'sec-customer', 'sec-detail'];
ok(page.indexOf('id="jumpBar"') > 0 && page.indexOf('id="jumpBar"') < page.indexOf('class="ps-title"'), 'jump bar above the first section');
ok(jumps.every((j) => page.includes(`data-jump="${j}"`) && page.includes(`id="${j}"`)), 'each jump button has its section');
ok(!html.includes('href="#sec-'), 'jump bar does not touch location.hash (page routing)');

const order = ['teamBar', 'kpiRow', 'salesTargetRow', 'stockRow', 'kpiRowReturn', 'trendChart', 'productChart', 'promoChart', 'y12Card',
  'channelPie', 'convPersonCard', 'repHeatmap', 'returnCard', 'topSpenderCard', 'orderBody', 'paymentChart', 'setChart'];
const pos = order.map((id) => page.indexOf(`id="${id}"`));
ok(pos.every((p) => p > 0) && pos.every((p, i) => i === 0 || p > pos[i - 1]), 'cards in the new order');
ok(/<div class="ov-pair">\s*<div id="salesTargetRow"><\/div>\s*<div id="stockRow"><\/div>\s*<\/div>/.test(page), 'target and stock side by side');

const folds = [...page.matchAll(/<details class="card fold-card" data-fold="(\w+)">\s*<summary class="fold-sum">([\s\S]*?)<\/summary>/g)];
ok(JSON.stringify(folds.map((m) => m[1])) === JSON.stringify(['orders', 'payment', 'sets']), 'latest orders / payment / set count folded');
ok(folds.every((m) => /<h3>/.test(m[2]) && !/<button|<input|class="seg"/.test(m[2])), 'fold title holds no buttons (a click would toggle)');
ok((page.match(/<details class="card fold-card"/g) || []).length === (page.match(/<\/details>/g) || []).length - (page.match(/<details id=/g) || []).length, 'every fold card is closed');

// every element id of the old page is still there exactly once
const old = execFileSync('git', ['show', 'e0f08b3:index.html'], { cwd: new URL('..', import.meta.url), maxBuffer: 64 << 20 }).toString('utf8');
const oldPage = old.slice(old.indexOf('id="productFocusBar"'), old.indexOf('id="customerPage"'));
const ids = [...oldPage.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
const lost = ids.filter((id) => (html.match(new RegExp(`\\sid="${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`, 'g')) || []).length !== 1);
ok(ids.length > 50 && !lost.length, `all ${ids.length} old ids kept once` + (lost.length ? ' — lost/dup: ' + lost.join(',') : ''));
ok(page.includes('id="cancelCard"') && page.includes('id="posCard"'), 'cancel / POS cards kept (moved to หลังบ้าน at runtime)');

// helper script outside the dashboard script (the CRM runtime only runs the block with recomputeDataset)
const s = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).find((x) => x.includes('hylme.fold.'));
ok(s && !s.includes('function recomputeDataset(') && /scrollIntoView/.test(s) && /try\s*\{/.test(s), 'jump/fold script separate, scrolls, survives blocked storage');
console.log(bad ? `${bad} FAILED` : 'all passed');
process.exit(bad ? 1 : 0);
