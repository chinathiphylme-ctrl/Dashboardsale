# Dashboard sales page — tidy layout (short design)

Date: 9 Dec 2026 · Owner request: "จัดระเบียบ dashboard ให้มันเรียบร้อยหน่อย" · Picked approach 1.

## Why
Cards were added one at a time over months. The "Main Analysis" section is long, mixes daily-use and rarely-used cards,
and new cards (sales target, stock) landed wherever there was space. The owner wants the page tidy without changing how it is used.

## Goals / non-goals
- Goal: what is looked at every day sits at the top; rarely-used cards are folded; the page is grouped by topic with a jump bar.
- Non-goals: no number or calculation changes, no card removed, no new tabs, other pages (ลูกค้า / เปรียบเทียบ / ตีคืน) untouched,
  the "หลังบ้าน" panel untouched.
- Anti-goal: a card that stops drawing (chart blank inside a folded box, a render function that can't find its element).

## Approaches considered
1. **Regroup + fold rarely-used cards** — picked by the owner.
2. More tabs (e.g. a marketing tab) — shortest page, but more clicking and people must learn where things went.
3. Visual polish only — lowest risk, page stays long and mixed.

## Layout (sales page)
Jump bar under the date/filter bar: ภาพรวม · ยอดขาย & สินค้า · ช่องทาง & ทีม · ลูกค้า · รายละเอียด (click = scroll to section).

- **01 ภาพรวมวันนี้** — filter status line (`#teamBar`, moved up from the customer section) · KPI row · sales target and stock side by side
  on wide screens (stacked under ~1100px) · returning-customer KPI row.
- **02 ยอดขาย & สินค้า** — sales trend (full width) · products sold | best promotions (2 columns) · 12-month card.
- **03 ช่องทาง & ทีม** — KPIs by channel + MKT cost · conversion card · KPIs by order taker.
- **04 ลูกค้า** — returning customers · Top Spender. *My call:* stacked, not side by side as in the sketch — both have wide tables.
- **05 รายละเอียด** — folded by default, click the title to open: latest orders · payment method · set count.
  Cancelled orders / POS export / Meta Ads import already live folded in the "หลังบ้าน" panel and stay there.
- The old empty section "04 Detailed Data & Export" (its card is moved to หลังบ้าน at runtime) is removed.

## Decided details
- Section titles in Thai (as in the approved sketch).
- Moving cards keeps every element id; only markup order/wrappers change.
- Folded cards remember open/closed per device (localStorage).
- A folded card's chart is drawn (or redrawn) when it is opened, so it never shows blank.

## Left to the builder
- Exact CSS for the jump bar and the 2-column pair, matching the existing card style (light + dark theme, mobile).
- Verify: all `tools/test_*.mjs` pass; CRM runtime (`HYLME_CRM_V3/tools/dash_runtime.cjs`) output unchanged; push only with the owner's OK.
