// Riconoscimento della pietra nel browser: la foto NON lascia il dispositivo.
// Stesso modello (DINOv2-small, ONNX) usato dalla pipeline per calcolare le impronte delle foto pubblicate.
// percorsi relativi a questo file: così funziona anche se il modulo viene caricato dal pannello admin
const MODEL_URL = new URL('../models/dinov2-small-q.onnx', import.meta.url).href;
const EMBED_URL = new URL('../data/embed.json', import.meta.url).href;
const MEAN = [0.485, 0.456, 0.406], STD = [0.229, 0.224, 0.225];

let sessP = null, dbP = null;

async function loadOrt() {
  const ort = await import('../vendor/ort/ort.wasm.min.mjs');
  ort.env.wasm.wasmPaths = new URL('../vendor/ort/', import.meta.url).href;
  ort.env.wasm.numThreads = 1;              // GitHub Pages non è "cross-origin isolated"
  ort.env.wasm.proxy = false;
  return ort;
}

/** Avvia in anticipo i download (modello + impronte): da chiamare appena si apre "Aggiungi". */
export function preload(onProgress) {
  if (!sessP) {
    sessP = (async () => {
      const ort = await loadOrt();
      const r = await fetch(MODEL_URL);
      if (!r.ok) throw new Error('model ' + r.status);
      const total = Number(r.headers.get('content-length')) || 0;
      let buf;
      if (r.body && total && onProgress) {
        const reader = r.body.getReader(); const parts = []; let got = 0;
        for (;;) { const { done, value } = await reader.read(); if (done) break; parts.push(value); got += value.length; onProgress(got / total); }
        buf = new Uint8Array(got); let o = 0; for (const p of parts) { buf.set(p, o); o += p.length; }
      } else buf = new Uint8Array(await r.arrayBuffer());
      const sess = await ort.InferenceSession.create(buf, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
      return { ort, sess };
    })();
    sessP.catch(() => { sessP = null; });
  }
  if (!dbP) {
    dbP = fetch(EMBED_URL, { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)).then(decodeDb).catch(() => null);
  }
  return Promise.all([sessP, dbP]);
}

function decodeDb(j) {
  if (!j?.items?.length || j.v !== 2) return null;
  const dim = j.dim, V = j.views, n = j.items.length, M = new Float32Array(n * V * dim), ids = new Array(n), stops = new Int16Array(n);
  j.items.forEach(([id, stop, b64], i) => {
    const bin = atob(b64);
    for (let v = 0; v < V; v++) {
      const o = (i * V + v) * dim; let norm = 0;
      for (let k = 0; k < dim; k++) { let x = bin.charCodeAt(v * dim + k); if (x > 127) x -= 256; M[o + k] = x; norm += x * x; }
      norm = Math.sqrt(norm) || 1; for (let k = 0; k < dim; k++) M[o + k] /= norm;
    }
    ids[i] = id; stops[i] = stop;
  });
  return { dim, V, n, M, ids, stops };
}

/* ---- le stesse 12 viste della pipeline (pipeline/vision.py: dino_views) ---- */
const PAD = 'rgb(124,116,104)';
function tensorOf(src, sx, sy, sw, sh, ort, pad = false) {
  const c = new OffscreenCanvas(224, 224), g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  if (pad) {                                   // quadrato con bordo, immagine centrata
    g.fillStyle = PAD; g.fillRect(0, 0, 224, 224);
    const k = 224 / Math.max(sw, sh), w = sw * k, h = sh * k;
    g.drawImage(src, sx, sy, sw, sh, (224 - w) / 2, (224 - h) / 2, w, h);
  } else g.drawImage(src, sx, sy, sw, sh, 0, 0, 224, 224);
  const px = g.getImageData(0, 0, 224, 224).data, out = new Float32Array(3 * 224 * 224), P = 224 * 224;
  for (let i = 0; i < P; i++) for (let ch = 0; ch < 3; ch++) out[ch * P + i] = (px[i * 4 + ch] / 255 - MEAN[ch]) / STD[ch];
  return new ort.Tensor('float32', out, [1, 3, 224, 224]);
}
async function runDino(sess, tensor) {
  const out = await sess.run({ [sess.inputNames[0]]: tensor });
  return (out.last_hidden_state ?? out[sess.outputNames[0]]).data;       // [1, 257, 384]
}
const unitOf = (a, o, d) => { const v = new Float32Array(d); let n = 0; for (let i = 0; i < d; i++) { v[i] = a[o + i]; n += v[i] * v[i]; } n = Math.sqrt(n) || 1; for (let i = 0; i < d; i++) v[i] /= n; return v; };
function quantile(arr, q) { const s = Float32Array.from(arr).sort(); const p = (s.length - 1) * q, lo = Math.floor(p), hi = Math.ceil(p); return s[lo] + (s[hi] - s[lo]) * (p - lo); }
/** Primo piano = patch più diversi dalla media del bordo (sfondo): box relativo. */
function fgBox(hs, dim, g = 16, keep = 0.3) {
  const P = []; for (let i = 0; i < g * g; i++) P.push(unitOf(hs, (1 + i) * dim, dim));
  const bg = new Float32Array(dim); let nr = 0;
  for (let y = 0; y < g; y++) for (let x = 0; x < g; x++) if (y === 0 || y === g - 1 || x === 0 || x === g - 1) { const p = P[y * g + x]; for (let k = 0; k < dim; k++) bg[k] += p[k]; nr++; }
  let nb = 0; for (let k = 0; k < dim; k++) nb += bg[k] * bg[k]; nb = Math.sqrt(nb) || 1;
  const score = P.map((p) => { let s = 0; for (let k = 0; k < dim; k++) s += p[k] * bg[k]; return 1 - s / nb; });
  const thr = quantile(score, 1 - keep), xs = [], ys = [];
  score.forEach((s, i) => { if (s >= thr) { xs.push(i % g); ys.push(Math.floor(i / g)); } });
  if (!xs.length) return [0, 0, 1, 1];
  return [quantile(xs, 0.05) / g, quantile(ys, 0.05) / g, (quantile(xs, 0.95) + 1) / g, (quantile(ys, 0.95) + 1) / g];
}
/** Punteggio «diverso dallo sfondo» per ogni patch (16×16), lisciato 3×3: come saliency() in Python. */
function saliency(hs, dim, g = 16) {
  const P = []; for (let i = 0; i < g * g; i++) P.push(unitOf(hs, (1 + i) * dim, dim));
  const bg = new Float32Array(dim);
  for (let y = 0; y < g; y++) for (let x = 0; x < g; x++) if (y === 0 || y === g - 1 || x === 0 || x === g - 1) { const p = P[y * g + x]; for (let k = 0; k < dim; k++) bg[k] += p[k]; }
  let nb = 0; for (let k = 0; k < dim; k++) nb += bg[k] * bg[k]; nb = Math.sqrt(nb) || 1;
  const sc = P.map((p) => { let s = 0; for (let k = 0; k < dim; k++) s += p[k] * bg[k]; return 1 - s / nb; });
  const at = (y, x) => sc[Math.min(g - 1, Math.max(0, y)) * g + Math.min(g - 1, Math.max(0, x))];
  const S = new Float32Array(g * g);
  for (let y = 0; y < g; y++) for (let x = 0; x < g; x++) { let a = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) a += at(y + dy, x + dx); S[y * g + x] = a / 9; }
  return S;
}
/** Fino a n zone: dal picco, crescita sui vicini sopra soglia; poi la zona si spegne. Come regions() in Python. */
function regions(S0, n = 2, rel = 0.6, g = 16) {
  const S = Float32Array.from(S0), out = [], lo = quantile(S0, 0.5);
  for (let r = 0; r < n; r++) {
    let best = 0; for (let i = 1; i < S.length; i++) if (S[i] > S[best]) best = i;
    const peak = S[best]; if (!(peak > lo)) break;
    const th = lo + rel * (peak - lo), seen = new Set([best]), st = [best];
    while (st.length) {
      const c = st.pop(), cy = Math.floor(c / g), cx = c % g;
      for (const [dy, dx] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const ny = cy + dy, nx = cx + dx, k = ny * g + nx;
        if (ny >= 0 && ny < g && nx >= 0 && nx < g && !seen.has(k) && S[k] >= th) { seen.add(k); st.push(k); }
      }
    }
    let x0 = g, y0 = g, x1 = 0, y1 = 0;
    for (const k of seen) { const y = Math.floor(k / g), x = k % g; x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x + 1); y1 = Math.max(y1, y + 1); }
    out.push([x0 / g, y0 / g, x1 / g, y1 / g]);
    for (const k of seen) { const y = Math.floor(k / g), x = k % g; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const yy = y + a, xx = x + b; if (yy >= 0 && yy < g && xx >= 0 && xx < g) S[yy * g + xx] = lo; } }
  }
  return out;
}
/** Quadrato centrato sulla zona (lato = scale × lato maggiore), fuori dalla foto colore neutro: come sq_crop(). */
function sqTensor(src, W, H, box, scale, ort, minFrac = 0.12) {
  const cx = (box[0] + box[2]) / 2 * W, cy = (box[1] + box[3]) / 2 * H;
  let side = Math.max((box[2] - box[0]) * W, (box[3] - box[1]) * H) * scale;
  side = Math.min(Math.max(side, minFrac * Math.min(W, H)), Math.max(W, H));
  const l = cx - side / 2, t = cy - side / 2, k = 224 / side;
  const c = new OffscreenCanvas(224, 224), g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  g.fillStyle = PAD; g.fillRect(0, 0, 224, 224);
  const sx = Math.max(0, l), sy = Math.max(0, t), ex = Math.min(W, l + side), ey = Math.min(H, t + side);
  if (ex > sx && ey > sy) g.drawImage(src, sx, sy, ex - sx, ey - sy, (sx - l) * k, (sy - t) * k, (ex - sx) * k, (ey - sy) * k);
  const px = g.getImageData(0, 0, 224, 224).data, out = new Float32Array(3 * 224 * 224), P = 224 * 224;
  for (let i = 0; i < P; i++) for (let ch = 0; ch < 3; ch++) out[ch * P + i] = (px[i * 4 + ch] / 255 - MEAN[ch]) / STD[ch];
  return new ort.Tensor('float32', out, [1, 3, 224, 224]);
}
function cropRel(w, h, cx, cy, f) { const s = f * Math.min(w, h); const l = Math.min(Math.max(0, cx * w - s / 2), w - s), t = Math.min(Math.max(0, cy * h - s / 2), h - s); return [Math.round(l), Math.round(t), Math.round(s), Math.round(s)]; }

