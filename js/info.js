// Schermata "Informazioni": qualche frase simpatica, come funziona, due numeri. Nessun link esterno.
import { $, h } from './util.js';
import { t, nf, fmtDist } from './i18n.js';

const N_FUN = 8;

export function openInfo(app) {
  const root = $('#info-root');
  const km = app.stones.reduce((a, s) => a + (s.km || 0), 0);
  const moves = app.stones.reduce((a, s) => a + (s.moves || 0), 0);
  let i = Math.floor(Math.random() * N_FUN);
  const fun = h('p', { class: 'info-fun', 'aria-live': 'polite' }, t('info.fun' + i));
  const close = () => { root.replaceChildren(); document.removeEventListener('keydown', onKey); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  const step = (ico, k) => h('li', {}, h('span', { class: 'ico', 'aria-hidden': 'true' }, ico), h('span', {}, t(k)));
  root.replaceChildren(h('div', { class: 'modal-back', onclick: (e) => { if (e.target.classList.contains('modal-back')) close(); } },
    h('div', { class: 'modal info', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'info-title' },
      h('header', {}, h('h2', { id: 'info-title' }, '🪨 SlidingStones', h('small', { class: 'info-sub' }, t('info.title'))), h('button', { class: 'btn icon', 'aria-label': t('common.close'), onclick: close }, '✕')),
      h('div', { class: 'body' },
        h('div', { class: 'info-hero' },
          h('div', { class: 'info-stone', 'aria-hidden': 'true' }, '🪨'),
          fun,
          h('button', { class: 'link', type: 'button', onclick: () => { i = (i + 1) % N_FUN; fun.textContent = t('info.fun' + i); } }, t('info.another'))),
        h('div', { class: 'info-nums' },
          h('div', {}, h('b', {}, nf(app.stones.length)), h('span', {}, t('info.n_stones'))),
          h('div', {}, h('b', {}, nf(moves)), h('span', {}, t('info.n_moves'))),
          h('div', {}, h('b', {}, fmtDist(km, 0)), h('span', {}, t('info.n_km')))),
        h('p', { class: 'hint center' }, km >= 40075 ? t('info.equator_x', { n: nf(km / 40075, { maximumFractionDigits: 1 }) }) : t('info.equator', { p: nf((km / 40075) * 100, { maximumFractionDigits: 1 }) })),
        h('h3', {}, t('info.how')),
        h('ol', { class: 'info-steps' }, step('🎨', 'info.s1'), step('🌍', 'info.s2'), step('📸', 'info.s3'), step('🗺️', 'info.s4')),
        h('p', { class: 'hint' }, t('info.privacy')),
        h('p', { class: 'hint small' }, t('info.credits'), ' ', h('a', { href: 'https://www.geonames.org', target: '_blank', rel: 'noopener noreferrer' }, 'GeoNames'), ' (CC BY 4.0).')))));
  root.querySelector('.modal .btn.icon').focus();
}
