// node tools/test_mkp_gosell.mjs — owner 12 Dec 2026: MC is gone, marketplace orders now come from GoSell exports.
//   The "+ ยอด Marketplace" button takes a GoSell export: only Shopee / Tiktok / Lazada orders, sale = "รวมทั้งสิ้น"
//   (what the buyer paid), Lead ID MKP-<platform order no> (same key as the MC import -> no double count),
//   cancelled orders skipped and put in the cancel register. Facebook rows are left alone (Pancake has them).
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
let bad = 0;
const ok = (c, m) => { if (!c) { bad++; console.log('FAIL', m); } else console.log('ok  ', m); };
const cut = (a, b) => { const i = html.indexOf(a), j = html.indexOf(b, i + 1); if (i < 0 || j < 0) { bad++; console.log('FAIL missing', a); return ''; } return html.slice(i, j); };
const code = [
  cut('const VAT_RATE = ', '\n'), cut('const grossR2 = ', '\n'), cut('const r2v = ', '\n'), cut('function splitGross(', '\n}\n') + '\n}\n',
  cut('const MC_SHEET_RE', 'const mcIsManualKeyed'),
  cut('/* ==================== GOSELL IMPORT', 'function convertGoSellData('),
  cut('function mcFindSheet(', 'function convertMyCloudData('),
  cut('const MKP_CHANNEL_RE', 'function convertMarketplaceData('),
  cut('/* MKP GOSELL START', '/* MKP GOSELL END */'),
].join('\n').replace(/^const /gm, 'var ');

// a tiny XLSX stand-in: a sheet is an array of rows
const XLSX = { utils: { sheet_to_json: (ws, o) => {
  if (o && o.header === 1) return ws;
  const r0 = (o && o.range) || 0, h = ws[r0];
  return ws.slice(r0 + 1).map((r) => Object.fromEntries(h.map((k, i) => [k, r[i] === undefined ? null : r[i]])));
} } };
const H = ['ช่องทางการขาย', 'ชื่อช่องทางการขาย', 'เลขที่คำสั่งซื้อ', 'หมายเลขลูกค้า', 'ลูกค้า', 'เบอร์โทร1', 'สถานะคำสั่งซื้อ', 'สถานะการชำระเงิน',
  'สถานะการจัดส่ง', 'ที่อยู่', 'จังหวัด', 'รหัสไปรษณีย์', 'ชื่อสินค้า', 'รหัสสินค้า (SKU)', 'ราคาต่อชิ้น', 'จำนวนสินค้า', 'รวมทั้งสิ้น', 'วันที่สั่งซื้อ'];
const row = (ch, no, st, ship, prod, sku, unit, qty, total, dt) =>
  [ch, ch === 'Facebook' ? 'Facebook' : 'Hylme', no, 'CM1', 'ท***ม', '0811111111', st, 'ยืนยันแล้ว', ship, '1 ถนนตัวอย่าง', 'กรุงเทพมหานคร', '10100', prod, sku, unit, String(qty), total, dt];
