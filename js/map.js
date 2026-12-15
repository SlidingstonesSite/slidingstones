import { h, safeUrl, colorFor } from './util.js';
import { t, fmtDist, fmtDate, countryName, nf } from './i18n.js';
import { flag, moveBucket, MAX_MOVE_BUCKET, photoIndex } from './core.js';

const L = window.L;
let map, cluster, trailLayer, routeLayer, tiles, meLayer;
let handlers = {};
const markerById = new Map();

/** Un colore per ogni numero di spostamenti (0..5, 6 = 6 o più): scala dal grigio (ferma) al viola (grande viaggiatrice). */
export const MOVE_COLORS = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2'];   // palette categorica validata (CVD), ordine fisso
export const moveColor = (m) => MOVE_COLORS[moveBucket(m)];
export const moveLabel = (b) => (b >= MAX_MOVE_BUCKET ? `${b}+` : String(b));

const PHOTO_MAX = 80;          // con «Foto sulla mappa»: foto delle pietre singole in vista (oltre N, per leggerezza, anelli)
let showPhotos = localStorage.getItem('map.photos') !== 'no';
export const photosOn = () => showPhotos;
/** Filtro «Foto sulla mappa»: sì = foto delle pietre singole, no = anello con «1». I gruppi mostrano sempre quante sono. */
export function setShowPhotos(on) { showPhotos = !!on; localStorage.setItem('map.photos', on ? 'yes' : 'no'); refreshPhotoMode(); }
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Ciambella SVG: un arco per ogni numero di spostamenti, proporzionale a quante pietre lo hanno. */
export function donutSvg(counts, size, label) {
  const total = counts.reduce((a, b) => a + b, 0) || 1;
  const r = size / 2 - 3, c = size / 2, sw = Math.max(4, Math.round(size * 0.14)), rr = r - sw / 2;
  const circ = 2 * Math.PI * rr;
  let off = 0, arcs = '';
  counts.forEach((n, b) => {
    if (!n) return;
    const len = (n / total) * circ;
    const gap = counts.filter(Boolean).length > 1 ? Math.min(1.5, len * 0.25) : 0;
    arcs += `<circle r="${rr}" cx="${c}" cy="${c}" fill="none" stroke="${MOVE_COLORS[b]}" stroke-width="${sw}" stroke-dasharray="${Math.max(0, len - gap)} ${circ}" stroke-dashoffset="${-off}" transform="rotate(-90 ${c} ${c})"/>`;
    off += len;
  });
  return `<svg class="donut" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" aria-hidden="true"><circle r="${r}" cx="${c}" cy="${c}" class="donut-bg"/>${arcs}<text x="${c}" y="${c}" dy=".35em" text-anchor="middle" class="donut-n" font-size="${Math.round(size * (label.length > 3 ? 0.21 : label.length > 2 ? 0.25 : 0.32))}">${esc(label)}</text></svg>`;
}

/* Con «tutti gli spostamenti» ogni tappa è un segnaposto (stop = indice della tappa): il colore resta quello
   degli spostamenti della pietra, il numero diventa quello della tappa e le tappe passate sono più piccole. */
