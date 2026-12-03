// Start a warehouse build in the background after the hourly Pancake sync (phase 1).
// NOT wired in yet — to switch on (owner OK needed), add at the end of tools/pancake_sync.mjs, after the round is saved:
//     import { startWarehouse } from '../warehouse/hook.mjs';
//     startWarehouse(ROOT);
// Never throws and never waits: the sync finishes at the same speed. The build itself skips when nothing changed.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const TIMEOUT_MS = 10 * 60 * 1000;

export function startWarehouse(root, { spawnFn = spawn, today = new Date().toISOString().slice(0, 10) } = {}) {
  try {
    const py = path.join(root, 'warehouse', '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
    const logs = path.join(root, 'private', 'warehouse', 'logs');
    mkdirSync(logs, { recursive: true });
    if (!existsSync(py)) {
      const flag = path.join(logs, 'hook_missing_venv.txt');
      let last = ''; try { last = readFileSync(flag, 'utf8').trim(); } catch {}
      if (last !== today) { writeFileSync(flag, today); console.warn('⚠ warehouse: Python packages not installed — see warehouse/README.md (skipped)'); }
      return { started: false, reason: 'no-venv' };
    }
    const out = openSync(path.join(logs, 'hook_last.txt'), 'w');
    const child = spawnFn(py, [path.join(root, 'warehouse', 'run.py')], { cwd: root, detached: true, stdio: ['ignore', out, out], windowsHide: true });
    const timer = setTimeout(() => { try { child.kill(); } catch {} }, TIMEOUT_MS);
    timer.unref?.();
    child.on?.('exit', () => clearTimeout(timer));
    child.unref?.();
    return { started: true };
  } catch (e) {
    console.warn('⚠ warehouse: could not start —', e.message);
    return { started: false, reason: e.message };
  }
}
