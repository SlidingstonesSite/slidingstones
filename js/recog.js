// Riconoscimento della pietra nel browser: la foto NON lascia il dispositivo.
// Stesso modello (DINOv2-small, ONNX) usato dalla pipeline per calcolare le impronte delle foto pubblicate.
const MODEL_URL = 'models/dinov2-small-q.onnx';
const EMBED_URL = 'data/embed.json';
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

/* ---- le stesse 8 viste della pipeline (pipeline/vision.py: dino_views) ---- */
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
  bmp.close?.();
  return out;
}

/**
 * Somiglianza visiva con ogni pietra (miglior coppia di viste tra la foto e le sue foto pubblicate).
 * Ritorna [{id, score, stop}] per TUTTE le pietre: l'ordine finale lo decide rank(), che usa anche la posizione.
 */
export async function recognize(blob) {
  const [{ ort, sess }, db] = await preload();
  if (!db) return [];
  const { dim, V } = db;
  const Q = await queryViews(blob, ort, sess, dim);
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
