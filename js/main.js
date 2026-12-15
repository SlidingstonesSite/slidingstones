import { CONFIG } from './config.js';
import { $, $$, h, toast, debounce, isMobile } from './util.js';
import { initI18n, setLang, onLangChange, t, nf, fmtDist, fillLangSelect, toggleUnits, getLang } from './i18n.js';
import * as C from './core.js';
import * as M from './map.js';
import { initPanel, rebuildLabels, renderResults, renderSummary, renderSelBar, syncInputs, refreshSortOptions, conceptLabel, tagCounts } from './panel.js';
import { openHistory, closeHistory, isOpen, initLightbox, setPlaceNamer } from './history.js';
import { startGuide, shouldAutoStart } from './guide.js';
import * as N from './nav.js';
import { onAuth, isSignedIn, getMe, loadMe } from './auth.js';
import { trackVisit, markAdmin } from './traffic.js';
import { setFollowHooks } from './follows.js';
import { renderHome } from './home.js';
import { renderTerms } from './terms.js';

const app = {
  stones: [], byId: new Map(), meta: {}, tags: null, vocabRaw: null, vocab: null, children: new Map(),
  q: '', sort: 'last_desc', userSort: false, trails: 'selected', userPos: null,
  f: C.emptyFilters(), selected: new Set(), list: [], scores: new Map(), shown: CONFIG.PAGE_SIZE, view: 'map',
};

async function loadJson(url, optional = false) {
  try { const r = await fetch(url, { cache: 'no-cache' }); if (!r.ok) throw new Error(r.status); return await r.json(); }
  catch (e) { if (optional) return null; throw e; }
}

const LANGS = ['it', 'en', 'fr', 'de', 'es', 'pt', 'pl', 'ru', 'zh', 'ja', 'ar'];
let _ctx = null;
function ctx() {
  if (!_ctx || _ctx.tags !== app.tags || _ctx.n !== app.stones.length) {
    _ctx = { tags: app.tags, vocab: app.vocab, children: app.children, n: app.stones.length,
      groups: new Set(app.stones.map((s) => C.norm(s.g))),
      countryIndex: C.buildCountryIndex([...new Set(app.stones.flatMap((s) => s.cc))], LANGS),
      placeIndex: app.placeIndex };
  }
  return _ctx;
}
const queryInfo = () => (app.q.trim() ? C.parseQuery(app.q, ctx()) : null);

function update({ fit = false, keepList = false } = {}) {
  if (!keepList) {
    const r = C.filterStones(app.stones, app.f, app.q, ctx());
    app.qInfo = queryInfo();
    let sort = app.q.trim() && !app.userSort ? 'relevance' : (app.sort === 'relevance' && !app.q.trim() ? 'last_desc' : app.sort);
    if (sort === 'near' && !app.userPos) sort = 'last_desc';
    app.list = C.sortStones(r.list, sort, r.scores, app.userPos); app.scores = r.scores; app.shown = CONFIG.PAGE_SIZE;
    if (sort !== app.sort && !app.userSort) { app.sort = sort; }
    refreshSortOptions(); $('#sort').value = app.sort;
  }
  app.listReady = true;
  renderSummary(); renderResults(); renderSelBar(); buildLegend(); buildQuick();
  if (!isOpen()) M.renderStones(app.list, { pointMode: app.f.points, selected: app.selected, trails: app.trails, fit });
  if (app.view === 'stats') drawStats();
}

async function drawStats() {
  const { renderStats } = await import('./stats.js');
  // se la mappa non è ancora stata aperta l'elenco filtrato non esiste: lo calcolo qui
  const list = app.listReady ? app.list : C.filterStones(app.stones, app.f, app.q, ctx()).list;
  renderStats($('#stats'), list, {
    total: app.stones.length, filtered: list.length !== app.stones.length,
    openStone: (id) => openOnMap(id), back: () => go('map'),
  });
}

/** Va a una schermata creando una voce nella cronologia del browser (il tasto «indietro» funziona). */
function go(v) {
  if (N.locked(v)) { app.afterLogin = v; v = 'account'; }
  if (!N.allowed(v)) v = N.startView();
  if (location.hash === '#/' + v) setView(v); else location.hash = '#/' + v;
}

/** Apre la scheda di una pietra sulla mappa, da qualsiasi schermata. */
function openOnMap(id) {
  if (app.view === 'map') openStone(id);
  else location.hash = '#/s/' + id;           // route(): mostra la mappa e apre la pietra
}

