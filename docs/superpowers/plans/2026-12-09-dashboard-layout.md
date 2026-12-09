# Dashboard Sales Page Layout Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Regroup the sales page into 5 Thai-titled sections with a jump bar, pair sales target + stock, and fold latest orders / payment / set count.

**Architecture:** Markup-only reorder of `index.html` lines ~3806–3995 done by a one-off Python script that cuts each card block by unique anchors and reassembles them (every element id kept). A separate small `<script>` after the sales markup handles jump-bar clicks and remembers fold state — outside the dashboard script, so the CRM runtime (which runs only the script containing `recomputeDataset`) never sees it.

**Tech Stack:** HTML/CSS/vanilla JS in `index.html`; Node test scripts.

**Spec:** `docs/superpowers/specs/2026-12-09-dashboard-layout-design.md`

## Global Constraints
- No calculation or text-of-number changes; no element id removed or renamed.
- Never run `node tools/build.mjs`; edit `index.html` directly.
- `location.hash` drives page routing (`pageFromHash`) — jump bar must use `scrollIntoView`, never `href="#..."`.
- Folded-card charts are percentage-width HTML bars (checked: `renderPaymentChart`, `renderPaymentProducts`, `renderSetChart`, `renderOrders`) — drawing inside a closed `<details>` is fine, no redraw-on-open needed.
- `#cancelCard` and `#posCard` are moved into the หลังบ้าน panel at runtime by id — keep their markup (place at the end of the sales page).

## Review Focus
- Seg buttons / inputs inside a fold card must not sit inside `<summary>` (clicks would toggle) — summary holds only the title.
- Stock card missing (no ledger) → target card takes the full row, no empty half (`.ov-pair > div:empty { display:none }`).
- Narrow screens (< 1100px) → target and stock stack; target's 3 items wrap instead of squeezing.
- Dark theme: jump bar and fold summary use theme variables only.
- localStorage blocked (private mode) → folds still work, just not remembered (try/catch).

---

### Task 1: Reorder markup + CSS + jump/fold script

**Files:**
- Modify: `index.html` (sales page markup ~3806–3995, CSS after `.st-tick.st-hit`, new `<script>` right after the sales page's closing `</div>`)
- Create: `tools/test_layout.mjs`

- [ ] **Step 1: Write the failing test `tools/test_layout.mjs`** asserting on the sales page markup slice (from `id="productFocusBar"` to `id="customerPage"`):
  - section titles in order: `ภาพรวมวันนี้`, `ยอดขาย &amp; สินค้า`, `ช่องทาง &amp; ทีม`, `ลูกค้า`, `รายละเอียด`; no `Executive Overview` / `Detailed Data`.
  - `id="jumpBar"` before the first section; 5 buttons with `data-jump` = `sec-overview|sec-sales|sec-channel|sec-customer|sec-detail` and matching section ids exist.
  - order of ids: `teamBar` < `kpiRow` < `salesTargetRow` < `stockRow` < `kpiRowReturn` < `trendChart` < `productChart` < `promoChart` < `y12Card` < `channelPie` < `convPersonCard` < `repHeatmap` < `returnCard` < `topSpenderCard` < `orderBody` < `paymentChart` < `setChart`.
  - `salesTargetRow` and `stockRow` inside one `class="ov-pair"` div.
  - 3 `<details class="card fold-card" data-fold="orders|payment|sets">`, each `<summary class="fold-sum">` contains an `<h3>` and no `<button`/`<input`/`class="seg"`.
  - every id present in the original sales markup is still present exactly once in the whole file (compare against `git show HEAD:index.html`).
  - no `href="#sec-` anywhere.
- [ ] **Step 2: Run** `node tools/test_layout.mjs` → FAIL (titles missing).
- [ ] **Step 3: Implement** with a scratch Python script: cut blocks by anchors (section heads, `<div class="grid2">` pairs, each card's opening line through its closing `</div>`), split the trend|product and promo|orders `grid2` pairs, build new order per spec; fold cards: opening `<div class="card"...>` → `<details class="card fold-card" data-fold="KEY">` + `<summary class="fold-sum"><h3>TITLE</h3><span class="fold-hint">กดเพื่อเปิด / ปิด</span></summary>`, drop that `<h3>` from the card-head, closing `</div>` → `</details>`. Section heads keep the `premium-section-head` markup with ids `sec-*` and Thai `ps-sub` lines. CSS: `.jump-bar` chips, `.ov-pair{display:flex;gap:16px;flex-wrap:wrap;margin-bottom:16px}` `.ov-pair>div{flex:1 1 440px;min-width:0}` `.ov-pair>div:empty{display:none}` `.ov-pair .st-card{margin-bottom:0;height:100%;box-sizing:border-box}` `.st-grid{grid-template-columns:repeat(auto-fit,minmax(150px,1fr))}`, `.fold-card>summary` styles (no default marker, ▸/▾ indicator). Script: jump buttons → `document.getElementById(id).scrollIntoView({behavior:'smooth',block:'start'})`; folds restore/save `localStorage['hylme.fold.'+key]` in try/catch.
- [ ] **Step 4: Run** `node tools/test_layout.mjs` and every `tools/test_*.mjs` → all pass.
- [ ] **Step 5: Verify CRM runtime** — run `HYLME_CRM_V3/tools/dash_runtime.cjs` on old (HEAD) and new page against `data/dash_feed/real.json.gz`; outputs equal except `meta`.
- [ ] **Step 6: Commit and push** (owner approved push 9 Dec): `git add index.html tools/test_layout.mjs docs/superpowers/...` → commit → push → wait for Pages build of that commit → live page contains `id="jumpBar"`.
