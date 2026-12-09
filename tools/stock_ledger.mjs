// สมุดสต็อก (owner 9 ธ.ค. 69: "เก็บไว้ใน database ของเราเอง" — ไม่พึ่งสต็อกใน Pancake, อาจเลิกใช้ Pancake ในอนาคต)
// ไฟล์ Excel ที่ทีมกรอก: วันที่ | สินค้า | ประเภท (นับสต็อก / ของเข้า / ปรับ) | จำนวน | หมายเหตุ
// pancake_sync.mjs อ่านไฟล์นี้ทุกรอบ แล้วส่งขึ้นส่วนที่ทุกคนเห็นของรอบข้อมูล (pub.stock)
// ส่งเฉพาะ วันที่/สินค้า/ประเภท/จำนวน — ไม่ส่งหมายเหตุ (กันชื่อ/เบอร์ลูกค้าที่อาจถูกพิมพ์ไว้หลุดขึ้นไป)
// แดชบอร์ดคำนวณ: คงเหลือ = ยอดนับล่าสุด + ของเข้า/ปรับหลังจากนั้น − ชิ้นที่ขายหลังวันนับ
import { readFile, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const STOCK_FILE = process.env.HYLME_STOCK_FILE || path.join(os.homedir(), 'OneDrive', 'เอกสาร', 'สต็อก Hylme.xlsx');
export const STOCK_SHEET = 'สมุดสต็อก';

const pad = (n) => String(n).padStart(2, '0');
const isoOk = (y, m, d) => {
  if (y > 2400) y -= 543;                              // ปี พ.ศ.
  if (y < 2020 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCMonth() === m - 1 ? `${y}-${pad(m)}-${pad(d)}` : null;
};

export function stockDate(v) {
  if (v == null || v === '') return null;
  if (v instanceof Date && !isNaN(v)) return isoOk(v.getFullYear(), v.getMonth() + 1, v.getDate());
  if (typeof v === 'number' && v > 30000 && v < 80000) {          // เลขวันที่ของ Excel
    const t = new Date(Date.UTC(1899, 11, 30) + Math.floor(v) * 864e5);
    return isoOk(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
  }
  const s = String(v).trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return isoOk(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/);          // วัน/เดือน/ปี (แบบไทย)
  if (m) { let y = +m[3]; if (y < 100) y += y > 50 ? 2500 : 2000; return isoOk(y, +m[2], +m[1]); }
  return null;
}

export function stockType(v) {
  const s = String(v ?? '').trim();
  if (!s) return null;
  if (/นับ|count/i.test(s)) return 'count';
  if (/ปรับ|เสีย|แถม|adj/i.test(s)) return 'adj';        // ก่อน "รับ" — "ปรับ" มีคำว่า รับ อยู่ข้างใน
  if (/เข้า|รับ|คืน|in\b/i.test(s)) return 'in';
  return null;
}

export function stockQty(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? Math.round(v) : null;
  const s = String(v ?? '').replace(/[,\s]/g, '');
  return /^[-+]?\d+(\.\d+)?$/.test(s) ? Math.round(+s) : null;
}

// aoa = แถวของชีต (array ของ array) -> { rows:[{d,p,t,q}], bad:['แถว 5: ...'] }
export function parseStockRows(aoa) {
  const out = { rows: [], bad: [] };
  const hi = (aoa || []).findIndex((r) => Array.isArray(r) && r.some((c) => /สินค้า/.test(String(c ?? ''))) && r.some((c) => /จำนวน/.test(String(c ?? ''))));
  if (hi < 0) { out.bad.push('ไม่เจอหัวตาราง (ต้องมีคอลัมน์ สินค้า และ จำนวน)'); return out; }
  const head = aoa[hi].map((c) => String(c ?? '').trim());
  const col = (re) => head.findIndex((h) => re.test(h));
  const cD = col(/วันที่/), cP = col(/สินค้า/), cT = col(/ประเภท/), cQ = col(/จำนวน/);
  if (cD < 0 || cT < 0) { out.bad.push('ไม่เจอคอลัมน์ วันที่ หรือ ประเภท'); return out; }
  for (let i = hi + 1; i < aoa.length; i++) {
    const r = aoa[i] || [];
    const raw = [r[cD], r[cP], r[cT], r[cQ]];
    if (raw.every((c) => c == null || String(c).trim() === '')) continue;      // แถวว่าง
    const d = stockDate(r[cD]), p = String(r[cP] ?? '').trim(), t = stockType(r[cT]), q = stockQty(r[cQ]);
    const why = [];
    if (!d) why.push('วันที่');
    if (!p) why.push('สินค้า');
    if (!t) why.push('ประเภท');
    if (q == null) why.push('จำนวน');
    if (why.length) { out.bad.push(`แถว ${i + 1}: ${why.join('/')} ไม่ถูกต้อง`); continue; }
    out.rows.push({ d, p, t, q });
  }
  return out;
}

// อ่านไฟล์ -> { v:1, at, rows } หรือ null (ไม่มีไฟล์ / อ่านไม่ได้ = ใช้ของรอบก่อน)
export async function readStockLedger(XLSX, file = STOCK_FILE, warn = async () => {}) {
  try {
    if (!existsSync(file)) return null;
    const wb = XLSX.read(await readFile(file), { type: 'buffer' });
    const ws = wb.Sheets[STOCK_SHEET] || wb.Sheets[wb.SheetNames[0]];
    const res = parseStockRows(XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null }));
    if (res.bad.length) await warn(`⚠ สมุดสต็อก: ข้าม ${res.bad.length} แถว — ${res.bad.slice(0, 5).join(' · ')}`);
    if (!res.rows.length) return null;
    return { v: 1, at: (await stat(file)).mtime.toISOString(), rows: res.rows };
  } catch (e) { await warn('⚠ สมุดสต็อก: อ่านไม่ได้ — ' + e.message); return null; }
}

// เปลี่ยนเฉพาะเวลาที่บันทึกไฟล์ (ข้อมูลเหมือนเดิม) = ไม่นับว่าเปลี่ยน
export const sameStock = (a, b) => JSON.stringify((a && a.rows) || null) === JSON.stringify((b && b.rows) || null);
