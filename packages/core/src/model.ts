import { identity, mul, type Mat } from './math.ts';
import { canonicalName, isPartFile, normalizeName, type LDrawDocument, type LDrawFile, type RefLine } from './parse.ts';
import type { Origin, Resolver } from './resolver.ts';

export interface PartInstance {
  /** Index in the flattened list. */
  id: number;
  /** Normalised part name, e.g. "3001.dat". */
  part: string;
  /** Effective colour (16 resolved against the parent). */
  color: number;
  /** World transform. */
  matrix: Mat;
  /** Submodel chain from the flattened root down to the file holding the line. */
  path: string[];
  /** File and line of the type 1 line that placed this part. */
  file: string;
  line: number;
  /** Step (0-based) of the top-level line this part came from, in the root file. */
  step: number;
  /** Line in the root file that placed this part or the submodel containing it. */
  topLine: number;
  origin: Origin | 'missing';
}

export interface FlattenResult {
  parts: PartInstance[];
  /** Reference cycles detected (file names). */
  cycles: string[];
}

/**
 * Is this reference a submodel (inline model file) rather than a part? A file
 * that places primitives directly is a custom part, not a submodel.
 */
export function isSubmodel(doc: LDrawDocument, name: string, resolver?: Resolver): boolean {
  const f = doc.files.get(normalizeName(name));
  if (!f || isPartFile(f)) return false;
  if (resolver && f.refs.some((r) => resolver.get(r.file)?.path.startsWith('p/'))) return false;
  return true;
}

/** Files of the document that are models (main model plus submodels), in file order. */
export function modelFiles(doc: LDrawDocument, resolver?: Resolver): LDrawFile[] {
  return doc.order.map((n) => doc.files.get(n)!).filter((f) => f.name === doc.main || isSubmodel(doc, f.name, resolver));
}

/**
 * Expand a model file into the parts it places, descending into submodels.
 * Assumes the resolver already loaded everything (Resolver.loadTree).
 */
export function flattenModel(
  doc: LDrawDocument,
  resolver: Resolver,
  root: string = doc.main,
  opts: { maxStep?: number } = {},
): FlattenResult {
  const parts: PartInstance[] = [];
  const cycles: string[] = [];
  const rootFile = doc.files.get(normalizeName(root));
  if (!rootFile) return { parts, cycles };

  const walk = (f: LDrawFile, m: Mat, color: number, path: string[], topStep: number | null, top: number | null) => {
    for (const ref of f.refs) {
      const step = topStep ?? ref.step;
      const topLine = top ?? ref.line;
      if (topStep == null && opts.maxStep != null && ref.step > opts.maxStep) continue;
      const c = effectiveColour(ref, color);
      const wm = mul(m, ref.matrix);
      if (isSubmodel(doc, ref.file, resolver)) {
        const sub = doc.files.get(ref.file)!;
        if (path.includes(sub.name) || sub.name === f.name) {
          cycles.push(sub.name);
          continue;
        }
        walk(sub, wm, c, [...path, sub.name], step, topLine);
        continue;
      }
      const r = resolver.get(ref.file);
      parts.push({
        id: parts.length,
        part: canonicalName(ref.file),
        color: c,
        matrix: wm,
        path,
        file: f.name,
        line: ref.line,
        step,
        topLine,
        origin: r ? r.origin : 'missing',
      });
    }
  };
  walk(rootFile, identity(), 16, [rootFile.name], null, null);
  return { parts, cycles };
}

export function effectiveColour(ref: RefLine, parent: number): number {
  if (ref.color === 16) return parent;
  return ref.color;
}

/** Count parts by (part, colour). */
export function partCounts(parts: PartInstance[]): { part: string; color: number; count: number }[] {
  const m = new Map<string, { part: string; color: number; count: number }>();
  for (const p of parts) {
    const k = `${p.part}|${p.color}`;
    const e = m.get(k);
    if (e) e.count++;
    else m.set(k, { part: p.part, color: p.color, count: 1 });
  }
  return [...m.values()].sort((a, b) => a.part.localeCompare(b.part) || a.color - b.color);
}