/* Pietra singola: come i gruppi (anello colorato in base agli spostamenti) con dentro «1». Niente numero di spostamenti. */
function dotIcon(s, sel, stop = null) {
  const old = stop !== null && stop < s.stops.length - 1, sz = old ? 26 : 32;
  const counts = new Array(MAX_MOVE_BUCKET + 1).fill(0); counts[moveBucket(s.moves)] = 1;
  return L.divIcon({
    className: '', iconSize: [sz, sz], iconAnchor: [sz / 2, sz / 2],
    html: `<span class="stone-ring${sel ? ' sel' : ''}${old ? ' old' : ''}"${sel ? ` style="--s:${colorFor(s.id)}"` : ''}>${donutSvg(counts, sz, '1')}</span>`,
  });
}
function photoIcon(s, sel, stop = null) {
  const idx = photoIndex(s, stop ?? s.stops.length - 1);
  const { src, style } = iconImg(s, idx);
  if (!src) return dotIcon(s, sel, stop);
  return L.divIcon({
    className: '', iconSize: [54, 54], iconAnchor: [27, 27],
    html: `<span class="stone-photo${sel ? ' sel' : ''}" style="--c:${moveColor(s.moves)}${sel ? ';--s:' + colorFor(s.id) : ''}"><i class="ph"><img src="${esc(src)}" alt="" decoding="async" referrerpolicy="no-referrer"${style}></i></span>`,
  });
}
const pointOf = (s, mode) => (mode === 'first' ? s.stops[0] : s.stops.at(-1));
let allMarkers = [];
let thumbs = {};
/** Dove sta la pietra in ogni foto: {ID: [[x, y, lato_x, lato_y] | 0, ...]} (dall'analisi delle foto). */
export function setThumbs(t) { thumbs = t && typeof t === 'object' ? t : {}; }
/** Stile dell'immagine per riempire il cerchio con il quadrato centrato sulla pietra. */
export const focusStyleFor = (id, idx) => focusStyle({ id }, idx);
/** Immagine per un'icona rotonda: la miniatura già ritagliata (nessuno stile) o la foto con il ritaglio calcolato. */
export function iconImg(s, idx) {
  const p = s.stops[idx];
  if (p?.mini) return { src: p.mini, style: '' };
  const img = safeUrl(p?.img);
  return { src: img, style: img ? focusStyle(s, idx) : '' };
}
function focusStyle(s, idx) {
  const f = thumbs[s.id]?.[idx];
  if (!Array.isArray(f) || f.length !== 4 || !(f[2] > 0 && f[3] > 0)) return '';
  const p = (v) => (Math.round(v * 1000) / 10) + '%';
  return ` style="width:${p(1 / f[2])};height:${p(1 / f[3])};left:${p(-f[0] / f[2])};top:${p(-f[1] / f[3])}"`;
}

export function createMap(hs) {
  handlers = hs;
  map = L.map('map', { zoomControl: false, worldCopyJump: true, minZoom: 2, preferCanvas: true }).setView([45.2, 11], 6);
  L.control.zoom({ position: 'bottomright' }).addTo(map);
  map.attributionControl.setPrefix('<b>SlidingStones</b> · <a href="https://leafletjs.com" target="_blank" rel="noopener noreferrer">Leaflet</a>');
  tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>',
  }).addTo(map);
  cluster = L.markerClusterGroup({
    chunkedLoading: true, showCoverageOnHover: false, spiderfyOnMaxZoom: true, zoomToBoundsOnClick: true,
    maxClusterRadius: (z) => (z < 7 ? 64 : z < 11 ? 48 : 34), spiderLegPolylineOptions: { weight: 1.5, color: '#475569', opacity: 0.6 },
    iconCreateFunction: (c) => {
      const kids = c.getAllChildMarkers(), counts = new Array(MAX_MOVE_BUCKET + 1).fill(0);
      for (const m of kids) counts[moveBucket(m.options.moves)]++;
      const n = kids.length, size = n < 10 ? 42 : n < 50 ? 50 : n < 200 ? 58 : 66;
      return L.divIcon({ html: donutSvg(counts, size, nf(n)), className: 'mc-wrap', iconSize: [size, size] });
    },
  }).addTo(map);
  trailLayer = L.layerGroup().addTo(map);
  routeLayer = L.layerGroup();
  meLayer = L.layerGroup().addTo(map);
  map.on('click', () => handlers.onMapClick?.());
  let tm; const sched = () => { clearTimeout(tm); tm = setTimeout(refreshPhotoMode, 120); };
  map.on('moveend zoomend', sched); cluster.on('animationend spiderfied unspiderfied', sched);
  return map;
}

