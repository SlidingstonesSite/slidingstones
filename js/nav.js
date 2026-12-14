// Barra delle schermate.
// PC: schede nell'intestazione (Introduzione · Mappa · Statistiche · Termini).
// Telefono: una riga sopra l'intestazione con «‹ Indietro» e solo il nome della schermata attuale
// (toccandolo si apre l'elenco delle altre).
// Quali schermate si vedono lo decidono gli admin (impostazioni pubbliche del Worker, in cache).
import { $, h } from './util.js';
import { t } from './i18n.js';
import { CONFIG } from './config.js';

export const VIEWS = ['home', 'map', 'stats', 'terms'];
const ICON = { home: '🏠', map: '🗺️', stats: '📊', terms: '📜' };
const LABEL = { home: 'nav.home', map: 'nav.map', stats: 'nav.stats', terms: 'nav.terms' };
const DEFAULT = { v: 1, start: 'home', screens: { home: 'all', map: 'all', stats: 'all' } };
const KEY = 'siteCfg.v1';

let cfg = load(), current = null, onGo = () => {};
const trail = [];          // schermate visitate, per il pulsante «Indietro»

function valid(c) {
  if (!c || typeof c !== 'object' || !c.screens || typeof c.screens !== 'object') return null;
  const screens = {};
  for (const v of ['home', 'map', 'stats']) screens[v] = c.screens[v] === 'hidden' ? 'hidden' : 'all';
  if (!Object.values(screens).includes('all')) return null;
  const start = ['home', 'map', 'stats'].includes(c.start) && screens[c.start] === 'all' ? c.start : Object.keys(screens).find((v) => screens[v] === 'all');
  return { v: 1, start, screens };
}
function load() { try { return valid(JSON.parse(localStorage.getItem(KEY))) ?? DEFAULT; } catch { return DEFAULT; } }

/** Le impostazioni più recenti (al massimo ~3 s di attesa; altrimenti restano quelle dell'ultima visita). */
export async function refreshCfg() {
  if (!CONFIG.WORKER_URL) return cfg;
  try {
    const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 3000);
    const r = await fetch(CONFIG.WORKER_URL + '/api/config', { signal: ctl.signal, credentials: 'omit' });
    clearTimeout(tm);
    const c = valid((await r.json())?.cfg);
    if (c) { cfg = c; localStorage.setItem(KEY, JSON.stringify(c)); }
  } catch { /* offline o Worker lento: si usa l'ultima configurazione nota */ }
  render();
  return cfg;
}

export const getCfg = () => cfg;
export const allowed = (v) => v === 'terms' || (VIEWS.includes(v) && cfg.screens[v] === 'all');
export const startView = () => cfg.start;
const visible = () => VIEWS.filter(allowed);

export function initNav({ go }) {
  onGo = go;
  $('#sb-back').addEventListener('click', back);
  const btn = $('#sb-title'), menu = $('#sb-menu');
  const close = () => { menu.hidden = true; btn.setAttribute('aria-expanded', 'false'); };
  btn.addEventListener('click', (e) => { e.stopPropagation(); menu.hidden = !menu.hidden; btn.setAttribute('aria-expanded', String(!menu.hidden)); });
  document.addEventListener('click', (e) => { if (!menu.contains(e.target)) close(); });
  menu.addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (b) { close(); onGo(b.dataset.v); } });
  $('#tabs').addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (b) onGo(b.dataset.v); });
  render();
}

/** Da chiamare a ogni cambio di schermata. */
export function setCurrent(v) {
  if (trail.at(-1) !== v) { if (trail.at(-2) === v) trail.pop(); else trail.push(v); }
  if (trail.length > 20) trail.splice(0, trail.length - 20);
  current = v;
  render();
}

function back() {
  trail.pop();
  const prev = trail.pop();
  onGo(prev && allowed(prev) ? prev : cfg.start);
}

export function render() {
  if (!$('#tabs')) return;
  const vis = visible();
  $('#tabs').replaceChildren(...vis.map((v) => h('button', { class: 'tab' + (v === current ? ' on' : ''), 'data-v': v, 'aria-current': v === current ? 'page' : 'false' },
    h('span', { 'aria-hidden': 'true' }, ICON[v]), ' ', t(LABEL[v]))));
  if (current) {
    $('#sb-title-txt').textContent = `${ICON[current]} ${t(LABEL[current])}`;
    $('#sb-back').hidden = current === cfg.start && trail.length <= 1;
  }
  $('#sb-menu').replaceChildren(...vis.map((v) => h('button', { class: 'menu-row' + (v === current ? ' on' : ''), 'data-v': v, 'aria-current': v === current ? 'page' : 'false' },
    h('span', {}, t(LABEL[v])), h('span', { 'aria-hidden': 'true' }, ICON[v]))));
}
