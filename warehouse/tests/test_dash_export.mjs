// node warehouse/tests/test_dash_export.mjs — runs the real export twice into private/warehouse/raw/_test (data stays in private/)
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const EXP = path.join(ROOT, 'warehouse', 'ingest', 'dash_export.mjs');
let bad = 0;
const ok = (c, m) => { if (!c) { bad++; console.log('FAIL', m); } else console.log('ok  ', m); };
const nd = (dir, f) => readFileSync(path.join(dir, f + '.ndjson'), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l));
const PHONE = /(^|\D)0[689]\d{8}(\D|$)/;

// 1) real export: totals, ids, no phone outside the PII file
const A = path.join(ROOT, 'private', 'warehouse', 'raw', '_test_a'), B = path.join(ROOT, 'private', 'warehouse', 'raw', '_test_b');
for (const d of [A, B]) { rmSync(d, { recursive: true, force: true }); execFileSync(process.execPath, [EXP, ROOT, d], { stdio: 'pipe' }); }
const m = JSON.parse(readFileSync(path.join(A, 'manifest.json'), 'utf8'));
ok(m.legacy_totals.orders === m.all_totals.orders && Math.abs(m.legacy_totals.sales - m.all_totals.sales) <= 0.01, `totals equal the dashboard (${m.all_totals.orders} orders)`);
const orders = nd(A, 'legacy_orders');
ok(orders.length === m.all_totals.orders, 'one legacy_orders row per counted order');
ok(orders.every(o => o.order_id && /^\d{4}-\d{2}-\d{2}$/.test(o.order_date)), 'every order has an id and a YYYY-MM-DD order date');
ok(new Set(orders.map(o => o.order_id)).size === orders.length, 'order_id is unique');
ok(orders.every(o => o.customer_id === null || /^[0-9a-f]{16}$/.test(o.customer_id)), 'customer_id is 16 hex or null');
const ordersB = new Map(nd(B, 'legacy_orders').map(o => [o.order_id, o.customer_id]));
ok(orders.every(o => ordersB.get(o.order_id) === o.customer_id), 'same customer_id on a second run');
for (const f of ['legacy_orders', 'legacy_order_items', 'legacy_cancelled', 'legacy_customers', 'legacy_returns', 'legacy_monthly']) {
  const hits = nd(A, f).flatMap(o => Object.entries(o).filter(([k, v]) => !k.endsWith('_id') && v != null && PHONE.test(String(v))).map(([k]) => k));
  ok(!hits.length, `${f}: no phone numbers ${hits.length ? '(' + [...new Set(hits)] + ')' : ''}`);
}
const pii = nd(A, 'legacy_customer_pii');
ok(pii.length === m.rows.legacy_customers && pii.some(p => p.phone), 'customer_pii: one row per customer, phones only here');
ok(m.rows.legacy_monthly > 0, 'monthly rows exported');
for (const d of [A, B]) rmSync(d, { recursive: true, force: true });

// 2) secret guard: a warehouse exists but id_secret is gone -> exit 3, nothing created
const T = mkdtempSync(path.join(tmpdir(), 'dwguard-'));
mkdirSync(path.join(T, 'private', 'warehouse'), { recursive: true });
writeFileSync(path.join(T, 'private', 'warehouse', 'hylme.duckdb'), '');
const g = spawnSync(process.execPath, [EXP, T, path.join(T, 'out')], { encoding: 'utf8' });
ok(g.status === 3 && !existsSync(path.join(T, 'private', 'warehouse', 'id_secret')), 'missing id_secret with an existing warehouse -> exit 3, no new secret');
rmSync(T, { recursive: true, force: true });

console.log(bad ? `\n${bad} FAILED` : '\nall passed');
process.exit(bad ? 1 : 0);
