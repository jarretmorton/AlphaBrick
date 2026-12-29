/** Node-only helpers: file-system and cached HTTP sources, default cache layout. */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ShadowLibrary } from './connections.ts';
import { normalizeName } from './parse.ts';
import { libraryCandidates, type FileSource, type Origin } from './resolver.ts';

export function cacheDir(): string {
  return process.env.ALPHABRICK_CACHE || join(homedir(), '.cache', 'alphabrick');
}

/** Standard layout of the cache written by scripts/fetch-*.ts. */
export function cachePaths(root = cacheDir()) {
  return {
    root,
    ldraw: join(root, 'ldraw'), // complete.zip contents (parts/, p/, models/, LDConfig.ldr)
    unofficial: join(root, 'ldraw-unofficial'), // ldrawunf.zip contents
    shadow: join(root, 'shadow'), // LDCad Shadow library (parts/, p/)
    rebrickable: join(root, 'rebrickable'), // *.csv.gz dumps
    omr: join(root, 'omr'), // Official Model Repository files
    http: join(root, 'http'), // lazily fetched files
  };
}

function readText(p: string): string | null {
  try {
    if (!statSync(p).isFile()) return null;
    // LDraw files are UTF-8 (older ones Latin-1; the difference only affects comments)
    return readFileSync(p, 'utf8');
  } catch {
    return null;
  }
}

/** A directory laid out like the LDraw library (parts/, p/, models/). Case-insensitive. */
export class DirSource implements FileSource {
  readonly origin: Origin;
  readonly syncComplete = true;
  readonly root: string;
  constructor(root: string, origin: Origin = 'official') {
    this.root = root;
    this.origin = origin;
  }
  readSync(path: string): string | null {
    const n = normalizeName(path);
    return readText(join(this.root, n)) ?? readText(join(this.root, n.toUpperCase())) ?? readText(join(this.root, upperDirs(n)));
  }
  async read(path: string) {
    return this.readSync(path);
  }
}

/** Older library zips use PARTS/ and P/ directory names. */
function upperDirs(p: string): string {
  return p.replace(/^parts\//, 'PARTS/').replace(/^p\//, 'P/').replace(/^PARTS\/s\//, 'PARTS/S/');
}

/**
 * Custom parts in a builds repo: a reference to `name.dat` resolves to
 * parts/custom/<name>/part.dat.
 */
export class CustomPartsSource implements FileSource {
  readonly origin: Origin = 'custom';
  readonly syncComplete = true;
  readonly root: string;
  constructor(root: string) {
    this.root = root;
  }
  candidates(name: string) {
    const n = normalizeName(name);
    if (n.includes('/') || !n.endsWith('.dat')) return [];
    return [`${n.slice(0, -4)}/part.dat`];
  }
  readSync(path: string) {
    return readText(join(this.root, path));
  }
  async read(path: string) {
    return this.readSync(path);
  }
}

/**
 * HTTP source with an on-disk cache, including a cache of misses. Used where
 * the full library zip is not available (e.g. restricted networks).
 */
export class CachedHttpSource implements FileSource {
  readonly origin: Origin;
  readonly base: string;
  readonly dir: string;
  constructor(base: string, origin: Origin, dir: string) {
    this.base = base.endsWith('/') ? base : base + '/';
    this.origin = origin;
    this.dir = dir;
  }
  private local(path: string) {
    return join(this.dir, normalizeName(path));
  }
  readSync(path: string): string | null {
    const p = this.local(path);
    if (existsSync(p + '.404')) return null;
    return readText(p);
  }
  async read(path: string): Promise<string | null> {
    const p = this.local(path);
    if (existsSync(p + '.404')) return null;
    const hit = readText(p);
    if (hit != null) return hit;
    const url = this.base + normalizeName(path).split('/').map(encodeURIComponent).join('/');
    let res: Response | undefined;
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        res = await fetch(url);
        if (res.status < 500 && res.status !== 429) break;
      } catch (e) {
        if (attempt === 3) throw e;
      }
      await new Promise((r) => setTimeout(r, 500 * 2 ** attempt));
    }
    mkdirSync(dirname(p), { recursive: true });
    if (!res || res.status === 404) {
      writeFileSync(p + '.404', '');
      return null;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
    const text = await res.text();
    writeFileSync(p, text);
    return text;
  }
  candidates(name: string) {
    return libraryCandidates(name);
  }
}

export interface LibraryOptions {
  /** Builds-repo root, for parts/custom/. */
  buildsRoot?: string;
  cache?: string;
}

