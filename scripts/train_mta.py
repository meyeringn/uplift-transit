"""Train and test UpLift on the MTA's real elevator and escalator records.

Reads the snapshots in data/mta/ (run scripts/fetch_mta.py to refresh them),
builds the table in mta_features.py, and splits it by time:

    train       labels for target months through December 2022
    validation  target months in 2023 (early stopping and the alert threshold)
    test        target months from January 2024 to the latest published month

The test months are never used to fit or tune anything. Results are compared
with two simple rules an agency could use today, so the model has to earn its
place. Writes outputs/mta/: metrics.json, importance.csv, risk_latest.csv,
uplift_mta_model.json (XGBoost's own JSON format, not a pickle), and two charts.

    python3 scripts/train_mta.py
"""
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.metrics import average_precision_score, roc_auc_score, fbeta_score
from xgboost import XGBClassifier

sys.path.insert(0, str(Path(__file__).resolve().parent))
import mta_features as F  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "outputs" / "mta"
SEED = 2026
TOP_SHARE = 0.10  # an inspection budget: the riskiest 10% of machines each month
TRAIN_END = pd.Period("2022-12", "M")
VALID_END = pd.Period("2023-12", "M")
PARAMS = dict(n_estimators=2000, learning_rate=0.03, max_depth=5, min_child_weight=5, subsample=0.8,
              colsample_bytree=0.8, reg_lambda=1.0, eval_metric="aucpr", early_stopping_rounds=100,
              random_state=SEED, n_jobs=2, tree_method="hist")


def baselines(df, label="y_bad"):
    """Two rules that need no model, matched to the label. Higher score = more likely next month."""
    if label == "y_breakdowns":
        last_month = df["unscheduled"].fillna(df["unsched_mean_3"]).fillna(0)
        history = df["unsched_mean_12"].fillna(0)
    else:
        last_month = 1 - df["avail"].fillna(df["avail_mean_3"]).fillna(1)
        history = df["bad_months_12"].fillna(0) + (1 - df["avail_mean_12"].fillna(1))  # tie-break by availability
    return {"last_month": last_month.to_numpy(), "past_year": history.to_numpy()}


def capture_at_top(df, score, y, share=TOP_SHARE):
    """Each month, flag the top `share` of machines by score. Return (recall, precision) pooled over months."""
    d = pd.DataFrame({"m": df["target_month"].astype(str).to_numpy(), "s": score, "y": y})
    d["r"] = d.groupby("m")["s"].rank(ascending=False, method="first")
    d["n"] = d.groupby("m")["s"].transform("size")
    flagged = d["r"] <= np.ceil(d["n"] * share)
    tp = (flagged & (d["y"] == 1)).sum()
    return tp / max(d["y"].sum(), 1), tp / max(flagged.sum(), 1)


def scores_report(df, y, score, threshold=None):
    rec, prec = capture_at_top(df, score, y)
    out = {"auc_roc": round(roc_auc_score(y, score), 3), "avg_precision": round(average_precision_score(y, score), 3),
           "recall_top10": round(rec, 3), "precision_top10": round(prec, 3)}
    if threshold is not None:
        pred = (score >= threshold).astype(int)
        out.update({"threshold": round(float(threshold), 3), "f2": round(fbeta_score(y, pred, beta=2), 3),
                    "recall": round(pred[y == 1].mean(), 3), "precision": round(y[pred == 1].mean() if pred.sum() else 0, 3),
                    "flagged_share": round(pred.mean(), 3)})
    return out


def best_f2_threshold(y, score):
    grid = np.unique(np.quantile(score, np.linspace(0.5, 0.995, 200)))
    f2 = [fbeta_score(y, (score >= t).astype(int), beta=2) for t in grid]
    return float(grid[int(np.argmax(f2))])


def permutation_importance(model, X, y, n_repeats=3):
    rng = np.random.default_rng(SEED)
    base = average_precision_score(y, model.predict_proba(X)[:, 1])
    rows = []
    for c in X.columns:
        drops = []
        for _ in range(n_repeats):
            Xp = X.copy()
            Xp[c] = rng.permutation(Xp[c].to_numpy())
            drops.append(base - average_precision_score(y, model.predict_proba(Xp)[:, 1]))
        rows.append((c, float(np.mean(drops))))
    return pd.DataFrame(rows, columns=["feature", "drop_in_avg_precision"]).sort_values("drop_in_avg_precision", ascending=False)


