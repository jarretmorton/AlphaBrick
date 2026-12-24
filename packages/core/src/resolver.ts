import { canonicalName, isPartFile, normalizeName, parseLDraw, type LDrawDocument, type LDrawFile } from './parse.ts';

export type Origin = 'inline' | 'official' | 'unofficial' | 'custom';

/** A place library files can be read from (directory, zip, HTTP, packed file...). */
export interface FileSource {
  readonly origin: Origin;
  /** Read a file by library-relative path, e.g. "parts/3001.dat". null if absent. */
  read(path: string): Promise<string | null>;
  /** Optional synchronous read, used when available to avoid async overhead. */
  readSync?(path: string): string | null;
  /** True if readSync returning null means the file does not exist (not just "not cached"). */
  readonly syncComplete?: boolean;
  /** Paths to try for a reference name. Defaults to parts/, p/, models/. */
  candidates?(name: string): string[];
}

export interface Resolved {
  file: LDrawFile;
  origin: Origin;
  path: string;
}

export function libraryCandidates(name: string): string[] {
  const n = normalizeName(name);
  return [`parts/${n}`, `p/${n}`, `models/${n}`];
}

/** Candidates for files embedded in a (packed) MPD: exact name first. */
function inlineCandidates(name: string): string[] {
  const n = normalizeName(name);
  return [n, `parts/${n}`, `p/${n}`, `models/${n}`];
}

/**
 * Resolves reference names in search order: inline (MPD subfiles), then each
 * source in the order given (official, unofficial, custom by convention).
 */
export interface ResolverOptions {
  /**
   * Prefer library copies over parts embedded in the document (packed files
   * carry old part versions). Submodels always come from the document.
   */
  libraryFirst?: boolean;
}

export class Resolver {
  private cache = new Map<string, Resolved | null>();
  private inline = new Map<string, LDrawFile>();
  readonly sources: FileSource[];
  readonly libraryFirst: boolean;

  constructor(sources: FileSource[] = [], doc?: LDrawDocument, opts: ResolverOptions = {}) {
    this.sources = sources;
    this.libraryFirst = !!opts.libraryFirst;
    if (doc) this.addDocument(doc);
  }

  private inlineMatch(n: string): Resolved | null {
    for (const c of inlineCandidates(n)) {
      const f = this.inline.get(c);
      if (f) return { file: f, origin: 'inline', path: c };
    }
    return null;
  }

  addDocument(doc: LDrawDocument) {
    for (const [name, f] of doc.files) this.inline.set(name, f);
  }

  /** Swap the document for a newer version of it, keeping every library file already loaded. */
  replaceDocument(prev: LDrawDocument, next: LDrawDocument) {
    for (const name of prev.files.keys()) this.inline.delete(name);
    // a name that was missing may exist now, and the other way round
    for (const [n, r] of this.cache) if (!r || r.origin === 'inline') this.cache.delete(n);
    this.addDocument(next);
  }

  /** Synchronous lookup of something already loaded (or inline). */
  get(name: string): Resolved | null {
    const n = canonicalName(name);
    if (this.cache.has(n)) return this.cache.get(n)!;
    const local = this.inlineMatch(n);
    if (local && !(this.libraryFirst && isPartFile(local.file))) {
      this.cache.set(n, local);
      return local;
    }
    for (const src of this.sources) {
      if (!src.readSync) continue;
      for (const path of src.candidates?.(n) ?? libraryCandidates(n)) {
        const text = src.readSync(path);
        if (text != null) return this.store(n, text, src.origin, path);
      }
    }
    if (local && this.sources.every((s) => s.syncComplete)) {
      this.cache.set(n, local);
      return local;
    }
    return null;
  }

  /**
   * Resolve `name` as the already-loaded `target` from now on: a stand-in for
   * a part the library lacks (a Studio-only name). False if target is not loaded.
   */
  alias(name: string, target: string): boolean {
    const r = this.get(target);
    if (!r) return false;
    this.cache.set(canonicalName(name), r);
    return true;
  }

  isLoaded(name: string): boolean {
    return this.cache.has(canonicalName(name));
  }

  async resolve(name: string): Promise<Resolved | null> {
    const n = canonicalName(name);
    const hit = this.get(n);
    if (hit || this.cache.has(n)) return hit;
    for (const src of this.sources) {
      if (src.syncComplete) continue; // already tried by get()
      for (const path of src.candidates?.(n) ?? libraryCandidates(n)) {
        const text = await src.read(path);
        if (text != null) return this.store(n, text, src.origin, path);
      }
    }
    const local = this.inlineMatch(n);
    this.cache.set(n, local);
    return local;
  }

  private store(n: string, text: string, origin: Origin, path: string): Resolved {
    const doc = parseLDraw(text, n);
    const f = doc.files.get(doc.main) ?? doc.files.values().next().value!;
    // a library file's identity is the name it was referenced by
    f.name = n;
    const r: Resolved = { file: f, origin, path };
    this.cache.set(n, r);
    return r;
  }

  /**
   * Load a file and everything it references, recursively. Returns the names
   * that could not be resolved, with the file that referenced them.
   */
  async loadTree(root: string, concurrency = 16): Promise<{ missing: Map<string, string[]> }> {
    const missing = new Map<string, string[]>();
    const seen = new Set<string>();
    let frontier: { name: string; from: string }[] = [{ name: canonicalName(root), from: '' }];
    while (frontier.length) {
      const next: { name: string; from: string }[] = [];
      const batch = frontier.filter((x) => {
        if (seen.has(x.name)) {
          if (!this.get(x.name) && this.cache.has(x.name)) addMissing(missing, x.name, x.from);
          return false;
        }
        seen.add(x.name);
        return true;
      });
      for (let i = 0; i < batch.length; i += concurrency) {
        const chunk = batch.slice(i, i + concurrency);
        const results = await Promise.all(chunk.map((x) => this.resolve(x.name)));
        results.forEach((r, k) => {
          if (!r) {
            addMissing(missing, chunk[k].name, chunk[k].from);
            return;
          }
          for (const ref of r.file.refs) next.push({ name: canonicalName(ref.file), from: chunk[k].name });
        });
      }
      frontier = next;
    }
    return { missing };
  }
}

function addMissing(m: Map<string, string[]>, name: string, from: string) {
  const l = m.get(name) ?? [];
  if (from && !l.includes(from)) l.push(from);
  m.set(name, l);
}

/** In-memory source, handy for tests and the browser. */
export class MemorySource implements FileSource {
  readonly origin: Origin;
  readonly syncComplete = true;
  private files: Map<string, string>;
  constructor(files: Record<string, string> | Map<string, string>, origin: Origin = 'official') {
    this.origin = origin;
    this.files = new Map([...(files instanceof Map ? files : Object.entries(files))].map(([k, v]) => [normalizeName(k), v]));
  }
  readSync(path: string) {
    return this.files.get(normalizeName(path)) ?? null;
  }
  async read(path: string) {
    return this.readSync(path);
  }
}

/** Fetch-based source (browser or Node ≥22 with NODE_USE_ENV_PROXY). */
export class HttpSource implements FileSource {
  readonly origin: Origin;
  readonly base: string;
  constructor(base: string, origin: Origin = 'official') {
    this.base = base.endsWith('/') ? base : base + '/';
    this.origin = origin;
  }
  async read(path: string) {
    const res = await fetch(this.base + path.split('/').map(encodeURIComponent).join('/'));
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${this.base}${path}`);
    return await res.text();
  }
}
