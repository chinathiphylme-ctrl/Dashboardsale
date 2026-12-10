// ตั้งรหัสผู้ดูแลใหม่ โดยไม่ต้องรู้รหัสเดิม (17 พ.ย. 69 — เจ้าของลืมรหัส)
//
//   node tools/reset_admin_password.mjs        (หรือดับเบิลคลิก RESET_ADMIN_PASSWORD.bat)
//
// ใช้กุญแจผู้ดูแลที่เครื่องนี้จำไว้ (private/sync_key.json — ตัวเดียวกับที่ Pancake sync ใช้) แทนรหัสเดิม:
//   1. พิมพ์รหัสใหม่ 2 ครั้ง (ไม่แสดงบนจอ ไม่เก็บตัวรหัส)  ·  salt / iter เดิม -> หน้าเว็บไม่ต้องแก้
//   2. ถอดรอบล่าสุดด้วยกุญแจเดิม แล้วเข้ารหัสใหม่ด้วยกุญแจใหม่
//   3. /setup เปลี่ยน verifier (ยืนยันด้วย token เดิม) -> บันทึกรอบที่เข้ารหัสใหม่ -> เก็บกุญแจใหม่ใน sync_key.json
//      และในกุญแจของ CRM V3 (data/dash_key.dpapi, DPAPI ของบัญชี Windows นี้)
//   รหัสพนักงานไม่เปลี่ยน · รอบเก่าใน database เปิดด้วยรหัสใหม่ไม่ได้ (ระบบใช้รอบล่าสุดเท่านั้น)
//   ถ้าหยุดกลางทาง: รันใหม่ได้ — กุญแจเดิมเก็บไว้ที่ private/backup/sync_key.before-reset-*.json แล้วใช้ซ่อมรอบล่าสุดให้เอง
import { readFile, writeFile, copyFile, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import readline from 'node:readline';
import vm from 'node:vm';
import { cacheFile, getRound, rememberPublished } from './round_cache.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CFG = path.join(ROOT, 'private', 'neon.json');
const KEYF = path.join(ROOT, 'private', 'sync_key.json');
const BACKUP = path.join(ROOT, 'private', 'backup');
const LOG = path.join(ROOT, 'private', 'pancake_sync.log');
const V3 = process.env.HYLME_V3_DIR || 'C:\\Users\\HP05\\Downloads\\HYLME_CRM_V3';
const V3KEY = path.join(V3, 'data', 'dash_key.dpapi');
const b64 = (s) => Buffer.from(s, 'base64');
const sha = (s) => createHash('sha256').update(s).digest('hex');
const stamp = () => new Date(Date.now() + 7 * 3600e3).toISOString().replace(/[-:T]/g, '').slice(0, 14);

async function log(line) {
  const t = new Date(Date.now() + 7 * 3600e3).toISOString().replace('T', ' ').slice(0, 19);
  console.log(line);
  try { await writeFile(LOG, `${t} ${line}\n`, { flag: 'a', encoding: 'utf8' }); } catch {}
}
function loadVault(html) {
  const m = html.match(/<script>\s*(\/\* =+ HYLME VAULT[\s\S]*?)<\/script>/);
  if (!m) throw new Error('ไม่พบ HYLME VAULT ใน index.html');
  const ctx = vm.createContext({ crypto, TextEncoder, TextDecoder, Blob, Response, CompressionStream, DecompressionStream, atob, btoa, console });
  ctx.window = ctx; ctx.self = ctx;
  vm.runInContext(m[1], ctx);
  return ctx.HylmeVault._build;
}
async function api(cfg, p, { method = 'GET', body, token } = {}) {
  const headers = {};
  if (token) headers.Authorization = 'Bearer ' + token;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const r = await fetch(cfg.api + p, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error((j.error || 'database ตอบ ' + r.status) + ` (${method} ${p})`), { status: r.status });
  return j;
}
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
function askHidden(question) {
  return new Promise((resolve, reject) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    let answered = false;
    rl._writeToOutput = (s) => { if (s.includes(question)) rl.output.write(s); };
    rl.on('close', () => { if (!answered) reject(new Error('ยกเลิก — ไม่ได้ใส่รหัส')); });
    rl.question(question, (ans) => { answered = true; rl.close(); process.stdout.write('\n'); resolve(ans); });
  });
}
function dpapiProtect(text) {
  const ps = 'Add-Type -AssemblyName System.Security; [Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect([Text.Encoding]::UTF8.GetBytes([Console]::In.ReadToEnd()), $null, "CurrentUser"))';
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { input: text, encoding: 'utf8', windowsHide: true });
  if (r.status !== 0) throw new Error('DPAPI ไม่สำเร็จ: ' + (r.stderr || '').trim().slice(0, 200));
  return r.stdout.trim();
}
const importKey = (raw) => crypto.subtle.importKey('raw', b64(raw), { name: 'AES-GCM' }, true, ['encrypt', 'decrypt']);

