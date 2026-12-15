// Consenso a termini d'uso e privacy: compare la prima volta e ogni volta che gli admin chiedono
// di nuovo il consenso (dopo un aggiornamento). La scelta resta solo su questo dispositivo.
import { h } from './util.js';
import { t } from './i18n.js';
import { renderTerms } from './terms.js';

const KEY = 'consent.v';
let pending = null;

export const consentOk = (v) => { try { return localStorage.getItem(KEY) === String(v); } catch { return true; } };

/** Mostra la richiesta se serve. Ritorna una promessa che si risolve quando il consenso è dato. */
export function askConsent(req) {
  if (consentOk(req.v)) return Promise.resolve();
  if (pending) return pending;
  const again = (() => { try { return !!localStorage.getItem(KEY); } catch { return false; } })();
  pending = new Promise((done) => {
    const full = h('div', { class: 'cs-full', hidden: true });
    const read = h('button', { class: 'btn', type: 'button', 'aria-expanded': 'false', onclick: () => {
      full.hidden = !full.hidden; read.setAttribute('aria-expanded', String(!full.hidden));
      if (!full.firstChild) renderTerms(full, { embedded: true });
      if (!full.hidden) full.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } }, '📜 ', t('consent.read'));
    const ok = h('button', { class: 'btn primary', type: 'button', onclick: () => {
      try { localStorage.setItem(KEY, String(req.v)); localStorage.setItem('consent.at', new Date().toISOString()); } catch { /* modalità privata: si richiede alla prossima visita */ }
      back.remove(); document.body.classList.remove('cs-open'); pending = null; done();
    } }, t('consent.accept'));
    const box = h('div', { class: 'cs-box', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'cs-title' },
      h('div', { class: 'cs-ico', 'aria-hidden': 'true' }, '🪨'),
      h('h2', { id: 'cs-title' }, again ? t('consent.title_again') : t('consent.title')),
      h('p', {}, again ? t('consent.text_again') : t('consent.text')),
      h('ul', { class: 'cs-points' }, h('li', {}, '🕶️ ', t('consent.p1')), h('li', {}, '📊 ', t('consent.p2')), h('li', {}, '🛡️ ', t('consent.p3'))),
      full,
      h('div', { class: 'cs-actions' }, read, ok));
    const back = h('div', { class: 'cs-back' }, box);
    document.body.append(back); document.body.classList.add('cs-open');
    setTimeout(() => ok.focus(), 50);
  });
  return pending;
}
