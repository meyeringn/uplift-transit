// On the Record: pure logic, no DOM or network, so it can be tested with `node --test`.
// Scores are worked out in Python (scripts/scorecard.py). This file only arranges them for reading.
(function (root) {
  'use strict';
  const METHODS = ['uplift', 'past_year', 'last_month'];
  const yes = (v) => v === 'yes';

  // Every long outage in a scored month, and which methods had flagged that machine.
  // Caught by most methods first, so the ones everybody missed gather at the end.
  function longOutages(forecast, results) {
    const out = new Set(results.filter((r) => yes(r.long_outage)).map((r) => r.code));
    return forecast.filter((r) => out.has(r.code))
      .map((r) => ({ code: r.code, isNew: yes(r.running_fine), hits: Object.fromEntries(METHODS.map((m) => [m, yes(r[`flag_${m}`])])) }))
      .sort((a, b) => METHODS.filter((m) => b.hits[m]).length - METHODS.filter((m) => a.hits[m]).length || Number(b.hits.uplift) - Number(a.hits.uplift));
  }

  // UpLift against the better of the two simple rules.
  function standing(totals, needed) {
    if (!totals) return { state: 'none' };
    const rule = Math.max(totals.past_year.caught, totals.last_month.caught);
    const lead = totals.uplift.caught - rule;
    return { state: totals.months < needed ? 'early' : lead > 0 ? 'ahead' : lead < 0 ? 'behind' : 'tied', rule, lead };
  }

  // The machines UpLift flagged, with names people use and the result if there is one.
  function flagged(forecast, machines, results, type) {
    const name = new Map(machines.map((m) => [m.code, m]));
    const res = new Map((results || []).map((r) => [r.code, r]));
    return forecast.filter((r) => yes(r.flag_uplift) && (!type || r.type === type)).map((r) => {
      const n = name.get(r.code) || {}, x = res.get(r.code);
      return { rank: Number(r.rank), code: r.code, type: r.type, borough: r.borough, station: n.station || r.station, place: n.place || '',
        score: Math.round(Number(r.risk) * 100), alreadyDown: r.running_fine === 'no',
        result: !results ? null : x ? { long: yes(x.long_outage), up: Math.floor(Number(x.availability) * 100) } : { missing: true } };
    });
  }

  const api = { METHODS, longOutages, standing, flagged };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SCCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
