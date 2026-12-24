/** Building from photos (DECISIONS J11b, J11c): photo reading, color masks, the camera fit and the photo score. */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import jpeg from 'jpeg-js';
import { describe, expect, it } from 'vitest';
import { flattenModel, parseLDraw, Resolver } from '@alphabrick/core';
import { decodePng, exifOrientation, orient, readImage, resize, type Image } from '../src/image.ts';
import { readCameraFile, trustedParts, writeCameraFile } from '../src/photo.ts';
import { cameraSpec, fitCamera, fromPose, modelSoup, parseCamera, scoreCamera, toPose, type Camera } from '../src/photofit.ts';
import { BACKGROUND, colorClasses, labelPhoto, OTHER } from '../src/photomask.ts';
import { encodePng } from '../src/png.ts';
import { cameraView, renderView } from '../src/raster.ts';

const fixture = readFileSync(new URL('../../../tests/fixtures/photo-steps.mpd', import.meta.url), 'utf8');
const doc = parseLDraw(fixture);
const resolver = new Resolver([], doc);
const parts = flattenModel(doc, resolver).parts;
const W = 800, H = 600;
const render = (cam: Camera, ps = parts): Image => renderView(ps, resolver, doc.colors, cameraView(cameraSpec(cam)), { width: W, height: H });

/** Where the corners of the model's box land in a W x H picture. */
function corners(cam: Camera): [number, number][] {
  const { rot } = cameraView(cam.join(','));
  const f = H / 2 / Math.tan((cam[3] * Math.PI) / 360);
  return [0, 1, 2, 3, 4, 5, 6, 7].map((k) => {
    const p = [k & 1 ? 70 : -10, k & 2 ? 12 : -60, k & 4 ? 30 : -10].map((v, i) => v - cam[5 + i]);
    const [x, y, z] = rot.map((r) => r[0] * p[0] + r[1] * p[1] + r[2] * p[2]);
    return [(x * f) / (cam[4] - z), (y * f) / (cam[4] - z)];
  });
}
const cornerError = (a: Camera, b: Camera) => {
  const q = corners(b);
  return Math.max(...corners(a).map((p, i) => Math.hypot(p[0] - q[i][0], p[1] - q[i][1])));
};
const angle = (a: number, b: number) => Math.abs(((((a - b + 180) % 360) + 360) % 360) - 180);

describe('reading photos', () => {
  const im: Image = { width: 5, height: 3, rgb: Uint8Array.from({ length: 45 }, (_, i) => (i * 37) % 256) };
  it('reads back its own PNGs, plain and with the row filter', () => {
    for (const photo of [false, true]) expect(decodePng(encodePng(5, 3, im.rgb, photo))).toEqual(im);
  });
  it('reads RGBA PNGs (screenshots), transparent pixels on white', () => {
    const base = encodePng(1, 2, new Uint8Array(6));
    const png = Buffer.from(base);
    png[25] = 6; // color type RGBA
    const at = png.indexOf('IDAT') - 4;
    const data = deflateSync(Buffer.from([0, 10, 20, 30, 255, 0, 10, 20, 30, 0]));
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const out = Buffer.concat([png.subarray(0, at), len, Buffer.from('IDAT'), data, Buffer.alloc(4), base.subarray(base.length - 12)]);
    expect([...decodePng(out).rgb]).toEqual([10, 20, 30, 255, 255, 255]);
  });
  it('turns a phone JPEG upright by its EXIF orientation', () => {
    // red left half, blue right half, stored sideways
    const w = 32, h = 16;
    const data = new Uint8Array(w * h * 4).fill(255);
    for (let i = 0; i < w * h; i++) data.set(i % w < w / 2 ? [255, 0, 0] : [0, 0, 255], i * 4);
    const plain = Buffer.from(jpeg.encode({ width: w, height: h, data }, 95).data);
    expect(exifOrientation(plain)).toBe(1);
    const tiff = Buffer.from('49492a0008000000010012010300010000000600000000000000', 'hex');
    const app1 = Buffer.concat([Buffer.from([0xff, 0xe1, 0, 8 + tiff.length]), Buffer.from('Exif\0\0'), tiff]);
    const turned = Buffer.concat([plain.subarray(0, 2), app1, plain.subarray(2)]);
    expect(exifOrientation(turned)).toBe(6);
    const dir = mkdtempSync(join(tmpdir(), 'photo-'));
    writeFileSync(join(dir, 'a.jpg'), turned);
    const got = readImage(join(dir, 'a.jpg'));
    expect([got.width, got.height]).toEqual([h, w]);
    // orientation 6: turned a quarter clockwise to show, so left becomes top
    expect(got.rgb[(4 * h + 8) * 3]).toBeGreaterThan(200);
    expect(got.rgb[((w - 4) * h + 8) * 3 + 2]).toBeGreaterThan(200);
    writeFileSync(join(dir, 'a.heic'), 'nope');
    expect(() => readImage(join(dir, 'a.heic'))).toThrow(/only JPEG and PNG/);
  });
  it('each orientation keeps every pixel, and 6 undoes 8', () => {
    for (let o = 1; o <= 8; o++) expect([...orient(im, o).rgb].sort()).toEqual([...im.rgb].sort());
    expect(orient(orient(im, 8), 6)).toEqual(im);
  });
  it('shrinks by averaging', () => {
    expect([...resize({ width: 2, height: 2, rgb: Uint8Array.from([0, 0, 0, 100, 100, 100, 100, 100, 100, 200, 200, 200]) }, 1, 1).rgb]).toEqual([100, 100, 100]);
  });
});

