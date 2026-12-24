/**
 * Evidence for sorting blocking issues (model error / checker error / missing
 * data). Read-only: runs the checker unchanged, then measures each blocking
 * issue group so a person can judge it. Changes no checker setting.
 *
 * Usage: node scripts/triage.ts <model.mpd> [--library-first] [--label name]
 *   --library-first  resolve parts from the library before embedded copies
 *                    (what calibrate.ts does for OMR files); default is what
 *                    `brick check` does (embedded first)
 *   --builds <dir>   AlphaBrick-Builds root, for parts/custom
 *
 * Per group it prints:
 *   L1 unresolved  whether the file is in the model, the library, or nowhere
 *   L1 rotation    column lengths and skew of the 3x3 (a scaled part vs a broken matrix)
 *   L1 color      color code and what uses it
 *   L2 collision   smallest inset at which the pair clears, overlap box, origins
 *   L3 floating    gap from the group to the rest (mesh distance), snap data
 *                  per part, and the closest snap pair that did not connect
 */
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import {
  ConnectionModel,
  flattenModel,
  modelFiles,
  orthonormalize,
  parseLDraw,
  placeSnaps,
  Resolver,
  rotationError,
  type Mat,
  type PartInstance,
} from '@alphabrick/core';
import { defaultLibrarySources, defaultShadowLibrary, readLDConfig } from '@alphabrick/core/node';
import { checkModel, MeshStore, partBounds, partDescription, relativeMatrix, snapsConnect, DEFAULT_L3, type Issue } from '@alphabrick/check';
import { Vector3 } from 'three';
import { arg } from './lib.ts';

const file = process.argv.slice(2).find((a) => !a.startsWith('--') && process.argv[process.argv.indexOf(a) - 1] !== '--label' && process.argv[process.argv.indexOf(a) - 1] !== '--builds');
if (!file) throw new Error('usage: node scripts/triage.ts <model.mpd> [--library-first] [--label name] [--builds dir]');
const libraryFirst = process.argv.includes('--library-first');
const label = arg('label') ?? basename(file);
const buildsRoot = arg('builds');
const CLEAR = [0.75, 1, 1.5, 2, 3, 4, 6, 8];

const text = readFileSync(file, 'utf8');
const doc = parseLDraw(text, basename(file));
const sources = defaultLibrarySources(buildsRoot ? { buildsRoot } : {});
const resolver = new Resolver(sources, doc, { libraryFirst });
const shadow = defaultShadowLibrary();
const ldconfig = readLDConfig();
const libColors = ldconfig ? parseLDraw(ldconfig).colors : new Map();
const colors = libColors.size ? new Set<number>([...libColors.keys(), ...doc.colors.keys()]) : new Set<number>();
const report = await checkModel(doc, resolver, shadow, { inset: 0.5, colors, label, clearance: CLEAR });

const out: string[] = [];
const p = (s = '') => out.push(s);
const desc = (part: string) => partDescription(resolver, part).replace(/^~/, '').replace(/\s+/g, ' ');
const origin = (part: string) => resolver.get(part)?.origin ?? 'missing';
const f3 = (x: number) => (Math.abs(x) < 5e-4 ? '0' : x.toFixed(3));

// header: who made the file
const modelFile = [...doc.files.values()].find((f) => !/ldconfig/i.test(f.name) && !/\.dat$/i.test(f.name));
const header = (modelFile?.source ?? text).split(/\r?\n/).slice(0, 40).filter((l) => /^0 (Name|Author|!LDRAW_ORG|!LICENSE|!LEOCAD|!LDCAD|Exported|BrickLink|Studio|!STUDIO)/i.test(l) || /studio|bricklink/i.test(l));
p(`# Triage evidence: ${label}`);
p(`resolution: ${libraryFirst ? 'library first (calibrate.ts)' : 'embedded first (brick check)'}; inset 0.5; library colors ${libColors.size ? 'loaded' : 'missing'}`);
p(`summary: ${report.summary.pass ? 'PASS' : 'FAIL'} ${report.summary.blocking} blocking, ${report.summary.parts} parts, ${report.summary.submodels} submodels`);
for (const h of header.slice(0, 8)) p(`header: ${h.trim().slice(0, 160)}`);
const embedded = [...doc.files.values()].filter((f) => /\.dat$/i.test(f.name) || /part/i.test(f.orgType ?? ''));
if (embedded.length) p(`embedded part files: ${embedded.length} (${embedded.slice(0, 12).map((f) => f.name).join(', ')}${embedded.length > 12 ? ', …' : ''})`);