export const getMap = () => map;
/** Nasconde/mostra i marcatori normali (per il viaggio animato). */
export function setStonesHidden(on) {
  for (const l of [cluster, trailLayer]) { if (!l) continue; if (on) map.removeLayer(l); else if (!map.hasLayer(l)) map.addLayer(l); }
  if (on && map.hasLayer(routeLayer)) map.removeLayer(routeLayer);
}

// Foto non raggiungibile: niente handler inline (la CSP li blocca), uso un listener in cattura.
document.addEventListener('error', (e) => {
  const el = e.target;
  if (el?.tagName === 'IMG' && el.closest?.('.stone-photo, .pop-img, .jr-ico')) el.remove();
}, true);
export function invalidate() { map?.invalidateSize(); }

let lastSel = new Set();
/** Poche pietre singole in vista → miniature con foto; altrimenti pallini numerati. */
function refreshPhotoMode() {
  if (!map || !map.hasLayer(cluster)) return;
  const b = map.getBounds().pad(0.05), singles = [];
  cluster._featureGroup?.eachLayer((l) => { if (!l.getChildCount && l.options?.stone && b.contains(l.getLatLng())) singles.push(l); });
  const photo = showPhotos && singles.length <= PHOTO_MAX;
  const want = new Set(photo ? singles : []);
  for (const m of allMarkers) {
    const mode = want.has(m) ? 'photo' : 'dot', s = m.options.stone, st = m.options.stop ?? null;
    if (m._mode !== mode) { m._mode = mode; m.setIcon(mode === 'photo' ? photoIcon(s, lastSel.has(s.id), st) : dotIcon(s, lastSel.has(s.id), st)); }
  }
}

function popupFor(s, stop = null) {
  const last = s.stops[stop ?? s.stops.length - 1];
  const img = safeUrl(s.stops[photoIndex(s, stop ?? s.stops.length - 1)].img);
  return h('div', { class: 'pop' },
    img && h('div', { class: 'pop-img' }, h('img', { src: img, alt: s.id, loading: 'lazy', referrerpolicy: 'no-referrer' })),
    h('h3', {}, `${flag(last.cc)} ${s.id}`, h('span', { class: 'mv', style: { background: moveColor(s.moves) } }, t('stone.moves_n', { n: s.moves }))),
    stop !== null ? h('p', {}, `${t('history.stop')} ${stop + 1}/${s.stops.length} · ${fmtDate(last.d, last.a)}`) : null,
    h('p', {}, `${t('stone.stops_n', { n: s.n })} · ${fmtDist(s.km)}${stop === null ? ' · ' + fmtDate(last.d, last.a) : ''}`),
    h('div', { class: 'row' },
      h('button', { class: 'p', onclick: () => handlers.onOpen(s.id) }, t('stone.history')),
      h('button', { onclick: () => handlers.onToggle(s.id) }, handlers.isSelected(s.id) ? t('stone.unselect') : t('stone.select'))));
}

export function renderStones(list, { pointMode, selected, trails, fit }) {
  cluster.clearLayers(); trailLayer.clearLayers(); markerById.clear();
  lastSel = new Set(selected);
  const markers = [], all = pointMode === 'all';
  const add = (s, p, stop) => {
    const m = L.marker([p.lat, p.lon], { icon: dotIcon(s, selected.has(s.id), stop), title: stop === null ? s.id : `${s.id} · ${t('history.stop')} ${stop + 1}/${s.stops.length}`,
      keyboard: true, riseOnHover: true, moves: s.moves, stone: s, stop, zIndexOffset: stop !== null && stop < s.stops.length - 1 ? -100 : 0 });
    m._mode = 'dot';
    m.bindPopup(() => popupFor(s, stop), { maxWidth: 260, autoPanPadding: [40, 110] });
    markers.push(m); return m;
  };
  for (const s of list) {
    if (all) s.stops.forEach((p, i) => { const m = add(s, p, i); if (i === s.stops.length - 1) markerById.set(s.id, m); });
    else markerById.set(s.id, add(s, pointOf(s, pointMode), null));
  }
  allMarkers = markers;
  cluster.addLayers(markers);
  const showTrailsFor = trails === 'none' ? [] : trails === 'selected' ? list.filter((s) => selected.has(s.id)) : list.slice(0, handlers.maxTrails);
  for (const s of showTrailsFor) drawTrail(s, trailLayer, false, -1, all);
  if (fit && list.length) fitList(list, pointMode);
  setTimeout(refreshPhotoMode, 50);
}

