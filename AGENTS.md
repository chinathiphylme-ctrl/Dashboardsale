# AGENTS.md — Hylme Dashboard + Data Warehouse (for any AI agent: Codex, Claude, …)

Read this before doing anything here. **This repo is PUBLIC on GitHub** (`chinathiphylme-ctrl/Dashboardsale`, served by GitHub Pages).
Internal notes that must not be public (open work items, team, pending decisions) are in **`private/AGENTS.private.md`** — read it too (it is git-ignored, local only).
Sister system: the CRM server at `C:\Users\HP05\Downloads\HYLME_CRM_V3` (its own `AGENTS.md`).
Owner talks Thai; reply in Thai, short and direct. Owner knows Python, wants working systems, not lessons.

## Hard rules
1. **No customer data leaves this machine and nothing with customer data is committed.** `private/` holds real data, keys and exports. Analysis notebooks in `analysis/` are committed **without outputs**; executed copies go to `private/analysis/`. Reports use aggregates only.
2. **Pushing `main` deploys the live dashboard (~1 min).** Ask the owner before every push.
3. **Production database / Edge Function changes need the owner's explicit OK.** Scripts that write to the live database: hand the owner a `.bat` to run instead of running it yourself.
4. **Never run `node tools/build.mjs`** — its source `private/dashboard.html` is stale (Nov 2026) and would overwrite `index.html`, losing newer features. Edit `index.html` directly.
5. Work read-only first, then propose. Don't re-propose things the owner already rejected (see private notes).
6. Commit only when asked; never commit `private/`, `.env`, keys, `*.duckdb`, data exports.
7. Tests, docs and examples use **made-up** names and phone numbers (e.g. `0811111111`), never real customers. Real data for presentations stays in `private/` and in reports the owner shares himself.