const { parts: flat } = flattenModel(doc, resolver);
const byId = new Map(flat.map((x) => [x.id, x]));
const proper = (x: PartInstance): PartInstance => {
  const { orthoError, det } = rotationError(x.matrix);
  return orthoError > 2e-3 && det > 0 ? { ...x, matrix: orthonormalize(x.matrix) } : x;
};
const blocks = Object.values(report.levels).flatMap((l) => l.issues.filter((i) => i.severity === 'block'));

// ---------- L1
const l1 = blocks.filter((i) => i.level === 'L1');
if (l1.length) p(`\n## L1 (${l1.length} blocking)`);
for (const i of l1.filter((x) => x.code === 'unresolved')) {
  const name = i.message.match(/unresolved file (\S+)/)?.[1] ?? '?';
  const inModel = [...doc.files.keys()].some((k) => k.toLowerCase() === name.toLowerCase());
  p(`- unresolved ${name}: in model file ${inModel ? 'yes' : 'no'}; ${i.message}`);
}
for (const i of l1.filter((x) => x.code === 'color')) p(`- ${i.message}; parts: ${[...new Set((i.parts ?? []).map((r) => r.part))].join(', ')}`);
const rot = new Map<string, { n: number; i: Issue; m: Mat }>();
for (const i of l1.filter((x) => x.code === 'rotation' || x.code === 'mirrored' || x.code === 'duplicate')) {
  const r = i.parts?.[0];
  const inst = r ? byId.get(r.id) : undefined;
  const k = `${i.code}|${r?.part}|${i.message.replace(/line \d+/g, '')}`;
  const e = rot.get(k);
  if (e) e.n++;
  else rot.set(k, { n: 1, i, m: inst?.matrix ?? ([] as unknown as Mat) });
}
for (const { n, i, m } of rot.values()) {
  const r = i.parts![0];
  let geom = '';
  if (m.length >= 12) {
    // LDraw a..i: columns of the 3x3 are the part's local axes in the parent
    const M = [m[3], m[4], m[5], m[6], m[7], m[8], m[9], m[10], m[11]];
    const col = (c: number) => [M[c], M[3 + c], M[6 + c]];
    const len = [0, 1, 2].map((c) => Math.hypot(...col(c)));
    const dot = (a: number, b: number) => col(a).reduce((s, v, k) => s + v * col(b)[k], 0) / (len[a] * len[b] || 1);
    geom = `axis lengths ${len.map(f3).join(' / ')}, axis cosines ${[dot(0, 1), dot(0, 2), dot(1, 2)].map(f3).join(' / ')}`;
  }
  const inst = byId.get(r.id);
  p(`- ${i.code} ×${n}: ${r.part} "${desc(r.part)}" (${origin(r.part)}; first at line ${r.line} of ${r.file}${inst && inst.path.length > 1 ? `, via ${inst.path.slice(1).join(' > ')}` : ''}): ${geom}`);
}

