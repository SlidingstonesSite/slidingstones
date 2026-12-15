// Introduzione + chi siamo: la prima schermata del sito.
// Animazioni leggere (SVG e CSS); con «riduci movimento» attivo restano ferme.
import { h, safeUrl } from './util.js';
import { t, nf, fmtDist, fmtDate } from './i18n.js';
import { flag, photoIndex, smallImg } from './core.js';

export const INSTAGRAM = 'https://www.instagram.com/slidingstones/';
export const EMAIL = 'slidingstones.mail@gmail.com';
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const SVGNS = 'http://www.w3.org/2000/svg';
const S = (tag, attrs = {}, ...kids) => { const el = document.createElementNS(SVGNS, tag); for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v); el.append(...kids); return el; };

/** Il sassolino che viaggia lungo un percorso che si disegna. */
function heroArt() {
  const d = 'M24,212 C110,120 190,236 286,160 S440,52 576,82';
  const dur = '7s';
  const svg = S('svg', { viewBox: '0 0 600 250', class: 'hero-art', 'aria-hidden': 'true', focusable: 'false' },
    S('defs', {}, S('radialGradient', { id: 'hs-g', cx: '38%', cy: '32%', r: '70%' },
      S('stop', { offset: '0', 'stop-color': '#c9c3b8' }), S('stop', { offset: '.6', 'stop-color': '#8d867b' }), S('stop', { offset: '1', 'stop-color': '#5f5a52' }))),
    S('path', { d, class: 'hp-base' }),
    S('path', { d, class: 'hp-run', pathLength: '1' }, S('animate', { attributeName: 'stroke-dashoffset', values: '1;0;0', keyTimes: '0;.85;1', dur, repeatCount: 'indefinite' })),
    ...[[24, 212], [286, 160], [576, 82]].map(([x, y], i) => S('circle', { cx: x, cy: y, r: 6, class: 'hp-stop', style: `animation-delay:${i * 0.35}s` })),
    S('g', { class: 'hp-stone' },
      S('ellipse', { cx: 0, cy: 6, rx: 22, ry: 6, class: 'hp-shadow' }),
      S('path', { d: 'M-20,2 C-22,-12 -8,-20 4,-19 C16,-18 23,-9 21,1 C19,9 8,11 -4,10 C-14,9 -19,8 -20,2Z', fill: 'url(#hs-g)' }),
      S('circle', { cx: -6, cy: -8, r: 3.2, fill: '#f59e0b' }), S('circle', { cx: 6, cy: -5, r: 2.6, fill: '#0ea5e9' }), S('circle', { cx: 0, cy: 2, r: 2.4, fill: '#ec4899' }),
      S('animateMotion', { path: d, dur, repeatCount: 'indefinite', keyPoints: '0;1;1', keyTimes: '0;.85;1', calcMode: 'linear' })));
  if (reduced()) queueMicrotask(() => { try { svg.pauseAnimations(); svg.setCurrentTime(6); } catch { /* vecchi browser */ } });
  return svg;
}

/** Numero che sale fino al valore quando entra nello schermo. */
function counter(value, fmt) {
  const b = h('b', {}, fmt(reduced() ? value : 0));
  b.dataset.to = String(value);
  b._fmt = fmt;
  return b;
}
function runCounters(root) {
  const els = [...root.querySelectorAll('b[data-to]')];
  if (reduced() || !('IntersectionObserver' in window)) { for (const b of els) b.textContent = b._fmt(Number(b.dataset.to)); return; }
  const io = new IntersectionObserver((ents) => {
    for (const e of ents) if (e.isIntersecting) {
      io.unobserve(e.target);
      const b = e.target, to = Number(b.dataset.to), t0 = performance.now(), D = 1400;
      const step = (now) => { const k = Math.min(1, (now - t0) / D), v = to * (1 - (1 - k) ** 3); b.textContent = b._fmt(k < 1 ? v : to); if (k < 1) requestAnimationFrame(step); };
      requestAnimationFrame(step);
    }
  }, { threshold: 0.4 });
  for (const b of els) io.observe(b);
}

