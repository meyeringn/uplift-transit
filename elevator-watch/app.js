// Elevator Watch: DOM wiring only. Logic lives in core.js; text lives in i18n.js.
// Data comes from the same site (../data/septa-elevator/), so nothing a visitor does is sent anywhere.
(function () {
  'use strict';
  const core = window.EWCore;
  const T = window.EW_I18N;
  const DATA = '../data/septa-elevator/';
  const TZ = 'America/New_York';
  let lang = 'en';
  try { if (localStorage.getItem('ew.lang') === 'es') lang = 'es'; } catch (e) { /* storage blocked: English */ }
  let summary = null;
  let lineFilter = '';

  const $ = (id) => document.getElementById(id);
  const say = (key, vars) => (T[lang][key] || T.en[key] || key).replace(/\{(\w+)\}/g, (_, k) => (vars && vars[k] != null ? vars[k] : ''))
    .replace(/\.\.(?!\.)/g, '.'); // a time ending in "p.m." at the end of a sentence
  const el = (tag, opts, ...kids) => {
    const n = document.createElement(tag);
    if (opts) for (const [k, v] of Object.entries(opts)) {
      if (k === 'text') n.textContent = v; else if (k === 'class') n.className = v; else if (k === 'width') n.style.width = v; else n.setAttribute(k, v);
    }
    for (const c of kids) if (c != null) n.append(c);
    return n;
  };
  const when = (ms) => new Intl.DateTimeFormat(lang === 'es' ? 'es-US' : 'en-US', { timeZone: TZ, dateStyle: 'medium', timeStyle: 'short' }).format(ms);
  const day = (ms) => new Intl.DateTimeFormat(lang === 'es' ? 'es-US' : 'en-US', { timeZone: TZ, month: 'long', day: 'numeric', year: 'numeric' }).format(ms);
  const span = (h) => {
    const r = core.roundHours(h);
    if (r.unit === 'lessThanHour') return say('lessThanHour');
    if (r.unit === 'hours') return r.n === 1 ? say('hour') : say('hours', { n: r.n });
    return r.n === 1 ? say('day') : say('days', { n: r.n });
  };
  // Seen at only one check, an outage has no floor worth stating, so say what we do know.
  const duration = (e) => {
    const short = e.minHours < 1;
    if (e.maxHours == null) {
      if (!short) return say('atLeast', { a: span(e.minHours) });
      return e.open ? say('newAtLastCheck') : say('unknownLength');
    }
    if (short) return say('upTo', { b: span(e.maxHours) });
    return span(e.minHours) === span(e.maxHours) ? span(e.maxHours) : say('range', { a: span(e.minHours), b: span(e.maxHours) });
  };

  function stopIcon() {
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 16 16'); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('focusable', 'false');
    const p = document.createElementNS(NS, 'polygon');
    p.setAttribute('points', '5,0 11,0 16,5 16,11 11,16 5,16 0,11 0,5'); p.setAttribute('fill', 'currentColor');
    svg.append(p);
    return svg;
  }
  const badge = () => el('span', { class: 'badge' }, stopIcon(), say('outNowBadge'));

  function applyStatic() {
    document.documentElement.lang = lang;
    document.title = say('docTitle');
    document.querySelectorAll('[data-i]').forEach((n) => { n.textContent = say(n.dataset.i); });
    const btn = $('lang');
    btn.setAttribute('lang', lang === 'en' ? 'es' : 'en');
  }

  function barRows(table, items, headKey, max) {
    table.replaceChildren(
      el('thead', null, el('tr', null, el('th', { scope: 'col', text: say(headKey) }), el('th', { scope: 'col', class: 'num', text: say('colOutages') }), el('td', { 'aria-hidden': 'true' }))),
      el('tbody', null, ...items.map((it) => el('tr', null,
        el('th', { scope: 'row', text: it.name }),
        el('td', { class: 'num', text: String(it.count) }),
        el('td', { class: 'barcell', 'aria-hidden': 'true' }, el('div', { class: 'bar' }, el('span', { width: `${Math.round((it.count / max) * 100)}%` })))
      ))),
    );
  }

  function render() {
    applyStatic();
    if (!summary) return;
    const s = summary;
    $('status').textContent = say('loaded', { time: when(s.lastCheck) });

    // Out now
    const n = s.openNow.length;
    $('now-count').textContent = n === 0 ? say('nowNone', { time: when(s.lastCheck) }) : say(n === 1 ? 'nowCountOne' : 'nowCount', { n, time: when(s.lastCheck) });
    $('now-list').replaceChildren(...s.openNow.map((e) => el('li', null,
      el('p', { class: 'station', text: e.station }),
      el('p', { class: 'meta', text: `${e.line} · ${e.elevator}` }),
      badge(),
      el('p', { class: 'msg', text: e.message }),
      el('p', { class: 'since', text: e.outBeforeLogging ? say('outBefore', { date: day(e.firstSeen) }) : say('outSince', { date: when(e.firstSeen) }) }),
      e.alternateUrl ? el('a', { href: e.alternateUrl, text: say('altRoute') }) : null,
    )));

    // Totals
    const days = Math.max(1, Math.round((s.lastCheck - s.loggingBegan) / 86400000));
    $('stats-sub').textContent = say('statsSub', { days, start: day(s.loggingBegan), end: day(s.lastCheck) });
    const stat = (v, k) => el('li', null, el('span', { class: 'big', text: String(v) }), ' ', el('span', { class: 'what', text: say(k) }));
    $('stats').replaceChildren(stat(s.total, 'statOutages'), stat(s.elevators, 'statElevators'), stat(s.repeats.length, 'statRepeats'), stat(n, 'statOpen'));

    // By line and by station
    barRows($('by-line'), s.byLine, 'colLine', s.byLine[0]?.count || 1);
    const top = s.byStation.slice(0, 8);
    barRows($('by-station'), top, 'colStation', top[0]?.count || 1);

    // Repeats
    $('repeats').replaceChildren(...(s.repeats.length ? s.repeats.map((r) => el('li', null,
      el('span', null, el('strong', { text: r.station }), ` · ${r.line} · ${r.elevator}`),
      el('span', null, el('span', { class: 'times', text: say('timesOut', { n: r.count }) }), r.openNow ? ' ' : null, r.openNow ? badge() : null),
    )) : [el('li', { text: say('repeatsNone') })]));

    // Full log, filterable by line
    const sel = $('line-filter');
    sel.replaceChildren(el('option', { value: '', text: say('filterAll') }), ...s.byLine.map((l) => el('option', { value: l.name, text: l.name })));
    sel.value = lineFilter;
    const rows = s.episodes.filter((e) => !lineFilter || e.line === lineFilter);
    $('showing').textContent = say('showing', { n: rows.length, total: s.total });
    $('all').replaceChildren(
      el('thead', null, el('tr', null, ...['colStation', 'colLine', 'colElevator', 'colFirstSeen', 'colBack', 'colTimeOut'].map((k) => el('th', { scope: 'col', text: say(k) })))),
      el('tbody', null, ...rows.map((e) => el('tr', null,
        el('th', { scope: 'row', text: e.station }),
        el('td', { text: e.line }),
        el('td', { text: e.elevator }),
        el('td', { text: e.outBeforeLogging ? say('outBefore', { date: day(e.firstSeen) }) : when(e.firstSeen) }),
        el('td', { class: e.open ? 'still' : '', text: e.open ? say('stillOut') : when(e.backSeen) }),
        el('td', { text: duration(e) }),
      ))),
    );

    // Honest timing
    $('about-timing').textContent = say('aboutTiming', { gap: span(s.medianGapHours || 0), max: span(s.longestGapHours || 0) });
  }

  $('lang').addEventListener('click', () => {
    lang = lang === 'en' ? 'es' : 'en';
    try { localStorage.setItem('ew.lang', lang); } catch (e) { /* fine */ }
    render();
    $('lang').focus();
  });
  $('line-filter').addEventListener('change', (ev) => { lineFilter = ev.target.value; render(); });

  applyStatic();
  Promise.all(['outages.csv', 'coverage.csv'].map((f) => fetch(DATA + f, { cache: 'no-store' }).then((r) => { if (!r.ok) throw new Error(f); return r.text(); })))
    .then(([o, c]) => { summary = core.summarize(core.parseCSV(o), core.parseCSV(c)); render(); })
    .catch(() => { $('status').textContent = say('loadError'); });
})();
