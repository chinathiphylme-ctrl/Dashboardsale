# คลังข้อมูล Hylme (Data Warehouse) — design

สถานะ: ร่างรอเจ้าของอนุมัติ (1 ธ.ค. 69)

## Intent — ทำไม
ระบบตอนนี้โตแบบ "อยากได้อะไรก็เขียนเพิ่ม": กฎธุรกิจทั้งหมดอยู่ใน `index.html` ไฟล์เดียว (17,000 บรรทัด) ข้อมูลเก็บเป็นก้อนเข้ารหัส
ต่อรอบ (ไม่ใช่ตาราง) ทุกครั้งที่วิเคราะห์ต้องถอดก้อนแล้วรันหน้าเว็บใน Node และออเดอร์ Pancake เข้าสองทาง (dashboard ดึง API / เว็บแอดมินอัปโหลดมือ)
เจ้าของต้องการโครงสร้างแบบที่ทีมข้อมูลทั่วไปใช้: ลด technical debt, ใช้วิเคราะห์แก้ธุรกิจได้จริง, คนใหม่ (dev / data analyst) เข้ามาแล้วใช้ต่อได้
เจ้าของถนัด Python — ไม่ต้องการบทเรียน ต้องการงานที่ใช้ได้จริง

## เป้าหมายปลายทาง (อนุมัติแนวทางแล้วในการคุย)
```
แหล่งข้อมูล → ดึงเข้า (Python ต่อแหล่ง) → raw (เก็บตามที่ได้ ไม่แก้) → staging (ทำความสะอาดต่อแหล่ง)
→ marts (ตารางกลาง + กฎธุรกิจที่เดียว มีเทสต์) → dashboard / notebook / รายชื่อ CRM / Export MC
```
- เครื่องมือ: Python (ดึงเข้า) + **dbt** (SQL, เทสต์, เอกสารอัตโนมัติ) + **DuckDB ในเครื่องก่อน (A)** → **Postgres บน Supabase ภายหลัง (B)**
- ข้อมูลส่วนตัว (ชื่อ/เบอร์/ที่อยู่) อยู่ตาราง `customer_pii` ตารางเดียว ตารางอื่นใช้ `customer_id` → ไป B = อัปทุกตารางยกเว้น `customer_pii`
- ออเดอร์เข้าทางเดียว (Pancake API) แล้วทุกระบบใช้จากคลัง · ข้อมูลเว็บแอดมิน (แชท/แท็ก/ติดตาม) เข้าคลังเดียวกันเพื่อวิเคราะห์ข้ามกัน
- ย้ายแบบค่อยเป็นค่อยไป ไม่รื้อ: dashboard เดิมใช้ได้ตลอดทาง

## Roadmap (ทำทีละเฟส แต่ละเฟสมี design/plan ของตัวเอง)
| เฟส | ได้อะไร |
|---|---|
| **1. ฐานคลังข้อมูล (เอกสารนี้)** | DuckDB + dbt ในเครื่อง, ตารางออเดอร์/ลูกค้า/แชท ใช้ SQL/pandas ได้, ตัวเลขตรง dashboard, เอกสาร |
| 2. ออเดอร์ทางเดียว | เว็บแอดมินเลิกอัปโหลดไฟล์ออเดอร์ ใช้ออเดอร์จากคลังแทน |
| 3. ย้ายกฎเข้า dbt | กฎจาก `index.html` เขียนเป็น SQL ทีละเรื่อง เทียบกับผลเดิมจนตรง |
| 4. dashboard อ่าน marts | หน้าเว็บแสดงผลจากตาราง ลบกฎเก่าออกจาก `index.html` |
| 5. ขึ้น Supabase (B) + แหล่งใหม่ | ค่าโฆษณา, ต้นทุนต่อ SKU, สถานะส่งของ MC, ผลการโทร Telesales, ตารางติดตาม 7 รอบ |

---

## เฟส 1: ฐานคลังข้อมูล

