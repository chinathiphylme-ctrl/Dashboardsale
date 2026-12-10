# Hylme warehouse (คลังข้อมูล) — phase 1

ตารางออเดอร์ / สินค้า / ลูกค้า / ยกเลิก / ตีกลับ / แชท ในไฟล์เดียว `private/warehouse/hylme.duckdb`
เปิดด้วย SQL, pandas, Jupyter หรือ DuckDB CLI ได้ทันที — **ตัวเลขเท่ากับหน้า dashboard** (มีเทสต์เทียบทุกครั้งที่สร้าง)

ภาพรวมทั้งระบบ: [`docs/data/architecture.md`](../docs/data/architecture.md) · นิยามตัวชี้วัด: [`docs/data/metrics.md`](../docs/data/metrics.md) ·
สเปก: [`docs/superpowers/specs/2026-12-01-data-warehouse-design.md`](../docs/superpowers/specs/2026-12-01-data-warehouse-design.md)

## ติดตั้ง (ครั้งเดียว · Windows · Python 3.12 + Node 22)
```
py -3.12 -m venv warehouse\.venv
warehouse\.venv\Scripts\pip install -r warehouse\requirements.txt
```
ต้องมีไฟล์ในเครื่องอยู่แล้ว (ไม่อยู่ใน git): `private/round_cache.json`, `private/sync_key.json` (ตัวดึง Pancake สร้างให้),
`private/hylme_admin.json` (เว็บแอดมิน) และ **`private/warehouse/id_secret`** (สร้างเองครั้งแรก — สำรองไว้ด้วย:
หายแล้ว customer_id เปลี่ยนทั้งหมด ระบบจะไม่ยอมสร้างใหม่ทับคลังเดิม)

## สร้าง / อัปเดต
```
warehouse\.venv\Scripts\python warehouse\run.py           # ข้ามถ้ารอบ dashboard + เว็บแอดมินยังไม่เปลี่ยน
warehouse\.venv\Scripts\python warehouse\run.py --force   # สร้างใหม่เลย (~30–40 วินาที)
```
ทำอะไรบ้าง: ถอดรอบล่าสุด + รันตัวคำนวณของ dashboard (`ingest/dash_export.mjs`) → ดึงตารางเว็บแอดมิน (`ingest/admin_pull.py`, anon key, GET อย่างเดียว)
→ โหลดลง `private/warehouse/next/hylme.duckdb` → `dbt build` (โมเดล + เทสต์) → ผ่านหมดจึงสลับเป็น `hylme.duckdb`
- ไม่ผ่าน = ไฟล์เดิมยังอยู่ · log ทุกครั้งที่ `private/warehouse/logs/run-YYYY-MM.log` (รายละเอียด dbt: `logs/dbt_last.txt`)
- ถ้าเปิด `hylme.duckdb` ค้างไว้ (Jupyter/DBeaver) ตอนสร้าง จะสลับไฟล์ไม่ได้ → ปิดแล้วรันใหม่ (ใช้ `read_only=True` จะไม่ล็อกคนอื่นอ่าน แต่ Windows ยังห้ามแทนไฟล์)
- รันพร้อมกันสองตัวไม่ได้ (ตัวที่สองออกทันที `busy`)

## เปิดอ่าน
```python
import duckdb
con = duckdb.connect(r"private/warehouse/hylme.duckdb", read_only=True)
con.sql("select strftime(order_date,'%Y-%m') m, count(*) orders, sum(sales_incl_vat) sales from fct_orders group by 1 order by 1").df()
```
DuckDB CLI: `duckdb -readonly private/warehouse/hylme.duckdb` · เอกสารตาราง/คอลัมน์ + lineage:
```
set HYLME_DW_PATH=private\warehouse\hylme.duckdb
warehouse\.venv\Scripts\dbt docs generate --project-dir warehouse\dbt --profiles-dir warehouse\dbt --target-path ..\..\private\warehouse\dbt_docs
warehouse\.venv\Scripts\dbt docs serve   --project-dir warehouse\dbt --profiles-dir warehouse\dbt --target-path ..\..\private\warehouse\dbt_docs
```

