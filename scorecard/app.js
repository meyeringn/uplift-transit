// On the Record: DOM wiring only. Logic lives in core.js, text in i18n.js, scores in data/scorecard.json.
// All data comes from this site, so nothing a visitor does is sent anywhere.
(function () {
  'use strict';
  const core = window.SCCore, parseCSV = window.EWCore.parseCSV, T = window.SC_I18N;
  let lang = 'en';
  try { if (localStorage.getItem('ew.lang') === 'es') lang = 'es'; } catch (e) { /* storage blocked: English */ }
  let ledger = null, machines = [], pick = '', type = '', failed = false;
  const files = new Map();

  const $ = (id) => document.getElementById(id);
  const say = (k, v) => (T[lang][k] || T.en[k] || k).replace(/\{(\w+)\}/g, (_, x) => (v && v[x] != null ? v[x] : ''));
  const el = (tag, o, ...kids) => {
    const n = document.createElement(tag);
    if (o) for (const [k, v] of Object.entries(o)) if (k === 'text') n.textContent = v; else n.setAttribute(k, v);
    n.append(...kids.filter((c) => c != null));
    return n;
  };
  const loc = () => (lang === 'es' ? 'es-US' : 'en-US');
  const monthName = (m) => new Intl.DateTimeFormat(loc(), { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(Date.parse(`${m}-15T00:00:00Z`));
  const dayName = (t) => new Intl.DateTimeFormat(loc(), { timeZone: 'America/New_York', month: 'long', day: 'numeric', year: 'numeric' }).format(Date.parse(t));

  async function get(path) {
    if (!files.has(path)) {
      const r = await fetch(`data/${path}`, { cache: 'no-cache' });
      if (!r.ok) throw new Error(`${path}: ${r.status}`);
      files.set(path, path.endsWith('.json') ? await r.json() : parseCSV(await r.text()));
    }
    return files.get(path);
  }
  const forecast = (m) => get(`forecasts/${m}.csv`);
  const results = (e) => (e.result ? get(`results/${e.month}.csv`) : Promise.resolve(null));

  async function drawScore() {
    const e = [...ledger.entries].reverse().find((x) => x.result);
    $('score').hidden = !e;
    if (!e) return;
    const r = e.result, longs = core.longOutages(await forecast(e.month), await results(e)), n = r.long_outages;
    $('score-h').textContent = say('scoreHeading', { month: monthName(e.month) });
    $('score-sub').textContent = say('scoreSub', { n, machines: r.machines, flagged: e.flagged });
    $('board').replaceChildren(...core.METHODS.map((m) => el('li', { class: m },
      el('p', { class: 'who', text: say(`m_${m}`) }),
      el('p', { class: 'count' }, el('strong', { text: String(r[m].caught) }), ' ', say('of', { n })),
      el('div', { class: 'cells', 'aria-hidden': 'true' }, ...longs.map((x) => el('span', { class: x.hits[m] ? 'cell hit' : 'cell' }))))));
    const count = (f) => longs.filter((x) => f(core.METHODS.filter((m) => x.hits[m]).length)).length;
    $('grid-alt').textContent = say('gridAlt', { n, both: count((k) => k === 3), none: count((k) => k === 0) });
    $('new-body').textContent = say('newBody', { n: r.new_long_outages, uplift: r.uplift.caught_new, past_year: r.past_year.caught_new, last_month: r.last_month.caught_new });
  }

  function drawRecord() {
    const need = ledger.rules.months_before_verdict, t = ledger.totals, s = core.standing(t, need), months = t ? t.months : 0;
    $('verdict').textContent = say(s.state, t ? { months, uplift: t.uplift.caught, rule: s.rule } : {});
    $('pips').hidden = months >= need;
    $('pips').setAttribute('aria-label', say('pipsLabel', { months }));
    $('pips').replaceChildren(...Array.from({ length: need }, (_, i) => el('span', { class: i < months ? 'pip on' : 'pip' })));
    $('record').replaceChildren(
      el('thead', null, el('tr', null, ...['colMonth', 'colFiled', 'colResult'].map((k) => el('th', { scope: 'col', text: say(k) })))),
      el('tbody', null, ...[...ledger.entries].reverse().map((e) => el('tr', null,
        el('th', { scope: 'row', text: monthName(e.month) }),
        el('td', null, dayName(e.filed_utc), ' ', el('span', { class: `kind ${e.kind}`, text: say(`${e.kind}_k`) })),
        el('td', { text: e.result ? say('resultLine', { caught: e.result.uplift.caught, n: e.result.long_outages }) : say('waiting') })))),
    );
  }

  async function drawList() {
    const e = ledger.entries.find((x) => x.month === pick);
    const rows = core.flagged(await forecast(pick), machines, await results(e), type);
    if (e.month !== pick) return; // a newer choice won
    $('showing').textContent = say('showing', { n: rows.length, month: monthName(pick) });
    const happened = (x) => (x.missing ? el('td', { text: say('noReport') }) : el('td', { class: x.long ? 'was-out' : '', text: say(x.long ? 'wasOut' : 'wasUp', { up: x.up }) }));
    $('list').replaceChildren(
      el('thead', null, el('tr', null, el('th', { scope: 'col', text: say('colMachine') }), el('th', { scope: 'col', class: 'num', text: say('colScore') }), e.result ? el('th', { scope: 'col', text: say('colHappened') }) : null)),
      el('tbody', null, ...rows.map((r) => el('tr', null,
        el('th', { scope: 'row' }, el('span', { class: 'station', text: r.station }),
          el('span', { class: 'detail', text: `${say(r.type)} ${r.code}, ${r.borough}` }),
          r.place ? el('span', { class: 'detail', lang: 'en', text: r.place[0].toUpperCase() + r.place.slice(1) }) : null,
          r.alreadyDown && !e.result ? el('span', { class: 'detail', text: say('alreadyDown') }) : null),
        el('td', { class: 'num', text: String(r.score) }),
        e.result ? happened(r.result) : null))),
    );
  }

  function options(sel, items, value) {
    sel.replaceChildren(...items.map(([v, text]) => el('option', { value: v, text })));
    sel.value = value;
  }

  async function render() {
    document.documentElement.lang = lang;
    document.title = say('docTitle');
    document.querySelectorAll('[data-i]').forEach((n) => { n.textContent = say(n.dataset.i); });
    $('lang').setAttribute('lang', lang === 'en' ? 'es' : 'en');
    if (failed) $('status').textContent = say('loadError');
    if (!ledger) return;
    options($('month'), [...ledger.entries].reverse().map((e) => [e.month, monthName(e.month)]), pick);
    options($('type'), [['', say('typeAll')], ['Elevator', say('typeElevator')], ['Escalator', say('typeEscalator')]], type);
    drawRecord();
    await drawScore();
    await drawList();
    $('status').textContent = say('loaded');
    $('status').classList.add('quiet'); // still announced; the page itself shows it worked
  }
  const attempt = () => render().catch(() => { failed = true; $('status').classList.remove('quiet'); $('status').textContent = say('loadError'); });

  $('lang').addEventListener('click', () => {
    lang = lang === 'en' ? 'es' : 'en';
    try { localStorage.setItem('ew.lang', lang); } catch (e) { /* not saved */ }
    attempt();
  });
  $('month').addEventListener('change', (ev) => { pick = ev.target.value; attempt(); });
  $('type').addEventListener('change', (ev) => { type = ev.target.value; attempt(); });

  attempt();
  Promise.all([get('scorecard.json'), get('machines.csv')]).then(([l, m]) => {
    ledger = l; machines = m;
    pick = l.entries[l.entries.length - 1].month;
    return attempt();
  }).catch(() => { failed = true; $('status').textContent = say('loadError'); });
})();
