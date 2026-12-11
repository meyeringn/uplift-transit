import sys, unittest
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))

try:
    import pandas as pd
    import mta_features as F
except ImportError:  # pandas is in requirements.txt; the logger tests don't need it
    pd = None


def raw(rows):
    """rows: (code, 'YYYY-MM', unscheduled, availability, complex)"""
    return pd.DataFrame([{
        "Month": f"{m}-01", "Borough": "Manhattan", "Equipment Type": "Elevator", "Equipment Code": c,
        "Managed By": "NYCT", "Total Outages": u, "Scheduled Outages": 0, "Unscheduled Outages": u,
        "Entrapments": 0, "Time Since Major Improvement": 100, "AM Peak Availability": a,
        "PM Peak Availability": a, "24-Hour Availability": a, "Station Complex MRN": cx,
    } for c, m, u, a, cx in rows])


@unittest.skipIf(pd is None, "pandas not installed")
class Features(unittest.TestCase):
    def table(self, rows):
        return F.build(F.load_availability(raw(rows))).set_index(["code", "month"])

    def test_label_is_next_month(self):
        t = self.table([("EL1", "2024-01", 0, 0.99, 1), ("EL1", "2024-02", 5, 0.50, 1), ("EL1", "2024-03", 0, 0.99, 1)])
        self.assertEqual(t.loc[("EL1", pd.Period("2024-01", "M")), "y_bad"], 1.0)
        self.assertEqual(t.loc[("EL1", pd.Period("2024-01", "M")), "y_breakdowns"], 1.0)
        self.assertEqual(t.loc[("EL1", pd.Period("2024-02", "M")), "y_bad"], 0.0)
        self.assertTrue(pd.isna(t.loc[("EL1", pd.Period("2024-03", "M")), "y_bad"]))  # no next month yet

    def test_gap_means_no_label(self):
        t = self.table([("EL1", "2024-01", 0, 0.99, 1), ("EL1", "2024-03", 5, 0.50, 1)])
        self.assertTrue(pd.isna(t.loc[("EL1", pd.Period("2024-01", "M")), "y_bad"]))

    def test_features_never_see_the_future(self):
        base = [("EL1", "2024-01", 1, 0.95, 1), ("EL1", "2024-02", 2, 0.92, 1), ("EL1", "2024-03", 0, 0.99, 1)]
        changed = base[:2] + [("EL1", "2024-03", 9, 0.10, 1)]  # only month t+1 differs
        a = self.table(base).loc[("EL1", pd.Period("2024-02", "M")), F.FEATURES]
        b = self.table(changed).loc[("EL1", pd.Period("2024-02", "M")), F.FEATURES]
        pd.testing.assert_series_equal(a, b)

    def test_rolling_history(self):
        t = self.table([("EL1", "2024-01", 2, 0.80, 1), ("EL1", "2024-02", 4, 1.00, 1), ("EL1", "2024-03", 0, 1.00, 1)])
        r = t.loc[("EL1", pd.Period("2024-02", "M"))]
        self.assertAlmostEqual(r["unsched_mean_3"], 3.0)
        self.assertEqual(r["bad_months_12"], 1.0)
        self.assertEqual(r["months_since_bad"], 1)
        self.assertEqual(r["months_observed"], 2)

    def test_complex_share_excludes_itself(self):
        t = self.table([("EL1", "2024-01", 0, 0.50, 7), ("EL2", "2024-01", 0, 0.99, 7), ("EL3", "2024-01", 0, 0.99, 8)])
        self.assertAlmostEqual(t.loc[("EL2", pd.Period("2024-01", "M")), "complex_bad_share"], 1.0)
        self.assertAlmostEqual(t.loc[("EL1", pd.Period("2024-01", "M")), "complex_bad_share"], 0.0)
        self.assertTrue(pd.isna(t.loc[("EL3", pd.Period("2024-01", "M")), "complex_bad_share"]))

    def test_machines_do_not_mix(self):
        t = self.table([("EL1", "2024-01", 9, 0.10, 1), ("EL2", "2024-02", 0, 0.99, 1)])
        self.assertTrue(pd.isna(t.loc[("EL1", pd.Period("2024-01", "M")), "y_bad"]))
        self.assertEqual(t.loc[("EL2", pd.Period("2024-02", "M")), "bad_months_12"], 0.0)


if __name__ == "__main__":
    unittest.main()
