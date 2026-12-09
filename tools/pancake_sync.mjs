// อัปเดตออเดอร์ Pancake เข้า database ของแดชบอร์ดอัตโนมัติ (owner 6 พ.ย. 69 — ทุก 30 นาที)
//
//   node tools/pancake_sync.mjs --setup     ครั้งแรกครั้งเดียว: พิมพ์รหัสผู้ดูแล -> เก็บ "กุญแจ" (ไม่ใช่รหัสผ่าน) ไว้ที่ private/sync_key.json
//   node tools/pancake_sync.mjs             ดึง Pancake API -> แปลงด้วยโค้ดของหน้าเว็บ -> ตรวจ -> บันทึกลง database (เฉพาะเมื่อมีออเดอร์เปลี่ยน)
//   node tools/pancake_sync.mjs --dry-run   ทำทุกขั้น แต่ไม่บันทึก
//
// ข้อมูลเดิมต้องไม่เสีย (owner: "เอาให้ข้อมูลผมไม่เปลี่ยนจนมันเสียก็พอ"):
//   - ไม่ลบไฟล์ใด ๆ — แทนที่เฉพาะไฟล์ "Pancake API (อัตโนมัติ)" ของรอบก่อน แล้ววางไว้ท้ายสุด
//     (ออเดอร์เดียวกัน ไฟล์หลังชนะ ทั้งหัวออเดอร์และรายการสินค้า — ดูกติกา pkProdFile ใน index.html)
//   - ไฟล์ Excel / ads / การแก้ออเดอร์ / ทะเบียนยกเลิก-ตีคืน / ตีคืน MC อยู่ครบเหมือนเดิม
//   - ออเดอร์ที่ยกเลิกใน Pancake ไม่ถูกเขียน -> แดชบอร์ดยังนับตามเดิมจนกว่าผู้ดูแลจะยกเลิกด้วยเครื่องมือเดิม
//   - ตัวกันก่อนบันทึก: ออเดอร์รวมห้ามลด · ยอดรวมของวันที่ผ่านไปแล้ว (เกิน 2 วัน) เปลี่ยนได้ไม่เกิน ฿3,000 และไม่เกิน 1%
//     · ออเดอร์ที่ยอดเปลี่ยนเกิน 50% ไม่เกิน 30 ใบ · สแกนข้อมูลหลุดแบบเดียวกับปุ่ม "บันทึกลง Database" — ไม่ผ่าน = ไม่บันทึก
//   - มีคนกดบันทึกจากหน้าเว็บระหว่างรอบ = ข้ามรอบนี้ (ไม่ทับงานของคนอื่น)
//   - database เก็บ 20 รอบล่าสุด — บันทึกเฉพาะเมื่อออเดอร์เปลี่ยน
// ไฟล์ออเดอร์มาจาก HYLME_CRM_V3\tools\pancake_export.py (ตัวเดียวกับที่ใช้ตรวจเทียบกับข้อมูลเดิม)
import { readFile, writeFile, appendFile, mkdir, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import vm from 'node:vm';
import { cacheFile, getRound, rememberPublished } from './round_cache.mjs';
import { loadConfig, pushPairs, readPairs } from './order_chats.mjs';
import { pageStatFiles } from './pancake_pagestat.mjs';
import { startWarehouse } from '../warehouse/hook.mjs';
import { readStockLedger, sameStock } from './stock_ledger.mjs';   // 9 Dec 2026 (owner): stock ledger Excel -> pub.stock   // 3 Dec 2026 (owner OK): rebuild the warehouse in the background after a sync

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PAGE = path.join(ROOT, 'index.html');
const CFG = path.join(ROOT, 'private', 'neon.json');
const KEYF = path.join(ROOT, 'private', 'sync_key.json');
const LOG = path.join(ROOT, 'private', 'pancake_sync.log');
const V3 = process.env.HYLME_V3_DIR || 'C:\\Users\\HP05\\Downloads\\HYLME_CRM_V3';
const AUTO_NAME = 'Pancake API (อัตโนมัติ)';
const DAYS = 45;
// (28 พ.ย. 69) Pancake แจ้งเตือนความปลอดภัย: ดูออเดอร์เกิน 5,000 รายการ/ชั่วโมง — 1 รอบอ่าน ~12-13 หน้า x 200 (~2,500 ออเดอร์)
//   task ยังปลุกทุก 30 นาที แต่ดึง Pancake จริงห่างกันอย่างน้อย 55 นาที (= ชั่วโมงละรอบ) · ปุ่ม "ดึงตอนนี้" ข้ามได้ แต่ต้องห่างรอบก่อน 10 นาที
const MIN_GAP_MIN = 55, FORCE_GAP_MIN = 10;
// (30 พ.ย. 69) Pancake เตือนอีกครั้ง: ช่วง 00:00–06:00 เกณฑ์แค่ 2,000 รายการ/6 ชม. — รอบเดียว (~10 หน้า = 2,000 แถว) ก็เกินแล้ว
//   -> ไม่ดึงอัตโนมัติช่วง 00:00–06:59 (เวลาไทย) รอบแรกของวันคือ 07:xx · กดปุ่ม "ดึงตอนนี้" เองยังดึงได้
const NIGHT_FROM = 0, NIGHT_TO = 7;
const LASTF = path.join(ROOT, 'private', 'pancake_sync_last.json');
const FORCEF = path.join(ROOT, 'private', 'sync_force.flag');   // SYNC_PANCAKE_NOW.bat วางไฟล์นี้ก่อนสั่ง task
const STAT_FROM = '2026-01-01';   // สถิติหน้าเพจจาก Pancake API (19 พ.ย. 69): ย้อนได้เท่าที่ API มี เติมรอบละ 40 วันต่อเพจ
const run = promisify(execFile);
const args = new Set(process.argv.slice(2));
const b64 = (s) => Buffer.from(s, 'base64');

async function log(line) {
  const t = new Date(Date.now() + 7 * 3600e3).toISOString().replace('T', ' ').slice(0, 19);
  console.log(line);
  try { await mkdir(path.dirname(LOG), { recursive: true }); await appendFile(LOG, `${t} ${line}\n`, 'utf8'); } catch {}
}

// ---------- โค้ดของหน้าเว็บ: VAULT (ปิดชื่อ/เบอร์ + เข้ารหัส) และตัวแปลงไฟล์ Pancake ----------
function loadPage(html) {
  const grab = (re, what) => { const m = html.match(re); if (!m) throw new Error('ไม่พบ ' + what + ' ใน index.html'); return m[1] || m[0]; };
  const vault = grab(/<script>\s*(\/\* =+ HYLME VAULT[\s\S]*?)<\/script>/, 'HYLME VAULT');
  const prov = grab(/^const THAI_PROVINCES = [\s\S]*?\.sort\([^\n]*\);?$/m, 'THAI_PROVINCES');
  const findProv = grab(/^function findProvinceInText\(text\)\{[\s\S]*?\n\}/m, 'findProvinceInText');
  const findZip = html.match(/^function findZipInText\([^)]*\)\s*\{[\s\S]*?\n\}/m);
  const split = grab(/^function splitGross\([\s\S]*?\n\}/m, 'splitGross');
  const pancake = grab(/(\/\* =+ PANCAKE IMPORT =+[\s\S]*?)\/\* =+ MYCLOUD \(MC\) EXPORT CONVERTER/, 'PANCAKE IMPORT');
  const vat = html.match(/^const VAT_RATE = [^;\n]+;/m);
  const r2 = grab(/^const grossR2 = [^\n]+$/m, 'grossR2');
  const ctx = vm.createContext({ crypto, TextEncoder, TextDecoder, Blob, Response, CompressionStream, DecompressionStream, atob, btoa, console });
  ctx.window = ctx; ctx.self = ctx;
  vm.runInContext(readXlsxLib(), ctx);
  vm.runInContext([vat ? vat[0] : 'const VAT_RATE = 0.07;', r2, prov, findProv, findZip ? findZip[0] : '', split, pancake,
    'globalThis.findProvinceInText = findProvinceInText; globalThis.__pk = { isPancakeWorkbook, convertPancakeData };'].join('\n'), ctx);
  vm.runInContext(vault, ctx);
  return { HV: ctx.HylmeVault, pk: ctx.__pk, XLSX: ctx.XLSX };
}
let xlsxSrc = null;
function readXlsxLib() { return xlsxSrc; }

