// Hylme warehouse — export the dashboard's own data into NDJSON (phase 1, 2 Dec 2026)
//   TZ=Asia/Bangkok node warehouse/ingest/dash_export.mjs <repoRoot> <outDir>
// 1) decrypts the latest round (private/round_cache.json + private/sync_key.json) the same way the page does
// 2) writes every uploaded row as-is            -> raw_dash_*.ndjson
// 3) runs the page's recomputeDataset() (fake DOM, no filters) and writes its result -> legacy_*.ndjson
//    Business rules are NOT re-written here: channel / payment / province / returning all call the page's own functions.
// 4) manifest.json — only written when the exported orders add up to the page's DATA.allTotals
// Exit codes: 0 ok · 2 totals do not match · 3 id secret missing while a warehouse already exists · 1 other error
import { readFileSync, writeFileSync, existsSync, mkdirSync, openSync, writeSync, closeSync, renameSync } from 'node:fs';
import { createHmac, randomBytes } from 'node:crypto';
import path from 'node:path';
import vm from 'node:vm';

process.on('unhandledRejection', () => {});
process.env.TZ = 'Asia/Bangkok';   // dates are cut by local time; Git Bash on Windows drops TZ, so set it here and check the effect
if (new Date(2026, 0, 1).getTimezoneOffset() !== -420) { console.error('dash_export: could not switch to Asia/Bangkok time'); process.exit(1); }

const ROOT = path.resolve(process.argv[2] || '.');
const OUT = path.resolve(process.argv[3] || path.join(ROOT, 'private', 'warehouse', 'raw', '_tmp'));
const DW = path.join(ROOT, 'private', 'warehouse');

// ---- customer_id = HMAC-SHA256(secret, dashboard customer key) → 16 hex (stable, cannot be turned back into a phone)
function idSecret() {
  const f = path.join(DW, 'id_secret');
  if (existsSync(f)) return readFileSync(f, 'utf8').trim();
  if (existsSync(path.join(DW, 'hylme.duckdb'))) {
    console.error('dash_export: private/warehouse/id_secret is missing but a warehouse already exists — restore the secret from backup (a new one would change every customer_id)');
    process.exit(3);
  }
  mkdirSync(DW, { recursive: true });
  const s = randomBytes(32).toString('hex');
  writeFileSync(f, s, 'utf8');
  return s;
}
const SECRET = idSecret();
const cid = (key) => key ? createHmac('sha256', SECRET).update(String(key)).digest('hex').slice(0, 16) : null;

// ---- NDJSON writer (streams to disk: low RAM machine)
mkdirSync(OUT, { recursive: true });
const counts = {};
function writer(name) {
  const tmp = path.join(OUT, name + '.ndjson.tmp');
  const fd = openSync(tmp, 'w');
  let n = 0, buf = [];
  const flush = () => { if (buf.length) { writeSync(fd, buf.join('')); buf = []; } };
  return {
    put(o) { buf.push(JSON.stringify(o) + '\n'); n++; if (buf.length >= 500) flush(); },
    end() { flush(); closeSync(fd); renameSync(tmp, path.join(OUT, name + '.ndjson')); counts[name] = n; },
  };
}
function writeAll(name, rows) { const w = writer(name); for (const r of rows) w.put(r); w.end(); }

// ---- load the page (vault + main script) and the round
const html = readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const blocks = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
const vault = blocks.find(b => /HYLME VAULT/.test(b));
const main = blocks.find(b => b.includes('function recomputeDataset('));
if (!vault || !main) { console.error('dash_export: index.html — vault or main script not found'); process.exit(1); }

const vctx = vm.createContext({ crypto, TextEncoder, TextDecoder, Blob, Response, CompressionStream, DecompressionStream, atob, btoa, console });
vctx.window = vctx; vctx.self = vctx;
vm.runInContext(vault, vctx);
const saved = JSON.parse(readFileSync(path.join(ROOT, 'private', 'sync_key.json'), 'utf8'));
const key = await crypto.subtle.importKey('raw', Uint8Array.from(Buffer.from(saved.k, 'base64')), { name: 'AES-GCM' }, true, ['encrypt', 'decrypt']);
const cache = JSON.parse(readFileSync(path.join(ROOT, 'private', 'round_cache.json'), 'utf8'));
const ROUND = Number(cache.id);
const real = JSON.parse(await vctx.HylmeVault._build.decryptEnv(cache.full.full_enc, key));