async function queryViews(blob, ort, sess, dim) {
  const bmp = await createImageBitmap(blob); const W = bmp.width, H = bmp.height;
  const hs = await runDino(sess, tensorOf(bmp, 0, 0, W, H, ort));          // schiacciata: per il primo piano
  const [x0, y0, x1, y1] = fgBox(hs, dim);
  let X0 = x0 * W, Y0 = y0 * H, X1 = x1 * W, Y1 = y1 * H; const bw = X1 - X0, bh = Y1 - Y0;
  X0 = Math.max(0, X0 - 0.12 * bw); Y0 = Math.max(0, Y0 - 0.12 * bh); X1 = Math.min(W, X1 + 0.12 * bw); Y1 = Math.min(H, Y1 + 0.12 * bh);
  const fg = X1 - X0 < 32 || Y1 - Y0 < 32 ? [0, 0, W, H] : [Math.round(X0), Math.round(Y0), Math.round(X1 - X0), Math.round(Y1 - Y0)];
  const views = [[0, 0, W, H, true], [...cropRel(W, H, .5, .5, .7)], [...cropRel(W, H, .5, .5, .45)]];
  for (const x of [.3, .7]) for (const y of [.3, .7]) views.push([...cropRel(W, H, x, y, .6)]);
  views.push([...fg, true]);
  const out = [];
  for (const [sx, sy, sw, sh, pad] of views) out.push(unitOf(await runDino(sess, tensorOf(bmp, sx, sy, sw, sh, ort, !!pad)), 0, dim));
  // le 2 zone più «diverse dallo sfondo» (di solito la pietra), da vicino e un po' più larghe
  let regs = regions(saliency(hs, dim)); if (!regs.length) regs = [[0, 0, 1, 1]];
  regs = [...regs, ...regs].slice(0, 2);
  for (const b of regs) for (const sc of [1.4, 2.2]) out.push(unitOf(await runDino(sess, sqTensor(bmp, W, H, b, sc, ort)), 0, dim));
  bmp.close?.();
  return out;
}

