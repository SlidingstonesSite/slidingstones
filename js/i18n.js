import { $, $$ } from './util.js';

export const LANGS = [['it', 'Italiano'], ['en', 'English'], ['zh', '中文'], ['fr', 'Français'], ['ru', 'Русский'], ['ar', 'العربية'],
  ['de', 'Deutsch'], ['es', 'Español'], ['pl', 'Polski'], ['pt', 'Português'], ['ja', '日本語']];
const RTL = new Set(['ar']);
let dict = {}, base = {}, lang = 'it', miles = false;
const listeners = [];

export const getLang = () => lang;
export const onLangChange = (fn) => listeners.push(fn);

async function load(code) {
  const r = await fetch(`i18n/${code}.json`, { cache: 'no-cache' });
  if (!r.ok) throw new Error('lingua ' + code);
  return r.json();
}

export function detectLang() {
  const saved = localStorage.getItem('lang');
  if (saved && LANGS.some(([c]) => c === saved)) return saved;
  for (const l of navigator.languages ?? [navigator.language]) {
    const c = String(l).slice(0, 2).toLowerCase();
    if (LANGS.some(([k]) => k === c)) return c;
  }
  return 'it';
}

export async function initI18n(code = detectLang()) {
  miles = localStorage.getItem('units') === 'mi';
  base = await load('it');
  await setLang(code, false);
}

export async function setLang(code, notify = true) {
  dict = code === 'it' ? {} : await load(code).catch(() => ({}));
  lang = code;
  localStorage.setItem('lang', code);
  document.documentElement.lang = code;
  document.documentElement.dir = RTL.has(code) ? 'rtl' : 'ltr';
  applyDom();
  if (notify) listeners.forEach((fn) => fn(code));
}

export function t(key, vars) {
  let s = dict[key] ?? base[key] ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
  return s;
}

export function applyDom(root = document) {
  for (const el of $$('[data-i18n]', root)) el.textContent = t(el.dataset.i18n);
  for (const el of $$('[data-i18n-attr]', root)) {
    for (const pair of el.dataset.i18nAttr.split(';')) {
      const [attr, key] = pair.split(':');
      if (attr && key) el.setAttribute(attr, t(key));
    }
  }
  document.title = 'SlidingStones · ' + t('app.title');
}

export const nf = (n, o) => new Intl.NumberFormat(lang, o).format(n);
export const parseDay = (d) => new Date(d + 'T00:00:00Z');
export const fmtDate = (d, approx = 0) => {
  if (!d) return t('common.unknown_date');
  const dt = parseDay(d);
  const s = approx === 1 ? new Intl.DateTimeFormat(lang, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(dt)
    : new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeZone: 'UTC' }).format(dt);
  return approx === 1 ? '~' + s : s;
};
export const fmtMonth = (m) => new Intl.DateTimeFormat(lang, { month: 'short', year: '2-digit', timeZone: 'UTC' }).format(parseDay(m + '-01'));

export const usesMiles = () => miles;
export function toggleUnits() { miles = !miles; localStorage.setItem('units', miles ? 'mi' : 'km'); listeners.forEach((fn) => fn(lang)); }
export function fmtDist(km, digits) {
  const v = miles ? km * 0.621371 : km;
  const u = miles ? t('unit.mi') : t('unit.km');
  const d = digits ?? (v >= 100 ? 0 : v >= 10 ? 1 : v >= 1 ? 1 : 2);
  return `${nf(v, { maximumFractionDigits: d })} ${u}`;
}

let dn = null;
export function countryName(cc) {
  if (!cc) return t('common.unknown_country');
  try { dn = dn?.resolvedOptions().locale === lang ? dn : new Intl.DisplayNames([lang], { type: 'region' }); return dn.of(cc) ?? cc; } catch { return cc; }
}

export function fillLangSelect() {
  const sel = $('#lang'); sel.replaceChildren();
  for (const [c, n] of LANGS) { const o = document.createElement('option'); o.value = c; o.textContent = n; sel.append(o); }
  sel.value = lang;
}
