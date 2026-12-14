import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as C from '../js/core.js';

const data = JSON.parse(readFileSync(new URL('../data/stones.json', import.meta.url)));
const S = data.stones;

test('haversine', () => {
  assert.ok(Math.abs(C.haversineKm(0, 0, 0, 1) - 111.195) < 0.05);
  assert.equal(C.haversineKm(10, 10, 10, 10), 0);
});

test('stats sui dati reali coincidono con la pipeline', () => {
  const st = C.computeStats(S);
  assert.equal(st.stones, S.length); assert.ok(S.length >= 188);
  assert.equal(st.totalMoves, data.meta.moves);
  assert.ok(Math.abs(st.totalKm - data.meta.km) < 1);
  assert.equal(st.movesDist.reduce((a, b) => a + b, 0), S.length);
  assert.ok(st.medLeg < st.avgLeg, 'mediana molto sotto la media (dati asimmetrici)');
  assert.ok(st.avgLeg > 300 && st.avgLeg < 450);
  assert.equal(st.legHist.reduce((a, b) => a + b, 0), st.totalMoves);
  assert.equal(st.topKm.length, 10);
  assert.ok(st.topKm[0].km >= st.topKm[1].km);
  assert.ok(st.monthly.length >= 12);
  assert.ok(st.monthly.at(-1).cumKm <= st.totalKm + 1);
  assert.ok(st.countriesVisited.some(([c]) => c === 'PE'));
});

test('filtri: periodo, tappe, stato, gruppo', () => {
  const f = C.emptyFilters();
  assert.equal(C.filterStones(S, f).list.length, S.length);
  f.onlyMoved = true;
  assert.equal(C.filterStones(S, f).list.length, S.filter((s) => s.moves > 0).length);
  const f2 = C.emptyFilters(); f2.stopsMin = '3';
  assert.ok(C.filterStones(S, f2).list.every((s) => s.n >= 3));
  const f3 = C.emptyFilters(); f3.groups.add('SH');
  assert.equal(C.filterStones(S, f3).list.length, 14);
  const f4 = C.emptyFilters(); f4.countries.add('PE'); f4.countryMode = 'visited';
  assert.ok(C.filterStones(S, f4).list.every((s) => s.cc.includes('PE')) && C.filterStones(S, f4).list.length >= 1);
  const f5 = C.emptyFilters(); f5.createdFrom = '2026-01-01'; f5.createdTo = '2026-03-31';
  assert.ok(C.filterStones(S, f5).list.every((s) => s.first >= '2026-01-01' && s.first <= '2026-03-31'));
  assert.equal(C.activeFilterCount(f5), 1);
  const f6 = C.emptyFilters(); f6.kmMin = 100;
  const far = C.filterStones(S, f6).list;
  assert.ok(far.length > 0 && far.every((s) => s.km >= 100) && far.length === S.filter((s) => s.km >= 100).length);
  assert.equal(C.activeFilterCount(f6), 1);
});

test('ricerca per ID e pertinenza', () => {
  const f = C.emptyFilters();
  let r = C.filterStones(S, f, 'st010');
  assert.equal(r.list[0].id, 'ST010');
  r = C.filterStones(S, f, '10');
  assert.ok(r.list.some((s) => s.id === 'ST010'));
  r = C.filterStones(S, f, 'xyz-nessuna');
  assert.equal(r.list.length, 0);
  const sorted = C.sortStones(C.filterStones(S, f, 'st01').list, 'relevance', C.filterStones(S, f, 'st01').scores);
  assert.ok(sorted.length > 1);
});

test('ricerca per concetti con vocabolario e tag', () => {
  const vocab = C.buildVocabIndex({ concepts: { gatto: { it: ['gatto', 'gatti', 'gattino'], en: ['cat', 'cats'] }, animali: { it: ['animale', 'animali'] } } });
  const children = new Map([['animali', new Set(['gatto'])]]);
  const tags = { ST010: { gatto: 0.9 }, ST011: {} };
  const ctx = { vocab, tags, children };
  const f = C.emptyFilters();
  assert.deepEqual(C.filterStones(S, f, 'gatti', ctx).list.map((s) => s.id), ['ST010']);
  assert.deepEqual(C.filterStones(S, f, 'cat', ctx).list.map((s) => s.id), ['ST010']);
  assert.deepEqual(C.filterStones(S, f, 'animali', ctx).list.map((s) => s.id), ['ST010']);
  f.tags.add('animali');
  assert.deepEqual(C.filterStones(S, f, '', ctx).list.map((s) => s.id), ['ST010']);
  tags.ST011 = { scritta: 0.8 };
  f.tags.add('scritta');   // animali O scritta: entrambe le pietre
  assert.deepEqual(C.filterStones(S, f, '', ctx).list.map((s) => s.id).sort(), ['ST010', 'ST011']);
});

test('ordinamenti', () => {
  const asc = C.sortStones(S, 'km_desc');
  assert.ok(asc[0].km >= asc[1].km);
  const m = C.sortStones(S, 'moves_desc');
  assert.ok(m[0].moves >= m[5].moves);
  const l = C.sortStones(S, 'last_desc');
  assert.ok(l[0].last >= l[10].last);
  const id = C.sortStones(S, 'id_asc');
  assert.equal(id.filter((s) => s.g === "ST").length, S.filter((s) => s.id.startsWith("ST") && !s.id.startsWith("STT")).length); assert.ok(id.filter((s) => s.g === "ST").length >= 163);
});