### Goals
1. คำสั่งเดียว `python warehouse/run.py` สร้าง `private/warehouse/hylme.duckdb` จากรอบล่าสุดของ dashboard + ตารางเว็บแอดมิน
2. รันอัตโนมัติหลังตัวดึง Pancake บันทึกรอบใหม่ (ทุกชั่วโมงอยู่แล้ว) — ล้มเหลวไม่กระทบการ sync
3. ตัวเลขใน marts **ตรงกับ dashboard** (ยอด/ออเดอร์รายเดือน ทุกทีม) — ถ้าไม่ตรง ไม่เขียนทับไฟล์เดิม
4. Python/Jupyter/DuckDB CLI เปิดอ่านได้ทันที (`duckdb.connect(..., read_only=True)`)
5. เอกสาร: แผนผังระบบ, วิธีรัน, นิยามตัวชี้วัด, คำอธิบายทุกตาราง/คอลัมน์ (dbt docs)
6. พิสูจน์ว่าใช้ได้จริง: งานแคมเปญกระเช้า NY2027 เขียนใหม่ให้อ่านจาก marts แล้วได้กลุ่ม A/B/C/D/X เท่าเดิม

### Non-goals (เฟสนี้)
- ไม่เปลี่ยนพฤติกรรม dashboard, เว็บแอดมิน, CRM V3, Export MC
- ไม่ย้ายกฎธุรกิจออกจาก `index.html` (เฟส 3) · ไม่ขึ้น Supabase (เฟส 5)
- ไม่ดึงค่าโฆษณา/สถิติเพจ/ต้นทุน · ไม่ดึงตารางติดตาม 7 รอบ (ต้องล็อกอินทีม — เฟส 5)

### Anti-goals (ถึงทำงานได้ก็ถือว่าล้มเหลว)
- ตัวเลขใน marts ไม่ตรง dashboard แบบไม่มีใครรู้
- ข้อมูลจริงของลูกค้าขึ้น git หรือออกนอกเครื่อง
- ทำให้ sync รายชั่วโมงช้า/พัง
- **เขียนกฎธุรกิจชุดที่สองใน SQL ในเฟสนี้** (marts เฟส 1 ต้องมาจากผลของตัวคำนวณ dashboard ไม่ใช่คำนวณเอง → ไม่มีสองความจริง)

### Constraints
- ข้อมูลจริงอยู่ใน `private/round_cache.json` (เข้ารหัส) กุญแจ `private/sync_key.json` · ไฟล์ผลลัพธ์ทั้งหมดอยู่ใต้ `private/` (gitignored)
- กฎทำความสะอาดอยู่ใน `recomputeDataset()` ของ `index.html` (JS) — รันใน Node ด้วย DOM ปลอมได้ (พิสูจน์แล้ว: `private/campaign/scripts/dash.mjs`, ได้ 23,345 ออเดอร์ / 14,983 ลูกค้า รอบ 453)
- โค้ดแปลงวันที่ใช้เวลาเครื่อง → บังคับ `TZ=Asia/Bangkok` ทุกครั้ง
- Windows, Node 22, Python 3.12 · Supabase free tier ของเว็บแอดมิน (egress จำกัด — ดึงแบบ incremental ได้ภายหลัง แต่ข้อมูลเล็ก ดึงเต็มได้ในเฟส 1)
- เว็บแอดมิน: ตาราง `conversations`, `tag_daily`, `tag_groups`, `order_chats`, `pancake_orders`, `customer_quotes`, `uploads` อ่านได้ด้วย anon key (policy public read) · ตาราง `fu_*`, `staff` ต้องล็อกอิน

### Approaches (ที่พิจารณา)
**ใครทำความสะอาดข้อมูลก่อนลงตาราง**
- **ใช้ตัวคำนวณของ dashboard (เลือก)** — ตัวเลขตรง 100%, ได้ใช้เร็ว, กฎชุดเดียว · ข้อเสีย: รัน `index.html` ใน Node ด้วย DOM ปลอม = เปราะ → ป้องกันด้วยการเทียบยอดทุกครั้ง และเป็นทางชั่วคราวจนเฟส 3
- เขียนกฎใหม่เป็น Python คู่ขนาน — ไม่เลือก: กฎ ~860 บรรทัด + ตัวช่วยกระจายทั้งไฟล์, แก้บ่อย (45 commits ตั้งแต่ ต.ค.) → สองความจริงที่ค่อย ๆ ไม่ตรงกัน

**เก็บข้อมูลที่ไหน**
- **A ก่อน แล้ว B (เลือกโดยเจ้าของ)** — DuckDB ในเครื่อง (ข้อมูลจริงไม่ออกนอกเครื่อง) โครงตารางพร้อมย้ายขึ้น Supabase
- B ทันที / C (ข้อมูลจริงบน Supabase) — ไม่เลือกตอนนี้

