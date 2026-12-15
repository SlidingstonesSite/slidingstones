import { $, $$, h, safeUrl, debounce, isMobile } from './util.js';
import { t, nf, fmtDate, fmtDist, countryName, getLang } from './i18n.js';
import { isHidden } from './hidden.js';
import { SORTS, flag, activeFilterCount, emptyFilters, photoIndex, smallImg } from './core.js';
import { CONFIG } from './config.js';
import { getCfg } from './nav.js';
import { photosOn, setShowPhotos } from './map.js';

let app, hooks;

export function initPanel(appState, hs) {
  app = appState; hooks = hs;
  const f = () => app.f;
  const on = (sel, ev, fn) => $(sel).addEventListener(ev, fn);
  const bindDate = (sel, key) => on(sel, 'change', (e) => { f()[key] = e.target.value; hooks.update({ fit: true }); });
  bindDate('#f-cfrom', 'createdFrom'); bindDate('#f-cto', 'createdTo'); bindDate('#f-lfrom', 'lastFrom'); bindDate('#f-lto', 'lastTo');
  on('#f-smin', 'input', debounce((e) => { f().stopsMin = e.target.value; hooks.update({ fit: true }); }, 250));
  on('#f-smax', 'input', debounce((e) => { f().stopsMax = e.target.value; hooks.update({ fit: true }); }, 250));
  on('#f-moved', 'change', (e) => { f().onlyMoved = e.target.checked; hooks.update({ fit: true }); });
  on('#f-intl', 'change', (e) => { f().intl = e.target.checked; hooks.update({ fit: true }); });
  $$('input[name=cmode]').forEach((r) => r.addEventListener('change', (e) => { f().countryMode = e.target.value; buildCountries(); hooks.update({ fit: true }); }));
  on('#f-csearch', 'input', debounce(buildCountries, 120));
  on('#sort', 'change', (e) => { app.sort = e.target.value; app.userSort = true; hooks.update({}); });
  on('#trails', 'change', (e) => { app.trails = e.target.value; hooks.update({}); });
  { const sel = document.querySelector('#map-photos'); if (sel) { sel.value = photosOn() ? 'yes' : 'no'; sel.addEventListener('change', () => setShowPhotos(sel.value === 'yes')); } }
  const reset = () => { app.f = emptyFilters(); app.q = ''; $('#q').value = ''; syncInputs(); hooks.update({ fit: true }); };
  on('#btn-reset', 'click', reset); on('#btn-reset2', 'click', reset);
  // «Vedi le N pietre»: dai filtri all'elenco (sul telefono filtri ed elenco stanno nello stesso foglio)
  on('#btn-show', 'click', () => { if (isMobile()) $('.pg-list .list-head')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); else document.dispatchEvent(new CustomEvent('panel', { detail: 'list' })); });
  on('#btn-sel-all', 'click', () => { app.list.slice(0, CONFIG.MAX_TRAILS).forEach((s) => app.selected.add(s.id)); hooks.update({}); });
  on('#btn-sel-none', 'click', () => { app.selected.clear(); hooks.update({}); });
  // dopo le prime pietre, un solo pulsante le mostra tutte (sono solo quelle pubblicate: mai le nascoste)
  on('#btn-more', 'click', () => { app.shown = Infinity; renderResults(); });
  buildSort(); buildGroups(); buildTags(); buildPresets(); buildCountries();
}

export function rebuildLabels() { buildSort(); buildCountries(); buildPresets(); buildTags(); renderSummary(); renderResults(); }

function buildSort() {
  const sel = $('#sort'); const cur = app.sort; sel.replaceChildren();
  for (const k of SORTS) {
    if (k === 'relevance' && !app.q.trim()) continue;
    if (k === 'near' && !app.userPos) continue;
    sel.append(h('option', { value: k }, t('sort.' + k)));
  }
  sel.value = SORTS.includes(cur) && (cur !== 'relevance' || app.q.trim()) && (cur !== 'near' || app.userPos) ? cur : 'last_desc';
}
export const refreshSortOptions = buildSort;

