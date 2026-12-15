// Statistiche: numeri chiave con unità, grafici SVG (colonne, istogramma, area cumulativa, dispersione, barre),
// tooltip al passaggio, tabella per ogni grafico. Nessuna libreria esterna; testi sempre via textContent.
import { h } from './util.js';
import { t, nf, fmtDist, fmtMonth, countryName, usesMiles } from './i18n.js';
import { flag, computeStats, moveBucket, MAX_MOVE_BUCKET, haversineKm } from './core.js';
import { MOVE_COLORS, moveLabel } from './map.js';

const NS = 'http://www.w3.org/2000/svg';
const S = (tag, a = {}, ...kids) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(a)) if (v !== undefined && v !== null) e.setAttribute(k, v); for (const c of kids) if (c) e.append(c); return e; };
const T = (x, y, s, a = {}) => { const e = S('text', { x, y, ...a }); e.textContent = s; return e; };
const unit = () => (usesMiles() ? t('unit.mi') : t('unit.km'));
const conv = (km) => (usesMiles() ? km * 0.621371 : km);
const dist = (km) => fmtDist(km, conv(km) >= 100 ? 0 : 1);
const compact = (v) => nf(v, { notation: v >= 10000 ? 'compact' : 'standard', maximumFractionDigits: v >= 10000 ? 1 : v < 10 ? 1 : 0 });

/* ---- tooltip unico ---- */
let tip;
function tipEl() { if (!tip || !tip.isConnected) { tip = h('div', { class: 'viz-tip', role: 'tooltip', hidden: true }); document.body.append(tip); } return tip; }
function showTip(e, value, label) {
  const el = tipEl(); el.replaceChildren(h('b', {}, value), h('span', {}, label)); el.hidden = false;
  const x = e.clientX ?? e.target.getBoundingClientRect().left, y = e.clientY ?? e.target.getBoundingClientRect().top;
  const w = el.offsetWidth, hh = el.offsetHeight;
  el.style.left = Math.min(window.innerWidth - w - 8, Math.max(8, x - w / 2)) + 'px';
  el.style.top = Math.max(8, y - hh - 14) + 'px';
}
const hideTip = () => { if (tip) tip.hidden = true; };
function hover(node, value, label) {
  node.setAttribute('tabindex', '0'); node.setAttribute('aria-label', `${label}: ${value}`);
  node.addEventListener('pointermove', (e) => showTip(e, value, label));
  node.addEventListener('pointerleave', hideTip); node.addEventListener('blur', hideTip);
  node.addEventListener('focus', (e) => { const r = e.target.getBoundingClientRect(); showTip({ clientX: r.left + r.width / 2, clientY: r.top }, value, label); });
}

const niceMax = (m) => { if (m <= 0) return 1; const p = 10 ** Math.floor(Math.log10(m)); const f = m / p; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p; };
/** Barra con estremità arrotondata (4px) e base squadrata. */
const colPath = (x, y, w, hgt, r = 4) => { r = Math.min(r, w / 2, hgt); return `M${x},${y + hgt}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + hgt}Z`; };
const barPath = (x, y, w, hgt, r = 4) => { r = Math.min(r, hgt / 2, w); return `M${x},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + hgt - r}Q${x + w},${y + hgt} ${x + w - r},${y + hgt}H${x}Z`; };

function grid(svg, x0, x1, y0, y1, max, ticks = 4, fmt = compact) {
  for (let i = 0; i <= ticks; i++) {
    const y = y1 - (i / ticks) * (y1 - y0), v = (i / ticks) * max;
    svg.append(S('line', { x1: x0, x2: x1, y1: y, y2: y, class: 'viz-grid' }), T(x0 - 6, y, fmt(v), { class: 'viz-ax', 'text-anchor': 'end', dy: '.32em' }));
  }
}