**เครื่องมือแปลงข้อมูล**
- **dbt-duckdb (เลือก)** — มาตรฐานวงการ, เทสต์, เอกสาร/lineage อัตโนมัติ, เปลี่ยนเป็น dbt-postgres ตอนไป B
- Python/pandas ล้วน — ไม่เลือก: ไม่มีเทสต์/เอกสารมาตรฐาน คนใหม่ต้องอ่านโค้ด

### Design

**ที่อยู่โค้ด** (my call): โฟลเดอร์ `warehouse/` ใน repo นี้ (`data sec`) — ตัวคำนวณ `index.html` และตัวดึง Pancake อยู่ที่นี่ · เว็บแอดมินเป็น "แหล่งข้อมูล" ที่ดึงผ่าน API ไม่ต้องย้าย repo
```
warehouse/
  README.md                 วิธีติดตั้ง/รัน/ใช้ (คนใหม่เริ่มที่นี่)
  requirements.txt          dbt-duckdb, duckdb, pandas, requests (ปักเวอร์ชัน)
  run.py                    ตัวคุมทั้งหมด: ดึง → dbt build → เทียบยอด → สลับไฟล์
  ingest/
    dash_export.mjs         ถอดรอบ + รันตัวคำนวณ dashboard → ไฟล์ raw + legacy
    admin_pull.py           ดึงตารางเว็บแอดมินผ่าน Supabase REST (anon)
  dbt/                      โปรเจกต์ dbt (profiles ชี้ private/warehouse/)
    models/staging/         stg_dash__*, stg_admin__*
    models/marts/           fct_*, dim_*, bridge_*
    tests/                  เทสต์เทียบยอด
analysis/                   notebook/สคริปต์วิเคราะห์ (ไม่มีข้อมูลจริงใน git; ผลที่มีชื่อ/เบอร์ → private/analysis/)
  2026-12-ny-olive/         ย้ายงานแคมเปญกระเช้ามา อ่านจาก marts
docs/data/                  แผนผังระบบ + นิยามตัวชี้วัด
private/warehouse/          hylme.duckdb, raw/, logs (gitignored)
```

**ขั้นตอนของ `run.py`**
1. `dash_export.mjs` (Node, `TZ=Asia/Bangkok`):
   - อ่าน `private/round_cache.json` + กุญแจ → ถอดรอบ
   - **raw**: แถวจากทุกไฟล์ตามที่อยู่ในรอบ + คอลัมน์ `_file` (ชื่อไฟล์), `_file_idx`, `_round` → `raw_dash_leads`, `raw_dash_products`, `raw_dash_contacts`, `raw_dash_accounts`, `raw_dash_leads_contacts`; ทะเบียนที่แอดมินแก้มือ → `raw_dash_cancel_registry`, `raw_dash_returns` (หน้าตีคืน MC), `raw_dash_return_decisions`, `raw_dash_order_edits`, `raw_dash_customer_links`
   - **legacy** (ผลของ `recomputeDataset()`): `legacy_orders` (historyLeads + `customer_key`, team, person, channel, ยอดรวม VAT ตามที่ dashboard ใช้), `legacy_order_items` (historyProducts), `legacy_cancelled` (cancelledLeads + วิธีจับ), `legacy_customers` (custInfoByKey + firstDate), `legacy_monthly` (DATA.months: ออเดอร์/ยอด รายเดือน — ใช้เทียบ)
   - เขียนเป็น Parquet ถ้าทำได้โดยไม่เพิ่ม dependency หนัก ไม่อย่างนั้น NDJSON (builder เลือก) ลง `private/warehouse/raw/<round>/`
2. `admin_pull.py`: ดึงตารางเว็บแอดมิน (anon key จาก `private/hylme_admin.json` ที่มีอยู่แล้ว) → `raw_admin_*`
3. `dbt build` ลงไฟล์ชั่วคราว `hylme.next.duckdb`
4. ผ่านเทสต์ทั้งหมด → สลับเป็น `hylme.duckdb` (rename) · ไม่ผ่าน → เก็บไฟล์เดิม เขียน log ⚠
5. log สรุป: เลขรอบ, จำนวนแถวต่อตาราง, ยอดรวม, เวลา → `private/warehouse/logs/` + ตาราง `build_info`

**customer_id** (my call): `HMAC-SHA256(secret, customer_key ของ dashboard)` ตัด 16 ตัวอักษร · secret สุ่มครั้งแรกเก็บที่ `private/warehouse/id_secret` → id คงที่ทุกรอบ, ย้อนเป็นเบอร์ไม่ได้, พร้อมใช้บน B · ลูกค้าที่ไม่มี key (marketplace ปิดเบอร์) = `null`