// ---------- database ----------
async function api(cfg, p, { method = 'GET', body, token } = {}) {
  const headers = {};
  if (token) headers.Authorization = 'Bearer ' + token;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const r = await fetch(cfg.api + p, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error((j.error || 'database ตอบ ' + r.status) + ` (${method} ${p})`), { status: r.status });
  return j;
}
// Neon Functions รับคำขอได้ไม่เกิน 10 MB -> ก้อนเกิน 8 MB ส่งเป็นชิ้นละ 4 MB แล้วสั่งประกอบ (เหมือนปุ่มในหน้าเว็บ)
async function publishSnapshot(cfg, body, token) {
  const PART = 4 * 1024 * 1024;
  if (body.public_gz.length + body.full_enc.ct.length < 8 * 1024 * 1024) return api(cfg, '/publish', { method: 'POST', body, token });
  const id = 'u' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  const cut = (s) => { const out = []; for (let i = 0; i < s.length; i += PART) out.push(s.slice(i, i + PART)); return out; };
  const pub = cut(body.public_gz), ful = cut(body.full_enc.ct);
  for (const [field, list] of [['public_gz', pub], ['full_ct', ful]])
    for (let i = 0; i < list.length; i++) await api(cfg, '/publish-part', { method: 'POST', token, body: { upload_id: id, field, part: i, data: list[i] } });
  const env = { ...body.full_enc }; delete env.ct;
  return api(cfg, '/publish', { method: 'POST', token, body: { source: body.source, file_count: body.file_count, order_count: body.order_count,
    note: body.note, full_enc: env, parts: { upload_id: id, public: pub.length, full: ful.length } } });
}
function ask(question) {
  return new Promise((resolve, reject) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    let answered = false;
    rl._writeToOutput = (s) => { if (s.includes(question)) rl.output.write(s); };
    rl.on('close', () => { if (!answered) reject(new Error('ยกเลิก — ไม่ได้ใส่รหัสผ่าน')); });
    rl.question(question, (ans) => { answered = true; rl.close(); process.stdout.write('\n'); resolve(ans); });
  });
}

