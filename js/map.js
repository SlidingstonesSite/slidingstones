import { h, safeUrl, colorFor } from './util.js';
import { t, fmtDist, fmtDate, countryName } from './i18n.js';
import { flag } from './core.js';

const L = window.L;
let map, cluster, trailLayer, routeLayer, tiles;
let handlers = {};
const markerById = new Map();

export const MOVE_COLORS = { 0: '#64748b', 1: '#0f766e', 2: '#d97706', 4: '#7c3aed' };
const bucket = (m) => (m >= 4 ? 4 : m >= 2 ? 2 : m >= 1 ? 1 : 0);

export function createMap(hs) {
  handlers = hs;
  map = L.map('map', { zoomControl: false, worldCopyJump: true, minZoom: 2, preferCanvas: true }).setView([45.2, 11], 6);
  L.control.zoom({ position: 'bottomright' }).addTo(map);
  tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>',
  }).addTo(map);
  cluster = L.markerClusterGroup({
    chunkedLoading: true, showCoverageOnHover: false, spiderfyOnMaxZoom: true, zoomToBoundsOnClick: true,
    maxClusterRadius: (z) => (z < 7 ? 70 : z < 11 ? 50 : 34), spiderLegPolylineOptions: { weight: 1.5, color: '#475569', opacity: 0.6 },
    iconCreateFunction: (c) => {
      const n = c.getChildCount(), size = n < 10 ? 38 : n < 50 ? 46 : 56;
      return L.divIcon({ html: `<div class="mc ${n < 10 ? '' : n < 50 ? 'm' : 'l'}" style="width:${size}px;height:${size}px">${n}</div>`, className: '', iconSize: [size, size] });
    },
  }).addTo(map);
  trailLayer = L.layerGroup().addTo(map);
  routeLayer = L.layerGroup();
  map.on('click', () => handlers.onMapClick?.());
  return map;
}

export const getMap = () => map;
export function invalidate() { map?.invalidateSize(); }

function popupFor(s) {
  const last = s.stops[s.stops.length - 1];
  const img = safeUrl(last.img);
  const wrap = h('div', { class: 'pop' },
    img && h('img', { src: img, alt: s.id, loading: 'lazy', referrerpolicy: 'no-referrer' }),
    h('h3', {}, `${flag(last.cc)} ${s.id}`),
    h('p', {}, `${t('stone.stops_n', { n: s.n })} · ${fmtDist(s.km)} · ${fmtDate(last.d, last.a)}`),
    h('div', { class: 'row' },
      h('button', { class: 'p', onclick: () => handlers.onOpen(s.id) }, t('stone.history')),
      h('button', { onclick: () => handlers.onToggle(s.id) }, handlers.isSelected(s.id) ? t('stone.unselect') : t('stone.select'))));
  return wrap;
}

export function renderStones(list, { pointMode, selected, trails, fit }) {
  cluster.clearLayers(); trailLayer.clearLayers(); markerById.clear();
  const markers = [];
  for (const s of list) {
    const p = pointMode === 'first' ? s.stops[0] : s.stops[s.stops.length - 1];
    const sel = selected.has(s.id);
    const icon = L.divIcon({
      className: '', iconSize: [22, 22], iconAnchor: [11, 11],
      html: `<span class="stone-pin" style="background:${MOVE_COLORS[bucket(s.moves)]};${sel ? 'outline:3px solid #fff;outline-offset:1px;box-shadow:0 0 0 5px ' + colorFor(s.id) : ''}"></span>`,
    });
    const m = L.marker([p.lat, p.lon], { icon, title: s.id, keyboard: true, riseOnHover: true });
    m.bindPopup(() => popupFor(s), { maxWidth: 240, autoPanPadding: [40, 90] });
    markerById.set(s.id, m); markers.push(m);
  }
  cluster.addLayers(markers);
  const showTrailsFor = trails === 'none' ? [] : trails === 'selected' ? list.filter((s) => selected.has(s.id)) : list.slice(0, handlers.maxTrails);
  for (const s of showTrailsFor) drawTrail(s, trailLayer);
  if (fit && list.length) {
    const b = L.latLngBounds(list.flatMap((s) => (pointMode === 'first' ? [s.stops[0]] : [s.stops.at(-1)])).map((p) => [p.lat, p.lon]));
    map.fitBounds(b.pad(0.15), { maxZoom: 12, animate: false });
  }
}

function drawTrail(s, layer, numbered = false, active = -1) {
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
    } else {
      L.circleMarker([p.lat, p.lon], { radius: last ? 6 : 4, color: '#fff', weight: 2, fillColor: col, fillOpacity: 1 }).addTo(layer);
    }
  });
}

export function focusStone(s, pointMode) {
  const p = pointMode === 'first' ? s.stops[0] : s.stops.at(-1);
  cluster.zoomToShowLayer(markerById.get(s.id), () => { markerById.get(s.id)?.openPopup(); }) ?? map.setView([p.lat, p.lon], 12);
  if (!markerById.has(s.id)) map.setView([p.lat, p.lon], 12);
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
}

export function legendItems() {
  return [[0, t('legend.m0')], [1, t('legend.m1')], [2, t('legend.m2')], [4, t('legend.m4')]];
}

export function setDark(on) { tiles?.getContainer()?.style.setProperty('filter', on ? 'brightness(.78) contrast(1.1) saturate(.85)' : 'none'); }
export { countryName };
