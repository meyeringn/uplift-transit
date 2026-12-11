"""Turn the MTA's monthly elevator and escalator records into a prediction table.

One row per machine per month t. Features use only what was published for months
up to and including t. The label is about month t+1, so nothing from the future
leaks into the features. Pure pandas, no network; tested in tests/test_mta_features.py.

Label (primary): the machine's 24-hour availability in month t+1 is below 90%,
which means it was out of service for roughly three days or more that month.
Label (secondary): three or more unscheduled outages in month t+1.
"""
import numpy as np
import pandas as pd

BAD_AVAILABILITY = 0.90
MANY_BREAKDOWNS = 3

RENAME = {
    "Month": "month", "Borough": "borough", "Equipment Type": "equipment_type",
    "Equipment Code": "code", "Managed By": "managed_by", "Total Outages": "outages",
    "Scheduled Outages": "scheduled", "Unscheduled Outages": "unscheduled",
    "Entrapments": "entrapments", "Time Since Major Improvement": "since_improvement",
    "AM Peak Availability": "am", "PM Peak Availability": "pm", "24-Hour Availability": "avail",
    "Station Complex MRN": "complex",
}

# The model sees exactly these columns, in this order.
FEATURES = [
    "is_elevator", "third_party", "borough_code", "target_month_of_year",
    "unscheduled", "scheduled", "entrapments", "avail", "am", "pm", "since_improvement",
    "unsched_mean_3", "unsched_mean_6", "unsched_mean_12",
    "avail_mean_3", "avail_mean_6", "avail_mean_12", "avail_min_12",
    "bad_months_12", "months_since_bad", "avail_vs_12", "months_observed",
    "age_years", "exposed_to_weather", "street_access",
    "complex_bad_share",
]
BOROUGHS = ["Bronx", "Brooklyn", "Manhattan", "Queens", "Staten Island"]


def load_availability(df):
    """Clean the availability table: one row per machine per month, sorted."""
    d = df.rename(columns=RENAME)[list(RENAME.values())].copy()
    d["month"] = pd.to_datetime(d["month"]).dt.to_period("M")
    for c in ["outages", "scheduled", "unscheduled", "entrapments", "since_improvement", "am", "pm", "avail"]:
        d[c] = pd.to_numeric(d[c], errors="coerce")
    d = d.drop_duplicates(["code", "month"], keep="last")
    return d.sort_values(["code", "month"]).reset_index(drop=True)


def load_inventory(df):
    """Installation date and setting for each machine. This is today's snapshot,
    so it only supplies facts that don't change month to month."""
    inv = pd.DataFrame({
        "code": df["Equipment Code"],
        "installed": pd.to_datetime(df["Latest Installation Date"].fillna(df["Original Installation Date"]), errors="coerce"),
        "exposed_to_weather": (df["Exposed to Weather"].astype(str).str.upper() == "YES").astype(int),
        "street_access": (df["Street Access"].astype(str).str.upper() == "YES").astype(int),
    })
    return inv.drop_duplicates("code")


def _months_since_bad(bad):
    """For each month, how many months since the last bad month (inclusive of this one).
    0 means this month was bad; NaN means no bad month yet in this machine's record."""
    out, last = [], None
    for i, b in enumerate(bad):
        if b:
            last = i
        out.append(np.nan if last is None else i - last)
    return out


def build(avail_df, inv_df=None):
    """Return the prediction table: FEATURES, labels, and ids (code, month, target_month)."""
    d = avail_df.copy()
    g = d.groupby("code", sort=False)
    d["is_elevator"] = (d["equipment_type"] == "Elevator").astype(int)
    d["third_party"] = (d["managed_by"] != "NYCT").astype(int)
    d["borough_code"] = d["borough"].map({b: i for i, b in enumerate(BOROUGHS)}).fillna(-1).astype(int)
    d["bad"] = (d["avail"] < BAD_AVAILABILITY).astype(float).where(d["avail"].notna())

    # Rolling windows end at month t (they include t, never t+1).
    for w in (3, 6, 12):
        d[f"unsched_mean_{w}"] = g["unscheduled"].transform(lambda s: s.rolling(w, min_periods=1).mean())
        d[f"avail_mean_{w}"] = g["avail"].transform(lambda s: s.rolling(w, min_periods=1).mean())
    d["avail_min_12"] = g["avail"].transform(lambda s: s.rolling(12, min_periods=1).min())
    d["bad_months_12"] = g["bad"].transform(lambda s: s.rolling(12, min_periods=1).sum())
    d["months_since_bad"] = g["bad"].transform(lambda s: pd.Series(_months_since_bad(s.fillna(0).astype(bool).tolist()), index=s.index))
    d["avail_vs_12"] = d["avail"] - d["avail_mean_12"]
    d["months_observed"] = g.cumcount() + 1

    # Share of the other machines in the same station complex that were bad in month t.
    cb = d.groupby(["complex", "month"])["bad"].agg(["sum", "count"]).reset_index()
    d = d.merge(cb, on=["complex", "month"], how="left")
    others = (d["count"] - d["bad"].notna().astype(int)).clip(lower=0)
    d["complex_bad_share"] = ((d["sum"] - d["bad"].fillna(0)) / others).where(others > 0)
    d = d.drop(columns=["sum", "count"])

    if inv_df is not None:
        d = d.merge(inv_df, on="code", how="left")
        start = d["month"].dt.to_timestamp()
        d["age_years"] = ((start - d["installed"]).dt.days / 365.25).where(lambda a: a >= 0)
    else:
        d["age_years"] = np.nan
        d["exposed_to_weather"] = np.nan
        d["street_access"] = np.nan

    # Labels come from the NEXT row, only when it is exactly the next calendar month.
    g = d.groupby("code", sort=False)
    nxt_month = g["month"].shift(-1)
    d["target_month"] = d["month"] + 1
    ok = nxt_month == d["target_month"]
    nxt_avail = g["avail"].shift(-1)
    nxt_unsched = g["unscheduled"].shift(-1)
    d["y_bad"] = (nxt_avail < BAD_AVAILABILITY).astype(float).where(ok & nxt_avail.notna())
    d["y_breakdowns"] = (nxt_unsched >= MANY_BREAKDOWNS).astype(float).where(ok & nxt_unsched.notna())
    d["target_month_of_year"] = d["target_month"].dt.month
    return d[["code", "month", "target_month", "equipment_type", "complex"] + FEATURES + ["y_bad", "y_breakdowns"]]