## ตาราง (schema `main`)
| ตาราง | 1 แถว = |
|---|---|
| `fct_orders` | ออเดอร์ที่นับยอด (หลังหักยกเลิก/ตีกลับ/ซ้ำข้ามระบบ) — `sales_incl_vat` คือยอดที่ dashboard ใช้ |
| `fct_order_items` | บรรทัดสินค้าของออเดอร์ข้างบน |
| `dim_customers` | ลูกค้า (ระบุด้วยเบอร์ หรือ GoSell id ถ้าไม่มีเบอร์) |
| `customer_pii` | ชื่อ/เบอร์/ที่อยู่ — **ตารางเดียวที่มีข้อมูลส่วนตัว ห้ามอัป/แชร์** |
| `fct_cancellations` | ออเดอร์ที่ถูกหักเพราะยกเลิก |
| `fct_returns` | แถวในหน้าตีคืน MC |
| `fct_shipments` | 1 พัสดุ MyCloud (MC) = สถานะเดียว (ยังไม่ส่ง / ยกเลิก / ส่งถึง / ตีคืน-…) + สถานะเงิน · **ส่งถึง = ส่งออกแล้วและไม่อยู่ในไฟล์ตีคืน** (Shipped ของ MyCloud เชื่อไม่ได้) · `delivery_basis` บอกว่า MyCloud ยืนยันด้วยไหม · COD ส่งถึง = ได้เงินแล้ว (ยังไม่มีไฟล์ยอดโอน COD) |
| `rpt_shipment_recon_monthly` | กระทบยอดจัดส่งรายเดือน (เดือนที่ออกจากคลัง; ยังไม่ส่ง = เดือนที่สร้าง) × วิธีจ่าย × สถานะ → พัสดุ ลูกค้า ยอด |
| `dim_products` | SKU + ชื่อล่าสุด |
| `fct_conversations`, `fct_tag_daily`, `dim_tag_groups`, `bridge_order_chat` | จากเว็บแอดมิน |
| `rpt_pancake_daily_vs_admin` | รายงาน: ออเดอร์ Pancake รายวัน คลัง vs ที่แอดมินอัปโหลด (หลักฐานเฟส 2) |
| `fct_crm_calls` | 1 สายที่บันทึกใน CRM V3 (ผล, เหตุผลในฟอร์ม, `note_reason` = กลุ่มคำของบันทึก — ไม่มีเบอร์ ไม่มีข้อความบันทึก) |
| `fct_crm_answers` | 1 คำตอบในฟอร์มโทร (เลือกหลายข้อแตกเป็นหลายแถว) · `answer_full` = "อื่น ๆ › เหตุผลจากบันทึก" |
| `fct_crm_messages` | 1 ข้อความที่พนักงานบันทึกว่าส่ง (template, ผล) |
| `fct_ads_daily`, `fct_product_ads_daily` | ค่าโฆษณารายเพจ / รายสินค้า รายวัน (ชุดเดียวกับ dashboard) |
| `rpt_daily_kpis` | 1 วัน = ยอดขาย ลูกค้าใหม่/เก่า ค่าโฆษณา งานโทร CRM (ใช้ทำ scorecard / กราฟเวลาใน Looker) |
| `build_info` | รอบ, เวลา, จำนวนแถว, ผลเทสต์ ของไฟล์นี้ |

`stg_*` (view) และ schema `raw` = ข้อมูลตามที่ได้มา **มีชื่อ/เบอร์** อยู่ในเครื่องเท่านั้น

## กฎสำคัญ
- **กฎธุรกิจยังอยู่ที่ `index.html` ที่เดียว** (เฟส 1): คลังรับผลจากตัวคำนวณของหน้าเว็บ ไม่คำนวณยอดเอง → ไม่มีสองความจริง
  (ย้ายกฎเข้า dbt ทีละเรื่องในเฟส 3)
- ข้อมูลจริงทั้งหมดอยู่ใต้ `private/` (gitignored) · โค้ดใน `warehouse/` และ `analysis/` ห้ามมีข้อมูลลูกค้า
- `customer_id` = HMAC-SHA256(`id_secret`, คีย์ลูกค้าของ dashboard) 16 ตัว — คงที่ทุกรอบ ย้อนเป็นเบอร์ไม่ได้