def train_one(table, label):
    lab = table[table[label].notna()]
    tr, va, te = lab[lab.target_month <= TRAIN_END], lab[(lab.target_month > TRAIN_END) & (lab.target_month <= VALID_END)], lab[lab.target_month > VALID_END]
    m = XGBClassifier(**PARAMS)
    m.fit(tr[F.FEATURES], tr[label], eval_set=[(va[F.FEATURES], va[label])], verbose=False)
    sv, st = m.predict_proba(va[F.FEATURES])[:, 1], m.predict_proba(te[F.FEATURES])[:, 1]
    thr = best_f2_threshold(va[label].to_numpy(), sv)
    y = te[label].to_numpy().astype(int)
    res = {"model": scores_report(te, y, st, thr)}
    bv = baselines(va, label)
    for name, s in baselines(te, label).items():
        res[name] = scores_report(te, y, s, best_f2_threshold(va[label].to_numpy(), bv[name]))
    # The harder, more useful question: machines that were running fine this month (availability at or
    # above the bad line). Catching these means warning about a NEW long outage, not one already under way.
    fine = (te["avail"] >= F.BAD_AVAILABILITY).to_numpy()
    new = {"rows": int(fine.sum()), "base_rate": round(y[fine].mean(), 3),
           "model": {"auc_roc": round(roc_auc_score(y[fine], st[fine]), 3), "avg_precision": round(average_precision_score(y[fine], st[fine]), 3)}}
    for name, s in baselines(te, label).items():
        new[name] = {"auc_roc": round(roc_auc_score(y[fine], s[fine]), 3), "avg_precision": round(average_precision_score(y[fine], s[fine]), 3)}
    res["running_fine_this_month"] = new
    by_type = {}
    for t in ["Elevator", "Escalator"]:
        k = (te["equipment_type"] == t).to_numpy()
        by_type[t] = {"rows": int(k.sum()), "base_rate": round(y[k].mean(), 3), "auc_roc": round(roc_auc_score(y[k], st[k]), 3),
                      "avg_precision": round(average_precision_score(y[k], st[k]), 3)}
    split = {n: {"rows": len(p), "machines": int(p.code.nunique()), "first": str(p.target_month.min()), "last": str(p.target_month.max()),
                 "base_rate": round(p[label].mean(), 3)} for n, p in (("train", tr), ("validation", va), ("test", te))}
    return m, {"split": split, "test": res, "test_by_type": by_type, "trees": int(m.best_iteration) + 1}, te, st


def charts(metrics):
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    ink, muted, grid, accent, other, paper = "#1b1f23", "#50565e", "#d9d6cc", "#0b5d63", "#9aa0a6", "#ffffff"
    plt.rcParams.update({"font.family": "DejaVu Sans", "font.size": 12, "axes.edgecolor": grid, "axes.labelcolor": muted,
                         "xtick.color": muted, "ytick.color": muted})
    t = metrics["primary"]["test"]
    rows = [("UpLift model", t["model"]["recall_top10"], accent), ("Rule: bad months in the past year", t["past_year"]["recall_top10"], other),
            ("Rule: availability last month", t["last_month"]["recall_top10"], other)]
    fig, ax = plt.subplots(figsize=(8, 4.2), dpi=150, facecolor=paper)
    ys = np.arange(len(rows))[::-1]
    ax.barh(ys, [r[1] * 100 for r in rows], color=[r[2] for r in rows], height=0.55)
    for yv, (name, v, _) in zip(ys, rows):
        ax.text(v * 100 + 1, yv, f"{v * 100:.0f}%", va="center", color=ink, fontsize=12, fontweight="bold")
    ax.set_yticks(ys, [r[0] for r in rows], color=ink)
    ax.set_xlim(0, 100); ax.set_xlabel("Share of next month's long outages that were flagged (%)")
    for s in ("top", "right"): ax.spines[s].set_visible(False)
    ax.xaxis.grid(True, color=grid, linewidth=0.8); ax.set_axisbelow(True)
    sp = metrics["primary"]["split"]["test"]
    fig.text(0.01, 0.97, "Flag the riskiest 10% of MTA elevators and escalators each month.\nHow many of next month's long outages (availability under 90%) are caught?",
             color=ink, fontsize=13, va="top")
    fig.text(0.01, 0.01, f"Real MTA data, test months {sp['first']} to {sp['last']}, never used in training. Source: data.ny.gov rc78-7x78.",
             color=muted, fontsize=9)
    fig.tight_layout(rect=(0, 0.05, 1, 0.84)); fig.savefig(OUT / "uplift mta capture.png", facecolor=paper); plt.close(fig)

    imp = pd.read_csv(OUT / "importance.csv").head(10)[::-1]
    labels = {r["feature"]: r["label"] for _, r in pd.read_csv(OUT / "importance.csv").iterrows()}
    fig, ax = plt.subplots(figsize=(8, 4.4), dpi=150, facecolor=paper)
    ax.barh(range(len(imp)), imp["drop_in_avg_precision"], color=accent, height=0.6)
    ax.set_yticks(range(len(imp)), [labels[f] for f in imp["feature"]], color=ink)
    ax.set_xlabel("Drop in average precision when this signal is scrambled")
    for s in ("top", "right"): ax.spines[s].set_visible(False)
    ax.xaxis.grid(True, color=grid, linewidth=0.8); ax.set_axisbelow(True)
    fig.text(0.01, 0.97, "The 10 signals the model leans on most\n(longer bar = worse predictions without it; test months, real MTA data)", color=ink, fontsize=13, va="top")
    fig.tight_layout(rect=(0, 0, 1, 0.86)); fig.savefig(OUT / "uplift mta importance.png", facecolor=paper); plt.close(fig)


