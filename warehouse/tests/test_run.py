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
                                                   'export_dash', 'pull_admin', 'load_raw', 'previous_orders', 'dbt_build', 'write_build_info', 'swap',
                                                   'crm_fingerprint', 'pull_crm', 'publish_supabase', 'snapshot_week', 'HISTORY',
                                                   'pull_admin_db', 'mycloud_fingerprint', 'pull_mycloud']}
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
        self.crm_fp = '10:2026-12-03'
        run.crm_fingerprint = lambda: self.crm_fp
        def pull_crm(out):
            self.calls.append('crm'); out.mkdir(parents=True, exist_ok=True); (out / 'manifest.json').write_text('{}'); return {'crm_activity': 10}
        run.pull_crm = pull_crm
        self.mc_fp = 'mc-1'
        run.mycloud_fingerprint = lambda: self.mc_fp
        def pull_mycloud(out):
            self.calls.append('mycloud'); out.mkdir(parents=True, exist_ok=True); (out / 'manifest.json').write_text('{}'); return {}
        run.pull_mycloud = pull_mycloud
        run.publish_supabase = lambda: (self.calls.append('publish'), {'fct_orders': 1})[1]
        run.HISTORY = dw / 'history'
        run.pull_admin_db = lambda out: None
        run.snapshot_week = lambda live: (self.calls.append('snapshot'), None)[1]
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

    def test_new_crm_entry_rebuilds_and_crm_comes_before_export(self):
        self.assertEqual(run.main([]), 0)
        self.assertLess(self.calls.index('crm'), self.calls.index('export'), 'CRM pull runs first: the export maps its phones')
        self.calls.clear()
        self.crm_fp = '11:2026-12-03'          # staff saved one more call, round unchanged
        self.assertEqual(run.main([]), 0)
        self.assertIn('crm', self.calls)
        self.assertEqual(self.last_log()['status'], 'ok')

    def test_new_mycloud_file_rebuilds_and_failure_keeps_previous_pull(self):
        self.assertEqual(run.main([]), 0)
        self.assertIn('mycloud', self.calls)
        self.calls.clear()
        self.assertEqual(run.main([]), 0)
        self.assertEqual(self.calls, [], 'same MyCloud files -> skip')
        self.mc_fp = 'mc-2'                    # a new export / ตีคืน workbook was downloaded
        run.pull_mycloud = lambda out: (_ for _ in ()).throw(RuntimeError('bad xlsx'))
        self.assertEqual(run.main([]), 0)
        log = self.last_log()
        self.assertEqual(log['status'], 'ok')
        self.assertTrue(any('MyCloud' in w for w in log['warnings']))

    def test_crm_unreadable_uses_previous_pull(self):
        self.assertEqual(run.main([]), 0)
        run.crm_fingerprint = lambda: (_ for _ in ()).throw(RuntimeError('database is locked'))
        self.assertEqual(run.main(['--force']), 0)
        log = self.last_log()
        self.assertEqual(log['status'], 'ok')
        self.assertTrue(any('CRM' in w for w in log['warnings']))

    def test_publish_failure_keeps_build_ok(self):
        def boom():
            raise RuntimeError('connection refused')
        run.publish_supabase = boom
        self.assertEqual(run.main(['--force']), 0)
        log = self.last_log()
        self.assertEqual(log['status'], 'ok')
        self.assertEqual(run.LIVE.read_text(), 'NEW')
        self.assertTrue(any('Supabase' in w for w in log['warnings']))

    def test_failed_publish_is_retried_when_nothing_changed(self):
        def boom():
            raise RuntimeError('canceling statement due to statement timeout')
        good = run.publish_supabase
        run.publish_supabase = boom
        run.main([])                                   # build ok, upload fails
        run.publish_supabase = good
        self.calls.clear()
        self.assertEqual(run.main([]), 0)              # nothing new: no rebuild, but the upload is retried
        log = self.last_log()
        self.assertEqual(log['status'], 'skip')
        self.assertEqual(log['published'], 1)
        self.assertNotIn('export', self.calls)
        self.assertEqual(self.calls.count('publish'), 1)
        self.calls.clear()
        run.main([])                                   # upload went through: plain skip, no more retries
        self.assertNotIn('publish', self.calls)

    def test_dbt_failure_does_not_publish(self):
        self.dbt_rc = 1
        run.main(['--force'])
        self.assertNotIn('publish', self.calls)

    def test_snapshot_week_once_per_week(self):
        import datetime as dt
        import duckdb
        db = pathlib.Path(self.tmp.name) / 'live.duckdb'
        con = duckdb.connect(str(db))
        con.execute("create table fct_orders as select 'PK-1' order_id, date '2026-12-01' order_date, 100.0 sales_incl_vat, 'FB' channel, 'admin' team, 'c1' customer_id")
        con.execute("create table fct_cancellations as select 'PK-2' order_id, date '2026-12-02' order_date, 50.0 sales_incl_vat, 'admin' team, 'c2' customer_id")
        con.close()
        snap = self.saved['snapshot_week']
        f = snap(db, dt.date(2026, 12, 3))
        self.assertEqual(f.name, 'orders_2026-W49.parquet')
        self.assertIsNone(snap(db, dt.date(2026, 12, 6)), 'same ISO week -> no second file')
        self.assertIsNotNone(snap(db, dt.date(2026, 12, 7)), 'next Monday -> new file')
        rows = duckdb.sql(f"select state, count(*) from read_parquet('{str(f).replace(chr(92), '/')}') group by 1 order by 1").fetchall()
        self.assertEqual(rows, [('cancelled', 1), ('counted', 1)])

    def test_export_failure(self):
        run.LIVE.write_text('OLD')
        run.export_dash = lambda out: (_ for _ in ()).throw(RuntimeError('dash_export exit 2: totals do not match'))
        self.assertEqual(run.main(['--force']), 1)
        self.assertEqual(run.LIVE.read_text(), 'OLD')
        self.assertIn('totals', self.last_log()['error'])


if __name__ == '__main__':
    unittest.main()
