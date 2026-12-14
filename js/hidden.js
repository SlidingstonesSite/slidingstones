// Pietre rilasciate ma nascoste fino al primo ritrovamento: il sito non ne sa nulla (né foto né posizione).
// Se gli admin lo permettono, il Worker conferma solo che un codice esiste, oppure propone i codici visivamente simili
// alla foto (riceve solo l'impronta numerica, mai la foto). Le pietre solo «create» non vengono mai rivelate.
import { CONFIG } from './config.js';
import { getCfg } from './nav.js';

const cache = new Map();

/** true se il codice è di una pietra nascosta (e l'admin permette la ricerca per codice). */
export async function isHidden(id) {
  if (!CONFIG.WORKER_URL || !getCfg().hidden?.code || !new RegExp(CONFIG.ID_PATTERN).test(id)) return false;
  if (cache.has(id)) return cache.get(id);
  const p = fetch(`${CONFIG.WORKER_URL}/api/check?id=${encodeURIComponent(id)}`, { cache: 'no-store' })
    .then((r) => (r.ok ? r.json() : null)).then((j) => !!j?.hidden).catch(() => false);
  cache.set(id, p);
  return p;
}

/** Codici di pietre nascoste simili alla foto: [{id, score}] (al massimo 2). min = punteggio da superare. */
export async function matchHidden(q, min = 0) {
  if (!CONFIG.WORKER_URL || !getCfg().hidden?.photo || !q) return [];
  try {
    const r = await fetch(`${CONFIG.WORKER_URL}/api/match`, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: JSON.stringify({ q, min }) });
    const j = r.ok ? await r.json() : null;
    return Array.isArray(j?.items) ? j.items.filter((x) => typeof x?.id === 'string' && new RegExp(CONFIG.ID_PATTERN).test(x.id) && Number.isFinite(x.score)) : [];
  } catch { return []; }
}