LABELS = {
    "unscheduled": "Breakdowns this month", "scheduled": "Planned outages this month", "entrapments": "Entrapments this month",
    "avail": "Availability this month", "am": "Morning-rush availability", "pm": "Evening-rush availability",
    "since_improvement": "Time since last major improvement", "unsched_mean_3": "Breakdowns, 3-month average",
    "unsched_mean_6": "Breakdowns, 6-month average", "unsched_mean_12": "Breakdowns, 12-month average",
    "avail_mean_3": "Availability, 3-month average", "avail_mean_6": "Availability, 6-month average",
    "avail_mean_12": "Availability, 12-month average", "avail_min_12": "Worst month in the past year",
    "bad_months_12": "Bad months in the past year", "months_since_bad": "Months since last bad month",
    "avail_vs_12": "This month vs. its 12-month average", "months_observed": "Months on record",
    "age_years": "Years since installation", "exposed_to_weather": "Exposed to weather", "street_access": "Street-level machine",
    "complex_bad_share": "Other machines at the station out this month", "is_elevator": "Elevator (vs. escalator)",
    "third_party": "Run by a third party, not NYCT", "borough_code": "Borough", "target_month_of_year": "Month of the year",
}


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    table = F.build(F.load_availability(pd.read_csv(ROOT / "data/mta/availability.csv.gz")),
                    F.load_inventory(pd.read_csv(ROOT / "data/mta/inventory.csv.gz")))
    sources = json.loads((ROOT / "data/mta/sources.json").read_text())
    metrics = {"data": {k: {"title": v["title"], "page": v["page"], "fetched_utc": v["fetched_utc"]} for k, v in sources.items()},
               "latest_month": str(table["month"].max()),
               "labels": {"primary": f"24-hour availability below {F.BAD_AVAILABILITY:.0%} next month (out roughly 3+ days)",
                          "secondary": f"{F.MANY_BREAKDOWNS}+ unscheduled outages next month"},
               "inspection_budget": f"top {TOP_SHARE:.0%} of machines each month"}

    model, metrics["primary"], te, st = train_one(table, "y_bad")
    _, metrics["secondary"], _, _ = train_one(table, "y_breakdowns")

    imp = permutation_importance(model, te[F.FEATURES], te["y_bad"].to_numpy().astype(int))
    imp["label"] = imp["feature"].map(LABELS)
    imp["drop_in_avg_precision"] = imp["drop_in_avg_precision"].round(4)
    imp.to_csv(OUT / "importance.csv", index=False)

    # Score the most recent month with a model refit on every labeled month, for a dated risk list.
    lab = table[table["y_bad"].notna()]
    final = XGBClassifier(**{**PARAMS, "n_estimators": metrics["primary"]["trees"], "early_stopping_rounds": None})
    final.fit(lab[F.FEATURES], lab["y_bad"], verbose=False)
    final.save_model(OUT / "uplift_mta_model.json")
    latest = table[table["month"] == table["month"].max()].copy()
    latest["risk"] = final.predict_proba(latest[F.FEATURES])[:, 1].round(3)
    latest = latest.sort_values("risk", ascending=False)
    latest[["code", "equipment_type", "complex", "month", "target_month", "avail", "unscheduled", "bad_months_12", "risk"]] \
        .rename(columns={"month": "data_month", "target_month": "predicted_month", "complex": "station_complex_mrn",
                         "avail": "availability_data_month", "unscheduled": "breakdowns_data_month"}) \
        .to_csv(OUT / "risk_latest.csv", index=False)

    (OUT / "metrics.json").write_text(json.dumps(metrics, indent=2) + "\n")
    charts(metrics)
    p = metrics["primary"]["test"]
    print(json.dumps({k: p[k] for k in p}, indent=1))
    print(json.dumps(metrics["secondary"]["test"]["model"]), json.dumps(metrics["secondary"]["test"]["past_year"]))


if __name__ == "__main__":
    main()
