/**
 * Checker calibration (Plan Section 8): real set models from the LDraw OMR must
 * pass L1–L3 with 0 blocking failures. Runs the checker on every set in
 * scripts/omr-sets.json at one or more insets and writes tests/calibration/report.json.
 *
 * Usage: node scripts/calibrate.ts [--inset 0.5[,0.75,...]] [--only 8860-1] [--out tests/calibration/report.json]
 * Needs: scripts/fetch-omr.ts, and either fetch-ldraw + fetch-shadow or
 * ALPHABRICK_LIBRARY_URL / ALPHABRICK_SHADOW_URL for lazily fetched files.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { parseLDraw, Resolver } from '@alphabrick/core';
import { defaultLibrarySources, defaultShadowLibrary, readLDConfig } from '@alphabrick/core/node';
import { checkModel, type CheckReport } from '@alphabrick/check';
import { arg } from './lib.ts';
import { omrPath, omrSets } from './fetch-omr.ts';

const insets = (arg('inset') ?? '0.5').split(',').map(Number);
const only = arg('only')?.split(',');
const out = arg('out') ?? 'tests/calibration/report.json';
const ldconfig = readLDConfig();
const libColours = ldconfig ? parseLDraw(ldconfig).colours : new Map();

const results: Record<string, unknown>[] = [];
for (const s of omrSets()) {
  if (only && !only.includes(s.set)) continue;
  const path = omrPath(s);
  if (!existsSync(path)) {
    results.push({ set: s.set, title: s.title, error: `not fetched: ${path}` });
    continue;
  }
  for (const inset of insets) {
    const doc = parseLDraw(readFileSync(path, 'utf8'), s.file);
    // resolve parts from the current library: packed files embed old part versions.
    // Sets marked embedded are checked as `brick check` does, embedded copies first.
    const resolver = new Resolver(defaultLibrarySources(), doc, { libraryFirst: !s.embedded && !process.argv.includes('--packed-parts') });
    const shadow = defaultShadowLibrary();
    const colours = libColours.size ? new Set<number>([...libColours.keys(), ...doc.colours.keys()]) : new Set<number>();
    const clearance = process.argv.includes('--clearance') ? [0.75, 1, 1.25, 1.5, 2, 2.5, 3, 4] : undefined;
    const r: CheckReport = await checkModel(doc, resolver, shadow, { inset, colours, label: s.file, clearance });
    const byCode: Record<string, number> = {};
    for (const l of Object.values(r.levels)) for (const i of l.issues) byCode[`${i.level}:${i.code}:${i.severity}`] = (byCode[`${i.level}:${i.code}:${i.severity}`] ?? 0) + 1;
    const row = {
      set: s.set,
      title: s.title,
      technic: !!s.technic,
      inset,
      pass: r.summary.pass,
      blocking: r.summary.blocking,
      parts: r.summary.parts,
      ms: r.summary.ms,
      levels: Object.fromEntries(Object.entries(r.levels).map(([k, v]) => [k, v.status])),
      byCode,
      l2: r.levels.L2.stats,
      l3: r.levels.L3.stats,
      blockingIssues: Object.values(r.levels).flatMap((l) => l.issues.filter((i) => i.severity === 'block').map((i) => i.message)).slice(0, 60),
      warnings: Object.values(r.levels).flatMap((l) => l.issues.filter((i) => i.severity === 'warn').map((i) => i.message)).slice(0, 20),
      // every embedded part matched to an official one, or left without connection data
      embedded: r.levels.L3.issues.filter((i) => i.code.startsWith('embedded-')).map((i) => i.message),
    };
    results.push(row);
    console.log(`${s.set.padEnd(9)} inset ${inset}: ${r.summary.pass ? 'PASS' : 'FAIL'} blocking ${r.summary.blocking} parts ${r.summary.parts} ${r.summary.ms} ms ${JSON.stringify(byCode)}`);
  }
}
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify({ generated: new Date().toISOString(), results }, null, 2) + '\n');
