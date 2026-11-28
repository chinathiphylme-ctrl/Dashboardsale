// Order ↔ chat pairs for the admin site (hylme-admin, owner 28 Nov 2026).
// pancake_export.py --chats writes [{ order_id, conversation_id, page_id, day }] from the same Pancake round the
// dashboard uses — no extra Pancake calls, no amount, items, names, phones or addresses. pancake_sync.mjs sends them to
// the admin site's Supabase RPC save_order_chats. Settings: private/hylme_admin.json { "url", "anonKey", "code" }.
// A failure here never stops the dashboard sync; the caller only logs it.
import { readFile } from 'node:fs/promises';

const BATCH = 500;
const TIMEOUT_MS = 20000;   // per call: a hanging site must not hold up the dashboard save that comes after

export async function readPairs(file) {
  try {
    const rows = JSON.parse(await readFile(file, 'utf8'));
    return Array.isArray(rows) ? rows : [];
  } catch { return []; }
}

export async function loadConfig(file) {
  try {
    const c = JSON.parse(await readFile(file, 'utf8'));
    if (!c || typeof c.url !== 'string' || !c.url || typeof c.anonKey !== 'string' || !c.anonKey || typeof c.code !== 'string' || !c.code) return null;
    return { url: c.url.replace(/\/+$/, ''), anonKey: c.anonKey, code: c.code };
  } catch { return null; }
}

export async function pushPairs(cfg, pairs, fetchImpl = fetch) {
  const url = cfg.url.replace(/\/+$/, '') + '/rest/v1/rpc/save_order_chats';
  for (let i = 0; i < pairs.length; i += BATCH) {
    const res = await fetchImpl(url, {
      method: 'POST',
      headers: { apikey: cfg.anonKey, Authorization: `Bearer ${cfg.anonKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_code: cfg.code, p_rows: pairs.slice(i, i + BATCH) }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
  }
  return pairs.length;
}