// ---------- สรุปยอดรายวันของออเดอร์ Pancake (ไฟล์หลังชนะ) ไว้เทียบก่อน/หลัง ----------
function pancakeDays(files) {
  const lead = new Map();
  files.forEach((f) => (f.leadsRows || []).forEach((r) => { if (/^PK-/.test(String(r['Lead ID']))) lead.set(String(r['Lead ID']), r); }));
  const days = new Map();
  lead.forEach((r) => {
    const d = String(r['Lead Purchase Date'] || '').slice(0, 10);
    const g = Number(r.__grossIncl ?? (Number(r['Lead Value']) || 0) * 1.07) || 0;
    const x = days.get(d) || { orders: 0, gross: 0 }; x.orders++; x.gross += g; days.set(d, x);
  });
  return { days, lead };
}

async function setup(cfg, HV) {
  const B = HV._build;
  const meta = await api(cfg, '/meta');
  if (!meta.ready) throw new Error('database ยังไม่ได้ตั้งรหัส');
  if (!process.stdin.isTTY) throw new Error('เปิด PowerShell เองแล้วรัน: node tools/pancake_sync.mjs --setup');
  const key = await B.deriveKey(await ask('รหัสผู้ดูแล (แดชบอร์ด): '), b64(meta.salt), meta.iter);
  try { await api(cfg, '/snapshots', { token: await B.authToken(key) }); }
  catch (e) { throw new Error(e.status === 401 || e.status === 403 ? 'รหัสผ่านไม่ถูกต้อง (ต้องเป็นรหัสผู้ดูแล)' : e.message); }
  const raw = Buffer.from(await crypto.subtle.exportKey('raw', key)).toString('base64');
  await mkdir(path.dirname(KEYF), { recursive: true });
  await writeFile(KEYF, JSON.stringify({ salt: meta.salt, iter: meta.iter, k: raw, at: new Date().toISOString() }), 'utf8');
  await log('✅ เก็บกุญแจไว้ที่ private/sync_key.json แล้ว (เปลี่ยนรหัสผู้ดูแลเมื่อไร ต้องรัน --setup ใหม่)');
}