**marts เฟส 1** (มาจาก legacy เท่านั้น — กฎยังอยู่ใน JS)
| ตาราง | 1 แถว = | คอลัมน์หลัก |
|---|---|---|
| `fct_orders` | ออเดอร์ที่นับยอด (หลังหักยกเลิก/ตีกลับ/ซ้ำ) | order_id, order_date (วันนับยอด), ordered_at, customer_id, channel, team, salesperson, source_system, sales_incl_vat, sales_ex_vat, payment_method, is_returning, province |
| `fct_order_items` | บรรทัดสินค้า | order_id, sku, product_name, qty, unit_price, discount, line_incl_vat |
| `dim_customers` | ลูกค้า | customer_id, first_order_date, last_order_date, orders, sales_incl_vat, province |
| `customer_pii` | ลูกค้า (ในเครื่องเท่านั้น) | customer_id, name, phone, address |
| `fct_cancellations` | ออเดอร์ที่ถูกหัก | order_id, order_date, how, reason |
| `fct_returns` | ตีกลับ/ไม่รับของ (หน้าตีคืน MC) | mc_id, date, customer_id, status, reason, amount |
| `dim_products` | SKU | sku, name ล่าสุด |
| `fct_conversations` | แชทต่อวัน (เว็บแอดมิน) | day, conversation_id, page_id, first_at, msg_count, first_kind, has_phone, tags |
| `fct_tag_daily`, `dim_tag_groups` | ตามเว็บแอดมิน | |
| `bridge_order_chat` | คู่ออเดอร์↔แชท | order_id, conversation_id, page_id, confirmed_at |
| `build_info` | การสร้างแต่ละครั้ง | round, built_at, rows ต่อตาราง, totals |

**เทสต์**
- dbt มาตรฐาน: unique/not_null ของ key, relationships (items→orders, orders→customers, bridge→orders)
- **เทียบยอด**: ออเดอร์/ยอดรายเดือนจาก `fct_orders` = `legacy_monthly` ทุกเดือน (คลาดได้ ≤ 0.01 บาท)
- **ตรวจความเปราะ**: จำนวนออเดอร์ต้องไม่ลดลงเกิน 1% จากการสร้างครั้งก่อน (ถ้าลด = DOM ปลอมอาจพังบางส่วน → ไม่สลับไฟล์)
- รายงาน (ไม่ทำให้ build ล้ม): ออเดอร์ Pancake รายวันใน `fct_orders` เทียบ `raw_admin_pancake_orders` → หลักฐานสำหรับเฟส 2
- ไม่มีข้อมูลจริงใน git: ตรวจว่าไม่มีไฟล์ใต้ `warehouse/`/`analysis/` ที่มีเบอร์โทร (สแกนแบบเดียวกับ build เดิม)

**เชื่อมกับ sync รายชั่วโมง**: ท้าย `tools/pancake_sync.mjs` หลังบันทึก/อ่านรอบสำเร็จ เรียก `python warehouse/run.py` แบบ background (ไม่รอ, timeout 10 นาที, ผลลง log) · ถ้ายังไม่ติดตั้ง Python deps → ข้ามพร้อม ⚠ ครั้งเดียวต่อวัน

**เอกสาร**
- `warehouse/README.md`: ติดตั้ง (pip install -r), รัน, เปิดใน Jupyter/DuckDB, ไฟล์ไหนอยู่ไหน
- `docs/data/architecture.md`: แผนผังระบบทั้งหมด (dashboard, Supabase hylme-dash, เว็บแอดมิน + Supabase hylme-admin, CRM V3, Pancake sync, คลัง) + roadmap
- `docs/data/metrics.md`: นิยามเดียว — ยอดขาย, ออเดอร์, ลูกค้าใหม่/เก่า, วันนับยอด, ยกเลิก vs ตีกลับ, ช่องทาง/ทีม
- dbt docs: คำอธิบายทุกตาราง/คอลัมน์ใน `schema.yml` (`dbt docs generate` → เปิดในเครื่อง)
- แก้ README หลักของ repo: ข้อมูลอยู่บน Supabase `hylme-dash` (ย้ายจาก Neon 17 พ.ย.) + ลิงก์ไปเอกสารข้างบน

