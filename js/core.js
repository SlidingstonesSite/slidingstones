// Logica pura (senza DOM): geometria, ricerca, filtri, ordinamenti, statistiche.
// Usata dal sito e testata con node:test.


export function haversineKm(lat1, lon1, lat2, lon2) {
  const p = Math.PI / 180;
  const a = Math.sin((lat2 - lat1) * p / 2) ** 2 +
    Math.cos(lat1 * p) * Math.cos(lat2 * p) * Math.sin((lon2 - lon1) * p / 2) ** 2;
  return 2 * 6371.0088 * Math.asin(Math.min(1, Math.sqrt(a)));
}

export const norm = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f\u064b-\u065f\u0640]/g, '').toLowerCase().replace(/ß/g, 'ss').replace(/ł/g, 'l').replace(/œ/g, 'oe').trim();

export const median = (arr) => {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
export const mean = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0);

export const daysBetween = (d1, d2) => Math.round((Date.parse(d2) - Date.parse(d1)) / 86400000);

/** Spostamenti 0..5 singolarmente, 6 = "6 o più". */
export const MAX_MOVE_BUCKET = 6;
export const moveBucket = (m) => Math.min(MAX_MOVE_BUCKET, Math.max(0, m | 0));

/** Indice della foto da mostrare per la tappa idx: la sua o, se manca (cancellata da postimg), la più vicina della stessa pietra. */
export function photoIndex(s, idx = s.stops.length - 1) {
  if (s.stops[idx]?.img) return idx;
  for (let d = 1; d < s.stops.length; d++) {
    if (s.stops[idx - d]?.img) return idx - d;
    if (s.stops[idx + d]?.img) return idx + d;
  }
  return idx;
}
/** Segna le foto non più raggiungibili (dall'analisi delle foto): niente riquadri vuoti nel sito. */
export function markGone(stones, gone) {
  if (!gone || typeof gone !== 'object') return 0;
  let n = 0;
  for (const s of stones) for (const i of gone[s.id] ?? []) { const p = s.stops[i]; if (p?.img) { p.img = ''; p.gone = true; n++; } }
  return n;
}

/** Miniature quadrate già ritagliate (mini/<nome>.webp, ~5 KB): {ID: [nome | 0 per ogni tappa]}. */
export function setMinis(stones, m) {
  if (!m || typeof m !== 'object') return 0;
  let n = 0;
  for (const s of stones) (m[s.id] ?? []).forEach((name, i) => { const p = s.stops[i]; if (p?.img && typeof name === 'string' && /^[0-9a-f]{16}$/.test(name)) { p.mini = `mini/${name}.webp`; n++; } });
  return n;
}
/** Immagine piccola di una tappa: la miniatura se c'è, altrimenti la foto originale. */
export const smallImg = (p) => p?.mini || (typeof p?.img === 'string' && /^https:\/\/[^\s"'<>]+$/i.test(p.img) ? p.img : '');

export function emptyFilters() {
  return {
    createdFrom: '', createdTo: '', lastFrom: '', lastTo: '',
    stopsMin: '', stopsMax: '', onlyMoved: false, intl: false, kmMin: 0, points: 'last',
    countries: new Set(), countryMode: 'current', groups: new Set(), tags: new Set(), moves: new Set(), ids: new Set(),
  };
}

export function activeFilterCount(f) {
  let n = 0;
  if (f.createdFrom || f.createdTo) n++;
  if (f.lastFrom || f.lastTo) n++;
  if (f.stopsMin !== '' || f.stopsMax !== '') n++;
  if (f.onlyMoved) n++;
  if (f.intl) n++;
  if (f.kmMin) n++;
  if (f.points && f.points !== 'last') n++;
  if (f.countries.size) n++;
  if (f.groups.size) n++;
  if (f.ids?.size) n++;
  if (f.tags.size) n++;
  if (f.moves?.size) n++;
  return n;
}

/* ---------------- Ricerca per parole ----------------
 * Ogni parola della ricerca diventa un «termine»: codice della pietra, concetto del vocabolario
 * (in 11 lingue, con plurali, diminutivi, errori di battitura e parole a metà), oppure nazione.
 * Le parole di contorno («pietra con un gatto») si ignorano; quelle sconosciute si segnalano.
 * Basta che UN termine corrisponda (gatto O cane); chi ne ha di più viene prima. */
const STOP = new Set(`pietra pietre pietrina pietruzza sasso sassi sassolino sassolini ciottolo ciottoli sasso dipinto dipinta dipinti dipinte disegno disegni disegnato disegnata
con e ed o od oppure di del della dello dei degli delle da dal dalla dai in nel nella nei su sul sulla sui un uno una il lo la i gli le che per tra fra al alla ai alle col
stone stones rock rocks pebble pebbles painted painting drawing drawn with and or of the a an on for in
pierre pierres caillou cailloux galet galets peint peinte avec et ou de du des le la les un une sur dans
stein steine kiesel bemalt bemalter mit und oder der die das ein eine einem einen auf von im
piedra piedras roca rocas pintada pintado con y de del el los las un una en
pedra pedras pintada pintado com ou do da dos das os as um uma em
kamień kamienie kamyk malowany z i lub na w
камень камни камушек раскрашенный с и или на в`.split(/\s+/).map((w) => norm(w)).filter(Boolean));
const ENDS = ['ini', 'ine', 'ino', 'ina', 'etti', 'ette', 'etto', 'etta', 'elli', 'elle', 'ello', 'ella', 'oni', 'one', 'chen', 'itos', 'itas', 'ito', 'ita', 'es', 'en', 'er', 's', 'i', 'e', 'a', 'o', 'n', 'и', 'ы', 'а', 'я'];
const CJK = /[぀-ヿ㐀-鿿가-힯]/;

/** Distanza di modifica (con scambio di due lettere vicine), fermandosi oltre max. */
export function editDistance(a, b, max = 2) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    let low = Infinity;
    for (let j = 1; j <= b.length; j++) {
      const c = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + c);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      low = Math.min(low, d[i][j]);
    }
    if (low > max) return max + 1;
  }
  return d[a.length][b.length];
}
const commonPrefix = (a, b) => { let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++; return i; };

