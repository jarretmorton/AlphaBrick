/** Shared helpers for the fetch scripts: cached downloads and zip extraction. */
import { createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import yauzl from 'yauzl';
import { cachePaths } from '../packages/core/src/node.ts';

export const paths = cachePaths();

export function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
export const flag = (name: string) => process.argv.includes(`--${name}`);

export interface Manifest {
  url: string;
  fetchedAt: string;
  bytes: number;
  etag?: string;
  lastModified?: string;
  note?: string;
}

/** Download url to dest unless dest exists and is younger than maxAgeDays. */
export async function download(url: string, dest: string, maxAgeDays = 30): Promise<Manifest> {
  const manifestPath = dest + '.json';
  if (!flag('force') && existsSync(dest) && existsSync(manifestPath)) {
    const ageDays = (Date.now() - statSync(dest).mtimeMs) / 86_400_000;
    if (ageDays < maxAgeDays) {
      console.log(`cached  ${dest} (${ageDays.toFixed(1)} days old)`);
      return JSON.parse(readFileSync(manifestPath, 'utf8'));
    }
  }
  mkdirSync(dirname(dest), { recursive: true });
  let lastErr: unknown;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      console.log(`fetch   ${url}`);
      const res = await fetch(url, { headers: { 'user-agent': 'alphabrick-fetch/0.1' } });
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status} for ${url}`);
      const tmp = dest + '.part';
      await pipeline(Readable.fromWeb(res.body as never), createWriteStream(tmp));
      renameSync(tmp, dest);
      const m: Manifest = {
        url,
        fetchedAt: new Date().toISOString(),
        bytes: statSync(dest).size,
        etag: res.headers.get('etag') ?? undefined,
        lastModified: res.headers.get('last-modified') ?? undefined,
      };
      writeFileSync(manifestPath, JSON.stringify(m, null, 2));
      console.log(`saved   ${dest} (${(m.bytes / 1e6).toFixed(1)} MB)`);
      return m;
    } catch (e) {
      lastErr = e;
      if (String(e).includes('HTTP 4')) break;
      await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
    }
  }
  throw lastErr;
}

/**
 * Extract a zip. Entries are lower-cased (LDraw names are case-insensitive)
 * and `strip` removes a leading folder such as "ldraw/".
 */
export async function unzip(
  zipPath: string,
  destDir: string,
  opts: { strip?: RegExp; lowercase?: boolean } = {},
): Promise<{ files: number; comment: string }> {
  const zip = await new Promise<yauzl.ZipFile>((res, rej) =>
    yauzl.open(zipPath, { lazyEntries: true, autoClose: true }, (e, z) => (e ? rej(e) : res(z!))),
  );
  let files = 0;
  await new Promise<void>((resolve, reject) => {
    zip.on('error', reject);
    zip.on('end', resolve);
    zip.on('entry', (entry: yauzl.Entry) => {
      let name = entry.fileName.replace(/\\/g, '/');
      if (opts.strip) name = name.replace(opts.strip, '');
      if (opts.lowercase !== false) name = name.toLowerCase();
      if (!name || name.endsWith('/') || name.includes('..')) {
        zip.readEntry();
        return;
      }
      const out = join(destDir, name);
      mkdirSync(dirname(out), { recursive: true });
      zip.openReadStream(entry, (err, stream) => {
        if (err || !stream) return reject(err);
        pipeline(stream, createWriteStream(out))
          .then(() => {
            files++;
            zip.readEntry();
          })
          .catch(reject);
      });
    });
    zip.readEntry();
  });
  return { files, comment: zip.comment };
}

export function writeManifest(dir: string, data: object) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, '.alphabrick.json'), JSON.stringify(data, null, 2));
}
