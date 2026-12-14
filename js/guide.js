import { $, h, isMobile } from './util.js';
import { t } from './i18n.js';

const KEY = 'guideSeen.v2';
// Ogni passo punta a un elemento reale dell'interfaccia (se è nascosto viene saltato).
const STEPS = () => [
  { sel: '.searchbox', k: 'guide.search' },
  { sel: '#quick', k: 'guide.quick' },
  { sel: isMobile() ? '#sheet-handle' : '#filters', k: 'guide.filters', before: () => { document.dispatchEvent(new CustomEvent(isMobile() ? 'sheet' : 'panel', { detail: isMobile() ? 'open' : 'filters' })); } },
  { sel: '#sort', k: 'guide.sort', before: () => { if (!isMobile()) document.dispatchEvent(new CustomEvent('panel', { detail: 'list' })); } },
  { sel: '#legend', k: 'guide.legend' },
  { sel: '#map', k: 'guide.map', before: () => { document.dispatchEvent(new CustomEvent(isMobile() ? 'sheet' : 'panel', { detail: isMobile() ? 'closed' : '' })); } },
  { sel: '#results .card:first-child .go, #results .card:first-child', k: 'guide.history', before: () => { document.dispatchEvent(new CustomEvent(isMobile() ? 'sheet' : 'panel', { detail: isMobile() ? 'open' : 'list' })); } },
  { sel: isMobile() ? '#sb-title' : '#tabs', k: 'guide.screens' },
  { sel: '#btn-locate', k: 'guide.locate' },
  { sel: '#btn-add', k: 'guide.add' },
  { sel: '#btn-menu', k: 'guide.menu' },
];

let layer = null, i = 0, steps = [];

export const shouldAutoStart = () => !localStorage.getItem(KEY);

export function startGuide() {
  stopGuide();
  steps = STEPS(); i = 0;
  layer = h('div', { class: 'g-back', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('guide.title') });
  $('#guide-root').append(layer);
  document.addEventListener('keydown', onKey);
  window.addEventListener('resize', place);
  show(0, 1);
}

export function stopGuide(done = false) {
  if (done) localStorage.setItem(KEY, '1');
  layer?.remove(); layer = null;
  document.removeEventListener('keydown', onKey); window.removeEventListener('resize', place);
  document.dispatchEvent(new CustomEvent('sheet', { detail: 'closed' }));
  document.dispatchEvent(new CustomEvent('panel', { detail: '' }));
}

function onKey(e) {
  if (e.key === 'Escape') stopGuide(true);
  else if (e.key === 'ArrowRight' || e.key === 'Enter') next();
  else if (e.key === 'ArrowLeft') show(i - 1, -1);
}
const next = () => (i >= steps.length - 1 ? stopGuide(true) : show(i + 1, 1));

function target(step) {
  const el = $(step.sel);
  if (!el || el.closest('[hidden]') || !el.getClientRects().length) return null;
  return el;
}

function show(n, dir) {
  while (n >= 0 && n < steps.length) {
    steps[n].before?.();
    if (target(steps[n])) break;
    n += dir;
  }
  if (n < 0 || n >= steps.length) return n < 0 ? show(0, 1) : stopGuide(true);
  i = n;
  setTimeout(place, 280);   // lascia finire le animazioni del pannello
  place();
}

function place() {
  if (!layer) return;
  const step = steps[i], el = target(step);
  if (!el) return;
  el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  const r = el.getBoundingClientRect(), pad = 6;
  const hole = h('div', { class: 'g-hole', style: { left: r.left - pad + 'px', top: r.top - pad + 'px', width: r.width + pad * 2 + 'px', height: r.height + pad * 2 + 'px' } });
  const tip = h('div', { class: 'g-tip', role: 'document' },
    h('h3', {}, t(step.k + '.t')), h('p', {}, t(step.k + '.d')),
    h('div', { class: 'nav' },
      h('button', { class: 'link', onclick: () => stopGuide(true) }, t('guide.skip')),
      h('span', { class: 'sp' }, `${i + 1}/${steps.length}`),
      i > 0 && h('button', { class: 'btn', onclick: () => show(i - 1, -1) }, t('guide.prev')),
      h('button', { class: 'btn primary', onclick: next }, i === steps.length - 1 ? t('guide.done') : t('guide.next'))));
  layer.replaceChildren(hole, tip);
  const tw = Math.min(330, innerWidth - 24), th = tip.offsetHeight || 150;
  let top = r.bottom + 14;
  if (top + th > innerHeight - 8) top = Math.max(8, r.top - th - 14);
  let left = Math.min(Math.max(12, r.left), innerWidth - tw - 12);
  tip.style.top = top + 'px'; tip.style.left = left + 'px';
  tip.querySelector('.btn.primary').focus({ preventScroll: true });
}
