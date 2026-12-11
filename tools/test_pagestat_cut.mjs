// node tools/test_pagestat_cut.mjs — Conversion card says which broadcast hour was cut (owner 11 Dec 2026:
// on 3 Dec a broadcast put 2,137 "new chats" in one hour; the sync now cuts that hour, the card must say so)
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
let bad = 0;
const ok = (c, m) => { if (!c) { bad++; console.log('FAIL', m); } else console.log('ok  ', m); };
const a = html.indexOf('const PS_COLS = ['), b = html.indexOf('const psConv =');
const c = html.indexOf('function psCutNote(');
ok(a > 0 && b > a && c > 0, 'page-stat code and psCutNote present');
const code = html.slice(a, b) + html.slice(c, html.indexOf('\n}\n', c) + 2);
ok(/\$\{cutNote\}/.test(html) && /psCutNote\(ps\.cuts, inTeam\)/.test(html), 'card renders the cut note for the selected team');
const ctx = { ymd: (d) => d.toISOString().slice(0, 10), pad2: (n) => String(n).padStart(2, '0'), parseThaiShortDate: () => null,
  fmtNum: (n) => Number(n).toLocaleString('en-US'), fmtDM: (d) => String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0') };
vm.createContext(ctx);
try { vm.runInContext(code + '\nthis.collect = collectPageStat; this.note = psCutNote; this.setData = (d) => { DATA = d; };\nvar DATA;', ctx); }
catch (e) { bad++; console.log('FAIL runs:', e.message); }
const m = (chatNew, extra) => ({ newCust: chatNew, chatNew, phoneNew: 0, orders: 5, chatPage: 50, ...extra });
const file = (key, name, byTime) => ({ pages: [{ id: key, name, key }], byTime, byPage: {}, dateList: Object.keys(byTime).sort(), file: name });
const cut = [{ hour: '2026-12-03T21:00:00', chatNew: 2137, newCust: 2088, chatPage: 34141, phoneNew: 146 }];
ctx.setData({ pageStatFiles: [
  file('fb_kaimun', 'Hylme ครบจบเรื่องไขมัน', { '2026-12-02': m(17), '2026-12-03': m(3, { cut, cr: 1 }) }),
  file('fb_hylme', 'Hylme', { '2026-12-02': m(22), '2026-12-03': m(2) }),
] });
const ps = ctx.collect(['2026-12-02', '2026-12-03']);
ok(ps.total.chatNew === 44, 'totals use the numbers after the cut (17 + 3 + 22 + 2)');
ok(Array.isArray(ps.cuts) && ps.cuts.length === 1 && ps.cuts[0].key === 'fb_kaimun' && ps.cuts[0].d === '2026-12-03' && ps.cuts[0].list[0].chatNew === 2137,
  'cuts listed with day and page');
const all = ctx.note(ps.cuts, () => true);
ok(/03\/12/.test(all) && /21:00/.test(all) && /2,137/.test(all) && /34,141/.test(all) && /broadcast/i.test(all), 'note names day, hour, new chats and page messages: ' + all.replace(/<[^>]+>/g, ''));
ok(ctx.note(ps.cuts, (k) => k === 'fb_hylme') === '', 'team without that page: no note');
ok(ctx.note([], () => true) === '' && ctx.note(undefined, () => true) === '', 'nothing cut: no note');
ok(ctx.collect(['2026-12-02']).cuts.length === 0, 'period without the cut day: no cut listed');
console.log(bad ? `${bad} FAILED` : 'all passed');
process.exit(bad ? 1 : 0);