describe('small printed colors', () => {
  // a dark blue block, and a yellow one with a speck of black print on its front
  const quad = (c: number, p: number[]) => `4 ${c} ${p.join(' ')}`;
  const box = (x: number, y: number, z: number) =>
    [[-x, -y, -z, x, -y, -z, x, y, -z, -x, y, -z], [-x, -y, z, x, -y, z, x, y, z, -x, y, z], [-x, -y, -z, -x, y, -z, -x, y, z, -x, -y, z], [x, -y, -z, x, y, -z, x, y, z, x, -y, z], [-x, -y, -z, x, -y, -z, x, -y, z, -x, -y, z], [-x, y, -z, x, y, -z, x, y, z, -x, y, z]].map((q) => quad(16, q)).join('\n');
  const model = (print: number, last = '') => {
    const text = `0 FILE main.ldr\n1 272 0 0 0 1 0 0 0 1 0 0 0 1 body.dat\n1 14 0 -40 0 1 0 0 0 1 0 0 0 1 head.dat\n${last}\n0 FILE body.dat\n0 !LDRAW_ORG Unofficial_Part\n${box(20, 20, 10)}\n0 FILE head.dat\n0 !LDRAW_ORG Unofficial_Part\n${box(12, 12, 10)}\n${quad(0, [-print, -print, -10.1, print, -print, -10.1, print, print, -10.1, -print, print, -10.1])}\n0 FILE speck.dat\n0 !LDRAW_ORG Unofficial_Part\n${box(2, 2, 2)}\n`;
    const d = parseLDraw(text);
    const r = new Resolver([], d);
    return modelSoup(flattenModel(d, r).parts, r, d.colors);
  };
  const codes = (s: ReturnType<typeof model>) => s.classes.flatMap((c) => c.codes).sort((a, b) => a - b);
  it('count as the part they are printed on', () => expect(codes(model(2))).toEqual([14, 272]));
  it('stay when they cover enough to see', () => expect(codes(model(10))).toEqual([0, 14, 272]));
  it('small parts keep their color', () => expect(codes(model(2, '1 4 30 0 0 1 0 0 0 1 0 0 0 1 speck.dat'))).toEqual([4, 14, 272]));
});

