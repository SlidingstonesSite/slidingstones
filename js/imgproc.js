// Elaborazione immagini senza DOM: testabile con node:test.

/** Regola luminosità, contrasto, saturazione, bianco/nero e nitidezza su un ImageData-like. */
export function adjustPixels(img, o = {}) {
  const { brightness = 0, contrast = 0, saturation = 0, sharpness = 0, grayscale = false } = o;
  const d = img.data, w = img.width, hgt = img.height;
  if (!brightness && !contrast && !saturation && !sharpness && !grayscale) return img;
  const add = (brightness / 100) * 128;
  const cf = (259 * (contrast * 2.55 + 255)) / (255 * (259 - contrast * 2.55));
  const sat = 1 + saturation / 100;
  for (let i = 0; i < d.length; i += 4) {
    let r = d[i], g = d[i + 1], b = d[i + 2];
    r += add; g += add; b += add;
    if (contrast) { r = cf * (r - 128) + 128; g = cf * (g - 128) + 128; b = cf * (b - 128) + 128; }
    if (saturation || grayscale) {
      const y = 0.299 * r + 0.587 * g + 0.114 * b;
      if (grayscale) { r = g = b = y; } else { r = y + (r - y) * sat; g = y + (g - y) * sat; b = y + (b - y) * sat; }
    }
    d[i] = r < 0 ? 0 : r > 255 ? 255 : r; d[i + 1] = g < 0 ? 0 : g > 255 ? 255 : g; d[i + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
  }
  if (sharpness > 0) {
    const k = (sharpness / 100) * 0.8, src = new Uint8ClampedArray(d);
    for (let y = 1; y < hgt - 1; y++) for (let x = 1; x < w - 1; x++) {
      const p = (y * w + x) * 4;
      for (let c = 0; c < 3; c++) {
        const v = src[p + c] * (1 + 4 * k) - k * (src[p + c - 4] + src[p + c + 4] + src[p + c - w * 4] + src[p + c + w * 4]);
        d[p + c] = v < 0 ? 0 : v > 255 ? 255 : v;
      }
    }
  }
  return img;
}

/** Legge la posizione GPS dai metadati EXIF di un JPEG (solo in locale: non viene mai inviata così com'è). */
export function exifGps(buf) {
  const v = new DataView(buf instanceof ArrayBuffer ? buf : buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  if (v.byteLength < 12 || v.getUint16(0) !== 0xffd8) return null;
  let off = 2;
  while (off + 4 < v.byteLength) {
    const marker = v.getUint16(off), len = v.getUint16(off + 2);
    if (marker === 0xffe1 && v.getUint32(off + 4) === 0x45786966) return parseTiff(v, off + 10);
    if ((marker & 0xff00) !== 0xff00 || marker === 0xffda) break;
    off += 2 + len;
  }
  return null;
}
function parseTiff(v, base) {
  const le = v.getUint16(base) === 0x4949;
  const u16 = (o) => v.getUint16(base + o, le), u32 = (o) => v.getUint32(base + o, le);
  if (u16(2) !== 42) return null;
  const readIfd = (o) => {
    const n = u16(o), out = {};
    for (let i = 0; i < n; i++) {
      const e = o + 2 + i * 12, tag = u16(e), type = u16(e + 2), cnt = u32(e + 4);
      out[tag] = { type, cnt, off: e + 8 };
    }
    return out;
  };
  const ifd0 = readIfd(u32(4));
  if (!ifd0[0x8825]) return null;
  const gps = readIfd(u32(ifd0[0x8825].off));
  const rat = (e) => {
    const o = u32(e.off), r = [];
    for (let i = 0; i < 3; i++) { const num = u32(o + i * 8), den = u32(o + i * 8 + 4); r.push(den ? num / den : 0); }
    return r[0] + r[1] / 60 + r[2] / 3600;
  };
  const ref = (e) => String.fromCharCode(v.getUint8(base + e.off));
  if (!gps[2] || !gps[4] || !gps[1] || !gps[3]) return null;
  let lat = rat(gps[2]), lon = rat(gps[4]);
  if (ref(gps[1]) === 'S') lat = -lat;
  if (ref(gps[3]) === 'W') lon = -lon;
  if (!isFinite(lat) || !isFinite(lon) || (lat === 0 && lon === 0) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return { lat, lon };
}

export const ID_OK = (id, pattern) => new RegExp(pattern).test(String(id ?? '').trim().toUpperCase());
export const parseCoordInput = (s, lo, hi) => {
  const n = Number(String(s ?? '').trim().replace(',', '.'));
  return Number.isFinite(n) && n >= lo && n <= hi && String(s).trim() !== '' ? n : null;
};

/* ---- nota facoltativa: stesse regole del Worker (che resta l'unico controllo che conta) ---- */
export const NOTE_MAX = 280;
const NOTE_OK = /^[\p{L}\p{M}\p{N} .,;:!?'"’‘“”«»()\-–—_/&@#%+€$£*=°…~\p{Extended_Pictographic}‍️\u{1F3FB}-\u{1F3FF}]*$/u;
/** '' se va bene, altrimenti 'long' | 'chars' | 'link'. */
export function noteProblem(raw) {
  const s = String(raw ?? '').normalize('NFC').replace(/\s+/g, ' ').trim();
  if (!s) return '';
  if ([...s].length > NOTE_MAX) return 'long';
  if (!NOTE_OK.test(s)) return 'chars';
  if (/:\/\/|www\.|\.(com|it|net|org|ly)\b/i.test(s)) return 'link';
  return '';
}
export const cleanNoteText = (raw) => String(raw ?? '').normalize('NFC').replace(/\s+/g, ' ').trim();
