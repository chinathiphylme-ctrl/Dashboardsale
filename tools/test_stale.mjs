// node tools/test_stale.mjs — owner 9 Dec 2026: warn on the page when the data stops updating (the 8 Dec sync break went unnoticed for a day)
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
let bad = 0;
const ok = (c, m) => { if (!c) { bad++; console.log('FAIL', m); } else console.log('ok  ', m); };
const i0 = html.indexOf('/* STALE START */'), i1 = html.indexOf('/* STALE END */');
ok(i0 > 0 && i1 > i0, 'stale code present');
ok(i0 > html.indexOf('(async function init(){'), 'after init — the CRM runtime never runs it');
const ctx = {}; vm.createContext(ctx);
vm.runInContext(html.slice(i0, i1) + ';this.F=staleInfo;', ctx);
const T = (s) => Date.parse(s);
// Thai time = UTC+7
const a = ctx.F('2026-12-09 07:04:30.971+00', T('2026-12-09T10:05:00Z'));   // round 14:04 TH, now 17:05 TH -> 3h01
ok(a.stale === true && a.mins === 180, 'daytime, newest round over 3 hours old -> warn');
const b = ctx.F('2026-12-09T07:04:30Z', T('2026-12-09T09:30:00Z'));         // 2h26
ok(b.stale === false, 'under 3 hours -> no warning');
const c = ctx.F('2026-12-08T16:00:00Z', T('2026-12-08T22:00:00Z'));         // 23:00 -> 05:00 TH, night
ok(c.stale === false, 'night (sync pauses 00:00-07:00) -> no warning');
const d = ctx.F('2026-12-08T16:00:00Z', T('2026-12-09T02:30:00Z'));         // 23:00 -> 09:30 TH
ok(d.stale === true, 'morning after a night with no new round since 23:00 -> warn');
ok(ctx.F('', T('2026-12-09T05:00:00Z')).stale === false && ctx.F('garbage', T('2026-12-09T05:00:00Z')).stale === false, 'unknown time -> no warning');
ok(ctx.F('2026-12-09T07:04:30Z', T('2026-12-09T10:05:00Z')).at === '14:04', 'shows the round time in Thai time');
ok(/stale-bar/.test(html) && /checkStale\(\)/.test(html), 'banner wired into the live-update poller');
console.log(bad ? `${bad} FAILED` : 'all passed');
process.exit(bad ? 1 : 0);