// (28 พ.ย. 69) ส่งคู่ออเดอร์↔แชทไปเว็บแอดมิน (hylme-admin) — ส่งไม่ได้ = เขียน log แล้วทำงานต่อตามเดิม ไม่กระทบแดชบอร์ด
async function sendPairs(pairs) {
  if (args.has('--dry-run')) { await log(`🧪 คู่ออเดอร์↔แชท ${pairs.length} ใบ (ไม่ส่ง)`); return; }
  try {
    const cfg2 = await loadConfig(path.join(ROOT, 'private', 'hylme_admin.json'));
    if (!cfg2) { await log('⚠ ไม่ได้ส่งคู่ออเดอร์↔แชทไปเว็บแอดมิน — ยังไม่มี private/hylme_admin.json'); return; }
    await log(`↗ ส่งคู่ออเดอร์↔แชท ${await pushPairs(cfg2, pairs)} ใบไปเว็บแอดมิน`);
  } catch (e) { await log('⚠ ส่งคู่ออเดอร์↔แชทไม่สำเร็จ: ' + e.message); }
}

// เวลาที่ดึง Pancake ครั้งล่าสุด -> ยังไม่ถึงเวลา = ข้ามรอบนี้ (ไม่เรียก Pancake เลย)
async function tooSoon() {
  const force = args.has('--force') || existsSync(FORCEF);
  if (existsSync(FORCEF)) await rm(FORCEF, { force: true });
  let last = 0;
  try { last = Date.parse(JSON.parse(await readFile(LASTF, 'utf8')).at) || 0; } catch {}
  const hourTH = new Date(Date.now() + 7 * 3600e3).getUTCHours();
  if (!force && hourTH >= NIGHT_FROM && hourTH < NIGHT_TO) {
    await log(`↷ ข้ามรอบนี้ — ช่วงกลางคืน ${String(NIGHT_FROM).padStart(2, '0')}:00–${String(NIGHT_TO).padStart(2, '0')}:00 ไม่ดึง Pancake (เกณฑ์เตือนกลางคืนต่ำ)`);
    return true;
  }
  const mins = (Date.now() - last) / 60000, gap = force ? FORCE_GAP_MIN : MIN_GAP_MIN;
  if (last && mins >= 0 && mins < gap) {
    await log(`↷ ข้ามรอบนี้ — ดึง Pancake ไปเมื่อ ${Math.floor(mins)} นาทีก่อน (ห่างได้ขั้นต่ำ ${gap} นาที)`);
    return true;
  }
  return false;
}