const sheet = [['GoSell', 'ส่งออกข้อมูลคำสั่งซื้อ (Export Orders)'], ['ข้อมูลเพิ่มเติม (Information) :'], ['ระยะเวลาของข้อมูล : ', '2026-12-10 00:00 ถึง 2026-12-11 23:59'], H,
  row('Facebook', 'FB100', 'กำลังดำเนินการ', 'พร้อมจัดส่ง', 'Hylme Organic Extra Virgin Olive Oil', 'HM-OL-01', 450, 4, 1290, '2026-12-11 09:41:54'),
  row('Tiktok Shop', 'T100', 'กำลังดำเนินการ', 'ที่ต้องจัดส่ง', 'Hylme Daily Oils Blend', 'HM-DOB-01', 690, 1, 1200, '2026-12-11 18:57:41'),
  row('Tiktok Shop', 'T100', 'กำลังดำเนินการ', 'ที่ต้องจัดส่ง', 'Hylme Organic Extra Virgin Olive Oil', 'HM-OL-01', 450, 2, '-', '2026-12-11 18:57:41'),
  row('Shopee', 'S100', 'ยกเลิก', 'ยกเลิก', 'Hylme Daily Oils Blend', 'HM-DOB-01', 690, 1, 458, '2026-12-11 16:23:28'),
  row('Lazada', 'L100', 'รอดำเนินการ', 'พร้อมจัดส่ง', 'Gluta Collagen', 'HM-GT-01', 690, 1, 590, '2026-12-10 10:00:00'),
  row('Shopee', 'S200', 'กำลังดำเนินการ', 'พร้อมจัดส่ง', 'Hylme Daily Oils Blend', 'HM-DOB-01', 690, 1, 600, '2026-12-10 11:00:00'),
];
const wb = { SheetNames: ['Sheet1'], Sheets: { Sheet1: sheet } };
const ctx = {
  XLSX, uploadedFiles: [{ leadsRows: [{ 'Lead ID': 'MKP-S200', 'Lead Intro': 'Shopee' }] }],   // S200 came in earlier (MC file)
  toDateStr: (s) => String(s || '').slice(0, 10), bizDateStr: (s) => String(s || '').slice(0, 10),
  normPhoneDigits: (s) => String(s).replace(/\D/g, ''), isThaiPhone: (d) => /^0\d{9}$/.test(d), extractThaiPhone: () => '',
  mapPancakeProductName: (sku, name) => name, findZipInText: () => '', findProvinceInText: () => '',
  ymd: () => '', pad2: (n) => String(n).padStart(2, '0'), parseThaiShortDate: () => '',
};
vm.createContext(ctx);
try { vm.runInContext(code, ctx); } catch (e) { bad++; console.log('FAIL code runs:', e.message); }
let r = null;
try { r = ctx.convertMarketplaceGoSell(wb, 'Export Orders.xlsx'); } catch (e) { bad++; console.log('FAIL convert:', e.message); }
if (r) {
  const L = r.file.leadsRows, P = r.file.prodRows, st = r.stats, by = (id) => L.find((x) => x['Lead ID'] === id);
  ok(L.map((x) => x['Lead ID']).sort().join() === 'MKP-L100,MKP-T100', 'adds Tiktok + Lazada; Facebook, cancelled Shopee and the known Shopee are out');
  ok(st.skippedOtherChannel === 1 && st.skippedCancel === 1 && st.dupById === 1 && st.added === 2, 'stats: 1 other channel, 1 cancelled, 1 already in');
  const t = by('MKP-T100');
  ok(t.__grossIncl === 1200 && Math.abs(t['Lead Value'] - 1200 / 1.07) < 0.01, 'sale = รวมทั้งสิ้น (buyer paid), Lead Value before VAT');
  ok(t['Lead Intro'] === 'Tiktok' && t['Source'] === 'Marketplace (GoSell)' && t['Current User Name'] === 'Marketplace', 'channel Tiktok, source GoSell, rep Marketplace');
  ok(t['Lead Purchase Date'] === '2026-12-11 18:57', 'order time');
  const tp = P.filter((p) => p['Lead ID'] === 'MKP-T100');
  ok(tp.length === 2 && tp.find((p) => p['Product Code'] === 'HM-DOB-01').Quantity === 1 && tp.find((p) => p['Product Code'] === 'HM-OL-01').Quantity === 2,
    'two product lines with their pieces');
  ok(Math.abs(tp.reduce((a, p) => a + p['Value Before VAT'], 0) - t['Lead Value']) < 0.011, 'lines add up to the order');
  ok(by('MKP-L100')['Lead Intro'] === 'Lazada' && by('MKP-L100').__grossIncl === 590, 'Lazada order');
  ok(r.file.name.startsWith('Marketplace (GoSell): 2026-12-10'), 'file name says the days');
  ok(r.scan && r.scan.found.length === 1 && r.scan.found[0].key === 'S100' && r.scan.found[0].chan && r.scan.from === '2026-12-10' && r.scan.to === '2026-12-11',
    'cancelled marketplace order goes to the cancel register (key = platform order no)');
  ok(r.scan.daily['2026-12-11'].orders === 2 && r.scan.daily['2026-12-11'].cancels === 1 && r.scan.daily['2026-12-11'].mOrders === 1, 'daily check: marketplace vs other orders');
  // the same file again after saving: nothing new
  ctx.uploadedFiles.push(r.file);
  const r2 = ctx.convertMarketplaceGoSell(wb, 'Export Orders.xlsx');
  ok(r2.stats.added === 0 && r2.stats.dupById === 3, 'importing the same file again adds nothing');
}
ok(/id="btnAddMkp"[^>]*>\+ ยอด Marketplace \(ไฟล์ GoSell \/ MC\)</.test(html), 'button label');
ok(/isGoSellWorkbook\(wb\)\)\{\s*\n?\s*throw new Error\('ไฟล์ GoSell/.test(html), 'main upload refuses a GoSell file (Facebook would double with Pancake)');
console.log(bad ? `\n${bad} FAILED` : '\nall ok');
process.exit(bad ? 1 : 0);
