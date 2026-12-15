// Editor foto nel browser: rotazione libera con ritaglio automatico, filtri, copertura di volti/aree.
// La foto originale non lascia mai il dispositivo: si esporta solo il risultato (JPEG senza metadati).
import { h } from './util.js';
import { t } from './i18n.js';
import { fitRectInside, rectInsideRotated } from './core.js';
import { adjustPixels } from './imgproc.js';

const MAX_SRC = 1800;
const RATIOS = [['free', 0], ['1:1', 1], ['4:3', 4 / 3], ['3:4', 3 / 4], ['16:9', 16 / 9], ['9:16', 9 / 16]];
const COVER_STYLES = ['blur', 'pixel', 'box', 'emoji', 'text', 'image'];
const STYLE_ICON = { blur: '💧', pixel: '▦', box: '⬛', emoji: '🙂', text: '🔤', image: '🖼️' };
/** Strumenti per chi invia: li decidono gli admin. La sfocatura c'è sempre, per poter coprire i volti. */
export const ALL_TOOLS = { crop: true, color: true, styles: ['pixel', 'box', 'emoji', 'text', 'image'] };
const EMOJIS = ['🪨', '🙂', '⭐', '❤️', '🌸'];

export class PhotoEditor {
  constructor(root, { mode = 'user', assetBase = '', defaultCover = 'blur', tools = ALL_TOOLS } = {}) {
    this.mode = mode; this.assetBase = assetBase; this.root = root;
    this.tools = mode === 'admin' ? ALL_TOOLS : tools; this.sel = -1; this.undoStack = [];
    this.src = null; this.work = null; this.W = 0; this.H = 0;
    this.deg = 0; this.flip = false; this.crop = null; this.ratio = 0;
    this.adj = { brightness: 0, contrast: 0, saturation: 0, sharpness: 0, grayscale: false };
    this.covers = []; this.coverStyle = defaultCover; this.coverColor = '#111111'; this.coverEmoji = EMOJIS[0]; this.coverText = '🪨'; this.coverImg = null;
    this.tool = 'cover'; this.drag = null; this.draft = null; this.bg = '#ffffff';
    this.onChange = () => {};
    this.build();
  }

