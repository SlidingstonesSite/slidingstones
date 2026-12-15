// Barra delle schermate.
// PC: schede nell'intestazione (Introduzione · Mappa · Statistiche · Termini).
// Telefono: una riga sopra l'intestazione con «‹ Indietro» e solo il nome della schermata attuale
// (toccandolo si apre l'elenco delle altre).
// Quali schermate si vedono lo decidono gli admin (impostazioni pubbliche del Worker, in cache).
import { $, h } from './util.js';
import { t } from './i18n.js';
import { CONFIG } from './config.js';
import { isSignedIn, getMe } from './auth.js';

export const VIEWS = ['home', 'map', 'stats', 'records', 'events', 'polls', 'create', 'about', 'terms', 'account'];
const SCREENS = ['home', 'map', 'stats', 'records', 'create', 'events', 'polls'];
const ICON = { home: '🏠', map: '🗺️', stats: '📊', records: '🏆', create: '🎨', events: '📅', polls: '🗳️', about: '🪨', terms: '📜', account: '👤' };
const LABEL = { home: 'nav.home', map: 'nav.map', stats: 'nav.stats', records: 'nav.records', create: 'nav.create', events: 'nav.events', polls: 'nav.polls', about: 'home.cta_about', terms: 'nav.terms', account: 'nav.account' };
const ASK = ['off', 'optional', 'required'];
const ACCT0 = { on: false, username: 'optional', names: 'off', contacts: true, delStones: false };
const HID0 = { code: false, photo: false };   // pietre nascoste: riconosciute dal codice / dalla foto (lo decide l'admin)
const CREATE0 = { a: false, b: false, c: false, group: 'SU', days: 30, max: 3 };
const EDIT0 = { crop: true, color: true, styles: ['pixel', 'box', 'emoji', 'text', 'image'] };
const DEFAULT = { v: 1, start: 'home', screens: { home: 'all', map: 'all', stats: 'all', records: 'all', create: 'hidden', events: 'hidden', polls: 'hidden' }, acct: ACCT0, google: '', hidden: HID0, create: CREATE0, groups: [], events: [], edit: EDIT0 };
const BASE_ID = CONFIG.ID_PATTERN;
const KEY = 'siteCfg.v1';

let cfg = load(), current = null, onGo = () => {};
const trail = [];          // schermate visitate, per il pulsante «Indietro»

function valid(c) {
  if (!c || typeof c !== 'object' || !c.screens || typeof c.screens !== 'object') return null;
  const screens = {};
  for (const v of SCREENS) screens[v] = ['hidden', 'account', 'all'].includes(c.screens[v]) ? c.screens[v] : v === 'create' || v === 'events' || v === 'polls' ? 'hidden' : 'all';
  if (!Object.values(screens).includes('all')) return null;
  const start = SCREENS.includes(c.start) && screens[c.start] === 'all' ? c.start : Object.keys(screens).find((v) => screens[v] === 'all');
  const x = c.acct && typeof c.acct === 'object' ? c.acct : {};
  const acct = { on: x.on === true, contacts: x.contacts !== false, delStones: x.delStones === true,
    username: ASK.includes(x.username) ? x.username : ACCT0.username, names: ASK.includes(x.names) ? x.names : ACCT0.names };
  const google = typeof c.google === 'string' && /^[0-9A-Za-z.-]{3,120}\.apps\.googleusercontent\.com$/.test(c.google) ? c.google : '';
  if (!acct.on || !google) { acct.on = false; for (const v in screens) if (screens[v] === 'account') screens[v] = 'hidden'; }
  const hd = c.hidden && typeof c.hidden === 'object' ? c.hidden : {};
  const hidden = { code: hd.code === true, photo: hd.photo === true };
  const cr = c.create && typeof c.create === 'object' ? c.create : {};
  const create = { a: cr.a === true, b: cr.b === true, c: cr.c === true, group: /^[A-Z]{1,4}$/.test(cr.group) ? cr.group : 'SU',
    days: Number.isInteger(cr.days) ? cr.days : 30, max: Number.isInteger(cr.max) ? cr.max : 3 };
  const groups = (Array.isArray(c.groups) ? c.groups : []).filter((g) => g && /^[A-Z]{1,4}$/.test(g.p) && typeof g.name === 'string' && /^#[0-9a-f]{6}$/i.test(g.color))
    .slice(0, 12).map((g) => ({ p: g.p, name: g.name.slice(0, 40), color: g.color }));
  const DAY = /^\d{4}-\d\d-\d\d$/;
  const events = (Array.isArray(c.events) ? c.events : []).filter((e) => e && typeof e.id === 'string' && typeof e.title === 'string' && DAY.test(e.start) && DAY.test(e.end))
    .slice(0, 12).map((e) => ({ id: e.id, title: e.title.slice(0, 60), text: typeof e.text === 'string' ? e.text.slice(0, 500) : '', icon: typeof e.icon === 'string' ? e.icon.slice(0, 16) : '📅',
      start: e.start, end: e.end, group: typeof e.group === 'string' && /^[A-Z]{1,4}$/.test(e.group) ? e.group : '', ids: Array.isArray(e.ids) ? e.ids.filter((x) => typeof x === 'string' && /^[A-Z]{1,4}\d{3,4}$/.test(x)) : [], create: e.create === true }));
  const e = c.edit && typeof c.edit === 'object' ? c.edit : EDIT0;
  const edit = { crop: e.crop !== false, color: e.color !== false, styles: Array.isArray(e.styles) ? EDIT0.styles.filter((k) => e.styles.includes(k)) : EDIT0.styles };
  return { v: 1, start, screens, acct, google, hidden, create, groups, events, edit };
}
/** Codici accettati: quelli fissi più i gruppi aggiunti dagli admin. */
function applyIdPattern(c) {
  const extra = [...new Set([...c.groups.map((g) => g.p), c.create.group])].filter((p) => /^[A-Z]{1,4}$/.test(p));
  CONFIG.ID_PATTERN = extra.length ? `${BASE_ID}|^(${extra.join('|')})\\d{3,4}$` : BASE_ID;
}
function load() { let c; try { c = valid(JSON.parse(localStorage.getItem(KEY))) ?? DEFAULT; } catch { c = DEFAULT; } applyIdPattern(c); return c; }

/** Le impostazioni più recenti (al massimo ~3 s di attesa; altrimenti restano quelle dell'ultima visita). */
export async function refreshCfg() {
  if (!CONFIG.WORKER_URL) return cfg;
  try {
    const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 3000);
    const r = await fetch(CONFIG.WORKER_URL + '/api/config', { signal: ctl.signal, credentials: 'omit' });
    clearTimeout(tm);
    const j = await r.json();
    const c = valid(j?.cfg && { ...j.cfg, google: j.google });
    if (c) { cfg = c; applyIdPattern(c); localStorage.setItem(KEY, JSON.stringify(c)); }
    if (j?.tagfix && typeof j.tagfix === 'object' && !Array.isArray(j.tagfix)) tagFix = j.tagfix;
    if (j?.credits && typeof j.credits === 'object' && !Array.isArray(j.credits)) credits = j.credits;
    if (Number.isInteger(j?.consent?.v) && j.consent.v >= 1) { consentReq = { v: j.consent.v, at: Number.isInteger(j.consent.at) ? j.consent.at : 0 }; try { localStorage.setItem('consentReq', JSON.stringify(consentReq)); } catch { /* */ } }
  } catch { /* offline o Worker lento: si usa l'ultima configurazione nota */ }
  render();
  return cfg;
}