/**
 * Library sources in the plan's search order: official, unofficial, custom.
 * Falls back to lazily fetched files when ALPHABRICK_LIBRARY_URL is set and
 * the official library has not been fetched.
 */
export function defaultLibrarySources(opts: LibraryOptions = {}): FileSource[] {
  const paths = cachePaths(opts.cache);
  const sources: FileSource[] = [];
  if (existsSync(join(paths.ldraw, 'parts')) || existsSync(join(paths.ldraw, 'PARTS'))) {
    sources.push(new DirSource(paths.ldraw, 'official'));
  } else if (process.env.ALPHABRICK_LIBRARY_URL) {
    sources.push(new CachedHttpSource(process.env.ALPHABRICK_LIBRARY_URL, 'official', join(paths.http, 'ldraw')));
  }
  if (existsSync(paths.unofficial)) sources.push(new DirSource(paths.unofficial, 'unofficial'));
  if (opts.buildsRoot && existsSync(join(opts.buildsRoot, 'parts', 'custom')))
    sources.push(new CustomPartsSource(join(opts.buildsRoot, 'parts', 'custom')));
  return sources;
}

/** AlphaBrick's own supplements to the Shadow library (data/shadow-extra, CC BY-SA 4.0). */
export function shadowExtraDir(): string {
  if (process.env.ALPHABRICK_SHADOW_EXTRA) return process.env.ALPHABRICK_SHADOW_EXTRA;
  // next to the CLI bundle (dist/shadow-extra), else the repo's data/shadow-extra
  const bundled = fileURLToPath(new URL('./shadow-extra/', import.meta.url));
  return existsSync(bundled) ? bundled : fileURLToPath(new URL('../../../data/shadow-extra/', import.meta.url));
}

/** Shadow-library sources (same parts/ p/ layout): the library, then AlphaBrick supplements. */
export function defaultShadowSource(opts: { cache?: string } = {}): FileSource[] {
  const paths = cachePaths(opts.cache);
  const out: FileSource[] = [];
  if (existsSync(join(paths.shadow, 'parts'))) out.push(new DirSource(paths.shadow, 'official'));
  else if (process.env.ALPHABRICK_SHADOW_URL)
    out.push(new CachedHttpSource(process.env.ALPHABRICK_SHADOW_URL, 'official', join(paths.http, 'shadow')));
  if (existsSync(shadowExtraDir())) out.push(new DirSource(shadowExtraDir(), 'official'));
  return out;
}

/** LDConfig.ldr text from the fetched library, if present. */
export function readLDConfig(opts: { cache?: string } = {}): string | null {
  const paths = cachePaths(opts.cache);
  // fetch-ldraw lower-cases names; a hand-unpacked library keeps LDConfig.ldr
  return readText(join(paths.ldraw, 'ldconfig.ldr')) ?? readText(join(paths.ldraw, 'LDConfig.ldr')) ?? readText(join(paths.http, 'ldraw', 'ldconfig.ldr'));
}

/**
 * Folders of AlphaBrick connection data (connections/<set>/parts/*.dat, CC BY-SA 4.0).
 * Env ALPHABRICK_CONNECTIONS (path-separated list), else connections/ next to the
 * CLI bundle, else the repo's connections/.
 */
export function connectionDirs(): string[] {
  if (process.env.ALPHABRICK_CONNECTIONS) return process.env.ALPHABRICK_CONNECTIONS.split(/[:;]/).filter(Boolean);
  const bundled = fileURLToPath(new URL('./connections/', import.meta.url));
  const root = existsSync(bundled) ? bundled : fileURLToPath(new URL('../../../connections/', import.meta.url));
  if (!existsSync(root)) return [];
  return readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(root, d.name, 'parts')))
    .map((d) => join(root, d.name));
}

/**
 * The Shadow library plus shadow-extra, with every connections/<set>/parts/*.dat
 * replacing the stock Shadow file of the same name (whole-file override).
 */
export function defaultShadowLibrary(opts: { cache?: string; connections?: string[]; undersides?: boolean } = {}): ShadowLibrary {
  const lib = new ShadowLibrary(defaultShadowSource(opts));
  const undersides = join(shadowExtraDir(), 'undersides.txt');
  if (opts.undersides !== false && existsSync(undersides)) lib.addUndersides(readFileSync(undersides, 'utf8'));
  for (const dir of opts.connections ?? connectionDirs()) {
    const parts = join(dir, 'parts');
    if (!existsSync(parts)) continue;
    for (const f of readdirSync(parts)) if (f.toLowerCase().endsWith('.dat')) lib.addInline(f, readFileSync(join(parts, f), 'utf8'));
  }
  return lib;
}
