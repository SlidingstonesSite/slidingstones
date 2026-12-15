// Accesso con Google. Il sito tiene solo un gettone casuale (localStorage), che il Worker riconosce:
// email, nome e foto di Google non arrivano mai qui né vengono salvati dal Worker.
// Lo script di Google si carica SOLO quando si apre la schermata Account.
import { CONFIG } from './config.js';

const KEY = 'acct.tok';
const GSI = 'https://accounts.google.com/gsi/client';
let tok = (() => { try { const v = localStorage.getItem(KEY); return /^[0-9a-f]{64}$/.test(v || '') ? v : null; } catch { return null; } })();
let me = null;
const listeners = new Set();

export const isSignedIn = () => !!tok;
/** Intestazione per le chiamate dirette al Worker (es. invio con foto). */
export const authHeader = () => (tok ? { authorization: 'Bearer ' + tok } : {});
export const getMe = () => me;
export const onAuth = (fn) => listeners.add(fn);
function setTok(v, m = null) {
  const was = !!tok;
  tok = v; me = v ? m : null;
  try { v ? localStorage.setItem(KEY, v) : localStorage.removeItem(KEY); } catch { /* modalità privata */ }
  if (was !== !!v || m) listeners.forEach((fn) => fn());
}

/** Chiamata al Worker. Ritorna sempre un oggetto { ok, status, ... }. */
export async function api(path, body) {
  if (!CONFIG.WORKER_URL) return { ok: false, error: 'offline', status: 0 };
  const headers = { 'content-type': 'application/json' };
  if (tok) headers.authorization = 'Bearer ' + tok;
  let r;
  try {
    r = await fetch(CONFIG.WORKER_URL.replace(/\/$/, '') + '/api' + path, {
      method: body === undefined ? 'GET' : 'POST', headers, body: body === undefined ? undefined : JSON.stringify(body), credentials: 'omit', mode: 'cors', cache: 'no-store' });
  } catch { return { ok: false, error: 'network', status: 0 }; }
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && path !== '/auth/google' && tok) setTok(null);   // sessione scaduta o account disattivato
  return { status: r.status, ...j, ok: !!j.ok && r.ok };
}

export async function signIn(credential) {
  const j = await api('/auth/google', { credential });
  if (j.ok && /^[0-9a-f]{64}$/.test(j.token || '')) setTok(j.token, j.me);
  return j;
}
export async function loadMe() {
  if (!tok) return null;
  const j = await api('/me');
  if (j.ok) { me = j.me; return me; }
  return null;
}
export function setMe(m) { me = m; listeners.forEach((fn) => fn()); }
export async function logout() { if (tok) await api('/logout', {}); setTok(null); }

let gsiP = null;
/** Carica Google Identity Services (una volta). */
export function loadGoogle() {
  if (window.google?.accounts?.id) return Promise.resolve(window.google);
  gsiP ??= new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = GSI; s.async = true; s.referrerPolicy = 'strict-origin';
    s.onload = () => (window.google?.accounts?.id ? res(window.google) : rej(new Error('gsi')));
    s.onerror = () => { gsiP = null; rej(new Error('gsi')); };
    document.head.append(s);
  });
  return gsiP;
}
