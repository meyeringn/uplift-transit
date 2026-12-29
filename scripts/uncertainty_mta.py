"""How sure are UpLift's real-data results? Error ranges and a calibration check.

Retrains the model exactly as train_mta.py does, then:

1. Error ranges. Resamples whole machines (not rows) 2,000 times, because one machine's
   months are related and counting them as independent would make the ranges too narrow.
   Each pass scores the model and both no-model rules on the same machines, so the gap
   between them gets its own range. A gap whose range stays above zero is a real edge
   on these test months. The ranges don't cover how the result might change in other years.
2. Calibration. When the model says 20%, does a long outage happen about 20% of the time?

Writes outputs/mta/uncertainty.json. The README's numbers are checked against it.

    python3 scripts/uncertainty_mta.py
"""
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.metrics import average_precision_score, roc_auc_score

sys.path.insert(0, str(Path(__file__).resolve().parent))
import mta_features as F  # noqa: E402
import train_mta as T  # noqa: E402

REPS = 2000
BINS = [0, 0.02, 0.05, 0.10, 0.20, 0.40, 1.0]


def flags(df, score, share=T.TOP_SHARE):
    """The riskiest `share` of machines each month, chosen the way train_mta.capture_at_top does."""
    g = pd.DataFrame({"m": df["target_month"].astype(str).to_numpy(), "s": score}).groupby("m")["s"]
    return (g.rank(ascending=False, method="first") <= np.ceil(g.transform("size") * share)).to_numpy()


def measure(y, score, flagged, w):
    return (roc_auc_score(y, score, sample_weight=w), average_precision_score(y, score, sample_weight=w),
            (w * y * flagged).sum() / (w * y).sum())


def bootstrap(machine, y, scores, flagged, reps=REPS, seed=T.SEED):
    """{name: array(reps, 3)} for AUC-ROC, average precision and share caught, resampling whole machines."""
    rng = np.random.default_rng(seed)
    codes, idx = np.unique(machine, return_inverse=True)
    out = {k: np.empty((reps, 3)) for k in scores}
    for r in range(reps):
        w = np.bincount(rng.integers(0, len(codes), len(codes)), minlength=len(codes))[idx].astype(float)
        keep = w > 0
        for k in scores:
            out[k][r] = measure(y[keep], scores[k][keep], flagged[k][keep], w[keep])
    return out


def interval(a):
    lo, hi = np.percentile(a, [2.5, 97.5])
    return [round(float(lo), 3), round(float(hi), 3)]


def calibration(y, p, bins=BINS):
    b = np.clip(np.digitize(p, bins) - 1, 0, len(bins) - 2)
    rows = [{"from": bins[i], "to": bins[i + 1], "rows": int((b == i).sum()), "predicted": round(float(p[b == i].mean()), 3),
             "actual": round(float(y[b == i].mean()), 3)} for i in range(len(bins) - 1) if (b == i).any()]
    base = y.mean()
    return {"mean_predicted": round(float(p.mean()), 3), "actual_rate": round(float(base), 3),
            "brier": round(float(((p - y) ** 2).mean()), 4), "brier_always_guess_average": round(float(base * (1 - base)), 4), "bins": rows}


def compare(te, y, scores):
    names = ("auc_roc", "avg_precision", "recall_top10")
    flagged = {k: flags(te, s) for k, s in scores.items()}
    boot = bootstrap(te["code"].to_numpy(), y, scores, flagged)
    ones = np.ones(len(y))
    point = {k: measure(y, scores[k], flagged[k], ones) for k in scores}
    out = {"rows": len(y), "machines": int(te["code"].nunique()), "ranges": {}, "model_minus_rule": {}}
    for k in scores:
        out["ranges"][k] = {n: {"value": round(float(point[k][i]), 3), "range95": interval(boot[k][:, i])} for i, n in enumerate(names)}
        if k != "model":
            out["model_minus_rule"][k] = {n: {"value": round(float(point["model"][i] - point[k][i]), 3),
                                              "range95": interval(boot["model"][:, i] - boot[k][:, i])} for i, n in enumerate(names)}
    return out


def main():
    table = F.build(F.load_availability(pd.read_csv(T.ROOT / "data/mta/availability.csv.gz")),
                    F.load_inventory(pd.read_csv(T.ROOT / "data/mta/inventory.csv.gz")))
    _, _, te, p = T.train_one(table, "y_bad")
    y = te["y_bad"].to_numpy().astype(int)
    scores = {"model": p.astype(float), **T.baselines(te)}
    fine = (te["avail"] >= F.BAD_AVAILABILITY).to_numpy()
    out = {"method": f"{REPS} resamples of whole machines, 95% percentile ranges, seed {T.SEED}",
           "all_machines": compare(te, y, scores),
           "running_fine_this_month": compare(te[fine], y[fine], {k: s[fine] for k, s in scores.items()}),
           "calibration": calibration(y, scores["model"])}
    (T.OUT / "uncertainty.json").write_text(json.dumps(out, indent=2) + "\n")
    print(json.dumps(out, indent=1))


if __name__ == "__main__":
    main()
