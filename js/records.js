// Schermata «Records»: classifiche simpatiche calcolate dai dati pubblici (solo pietre approvate).
// Ogni classifica mostra il podio: la prima con la foto grande, seconda e terza in piccolo.
import { h, safeUrl } from './util.js';
import { t, nf, fmtDist, fmtDate, countryName } from './i18n.js';
import { flag, haversineKm, daysBetween, photoIndex, smallImg } from './core.js';

const TOP = 3;
const top = (arr, key) => arr.filter((x) => x && x.v > 0).sort((a, b) => key(b) - key(a)).slice(0, TOP);
const days = (a, b) => (a && b ? daysBetween(a, b) : NaN);

/** Calcola tutte le classifiche. Esportata per i test. */
export function computeRecords(stones, placeOf = () => '') {
  const R = {};
  const withPhoto = (s, i) => ({ s, i: photoIndex(s, i) });
  // 1. più chilometri
  R.km = top(stones.map((s) => ({ ...withPhoto(s), v: s.km || 0 })), (x) => x.v);
  // 2. più tappe
  R.stops = top(stones.map((s) => ({ ...withPhoto(s), v: s.stops.length })), (x) => x.v * 1e6 + (x.s.km || 0));
  // 3. più paesi
  R.countries = top(stones.map((s) => ({ ...withPhoto(s), v: new Set(s.stops.map((p) => p.cc).filter(Boolean)).size, extra: [...new Set(s.stops.map((p) => p.cc).filter(Boolean))] })), (x) => x.v * 1e6 + (x.s.km || 0));
  // 4. ritrovamento più lontano dal punto di partenza
  R.far = top(stones.map((s) => {
    let best = null;
    for (let i = 1; i < s.stops.length; i++) {
      const d = haversineKm(s.stops[0].lat, s.stops[0].lon, s.stops[i].lat, s.stops[i].lon);
      if (!best || d > best.v) best = { s, i: photoIndex(s, i), at: i, v: d };
    }
    return best;
  }), (x) => x.v);
  // 5. rimasta ferma più a lungo (tra due ritrovamenti)
  R.still = top(stones.map((s) => {
    let best = null;
    for (let i = 1; i < s.stops.length; i++) {
      const g = days(s.stops[i - 1].d, s.stops[i].d);
      if (g > 0 && (!best || g > best.v)) best = { s, i: photoIndex(s, i - 1), at: i - 1, v: g };
    }
    return best;
  }), (x) => x.v);
  // 6. viaggio più veloce tra due paesi (km al giorno; stesso giorno = 1 giorno)
  R.fast = top(stones.flatMap((s) => s.stops.slice(1).map((p, k) => {
    const a = s.stops[k];
    if (!a.cc || !p.cc || a.cc === p.cc) return null;
    const g = days(a.d, p.d);
    if (!(g >= 0)) return null;
    const km = p.km || haversineKm(a.lat, a.lon, p.lat, p.lon);
    return { s, i: photoIndex(s, k + 1), at: k + 1, from: a, to: p, d: Math.max(1, g), km, v: km / Math.max(1, g) };
  })), (x) => x.v);
  // 7. città con più ritrovamenti (tappe dopo la prima)
  const byCity = new Map();
  for (const s of stones) s.stops.forEach((p, i) => {
    if (!i || !p.pl?.length) return;
    const k = p.pl[0];
    const c = byCity.get(k) ?? { v: 0, s, i, stop: p, last: '' };
    c.v++;
    if ((p.d || '') >= c.last && p.img) { c.s = s; c.i = i; c.stop = p; c.last = p.d || ''; }
    byCity.set(k, c);
  });
  R.city = top([...byCity.values()].map((c) => ({ ...c, label: placeOf(c.stop) })).filter((c) => c.label), (x) => x.v);
  // 8. paese con più pietre adesso (ultima tappa)
  const byCc = new Map();
  for (const s of stones) {
    const p = s.stops.at(-1); if (!p?.cc) continue;
    const c = byCc.get(p.cc) ?? { v: 0, cc: p.cc, s, i: photoIndex(s), last: '' };
    c.v++;
    if ((s.last || '') > c.last && s.stops[photoIndex(s)]?.img) { c.s = s; c.i = photoIndex(s); c.last = s.last || ''; }
    byCc.set(p.cc, c);
  }
  R.country = top([...byCc.values()], (x) => x.v);
  return R;
}