## เทสต์
```
node warehouse\tests\test_dash_export.mjs                  # export จริง: ยอดตรง dashboard, ไม่มีเบอร์นอกไฟล์ PII
node warehouse\tests\test_hook.mjs
warehouse\.venv\Scripts\python warehouse\tests\test_admin_pull.py
warehouse\.venv\Scripts\python warehouse\tests\test_run.py
warehouse\.venv\Scripts\python warehouse\tests\test_mycloud_pull.py   # ไฟล์สมมติ: ไฟล์ใหม่ชนะ, ไม่มีข้อมูลลูกค้า, ชีตหัวตารางแถว 2
```
MyCloud + ตีคืน MC (`ingest/mycloud_pull.py`): อ่านไฟล์ `excel-order-list-expand-report-*.xlsx` ทุกไฟล์ + ไฟล์ `ตีคืน MC*.xlsx` ล่าสุด
จากโฟลเดอร์ใน `private/warehouse/mycloud_dirs.txt` (ไม่มีไฟล์ = Downloads) · ไม่เก็บชื่อ/ที่อยู่/เบอร์/เลขพัสดุ · กลุ่มตีคืนใช้ `classify` ของ CRM V3
· โหลดไฟล์ใหม่มา = build รอบถัดไปดึงเอง
เทสต์ใน dbt (รันทุก build): key unique/not null, relationships, **ยอดรายเดือน = dashboard**, **ยอดรวม = dashboard**,
ออเดอร์ไม่ลดเกิน 1% จากครั้งก่อน, ไม่มีเบอร์โทรใน marts (ยกเว้น `customer_pii`)

## Looker Studio (Supabase schema `warehouse`, 3 ธ.ค. 69)
ทุก build ที่ผ่านเทสต์ → `publish_supabase.py` ส่ง marts ข้างบน (ไม่มี `customer_pii` / staging / raw) ขึ้น Supabase project **hylme-admin** schema `warehouse`
- ส่งเฉพาะตาราง/คอลัมน์ในรายการ `PUBLISH` · คอลัมน์ชื่อแบบ name/phone/address/note = ไม่ส่ง · สแกนเบอร์โทรทุกคอลัมน์ข้อความก่อน เจอ = ไม่ส่งเลย
- โหลดเข้า `<ตาราง>__new` แล้วสลับในทรานแซกชันเดียว (Looker ไม่เห็นตารางครึ่ง ๆ) · ส่งไม่สำเร็จ = เตือนใน log, build ในเครื่องยังใช้ได้
- ผู้ใช้ DB: `dw_writer` (ตัวส่ง, รหัสใน `private/supabase_dw.json` — ดู `private/supabase_dw.example.json`) · `looker_ro` (Looker อ่านอย่างเดียว)
- ไม่มีไฟล์ config = ข้าม · ส่งเอง: `warehouse\.venv\Scripts\python warehouse\publish_supabase.py` · ไม่ส่งรอบนี้: `run.py --no-publish`

## รันอัตโนมัติหลัง sync Pancake (ยังไม่เปิด — รอเจ้าของ OK)
`warehouse/hook.mjs` เริ่ม build แบบ background ไม่รอ (timeout 10 นาที) ถ้ายังไม่ติดตั้ง venv จะเตือนวันละครั้งแล้วข้าม
เปิดใช้: เพิ่ม 2 บรรทัดท้าย `tools/pancake_sync.mjs` หลังบันทึกรอบสำเร็จ
```js
import { startWarehouse } from '../warehouse/hook.mjs';
startWarehouse(ROOT);
```

## ตัวอย่างงานวิเคราะห์
`analysis/2026-12-ny-olive/tiers.py` — กลุ่ม A/B/C/D/X แคมเปญกระเช้า NY2027 อ่านจาก marts (ได้เท่ากับสคริปต์เดิมทุกคน)

`analysis/2026-12-crm-weekly/crm_weekly.ipynb` — รายงาน CRM รายสัปดาห์ (Jupyter): ยอดขาย + บันทึกการโทร CRM + แชท export จาก Pancake
```
warehouse\.venv\Scripts\pip install -r warehouse\requirements-analysis.txt     # ครั้งเดียว (jupyterlab, matplotlib, openpyxl)
OPEN_JUPYTER.bat                                                               # เปิด Jupyter
```
ไฟล์ใน `analysis/` เป็นต้นแบบ **ไม่มีผลลัพธ์** (ขึ้น git) · ไฟล์ที่รันแล้วมีข้อความลูกค้า → เก็บใน `private/analysis/` เท่านั้น
รันทั้งไฟล์แบบไม่เปิดหน้าจอ: `warehouse\.venv\Scripts\jupyter nbconvert --to notebook --execute analysis\2026-12-crm-weekly\crm_weekly.ipynb --output-dir private\analysis --output crm_weekly_<วันจันทร์>.ipynb`