/** Ultimi spostamenti: pietre con almeno uno spostamento, dalla più recente. */
function latest(stones, n = 6) {
  return stones.filter((s) => s.moves > 0 && s.last).sort((a, b) => (b.last > a.last ? 1 : b.last < a.last ? -1 : 0)).slice(0, n);
}

/** Sfondo dell'intera pagina: un mosaico di miniature molto attenuato. Su PC resta visibile solo ai lati, così non disturba la lettura. */
function backdrop(stones) {
  const pics = [];
  for (const s of stones) for (const p of s.stops) if (p.mini) pics.push(p.mini);
  if (pics.length < 8) return null;
  for (let i = pics.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pics[i], pics[j]] = [pics[j], pics[i]]; }
  const n = Math.min(pics.length, 48);
  const cols = [0, 1, 2, 3, 4, 5].map((c) => h('div', { class: 'hm-bg-col' + (c % 2 ? ' up' : '') },
    ...[0, 1].flatMap(() => pics.slice(0, n).filter((_, i) => i % 6 === c).map((src) => h('img', { src, alt: '', loading: 'lazy', decoding: 'async', onerror: (e) => { e.target.remove(); } })))));
  return h('div', { class: 'hm-bg', 'aria-hidden': 'true' }, ...cols, h('div', { class: 'hm-bg-veil' }));
}

/** Album di foto a caso tra tutte le pietre pubblicate: scorre da solo, ma si può sfogliare (trascinando, con le frecce o con la tastiera). Un clic sulla prima apre la pietra. */
function photoStack(stones, { openStone, placeOf }) {
  const pool = stones.filter((s) => s.stops.some((p) => p.img || p.mini));
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  const items = pool.slice(0, 10);
  if (items.length < 3) return heroArt();
  let front = 0, timer = null, drag = null;
  const cap = h('p', { class: 'hm-stack-cap', 'aria-live': 'polite' });
  const cards = items.map((s, i) => {
    const p = s.stops[photoIndex(s)], last = s.stops[s.stops.length - 1];
    const full = safeUrl(p?.img), mini = p?.mini || '';
    const img = h('img', { src: full || mini, alt: '', draggable: 'false', referrerpolicy: 'no-referrer', decoding: 'async', loading: i < 3 ? 'eager' : 'lazy', onerror: (e) => { if (mini && e.target.getAttribute('src') !== mini) e.target.src = mini; else e.target.remove(); } });
    const b = h('button', { class: 'hm-stack-card', type: 'button', 'aria-label': `${s.id} · ${t('home.open_stone')}` }, img,
      h('span', { class: 'tag' }, h('b', {}, s.id), ' ', flag(last.cc), ' ', t('stone.moves_n', { n: s.moves })));
    b.addEventListener('click', (e) => {
      if (drag?.moved) { e.preventDefault(); return; }
      const k = b.dataset.k;
      if (k === '0') openStone(s.id); else go(front + (k === '-1' ? -1 : 1));
    });
    return b;
  });
  const dots = h('div', { class: 'hm-stack-dots' }, ...items.map((s, i) => h('button', { type: 'button', 'aria-label': s.id, onclick: () => go(i) })));
  function lay() {
    // a destra la successiva, a sinistra la precedente: toccarle fa come le frecce
    cards.forEach((c, i) => { const k = (i - front + cards.length) % cards.length; c.dataset.k = String(k === cards.length - 1 ? -1 : Math.min(k, 2)); c.tabIndex = k === 0 ? 0 : -1; });
    [...dots.children].forEach((d, i) => d.setAttribute('aria-current', i === front ? 'true' : 'false'));
    const s = items[front], last = s.stops[s.stops.length - 1];
    cap.textContent = `${s.id} · ${placeOf(last) || ''} · ${fmtDist(s.km)}`;
  }
  const go = (i) => { front = (i + cards.length) % cards.length; lay(); restart(); };
  const stop = () => clearInterval(timer);
  const restart = () => { stop(); if (!reduced()) timer = setInterval(() => { if (!document.body.contains(wrap)) return stop(); if (!document.hidden) { front = (front + 1) % cards.length; lay(); } }, 4200); };
  const arrow = (dir, label) => h('button', { class: 'hm-stack-arrow ' + (dir < 0 ? 'prev' : 'next'), type: 'button', 'aria-label': label, onclick: () => go(front + dir) }, dir < 0 ? '‹' : '›');
  const deck = h('div', { class: 'hm-stack-cards' }, ...cards);
  // trascinamento (mouse o dito): a sinistra la successiva, a destra la precedente
  deck.addEventListener('pointerdown', (e) => { if (e.button !== 0) return; drag = { x: e.clientX, y: e.clientY, moved: false }; stop(); });
  deck.addEventListener('pointermove', (e) => {
    if (!drag) return; const dx = e.clientX - drag.x;
    if (!drag.moved && Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(e.clientY - drag.y)) { drag.moved = true; deck.setPointerCapture?.(e.pointerId); }
    if (drag.moved) { cards[front].style.transition = 'none'; cards[front].style.setProperty('--dx', dx + 'px'); }
  });
  const end = (e) => {
    if (!drag) return; const dx = e.clientX - drag.x; cards[front].style.removeProperty('--dx'); cards[front].style.transition = '';
    if (drag.moved && Math.abs(dx) > 45) go(front + (dx < 0 ? 1 : -1)); else restart();
    setTimeout(() => { drag = null; }, 0);
  };
  deck.addEventListener('pointerup', end); deck.addEventListener('pointercancel', end);
  const wrap = h('div', { class: 'hm-stack', role: 'region', 'aria-roledescription': 'carousel', 'aria-label': t('home.album') },
    h('div', { class: 'hm-stack-stage' }, arrow(-1, t('home.prev')), deck, arrow(1, t('home.next'))), cap, dots);
  wrap.addEventListener('keydown', (e) => { if (e.key === 'ArrowLeft') go(front - 1); else if (e.key === 'ArrowRight') go(front + 1); });
  wrap.addEventListener('mouseenter', stop);
  wrap.addEventListener('mouseleave', restart);
  wrap.addEventListener('focusin', stop);
  lay(); restart();
  return wrap;
}

