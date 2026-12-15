// "Aggiungi una pietra": 1) foto (fotocamera o galleria) + ritocco  2) è questa? codice + posizione  3) conferma.
// La foto originale non lascia mai il dispositivo: si invia SOLO quella modificata (senza metadati).
import { $, h, toast, safeUrl, debounce } from './util.js';
import { t, nf, fmtDate, countryName } from './i18n.js';
import { CONFIG } from './config.js';
import { PhotoEditor } from './editor.js';
import { exifGps, ID_OK, parseCoordInput, noteProblem, cleanNoteText, NOTE_MAX } from './imgproc.js';
import { openCamera, cameraSupported } from './camera.js';

let camDenied = false;
import { flag } from './core.js';
import { geocode } from './geocode.js';
import { followPrompt } from './follows.js';
import { isHidden, matchHidden } from './hidden.js';
import { authHeader, getMe, isSignedIn } from './auth.js';
import { getCfg } from './nav.js';

const CONSENT_VERSION = '2026-12-v1';
const L = window.L;
const MAX_UPLOAD = 1_700_000;

export async function openSubmit(app, { file = null, id = '', create = false } = {}) {
  const root = $('#submit-root');
  const st = { step: 1, photo: null, id: String(id || '').toUpperCase(), hid: [], lat: null, lon: null, gps: null, consent: false, token: '', busy: false, matches: null, recogErr: false, place: '', picked: false, day: '', note: '', create: !!create && isSignedIn(), showName: false };
  const localToday = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
  let pickMap = null, pickMarker = null, widgetId = null, recogP = null;
  const edRoot = h('div', { class: 'sub-editor' });
  const editor = new PhotoEditor(edRoot, { mode: 'user', tools: getCfg().edit });
  const recog = import('./recog.js').then((m) => { m.preload().catch(() => {}); return m; });   // scarica il riconoscitore mentre l'utente sceglie la foto

  const close = () => { pickMap?.remove(); root.replaceChildren(); document.removeEventListener('keydown', onKey); };
  const onKey = (e) => { if (e.key === 'Escape' && !st.busy) close(); };
  document.addEventListener('keydown', onKey);

  const err = h('p', { class: 'err', role: 'alert' });
  const body = h('div', { class: 'body' });
  const stepper = h('ol', { class: 'stepper' }, ...['submit.s_photo', 'submit.s_details', 'submit.s_confirm'].map((k, i) => h('li', {}, h('span', {}, String(i + 1)), h('b', {}, t(k)))));
  const btnBack = h('button', { class: 'btn', type: 'button', onclick: () => go(st.step - 1) }, t('submit.back'));
  const btnNext = h('button', { class: 'btn primary', type: 'button', onclick: () => next() }, t('submit.next'));
  const modal = h('div', { class: 'modal sub', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'sub-title' },
    h('header', {}, h('h2', { id: 'sub-title' }, t('submit.title')), h('button', { class: 'btn icon', 'aria-label': t('common.close'), onclick: close }, '✕')),
    stepper, body, h('footer', {}, err, btnBack, btnNext));
  root.replaceChildren(h('div', { class: 'modal-back', onclick: (e) => { if (e.target.classList.contains('modal-back') && !st.busy) close(); } }, modal));

  function go(n) { err.textContent = ''; st.step = Math.max(1, Math.min(3, n)); render(); body.scrollTop = 0; }

  async function next() {
    err.textContent = '';
    if (st.step === 1) {
      if (!editor.work) return void (err.textContent = t('submit.err_photo'));
      startRecognition();
      go(2);
    } else if (st.step === 2) {
      if (!st.create) st.id = $('#sub-id').value.trim().toUpperCase();
      if (!ID_OK(st.id, CONFIG.ID_PATTERN)) { $('#sub-id').focus(); return void (err.textContent = t('submit.err_id')); }
      if (st.lat === null || st.lon === null) return void (err.textContent = t('submit.err_pos'));
      const np = noteProblem(st.note); if (np) { $('#sub-note')?.focus(); return void (err.textContent = t('submit.note_' + np, { n: NOTE_MAX })); }
      if (st.day && (st.day > localToday() || st.day < '2000-01-01')) { $('#sub-day')?.focus(); return void (err.textContent = t('submit.e_bad_date')); }
      go(3);
    } else await send();
  }

  function render() {
    [...stepper.children].forEach((e, i) => { e.classList.toggle('on', i + 1 === st.step); e.classList.toggle('done', i + 1 < st.step); });
    btnBack.hidden = st.step === 1;
    btnNext.textContent = st.step === 3 ? t('submit.send') : t('submit.next');
    btnNext.hidden = st.step === 1 && !editor.work;
    if (st.step === 1) renderPhoto(); else if (st.step === 2) renderDetails(); else renderConfirm();
  }

  const fill = (el, ...kids) => el.replaceChildren(...kids.flat().filter((k) => k !== null && k !== undefined && k !== false));

  /* ---------- 1. FOTO ---------- */
  function renderPhoto() {
    const cam = h('input', { type: 'file', accept: 'image/*', capture: 'environment', hidden: true, id: 'sub-cam' });
    const gal = h('input', { type: 'file', accept: 'image/*', hidden: true, id: 'sub-file' });
    const pick = h('div', { class: 'pick-src' + (editor.work ? ' small' : '') },
      h('button', { class: 'src-btn', type: 'button', onclick: () => {
        // senza fotocamera nella pagina (o permesso negato) uso il selettore del sistema, nello stesso tocco
        if (!cameraSupported() || camDenied) return cam.click();
        openCamera().then((f) => f && loadFile(f)).catch(() => { camDenied = true; toast(t('cam.denied'), 5000); });
      } }, h('span', { class: 'ico', 'aria-hidden': 'true' }, '📷'), h('b', {}, t('submit.camera')), h('small', {}, t('submit.camera_sub'))),
      h('button', { class: 'src-btn', type: 'button', onclick: () => gal.click() }, h('span', { class: 'ico', 'aria-hidden': 'true' }, '🖼️'), h('b', {}, t('submit.gallery')), h('small', {}, t('submit.gallery_sub'))),
      cam, gal);
    fill(body, 
      editor.work ? null : h('p', { class: 'lead' }, t('submit.photo_intro')),
      pick, faceTip(), edRoot,
      editor.work ? h('p', { class: 'hint' }, t('submit.edit_hint')) : null,
      h('p', { class: 'hint small' }, '🔒 ', t('submit.privacy_note')));
    for (const inp of [cam, gal]) inp.addEventListener('change', () => loadFile(inp.files[0]));
  }
  /** Consiglio (non obbligo) di coprire i volti trovati nella foto. */
  function faceTip() {
    const f = st.faces;
    if (!f || f.state === 'covered') return null;
    if (f.state === 'kept') return h('p', { class: 'hint face-kept' }, '⚠️ ', t('submit.faces_kept'));
    return h('div', { class: 'face-tip', role: 'status' },
      h('p', {}, '🙂 ', t(f.boxes.length === 1 ? 'submit.faces_tip_1' : 'submit.faces_tip', { n: f.boxes.length })),
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'btn primary', onclick: () => {
          const n = editor.coverBoxes(f.boxes); f.state = 'covered'; render(); editor.setTool('cover');
          toast(t('ed.found_faces', { n }), 4200);
        } }, t('ed.find_faces')),
        h('button', { type: 'button', class: 'btn', onclick: () => { f.state = 'kept'; render(); } }, t('submit.faces_keep'))));
  }
  async function loadFile(f) {
    if (!f) return;
    err.textContent = '';
    if (!/^image\//.test(f.type)) return void (err.textContent = t('submit.err_photo'));
    try {
      const buf = await f.arrayBuffer();
      st.gps = f.type === 'image/jpeg' ? exifGps(buf) : null;     // letto solo qui, per suggerire la posizione
      if (st.gps && st.lat === null) { st.lat = round6(st.gps.lat); st.lon = round6(st.gps.lon); st.fromPhoto = true; }
      st.matches = null; recogP = null;
      await editor.load(f);
      st.faces = null;
      render();
      editor.setTool('crop');
      // i volti NON vengono coperti in automatico: se ce ne sono, lo consiglio e decide l'utente
      editor.findFaces().then((boxes) => {
        if (boxes.length && editor.work) { st.faces = { boxes, state: 'suggest' }; if (st.step === 1) render(); }
      }).catch((e) => console.warn('volti', e));
    } catch (e) { console.warn(e); err.textContent = t('submit.err_photo'); }
  }

  function startRecognition() {
    if (recogP) return;
    st.matches = null; st.recogErr = false;
    recogP = (async () => {
      try {
        const out = await editor.export({ maxEdge: 512, quality: 0.9 });
        const m = await recog;
        st.vis = await m.recognize(out.blob); st.rank = m.rank; st.matches = [];
        // pietre rilasciate ma non ancora sulla mappa (se gli admin lo permettono): solo codici, mai foto
        const top = st.vis.filter((x) => app.byId.has(x.id)).map((x) => x.score).sort((a, b) => b - a);
        st.hid = (await matchHidden(st.vis.q, top[3] ?? 0)).filter((x) => !app.byId.has(x.id));
      } catch (e) { console.warn('riconoscimento', e); st.recogErr = true; st.vis = []; st.matches = []; }
      if (st.step === 2) renderMatches();
    })();
  }

  /* ---------- 2. PIETRA + POSIZIONE ---------- */
  const matchBox = h('div', { class: 'matches', 'aria-live': 'polite' });
  function renderMatches() {
    const idIn = $('#sub-id');
    if (st.create) return void matchBox.replaceChildren(h('p', { class: 'hint ok' }, '🎨 ', t('submit.create_info')));
    if (st.matches === null) {
      matchBox.replaceChildren(h('div', { class: 'm-wait' }, h('span', { class: 'spin sm', 'aria-hidden': 'true' }), t('submit.recog_wait')));
      return;
    }
    // ordine ricalcolato a ogni cambio di posizione: la vicinanza all'ultima tappa aiuta molto
    const pub = (st.rank ? st.rank(st.vis.filter((m) => app.byId.has(m.id)), { near: st.lat !== null ? { lat: st.lat, lon: st.lon } : null, stones: app.byId, k: 4 }) : []);
    const list = [...pub, ...st.hid.map((x) => ({ id: x.id, adj: x.score, hidden: true }))].sort((a, b) => b.adj - a.adj).slice(0, 4);
    if (!list.length) {
      matchBox.replaceChildren(h('p', { class: 'hint' }, st.recogErr ? t('submit.recog_off') : t('submit.recog_none')));
      return;
    }
    // non scelgo mai da solo: propongo le più probabili e l'utente conferma o scrive il codice
    matchBox.replaceChildren(
      h('p', { class: 'm-q' }, t('submit.recog_q')),
      h('div', { class: 'm-grid' }, ...list.map((m) => {
        if (m.hidden) {
          const on = idIn && idIn.value.trim().toUpperCase() === m.id;
          return h('button', { type: 'button', class: 'm-card' + (on ? ' on' : ''), 'aria-pressed': on, onclick: () => { idIn.value = m.id; idIn.dispatchEvent(new Event('input')); renderMatches(); } },
            h('div', { class: 'noimg' }, '🙈'), h('b', {}, m.id), h('small', {}, t('submit.hid_card')));
        }
        const s = app.byId.get(m.id), last = s.stops.at(-1), img = safeUrl((s.stops[m.stop] ?? s.stops[0]).img);
        const on = idIn && idIn.value.trim().toUpperCase() === m.id;
        return h('button', { type: 'button', class: 'm-card' + (on ? ' on' : ''), 'aria-pressed': on, onclick: () => { idIn.value = m.id; idIn.dispatchEvent(new Event('input')); renderMatches(); } },
          img ? h('img', { src: img, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' }) : h('div', { class: 'noimg' }, '🪨'),
          h('b', {}, m.id), h('small', {}, `${flag(last.cc)} ${countryName(last.cc)} · ${fmtDate(last.d, last.a)}`),
          null);
      })),
      h('button', { type: 'button', class: 'link', onclick: () => { idIn.value = ''; idIn.focus(); idIn.dispatchEvent(new Event('input')); renderMatches(); } }, t('submit.recog_new')));
  }

  function renderDetails() {
    const idIn = h('input', { id: 'sub-id', type: 'text', maxlength: 8, autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', placeholder: 'ST123', value: st.id, class: 'big-input' });
    const info = h('p', { class: 'hint', id: 'sub-id-info' });
    if (st.create) { idIn.readOnly = true; idIn.classList.add('ro'); }
    idIn.addEventListener('input', () => {
      const id = idIn.value.trim().toUpperCase(), s = app.byId.get(id);
      st.id = id;
      info.textContent = !id ? t('submit.id_help') : s ? t('submit.id_known', { n: s.n }) : ID_OK(id, CONFIG.ID_PATTERN) ? t('submit.id_new') : t('submit.err_id');
      info.classList.toggle('ok', !!s || ID_OK(id, CONFIG.ID_PATTERN));
      if (!s && ID_OK(id, CONFIG.ID_PATTERN)) isHidden(id).then((yes) => { if (yes && st.id === id) info.textContent = t('submit.id_hidden'); });
      for (const c of matchBox.querySelectorAll('.m-card')) { const on = c.querySelector('b').textContent === id; c.classList.toggle('on', on); c.setAttribute('aria-pressed', on); }
    });
    // posizione
    const addr = h('input', { type: 'search', id: 'sub-addr', placeholder: t('submit.addr_ph'), autocomplete: 'off', enterkeyhint: 'search', 'aria-label': t('submit.addr') });
    const results = h('ul', { class: 'addr-res', role: 'listbox' });
    const lat = h('input', { id: 'sub-lat', type: 'text', inputmode: 'decimal', value: st.lat ?? '', 'aria-label': t('submit.lat') });
    const lon = h('input', { id: 'sub-lon', type: 'text', inputmode: 'decimal', value: st.lon ?? '', 'aria-label': t('submit.lon') });
    const where = h('p', { class: 'hint where', id: 'sub-where' }, st.place || (st.lat !== null ? (st.fromPhoto ? t('submit.from_photo') : '') : t('submit.pos_intro')));
    const search = async () => {
      const q = addr.value.trim(); if (q.length < 3) { results.replaceChildren(); return; }
      results.replaceChildren(h('li', { class: 'hint' }, t('submit.searching')));
      try {
        const r = await geocode(q);
        results.replaceChildren(...(r.length ? r.map((x) => h('li', {}, h('button', { type: 'button', onclick: () => { setPos(x.lat, x.lon, true); st.place = x.name; where.textContent = '📍 ' + x.name; results.replaceChildren(); addr.value = ''; } }, x.name)))
          : [h('li', { class: 'hint' }, t('submit.addr_none'))]));
      } catch { results.replaceChildren(h('li', { class: 'hint' }, t('submit.addr_err'))); }
    };
    addr.addEventListener('input', debounce(search, 700));
    addr.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); search(); } });
    const mapDiv = h('div', { id: 'pick-map', class: 'pick-map' });
    const coords = h('details', { class: 'coords' }, h('summary', {}, t('submit.coords')),
      h('div', { class: 'row2' }, h('label', { class: 'field' }, h('span', {}, t('submit.lat')), lat), h('label', { class: 'field' }, h('span', {}, t('submit.lon')), lon)));

    fill(body, 
      h('section', { class: 'sub-sec' }, h('h3', {}, '🪨 ', t('submit.which')), matchBox,
        h('label', { class: 'field id-field' }, h('span', {}, t('submit.stone_id')), idIn), info),
      h('section', { class: 'sub-sec' }, h('h3', {}, '📍 ', t('submit.where')),
        h('div', { class: 'pos-btns' },
          h('button', { class: 'btn', type: 'button', onclick: useMyPos }, '🎯 ', t('submit.use_gps')),
          st.gps ? h('button', { class: 'btn', type: 'button', onclick: () => { setPos(st.gps.lat, st.gps.lon, true); where.textContent = t('submit.from_photo'); } }, '🖼️ ', t('submit.use_photo_gps')) : null),
        h('div', { class: 'addr' }, addr, results),
        mapDiv, where, coords),
      whenNote());
    idIn.dispatchEvent(new Event('input'));
    renderMatches();
    pickMap?.remove();
    pickMap = L.map(mapDiv, { zoomControl: true }).setView(st.lat !== null ? [st.lat, st.lon] : [45.2, 11], st.lat !== null ? 15 : 5);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap' }).addTo(pickMap);
    pickMarker = null;
    if (st.lat !== null) placeMarker();
    pickMap.on('click', (e) => { setPos(e.latlng.lat, e.latlng.lng); st.place = ''; where.textContent = t('submit.from_map'); });
    setTimeout(() => pickMap?.invalidateSize(), 80);
    for (const el of [lat, lon]) el.addEventListener('change', () => {
      const a = parseCoordInput(lat.value, -90, 90), b = parseCoordInput(lon.value, -180, 180); if (a !== null && b !== null) { setPos(a, b, true); where.textContent = ''; }
    });
  }
  /** Quando (oggi o una data passata) e nota facoltativa. */
  function whenNote() {
    const day = h('input', { id: 'sub-day', type: 'date', value: st.day || localToday(), max: localToday(), min: '2000-01-01', class: 'date-input' });
    day.addEventListener('change', () => { st.day = day.value && day.value !== localToday() ? day.value : ''; });
    const note = h('textarea', { id: 'sub-note', rows: 3, maxlength: NOTE_MAX + 20, placeholder: t('submit.note_ph'), autocomplete: 'off' });
    note.value = st.note;
    const cnt = h('small', { class: 'hint' }), bad = h('small', { class: 'err-inline', 'aria-live': 'polite' });
    const chk = () => { st.note = note.value; const p = noteProblem(note.value); bad.textContent = p ? t('submit.note_' + p, { n: NOTE_MAX }) : ''; note.setAttribute('aria-invalid', String(!!p)); cnt.textContent = `${[...cleanNoteText(note.value)].length}/${NOTE_MAX}`; };
    note.addEventListener('input', chk); chk();
    return h('section', { class: 'sub-sec' }, h('h3', {}, '📅 ', t('submit.when')),
      h('label', { class: 'field' }, h('span', {}, t('submit.date_label')), day), h('p', { class: 'hint' }, t('submit.date_help')),
      h('label', { class: 'field' }, h('span', {}, '📝 ', t('submit.note')), note), h('div', { class: 'note-foot' }, bad, cnt), h('p', { class: 'hint' }, t('submit.note_private')));
  }
  const round6 = (v) => Math.round(v * 1e6) / 1e6;
  function placeMarker() {
    if (pickMarker) { pickMarker.setLatLng([st.lat, st.lon]); return; }
    pickMarker = L.marker([st.lat, st.lon], { draggable: true, autoPan: true }).addTo(pickMap);
    pickMarker.on('dragend', () => { const p = pickMarker.getLatLng(); setPos(p.lat, p.lng); st.place = ''; $('#sub-where').textContent = t('submit.from_map'); });
  }
  function setPos(la, lo, zoom = false) {
    st.lat = round6(la); st.lon = round6(lo); st.fromPhoto = false;
    $('#sub-lat').value = st.lat; $('#sub-lon').value = st.lon;
    placeMarker();
    if (zoom) pickMap.setView([st.lat, st.lon], 16);
    if (st.vis?.length && st.step === 2) renderMatches();
  }
  function useMyPos() {
    if (!navigator.geolocation) return void (err.textContent = t('submit.err_geo'));
    toast(t('map.locating'), 1500);
    navigator.geolocation.getCurrentPosition((p) => { setPos(p.coords.latitude, p.coords.longitude, true); st.place = ''; $('#sub-where').textContent = t('submit.from_gps', { m: nf(Math.round(p.coords.accuracy)) }); },
      () => { err.textContent = t('submit.err_geo'); }, { enableHighAccuracy: true, timeout: 12000 });
  }

  /* ---------- 3. CONFERMA ---------- */
  async function renderConfirm() {
    const prev = h('canvas', { class: 'conf-img' });
    const out = await editor.export({ maxEdge: 700 });
    prev.width = out.canvas.width; prev.height = out.canvas.height; prev.getContext('2d').drawImage(out.canvas, 0, 0);
    const known = app.byId.get(st.id);
    const chk = h('input', { type: 'checkbox', id: 'sub-consent', checked: st.consent });
    chk.addEventListener('change', () => { st.consent = chk.checked; });
    const ts = h('div', { id: 'ts-box' });
    const me = st.create ? getMe() : null;
    let nameBox = null;
    if (me?.username) {
      const nc = h('input', { type: 'checkbox', id: 'sub-showname', checked: st.showName });
      nc.addEventListener('change', () => { st.showName = nc.checked; });
      nameBox = h('div', { class: 'consent' }, h('label', { class: 'check' }, nc, h('span', {}, t('submit.show_name', { u: '@' + me.username }))),
        me.show_username ? null : h('p', { class: 'hint' }, t('submit.show_name_off')));
    }
    const mini = h('div', { class: 'conf-map' });
    fill(body, 
      h('div', { class: 'conf' }, prev,
        h('div', { class: 'conf-info' },
          h('div', { class: 'conf-row' }, h('small', {}, t('submit.stone_id')), h('b', { class: 'conf-id' }, st.id),
            h('span', { class: 'hint' }, st.create ? t('submit.create_info') : known ? t('submit.id_known', { n: known.n }) : t('submit.id_new'))),
          h('div', { class: 'conf-row' }, h('small', {}, t('submit.where')), h('span', {}, st.place || `${st.lat}, ${st.lon}`)),
          h('div', { class: 'conf-row' }, h('small', {}, t('submit.date_label')), h('span', {}, fmtDate(st.day || localToday()))),
          cleanNoteText(st.note) ? h('div', { class: 'conf-row' }, h('small', {}, t('submit.note')), h('span', { class: 'conf-note' }, cleanNoteText(st.note))) : null,
          mini,
          h('button', { class: 'link', type: 'button', onclick: () => go(2) }, '✏️ ', t('submit.edit_details')))),
      st.faces?.state === 'kept' ? h('p', { class: 'hint face-kept' }, '⚠️ ', t('submit.faces_kept'), ' ', h('button', { class: 'link', type: 'button', onclick: () => go(1) }, t('submit.faces_back'))) : null,
      nameBox,
      h('div', { class: 'consent' }, h('p', {}, t('submit.consent_text')), h('label', { class: 'check' }, chk, h('span', {}, t('submit.consent_check')))),
      ts, h('p', { class: 'hint' }, t('submit.review_note')));
    const mm = L.map(mini, { zoomControl: false, attributionControl: false, dragging: false, scrollWheelZoom: false, doubleClickZoom: false, touchZoom: false, keyboard: false }).setView([st.lat, st.lon], 14);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19 }).addTo(mm);
    L.circleMarker([st.lat, st.lon], { radius: 8, color: '#fff', weight: 3, fillColor: '#0f766e', fillOpacity: 1 }).addTo(mm);
    setTimeout(() => mm.invalidateSize(), 60);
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
        out = await editor.export({ maxEdge: edge, quality: q });
        if (out.blob.size <= MAX_UPLOAD) break;
      }
      if (out.blob.size > MAX_UPLOAD) throw new Error('too_big');
      const fd = new FormData();
      fd.set('stone_id', st.id); fd.set('lat', String(st.lat)); fd.set('lon', String(st.lon));
      fd.set('consent_version', CONSENT_VERSION); fd.set('turnstile', st.token);
      fd.set('photo', out.blob, 'photo.jpg');
      if (st.day) fd.set('date', st.day);                       // solo se diversa da oggi
      if (cleanNoteText(st.note)) fd.set('note', cleanNoteText(st.note));
      if (st.create && st.showName) fd.set('show_name', '1');
      const r = await fetch(CONFIG.WORKER_URL.replace(/\/$/, '') + '/api/submit', { method: 'POST', body: fd, credentials: 'omit', mode: 'cors', headers: isSignedIn() ? authHeader() : {} });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw Object.assign(new Error(j.error || 'http_' + r.status), { code: j.error });
      stepper.hidden = true;
      fill(body, h('div', { class: 'done' }, h('div', { class: 'done-ico', 'aria-hidden': 'true' }, '🎉'), h('h3', {}, t('submit.done_title')), h('p', {}, t('submit.done_text')),
        h('p', { class: 'hint' }, t('submit.receipt'), ' ', h('b', {}, j.receipt ?? '')), followPrompt(st.id)));
      btnNext.hidden = true; btnBack.hidden = true; err.textContent = '';
      modal.querySelector('footer').append(h('button', { class: 'btn primary', onclick: close }, t('common.close')));
    } catch (e) {
      const known = ['rate_limited', 'captcha', 'bad_id', 'bad_photo', 'too_big', 'queue_full', 'bad_position', 'consent', 'bad_date', 'bad_note', 'note_long', 'code_reserved', 'code_expired', 'already_requested'];
      err.textContent = known.includes(e.code ?? e.message) ? t('submit.e_' + (e.code ?? e.message)) : t('submit.e_generic');
      if (widgetId !== null) { window.turnstile?.reset(widgetId); st.token = ''; }
      btnNext.disabled = false; btnBack.disabled = false;
    } finally { st.busy = false; }
  }

  render();
  if (file) loadFile(file);        // da «Cerca da foto»: parte già con quella foto (si può cambiare)
}
