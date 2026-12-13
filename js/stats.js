import { h } from './util.js';
import { t, nf, fmtDist, fmtMonth, countryName, usesMiles } from './i18n.js';
import { flag } from './core.js';

const dist = (km) => fmtDist(km, km >= 100 ? 0 : 1);

function card(value, label, sub) {
  return h('div', { class: 'st-card' }, h('b', {}, value), h('span', {}, label), sub && h('small', {}, sub));
}

function vcols(values, labels, fmt = nf) {
  const max = Math.max(1, ...values);
  return h('div', { class: 'vcols', role: 'img', 'aria-label': labels.map((l, i) => `${l}: ${values[i]}`).join('; ') },
    ...values.map((v, i) => h('div', { class: 'vcol' }, h('span', { class: 'n' }, fmt(v)), h('div', { class: 'b', style: { height: `${(v / max) * 100}%` } }), h('span', {}, labels[i]))));
}

function table(rows, head) {
  return h('details', {}, h('summary', {}, t('stats.table')),
    h('table', { class: 't' }, head && h('thead', {}, h('tr', {}, ...head.map((x) => h('th', {}, x)))),
      h('tbody', {}, ...rows.map((r) => h('tr', {}, ...r.map((c) => h('td', {}, c)))))));
}

function hbars(rows, openStone) {   // rows: [label, value, text, id?]
  const max = Math.max(1, ...rows.map((r) => r[1]));
  return h('div', { class: 'bars' }, ...rows.map(([label, v, text, id]) => h('div', { class: 'bar' },
    id && openStone ? h('button', { onclick: () => openStone(id) }, label) : h('span', {}, label),
    h('div', { class: 'tr' }, h('div', { class: 'fi', style: { width: `${(v / max) * 100}%` } })),
    h('span', { class: 'v' }, text))));
}

function lineChart(points, key, color = 'var(--accent)') {
  if (points.length < 2) return h('p', { class: 'hint' }, t('stats.not_enough'));
  const W = 600, H = 180, pad = 28;
  const xs = points.map((_, i) => pad + (i / (points.length - 1)) * (W - pad - 8));
  const max = Math.max(1, ...points.map((p) => p[key]));
  const ys = points.map((p) => H - pad - (p[key] / max) * (H - pad - 10));
  const ns = 'http://www.w3.org/2000/svg';
  const mk = (tag, a) => { const e = document.createElementNS(ns, tag); for (const [k, v] of Object.entries(a)) e.setAttribute(k, v); return e; };
  const svg = mk('svg', { viewBox: `0 0 ${W} ${H}`, class: 'line', role: 'img', 'aria-label': t('stats.chart') });
  svg.append(mk('line', { x1: pad, y1: H - pad, x2: W - 6, y2: H - pad, stroke: 'currentColor', 'stroke-opacity': .25 }));
  svg.append(mk('polyline', { points: xs.map((x, i) => `${x},${ys[i]}`).join(' '), fill: 'none', stroke: color, 'stroke-width': 2.5, 'stroke-linejoin': 'round' }));
  xs.forEach((x, i) => svg.append(mk('circle', { cx: x, cy: ys[i], r: 3, fill: color })));
  const step = Math.max(1, Math.ceil(points.length / 7));
  points.forEach((p, i) => { if (i % step === 0 || i === points.length - 1) { const tx = mk('text', { x: xs[i], y: H - 8, 'font-size': 10, fill: 'currentColor', 'text-anchor': 'middle', opacity: .7 }); tx.textContent = fmtMonth(p.month); svg.append(tx); } });
  const mx = mk('text', { x: 4, y: 12, 'font-size': 10, fill: 'currentColor', opacity: .7 }); mx.textContent = key === 'cumKm' ? dist(max) : nf(max); svg.append(mx);
  return svg;
}

