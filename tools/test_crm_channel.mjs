// node tools/test_crm_channel.mjs — which team an order belongs to by channel
// owner 11 Dec 2026: CRM = LINE + website (old customers). Website orders reach Pancake with the channel written as plain
// "CRM" and used to fall into "อื่น ๆ (Marketplace/ไม่ระบุ)". Only Pancake orders (PK-) move: "CRM"/"Website" rows of the
// old GoSell / Google Sheet history keep their channel.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
let bad = 0;
const ok = (c, m) => { if (!c) { bad++; console.log('FAIL', m); } else console.log('ok  ', m); };
const grab = (start, end) => { const i = html.indexOf(start); if (i < 0) return ''; const j = html.indexOf(end, i); return j > i ? html.slice(i, j) : ''; };
const parse = grab('function parseChannel(', '\nfunction buildRecipientName');
const canon = grab("const CRM_CH_LABEL = 'CRM (LINE)';", '\n/* ลูกค้าเก่าซื้อผ่านช่องทางไหน');
const team = grab('const TEAM3 = [', '\nconst TEAM_LABEL');
ok(!!parse && !!canon && !!team, 'channel / team code found');
const ctx = { TELESALES_CH_LABEL: 'Telesales (โทร)', TELESALES_PEOPLE: new Set(['ทีมโทร บี']), canonPerson: (s) => String(s || '').trim() };
vm.createContext(ctx);
vm.runInContext((parse + '\n' + canon + '\n' + team).replace(/^const /gm, 'var ') + '\nthis.L = channelLabel; this.T = teamOfLead;', ctx);
const lead = (id, intro, user = 'แอดมิน เอ') => ({ 'Lead ID': id, 'Lead Intro': intro, 'Current User Name': user });

ok(ctx.L(lead('PK-90001', 'CRM, โอน')) === 'CRM (LINE)' && ctx.T(lead('PK-90001', 'CRM, โอน')) === 'crm', 'website order (Pancake, channel "CRM") -> CRM (LINE), team crm');
ok(ctx.T(lead('PK-20001', 'Website, COD')) === 'crm', 'Pancake order written as "Website" -> team crm');
ok(ctx.T(lead('PK-20002', 'Line Official, COD')) === 'crm', 'LINE still team crm');
ok(ctx.L(lead('GS-OD000000000001', 'CRM')) === 'CRM' && ctx.T(lead('GS-OD000000000001', 'CRM')) === 'other', 'old GoSell "CRM" history unchanged (other)');
ok(ctx.L(lead('GS-OD000000000002', 'WooCommerce')) === 'Website', 'old GoSell website orders unchanged');
ok(ctx.T(lead('PK-20003', 'Facebook : Hylme ครบจบเรื่องไขมัน, COD')) === 'admin' && ctx.T(lead('PK-20004', 'Shopee')) === 'other', 'Facebook = admin, Shopee = other (unchanged)');
ok(ctx.T(lead('PK-20005', 'CRM, COD', 'ทีมโทร บี')) === 'telesales', 'a telesales person still wins over the channel');
ok(/sub:'LINE \+ เว็บไซต์/.test(html), 'team card says CRM = LINE + website');
console.log(bad ? `${bad} FAILED` : 'all passed');
process.exit(bad ? 1 : 0);
