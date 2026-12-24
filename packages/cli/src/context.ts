/** Shared loading for CLI commands: model paths, build.yaml, library, colors, part map. */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml } from 'yaml';
import { parseLDraw, Resolver, ShadowLibrary, type ColorDef, type LDrawDocument } from '@alphabrick/core';
import { defaultLibrarySources, defaultShadowLibrary, readLDConfig } from '@alphabrick/core/node';

export interface BuildYaml {
  title?: string;
  status?: 'draft' | 'ready';
  locked?: boolean;
  pool?: string[];
  sources?: string[];
  notes?: string;
  /** Floating groups approved as loose by design (DECISIONS J3), written by the app. */
  loose_ok?: { group: string | string[]; reason?: string; approved?: string; date?: string }[];
}

export interface ModelContext {
  /** Path of the model file (model.mpd, or the file given). */
  file: string;
  /** Model folder (models/<slug>/) or the file's folder. */
  dir: string;
  /** True when the model lives in a models/<slug>/ folder with build.yaml. */
  isBuildFolder: boolean;
  /** Root of the builds repo (folder holding models/), if found. */
  buildsRoot?: string;
  build: BuildYaml;
  doc: LDrawDocument;
  resolver: Resolver;
  shadow: ShadowLibrary;
  colors: Map<number, ColorDef>;
}

/** Find the builds-repo root: the nearest ancestor containing models/ or parts/custom/. */
export function findBuildsRoot(start: string): string | undefined {
  let d = resolve(start);
  for (;;) {
    if (existsSync(join(d, 'models')) || existsSync(join(d, 'parts', 'custom'))) return d;
    const up = dirname(d);
    if (up === d) return undefined;
    d = up;
  }
}

/** Accepts a file, a model folder, or a slug under models/. */
export function resolveModelPath(arg: string): { file: string; dir: string; isBuildFolder: boolean } {
  const candidates = [arg, join('models', arg)];
  for (const c of candidates) {
    if (!existsSync(c)) continue;
    if (statSync(c).isDirectory()) {
      for (const name of ['model.mpd', 'model.ldr']) {
        const f = join(c, name);
        if (existsSync(f)) return { file: f, dir: c, isBuildFolder: existsSync(join(c, 'build.yaml')) };
      }
      continue;
    }
    return { file: c, dir: dirname(c), isBuildFolder: existsSync(join(dirname(c), 'build.yaml')) };
  }
  throw new Error(`no model found for "${arg}" (looked for a file, a folder with model.mpd, or models/${arg}/model.mpd)`);
}

/** A model folder by path or slug, for work on its photos before there is a model.mpd. */
export function photoFolder(arg: string): { dir: string; buildsRoot?: string; locked: boolean } {
  const dir = [arg, join('models', arg)].find((d) => existsSync(d) && statSync(d).isDirectory());
  if (!dir) throw new Error(`no folder "${arg}" or models/${arg}`);
  return { dir, buildsRoot: findBuildsRoot(dir), locked: !!readBuildYaml(dir).locked };
}

export function readBuildYaml(dir: string): BuildYaml {
  const p = join(dir, 'build.yaml');
  if (!existsSync(p)) return {};
  const y = parseYaml(readFileSync(p, 'utf8')) ?? {};
  if (y.pool != null && !Array.isArray(y.pool)) y.pool = [String(y.pool)];
  if (y.loose_ok != null) y.loose_ok = (Array.isArray(y.loose_ok) ? y.loose_ok : []).map((g: unknown) => (typeof g === 'string' ? { group: g } : g));
  return y;
}

let ldconfigCache: Map<number, ColorDef> | undefined;
/** Colors from the fetched LDConfig.ldr (if any). */
export function libraryColors(): Map<number, ColorDef> {
  if (!ldconfigCache) {
    const text = readLDConfig();
    ldconfigCache = text ? parseLDraw(text).colors : new Map();
  }
  return ldconfigCache;
}

export function parseModelText(text: string, name: string, buildsRoot?: string) {
  const doc = parseLDraw(text, name);
  const resolver = new Resolver(defaultLibrarySources({ buildsRoot }), doc);
  const colors = new Map([...libraryColors(), ...doc.colors]);
  return { doc, resolver, colors };
}

export function loadModel(arg: string): ModelContext {
  const { file, dir, isBuildFolder } = resolveModelPath(arg);
  const buildsRoot = findBuildsRoot(dir);
  const { doc, resolver, colors } = parseModelText(readFileSync(file, 'utf8'), file.split(/[\\/]/).pop()!, buildsRoot);
  return {
    file,
    dir,
    isBuildFolder,
    buildsRoot,
    build: readBuildYaml(dir),
    doc,
    resolver,
    shadow: defaultShadowLibrary(),
    colors,
  };
}

export interface PartMap {
  generated?: string | null;
  parts: Record<string, [string, string]>;
  colors: Record<string, [number, number | null, string]>;
}

let partMapCache: PartMap | undefined;
/** data/part-map.json (next to the bundle, or in the repo). Empty if not built yet. */
export function partMap(): PartMap {
  if (partMapCache) return partMapCache;
  const here = dirname(fileURLToPath(import.meta.url));
  for (const p of [process.env.ALPHABRICK_PART_MAP, join(here, 'part-map.json'), join(here, '../../../data/part-map.json')]) {
    if (p && existsSync(p)) return (partMapCache = JSON.parse(readFileSync(p, 'utf8')));
  }
  return (partMapCache = { generated: null, parts: {}, colors: {} });
}

/** LDraw part name ("3001.dat", "3001") to its map key. */
/** LDraw color code for a BrickLink color id, from the part map (lowest code wins). */
export function brickLinkColor(): (bl: number) => number | null {
  const byBl = new Map<number, number>();
  for (const [code, v] of Object.entries(partMap().colors)) {
    const bl = (v as unknown[])[1];
    if (typeof bl === 'number' && (!byBl.has(bl) || Number(code) < byBl.get(bl)!)) byBl.set(bl, Number(code));
  }
  return (bl) => byBl.get(bl) ?? null;
}

export const mapKey = (part: string) => part.toLowerCase().replace(/\.dat$/, '').split('/').pop()!;
