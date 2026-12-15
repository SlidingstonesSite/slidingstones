// Statistiche anonime: quante volte si apre il sito (una volta per sessione del browser) e quante scansioni
// di pietre si fanno. Si invia solo il tipo di evento e un codice casuale del browser (non dice chi sei);
// nessun cookie, nessun servizio esterno. Gli admin non vengono contati.
// Non si invia nulla se il browser chiede di non essere tracciati (Global Privacy Control / Do Not Track).
import { CONFIG } from './config.js';
import { authHeader } from './auth.js';

const off = () => !CONFIG.WORKER_URL || localStorage.getItem('stats.off') || navigator.globalPrivacyControl === true || navigator.doNotTrack === '1';
function vid() {
  let v = localStorage.getItem('stats.v');
  if (!/^[0-9a-f]{32}$/.test(v || '')) {
    v = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
    localStorage.setItem('stats.v', v);
  }
  return v;
}
export function track(k) {
  try {
    if (off()) return;
    fetch(String(CONFIG.WORKER_URL).replace(/\/$/, '') + '/api/hit', { method: 'POST', keepalive: true, headers: { 'content-type': 'application/json', ...authHeader() }, body: JSON.stringify({ k, v: vid() }) }).catch(() => {});
  } catch { /* le statistiche non devono mai disturbare */ }
}
/** Una sola apertura per sessione: ricaricare la pagina non conta, chiudere e riaprire sì. */
export function trackVisit() {
  try { if (sessionStorage.getItem('stats.s')) return; sessionStorage.setItem('stats.s', '1'); } catch { return; }
  track('visit');
}
/** Questo browser è di un admin: da ora in poi non si conta più (anche senza accesso). */
export function markAdmin() { try { localStorage.setItem('stats.off', 'admin'); } catch { /* niente */ } }
