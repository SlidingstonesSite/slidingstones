import { $, h, safeUrl, toast, colorFor, isMobile } from './util.js';
import { t, nf, fmtDate, fmtDist, countryName, onLangChange } from './i18n.js';
import { flag, stopLegInfo } from './core.js';
import * as M from './map.js';
import { followButton } from './follows.js';
import { creditOf } from './nav.js';

let stone = null, idx = 0, timer = null, onClose = () => {};
const root = () => $('#history');

export const isOpen = () => !!stone;
let placeOf = () => '';
/** Chi sa dare il nome della località di una tappa (dipende dalla lingua scelta). */
export const setPlaceNamer = (fn) => { placeOf = fn; };

export function openHistory(s, { index = 0, close } = {}) {
  stone = s; idx = Math.min(index, s.stops.length - 1); onClose = close ?? (() => {});
  root().hidden = false;
  M.enterRoute(s, idx);
  render();
  if (location.hash !== '#/s/' + s.id) history.replaceState(null, '', '#/s/' + s.id);
}

export function closeHistory() {
  if (!stone) return;
  stopPlay(); stone = null; root().hidden = true; root().replaceChildren();
  M.exitRoute();
  if (location.hash.startsWith('#/s/')) history.replaceState(null, '', location.pathname + location.search);
  onClose();
}

export function refreshHistory() { if (stone) render(); }
onLangChange(() => refreshHistory());

function go(i, pan = true) {
  idx = (i + stone.stops.length) % stone.stops.length;
  M.updateRoute(stone, idx, pan);
  render();
}
export const stepTo = (i) => stone && go(i);

function play() {
  if (timer) return stopPlay();
  if (idx === stone.stops.length - 1) go(0);
  timer = setInterval(() => { if (idx >= stone.stops.length - 1) return stopPlay(); go(idx + 1); }, 1800);
  render();
}
function stopPlay() { clearInterval(timer); timer = null; if (stone) render(); }

