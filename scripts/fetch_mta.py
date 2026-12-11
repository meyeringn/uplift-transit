"""Download the MTA's published elevator and escalator data from data.ny.gov.

Standard library only. Writes gzip-compressed snapshots to data/mta/ plus a
sources.json that records where each file came from and when it was fetched,
so the model can be rebuilt offline from exactly the same data.

    python3 scripts/fetch_mta.py
"""
import gzip
import json
import sys
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "mta"

DATASETS = {
    "availability": {
        "id": "rc78-7x78",
        "title": "MTA NYCT Subway Elevator and Escalator Availability: Beginning 2015",
        "page": "https://data.ny.gov/d/rc78-7x78",
    },
    "inventory": {
        "id": "94fv-bak7",
        "title": "MTA Subway Elevator and Escalator Asset Inventory",
        "page": "https://data.ny.gov/d/94fv-bak7",
    },
}


def csv_url(dataset_id):
    return f"https://data.ny.gov/api/views/{dataset_id}/rows.csv?accessType=DOWNLOAD"


def fetch(url, tries=3):
    last = None
    for _ in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "uplift-transit (github.com/meyeringn/uplift-transit)"})
            with urllib.request.urlopen(req, timeout=120) as r:
                return r.read()
        except Exception as e:  # network hiccups: retry, then give up loudly
            last = e
    raise SystemExit(f"Could not download {url}: {last}")


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    now = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    meta = {}
    for name, d in DATASETS.items():
        url = csv_url(d["id"])
        body = fetch(url)
        rows = body.count(b"\n") - 1
        if rows < 10:
            raise SystemExit(f"{name}: only {rows} rows, refusing to overwrite the snapshot")
        # mtime=0 keeps the .gz byte-identical when the data has not changed.
        with open(OUT / f"{name}.csv.gz", "wb") as f:
            with gzip.GzipFile(fileobj=f, mode="wb", mtime=0) as gz:
                gz.write(body)
        meta[name] = {**d, "csv": url, "fetched_utc": now, "bytes": len(body)}
        print(f"{name}: {len(body):,} bytes from {url}")
    (OUT / "sources.json").write_text(json.dumps(meta, indent=2) + "\n")


if __name__ == "__main__":
    sys.exit(main())
