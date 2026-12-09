// node tools/test_sales_target.mjs — owner 9 Dec 2026: total sales target ฿100,000/day, shown today / month-to-date / needed per day
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
let bad = 0;
const ok = (c, m) => { if (!c) { bad++; console.log('FAIL', m); } else console.log('ok  ', m); };
const i0 = html.indexOf('/* SALES TARGET START */'), i1 = html.indexOf('/* SALES TARGET END */');
ok(i0 > 0 && i1 > i0, 'target code present');
ok(/dailySales\s*:\s*100000/.test(html), 'default target ฿100,000/day for every device');
ok(html.includes("k:'dailySales'"), 'target can be changed in จัดการข้อมูล');
ok(html.includes('id="salesTargetRow"') && html.includes('renderSalesTarget()'), 'card under the KPI row, drawn with the KPIs');
ok(html.includes('st-tick'), 'trend chart draws the target tick');
ok(html.includes("typeof salesDayTarget === 'function' ? salesDayTarget() * 30"), '12-month card falls back to the daily target x 30');
const ctx = { TARGETS: { dailySales: 100000 } };
vm.createContext(ctx);
vm.runInContext(html.slice(i0, i1) + '\nthis.S=salesTargetSummary;this.T=salesDayTarget;this.stFiltered=stFiltered;this.D=stDaysInMonth;this.H=stDateTH;', ctx);
ok(ctx.T() === 100000, 'target read from TARGETS');
ok(ctx.D('2026-12') === 31 && ctx.D('2026-02') === 28 && ctx.D('2028-02') === 29, 'days in month');
ok(ctx.H(new Date('2026-12-09T18:30:00Z')) === '2026-12-10', 'today is the Thai date (UTC+7)');
const days = [
  { date: '2026-11-30', sales: 50000 },
  { date: '2026-12-01', sales: 40000 },
  { date: '2026-12-05', sales: 120000 },
  { date: '2026-12-09', sales: 32400 },
];
const s = ctx.S(days, new Date('2026-12-09T05:00:00Z'), 100000);
ok(s.today === '2026-12-09' && s.todaySales === 32400 && Math.abs(s.todayPct - 0.324) < 1e-9 && s.hit === false, 'today: sales and % of the target');
ok(s.mtd === 192400 && s.dom === 9 && s.mtdTgt === 900000, 'month to date counts calendar days (days without sales count too), not last month');
ok(s.dim === 31 && s.monthTgt === 3100000 && s.left === 22, 'month target = days in month x target');
ok(Math.round(s.need) === Math.round((3100000 - 192400) / 22), 'needed per day for the days left');
const e = ctx.S([], new Date('2026-12-31T05:00:00Z'), 100000);
ok(e.todaySales === 0 && e.left === 0 && e.need === 0, 'no sales yet / last day of month: no divide by zero');
ok(ctx.S([{ date: '2026-12-09', sales: 150000 }], new Date('2026-12-09T05:00:00Z'), 100000).hit === true, 'hit when today reaches the target');
// 9 Dec 2026 bug: state.team defaults to 'all' and was read as a filter, so the card always said "clear the filters"
ctx.state = { team: 'all', person: '', channel: '' };
ok(ctx.stFiltered() === false, "team 'all' (the default) is not a filter");
ctx.state = { team: 'tele', person: '', channel: '' };
ok(ctx.stFiltered() === true, 'a chosen team is a filter');
ctx.state = { team: 'all', person: '', channel: 'LINE' };
ok(ctx.stFiltered() === true, 'a channel is a filter');
ok(!/if\(state\.team \|\| state\.person/.test(html) && !/!state\.team && !state\.person/.test(html), 'card and trend tick both use stFiltered()');
ctx.TARGETS.dailySales = 0;
ok(ctx.T() === 0, 'target 0 = switched off');
console.log(bad ? `${bad} FAILED` : 'all passed');
process.exit(bad ? 1 : 0);