/**
 * Somiglianza visiva con ogni pietra (miglior coppia di viste tra la foto e le sue foto pubblicate).
 * Ritorna [{id, score, stop}] per TUTTE le pietre: l'ordine finale lo decide rank(), che usa anche la posizione.
 */
export async function recognize(blob) {
  import('./traffic.js').then((t) => t.track('scan')).catch(() => {});   // solo il conteggio: la foto resta qui
  const [{ ort, sess }, db] = await preload();
  const Q = await queryViews(blob, ort, sess, db?.dim ?? 384);
  const res = scoreAll(Q, db);
  res.q = packViews(Q);                 // impronta della foto (solo numeri): serve per cercare tra le pietre nascoste
  return res;
}

/** Impronta della foto nel formato della pipeline (viste a 8 bit, base64). La foto non lascia il dispositivo. */
export async function embedViews(blob) {
  const [{ ort, sess }] = await preload();
  return packViews(await queryViews(blob, ort, sess, 384));
}
function packViews(Q) {
  let bin = '';
  for (const v of Q) {
    let m = 0; for (const x of v) m = Math.max(m, Math.abs(x)); m = m || 1;
    for (const x of v) { const q = Math.max(-127, Math.min(127, Math.round(x / m * 127))); bin += String.fromCharCode(q & 255); }
  }
  return btoa(bin);
}

