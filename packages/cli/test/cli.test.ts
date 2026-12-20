import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { flattenModel, parseLDraw, Resolver, type ColorDef } from '@alphabrick/core';
import { parseArgs } from '../src/args.ts';
import { diffParts } from '../src/commands/diff.ts';
import { search } from '../src/commands/find.ts';
import { pack } from '../src/commands/pack.ts';
import { partRows, toBrickLinkXml, toCsv } from '../src/commands/parts.ts';
import { encodePng } from '../src/png.ts';
import { cameraView, renderView, VIEWS } from '../src/raster.ts';
import { parseCsv } from '../src/rebrickable.ts';

const fixturePath = new URL('../../../tests/fixtures/two-bricks.mpd', import.meta.url);
const fixture = readFileSync(fixturePath, 'utf8');
const colors = new Map<number, ColorDef>([
  [1, { code: 1, name: 'Blue', value: '#0055BF', edge: '#333333' }],
  [4, { code: 4, name: 'Red', value: '#C91A09', edge: '#333333' }],
  [14, { code: 14, name: 'Yellow', value: '#F2CD37', edge: '#333333' }],
]);
function load(text: string) {
  const doc = parseLDraw(text);
  return { doc, resolver: new Resolver([], doc) };
}

describe('pack', () => {
  it('round-trips: same parts, models first, library files after, colors embedded', async () => {
    const { doc, resolver } = load(fixture);
    const out = await pack(doc, resolver, colors);
    expect(out.missing).toEqual([]);
    const again = load(out.text);
    expect(again.doc.order.slice(0, 2)).toEqual(['main.ldr', 'sub.ldr']);
    expect(again.doc.order).toContain('testbrick.dat');
    expect(out.text).toMatch(/0 !COLOUR Red CODE 4/);
    const strip = (ps: { part: string; color: number; matrix: Float64Array }[]) => ps.map((p) => [p.part, p.color, [...p.matrix]]);
    expect(strip(flattenModel(again.doc, again.resolver).parts)).toEqual(strip(flattenModel(doc, resolver).parts));
  });
});

describe('parts export', () => {
  const { doc, resolver } = load(fixture);
  const rows = partRows(flattenModel(doc, resolver).parts, (p) => resolver.get(p)?.file.description ?? '', colors);
  it('groups by part and color', () => {
    expect(rows.map((r) => [r.ldraw, r.color, r.count])).toEqual([
      ['testbrick', 1, 1],
      ['testbrick', 4, 1],
      ['testbrick', 14, 1],
    ]);
  });
  it('writes CSV with a header and quoted fields', () => {
    const csv = toCsv(rows).split('\n');
    expect(csv[0]).toBe('quantity,ldraw_id,description,ldraw_color,color_name,rebrickable_id,bricklink_id,bricklink_color');
    expect(parseCsv(toCsv(rows))[0]).toMatchObject({ quantity: '1', ldraw_id: 'testbrick', color_name: 'Blue' });
  });
  it('writes a BrickLink wanted list', () => {
    const xml = toBrickLinkXml(rows);
    expect(xml.startsWith('<INVENTORY>')).toBe(true);
    expect(xml.match(/<ITEM>/g)).toHaveLength(3);
    expect(xml).toContain('<ITEMID>testbrick</ITEMID>');
  });
});

describe('diff', () => {
  it('reports added, removed and moved parts', () => {
    const a = load(fixture);
    const b = load(fixture.replace('1 1 0 -24 0', '1 1 20 -24 0').replace('1 14 0 0 0', '1 4 0 0 0'));
    const d = diffParts(flattenModel(a.doc, a.resolver).parts, flattenModel(b.doc, b.resolver).parts);
    expect(d.map((e) => `${e.kind} ${e.color}`)).toEqual(['removed 14', 'added 4', 'moved 1']);
    expect(d[2].to).toEqual([20, -24, 0]);
  });
  it('is empty for identical models', () => {
    const a = load(fixture);
    expect(diffParts(flattenModel(a.doc, a.resolver).parts, flattenModel(a.doc, a.resolver).parts)).toEqual([]);
  });
});