/** Costruisce l'indice di ricerca: parola normalizzata -> concetto (dal vocabolario). */
export function buildVocabIndex(vocab) {
  const idx = new Map();
  for (const [concept, langs] of Object.entries(vocab?.concepts ?? {})) {
    for (const [k, words] of Object.entries(langs)) if (k !== 'children' && Array.isArray(words)) for (const w of words) { const n = norm(w); if (n && !idx.has(n)) idx.set(n, concept); }
    if (!idx.has(norm(concept))) idx.set(norm(concept), concept);
  }
  return idx;
}

/** Trova i concetti per una parola: [ [concetto, affidabilità 0..1], ... ] */
function conceptsFor(tok, vocab) {
  if (!vocab) return [];
  const hit = vocab.get(tok); if (hit) return [[hit, 1]];
  const out = new Map(), add = (c, q) => out.set(c, Math.max(out.get(c) ?? 0, q));
  if (CJK.test(tok)) {                                       // cinese/giapponese: niente spazi, cerco le parole dentro il testo
    for (const [w, c] of vocab) if (CJK.test(w) && tok.includes(w)) add(c, 1);
    return [...out];
  }
  const tries = [tok];
  if (tok.startsWith('ال') && tok.length > 4) tries.push(tok.slice(2));         // arabo: articolo
  for (const t of tries) for (const e of ENDS) if (t.endsWith(e) && t.length - e.length >= 3) {
    const b = t.slice(0, -e.length);
    for (const x of [b, b + 'o', b + 'a', b + 'e', b + 'i', b + 's']) { const c = vocab.get(x); if (c) add(c, 0.95); }
  }
  if (out.size) return [...out];
  for (const [w, c] of vocab) {
    if (w.length < 4 || CJK.test(w)) continue;
    const cp = commonPrefix(tok, w);
    if (cp >= 4 && cp >= w.length - 1) add(c, 0.9);                        // gattone, fiorellini, alberello
    else if (tok.length >= 4 && w.startsWith(tok)) add(c, 0.75);           // parola a metà: «farf»
  }
  if (out.size) return [...out];
  const max = tok.length >= 8 ? 2 : tok.length >= 4 ? 1 : 0;              // errori di battitura
  // con 4 lettere solo una lettera mancante («gato» → gatto), non sostituita («case» ≠ «casa»)
  if (max) for (const [w, c] of vocab) if (!CJK.test(w) && (tok.length > 4 || w.length === 5) && editDistance(tok, w, max) <= max) add(c, 0.8);
  return [...out];
}