export function renderStats(root, st, { total, openStone, filtered }) {
  const kmLabels = usesMiles() ? ['<0.6', '0.6–6', '6–62', '62–620', '≥620'] : ['<1', '1–10', '10–100', '100–1000', '≥1000'];
  const legLabels = kmLabels.map((x) => x);
  const stoneLabels = usesMiles() ? ['<0.6', '0.6–6', '6–62', '62–620', '620–3100', '≥3100'] : ['<1', '1–10', '10–100', '100–1000', '1000–5000', '≥5000'];
  const gapLabels = ['0–1', '2–7', '8–30', '31–90', '91+'].map((x) => x + ' ' + t('stats.d'));
  const movLabels = ['0', '1', '2', '3', '4', '5', '6+'];
  const none = st.stones === 0;

  root.replaceChildren(h('div', { class: 'st-wrap' },
    h('h2', {}, t('stats.title')),
    h('p', { class: 'st-note' }, filtered ? t('stats.on_filtered', { n: nf(st.stones), total: nf(total) }) : t('stats.on_all', { n: nf(st.stones) }), ' ', t('stats.note_line')),
    none ? h('p', {}, t('list.empty')) : null,
    h('div', { class: 'st-grid' },
      card(nf(st.stones), t('stats.k_stones'), `${nf(st.moved)} ${t('stats.k_moved')} (${nf((st.moved / Math.max(1, st.stones)) * 100, { maximumFractionDigits: 0 })}%)`),
      card(nf(st.totalMoves), t('stats.k_moves'), t('stats.avg_med', { a: nf(st.avgMoves, { maximumFractionDigits: 2 }), m: nf(st.medMoves) })),
      card(dist(st.totalKm), t('stats.k_total_km')),
      card(dist(st.avgKmStone), t('stats.k_km_stone'), t('stats.moved_only', { v: dist(st.avgKmMoved) }) + ' · ' + t('stats.median', { v: dist(st.medKmStone) })),
      card(dist(st.avgLeg), t('stats.k_km_move'), t('stats.median', { v: dist(st.medLeg) }) + ' · ' + t('stats.max', { v: dist(st.maxLeg) })),
      card(nf(st.gapMed), t('stats.k_gap'), t('stats.avg', { v: nf(st.gapAvg, { maximumFractionDigits: 0 }) }) + ' · ' + t('stats.max', { v: nf(st.gapMax) })),
      card(nf(st.countriesVisited.length), t('stats.k_countries'))),
    h('p', { class: 'hint' }, t('stats.mean_vs_median')),
    h('div', { class: 'st-cols' },
      h('div', { class: 'panel' }, h('h3', {}, t('stats.h_moves_dist')), vcols(st.movesDist, movLabels),
        table(st.movesDist.map((v, i) => [movLabels[i], nf(v)]), [t('stats.moves'), t('stats.stones')])),
      h('div', { class: 'panel' }, h('h3', {}, t('stats.h_leg_hist')), vcols(st.legHist, legLabels),
        table(st.legHist.map((v, i) => [legLabels[i], nf(v)]), [usesMiles() ? t('unit.mi') : t('unit.km'), t('stats.moves')])),
      h('div', { class: 'panel' }, h('h3', {}, t('stats.h_stone_hist')), vcols(st.stoneKmHist, stoneLabels),
        table(st.stoneKmHist.map((v, i) => [stoneLabels[i], nf(v)]), [usesMiles() ? t('unit.mi') : t('unit.km'), t('stats.stones')])),
      h('div', { class: 'panel' }, h('h3', {}, t('stats.h_gap_hist')), vcols(st.gapHist, gapLabels),
        table(st.gapHist.map((v, i) => [gapLabels[i], nf(v)]), [t('stats.d'), t('stats.moves')])),
      h('div', { class: 'panel' }, h('h3', {}, t('stats.h_month')),
        lineChart(st.monthly, 'moves'),
        table(st.monthly.map((m) => [fmtMonth(m.month), nf(m.moves), dist(m.km)]), [t('stats.month'), t('stats.moves'), t('stats.k_total_km')])),
      h('div', { class: 'panel' }, h('h3', {}, t('stats.h_cum')), lineChart(st.monthly, 'cumKm')),
      h('div', { class: 'panel' }, h('h3', {}, t('stats.h_top_km')),
        hbars(st.topKm.filter((s) => s.km > 0).map((s) => [s.id, s.km, dist(s.km), s.id]), openStone)),
      h('div', { class: 'panel' }, h('h3', {}, t('stats.h_top_moves')),
        hbars(st.topMoves.filter((s) => s.moves > 0).map((s) => [s.id, s.moves, nf(s.moves), s.id]), openStone)),
      h('div', { class: 'panel' }, h('h3', {}, t('stats.h_top_legs')),
        hbars(st.topLegs.map((l) => [l.id, l.km, dist(l.km), l.id]), openStone)),
      h('div', { class: 'panel' }, h('h3', {}, t('stats.h_top_speed')),
        hbars(st.topSpeed.map((l) => [l.id, l.v, `${dist(l.v)}/${t('stats.d')}`, l.id]), openStone)),
      h('div', { class: 'panel' }, h('h3', {}, t('stats.h_top_days')),
        hbars(st.topDays.filter((s) => s.days > 0).map((s) => [s.id, s.days, `${nf(s.days)} ${t('stats.d')}`, s.id]), openStone)),
      h('div', { class: 'panel' }, h('h3', {}, t('stats.h_countries_now')),
        hbars(st.countriesNow.slice(0, 12).map(([cc, n]) => [`${flag(cc)} ${countryName(cc)}`, n, nf(n)]))),
      h('div', { class: 'panel' }, h('h3', {}, t('stats.h_countries_vis')),
        hbars(st.countriesVisited.slice(0, 12).map(([cc, n]) => [`${flag(cc)} ${countryName(cc)}`, n, nf(n)]))),
      st.crossings.length ? h('div', { class: 'panel' }, h('h3', {}, t('stats.h_cross')),
        hbars(st.crossings.map((c) => [`${flag(c.from)}→${flag(c.to)}`, c.n, nf(c.n)]))) : null),
    st.suspectStops ? h('p', { class: 'hint' }, t('stats.suspect', { n: st.suspectStops })) : null,
    h('p', { class: 'hint' }, t('stats.method'))));
}
