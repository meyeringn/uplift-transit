# Changelog

Notable changes to this project. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and each version matches a tag on [GitHub Releases](https://github.com/meyeringn/uplift-transit/releases).

## [Unreleased]

- Add On the Record (`scorecard/`): UpLift's monthly forecasts, filed before the MTA publishes and then scored in public next to two simple rules. The first one, November 2026, caught 19 of 37 long outages; the rules caught 18 each. A daily check scores and files new months.
- Add a two-months-ahead version of the model, so a forecast can be filed before its month begins.
- Download MTA data from the portal's supported API. Its older CSV export was switched off on December 22, 2026.
- Elevator Watch: a new look. Every elevator that is out is a shut door with a notice taped to it and a tally mark for each day the log can prove. A new chart shows every elevator in the log, day by day. Fonts are now self-hosted, so the page no longer contacts Google.
- Elevator Watch: say that the model is trained and tested on real MTA data and has not been tested on SEPTA. The page still said "synthetic data" after #12.
- Elevator Watch: "at least" durations now round down, so the page never claims more time than the log shows.
- Pin every GitHub Action to an exact commit, add an OpenSSF Scorecard check, a standard row of README badges, and this changelog.
- Add 95% ranges to the real-data results (`scripts/uncertainty_mta.py`). UpLift's lead over both no-model rules holds up on every measure.
- Correct the methodology: UpLift's scores are not calibrated probabilities. They run high, so use them to rank machines.
- Add a share image for Elevator Watch (#11, 2026-12-11)
- Train and test UpLift on real MTA elevator and escalator data (#12, 2026-12-11)
- Data workflow: run its push trigger on main only (#9, 2026-12-10)
- Add Elevator Watch: a public page for the SEPTA elevator outage log (#10, 2026-12-10)
- Start logging real SEPTA elevator outages (#7, 2026-11-30). It was scheduled every 30 minutes; GitHub ran it about every 10 hours in practice (see the README).

## [v0.1-design-memo] - 2026-05-25

Initial design memo, feature schema, data strategy, and equity framework. Implementation phase pending partner and funding.

[Unreleased]: https://github.com/meyeringn/uplift-transit/compare/v0.1-design-memo...HEAD
[v0.1-design-memo]: https://github.com/meyeringn/uplift-transit/releases/tag/v0.1-design-memo
