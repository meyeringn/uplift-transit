"""Record SEPTA elevator outages as episodes, for UpLift's real-world training data.

SEPTA's public API (https://www3.septa.org/api/elevator/index.php, no key needed)
lists the elevators out of service right now. It keeps no history. This script,
scheduled every 30 minutes by .github/workflows/septa-elevator-log.yml (GitHub often
runs it far less often, so check the Actions run history), turns those
snapshots into a history of outage episodes:

  data/septa-elevator/outages.csv   one row per outage episode
  data/septa-elevator/coverage.csv  one row per day the logger checked in

An episode opens the first time an elevator appears in the feed and resolves the
first time it is missing. To keep the git history small, the workflow commits
only when something changes, plus once a day. So `last_confirmed_out_utc` (the
last committed check that still saw it out) and `resolved_seen_utc` (the first
check that saw it back) bracket when service really returned.

Uses only the Python standard library.
"""
import csv, json, sys, time, urllib.request
from datetime import datetime, timezone
from pathlib import Path

API = "https://www3.septa.org/api/elevator/index.php"
ROOT = Path(__file__).resolve().parent.parent / "data" / "septa-elevator"
OUTAGES = ROOT / "outages.csv"
COVERAGE = ROOT / "coverage.csv"
FIELDS = ["outage_id", "line", "station", "elevator", "message", "alternate_url",
          "first_seen_utc", "last_confirmed_out_utc", "resolved_seen_utc", "status", "out_before_logging_began"]
HEARTBEAT_HOURS = 23


def now_utc():
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def key(item):
    """Stable ID for one elevator: line | station | elevator."""
    return " | ".join((item.get(k) or "").strip() for k in ("line", "station", "elevator"))


def fetch(retries=3):
    last = None
    for attempt in range(retries):
        try:
            req = urllib.request.Request(API, headers={"User-Agent": "uplift-transit (github.com/meyeringn/uplift-transit)"})
            with urllib.request.urlopen(req, timeout=60) as r:
                data = json.loads(r.read().decode("utf-8"))
            if not isinstance(data.get("results"), list):
                raise ValueError("unexpected response shape")
            return data
        except Exception as e:  # network hiccup: wait and retry
            last = e
            time.sleep(10 * (attempt + 1))
    raise RuntimeError(f"SEPTA API failed after {retries} tries: {last}")


def read_rows(path):
    if not path.exists():
        return []
    with path.open(newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def write_rows(path, fields, rows):
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=fields, lineterminator="\n")
        w.writeheader()
        w.writerows(rows)


def parse_time(s):
    return datetime.fromisoformat(s.replace("Z", "+00:00")) if s else None


def update_episodes(rows, current, ts, first_check=False):
    """Apply one snapshot. Returns (rows, changed) where changed means a new,
    resolved or re-worded outage. Pure function: easy to test."""
    current = {key(item): item for item in current}
    open_rows = {r["outage_id"]: r for r in rows if r["status"] == "open"}
    changed = False
    for oid, r in open_rows.items():
        if oid not in current:
            r["resolved_seen_utc"] = ts
            r["status"] = "resolved"
            changed = True
        else:
            msg = (current[oid].get("message") or "").strip()
            if msg and msg != r["message"]:
                r["message"] = msg
                changed = True
    for oid, item in current.items():
        if oid not in open_rows:
            rows.append({
                "outage_id": oid, "line": (item.get("line") or "").strip(),
                "station": (item.get("station") or "").strip(), "elevator": (item.get("elevator") or "").strip(),
                "message": (item.get("message") or "").strip(), "alternate_url": (item.get("alternate_url") or "").strip(),
                "first_seen_utc": ts, "last_confirmed_out_utc": ts, "resolved_seen_utc": "", "status": "open",
                # On the very first check we can't know when these outages began.
                "out_before_logging_began": "yes" if first_check else "no",
            })
            changed = True
    return rows, changed


def heartbeat_due(coverage, ts):
    if not coverage:
        return True
    last = parse_time(coverage[-1]["checked_utc"])
    return (parse_time(ts) - last).total_seconds() >= HEARTBEAT_HOURS * 3600


def main():
    data = fetch()
    ts = now_utc()
    rows = read_rows(OUTAGES)
    coverage = read_rows(COVERAGE)
    rows, changed = update_episodes(rows, data["results"], ts, first_check=not coverage)
    beat = heartbeat_due(coverage, ts)
    if changed or beat:
        for r in rows:  # every commit re-confirms what is still out
            if r["status"] == "open":
                r["last_confirmed_out_utc"] = ts
        rows.sort(key=lambda r: (r["first_seen_utc"], r["outage_id"]))
        write_rows(OUTAGES, FIELDS, rows)
        if beat:
            coverage.append({"checked_utc": ts, "elevators_out": len(data["results"]),
                             "septa_updated": (data.get("meta") or {}).get("updated", "")})
            write_rows(COVERAGE, ["checked_utc", "elevators_out", "septa_updated"], coverage)
    open_now = sum(1 for r in rows if r["status"] == "open")
    print(f"{ts}: {len(data['results'])} out now, {open_now} open episodes, {len(rows)} total; "
          f"{'saving' if changed or beat else 'no change'}")
    gh = Path(sys.argv[1]) if len(sys.argv) > 1 else None
    if gh:
        with gh.open("a") as f:
            f.write(f"save={'true' if changed or beat else 'false'}\n")


if __name__ == "__main__":
    main()
