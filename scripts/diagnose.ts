/**
 * Read-only diagnostics that need the real data (run by the diagnose Action).
 *
 *   node scripts/diagnose.ts pool <set>        Rebrickable inventory of a set, step by step
 *   node scripts/diagnose.ts part <num>...     Rebrickable rows for parts (parts, elements, inventories, colours)
 *   node scripts/diagnose.ts ldraw <regex>     official library files whose name or description matches
 *   node scripts/diagnose.ts spike             connections/spike golden files vs the current libraries
 *   node scripts/diagnose.ts grip <set>        OMR set: where held parts sit relative to each 3820 hand clip
 *   node scripts/diagnose.ts cat <file>...     official library files, whole (parts/, parts/s/, p/)
 *   node scripts/diagnose.ts snaps <part>...   a part's snaps (Shadow plus data/shadow-extra) and mesh bounds
 *   node scripts/diagnose.ts pair <set|file> <line>...  OMR set or model file: world snaps of the parts placed at those lines
 *   node scripts/diagnose.ts lines <set|file> <from>-<to>...  OMR set or model file: raw lines, numbered
 *   node scripts/diagnose.ts grep <set|file> <regex>  OMR set or model file: matching lines, numbered (first 200)
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { apply, applyDir, ConnectionModel, dot, flattenModel, invert, len, parseLDraw, placeSnaps, Resolver, sub } from '@alphabrick/core';
import { partDescription } from '@alphabrick/check';
import { omrPath, omrSets } from './fetch-omr.ts';
import { cachePaths, defaultLibrarySources, defaultShadowLibrary } from '@alphabrick/core/node';
import { mapper, poolData, scanTable, setInventory, table } from '../packages/cli/src/rebrickable.ts';

const [mode, ...rest] = process.argv.slice(2);
const out: string[] = [];
const p = (s = '') => out.push(s);
const r3 = (v: number[]) => v.map((x) => x.toFixed(3)).join(' ');

if (mode === 'pool') {
  const set = rest[0];
  const inv = table('inventories') ?? [];
  const mine = inv.filter((r) => r.set_num === set);
  p(`# pool ${set}`);
  p(`inventories rows for ${set}: ${JSON.stringify(mine)}`);
  const ids = new Set(mine.map((r) => r.id));
  const perInv = new Map<string, number>();
  const colours = new Map<string, number>();
  let sample: string[] = [];
  scanTable('inventory_parts', (r, col) => {
    const id = r[col('inventory_id')];
    if (!ids.has(id)) return;
    perInv.set(id, (perInv.get(id) ?? 0) + 1);
    colours.set(r[col('color_id')], (colours.get(r[col('color_id')]) ?? 0) + Number(r[col('quantity')]));
    if (sample.length < 12) sample.push(r.join(','));
  });
  p(`inventory_parts rows per inventory id: ${JSON.stringify([...perInv])}`);
  p(`quantity by colour id: ${JSON.stringify([...colours])}`);
  p(`sample rows:\n  ${sample.join('\n  ')}`);
  const subs = (table('inventory_sets') ?? []).filter((r) => ids.has(r.inventory_id));
  const figs = (table('inventory_minifigs') ?? []).filter((r) => ids.has(r.inventory_id));
  p(`inventory_sets: ${JSON.stringify(subs)}`);
  p(`inventory_minifigs: ${JSON.stringify(figs)}`);
  const rows = setInventory(set) ?? [];
  p(`setInventory(): ${rows.length} rows, ${rows.reduce((n, r) => n + r.quantity, 0)} parts; first: ${JSON.stringify(rows.slice(0, 5))}`);
  const bySource = new Map<string, number>();
  for (const r of rows) bySource.set(r.source, (bySource.get(r.source) ?? 0) + 1);
  p(`setInventory() rows by source: ${JSON.stringify([...bySource])}`);
  const probe = new Set(['2780', '32316', '54696', '45601', '39367pat0002', '54675']);
  p(`setInventory() probe rows: ${JSON.stringify(rows.filter((r) => probe.has(r.part)))}`);
  p(`setInventory() all keys: ${rows.map((r) => `${r.part}|${r.color}`).join(' ')}`);
  const pool = poolData([set]);
  p(`poolData(): ${pool ? pool.counts.size : 'undefined'} keys; first: ${JSON.stringify([...(pool?.counts ?? [])].slice(0, 8))}`);
  const m = mapper();
  for (const [ld, c] of [['2780.dat', 0], ['32316.dat', 71], ['54696.dat', 15], ['45601.dat', 15], ['39367p02.dat', 71], ['54675.dat', 71]] as const) {
    p(`mapper ${ld} c${c} -> ${m.part(ld)} c${m.colour(c)}; pool count ${pool?.counts.get(`${m.part(ld)}|${m.colour(c)}`) ?? 0}`);
  }
} else if (mode === 'part') {
  const want = new Set(rest);
  p(`# part ${rest.join(' ')}`);
  scanTable('parts', (r, col) => want.has(r[col('part_num')]) && p(`parts: ${r.join(',')}`));
  scanTable('part_relationships', (r, col) => (want.has(r[col('child_part_num')]) || want.has(r[col('parent_part_num')])) && p(`part_relationships: ${r.join(',')}`));
  const byColour = new Map<string, number>();
  scanTable('elements', (r, col) => {
    if (!want.has(r[col('part_num')])) return;
    const k = `${r[col('part_num')]} c${r[col('color_id')]}`;
    byColour.set(`elements ${k}`, (byColour.get(`elements ${k}`) ?? 0) + 1);
  });
  scanTable('inventory_parts', (r, col) => {
    if (!want.has(r[col('part_num')])) return;
    const k = `inventory_parts ${r[col('part_num')]} c${r[col('color_id')]}`;
    byColour.set(k, (byColour.get(k) ?? 0) + 1);
  });
  for (const [k, n] of byColour) p(`${k}: ${n} rows`);
  const colours = new Set([...byColour.keys()].map((k) => k.split(' c')[1]));
  scanTable('colors', (r, col) => colours.has(r[col('id')]) && p(`colors: ${r.join(',')}`));
  const map = JSON.parse(readFileSync(new URL('../data/part-map.json', import.meta.url), 'utf8'));
  for (const [ld, rb] of Object.entries(map.parts as Record<string, string[]>)) if (rb.some((x) => want.has(x)) || want.has(ld.replace(/\.dat$/, ''))) p(`part-map: ${ld} -> ${rb.join(' ')}`);
} else if (mode === 'ldraw') {
  const re = new RegExp(rest.join(' '), 'i');
  const dir = join(cachePaths().ldraw, 'parts');
  p(`# ldraw /${re.source}/ in ${dir}`);
  const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.dat')) : [];
  for (const f of files) {
    const head = readFileSync(join(dir, f), 'utf8').split(/\r?\n/, 12);
    const desc = head[0]?.replace(/^0\s+/, '') ?? '';
    if (!re.test(f) && !re.test(desc)) continue;
    const moved = head.find((l) => /^1 /.test(l)) && /Moved to/i.test(desc) ? ` -> ${head.find((l) => /^1 /.test(l))!.split(/\s+/).pop()}` : '';
    const upd = head.find((l) => /!LDRAW_ORG/.test(l)) ?? '';
    p(`${f}: ${desc}${moved} [${upd.replace(/^0 !LDRAW_ORG /, '')}]`);
  }
} else if (mode === 'spike') {
  const dir = new URL('../connections/spike/expected/', import.meta.url);
  const resolver = new Resolver(defaultLibrarySources(), parseLDraw('0 x\n', 'x.ldr'), { libraryFirst: true });
  const cm = new ConnectionModel(resolver, defaultShadowLibrary());
  p('# connections/spike golden files vs the current official library and Shadow library');
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.json'))) {
    const g = JSON.parse(readFileSync(new URL(f, dir), 'utf8'));
    await resolver.loadTree(g.part);
    await cm.preload(g.part);
    const r = resolver.get(g.part);
    const hist = (r?.file.source ?? '').split(/\r?\n/).filter((l) => /^0 (!LDRAW_ORG|!HISTORY)/.test(l)).slice(-2).join(' | ');
    const want = g.snaps.filter((s: { kind: string }) => s.kind === 'SNAP_CYL');
    const have = cm.snaps(g.part).filter((s) => s.kind === 'cyl');
    const left = [...have];
    const miss: string[] = [];
    for (const w of want) {
      const n = Math.hypot(...(w.axis as [number, number, number])) || 1;
      const i = left.findIndex((h) => Math.hypot(h.origin[0] - w.pos[0], h.origin[1] - w.pos[1], h.origin[2] - w.pos[2]) < 0.01 && Math.abs(h.axis[0] * w.axis[0] + h.axis[1] * w.axis[1] + h.axis[2] * w.axis[2]) / n > 0.999 && (!w.gender || h.gender === String(w.gender).toUpperCase()));
      if (i < 0) miss.push(`${w.gender} ${w.id ?? ''} at ${w.pos.join(' ')}`);
      else left.splice(i, 1);
    }
    p(`${g.part}: golden ${want.length}, current ${have.length}, missing ${miss.length}, extra ${left.length}; origin ${r?.origin ?? 'missing'} ${r?.path ?? ''}; ${hist}`);
    for (const m of miss) p(`  missing ${m}`);
    for (const h of left) p(`  extra ${h.gender} at ${h.origin.map((v) => +v.toFixed(2)).join(' ')} (${h.source})`);
  }
} else if (mode === 'grip') {
  const set = omrSets().find((s) => s.set === rest[0]);
  if (!set || !existsSync(omrPath(set))) throw new Error(`OMR set ${rest[0]} not fetched`);
  const doc = parseLDraw(readFileSync(omrPath(set), 'utf8'), set.file);
  const resolver = new Resolver(defaultLibrarySources(), doc, { libraryFirst: true });
  for (const f of doc.files.keys()) await resolver.loadTree(f);
  const cm = new ConnectionModel(resolver, defaultShadowLibrary());
  const parts = flattenModel(doc, resolver).parts;
  await Promise.all([...new Set(parts.map((x) => x.part))].map((x) => cm.preload(x)));
  p(`# grip ${set.set}: parts held in 3820 hand clips (lateral = distance of the held snap's axis from the clip axis)`);
  for (const h of parts.filter((x) => x.part === '3820.dat')) {
    const clip = placeSnaps(cm.snaps('3820.dat'), h.matrix).find((s) => s.kind === 'clp');
    if (!clip) continue;
    const inv = invert(h.matrix);
    let best: { part: string; line: number; lat: number; cos: number; local: number[]; perp: number[] } | null = null;
    for (const q of parts) {
      if (q.id === h.id || len(sub(apply(q.matrix, 0, 0, 0), clip.origin)) > 60) continue;
      for (const s of placeSnaps(cm.snaps(q.part), q.matrix)) {
        if (s.kind !== 'cyl' || s.gender !== 'M') continue;
        const c = dot(s.axis, clip.axis);
        if (Math.abs(c) < 0.95) continue;
        // closest point of the held snap's axis line to the clip centre
        const d = sub(clip.origin, s.origin);
        const t = dot(d, s.axis);
        const pt = [s.origin[0] + s.axis[0] * t, s.origin[1] + s.axis[1] * t, s.origin[2] + s.axis[2] * t] as [number, number, number];
        const off = sub(pt, clip.origin);
        const along = dot(off, clip.axis);
        const perp = sub(off, [clip.axis[0] * along, clip.axis[1] * along, clip.axis[2] * along]);
        const lat = len(perp);
        if (lat > 3 || (best && lat >= best.lat)) continue;
        best = { part: q.part, line: q.line, lat, cos: c, local: [...apply(inv, ...pt)], perp: [...applyDir(inv, ...perp)] };
      }
    }
    if (best) p(`3820 line ${h.line} (${h.file}): ${best.part} line ${best.line} "${partDescription(resolver, best.part)}" lateral ${best.lat.toFixed(3)} |cos| ${Math.abs(best.cos).toFixed(4)}; held axis point in hand coords ${r3(best.local)}; offset in hand coords ${r3(best.perp)}`);
    else p(`3820 line ${h.line} (${h.file}): nothing held within 3 LDU`);
  }
} else if (mode === 'cat') {
  for (const name of rest) {
    const f = ['parts', 'p', 'parts/s', 'p/48', 'p/8'].map((d) => join(cachePaths().ldraw, d, name)).find((x) => existsSync(x));
    p(`# ${name}${f ? '' : ': not found'}`);
    if (f) p(readFileSync(f, 'utf8').trimEnd());
  }
} else if (mode === 'snaps') {
  const { MeshStore } = await import('@alphabrick/check');
  const resolver = new Resolver(defaultLibrarySources(), undefined, { libraryFirst: true });
  const cm = new ConnectionModel(resolver, defaultShadowLibrary());
  const store = new MeshStore(resolver, 0);
  for (const part of rest) {
    await resolver.loadTree(part);
    await cm.preload(part);
    const m = store.mesh(part);
    const lo = [Infinity, Infinity, Infinity];
    const hi = [-Infinity, -Infinity, -Infinity];
    if (m) for (let i = 0; i < m.positions.length; i += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], m.positions[i + k]); hi[k] = Math.max(hi[k], m.positions[i + k]); }
    p(`${part} "${partDescription(resolver, part)}": mesh bounds ${r3(lo)} .. ${r3(hi)}`);
    for (const s of cm.snaps(part)) p(`  ${snapLine(s)}`);
  }
} else if (mode === 'lines') {
  const [setId, ...ranges] = rest;
  const set = omrSets().find((s) => s.set === setId);
  const path = set ? omrPath(set) : setId;
  if (!existsSync(path)) p(`# ${setId}: model file not found`);
  else {
    const text = readFileSync(path, 'utf8').split(/\r?\n/);
    for (const r of ranges) {
      const [a, b = a] = r.split('-').map(Number);
      p(`# ${setId} lines ${a}-${b}`);
      for (let i = a; i <= Math.min(b, text.length); i++) p(`${i}: ${text[i - 1]}`);
    }
  }
} else if (mode === 'grep') {
  const [setId, ...words] = rest;
  const set = omrSets().find((s) => s.set === setId);
  const path = set ? omrPath(set) : setId;
  if (!existsSync(path)) p(`# ${setId}: model file not found`);
  else {
    const re = new RegExp(words.join(' '), 'i');
    const hits = readFileSync(path, 'utf8').split(/\r?\n/).map((l, i) => `${i + 1}: ${l}`).filter((l) => re.test(l));
    p(`# ${setId} /${re.source}/: ${hits.length} lines`);
    for (const l of hits.slice(0, 200)) p(l);
  }
} else if (mode === 'pair') {
  const [setId, ...lines] = rest;
  // an OMR set id, or a model file
  const set = omrSets().find((s) => s.set === setId);
  const path = set ? omrPath(set) : setId;
  if (!existsSync(path)) p(`# ${setId}: model file not found`);
  else {
    const doc = parseLDraw(readFileSync(path, 'utf8'), path);
    const resolver = new Resolver(defaultLibrarySources(), doc, { libraryFirst: !set?.embedded });
    for (const f of doc.files.values()) await resolver.loadTree(f.name).catch(() => undefined);
    const cm = new ConnectionModel(resolver, defaultShadowLibrary());
    const seen = new Set<string>();
    for (const q of flattenModel(doc, resolver).parts) {
      if (!lines.includes(String(q.line)) || seen.has(`${q.part}|${q.line}`)) continue;
      seen.add(`${q.part}|${q.line}`);
      await cm.preload(q.part);
      p(`${q.part} line ${q.line} (${q.file}) "${partDescription(resolver, q.part)}" origin ${r3([...apply(q.matrix, 0, 0, 0)])}`);
      for (const s of placeSnaps(cm.snaps(q.part), q.matrix)) p(`  ${snapLine(s)}`);
    }
  }
} else {
  p('usage: node scripts/diagnose.ts pool <set> | part <num>... | ldraw <regex> | spike | grip <set> | cat <file>... | snaps <part>... | pair <set> <line>...');
}

function snapLine(s: ReturnType<typeof placeSnaps>[number]): string {
  const secs = s.secs.map((q) => `${q.shape}${+q.radius.toFixed(2)}x${+q.length.toFixed(2)}`).join(' ');
  const start = [0, 1, 2].map((k) => s.origin[k] + s.axis[k] * s.t0);
  return `${s.kind}${s.gender ?? ''} [${secs}] start ${r3(start)} axis ${r3([...s.axis])}`;
}
console.log(out.join('\n'));
