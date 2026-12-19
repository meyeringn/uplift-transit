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
  // "At least" is a promise, so it rounds down: pass Math.floor.
  function roundHours(h, round = Math.round) {
    if (h < 1) return { n: 0, unit: 'lessThanHour' };
    if (h < 48) return { n: round(h), unit: 'hours' };
    return { n: round(h / 24), unit: 'days' };
  }

  // SEPTA's feed sometimes runs two notes together or leaves an HTML break in a name.
  // This tidies what people read. The log files keep exactly what the feed said.
  function tidy(text) {
    return String(text || '').replace(/<[^>]*>/g, ' ').replace(/([a-z])(No access|Use )/g, '$1. $2').replace(/\s+/g, ' ').trim();
  }

  // Station order along each line, so the day-by-day chart reads like a trip.
  // West to east for the Market-Frankford Line, north to south for Broad Street.
  // Anything not listed here goes after the ones that are, by name.
  const ORDER = [
    '69th St Transit Center', 'Millbourne', '63rd St', '60th St', '56th St', '52nd St', '46th St', '40th St', '34th St', '30th St',
    '15th St', '13th St', '11th St', '8th-Market', '5th St', '2nd St', 'Spring Garden', 'Front-Girard', 'Berks', 'York-Dauphin',
    'Huntingdon', 'Somerset', 'Kensington-Allegheny', 'Tioga', 'Erie-Torresdale', 'Church', 'Arrott Transit Center', 'Frankford Transit Center',
  ];
  const ORDER_BROAD = [
    'Fern Rock Transit Center', 'Olney Transit Center', 'Logan', 'Wyoming', 'Hunting Park', 'Erie', 'Broad-Allegheny', 'North Philadelphia',
    'Susquehanna-Dauphin', 'Cecil B. Moore', 'Girard', 'Fairmount', 'Broad-Spring Garden', 'Race-Vine', 'City Hall', 'Walnut-Locust',
    'Lombard-South', 'Ellsworth-Federal', 'Tasker-Morris', 'Snyder', 'Oregon', 'NRG', '8th-Market',
  ];
  const place = (line, station) => {
    const i = (/^Broad/.test(line) ? ORDER_BROAD : ORDER).indexOf(station);
    return i < 0 ? 999 : i;
  };

  // The day-by-day chart. Each elevator is one shaft. Every outage is two parts:
  // a to b is when the feed was seen listing it, b to c is when it came back, sometime.
  // Positions run 0 (start of the window) to 1 (last check).
  function shafts(s, maxDays = 30) {
    const end = s.lastCheck;
    const start = Math.max(s.loggingBegan, end - maxDays * 24 * HOUR);
    const at = (ms) => Math.min(1, Math.max(0, (ms - start) / (end - start || 1)));
    const lines = new Map();
    for (const e of s.episodes) {
      const stop = e.open ? e.lastConfirmed : e.backSeen;
      if (stop < start) continue;
      if (!lines.has(e.line)) lines.set(e.line, new Map());
      const stations = lines.get(e.line);
      if (!stations.has(e.station)) stations.set(e.station, new Map());
      const lifts = stations.get(e.station);
      if (!lifts.has(e.id)) lifts.set(e.id, { id: e.id, elevator: e.elevator, open: false, outages: [] });
      const lift = lifts.get(e.id);
      lift.open = lift.open || e.open;
      lift.outages.push({ a: at(e.firstSeen), b: at(e.lastConfirmed), c: at(stop) });
    }
    return {
      start, end,
      lines: [...lines].map(([name, stations]) => ({
        name,
        stations: [...stations].map(([station, lifts]) => ({ name: station, elevators: [...lifts.values()] }))
          .sort((x, y) => place(name, x.name) - place(name, y.name) || x.name.localeCompare(y.name)),
      })).map((l) => ({ ...l, count: l.stations.reduce((n, st) => n + st.elevators.length, 0) }))
        .sort((x, y) => y.count - x.count || x.name.localeCompare(y.name)),
    };
  }

  // Whole days we can prove an elevator was out, for the tally marks on its notice.
  const provenDays = (e) => Math.floor(e.minHours / 24);

  const api = { parseCSV, episode, checkTimes, summarize, roundHours, median, tidy, shafts, provenDays };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.EWCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
