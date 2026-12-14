import test from 'node:test';
import assert from 'node:assert/strict';
import { filterStones, emptyFilters } from '../js/core.js';

const st = (id, stops) => ({ id, g: id.slice(0, 2), n: stops.length, moves: stops.length - 1, km: stops.reduce((a, p) => a + (p.km || 0), 0), cc: [...new Set(stops.map((p) => p.cc))], first: stops[0].d, last: stops.at(-1).d, stops });
const S = [
  st('ST001', [{ lat: 45, lon: 9, d: '2026-01-01', cc: 'IT', km: 0, pl: [0] }, { lat: 48.8, lon: 2.3, d: '2026-01-03', cc: 'FR', km: 640, pl: [1] }]),
  st('ST002', [{ lat: 45, lon: 9, d: '2025-01-01', cc: 'IT', km: 0, pl: [0] }, { lat: 45.1, lon: 9, d: '2026-01-01', cc: 'IT', km: 11, pl: [0] }, { lat: 45.2, lon: 9, d: '2026-02-01', cc: 'IT', km: 11, pl: [0] }]),
];

test('filtro viaggi internazionali', () => {
  const f = emptyFilters(); f.intl = true;
  assert.deepEqual(filterStones(S, f).list.map((s) => s.id), ['ST001']);
});

test('records: km, tappe, paesi, riposo, viaggio veloce, città', async () => {
  globalThis.localStorage ??= { getItem: () => null, setItem: () => {} };
  globalThis.matchMedia ??= () => ({ matches: false });
  const { computeRecords } = await import('../js/records.js');
  const R = computeRecords(S, (p) => ['Milano', 'Parigi'][p.pl[0]]);
  assert.equal(R.km[0].s.id, 'ST001');
  assert.equal(R.stops[0].s.id, 'ST002');
  assert.equal(R.countries[0].v, 2);
  assert.equal(R.still[0].s.id, 'ST002'); assert.equal(R.still[0].v, 365);
  assert.equal(R.fast.length, 1); assert.equal(R.fast[0].d, 2); assert.equal(R.fast[0].v, 320);
  assert.equal(R.city[0].label, 'Milano'); assert.equal(R.city[0].v, 2);
  assert.equal(R.country.length, 2); assert.equal(R.country[0].v, 1);
  assert.ok(R.far[0].v > 600);
});
