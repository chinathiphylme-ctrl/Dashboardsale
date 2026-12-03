# Hylme Dashboard

ใครมีลิงก์ก็เปิดดูได้เลย ไม่ต้องใส่รหัส แต่**ชื่อ / เบอร์ / ที่อยู่ลูกค้าเป็นค่าปลอม**
- ค่าปลอมคงที่ต่อคน (ลูกค้าคนเดิม = ค่าปลอมเดิม) ยอดขาย ลูกค้าใหม่/เก่า ออเดอร์ยกเลิก ทุกตัวเลขจึงเท่าข้อมูลจริง
- กด 🔒 มุมบนซ้าย แล้วใส่รหัส จะสลับเป็นข้อมูลจริง ถึงจะ **ดาวน์โหลด / export Excel / เข้าหลังบ้าน** ได้

## ข้อมูลอยู่ที่ไหน
ข้อมูลอยู่ใน **database (Supabase Postgres, schema `hylme_dash` — ย้ายจาก Neon 17 พ.ย. 69)** ไม่ได้ฝังใน `index.html` และไม่ได้ commit ลง git
ตัวกลาง = Supabase Edge Function `hylme-dash` (`supabase/functions/hylme-dash/index.ts`) · `api/` คือ Neon Function เดิม (เก็บไว้อ้างอิง)

**คลังข้อมูลสำหรับวิเคราะห์ (2 ธ.ค. 69):** [`warehouse/README.md`](warehouse/README.md) — ตาราง SQL ในเครื่อง ตัวเลขตรง dashboard ·
ภาพรวมระบบ [`docs/data/architecture.md`](docs/data/architecture.md) · นิยามตัวชี้วัด [`docs/data/metrics.md`](docs/data/metrics.md)

| ส่วน | อยู่ที่ | ใครเปิดได้ |
|---|---|---|
| ข้อมูลที่ปิดชื่อ/เบอร์แล้ว | ตาราง `snapshots.public_gz` | ทุกคน |
| ข้อมูลจริง | ตาราง `snapshots.full_enc` — เข้ารหัส AES-256-GCM ในเบราว์เซอร์ก่อนส่ง | คนที่รู้รหัสผ่าน (database เองก็ถอดไม่ได้) |
| ค่าตรวจรหัส | ตาราง `vault` — เก็บแค่ sha256 ของ token ที่คำนวณจากรหัส | — |

- เก็บย้อนหลัง 20 รอบล่าสุด · ใส่รหัสผิด 20 ครั้งใน 15 นาที IP นั้นจะถูกพัก 15 นาที
- ตัวกลางระหว่างหน้าเว็บกับ database = Supabase Edge Function `hylme-dash` (ก่อน 17 พ.ย. 69 = Neon Function `api/index.mjs`)

| ไฟล์ | ขึ้น git? | คืออะไร |
|---|---|---|
| `index.html` | ✅ | หน้าเว็บ (โค้ดอย่างเดียว ~1.6 MB) |
| `vendor/` | ✅ | SheetJS 0.20.3 (อ่าน/เขียน Excel) — เก็บไว้ใน repo ไม่ดึงจาก CDN |
| `api/` | ✅ | โค้ด Neon Function |
| `tools/build.mjs` | ✅ | สคริปต์สร้าง index.html / ส่งข้อมูลเข้า database |
| `private/` | ❌ | ไฟล์ต้นฉบับที่มีข้อมูลจริง + `neon.json` (ที่อยู่ database) — **ห้ามอัปขึ้น git** |

## อัปเดตข้อมูลประจำวัน (ไม่ต้องใช้คำสั่ง)
1. เปิดหน้าเว็บ → กด 🔒 → ใส่รหัส
2. เข้าหลังบ้าน → อัปโหลดไฟล์ → กด **⬆ บันทึกลง Database**
   - ระบบปิดชื่อ/เบอร์ + **สแกนหาข้อมูลจริงที่หลุด** ก่อนส่งทุกครั้ง (เจอ = ไม่ส่ง)
   - ทุกคนเห็นข้อมูลใหม่ทันทีที่ refresh ไม่ต้อง push git

## คำสั่ง (ต้องมี Node.js 18 ขึ้นไป — รันใน PowerShell / Terminal ของตัวเอง)
```
node tools/build.mjs                    # ข้อมูลใน private/dashboard.html -> database + index.html
node tools/build.mjs --from data.json   # ใช้ data.json (เข้ารหัสแล้ว) เป็นข้อมูลแทน
node tools/build.mjs --no-publish       # แก้โค้ดหน้าเว็บ: สร้าง index.html อย่างเดียว
node tools/build.mjs --unlock           # ข้อมูลจริงรอบล่าสุดจาก database -> private/dashboard.html
```
ก่อนส่ง/บันทึก build จะสแกนหาเบอร์/ชื่อจริงที่หลุด ถ้าเจอจะไม่ส่งและไม่เขียนไฟล์

## แก้โค้ด Function
```
cd api && npm install && npm run build      # ได้ dist/index.mjs
```
แล้ว zip `dist/index.mjs` เป็น `index.mjs` ไฟล์เดียว และ deploy ขึ้น function `hylme` ของ branch `main`
(Neon Console / Neon CLI `neon functions deploy hylme --src dist/index.mjs --no-bundle`)

## ส่งคู่ออเดอร์↔แชทไปเว็บแอดมิน (28 พ.ย. 69)
ตัวดึง Pancake รายชั่วโมงส่ง `เลขออเดอร์ · เลขแชท · เพจ · วันยืนยัน` ไปเว็บแอดมิน (hylme-admin) เพื่อตรวจว่าแชทไหนยังไม่ติดแท็กปิด
ไม่ส่งยอดเงิน สินค้า ชื่อ เบอร์ หรือที่อยู่ และไม่เรียก Pancake เพิ่ม (โค้ด `tools/order_chats.mjs`, ทดสอบ `node tools/test_order_chats.mjs`)
ตั้งค่าครั้งเดียวที่ `private/hylme_admin.json` (ไม่ขึ้น git):
```
{ "url": "https://<project>.supabase.co", "anonKey": "<VITE_SUPABASE_ANON_KEY ของเว็บแอดมิน>", "code": "<รหัสอัปโหลดของเว็บแอดมิน>" }
```
ไม่มีไฟล์นี้ หรือส่งไม่สำเร็จ = ขึ้น ⚠ ใน `private/pancake_sync.log` แล้วแดชบอร์ดทำงานต่อตามปกติ
