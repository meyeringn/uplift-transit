# UpLift

Model that predicts SEPTA elevator and escalator failures 30 days ahead (XGBoost), from the Equitech Futures CTI 2026 cohort, plus a real-world SEPTA elevator outage log and Elevator Watch, a static page that shows it (`elevator-watch/`, served by GitHub Pages from `main`).

## Commands
- `python3 -m unittest discover tests`: tests for the outage logger. Run after changing `scripts/`.
- `python3 scripts/log_septa_elevators.py`: standard library only. The `septa-elevator-log` workflow runs it on a schedule and commits to `data/septa-elevator/`, so pull before you push.
- `node --test elevator-watch/tests/*.test.js`: Elevator Watch logic, the real log, EN/ES parity and copy rules. Run after changing `elevator-watch/`.
- `node .github/a11y/axe-check.mjs`: accessibility check (WCAG 2.2 AA) on Elevator Watch; runs on every pull request.
- Notebooks: `pip install -r requirements.txt`, then run `notebooks/` 01 to 06 in order.

## Rules
- Elevator Watch: every string in `elevator-watch/i18n.js` in English and Spanish; logic in `core.js` (pure, tested), DOM in `app.js`; colors only from the legal pairings in `styles.css`. Durations are always ranges, and the page must say how far apart checks really are. No new outside hosts without updating the CSP.
- The model is trained on synthetic data. Every metric and chart must say so until real outage data replaces it.
- `outputs/*.pkl` were saved with scikit-learn 1.8.0, which is pinned in `requirements.txt`. Only load pickles this project made; pickle files can run code when loaded.
- Never edit the outage log by hand. It is a record of what SEPTA's feed reported.
- Every statistic in the README and docs needs a citation.
- Use identity-first language: "Disabled riders", "Disabled people". Never "people with disabilities", except in official names and cited titles.
- Don't commit `__pycache__/` or `.ipynb_checkpoints/`.
