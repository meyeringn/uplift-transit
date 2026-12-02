# UpLift

Model that predicts SEPTA elevator and escalator failures 30 days ahead (XGBoost), from the Equitech Futures CTI 2026 cohort, plus a real-world SEPTA elevator outage log. No website.

## Commands
- `python3 -m unittest discover tests`: tests for the outage logger. Run after changing `scripts/`.
- `python3 scripts/log_septa_elevators.py`: standard library only. The `septa-elevator-log` workflow runs it on a schedule and commits to `data/septa-elevator/`, so pull before you push.
- Notebooks: `pip install -r requirements.txt`, then run `notebooks/` 01 to 06 in order.

## Rules
- The model is trained on synthetic data. Every metric and chart must say so until real outage data replaces it.
- `outputs/*.pkl` were saved with scikit-learn 1.8.0, which is pinned in `requirements.txt`. Only load pickles this project made; pickle files can run code when loaded.
- Never edit the outage log by hand. It is a record of what SEPTA's feed reported.
- Every statistic in the README and docs needs a citation.
- Use identity-first language: "Disabled riders", "Disabled people". Never "people with disabilities", except in official names and cited titles.
- Don't commit `__pycache__/` or `.ipynb_checkpoints/`.