function buildGroups() {
  const box = $('#f-groups'); box.replaceChildren();
  for (const [g, n] of Object.entries(app.meta.groups)) {
    const gi = getCfg().groups.find((x) => x.p === String(g).toUpperCase());
    const b = h('button', { class: 'chip', type: 'button', 'aria-pressed': app.f.groups.has(g), title: gi ? `${gi.name} (${g})` : null },
      gi ? h('span', { class: 'g-dot', style: { background: gi.color }, 'aria-hidden': 'true' }) : null, gi ? `${gi.name} · ${n}` : `${g} · ${n}`);
    b.addEventListener('click', () => {
      app.f.groups.has(g) ? app.f.groups.delete(g) : app.f.groups.add(g);
      b.setAttribute('aria-pressed', app.f.groups.has(g)); hooks.update({ fit: true });
    });
    box.append(b);
  }
}

function conceptLabel(c) {
  const w = app.vocabRaw?.concepts?.[c];
  return (w?.[getLang()]?.[0] ?? w?.en?.[0] ?? c);
}
export function tagCounts() {
  const cnt = new Map();
  for (const tg of Object.values(app.tags ?? {})) for (const c of Object.keys(tg)) cnt.set(c, (cnt.get(c) ?? 0) + 1);
  for (const [cat, kids] of app.children) {
    let n = 0; for (const tg of Object.values(app.tags ?? {})) if ([...kids].some((k) => tg[k] > 0)) n++;
    if (n) cnt.set(cat, n);
  }
  return cnt;
}
function buildTags() {
  const box = $('#f-tags'); box.replaceChildren();
  const cnt = tagCounts();
  const cats = [...app.children.keys()].filter((c) => cnt.get(c));
  const singles = [...cnt.keys()].filter((c) => !app.children.has(c)).sort((a, b) => cnt.get(b) - cnt.get(a));
  $('#sec-tags').hidden = !cnt.size;
  for (const c of [...cats, ...singles]) {
    const b = h('button', { class: 'chip' + (app.children.has(c) ? ' cat' : ''), type: 'button', 'aria-pressed': app.f.tags.has(c) }, `${conceptLabel(c)} · ${nf(cnt.get(c))}`);
    b.addEventListener('click', () => { app.f.tags.has(c) ? app.f.tags.delete(c) : app.f.tags.add(c); b.setAttribute('aria-pressed', app.f.tags.has(c)); hooks.update({ fit: true }); });
    box.append(b);
  }
}
export { conceptLabel };

function buildPresets() {
  const box = $('#date-presets'); box.replaceChildren();
  const iso = (d) => d.toISOString().slice(0, 10);
  const now = new Date(), back = (days) => iso(new Date(now.getTime() - days * 86400000));
  const presets = [['preset.30d', { lastFrom: back(30) }], ['preset.90d', { lastFrom: back(90) }], ['preset.year', { lastFrom: now.getFullYear() + '-01-01' }], ['preset.all', { lastFrom: '', lastTo: '', createdFrom: '', createdTo: '' }]];
  for (const [k, v] of presets) {
    const b = h('button', { class: 'chip', type: 'button', onclick: () => { Object.assign(app.f, { createdFrom: '', createdTo: '', lastFrom: '', lastTo: '' }, v); syncInputs(); hooks.update({ fit: true }); } }, t(k));
    b._match = () => k === 'preset.all' ? !app.f.lastFrom && !app.f.lastTo && !app.f.createdFrom && !app.f.createdTo : !app.f.lastTo && !app.f.createdFrom && !app.f.createdTo && app.f.lastFrom === v.lastFrom;
    box.append(b);
  }
  const pts = $('#points-presets'); pts.replaceChildren();
  for (const v of POINT_MODES) {
    const b = h('button', { class: 'chip', type: 'button', title: t('view.' + v + '_help'), onclick: () => { app.f.points = v; hooks.update({ fit: true }); } }, t('view.' + v));
    b._match = () => (app.f.points || 'last') === v;
    pts.append(b);
  }
  const km = $('#km-presets'); km.replaceChildren();
  for (const v of KM_STEPS) {
    const b = h('button', { class: 'chip', type: 'button', onclick: () => { app.f.kmMin = v; hooks.update({ fit: true }); } }, v ? '≥ ' + fmtDist(v, 0) : t('filters.km_any'));
    b._match = () => (app.f.kmMin || 0) === v;
    km.append(b);
  }
  refreshPresets();
}

