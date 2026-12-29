import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  ConnectionModel,
  ShadowLibrary,
  det,
  flattenModel,
  gridOffsets,
  invert,
  modelFiles,
  mul,
  parseLDraw,
  parseSnapMeta,
  partCounts,
  partMesh,
  Resolver,
  rotationError,
  MemorySource,
  type Snap,
} from '../src/index.ts';

const fixture = readFileSync(new URL('../../../tests/fixtures/two-bricks.mpd', import.meta.url), 'utf8');

describe('parser', () => {
  const doc = parseLDraw(fixture);
  it('reads MPD files in order with the first as main', () => {
    expect(doc.order).toEqual(['main.ldr', 'sub.ldr', 'parts/testbrick.dat', 'p/box.dat']);
    expect(doc.main).toBe('main.ldr');
    expect(doc.issues).toEqual([]);
  });
  it('reads headers', () => {
    const main = doc.files.get('main.ldr')!;
    expect(main.description).toBe('Two bricks and a submodel');
    expect(main.author).toBe('AlphaBrick tests');
    expect(main.orgType).toBe('Model');
    expect(doc.files.get('parts/testbrick.dat')!.certified).toBe(true);
  });
  it('assigns 0 STEP indices and drops the trailing empty step', () => {
    const main = doc.files.get('main.ldr')!;
    expect(main.refs.map((r) => r.step)).toEqual([0, 1, 2]);
    expect(main.stepCount).toBe(3);
  });
  it('keeps file names with spaces and normalises backslashes', () => {
    const d = parseLDraw('1 4 0 0 0 1 0 0 0 1 0 0 0 1 My Sub Model.ldr\n1 4 0 0 0 1 0 0 0 1 0 0 0 1 S\\3001S01.DAT\n');
    expect(d.files.get('main.ldr')!.refs.map((r) => r.file)).toEqual(['my sub model.ldr', 's/3001s01.dat']);
  });
  it('reports malformed lines without throwing', () => {
    const d = parseLDraw('1 4 0 0 0 1 0 0\n7 nonsense\n3 4 0 0 0 1 1 1 2 2 x\n');
    expect(d.issues.map((i) => i.line)).toEqual([1, 2, 3]);
  });
  it('reads !COLOUR definitions anywhere, including a packed preamble', () => {
    const d = parseLDraw('0 !COLOUR Red CODE 4 VALUE #C91A09 EDGE #333333\n0 FILE a.ldr\n1 4 0 0 0 1 0 0 0 1 0 0 0 1 x.dat\n');
    expect(d.colors.get(4)?.name).toBe('Red');
    expect(d.main).toBe('a.ldr');
  });
  it('parses direct colors', () => {
    const d = parseLDraw('1 0x2FF0000 0 0 0 1 0 0 0 1 0 0 0 1 x.dat\n');
    expect(d.files.get('main.ldr')!.refs[0].color).toBe(0x2ff0000);
  });
});

describe('flatten and resolve', () => {
  const doc = parseLDraw(fixture);
  const resolver = new Resolver([], doc);
  it('finds packed parts under parts/ and p/', () => {
    expect(resolver.get('testbrick.dat')?.path).toBe('parts/testbrick.dat');
    expect(resolver.get('box.dat')?.path).toBe('p/box.dat');
  });
  it('expands submodels with world transforms, colors and top-level steps', () => {
    const { parts } = flattenModel(doc, resolver);
    expect(parts.map((p) => [p.part, p.color, p.matrix[1], p.step])).toEqual([
      ['testbrick.dat', 4, 0, 0],
      ['testbrick.dat', 1, -24, 1],
      ['testbrick.dat', 14, -48, 2],
    ]);
    expect(parts[2].path).toEqual(['main.ldr', 'sub.ldr']);
    expect(modelFiles(doc).map((f) => f.name)).toEqual(['main.ldr', 'sub.ldr']);
  });
  it('limits to a cumulative step', () => {
    expect(flattenModel(doc, resolver, 'main.ldr', { maxStep: 1 }).parts).toHaveLength(2);
  });
  it('counts parts by color', () => {
    expect(partCounts(flattenModel(doc, resolver).parts)).toHaveLength(3);
  });
  it('marks unresolved parts as missing', () => {
    const d = parseLDraw('1 4 0 0 0 1 0 0 0 1 0 0 0 1 nothere.dat\n');
    const { parts } = flattenModel(d, new Resolver([], d));
    expect(parts[0].origin).toBe('missing');
  });
});