describe('color masks', () => {
  const classes = colorClasses([
    { code: 4, name: 'Red', rgb: [201, 26, 9] },
    { code: 1, name: 'Blue', rgb: [0, 85, 191] },
  ]);
  /** A wood-brown picture, a little lighter to the right, with blocks on it. */
  function scene(blocks: [number, number, number, number, [number, number, number]][]): Image {
    const w = 120, h = 90, rgb = new Uint8Array(w * h * 3);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const b = blocks.find(([x0, y0, x1, y1]) => x >= x0 && x < x1 && y >= y0 && y < y1);
        rgb.set(b ? b[4] : [140 + x / 6, 95 + x / 8, 50 + x / 10], (y * w + x) * 3);
      }
    return { width: w, height: h, rgb };
  }
  it('tells model colors, lit or in shade, from the table and from other objects', () => {
    const l = labelPhoto(scene([[20, 20, 50, 40, [195, 35, 20]], [20, 40, 50, 60, [120, 20, 10]], [70, 20, 100, 60, [20, 70, 150]], [70, 65, 90, 85, [150, 200, 60]]]), classes);
    const at = (x: number, y: number) => l[y * 120 + x];
    expect([at(35, 30), at(35, 50), at(85, 40), at(80, 75), at(5, 5), at(60, 45), at(110, 80)]).toEqual([0, 0, 1, OTHER, BACKGROUND, BACKGROUND, BACKGROUND]);
  });
  it('merges colors a photo cannot tell apart', () => {
    const g = colorClasses([{ code: 71, name: 'Light Bluish Grey', rgb: [150, 150, 150] }, { code: 179, name: 'Flat Silver', rgb: [137, 135, 136] }, { code: 4, name: 'Red', rgb: [180, 0, 0] }]);
    expect(g.map((c) => c.codes)).toEqual([[71, 179], [4]]);
  });
});

