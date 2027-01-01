# UpLift

Model that predicts elevator and escalator failures a month ahead (XGBoost), from the Equitech Futures CTI 2026 cohort, now trained and tested on the MTA's real records, plus a real-world SEPTA elevator outage log and Elevator Watch, a static page that shows it (`elevator-watch/`, served by GitHub Pages from `main`).

## Commands
- `python3 -m unittest discover tests`: tests for the outage logger, the MTA feature builder (including a no-leakage check) and the README's real-data numbers. Run after changing `scripts/`.
- `python3 scripts/fetch_mta.py`: refresh the MTA snapshots in `data/mta/` (needs data.ny.gov). `python3 scripts/train_mta.py`: rebuild `outputs/mta/` from them (about 15 seconds, repeatable). If the numbers change, run `python3 scripts/uncertainty_mta.py` (error ranges and calibration, about 40 seconds) and update the README's real-data section in the same commit.
- `python3 scripts/log_septa_elevators.py`: standard library only. The `septa-elevator-log` workflow runs it on a schedule and commits to `data/septa-elevator/`, so pull before you push.
- `node --test elevator-watch/tests/*.test.js`: Elevator Watch logic, the real log, EN/ES parity and copy rules. Run after changing `elevator-watch/`.
- `python3 scripts/scorecard.py check|run|backtest`: UpLift's public forecast record (`scorecard/`). The `forecast-record` workflow runs it daily and commits to `scorecard/data/`. `node --test scorecard/tests/*.test.js` tests the page.
- `node .github/a11y/axe-check.mjs`: accessibility check (WCAG 2.2 AA) on Elevator Watch and the scorecard; runs on every pull request.
- Notebooks: `pip install -r requirements.txt`, then run `notebooks/` 01 to 06 in order.

## Rules
- Elevator Watch: every string in `elevator-watch/i18n.js` in English and Spanish; logic in `core.js` (pure, tested), DOM in `app.js`; colors only from the legal pairings in `styles.css`. Durations are always ranges, and the page must say how far apart checks really are. No new outside hosts without updating the CSP.
- Two models live here. `outputs/mta/` is trained and tested on real MTA data, split by time (train to 2022, tune on 2023, test from 2024); never tune on the test months, and always report it next to the two no-model rules. The notebooks and `outputs/*.png|pkl` are the synthetic prototype: every metric and chart from them must say it is synthetic.
- Never edit or refile anything in `scorecard/data/forecasts/` or `results/`, and never change the scoring rules in `scripts/scorecard.py` for months already filed. Always show the two simple rules beside UpLift, misses included, and name no winner before six months are scored.
- Don't claim UpLift works for SEPTA until it has been tested on SEPTA data.
- `outputs/*.pkl` were saved with scikit-learn 1.8.0, which is pinned in `requirements.txt`. Only load pickles this project made; pickle files can run code when loaded.
- Never edit the outage log by hand. It is a record of what SEPTA's feed reported.
- Every statistic in the README and docs needs a citation.
- Use identity-first language: "Disabled riders", "Disabled people". Never "people with disabilities", except in official names and cited titles.
- Don't commit `__pycache__/` or `.ipynb_checkpoints/`.

## Before you say it's done
- A Stop hook (`.claude/hooks/tests-before-done.sh`) runs the tests when files have changed, and sends you back if they fail.
- Show proof: the command you ran and its output, or a screenshot of the page. "All tests pass" isn't enough by itself.
- Ask the `change-reviewer` agent to review the diff before you open a pull request.
