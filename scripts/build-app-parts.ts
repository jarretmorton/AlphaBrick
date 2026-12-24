/**
 * Part files for the app that its public LDraw mirror lacks. The app draws
 * parts from a mirror (app/src/lib/library.ts LIBRARY_BASE) that trails the
 * official library: about one part in eight of data/part-index.json is
 * missing there, among them plate 1 x 2 (3023b) and the SPIKE wheel (39367).
 * This copies those, and every file they need that the mirror lacks too,
 * into the built site as ldraw/, with a list the app reads first.
 * Run by the deploy workflow; the files (CC BY 4.0, LDraw.org) stay out of git.
 * Reads the library fetched by `npm run fetch:ldraw`.
 * Usage: node scripts/build-app-parts.ts [--out app/dist/ldraw]
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { canonicalName, parseLDraw } from '@alphabrick/core';
import { LIBRARY_BASE } from '../app/src/lib/library.ts';
import { arg, paths } from './lib.ts';

const out = arg('out') ?? 'app/dist/ldraw';
if (!existsSync(join(paths.ldraw, 'parts'))) {
  console.error(`no LDraw library at ${paths.ldraw}: run npm run fetch:ldraw first`);
  process.exit(2);
}

/** Library files by lower-case path ("parts/s/3023s01.dat"). */
const files = new Map<string, string>();
for (const top of ['parts', 'p'])
  for (const f of readdirSync(join(paths.ldraw, top), { recursive: true, encoding: 'utf8' }))
    if (/\.dat$/i.test(f)) files.set(`${top}/${f.replace(/\\/g, '/').toLowerCase()}`, join(paths.ldraw, top, f));
const locate = (name: string) => [`parts/${name}`, `p/${name}`].find((p) => files.has(p));

async function onMirror(path: string): Promise<boolean> {
  for (let attempt = 0; ; attempt++) {
    try {
      const r = await fetch(LIBRARY_BASE + path.split('/').map(encodeURIComponent).join('/'), { method: 'HEAD' });
      if (r.ok) return true;
      if (r.status === 404) return false;
      throw new Error(`HTTP ${r.status}`);
    } catch (e) {
      if (attempt >= 4) throw new Error(`${path} on the mirror: ${(e as Error).message}`);
      await new Promise((r) => setTimeout(r, 500 * 2 ** attempt));
    }
  }
}

const index = Object.keys((JSON.parse(readFileSync('data/part-index.json', 'utf8')) as { parts: Record<string, unknown> }).parts);
const seen = new Set<string>();
const copied: string[] = [];
let frontier = index.map((id) => `${id}.dat`);
while (frontier.length) {
  const batch = [...new Set(frontier.map((n) => locate(n)).filter((p): p is string => !!p && !seen.has(p)))];
  frontier = [];
  for (const p of batch) seen.add(p);
  let i = 0;
  await Promise.all(
    Array.from({ length: 60 }, async () => {
      while (i < batch.length) {
        const p = batch[i++];
        if (await onMirror(p)) continue; // and so is everything it needs
        const text = readFileSync(files.get(p)!, 'latin1');
        mkdirSync(dirname(join(out, p)), { recursive: true });
        writeFileSync(join(out, p), text, 'latin1');
        copied.push(p);
        for (const f of parseLDraw(text).files.values()) for (const r of f.refs) frontier.push(canonicalName(r.file));
      }
    }),
  );
}
if (!copied.length) mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'index.json'), JSON.stringify(copied.sort()));
const kb = copied.reduce((n, p) => n + readFileSync(join(out, p)).length, 0) / 1024;
console.log(`${out}: ${copied.length} files the mirror lacks (${copied.filter((p) => /^parts\/[^/]+$/.test(p)).length} parts), ${(kb / 1024).toFixed(1)} MB`);