// ---- raw: every uploaded row as stored in the round (before the page touches it)
const RAW_SHEETS = { leadsRows: 'raw_dash_leads', prodRows: 'raw_dash_products', contactsRows: 'raw_dash_contacts', accountsRows: 'raw_dash_accounts', leadsContactsRows: 'raw_dash_leads_contacts' };
{
  const ws = Object.fromEntries(Object.values(RAW_SHEETS).map(n => [n, writer(n)]));
  const files = writer('raw_dash_files');
  const other = writer('raw_dash_file_parts');   // chat / convstat / pagestat / cancelreg parts, kept as JSON text
  real.files.forEach((f, idx) => {
    const sizes = {};
    for (const [k, v] of Object.entries(f)) {
      if (Array.isArray(v)) sizes[k] = v.length;
      if (RAW_SHEETS[k] && Array.isArray(v)) v.forEach(r => ws[RAW_SHEETS[k]].put({ ...r, _file: f.name || '', _file_idx: idx, _round: ROUND }));
      else if (k !== 'name' && k !== 'kind' && k !== 'source') other.put({ _file_idx: idx, _file: f.name || '', kind: f.kind || 'orders', part: k, json: JSON.stringify(v) });
    }
    files.put({ _file_idx: idx, name: f.name || '', kind: f.kind || 'orders', source: f.source || null, sizes: JSON.stringify(sizes), _round: ROUND });
  });
  // rows added from the MC return page (returnAdditions) — negative _file_idx so they never clash with uploaded files
  (real.returnAdditions || []).forEach((f, i) => {
    for (const [k, v] of Object.entries(f)) if (RAW_SHEETS[k] && Array.isArray(v)) v.forEach(r => ws[RAW_SHEETS[k]].put({ ...r, _file: 'returnAdditions:' + (f.name || i), _file_idx: -1 - i, _round: ROUND }));
  });
  Object.values(ws).forEach(w => w.end()); files.end(); other.end();
  writeAll('raw_dash_returns', ((real.returns && real.returns.rows) || []).map(r => ({ ...r, _round: ROUND })));
  writeAll('raw_dash_return_decisions', Object.entries(real.returnDecisions || {}).map(([id, d]) => ({ order_id: id, ...d, _round: ROUND })));
  writeAll('raw_dash_order_edits', Object.entries((real.orderEdits && real.orderEdits.edits) || {}).map(([id, e]) => ({ order_id: id, edit_json: JSON.stringify(e), _round: ROUND })));
  writeAll('raw_dash_customer_links', Object.entries((real.customerLinks && real.customerLinks.links) || {}).map(([p, l]) => ({ phone: p, link_json: JSON.stringify(l), _round: ROUND })));
}

// ---- run the page's calculator (no filters) — same harness as private/campaign/scripts/dash.mjs (owner-verified 1 Dec 2026)
const warnings = [];
const dummy = () => new Proxy(function () {}, {
  get: (t, k) => k === Symbol.toPrimitive ? () => '' : k === 'length' ? 0 : k === 'style' || k === 'classList' || k === 'dataset' ? dummy() : (k === 'value' || k === 'textContent' || k === 'innerHTML') ? '' : (k === 'then' ? undefined : dummy()),
  set: () => true, apply: () => dummy(), construct: () => dummy() });
const store = new Map();
const keep = (lvl) => (...a) => { if (warnings.length < 200) warnings.push(lvl + ': ' + a.map(String).join(' ').slice(0, 300)); };
const ctx = { console: { log() {}, info() {}, table() {}, warn: keep('warn'), error: keep('error') }, crypto, TextEncoder, TextDecoder, Blob, Response, URL, Intl, Math, Date, JSON,
  CompressionStream, DecompressionStream, atob, btoa, setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {}, requestAnimationFrame: () => 0,
  fetch: () => new Promise(() => {}), document: dummy(), navigator: { userAgent: 'node', clipboard: dummy() }, location: { search: '', hash: '', href: 'http://x/', hostname: 'x', protocol: 'http:' },
  localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) }, sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  history: dummy(), addEventListener() {}, removeEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }), getComputedStyle: () => dummy(),
  Chart: dummy(), XLSX: dummy(), alert() {}, confirm: () => false, prompt: () => null, performance: { now: () => 0 } };
ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx;
vm.createContext(ctx);
const tail = `
;globalThis.__run = function(real){
  RETURN_REVIEW_DECISIONS = real.returnDecisions; RETURN_REVIEW_ADDITIONS = real.returnAdditions;
  if(real.orderEdits) ORDER_EDITS = real.orderEdits; if(real.customerLinks) CUSTOMER_LINKS = real.customerLinks; if(real.returns) RETURNS_DATA = real.returns;
  uploadedFiles = real.files;
  try { state.from = null; state.to = null; state.team = 'all'; state.person = null; state.channel = null; state.productFocus = null; } catch(e) {}
  const ok = recomputeDataset({ allowEmpty: true });
  return { ok, DATA, withVat, CUSTOMER_LINKS };
};`;
try { vm.runInContext(main + tail, ctx, { filename: 'index.html' }); } catch (e) { warnings.push('load: ' + e.message); }
if (!ctx.__run) { console.error('dash_export: page script did not finish loading'); process.exit(1); }
const { ok, DATA, withVat, CUSTOMER_LINKS } = ctx.__run(real);
if (!ok || !DATA || !DATA.historyLeads) { console.error('dash_export: recomputeDataset failed'); process.exit(1); }

