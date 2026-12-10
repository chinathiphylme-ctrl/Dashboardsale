"""warehouse/.venv/Scripts/python warehouse/tests/test_publish.py — publish_supabase.py without a network (fake Postgres)."""
import json
import pathlib
import sys
import tempfile
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
import duckdb  # noqa: E402
import publish_supabase as ps  # noqa: E402


class FakeCopy:
    def __init__(self, log): self.log = log
    def __enter__(self): return self
    def __exit__(self, *a): return False
    def write_row(self, row): self.log['rows'] += 1


class FakeCur:
    def __init__(self, log): self.log = log
    def __enter__(self): return self
    def __exit__(self, *a): return False
    def execute(self, sql, params=None): self.log['sql'].append(sql)
    def copy(self, sql): self.log['sql'].append(sql); return FakeCopy(self.log)


class FakePg:
    def __init__(self, log): self.log = log
    def __enter__(self): return self
    def __exit__(self, *a): return False
    def cursor(self): return FakeCur(self.log)
    def commit(self): self.log['commits'] += 1
    def rollback(self): self.log['rollbacks'] = self.log.get('rollbacks', 0) + 1


class SlowCopy(FakeCopy):
    """COPY into one table fails like Supabase's statement timeout."""
    def __init__(self, log, bad): super().__init__(log); self.bad = bad
    def write_row(self, row):
        if self.bad: raise RuntimeError('canceling statement due to statement timeout')
        super().write_row(row)


class SlowCur(FakeCur):
    def copy(self, sql): self.log['sql'].append(sql); return SlowCopy(self.log, 'fct_product_ads_daily__new' in sql)


class SlowPg(FakePg):
    def cursor(self): return SlowCur(self.log)


def make_db(path, extra_sql=''):
    con = duckdb.connect(str(path))
    for t, cols in ps.PUBLISH.items():
        names = cols or ['id', 'day', 'tags']
        defs = ', '.join(f'"{c}" ' + ('varchar[]' if c == 'tags' else 'date' if c == 'day' else 'integer' if c == 'round' else 'varchar') for c in names)
        con.execute(f'create table "{t}" ({defs})')
        con.execute(f'insert into "{t}" values ({", ".join("[\'a\', \'b\']" if c == "tags" else "date \'2026-12-01\'" if c == "day" else "1" if c == "round" else "\'x\'" for c in names)})')
    if extra_sql:
        con.execute(extra_sql)
    con.close()


class T(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.db = pathlib.Path(self.tmp.name) / 'hylme.duckdb'
        self.cfg = pathlib.Path(self.tmp.name) / 'supabase_dw.json'
        self.cfg.write_text(json.dumps({'host': 'h', 'user': 'u', 'password': 'p', 'publish': True}))
        self.log = {'sql': [], 'rows': 0, 'commits': 0}

    def tearDown(self):
        self.tmp.cleanup()

    def test_no_config_does_nothing(self):
        make_db(self.db)
        self.assertIsNone(ps.publish(self.db, pathlib.Path(self.tmp.name) / 'missing.json', connect=lambda: FakePg(self.log)))
        self.assertEqual(self.log['sql'], [])

    def test_publish_off_unless_flag(self):
        make_db(self.db)
        self.cfg.write_text(json.dumps({'host': 'h', 'user': 'u', 'password': 'p'}))
        self.assertIsNone(ps.publish(self.db, self.cfg, connect=lambda: FakePg(self.log)))
        self.assertEqual(self.log['sql'], [], 'config for the follow-up pull alone must not upload anything')

    def test_every_table_loaded_then_swapped(self):
        make_db(self.db)
        done = ps.publish(self.db, self.cfg, connect=lambda: FakePg(self.log))
        self.assertEqual(set(done), set(ps.PUBLISH))
        self.assertEqual(self.log['rows'], len(ps.PUBLISH))
        sql = '\n'.join(self.log['sql'])
        self.assertIn('alter table warehouse."fct_orders__new" rename to "fct_orders"', sql)
        self.assertIn('grant select on warehouse."fct_orders" to looker_ro', sql)
        self.assertNotIn('customer_pii', sql)

    def test_session_allows_slow_uploads(self):
        make_db(self.db)
        ps.publish(self.db, self.cfg, connect=lambda: FakePg(self.log))
        self.assertEqual(self.log['sql'][0], "set statement_timeout = '10min'")

    def test_one_slow_table_does_not_stop_the_rest(self):
        make_db(self.db)
        with self.assertRaises(RuntimeError) as e:
            ps.publish(self.db, self.cfg, connect=lambda: SlowPg(self.log))
        self.assertIn('fct_product_ads_daily', str(e.exception))
        self.assertIn(f'{len(ps.PUBLISH) - 1}/{len(ps.PUBLISH)}', str(e.exception))
        sql = ' | '.join(self.log['sql'])
        self.assertIn('rename to "rpt_daily_kpis"', sql)          # tables after the slow one still go up
        self.assertIn('rename to "build_info"', sql)
        self.assertNotIn('rename to "fct_product_ads_daily"', sql)  # the old copy stays
        self.assertEqual(self.log.get('rollbacks'), 1)
        self.assertIn('_published', sql)

    def test_phone_in_text_blocks_everything(self):
        make_db(self.db, "update fct_crm_calls set id = 'โทร 0812345678 ด่วน'")
        with self.assertRaises(RuntimeError):
            ps.publish(self.db, self.cfg, connect=lambda: FakePg(self.log))
        self.assertEqual(self.log['sql'], [], 'nothing sent to Postgres')

    def test_personal_column_name_refused(self):
        make_db(self.db, 'alter table fct_orders add column customer_phone varchar')
        with self.assertRaises(ValueError):
            ps.publish(self.db, self.cfg, connect=lambda: FakePg(self.log))

    def test_real_warehouse_plan_is_clean(self):
        if not ps.LIVE.exists():
            self.skipTest('no local warehouse')
        con = duckdb.connect(str(ps.LIVE), read_only=True)
        try:
            p = ps.plan(con)
            self.assertEqual(ps.phone_hits(con, p), [])
            cols = {n for _, spec in p for n, *_ in spec}
            self.assertFalse({'name', 'phone', 'address', 'note'} & cols)
        finally:
            con.close()


if __name__ == '__main__':
    unittest.main()