export const getCfg = () => cfg;
/** Versione dei termini/privacy da accettare (decisa dagli admin); senza rete vale l'ultima nota, altrimenti la 1. */
let consentReq = (() => { try { const c = JSON.parse(localStorage.getItem('consentReq')); if (Number.isInteger(c?.v) && c.v >= 1) return c; } catch { /* */ } return { v: 1, at: 0 }; })();
export const getConsentReq = () => consentReq;
let tagFix = {};
/** Correzioni manuali delle caratteristiche decise dagli admin: { ID: { a: [aggiunte], d: [tolte] } }. */
export const getTagFix = () => tagFix;
let credits = {};
/** Nome utente di chi ha creato la pietra, se l'ha permesso e un admin l'ha deciso: { ID: username }. */
export const creditOf = (id) => { const u = credits[id]; return typeof u === 'string' && /^[a-z0-9._]{3,20}$/.test(u) ? u : null; };
export const acctOn = () => cfg.acct.on;
/** Schermata riservata a chi ha un account, ma non si è ancora fatto l'accesso. */
export const locked = (v) => cfg.screens[v] === 'account' && !isSignedIn();
export const allowed = (v) => v === 'terms' || v === 'about' || (v === 'account' && acctOn()) || (VIEWS.includes(v) && (cfg.screens[v] === 'all' || (cfg.screens[v] === 'account' && isSignedIn())));
export const startView = () => cfg.start;
// «Chi siamo» e «Termini e privacy» non stanno nella barra: è nel menu ⚙️ e in fondo all'introduzione (sempre raggiungibile)
const visible = () => VIEWS.filter((v) => v !== 'terms' && v !== 'about' && v !== 'account' && (allowed(v) || locked(v)));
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
  $('#brand-home')?.addEventListener('click', () => onGo(allowed('home') ? 'home' : cfg.start));
  $('#btn-account')?.addEventListener('click', () => onGo('account'));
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
  const ab = $('#btn-account');
  if (ab) {
    ab.hidden = !acctOn();
    const me = getMe(), name = me?.username || '';
    ab.classList.toggle('on', current === 'account'); ab.setAttribute('aria-current', current === 'account' ? 'page' : 'false');
    ab.title = label('account');
    ab.replaceChildren(h('span', { class: 'acct-av', 'aria-hidden': 'true' }, isSignedIn() ? (name ? [...name][0].toUpperCase() : '👤') : '👤'),
      h('span', { class: 'acct-lbl' }, isSignedIn() ? (name || t('nav.account')) : t('nav.signin')));
  }
  $('#sb-menu').replaceChildren(...vis.map((v) => h('button', { class: 'menu-row' + (v === current ? ' on' : ''), 'data-v': v, 'aria-current': v === current ? 'page' : 'false' },
    h('span', {}, label(v)), h('span', { 'aria-hidden': 'true' }, icon(v)))));
}