export function renderHome(root, app, { go, openStone, placeOf = () => '', onFound = null }) {
  const stones = app.stones ?? [];
  const km = stones.reduce((a, s) => a + (s.km || 0), 0);
  const moves = stones.reduce((a, s) => a + (s.moves || 0), 0);
  const countries = new Set(stones.flatMap((s) => s.cc ?? [])).size;
  const step = (ico, k, i) => h('li', {}, h('span', { class: 'n', 'aria-hidden': 'true' }, String(i + 1)), h('span', { class: 'ico', 'aria-hidden': 'true' }, ico), h('span', {}, t(k)));
  const card = (s) => {
    const idx = photoIndex(s), p = s.stops[s.stops.length - 1], img = safeUrl(s.stops[idx]?.img), mini = s.stops[idx]?.mini || '';
    const place = placeOf(p);
    return h('button', { class: 'hm-card', onclick: () => openStone(s.id), 'aria-label': `${s.id} · ${t('home.open_stone')}` },
      h('span', { class: 'ph' }, img || mini ? h('img', { src: img || mini, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer', onerror: (e) => { if (mini && e.target.getAttribute('src') !== mini) e.target.src = mini; else e.target.remove(); } }) : null,
        h('span', { class: 'mv' }, t('stone.moves_n', { n: s.moves }))),
      h('span', { class: 'tx' }, h('b', {}, s.id), h('span', {}, `${flag(p.cc)} ${place || ''}`), h('small', {}, `${fmtDate(p.d, p.a)} · ${fmtDist(s.km)}`)));
  };
  const last = latest(stones);
  root.replaceChildren(backdrop(stones) ?? '', h('div', { class: 'hm' },
    h('header', { class: 'hm-hero' },
      h('div', { class: 'hm-brandbox' },
        h('h1', { class: 'hm-name' }, h('span', { class: 'hm-name-ico', 'aria-hidden': 'true' }, '🪨'), 'SlidingStones'),
        h('p', { class: 'hm-tag' }, t('home.title'))),
      h('div', { class: 'hm-album' }, photoStack(stones, { openStone, placeOf })),
      h('div', { class: 'hm-intro' },
        h('p', { class: 'hm-lead' }, t('home.lead')),
        h('div', { class: 'hm-cta' },
          onFound ? h('button', { class: 'btn primary xl hm-found', onclick: onFound }, '📸 ', t('home.found')) : null,
          h('button', { class: 'btn xl' + (onFound ? '' : ' primary'), onclick: () => go('map') }, '🗺️ ', t('home.cta_map'))))),
    h('section', { class: 'hm-nums' },
      h('div', {}, counter(stones.length, (v) => nf(Math.round(v))), h('span', {}, t('info.n_stones'))),
      h('div', {}, counter(moves, (v) => nf(Math.round(v))), h('span', {}, t('info.n_moves'))),
      h('div', {}, counter(km, (v) => fmtDist(v, 0)), h('span', {}, t('info.n_km'))),
      h('div', {}, counter(countries, (v) => nf(Math.round(v))), h('span', {}, t('home.n_countries')))),
    last.length ? h('section', { class: 'hm-sec' },
      h('div', { class: 'hm-sec-head' }, h('h2', {}, t('home.latest')), h('button', { class: 'link', type: 'button', onclick: () => go('map') }, t('home.all_map'), ' →')),
      h('div', { class: 'hm-cards' }, ...last.map(card))) : null,
    h('section', { class: 'hm-sec' },
      h('h2', {}, t('info.how')),
      h('ol', { class: 'hm-steps' }, step('🎨', 'info.s1', 0), step('🌍', 'info.s2', 1), step('📸', 'info.s3', 2), step('🗺️', 'info.s4', 3))),
    footer(go)));
  runCounters(root);
}

const footer = (go) => h('footer', { class: 'hm-foot' },
  h('button', { class: 'link', type: 'button', onclick: () => go('about') }, t('home.cta_about')),
  h('span', {}, ' · '),
  h('button', { class: 'link', type: 'button', onclick: () => go('terms') }, t('nav.terms')),
  h('span', {}, ' · '),
  h('span', {}, t('info.credits'), ' ', h('a', { href: 'https://www.geonames.org', target: '_blank', rel: 'noopener noreferrer' }, 'GeoNames'), ' (CC BY 4.0).'));

/** «Chi siamo»: si apre dal menu ⚙️ (sopra «Termini e privacy») e dal fondo dell'introduzione. */
export function renderAbout(root, { go }) {
  const fun = h('p', { class: 'hm-fun', 'aria-live': 'polite' }, t('info.fun' + Math.floor(Math.random() * 8)));
  let funI = 0;
  root.replaceChildren(h('article', { class: 'hm ab' },
    h('header', { class: 'ab-head' }, h('span', { class: 'ab-ico', 'aria-hidden': 'true' }, '🪨'),
      h('div', {}, h('p', { class: 'hm-kicker' }, 'SlidingStones'), h('h1', {}, t('home.about_title')))),
    h('section', { class: 'hm-about' },
      h('div', {}, h('p', {}, t('home.about_1')), h('p', {}, t('home.about_2'))),
      h('div', { class: 'hm-about-side' },
        h('div', { class: 'hm-fun-box' }, fun,
          h('button', { class: 'link', type: 'button', onclick: () => { funI = (funI + 1) % 8; fun.textContent = t('info.fun' + funI); } }, t('info.another'), ' ↻')),
        h('div', { class: 'hm-contacts' },
          h('a', { class: 'btn primary', href: INSTAGRAM, target: '_blank', rel: 'noopener noreferrer' }, '📷 ', t('home.instagram')),
          h('a', { class: 'btn', href: 'mailto:' + EMAIL }, '✉️ ', EMAIL)))),
    h('section', { class: 'hm-sec' },
      h('h2', {}, t('info.how')),
      h('ol', { class: 'hm-steps' }, ...[['🎨', 'info.s1'], ['🌍', 'info.s2'], ['📸', 'info.s3'], ['🗺️', 'info.s4']].map(([ico, k], i) =>
        h('li', {}, h('span', { class: 'n', 'aria-hidden': 'true' }, String(i + 1)), h('span', { class: 'ico', 'aria-hidden': 'true' }, ico), h('span', {}, t(k)))))),
    footer(go)));
  root.scrollTop = 0;
}
