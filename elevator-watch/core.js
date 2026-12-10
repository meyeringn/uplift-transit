// Elevator Watch: pure logic, no DOM or network, so it can be tested with `node --test`.
// Reads UpLift's SEPTA elevator outage log (data/septa-elevator/*.csv) and works out
// what is out now, how long outages lasted, and which elevators fail again.
//
// Times are only as precise as the logger's checks. GitHub runs the logger far less
// often than its schedule asks, so every duration here is a range, never a single number.
(function (root) {
  'use strict';

  const HOUR = 3600 * 1000;

  // RFC 4180 CSV: quoted fields, doubled quotes, commas and newlines inside quotes.
  function parseCSV(text) {
    const rows = [];
    let row = [], field = '', i = 0, quoted = false;
    text = String(text).replace(/^﻿/, '');
    while (i < text.length) {
      const c = text[i];
      if (quoted) {
        if (c === '"' && text[i + 1] === '"') { field += '"'; i += 2; continue; }
        if (c === '"') { quoted = false; i++; continue; }
        field += c; i++; continue;
      }
      if (c === '"') { quoted = true; i++; continue; }
      if (c === ',') { row.push(field); field = ''; i++; continue; }
      if (c === '\r') { i++; continue; }
      if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; i++; continue; }
      field += c; i++;
    }
    if (field !== '' || row.length) { row.push(field); rows.push(row); }
    const [head, ...body] = rows.filter((r) => r.length && r.some((v) => v !== ''));
    if (!head) return [];
    return body.map((r) => Object.fromEntries(head.map((h, k) => [h, r[k] ?? ''])));
  }

  const t = (s) => (s ? Date.parse(s) : NaN);

  // One outage episode, with the bounds we can honestly claim.
  function episode(r) {
    const first = t(r.first_seen_utc);
    const last = t(r.last_confirmed_out_utc);
    const back = t(r.resolved_seen_utc);
    const open = r.status === 'open';
    const before = r.out_before_logging_began === 'yes';
    return {
      id: r.outage_id, line: r.line, station: r.station, elevator: r.elevator,
      message: r.message, alternateUrl: r.alternate_url,
      firstSeen: first, lastConfirmed: last, backSeen: open ? NaN : back,
      open, outBeforeLogging: before,
      // Seen out from first to last check: a floor on how long it lasted.
      minHours: Number.isFinite(last) && Number.isFinite(first) ? Math.max(0, (last - first) / HOUR) : 0,
      // Back by the resolving check: a ceiling, unless it was already out when logging began.
      maxHours: !open && !before && Number.isFinite(back) ? (back - first) / HOUR : null,
    };
  }

  // Every moment the log proves a check happened.
  function checkTimes(outages, coverage) {
    const s = new Set();
    for (const r of outages) for (const k of ['first_seen_utc', 'last_confirmed_out_utc', 'resolved_seen_utc']) if (r[k]) s.add(t(r[k]));
    for (const c of coverage) if (c.checked_utc) s.add(t(c.checked_utc));
    return [...s].filter(Number.isFinite).sort((a, b) => a - b);
  }

  function median(xs) {
    if (!xs.length) return null;
    const s = [...xs].sort((a, b) => a - b), m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  }

  function countBy(items, key) {
    const m = new Map();
    for (const it of items) m.set(key(it), (m.get(key(it)) || 0) + 1);
    return [...m.entries()].map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  }

  function summarize(outageRows, coverageRows) {
    const eps = outageRows.map(episode).sort((a, b) => b.firstSeen - a.firstSeen);
    const checks = checkTimes(outageRows, coverageRows);
    const gaps = checks.slice(1).map((x, i) => (x - checks[i]) / HOUR);
    const byElevator = new Map();
    for (const e of eps) {
      if (!byElevator.has(e.id)) byElevator.set(e.id, []);
      byElevator.get(e.id).push(e);
    }
    const repeats = [...byElevator.values()].filter((list) => list.length > 1)
      .map((list) => ({ id: list[0].id, line: list[0].line, station: list[0].station, elevator: list[0].elevator, count: list.length, openNow: list.some((e) => e.open) }))
      .sort((a, b) => b.count - a.count || a.id.localeCompare(b.id));
    return {
      episodes: eps,
      openNow: eps.filter((e) => e.open).sort((a, b) => a.firstSeen - b.firstSeen),
      total: eps.length,
      elevators: byElevator.size,
      byLine: countBy(eps, (e) => e.line),
      byStation: countBy(eps, (e) => e.station),
      repeats,
      loggingBegan: checks[0] ?? null,
      lastCheck: checks[checks.length - 1] ?? null,
      checksRecorded: checks.length,
      medianGapHours: median(gaps),
      longestGapHours: gaps.length ? Math.max(...gaps) : null,
    };
  }

  // "about 9 hours", "about 2 days": rounded for people, never more precise than the data.
  function roundHours(h) {
    if (h < 1) return { n: 0, unit: 'lessThanHour' };
    if (h < 48) return { n: Math.round(h), unit: 'hours' };
    return { n: Math.round(h / 24), unit: 'days' };
  }

  const api = { parseCSV, episode, checkTimes, summarize, roundHours, median };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.EWCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