export function fitList(list, pointMode = 'last') {
  if (!list.length) return;
  const pts = pointMode === 'all' ? list.flatMap((s) => s.stops) : list.map((s) => pointOf(s, pointMode));
  const b = L.latLngBounds(pts.map((p) => [p.lat, p.lon]));
  map.fitBounds(b.pad(0.15), { maxZoom: 12, animate: false });
}

function drawTrail(s, layer, numbered = false, active = -1, lineOnly = false) {
  const col = colorFor(s.id);
  const pts = s.stops.map((p) => [p.lat, p.lon]);
  L.polyline(pts, { color: col, weight: 3.5, opacity: 0.85, dashArray: '8 6', lineJoin: 'round' }).addTo(layer);
  s.stops.forEach((p, i) => {
    const last = i === s.stops.length - 1;
    if (numbered) {
      const on = i === active;
      L.marker([p.lat, p.lon], {
        icon: L.divIcon({ className: '', iconSize: on ? [30, 30] : [22, 22], iconAnchor: on ? [15, 15] : [11, 11], html: `<div class="stop-pin ${on ? 'on' : ''}" style="background:${col}">${i + 1}</div>` }),
        zIndexOffset: on ? 1000 : 0, keyboard: false,
      }).on('click', () => handlers.onStopClick?.(i)).addTo(layer);
    } else if (!lineOnly) {
      L.circleMarker([p.lat, p.lon], { radius: last ? 6 : 4, color: '#fff', weight: 2, fillColor: col, fillOpacity: 1 }).addTo(layer);
    }
  });
}

export function focusStone(s, pointMode) {
  const p = pointOf(s, pointMode);
  const m = markerById.get(s.id);
  if (!m) { map.setView([p.lat, p.lon], 12); return; }
  cluster.zoomToShowLayer(m, () => m.openPopup());
}

export function enterRoute(s, active = 0) {
  map.removeLayer(cluster); map.removeLayer(trailLayer);
  routeLayer.clearLayers(); routeLayer.addTo(map);
  drawTrail(s, routeLayer, true, active);
  const p = s.stops[active];
  if (active === -1 || s.stops.length === 1) map.setView([p.lat, p.lon], 12);
  else map.fitBounds(L.latLngBounds(s.stops.map((x) => [x.lat, x.lon])).pad(0.25), { maxZoom: 13, animate: true });
}

export function updateRoute(s, active, pan = true) {
  routeLayer.clearLayers(); drawTrail(s, routeLayer, true, active);
  const p = s.stops[active];
  if (pan && !map.getBounds().pad(-0.1).contains([p.lat, p.lon])) map.panTo([p.lat, p.lon], { animate: true });
}

export function exitRoute() {
  routeLayer.clearLayers(); map.removeLayer(routeLayer);
  cluster.addTo(map); trailLayer.addTo(map);
  setTimeout(refreshPhotoMode, 60);
}

/** Mostra la posizione dell'utente (solo sul suo dispositivo: non viene inviata a nessuno). */
export function showMe(lat, lon, acc) {
  meLayer.clearLayers();
  if (acc) L.circle([lat, lon], { radius: acc, color: '#2563eb', weight: 1, fillOpacity: 0.08 }).addTo(meLayer);
  L.circleMarker([lat, lon], { radius: 8, color: '#fff', weight: 3, fillColor: '#2563eb', fillOpacity: 1 }).addTo(meLayer);
  map.setView([lat, lon], Math.max(map.getZoom(), 11));
}

export function setDark(on) { tiles?.getContainer()?.style.setProperty('filter', on ? 'brightness(.78) contrast(1.1) saturate(.85)' : 'none'); }
export { countryName };
