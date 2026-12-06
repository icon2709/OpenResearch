import contextlib
import io
import json
import shutil
import tempfile
import unittest
import urllib.parse
from pathlib import Path

from _load import FIXTURES, load, run

m = load("study-kr-search", "kr_search")
BASE = "https://example.invalid/openApiSearch.kci"
DEAD = "http://127.0.0.1:9/openApiSearch.kci"


def read(name):
    return (FIXTURES / name).read_text(encoding="utf-8")


class FakeResponse(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False


class KrSearchTest(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.tmp)
        self.env = {"HOME": str(self.tmp), "KCI_API_KEY": "", "KCI_API_BASE": DEAD}

    def test_build_url_encodes_korean_and_sets_api_code(self):
        u = m.build_url(BASE, "K", "근력 운동", "title", 10, 1, None, None)
        self.assertIn("apiCode=articleSearch", u)
        self.assertIn("displayCount=10", u)
        self.assertIn("title=" + urllib.parse.quote("근력 운동"), u)

    def test_field_maps_to_same_named_parameter(self):
        u = m.build_url(BASE, "K", "근력", "keyword", 10, 1, None, None)
        q = urllib.parse.parse_qs(urllib.parse.urlparse(u).query)
        self.assertEqual(q["keyword"], ["근력"])
        self.assertNotIn("title", q)

    def test_date_range_parameters(self):
        u = m.build_url(BASE, "K", "근력", "title", 10, 2, "202001", "202312")
        q = urllib.parse.parse_qs(urllib.parse.urlparse(u).query)
        self.assertEqual((q["dateFrom"], q["dateTo"], q["page"]), (["202001"], ["202312"], ["2"]))

    def test_parse_fixture(self):
        d = m.parse_kci(read("kci_article_search.xml"))
        self.assertEqual(d["total"], 2)
        r = d["results"][0]
        self.assertEqual(r["id"], "ART000000001")
        self.assertEqual(r["authors"], ["김민수", "이영희"])
        self.assertEqual(r["year"], "2021")
        self.assertEqual(r["journal"], "가상체육학회지")
        self.assertEqual((r["volume"], r["issue"]), ("60", "2"))
        self.assertTrue(r["abstract"].startswith("본 연구는"))
        self.assertEqual(r["doi"], "10.0000/fake.2021.60.2.101")

    def test_parse_prefers_original_language_title(self):
        r = m.parse_kci(read("kci_article_search.xml"))["results"][0]
        self.assertEqual(r["title"], "전신 전기근육자극 훈련이 중년 여성의 근력에 미치는 영향")

    def test_parse_author_name_child_and_url_id_fallback(self):
        r = m.parse_kci(read("kci_article_search.xml"))["results"][1]
        self.assertEqual(r["authors"], ["박지훈"])
        self.assertEqual(r["id"], "ART000000002")
        self.assertEqual(r["title"], "저항운동 강도와 근비대 & 근력 변화")
        self.assertEqual(r["doi"], "")

    def test_error_xml_raises_api_error_with_message(self):
        with self.assertRaises(m.ApiError) as cm:
            m.parse_kci(read("kci_error.xml"))
        self.assertIn("검색 조건이 없습니다", str(cm.exception))

    def test_unrecognized_xml_raises_api_error(self):
        with self.assertRaises(m.ApiError):
            m.parse_kci("<html><body>점검 중</body></html>")

    def test_load_key_env_then_config(self):
        cfg = self.tmp / "keys.json"
        cfg.write_text(json.dumps({"kci": "FROMFILE"}), encoding="utf-8")
        self.assertEqual(m.load_key({"KCI_API_KEY": "FROMENV"}, cfg), "FROMENV")
        self.assertEqual(m.load_key({}, cfg), "FROMFILE")
        self.assertIsNone(m.load_key({}, self.tmp / "none.json"))

    def test_no_key_exits_3_without_network(self):
        r = run("study-kr-search", "kr_search", "kci", "근력", env=self.env)
        self.assertEqual(r.returncode, 3, r.stderr)
        self.assertIn("KCI_API_KEY", r.stderr)

    def test_network_error_exits_4_and_hides_key(self):
        env = dict(self.env, KCI_API_KEY="SECRETKEY123")
        r = run("study-kr-search", "kr_search", "kci", "근력", env=env)
        self.assertEqual(r.returncode, 4, r.stderr)
        self.assertNotIn("SECRETKEY123", r.stderr + r.stdout)
        self.assertNotIn("Traceback", r.stderr)

    def test_limit_over_100_exits_2(self):
        env = dict(self.env, KCI_API_KEY="K")
        self.assertEqual(run("study-kr-search", "kr_search", "kci", "근력", "--limit", "101", env=env).returncode, 2)

    def test_bad_date_exits_2(self):
        env = dict(self.env, KCI_API_KEY="K")
        self.assertEqual(run("study-kr-search", "kr_search", "kci", "근력", "--from", "2020", env=env).returncode, 2)

    def test_raw_out_saves_unmodified_xml_and_prints_json(self):
        raw = read("kci_article_search.xml").encode("utf-8")
        original = m.urlopen
        m.urlopen = lambda url, timeout=None: FakeResponse(raw)
        self.addCleanup(setattr, m, "urlopen", original)
        out = self.tmp / "refs" / "raw" / "kim2021.xml"
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            m.main(["kci", "근력", "--raw-out", str(out)], environ={"KCI_API_KEY": "K"})
        self.assertEqual(out.read_bytes(), raw)
        d = json.loads(buf.getvalue())
        self.assertEqual((d["source"], d["query"], d["field"]), ("kci", "근력", "title"))
        self.assertEqual(len(d["results"]), 2)

    # --- final review fixes ---
    def test_bad_base_url_exits_4_without_key_or_traceback(self):
        for base in ["open.kci.go.kr/openApiSearch.kci", "https://open kci.go.kr/x"]:
            with self.subTest(base=base):
                env = dict(self.env, KCI_API_KEY="SECRETKEY123", KCI_API_BASE=base)
                r = run("study-kr-search", "kr_search", "kci", "근력", env=env)
                self.assertIn(r.returncode, (2, 4))
                self.assertNotIn("SECRETKEY123", r.stdout + r.stderr)
                self.assertNotIn("Traceback", r.stderr)

    def test_raw_out_not_written_on_error_response(self):
        raw = read("kci_error.xml").encode("utf-8")
        original = m.urlopen
        m.urlopen = lambda url, timeout=None: FakeResponse(raw)
        self.addCleanup(setattr, m, "urlopen", original)
        out = self.tmp / "err.xml"
        with self.assertRaises(SystemExit) as cm, contextlib.redirect_stderr(io.StringIO()):
            m.main(["kci", "근력", "--raw-out", str(out)], environ={"KCI_API_KEY": "K"})
        self.assertEqual(cm.exception.code, 4)
        self.assertFalse(out.exists())


if __name__ == "__main__":
    unittest.main()
