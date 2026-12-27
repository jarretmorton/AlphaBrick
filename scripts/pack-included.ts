/**
 * The model that comes with the app (app/models/alphy) with the LDraw parts it
 * uses, written into the built site as models/alphy.mpd. Run by the deploy
 * workflow; LDraw files (CC BY 4.0, LDraw.org) stay out of git. Without this file the
 * app reads the parts one by one from its LDraw mirror instead.
 * Reads the library fetched by `npm run fetch:ldraw` where there is one, and
 * the mirror for the rest.
 * Usage: node scripts/pack-included.ts [--out app/dist/models/alphy.mpd]
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { HttpSource, parseLDraw, Resolver } from '@alphabrick/core';
import { DirSource } from '../packages/core/src/node.ts';
import { pack } from '../packages/cli/src/commands/pack.ts';
import { LIBRARY_BASE } from '../app/src/lib/library.ts';
import { arg, paths } from './lib.ts';

const out = arg('out') ?? 'app/dist/models/alphy.mpd';
const mirror = new HttpSource(LIBRARY_BASE);
const local = existsSync(join(paths.ldraw, 'parts')) ? new DirSource(paths.ldraw) : null;

const doc = parseLDraw(readFileSync('app/models/alphy/model.mpd', 'utf8'), 'model.mpd');
const config = (await local?.read('LDConfig.ldr')) ?? (await mirror.read('LDConfig.ldr'));
if (!config) throw new Error('LDConfig.ldr not found');
const resolver = new Resolver(local ? [local, mirror] : [mirror], doc);
const { text, missing, files } = await pack(doc, resolver, parseLDraw(config, 'LDConfig.ldr').colors);
if (missing.length) {
  console.error(`missing parts: ${missing.join(', ')}`);
  process.exit(1);
}
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, text);
console.log(`${out}: ${files} files, ${(text.length / 1024).toFixed(0)} KB`);
