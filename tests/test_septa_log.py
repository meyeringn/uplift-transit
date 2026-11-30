import sys, unittest
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import log_septa_elevators as L

A = {"line": "Market Frankford Line", "station": "Tioga", "elevator": "Westbound", "message": "No access to/from station"}
B = {"line": "Regional Rail", "station": "Penn Medicine Station", "elevator": "Street Level", "message": "No access"}


class Episodes(unittest.TestCase):
    def test_new_outages_open_episodes(self):
        rows, changed = L.update_episodes([], [A, B], "2026-11-30T05:00:00Z")
        self.assertTrue(changed)
        self.assertEqual([r["status"] for r in rows], ["open", "open"])
        self.assertEqual(rows[0]["outage_id"], "Market Frankford Line | Tioga | Westbound")

    def test_unchanged_snapshot_is_not_a_change(self):
        rows, _ = L.update_episodes([], [A], "2026-11-30T05:00:00Z")
        rows, changed = L.update_episodes(rows, [A], "2026-11-30T05:30:00Z")
        self.assertFalse(changed)
        self.assertEqual(rows[0]["first_seen_utc"], "2026-11-30T05:00:00Z")

    def test_missing_elevator_resolves_episode(self):
        rows, _ = L.update_episodes([], [A, B], "2026-11-30T05:00:00Z")
        rows, changed = L.update_episodes(rows, [B], "2026-11-30T09:00:00Z")
        self.assertTrue(changed)
        a = next(r for r in rows if r["station"] == "Tioga")
        self.assertEqual((a["status"], a["resolved_seen_utc"]), ("resolved", "2026-11-30T09:00:00Z"))

    def test_same_elevator_failing_again_is_a_new_episode(self):
        rows, _ = L.update_episodes([], [A], "2026-11-30T05:00:00Z")
        rows, _ = L.update_episodes(rows, [], "2026-11-30T06:00:00Z")
        rows, changed = L.update_episodes(rows, [A], "2026-12-02T06:00:00Z")
        self.assertTrue(changed)
        self.assertEqual([r["status"] for r in rows], ["resolved", "open"])

    def test_reworded_message_is_recorded(self):
        rows, _ = L.update_episodes([], [A], "2026-11-30T05:00:00Z")
        rows, changed = L.update_episodes(rows, [dict(A, message="Use eastbound elevator")], "2026-11-30T05:30:00Z")
        self.assertTrue(changed)
        self.assertEqual(rows[0]["message"], "Use eastbound elevator")

    def test_first_check_flags_outages_already_in_progress(self):
        rows, _ = L.update_episodes([], [A], "2026-11-30T05:00:00Z", first_check=True)
        self.assertEqual(rows[0]["out_before_logging_began"], "yes")
        rows, _ = L.update_episodes(rows, [A, B], "2026-11-30T05:30:00Z")
        self.assertEqual(rows[1]["out_before_logging_began"], "no")

    def test_heartbeat(self):
        self.assertTrue(L.heartbeat_due([], "2026-11-30T05:00:00Z"))
        cov = [{"checked_utc": "2026-11-30T05:00:00Z"}]
        self.assertFalse(L.heartbeat_due(cov, "2026-11-30T20:00:00Z"))
        self.assertTrue(L.heartbeat_due(cov, "2026-12-01T05:00:00Z"))


if __name__ == "__main__":
    unittest.main()
