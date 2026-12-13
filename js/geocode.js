// Ricerca di un indirizzo/via su OpenStreetMap (Nominatim). Si invia solo il testo digitato.
import { getLang } from './i18n.js';
const URL_ = 'https://nominatim.openstreetmap.org/search';
let last = 0;
export async function geocode(q, { limit = 5 } = {}) {
  q = String(q || '').trim(); if (q.length < 3) return [];
  const wait = 1100 - (Date.now() - last); if (wait > 0) await new Promise((r) => setTimeout(r, wait));   // max 1 richiesta/s
  last = Date.now();
  const u = new URL(URL_); u.searchParams.set('q', q); u.searchParams.set('format', 'jsonv2'); u.searchParams.set('limit', String(limit)); u.searchParams.set('accept-language', getLang());
  const r = await fetch(u, { credentials: 'omit', referrerPolicy: 'strict-origin-when-cross-origin' });
  if (!r.ok) throw new Error('geocode ' + r.status);
  const j = await r.json();
  return (Array.isArray(j) ? j : []).map((x) => ({ name: String(x.display_name || ''), lat: Number(x.lat), lon: Number(x.lon) })).filter((x) => Number.isFinite(x.lat) && Number.isFinite(x.lon));
}