/** Colonne verticali. items: [{label, v, color?, tip}] */
function columns(items, { colorOf, fmt = nf, unitLabel = '' } = {}) {
  const W = 560, H = 240, l = 40, r = 8, top = 22, bot = 30;
  const max = niceMax(Math.max(...items.map((i) => i.v), 1));
  const svg = S('svg', { viewBox: `0 0 ${W} ${H}`, class: 'viz', role: 'img' });
  grid(svg, l, W - r, top, H - bot, max);
  const band = (W - l - r) / items.length, bw = Math.min(24 * 1.6, band * 0.62);
  items.forEach((it, i) => {
    const x = l + i * band + (band - bw) / 2, hgt = (it.v / max) * (H - top - bot), y = H - bot - hgt;
    const g = S('g', { class: 'viz-hit' });
    g.append(S('rect', { x: l + i * band, y: top, width: band, height: H - top - bot, fill: 'transparent' }));
    if (it.v > 0) g.append(S('path', { d: colPath(x, y, bw, hgt), fill: colorOf ? colorOf(i) : 'var(--series-1)' }));
    g.append(T(x + bw / 2, y - 6, fmt(it.v), { class: 'viz-val', 'text-anchor': 'middle' }));
    g.append(T(x + bw / 2, H - bot + 16, it.label, { class: 'viz-ax', 'text-anchor': 'middle' }));
    hover(g, `${fmt(it.v)}${unitLabel ? ' ' + unitLabel : ''}`, it.tip ?? it.label);
    svg.append(g);
  });
  svg.append(S('line', { x1: l, x2: W - r, y1: H - bot, y2: H - bot, class: 'viz-base' }));
  return svg;
}

/** Barre orizzontali con etichette (cliccabili se c'è onClick). rows: [{label, v, text, onClick}] */
function hbars(rows, color = 'var(--series-1)') {
  const max = Math.max(1, ...rows.map((r) => r.v));
  return h('div', { class: 'hb' }, ...rows.map((r) => {
    const row = h('div', { class: 'hb-row' },
      r.onClick ? h('button', { class: 'hb-l link-like', type: 'button', onclick: r.onClick }, r.label) : h('span', { class: 'hb-l' }, r.label),
      h('div', { class: 'hb-tr' }, h('div', { class: 'hb-fi', style: { width: `${(r.v / max) * 100}%`, background: color } })),
      h('span', { class: 'hb-v' }, r.text));
    return row;
  }));
}

