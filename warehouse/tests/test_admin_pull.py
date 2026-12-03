"""warehouse/.venv/Scripts/python warehouse/tests/test_admin_pull.py — fake HTTP, no network."""
import json
import pathlib
import sys
import tempfile
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / 'ingest'))
import admin_pull as ap  # noqa: E402

CFG = {'url': 'https://x.supabase.co', 'anonKey': 'anon'}


class Resp:
    def __init__(self, status, data, headers=None):
        self.status_code, self._d, self.headers = status, data, headers or {}

    def json(self):
        return self._d


class Fake:
    def __init__(self, sizes, fail_on=None):
        self.sizes, self.fail_on, self.calls = sizes, fail_on, []

    def get(self, url, params=None, headers=None, timeout=None):
        t = url.rsplit('/', 1)[-1]
        self.calls.append((t, dict(params or {}), dict(headers or {})))
        if t == self.fail_on:
            return Resp(500, {})
        n = self.sizes.get(t, 0)
        if 'Prefer' in (headers or {}):
            return Resp(206, [{}], {'content-range': f'0-0/{n}'})
        if params.get('limit') == '1':
            return Resp(200, [{k: '2026-12-02T10:00:00' for k in params['select'].split(',')}])
        a, b = map(int, headers['Range'].split('-'))
        return Resp(206, [{'i': i} for i in range(a, min(b + 1, n))])


class T(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.out = pathlib.Path(self.tmp.name) / 'admin'

    def tearDown(self):
        self.tmp.cleanup()

    def test_paging_joins_pages(self):
        rows = ap.pull(self.out, CFG, Fake({'conversations': 2500, 'uploads': 3}))
        self.assertEqual(rows['conversations'], 2500)
        lines = (self.out / 'raw_admin_conversations.ndjson').read_text(encoding='utf-8').splitlines()
        self.assertEqual([json.loads(x)['i'] for x in lines], list(range(2500)))
        self.assertEqual(rows['tag_groups'], 0)
        self.assertTrue((self.out / 'manifest.json').exists())

    def test_pull_failure_keeps_previous(self):
        ap.pull(self.out, CFG, Fake({'conversations': 5}))
        before = (self.out / 'raw_admin_conversations.ndjson').read_text(encoding='utf-8')
        with self.assertRaises(RuntimeError):
            ap.pull(self.out, CFG, Fake({'conversations': 9}, fail_on='order_chats'))
        self.assertEqual((self.out / 'raw_admin_conversations.ndjson').read_text(encoding='utf-8'), before)
        self.assertFalse(self.out.with_name('admin.tmp').exists())

    def test_fingerprint(self):
        fp = ap.fingerprint(CFG, Fake({'conversations': 7, 'uploads': 2}))
        self.assertEqual(fp['conversations'], 7)
        self.assertEqual(fp['uploads.uploaded_at'], '2026-12-02T10:00:00')
        self.assertEqual(set(ap.TABLES) - set(fp), set())

    def test_get_only(self):
        f = Fake({'uploads': 1})
        ap.pull(self.out, CFG, f)
        self.assertTrue(all(c[2]['apikey'] == 'anon' for c in f.calls))


if __name__ == '__main__':
    unittest.main()
