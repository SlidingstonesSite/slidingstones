// «Cerca da foto»: l'utente fotografa (o sceglie) una pietra e vede le pietre più simili sulla mappa.
// Tutto avviene nel browser con lo stesso riconoscitore di «Aggiungi»: la foto NON lascia il dispositivo.
import { $, h, safeUrl, toast } from './util.js';
import { t, fmtDate, countryName, nf } from './i18n.js';
import { flag } from './core.js';
import { cameraSupported, openCamera } from './camera.js';
import { exifGps } from './imgproc.js';

const FIRST = 8, MORE = 16;

export function openPhotoSearch(app, { onOpen, onAdd }) {
  const root = $('#submit-root');
  const recog = import('./recog.js');
  const st = { vis: null, rank: null, near: null, nearSrc: '', k: FIRST, busy: false, url: '' };
  let camDenied = false;

  const close = () => { if (st.url) URL.revokeObjectURL(st.url); root.replaceChildren(); document.removeEventListener('keydown', onKey); };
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
    st.busy = true; st.vis = null; st.k = FIRST;
    if (st.url) URL.revokeObjectURL(st.url);
    st.url = URL.createObjectURL(file);
    try {
      const g = file.type === 'image/jpeg' ? exifGps(await file.arrayBuffer()) : null;
      if (g) { st.near = g; st.nearSrc = 'photo'; }
    } catch { /* senza posizione */ }
    renderResults();
    try {
      const m = await recog;
      status.replaceChildren(h('span', { class: 'spin sm', 'aria-hidden': 'true' }), t('ps.loading', { p: 0 }));
      await m.preload((p) => status.replaceChildren(h('span', { class: 'spin sm', 'aria-hidden': 'true' }), t('ps.loading', { p: Math.round(p * 100) })));
      status.replaceChildren(h('span', { class: 'spin sm', 'aria-hidden': 'true' }), t('ps.analyzing'));
      st.vis = (await m.recognize(await shrink(file))).filter((r) => app.byId.has(r.id)); st.rank = m.rank;
    } catch (e) { console.warn('cerca da foto', e); st.vis = []; st.err = true; }
    st.busy = false;
    renderResults();
  }

  function renderResults() {
    const head = h('div', { class: 'ps-head' },
      h('img', { class: 'ps-thumb', src: st.url, alt: t('ps.your_photo') }),
      h('div', {}, st.vis === null ? status : h('b', {}, st.vis.length ? t('ps.results') : t(st.err ? 'ps.err' : 'ps.none')),
        st.vis?.length ? nearLine() : null));
    if (st.vis === null) return fill(head, pick(true));
    const list = st.rank ? st.rank(st.vis, { near: st.near, stones: app.byId, k: st.k }) : [];
    fill(head,
      list.length ? h('div', { class: 'm-grid' }, ...list.map(card)) : null,
      list.length && st.k < MORE ? h('button', { type: 'button', class: 'link', onclick: () => { st.k = MORE; renderResults(); } }, t('ps.more')) : null,
      h('div', { class: 'ps-foot' },
        h('p', { class: 'hint' }, t('ps.not_found')),
        h('button', { type: 'button', class: 'btn', onclick: () => { close(); onAdd(); } }, '➕ ', t('ps.add'))),
      pick(true));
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
    const s = app.byId.get(m.id), last = s.stops.at(-1), img = safeUrl((s.stops[m.stop] ?? last).img);
    return h('button', { type: 'button', class: 'm-card' + (i === 0 ? ' top' : ''), onclick: () => { close(); onOpen(m.id); } },
      img ? h('img', { src: img, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' }) : h('div', { class: 'noimg' }, '🪨'),
      h('b', {}, m.id),
      h('small', {}, `${flag(last.cc)} ${countryName(last.cc)} · ${fmtDate(last.d, last.a)}`),
      h('small', {}, t('stone.stops_n', { n: nf(s.n) })));
  }
}

/** Riduce la foto (lato max 512 px, orientamento EXIF rispettato) prima del riconoscimento. */
async function shrink(file) {
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const k = Math.min(1, 512 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height); bmp.close?.();
    return await new Promise((res) => c.toBlob((b) => res(b || file), 'image/jpeg', 0.9));
  } catch { return file; }
}
