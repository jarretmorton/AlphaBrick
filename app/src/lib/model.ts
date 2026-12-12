/** A parsed packed model: document, resolver, colours, and cached flattenings. */
import {
  flattenModel,
  modelFiles,
  normalizeName,
  parseLDraw,
  Resolver,
  type LDrawDocument,
  type PartInstance,
} from '@alphabrick/core';
import { ColourTable } from './colours.ts';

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
}

export async function loadModel(text: string, name = 'model.mpd'): Promise<LoadedModel> {
  const doc = parseLDraw(text, name);
  const resolver = new Resolver([], doc);
  const { missing } = await resolver.loadTree(doc.main);
  const cache = new Map<string, PartInstance[]>();
  const files = modelFiles(doc).map((f) => ({
    name: f.name,
    title: f.description || f.rawName,
    stepCount: f.stepCount,
    isMain: f.name === doc.main,
  }));
  return {
    doc,
    resolver,
    colours: new ColourTable(doc.colours),
    files,
    missing,
    flatten(root = doc.main) {
      const key = normalizeName(root);
      let hit = cache.get(key);
      if (!hit) cache.set(key, (hit = flattenModel(doc, resolver, key).parts));
      return hit;
    },
    partName(part: string) {
      const r = resolver.get(part);
      const d = r?.file.description?.trim();
      return d ? d.replace(/^~/, '') : part.replace(/\.dat$/i, '');
    },
  };
}

/** Parts placed in each step of a model file: index = step, value = part ids. */
export function partsByStep(parts: PartInstance[], stepCount: number): PartInstance[][] {
  const n = Math.max(stepCount, parts.reduce((m, p) => Math.max(m, p.step + 1), 0), 1);
  const out: PartInstance[][] = Array.from({ length: n }, () => []);
  for (const p of parts) out[p.step].push(p);
  return out;
}
