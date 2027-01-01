# UpLift

[![Model tests](https://github.com/meyeringn/uplift-transit/actions/workflows/mta-model.yml/badge.svg)](https://github.com/meyeringn/uplift-transit/actions/workflows/mta-model.yml) [![Elevator Watch tests](https://github.com/meyeringn/uplift-transit/actions/workflows/elevator-watch.yml/badge.svg)](https://github.com/meyeringn/uplift-transit/actions/workflows/elevator-watch.yml) [![Accessibility check](https://github.com/meyeringn/uplift-transit/actions/workflows/accessibility.yml/badge.svg)](https://github.com/meyeringn/uplift-transit/actions/workflows/accessibility.yml) [![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/meyeringn/uplift-transit/badge)](https://scorecard.dev/viewer/?uri=github.com/meyeringn/uplift-transit) [![License](https://img.shields.io/github/license/meyeringn/uplift-transit)](LICENSE.md) [![Latest release](https://img.shields.io/github/v/release/meyeringn/uplift-transit?label=release)](https://github.com/meyeringn/uplift-transit/releases/latest)

### Predicting Transit Accessibility Failures Before They Strand a Rider

[![Status](https://img.shields.io/badge/status-tested%20on%20real%20MTA%20data-green)](https://github.com/meyeringn/uplift-transit)
[![Domain](https://img.shields.io/badge/domain-transit%20equity%20%7C%20disability%20justice-blue)](https://github.com/meyeringn/uplift-transit)
[![Algorithm](https://img.shields.io/badge/algorithm-XGBoost%20supervised%20classification-green)](https://github.com/meyeringn/uplift-transit)
[![Author](https://img.shields.io/badge/author-Nico%20Meyering%2C%20MPA-lightgrey)](https://www.linkedin.com/in/nicolasmeyering)

-----

## The Problem

I am a Disabled transit rider in Philadelphia. I depend on SEPTA elevators to reach platforms I cannot get to by stairs.

On more than one occasion, I have shown up at a station — sometimes running late, sometimes in the rain — and found the elevator out of service. No warning. No reroute. Just a sign taped to a gate.

That is not a Philadelphia problem. It is not even an American problem.

- **3.6 million** Disabled Americans whose disabilities affect travel do not leave their homes. Broken accessibility equipment is a direct contributor.
- The MTA in New York City has elevators at only **23% of its subway stations** — and those elevators break down regularly.
- A 2024 international review covering 34 studies found that physical infrastructure failure is one of the most consistently reported barriers to transit use for Disabled people, across every region studied.

Right now, transit agencies fix elevators and escalators **after they break**. A maintenance team responds to a failure report. By then, a Disabled rider has already been stranded.

**UpLift changes that.**

-----

## What It Does

UpLift is a supervised machine learning model that predicts which elevators, escalators, and platform lifts are likely to fail in the next **30 days** — so maintenance teams can act before the breakdown happens, not after.

Think of it like a **credit score for mechanical equipment**. A credit score synthesizes dozens of financial signals — payment history, utilization, age of accounts — into one number that predicts the likelihood of default. UpLift does the same with maintenance signals: equipment age, usage load, weather exposure, time since last service.

The output is one probability score per unit (0.00–1.00). The maintenance team receives a ranked list of at-risk equipment and uses it to schedule proactive service calls. Riders can optionally receive alerts through existing transit apps.

-----

## Trained and Tested on Real MTA Data (December 2026)

UpLift now learns from **real records**: the MTA's own monthly figures for every New York City subway elevator and escalator, January 2015 to 2026-10 ([MTA NYCT Subway Elevator and Escalator Availability](https://data.ny.gov/d/rc78-7x78), 84,474 machine-months), joined to the MTA's [asset inventory](https://data.ny.gov/d/94fv-bak7) for installation dates and setting.

**The question it answers:** using only what was published through this month, which machines will be out of service for roughly three days or more next month (24-hour availability under 90%)?

**How it was tested:** trained on target months up to December 2022, tuned on 2023, and tested on 2024-01 to 2026-10: 21,415 machine-months the model never saw. In the test months, 5% of machine-months had a long outage. The model is compared with two rules an agency could use today with no model at all.

|Test months, real MTA data                                        |UpLift model|Rule: bad months in the past year|Rule: availability last month|
|------------------------------------------------------------------|-----------:|-------------------------------:|---------------------------:|
|AUC-ROC (0.5 = coin flip)                                         |0.849|0.820|0.774|
|Average precision                                                 |0.446|0.349|0.396|
|Long outages caught by checking the riskiest 10% each month       |56%|50%|53%|
|Machines running fine this month: AUC-ROC / average precision     |0.774 / 0.132|0.741 / 0.100|0.651 / 0.074|

**What that means, plainly:**

- The model beats both rules on every measure, but **modestly**. A lot of the warning is already in a machine's recent availability, and a simple rule picks that up.
- The case that matters most for riders is a machine that is **working now and goes down next month** (3% of those machine-months). There the model's average precision is 0.13, against 0.10 for the best rule. That is better, but it is not yet a reliable early warning on its own.
- The strongest signals are **time since the machine's last major improvement** and **evening-rush availability**.
- **The edge is small, but it isn't luck.** We resampled the 698 test machines 2,000 times. The model stayed ahead of both rules on every measure (table below).
- **Its percentages run high.** Across the test months it predicted a 7.9% average risk, and 4.8% happened. Use it to rank machines, not as a literal chance of failure.
- On a second question, three or more breakdowns next month, the model scores AUC-ROC 0.896 against 0.860 for the best rule (a machine's 12-month breakdown average).

**How sure are we?** Each range covers 95% of the resamples. A lead whose whole range is above zero held up.

|UpLift's lead over each rule                             |Over "bad months in the past year"|Over "availability last month"|
|---------------------------------------------------------|---------------------------------:|-----------------------------:|
|AUC-ROC                                                  |+0.029 (0.019 to 0.040)|+0.075 (0.059 to 0.092)|
|Average precision                                        |+0.096 (0.070 to 0.124)|+0.050 (0.026 to 0.070)|
|Long outages caught in the riskiest 10%, in points       |+6.0 (3.7 to 8.6)|+3.3 (0.2 to 6.0)|
|Machines running fine this month: average precision      |+0.032 (0.018 to 0.044)|+0.058 (0.033 to 0.083)|

These ranges show how much the result depends on which machines were tested. They can't show how the model would do in a different year or on SEPTA. Code: `scripts/uncertainty_mta.py`. Results: `outputs/mta/uncertainty.json`.

![Bar chart: flagging the riskiest 10% of MTA elevators and escalators each month catches 56% of next month's long outages with the UpLift model, 50% with a rule based on bad months in the past year, and 53% with a rule based on last month's availability. Test months 2024-01 to 2026-10.](outputs/mta/uplift%20mta%20capture.png)

![Bar chart of the ten signals the model leans on most in the test months, led by time since the last major improvement, evening-rush availability, this month's availability and the 12-month average availability.](outputs/mta/uplift%20mta%20importance.png)

### On the record: forecasts filed first, then scored

**[See the record](https://meyeringn.github.io/uplift-transit/scorecard/).** Each month UpLift files a list of the machines it expects to have a long outage, and scores it when the MTA publishes the real numbers. The two no-model rules are scored beside it.

**First result, November 2026:** UpLift caught **19 of 37** long outages. The two rules caught **18 each**. Among the 21 outages that hit machines that had been running fine, UpLift caught 4 and the rules caught 6 and 3. One month is far too few to call, so no winner is named before six are scored.

- The November list was public in this repo at 12:29 UTC on December 11, 2026. The MTA updated its data at 16:18 UTC that day.
- The MTA publishes around the 11th of the next month, so a next-month forecast always lands partway through that month. From January 2027, UpLift forecasts **two months out**, so each list is filed before its month begins. That is harder: on the 2024 to 2026 test months, checking the riskiest 10% caught 50% of long outages, against 48% for the best rule ([numbers](outputs/mta/two_months_ahead.json)).
- Filed lists are never edited. Each one's SHA-256 is stored, and a test checks it. Rules and code: `scripts/scorecard.py`.

**What it does not do yet:**

- **It has not been tested on SEPTA.** SEPTA does not publish a month-by-month record for each machine, and this repo's own SEPTA log only began on November 30, 2026. That is far too short to test a model against. Issue #6 stays open for this.
- The inventory is the MTA's current list, so a machine that was replaced gets its newest installation date, and about 30% of machine-months have no installation date at all.
- The data is monthly. It can flag a risky month, not a day.
- Planned work counts as an outage here. For a rider standing at a closed elevator, it is one.

**Run it:** `python3 scripts/fetch_mta.py` refreshes the snapshots in `data/mta/` (the date is in `data/mta/sources.json`). `python3 scripts/train_mta.py` rebuilds everything in `outputs/mta/`: `metrics.json`, `importance.csv`, the two charts, the model in XGBoost's own JSON format (no pickle), and `risk_latest.csv`, which ranks every machine for the month after the latest published data. The run is repeatable: the same snapshot gives the same numbers. Feature code: `scripts/mta_features.py`, tested in `tests/test_mta_features.py`, including a check that no feature can see the month it predicts.

-----

## Original Prototype (Synthetic Data)

> **This was the first version, built on synthetic data before the real-data model above. It is kept so the design can be compared. Every number in this section is from synthetic data.**

The complete pipeline runs end-to-end across three notebooks:

|Stage                      |Notebook                            |Output                                          |
|---------------------------|------------------------------------|------------------------------------------------|
|Data generation & EDA      |`01_data_generation_eda.ipynb`      |Dataset + 2 chart files                         |
|Preprocessing & SMOTE      |`02_preprocessing_smote.ipynb`      |Balanced training arrays                        |
|Model training & evaluation|`03_model_training_evaluation.ipynb`|Trained model + risk scores + performance charts|

**Pipeline results on synthetic holdout data:**

|Metric            |Value      |Notes                                                        |
|------------------|-----------|-------------------------------------------------------------|
|AUC-ROC           |0.663      |Meaningful signal above random baseline (0.50)               |
|F2-Score          |0.516      |Primary metric — weights recall twice as heavily as precision|
|Recall on failures|65%        |Catching 65% of real outages before they happen              |
|Units flagged     |742 / 2,000|Tiered into Monitor / Elevated / High / Critical             |

-----

## Real SEPTA Outage Data (collecting since November 30, 2026)

UpLift now records **real elevator outages** from SEPTA's public elevator outage API, which needs no key but keeps no history. A GitHub workflow (`.github/workflows/septa-elevator-log.yml`) is scheduled to check the feed every 30 minutes and turns each snapshot into outage episodes. **In practice GitHub runs it far less often:** 24 runs from November 30 to December 10, 2026, about every 10 hours ([run history](https://github.com/meyeringn/uplift-transit/actions/workflows/septa-elevator-log.yml)). GitHub delays scheduled workflows when its servers are busy, so outages shorter than the gap between runs can be missed, and every duration in this log is a range.

- `data/septa-elevator/outages.csv` has one row per outage: line, station, elevator, SEPTA's access message, when it was first seen out, and when it was seen back in service.
- `data/septa-elevator/coverage.csv` gets a daily check-in row, so gaps in logging are visible.

**How to read the timestamps:** the logger commits only when an outage starts, ends or changes wording, plus once a day. So the true return-to-service time falls between `last_confirmed_out_utc` and `resolved_seen_utc`. Outages already in progress at the first check (9, on November 30, 2026) are marked `out_before_logging_began = yes`, because their real start times are unknown.

**Why this matters:** the model above learned from New York's records, and it hasn't been tested on SEPTA's. After a few months, this log will give real outage frequency and duration for every SEPTA elevator. That's the outcome label UpLift needs to train and test on SEPTA's elevators, and the evidence advocates need to show which stations strand Disabled riders most often.

[![A red tiled wall with three closed steel elevator doors, each with a paper notice taped to it, under the words: Elevator Watch. Which SEPTA elevators are out right now, and which keep breaking?](elevator-watch/og-image.png)](https://meyeringn.github.io/uplift-transit/elevator-watch/)

**See it: [Elevator Watch](https://meyeringn.github.io/uplift-transit/elevator-watch/)** shows which elevators were out at the last check, outages by line and station, elevators that failed more than once, and every outage logged, in English and Spanish. It reads the two CSV files above straight from this repository, so it updates every time the logger commits. Code: `elevator-watch/`. Tests: `node --test elevator-watch/tests/*.test.js`.

Run it yourself: `python3 scripts/log_septa_elevators.py`. Tests: `python3 -m unittest discover tests`.

-----

## Pipeline Outputs

### Exploratory Data Analysis

![EDA Charts](outputs/uplift%20eda%20charts.png)

*Outage rates by equipment type, agency, age distribution, prior outage history, inspection scores, and transfer hub status.*

### Feature Correlation Matrix

![Correlation Matrix](outputs/uplift%20correlation%20matrix.png)

*Numeric feature correlations — equipment age and prior outages show strongest association with 30-day failure.*

### SMOTE Class Balancing

![SMOTE Balance](outputs/uplift%20smote%20balance.png)

*Class balance before and after SMOTE oversampling — applied to training set only to preserve holdout integrity.*

### Confusion Matrix

![Confusion Matrix](outputs/uplift%20confusion%20matrix.png)

*Evaluated at decision threshold = 0.30. False negatives (missed failures) are the costlier error — a Disabled rider stranded is not recoverable the way a wasted service call is.*

### Precision-Recall & ROC Curves

![Performance Curves](outputs/uplift%20performance%20curves.png)

*Operating threshold marked at 0.30. Agencies can shift this threshold based on their own budget and legal risk tolerance.*

### Feature Importance

![Feature Importance](outputs/uplift%20shap%20summary.png)

*Permutation importance on holdout set. Equipment age and prior unplanned outages are the strongest predictors. Weather exposure (avg monthly temp) ranks third — consistent with known seasonal maintenance patterns.*

-----

## Model Design

**Algorithm:** XGBoost (eXtreme Gradient Boosting — supervised binary classification)
**Prediction window:** 30-day forward failure probability
**Unit of analysis:** Individual piece of accessibility equipment (elevator, escalator, platform lift)

### Inputs (X) — What the Model Learns From

|Feature                              |Description                            |
|-------------------------------------|---------------------------------------|
|Equipment type                       |Elevator, escalator, or platform lift  |
|Equipment age                        |Years since installation               |
|Manufacturer & model                 |Encoded categorical                    |
|Days since last scheduled maintenance|Recency of service                     |
|Unplanned outages (prior 12 months)  |Historical failure rate                |
|Total usage load                     |Estimated daily trips × days in service|
|Days since last parts replacement    |Component-level recency                |
|Most recent inspection score         |Agency inspection record               |
|Average monthly temperature          |NOAA weather data by station location  |
|Station average daily ridership      |Demand/stress proxy                    |
|Floors served                        |Mechanical complexity                  |
|Transfer hub status                  |Binary: major hub or not               |

### Label (Y) — What the Model Predicts

Binary: **1** = unplanned outage within the next 30 days / **0** = no outage

Labels are derived from official agency outage logs, matched to equipment ID by timestamp. Each training example represents one piece of equipment over one 30-day rolling window.

-----

## The Two Errors — and Why They Are Not Equal

Every prediction model makes two kinds of mistakes. UpLift’s design is shaped by a deliberate asymmetric cost judgment.

|Error Type        |What Happens                                        |Cost                                                                                                                                |
|------------------|----------------------------------------------------|------------------------------------------------------------------------------------------------------------------------------------|
|**False Positive**|We flag equipment as at-risk. It does not break.    |Wasted service call: ~$500–$2,000. Recoverable. No one is harmed.                                                                   |
|**False Negative**|We miss a failure. Equipment breaks without warning.|A Disabled rider is stranded. Repeated patterns trigger ADA enforcement. Settlements have reached nine figures. **Not recoverable.**|

> **A false negative is categorically worse than a false positive.** Every technical decision in UpLift — the decision threshold (0.30, not 0.50), class weighting, SMOTE oversampling, F2-Score as the headline metric — reflects that asymmetry explicitly.

-----

## Data Sources

|Dataset                                                         |Use                          |Access                                                                                                             |
|----------------------------------------------------------------|-----------------------------|-------------------------------------------------------------------------------------------------------------------|
|MTA NYC Subway Elevator & Escalator Availability (2015–present) |Primary training dataset     |[data.ny.gov](https://data.ny.gov/Transportation/MTA-Subway-Elevator-and-Escalator-Availability-Beg/rc78-7x78)     |
|MTA LIRR Elevator & Escalator Availability (2019–present)       |Supplemental training        |[data.ny.gov](https://data.ny.gov/Transportation/MTA-LIRR-Elevator-and-Escalator-Availability-Begin/9hjt-526f)     |
|MTA Metro-North Elevator & Escalator Availability (2021–present)|Supplemental training        |[data.ny.gov](https://data.ny.gov/Transportation/MTA-Metro-North-Elevator-and-Escalator-Availabilit/ax67-8386)     |
|MetroPT Dataset (Porto Metro, Portugal)                         |Cross-system validation      |[arXiv:2207.05466](https://doi.org/10.48550/arXiv.2207.05466)                                                      |
|NOAA Climate Data Online                                        |Weather enrichment by station|[ncei.noaa.gov](https://www.ncei.noaa.gov/cdo-web/)                                                                |
|SEPTA Elevator Outages API                                      |Philadelphia real-time feed  |[OpenDataPhilly](https://opendataphilly.org/datasets/septa-elevator-outages/)                                      |
|WMATA Elevator & Escalator Incidents API                        |DC Metro real-time feed      |[developer.wmata.com](https://developer.wmata.com)                                                                 |
|National Transit Database (NTD) 2022–2024                       |National maintenance baseline|[USDOT Open Data](https://datahub.transportation.gov/Public-Transit/2022-2024-NTD-Annual-Data-Breakdowns/amkt-4ehs)|

All datasets are publicly accessible. No proprietary data required.

-----

## Evaluation Design

**Training set:** 80% of synthetic dataset (SMOTE-balanced)
**Holdout set:** 20% — truly unseen, no hyperparameter tuning on holdout

**Primary metrics:**

- **F2-Score** (headline) — weights recall twice as heavily as precision; missing a real failure is twice as costly as a false alarm
- **AUC-ROC** — overall discriminative performance
- **Precision-Recall curve** — published per agency for threshold selection

-----

## Scaling Strategy

UpLift is designed to work for any transit system on earth, through four mechanisms:

1. **Standardized Feature Schema** — the 12 input variables are universal; every transit system tracks them in some form
1. **Transfer Learning** — train a strong base model on MTA NYC data; fine-tune locally for any new agency
1. **Federated Learning** — agencies share model parameters, not raw data; no agency needs to expose proprietary records
1. **Multi-System Data Consortium** — agencies contribute anonymized outage records in exchange for access to UpLift and its predictions

-----

## Looking For

- Transit agencies or civic tech collaborators interested in a real-data pilot
- Data engineers or ML practitioners interested in building this out
- Fellowship or funding opportunities to support development

-----

## Contact

**Nico Meyering, MPA**
Philadelphia, PA
[LinkedIn](https://www.linkedin.com/in/nicolasmeyering) · [meyeringn@gmail.com](mailto:meyeringn@gmail.com)

*Chairman, Philadelphia Mayor’s Commission on People with Disabilities*
*Executive Committee, Transit Forward Philadelphia*
*VP of Growth & Partnerships, Net Impact Philadelphia*

-----

## Key Citations

1. Bureau of Transportation Statistics. *Transportation Difficulties Keep Over Half a Million Disabled at Home.* <https://www.bts.gov/archive/publications/special_reports_and_issue_briefs/issue_briefs/number_03/entire>
1. TransitCenter. *Access Denied: Making the MTA Subway System Accessible to All New Yorkers.* 2019.
1. Veloso, B. et al. *The MetroPT Dataset for Predictive Maintenance.* arXiv, 2022. DOI: 10.48550/arXiv.2207.05466
1. Mwaka, C.R. et al. *Barriers and Facilitators of Public Transport Use Among People with Disabilities: A Scoping Review.* Frontiers in Rehabilitation Sciences, 2024.
1. DREDF. *ADA Topic Guide on Transit Equipment Maintenance.* <https://dredf.org/ADAtg/maint.shtml>

-----

*Developed through the Equitech Futures Civic Tech Institute, CTI 2026 Cohort · Philadelphia, PA*
