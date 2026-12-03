# Data Warehouse Phase 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One command (`warehouse/.venv/Scripts/python warehouse/run.py`) builds `private/warehouse/hylme.duckdb` with orders / items / customers / cancellations / returns / chats tables whose numbers equal the dashboard's.

**Architecture:** Node runs the dashboard's own `recomputeDataset()` (fake DOM, `TZ=Asia/Bangkok`) and writes raw + legacy NDJSON under `private/warehouse/raw/<round>/`; Python pulls the admin-site tables (Supabase REST, anon key); `run.py` loads both into a fresh `hylme.next.duckdb` (schema `raw`), runs `dbt build` (staging views → marts tables + tests), then swaps the file in only if every test passed.

**Tech Stack:** Node 22, Python 3.12 venv (`warehouse/.venv`), duckdb 1.3.2, dbt-core 1.12.8 + dbt-duckdb 1.9.4, pandas 2.2.3, requests 2.32.3.

**Spec:** `docs/superpowers/specs/2026-12-01-data-warehouse-design.md` (approved 1 Dec 2026). Execution: native (owner 2 Dec: "ให้ทำให้เลย").

## Global Constraints

- All customer data and every output file lives under `private/` (gitignored). Nothing leaves the machine except the anon-key GETs to the owner's own admin Supabase.
- No commit / push until the owner says so.
- Do not change live behaviour of the dashboard, admin site, CRM V3, Export MC. The hourly-sync hook (Task 6) is prepared but switched on only with the owner's OK (owner rule 2 Dec: "ห้ามแก้ระบบจริงระหว่างทำ").
- No second set of business rules: marts are renames / casts / simple aggregates of the dashboard's own output (`legacy_*`).
- `customer_id` = first 16 hex of HMAC-SHA256(`private/warehouse/id_secret`, dashboard customer key); null when the dashboard has no key.
- Marts except `customer_pii` carry no name / phone / address. `raw.*` and `stg_*` may (local only).
- Low RAM (~600 MB free): one step at a time, stream NDJSON, no pyarrow.
- Reconciliation tolerance: ≤ 0.01 baht per month; order count exact.

## Review Focus

1. A Jupyter/DuckDB reader holds `hylme.duckdb` open on Windows → rename fails. Expect: keep the old file, leave `hylme.next.duckdb`, log ⚠, exit non-zero (Task 5 test `test_swap_locked_keeps_old`).
2. Two runs at once (hourly + manual) → expect the second to exit at once with "already running" (lock file, stale after 15 min) (Task 5 test `test_lock`).
3. Admin site down / timeout → expect the build to continue with the last good admin pull and log ⚠ (Task 3 test `test_pull_failure_keeps_previous`).
4. Fake-DOM partial failure → orders drop > 1% vs the previous build → expect no swap (Task 4 singular test `assert_no_order_drop`, Task 5 test).
5. New machine without `id_secret` → ids would all change silently. Expect: run.py refuses to create a new secret when a previous `hylme.duckdb` exists (Task 2 test `test_secret_guard`).

---

### Task 1: Scaffold

**Files:** Create `warehouse/requirements.txt`, `warehouse/.gitignore`; venv `warehouse/.venv`.
- [ ] requirements.txt pins exactly the versions above.
- [ ] `warehouse/.gitignore`: `.venv/`, `dbt/target/`, `dbt/logs/`, `dbt/dbt_packages/`, `dbt/.user.yml`.
- [ ] Verify: `warehouse/.venv/Scripts/dbt --version` prints core 1.12.8 / duckdb 1.9.4.

### Task 2: `warehouse/ingest/dash_export.mjs`

**Interfaces — Produces** `node dash_export.mjs <repoRoot> <outDir>` → files in `<outDir>`:
- raw: `raw_dash_leads|products|contacts|accounts|leads_contacts.ndjson` (every row of every order file before recompute + `_file`, `_file_idx`, `_round`), `raw_dash_files.ndjson` (one row per uploaded file: idx, name, kind, row counts), `raw_dash_returns.ndjson` (returns.rows), `raw_dash_return_decisions.ndjson` (`{order_id, ...decision}`), `raw_dash_order_edits.ndjson` (`{order_id, edit_json}`), `raw_dash_customer_links.ndjson`, `raw_dash_cancel_registry.ndjson` (`{file, part, json}`).
- legacy: `legacy_orders` (order_id, order_date, created_at, purchase_at, customer_id, channel, team, salesperson, source, source_system, payment_method, sales_ex_vat, sales_incl_vat, is_returning, province), `legacy_order_items` (order_id, line_no, sku, product_name, product_short, promo, qty, unit_price, discount, value_ex_vat, line_incl_vat, line_gross), `legacy_cancelled` (order_id, order_date, how, manual_decision, team, sales_incl_vat), `legacy_customers` (customer_id, key_type, first_order_date), `legacy_customer_pii` (customer_id, name, phone, address, province), `legacy_returns` (mc_no, return_date, order_date, customer_id, status, reason, amount, page, product), `legacy_monthly` (month, orders, sales).
- `manifest.json` {round, exported_at, rows per file, all_totals, legacy_totals, warnings[] (page console.warn/error)}.
- Exit 2 and no manifest if `sum(legacy_orders) != DATA.allTotals` (orders exact, sales ≤ 0.01).