/** Area cumulativa nel tempo con mirino. points: [{x: 'YYYY-MM', v}] */
function areaCum(points) {
  if (points.length < 2) return h('p', { class: 'hint' }, t('stats.not_enough'));
  const W = 560, H = 230, l = 48, r = 12, top = 16, bot = 28;
  const max = niceMax(points.at(-1).v);
  const X = (i) => l + (i / (points.length - 1)) * (W - l - r), Y = (v) => H - bot - (v / max) * (H - top - bot);
  const svg = S('svg', { viewBox: `0 0 ${W} ${H}`, class: 'viz', role: 'img' });
  grid(svg, l, W - r, top, H - bot, max, 4, (v) => compact(v));
  const line = points.map((p, i) => `${i ? 'L' : 'M'}${X(i)},${Y(p.v)}`).join('');
  svg.append(S('path', { d: `${line}L${X(points.length - 1)},${H - bot}L${X(0)},${H - bot}Z`, fill: 'var(--series-1)', 'fill-opacity': 0.1 }));
  svg.append(S('path', { d: line, fill: 'none', stroke: 'var(--series-1)', 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
  const step = Math.max(1, Math.ceil(points.length / 6));
  points.forEach((p, i) => { if (i % step === 0 || i === points.length - 1) svg.append(T(X(i), H - 8, fmtMonth(p.x), { class: 'viz-ax', 'text-anchor': 'middle' })); });
  const last = points.at(-1);
  svg.append(S('circle', { cx: X(points.length - 1), cy: Y(last.v), r: 4.5, fill: 'var(--series-1)', stroke: 'var(--surface-1)', 'stroke-width': 2 }));
  svg.append(T(X(points.length - 1) - 8, Y(last.v) - 10, `${compact(last.v)} ${unit()}`, { class: 'viz-val', 'text-anchor': 'end' }));
  const cross = S('line', { y1: top, y2: H - bot, class: 'viz-cross', visibility: 'hidden' });
  const dot = S('circle', { r: 4.5, fill: 'var(--series-1)', stroke: 'var(--surface-1)', 'stroke-width': 2, visibility: 'hidden' });
  const hit = S('rect', { x: l, y: top, width: W - l - r, height: H - top - bot, fill: 'transparent' });
  svg.append(cross, dot, hit);
  hit.addEventListener('pointermove', (e) => {
    const b = svg.getBoundingClientRect(), sx = ((e.clientX - b.left) / b.width) * W;
    const i = Math.max(0, Math.min(points.length - 1, Math.round(((sx - l) / (W - l - r)) * (points.length - 1))));
    for (const el of [cross, dot]) el.setAttribute('visibility', 'visible');
    cross.setAttribute('x1', X(i)); cross.setAttribute('x2', X(i)); dot.setAttribute('cx', X(i)); dot.setAttribute('cy', Y(points[i].v));
    showTip(e, `${nf(points[i].v, { maximumFractionDigits: 0 })} ${unit()}`, fmtMonth(points[i].x));
  });
  hit.addEventListener('pointerleave', () => { cross.setAttribute('visibility', 'hidden'); dot.setAttribute('visibility', 'hidden'); hideTip(); });
  return svg;
}

/** Dispersione: km percorsi vs giorni in viaggio (scala log sui km). */
function scatter(stones, openStone) {
  const pts = stones.filter((s) => s.moves > 0 && s.days > 0 && s.km > 0);
  if (pts.length < 3) return h('p', { class: 'hint' }, t('stats.not_enough'));
  const W = 560, H = 260, l = 52, r = 12, top = 12, bot = 34;
  const maxD = niceMax(Math.max(...pts.map((s) => s.days)));
  const kms = pts.map((s) => conv(s.km)), lo = Math.floor(Math.log10(Math.max(0.1, Math.min(...kms)))), hi = Math.ceil(Math.log10(Math.max(...kms)));
  const X = (d) => l + (d / maxD) * (W - l - r), Y = (k) => H - bot - ((Math.log10(Math.max(k, 10 ** lo)) - lo) / Math.max(1, hi - lo)) * (H - top - bot);
  const svg = S('svg', { viewBox: `0 0 ${W} ${H}`, class: 'viz', role: 'img' });
  for (let e = lo; e <= hi; e++) svg.append(S('line', { x1: l, x2: W - r, y1: Y(10 ** e), y2: Y(10 ** e), class: 'viz-grid' }), T(l - 6, Y(10 ** e), compact(10 ** e), { class: 'viz-ax', 'text-anchor': 'end', dy: '.32em' }));
  for (let i = 0; i <= 4; i++) svg.append(T(X((i / 4) * maxD), H - bot + 16, nf((i / 4) * maxD), { class: 'viz-ax', 'text-anchor': 'middle' }));
  svg.append(T(W - r, H - 4, t('stats.ax_days'), { class: 'viz-ax', 'text-anchor': 'end' }), T(4, top + 2, unit(), { class: 'viz-ax', dy: '.6em' }));
  for (const s of pts) {
    const c = S('circle', { cx: X(s.days), cy: Y(conv(s.km)), r: 5, fill: MOVE_COLORS[moveBucket(s.moves)], stroke: 'var(--surface-1)', 'stroke-width': 2, class: 'viz-dot' });
    const g = S('g', { class: 'viz-hit' }, S('circle', { cx: X(s.days), cy: Y(conv(s.km)), r: 11, fill: 'transparent' }), c);
    hover(g, `${s.id} · ${dist(s.km)}`, `${nf(s.days)} ${t('stats.d')} · ${t('stone.moves_n', { n: s.moves })}`);
    g.addEventListener('click', () => openStone(s.id));
    svg.append(g);
  }
  return svg;
}

function table(rows, head) {
  return h('details', { class: 'viz-table' }, h('summary', {}, t('stats.table')),
    h('table', { class: 't' }, h('thead', {}, h('tr', {}, ...head.map((x) => h('th', {}, x)))),
      h('tbody', {}, ...rows.map((r) => h('tr', {}, ...r.map((c) => h('td', {}, c)))))));
}

const tile = (label, value, u, sub, cls = '') => h('div', { class: 'kpi-tile ' + cls }, h('span', { class: 'kpi-l' }, label),
  h('div', { class: 'kpi-v' }, h('b', {}, value), u ? h('small', {}, u) : null), sub ? h('span', { class: 'kpi-s' }, sub) : null);
const card = (title, sub, ...body) => h('section', { class: 'viz-card' }, h('h3', {}, title), sub ? h('p', { class: 'viz-sub' }, sub) : null, ...body);
const legendMoves = () => h('div', { class: 'viz-legend' }, ...MOVE_COLORS.map((c, b) => h('span', {}, h('i', { style: { background: c } }), moveLabel(b))));

/* ---- il viaggio: giri della Terra e mete nello spazio (dalla Luna ai pianeti, distanza minima dalla Terra) ---- */
const EARTH = 40075;
export const GOALS = [
  ['moon', 384400], ['venus', 38.2e6], ['mars', 54.6e6], ['mercury', 77.3e6],
  ['jupiter', 588e6], ['saturn', 1195e6], ['uranus', 2581e6], ['neptune', 4305e6]];
/** Meta attuale: l'ultima raggiunta e la prossima (le percentuali si calcolano sulla prossima). */
export function spaceProgress(km) {
  let i = GOALS.findIndex(([, d]) => km < d);
  if (i < 0) i = GOALS.length;
  const prev = i ? GOALS[i - 1][1] : 0, next = GOALS[i]?.[1] ?? null;
  return { done: GOALS.slice(0, i).map(([k]) => k), next: GOALS[i]?.[0] ?? null, pct: next ? (km / next) * 100 : 100, left: next ? next - km : 0, seg: next ? (km - prev) / (next - prev) : 1, i };
}
const pName = (k) => t('stats.p_' + k);
const pct = (v) => nf(v, { maximumFractionDigits: v < 1 ? 2 : v < 10 ? 1 : 0 });

function journeyCard(totalKm, st) {
  const laps = Math.floor(totalKm / EARTH), lapPct = ((totalKm % EARTH) / EARTH) * 100;
  // anello: avanzamento del giro in corso
  const R = 52, C = 2 * Math.PI * R;
  const ring = S('svg', { viewBox: '0 0 128 128', class: 'jy-ring', role: 'img', 'aria-label': t('stats.lap_pct', { p: pct(lapPct) }) },
    S('circle', { cx: 64, cy: 64, r: R, class: 'jy-ring-bg' }),
    S('circle', { cx: 64, cy: 64, r: R, class: 'jy-ring-fg', 'stroke-dasharray': `${(lapPct / 100) * C} ${C}`, transform: 'rotate(-90 64 64)' }));
  const sp = spaceProgress(totalKm);
  // percorso: Terra → Luna → pianeti; la pietra sta tra l'ultima meta raggiunta e la prossima
  const nodes = [['earth', 0], ...GOALS];
  const pos = ((sp.i + Math.min(1, Math.max(0, sp.seg))) / (nodes.length - 1)) * 100;
  const track = h('div', { class: 'jy-track', role: 'list' },
    h('div', { class: 'jy-line' }, h('div', { class: 'jy-fill', style: { width: pos + '%' } })),
    h('span', { class: 'jy-me', style: { insetInlineStart: pos + '%' }, title: dist(totalKm), 'aria-hidden': 'true' }, '🪨'),
    ...nodes.map(([k, d], i) => h('div', { class: 'jy-node' + (i <= sp.i ? ' ok' : '') + (i === sp.i + 1 ? ' next' : ''), role: 'listitem', style: { insetInlineStart: (i / (nodes.length - 1)) * 100 + '%' }, title: d ? `${pName(k)} · ${dist(d)}` : pName(k) },
      h('span', { class: 'jy-planet p-' + k, 'aria-hidden': 'true' }), h('small', {}, pName(k)))));
  return h('section', { class: 'viz-card jy' },
    h('div', { class: 'jy-top' },
      h('div', { class: 'jy-total' },
        h('span', { class: 'kpi-l' }, t('stats.k_total_km')),
        h('div', { class: 'jy-big' }, h('b', {}, nf(conv(totalKm), { maximumFractionDigits: 0 })), h('small', {}, unit())),
        h('span', { class: 'kpi-s' }, t('stats.per_stone_km', { v: dist(st.avgKmStone) }), ' · ', t('stats.eq_milan_rome', { n: nf(totalKm / 477, { maximumFractionDigits: 0 }) }))),
      h('div', { class: 'jy-earth' }, h('div', { class: 'jy-ring-box' }, ring, h('span', { class: 'jy-globe', 'aria-hidden': 'true' }, '🌍')),
        h('div', {}, h('span', { class: 'kpi-l' }, t('stats.laps')), h('b', { class: 'jy-laps' }, nf(laps)), h('span', { class: 'kpi-s' }, t('stats.lap_pct', { p: pct(lapPct) }))))),
    h('div', { class: 'jy-space' },
      h('div', { class: 'jy-space-head' },
        h('h3', {}, '🚀 ', t('stats.space')),
        sp.next ? h('p', { class: 'jy-goal' }, h('b', {}, t('stats.space_next', { p: pName(sp.next) })), ' · ', t('stats.space_pct', { p: pct(sp.pct), x: pName(sp.next) }), ' · ', t('stats.space_left', { km: dist(sp.left) }))
          : h('p', { class: 'jy-goal' }, h('b', {}, t('stats.all_done')))),
      h('div', { class: 'jy-scroll' }, track),
      sp.done.length ? h('p', { class: 'kpi-s' }, '✅ ', t('stats.space_done', { list: sp.done.map(pName).join(', ') })) : null,
      h('p', { class: 'hint small' }, t('stats.space_note'))));
}

export function renderStats(root, stones, { total, openStone, filtered, back }) {
  const st = computeStats(stones);
  const none = !stones.length;
  const val = (km) => nf(conv(km), { maximumFractionDigits: conv(km) >= 100 ? 0 : 1 });
  const legBins = usesMiles() ? ['<0.6', '0.6–6', '6–62', '62–620', '≥620'] : ['<1', '1–10', '10–100', '100–1000', '≥1000'];
  const gapBins = ['0–1', '2–7', '8–30', '31–90', '91+'];
  const days = stones.filter((s) => s.days > 0).map((s) => s.days);
  const longest = st.topLegs[0], fastest = st.topSpeed[0], oldest = st.topDays[0], busiest = st.topMoves[0];
  // distanza media dal punto di partenza (in linea d'aria) delle pietre che si sono mosse
  const fromHome = stones.filter((s) => s.moves).map((s) => haversineKm(s.stops[0].lat, s.stops[0].lon, s.stops.at(-1).lat, s.stops.at(-1).lon));
  const avgHome = fromHome.length ? fromHome.reduce((a, b) => a + b, 0) / fromHome.length : 0;
  const sec = (title, ...cards) => h('section', { class: 'st4-sec' }, h('h2', {}, title), h('div', { class: 'viz-grid2' }, ...cards.filter(Boolean)));

  root.replaceChildren(h('div', { class: 'st3 st4' },
    h('header', { class: 'st4-head' },
      h('div', {}, h('h1', {}, '📊 ', t('stats.title')),
        h('p', { class: 'st-note' }, filtered ? t('stats.on_filtered', { n: nf(st.stones), total: nf(total) }) : t('stats.on_all', { n: nf(st.stones) }))),
      h('button', { class: 'btn', type: 'button', onclick: back }, '🗺️ ', t('nav.map'))),
    none ? h('p', {}, t('list.empty')) : null,
    none ? null : h('div', { class: 'st4-top' },
      journeyCard(st.totalKm, st),
      h('div', { class: 'kpi-grid st4-kpis' },
        tile(t('stats.k_stones'), nf(st.stones), '', t('stats.moved_pct', { n: nf(st.moved), p: nf((st.moved / Math.max(1, st.stones)) * 100, { maximumFractionDigits: 0 }) })),
        tile(t('stats.k_moves'), nf(st.totalMoves), '', t('stats.per_stone', { v: nf(st.avgMoves, { maximumFractionDigits: 1 }) })),
        tile(t('stats.k_countries'), nf(st.countriesVisited.length), '', st.countriesVisited.slice(0, 5).map(([c]) => flag(c)).join(' ')),
        tile(t('stats.k_km_move'), val(st.avgLeg), unit(), t('stats.median', { v: dist(st.medLeg) })),
        tile(t('stats.k_home'), val(avgHome), unit(), t('stats.k_home_sub')),
        tile(t('stats.k_gap'), nf(st.gapMed), t('stats.d'), t('stats.avg', { v: nf(st.gapAvg, { maximumFractionDigits: 0 }) })),
        tile(t('stats.k_journey'), nf(days.length ? Math.max(...days) : 0), t('stats.d'), t('stats.k_journey_sub')),
        tile(t('stats.r_busiest'), busiest?.moves ? nf(busiest.moves) : '–', '', busiest?.moves ? busiest.id : ''))),
    none ? null : sec('🧭 ' + t('stats.sec_moves'),
      card(t('stats.h_moves_dist'), t('stats.h_moves_sub'),
        columns(st.movesDist.map((v, b) => ({ label: moveLabel(b), v, tip: t('stats.tip_moves', { m: moveLabel(b) }) })), { colorOf: (i) => MOVE_COLORS[i], unitLabel: t('stats.stones') }),
        legendMoves(),
        table(st.movesDist.map((v, b) => [moveLabel(b), nf(v)]), [t('stats.moves'), t('stats.stones')])),
      card(t('stats.h_leg_hist'), t('stats.h_leg_sub', { u: unit() }),
        columns(st.legHist.map((v, i) => ({ label: legBins[i], v, tip: `${legBins[i]} ${unit()}` })), { unitLabel: t('stats.moves') }),
        table(st.legHist.map((v, i) => [`${legBins[i]} ${unit()}`, nf(v)]), [unit(), t('stats.moves')]))),
    none ? null : sec('⏳ ' + t('stats.sec_time'),
      card(t('stats.h_cum'), t('stats.h_cum_sub', { u: unit() }),
        areaCum(st.monthly.map((m) => ({ x: m.month, v: conv(m.cumKm) }))),
        table(st.monthly.map((m) => [fmtMonth(m.month), dist(m.cumKm)]), [t('stats.month'), t('stats.k_total_km')])),
      card(t('stats.h_gap_hist'), t('stats.h_gap_sub'),
        columns(st.gapHist.map((v, i) => ({ label: gapBins[i], v, tip: `${gapBins[i]} ${t('stats.d')}` })), { unitLabel: t('stats.moves') }),
        table(st.gapHist.map((v, i) => [`${gapBins[i]} ${t('stats.d')}`, nf(v)]), [t('stats.d'), t('stats.moves')]))),
    none ? null : sec('🏅 ' + t('stats.sec_rank'),
      h('div', { class: 'st4-wide' }, card(t('stats.h_scatter'), t('stats.h_scatter_sub'), scatter(stones, openStone), legendMoves())),
      card(t('stats.h_top_km'), t('stats.click_hint'),
        hbars(st.topKm.filter((s) => s.km > 0).map((s) => ({ label: s.id, v: s.km, text: dist(s.km), onClick: () => openStone(s.id) })))),
      card(t('stats.h_countries_now'), null,
        hbars(st.countriesNow.slice(0, 10).map(([cc, n]) => ({ label: `${flag(cc)} ${countryName(cc)}`, v: n, text: nf(n) })))),
      h('div', { class: 'st4-wide' }, card(t('stats.h_records'), null, h('div', { class: 'records' },
        longest ? rec('📏', t('stats.r_longest'), dist(longest.km), longest.id, openStone) : null,
        fastest ? rec('⚡', t('stats.r_fastest'), `${dist(fastest.v)}/${t('stats.d')}`, fastest.id, openStone) : null,
        oldest?.days ? rec('⏳', t('stats.r_oldest'), `${nf(oldest.days)} ${t('stats.d')}`, oldest.id, openStone) : null,
        busiest?.moves ? rec('🔁', t('stats.r_busiest'), t('stone.moves_n', { n: busiest.moves }), busiest.id, openStone) : null)))),
    h('p', { class: 'hint' }, t('stats.method'))));
}

function rec(ico, label, value, id, openStone) {
  return h('button', { class: 'rec', type: 'button', onclick: () => openStone(id) }, h('span', { class: 'rec-i', 'aria-hidden': 'true' }, ico),
    h('span', { class: 'rec-t' }, h('small', {}, label), h('b', {}, value), h('span', {}, id)));
}