describe('geometry', () => {
  const doc = parseLDraw(fixture);
  const resolver = new Resolver([], doc);
  it('builds an outward-wound box with correct bounds', () => {
    const m = partMesh(resolver, 'testbrick.dat');
    expect(m.triangleCount).toBe(12);
    expect(m.min).toEqual([-10, 0, -10]);
    expect(m.max).toEqual([10, 24, 10]);
    // every triangle normal points away from the centre
    const p = m.positions;
    for (let t = 0; t < m.triangleCount; t++) {
      const o = t * 9;
      const e1 = [p[o + 3] - p[o], p[o + 4] - p[o + 1], p[o + 5] - p[o + 2]];
      const e2 = [p[o + 6] - p[o], p[o + 7] - p[o + 1], p[o + 8] - p[o + 2]];
      const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      const c = [(p[o] + p[o + 3] + p[o + 6]) / 3, (p[o + 1] + p[o + 4] + p[o + 7]) / 3 - 12, (p[o + 2] + p[o + 5] + p[o + 8]) / 3];
      expect(n[0] * c[0] + n[1] * c[1] + n[2] * c[2]).toBeGreaterThan(0);
    }
  });
});

describe('math', () => {
  it('inverts affine transforms', () => {
    const m = Float64Array.of(5, -3, 2, 0, 0, 1, 0, 1, 0, -1, 0, 0);
    const r = mul(m, invert(m));
    expect([...r].map((x) => Math.round(x * 1e9) / 1e9 + 0)).toEqual([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1]);
    expect(det(m)).toBeCloseTo(1);
  });
  it('measures rotation error', () => {
    expect(rotationError(Float64Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, -1)).det).toBe(-1);
    expect(rotationError(Float64Array.of(0, 0, 0, 2, 0, 0, 0, 1, 0, 0, 0, 1)).orthoError).toBe(3);
  });
});