const drawHome = () => renderHome($('#home'), app, { go, openStone: (id) => openOnMap(id), placeOf: (st) => C.placeName(app.places, st, app.placeNames, getLang()),
  onFound: CONFIG.WORKER_URL ? async () => (await import('./submit.js')).openSubmit(app) : null });

const placeOfStop = (st) => C.placeName(app.places, st, app.placeNames, getLang());
const drawCreate = () => import('./create.js').then((m) => m.renderCreate($('#create'), {
  cfg: N.getCfg(), go, request: async (id) => (await import('./submit.js')).openSubmit(app, { id, create: true }) }));
const drawEvents = () => import('./events.js').then((m) => m.renderEvents($('#events'), app, {
  cfg: N.getCfg(), go, openStone: (id) => openOnMap(id), canCreate: N.allowed('create') || N.locked('create'),
  showOnMap: (ids, title) => { app.f = C.emptyFilters(); app.f.ids = new Set(ids); app.f.evName = title; app.q = ''; $('#q').value = ''; syncInputs(); go('map'); setTimeout(() => update({ fit: true }), 120); } }));
const drawPolls = () => import('./polls.js').then((m) => m.renderPolls($('#polls'), app, { go, openStone: (id) => openOnMap(id) }));
const drawRecords = () => import('./records.js').then((m) => m.renderRecords($('#records'), app, { openStone: (id) => openOnMap(id), placeOf: placeOfStop }));

/** Schermata Account; dopo l'accesso torna alla schermata riservata che si voleva aprire. */
function drawAccount() {
  const want = app.afterLogin;
  return import('./account.js').then((m) => m.renderAccount($('#account'), {
    cfg: N.getCfg(), go, openStone: (id) => openOnMap(id), notice: want ? t('acct.need', { s: t('nav.' + want) }) : app.accountNotice || '',
  }));
}

function setView(v) {
  let notice = false;
  if (N.locked(v) && N.acctOn()) { app.afterLogin = v; v = 'account'; notice = true; }
  if (!N.allowed(v)) v = N.startView();
  if (v !== 'account' && !notice) { app.afterLogin = null; app.accountNotice = ''; }
  const was = app.view;
  app.view = v; $('#app').dataset.view = v; document.body.dataset.view = v;
  for (const id of ['home', 'stats', 'records', 'events', 'polls', 'create', 'terms', 'account']) $('#' + id).hidden = v !== id;
  N.setCurrent(v);
  if (v !== 'map') closeHistory();
  if (v === 'stats') { drawStats(); $('#stats').scrollTop = 0; }
  else if (v === 'home') { if (was !== 'home' || !$('#home').firstChild) drawHome(); $('#home').scrollTop = 0; }
  else if (v === 'terms') renderTerms($('#terms'));
  else if (v === 'account') { drawAccount(); $('#account').scrollTop = 0; }
  else if (v === 'records') drawRecords();
  else if (v === 'create') { drawCreate(); $('#create').scrollTop = 0; }
  else if (v === 'events') { drawEvents(); $('#events').scrollTop = 0; }
  else if (v === 'polls') { drawPolls(); $('#polls').scrollTop = 0; }
  else {
    setTimeout(() => { M.invalidate(); update({ fit: !app.mapShown }); app.mapShown = true; }, 60);
    if (shouldAutoStart() && !app.guided) { app.guided = true; setTimeout(startGuide, 900); }
  }
}

function openStone(id, index = 0) {
  const s = app.byId.get(id); if (!s) return;
  if (isMobile()) setSheet('closed');
  openHistory(s, { index, close: () => update({}) });
}

function focusStone(id) {
  const s = app.byId.get(id); if (!s) return;
  if (isMobile()) setSheet('closed');
  M.getMap().closePopup();
  M.focusStone(s, app.f.points);
}

function toggleSel(id) { app.selected.has(id) ? app.selected.delete(id) : app.selected.add(id); M.getMap().closePopup(); update({ keepList: true }); }

/* ---- legenda: un colore per ogni numero di spostamenti, cliccabile come filtro ---- */
function buildLegend() {
  const lg = $('#legend');
  const base = C.filterStones(app.stones, { ...app.f, moves: new Set() }, app.q, ctx()).list;
  const counts = new Array(C.MAX_MOVE_BUCKET + 1).fill(0);
  for (const s of base) counts[C.moveBucket(s.moves)]++;
  lg.replaceChildren(h('span', { class: 'lg-title' }, t('legend.title')),
    ...counts.map((n, b) => {
      const on = app.f.moves.has(b);
      return h('button', { type: 'button', class: 'lg-item', 'aria-pressed': on, disabled: !n && !on, title: t('legend.tip', { n: nf(n), m: M.moveLabel(b) }),
        onclick: () => { on ? app.f.moves.delete(b) : app.f.moves.add(b); update({ fit: true }); } },
      h('i', { style: { background: M.MOVE_COLORS[b] } }), h('b', {}, M.moveLabel(b)), h('small', {}, nf(n)));
    }));
}

