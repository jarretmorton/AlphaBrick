/**
 * Builds packed perf fixtures with real LDraw parts, for measuring open time
 * (plan Section 11: a model opens on the phone in ≤3 s).
 *
 *   NODE_USE_ENV_PROXY=1 node scripts/make-fixtures.ts [--base <url>]
 *
 * The models are synthetic (generated here, not physically valid): a
 * SPIKE-rover-sized Technic model and a 1,500-part stress model. Parts are
 * fetched from an LDraw library mirror and written in packed form (colour
 * preamble, model files, then every part, subpart and primitive) to
 * test-fixtures/packed/, which is gitignored: LDraw library data is never
 * committed (plan Section 5). Library: LDraw, CC BY 4.0.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { HttpSource, parseLDraw, Resolver } from '@alphabrick/core';

const args = process.argv.slice(2);
const base = args.includes('--base') ? args[args.indexOf('--base') + 1] : 'https://raw.githubusercontent.com/gkjohnson/ldraw-parts-library/master/complete/ldraw/';
const outDir = new URL('../test-fixtures/packed/', import.meta.url);

type Rot = number[]; // 9 numbers, row-major
const I: Rot = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const RY: Rot = [0, 0, 1, 0, 1, 0, -1, 0, 0]; // 90° about Y
const RZ: Rot = [0, -1, 0, 1, 0, 0, 0, 0, 1]; // 90° about Z
const RX: Rot = [1, 0, 0, 0, 0, -1, 0, 1, 0]; // 90° about X
const line = (c: number, x: number, y: number, z: number, r: Rot, part: string) => `1 ${c} ${x} ${y} ${z} ${r.join(' ')} ${part}`;

function header(name: string, title: string) {
  return [`0 FILE ${name}`, `0 ${title}`, `0 Name: ${name}`, '0 Author: AlphaBrick app fixtures (synthetic, generated)', '0 !LDRAW_ORG Model', ''];
}

/** ~200 parts, laid out roughly like the SPIKE rover; for timing, not a buildable model. */
function roverLike(): string {
  const main = header('rover-like.ldr', 'Rover-like Technic model (synthetic perf fixture)');
  const L: string[] = [];
  // step 1: chassis rails and cross beams
  for (const x of [-70, 70]) for (const y of [0, 20]) L.push(line(0, x, y, 0, RY, '32525.dat'));
  for (const z of [-100, -40, 40, 100]) L.push(line(72, 0, 40, z, I, '32524.dat'));
  for (const z of [-80, 80]) for (const x of [-70, 70]) L.push(line(0, x, -20, z, I, '32526.dat'));
  L.push('0 STEP');
  // step 2: pins along the rails
  for (const x of [-70, 70]) for (let z = -100; z <= 100; z += 20) L.push(line(0, x + (x > 0 ? 10 : -10), 10, z, RZ, '2780.dat'));
  for (const z of [-100, -40, 40, 100]) for (const x of [-60, -20, 20, 60]) L.push(line(1, x, 50, z, I, '6558.dat'));
  L.push('0 STEP');
  // step 3: frames and the hub
  L.push(line(15, 0, -30, 0, I, '64179.dat'));
  L.push(line(15, 0, -60, 0, I, '45601.dat'));
  for (const x of [-30, 30]) L.push(line(72, x, -40, -60, RY, '32523.dat'));
  L.push('0 STEP');
  // step 4: two drive units
  L.push(line(16, -110, 0, 0, I, 'drive.ldr'));
  L.push(line(16, 110, 0, 0, [-1, 0, 0, 0, 1, 0, 0, 0, -1], 'drive.ldr'));
  L.push('0 STEP');
  // step 5: front sensor bar and the rear sensor
  L.push(line(16, 0, -20, -140, I, 'sensor-bar.ldr'));
  L.push(line(15, 0, -20, 140, [-1, 0, 0, 0, 1, 0, 0, 0, -1], '37316.dat'));
  L.push(line(15, 0, 60, -60, RX, '37308.dat'));
  for (let i = 0; i < 6; i++) L.push(line(4, -50 + i * 20, -20, 120, I, '43093.dat'));
  L.push('0 STEP');
  // step 6: caster and trim
  L.push(line(71, 0, 70, 120, I, '3648.dat'));
  for (let i = 0; i < 8; i++) L.push(line(72, -70 + i * 20, -10, -120, I, '3713.dat'));
  for (let i = 0; i < 10; i++) L.push(line(0, -90 + i * 20, 60, 0, RY, '32123.dat'));
  for (let i = 0; i < 12; i++) L.push(line(71, -110 + i * 20, -40, 60, RZ, '4519.dat'));
  L.push('0 STEP');

  const drive = header('drive.ldr', 'Drive unit');
  drive.push(line(15, 0, 0, 0, RZ, '54675.dat'), '0 STEP');
  drive.push(line(72, -30, 0, 0, RZ, '3706.dat'), line(0, -40, 0, 0, RZ, '3713.dat'), '0 STEP');
  drive.push(line(71, -60, 0, 0, RZ, '56145.dat'), line(0, -60, 0, 0, RZ, '41897.dat'), '0 STEP');
  for (let i = 0; i < 10; i++) drive.push(line(0, 10, -30 + (i % 5) * 20, i < 5 ? -40 : 40, I, '2780.dat'));
  drive.push(line(72, 20, -40, 0, RY, '32524.dat'), line(72, 20, 40, 0, RY, '32524.dat'), '0 STEP');

  const bar = header('sensor-bar.ldr', 'Front sensor bar');
  bar.push(line(0, 0, 0, 0, I, '40490.dat'), line(0, 0, 20, 0, I, '40490.dat'), '0 STEP');
  for (let i = 0; i < 9; i++) bar.push(line(1, -80 + i * 20, 10, 0, RX, '6558.dat'));
  bar.push('0 STEP');
  bar.push(line(15, -60, -20, -20, [0.866, 0, 0.5, 0, 1, 0, -0.5, 0, 0.866], '37316.dat'));
  bar.push(line(15, 60, -20, -20, [0.866, 0, -0.5, 0, 1, 0, 0.5, 0, 0.866], '37316.dat'), '0 STEP');
  return [...main, ...L, '0 NOFILE', ...drive, '0 NOFILE', ...bar, '0 NOFILE'].join('\n') + '\n';
}