export const KM_STEPS = [0, 10, 100, 500, 1000];
export const POINT_MODES = ['last', 'first', 'all'];   // ultima posizione · prima · tutti gli spostamenti
/** Evidenzia le scelte rapide attive: le scorciatoie sopra la mappa usano gli stessi filtri. */
export function refreshPresets() {
  for (const b of document.querySelectorAll('#date-presets .chip, #km-presets .chip, #points-presets .chip')) b.setAttribute('aria-pressed', String(!!b._match?.()));
}

export function buildCountries() {
  const mode = app.f.countryMode, q = $('#f-csearch').value.trim().toLowerCase();
  const counts = new Map();
  for (const s of app.stones) for (const cc of (mode === 'current' ? [s.stops.at(-1).cc] : s.cc)) if (cc) counts.set(cc, (counts.get(cc) ?? 0) + 1);
  const rows = [...counts.entries()].map(([cc, n]) => ({ cc, n, name: countryName(cc) }))
    .filter((r) => !q || r.name.toLowerCase().includes(q) || r.cc.toLowerCase() === q)
    .sort((a, b) => b.n - a.n || a.name.localeCompare(b.name, getLang()));
  const box = $('#f-countries'); box.replaceChildren();
  for (const r of rows) {
    const cb = h('input', { type: 'checkbox', checked: app.f.countries.has(r.cc) });
    cb.addEventListener('change', () => { cb.checked ? app.f.countries.add(r.cc) : app.f.countries.delete(r.cc); hooks.update({ fit: true }); });
    box.append(h('label', {}, cb, h('span', {}, `${flag(r.cc)} ${r.name}`), h('span', { class: 'n' }, nf(r.n))));
  }
}

export function syncInputs() {
  const f = app.f;
  $('#f-cfrom').value = f.createdFrom; $('#f-cto').value = f.createdTo; $('#f-lfrom').value = f.lastFrom; $('#f-lto').value = f.lastTo;
  $('#f-smin').value = f.stopsMin; $('#f-smax').value = f.stopsMax; $('#f-moved').checked = f.onlyMoved; $('#f-intl').checked = f.intl;
  $$('input[name=cmode]').forEach((r) => { r.checked = r.value === f.countryMode; });
  buildGroups(); buildTags(); buildCountries();
}

export function renderSummary() {
  const n = app.list.length, total = app.stones.length;
  const act = activeFilterCount(app.f) + (app.q.trim() ? 1 : 0);
  const dot = $('#rail-dot'); if (dot) { dot.hidden = !act; dot.textContent = act || ''; }
  refreshPresets();
  const el = $('#summary'); el.replaceChildren(
    h('span', {}, t('summary.count', { n: nf(n), total: nf(total) })),
    h('small', {}, act ? t('summary.filters', { n: act }) : t('summary.nofilter')),
    ...(app.f.ids?.size && app.f.evName ? [h('small', {}, '📅 ', app.f.evName)] : []),
    ...(app.f.points === 'all' ? [h('small', {}, t('summary.positions', { n: nf(app.list.reduce((a, s) => a + s.stops.length, 0)) }))] : []));
  $('#btn-reset').hidden = !act;
  $('#btn-reset2').hidden = !act;
  $('#btn-show').textContent = t('filters.show', { n: nf(n) });
  // quanti filtri sono attivi in ogni sezione (si vede anche a sezione chiusa)
  const f = app.f;
  const per = {
    dates: [f.createdFrom, f.createdTo, f.lastFrom, f.lastTo].filter(Boolean).length,
    stops: [f.stopsMin, f.stopsMax, f.onlyMoved, f.intl, f.kmMin].filter(Boolean).length,
    country: f.countries.size, group: f.groups.size, tags: f.tags.size,
  };
  for (const d of document.querySelectorAll('#filters details[data-sec]')) {
    const n = per[d.dataset.sec] || 0, b = d.querySelector('.sec-on');
    b.hidden = !n; b.textContent = n ? String(n) : '';
    d.classList.toggle('on', !!n);
  }
}

