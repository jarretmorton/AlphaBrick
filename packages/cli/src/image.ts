/**
 * Photo reading for fit-camera and compare: JPEG (baseline and progressive,
 * EXIF orientation applied, as phones and browsers show it) and PNG.
 */
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import jpeg from 'jpeg-js';

export interface Image {
  width: number;
  height: number;
  /** 8-bit RGB, row by row. */
  rgb: Uint8Array;
}

export function readImage(file: string): Image {
  const buf = readFileSync(file);
  if (buf[0] === 0xff && buf[1] === 0xd8) return decodeJpeg(buf);
  if (buf.length > 8 && buf.readUInt32BE(0) === 0x89504e47) return decodePng(buf);
  throw new Error(`${file}: only JPEG and PNG photos can be read; save it as one of those`);
}

function decodeJpeg(buf: Buffer): Image {
  const d = jpeg.decode(buf, { useTArray: true, formatAsRGBA: false, maxMemoryUsageInMB: 1024 });
  return orient({ width: d.width, height: d.height, rgb: d.data }, exifOrientation(buf));
}

/** EXIF orientation tag (1-8) of a JPEG; 1 when there is none. */
export function exifOrientation(buf: Buffer): number {
  let o = 2;
  while (o + 4 <= buf.length && buf[o] === 0xff) {
    const marker = buf[o + 1];
    const len = buf.readUInt16BE(o + 2);
    if (marker === 0xda) break;
    if (marker === 0xe1 && buf.toString('latin1', o + 4, o + 10) === 'Exif\0\0') {
      const t = buf.subarray(o + 10, o + 2 + len);
      if (t.length < 8) return 1;
      const le = t.toString('latin1', 0, 2) === 'II';
      const u16 = (p: number) => (p + 2 > t.length ? 0 : le ? t.readUInt16LE(p) : t.readUInt16BE(p));
      const ifd = le ? t.readUInt32LE(4) : t.readUInt32BE(4);
      for (let i = 0, n = u16(ifd); i < n; i++) {
        const e = ifd + 2 + i * 12;
        if (u16(e) === 0x0112) return u16(e + 8) >= 1 && u16(e + 8) <= 8 ? u16(e + 8) : 1;
      }
      return 1;
    }
    o += 2 + len;
  }
  return 1;
}

/** Turns stored pixels upright for an EXIF orientation. */
export function orient(im: Image, orientation: number): Image {
  if (orientation <= 1 || orientation > 8) return im;
  const { width: w, height: h, rgb } = im;
  const swap = orientation >= 5;
  const W = swap ? h : w, H = swap ? w : h;
  const out = new Uint8Array(W * H * 3);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      let sx = swap ? y : x, sy = swap ? x : y;
      if ([2, 3, 7, 8].includes(orientation)) sx = w - 1 - sx;
      if ([3, 4, 6, 7].includes(orientation)) sy = h - 1 - sy;
      const s = (sy * w + sx) * 3, d = (y * W + x) * 3;
      out[d] = rgb[s];
      out[d + 1] = rgb[s + 1];
      out[d + 2] = rgb[s + 2];
    }
  return { width: W, height: H, rgb: out };
}