export function renderRecords(root, app, { openStone, placeOf = () => '' }) {
  const R = computeRecords(app.stones ?? [], placeOf);
  const where = (p) => [flag(p?.cc), placeOf(p) || (p?.cc ? countryName(p.cc) : '')].filter(Boolean).join(' ');
  const defs = [
    ['km', '🚀', (x) => fmtDist(x.v, 0), (x) => t('rec.km_sub', { n: nf(x.s.stops.length) })],
    ['stops', '👣', (x) => t('rec.n_stops', { n: nf(x.v) }), (x) => fmtDist(x.s.km || 0, 0)],
    ['countries', '🌍', (x) => t('rec.n_countries', { n: nf(x.v) }), (x) => x.extra.map(flag).join(' ')],
    ['far', '🧭', (x) => fmtDist(x.v, 0), (x) => `${where(x.s.stops[0])} → ${where(x.s.stops[x.at])}`],
    ['still', '🛋️', (x) => t('rec.n_days', { n: nf(x.v) }), (x) => `${where(x.s.stops[x.at])} · ${fmtDate(x.s.stops[x.at].d)} → ${fmtDate(x.s.stops[x.at + 1].d)}`],
    ['fast', '⚡', (x) => t('rec.per_day', { v: fmtDist(x.v, 0) }), (x) => `${where(x.from)} → ${where(x.to)} · ${t('rec.in_days', { n: nf(x.d), km: fmtDist(x.km, 0) })}`],
    ['city', '🏙️', (x) => t('rec.n_finds', { n: nf(x.v) }), (x) => `${flag(x.stop.cc)} ${x.label}`, (x) => `${flag(x.stop.cc)} ${x.label}`],
    ['country', '🏳️', (x) => t('rec.n_stones', { n: nf(x.v) }), () => '', (x) => `${flag(x.cc)} ${countryName(x.cc)}`],
  ];
  const img = (x, cls) => {
    const p = x.s.stops[x.i], src = cls === 'big' ? safeUrl(p?.img) || smallImg(p) : smallImg(p);
    return h('span', { class: 'rc-ph ' + cls }, src ? h('img', { src, alt: '', loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer', onerror: (e) => { e.target.remove(); } }) : h('span', { 'aria-hidden': 'true' }, '🪨'));
  };
  const card = ([k, ico, val, sub, title]) => {
    const list = R[k]; if (!list?.length) return null;
    const [first, ...rest] = list;
    const name = (x) => (title ? title(x) : x.s.id);
    return h('article', { class: 'rc-card' },
      h('h2', {}, h('span', { 'aria-hidden': 'true' }, ico), ' ', t('rec.' + k)),
      h('button', { class: 'rc-first', onclick: () => openStone(first.s.id), 'aria-label': `${name(first)} · ${t('home.open_stone')}` },
        img(first, 'big'), h('span', { class: 'rc-medal', 'aria-hidden': 'true' }, '🥇'),
        h('span', { class: 'rc-tx' }, h('b', {}, name(first)), h('span', { class: 'rc-val' }, val(first)), h('small', {}, sub(first)))),
      rest.length ? h('ol', { class: 'rc-rest', start: '2' }, ...rest.map((x, j) => h('li', {},
        h('button', { onclick: () => openStone(x.s.id) }, h('span', { 'aria-hidden': 'true' }, j ? '🥉' : '🥈'), img(x, 'sm'),
          h('span', {}, h('b', {}, name(x)), ' · ', val(x)))))) : null);
  };
  const cards = defs.map(card).filter(Boolean);
  root.replaceChildren(h('div', { class: 'rc' },
    h('header', {}, h('h1', {}, '🏆 ', t('nav.records')), h('p', { class: 'hint' }, t('rec.lead'))),
    cards.length ? h('div', { class: 'rc-grid' }, ...cards) : h('p', {}, t('list.empty'))));
  root.scrollTop = 0;
}
