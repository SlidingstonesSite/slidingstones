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
  if (!j?.items?.length) return null;
  const dim = j.dim, n = j.items.length, M = new Float32Array(n * dim), ids = new Array(n), stops = new Int16Array(n);
  j.items.forEach(([id, stop, b64], i) => {
    const bin = atob(b64); let norm = 0;
    for (let k = 0; k < dim; k++) { let v = bin.charCodeAt(k); if (v > 127) v -= 256; M[i * dim + k] = v; norm += v * v; }
    norm = Math.sqrt(norm) || 1; for (let k = 0; k < dim; k++) M[i * dim + k] /= norm;
    ids[i] = id; stops[i] = stop;
  });
  return { dim, n, M, ids, stops };
}

/** Come il preprocessor HF: lato corto 256, ritaglio centrale 224, normalizzazione ImageNet. */
async function tensorFrom(blob, ort) {
  const bmp = await createImageBitmap(blob);
  const s = 256 / Math.min(bmp.width, bmp.height);
  const w = Math.max(256, Math.round(bmp.width * s)), hh = Math.max(256, Math.round(bmp.height * s));
  const c = new OffscreenCanvas(224, 224), g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  g.drawImage(bmp, -Math.floor((w - 224) / 2), -Math.floor((hh - 224) / 2), w, hh);
  bmp.close?.();
  const px = g.getImageData(0, 0, 224, 224).data, out = new Float32Array(3 * 224 * 224), P = 224 * 224;
  for (let i = 0; i < P; i++) for (let ch = 0; ch < 3; ch++) out[ch * P + i] = (px[i * 4 + ch] / 255 - MEAN[ch]) / STD[ch];
  return new ort.Tensor('float32', out, [1, 3, 224, 224]);
}

/**
 * Pietre più simili alla foto. Ritorna [{id, score, stop}] (score = similarità coseno 0..1), migliori prima.
 * near: {lat, lon} opzionale; stones: Map id -> pietra, per un piccolo aiuto se la pietra è vicina.
 */
export async function recognize(blob, { k = 4, near = null, stones = null } = {}) {
  const [{ ort, sess }, db] = await preload();
  if (!db) return [];
  const feeds = { [sess.inputNames[0]]: await tensorFrom(blob, ort) };
  const out = await sess.run(feeds);
  const hs = out.last_hidden_state ?? out[sess.outputNames[0]];
  const dim = db.dim, q = new Float32Array(dim); let nq = 0;
  for (let i = 0; i < dim; i++) { q[i] = hs.data[i]; nq += q[i] * q[i]; }      // token CLS
  nq = Math.sqrt(nq) || 1;
  const best = new Map();
  for (let i = 0; i < db.n; i++) {
    let s = 0; const o = i * dim;
    for (let j = 0; j < dim; j++) s += db.M[o + j] * q[j];
    s /= nq;
    const id = db.ids[i], cur = best.get(id);
    if (!cur || s > cur.score) best.set(id, { id, score: s, stop: db.stops[i] });
  }
  let res = [...best.values()];
  if (near && stones) {
    for (const r of res) {
      const st = stones.get(r.id)?.stops?.at(-1); if (!st) continue;
      const d = Math.hypot((st.lat - near.lat) * 111, (st.lon - near.lon) * 111 * Math.cos(near.lat * Math.PI / 180));
      r.adj = r.score + (d < 2 ? 0.04 : d < 30 ? 0.02 : 0);      // piccolo aiuto: le pietre viaggiano, ma spesso poco
    }
    res.sort((a, b) => (b.adj ?? b.score) - (a.adj ?? a.score));
  } else res.sort((a, b) => b.score - a.score);
  return res.slice(0, k);
}