/* ---- scorciatoie rapide sotto la ricerca ---- */
const FAR_KM = 100;   // scorciatoia «grandi viaggiatrici»: stesso filtro «distanza percorsa» del pannello
function buildQuick() {
  const box = $('#quick'); if (!box) return;
  const iso = (d) => d.toISOString().slice(0, 10);
  const recent = iso(new Date(Date.now() - 30 * 86400000));
  const items = [
    { k: 'near', ico: '📍', on: app.sort === 'near' && !!app.userPos, run: () => (app.sort === 'near' ? (app.sort = 'last_desc', app.userSort = false, update({})) : locate(true)) },
    { k: 'recent', ico: '🆕', on: app.f.lastFrom === recent, run: () => { app.f.lastFrom = app.f.lastFrom === recent ? '' : recent; syncInputs(); update({ fit: true }); } },
    { k: 'intl', ico: '🌍', on: app.f.intl, run: () => { app.f.intl = !app.f.intl; syncInputs(); update({ fit: true }); } },
    { k: 'moved', ico: '🧳', on: app.f.onlyMoved, run: () => { app.f.onlyMoved = !app.f.onlyMoved; syncInputs(); update({ fit: true }); } },
    { k: 'all_stops', ico: '👣', on: app.f.points === 'all', run: () => { app.f.points = app.f.points === 'all' ? 'last' : 'all'; update({ fit: true }); } },
    { k: 'far', ico: '🚀', label: '≥ ' + fmtDist(FAR_KM, 0), on: app.f.kmMin === FAR_KM, run: () => { app.f.kmMin = app.f.kmMin === FAR_KM ? 0 : FAR_KM; update({ fit: true }); } },
  ];
  const cnt = app.tags ? tagCounts() : new Map();
  const EMO = { animali: '🐾', natura: '🌿', cielo: '☀️', cuore: '❤️', personaggi: '🙂', mandala: '🌀', scritta: '✍️', feste: '🎉', colori: '🎨', casa: '🏠', musica: '🎵' };
  const concepts = Object.keys(EMO).filter((c) => cnt.get(c) && c !== 'colori');
  box.replaceChildren(
    ...items.map((it) => h('button', { type: 'button', class: 'qchip', 'aria-pressed': it.on, onclick: it.run }, h('span', { 'aria-hidden': 'true' }, it.ico), it.label || t('quick.' + it.k))),
    ...(concepts.length ? [h('span', { class: 'qsep', 'aria-hidden': 'true' })] : []),
    ...concepts.map((c) => h('button', { type: 'button', class: 'qchip', 'aria-pressed': app.f.tags.has(c),
      onclick: () => { app.f.tags.has(c) ? app.f.tags.delete(c) : app.f.tags.add(c); syncInputs(); update({ fit: true }); } },
    h('span', { 'aria-hidden': 'true' }, EMO[c]), conceptLabel(c))));
}

/** Viaggio animato: le pietre selezionate, altrimenti quelle filtrate. */
async function startJourney(ids = null) {
  const J = await import('./journey.js');
  const list = ids ? ids.map((id) => app.byId.get(id)).filter(Boolean) : app.selected.size ? [...app.selected].map((id) => app.byId.get(id)).filter(Boolean) : app.list;
  if (isMobile()) setSheet('closed');
  J.openJourney(list, { hideLayers: () => M.setStonesHidden(true), showLayers: () => { M.setStonesHidden(false); update({ keepList: true }); } });
}
window.addEventListener('journey', (e) => startJourney(e.detail));

function openList() { if (isMobile()) setSheet('open'); else setPanel('list'); }

function locate(sortNear = false) {
  if (!navigator.geolocation) return toast(t('map.no_geo'));
  toast(t('map.locating'), 1500);
  navigator.geolocation.getCurrentPosition((p) => {
    app.userPos = { lat: p.coords.latitude, lon: p.coords.longitude };
    M.showMe(app.userPos.lat, app.userPos.lon, p.coords.accuracy);
    if (sortNear) { app.sort = 'near'; app.userSort = true; update({}); openList(); }
    else update({ keepList: true });
  }, () => toast(t('map.no_geo')), { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 });
}