describe('render', () => {
  it('writes a valid PNG with the model drawn in its colors', () => {
    const { doc, resolver } = load(fixture);
    const img = renderView(flattenModel(doc, resolver).parts, resolver, colors, VIEWS[2], { width: 64, height: 64 });
    const png = encodePng(img.width, img.height, img.rgb);
    expect([...png.subarray(1, 4)].map((c) => String.fromCharCode(c)).join('')).toBe('PNG');
    const idat = png.indexOf('IDAT');
    const raw = inflateSync(png.subarray(idat + 4, idat + 4 + png.readUInt32BE(idat - 4)));
    expect(raw.length).toBe((64 * 3 + 1) * 64);
    // the front view shows the red bottom brick near the bottom centre
    const px = (x: number, y: number) => [...img.rgb.subarray((y * 64 + x) * 3, (y * 64 + x) * 3 + 3)];
    const [r, g, b] = px(32, 56);
    expect(r).toBeGreaterThan(g + 40);
    expect(r).toBeGreaterThan(b + 40);
  });

  it('--camera: fixed framing, so a nearer camera draws the model bigger and the target lands mid-frame', () => {
    const { doc, resolver } = load(fixture);
    const parts = flattenModel(doc, resolver).parts;
    const bg = [245, 245, 242];
    const drawn = (img: { rgb: Uint8Array }) => {
      let n = 0;
      for (let i = 0; i < img.rgb.length; i += 3) if (Math.abs(img.rgb[i] - bg[0]) + Math.abs(img.rgb[i + 1] - bg[1]) + Math.abs(img.rgb[i + 2] - bg[2]) > 12) n++;
      return n;
    };
    const far = renderView(parts, resolver, colors, cameraView('0,20,0,30,2000,0,-24,0'), { width: 64, height: 64 });
    const near = renderView(parts, resolver, colors, cameraView('0,20,0,30,600,0,-24,0'), { width: 64, height: 64 });
    expect(drawn(near)).toBeGreaterThan(drawn(far) * 4);
    const mid = [...near.rgb.subarray((32 * 64 + 32) * 3, (32 * 64 + 32) * 3 + 3)];
    expect(Math.abs(mid[0] - bg[0]) + Math.abs(mid[1] - bg[1]) + Math.abs(mid[2] - bg[2])).toBeGreaterThan(12);
    expect(() => cameraView('1,2,3')).toThrow(/yaw,pitch,roll,fov,dist,tx,ty,tz/);
  });
});

describe('find', () => {
  const rows = [
    { ldraw: '3001.dat', rebrickable: '3001', name: 'Brick  2 x  4', category: 'Brick' },
    { ldraw: '3003.dat', rebrickable: '3003', name: 'Brick  2 x  2', category: 'Brick' },
    { ldraw: '3020.dat', rebrickable: '3020', name: 'Plate  2 x  4', category: 'Plate' },
  ];
  it('matches all words in number, name or category', () => {
    expect(search(rows, 'brick 2 x 4').map((r) => r.ldraw)).toEqual(['3001.dat']);
    expect(search(rows, '3020')[0].name).toBe('Plate  2 x  4');
    expect(search(rows, 'plate')).toHaveLength(1);
  });
});

describe('brick command', () => {
  const brick = new URL('../src/brick.ts', import.meta.url).pathname;
  it('parses flags', () => {
    expect(parseArgs(['m.mpd', '--inset', '0.75', '--json', '--out=x'], ['inset'])).toEqual({ _: ['m.mpd'], flags: { inset: '0.75', json: true, out: 'x' } });
  });
  it('checks a model end to end and writes JSON', () => {
    const dir = mkdtempSync(join(tmpdir(), 'brick-'));
    const f = join(dir, 'model.mpd');
    writeFileSync(f, fixture);
    const env = { ...process.env, ALPHABRICK_CACHE: join(dir, 'cache'), ALPHABRICK_LIBRARY_URL: '', ALPHABRICK_SHADOW_URL: '' };
    const out = execFileSync(process.execPath, [brick, 'check', f, '--json', '--no-write'], { env, encoding: 'utf8' });
    const report = JSON.parse(out);
    expect(report.summary.pass).toBe(true);
    expect(report.summary.parts).toBe(3);
  });
  it('fails with exit 1 on a floating part', () => {
    const dir = mkdtempSync(join(tmpdir(), 'brick-'));
    const f = join(dir, 'model.mpd');
    writeFileSync(f, fixture.replace('1 1 0 -24 0', '1 1 100 -24 0'));
    const env = { ...process.env, ALPHABRICK_CACHE: join(dir, 'cache'), ALPHABRICK_LIBRARY_URL: '', ALPHABRICK_SHADOW_URL: '' };
    expect(() => execFileSync(process.execPath, [brick, 'check', f, '--no-write'], { env, encoding: 'utf8' })).toThrow();
  });
});

describe('csv', () => {
  it('reads quoted commas, doubled quotes, CRLF and newlines inside quotes', () => {
    const text = 'part_num,name,cat\r\n3001,"Brick 2 x 4",11\r\n3002,"Brick, ""wide""",11\n3003,"two\nlines",12\n';
    expect(parseCsv(text)).toEqual([
      { part_num: '3001', name: 'Brick 2 x 4', cat: '11' },
      { part_num: '3002', name: 'Brick, "wide"', cat: '11' },
      { part_num: '3003', name: 'two\nlines', cat: '12' },
    ]);
  });
});
