/**
 * Keeps the code of recent releases on the site, so a page left open across a
 * deploy can still load its pieces. Files in assets/ carry a hash of their
 * content in the name, so releases never overwrite each other.
 *
 *   node scripts/keep-releases.ts <dist> <store> <release> [site URL]
 *
 * <store> holds one folder per release (the workflow caches it between runs).
 * When it is empty, the release that is live now is read from the site.
 */
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const KEEP = 15;

export function keepReleases(dist: string, store: string, release: string, keep = KEEP): { kept: string[]; added: number } {
  const assets = join(dist, 'assets');
  const own = readdirSync(assets).filter((f) => !f.endsWith('.map'));
  mkdirSync(store, { recursive: true });
  const old = readdirSync(store).filter((r) => r !== release).sort((a, b) => Number(a) - Number(b));
  for (const r of old.splice(0, Math.max(0, old.length - keep))) rmSync(join(store, r), { recursive: true });
  let added = 0;
  for (const r of old)
    for (const f of readdirSync(join(store, r)))
      if (!existsSync(join(assets, f))) {
        cpSync(join(store, r, f), join(assets, f));
        added++;
      }
  mkdirSync(join(store, release), { recursive: true });
  for (const f of own) cpSync(join(assets, f), join(store, release, f));
  return { kept: old, added };
}

/** Save the live release's files, found by following the names in its scripts. Returns how many. */
export async function saveLive(site: string, into: string): Promise<number> {
  const base = site.endsWith('/') ? site : `${site}/`;
  const names = (text: string) => text.match(/[\w.-]+-[\w-]{8}\.(?:js|css)\b/g) ?? [];
  const html = await fetch(base, { cache: 'no-store' });
  if (!html.ok) throw new Error(`${base}: ${html.status}`);
  const seen = new Set<string>();
  let todo = [...new Set(names(await html.text()))];
  let saved = 0;
  mkdirSync(into, { recursive: true });
  while (todo.length) {
    todo.forEach((n) => seen.add(n));
    const texts = await Promise.all(
      todo.map(async (n) => {
        const res = await fetch(`${base}assets/${n}`);
        if (!res.ok) return ''; // a name that only looks like one of ours
        const text = await res.text();
        writeFileSync(join(into, n), text);
        saved++;
        return text;
      }),
    );
    todo = [...new Set(texts.flatMap(names))].filter((n) => !seen.has(n));
  }
  return saved;
}

if (import.meta.main) {
  const [dist, store, release, site] = process.argv.slice(2);
  if (!dist || !store || !/^\d+$/.test(release ?? '')) throw new Error('usage: node scripts/keep-releases.ts <dist> <store> <run number>');
  if (site && !(existsSync(store) && readdirSync(store).length)) console.log(`saved ${await saveLive(site, join(store, '0'))} files of the live release`);
  const r = keepReleases(dist, store, release);
  console.log(`kept ${r.kept.length} earlier releases, ${r.added} files added to the site`);
}