async function sync(cfg, HV, pk, XLSX) {
  const B = HV._build;
  if (await tooSoon()) return 0;
  if (!existsSync(KEYF)) throw new Error('ยังไม่ได้ตั้งค่า — รัน node tools/pancake_sync.mjs --setup ก่อน');
  const saved = JSON.parse(await readFile(KEYF, 'utf8'));
  const meta = await api(cfg, '/meta');
  if (meta.salt !== saved.salt || meta.iter !== saved.iter) throw new Error('รหัสผู้ดูแลเปลี่ยนแล้ว — รัน --setup ใหม่');
  const key = await crypto.subtle.importKey('raw', b64(saved.k), { name: 'AES-GCM' }, true, ['encrypt', 'decrypt']);
  const token = await B.authToken(key);

  // 1. ออเดอร์จาก Pancake API (ไฟล์แบบ export ของ Pancake)
  const tmp = path.join(os.tmpdir(), `hylme-pancake-${process.pid}.xlsx`);
  const tmpChats = tmp.replace(/\.xlsx$/, '.chats.json');   // (28 พ.ย. 69) คู่ออเดอร์↔แชท สำหรับเว็บแอดมิน — ไม่มีข้อมูลลูกค้า
  const py = path.join(V3, '.runtime', 'python', 'python.exe');
  await writeFile(LASTF, JSON.stringify({ at: new Date().toISOString() }), 'utf8');   // นับตั้งแต่เริ่มเรียก Pancake (ล้มกลางทางก็นับ)
  try {
    await run(py, ['-I', path.join(V3, 'tools', 'pancake_export.py'), '--days', String(DAYS), '--out', tmp, '--chats', tmpChats],
      { cwd: V3, env: { ...process.env, PYTHONUTF8: '1' }, timeout: 600000, maxBuffer: 1 << 24 });
    var wb = XLSX.read(await readFile(tmp), { type: 'buffer' });
    var pairs = await readPairs(tmpChats);
  } finally { await rm(tmp, { force: true }); await rm(tmpChats, { force: true }); }
  if (!pk.isPancakeWorkbook(wb)) throw new Error('ไฟล์จาก Pancake API ไม่ใช่รูปแบบ export ของ Pancake');
  const conv = pk.convertPancakeData(wb, AUTO_NAME);
  const fresh = Object.assign(conv.file, { autoSync: 'pancake-api', syncedAt: new Date().toISOString() });
  if (!fresh.leadsRows.length) throw new Error('ไม่มีออเดอร์จาก Pancake API — ไม่บันทึก');
  await sendPairs(pairs);

  // 2. ข้อมูลรอบล่าสุดใน database
  //    (17 พ.ย. 69) รอบที่มีในเครื่องแล้ว (round_cache) ไม่ดาวน์โหลดซ้ำ — ถามแค่ /snapshots
  const snaps = (await api(cfg, '/snapshots', { token })).snapshots || [];
  if (!snaps.length) throw new Error('ยังไม่มีข้อมูลใน database');
  const latestId = snaps[0].id;
  const RC = cacheFile(ROOT);
  const got = await getRound(RC, cfg.api, snaps[0], (p) => api(cfg, p, { token }));
  const full = got.full, pubJ = got.public;
  const real = JSON.parse(await B.decryptEnv(full.full_enc, key));
  const pub = await B.gunzipJSON(pubJ.public_gz);

  const prev = (real.files || []).find((f) => f.autoSync === 'pancake-api');
  // สถิติหน้าเพจ (19 พ.ย. 69) แทนการ export ไฟล์ทุกเช้า — ล้มเหลว = ใช้ของรอบก่อน ออเดอร์ทำงานต่อตามปกติ
  const prevStat = (real.files || []).filter((f) => f.autoSync === 'pancake-pagestat');
  let statFiles = prevStat, statWarn = '';
  try {
    const tokF = path.join(V3, 'private', 'Access Token.txt');
    const tok = existsSync(tokF) ? (await readFile(tokF, 'utf8')).trim() : '';
    const r = await pageStatFiles({ token: tok, prevFiles: prevStat, from: STAT_FROM, today: new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10) });
    statFiles = r.files; statWarn = r.warn;
  } catch (e) { statWarn = 'สถิติหน้า: ' + e.message; }
  if (statWarn) await log('⚠ ' + statWarn);
  const statSig = (fs) => JSON.stringify(fs.map((f) => [f.pageStat.pages[0].id, f.pageStat.byTime]));
  const statsSame = statSig(prevStat) === statSig(statFiles);
  const sig = (f) => createHash('sha256').update(JSON.stringify([f.leadsRows, f.prodRows, f.contactsRows, f.accountsRows])).digest('hex');
  // CRM pipeline (25 พ.ย. 69): ยอดรวมต่อเดือนที่ CRM เก็บไว้ (ไม่มีข้อมูลลูกค้า) — ไปกับส่วนที่ทุกคนเห็น ใช้วาดกราฟยอดขาย 12 เดือน
  const crmPipe = (await crmPipeFile()) ?? (pub.crmPipe || null);
  const crmTargets = (await crmTargetsFile()) ?? (pub.crmTargets || null);   // เป้าทีมที่ตั้งใน CRM
  const pipeSame = JSON.stringify(crmPipe) === JSON.stringify(pub.crmPipe || null) && JSON.stringify(crmTargets) === JSON.stringify(pub.crmTargets || null);
  // สมุดสต็อก (9 ธ.ค. 69): ไฟล์ Excel ใน OneDrive — อ่านไม่ได้/ไม่มีไฟล์ = ใช้ของรอบก่อน · เปลี่ยนแค่เวลาบันทึกไฟล์ = ไม่นับ
  const stockNew = await readStockLedger(XLSX, undefined, log);
  const stockSame = !stockNew || sameStock(stockNew, pub.stock);
  const stock = stockSame ? (pub.stock || null) : stockNew;
  if (!stockSame) await log(`📦 สมุดสต็อกเปลี่ยน — ${stockNew.rows.length} แถว`);
  if (prev && sig(prev) === sig(fresh) && statsSame && pipeSame && stockSame) { await log(`— ไม่มีออเดอร์เปลี่ยน (รอบ ${full.id}) · ${fresh.leadsRows.length} ออเดอร์`); startWarehouse(ROOT); return 0; }   // CRM calls / follow-ups may still have changed; the build skips if nothing did
  const files = (real.files || []).filter((f) => f.autoSync !== 'pancake-api' && f.autoSync !== 'pancake-pagestat').concat([fresh], statFiles);

  // 3. ตัวกัน: เทียบก่อน/หลัง
  const before = pancakeDays(real.files || []), after = pancakeDays(files);
  const cut = new Date(Date.now() + 7 * 3600e3 - 2 * 864e5).toISOString().slice(0, 10);
  let oB = 0, oA = 0, gB = 0, gA = 0, big = 0;
  before.days.forEach((v) => { oB += v.orders; }); after.days.forEach((v) => { oA += v.orders; });
  before.days.forEach((v, d) => { if (d < cut) gB += v.gross; }); after.days.forEach((v, d) => { if (d < cut) gA += v.gross; });
  before.lead.forEach((r, id) => {
    const n = after.lead.get(id); if (!n) return;
    const a = Number(r.__grossIncl ?? r['Lead Value'] * 1.07) || 0, b = Number(n.__grossIncl ?? n['Lead Value'] * 1.07) || 0;
    if (a > 0 && Math.abs(b - a) / a > 0.5) big++;
  });
  const dOld = gA - gB;
  const why = [];
  if (oA < oB) why.push(`ออเดอร์รวมลดลง ${oB} -> ${oA}`);
  if (Math.abs(dOld) > 3000 || (gB > 0 && Math.abs(dOld) / gB > 0.01)) why.push(`ยอดของวันที่ผ่านไปแล้วเปลี่ยน ${dOld.toFixed(0)} บาท`);
  if (big > 30) why.push(`ออเดอร์ที่ยอดเปลี่ยนเกิน 50% มี ${big} ใบ`);
  const summary = `ออเดอร์ Pancake ${oB} -> ${oA} (+${oA - oB}) · ยอดวันก่อน ${cut} เปลี่ยน ${dOld >= 0 ? '+' : ''}${dOld.toFixed(0)} บาท · ยอดเปลี่ยนเกิน 50%: ${big} ใบ` + (statFiles.length ? ` · สถิติหน้า ${statFiles.length} เพจ ${statFiles.map((f) => f.pageStat.dateList.length).join('/')} วัน ถึง ${statFiles[0].pageStat.to || '-'}` : '');
  if (why.length) { await log('⛔ ไม่บันทึก — ' + why.join(' · ') + ' | ' + summary); return 3; }

  // 4. ปิดชื่อ/เบอร์ + สแกนข้อมูลหลุด (เหมือนปุ่ม "บันทึกลง Database")
  const base = { files, returnDecisions: real.returnDecisions, returnAdditions: real.returnAdditions };
  if (real.returns) base.returns = real.returns;
  const masker = B.makeMasker(await B.macKeyFor(key));
  const masked = masker.walk(base);
  const leaks = B.findLeaks(base, masked, masker.fakes());
  if (leaks.length) { await log('⛔ ไม่บันทึก — เจอข้อมูลจริงที่ยังไม่ถูกปิด ' + leaks.length + ' จุด'); return 4; }
  // ส่วนที่ทุกคนเห็นซึ่งไม่ได้มาจากไฟล์ (การแก้ออเดอร์แบบสาธารณะ / ads) ใช้ของรอบเดิมทั้งก้อน
  for (const k of ['orderEdits', 'ads', 'productAds', 'productAdsPage']) if (pub[k] !== undefined) masked[k] = pub[k];
  if (crmPipe) masked.crmPipe = crmPipe;
  if (crmTargets) masked.crmTargets = crmTargets;
  if (stock) masked.stock = stock;                // สมุดสต็อก (ไม่มีข้อมูลลูกค้า ไม่มีหมายเหตุ)
  const realOut = { ...base, orderEdits: real.orderEdits };
  // ลูกค้าหลายเบอร์ (19 พ.ย. 69): รายการรวมเบอร์จากหลังบ้าน — คงไว้ทั้งสองส่วนพร้อมกันเสมอ (ไม่งั้นรอบนี้ลบทิ้งทุก 30 นาที)
  if (real.customerLinks) { realOut.customerLinks = real.customerLinks; if (pub.customerLinks !== undefined) masked.customerLinks = pub.customerLinks; }

  if (args.has('--dry-run')) {
    await log('🧪 dry-run (ไม่บันทึก) — ' + summary);
    if (args.has('--detail')) {                   // รายวัน + ออเดอร์ที่ยอด/วันเปลี่ยน (เลขออเดอร์เท่านั้น ไม่มีข้อมูลลูกค้า)
      const ds = [...new Set([...before.days.keys(), ...after.days.keys()])].sort();
      ds.forEach((d) => { const a = before.days.get(d) || { orders: 0, gross: 0 }, b = after.days.get(d) || { orders: 0, gross: 0 };
        if (a.orders !== b.orders || Math.abs(a.gross - b.gross) > 0.5) console.log(`  ${d}  ออเดอร์ ${a.orders} -> ${b.orders}  ยอด ${a.gross.toFixed(0)} -> ${b.gross.toFixed(0)} (${(b.gross - a.gross) >= 0 ? '+' : ''}${(b.gross - a.gross).toFixed(0)})`); });
      const ch = [];
      after.lead.forEach((n, id) => { const o = before.lead.get(id);
        if (!o) { ch.push(`${id} ใหม่ ${String(n['Lead Purchase Date']).slice(0, 10)} ${Number(n.__grossIncl || 0).toFixed(0)}`); return; }
        const a = Number(o.__grossIncl ?? o['Lead Value'] * 1.07) || 0, b = Number(n.__grossIncl ?? n['Lead Value'] * 1.07) || 0;
        const d1 = String(o['Lead Purchase Date']).slice(0, 10), d2 = String(n['Lead Purchase Date']).slice(0, 10);
        if (Math.abs(a - b) > 0.5 || d1 !== d2) ch.push(`${id} ${d1}${d1 !== d2 ? '->' + d2 : ''} ยอด ${a.toFixed(0)} -> ${b.toFixed(0)}`); });
      console.log('  ออเดอร์ที่เปลี่ยน / ใหม่: ' + ch.length); ch.forEach((x) => console.log('   ' + x));
    }
    return 0;
  }
  // 5. มีคนกดบันทึกจากหน้าเว็บระหว่างรอบ -> ข้าม (รอบหน้าค่อยทำใหม่บนข้อมูลล่าสุด)
  const now = (await api(cfg, '/snapshots', { token })).snapshots || [];
  if ((now.length ? now[0].id : null) !== latestId) { await log('↷ ข้ามรอบนี้ — มีการบันทึกจากหน้าเว็บระหว่างรอบ'); return 0; }
  // (17 พ.ย. 69) แบบแบ่งก้อน — เครื่องที่เปิดแดชบอร์ดโหลดเฉพาะไฟล์ที่เปลี่ยน (ไฟล์ Pancake) ไม่ใช่ทั้งรอบ
  //   ถอดกลับมาเทียบก่อนส่ง: ต้องได้ข้อมูลเท่าเดิมทุกตัวอักษร ไม่อย่างนั้นไม่บันทึก
  const pubGz = await B.packPublic(masked, key), fullEnc = await B.encryptChunks(realOut, key, saved.salt, saved.iter);
  const canon = (o) => { const r = { files: o.files }; for (const k of Object.keys(o)) if (k !== 'files') r[k] = o[k]; return JSON.stringify(r); };
  if (canon(await B.gunzipJSON(pubGz)) !== canon(masked) || await B.decryptEnv(fullEnc, key) !== canon(realOut)) {
    await log('⛔ ไม่บันทึก — ตรวจข้อมูลแบบแบ่งก้อนแล้วไม่ตรงกับต้นฉบับ'); return 5;
  }
  const body = {
    source: 'build', public_gz: pubGz, full_enc: fullEnc,
    file_count: files.length, order_count: files.reduce((n, f) => n + ((f.leadsRows || []).length), 0),
    note: 'Pancake API อัตโนมัติ — ' + summary,
  };
  const res = await publishSnapshot(cfg, body, token);
  await rememberPublished(RC, cfg.api, res.snapshot, body);
  await log(`✅ บันทึกรอบ ${res.snapshot.id} — ${summary}`);
  startWarehouse(ROOT);          // never throws, never waits
  return 0;
}

