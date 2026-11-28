// node tools/test_order_chats.mjs — order ↔ chat pairs sent to the admin site (owner 28 Nov 2026); no network
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { loadConfig, pushPairs, readPairs } from './order_chats.mjs';
let bad = 0;
const ok = (c, m) => { if (!c) { bad++; console.log('FAIL', m); } else console.log('ok  ', m); };

const cfg = { url: 'https://x.supabase.co/', anonKey: 'anon', code: 'c0de' };
const pairs = Array.from({ length: 1201 }, (_, i) => ({ order_id: String(i), conversation_id: 'p_' + i, page_id: 'p', day: '2026-11-26' }));
const calls = [];
const fakeFetch = async (url, init) => { calls.push({ url, init }); return { ok: true, status: 200, text: async () => '500' }; };
const n = await pushPairs(cfg, pairs, fakeFetch);
ok(n === 1201, 'returns the number of pairs sent');
ok(calls.length === 3, 'sends 1,201 pairs in 3 calls');
const sizes = calls.map((c) => JSON.parse(c.init.body).p_rows.length);
ok(JSON.stringify(sizes) === '[500,500,201]', 'batches of 500');
ok(calls[0].url === 'https://x.supabase.co/rest/v1/rpc/save_order_chats', 'calls the save_order_chats RPC');
const h = calls[0].init.headers;
ok(calls[0].init.method === 'POST' && h.apikey === 'anon' && h.Authorization === 'Bearer anon' && h['Content-Type'] === 'application/json', 'headers');
ok(JSON.parse(calls[0].init.body).p_code === 'c0de', 'sends the upload code');
ok(calls[0].init.signal instanceof AbortSignal, 'each call has a timeout, so a hanging site cannot hold up the dashboard save');

let threw = '';
try { await pushPairs(cfg, pairs.slice(0, 1), async () => ({ ok: false, status: 401, text: async () => 'รหัสอัปโหลดไม่ถูกต้อง' })); } catch (e) { threw = e.message; }
ok(threw.includes('401') && threw.includes('รหัสอัปโหลดไม่ถูกต้อง'), 'a failed call throws with status and text');
ok((await pushPairs(cfg, [], fakeFetch)) === 0, 'nothing to send = no call');

const dir = await mkdtemp(path.join(os.tmpdir(), 'oc-'));
try {
  ok((await readPairs(path.join(dir, 'none.json'))).length === 0, 'missing pairs file = []');
  await writeFile(path.join(dir, 'p.json'), JSON.stringify(pairs.slice(0, 2)), 'utf8');
  ok((await readPairs(path.join(dir, 'p.json'))).length === 2, 'reads the pairs file');
  ok((await loadConfig(path.join(dir, 'none.json'))) === null, 'missing config = null');
  await writeFile(path.join(dir, 'bad.json'), '{"url":"x"}', 'utf8');
  ok((await loadConfig(path.join(dir, 'bad.json'))) === null, 'config without anonKey/code = null');
  await writeFile(path.join(dir, 'c.json'), JSON.stringify(cfg), 'utf8');
  ok((await loadConfig(path.join(dir, 'c.json')))?.code === 'c0de', 'reads the config');
} finally { await rm(dir, { recursive: true, force: true }); }

console.log(bad ? `${bad} FAILED` : 'all ok');
process.exit(bad ? 1 : 0);