let _pq = { key: null, val: null };
/** Analizza la ricerca: termini riconosciuti e parole sconosciute. */
export function parseQuery(query, ctx = {}) {
  const key = query;
  if (_pq.key === key && _pq.vocab === ctx.vocab && _pq.cn === ctx.countryIndex && _pq.pl === ctx.placeIndex) return _pq.val;
  let q = ` ${norm(query).replace(/[.,;:!?¿¡"'«»()[\]{}/\\+*_|-]+/g, ' ').replace(/\s+/g, ' ').trim()} `;
  const terms = [], unknown = [];
  // frasi di più parole del vocabolario («babbo natale», «arco iris», «light blue»)
  if (ctx.vocab) {
    const phrases = ctx.vocab._phrases ??= [...ctx.vocab.keys()].filter((w) => w.includes(' ')).sort((a, b) => b.length - a.length);
    for (const p of phrases) if (q.includes(` ${p} `)) { terms.push({ text: p, concepts: [[ctx.vocab.get(p), 1]] }); q = q.replace(` ${p} `, ' '); }
  }
  for (const tok of q.split(' ').filter(Boolean)) {
    if (STOP.has(tok) && !ctx.vocab?.has(tok)) continue;
    const concepts = conceptsFor(tok, ctx.vocab);
    const t = { text: tok, concepts };
    const likeId = /\d/.test(tok) || (ctx.groups ? [...ctx.groups].some((g) => g.startsWith(tok) || tok.startsWith(g)) : /^[a-z]{1,4}$/.test(tok));
    if (!concepts.length && !likeId && !(ctx.countryIndex && countryMatch(tok, ctx.countryIndex)) && !(ctx.placeIndex && placeIds(tok, ctx.placeIndex).size)) unknown.push(tok);
    terms.push(t);
  }
  const val = { terms, unknown };
  _pq = { key, vocab: ctx.vocab, cn: ctx.countryIndex, pl: ctx.placeIndex, val };
  return val;
}

