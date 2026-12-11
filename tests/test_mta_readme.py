"""The README's real-data numbers must match outputs/mta/metrics.json (rerun train_mta.py, then update both)."""
import json, unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


class ReadmeMatchesMetrics(unittest.TestCase):
    def test_numbers(self):
        m = json.loads((ROOT / "outputs/mta/metrics.json").read_text())
        readme = (ROOT / "README.md").read_text()
        sec = readme.split("## Trained and Tested on Real MTA Data", 1)[1].split("## Original Prototype", 1)[0]
        t, sp = m["primary"]["test"], m["primary"]["split"]["test"]
        expect = [f"{t[k]['auc_roc']:.3f}" for k in ("model", "past_year", "last_month")]
        expect += [f"{t[k]['avg_precision']:.3f}" for k in ("model", "past_year", "last_month")]
        expect += [f"{t[k]['recall_top10'] * 100:.0f}%" for k in ("model", "past_year", "last_month")]
        expect += [f"{sp['rows']:,}", sp["first"], sp["last"]]
        for e in expect:
            self.assertIn(e, sec, f"README real-data section is missing {e}")


if __name__ == "__main__":
    unittest.main()