/* ---- bottom sheet (telefono) ---- */
function setSheet(state) {
  const sb = $('#sidebar'); sb.dataset.sheet = state;
  $('#sheet-handle').setAttribute('aria-expanded', String(state === 'open'));
}
function initSheet() {
  const handle = $('#sheet-handle'), sb = $('#sidebar');
  const toggle = () => setSheet(sb.dataset.sheet === 'open' ? 'closed' : 'open');
  let y0 = null, moved = false;
  handle.addEventListener('pointerdown', (e) => { y0 = e.clientY; moved = false; handle.setPointerCapture(e.pointerId); });
  handle.addEventListener('pointermove', (e) => { if (y0 !== null && Math.abs(e.clientY - y0) > 8) moved = true; });
  handle.addEventListener('pointerup', (e) => {
    if (y0 === null) return;
    const dy = e.clientY - y0; y0 = null;
    if (!moved) toggle(); else setSheet(dy < 0 ? 'open' : 'closed');
  });
  handle.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } });
  document.addEventListener('sheet', (e) => setSheet(e.detail));
}

/* ---- pannelli a comparsa (desktop) ---- */
function setPanel(name) {
  const sb = $('#sidebar'); sb.dataset.panel = name || '';
  for (const b of document.querySelectorAll('.rail-btn')) b.setAttribute('aria-pressed', String(b.dataset.panel === name));
}
function initPanels() {
  for (const b of document.querySelectorAll('.rail-btn')) b.addEventListener('click', () => setPanel($('#sidebar').dataset.panel === b.dataset.panel ? '' : b.dataset.panel));
  $('#panel-close').addEventListener('click', () => setPanel(''));
  document.addEventListener('panel', (e) => setPanel(e.detail));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('#sidebar').dataset.panel && !document.querySelector('#guide-root > *')) setPanel(''); });
}