function render() {
  const s = stone, p = s.stops[idx], leg = stopLegInfo(s, idx);
  const img = safeUrl(p.img);
  const countries = s.cc.map((c) => `${flag(c)} ${countryName(c)}`).join(', ');
  const hero = h('div', { class: 'hero' },
    img ? h('div', { class: 'hero-bg', style: { backgroundImage: `url("${img}")` }, 'aria-hidden': 'true' }) : null,
    img ? h('img', { src: img, alt: `${s.id} #${idx + 1}`, referrerpolicy: 'no-referrer', onclick: () => openLightbox(img, `${s.id} · ${fmtDate(p.d, p.a)}`) })
      : h('span', { class: 'hint' }, p.gone ? '📷 ' + t('history.photo_gone') : t('history.no_photo')),
    s.stops.length > 1 && h('button', { class: 'nav prev', 'aria-label': t('history.prev'), onclick: () => go(idx - 1) }, '‹'),
    s.stops.length > 1 && h('button', { class: 'nav next', 'aria-label': t('history.next'), onclick: () => go(idx + 1) }, '›'),
    h('div', { class: 'cap' }, `#${idx + 1}/${s.stops.length} · ${fmtDate(p.d, p.a)}${p.a === 2 ? ' ⚠' : ''}${placeOf(p) ? ' · ' + placeOf(p) : ''}`));
  const kpi = (v, l) => h('div', { class: 'kpi' }, h('b', {}, v), h('span', {}, l));
  const dots = h('div', { class: 'tl-dots' }, ...s.stops.map((_, i) =>
    h('button', { class: 'tl-dot' + (i === idx ? ' on' : ''), 'aria-label': `${t('history.stop')} ${i + 1}`, 'aria-current': i === idx, onclick: () => go(i) }, String(i + 1))));
  const list = h('ol', { class: 'stops' }, ...s.stops.map((q, i) => {
    const l = stopLegInfo(s, i), im = safeUrl(q.img);
    return h('li', { class: i === idx ? 'on' : '', onclick: () => go(i) },
      im ? h('img', { src: im, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' }) : h('div'),
      h('div', {},
        h('div', { class: 't' }, `${i + 1}. ${flag(q.cc)} ${placeOf(q) ? placeOf(q) + ', ' : ''}${countryName(q.cc)}`),
        h('div', { class: 's' }, `${fmtDate(q.d, q.a)} · ${q.lat.toFixed(4)}, ${q.lon.toFixed(4)}`),
        i ? h('div', { class: 's' }, `+${fmtDist(l.km)}${l.days !== null ? ' · ' + t('history.days_n', { n: nf(l.days) }) : ''}`) : h('div', { class: 's' }, t('history.start'))));
  }));
  root().replaceChildren(
    h('div', { class: 'h-top' },
      h('span', { style: { width: '12px', height: '12px', borderRadius: '50%', background: colorFor(s.id), flex: 'none' } }),
      h('h2', {}, s.id),
      h('button', { class: 'btn icon', 'aria-label': t('history.share'), title: t('history.share'), onclick: share }, '🔗'),
      h('button', { class: 'btn icon', 'aria-label': t('common.close'), onclick: closeHistory }, '✕')),
    h('div', { class: 'h-body' },
      hero,
      h('div', { class: 'kpis' }, kpi(nf(s.n), t('history.k_stops')), kpi(nf(s.moves), t('history.k_moves')), kpi(fmtDist(s.km), t('history.k_km')),
        kpi(s.days ? nf(s.days) : '–', t('history.k_days')), kpi(nf(s.cc.length), t('history.k_countries')), kpi(s.moves ? fmtDist(s.km / s.moves) : '–', t('history.k_avg'))),
      creditOf(s.id) ? h('p', { class: 'h-by' }, '🎨 ', t('hist.by', { u: '@' + creditOf(s.id) })) : null,
      h('p', { class: 'hint' }, countries),
      s.stops.length > 1 && h('div', { class: 'timeline' },
        h('button', { class: 'btn icon', 'aria-label': timer ? t('history.pause') : t('history.play'), onclick: play }, timer ? '⏸' : '▶'),
        h('div', { class: 'tl-track' }, dots)),
      list,
      h('div', { class: 'actions' },
        followButton(s.id),
        h('button', { class: 'btn', onclick: () => { const q = s.stops[idx]; window.open(`https://www.openstreetmap.org/?mlat=${q.lat}&mlon=${q.lon}#map=15/${q.lat}/${q.lon}`, '_blank', 'noopener,noreferrer'); } }, t('history.open_osm')),
        s.stops.length > 1 && h('button', { class: 'btn', onclick: () => { const id = s.id; closeHistory(); window.dispatchEvent(new CustomEvent('journey', { detail: [id] })); } }, '🎬 ', t('quick.journey')),
        h('button', { class: 'btn', onclick: share }, t('history.share')))));
}

async function share() {
  const url = `${location.origin}${location.pathname}#/s/${stone.id}`;
  try { if (navigator.share && isMobile()) await navigator.share({ title: stone.id, url }); else { await navigator.clipboard.writeText(url); toast(t('common.copied')); } }
  catch { /* annullato */ }
}

export function openLightbox(src, cap) {
  const lb = $('#lightbox'); $('#lb-img').src = src; $('#lb-cap').textContent = cap; lb.hidden = false;
  $('#lb-close').focus();
}
export function initLightbox() {
  const lb = $('#lightbox');
  const close = () => { lb.hidden = true; $('#lb-img').removeAttribute('src'); };
  $('#lb-close').addEventListener('click', close);
  lb.addEventListener('click', (e) => { if (e.target === lb) close(); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { if (!lb.hidden) close(); else if (stone) closeHistory(); }
    else if (stone && lb.hidden && !/input|select|textarea/i.test(document.activeElement?.tagName ?? '')) {
      const rtl = document.dir === 'rtl';
      if (e.key === 'ArrowRight') go(idx + (rtl ? -1 : 1)); else if (e.key === 'ArrowLeft') go(idx + (rtl ? 1 : -1));
    }
  });
}