test('rotazione libera: il ritaglio resta dentro l’immagine', () => {
  const W = 1000, H = 600;
  for (const deg of [0, 5, 17, 45, 90, 133, -30, 179]) {
    const a = deg * Math.PI / 180;
    const full = { x: -W / 2, y: -H / 2, w: W, h: H };
    const fit = C.fitRectInside(full, a, W, H);
    assert.ok(C.rectInsideRotated(fit, a, W, H), 'deg ' + deg);
    assert.ok(fit.w > 0 && fit.h > 0);
    if (deg === 0) assert.deepEqual(fit, full);
  }
  const a45 = Math.PI / 4, fit = C.fitRectInside({ x: -W / 2, y: -H / 2, w: W, h: H }, a45, W, H);
  assert.ok(fit.w < W * 0.8);   // a 45° il rettangolo si riduce parecchio
});

test('ricerca: plurali, diminutivi, errori, frasi, lingue, parole di contorno, OR', () => {
  const vocab = C.buildVocabIndex({ concepts: {
    gatto: { it: ['gatto', 'gatti', 'gattino'], en: ['cat', 'cats'], ja: ['猫'] },
    cane: { it: ['cane', 'cani'], en: ['dog'], ja: ['犬'] },
    farfalla: { it: ['farfalla', 'farfalle'], de: ['schmetterling'] },
    natale: { it: ['natale', 'babbo natale'] },
  } });
  const tags = { ST010: { gatto: 0.9 }, ST011: { cane: 0.8 }, ST026: { farfalla: 0.7 }, ST037: { natale: 0.6 } };
  const ctx = { vocab, tags, children: new Map(), groups: new Set(['st', 'sh']) };
  const ids = (q) => C.filterStones(S, C.emptyFilters(), q, ctx).list.map((s) => s.id).sort();
  for (const q of ['gattone', 'gattini', 'gato', 'una pietra con un gatto', 'rock with a cat', '猫']) assert.deepEqual(ids(q), ['ST010'], q);
  assert.deepEqual(ids('farfala'), ['ST026']);
  assert.deepEqual(ids('Schmetterlinge'), ['ST026']);
  assert.deepEqual(ids('babbo natale'), ['ST037']);
  assert.deepEqual(ids('gatto o cane'), ['ST010', 'ST011']);
  assert.deepEqual(ids('猫と犬'), ['ST010', 'ST011']);
  const p = C.parseQuery('gatto zzzqqq', ctx);
  assert.deepEqual(p.unknown, ['zzzqqq']);
  assert.deepEqual(ids('gatto zzzqqq'), ['ST010']);      // la parola sconosciuta non blocca la ricerca
  assert.deepEqual(C.parseQuery('st0', ctx).unknown, []);  // i codici non sono «sconosciuti»
  assert.equal(C.editDistance('farfala', 'farfalla'), 1);
});

test('ricerca per città, anche in altre lingue e con piccoli errori', () => {
  const places = [['Milano', 'Milan', 'Mailand', '米兰'], ['Reggio Emilia', "Reggio nell'Emilia"], ['Sesto San Giovanni']];
  const mk = (id, pl) => ({ id, g: 'ST', cc: ['IT'], moves: 1, km: 1, stops: [{ lat: 45, lon: 9, d: '2026-05-01', pl }] });
  const st = [mk('ST001', [2, 0]), mk('ST002', [1]), mk('ST003', [])];
  const ctx = { placeIndex: C.buildPlaceIndex(places) };
  const find = (q) => st.filter((s) => C.searchScore(s, q, ctx) > 0).map((s) => s.id);
  assert.deepEqual(find('milano'), ['ST001']);
  assert.deepEqual(find('Mailand'), ['ST001']);
  assert.deepEqual(find('米兰'), ['ST001']);
  assert.deepEqual(find('milamo'), ['ST001']);          // errore di battitura
  assert.deepEqual(find('reggio emilia'), ['ST002']);
  assert.deepEqual(find('sesto'), ['ST001']);
  assert.deepEqual(C.parseQuery('mailand', ctx).unknown, []);
  assert.equal(C.placeName(places, st[0].stops[0]), 'Sesto San Giovanni');
  assert.equal(C.placeName([['Milan']], { pl: [0] }, [{ it: 'Milano' }], 'it'), 'Milano');
  assert.equal(C.placeName([['Milan']], { pl: [0] }, [{ it: 'Milano' }], 'en'), 'Milan');
});

test('miniature: solo nomi validi, altrimenti la foto originale', () => {
  const st = [{ id: 'ST001', stops: [{ img: 'https://a/1.jpg' }, { img: 'https://a/2.jpg' }, { img: '' }] }];
  assert.equal(C.setMinis(st, { ST001: ['0123456789abcdef', '../../x', '0123456789abcdef'] }), 1);
  assert.equal(C.smallImg(st[0].stops[0]), 'mini/0123456789abcdef.webp');
  assert.equal(C.smallImg(st[0].stops[1]), 'https://a/2.jpg');
  assert.equal(C.smallImg({ img: 'javascript:alert(1)' }), '');
});