const keyOf = (id) => DATA.custKeyByLead.get(id) || null;
const r2 = (n) => Math.round(n * 100) / 100;
const num = (v) => { const n = Number(v); return isFinite(n) ? n : null; };
const acctOf = (id) => ((DATA.contactAccountByLead.get(id) || {}).account) || {};
const addrOf = (r, a) => [a['Address Line 1'], a['Address Line 2'], a['Sub District'], a.District, a.Province, a.Zipcode].filter(Boolean).join(' ') || String(r['GoSell Address'] || '');
const provOf = (r, a) => String(a.Province || r['GoSell Province'] || ctx.findProvinceInText([addrOf(r, a), r['GoSell Zipcode']].filter(Boolean).join(' ')) || '').trim() || null;

// ---- legacy_orders (DATA.historyLeads = counted orders after cancel / return / cross-system duplicates)
let sumSales = 0, nOrders = 0;
const lastOrderOf = new Map();   // key -> lead (for PII address / province)
{
  const w = writer('legacy_orders');
  for (const r of DATA.historyLeads) {
    const id = r['Lead ID'], k = keyOf(id), a = acctOf(id);
    const incl = withVat(r['Lead Value']);
    sumSales += incl; nOrders++;
    if (k) { const p = lastOrderOf.get(k); if (!p || String(p.__date) <= String(r.__date)) lastOrderOf.set(k, r); }
    w.put({ order_id: id, dash_seq: nOrders, order_date: r.__date, created_at: r['Create Datetime'] || null, purchase_at: r['Lead Purchase Date'] || null,
      customer_id: cid(k), channel: ctx.channelLabel(r), team: r.__team || null, salesperson: r.__person || null,
      source_system: r.Source || null, payment_method: ctx.paymentMethodOf(r), sales_ex_vat: num(r['Lead Value']) ?? 0, sales_incl_vat: incl,
      is_returning: !!k && DATA.firstDateByKey.get(k) < r.__date, province: provOf(r, a) });
  }
  w.end();
}
// ---- legacy_order_items (DATA.historyProducts)
{
  const w = writer('legacy_order_items'), line = new Map();
  for (const p of DATA.historyProducts) {
    const id = p['Lead ID'], n = (line.get(id) || 0) + 1; line.set(id, n);
    const gross = (p.__grossOut != null && isFinite(p.__grossOut)) ? +p.__grossOut : (+p['Value Before VAT'] || 0) * 1.07;
    w.put({ order_id: id, line_no: n, sku: String(p['Product Code'] ?? '').trim() || null, product_name: p['Product Name'] || null, product_short: p.__short || null, promo: p.__promo || null,
      qty: num(p.Quantity) ?? 0, unit_price: num(p['Unit Price']), discount: num(p.Discount), value_ex_vat: num(p['Value Before VAT']) ?? 0,
      line_incl_vat: withVat(p['Value Before VAT']), line_gross: gross });
  }
  w.end();
}
// ---- legacy_cancelled
writeAll('legacy_cancelled', (DATA.cancelledLeads || []).map(r => ({ order_id: r['Lead ID'], order_date: r.__date, how: r.__cancelHow || null,
  manual: r.__manualDecision != null, team: r.__team || null, salesperson: r.__person || null,
  sales_incl_vat: withVat(r['Lead Value']), customer_id: cid(keyOf(r['Lead ID'])) })));