Rules reused from the page context (never re-written): `channelLabel`, `paymentMethodOf`, `findProvinceInText`, `leadPhone`, `custLinkMain`, `normPhoneDigits`, `withVat`; `is_returning = firstDateByKey[key] < __date`; `line_gross = __grossOut` else `Value Before VAT × 1.07`; province = account.Province else `findProvinceInText(address)`.
Returns' customer_id: `'P:' + custLinkMain(customerLinks, normPhoneDigits(phone))` when that key exists in `custInfoByKey`.

- [ ] Test `warehouse/tests/test_dash_export.mjs`: runs the export into a temp dir; asserts manifest totals == all_totals, every legacy_orders row has order_id/order_date, customer_id matches `/^[0-9a-f]{16}$/` or null, legacy files other than `legacy_customer_pii` contain no 10-digit Thai phone, two runs give the same customer_id for the same order.
- [ ] `test_secret_guard`: with `private/warehouse/hylme.duckdb` present and no `id_secret`, export exits 3.

### Task 3: `warehouse/ingest/admin_pull.py`

**Interfaces — Produces** `pull(out_dir: Path, cfg: dict, session=requests) -> dict` (rows per table) and `fingerprint(cfg, session) -> dict`; CLI `python admin_pull.py <outDir>`.
Tables: conversations, tag_daily, tag_groups, order_chats, pancake_orders, customer_quotes, uploads → `raw_admin_<t>.ndjson`, paged with `Range` 1000 rows, ordered by the first key column. Fingerprint = exact counts of all tables + max(uploads.uploaded_at), max(order_chats.updated_at), max(pancake_orders.confirmed_at).
Writes to `<outDir>.tmp` then renames, so a failed pull leaves the previous pull intact.
- [ ] Tests `warehouse/tests/test_admin_pull.py` with a fake session: paging joins 2,500 rows correctly; `test_pull_failure_keeps_previous` (HTTP 500 on table 3 → previous dir unchanged, raises); fingerprint shape.

### Task 4: dbt project `warehouse/dbt`

**Files:** `dbt_project.yml` (name `hylme`), `profiles.yml` (duckdb, `path: "{{ env_var('HYLME_DW_PATH') }}"`), `models/staging/_sources.yml` (source `raw`, schema `raw`, all tables above), `models/staging/stg_dash__*.sql`, `stg_admin__*.sql` (views: rename, cast dates/numbers), `models/marts/*.sql` (tables per spec table), `models/marts/_marts.yml` (description of every table/column; unique/not_null on keys; relationships items→orders, orders→customers (where not null), bridge→orders as `warn`), `tests/assert_monthly_matches_dashboard.sql`, `tests/assert_totals_match_manifest.sql`, `tests/assert_no_order_drop.sql` (var `prev_orders`, default 0), `tests/assert_marts_no_phone.sql` (scan text columns of all marts but customer_pii for `0[689]\d{8}`).
Report-only model `rpt_pancake_daily_vs_admin` (fct_orders Pancake per day vs raw_admin_pancake_orders) — not a test.
- [ ] Verify: `dbt build` against a db loaded from one real export passes all tests; `dbt docs generate` works.

### Task 5: `warehouse/run.py`

**Interfaces — Produces** `main(argv) -> int`; steps as functions `export_dash()`, `pull_admin()`, `load_raw(db, dirs)`, `dbt_build(db, prev_orders)`, `swap(next, live) -> bool`, `write_build_info(db, info)`.
Flow: lock (`private/warehouse/run.lock`, stale 15 min) → round id from `private/round_cache.json` + admin fingerprint; skip (exit 0, "ไม่มีอะไรใหม่") if both equal `private/warehouse/state.json` and `--force` not given → export → pull (failure ⇒ reuse last pull + ⚠) → fresh `hylme.next.duckdb` → load `raw.*` via `read_json_auto(..., format='newline_delimited', union_by_name=true, sample_size=-1)` → dbt build (`HYLME_DW_PATH`=next, `--vars prev_orders`) → `build_info` table → swap → state.json → log line to `private/warehouse/logs/run-YYYY-MM.log` (JSON per run). Keeps the last 3 raw round folders.
- [ ] Tests `warehouse/tests/test_run.py` (steps patched): skip when unchanged; dbt failure ⇒ live file untouched, exit 1; `test_swap_locked_keeps_old`; `test_lock`.

### Task 6: Hourly hook (prepared, off)

- [ ] `warehouse/hook.mjs` exports `startWarehouse(root)`: spawns `warehouse/.venv/Scripts/python.exe warehouse/run.py` detached, stdout/err to the log, kill after 10 min; returns immediately; if the venv is missing writes ⚠ once per day. Test: missing venv → no throw, one warning per day.
- [ ] Two-line insertion for `tools/pancake_sync.mjs` written in README (not applied until owner OK).

### Task 7: NY2027 tiers from marts

- [ ] `analysis/2026-12-ny-olive/tiers.py` (reads marts read-only; as-of date arg; outputs counts only, list file to `private/analysis/`) reproduces build_list.mjs tiers A/B/C/D/X. Verify against `private/campaign/scripts/build_list.mjs` tiers at the same round (counts equal, and per-customer tier equal).

### Task 8: Docs

- [ ] `warehouse/README.md`, `docs/data/architecture.md`, `docs/data/metrics.md`, main `README.md` (Supabase hylme-dash since 17 Nov + links). dbt docs via `dbt docs generate`.

### Task 9: Verify

- [ ] Full run from scratch; rerun → skip; `--force` rerun → same counts; Sep–Nov 2569 monthly orders/sales from fct_orders printed for the owner; phone scan of `warehouse/`, `analysis/`, `docs/data/` finds nothing.