  /* ---------- caricamento ---------- */
  async load(blob) {
    let bmp;
    try { bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' }); }
    catch { bmp = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(blob); }); }
    const w = bmp.width, hh = bmp.height, k = Math.min(1, MAX_SRC / Math.max(w, hh));
    this.W = Math.round(w * k); this.H = Math.round(hh * k);
    this.src = Object.assign(document.createElement('canvas'), { width: this.W, height: this.H });
    this.src.getContext('2d').drawImage(bmp, 0, 0, this.W, this.H);
    bmp.close?.();
    this.work = Object.assign(document.createElement('canvas'), { width: this.W, height: this.H });
    this.deg = 0; this.flip = false; this.covers = []; this.sel = -1; this.undoStack = []; this.syncUndo(); this.adj = { brightness: 0, contrast: 0, saturation: 0, sharpness: 0, grayscale: false };
    this.rebuildWork(); this.resetCrop(); this.syncControls(); this.coverList && this.renderCoverList(); this.faceMsg && (this.faceMsg.textContent = ''); this.draw();
  }

  /* ---------- geometria ---------- */
  get rad() { return (this.deg * Math.PI) / 180; }
  frame() {
    const c = Math.abs(Math.cos(this.rad)), s = Math.abs(Math.sin(this.rad));
    return { Wr: this.W * c + this.H * s, Hr: this.W * s + this.H * c };
  }
  resetCrop() {
    const { Wr, Hr } = this.frame();
    let r = { x: -this.W / 2, y: -this.H / 2, w: this.W, h: this.H };
    if (this.ratio) r = this.ratioRect(this.ratio);
    this.crop = fitRectInside(r, this.rad, this.W, this.H);
    void Wr; void Hr;
  }
  ratioRect(ratio) {
    let w = this.W, hgt = w / ratio;
    if (hgt > this.H) { hgt = this.H; w = hgt * ratio; }
    return { x: -w / 2, y: -hgt / 2, w, h: hgt };
  }
  setAngle(deg) {
    this.deg = ((deg + 180) % 360 + 360) % 360 - 180;
    this.crop = fitRectInside(this.crop, this.rad, this.W, this.H);
    this.syncControls(); this.draw(); this.onChange();
  }
  toFrame(sx, sy) {      // coordinate sorgente -> cornice ruotata centrata
    let x = sx - this.W / 2; const y0 = sy - this.H / 2;
    if (this.flip) x = -x;
    const c = Math.cos(this.rad), s = Math.sin(this.rad);
    return [x * c - y0 * s, x * s + y0 * c];
  }
  toSource(fx, fy) {
    const c = Math.cos(-this.rad), s = Math.sin(-this.rad);
    let x = fx * c - fy * s; const y = fx * s + fy * c;
    if (this.flip) x = -x;
    return [x + this.W / 2, y + this.H / 2];
  }

  /* ---------- coperture ---------- */
  rebuildWork() {
    const ctx = this.work.getContext('2d');
    ctx.clearRect(0, 0, this.W, this.H); ctx.drawImage(this.src, 0, 0);
    for (const c of this.covers) this.paintCover(ctx, c);
  }
  paintCover(ctx, c) {
    const x = Math.round(c.x), y = Math.round(c.y), w = Math.max(1, Math.round(c.w)), hh = Math.max(1, Math.round(c.h));
    ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, hh); ctx.clip();
    const small = (f) => { const cv = document.createElement('canvas'); cv.width = Math.max(1, Math.round(w / f)); cv.height = Math.max(1, Math.round(hh / f)); cv.getContext('2d').drawImage(this.src, x, y, w, hh, 0, 0, cv.width, cv.height); return cv; };
    if (c.style === 'pixel') {
      const cv = small(Math.max(8, Math.min(w, hh) / 5)); ctx.imageSmoothingEnabled = false; ctx.drawImage(cv, 0, 0, cv.width, cv.height, x, y, w, hh);
    } else if (c.style === 'blur') {
      const cv = small(Math.max(6, Math.min(w, hh) / 6)), cv2 = small(Math.max(12, Math.min(w, hh) / 3)); ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(cv, 0, 0, cv.width, cv.height, x, y, w, hh); ctx.globalAlpha = 0.5; ctx.drawImage(cv2, 0, 0, cv2.width, cv2.height, x, y, w, hh);
    } else if (c.style === 'box') {
      ctx.fillStyle = c.color || '#111'; ctx.fillRect(x, y, w, hh);
    } else if (c.style === 'emoji' || c.style === 'text') {
      ctx.fillStyle = c.style === 'emoji' ? '#f4efe6' : (c.color || '#111'); ctx.fillRect(x, y, w, hh);
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const txt = c.style === 'emoji' ? c.emoji : c.text || '';
      let size = Math.min(w, hh) * 0.82;
      ctx.font = `700 ${size}px system-ui, "Apple Color Emoji", "Segoe UI Emoji", sans-serif`;
      if (c.style === 'text') { ctx.fillStyle = '#fff'; const m = ctx.measureText(txt).width; if (m > w * 0.92) { size = (size * w * 0.92) / m; ctx.font = `700 ${size}px system-ui, sans-serif`; } }
      ctx.fillText(txt, x + w / 2, y + hh / 2 + size * 0.04);
    } else if (c.style === 'image' && c.img) {
      const k = Math.max(w / c.img.width, hh / c.img.height), dw = c.img.width * k, dh = c.img.height * k;
      ctx.drawImage(c.img, x + (w - dw) / 2, y + (hh - dh) / 2, dw, dh);
    }
    ctx.restore();
  }
  addCover(box, style = this.coverStyle) {
    const x = Math.max(0, box.x), y = Math.max(0, box.y), w = Math.min(this.W, box.x + box.w) - x, hh = Math.min(this.H, box.y + box.h) - y;
    if (w < 4 || hh < 4) return;
    this.covers.push({ x, y, w, h: hh, style, color: this.coverColor, emoji: this.coverEmoji, text: this.coverText, img: this.coverImg });
    this.sel = this.covers.length - 1;
    this.rebuildWork(); this.renderCoverList(); this.draw(); this.onChange();
  }
  removeCover(i) { this.snap(); this.covers.splice(i, 1); this.sel = -1; this.rebuildWork(); this.renderCoverList(); this.draw(); this.onChange(); }

  /** Trova i volti SENZA coprirli: ritorna i riquadri (già allargati) da passare a coverBoxes(). */
  async findFaces() {
    const vision = await import(`${this.assetBase}${this.assetBase ? '' : '../'}vendor/mediapipe/vision_bundle.mjs`);
    const base = this.assetBase || '';
    if (!this.detector) {
      const fs = await vision.FilesetResolver.forVisionTasks(`${base}vendor/mediapipe/wasm`);
      this.detector = await vision.FaceDetector.createFromOptions(fs, {
        baseOptions: { modelAssetPath: `${base}vendor/mediapipe/blaze_face_short_range.tflite` }, runningMode: 'IMAGE', minDetectionConfidence: 0.35,
      });
    }
    const res = this.detector.detect(this.src);
    return (res.detections ?? []).map((d) => {
      const b = d.boundingBox, pad = 0.28;
      return { x: b.originX - b.width * pad, y: b.originY - b.height * (pad + 0.12), w: b.width * (1 + 2 * pad), h: b.height * (1 + 2 * pad + 0.12) };
    });
  }
  coverBoxes(boxes) { if (boxes.length) this.snap(); for (const b of boxes) this.addCover(b, 'blur'); this.sel = -1; this.renderCoverList(); this.draw(); return boxes.length; }
  /** Pulsante «Copri i volti» dell'editor: trova e copre. */
  async detectFaces() { return this.coverBoxes(await this.findFaces()); }

  /* ---------- disegno ---------- */
  renderFrameTo(ctx, k, cx, cy) {
    ctx.save(); ctx.translate(cx, cy); ctx.scale(k, k); ctx.rotate(this.rad); ctx.scale(this.flip ? -1 : 1, 1);
    ctx.imageSmoothingQuality = 'high'; ctx.drawImage(this.work, -this.W / 2, -this.H / 2); ctx.restore();
  }
  draw() {
    if (!this.work) return;
    const { Wr, Hr } = this.frame(), maxW = 900, k = Math.min(1, maxW / Wr);
    const w = Math.round(Wr * k), hh = Math.round(Hr * k);
    const cv = this.stage;
    if (cv.width !== w || cv.height !== hh) { cv.width = w; cv.height = hh; }
    this.k = k;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#1b1b1b'; ctx.fillRect(0, 0, w, hh);
    this.renderFrameTo(ctx, k, w / 2, hh / 2);
    const a = this.adj;
    if (a.brightness || a.contrast || a.saturation || a.sharpness || a.grayscale) {
      const id = ctx.getImageData(0, 0, w, hh); adjustPixels(id, a); ctx.putImageData(id, 0, 0);
    }
    const r = this.crop, X = (v) => w / 2 + v * k, Y = (v) => hh / 2 + v * k;
    ctx.save(); ctx.fillStyle = 'rgba(0,0,0,.58)'; ctx.beginPath(); ctx.rect(0, 0, w, hh); ctx.rect(X(r.x), Y(r.y), r.w * k, r.h * k); ctx.fill('evenodd'); ctx.restore();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.strokeRect(X(r.x), Y(r.y), r.w * k, r.h * k);
    if (this.tool === 'crop') {
      ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(255,255,255,.4)';
      for (let i = 1; i < 3; i++) { ctx.beginPath(); ctx.moveTo(X(r.x + (r.w * i) / 3), Y(r.y)); ctx.lineTo(X(r.x + (r.w * i) / 3), Y(r.y + r.h)); ctx.moveTo(X(r.x), Y(r.y + (r.h * i) / 3)); ctx.lineTo(X(r.x + r.w), Y(r.y + (r.h * i) / 3)); ctx.stroke(); }
      ctx.fillStyle = '#fff'; for (const [hx, hy] of this.handlePoints()) { ctx.beginPath(); ctx.arc(X(hx), Y(hy), 7, 0, 6.3); ctx.fill(); }
    }
    if (this.tool === 'cover') {
      ctx.lineWidth = 2; ctx.strokeStyle = '#22d3ee'; ctx.setLineDash([6, 4]);
      this.covers.forEach((c, i) => { if (i !== this.sel) this.outline(ctx, c, X, Y); });
      const c = this.covers[this.sel];
      if (c) {
        ctx.setLineDash([]); ctx.strokeStyle = '#f59e0b'; ctx.lineWidth = 3; this.outline(ctx, c, X, Y);
        ctx.fillStyle = '#f59e0b';
        for (const [sx, sy] of [[c.x, c.y], [c.x + c.w, c.y], [c.x + c.w, c.y + c.h], [c.x, c.y + c.h]]) { const [fx, fy] = this.toFrame(sx, sy); ctx.beginPath(); ctx.arc(X(fx), Y(fy), 8, 0, 6.3); ctx.fill(); }
      }
      if (this.draft) { ctx.setLineDash([]); ctx.strokeStyle = '#f59e0b'; ctx.strokeRect(X(this.draft.x), Y(this.draft.y), this.draft.w * k, this.draft.h * k); }
      ctx.setLineDash([]);
    }
  }
  outline(ctx, c, X, Y) {
    const pts = [[c.x, c.y], [c.x + c.w, c.y], [c.x + c.w, c.y + c.h], [c.x, c.y + c.h]].map(([sx, sy]) => this.toFrame(sx, sy));
    ctx.beginPath(); pts.forEach(([fx, fy], i) => (i ? ctx.lineTo(X(fx), Y(fy)) : ctx.moveTo(X(fx), Y(fy)))); ctx.closePath(); ctx.stroke();
  }
  handlePoints() {
    const r = this.crop, xm = r.x + r.w / 2, ym = r.y + r.h / 2;
    return [[r.x, r.y], [xm, r.y], [r.x + r.w, r.y], [r.x + r.w, ym], [r.x + r.w, r.y + r.h], [xm, r.y + r.h], [r.x, r.y + r.h], [r.x, ym]];
  }
  static HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

  /* ---------- puntatore ---------- */
  pt(e) {
    const cv = this.stage, b = cv.getBoundingClientRect();
    const px = ((e.clientX - b.left) / b.width) * cv.width, py = ((e.clientY - b.top) / b.height) * cv.height;
    const fx = (px - cv.width / 2) / this.k, fy = (py - cv.height / 2) / this.k;
    const [sx, sy] = this.toSource(fx, fy);
    return { fx, fy, sx, sy, scale: cv.width / b.width / this.k };
  }
  /** Quale copertura (e quale punto) c'è sotto il dito: angoli per ridimensionare, interno per spostare. */
  coverHit(p) {
    const tol = 18 * p.scale;
    for (let i = this.covers.length - 1; i >= 0; i--) {
      const c = this.covers[i];
      if (i === this.sel) {
        const corners = { nw: [c.x, c.y], ne: [c.x + c.w, c.y], se: [c.x + c.w, c.y + c.h], sw: [c.x, c.y + c.h] };
        for (const [k, [cx, cy]] of Object.entries(corners)) { const [fx, fy] = this.toFrame(cx, cy); if (Math.hypot(p.fx - fx, p.fy - fy) < tol) return { i, part: k }; }
      }
      if (p.sx >= c.x && p.sx <= c.x + c.w && p.sy >= c.y && p.sy <= c.y + c.h) return { i, part: 'move' };
    }
    return null;
  }
  onDown(e) {
    if (!this.work) return;
    this.stage.setPointerCapture(e.pointerId);
    const p = this.pt(e);
    if (this.tool === 'cover') {
      const hit = this.coverHit(p);
      if (hit) {
        this.snap(); this.sel = hit.i; this.renderCoverList(); this.syncStyleChips();
        this.drag = { type: 'cmove', part: hit.part, sx0: p.sx, sy0: p.sy, c0: { ...this.covers[hit.i] }, moved: false };
        this.draw(); return;
      }
      this.sel = -1; this.renderCoverList();
      this.drag = { type: 'cover', x0: p.fx, y0: p.fy }; this.draft = { x: p.fx, y: p.fy, w: 0, h: 0 }; return;
    }
    const r = this.crop, tol = 16 * p.scale;
    let hit = null; this.handlePoints().forEach(([hx, hy], i) => { if (!hit && Math.hypot(p.fx - hx, p.fy - hy) < tol) hit = PhotoEditor.HANDLES[i]; });
    if (!hit && p.fx > r.x && p.fx < r.x + r.w && p.fy > r.y && p.fy < r.y + r.h) hit = 'move';
    if (hit) { this.snap(); this.drag = { type: hit, x0: p.fx, y0: p.fy, r0: { ...r } }; }
  }
  onMove(e) {
    if (!this.drag) return;
    const p = this.pt(e), d = this.drag;
    if (d.type === 'cover') {
      this.draft = { x: Math.min(d.x0, p.fx), y: Math.min(d.y0, p.fy), w: Math.abs(p.fx - d.x0), h: Math.abs(p.fy - d.y0) }; this.draw(); return;
    }
    if (d.type === 'cmove') {
      const c = this.covers[this.sel], c0 = d.c0, dx = p.sx - d.sx0, dy = p.sy - d.sy0;
      if (!c) return;
      d.moved = true;
      if (d.part === 'move') { c.x = Math.min(this.W - c0.w, Math.max(0, c0.x + dx)); c.y = Math.min(this.H - c0.h, Math.max(0, c0.y + dy)); }
      else {
        let x1 = c0.x, y1 = c0.y, x2 = c0.x + c0.w, y2 = c0.y + c0.h;
        if (d.part.includes('w')) x1 += dx; else x2 += dx;
        if (d.part.includes('n')) y1 += dy; else y2 += dy;
        x1 = Math.max(0, Math.min(x1, x2 - 8)); y1 = Math.max(0, Math.min(y1, y2 - 8)); x2 = Math.min(this.W, Math.max(x2, x1 + 8)); y2 = Math.min(this.H, Math.max(y2, y1 + 8));
        Object.assign(c, { x: x1, y: y1, w: x2 - x1, h: y2 - y1 });
      }
      this.rebuildWork(); this.draw(); return;
    }
    const dx = p.fx - d.x0, dy = p.fy - d.y0, r0 = d.r0;
    let { x, y, w, h: hh } = r0;
    if (d.type === 'move') { x += dx; y += dy; }
    else {
      if (d.type.includes('e')) w = r0.w + dx; if (d.type.includes('w')) { x = r0.x + dx; w = r0.w - dx; }
      if (d.type.includes('s')) hh = r0.h + dy; if (d.type.includes('n')) { y = r0.y + dy; hh = r0.h - dy; }
      if (this.ratio) {
        const corner = d.type.length === 2;
        if (corner || d.type === 'e' || d.type === 'w') { const nh = w / this.ratio; if (d.type.includes('n')) y = r0.y + r0.h - nh; else if (!corner) y = r0.y + (r0.h - nh) / 2; hh = nh; }
        else { const nw = hh * this.ratio; x = r0.x + (r0.w - nw) / 2; w = nw; }
      }
    }
    if (w < 40 || hh < 40) return;
    const cand = { x, y, w, h: hh };
    this.crop = this.farthestValid(this.crop, cand); this.draw();
  }
  farthestValid(from, to) {
    if (rectInsideRotated(to, this.rad, this.W, this.H)) return to;
    let lo = 0, hi = 1, best = from;
    const lerp = (t) => ({ x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t, w: from.w + (to.w - from.w) * t, h: from.h + (to.h - from.h) * t });
    for (let i = 0; i < 18; i++) { const m = (lo + hi) / 2, c = lerp(m); if (rectInsideRotated(c, this.rad, this.W, this.H)) { lo = m; best = c; } else hi = m; }
    return best;
  }
  onUp() {
    const d = this.drag; this.drag = null;
    if (d?.type === 'cover' && this.draft) {
      const dr = this.draft; this.draft = null;
      if (dr.w * this.k > 8 && dr.h * this.k > 8) {
        const pts = [[dr.x, dr.y], [dr.x + dr.w, dr.y], [dr.x + dr.w, dr.y + dr.h], [dr.x, dr.y + dr.h]].map(([a, b]) => this.toSource(a, b));
        const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]);
        this.snap();
        this.addCover({ x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) });
      } else this.draw();
    } else if (d?.type === 'cmove') { if (!d.moved) this.undoStack.pop(); this.draw(); this.onChange(); }
    else this.onChange();
  }

  /* ---------- annulla ---------- */
  snap() {
    this.undoStack.push({ covers: this.covers.map((c) => ({ ...c })), crop: { ...this.crop }, deg: this.deg, flip: this.flip, ratio: this.ratio, adj: { ...this.adj } });
    if (this.undoStack.length > 40) this.undoStack.shift();
    this.syncUndo();
  }
  undo() {
    const s = this.undoStack.pop(); if (!s) return;
    Object.assign(this, { covers: s.covers, crop: s.crop, deg: s.deg, flip: s.flip, ratio: s.ratio, adj: s.adj, sel: -1 });
    this.rebuildWork(); this.syncControls(); this.renderCoverList(); this.syncUndo(); this.draw(); this.onChange();
  }
  syncUndo() { if (this.undoBtn) this.undoBtn.disabled = !this.undoStack.length; }

  /* ---------- esportazione ---------- */
  async export({ maxEdge = 1600, quality = 0.9, thumbEdge = 480 } = {}) {
    const r = this.crop, scale = Math.min(1, maxEdge / Math.max(r.w, r.h));
    const ow = Math.max(1, Math.round(r.w * scale)), oh = Math.max(1, Math.round(r.h * scale));
    const out = Object.assign(document.createElement('canvas'), { width: ow, height: oh });
    const ctx = out.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = this.bg; ctx.fillRect(0, 0, ow, oh);
    ctx.setTransform(scale, 0, 0, scale, -r.x * scale, -r.y * scale);
    ctx.rotate(this.rad); ctx.scale(this.flip ? -1 : 1, 1); ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(this.work, -this.W / 2, -this.H / 2);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const a = this.adj;
    if (a.brightness || a.contrast || a.saturation || a.sharpness || a.grayscale) { const id = ctx.getImageData(0, 0, ow, oh); adjustPixels(id, a); ctx.putImageData(id, 0, 0); }
    const tk = Math.min(1, thumbEdge / Math.max(ow, oh));
    const th = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(ow * tk)), height: Math.max(1, Math.round(oh * tk)) });
    th.getContext('2d').drawImage(out, 0, 0, th.width, th.height);
    const toBlob = (cv, q) => new Promise((res, rej) => cv.toBlob((b) => (b ? res(b) : rej(new Error('export'))), 'image/jpeg', q));
    return { blob: await toBlob(out, quality), thumb: await toBlob(th, 0.8), width: ow, height: oh, canvas: out };
  }

  /* ---------- interfaccia ---------- */
  build() {
    const adminOnly = this.mode === 'admin';
    this.stage = h('canvas', { 'aria-label': t('ed.stage') });
    this.stage.addEventListener('pointerdown', (e) => this.onDown(e));
    this.stage.addEventListener('pointermove', (e) => this.onMove(e));
    this.stage.addEventListener('pointerup', () => this.onUp());
    this.stage.addEventListener('pointercancel', () => { this.drag = null; this.draft = null; this.draw(); });
    const slider = (key, min, max, step, onInput, label) => {
      const out = h('output', {}, '0'), inp = h('input', { type: 'range', min, max, step, value: 0, 'aria-label': label });
      let snapped = false;
      inp.addEventListener('input', () => { if (!snapped) { this.snap(); snapped = true; } onInput(Number(inp.value)); out.textContent = inp.value; });
      inp.addEventListener('change', () => { snapped = false; });
      this.ctrls = this.ctrls ?? {}; this.ctrls[key] = { inp, out };
      return h('label', { class: 'ed-ctl' }, h('span', {}, label), inp, out);
    };
    const tab = (id, ico, label) => h('button', { class: 'ed-tab', type: 'button', 'aria-pressed': String(this.tool === id), dataset: { tool: id }, onclick: () => this.setTool(id) }, h('span', { class: 'ed-ico', 'aria-hidden': 'true' }, ico), h('span', {}, label));
    this.undoBtn = h('button', { class: 'ed-tab ed-undo', type: 'button', disabled: true, title: t('ed.undo'), onclick: () => this.undo() }, h('span', { class: 'ed-ico', 'aria-hidden': 'true' }, '↶'), h('span', {}, t('ed.undo')));
    this.tabs = h('div', { class: 'ed-bar', role: 'toolbar' }, tab('cover', '🙈', t('ed.tab_cover')), tab('crop', '✂️', t('ed.tab_crop')), tab('color', '🎨', t('ed.tab_color')), this.undoBtn);

    const ratioBox = h('div', { class: 'chips' }, ...RATIOS.map(([k, v]) => h('button', { class: 'chip', type: 'button', 'aria-pressed': String(v === this.ratio), dataset: { ratio: v }, onclick: () => { this.snap(); this.ratio = v; this.resetCrop(); this.syncControls(); this.draw(); } }, k === 'free' ? t('ed.ratio_free') : k)));
    this.panelCrop = h('div', { class: 'ed-tools-panel' },
      slider('rot', -180, 180, 0.5, (v) => this.setAngle(v), t('ed.rotate')),
      h('div', { class: 'ed-tools' },
        h('button', { class: 'btn', type: 'button', onclick: () => { this.snap(); this.setAngle(this.deg - 90); } }, '↺ 90°'),
        h('button', { class: 'btn', type: 'button', onclick: () => { this.snap(); this.setAngle(this.deg + 90); } }, '↻ 90°'),
        adminOnly && h('button', { class: 'btn', type: 'button', onclick: () => { this.snap(); this.flip = !this.flip; this.draw(); } }, '⇋ ' + t('ed.flip')),
        h('button', { class: 'btn', type: 'button', onclick: () => { this.snap(); this.deg = 0; this.flip = false; this.ratio = 0; this.resetCrop(); this.syncControls(); this.draw(); } }, t('ed.reset'))),
      ratioBox, h('p', { class: 'hint' }, t('ed.crop_hint')));
    this.panelColor = h('div', { class: 'ed-tools-panel', hidden: true },
      slider('brightness', -100, 100, 1, (v) => { this.adj.brightness = v; this.draw(); }, t('ed.brightness')),
      slider('contrast', -100, 100, 1, (v) => { this.adj.contrast = v; this.draw(); }, t('ed.contrast')),
      adminOnly && slider('saturation', -100, 100, 1, (v) => { this.adj.saturation = v; this.draw(); }, t('ed.saturation')),
      adminOnly && slider('sharpness', 0, 100, 1, (v) => { this.adj.sharpness = v; this.draw(); }, t('ed.sharpness')),
      adminOnly && h('label', { class: 'check' }, h('input', { type: 'checkbox', onchange: (e) => { this.adj.grayscale = e.target.checked; this.draw(); } }), h('span', {}, t('ed.grayscale'))));
    this.coverList = h('ul', { class: 'ed-list' });
    this.faceMsg = h('p', { class: 'hint', 'aria-live': 'polite' });
    this.styleChips = h('div', { class: 'ed-styles', role: 'radiogroup', 'aria-label': t('ed.cover_style') });
    this.extra = h('div', { class: 'row' });
    this.panelCover = h('div', { class: 'ed-cover', hidden: true },
      h('div', { class: 'row' },
        h('button', { class: 'btn primary', type: 'button', onclick: () => this.runFaces() }, '🙂 ' + t('ed.find_faces'))),
      this.faceMsg, this.styleChips, this.extra, h('p', { class: 'hint' }, t('ed.cover_hint')), this.coverList);
    this.applyTools();
    this.root.replaceChildren(h('div', { class: 'ed' }, this.tabs, h('div', { class: 'ed-stage' }, this.stage), this.panelCrop, this.panelColor, this.panelCover));
    this.setTool(this.tool);
  }
  /** Stili di copertura permessi (la sfocatura sempre) e schede visibili. */
  styles() { return COVER_STYLES.filter((k) => k === 'blur' || this.tools.styles?.includes(k)); }
  setTools(tools) { if (this.mode !== 'admin') { this.tools = tools || ALL_TOOLS; this.applyTools(); } }
  applyTools() {
    const st = this.styles();
    if (!st.includes(this.coverStyle)) this.coverStyle = 'blur';
    this.styleChips.replaceChildren(...st.map((k) => h('button', { class: 'ed-style', type: 'button', role: 'radio', dataset: { style: k }, onclick: () => this.pickStyle(k) },
      h('span', { 'aria-hidden': 'true' }, STYLE_ICON[k]), h('span', {}, t('ed.style_' + k)))));
    for (const b of this.tabs.querySelectorAll('[data-tool]')) b.hidden = (b.dataset.tool === 'crop' && !this.tools.crop) || (b.dataset.tool === 'color' && !this.tools.color);
    if ((this.tool === 'crop' && !this.tools.crop) || (this.tool === 'color' && !this.tools.color)) this.setTool('cover');
    this.syncStyleChips(); this.refreshExtra();
  }
  /** Sceglie lo stile: vale per le prossime coperture e per quella selezionata. */
  pickStyle(k) {
    this.coverStyle = k;
    const c = this.covers[this.sel];
    if (c && c.style !== k) { this.snap(); Object.assign(c, { style: k, color: this.coverColor, emoji: this.coverEmoji, text: this.coverText, img: this.coverImg }); this.rebuildWork(); this.renderCoverList(); this.draw(); this.onChange(); }
    this.syncStyleChips(); this.refreshExtra();
  }
  syncStyleChips() {
    const cur = this.covers[this.sel]?.style || this.coverStyle;
    for (const b of this.styleChips?.children || []) b.setAttribute('aria-checked', String(b.dataset.style === cur));
  }
  /** Aggiorna la copertura selezionata dopo un cambio di colore, testo, adesivo o immagine. */
  touchSel(patch) {
    const c = this.covers[this.sel]; if (!c) return;
    Object.assign(c, patch); this.rebuildWork(); this.draw(); this.onChange();
  }
  refreshExtra() {
    const s = this.covers[this.sel]?.style || this.coverStyle, ex = this.extra; ex.replaceChildren();
    if (s === 'box' || s === 'text') {
      const col = h('input', { type: 'color', value: this.coverColor, 'aria-label': t('ed.color') }); col.addEventListener('input', () => { this.coverColor = col.value; this.touchSel({ color: col.value }); }); ex.append(col);
    }
    if (s === 'emoji') for (const em of EMOJIS) ex.append(h('button', { class: 'chip', type: 'button', 'aria-pressed': String(em === this.coverEmoji), onclick: () => { this.coverEmoji = em; this.touchSel({ emoji: em }); this.refreshExtra(); } }, em));
    if (s === 'text') { const ti = h('input', { type: 'text', maxlength: 12, value: this.coverText, 'aria-label': t('ed.text') }); ti.addEventListener('input', () => { this.coverText = ti.value; this.touchSel({ text: ti.value }); }); ex.append(ti); }
    if (s === 'image') {
      const fi = h('input', { type: 'file', accept: 'image/*', 'aria-label': t('ed.pick_image') });
      fi.addEventListener('change', async () => { if (fi.files[0]) { this.coverImg = await createImageBitmap(fi.files[0]); this.touchSel({ img: this.coverImg }); } }); ex.append(fi);
    }
  }
  renderCoverList() {
    if (!this.coverList) return;
    this.coverList.replaceChildren(...this.covers.map((c, i) => h('li', { class: i === this.sel ? 'on' : '' },
      h('button', { class: 'link', type: 'button', onclick: () => { this.sel = i; this.renderCoverList(); this.syncStyleChips(); this.refreshExtra(); this.draw(); } }, `${STYLE_ICON[c.style]} ${i + 1}. ${t('ed.style_' + c.style)}`),
      h('button', { class: 'ed-del', type: 'button', 'aria-label': t('ed.remove'), title: t('ed.remove'), onclick: () => this.removeCover(i) }, '✕'))));
    this.refreshExtra?.();
  }
  async runFaces() {
    this.faceMsg.textContent = t('ed.detecting');
    try { const n = await this.detectFaces(); this.faceMsg.textContent = n ? t('ed.found_faces', { n }) : t('ed.no_faces'); }
    catch (e) { console.warn(e); this.faceMsg.textContent = t('ed.detect_fail'); }
  }
  setTool(id) {
    if ((id === 'crop' && !this.tools.crop) || (id === 'color' && !this.tools.color)) id = 'cover';
    this.tool = id;
    this.panelCrop.hidden = id !== 'crop'; this.panelColor.hidden = id !== 'color'; this.panelCover.hidden = id !== 'cover';
    this.stage.classList.toggle('covering', id === 'cover');
    for (const b of this.tabs.children) b.setAttribute('aria-pressed', String(b.dataset.tool === id));
    this.draw();
  }
  syncControls() {
    const c = this.ctrls; if (!c) return;
    c.rot.inp.value = this.deg; c.rot.out.textContent = Math.round(this.deg * 10) / 10 + '°';
    for (const k of ['brightness', 'contrast', 'saturation', 'sharpness']) if (c[k]) { c[k].inp.value = this.adj[k]; c[k].out.textContent = this.adj[k]; }
    this.root.querySelectorAll('[data-ratio]').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.ratio) === this.ratio)));
  }
}
