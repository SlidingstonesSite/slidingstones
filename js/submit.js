// Modulo "Aggiungi una pietra" per gli utenti. Invia SOLO la foto già modificata, mai l'originale.
import { $, h, toast } from './util.js';
import { t } from './i18n.js';
import { CONFIG } from './config.js';
import { PhotoEditor } from './editor.js';
import { exifGps, ID_OK, parseCoordInput } from './imgproc.js';

const CONSENT_VERSION = '2026-12-v1';
const L = window.L;
const MAX_UPLOAD = 1_700_000;

export async function openSubmit(app) {
  const root = $('#submit-root');
  const st = { step: 1, editor: null, photo: null, id: '', lat: null, lon: null, gps: null, consent: false, token: '', busy: false };
  let pickMap = null, pickMarker = null, widgetId = null;
  st.edRoot = h('div', {});
  st.editor = new PhotoEditor(st.edRoot, { mode: 'user', defaultCover: 'pixel' });

  const close = () => { pickMap?.remove(); root.replaceChildren(); document.removeEventListener('keydown', onKey); };
  const onKey = (e) => { if (e.key === 'Escape' && !st.busy) close(); };
  document.addEventListener('keydown', onKey);

  const err = h('p', { class: 'err', role: 'alert' });
  const body = h('div', { class: 'body' });
  const steps = h('div', { class: 'steps' }, h('i'), h('i'), h('i'));
  const btnBack = h('button', { class: 'btn', type: 'button', onclick: () => go(st.step - 1) }, t('submit.back'));
  const btnNext = h('button', { class: 'btn primary', type: 'button', onclick: () => next() }, t('submit.next'));
  const modal = h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'sub-title' },
    h('header', {}, h('h2', { id: 'sub-title' }, t('submit.title')), h('button', { class: 'btn icon', 'aria-label': t('common.close'), onclick: close }, '✕')),
    body, h('footer', {}, err, btnBack, btnNext));
  root.replaceChildren(h('div', { class: 'modal-back', onclick: (e) => { if (e.target.classList.contains('modal-back') && !st.busy) close(); } }, modal));

  function go(n) { err.textContent = ''; st.step = Math.max(1, Math.min(3, n)); render(); }

  async function next() {
    err.textContent = '';
    if (st.step === 1) {
      if (!st.editor?.work) return void (err.textContent = t('submit.err_photo'));
      go(2);
    } else if (st.step === 2) {
      st.id = $('#sub-id').value.trim().toUpperCase();
      st.lat = parseCoordInput($('#sub-lat').value, -90, 90); st.lon = parseCoordInput($('#sub-lon').value, -180, 180);
      if (!ID_OK(st.id, CONFIG.ID_PATTERN)) return void (err.textContent = t('submit.err_id'));
      if (st.lat === null || st.lon === null) return void (err.textContent = t('submit.err_pos'));
      go(3);
    } else await send();
  }

  function render() {
    [...steps.children].forEach((e, i) => e.classList.toggle('on', i < st.step));
    btnBack.hidden = st.step === 1;
    btnNext.textContent = st.step === 3 ? t('submit.send') : t('submit.next');
    if (st.step === 1) renderPhoto(); else if (st.step === 2) renderPosition(); else renderConfirm();
  }

  function renderPhoto() {
    const edRoot = st.edRoot;
    const file = h('input', { type: 'file', accept: 'image/*', id: 'sub-file', hidden: true });
    body.replaceChildren(steps, h('p', { class: 'hint' }, t('submit.photo_intro')),
      h('div', { class: 'ed-tools' },
        h('button', { class: 'btn primary', type: 'button', onclick: () => file.click() }, '📷 ' + t('submit.pick_photo')), file), edRoot,
      h('p', { class: 'hint' }, t('submit.privacy_note')));
    file.addEventListener('change', async () => {
      const f = file.files[0]; if (!f) return;
      err.textContent = '';
      if (!/^image\//.test(f.type)) return void (err.textContent = t('submit.err_photo'));
      try {
        const buf = await f.arrayBuffer();
        st.gps = f.type === 'image/jpeg' ? exifGps(buf) : null;     // solo in locale, per suggerire la posizione
        await st.editor.load(f);
        st.editor.setTool('cover');
        const n = await st.editor.detectFaces().catch(() => -1);
        st.editor.setTool('crop');
        toast(n > 0 ? t('ed.found_faces', { n }) : n === 0 ? t('submit.no_faces_auto') : t('ed.detect_fail'), 4200);
      } catch (e) { console.warn(e); err.textContent = t('submit.err_photo'); }
    });
  }

  function renderPosition() {
    const idIn = h('input', { id: 'sub-id', type: 'text', maxlength: 8, autocomplete: 'off', autocapitalize: 'characters', placeholder: 'ST123', value: st.id });
    const lat = h('input', { id: 'sub-lat', type: 'text', inputmode: 'decimal', value: st.lat ?? '', 'aria-label': t('submit.lat') });
    const lon = h('input', { id: 'sub-lon', type: 'text', inputmode: 'decimal', value: st.lon ?? '', 'aria-label': t('submit.lon') });
    const info = h('p', { class: 'hint', id: 'sub-id-info' });
    idIn.addEventListener('input', () => {
      const id = idIn.value.trim().toUpperCase(), s = app.byId.get(id);
      info.textContent = !id ? '' : s ? t('submit.id_known', { n: s.n }) : ID_OK(id, CONFIG.ID_PATTERN) ? t('submit.id_new') : '';
    });
    const mapDiv = h('div', { id: 'pick-map', style: { height: '240px', borderRadius: '10px', margin: '8px 0' } });
    body.replaceChildren(steps,
      h('label', { class: 'field' }, h('span', {}, t('submit.stone_id')), idIn), info,
      h('p', { class: 'hint' }, t('submit.pos_intro')),
      h('div', { class: 'ed-tools' },
        h('button', { class: 'btn', type: 'button', onclick: useMyPos }, '📍 ' + t('submit.use_gps')),
        st.gps && h('button', { class: 'btn', type: 'button', onclick: () => setPos(st.gps.lat, st.gps.lon, true) }, '🖼️ ' + t('submit.use_photo_gps'))),
      mapDiv, h('div', { class: 'row2' }, h('label', { class: 'field' }, h('span', {}, t('submit.lat')), lat), h('label', { class: 'field' }, h('span', {}, t('submit.lon')), lon)));
    idIn.dispatchEvent(new Event('input'));
    pickMap?.remove();
    pickMap = L.map(mapDiv, { zoomControl: true }).setView(st.lat !== null ? [st.lat, st.lon] : [45.2, 11], st.lat !== null ? 13 : 5);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap' }).addTo(pickMap);
    if (st.lat !== null) pickMarker = L.marker([st.lat, st.lon]).addTo(pickMap);
    pickMap.on('click', (e) => setPos(e.latlng.lat, e.latlng.lng));
    setTimeout(() => pickMap?.invalidateSize(), 80);
    for (const el of [lat, lon]) el.addEventListener('change', () => {
      const a = parseCoordInput(lat.value, -90, 90), b = parseCoordInput(lon.value, -180, 180); if (a !== null && b !== null) setPos(a, b);
    });
  }
  function setPos(la, lo, zoom = false) {
    st.lat = Math.round(la * 1e6) / 1e6; st.lon = Math.round(lo * 1e6) / 1e6;
    $('#sub-lat').value = st.lat; $('#sub-lon').value = st.lon;
    if (pickMarker) pickMarker.setLatLng([st.lat, st.lon]); else pickMarker = L.marker([st.lat, st.lon]).addTo(pickMap);
    if (zoom) pickMap.setView([st.lat, st.lon], 16);
  }
  function useMyPos() {
    if (!navigator.geolocation) return void (err.textContent = t('submit.err_geo'));
    navigator.geolocation.getCurrentPosition((p) => setPos(p.coords.latitude, p.coords.longitude, true), () => { err.textContent = t('submit.err_geo'); }, { enableHighAccuracy: true, timeout: 12000 });
  }

  async function renderConfirm() {
    const prev = h('canvas', { style: { maxWidth: '100%', borderRadius: '10px' } });
    const out = await st.editor.export({ maxEdge: 700 });
    prev.width = out.canvas.width; prev.height = out.canvas.height; prev.getContext('2d').drawImage(out.canvas, 0, 0);
    const chk = h('input', { type: 'checkbox', id: 'sub-consent', checked: st.consent });
    chk.addEventListener('change', () => { st.consent = chk.checked; });
    const ts = h('div', { id: 'ts-box' });
    body.replaceChildren(steps, h('p', {}, h('b', {}, st.id), ` · ${st.lat}, ${st.lon}`), prev,
      h('div', { class: 'panel', style: { margin: '10px 0' } }, h('p', { style: { marginTop: 0 } }, t('submit.consent_text')), h('label', { class: 'check' }, chk, h('span', {}, t('submit.consent_check')))),
      ts, h('p', { class: 'hint' }, t('submit.review_note')));
    if (CONFIG.TURNSTILE_SITEKEY) mountTurnstile(ts);
    else ts.append(h('p', { class: 'err' }, t('submit.err_config')));
  }

  async function mountTurnstile(box) {
    await new Promise((res) => {
      if (window.turnstile) return res();
      const s = Object.assign(document.createElement('script'), { src: 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit', async: true, onload: res, onerror: res });
      document.head.append(s);
    });
    if (!window.turnstile) return void (err.textContent = t('submit.err_config'));
    widgetId = window.turnstile.render(box, { sitekey: CONFIG.TURNSTILE_SITEKEY, callback: (tk) => { st.token = tk; }, 'expired-callback': () => { st.token = ''; } });
  }

  async function send() {
    if (st.busy) return;
    if (!st.consent) return void (err.textContent = t('submit.err_consent'));
    if (!st.token) return void (err.textContent = t('submit.err_captcha'));
    st.busy = true; btnNext.disabled = true; btnBack.disabled = true; err.textContent = t('submit.sending');
    try {
      // comprime finché sta nel limite (il server accetta al massimo ~1,8 MB)
      let out = null;
      for (const [edge, q] of [[1600, 0.9], [1600, 0.8], [1400, 0.75], [1200, 0.7], [1000, 0.65]]) {
        out = await st.editor.export({ maxEdge: edge, quality: q });
        if (out.blob.size <= MAX_UPLOAD) break;
      }
      if (out.blob.size > MAX_UPLOAD) throw new Error('too_big');
      const fd = new FormData();
      fd.set('stone_id', st.id); fd.set('lat', String(st.lat)); fd.set('lon', String(st.lon));
      fd.set('consent_version', CONSENT_VERSION); fd.set('turnstile', st.token);
      fd.set('photo', out.blob, 'photo.jpg');
      const r = await fetch(CONFIG.WORKER_URL.replace(/\/$/, '') + '/api/submit', { method: 'POST', body: fd, credentials: 'omit', mode: 'cors' });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw Object.assign(new Error(j.error || 'http_' + r.status), { code: j.error });
      body.replaceChildren(h('div', { class: 'panel' }, h('h3', {}, t('submit.done_title')), h('p', {}, t('submit.done_text')),
        h('p', {}, t('submit.receipt'), ' ', h('b', {}, j.receipt ?? ''))));
      btnNext.hidden = true; btnBack.hidden = true; err.textContent = '';
      footerClose();
    } catch (e) {
      const known = ['rate_limited', 'captcha', 'bad_id', 'bad_photo', 'too_big', 'queue_full', 'bad_position', 'consent'];
      err.textContent = known.includes(e.code ?? e.message) ? t('submit.e_' + (e.code ?? e.message)) : t('submit.e_generic');
      if (widgetId !== null) { window.turnstile?.reset(widgetId); st.token = ''; }
      btnNext.disabled = false; btnBack.disabled = false;
    } finally { st.busy = false; }
  }
  function footerClose() { modal.querySelector('footer').append(h('button', { class: 'btn primary', onclick: close }, t('common.close'))); }

  render();
}
