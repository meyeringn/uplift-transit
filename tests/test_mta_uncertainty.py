"""Error ranges and calibration: the math, and the README's numbers against outputs/mta/uncertainty.json."""
import json
import sys
import unittest
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import uncertainty_mta as U  # noqa: E402


class Math(unittest.TestCase):
    def test_identical_scores_have_no_gap(self):
        rng = np.random.default_rng(1)
        y, s = rng.integers(0, 2, 300), rng.random(300)
        flagged = s > 0.9
        b = U.bootstrap(np.arange(300) // 10, y, {"model": s, "rule": s.copy()}, {"model": flagged, "rule": flagged}, reps=20)
        self.assertTrue(np.array_equal(b["model"], b["rule"]))

    def test_calibration_counts_every_row_and_spots_overprediction(self):
        y, p = np.array([0] * 90 + [1] * 10), np.full(100, 0.3)
        c = U.calibration(y, p)
        self.assertEqual(sum(b["rows"] for b in c["bins"]), 100)
        self.assertGreater(c["mean_predicted"], c["actual_rate"])


class ReadmeMatchesResults(unittest.TestCase):
    def test_numbers(self):
        u = json.loads((ROOT / "outputs/mta/uncertainty.json").read_text())
        sec = (ROOT / "README.md").read_text().split("## Trained and Tested on Real MTA Data", 1)[1].split("## Original Prototype", 1)[0]
        want = []
        for group, names in (("all_machines", ("auc_roc", "avg_precision")), ("running_fine_this_month", ("avg_precision",))):
            for rule in ("past_year", "last_month"):
                for n in names:
                    g = u[group]["model_minus_rule"][rule][n]
                    want.append(f"+{g['value']:.3f} ({g['range95'][0]:.3f} to {g['range95'][1]:.3f})")
        for rule in ("past_year", "last_month"):
            g = u["all_machines"]["model_minus_rule"][rule]["recall_top10"]
            want.append(f"+{g['value'] * 100:.1f} ({g['range95'][0] * 100:.1f} to {g['range95'][1] * 100:.1f})")
        c = u["calibration"]
        want += [f"{c['mean_predicted'] * 100:.1f}%", f"{c['actual_rate'] * 100:.1f}%"]
        for w in want:
            self.assertIn(w, sec, f"README real-data section is missing {w}")


if __name__ == "__main__":
    unittest.main()
