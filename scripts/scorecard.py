"""UpLift's public forecast record: file a prediction, then score it when the MTA publishes.

Each month this script downloads the MTA's published records and does two things:

1. Scores any filed forecast whose month is now published.
2. Files forecasts for the next two months, if they are not filed already.

The MTA publishes a month around the 11th of the next one. So a forecast for the very
next month lands partway through it. Looking two months out puts the forecast on record
before its month begins. Each entry says which it was: "ahead" or "blind" (filed after the
month began, but before the MTA published the answer).

The rules, fixed before any result was read:
- A long outage is a month with 24-hour availability under 90%, about three days or more out.
- Each method flags the same number of machines: the top 10% of its list, rounded up.
- UpLift is always scored next to two rules that need no model.
- A filed forecast is never edited. Its SHA-256 is stored, and a test checks it.
- A result is scored once, from the MTA's data on that day. Machines the MTA did not report
  are left out of the score and counted.
- No winner is named before six months are scored.

    python3 scripts/scorecard.py check      # is there a new month? (standard library only)
    python3 scripts/scorecard.py run        # score and file
    python3 scripts/scorecard.py backtest   # rebuild outputs/mta/two_months_ahead.json
"""
import csv
import gzip
import hashlib
import io
import json
import math
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SCRIPTS = Path(__file__).resolve().parent
sys.path.insert(0, str(SCRIPTS))
from fetch_mta import PORTAL as API, download, fetch as get  # noqa: E402

DATA = ROOT / "scorecard" / "data"
LEDGER = DATA / "scorecard.json"
BACKTEST = ROOT / "outputs" / "mta" / "two_months_ahead.json"
DATASET = "rc78-7x78"
LINE = 0.90
SHARE = 0.10
MONTHS_BEFORE_VERDICT = 6
METHODS = ("uplift", "past_year", "last_month")
COLUMNS = ["rank", "code", "type", "station", "borough", "risk", "running_fine", *(f"flag_{m}" for m in METHODS)]


# ---------- plain helpers (no pandas) ----------
def add_months(month, n):
    y, m = map(int, month.split("-"))
    k = y * 12 + (m - 1) + n
    return f"{k // 12}-{k % 12 + 1:02d}"


def kind_of(filed_utc, month):
    """Ahead if it was on record before the month began, New York time (UTC-5 on the safe side: UTC)."""
    return "ahead" if filed_utc < f"{month}-01T00:00:00Z" else "blind"