/** Sotto la barra di ricerca: parole non riconosciute e, se non trova nulla, cosa si può cercare. */
function renderQHint() {
  const box = $('#q-hint'); if (!box) return;
  const qi = app.qInfo, parts = [];
  if (qi?.unknown.length) parts.push(h('div', {}, t(qi.unknown.length === qi.terms.length ? 'search.unknown_all' : qi.unknown.length === 1 ? 'search.unknown_1' : 'search.unknown', { w: qi.unknown.map((w) => `«${w}»`).join(', ') })));
  if (app.q.trim() && !app.list.length) {
    parts.push(h('div', {}, t('search.none')));
    const cnt = tagCounts(), col = app.children.get('colori') ?? new Set();
    const top = [...cnt.keys()].filter((c) => c !== 'colori' && !col.has(c)).sort((a, b) => cnt.get(b) - cnt.get(a)).slice(0, 8);
    if (top.length) parts.push(h('div', { class: 'q-try' }, h('span', {}, t('search.try')), ...top.map((c) => h('button', { type: 'button', class: 'chip', onclick: () => hooks.search(conceptLabel(c)) }, conceptLabel(c)))));
  }
  box.replaceChildren(...parts); box.hidden = !parts.length;
  // codice di una pietra rilasciata ma non ancora sulla mappa (se gli admin lo permettono)
  const code = app.q.trim().toUpperCase();
  if (!app.list.length && hooks.found && new RegExp(CONFIG.ID_PATTERN).test(code) && !app.byId.has(code)) {
    isHidden(code).then((yes) => {
      if (!yes || app.q.trim().toUpperCase() !== code) return;
      box.prepend(h('div', { class: 'q-hidden' }, h('div', {}, '🙈 ', t('search.hidden', { id: code })),
        h('button', { type: 'button', class: 'btn primary', onclick: () => hooks.found(code) }, '📸 ', t('search.hidden_btn'))));
      box.hidden = false;
    });
  }
}

export function renderResults() {
  const ol = $('#results'); ol.replaceChildren();
  const slice = app.list.slice(0, app.shown);
  renderQHint();
  if (!slice.length) ol.append(h('li', { class: 'hint' }, t(app.q.trim() ? 'search.none' : 'list.empty')));
  for (const s of slice) {
    const last = s.stops.at(-1), img = smallImg(s.stops[photoIndex(s)]);
    const cb = h('input', { type: 'checkbox', checked: app.selected.has(s.id), 'aria-label': t('stone.select') + ' ' + s.id });
    cb.addEventListener('change', () => { cb.checked ? app.selected.add(s.id) : app.selected.delete(s.id); hooks.update({ keepList: true }); });
    const sc = app.scores.get(s.id);
    ol.append(h('li', { class: 'card', dataset: { id: s.id } },
      cb,
      h('img', { class: 'thumb', src: img || undefined, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer', onerror: (e) => { e.target.removeAttribute('src'); } }),
      h('button', { class: 'main', type: 'button', onclick: () => hooks.focus(s.id) },
        h('span', { class: 'id' }, `${flag(last.cc)} ${s.id}`,
          s.moves ? h('span', { class: 'badge' }, t('stone.moves_n', { n: s.moves })) : null,
          s.stops.some((p) => p.a === 2) ? h('span', { class: 'badge warn' }, '⚠') : null,
          app.q.trim() && sc ? h('span', { class: 'badge' }, `${Math.round(Math.min(100, sc))}%`) : null),
        h('span', { class: 'meta' }, `${t('stone.stops_n', { n: s.n })} · ${fmtDist(s.km)} · ${fmtDate(last.d, last.a)}`)),
      h('button', { class: 'go', type: 'button', onclick: () => hooks.open(s.id) }, t('stone.history'))));
  }
  $('#btn-more').hidden = app.list.length <= app.shown;
  if (!$('#btn-more').hidden) $('#btn-more').textContent = t('list.more', { n: app.list.length - app.shown });
}

export function renderSelBar() {
  const bar = $('#sel-bar'); const n = app.selected.size; bar.hidden = !n;
  if (!n) return;
  bar.replaceChildren(h('span', {}, t('sel.count', { n })),
    h('button', { class: 'btn', onclick: () => { app.selected.clear(); hooks.update({}); } }, t('sel.clear')));
}
