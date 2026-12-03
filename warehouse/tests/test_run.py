"""warehouse/.venv/Scripts/python warehouse/tests/test_run.py — run.py control flow with every step faked (no data, no network)."""
import json
import os
import pathlib
import sys
import tempfile
import time
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
import run  # noqa: E402


class T(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        dw = pathlib.Path(self.tmp.name)
        self.saved = {k: getattr(run, k) for k in ['DW', 'RAW', 'LIVE', 'NEXT', 'STATE', 'LOCK', 'LOGS', 'current_round', 'admin_fingerprint',
                                                   'export_dash', 'pull_admin', 'load_raw', 'previous_orders', 'dbt_build', 'write_build_info', 'swap']}
        run.DW, run.RAW, run.LIVE, run.NEXT = dw, dw / 'raw', dw / 'hylme.duckdb', dw / 'next' / 'hylme.duckdb'
        run.STATE, run.LOCK, run.LOGS = dw / 'state.json', dw / 'run.lock', dw / 'logs'
        self.calls = []
        run.current_round = lambda: 475
        run.admin_fingerprint = lambda: {'uploads': 90}
        def export(out):
            self.calls.append('export'); out.mkdir(parents=True, exist_ok=True); return {'round': 475, 'warnings': []}
        def pull(out):
            self.calls.append('pull'); out.mkdir(parents=True, exist_ok=True); (out / 'manifest.json').write_text('{}'); return {'uploads': 90}
        def load(db, dirs):
            self.calls.append('load'); db.parent.mkdir(parents=True, exist_ok=True); db.write_text('NEW'); return {}
        run.export_dash, run.pull_admin, run.load_raw = export, pull, load
        run.previous_orders = lambda: 0
        self.dbt_rc = 0
        run.dbt_build = lambda db, prev: (self.calls.append('dbt'), (self.dbt_rc, 'PASS=1'))[1]
        run.write_build_info = lambda db, info: {**info, 'orders': 1, 'sales_incl_vat': 1.0}
        run.swap = self.saved['swap']

    def tearDown(self):
        for k, v in self.saved.items():
            setattr(run, k, v)
        self.tmp.cleanup()

    def last_log(self):
        f = next(run.LOGS.glob('run-*.log'))
        return json.loads(f.read_text(encoding='utf-8').splitlines()[-1])

    def test_build_then_skip_when_unchanged(self):
        self.assertEqual(run.main([]), 0)
        self.assertEqual(run.LIVE.read_text(), 'NEW')
        self.assertEqual(self.last_log()['status'], 'ok')
        self.calls.clear()
        self.assertEqual(run.main([]), 0)
        self.assertEqual(self.calls, [])
        self.assertEqual(self.last_log()['status'], 'skip')
        self.assertEqual(run.main(['--force']), 0)
        self.assertIn('export', self.calls)

    def test_dbt_failure_keeps_live(self):
        run.LIVE.write_text('OLD')
        self.dbt_rc = 1
        self.assertEqual(run.main(['--force']), 1)
        self.assertEqual(run.LIVE.read_text(), 'OLD')
        self.assertEqual(self.last_log()['step'], 'dbt')
        self.assertFalse(run.LOCK.exists(), 'lock released after a failure')

    def test_swap_locked_keeps_old(self):
        run.LIVE.write_text('OLD')
        run.swap = lambda a, b: False
        self.assertEqual(run.main(['--force']), 1)
        self.assertEqual(run.LIVE.read_text(), 'OLD')
        self.assertEqual(self.last_log()['step'], 'swap')
        self.assertFalse(run.STATE.exists(), 'state not advanced, so the next run tries again')

    def test_lock(self):
        run.DW.mkdir(parents=True, exist_ok=True)
        run.LOCK.write_text('123')
        self.assertEqual(run.main(['--force']), 0)
        self.assertEqual(self.calls, [])
        self.assertEqual(self.last_log()['status'], 'busy')
        old = time.time() - run.LOCK_STALE_S - 5
        os.utime(run.LOCK, (old, old))
        self.assertEqual(run.main(['--force']), 0)
        self.assertIn('dbt', self.calls, 'a stale lock (crashed run) is taken over')

    def test_admin_down_uses_previous_pull(self):
        self.assertEqual(run.main([]), 0)
        def down():
            raise RuntimeError('timeout')
        run.admin_fingerprint = down
        run.pull_admin = lambda out: (_ for _ in ()).throw(RuntimeError('timeout'))
        run.current_round = lambda: 476
        self.assertEqual(run.main([]), 0)
        log = self.last_log()
        self.assertEqual(log['status'], 'ok')
        self.assertTrue(any('admin' in w for w in log['warnings']))

    def test_export_failure(self):
        run.LIVE.write_text('OLD')
        run.export_dash = lambda out: (_ for _ in ()).throw(RuntimeError('dash_export exit 2: totals do not match'))
        self.assertEqual(run.main(['--force']), 1)
        self.assertEqual(run.LIVE.read_text(), 'OLD')
        self.assertIn('totals', self.last_log()['error'])


if __name__ == '__main__':
    unittest.main()