def sha256(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def read_csv(path):
    with open(path, newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def write_csv(path, columns, rows):
    path = Path(path)
    if path.exists():
        raise SystemExit(f"{path} is already on record. Filed forecasts and results are never rewritten.")
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, columns, lineterminator="\n")
        w.writeheader()
        w.writerows(rows)


def load_ledger():
    if LEDGER.exists():
        return json.loads(LEDGER.read_text())
    return {"rules": {"long_outage": "24-hour availability under 90%", "flagged_share": SHARE,
                      "months_before_verdict": MONTHS_BEFORE_VERDICT}, "entries": [], "totals": None}


def score(forecast, outcomes):
    """forecast: rows of a filed CSV. outcomes: {code: availability}. Pure, so it can be tested by hand."""
    seen = [r for r in forecast if outcomes.get(r["code"]) is not None]
    out = {"machines": len(seen), "not_reported": len(forecast) - len(seen)}
    long = {r["code"] for r in seen if outcomes[r["code"]] < LINE}
    new = {r["code"] for r in seen if r["code"] in long and r["running_fine"] == "yes"}
    out["long_outages"], out["new_long_outages"] = len(long), len(new)
    for m in METHODS:
        flagged = {r["code"] for r in seen if r[f"flag_{m}"] == "yes"}
        out[m] = {"flagged": len(flagged), "caught": len(flagged & long), "caught_new": len(flagged & new)}
    return out


def totals(entries):
    done = [e["result"] for e in entries if e.get("result")]
    if not done:
        return None
    t = {"months": len(done), "long_outages": sum(r["long_outages"] for r in done),
         "new_long_outages": sum(r["new_long_outages"] for r in done)}
    for m in METHODS:
        t[m] = {k: sum(r[m][k] for r in done) for k in ("flagged", "caught", "caught_new")}
    return t


def latest_published():
    return json.loads(get(f"{API}/resource/{DATASET}.json?$select=max(month)"))[0]["max_month"][:7]


def data_updated():
    t = json.loads(get(f"{API}/api/views/{DATASET}.json"))["rowsUpdatedAt"]
    return datetime.fromtimestamp(t, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def is_new(latest, ledger):
    """Work to do if a filed month is now published but unscored, or the month after next is not filed."""
    filed = {e["month"] for e in ledger["entries"]}
    return any(not e.get("result") and e["month"] <= latest for e in ledger["entries"]) or add_months(latest, 2) not in filed


# ---------- the model (needs pandas and xgboost) ----------
def frames(raw_avail, raw_inv):
    import pandas as pd
    import mta_features as F
    raw = pd.read_csv(io.BytesIO(raw_avail), low_memory=False)
    clean = F.load_availability(raw)
    names = raw.assign(month=pd.to_datetime(raw["Month"]).dt.to_period("M")).drop_duplicates(["Equipment Code", "month"], keep="last")
    names = names.rename(columns={"Equipment Code": "code", "Station Name": "station", "Borough": "borough"})[["code", "month", "station", "borough"]]
    return F, clean, F.build(clean, F.load_inventory(pd.read_csv(io.BytesIO(raw_inv)))), names


def two_ahead(F, clean, table):
    """The same features, with the label and calendar month moved one month further out."""
    t = table.copy()
    t["target_month"] = t["month"] + 2
    t["target_month_of_year"] = t["target_month"].dt.month
    later = clean[["code", "month", "avail"]].rename(columns={"month": "target_month", "avail": "later"})
    t = t.merge(later, on=["code", "target_month"], how="left")
    t["y_bad"] = (t["later"] < F.BAD_AVAILABILITY).astype(float).where(t["later"].notna())
    return t.drop(columns="later")


def flags(scores_, n):
    """The n highest scores. Ties go to the machine listed first, as in the published test."""
    order = sorted(range(len(scores_)), key=lambda i: -scores_[i])
    top = set(order[:n])
    return ["yes" if i in top else "no" for i in range(len(scores_))]


def forecast_rows(latest, risk, names):
    """latest: one row per machine for the newest month, in code order."""
    import train_mta as T
    n = math.ceil(len(latest) * SHARE)
    base = T.baselines(latest)
    f = {"uplift": flags(list(risk), n), **{m: flags(list(base[m]), n) for m in ("past_year", "last_month")}}
    order = sorted(range(len(latest)), key=lambda i: -risk[i])
    label = names.set_index("code")
    rows = []
    for k, i in enumerate(order, 1):
        r = latest.iloc[i]
        rows.append({"rank": k, "code": r["code"], "type": r["equipment_type"], "station": label.at[r["code"], "station"],
                     "borough": label.at[r["code"], "borough"], "risk": f"{risk[i]:.3f}",
                     "running_fine": "yes" if r["avail"] >= LINE else "no" if r["avail"] == r["avail"] else "unknown",
                     **{f"flag_{m}": f[m][i] for m in METHODS}})
    return rows


def predict(F, table, trees):
    import train_mta as T
    from xgboost import XGBClassifier
    lab = table[table["y_bad"].notna()]
    m = XGBClassifier(**{**T.PARAMS, "n_estimators": trees, "early_stopping_rounds": None})
    m.fit(lab[F.FEATURES], lab["y_bad"], verbose=False)
    latest = table[table["month"] == table["month"].max()].sort_values("code").reset_index(drop=True)
    return latest, m.predict_proba(latest[F.FEATURES])[:, 1], str(lab["target_month"].max())


def machine_names(raw_inv, names):
    """Plain station names and where each machine goes, for the page only. Rewritten each run; never used in scoring."""
    inv = {r["Equipment Code"]: r for r in csv.DictReader(io.StringIO(raw_inv.decode("utf-8")))}
    rows = []
    for code, station in sorted(zip(names["code"], names["station"])):
        r = inv.get(code, {})
        rows.append({"code": code, "station": (r.get("Station Description") or station).replace(" - Station", ""),
                     "place": " ".join((r.get("Notes") or "").split()).rstrip(".")})
    with open(DATA / "machines.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, ["code", "station", "place"], lineterminator="\n")
        w.writeheader()
        w.writerows(rows)


def file_forecast(ledger, month, data_month, rows, filed_utc, how):
    path = DATA / "forecasts" / f"{month}.csv"
    write_csv(path, COLUMNS, rows)
    ledger["entries"].append({"month": month, "data_month": data_month, "filed_utc": filed_utc, "kind": kind_of(filed_utc, month),
                              "machines": len(rows), "flagged": sum(r["flag_uplift"] == "yes" for r in rows),
                              "sha256": sha256(path), **how, "result": None})
    ledger["entries"].sort(key=lambda e: e["month"])


def save(ledger):
    ledger["totals"] = totals(ledger["entries"])
    LEDGER.parent.mkdir(parents=True, exist_ok=True)
    LEDGER.write_text(json.dumps(ledger, indent=2) + "\n")


def run():
    ledger, now = load_ledger(), datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    updated = data_updated()
    raw_inv = download("94fv-bak7")
    F, clean, table, names = frames(download(DATASET), raw_inv)
    latest = str(clean["month"].max())
    for e in ledger["entries"]:
        if e["result"] or e["month"] > latest:
            continue
        path = DATA / "forecasts" / f"{e['month']}.csv"
        if sha256(path) != e["sha256"]:
            raise SystemExit(f"{path} does not match the hash recorded when it was filed. Not scoring it.")
        d = clean[clean["month"].astype(str) == e["month"]]
        outcomes = {c: float(a) for c, a in zip(d["code"], d["avail"]) if a == a}
        if len(outcomes) < 0.9 * e["machines"]:
            print(f"{e['month']}: only {len(outcomes)} of {e['machines']} machines published so far. Waiting.")
            continue
        filed = read_csv(path)
        write_csv(DATA / "results" / f"{e['month']}.csv", ["code", "availability", "long_outage"],
                  [{"code": r["code"], "availability": outcomes[r["code"]], "long_outage": "yes" if outcomes[r["code"]] < LINE else "no"}
                   for r in filed if r["code"] in outcomes])
        e["result"] = {"scored_utc": now, "mta_data_updated_utc": updated, **score(filed, outcomes)}
        print(e["month"], json.dumps(e["result"]))
    machine_names(raw_inv, names.sort_values("month").drop_duplicates("code", keep="last"))
    names = names[names["month"] == names["month"].max()]
    trees = {1: json.loads((ROOT / "outputs/mta/metrics.json").read_text())["primary"]["trees"], 2: json.loads(BACKTEST.read_text())["trees"]}
    for ahead in (1, 2):
        month = add_months(latest, ahead)
        if month in {e["month"] for e in ledger["entries"]}:
            continue
        t = table if ahead == 1 else two_ahead(F, clean, table)
        rows_, risk, through = predict(F, t, trees[ahead])
        file_forecast(ledger, month, latest, forecast_rows(rows_, risk, names), now,
                      {"months_ahead": ahead, "trained_through": through, "mta_data_updated_utc": updated})
        print("filed", month, ledger["entries"][-1]["kind"])
    save(ledger)


def backtest():
    """How the two-month version does on the same test months as the published model (2024 on)."""
    import train_mta as T
    read = lambda n: gzip.decompress((ROOT / "data" / "mta" / f"{n}.csv.gz").read_bytes())
    F, clean, table, _ = frames(read("availability"), read("inventory"))
    _, rep, _, _ = T.train_one(two_ahead(F, clean, table), "y_bad")
    keep = ("auc_roc", "avg_precision", "recall_top10", "precision_top10")
    BACKTEST.write_text(json.dumps({"question": "24-hour availability below 90%, two months after the latest published month",
                                    "split": rep["split"], "trees": rep["trees"],
                                    "test": {m: {k: rep["test"][m][k] for k in keep} for m in ("model", "past_year", "last_month")},
                                    "running_fine": rep["test"]["running_fine_this_month"]}, indent=2) + "\n")
    print(BACKTEST.read_text())


def seed():
    """One time only: put the November 2026 list on the record. It was published in
    outputs/mta/risk_latest.csv on December 11, 2026, before the MTA released November.
    UpLift's order is copied as published. The two rules' lists are worked out from the
    MTA snapshot saved in the same commit, which ends in October."""
    import pandas as pd
    read = lambda n: gzip.decompress((ROOT / "data" / "mta" / f"{n}.csv.gz").read_bytes())
    F, clean, table, names = frames(read("availability"), read("inventory"))
    assert str(clean["month"].max()) == "2026-10"
    pub = pd.read_csv(ROOT / "outputs/mta/risk_latest.csv")
    latest = table[table["month"] == table["month"].max()].sort_values("code").reset_index(drop=True)
    pos = {c: i for i, c in enumerate(pub["code"])}
    assert set(pos) == set(latest["code"])
    rows = forecast_rows(latest, [1 - pos[c] / 1e6 for c in latest["code"]], names[names["month"] == names["month"].max()])
    for r in rows:
        r["risk"] = f"{pub.at[pos[r['code']], 'risk']:.3f}"
    ledger = load_ledger()
    file_forecast(ledger, "2026-11", "2026-10", rows, "2026-12-11T12:29:16Z",
                  {"months_ahead": 1, "trained_through": "2026-10",
                   "evidence": "https://github.com/meyeringn/uplift-transit/blob/01fa18befa09dc37e3beaa90a99f238b4efd4927/outputs/mta/risk_latest.csv"})
    save(ledger)


def main(argv):
    cmd = argv[1] if len(argv) > 1 else ""
    if cmd == "check":
        latest = latest_published()
        new = is_new(latest, load_ledger())
        print(f"Latest published month: {latest}. New work: {new}")
        if len(argv) > 2:
            with open(argv[2], "a", encoding="utf-8") as f:
                f.write(f"new={'true' if new else 'false'}\n")
        return
    {"run": run, "backtest": backtest, "seed": seed}.get(cmd, lambda: sys.exit(__doc__))()


if __name__ == "__main__":
    main(sys.argv)
