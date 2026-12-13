import { CONFIG } from './config.js';
import { $, $$, h, toast, debounce, isMobile } from './util.js';
import { initI18n, setLang, onLangChange, t, nf, fillLangSelect, applyDom, toggleUnits, getLang, countryName } from './i18n.js';
import * as C from './core.js';
import * as M from './map.js';
import { initPanel, rebuildLabels, renderResults, renderSummary, renderSelBar, syncInputs, refreshSortOptions, buildCountries } from './panel.js';
import { openHistory, closeHistory, isOpen, initLightbox } from './history.js';
import { renderStats } from './stats.js';
import { startGuide, shouldAutoStart } from './guide.js';

const app = {
  stones: [], byId: new Map(), meta: {}, tags: null, vocabRaw: null, vocab: null, children: new Map(),
  q: '', sort: 'last_desc', userSort: false, pointMode: 'last', trails: 'selected',
  f: C.emptyFilters(), selected: new Set(), list: [], scores: new Map(), shown: CONFIG.PAGE_SIZE, view: 'map',
};

async function loadJson(url, optional = false) {
  try { const r = await fetch(url, { cache: 'no-cache' }); if (!r.ok) throw new Error(r.status); return await r.json(); }
  catch (e) { if (optional) return null; throw e; }
}

function ctx() {
  return { tags: app.tags, vocab: app.vocab, children: app.children, countryNames: (s) => s.cc.map((c) => C.norm(countryName(c))).concat(s.cc.map((c) => c.toLowerCase())) };
}

function update({ fit = false, keepList = false } = {}) {
  if (!keepList) {
    const r = C.filterStones(app.stones, app.f, app.q, ctx());
    const sort = app.q.trim() && !app.userSort ? 'relevance' : (app.sort === 'relevance' && !app.q.trim() ? 'last_desc' : app.sort);
    app.list = C.sortStones(r.list, sort, r.scores); app.scores = r.scores; app.shown = CONFIG.PAGE_SIZE;
    if (sort !== app.sort && !app.userSort) { app.sort = sort; }
    refreshSortOptions(); $('#sort').value = app.sort;
  }
  renderSummary(); renderResults(); renderSelBar();
  if (!isOpen()) M.renderStones(app.list, { pointMode: app.pointMode, selected: app.selected, trails: app.trails, fit });
  if (app.view === 'stats') drawStats();
  const sel = $('#legend'); void sel;
}

function drawStats() {
  const st = C.computeStats(app.list);
  renderStats($('#stats'), st, {
    total: app.stones.length, filtered: app.list.length !== app.stones.length,
    openStone: (id) => { setView('map'); openStone(id); },
  });
}

function setView(v) {
  app.view = v; $('#app').dataset.view = v;
  $$('.tabs [role=tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.view === v)));
  $('#stats').hidden = v !== 'stats';
  if (v === 'stats') { closeHistory(); drawStats(); history.replaceState(null, '', '#/stats'); }
  else { if (location.hash === '#/stats') history.replaceState(null, '', location.pathname + location.search); setTimeout(M.invalidate, 60); update({}); }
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
  M.focusStone(s, app.pointMode);
}

function toggleSel(id) { app.selected.has(id) ? app.selected.delete(id) : app.selected.add(id); M.getMap().closePopup(); update({ keepList: true }); }

function buildLegend() {
  const lg = $('#legend'); lg.replaceChildren();
  for (const [k, label] of M.legendItems()) lg.append(h('div', {}, h('i', { style: { background: M.MOVE_COLORS[k] } }), label));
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
  $('#btn-guide').addEventListener('click', () => { close(); setView('map'); startGuide(); });
  $('#btn-units').addEventListener('click', () => { toggleUnits(); close(); });
  $('#lang').addEventListener('change', (e) => setLang(e.target.value));
}

function setTheme(th) {
  document.documentElement.dataset.theme = th; localStorage.setItem('theme', th); M.setDark(th === 'dark');
}

function route() {
  const m = location.hash.match(/^#\/s\/([A-Za-z0-9]+)$/);
  if (m && app.byId.has(m[1].toUpperCase())) { setView('map'); openStone(m[1].toUpperCase()); }
  else if (location.hash === '#/stats') setView('stats');
}

async function init() {
  const saved = localStorage.getItem('theme');
  setTheme(saved ?? (matchMedia('(prefers-color-scheme:dark)').matches ? 'dark' : 'light'));
  await initI18n(); fillLangSelect();
  let data;
  try { data = await loadJson(CONFIG.DATA_URL); }
  catch { $('#summary').textContent = t('error.load'); return; }
  app.stones = data.stones; app.meta = data.meta; app.byId = new Map(data.stones.map((s) => [s.id, s]));
  const [tags, vocab] = await Promise.all([loadJson(CONFIG.TAGS_URL, true), loadJson(CONFIG.VOCAB_URL, true)]);
  app.tags = tags; app.vocabRaw = vocab; app.vocab = C.buildVocabIndex(vocab);
  for (const [c, v] of Object.entries(vocab?.concepts ?? {})) if (v.children) app.children.set(c, new Set(v.children));

  M.createMap({
    onOpen: (id) => openStone(id), onToggle: toggleSel, isSelected: (id) => app.selected.has(id), maxTrails: CONFIG.MAX_TRAILS,
    onStopClick: (i) => import('./history.js').then((m) => m.stepTo(i)), onMapClick: () => { if (isMobile()) setSheet('closed'); },
  });
  M.setDark(document.documentElement.dataset.theme === 'dark');
  buildLegend();
  initPanel(app, { update, open: openStone, focus: focusStone });
  initSheet(); initPanels(); initMenu(); initLightbox();
  $('#q').addEventListener('input', debounce((e) => { app.q = e.target.value; if (!app.q.trim()) app.userSort = false; update({ fit: true }); }, 200));
  $$('.tabs [role=tab]').forEach((b) => b.addEventListener('click', () => setView(b.dataset.view)));
  onLangChange(() => { fillLangSelect(); buildLegend(); rebuildLabels(); update({ keepList: true }); if (app.view === 'stats') drawStats(); });
  window.addEventListener('hashchange', route);
  update({ fit: true });
  route();

  if (CONFIG.WORKER_URL) {
    $('#btn-add').hidden = false;
    $('#btn-add').addEventListener('click', async () => (await import('./submit.js')).openSubmit(app));
  }
  if (shouldAutoStart() && !location.hash) setTimeout(startGuide, 900);
  window.__app = app;           // utile per debug e test
  window.__ready = true;
}
init();