function initMenu() {
  const btn = $('#btn-menu'), menu = $('#menu');
  const close = () => { menu.hidden = true; btn.setAttribute('aria-expanded', 'false'); };
  btn.addEventListener('click', (e) => { e.stopPropagation(); menu.hidden = !menu.hidden; btn.setAttribute('aria-expanded', String(!menu.hidden)); });
  document.addEventListener('click', (e) => { if (!menu.contains(e.target)) close(); });
  $('#btn-theme').addEventListener('click', () => { setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'); close(); });
  $('#btn-guide').addEventListener('click', () => { close(); go('map'); setTimeout(startGuide, 120); });
  $('#btn-units').addEventListener('click', () => { toggleUnits(); close(); });
  $('#btn-terms').addEventListener('click', () => { close(); go('terms'); });
  $('#lang').addEventListener('change', (e) => setLang(e.target.value));
  $('#btn-locate').addEventListener('click', () => locate(false));
  $('#btn-fit').addEventListener('click', () => M.fitList(app.list, app.f.points));
  $('#btn-journey').addEventListener('click', () => startJourney());
}

function setTheme(th) {
  document.documentElement.dataset.theme = th; localStorage.setItem('theme', th); M.setDark(th === 'dark');
}

function route() {
  const al = /^#adminlink=([0-9a-f]{64})$/.exec(location.hash);   // link monouso del bot admin (/collegagoogle)
  if (al) { sessionStorage.setItem('adminlink', al[1]); history.replaceState(null, '', '#/account'); }
  const hsh = location.hash;
  const m = hsh.match(/^#\/s\/([A-Za-z0-9]+)$/);
  if (m && app.byId.has(m[1].toUpperCase()) && N.allowed('map')) { setView('map'); openStone(m[1].toUpperCase()); return; }
  const v = (hsh.match(/^#\/([a-z]+)$/) || [])[1];
  if (!v && hsh.startsWith('#/s/')) return;            // scheda di una pietra appena chiusa
  setView(N.VIEWS.includes(v) ? v : N.startView());
}

async function init() {
  const saved = localStorage.getItem('theme');
  document.documentElement.dataset.theme = saved ?? (matchMedia('(prefers-color-scheme:dark)').matches ? 'dark' : 'light');
  // La mappa compare subito, con "caricamento in corso" sopra, mentre arrivano i dati.
  M.createMap({
    onOpen: (id) => openStone(id), onToggle: toggleSel, isSelected: (id) => app.selected.has(id), maxTrails: CONFIG.MAX_TRAILS,
    onStopClick: (i) => import('./history.js').then((m) => m.stepTo(i)), onMapClick: () => { if (isMobile()) setSheet('closed'); },
  });
  M.setDark(document.documentElement.dataset.theme === 'dark');
  const dataP = loadJson(CONFIG.DATA_URL);
  const cfgP = N.refreshCfg();
  { const v0 = (location.hash.match(/^#\/([a-z]+)$/) || [])[1];         // niente lampo della mappa se si parte da un'altra schermata
    const first = location.hash.startsWith('#/s/') ? 'map' : N.VIEWS.includes(v0) && N.allowed(v0) ? v0 : N.startView();
    $('#app').dataset.view = first; document.body.dataset.view = first; }
  const extraP = Promise.all([loadJson(CONFIG.TAGS_URL, true), loadJson(CONFIG.VOCAB_URL, true), loadJson(CONFIG.THUMBS_URL, true)]);
  await initI18n(); fillLangSelect();
  let data;
  try { data = await dataP; }
  catch { $('#ml-sub').textContent = t('error.load'); $('#map-loading').classList.add('err'); return; }
  app.stones = data.stones; app.meta = data.meta; app.places = data.places ?? []; app.placeIndex = C.buildPlaceIndex(app.places);
  app.placeNames = data.placeNames ?? [];
  setPlaceNamer((st) => C.placeName(app.places, st, app.placeNames, getLang())); app.byId = new Map(data.stones.map((s) => [s.id, s]));
  const [tags, vocab, thumbs] = await extraP;
  M.setThumbs(thumbs?.t);
  C.markGone(app.stones, thumbs?.x);
  C.setMinis(app.stones, thumbs?.m);
  await cfgP;                                        // le correzioni degli admin arrivano con le impostazioni
  app.tags = C.applyTagFix(tags, N.getTagFix(), vocab); app.vocabRaw = vocab; app.vocab = C.buildVocabIndex(vocab);
  for (const [c, v] of Object.entries(vocab?.concepts ?? {})) if (v.children) app.children.set(c, new Set(v.children));

  initPanel(app, { update, open: openStone, focus: focusStone, search: (q) => { app.q = q; $('#q').value = q; update({ fit: true }); },
    found: CONFIG.WORKER_URL ? async (id) => (await import('./submit.js')).openSubmit(app, { id }) : null });
  initSheet(); initPanels(); initMenu(); initLightbox();
  N.initNav({ go });
  if (isSignedIn() && !getMe()) loadMe().then((m) => { if (m) { N.render(); if (m.admin) markAdmin(); } }).catch(() => {});   // nome utente nel pulsante Account
  else if (getMe()?.admin) markAdmin();
  trackVisit();
  setFollowHooks({ acctOn: () => N.acctOn(), go: (v, o) => { app.accountNotice = o?.notice || ''; go(v); } });
  $('#q').addEventListener('input', debounce((e) => { app.q = e.target.value; if (!app.q.trim()) app.userSort = false; update({ fit: true }); }, 200));
  onLangChange(() => { fillLangSelect(); rebuildLabels(); update({ keepList: true }); N.render(); if (app.view === 'home') drawHome(); else if (app.view === 'terms') renderTerms($('#terms')); else if (app.view === 'account') drawAccount(); else if (app.view === 'records') drawRecords(); else if (app.view === 'create') drawCreate(); else if (app.view === 'events') drawEvents(); else if (app.view === 'polls') drawPolls(); });
  onAuth(() => {
    N.render();
    if (app.view === 'account' && isSignedIn() && app.afterLogin && N.allowed(app.afterLogin)) { const v = app.afterLogin; app.afterLogin = null; go(v); }
    else if (app.view === 'account') drawAccount();
    else if (!N.allowed(app.view)) go(N.startView());
    else if (app.view === 'create') drawCreate();
    else if (app.view === 'events') drawEvents();
    else if (app.view === 'polls') drawPolls();
  });
  window.addEventListener('hashchange', route);
  await cfgP;
  $('#map-loading').classList.add('done'); setTimeout(() => { $('#map-loading').hidden = true; }, 450);
  route();

  const photoSearch = async () => (await import('./photosearch.js')).openPhotoSearch(app, {
    onOpen: (id) => openOnMap(id),
    onAdd: async (file) => { if (CONFIG.WORKER_URL) (await import('./submit.js')).openSubmit(app, { file }); },
  });
  for (const id of ['#btn-photo-search', '#btn-photo-search-2']) $(id).addEventListener('click', photoSearch);
  if (CONFIG.WORKER_URL) {
    $('#btn-add').hidden = false;
    $('#btn-add').addEventListener('click', async () => (await import('./submit.js')).openSubmit(app));
  }
  window.__app = app;           // utile per debug e test
  window.__ready = true;
}
init();