// ---------- L2
const l2 = blocks.filter((i) => i.level === 'L2');
if (l2.length) p(`\n## L2 (${l2.length} blocking)`);
const store = new MeshStore(resolver, 0.5);
const raw = new MeshStore(resolver, 0);
for (const i of l2) {
  const [ra, rb] = i.parts ?? [];
  const a = ra && byId.get(ra.id);
  const b = rb && byId.get(rb.id);
  if (!a || !b) {
    p(`- ${i.message}`);
    continue;
  }
  const [ba, bb] = partBounds(raw, [proper(a), proper(b)]);
  const ov = [0, 1, 2].map((k) => Math.min(ba.max[k], bb.max[k]) - Math.max(ba.min[k], bb.min[k]));
  const clears = i.message.match(/\[clears at inset ([^\]]+)\]/)?.[1] ?? '?';
  const sameFile = a.file === b.file ? 'same file' : 'different files';
  p(`- ${a.part} "${desc(a.part)}" (${origin(a.part)}, line ${a.line} of ${a.file}) × ${b.part} "${desc(b.part)}" (${origin(b.part)}, line ${b.line} of ${b.file}); ${sameFile}; clears at inset ${clears}; box overlap ${ov.map((v) => v.toFixed(1)).join(' × ')} LDU`);
}