async function crmPipeFile() {
  try {
    const f = path.join(V3, 'data', 'crm_pipe_snap.json');
    if (!existsSync(f)) return null;
    const d = JSON.parse(await readFile(f, 'utf8')), out = {};
    for (const [m, v] of Object.entries(d || {})) {
      if (!/^20\d\d-(0[1-9]|1[0-2])$/.test(m) || !v || typeof v !== 'object') continue;
      const r = {};
      for (const k of ['appt', 'talk', 'noans', 'new', 'won', 'x_appt', 'x_talk', 'x_noans', 'x_new']) if (typeof v[k] === 'number' && v[k] >= 0 && v[k] < 1e10) r[k] = Math.round(v[k]);   // x_ = คาดว่าจะได้ (8 ธ.ค. 69)
      if (Object.keys(r).length) out[m] = r;
    }
    return Object.keys(out).length ? out : null;
  } catch { return null; }
}

async function crmTargetsFile() {
  try {
    const f = path.join(V3, 'data', 'crm_team_cfg.json');
    if (!existsSync(f)) return null;
    const d = JSON.parse(await readFile(f, 'utf8')) || {}, ok = (v) => typeof v === 'number' && v >= 0 && v < 1e10;
    const r = { all: ok(d.tgtAll) ? d.tgtAll : 0, crm: ok(d.tgtCrm) ? d.tgtCrm : 0, pipe: ok(d.tgtPipe) ? d.tgtPipe : 0 };
    return r.all || r.crm || r.pipe ? r : null;
  } catch { return null; }
}

