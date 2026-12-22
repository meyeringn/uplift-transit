const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const core = require('../core.js');
const { parseCSV } = require('../../elevator-watch/core.js');

const HERE = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(HERE, f), 'utf8');
const ledger = JSON.parse(read('data/scorecard.json'));
const I18N = new Function(read('i18n.js') + '; return SC_I18N;')();
const F = (code, up, past, last, o) => ({ rank: '1', code, type: 'Elevator', station: 'RAW', borough: 'Bronx', risk: '0.404', running_fine: 'yes', flag_uplift: up, flag_past_year: past, flag_last_month: last, ...o });

test('long outages are ordered by how many methods caught them', () => {
  const g = core.longOutages([F('A', 'no', 'no', 'no'), F('B', 'yes', 'yes', 'yes'), F('C', 'no', 'yes', 'no'), F('D', 'yes', 'no', 'no'), F('E', 'yes', 'yes', 'yes')],
    ['A', 'B', 'C', 'D'].map((code) => ({ code, long_outage: 'yes' })).concat({ code: 'E', long_outage: 'no' }));
  assert.deepEqual(g.map((x) => x.code), ['B', 'D', 'C', 'A']);
});

test('no verdict before enough months, and the model must beat the better rule', () => {
  const t = (months, a, b, c) => ({ months, uplift: { caught: a }, past_year: { caught: b }, last_month: { caught: c } });
  assert.equal(core.standing(null, 6).state, 'none');
  assert.equal(core.standing(t(5, 50, 1, 1), 6).state, 'early');
  assert.equal(core.standing(t(6, 50, 49, 1), 6).state, 'ahead');
  assert.equal(core.standing(t(6, 50, 1, 50), 6).state, 'tied');
  assert.equal(core.standing(t(6, 50, 51, 1), 6).state, 'behind');
});

test('the flagged list uses plain names and says when a result is missing', () => {
  const rows = core.flagged([F('A', 'yes', 'no', 'no', { running_fine: 'no' }), F('B', 'yes', 'no', 'no', { type: 'Escalator' }), F('C', 'no', 'no', 'no')],
    [{ code: 'A', station: '161 St', place: 'Street to mezzanine' }], [{ code: 'A', long_outage: 'yes', availability: '0.899' }], '');
  assert.equal(rows.length, 2);
  assert.deepEqual([rows[0].station, rows[0].score, rows[0].alreadyDown, rows[0].result], ['161 St', 40, true, { long: true, up: 89 }]); // 89.9% must not round to 90
  assert.deepEqual([rows[1].station, rows[1].result], ['RAW', { missing: true }]);
});

test('the real record adds up: drawn cells match the scores', () => {
  assert.ok(ledger.entries.length > 0);
  for (const e of ledger.entries) {
    const f = parseCSV(read(`data/forecasts/${e.month}.csv`));
    assert.equal(core.flagged(f, [], null, '').length, e.flagged);
    if (!e.result) continue;
    const g = core.longOutages(f, parseCSV(read(`data/results/${e.month}.csv`)));
    assert.equal(g.length, e.result.long_outages);
    for (const m of core.METHODS) assert.equal(g.filter((x) => x.hits[m]).length, e.result[m].caught);
  }
});

test('English and Spanish have the same keys and the same blanks', () => {
  assert.deepEqual(Object.keys(I18N.en).sort(), Object.keys(I18N.es).sort());
  const blanks = (s) => (s.match(/\{\w+\}/g) || []).sort();
  for (const k of Object.keys(I18N.en)) assert.deepEqual(blanks(I18N.en[k]), blanks(I18N.es[k]), k);
  for (const [, k] of read('index.html').matchAll(/data-i="(\w+)"/g)) assert.ok(I18N.en[k], k);
});

test('identity-first language and no em dashes in interface copy', () => {
  const src = read('i18n.js') + read('index.html');
  assert.ok(!/people with disabilities|personas con discapacidad/i.test(src));
  assert.ok(!src.includes('\u2014'));
});

test('text colours meet 4.5:1 and lines meet 3:1', () => {
  const v = Object.fromEntries([...read('styles.css').matchAll(/--(\w+): (#[0-9a-f]{6})/g)].map((m) => [m[1], m[2]]));
  const lum = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i], 0);
  const ratio = (a, b) => { const [x, y] = [lum(v[a]), lum(v[b])].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  for (const [a, b] of [['white', 'deep'], ['mint', 'deep'], ['ink', 'paper'], ['muted', 'paper'], ['teal', 'paper'], ['ink', 'white'], ['ink', 'mint'], ['white', 'ink']]) assert.ok(ratio(a, b) >= 4.5, `${a} on ${b}`);
  for (const b of ['paper', 'white']) assert.ok(ratio('line', b) >= 3, `line on ${b}`);
});
