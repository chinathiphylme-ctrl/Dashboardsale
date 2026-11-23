// node tools/test_ship_hold.mjs — MC export: internal note with the word "จัดส่ง" -> the whole order is OnHold (จอง)
// (owner 23 Nov 2026: the team agreed to write "จัดส่ง" in the Pancake internal note for orders that must wait)
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
let bad = 0;
const ok = (c, m) => { if (!c) { bad++; console.log('FAIL', m); } else console.log('ok  ', m); };
const grab = (start, end) => { const i = html.indexOf(start); if (i < 0) return ''; const j = html.indexOf(end, i); return html.slice(i, j); };
const code = grab('const MC_TH_MONTHS', '\n// (5) Olive Oil');
ok(/function mcNoteShipHold\(/.test(code), 'mcNoteShipHold present');
ok(/const shipHold = mcNoteShipHold\(adminNote, new Date\(\)\);/.test(html), 'MC status uses the keyword rule');
ok(/mcShipHoldDate\(String\(l\['Internal Notes'\]/.test(html), 'ship tracker still uses the dated rule only');
const ctx = {};
vm.createContext(ctx);
vm.runInContext(code.replace(/^const /gm, 'var ') + '\nthis.h = typeof mcNoteShipHold === "function" ? mcNoteShipHold : () => null;', ctx);
const today = new Date(2026, 10, 23);
ok(!!ctx.h('จัดส่ง', today), 'just the word "จัดส่ง" -> OnHold');
ok(!!ctx.h('ลูกค้าขอให้จัดส่งหลังเงินเดือนออก', today), '"จัดส่ง" anywhere in the note -> OnHold');
ok(!!ctx.h('จัดส่งวันที่ 20 พ.ย.', today), '"จัดส่ง" with a date already passed -> still OnHold (keyword wins)');
const f = ctx.h('จัดส่งวันที่ 25 พ.ย.', today);
ok(f && /25\/11\/2569/.test(f.label), 'future date still shown on the row');
ok(ctx.h('ส่ง 25 พ.ย.', today) && !ctx.h('ส่ง 20 พ.ย.', today), 'no keyword: old rule (future date only)');
ok(!ctx.h('โทรก่อนส่ง', today) && !ctx.h('', today) && !ctx.h(null, today), 'other notes -> not held');
console.log(bad ? `${bad} FAILED` : 'all passed');
process.exit(bad ? 1 : 0);
