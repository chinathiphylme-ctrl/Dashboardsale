// จำรอบล่าสุดไว้ในเครื่อง (17 พ.ย. 69 — Supabase Free ส่งข้อมูลออกได้ 5 GB/เดือน ใช้ร่วมกับ hylme-admin)
// เดิม pancake_sync ดาวน์โหลดรอบเต็ม (~10 MB) ทุก 30 นาทีแม้ไม่มีอะไรเปลี่ยน = 6–14 GB/เดือน
//
// ไฟล์ private/round_cache.json = คำตอบ /full + /public ของรอบเดียว (ข้อมูลจริงยังเข้ารหัสเหมือนใน database)
// ใช้ได้เมื่อตรงกับรายการรอบจาก /snapshots ทุกข้อ: API เดียวกัน · เลขรอบ · ขนาด (bytes) · sha256 ของ public_gz
// ไม่ตรง / อ่านไม่ได้ = ดาวน์โหลดใหม่ตามเดิม  ·  CRM V3 (tools/dash_pull.mjs) อ่านไฟล์เดียวกันนี้ (config local_round_cache)
import { readFile, writeFile, rename } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';

export const cacheFile = (root) => path.join(root, 'private', 'round_cache.json');
const sha = (s) => createHash('sha256').update(s).digest('hex');

// snap = แถวจาก /snapshots {id, bytes, public_sha256}
export async function readRound(file, api, snap) {
  try {
    const c = JSON.parse(await readFile(file, 'utf8'));
    const pub = c.public && c.public.public_gz, ct = c.full && c.full.full_enc && c.full.full_enc.ct;
    if (c.api !== api || !snap || Number(c.id) !== Number(snap.id) || typeof pub !== 'string' || typeof ct !== 'string') return null;
    if (Number(c.full.id) !== Number(snap.id) || Number(c.public.id) !== Number(snap.id)) return null;
    if (pub.length + ct.length !== Number(snap.bytes)) return null;
    if (snap.public_sha256 && sha(pub) !== snap.public_sha256) return null;
    return { full: c.full, public: c.public };
  } catch { return null; }
}

export async function writeRound(file, api, full, pub) {
  try {
    const tmp = file + '.tmp';
    await writeFile(tmp, JSON.stringify({ api, id: Number(full.id), saved_at: new Date().toISOString(), full, public: pub }), 'utf8');
    await rename(tmp, file);
  } catch (e) { console.warn('round_cache: เขียนไม่ได้ —', e.message); }
}

// รอบ snap: จากเครื่องถ้าตรง ไม่อย่างนั้นดาวน์โหลด (/full?id + /public?id) แล้วจำไว้ · คืน {full, public, cached}
export async function getRound(file, api, snap, get) {
  const hit = await readRound(file, api, snap);
  if (hit) return { ...hit, cached: true };
  const full = await get('/full?id=' + snap.id);
  const pub = await get('/public?id=' + snap.id);
  await writeRound(file, api, full, pub);
  return { full, public: pub, cached: false };
}

// หลังบันทึกรอบใหม่เอง: ข้อมูลอยู่ในมือแล้ว ไม่ต้องดาวน์โหลดกลับ (res.snapshot = meta จาก /publish)
export async function rememberPublished(file, api, snapshot, body) {
  if (!snapshot || !snapshot.id) return;
  await writeRound(file, api, { ok: true, ...snapshot, full_enc: body.full_enc }, { ok: true, ...snapshot, public_gz: body.public_gz });
}