/** PNG, 8 or 16 bits a channel (or a palette of 1-8 bits), not interlaced; transparent pixels go on white. */
export function decodePng(buf: Buffer): Image {
  let w = 0, h = 0, depth = 8, type = 2;
  let plte: Buffer | null = null, trns: Buffer | null = null;
  const idat: Buffer[] = [];
  for (let o = 8; o + 8 <= buf.length; ) {
    const len = buf.readUInt32BE(o);
    const name = buf.toString('latin1', o + 4, o + 8);
    const data = buf.subarray(o + 8, o + 8 + len);
    if (name === 'IHDR') {
      w = data.readUInt32BE(0);
      h = data.readUInt32BE(4);
      depth = data[8];
      type = data[9];
      if (data[12]) throw new Error('interlaced PNG photos cannot be read; save it as a JPEG or a plain PNG');
    } else if (name === 'PLTE') plte = data;
    else if (name === 'tRNS') trns = data;
    else if (name === 'IDAT') idat.push(data);
    else if (name === 'IEND') break;
    o += 12 + len;
  }
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type];
  if (!channels || !w || !h) throw new Error('not a readable PNG');
  const raw = inflateSync(Buffer.concat(idat));
  const bpp = Math.max(1, (channels * depth) >> 3);
  const stride = Math.ceil((w * channels * depth) / 8);
  let prev: Uint8Array = new Uint8Array(stride);
  const rgb = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)];
    const line = new Uint8Array(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)));
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? line[i - bpp] : 0, b = prev[i], c = i >= bpp ? prev[i - bpp] : 0;
      let add = 0;
      if (f === 1) add = a;
      else if (f === 2) add = b;
      else if (f === 3) add = (a + b) >> 1;
      else if (f === 4) {
        const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        add = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      line[i] = line[i] + add;
    }
    const at = (i: number) => {
      if (depth === 8) return line[i];
      if (depth === 16) return line[i * 2];
      const v = (line[(i * depth) >> 3] >> (8 - depth - ((i * depth) & 7))) & ((1 << depth) - 1);
      return type === 3 ? v : (v * 255) / ((1 << depth) - 1);
    };
    for (let x = 0; x < w; x++) {
      let r: number, g: number, b: number, alpha = 255;
      if (type === 3) {
        const k = at(x);
        [r, g, b] = [plte?.[k * 3] ?? 0, plte?.[k * 3 + 1] ?? 0, plte?.[k * 3 + 2] ?? 0];
        alpha = trns?.[k] ?? 255;
      } else if (channels <= 2) {
        r = g = b = at(x * channels);
        if (channels === 2) alpha = at(x * 2 + 1);
      } else {
        [r, g, b] = [at(x * channels), at(x * channels + 1), at(x * channels + 2)];
        if (channels === 4) alpha = at(x * 4 + 3);
      }
      const o = (y * w + x) * 3, k = alpha / 255;
      rgb[o] = r * k + 255 * (1 - k);
      rgb[o + 1] = g * k + 255 * (1 - k);
      rgb[o + 2] = b * k + 255 * (1 - k);
    }
    prev = line;
  }
  return { width: w, height: h, rgb };
}

/** Area-averaged resize to exactly w x h (meant for shrinking). */
export function resize(im: Image, w: number, h: number): Image {
  if (w === im.width && h === im.height) return im;
  const out = new Uint8Array(w * h * 3);
  const sx = im.width / w, sy = im.height / h;
  for (let y = 0; y < h; y++) {
    const y0 = y * sy, y1 = Math.min(im.height, (y + 1) * sy);
    for (let x = 0; x < w; x++) {
      const x0 = x * sx, x1 = Math.min(im.width, (x + 1) * sx);
      let r = 0, g = 0, b = 0, n = 0;
      for (let v = Math.floor(y0); v < y1; v++) {
        const wy = Math.min(v + 1, y1) - Math.max(v, y0);
        for (let u = Math.floor(x0); u < x1; u++) {
          const k = wy * (Math.min(u + 1, x1) - Math.max(u, x0));
          const o = (v * im.width + u) * 3;
          r += im.rgb[o] * k;
          g += im.rgb[o + 1] * k;
          b += im.rgb[o + 2] * k;
          n += k;
        }
      }
      const d = (y * w + x) * 3;
      out[d] = Math.round(r / n);
      out[d + 1] = Math.round(g / n);
      out[d + 2] = Math.round(b / n);
    }
  }
  return { width: w, height: h, rgb: out };
}

/** The size of an image scaled so its long side is at most `side`. */
export function fitSize(width: number, height: number, side: number): [number, number] {
  const f = Math.min(1, side / Math.max(width, height));
  return [Math.max(1, Math.round(width * f)), Math.max(1, Math.round(height * f))];
}