async function main() {
  const cfg = JSON.parse(await readFile(CFG, 'utf8'));
  cfg.api = String(cfg.api || '').replace(/\/+$/, '');
  xlsxSrc = await readFile(path.join(ROOT, 'vendor', 'xlsx-0.20.3.full.min.js'), 'utf8');
  const { HV, pk, XLSX } = loadPage(await readFile(PAGE, 'utf8'));
  if (args.has('--setup')) return setup(cfg, HV).then(() => 0);
  const ti = process.argv.indexOf('--convert-test');     // แปลงไฟล์อย่างเดียว ไม่แตะ database
  if (ti > 0) {
    const conv = pk.convertPancakeData(XLSX.read(await readFile(process.argv[ti + 1]), { type: 'buffer' }), AUTO_NAME);
    const f = conv.file, gross = f.leadsRows.reduce((s, r) => s + (r.__grossIncl || 0), 0);
    console.log(JSON.stringify({ stats: conv.stats, leads: f.leadsRows.length, products: f.prodRows.length, accounts: f.accountsRows.length,
      gross: Math.round(gross), sample: Object.keys(f.leadsRows[0] || {}) }));
    return 0;
  }
  return sync(cfg, HV, pk, XLSX);
}

main().then((code) => process.exit(code || 0)).catch(async (e) => { await log('❌ ' + e.message); process.exit(1); });