async function main() {
  const cfg = JSON.parse(await readFile(CFG, 'utf8'));
  cfg.api = String(cfg.api || '').replace(/\/+$/, '');
  const B = loadVault(await readFile(path.join(ROOT, 'index.html'), 'utf8'));
  const saved = JSON.parse(await readFile(KEYF, 'utf8'));
  const meta = await api(cfg, '/meta');
  if (!meta.ready) throw new Error('database ยังไม่ได้ตั้งรหัส');
  if (meta.salt !== saved.salt || meta.iter !== saved.iter) throw new Error('sync_key.json ไม่ตรงกับ database (salt ต่างกัน) — ใช้เครื่องมือนี้ไม่ได้');
  const curKey = await importKey(saved.k);
  const curToken = await B.authToken(curKey);
  try { await api(cfg, '/snapshots', { token: curToken }); }
  catch (e) { throw new Error(e.status === 401 ? 'กุญแจในเครื่องนี้ใช้กับ database ไม่ได้แล้ว — ต้องตั้งรหัสใหม่ด้วยวิธีอื่น' : e.message); }

  const snaps = (await api(cfg, '/snapshots', { token: curToken })).snapshots || [];
  if (!snaps.length) throw new Error('ยังไม่มีข้อมูลใน database');
  const RC = cacheFile(ROOT);
  const got = await getRound(RC, cfg.api, snaps[0], (p) => api(cfg, p, { token: curToken }));

  // ซ่อม: รันครั้งก่อนเปลี่ยนรหัสแล้วแต่ยังไม่ได้บันทึกรอบที่เข้ารหัสใหม่ -> รอบล่าสุดยังเป็นกุญแจเดิม
  let real = null;
  try { real = JSON.parse(await B.decryptEnv(got.full.full_enc, curKey)); }
  catch {
    const olds = existsSync(BACKUP) ? (await readdir(BACKUP)).filter((f) => /^sync_key\.before-reset-\d+\.json$/.test(f)).sort().reverse() : [];
    for (const f of olds) {
      try { const o = JSON.parse(await readFile(path.join(BACKUP, f), 'utf8')); real = JSON.parse(await B.decryptEnv(got.full.full_enc, await importKey(o.k))); break; } catch {}
    }
    if (!real) throw new Error('ถอดรหัสรอบล่าสุดไม่ได้ทั้งกุญแจปัจจุบันและกุญแจสำรอง');
    console.log('พบรอบล่าสุดที่ยังเข้ารหัสด้วยกุญแจเดิม — จะบันทึกรอบที่เข้ารหัสด้วยรหัสปัจจุบันให้');
    await republish(cfg, B, curKey, curToken, saved, got, real, snaps[0], RC, 'ซ่อมหลังเปลี่ยนรหัสผู้ดูแล');
    await saveV3(saved.salt, saved.iter, saved.k);
    console.log('\n✅ ซ่อมเรียบร้อย — ใช้รหัสผู้ดูแลที่ตั้งไว้ครั้งก่อนได้เลย');
    return 0;
  }

  console.log('ตั้งรหัสผู้ดูแลใหม่ของแดชบอร์ด (อย่างน้อย 8 ตัวอักษร — พิมพ์แล้วจะไม่แสดงบนจอ)');
  const pw = await askHidden('รหัสผู้ดูแลใหม่: ');
  if (pw.length < 8) throw new Error('รหัสสั้นเกินไป (ต้องอย่างน้อย 8 ตัว) — ไม่ได้เปลี่ยนอะไร');
  if ((await askHidden('พิมพ์รหัสใหม่อีกครั้ง: ')) !== pw) throw new Error('รหัส 2 ครั้งไม่ตรงกัน — ไม่ได้เปลี่ยนอะไร');
  const newKey = await B.deriveKey(pw, b64(saved.salt), saved.iter);
  const newRaw = Buffer.from(await crypto.subtle.exportKey('raw', newKey)).toString('base64');
  if (newRaw === saved.k) { console.log('\nรหัสนี้คือรหัสผู้ดูแลปัจจุบันอยู่แล้ว ✅ — ไม่ต้องเปลี่ยน ใช้รหัสนี้ปลดล็อกได้เลย'); return 0; }
  const newToken = await B.authToken(newKey);
  const [vw] = [meta.viewer_salt];
  if (vw) {   // รหัสผู้ดูแลใหม่ห้ามซ้ำกับรหัสพนักงาน (ไม่อย่างนั้น login จะได้สิทธิ์ผู้ดูแลเสมอ)
    const vKey = await B.deriveKey(pw, b64(vw), saved.iter).catch(() => null);
    if (vKey) {
      const vTok = await B.authToken(vKey);
      const r = await fetch(cfg.api + '/latest', { headers: { Authorization: 'Bearer ' + vTok } });
      if (r.ok) throw new Error('รหัสนี้ตรงกับรหัสพนักงาน — ตั้งรหัสผู้ดูแลให้ต่างจากรหัสพนักงาน (ไม่ได้เปลี่ยนอะไร)');
    }
  }

  // เตรียมทุกอย่างให้พร้อมก่อนเปลี่ยน
  const fullEnc = await B.encryptJSON(real, newKey, saved.salt, saved.iter);
  if (JSON.parse(await B.decryptEnv(fullEnc, newKey)).files.length !== real.files.length) throw new Error('ตรวจการเข้ารหัสใหม่ไม่ผ่าน');
  const bk = path.join(BACKUP, `sync_key.before-reset-${stamp()}.json`);
  await copyFile(KEYF, bk);

  // เปลี่ยน
  await api(cfg, '/setup', { method: 'POST', token: curToken, body: { salt: saved.salt, iter: saved.iter, verifier: sha(newToken) } });
  const next = { salt: saved.salt, iter: saved.iter, k: newRaw, at: new Date().toISOString() };
  await writeFile(KEYF, JSON.stringify(next), 'utf8');
  await log('🔑 เปลี่ยนรหัสผู้ดูแลแล้ว (กุญแจเดิมเก็บไว้ที่ ' + path.basename(bk) + ')');
  await republish(cfg, B, newKey, newToken, next, got, real, snaps[0], RC, 'เปลี่ยนรหัสผู้ดูแล', fullEnc);
  await saveV3(saved.salt, saved.iter, newRaw);

  // ตรวจ
  const chk = await api(cfg, '/full', { token: newToken });
  const back = JSON.parse(await B.decryptEnv(chk.full_enc, newKey));
  console.log(`\n✅ เสร็จแล้ว — รอบ ${chk.id} เปิดด้วยรหัสใหม่ได้ (${back.files.length} ไฟล์)`);
  console.log('   • หน้าแดชบอร์ด: กด "ปลดล็อกข้อมูลจริง" แล้วใส่รหัสใหม่');
  console.log('   • รหัสพนักงานใช้ได้เหมือนเดิม · Pancake sync และ CRM V3 ใช้รหัสใหม่ให้แล้ว ไม่ต้องทำอะไรเพิ่ม');
  console.log('   • เครื่องอื่นที่เคย "จำรหัสผู้ดูแล" ไว้ จะขอให้ใส่รหัสใหม่ 1 ครั้ง');
  return 0;
}

