/**
 * The checker's connection model agrees with lane C's golden files
 * (connections/spike/expected/*.json): every SNAP_CYL at the same origin,
 * on the same axis line, with the same gender, one to one. Golden axes are
 * the snap's local +Y; ours point the way sections extend (local -Y), so
 * axes are compared as lines. Runs where the LDraw and Shadow libraries are
 * present (the calibrate Action).
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ConnectionModel, parseLDraw, Resolver } from '@alphabrick/core';
import { cachePaths, defaultLibrarySources, defaultShadowLibrary } from '@alphabrick/core/node';

const haveLibrary = existsSync(join(cachePaths().ldraw, 'parts')) || !!process.env.ALPHABRICK_LIBRARY_URL;
const haveShadow = existsSync(join(cachePaths().shadow, 'parts')) || !!process.env.ALPHABRICK_SHADOW_URL;
const dir = new URL('../../connections/spike/expected/', import.meta.url);
const golden = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json')) : [];

interface GoldenSnap {
  kind: string;
  gender: string | null;
  pos: number[];
  axis: number[];
}

describe.skipIf(!haveLibrary || !haveShadow || !golden.length)('SPIKE golden connection files', () => {
  const doc = parseLDraw('0 golden\n', 'golden.ldr');
  const resolver = new Resolver(defaultLibrarySources(), doc, { libraryFirst: true });
  const cm = new ConnectionModel(resolver, defaultShadowLibrary());

  for (const file of golden) {
    it(file.replace('.json', ''), async () => {
      const g = JSON.parse(readFileSync(new URL(file, dir), 'utf8')) as { part: string; snaps: GoldenSnap[] };
      await resolver.resolve(g.part);
      await resolver.loadTree(g.part);
      await cm.preload(g.part);
      const want = g.snaps.filter((s) => s.kind === 'SNAP_CYL');
      const have = cm.snaps(g.part).filter((s) => s.kind === 'cyl');
      const left = [...have];
      const unmatched: string[] = [];
      for (const w of want) {
        const n = Math.hypot(w.axis[0], w.axis[1], w.axis[2]) || 1;
        const i = left.findIndex(
          (h) =>
            Math.hypot(h.origin[0] - w.pos[0], h.origin[1] - w.pos[1], h.origin[2] - w.pos[2]) < 0.01 &&
            Math.abs(h.axis[0] * w.axis[0] + h.axis[1] * w.axis[1] + h.axis[2] * w.axis[2]) / n > 0.999 &&
            (!w.gender || h.gender === w.gender.toUpperCase()),
        );
        if (i < 0) unmatched.push(`${w.gender} at ${w.pos.join(' ')}`);
        else left.splice(i, 1);
      }
      const tree = (n: string, depth = 0): string[] => {
        const r = resolver.get(n);
        if (!r || depth > 2) return [];
        return [...new Set(r.file.refs.map((x) => x.file))].filter((f) => !f.includes('/')).flatMap((f) => [`${'  '.repeat(depth)}${f}`, ...tree(f, depth + 1)]);
      };
      expect(unmatched, `subfiles of ${g.part}:\n${tree(g.part).join('\n')}`).toEqual([]);
      expect(left.map((h) => `${h.gender} at ${h.origin.join(' ')} (${h.source})`), `subfiles of ${g.part}:\n${tree(g.part).join('\n')}`).toEqual([]);
    });
  }
});
