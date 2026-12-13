// «Viaggio animato»: le pietre si muovono sulla mappa seguendo il calendario.
// Uno spostamento del 2025 avviene prima di uno del 2026: il tempo scorre uguale per tutte.
// Ogni pietra è una mini-foto, lascia dietro una scia sottile e, quando arriva a una tappa vera,
// segna un puntino piccolo. Sotto c'è la linea del tempo con la data attuale.
import { $, h, colorFor, isMobile, safeUrl } from './util.js';
import { t, getLang } from './i18n.js';
import { getMap, focusStyleFor } from './map.js';
import { photoIndex } from './core.js';

const L = window.L;
const DAY = 86400000;
const TARGET_S = 70;                 // a velocità 1× tutto il periodo dura ~70 secondi
const MIN_DAYS_PER_S = 3;            // ma mai più lento di 3 giorni al secondo (pietre singole)
const SPEEDS = [0.5, 1, 2, 4];
const IDLE_DAYS = 21, IDLE_BOOST = 6;   // se per 3 settimane non succede nulla, scorro 6 volte più veloce
const ICO_PLAY = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/></svg>';
const ICO_PAUSE = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><rect x="6" y="5" width="4.5" height="14" rx="1.2" fill="currentColor"/><rect x="13.5" y="5" width="4.5" height="14" rx="1.2" fill="currentColor"/></svg>';
const ICO_REPLAY = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" d="M4 12a8 8 0 1 0 2.4-5.7M4 4v4.5h4.5"/></svg>';
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const dayOf = (d) => Date.parse(d + 'T12:00:00Z');

let active = null;

export function isJourneyOpen() { return !!active; }

/**
 * Avvia l'animazione per le pietre date.
 * hooks.hideLayers() / hooks.showLayers(): nascondono/riportano i marcatori normali della mappa.
 */
