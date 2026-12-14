// Barra delle schermate.
// PC: schede nell'intestazione (Introduzione · Mappa · Statistiche · Termini).
// Telefono: una riga sopra l'intestazione con «‹ Indietro» e solo il nome della schermata attuale
// (toccandolo si apre l'elenco delle altre).
// Quali schermate si vedono lo decidono gli admin (impostazioni pubbliche del Worker, in cache).
import { $, h } from './util.js';
import { t } from './i18n.js';
import { CONFIG } from './config.js';
import { isSignedIn } from './auth.js';

export const VIEWS = ['home', 'map', 'stats', 'records', 'terms', 'account'];
const SCREENS = ['home', 'map', 'stats', 'records'];
const ICON = { home: '🏠', map: '🗺️', stats: '📊', records: '🏆', terms: '📜', account: '👤' };
const LABEL = { home: 'nav.home', map: 'nav.map', stats: 'nav.stats', records: 'nav.records', terms: 'nav.terms', account: 'nav.account' };
const ASK = ['off', 'optional', 'required'];
const ACCT0 = { on: false, username: 'optional', names: 'off', contacts: true, delStones: false };
const HID0 = { code: false, photo: false };   // pietre nascoste: riconosciute dal codice / dalla foto (lo decide l'admin)
const DEFAULT = { v: 1, start: 'home', screens: { home: 'all', map: 'all', stats: 'all', records: 'all' }, acct: ACCT0, google: '', hidden: HID0 };
const KEY = 'siteCfg.v1';

let cfg = load(), current = null, onGo = () => {};
const trail = [];          // schermate visitate, per il pulsante «Indietro»

function valid(c) {
  if (!c || typeof c !== 'object' || !c.screens || typeof c.screens !== 'object') return null;
  const screens = {};
  for (const v of SCREENS) screens[v] = ['hidden', 'account'].includes(c.screens[v]) ? c.screens[v] : 'all';
  if (!Object.values(screens).includes('all')) return null;
  const start = SCREENS.includes(c.start) && screens[c.start] === 'all' ? c.start : Object.keys(screens).find((v) => screens[v] === 'all');
  const x = c.acct && typeof c.acct === 'object' ? c.acct : {};
  const acct = { on: x.on === true, contacts: x.contacts !== false, delStones: x.delStones === true,
    username: ASK.includes(x.username) ? x.username : ACCT0.username, names: ASK.includes(x.names) ? x.names : ACCT0.names };
  const google = typeof c.google === 'string' && /^[0-9A-Za-z.-]{3,120}\.apps\.googleusercontent\.com$/.test(c.google) ? c.google : '';
  if (!acct.on || !google) { acct.on = false; for (const v in screens) if (screens[v] === 'account') screens[v] = 'hidden'; }
  const hd = c.hidden && typeof c.hidden === 'object' ? c.hidden : {};
  const hidden = { code: hd.code === true, photo: hd.photo === true };
  return { v: 1, start, screens, acct, google, hidden };
}
function load() { try { return valid(JSON.parse(localStorage.getItem(KEY))) ?? DEFAULT; } catch { return DEFAULT; } }

/** Le impostazioni più recenti (al massimo ~3 s di attesa; altrimenti restano quelle dell'ultima visita). */
export async function refreshCfg() {
  if (!CONFIG.WORKER_URL) return cfg;
  try {
    const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 3000);
    const r = await fetch(CONFIG.WORKER_URL + '/api/config', { signal: ctl.signal, credentials: 'omit' });
    clearTimeout(tm);
    const j = await r.json();
    const c = valid(j?.cfg && { ...j.cfg, google: j.google });
    if (c) { cfg = c; localStorage.setItem(KEY, JSON.stringify(c)); }
    if (j?.tagfix && typeof j.tagfix === 'object' && !Array.isArray(j.tagfix)) tagFix = j.tagfix;
  } catch { /* offline o Worker lento: si usa l'ultima configurazione nota */ }
  render();
  return cfg;
}

export const getCfg = () => cfg;
let tagFix = {};
/** Correzioni manuali delle caratteristiche decise dagli admin: { ID: { a: [aggiunte], d: [tolte] } }. */
export const getTagFix = () => tagFix;
export const acctOn = () => cfg.acct.on;
/** Schermata riservata a chi ha un account, ma non si è ancora fatto l'accesso. */
export const locked = (v) => cfg.screens[v] === 'account' && !isSignedIn();
export const allowed = (v) => v === 'terms' || (v === 'account' && acctOn()) || (VIEWS.includes(v) && (cfg.screens[v] === 'all' || (cfg.screens[v] === 'account' && isSignedIn())));
export const startView = () => cfg.start;
// «Termini e privacy» non sta nella barra: è nel menu ⚙️ e in fondo all'introduzione (sempre raggiungibile)
const visible = () => VIEWS.filter((v) => v !== 'terms' && (allowed(v) || locked(v)));
const label = (v) => (v === 'account' && !isSignedIn() ? t('nav.signin') : t(LABEL[v]));
const icon = (v) => (locked(v) ? '🔒' : ICON[v]);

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
    h('span', { 'aria-hidden': 'true' }, icon(v)), ' ', label(v))));
  if (current) {
    $('#sb-title-txt').textContent = `${ICON[current]} ${label(current)}`;
    $('#sb-back').hidden = current === cfg.start && trail.length <= 1;
  }
  $('#sb-menu').replaceChildren(...vis.map((v) => h('button', { class: 'menu-row' + (v === current ? ' on' : ''), 'data-v': v, 'aria-current': v === current ? 'page' : 'false' },
    h('span', {}, label(v)), h('span', { 'aria-hidden': 'true' }, icon(v)))));
}
