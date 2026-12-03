// node warehouse/tests/test_hook.mjs — the sync hook never throws, never waits, warns once a day without the venv
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { startWarehouse } from '../hook.mjs';

let bad = 0;
const ok = (c, m) => { if (!c) { bad++; console.log('FAIL', m); } else console.log('ok  ', m); };
const T = mkdtempSync(path.join(tmpdir(), 'dwhook-'));
const warns = []; const w0 = console.warn; console.warn = (...a) => warns.push(a.join(' '));

let r = startWarehouse(T, { today: '2026-12-02' });
ok(!r.started && r.reason === 'no-venv' && warns.length === 1, 'no venv: skipped with one warning');
startWarehouse(T, { today: '2026-12-02' });
ok(warns.length === 1, 'same day: no second warning');
startWarehouse(T, { today: '2026-12-03' });
ok(warns.length === 2, 'next day: warns again');

const py = path.join(T, 'warehouse', '.venv', process.platform === 'win32' ? 'Scripts' : 'bin');
mkdirSync(py, { recursive: true }); writeFileSync(path.join(py, process.platform === 'win32' ? 'python.exe' : 'python'), '');
const calls = [];
r = startWarehouse(T, { spawnFn: (cmd, args, opt) => { calls.push({ cmd, args, opt }); return { unref() {}, on() {}, kill() {} }; } });
ok(r.started && calls.length === 1 && calls[0].args[0].endsWith('run.py') && calls[0].opt.detached, 'venv present: run.py started detached');
r = startWarehouse(T, { spawnFn: () => { throw new Error('spawn EACCES'); } });
ok(!r.started && /EACCES/.test(r.reason), 'spawn error: no throw');

console.warn = w0; rmSync(T, { recursive: true, force: true });
console.log(bad ? `\n${bad} FAILED` : '\nall passed');
process.exit(bad ? 1 : 0);
