/**
 * Connection points (LDCad Shadow library snaps) for the app's Connect
 * tool, assembled as the checker does (core/node defaultShadowLibrary):
 * the Shadow library, then AlphaBrick's data/shadow-extra files merged in,
 * then each connections/<set>/parts/*.dat replacing the Shadow file of the
 * same name. The Shadow library is read from GitHub as needed; the two
 * AlphaBrick folders are bundled (a lazy chunk).
 */
import { ConnectionModel, MemorySource, ShadowLibrary, type Resolver } from '@alphabrick/core';
import { LibrarySource } from './library.ts';

/** LDCad Shadow library (CC BY-SA 4.0, Roland Melkert and contributors). */
export const SHADOW_BASE = 'https://raw.githubusercontent.com/RolandMelkert/LDCadShadowLibrary/master/';

type Raw = Record<string, () => Promise<string>>;
const extra = import.meta.glob('../../../data/shadow-extra/**/*.dat', { query: '?raw', import: 'default' }) as Raw;
const undersides = import.meta.glob('../../../data/shadow-extra/undersides.txt', { query: '?raw', import: 'default' }) as Raw;
const overrides = import.meta.glob('../../../connections/*/parts/*.dat', { query: '?raw', import: 'default' }) as Raw;

const base = (path: string) => path.slice(path.lastIndexOf('/') + 1).toLowerCase();
/** parts/<name> or parts/s/<name>, as the Shadow library lays them out. */
const underExtra = (path: string) => path.slice(path.indexOf('/shadow-extra/') + '/shadow-extra/'.length).toLowerCase();

async function readAll(files: Raw, key = base): Promise<[string, string][]> {
  return Promise.all(Object.entries(files).map(async ([path, f]) => [key(path), await f()] as [string, string]));
}

export async function makeShadowLibrary(fetchImpl?: (u: string) => Promise<Response>): Promise<ShadowLibrary> {
  const http = new LibrarySource(SHADOW_BASE, fetchImpl);
  http.enabled = true;
  const extraFiles = await readAll(extra, underExtra);
  const lib = new ShadowLibrary([http, new MemorySource(new Map(extraFiles))]);
  for (const [, t] of await readAll(undersides)) lib.addUndersides(t);
  for (const [n, t] of await readAll(overrides)) lib.addInline(n, t);
  return lib;
}

const models = new WeakMap<Resolver, Promise<ConnectionModel>>();

/** One connection model per resolver (snaps are cached inside it). */
export function connectionModel(resolver: Resolver): Promise<ConnectionModel> {
  let m = models.get(resolver);
  if (!m) {
    m = makeShadowLibrary().then((lib) => new ConnectionModel(resolver, lib));
    models.set(resolver, m);
    m.catch(() => models.delete(resolver));
  }
  return m;
}
