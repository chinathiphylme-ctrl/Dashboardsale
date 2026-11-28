# Export MC repeat-order hold Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Export MC sets an order to OnHold (and/or lists a warning) when the same customer has another order in the previous 14 days.

**Architecture:** One pure block in `index.html` (`MC REPEAT ORDERS`, placed right before `function buildMcRows`) builds a per-customer history index and judges one order; `buildMcRows` takes an optional 4th argument and applies the verdict; `renderMcCard` / `exportMcTemplate` pass the context and show the list. Test is a node script that extracts the block with `vm`, like `tools/test_ship_hold.mjs`.

**Tech Stack:** plain browser JS inside `index.html`, node 20+ for the test.

**Spec:** `docs/superpowers/specs/2026-11-28-repeat-order-hold-design.md`

## Global Constraints
- Window `MC_REPEAT_DAYS = 14`; escape keyword `MC_REPEAT_OK_WORD = 'ยืนยันซ้ำ'` — one constant each.
- Same customer = `DATA.custKeyByLead`; history = `DATA.historyLeads` + `DATA.historyProducts`; dates = `lead.__date` (YYYY-MM-DD).
- Look backwards only: earlier `__date`, or same `__date` with earlier `Lead Purchase Date` (tie -> smaller Lead ID).
- Shared Product Code (trim + upper) -> `STATUS_ONHOLD`; none shared -> status unchanged. Keyword in `Internal Notes` -> never held.
- MC template untouched: only status and notes cell values change. No change to counting, database, CRM V3.
- No commit unless the owner asks. Back up `index.html` to `private/backup/index.before-repeat-20261128.html` before editing.

## Review Focus
1. Order with no customer key (marketplace, no phone) -> no verdict, no crash.
2. Earlier order was cancelled (absent from history) -> not counted.
3. History order 15 days before -> ignored; exactly 14 days -> counted.
4. Two orders of one customer in the same export -> only the later one held.
5. Order itself missing from `historyLeads` (e.g. only in the period) -> still judged against history.

---

### Task 1: Repeat-order judge (pure block)

**Files:**
- Modify: `index.html` — new block before `function buildMcRows(` (line ~8511)
- Test: `tools/test_repeat_hold.mjs`

**Interfaces:**
- Produces:
  - `mcRepeatIndex(historyLeads, historyProducts, custKeyByLead) -> Map<key, Array<{id, date, at, ch, skus:Set<string>, items:string}>>`
  - `mcRepeatOf(lead, items, ctx) -> null | {hold:boolean, confirmed:boolean, shared:boolean, prev:Array<{id,date,ch,items}>, text:string}` where `ctx = {index, custKeyByLead}`; `items` = product rows of this order.
  - `text`: hold -> `⚠ ลูกค้าสั่งซ้ำ: <id> <d/m> <ch> (<items>) — ตรวจกับลูกค้าก่อนปล่อย`; confirmed -> `ลูกค้าสั่งซ้ำ (ยืนยันแล้ว): …`; no shared -> `ลูกค้าสั่งซ้ำ (สินค้าอื่น): …` (several prev joined with ` · `).
  - `ch` via existing `channelLabel(lead)` (fallback `''` when absent in test context); `items` via `shortProductName(name) ×qty`.

- [ ] **Step 1: Write `tools/test_repeat_hold.mjs`** — extract text from `/* ==================== MC REPEAT ORDERS` to `function buildMcRows(`, run in vm with stubs `channelLabel = l => l.ch || ''`, `shortProductName = s => s`. Cases (customer key K1 unless stated, target date 2026-11-27):
  - prev 2026-11-26 same SKU `HM-DO-01` -> `hold === true`, `text` starts `⚠ ลูกค้าสั่งซ้ำ: PK-1`
  - prev same day, purchase 08:00 vs target 09:00 -> held; reversed (target earlier) -> `null`
  - same time, Lead ID tie -> only larger id held
  - prev different SKU -> `hold === false && shared === false`, text has `(สินค้าอื่น)`
  - prev 2026-11-13 (14 days) -> held; 2026-11-12 (15 days) -> `null`
  - target note `ลูกค้ายืนยันซ้ำ` + same SKU -> `hold === false && confirmed === true`
  - no key for target -> `null`; prev under key K2 -> `null`
  - target not in history list -> still held against prev
  - SKU compare `' hm-do-01 '` vs `HM-DO-01` -> held
  - static checks: `buildMcRows(leads, products, contactAccountByLead, repeatCtx)` signature; `mcRepeatOf(` called inside it.
- [ ] **Step 2: Run** `node tools/test_repeat_hold.mjs` — Expected: FAIL (block missing).
- [ ] **Step 3: Implement the block** (constants + two functions above) in `index.html`.
- [ ] **Step 4: Run** — pure cases pass, the two static checks still FAIL (Task 2).

### Task 2: Wire into Export MC + UI

**Files:**
- Modify: `index.html` — `buildMcRows`, `renderMcCard` (summary + flagged list + preview status cell), `exportMcTemplate`
- Test: `tools/test_repeat_hold.mjs`, existing `tools/test_ship_hold.mjs`

**Interfaces:**
- Consumes: Task 1 functions.
- Produces: `mcRepeatCtx() -> {index, custKeyByLead} | null` (from `DATA`, cached on `DATA.stamp`); `buildMcRows(...)` returns `{rows, skipped, flagged, repeats}` where `repeats = [{leadId, name, verdict}]`; first row gets `repeat: verdict.text` when a verdict exists.

- [ ] **Step 1:** `buildMcRows(leads, products, contactAccountByLead, repeatCtx)`: after `shipHold`, `const rep = repeatCtx ? mcRepeatOf(lead, items, repeatCtx) : null;` status OnHold also when `rep && rep.hold`; `rep.text` goes first in `allNotes`; push to `repeats`.
- [ ] **Step 2:** `renderMcCard` + `exportMcTemplate` pass `mcRepeatCtx()`. Summary line: `ลูกค้าสั่งซ้ำภายใน 14 วัน <b>n</b> ออเดอร์ — จองไว้ (สินค้าเดิม) <b>a</b> • เตือน (สินค้าอื่น/ยืนยันแล้ว) <b>b</b>` (only when n>0). Flagged table rows first: type `สั่งซ้ำ — จอง` / `สั่งซ้ำ — เตือน`, details = `text`. Preview status cell shows `rep` like `shipHold`. Export auto-opens the list when `repeats.length`.
- [ ] **Step 3: Run** `node tools/test_repeat_hold.mjs && node tools/test_ship_hold.mjs` — Expected: `all passed` twice.
- [ ] **Step 4: Smoke in a real build** — node script in scratchpad: load the cached round (`private/round_cache.json`, public part = masked phones, consistent masking keeps keys comparable), run the dashboard build code is heavy; instead run `mcRepeatIndex`/`mcRepeatOf` over the round's Pancake leads for 2026-11-20..27 and print counts only (held / warn per day). Expected: a few per day, in line with ~2/day held.
- [ ] **Step 5:** Report to owner; publishing `index.html` (deploy) needs the owner's OK. No commit unless asked.
