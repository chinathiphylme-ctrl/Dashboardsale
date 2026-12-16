// node tools/test_campaign.mjs — owner 16 Dec 2026: campaign page (prices, conditions, assumptions, goals) for the whole team
// made-up products, prices and goals only: the real content lives in the database behind the login
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const api = readFileSync(new URL('../supabase/functions/hylme-dash/index.ts', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
let bad = 0;
const ok = (c, m) => { if (!c) { bad++; console.log('FAIL', m); } else console.log('ok  ', m); };
const i0 = html.indexOf('/* CAMPAIGN START */'), i1 = html.indexOf('/* CAMPAIGN END */');
ok(i0 > 0 && i1 > i0, 'campaign code present');
const code = html.slice(i0, i1);

// --- counting: same rule as the CRM goals table
const ctx = { document: { getElementById: () => null }, window: {} };
vm.createContext(ctx);
vm.runInContext(code + '\nthis.count = campaignCount; this.ch = cgChannel;', ctx);
const A = { prod: 'A', qty: 4, price: 1000, from: '2026-12-01', to: '2026-12-10', ch: '', goal: 20, base: 200 };
const b = (d, total, items, ch = 'fb') => ({ d, total, items, ch });
const one = (c, bills, today) => ctx.count([c], bills, today)[0];
let r = one(A, [b('2026-12-01', 1000, [['A', 4]]), b('2026-12-02', 2000, [['A', 8]]), b('2026-12-05', 1000, [['A', 2], ['A', 2]])], '2026-12-05');
ok(r.done === 4 && r.today === 1 && r.prev === 3, 'sets = pieces / set size, split lines of one product count, today separate');
ok(r.past === 4 && r.left === 6 && r.perDay === 0.75, 'average uses finished days only; days left include today');
ok(r.needDay === 3 && r.forecast === 8, 'needed per day = (20 - 3) / 6 rounded up; forecast = 3 + 0.75 x 6');
ok(r.basePct === 2 && r.pct === 20, 'share of the base and of the goal');
r = one(A, [b('2026-11-30', 1000, [['A', 4]]), b('2026-12-11', 1000, [['A', 4]]), b('2026-12-02', 900, [['A', 4]]), b('2026-12-02', 1000, [['A', 3]]), b('2026-12-02', 1000, [['B', 4]]), b('2026-12-02', 1000, [['A', 2], ['B', 2]]), b('2026-12-02', 1200, [['A', 4], ['B', 1]])], '2026-12-12');
ok(r.done === 0 && r.mixed === 1, 'outside the dates, other price, other size, other product, mixed: not counted; a mixed bill at the campaign price is reported');
ok(r.left === 0 && r.needDay === 0 && r.forecast === 0, 'ended campaign: nothing left to need, forecast = result');
r = one({ ...A, ch: 'crm' }, [b('2026-12-01', 1000, [['A', 4]], 'crm'), b('2026-12-01', 1000, [['A', 4]], 'tele')], '2026-12-01');
ok(r.done === 1 && r.perDay === null && r.forecast === null, 'only its own channel; first day has no average yet');
r = one(A, [], '2026-11-20');
ok(r.past === 0 && r.left === 10 && r.done === 0, 'not started yet');
ok(one({ ...A, price: 0 }, [], '2026-12-01').ok === false && one({ ...A, from: '' }, [], '2026-12-01').ok === false, 'half-filled campaign is flagged, not counted');
ok(ctx.ch('Telesales (โทร)') === 'tele' && ctx.ch('CRM (LINE)') === 'crm' && ctx.ch('Facebook Hylme') === 'fb' && ctx.ch('') === 'fb', 'channels');

// --- nothing internal in the public repo; staff never get the admin part
ok(!/\d,\d{3}/.test(code) && !/\d+\s*บาท/.test(code), 'no prices, goals or budget written in the public page');
const get = api.slice(api.indexOf("method === 'GET' && path === '/campaign'"), api.indexOf("method === 'POST' && path === '/campaign'"));
const post = api.slice(api.indexOf("method === 'POST' && path === '/campaign'"), api.indexOf("path === '/viewer'"));
ok(/adm \? 'admin::text' : 'NULL::text'/.test(get) && /\.\.\.\(adm \? \{ admin/.test(get), 'API: admin part only with the admin password');
ok(/authorize\(req, 'campaign-set', vault\)/.test(post) && !/'viewer'\]/.test(post), 'API: only admin can save');
ok(/max\(id\)/.test(post) && /409/.test(post), 'API: does not overwrite a newer save');
ok(/appPage === 'campaign' && !cgDraft\) renderCampaignPage/.test(html), 'a live data refresh does not wipe an edit in progress');
console.log(bad ? bad + ' failed' : 'all ok');
process.exit(bad ? 1 : 0);