/** Indice delle località (stones.json → places: [[nome, altri nomi…]]): nomi normalizzati e loro parole. */
export function buildPlaceIndex(places) {
  const idx = (places ?? []).map((names) => {
    const full = [...new Set(names.map((n) => norm(String(n)).replace(/[-'’.,()]+/g, ' ').replace(/\s+/g, ' ').trim()).filter(Boolean))];
    return { full, words: [...new Set(full.flatMap((n) => n.split(' ')).filter((w) => w.length >= 4))] };
  });
  idx.cache = new Map();
  return idx;
}
/** Località che corrispondono a una parola: nome intero, inizio del nome, una parola del nome, piccoli errori. */
export function placeIds(tok, idx) {
  let ids = idx.cache.get(tok);
  if (ids) return ids;
  ids = new Set();
  const cjk = CJK.test(tok);
  if (tok.length >= 2) idx.forEach((p, i) => {
    const hit = cjk ? p.full.some((n) => n === tok || (tok.length >= 2 && n.includes(tok)))
      : p.full.some((n) => n === tok || (tok.length >= 4 && n.startsWith(tok)))
        || (tok.length >= 4 && p.words.includes(tok))
        || (tok.length >= 5 && [...p.full, ...p.words].some((n) => n.length >= 5 && editDistance(tok, n, 1) <= 1));
    if (hit) ids.add(i);
  });
  idx.cache.set(tok, ids);
  return ids;
}
/** Nome della località di una tappa, nella lingua del sito se GeoNames lo conosce (labels: [{it: 'Milano'}…]). */
export function placeName(places, stop, labels, lang) {
  const i = stop?.pl?.[0];
  if (i === undefined || !places?.[i]) return '';
  return (lang && labels?.[i]?.[lang]) || places[i][0];
}

/** Indice delle nazioni: codice -> nomi normalizzati (in tutte le lingue del sito). */
export function buildCountryIndex(codes, langs) {
  const idx = new Map();
  for (const cc of codes) {
    const names = new Set([cc.toLowerCase()]);
    for (const l of langs) { try { const n = new Intl.DisplayNames([l], { type: 'region' }).of(cc); if (n && n !== cc) names.add(norm(n)); } catch { /* lingua non supportata */ } }
    idx.set(cc, [...names]);
  }
  return idx;
}
function countryMatch(tok, idx, codes) {
  for (const [cc, names] of idx) {
    if (codes && !codes.includes(cc)) continue;
    if (tok.length === 2 ? tok === cc.toLowerCase() : names.some((n) => n.startsWith(tok) || n.split(' ').some((p) => p.length >= 4 && p === tok) || (tok.length >= 5 && editDistance(tok, n, 1) <= 1))) return true;
  }
  return false;
}

/** Punteggio di pertinenza (0 = non corrisponde). tags: {STxxx: {concept: score}} */
export function searchScore(stone, query, ctx) {
  const { terms, unknown } = parseQuery(query, ctx);
  if (!terms.length) return query.trim() ? 0 : 1;
  let total = 0, hits = 0;
  const id = norm(stone.id);
  const stoneTags = ctx.tags?.[stone.id] ?? {};
  for (const { text: tok, concepts } of terms) {
    let best = 0;
    if (id === tok) best = 100;
    else if (id.startsWith(tok)) best = 85;
    else if (tok.length >= 2 && id.includes(tok)) best = 60;
    else if (/^\d+$/.test(tok) && id.replace(/\D/g, '').replace(/^0+/, '') === tok.replace(/^0+/, '')) best = 70;
    for (const [concept, q] of concepts) {
      let sc = stoneTags[concept] ?? 0;
      const kids = ctx.children?.get(concept);                // es. «animali» contiene «gatto»
      if (kids) for (const ch of kids) sc = Math.max(sc, stoneTags[ch] ?? 0);
      if (sc > 0) best = Math.max(best, (40 + sc * 50) * q);
    }
    if (!best && tok.length >= 2 && !concepts.length) {
      if (ctx.countryIndex) { if (countryMatch(tok, ctx.countryIndex, stone.cc)) best = 30; }
      else if ((ctx.countryNames?.(stone) ?? []).some((n) => n.startsWith(tok))) best = 30;
      if (ctx.placeIndex) {
        const ids = placeIds(tok, ctx.placeIndex);
        if (ids.size && stone.stops.some((st) => st.pl?.some((i) => ids.has(i)))) best = Math.max(best, 35);
      }
    }
    if (best) { hits++; total += best; }
  }
  if (!hits) return 0;
  return total / Math.max(1, terms.length - unknown.length);
}

export function filterStones(stones, f, query = '', ctx = {}) {
  const out = [];
  const scores = new Map();
  for (const s of stones) {
    if (f.onlyMoved && s.moves < 1) continue;
    if (f.intl && !(s.cc?.length > 1)) continue;        // viaggi internazionali: almeno 2 paesi
    if (f.kmMin && !(s.km >= f.kmMin)) continue;
    if (f.moves?.size && !f.moves.has(moveBucket(s.moves))) continue;
    if (f.createdFrom && !(s.first && s.first >= f.createdFrom)) continue;
    if (f.createdTo && !(s.first && s.first <= f.createdTo)) continue;
    if (f.lastFrom && !(s.last && s.last >= f.lastFrom)) continue;
    if (f.lastTo && !(s.last && s.last <= f.lastTo)) continue;
    if (f.stopsMin !== '' && s.n < Number(f.stopsMin)) continue;
    if (f.stopsMax !== '' && s.n > Number(f.stopsMax)) continue;
    if (f.groups.size && !f.groups.has(s.g)) continue;
    if (f.ids?.size && !f.ids.has(s.id)) continue;
    if (f.countries.size) {
      const where = f.countryMode === 'current' ? [s.stops[s.stops.length - 1].cc] : s.cc;
      if (!where.some((c) => f.countries.has(c))) continue;
    }
    if (f.tags.size) {
      const t = ctx.tags?.[s.id] ?? {};
      // più caratteristiche scelte = basta averne UNA (animali O scritta), non tutte insieme
      const ok = [...f.tags].some((tag) => {
        const kids = ctx.children?.get(tag);
        return (t[tag] ?? 0) > 0 || (kids && [...kids].some((k) => (t[k] ?? 0) > 0));
      });
      if (!ok) continue;
    }
    if (query.trim()) {
      const sc = searchScore(s, query, ctx);
      if (!sc) continue;
      scores.set(s.id, sc);
    }
    out.push(s);
  }
  return { list: out, scores };
}

export const SORTS = ['relevance', 'near', 'last_desc', 'last_asc', 'first_desc', 'first_asc', 'moves_desc', 'km_desc', 'stops_desc', 'id_asc'];

export function sortStones(list, sort, scores = new Map(), pos = null) {
  const cmpStr = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  const d = (v, dir) => (x, y) => {   // date null sempre in fondo
    const a = x[v], b = y[v];
    if (!a && !b) return 0; if (!a) return 1; if (!b) return -1;
    return dir * cmpStr(a, b);
  };
  const byId = (a, b) => a.g === b.g ? parseInt(a.id.replace(/\D/g, '')) - parseInt(b.id.replace(/\D/g, '')) : cmpStr(a.g, b.g);
  const fns = {
    relevance: (a, b) => (scores.get(b.id) ?? 0) - (scores.get(a.id) ?? 0) || b.moves - a.moves,
    last_desc: d('last', -1), last_asc: d('last', 1), first_desc: d('first', -1), first_asc: d('first', 1),
    moves_desc: (a, b) => b.moves - a.moves || b.km - a.km,
    km_desc: (a, b) => b.km - a.km,
    stops_desc: (a, b) => b.n - a.n || b.km - a.km,
    id_asc: byId,
    near: pos ? (a, b) => haversineKm(pos.lat, pos.lon, a.stops.at(-1).lat, a.stops.at(-1).lon) - haversineKm(pos.lat, pos.lon, b.stops.at(-1).lat, b.stops.at(-1).lon) : null,
  };
  return [...list].sort((a, b) => (fns[sort] ?? fns.last_desc)(a, b) || byId(a, b));
}

// ---------- statistiche ----------
const bin = (vals, edges) => {
  const out = new Array(edges.length + 1).fill(0);
  for (const v of vals) { let i = 0; while (i < edges.length && v >= edges[i]) i++; out[i]++; }
  return out;
};

export function computeStats(stones) {
  const n = stones.length;
  const legs = [];          // spostamenti effettivi (>= 50 m)
  const gaps = [];
  const perMonth = new Map();
  const crossings = new Map();
  let totalKm = 0, suspect = 0;
  for (const s of stones) {
    totalKm += s.km;
    for (let i = 0; i < s.stops.length; i++) {
      const t = s.stops[i];
      if (t.a === 2) suspect++;
      if (!i) continue;
      const p = s.stops[i - 1];
      const km = t.km ?? haversineKm(p.lat, p.lon, t.lat, t.lon);
      const okDates = p.d && t.d && p.a !== 2 && t.a !== 2;
      const days = okDates ? daysBetween(p.d, t.d) : null;
      if (days !== null && days >= 0) gaps.push(days);
      {   // ogni tappa dopo la prima è uno spostamento, anche con le stesse coordinate
        legs.push({ id: s.id, km, days, to: t.d, from: p.d, a: t.a });
        if (t.d && t.a !== 2) {
          const m = t.d.slice(0, 7);
          const e = perMonth.get(m) ?? { moves: 0, km: 0 };
          e.moves++; e.km += km; perMonth.set(m, e);
        }
        if (p.cc && t.cc && p.cc !== t.cc) {
          const k = p.cc + '>' + t.cc; crossings.set(k, (crossings.get(k) ?? 0) + 1);
        }
      }
    }
  }
  const moved = stones.filter((s) => s.moves > 0);
  const legKm = legs.map((l) => l.km);
  const stoneKm = stones.map((s) => s.km);
  const movedKm = moved.map((s) => s.km);
  const moves = stones.map((s) => s.moves);
  const months = [...perMonth.keys()].sort();
  let cum = 0;
  const monthly = months.map((m) => { const e = perMonth.get(m); cum += e.km; return { month: m, moves: e.moves, km: e.km, cumKm: cum }; });
  const cur = new Map(), vis = new Map();
  for (const s of stones) {
    const last = s.stops[s.stops.length - 1].cc;
    if (last) cur.set(last, (cur.get(last) ?? 0) + 1);
    for (const c of s.cc) vis.set(c, (vis.get(c) ?? 0) + 1);
  }
  const top = (arr, f, k = 10) => [...arr].sort((a, b) => f(b) - f(a)).slice(0, k);
  const speeds = legs.filter((l) => l.days >= 1 && l.a !== 1).map((l) => ({ id: l.id, v: l.km / l.days, km: l.km, days: l.days }));
  const dist = new Map();
  for (const m of moves) { const k = Math.min(m, 6); dist.set(k, (dist.get(k) ?? 0) + 1); }
  return {
    stones: n, moved: moved.length, totalMoves: legs.length, totalKm,
    avgMoves: mean(moves), medMoves: median(moves),
    avgKmStone: n ? totalKm / n : 0, avgKmMoved: mean(movedKm), medKmStone: median(stoneKm),
    avgLeg: mean(legKm), medLeg: median(legKm), maxLeg: legKm.length ? Math.max(...legKm) : 0,
    gapMed: median(gaps), gapAvg: mean(gaps), gapMin: gaps.length ? Math.min(...gaps) : 0, gapMax: gaps.length ? Math.max(...gaps) : 0,
    movesDist: Array.from({ length: 7 }, (_, i) => dist.get(i) ?? 0),          // 0..5, 6+
    legHist: bin(legKm, [1, 10, 100, 1000]),                                    // <1, 1-10, 10-100, 100-1000, >=1000
    stoneKmHist: bin(moved.map((s) => s.km), [1, 10, 100, 1000, 5000]),
    gapHist: bin(gaps, [2, 8, 31, 91]),                                         // 0-1, 2-7, 8-30, 31-90, 91+
    monthly,
    topKm: top(stones, (s) => s.km), topMoves: top(stones, (s) => s.moves),
    topLegs: top(legs, (l) => l.km), topSpeed: top(speeds, (l) => l.v),
    topDays: top(stones, (s) => s.days),
    countriesNow: [...cur.entries()].sort((a, b) => b[1] - a[1]),
    countriesVisited: [...vis.entries()].sort((a, b) => b[1] - a[1]),
    crossings: [...crossings.entries()].map(([k, v]) => ({ from: k.split('>')[0], to: k.split('>')[1], n: v })).sort((a, b) => b.n - a.n).slice(0, 10),
    suspectStops: suspect,
  };
}

export function stopLegInfo(stone, i) {
  if (!i) return { km: 0, days: null };
  const p = stone.stops[i - 1], t = stone.stops[i];
  return { km: t.km ?? haversineKm(p.lat, p.lon, t.lat, t.lon), days: p.d && t.d && p.a !== 2 && t.a !== 2 ? daysBetween(p.d, t.d) : null };
}

export const flag = (cc) => (cc && /^[A-Z]{2}$/.test(cc)) ? String.fromCodePoint(...[...cc].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65)) : '🌍';

/** Rettangolo con rotazione: i quattro angoli del ritaglio devono stare dentro l'immagine ruotata. */
export function rectInsideRotated(rect, angleRad, W, H) {
  // rect in coordinate centrate (0,0 = centro immagine) nel sistema ruotato; l'immagine ha semi-dimensioni W/2,H/2
  const c = Math.cos(-angleRad), s = Math.sin(-angleRad);
  const corners = [[rect.x, rect.y], [rect.x + rect.w, rect.y], [rect.x, rect.y + rect.h], [rect.x + rect.w, rect.y + rect.h]];
  const eps = 1e-6;
  return corners.every(([x, y]) => {
    const ix = x * c - y * s, iy = x * s + y * c;
    return Math.abs(ix) <= W / 2 + eps && Math.abs(iy) <= H / 2 + eps;
  });
}

/** Rimpicciolisce (e se serve centra) il rettangolo finché sta tutto dentro l'immagine ruotata. */
export function fitRectInside(rect, angleRad, W, H) {
  let r = { ...rect };
  const attempt = (cx, cy) => {
    let lo = 0, hi = 1;
    const mk = (k) => ({ x: cx - (rect.w * k) / 2, y: cy - (rect.h * k) / 2, w: rect.w * k, h: rect.h * k });
    if (rectInsideRotated(mk(1), angleRad, W, H)) return mk(1);
    for (let i = 0; i < 28; i++) { const mid = (lo + hi) / 2; if (rectInsideRotated(mk(mid), angleRad, W, H)) lo = mid; else hi = mid; }
    return lo > 0.02 ? mk(lo) : null;
  };
  r = attempt(rect.x + rect.w / 2, rect.y + rect.h / 2) ?? attempt(0, 0) ?? { x: -W / 4, y: -H / 4, w: W / 2, h: H / 2 };
  return r;
}

/** Applica le correzioni degli admin alle caratteristiche calcolate in automatico (solo concetti noti). */
export function applyTagFix(tags, fix, vocab) {
  if (!fix || !Object.keys(fix).length) return tags;
  const known = new Set([...Object.keys(vocab?.concepts ?? {}), ...(vocab?.colors ?? [])]);
  const out = { ...(tags ?? {}) };
  for (const [id, f] of Object.entries(fix ?? {})) {
    if (!f || typeof f !== 'object') continue;
    const cur = { ...(out[id] ?? {}) };
    for (const c of Array.isArray(f.d) ? f.d : []) delete cur[c];
    for (const c of Array.isArray(f.a) ? f.a : []) if (known.has(c)) cur[c] = 1;
    if (Object.keys(cur).length) out[id] = cur; else delete out[id];
  }
  return out;
}
