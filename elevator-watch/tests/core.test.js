// Run: node --test elevator-watch/tests/
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const core = require('../core.js');

const ROW = (o) => ({
  outage_id: 'L | S | E', line: 'L', station: 'S', elevator: 'E', message: 'No access', alternate_url: '',
  first_seen_utc: '2026-12-01T00:00:00Z', last_confirmed_out_utc: '2026-12-01T10:00:00Z',
  resolved_seen_utc: '2026-12-01T20:00:00Z', status: 'resolved', out_before_logging_began: 'no', ...o,
});

test('CSV parser handles quotes, commas and doubled quotes', () => {
  const rows = core.parseCSV('a,b\n"x, y","say ""hi"""\n');
  assert.deepEqual(rows, [{ a: 'x, y', b: 'say "hi"' }]);
});

test('a resolved outage is a range: seen out 10 hours, back within 20', () => {
  const e = core.episode(ROW());
  assert.equal(e.minHours, 10);
  assert.equal(e.maxHours, 20);
});

test('an outage already out when logging began has no ceiling', () => {
  const e = core.episode(ROW({ out_before_logging_began: 'yes' }));
  assert.equal(e.maxHours, null);
});

test('an open outage has a floor and no ceiling', () => {
  const e = core.episode(ROW({ status: 'open', resolved_seen_utc: '' }));
  assert.equal(e.open, true);
  assert.equal(e.maxHours, null);
  assert.equal(e.minHours, 10);
});

test('repeat failures count episodes for the same elevator', () => {
  const s = core.summarize([ROW(), ROW({ first_seen_utc: '2026-12-03T00:00:00Z', last_confirmed_out_utc: '2026-12-03T05:00:00Z', resolved_seen_utc: '2026-12-03T09:00:00Z' })], []);
  assert.equal(s.total, 2);
  assert.equal(s.elevators, 1);
  assert.equal(s.repeats.length, 1);
  assert.equal(s.repeats[0].count, 2);
});

test('check cadence comes from the times the log proves a check happened', () => {
  const s = core.summarize([ROW()], [{ checked_utc: '2026-12-02T00:00:00Z' }]);
  assert.equal(s.checksRecorded, 4); // 00:00, 10:00, 20:00 on Dec 1, and Dec 2
  assert.equal(s.medianGapHours, 10);
});

test('rounding never claims more precision than the data', () => {
  assert.deepEqual(core.roundHours(0.4), { n: 0, unit: 'lessThanHour' });
  assert.deepEqual(core.roundHours(9.6), { n: 10, unit: 'hours' });
  assert.deepEqual(core.roundHours(60), { n: 3, unit: 'days' });
  assert.deepEqual(core.roundHours(450, Math.floor), { n: 18, unit: 'days' }); // 18.75 days is "at least 18"
});

test('tidy separates notes the feed ran together and drops stray HTML', () => {
  assert.equal(core.tidy('No access to/from stationNo access to/from Trolley Lines'), 'No access to/from station. No access to/from Trolley Lines');
  assert.equal(core.tidy('Street to Tracks 3 & 4<br /> (10th & Filbert)'), 'Street to Tracks 3 & 4 (10th & Filbert)');
});

test('tally marks count only the whole days the log can prove', () => {
  assert.equal(core.provenDays({ minHours: 23.9 }), 0);
  assert.equal(core.provenDays({ minHours: 49 }), 2);
});

test('the day-by-day chart keeps every outage in range and in station order', () => {
  const row = (station, first, last, back) => ROW({ outage_id: `Market Frankford Line | ${station} | E`, line: 'Market Frankford Line', station, first_seen_utc: first, last_confirmed_out_utc: last, resolved_seen_utc: back });
  const s = core.summarize([
    row('Tioga', '2026-12-01T00:00:00Z', '2026-12-02T00:00:00Z', '2026-12-03T00:00:00Z'),
    row('52nd St', '2026-12-04T00:00:00Z', '2026-12-04T00:00:00Z', '2026-12-05T00:00:00Z'),
  ], []);
  const c = core.shafts(s);
  assert.deepEqual(c.lines[0].stations.map((x) => x.name), ['52nd St', 'Tioga']);
  assert.deepEqual(c.lines[0].stations[1].elevators[0].outages, [{ a: 0, b: 0.25, c: 0.5 }]);
  assert.equal(core.shafts(s, 1).lines[0].count, 1); // a one-day window drops the older outage
});

test('the real log parses and every row has the fields the page needs', () => {
  const dir = path.join(__dirname, '..', '..', 'data', 'septa-elevator');
  const out = core.parseCSV(fs.readFileSync(path.join(dir, 'outages.csv'), 'utf8'));
  const cov = core.parseCSV(fs.readFileSync(path.join(dir, 'coverage.csv'), 'utf8'));
  assert.ok(out.length > 0);
  for (const r of out) {
    assert.ok(['open', 'resolved'].includes(r.status), r.outage_id);
    assert.ok(Number.isFinite(Date.parse(r.first_seen_utc)), r.outage_id);
  }
  const s = core.summarize(out, cov);
  assert.equal(s.total, out.length);
  assert.ok(s.medianGapHours > 0);
  const drawn = core.shafts(s, 100000).lines.reduce((n, l) => n + l.count, 0);
  assert.equal(drawn, s.elevators);
});

test('every English string has a Spanish string', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'i18n.js'), 'utf8');
  const I18N = new Function(src + '; return EW_I18N;')();
  assert.deepEqual(Object.keys(I18N.en).sort(), Object.keys(I18N.es).sort());
});

test('identity-first language and no em dashes in interface copy', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'i18n.js'), 'utf8') + fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.ok(!/people with disabilities|personas con discapacidad/i.test(src));
  assert.ok(!src.includes('—'));
});