// ---- legacy_customers + legacy_customer_pii (the only file with name / phone / address)
{
  const w = writer('legacy_customers'), pii = writer('legacy_customer_pii');
  DATA.custInfoByKey.forEach((info, k) => {
    const id = cid(k), last = lastOrderOf.get(k), a = last ? acctOf(last['Lead ID']) : {};
    w.put({ customer_id: id, key_type: String(k).slice(0, 1), first_order_date: DATA.firstDateByKey.get(k) || null });
    pii.put({ customer_id: id, name: info.name || null, phone: info.phone || null, address: last ? (addrOf(last, a) || null) : null, province: last ? provOf(last, a) : null });
  });
  w.end(); pii.end();
}
// ---- legacy_returns (หน้าตีคืน MC) — phone → dashboard customer key with the page's own normaliser + linked phones
{
  const w = writer('legacy_returns');
  ((real.returns && real.returns.rows) || []).forEach((r, i) => {
    const ph = ctx.custLinkMain(CUSTOMER_LINKS, ctx.normPhoneDigits(r.phone || ''));
    const k = ph && DATA.custInfoByKey.has('P:' + ph) ? 'P:' + ph : null;
    w.put({ return_row: i + 1, mc_no: r.mc == null ? null : String(r.mc), return_date: r.date || null, order_date: r.orderDate || null, customer_id: cid(k),
      status: r.status || null, reason: r.reason || null, amount: num(r.amount), page: r.page || null, product: r.product || null, qty: num(r.qty), reship: r.reship ?? null });
  });
  w.end();
}
// ---- legacy_monthly (what the dashboard shows per month) — used to reconcile
writeAll('legacy_monthly', (DATA.months || []).map(m => ({ month: m.key, orders: m.orders, sales: m.sales })));

// ---- legacy_crm_ids (3 Dec 2026): CRM call/message phones -> customer_id with the same rules as orders/returns.
// Reads the CRM pull of this run (warehouse/ingest/crm_pull.py, written before this script). No file = empty table.
{
  const w = writer('legacy_crm_ids'), seen = new Set();
  const src = path.join(DW, 'raw', 'crm', 'raw_crm_activity.ndjson');
  if (existsSync(src)) {
    for (const line of readFileSync(src, 'utf8').split('\n')) {
      if (!line) continue;
      const phone = String(JSON.parse(line).phone || '');
      if (!phone || seen.has(phone)) continue;
      seen.add(phone);
      const ph = ctx.custLinkMain(CUSTOMER_LINKS, ctx.normPhoneDigits(phone));
      const known = !!ph && DATA.custInfoByKey.has('P:' + ph);
      w.put({ phone, customer_id: ph ? cid('P:' + ph) : null, known_customer: known });
    }
  }
  w.end();
}

// ---- raw_dash_ads* (3 Dec 2026): MKT cost tables from the round's public part (same rows the dashboard shows)
{
  const pub = await vctx.HylmeVault._build.gunzipJSON(cache.public.public_gz);
  writeAll('raw_dash_ads', (pub.ads || []).map(r => ({ date: r.date, page: r.page, cost: num(r.cost), inq: r.inq == null ? null : num(r.inq), _round: ROUND })));
  writeAll('raw_dash_product_ads', (pub.productAds || []).map(r => ({ date: r.date, product: r.product, cost: num(r.cost), _round: ROUND })));
  writeAll('raw_dash_product_ads_page', (pub.productAdsPage || []).map(r => ({ date: r.date, page: r.page, product: r.product, cost: num(r.cost), _round: ROUND })));
}

// ---- totals must equal the page's own all-teams totals, otherwise no manifest (run.py stops)
const all = DATA.allTotals || {};
const legacyTotals = { orders: nOrders, sales: r2(sumSales) };
const match = legacyTotals.orders === all.orders && Math.abs(legacyTotals.sales - all.sales) <= 0.01;
if (!match) { console.error('dash_export: totals do not match the dashboard', JSON.stringify({ legacyTotals, all })); process.exit(2); }
writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify({ round: ROUND, exported_at: new Date().toISOString(), rows: counts,
  all_totals: all, legacy_totals: legacyTotals, returning_meta: DATA.returningMeta, warnings }, null, 1), 'utf8');
console.log(JSON.stringify({ round: ROUND, orders: nOrders, sales: legacyTotals.sales, customers: counts.legacy_customers, warnings: warnings.length }));