## What lives where
| Part | Where | Notes |
|---|---|---|
| Dashboard page | `index.html` (~1.6 MB, edited directly) | login lock: staff password = masked data, admin password = real data (decrypted in the browser) |
| Data API | Supabase Edge Function `hylme-dash` — source `supabase/functions/hylme-dash/index.ts` | schema `hylme_dash` (RLS on, no policies). JSON params must be cast `::text::jsonb`. Rounds are stored as content-addressed chunks (`HYC1` format) to save egress |
| Egress budget | Supabase Free = 5 GB/month shared with the admin app | the page caches the last round in IndexedDB and polls `/latest` every 3 min only while visible — keep it that way |
| Pancake order sync | `tools/pancake_sync.mjs` every 30 min (task "Hylme Pancake Sync" → `tools/pancake_sync_hidden.vbs`) | log `private/pancake_sync.log`; guards abort on order drops / big past-day changes; `--dry-run --detail` previews. Manual: `SYNC_PANCAKE_NOW.bat` |
| Round cache | `tools/round_cache.mjs` → `private/round_cache.json` | sync/import scripts reuse it so devices don't re-download |
| Stock ledger | Excel `%USERPROFILE%\OneDrive\เอกสาร\สต็อก Hylme.xlsx` → `tools/stock_ledger.mjs` (read by `pancake_sync.mjs` every run) → round public part `stock` → card `stockRow` (`/* STOCK START */` in `index.html`) | our own stock, not Pancake's (owner may leave Pancake). left = latest count + goods in/adjust − units sold after the count day. Notes column is never published. Also shown in the Operation page tab สต็อก, which has the withdraw form (เบิก): rows in Supabase `hylme_dash.stock_moves` via `GET|POST /stock-moves` (staff + admin, delete = hide), subtracted after the count day, never orders. Not in the Excel ledger, warehouse or nightly backup-tables (that covers public/private only). Test `tools/test_stock.mjs` |
| Daily shipping sheet | same tab, opens first: 🖨 ใบส่งของวันนี้ — `shipOrders` / `shipSheet` / `shipSheetHtml` / `shipFile` in `index.html` | 17 Dec 2026: our own team packs; the owner prints the right orders + a count, the packers count and tick. An order ships the day after its Pancake confirm date, or on the ship date in its note — one day only; doubtful ones (repeat, no phone, payment unknown) start unticked; leftovers carry over; orders cancelled in Pancake never show. The GoSell file holds every order of the day (owner: "send them all, the ones not due just wait"): the sheet's orders first, tagged [ส่งได้] in the note, then the waiting ones [นัดส่ง …] / [รอ] / [เช็กก่อน]; an order is uploaded once, in GoSell approve only what is on the sheet, the page lists numbers uploaded earlier that are due today. From ship day `SHIP_FILE_FROM`. Printed / downloaded marks are in localStorage of one device. The all-orders-per-day file (`gosellDayFile`) is built but its tab is hidden. The date-range card below is now used only for the 1,590 baskets. Tests `tools/test_ship_sheet.mjs`, `tools/test_gosell_day.mjs` |
| GoSell shipping export | Operation page (left menu, was "ตีคืน MC", `data-page="returns"`), tab 📦 ส่งของ GoSell — `/* GOSELL START */` + `/* GOSELL CARD START */` in `index.html` | works like the old MC card (15 Dec 2026): own from–to ship-date range + quick buttons, rep ticks, product ticks ship/hold (pre-orders start on hold; an order with any held product stays out of the file — GoSell ignores status), "ดูรายการที่จะ export" / "ดูรายการที่จอง / ถูกข้าม" with per-order move/untick; Pancake order-export layout (33 columns); orders shipping on/after `GOSELL_ALL_FROM` (10 Dec 2026) = every product, whole order (lines without a product code are flagged, not in the file); before that only orders with a pre-order item (MC held them, MC no longer used), whole order; orders appear on their real ship day (date in the internal note); repeat orders / "จัดส่ง" without a date are held; product ticks + per-order ticks kept in localStorage; a range covering days already uploaded would upload them again; staff login (masked) cannot download. Needs `__cod/__disc/__pkSrc/__unitList` from the Pancake converter. Test `tools/test_gosell.mjs` |
| Campaign page | `index.html` (`data-page="campaign"`, `/* CAMPAIGN START */`) + `GET|POST /campaign` + table `hylme_dash.campaign_docs` (`supabase/campaign_docs.sql`) | prices, conditions, assumptions, goals, calendar for the whole team. **The content is never written in this repo** (public): admin edits it on the page (แก้ไข → บันทึก), every save = a new row. `staff` part = every login, `admin` part (budget, open decisions) = admin password only, cut on the server. Sets are counted live from the orders with the same rule as the CRM goals table (`promoMatch`). Test `tools/test_campaign.mjs` |
| Ads cost import | `tools/ads_import.mjs` (dry run / `--apply`), `IMPORT_MKT_COST.bat` | ads live in the round's public part |
| Data warehouse | `warehouse/` (DuckDB + dbt) — see `warehouse/README.md`, `docs/data/architecture.md`, `docs/data/metrics.md`, `docs/data/sources.md` | runs after every sync via the hook in `pancake_sync.mjs`; DB at `private/warehouse/hylme.duckdb`; marts are phone-free except `customer_pii` |
| Analysis | `analysis/<yyyy-mm-topic>/` notebooks (VS Code, interpreter `warehouse/.venv`) | `OPEN_JUPYTER.bat` must stay ASCII |

## Run / test
- Warehouse: `warehouse/.venv/Scripts/python warehouse/run.py [--force]` (~1–2 min; skips when nothing changed; log `private/warehouse/logs/run-YYYY-MM.log`, dbt detail `logs/dbt_last.txt`). Tests: `warehouse/.venv/Scripts/python warehouse/tests/test_run.py` and `test_publish.py` (no pytest).
- Page logic tests: `node tools/test_<name>.mjs` (e.g. `test_customer_links`, `test_meta_ads`, `test_thai_zip`, `test_repeat_hold`).
- The CRM server runs this page's calculator in a vm (`HYLME_CRM_V3/tools/dash_runtime.cjs`): if `index.html` starts using a new browser API at load time, that runtime needs a stub or the CRM silently stops updating.
- Health check of the warehouse hook: count ok/skip/busy/fail in the run log, newest round, and look for new `❌` lines in `private/pancake_sync.log` (a `fetch failed` while the PC sleeps is network, not the hook). Rollback: `private/_backup_pancake_sync_20261203.mjs`.

## Windows notes
- Shell may be PowerShell 5.1 or Git Bash; Git Bash drops `TZ`, scripts set it themselves.
- `.bat` files that cmd reads must be ASCII (Thai text breaks them).