/** 1,500 parts of 25 kinds in 25 steps: an upper bound for the rover-scale models v1 targets. */
function stress(): string {
  const kinds = ['3001', '3003', '3020', '3023', '3068b', '3024', '32523', '32524', '32525', '32316', '40490', '2780', '6558', '3705', '3706', '3713', '43093', '32062', '64179', '32140', '32526', '3647', '3648', '32270', '87083'];
  const colours = [0, 1, 2, 4, 14, 15, 25, 71, 72, 19, 70, 27, 73, 320, 47];
  const L = header('stress-1500.ldr', 'Stress model, 1,500 parts (synthetic perf fixture)');
  let n = 0;
  for (let y = 0; y < 10; y++)
    for (let z = 0; z < 10; z++)
      for (let x = 0; x < 15; x++) {
        const k = kinds[(x * 7 + y * 3 + z * 11) % kinds.length];
        const c = colours[(x + y * 2 + z * 5) % colours.length];
        L.push(line(c, x * 80 - 560, -y * 48, z * 80 - 360, (x + z) % 2 ? RY : I, `${k}.dat`));
        if (++n % 60 === 0) L.push('0 STEP');
      }
  return [...L, '0 NOFILE'].join('\n') + '\n';
}

async function pack(name: string, modelText: string, ldconfig: string) {
  const t0 = performance.now();
  const doc = parseLDraw(modelText, name);
  const resolver = new Resolver([new HttpSource(base, 'official')], doc);
  const { missing } = await resolver.loadTree(doc.main, 24);
  if (missing.size) console.warn(`${name}: missing ${[...missing.keys()].join(', ')}`);
  // every library file the model needs, by its resolved path (parts/..., p/...)
  const files = new Map<string, string>();
  const visit = (n: string) => {
    const r = resolver.get(n);
    if (!r || r.origin === 'inline' || files.has(r.path)) return;
    files.set(r.path, r.file.source.replace(/^0 FILE .*\n/, ''));
    for (const ref of r.file.refs) visit(ref.file);
  };
  for (const f of doc.files.values()) for (const ref of f.refs) visit(ref.file);
  const out = [
    '0 AlphaBrick packed fixture. Parts: LDraw library (CC BY 4.0), https://www.ldraw.org',
    ...ldconfig.split(/\r?\n/).filter((l) => /^0\s+!COLOUR\b/.test(l.trim())),
    modelText.trimEnd(),
    ...[...files].map(([path, text]) => `0 FILE ${path}\n${text.trimEnd()}\n0 NOFILE`),
  ].join('\n') + '\n';
  mkdirSync(outDir, { recursive: true });
  const path = new URL(`${name.replace(/\.ldr$/, '')}.mpd`, outDir);
  writeFileSync(path, out);
  console.log(`${name}: ${files.size} library files, ${(out.length / 1024).toFixed(0)} KB, ${((performance.now() - t0) / 1000).toFixed(1)} s → ${path.pathname}`);
}

const ldconfig = await new HttpSource(base).read('LDConfig.ldr');
if (!ldconfig) throw new Error(`LDConfig.ldr not found at ${base}`);
await pack('rover-like.ldr', roverLike(), ldconfig);
await pack('stress-1500.ldr', stress(), ldconfig);
