/** A parsed packed model: document, resolver, colours, and cached flattenings. */
import {
  flattenModel,
  modelFiles,
  normalizeName,
  parseLDraw,
  Resolver,
  type FileSource,
  type LDrawDocument,
  type PartInstance,
  type RefLine,
} from '@alphabrick/core';
import { ColourTable } from './colours.ts';
import type { LibrarySource } from './library.ts';

export interface ModelFileInfo {
  name: string;
  /** Description line, or the raw name. */
  title: string;
  stepCount: number;
  isMain: boolean;
}

export interface LoadedModel {
  doc: LDrawDocument;
  resolver: Resolver;
  colours: ColourTable;
  /** Main model first, then submodels in file order. */
  files: ModelFileInfo[];
  /** Part names that could not be resolved from the packed file, with who referenced them. */
  missing: Map<string, string[]>;
  flatten(root?: string): PartInstance[];
  /** Human name of a part ("Brick 2 x 4"), from its file's description. */
  partName(part: string): string;
  /** The part a "~Moved to …" alias file points at (itself if not an alias). */
  canonical(part: string): string;
  /**
   * Put `part` on these lines in memory (a part swap preview), fetching its
   * geometry from the library when the model does not carry it. Returns
   * false if the part could not be found (it shows as a box).
   */
  setPart(refs: RefLine[], part: string): Promise<boolean>;
  /** Drop cached flattenings after lines were changed in place. */
  invalidate(): void;
  /**
   * Lines left out of every flattening (deleted in the app, not saved yet),
   * with the model file each is in. Call invalidate() after changing it.
   */
  hidden: Map<RefLine, string>;
}

const MOVED_RE = /^~?Moved to\s+(\S+)/i;

/**
 * Serves files from other parsed documents (e.g. packed.mpd at another
 * commit), so a model.mpd can borrow part geometry it does not carry.
 */
export class DocumentSource implements FileSource {
  readonly origin = 'inline' as const;
  private files = new Map<string, string>();
  constructor(docs: LDrawDocument[]) {
    for (const d of docs) for (const [n, f] of d.files) if (!this.files.has(n)) this.files.set(n, f.source);
  }
  candidates(name: string) {
    const n = normalizeName(name);
    return [n, `parts/${n}`, `p/${n}`];
  }
  readSync(path: string) {
    return this.files.get(normalizeName(path)) ?? null;
  }
  async read(path: string) {
    return this.readSync(path);
  }
}

export async function loadModel(text: string, name = 'model.mpd', opts: { fallback?: LDrawDocument[]; library?: LibrarySource } = {}): Promise<LoadedModel> {
  const doc = parseLDraw(text, name);
  const sources: FileSource[] = opts.fallback?.length ? [new DocumentSource(opts.fallback)] : [];
  // searched last, and only once a swap enables it
  if (opts.library) sources.push(opts.library);
  const resolver = new Resolver(sources, doc);
  // colours defined in a fallback (packed) document apply too
  for (const d of opts.fallback ?? []) for (const [k, c] of d.colours) if (!doc.colours.has(k)) doc.colours.set(k, c);
  const { missing } = await resolver.loadTree(doc.main);
  const cache = new Map<string, PartInstance[]>();
  const hidden = new Map<RefLine, string>();
  const files = modelFiles(doc).map((f) => ({
    name: f.name,
    title: f.description || f.rawName,
    stepCount: f.stepCount,
    isMain: f.name === doc.main,
  }));
  const canonical = (part: string): string => {
    let p = normalizeName(part);
    for (let i = 0; i < 4; i++) {
      const m = MOVED_RE.exec(resolver.get(p)?.file.description ?? '');
      if (!m) break;
      const next = normalizeName(m[1].endsWith('.dat') ? m[1] : `${m[1]}.dat`);
      if (!resolver.get(next)) break;
      p = next;
    }
    return p;
  };
  return {
    doc,
    resolver,
    colours: new ColourTable(doc.colours),
    files,
    missing,
    flatten(root = doc.main) {
      const key = normalizeName(root);
      let hit = cache.get(key);
      if (!hit) {
        hit = flattenModel(doc, resolver, key).parts;
        if (hidden.size) {
          const gone = new Set([...hidden].map(([r, f]) => `${f}|${r.line}`));
          hit = hit.filter((p) => !gone.has(`${p.file}|${p.line}`)).map((p, i) => ({ ...p, id: i }));
        }
        cache.set(key, hit);
      }
      return hit;
    },
    partName(part: string) {
      const target = canonical(part);
      const d = resolver.get(target)?.file.description?.trim();
      return d ? d.replace(/^[~_=|]+/, '') : target.replace(/\.dat$/i, '');
    },
    canonical,
    async setPart(refs: RefLine[], part: string) {
      const n = normalizeName(part);
      if (opts.library) opts.library.enabled = true;
      await resolver.loadTree(n);
      for (const r of refs) {
        r.file = n;
        r.rawFile = n;
      }
      cache.clear();
      return !!resolver.get(n);
    },
    invalidate() {
      cache.clear();
    },
    hidden,
  };
}

/** Parts placed in each step of a model file: index = step, value = part ids. */
export function partsByStep(parts: PartInstance[], stepCount: number): PartInstance[][] {
  const n = Math.max(stepCount, parts.reduce((m, p) => Math.max(m, p.step + 1), 0), 1);
  const out: PartInstance[][] = Array.from({ length: n }, () => []);
  for (const p of parts) out[p.step].push(p);
  return out;
}
