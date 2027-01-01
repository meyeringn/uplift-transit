"""The forecast record: scoring by hand, and proof that filed forecasts were not edited."""
import json
import math
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import scorecard as S  # noqa: E402


def row(code, fine="yes", uplift="no", past="no", last="no"):
    return {"code": code, "running_fine": fine, "flag_uplift": uplift, "flag_past_year": past, "flag_last_month": last}


class Rules(unittest.TestCase):
    def test_score_by_hand(self):
        f = [row("A", "no", "yes", "yes", "yes"), row("B", "yes", "yes"), row("C", "yes", "no", "yes"), row("D"), row("E", "yes", "yes")]
        r = S.score(f, {"A": 0.10, "B": 0.89, "C": 0.90, "D": 0.5})  # E was not reported; exactly 90% is not a long outage
        self.assertEqual((r["machines"], r["not_reported"], r["long_outages"], r["new_long_outages"]), (4, 1, 3, 2))
        self.assertEqual(r["uplift"], {"flagged": 2, "caught": 2, "caught_new": 1})
        self.assertEqual(r["past_year"], {"flagged": 2, "caught": 1, "caught_new": 0})

    def test_ahead_or_blind(self):
        self.assertEqual(S.kind_of("2026-12-31T23:59:59Z", "2027-01"), "ahead")
        self.assertEqual(S.kind_of("2027-01-01T00:00:00Z", "2027-01"), "blind")

    def test_months(self):
        self.assertEqual((S.add_months("2026-11", 2), S.add_months("2026-12", 1)), ("2027-01", "2027-01"))

    def test_new_work(self):
        led = {"entries": [{"month": "2026-11", "result": {}}, {"month": "2026-12", "result": None}, {"month": "2027-01", "result": None}]}
        led["entries"][0]["result"] = {"x": 1}
        self.assertFalse(S.is_new("2026-11", led))
        self.assertTrue(S.is_new("2026-12", led))

    def test_ties_go_to_the_first_listed(self):
        self.assertEqual(S.flags([1, 3, 3, 2], 2), ["no", "yes", "yes", "no"])


class Record(unittest.TestCase):
    def setUp(self):
        self.ledger = json.loads(S.LEDGER.read_text())

    def test_filed_forecasts_are_untouched_and_fair(self):
        for e in self.ledger["entries"]:
            path = S.DATA / "forecasts" / f"{e['month']}.csv"
            self.assertEqual(S.sha256(path), e["sha256"], e["month"])
            rows = S.read_csv(path)
            for m in S.METHODS:  # every method gets the same number of picks
                self.assertEqual(sum(r[f"flag_{m}"] == "yes" for r in rows), math.ceil(len(rows) * S.SHARE))
            self.assertEqual(e["kind"], S.kind_of(e["filed_utc"], e["month"]))

    def test_results_recompute_from_the_files(self):
        for e in self.ledger["entries"]:
            if not e["result"]:
                continue
            out = {r["code"]: float(r["availability"]) for r in S.read_csv(S.DATA / "results" / f"{e['month']}.csv")}
            again = S.score(S.read_csv(S.DATA / "forecasts" / f"{e['month']}.csv"), out)
            self.assertEqual({k: e["result"][k] for k in again}, again)
        self.assertEqual(self.ledger["totals"], S.totals(self.ledger["entries"]))


if __name__ == "__main__":
    unittest.main()