### Acceptance (เฟส 1 เสร็จเมื่อ)
1. เจ้าของเทียบยอด ก.ย.–พ.ย. 69 บนหน้า dashboard กับ `fct_orders` แล้วตรง (ก.ย. 2,544 / 2,106,728.18 · ต.ค. 1,871 / 1,443,616.04 · พ.ย. 969 / 1,055,565.37 — รอบ 453)
   — ตัวเลขชุดนี้จากตัวคำนวณใน Node เจ้าของยืนยันแล้วว่าตรงหน้า dashboard (1 ธ.ค. 69) → วิธีหยิบตัวคำนวณใช้ได้จริง; ตอนเสร็จเฟสต้องเช็กซ้ำกับ `fct_orders`
2. `python warehouse/run.py` ผ่านทุกเทสต์ และรันอัตโนมัติหลัง sync ได้ 24 ชม. ติดโดย sync ไม่ช้าลง
3. งานแคมเปญ NY2027 จาก marts ได้กลุ่ม A/B/C/D/X เท่าเดิม (121/245/1,865/3,131/280 ณ รอบ 453)
4. คนที่ไม่เคยเห็นโปรเจกต์ ทำตาม `warehouse/README.md` แล้วเปิดตารางใน Jupyter ได้

### รายละเอียดที่ตอบไว้ก่อน (จากการอ่านแบบ builder)
- `sales_incl_vat` = ค่าเดียวกับที่ dashboard รวมเป็นยอดขาย (`withVat(Lead Value)` หลังขั้นกระทบยอด/แก้ไขออเดอร์) ไม่ใช่ราคาต้นทางดิบ — ไม่อย่างนั้นเทสต์เทียบยอดไม่ผ่าน
- `is_returning` = `firstDateByKey[customer_key] < order_date` (สูตรเดียวกับ `isReturningOrder` ใน `index.html` ซึ่งเป็นตัวแปรภายใน → คำนวณซ้ำจาก `DATA.firstDateByKey`)
- ตัวคำนวณต้องรันแบบไม่มีตัวกรอง (ทุกทีม/คน/ช่องทาง ทั้งช่วง) และ assert ว่า `legacy_orders` รวม = `DATA.allTotals`
- `fct_returns.customer_id`: แปลงเบอร์ในหน้าตีคืนด้วยฟังก์ชันเดียวกับ dashboard (normalize เบอร์ + รายการลูกค้าหลายเบอร์) ก่อนทำ HMAC
- รอบไม่เปลี่ยนจากครั้งก่อน (เลขรอบ + ข้อมูลเว็บแอดมินไม่ใหม่กว่า) → ข้ามการสร้าง เพื่อไม่รันทุกชั่วโมงโดยไม่จำเป็น
- โค้ดของเฟสนี้ยังไม่ commit จนกว่าเจ้าของสั่ง (ตามธรรมเนียมของ repo)

### เหลือให้ builder ตัดสิน
- Parquet vs NDJSON สำหรับไฟล์ raw/legacy · รูปแบบ log · ชื่อคอลัมน์ละเอียด (ยึดตารางข้างบน)
- วิธีหยิบ `recomputeDataset()` (ต่อยอด `dash.mjs` ที่พิสูจน์แล้ว) — ต้องเก็บ console/คำเตือนของหน้าเว็บไว้ใน log
- ปักเวอร์ชัน dbt-duckdb/duckdb ที่เข้ากับ Python 3.12

### Calls ที่ผมตัดสินเอง (เจ้าของตรวจได้)
- โค้ดคลังอยู่ใน repo นี้ (`warehouse/`) ไม่แยก repo ใหม่
- customer_id = HMAC ของ customer key (ไม่ใช้เบอร์ตรง ๆ แม้ในเครื่อง)
- เฟส 1 ดึงเฉพาะตารางเว็บแอดมินที่อ่านด้วย anon key ได้ (ตารางติดตาม 7 รอบรอเฟส 5)
- สร้างคลังใหม่ทั้งไฟล์ทุกครั้ง (ข้อมูลเล็ก ~25k ออเดอร์ ใช้ไม่กี่วินาที) ยังไม่ทำ incremental
- ข้อสังเกตนอกขอบเขต: โฟลเดอร์แม่ของเว็บแอดมิน (`Downloads\admin dashboard`) มีไฟล์ export ข้อความ/ออเดอร์จริงวางอยู่นอก repo — ควรย้ายไปที่เก็บส่วนตัว (ไม่แตะในเฟสนี้)
