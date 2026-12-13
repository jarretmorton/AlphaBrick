/**
 * L1 File: parses; every part resolves; colours exist; rotation matrices are
 * proper rotations; no duplicate part at the same place.
 */
import { flattenModel, rotationError, type LDrawDocument, type PartInstance, type Resolver } from '@alphabrick/core';
import type { Issue, PartRef } from './report.ts';

export const ref = (p: PartInstance): PartRef => ({ id: p.id, part: p.part, color: p.color, file: p.file, line: p.line });

export interface L1Options {
  /** Valid colour codes (from LDConfig). If empty, colour checks are skipped. */
  colours: Set<number>;
  /** Max |M^T M - I| element error that passes silently. */
  rotationTolerance?: number;
  /**
   * Max error that only warns (rounded rotations). Calibration: OMR set
   * 10174-1 has submodel placements written to 3 decimals with errors up to
   * 0.053, so 0.06 passes real sets while blocking scaling of ~3% or more.
   */
  rotationWarn?: number;
  /** Parts that may be mirrored (flat stickers), by part name. */
  mirrorOk?: (part: string) => boolean;
  /**
   * Flexible segments (J4 #1), placed scaled or mirrored to draw a hose: not
   * checked for a proper rotation. L3 reports each run of them instead.
   */
  scaleOk?: (part: string) => boolean;
}

export function checkL1(
  doc: LDrawDocument,
  resolver: Resolver,
  parts: PartInstance[],
  missing: Map<string, string[]>,
  opts: L1Options,
): Issue[] {
  const issues: Issue[] = [];
  for (const i of doc.issues) {
    issues.push({ level: 'L1', severity: 'block', code: 'parse', message: `${i.file || '(preamble)'}:${i.line} ${i.message}` });
  }
  if (!doc.main) issues.push({ level: 'L1', severity: 'block', code: 'empty', message: 'no model in file' });

  // references that do not resolve (directly placed parts, or anything inside a part)
  for (const [name, from] of missing) {
    issues.push({
      level: 'L1',
      severity: 'block',
      code: 'unresolved',
      subject: name,
      message: `unresolved file ${name}${from.length ? ` (referenced by ${from.slice(0, 3).join(', ')}${from.length > 3 ? ', …' : ''})` : ''}`,
    });
  }
  const cycles = flattenModel(doc, resolver).cycles;
  for (const c of new Set(cycles)) issues.push({ level: 'L1', severity: 'block', code: 'cycle', message: `submodel ${c} references itself` });

  // colours
  if (opts.colours.size) {
    const bad = new Map<number, PartInstance[]>();
    for (const p of parts) {
      const c = p.color;
      const ok = c === 16 || c === 24 || opts.colours.has(c) || (c >= 0x2000000 && c <= 0x2ffffff);
      if (!ok) bad.set(c, [...(bad.get(c) ?? []), p]);
    }
    for (const [c, ps] of bad)
      issues.push({ level: 'L1', severity: 'block', code: 'colour', message: `colour ${c} is not defined in LDConfig (${ps.length} parts)`, parts: ps.map(ref) });
  } else {
    issues.push({ level: 'L1', severity: 'warn', code: 'no-colour-table', message: 'LDConfig.ldr not found: colours were not checked (run scripts/fetch-ldraw.ts)' });
  }

  // proper rotations (world matrices of placed parts)
  const tol = opts.rotationTolerance ?? 2e-3;
  const warnTol = opts.rotationWarn ?? 0.06;
  for (const p of parts) {
    if (opts.scaleOk?.(p.part)) continue;
    const { orthoError, det } = rotationError(p.matrix);
    if (det < 0) {
      const ok = opts.mirrorOk?.(p.part);
      issues.push({
        level: 'L1',
        severity: ok ? 'warn' : 'block',
        code: 'mirrored',
        message: `${p.part} is mirrored (det ${det.toFixed(3)})${ok ? '; allowed for flat stickers' : ''}`,
        parts: [ref(p)],
      });
    } else if (orthoError > tol) {
      const warn = orthoError <= warnTol;
      issues.push({
        level: 'L1',
        severity: warn ? 'warn' : 'block',
        code: warn ? 'rotation-rounded' : 'rotation',
        message: warn
          ? `${p.part} rotation is imprecise (error ${orthoError.toFixed(4)}); checked as the nearest rotation`
          : `${p.part} matrix is not a rotation (scaled or skewed; error ${orthoError.toFixed(4)})`,
        parts: [ref(p)],
      });
    }
  }

  // duplicates: same part, same place, same orientation
  const seen = new Map<string, PartInstance>();
  for (const p of parts) {
    const m = p.matrix;
    const k = `${p.part}|${[...m].map((x, i) => (i < 3 ? Math.round(x * 10) : Math.round(x * 100))).join(',')}`;
    const prev = seen.get(k);
    if (prev) {
      issues.push({ level: 'L1', severity: 'block', code: 'duplicate', message: `duplicate ${p.part} at the same place`, parts: [ref(prev), ref(p)] });
    } else seen.set(k, p);
  }
  return issues;
}
