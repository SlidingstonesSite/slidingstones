// Schermata «Eventi» (es. «Pietre di Natale»): li creano gli admin, con date, descrizione e le pietre dell'evento
// (quelle del gruppo scelto più quelle elencate). Durante l'evento, se previsto, si può prenotare un codice del gruppo.
import { h } from './util.js';
import { t, nf, fmtDist, getLang } from './i18n.js';
import { flag, photoIndex, smallImg } from './core.js';

const today = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const fmt = (iso) => new Date(iso + 'T12:00:00').toLocaleDateString(getLang(), { day: 'numeric', month: 'long', year: 'numeric' });
export const eventState = (e, d = today()) => (d < e.start ? 'soon' : d > e.end ? 'past' : 'live');
export const eventStones = (e, stones) => { const ids = new Set(e.ids); return stones.filter((s) => (e.group && String(s.g).toUpperCase() === e.group) || ids.has(s.id)); };

/**
 * @param o.cfg       impostazioni pubbliche (events, screens)
 * @param o.go        naviga a una schermata
 * @param o.showOnMap (ids, title) mostra in mappa solo quelle pietre
 * @param o.openStone apre il viaggio di una pietra
 * @param o.canCreate la schermata «Crea la tua pietra» è raggiungibile
 */
export function renderEvents(root, app, o) {
  const order = { live: 0, soon: 1, past: 2 };
  const evs = (o.cfg.events ?? []).map((e) => ({ ...e, st: eventState(e) }))
    .sort((a, b) => order[a.st] - order[b.st] || (a.st === 'past' ? (b.end > a.end ? 1 : -1) : (a.start > b.start ? 1 : -1)));
  const card = (e) => {
    const list = eventStones(e, app.stones ?? []);
    const km = list.reduce((a, s) => a + (s.km || 0), 0), cc = new Set(list.flatMap((s) => s.cc ?? []));
    const pics = list.filter((s) => smallImg(s.stops[photoIndex(s)])).slice(0, 8);
    return h('article', { class: 'ev-card ev-' + e.st },
      h('header', { class: 'ev-head' },
        h('span', { class: 'ev-ico', 'aria-hidden': 'true' }, e.icon || '📅'),
        h('div', {}, h('h2', {}, e.title),
          h('p', { class: 'ev-when' }, h('span', { class: 'ev-badge' }, t('ev.' + e.st)), ' ', e.start === e.end ? fmt(e.start) : t('ev.range', { a: fmt(e.start), b: fmt(e.end) })))),
      e.text ? h('p', { class: 'ev-text' }, e.text) : null,
      list.length ? h('p', { class: 'ev-nums' }, t('ev.nums', { n: nf(list.length), km: fmtDist(km, 0), c: nf(cc.size) })) : h('p', { class: 'hint' }, t(e.st === 'soon' ? 'ev.none_yet' : 'ev.none')),
      pics.length ? h('div', { class: 'ev-pics' }, ...pics.map((s) => h('button', { type: 'button', onclick: () => o.openStone(s.id), 'aria-label': s.id, title: `${s.id} ${flag(s.stops.at(-1)?.cc)}` },
        h('img', { src: smallImg(s.stops[photoIndex(s)]), alt: '', loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer', onerror: (ev) => { ev.target.remove(); } })))) : null,
      h('div', { class: 'ev-acts' },
        list.length ? h('button', { class: 'btn primary', onclick: () => o.showOnMap(list.map((s) => s.id), e.title) }, '🗺️ ', t('ev.map')) : null,
        e.create && e.st === 'live' && o.canCreate ? h('button', { class: 'btn', onclick: () => o.go('create') }, '🎨 ', t('ev.create')) : null));
  };
  root.replaceChildren(h('div', { class: 'ev' },
    h('h1', {}, '📅 ', t('nav.events')),
    h('p', { class: 'hint' }, t('ev.lead')),
    ...(evs.length ? evs.map(card) : [h('p', {}, t('ev.empty'))])));
}
