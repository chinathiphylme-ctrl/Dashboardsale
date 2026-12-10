# Hylme data — ภาพรวมระบบ (2 ธ.ค. 2569)

ทะเบียนข้อมูลทุกแหล่ง (มาจากไหน เก็บที่ไหน ปัญหา): [`sources.md`](sources.md)

```
                     ┌──────────────── Pancake (POS + แชท FB/LINE) ────────────────┐
                     │                                                              │
  GoSell / MyCloud / │  tools/pancake_sync.mjs (Task Scheduler ทุก 30 นาที)          │  admins อัปโหลดไฟล์แชท/ออเดอร์
  Marketplace files  │   ├ ดึงออเดอร์ → รวมเข้ารอบ dashboard (เข้ารหัส)              │        │
        │            │   ├ คู่ออเดอร์↔แชท → เว็บแอดมิน                               │        ▼
        ▼            │   └ จำรอบล่าสุดใน private/round_cache.json                    │  hylme-admin (React)
  หลังบ้าน dashboard ──┴──► Supabase Edge Function `hylme-dash`  ◄── index.html (GitHub Pages) │  Supabase project hylme-admin
  (index.html)            schema hylme_dash: snapshots (public_gz / full_enc), vault      │  conversations, tag_daily, order_chats,
                          (ย้ายจาก Neon 17 พ.ย. 69)                                     │  pancake_orders, customer_quotes, uploads
                                   │                                                   │        │
                                   ▼                                                   │        │
                    HYLME_CRM_V3 (เครื่องนี้, :8770, Tailscale)                         │        │
                    อ่านรอบเดียวกัน → คิวโทร / ส่ง LINE+FB ผ่าน Pancake                 │        │
                                                                                       │        │
  ─────────────── คลังข้อมูล (phase 1, ในเครื่อง) ───────────────────────────────────────┘        │
  warehouse/run.py                                                                              │
   1 ingest/dash_export.mjs : round_cache + sync_key → รัน recomputeDataset() ของ index.html     │
                              → private/warehouse/raw/round-<n>/ raw_dash_* + legacy_*            │
   2 ingest/admin_pull.py   : Supabase REST (anon, GET) ◄─────────────────────────────────────────┘
                              → private/warehouse/raw/admin/raw_admin_*
   3 load raw.* → dbt build : staging (stg_*, view) → marts (fct_/dim_/bridge_, table) + tests
   4 ผ่านทุกเทสต์ → private/warehouse/hylme.duckdb  → Jupyter / pandas / DuckDB CLI / งานวิเคราะห์ (analysis/)
```

## หลักการ
- **กฎธุรกิจที่เดียว**: เฟส 1–2 กฎอยู่ใน `index.html` (`recomputeDataset()` ฯลฯ) คลังรับผลมา เฟส 3 ย้ายเป็น SQL ใน dbt ทีละเรื่องและเทียบจนตรง
- **ข้อมูลส่วนตัวตารางเดียว**: `customer_pii` (ชื่อ/เบอร์/ที่อยู่) ตารางอื่นใช้ `customer_id` (HMAC) → เฟส 5 อัปขึ้น Supabase ได้ทุกตารางยกเว้นตารางนี้
- **ไม่เขียนทับถ้าไม่ตรง**: ทุก build เทียบยอดรายเดือน/ยอดรวมกับ dashboard ไม่ตรง = เก็บไฟล์เดิม

## Roadmap
| เฟส | ได้อะไร | สถานะ |
|---|---|---|
| 1 ฐานคลังข้อมูล | DuckDB + dbt ในเครื่อง, ตัวเลขตรง dashboard, เอกสาร | ✅ 2 ธ.ค. 69 (hook รายชั่วโมงรอเปิด) |
| 2 ออเดอร์ทางเดียว | เว็บแอดมินใช้ออเดอร์จากคลังแทนอัปโหลดไฟล์ (`rpt_pancake_daily_vs_admin` = หลักฐาน) | |
| 3 ย้ายกฎเข้า dbt | กฎจาก `index.html` เป็น SQL ทีละเรื่อง เทียบกับผลเดิม | |
| 4 dashboard อ่าน marts | หน้าเว็บแสดงผลจากตาราง ลบกฎเก่า | |
| 5 Supabase + แหล่งใหม่ | ค่าโฆษณา, ต้นทุน SKU, สถานะส่ง MC, ผลโทร Telesales, ตารางติดตาม 7 รอบ | |

## ที่อยู่ของแต่ละอย่าง
| อะไร | ที่ไหน |
|---|---|
| หน้า dashboard | `index.html` (repo `data sec`, GitHub Pages) |
| API dashboard | `supabase/functions/hylme-dash/index.ts` (Neon `api/` เก่า เก็บไว้อ้างอิง) |
| ตัวดึง Pancake | `tools/pancake_sync.mjs` + `HYLME_CRM_V3/tools/pancake_export.py` · log `private/pancake_sync.log` |
| เว็บแอดมิน | `Downloads\admin dashboard\hylme-admin` (Supabase project hylme-admin) |
| CRM | `Downloads\HYLME_CRM_V3` |
| คลังข้อมูล | `warehouse/` (โค้ด) · `private/warehouse/` (ข้อมูล, log) |
| งานวิเคราะห์ | `analysis/` (โค้ด) · `private/analysis/` (ผลที่มีชื่อ/เบอร์) |