describe('camera fit', () => {
  const soup = modelSoup(parts, resolver, doc.colors);
  const truth = parseCamera('32,24,5,30,330,28,-22,10');

  it('its search numbers and the --camera spec convert both ways', () => {
    const back = fromPose(soup, toPose(soup, truth));
    expect(cornerError(truth, back)).toBeLessThan(0.01);
    expect(cornerError(truth, parseCamera(cameraSpec(back)))).toBeLessThan(0.1);
  });

  it('recovers a known camera from a perturbed start: angles within 2 degrees, corners within 3 px', () => {
    const photo = render(truth);
    const start = parseCamera('44,15,-2,38,300,20,-30,16');
    expect(cornerError(truth, start)).toBeGreaterThan(60);
    const r = fitCamera(soup, photo, { start });
    const errors = { yaw: angle(r.camera[0], truth[0]), pitch: angle(r.camera[1], truth[1]), roll: angle(r.camera[2], truth[2]), corners: cornerError(truth, r.camera) };
    console.log('perturbed start:', JSON.stringify(errors), `${(r.ms / 1000).toFixed(1)} s`);
    expect(Math.max(errors.yaw, errors.pitch, errors.roll)).toBeLessThan(2);
    expect(errors.corners).toBeLessThan(3);
    expect(r.score.outline).toBeGreaterThan(0.97);
  });

  it('recovers it with no start at all, and from a start on the wrong side', () => {
    const r = fitCamera(soup, render(truth));
    const wrong = fitCamera(soup, render(truth), { start: parseCamera('-140,60,-10,40,400,0,-20,0') });
    expect(cornerError(truth, wrong.camera)).toBeLessThan(3);
    console.log('no start: corners', cornerError(truth, r.camera).toFixed(2), 'px', `${(r.ms / 1000).toFixed(1)} s`);
    expect(Math.max(...[0, 1, 2].map((i) => angle(r.camera[i], truth[i])))).toBeLessThan(2);
    expect(cornerError(truth, r.camera)).toBeLessThan(3);
  });

  it('says so when the photo shows none of the model', () => {
    expect(() => fitCamera(soup, { width: 80, height: 60, rgb: new Uint8Array(80 * 60 * 3).fill(230) })).toThrow(/none of the model's colors/);
  });
});

describe('photo score', () => {
  const truth = parseCamera('32,24,5,30,330,28,-22,10');
  const photo = render(truth);
  const soup = modelSoup(parts, resolver, doc.colors);

  it('is near perfect at the right camera, and worse for a camera or a model that is off', () => {
    const good = scoreCamera(soup, photo, truth);
    expect(good.outline).toBeGreaterThan(0.98);
    expect(good.colorIou).toBeGreaterThan(0.95);
    expect(good.edge).toBeLessThan(1.5);
    expect(good.colors.map((c) => c.name).sort()).toEqual(['Blue', 'Green', 'Red', 'Yellow']);
    expect(scoreCamera(soup, photo, parseCamera('40,24,5,30,330,28,-22,10')).cost).toBeGreaterThan(good.cost + 5);
    const short = modelSoup(parts.filter((p) => p.line !== 16), resolver, doc.colors); // no top brick
    expect(scoreCamera(short, photo, truth).cost).toBeGreaterThan(good.cost + 1);
  });

  it('counts edges both ways: a model shrunk into the photo is no better', () => {
    const small = scoreCamera(soup, photo, parseCamera('32,24,5,30,1300,28,-22,10'));
    expect(small.photoToRender).toBeGreaterThan(8);
  });

  it('--trust: rulers weigh 3x and get their own edge distance', () => {
    expect([...trustedParts(parts, doc.main, 'main.ldr:16')]).toHaveLength(1);
    const inPost = parts.find((p) => p.file === 'post.ldr')!;
    const post = trustedParts(parts, doc.main, `main.ldr:${inPost.topLine}, POST.ldr:${inPost.line}`);
    expect(parts.filter((p) => post.has(p.id)).map((p) => p.file)).toEqual(['post.ldr']);
    expect(() => trustedParts(parts, doc.main, 'main.ldr:3')).toThrow(/no part is placed on that line/);
    expect(() => trustedParts(parts, doc.main, 'main.ldr')).toThrow(/<file>:<line>/);

    // the yellow brick on top is where the photo has it, the rest of the model is moved: trusting it helps
    const top = parts.filter((p) => p.line === 16);
    const moved = parts.map((p) => (p.line === 16 ? p : { ...p, matrix: p.matrix.map((v, i) => (i === 0 ? v + 8 : v)) as typeof p.matrix }));
    const plain = scoreCamera(modelSoup(moved, resolver, doc.colors), photo, truth);
    const ruled = scoreCamera(modelSoup(moved, resolver, doc.colors, new Set(top.map((p) => p.id))), photo, truth);
    expect(plain.rulerEdge).toBeUndefined();
    expect(ruled.rulerEdge!).toBeLessThan(plain.renderToPhoto);
    expect(ruled.renderToPhoto).toBeLessThan(plain.renderToPhoto);
  });
});

describe('camera.txt', () => {
  it('writes and reads back the format of sled-presents', () => {
    const camera = parseCamera('56.61,29.07,15.43,12.69,975.97,-15.09,-50.0,6.0');
    const text = writeCameraFile({ photo: 'refs/my sled.jpg', width: 1069, height: 793, model: 'models/sled', camera, cost: 9.87, edge: 2.1, outline: 0.9 });
    expect(text.trim().split('\n').map((l) => l[0])).toEqual(['#', '#', '#', '5']);
    expect(text).toContain('#   brick render models/sled --size 1069x793 --camera 56.61,29.07,15.43,12.69,975.97,-15.09,-50,6\n');
    expect(readCameraFile(text)).toEqual({ camera, photo: 'refs/my sled.jpg' });
    const sled = '# Camera that matches refs/sled-photo.jpg (1069 x 793), fitted by Claude to the\n# photo\'s sled outline and edges.\n56.61,29.07,15.43,12.69,975.97,-15.09,-50.0,6.0\n';
    expect(readCameraFile(sled)).toEqual({ camera, photo: 'refs/sled-photo.jpg' });
    expect(() => readCameraFile('# nothing\n')).toThrow(/no camera line/);
  });
});