async function republish(cfg, B, key, token, keyRec, got, real, snap, RC, why, fullEnc) {
  const body = {
    source: 'build', public_gz: got.public.public_gz,
    full_enc: fullEnc || await B.encryptJSON(real, key, keyRec.salt, keyRec.iter),
    file_count: snap.file_count, order_count: snap.order_count,
    note: `${why} — รอบ ${snap.id} เข้ารหัสใหม่`,
  };
  let res = null, err = null;
  for (let i = 0; i < 3 && !res; i++) { try { res = await publishSnapshot(cfg, body, token); } catch (e) { err = e; } }
  if (!res) throw new Error('บันทึกรอบที่เข้ารหัสใหม่ไม่สำเร็จ: ' + (err && err.message) + ' — รันเครื่องมือนี้อีกครั้ง (จะซ่อมให้เอง)');
  await rememberPublished(RC, cfg.api, res.snapshot, body);
  await log(`✅ บันทึกรอบ ${res.snapshot.id} — ${body.note}`);
}

async function saveV3(salt, iter, raw) {
  try {
    if (existsSync(V3KEY)) await copyFile(V3KEY, V3KEY + `.before-reset-${stamp()}`);
    await writeFile(V3KEY, dpapiProtect(JSON.stringify({ salt, iter, raw })));
    console.log('   CRM V3: เก็บกุญแจใหม่แล้ว');
  } catch (e) { console.log('   ⚠️ CRM V3: เก็บกุญแจไม่ได้ (' + e.message + ') — ดับเบิลคลิก SET_DASHBOARD_PASSWORD.bat แล้วใส่รหัสใหม่'); }
}

main().then((c) => process.exit(c || 0)).catch(async (e) => { await log('❌ reset_admin_password: ' + e.message); process.exit(1); });
