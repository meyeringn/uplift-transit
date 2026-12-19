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
      if (k === 'text') n.textContent = v; else if (k === 'class') n.className = v; else if (k === 'width') n.style.width = v;
      else if (k === 'vars') for (const [name, x] of Object.entries(v)) n.style.setProperty(name, x); else n.setAttribute(k, v);
    }
    for (const c of kids) if (c != null) n.append(c);
    return n;
  };
  const when = (ms) => new Intl.DateTimeFormat(lang === 'es' ? 'es-US' : 'en-US', { timeZone: TZ, dateStyle: 'medium', timeStyle: 'short' }).format(ms);
  const day = (ms) => new Intl.DateTimeFormat(lang === 'es' ? 'es-US' : 'en-US', { timeZone: TZ, month: 'long', day: 'numeric', year: 'numeric' }).format(ms);
  const span = (h, round) => {
    const r = core.roundHours(h, round);
    if (r.unit === 'lessThanHour') return say('lessThanHour');
    if (r.unit === 'hours') return r.n === 1 ? say('hour') : say('hours', { n: r.n });
    return r.n === 1 ? say('day') : say('days', { n: r.n });
  };
  // Seen at only one check, an outage has no floor worth stating, so say what we do know.
  const duration = (e) => {
    const short = e.minHours < 1;
    if (e.maxHours == null) {
      if (!short) return say('atLeast', { a: span(e.minHours, Math.floor) });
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
  // Tally marks, in fives, for the days an elevator is known to have been out.
  // Past 35 the marks stop helping, and the number in words above them carries on.
  function tally(days) {
    const NS = 'http://www.w3.org/2000/svg';
    const box = el('div', { class: 'tally', 'aria-hidden': 'true' });
    for (let left = Math.min(days, 35); left > 0; left -= 5) {
      const n = Math.min(left, 5), strokes = Math.min(n, 4);
      const svg = document.createElementNS(NS, 'svg');
      svg.setAttribute('viewBox', `0 0 ${strokes * 9 + (n === 5 ? 6 : 0)} 30`); svg.setAttribute('focusable', 'false');
      const path = document.createElementNS(NS, 'path');
      const lean = [1, -1, 0, 1.5];
      let d = ''; for (let i = 0; i < strokes; i++) d += `M${i * 9 + 5 + lean[i]} 3L${i * 9 + 5 - lean[i]} 27`;
      if (n === 5) d += 'M1 22L40 8';
      path.setAttribute('d', d); path.setAttribute('fill', 'none'); path.setAttribute('stroke', 'currentColor'); path.setAttribute('stroke-width', '3.2'); path.setAttribute('stroke-linecap', 'round');
      svg.append(path); box.append(svg);
    }
    return box;
  }
  const badge = () => el('span', { class: 'badge' }, stopIcon(), say('outNowBadge'));

  function applyStatic() {
    document.documentElement.lang = lang;
    document.title = say('docTitle');
    document.querySelectorAll('[data-i]').forEach((n) => { n.textContent = say(n.dataset.i); });
    $('panel').setAttribute('aria-label', say('navLabel'));
    const btn = $('lang');
    btn.setAttribute('lang', lang === 'en' ? 'es' : 'en');
  }

  // A count, and under it one small shut door per outage. Long counts become a plain bar.
  function unitRows(table, items, headKey, max) {
    const picture = (n) => (max > 120
      ? el('div', { class: 'unit-bar', width: `${Math.round((n / max) * 100)}%` })
      : el('div', { class: 'unit-row' }, ...Array.from({ length: n }, () => el('span', { class: 'unit' }))));
    table.replaceChildren(
      el('thead', null, el('tr', null, el('th', { scope: 'col', text: say(headKey) }), el('th', { scope: 'col', class: 'num', text: say('colOutages') }))),
      el('tbody', null, ...items.flatMap((it) => [
        el('tr', null, el('th', { scope: 'row', text: it.name }), el('td', { class: 'num', text: String(it.count) })),
        el('tr', { class: 'pic', 'aria-hidden': 'true' }, el('td', { colspan: '2' }, picture(it.count))),
      ])),
    );
  }

  // Stand the shafts up only if all of them fit. The log will grow to more elevators.
  function fitShafts() {
    const box = $('shafts');
    box.classList.toggle('upright', window.innerWidth >= 1024);
    if (box.scrollWidth > box.clientWidth + 1) box.classList.remove('upright');
  }

  function drawShafts(s) {
    const c = core.shafts(s);
    const short = new Intl.DateTimeFormat(lang === 'es' ? 'es-US' : 'en-US', { timeZone: TZ, month: 'short', day: 'numeric' });
    const ticks = [0, 0.25, 0.5, 0.75, 1];
    const seg = (cls, a, b) => el('span', { class: `seg ${cls}`, vars: { '--a': a.toFixed(4), '--b': b.toFixed(4) } });
    $('shafts').replaceChildren(
      el('div', { class: 'axis' }, ...ticks.map((t) => el('span', { text: short.format(c.start + t * (c.end - c.start)), vars: { '--at': t } }))),
      ...c.lines.map((l) => el('div', { class: l.count < 4 ? 'shaft-line few' : 'shaft-line', vars: { '--n': l.count } },
        el('div', { class: 'shaft-line-name', text: l.name }),
        ...l.stations.map((st) => el('div', { class: 'stn', vars: { '--n': st.elevators.length } },
          el('div', { class: 'stn-name', text: st.name }),
          el('div', { class: 'tracks' }, ...st.elevators.map((v) => el('div', { class: v.open ? 'track out-now' : 'track' },
            ...v.outages.flatMap((o) => [o.c > o.b ? seg('maybe', o.b, o.c) : null, seg('sure', o.a, o.b)])))),
        )))),
    );
    fitShafts();
  }

  function render() {
    applyStatic();
    if (!summary) return;
    const s = summary;
    $('status').textContent = say('loaded', { time: when(s.lastCheck) });
    $('status').classList.add('quiet'); // still announced; the line above it already says this in print

    // Out now
    const n = s.openNow.length;
    $('now-count').textContent = n === 0 ? say('nowNone', { time: when(s.lastCheck) }) : say(n === 1 ? 'nowCountOne' : 'nowCount', { n, time: when(s.lastCheck) });
    $('now-list').replaceChildren(...s.openNow.map((e) => el('li', { class: 'door' },
      el('p', { class: 'plate', text: e.station }),
      el('div', { class: 'leaf' }, el('div', { class: 'notice' },
        badge(),
        el('p', { class: 'howlong', text: duration(e) }),
        core.provenDays(e) > 0 ? tally(core.provenDays(e)) : null,
        el('p', { class: 'where', text: `${e.line}, ${core.tidy(e.elevator)}` }),
        el('p', { text: core.tidy(e.message) }),
        el('p', { class: 'since', text: e.outBeforeLogging ? say('outBefore', { date: day(e.firstSeen) }) : say('outSince', { date: when(e.firstSeen) }) }),
        e.alternateUrl ? el('a', { href: e.alternateUrl, text: say('altRoute') }) : null,
      )),
    )));

    // Totals
    const days = Math.max(1, Math.round((s.lastCheck - s.loggingBegan) / 86400000));
    $('stats-sub').textContent = say('statsSub', { days, start: day(s.loggingBegan), end: day(s.lastCheck) });
    const stat = (v, k) => el('li', null, el('span', { class: 'big', text: String(v) }), ' ', el('span', { class: 'what', text: say(k) }));
    $('stats').replaceChildren(stat(s.total, 'statOutages'), stat(s.elevators, 'statElevators'), stat(s.repeats.length, 'statRepeats'), stat(n, 'statOpen'));

    drawShafts(s);

    // By line and by station
    unitRows($('by-line'), s.byLine, 'colLine', s.byLine[0]?.count || 1);
    const top = s.byStation.slice(0, 8);
    unitRows($('by-station'), top, 'colStation', top[0]?.count || 1);

    // Repeats
    $('repeats').replaceChildren(...(s.repeats.length ? s.repeats.map((r) => el('li', null,
      el('span', { class: 'times' }, String(r.count), el('small', { text: say('timesOut') })),
      el('span', null, el('strong', { text: r.station }), `${r.line}, ${core.tidy(r.elevator)}`, r.openNow ? el('br') : null, r.openNow ? badge() : null),
    )) : [el('li', { class: 'none', text: say('repeatsNone') })]));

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
        el('td', { text: core.tidy(e.elevator) }),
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

  // Light the panel button for the section being read.
  const links = [...document.querySelectorAll('#panel a')];
  const sections = links.map((a) => document.querySelector(a.getAttribute('href')));
  function light() {
    let on = -1;
    sections.forEach((sec, i) => { if (sec.getBoundingClientRect().top < window.innerHeight * 0.4) on = i; });
    if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) on = links.length - 1;
    links.forEach((a, i) => { if (i === on) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current'); });
  }
  addEventListener('scroll', light, { passive: true });
  addEventListener('resize', fitShafts);
  if (document.fonts) document.fonts.ready.then(fitShafts);
  light();

  applyStatic();
  Promise.all(['outages.csv', 'coverage.csv'].map((f) => fetch(DATA + f, { cache: 'no-store' }).then((r) => { if (!r.ok) throw new Error(f); return r.text(); })))
    .then(([o, c]) => { summary = core.summarize(core.parseCSV(o), core.parseCSV(c)); render(); })
    .catch(() => { $('status').textContent = say('loadError'); });
})();
