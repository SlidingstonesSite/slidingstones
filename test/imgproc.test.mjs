import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { adjustPixels, exifGps, ID_OK, parseCoordInput } from '../js/imgproc.js';

const mk = (r, g, b, n = 9) => ({ width: 3, height: 3, data: new Uint8ClampedArray(Array.from({ length: n }, () => [r, g, b, 255]).flat()) });

test('regolazioni di base', () => {
  const a = adjustPixels(mk(100, 100, 100)); assert.deepEqual([...a.data.slice(0, 3)], [100, 100, 100]);
  const b = adjustPixels(mk(100, 100, 100), { brightness: 50 }); assert.ok(b.data[0] > 150);
  const c = adjustPixels(mk(200, 50, 50), { grayscale: true }); assert.ok(c.data[0] === c.data[1] && c.data[1] === c.data[2]);
  const d = adjustPixels(mk(200, 50, 50), { saturation: -100 }); assert.ok(Math.abs(d.data[0] - d.data[1]) <= 1);
  const e = adjustPixels(mk(120, 120, 120), { sharpness: 100 }); assert.deepEqual([...e.data.slice(16, 19)], [120, 120, 120]);   // area piatta invariata
  const f = adjustPixels(mk(10, 10, 10), { brightness: -100 }); assert.equal(f.data[0], 0);
});

test('EXIF GPS (file creato con piexif)', { skip: !existsSync(new URL('./gps.jpg', import.meta.url)) }, () => {
  const buf = readFileSync(new URL('./gps.jpg', import.meta.url));
  const g = exifGps(buf);
  assert.ok(Math.abs(g.lat - 45.4642) < 1e-3 && Math.abs(g.lon - 9.19) < 1e-3, JSON.stringify(g));
  assert.equal(exifGps(Buffer.from([0xff, 0xd8, 0xff, 0xd9, 0, 0, 0, 0, 0, 0, 0, 0])), null);
});

test('validazione input', () => {
  const p = '^(ST|SST|SH|SP)\\d{3,4}$';
  assert.ok(ID_OK('st010', p) && ID_OK(' SH045 ', p) && !ID_OK('ST10', p) && !ID_OK('XX010', p) && !ID_OK('ST010; DROP', p));
  assert.equal(parseCoordInput('45,46', -90, 90), 45.46); assert.equal(parseCoordInput('91', -90, 90), null); assert.equal(parseCoordInput('', -90, 90), null);
});
