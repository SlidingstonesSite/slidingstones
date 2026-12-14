// «Cerca da foto»: l'utente fotografa (o sceglie) una pietra e vede le pietre più simili sulla mappa.
// Tutto avviene nel browser con lo stesso riconoscitore di «Aggiungi»: la foto NON lascia il dispositivo.
import { $, h, safeUrl, toast } from './util.js';
import { t, fmtDate, countryName, nf } from './i18n.js';
import { flag, photoIndex, smallImg } from './core.js';
import { cameraSupported, openCamera } from './camera.js';
import { exifGps } from './imgproc.js';

const FIRST = 8, MORE = 16;

export function openPhotoSearch(app, { onOpen, onAdd }) {
  const root = $('#submit-root');
  const recog = import('./recog.js');
  const st = { vis: null, rank: null, near: null, nearSrc: '', k: FIRST, busy: false, url: '', file: null, crop: null, cropUrl: '' };
  let camDenied = false;

  const close = () => { if (st.url) URL.revokeObjectURL(st.url); if (st.cropUrl) URL.revokeObjectURL(st.cropUrl); root.replaceChildren(); document.removeEventListener('keydown', onKey); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);

  const cam = h('input', { type: 'file', accept: 'image/*', capture: 'environment', hidden: true });
  const gal = h('input', { type: 'file', accept: 'image/*', hidden: true });
  for (const inp of [cam, gal]) inp.addEventListener('change', () => { const f = inp.files[0]; inp.value = ''; if (f) run(f); });
  const shoot = () => {
    if (st.busy) return;
    if (!cameraSupported() || camDenied) return cam.click();
    openCamera().then((f) => f && run(f)).catch(() => { camDenied = true; toast(t('cam.denied'), 5000); cam.click(); });
  };
  const pick = (small) => h('div', { class: 'pick-src' + (small ? ' small' : '') },
    h('button', { class: 'src-btn', type: 'button', onclick: shoot }, h('span', { class: 'ico', 'aria-hidden': 'true' }, '📷'), h('b', {}, t('submit.camera')), small ? null : h('small', {}, t('submit.camera_sub'))),
    h('button', { class: 'src-btn', type: 'button', onclick: () => !st.busy && gal.click() }, h('span', { class: 'ico', 'aria-hidden': 'true' }, '🖼️'), h('b', {}, t('submit.gallery')), small ? null : h('small', {}, t('submit.gallery_sub'))),
    cam, gal);

  const body = h('div', { class: 'body' });
  const modal = h('div', { class: 'modal sub ps', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'ps-title' },
    h('header', {}, h('h2', { id: 'ps-title' }, '📷 ', t('ps.title')), h('button', { class: 'btn icon', 'aria-label': t('common.close'), onclick: close }, '✕')), body);
  root.replaceChildren(h('div', { class: 'modal-back', onclick: (e) => { if (e.target.classList.contains('modal-back')) close(); } }, modal));
  const fill = (...kids) => body.replaceChildren(...kids.flat().filter((k) => k !== null && k !== undefined && k !== false));

  fill(h('p', { class: 'lead' }, t('ps.intro')), pick(false), h('p', { class: 'hint small' }, '🔒 ', t('ps.privacy')));
  recog.then((m) => m.preload().catch(() => {}));     // scarica il riconoscitore mentre l'utente inquadra

  const status = h('p', { class: 'm-wait', 'aria-live': 'polite' });
  async function run(file) {
    if (!/^image\//.test(file.type)) return toast(t('submit.err_photo'));
    if (st.url) URL.revokeObjectURL(st.url);
    if (st.cropUrl) URL.revokeObjectURL(st.cropUrl);
    st.url = URL.createObjectURL(file); st.file = file; st.crop = null; st.cropUrl = '';
    try {
      const g = file.type === 'image/jpeg' ? exifGps(await file.arrayBuffer()) : null;
      if (g) { st.near = g; st.nearSrc = 'photo'; }
    } catch { /* senza posizione */ }
    analyse();
  }

  /** Riconoscimento sulla foto intera o, se l'utente l'ha selezionata, solo sulla zona della pietra. */
  async function analyse() {
    st.busy = true; st.vis = null; st.k = FIRST; st.err = false;
    renderResults();
    try {
      const m = await recog;
      status.replaceChildren(h('span', { class: 'spin sm', 'aria-hidden': 'true' }), t('ps.loading', { p: 0 }));
      await m.preload((p) => status.replaceChildren(h('span', { class: 'spin sm', 'aria-hidden': 'true' }), t('ps.loading', { p: Math.round(p * 100) })));
      status.replaceChildren(h('span', { class: 'spin sm', 'aria-hidden': 'true' }), t('ps.analyzing'));
      st.vis = (await m.recognize(await shrink(st.file, st.crop))).filter((r) => app.byId.has(r.id)); st.rank = m.rank;
    } catch (e) { console.warn('cerca da foto', e); st.vis = []; st.err = true; }
    st.busy = false;
    renderResults();
  }

  function renderResults() {
    const head = h('div', { class: 'ps-head' },
      h('img', { class: 'ps-thumb', src: st.cropUrl || st.url, alt: t('ps.your_photo') }),
      h('div', {}, st.vis === null ? status : h('b', {}, st.vis.length ? t('ps.results') : t(st.err ? 'ps.err' : 'ps.none')),
        st.vis?.length ? nearLine() : null,
        st.vis !== null && !st.err ? h('div', { class: 'ps-crop-row' },
          h('button', { type: 'button', class: 'btn sm', onclick: cropView }, '✂️ ', t(st.crop ? 'ps.crop_edit' : 'ps.crop')),
          st.crop ? h('button', { type: 'button', class: 'link', onclick: () => { st.crop = null; if (st.cropUrl) URL.revokeObjectURL(st.cropUrl); st.cropUrl = ''; analyse(); } }, t('ps.crop_all')) : null) : null));
    if (st.vis === null) return fill(head, pick(true));
    const list = st.rank ? st.rank(st.vis, { near: st.near, stones: app.byId, k: st.k }) : [];
    fill(head,
      list.length ? h('div', { class: 'm-grid' }, ...list.map(card)) : null,
      list.length && st.k < MORE ? h('button', { type: 'button', class: 'link', onclick: () => { st.k = MORE; renderResults(); } }, t('ps.more')) : null,
      h('div', { class: 'ps-foot' },
        h('p', { class: 'hint' }, t('ps.not_found')),
        h('button', { type: 'button', class: 'btn', onclick: () => { const f = st.file; close(); onAdd(f); } }, '➕ ', t('ps.add'))),
      pick(true));
  }

  /* ---- selezione facoltativa della pietra: un riquadro da trascinare sulla foto ---- */
  function cropView() {
    let box = st.crop ? { ...st.crop } : { x: 0.2, y: 0.2, w: 0.6, h: 0.6 };
    const img = h('img', { src: st.url, alt: t('ps.your_photo'), draggable: false });
    const rect = h('div', { class: 'ps-box' }, ...['nw', 'ne', 'sw', 'se'].map((c) => h('i', { class: 'hd ' + c, dataset: { c } })));
    const stage = h('div', { class: 'ps-stage' }, img, rect);
    const draw = () => Object.assign(rect.style, { left: box.x * 100 + '%', top: box.y * 100 + '%', width: box.w * 100 + '%', height: box.h * 100 + '%' });
    const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
    let drag = null;
    const pt = (e) => { const r = img.getBoundingClientRect(); return { x: clamp((e.clientX - r.left) / r.width, 0, 1), y: clamp((e.clientY - r.top) / r.height, 0, 1) }; };
    stage.addEventListener('pointerdown', (e) => {
      const p = pt(e), c = e.target.dataset?.c;
      const inside = p.x > box.x && p.x < box.x + box.w && p.y > box.y && p.y < box.y + box.h;
      // angolo = ridimensiona; dentro = sposta; fuori = disegna un riquadro nuovo
      drag = c ? { mode: 'corner', c, ax: c.includes('w') ? box.x + box.w : box.x, ay: c.includes('n') ? box.y + box.h : box.y }
        : inside ? { mode: 'move', dx: p.x - box.x, dy: p.y - box.y } : { mode: 'new', ax: p.x, ay: p.y };
      stage.setPointerCapture(e.pointerId); e.preventDefault();
    });
    stage.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const p = pt(e);
      if (drag.mode === 'move') { box.x = clamp(p.x - drag.dx, 0, 1 - box.w); box.y = clamp(p.y - drag.dy, 0, 1 - box.h); }
      else { box = { x: Math.min(drag.ax, p.x), y: Math.min(drag.ay, p.y), w: Math.abs(p.x - drag.ax), h: Math.abs(p.y - drag.ay) }; }
      draw();
    });
    const end = () => {
      if (drag && (box.w < 0.06 || box.h < 0.06)) box = st.crop ? { ...st.crop } : { x: 0.2, y: 0.2, w: 0.6, h: 0.6 };   // tocco senza trascinare
      drag = null; draw();
    };
    stage.addEventListener('pointerup', end); stage.addEventListener('pointercancel', end);
    draw();
    fill(h('p', { class: 'lead' }, t('ps.crop_hint')), stage,
      h('div', { class: 'ps-crop-actions' },
        h('button', { type: 'button', class: 'btn', onclick: renderResults }, t('submit.back')),
        h('button', { type: 'button', class: 'btn primary', onclick: async () => {
          st.crop = box;
          if (st.cropUrl) URL.revokeObjectURL(st.cropUrl);
          const b = await shrink(st.file, box); st.cropUrl = URL.createObjectURL(b);
          analyse();
        } }, '🔎 ', t('ps.crop_go'))));
  }

  function nearLine() {
    if (st.near) return h('small', { class: 'hint' }, '📍 ', t(st.nearSrc === 'photo' ? 'ps.near_photo' : 'ps.near_on'));
    if (!navigator.geolocation) return null;
    return h('button', { type: 'button', class: 'link', onclick: () => {
      navigator.geolocation.getCurrentPosition((p) => { st.near = { lat: p.coords.latitude, lon: p.coords.longitude }; st.nearSrc = 'gps'; renderResults(); },
        () => toast(t('map.no_geo')), { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 });
    } }, t('ps.near'));
  }

  function card(m, i) {
    const s = app.byId.get(m.id), last = s.stops.at(-1), img = smallImg(s.stops[photoIndex(s, s.stops[m.stop] ? m.stop : s.stops.length - 1)]);
    return h('button', { type: 'button', class: 'm-card' + (i === 0 ? ' top' : ''), onclick: () => { close(); onOpen(m.id); } },
      img ? h('img', { src: img, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' }) : h('div', { class: 'noimg' }, '🪨'),
      h('b', {}, m.id),
      h('small', {}, `${flag(last.cc)} ${countryName(last.cc)} · ${fmtDate(last.d, last.a)}`),
      h('small', {}, t('stone.stops_n', { n: nf(s.n) })));
  }
}

/** Riduce la foto (lato max 512 px, orientamento EXIF rispettato) prima del riconoscimento; crop = zona relativa {x,y,w,h}. */
async function shrink(file, crop = null) {
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const sx = crop ? crop.x * bmp.width : 0, sy = crop ? crop.y * bmp.height : 0;
    const sw = crop ? crop.w * bmp.width : bmp.width, sh = crop ? crop.h * bmp.height : bmp.height;
    const k = Math.min(1, 512 / Math.max(sw, sh));
    const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(sw * k)); c.height = Math.max(1, Math.round(sh * k));
    c.getContext('2d').drawImage(bmp, sx, sy, sw, sh, 0, 0, c.width, c.height); bmp.close?.();
    return await new Promise((res) => c.toBlob((b) => res(b || file), 'image/jpeg', 0.9));
  } catch { return file; }
}