describe('connections', () => {
  it('parses snap metas', () => {
    const m = parseSnapMeta('!LDCAD SNAP_CYL [gender=F] [caps=one] [secs=R 6 20] [pos=0 24 0] [grid=C 4 C 2 20 20]')!;
    expect(m.type).toBe('SNAP_CYL');
    expect(m.params.secs).toBe('R 6 20');
    expect(parseSnapMeta('//!LDCAD SNAP_CYL [gender=F]')).toBeNull();
  });
  it('expands centred and uncentred grids', () => {
    expect(gridOffsets('C 4 C 2 20 20')).toHaveLength(8);
    expect(gridOffsets('C 2 C 1 20 20')).toEqual([[-10, 0, 0], [10, 0, 0]]);
    expect(gridOffsets('2 1 20 20')).toEqual([[0, 0, 0], [20, 0, 0]]);
    // three-axis form (Shadow 61904): x 2, y centred 2, z 1
    expect(gridOffsets('2 C 2 1 20 50 0')).toEqual([[0, -25, 0], [0, 25, 0], [20, -25, 0], [20, 25, 0]]);
  });
  it('reads inline snaps; studs point up (-Y) from their base', () => {
    const doc = parseLDraw(fixture);
    const cm = new ConnectionModel(new Resolver([], doc), new ShadowLibrary(null));
    const snaps = cm.snaps('testbrick.dat');
    expect(snaps.map((s) => [s.gender, s.origin[1], s.axis[1]])).toEqual([
      ['M', 0, -1],
      ['F', 24, -1],
    ]);
  });
  it('applies SNAP_CLEAR and SNAP_INCL with grid', async () => {
    const shadow = new ShadowLibrary(null);
    shadow.addInline('stud.dat', '0 !LDCAD SNAP_CYL [id=studC] [gender=M] [caps=one] [secs=R 6 4]\n');
    shadow.addInline('plate.dat', '0 !LDCAD SNAP_CLEAR [id=studC]\n0 !LDCAD SNAP_INCL [ref=stud.dat] [grid=C 2 C 2 20 20]\n');
    const doc = parseLDraw('0 FILE plate.dat\n0 !LDRAW_ORG Part\n1 16 0 0 0 1 0 0 0 1 0 0 0 1 stud.dat\n0 FILE stud.dat\n0 !LDRAW_ORG Primitive\n');
    const cm = new ConnectionModel(new Resolver([], doc), shadow);
    const s = cm.snaps('plate.dat');
    expect(s.filter((x) => x.gender === 'M')).toHaveLength(4);
    expect(s).toHaveLength(5); // and the gap between them
  });
  it('counts a hole added by two stacked patches once', async () => {
    // hub.dat includes hubp01.dat (as u9363 includes u9363p01); both patches add the same hole
    const shadow = new ShadowLibrary(null);
    shadow.addInline('hole.dat', '0 !LDCAD SNAP_CYL [id=connhol3] [gender=F] [caps=none] [secs=R 8 2 R 6 16 R 8 2] [center=true]\n');
    shadow.addInline('hub.dat', '0 !LDCAD SNAP_INCL [ref=hole.dat] [pos=0 -41 -20]\n');
    shadow.addInline('hubp01.dat', '0 !LDCAD SNAP_INCL [ref=hole.dat] [pos=0 -41 -20]\n0 !LDCAD SNAP_INCL [ref=hole.dat] [pos=0 -41 20]\n');
    const doc = parseLDraw(
      '0 FILE hub.dat\n0 !LDRAW_ORG Part\n1 16 0 0 0 1 0 0 0 1 0 0 0 1 hubp01.dat\n0 FILE hubp01.dat\n0 !LDRAW_ORG Part\n3 16 0 0 0 1 0 0 0 0 1\n0 FILE hole.dat\n0 !LDRAW_ORG Primitive\n',
    );
    const cm = new ConnectionModel(new Resolver([], doc), shadow);
    expect(cm.snaps('hub.dat').map((s) => s.origin[2])).toEqual([-20, 20]);
  });
});

describe('undersides and the gaps between studs (held-out 7)', () => {
  const model = async (text: string, extra = '') => {
    const resolver = new Resolver([new MemorySource({ 'parts/a.dat': text })]);
    await resolver.loadTree('a.dat');
    const shadow = new ShadowLibrary(null);
    if (extra) shadow.addUndersides(extra);
    const cm = new ConnectionModel(resolver, shadow);
    await cm.preload('a.dat');
    return cm.snaps('a.dat');
  };
  const studs = (grid: string) => `0 Plate\n0 !LDCAD SNAP_CYL [gender=M] [caps=one] [secs=R 6 4] [grid=${grid}]\n`;
  const rings = (s: Snap[]) => s.filter((x) => x.gender === 'F' && x.secs[0].radius === 8).map((x) => x.origin.map((v) => v + 0));
  it('puts one ring in each 2 x 2 group of studs', async () => {
    expect(rings(await model(studs('C 3 C 2 20 20')))).toEqual([[-10, 0, 0], [10, 0, 0]]);
    expect(rings(await model(studs('C 4 1 20 0')))).toEqual([]);
    expect(rings(await model(studs('C 2 C 2 40 40')))).toEqual([]);
  });
  it('reads stud holes and round rims from undersides.txt', async () => {
    const s = await model('0 Brick\n', '// note\na H -10 24 0 2 1\na R 0 24 0\nb H 0 8 0\n');
    expect(s.map((x) => [x.gender, x.secs[0].radius, ...x.origin].join(' '))).toEqual(['F 6 -10 24 0', 'F 6 10 24 0', 'M 8 0 20 0']);
    expect(s[2].axis[1]).toBe(1);
  });
});