export function openJourney(stones, hooks = {}) {
  closeJourney();
  const map = getMap();
  const list = stones.filter((s) => s.stops?.length && s.stops.every((p) => p.d && Number.isFinite(p.lat) && Number.isFinite(p.lon)));
  if (!map || !list.length) return;

  const small = isMobile();
  const ICON = small ? 26 : 30, DOT_R = small ? 2.6 : 3, TRAIL_W = small ? 1.2 : 1.4;
  const layer = L.layerGroup().addTo(map);
  const trailG = L.layerGroup().addTo(layer), dotG = L.layerGroup().addTo(layer), iconG = L.layerGroup().addTo(layer);

  // ---- dati per pietra: tappe in ordine di data
  let t0 = Infinity, t1 = -Infinity;
  const items = list.map((s) => {
    const stops = s.stops.map((p, i) => ({ p, i, T: dayOf(p.d) })).sort((a, b) => a.T - b.T || a.i - b.i);
    const T = stops.map((x) => x.T), P = stops.map((x) => [x.p.lat, x.p.lon]);
    t0 = Math.min(t0, T[0]); t1 = Math.max(t1, T.at(-1));
    const pi = photoIndex(s), img = safeUrl(s.stops[pi].img), col = colorFor(s.id);
    const html = `<span class="jr-ico" style="--c:${col}">${img ? `<i class="ph"><img src="${esc(img)}" alt="" referrerpolicy="no-referrer"${focusStyleFor(s.id, pi)}></i>` : ''}</span>`;
    const icon = L.divIcon({ className: '', html, iconSize: [ICON, ICON], iconAnchor: [ICON / 2, ICON / 2] });
    const marker = L.marker(P[0], { icon, interactive: false, keyboard: false });
    const trail = L.polyline([], { color: col, weight: TRAIL_W, opacity: 0.85, interactive: false, lineCap: 'round', lineJoin: 'round' });
    return { s, T, P, col, marker, trail, dots: [], k: -1, shown: false };
  });
  const events = [...new Set(items.flatMap((it) => it.T))].sort((a, b) => a - b);   // tutte le tappe, in ordine
  const span = Math.max(DAY, t1 - t0);
  const pad = Math.max(DAY, span * 0.02);          // un attimo di respiro prima e dopo
  const start = t0 - pad, end = t1 + pad;
  const baseRate = Math.max(span / TARGET_S, MIN_DAYS_PER_S * DAY);   // ms di calendario per secondo reale

  const st = { now: start, playing: true, speed: 1, raf: 0, last: 0, idle: false };

  // ---- barra in basso: play, data, contatori, velocità, linea del tempo
  const btnPlay = h('button', { type: 'button', class: 'jr-play', 'aria-label': t('journey.pause') });
  const dateEl = h('b', { class: 'jr-date', 'aria-live': 'off' });
  const countEl = h('small', { class: 'jr-count' });
  const btnSpeed = h('button', { type: 'button', class: 'jr-speed', title: t('journey.speed') });
  const btnClose = h('button', { type: 'button', class: 'jr-close', 'aria-label': t('common.close') }, '✕');
  const range = h('input', { type: 'range', class: 'jr-range', min: '0', max: '1000', step: '1', value: '0', 'aria-label': t('journey.timeline') });
  const ticks = h('div', { class: 'jr-ticks', 'aria-hidden': 'true' });
  const fmtYear = new Date(start).getUTCFullYear(), lastYear = new Date(end).getUTCFullYear();
  for (let y = fmtYear + 1; y <= lastYear; y++) {
    const x = (Date.UTC(y, 0, 1) - start) / (end - start);
    if (x > 0.02 && x < 0.98) ticks.append(h('span', { style: { left: `${x * 100}%` } }, String(y)));
  }
  const bar = h('div', { class: 'jr-bar', role: 'region', 'aria-label': t('journey.title') },
    h('div', { class: 'jr-row' }, btnPlay, h('div', { class: 'jr-info' }, dateEl, countEl), btnSpeed, btnClose),
    h('div', { class: 'jr-track' }, range, ticks));
  document.body.append(bar);
  document.body.classList.add('journey');
  hooks.hideLayers?.();

  const dfmt = new Intl.DateTimeFormat(getLang(), { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  const nfmt = new Intl.NumberFormat(getLang());

  function setPlaying(on) {
    st.playing = on;
    if (on && st.now >= end) reset();
    btnPlay.innerHTML = on ? ICO_PAUSE : (st.now >= end ? ICO_REPLAY : ICO_PLAY);
    btnPlay.setAttribute('aria-label', t(on ? 'journey.pause' : st.now >= end ? 'journey.replay' : 'journey.play'));
    st.last = 0;
    if (on && !st.raf) st.raf = requestAnimationFrame(frame);
  }
  function setSpeed(v) { st.speed = v; btnSpeed.textContent = `${String(v).replace('.', getLang() === 'en' ? '.' : ',')}×`; }
  function reset() {
    st.now = start;
    for (const it of items) { it.k = -1; it.trail.setLatLngs([]); for (const d of it.dots) dotG.removeLayer(d); it.dots = []; }
  }

  /** Disegna lo stato al tempo st.now (funziona anche andando indietro con la linea del tempo). */
  function draw() {
    const now = st.now;
    let visible = 0, reached = 0;
    for (const it of items) {
      const { T, P } = it;
      let k = 0; while (k < T.length && T[k] <= now) k++;        // tappe già raggiunte
      if (k === 0) {
        if (it.shown) { iconG.removeLayer(it.marker); trailG.removeLayer(it.trail); it.shown = false; }
        for (const d of it.dots) dotG.removeLayer(d); it.dots = []; it.k = 0;
        continue;
      }
      visible++; reached += k - 1;
      if (!it.shown) { trailG.addLayer(it.trail); iconG.addLayer(it.marker); it.shown = true; }
      // puntini sulle tappe raggiunte (aggiunti o tolti se si torna indietro)
      while (it.dots.length < k) {
        const q = P[it.dots.length];
        it.dots.push(L.circleMarker(q, { radius: DOT_R, color: '#fff', weight: 1.2, fillColor: it.col, fillOpacity: 1, interactive: false }).addTo(dotG));
      }
      while (it.dots.length > k) dotG.removeLayer(it.dots.pop());
      let pos;
      if (k >= T.length) pos = P.at(-1);
      else {
        const f = (now - T[k - 1]) / Math.max(1, T[k] - T[k - 1]);
        pos = [P[k - 1][0] + (P[k][0] - P[k - 1][0]) * f, P[k - 1][1] + (P[k][1] - P[k - 1][1]) * f];
      }
      const moving = k < T.length;
      if (moving || it.k !== k) {
        it.marker.setLatLng(pos);
        it.trail.setLatLngs(moving ? [...P.slice(0, k), pos] : P.slice(0, k));
      }
      it.k = k;
    }
    dateEl.textContent = dfmt.format(new Date(Math.min(Math.max(now, t0), t1)));
    countEl.textContent = (st.idle && st.playing && now < end ? '⏩ ' : '') + t('journey.count', { n: nfmt.format(visible), m: nfmt.format(reached) });
    range.value = String(Math.round(((now - start) / (end - start)) * 1000));
  }

  function frame(ts) {
    st.raf = 0;
    if (!active) return;
    if (st.playing) {
      if (st.last) {
        let i = 0; while (i < events.length && events[i] <= st.now) i++;      // prossima tappa (pochi elementi: va bene)
        st.idle = i >= events.length || events[i] - st.now > IDLE_DAYS * DAY;
        st.now = Math.min(end, st.now + ((ts - st.last) / 1000) * baseRate * st.speed * (st.idle ? IDLE_BOOST : 1));
      }
      st.last = ts;
      draw();
      if (st.now >= end) { setPlaying(false); return; }
      st.raf = requestAnimationFrame(frame);
    }
  }

  btnPlay.addEventListener('click', () => setPlaying(!st.playing));
  btnSpeed.addEventListener('click', () => setSpeed(SPEEDS[(SPEEDS.indexOf(st.speed) + 1) % SPEEDS.length]));
  btnClose.addEventListener('click', () => closeJourney());
  let wasPlaying = false;
  range.addEventListener('pointerdown', () => { wasPlaying = st.playing; st.playing = false; });
  range.addEventListener('input', () => { st.now = start + (Number(range.value) / 1000) * (end - start); draw(); if (!st.playing) setPlaying(false); });
  range.addEventListener('change', () => { if (wasPlaying) setPlaying(true); wasPlaying = false; });
  const onKey = (e) => {
    if (e.target?.closest?.('input:not(.jr-range), textarea, select')) return;
    if (e.key === 'Escape') closeJourney();
    else if (e.key === ' ') { e.preventDefault(); setPlaying(!st.playing); }
  };
  document.addEventListener('keydown', onKey);

  // inquadro tutte le tappe, lasciando spazio alla barra in basso
  const bounds = L.latLngBounds(items.flatMap((it) => it.P));
  map.fitBounds(bounds.pad(0.08), { paddingTopLeft: [20, small ? 70 : 80], paddingBottomRight: [20, small ? 150 : 130], maxZoom: 13, animate: false });

  active = { close: () => {
    cancelAnimationFrame(st.raf); st.raf = 0;
    document.removeEventListener('keydown', onKey);
    map.removeLayer(layer); bar.remove();
    document.body.classList.remove('journey');
    hooks.showLayers?.();
  } };
  setSpeed(1);
  draw();
  setPlaying(true);
}

export function closeJourney() {
  if (!active) return;
  const a = active; active = null; a.close();
}