// ---------- L3
const l3 = blocks.filter((i) => i.level === 'L3');
if (l3.length) p(`\n## L3 (${l3.length} blocking groups)`);
const cm = new ConnectionModel(resolver, shadow);
const files = modelFiles(doc, resolver);
const seenGroup = new Map<string, number>();
let g = 0;
for (const i of l3) {
  g++;
  const f = files.find((x) => x.name === i.model) ?? files.find((x) => x.name === doc.main)!;
  const own = flattenModel(doc, resolver, f.name).parts.filter((x) => x.origin !== 'missing').map(proper);
  const idx = new Map(own.map((x, k) => [x.id, k]));
  const group = (i.parts ?? []).map((r) => idx.get(r.id)).filter((k): k is number => k != null);
  const key = group.map((k) => `${own[k].file}:${own[k].line}`).sort().join(',');
  const dup = seenGroup.get(key);
  if (dup) {
    p(`- #${g} ${i.model}: same parts as #${dup} (${group.length} parts)`);
    continue;
  }
  seenGroup.set(key, g);
  const inGroup = new Set(group);
  const bounds = partBounds(raw, own);
  // gap: smallest mesh distance from any group part to any part outside it (≤ 16 LDU)
  let gap = Infinity;
  let gapPair = '';
  const near: number[] = [];
  for (const k of group) {
    for (let j = 0; j < own.length; j++) {
      if (inGroup.has(j)) continue;
      const A = bounds[k];
      const B = bounds[j];
      const apart = Math.max(...[0, 1, 2].map((d) => Math.max(A.min[d] - B.max[d], B.min[d] - A.max[d])));
      if (apart > 16) continue;
      near.push(j);
      const ma = raw.contact(own[k].part);
      const mb = raw.contact(own[j].part);
      if (!ma || !mb) continue;
      const m = relativeMatrix(own[k].matrix, own[j].matrix);
      let d: number;
      if (ma.bvh.intersectsGeometry(mb.geometry, m)) d = 0;
      else {
        const t = { point: new Vector3(), distance: Infinity, faceIndex: 0 };
        const hit = ma.bvh.closestPointToGeometry(mb.geometry, m, t, { point: new Vector3(), distance: 0, faceIndex: 0 }, 0, 16);
        d = hit ? t.distance : Infinity;
      }
      if (d < gap) {
        gap = d;
        gapPair = `${own[k].part} line ${own[k].line} ↔ ${own[j].part} "${desc(own[j].part)}" line ${own[j].line}`;
      }
    }
  }
  // snap data and the nearest non-connecting snap pair
  const snapsOf = (k: number) =>
    placeSnaps(cm.snaps(own[k].part), own[k].matrix).map((s) => ({
      part: k,
      snap: s,
      total: s.secs.reduce((t, x) => t + x.length, 0),
      start: [s.origin[0] + s.axis[0] * s.t0, s.origin[1] + s.axis[1] * s.t0, s.origin[2] + s.axis[2] * s.t0] as [number, number, number],
    }));
  const noData = group.filter((k) => snapsOf(k).every((s) => s.snap.kind === 'gen'));
  let best: { score: number; text: string } | null = null;
  const nearSet = [...new Set(near)];
  for (const k of group) {
    const sa = snapsOf(k);
    for (const j of nearSet) {
      for (const x of sa) {
        for (const y of snapsOf(j)) {
          if (x.snap.kind === 'gen' || y.snap.kind === 'gen') continue;
          const c = x.snap.axis[0] * y.snap.axis[0] + x.snap.axis[1] * y.snap.axis[1] + x.snap.axis[2] * y.snap.axis[2];
          const d = [y.start[0] - x.start[0], y.start[1] - x.start[1], y.start[2] - x.start[2]];
          const along = d[0] * x.snap.axis[0] + d[1] * x.snap.axis[1] + d[2] * x.snap.axis[2];
          // the smaller of the offsets from either axis, as snapsConnect counts it (J17b)
          const latFrom = ({ snap: { axis } }: typeof x) => {
            const t = d[0] * axis[0] + d[1] * axis[1] + d[2] * axis[2];
            return Math.hypot(d[0] - t * axis[0], d[1] - t * axis[1], d[2] - t * axis[2]);
          };
          const lat = Math.min(latFrom(x), latFrom(y));
          const dir = Math.sign(c);
          const [y0, y1] = [along, along + dir * y.total].sort((u, v) => u - v);
          const overlap = Math.min(x.total, y1) - Math.max(0, y0);
          const score = lat + Math.max(0, -overlap) + (1 - Math.abs(c)) * 20 + (x.snap.gender === y.snap.gender && x.snap.kind !== 'fgr' ? 8 : 0);
          if (best && score >= best.score) continue;
          const why: string[] = [];
          if (x.snap.gender === y.snap.gender && !(x.snap.kind === 'fgr' && y.snap.kind === 'fgr')) why.push(`same gender ${x.snap.gender}`);
          if (Math.abs(c) < DEFAULT_L3.parallel) why.push(`|cos| ${Math.abs(c).toFixed(3)}`);
          if (lat > DEFAULT_L3.lateral) why.push(`lateral ${lat.toFixed(2)}`);
          if (overlap < DEFAULT_L3.overlap) why.push(`axial overlap ${overlap.toFixed(2)}`);
          if (!why.length && !snapsConnect(x, y, DEFAULT_L3)) why.push('section shapes/radii incompatible');
          const secs = (s: typeof x) => `${s.snap.kind}${s.snap.gender} ${s.snap.secs.map((q) => `${q.shape}${q.radius}x${q.length}`).join(' ')}`;
          best = { score, text: `${own[k].part} [${secs(x)}] ↔ ${own[j].part} line ${own[j].line} [${secs(y)}]: ${why.join(', ') || 'would connect'}` };
        }
      }
    }
  }
  const tops = new Set(group.map((k) => own[k].topLine));
  const instParts = own.filter((x) => x.path.length > 1 && tops.has(x.topLine)).length;
  const cascade = group.every((k) => own[k].path.length > 1) && instParts > group.length ? `; group is ${group.length} of the ${instParts} parts of the submodel instance(s) at root line ${[...tops].slice(0, 4).join(', ')}` : '';
  const names = [...new Map(group.map((k) => [own[k].part, desc(own[k].part)]))].slice(0, 5).map(([q, d]) => `${q} "${d}"`).join(', ');
  const sub = [...new Set(group.map((k) => own[k].path.slice(1).join(' > ') || '(root)'))].slice(0, 3).join('; ');
  p(
    `- #${g} ${i.model}: ${group.length} parts (${names}${group.length > 5 ? ', …' : ''}); in ${sub}; no snap data: ${noData.length}/${group.length}${noData.length ? ` (${[...new Set(noData.map((k) => own[k].part))].slice(0, 5).join(', ')})` : ''}; gap to rest ${gap === Infinity ? '>16' : gap.toFixed(2)} LDU${gapPair ? ` (${gapPair})` : ''}; nearest snap pair: ${best?.text ?? 'none within 16 LDU'}${cascade}`,
  );
}
console.log(out.join('\n'));