function scoreAll(Q, db) {
  if (!db) return [];
  const { dim, V } = db;
  const best = new Map();
  for (let i = 0; i < db.n; i++) {
    let m = -1;
    for (let v = 0; v < V; v++) {
      const o = (i * V + v) * dim;
      for (const q of Q) { let s = 0; for (let j = 0; j < dim; j++) s += db.M[o + j] * q[j]; if (s > m) m = s; }
    }
    const id = db.ids[i], cur = best.get(id);
    if (!cur || m > cur.score) best.set(id, { id, score: m, stop: db.stops[i] });
  }
  return [...best.values()];
}

const GEO_W = 0.2, GEO_KM = 20;     // tarati sui dati: i ritrovamenti avvengono di solito vicino all'ultima tappa
const hav = (a, b, c, d) => { const p = Math.PI / 180, x = Math.sin((c - a) * p / 2) ** 2 + Math.cos(a * p) * Math.cos(c * p) * Math.sin((d - b) * p / 2) ** 2; return 12742 * Math.asin(Math.sqrt(Math.min(1, x))); };
/** Ordina i risultati: somiglianza + bonus se la pietra era vicina al punto indicato. */
export function rank(list, { near = null, stones = null, k = 4 } = {}) {
  const res = list.map((r) => {
    let adj = r.score;
    const st = near && stones?.get(r.id)?.stops?.at(-1);
    if (st) adj += GEO_W * Math.exp(-hav(near.lat, near.lon, st.lat, st.lon) / GEO_KM);
    return { ...r, adj };
  });
  return res.sort((a, b) => b.adj - a.adj).slice(0, k);
}
