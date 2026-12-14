/**
 * Fetch set models from the LDraw Official Model Repository (OMR) into
 * <cache>/omr, for checker calibration (Plan Section 8: real sets must pass L1–L3).
 * The list lives in scripts/omr-sets.json.
 *
 * Usage:
 *   node scripts/fetch-omr.ts                 download the listed models
 *   node scripts/fetch-omr.ts --discover [q]  list OMR model links (optionally filtered), for choosing sets
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { download, flag, paths } from './lib.ts';

export interface OmrSet {
  /** Rebrickable/LEGO set number, e.g. 8860-1. */
  set: string;
  title: string;
  technic?: boolean;
  /** File name in the OMR library folder. */
  file: string;
  /** Full URL; defaults to OMR_BASE + file. */
  url?: string;
  /** "setId:modelId" on library.ldraw.org/omr: fetched via the page's download action. */
  livewire?: string;
  /** Check embedded part files first, as `brick check` does (held-out sets were measured so). */
  embedded?: boolean;
}

export const OMR_BASE = 'https://library.ldraw.org/library/omr/';
const listPath = new URL('./omr-sets.json', import.meta.url);

export function omrSets(): OmrSet[] {
  return JSON.parse(readFileSync(listPath, 'utf8')).sets;
}

export function omrPath(s: OmrSet): string {
  return join(paths.omr, s.file.toLowerCase());
}

const strip = (html: string) =>
  html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim();

async function get(url: string): Promise<string> {
  const res = await fetch(url, { signal: AbortSignal.timeout(30_000), headers: { 'user-agent': 'alphabrick-calibration' } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

/** Each OMR set link with the text of its table row (or the text right after it). */
function setRows(html: string): Map<string, string> {
  const rows = new Map<string, string>();
  const chunks = html.includes('<tr') ? html.split(/<tr\b/i) : [html];
  for (const c of chunks) {
    for (const m of c.matchAll(/href="([^"]*omr\/sets\/(\d+))"/g)) {
      if (rows.has(m[2])) continue;
      const text = chunks.length > 1 ? strip(c.slice(c.indexOf('>') + 1).split(/<\/tr>/i)[0]) : strip(c.slice(m.index, m.index + 1500)).slice(0, 200);
      rows.set(m[2], text.slice(0, 240));
    }
  }
  return rows;
}

/**
 * List OMR sets (id, row text) across the paginated set list, then the
 * model file links of the sets whose row matches the query.
 */
async function discover(query: string | undefined) {
  const out: string[] = [];
  const all = new Map<string, string>();
  mkdirSync(join(paths.omr, 'discover'), { recursive: true });
  for (let page = 1; page <= 80; page++) {
    const url = `https://library.ldraw.org/omr/sets?page=${page}`;
    let html: string;
    try {
      html = await get(url);
    } catch (e) {
      out.push(`# ${url} -> ${e}`);
      break;
    }
    if (page === 1) writeFileSync(join(paths.omr, 'discover', 'page-1.html'), html);
    const rows = setRows(html);
    const fresh = [...rows].filter(([id]) => !all.has(id));
    if (!fresh.length) {
      out.push(`# pagination ended at page ${page} (${all.size} sets)`);
      break;
    }
    for (const [id, t] of fresh) all.set(id, t);
  }
  const q = query ? new RegExp(query, 'i') : null;
  const hits = [...all].filter(([, t]) => !q || q.test(t));
  out.push(`# ${hits.length} of ${all.size} sets match ${query ?? '(all)'}`);
  for (const [id, t] of hits.slice(0, 40)) {
    out.push(`## sets/${id}: ${t}`);
    try {
      const html = await get(`https://library.ldraw.org/omr/sets/${id}`);
      // model files: direct .mpd/.ldr links, or download routes
      const hrefs = [...new Set([...html.matchAll(/(?:href|wire:click|x-on:click|data-url)="([^"]+)"/gi)].map((m) => m[1]))];
      const files = hrefs.filter((h) => /\.(?:mpd|ldr|zip)\b|download|\/files?\//i.test(h));
      if (id === hits[0][0]) out.push(...hrefs.map((h) => `   href ${h}`));
      out.push(...files.map((f) => `   ${f}`));
      const names = [...new Set([...strip(html).matchAll(/[\w\-.() ]{3,80}\.(?:mpd|ldr)\b/gi)].map((m) => m[0].trim()))];
      out.push(...names.map((n) => `   name ${n}`));
    } catch (e) {
      out.push(`   ${e}`);
    }
  }
  if (!q) out.push(...[...all].map(([id, t]) => `sets/${id}: ${t}`));
  console.log(out.join('\n'));
}

const unescapeHtml = (v: string) => v.replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

/**
 * Run an OMR set page's "download model" table action the way the page's
 * button does (Livewire update POST with the page's CSRF token and cookies).
 * Saves the file into <cache>/omr/ when the action returns one, and prints
 * the response shape so the file URL pattern can be pinned in omr-sets.json.
 */
export async function livewireDownload(setId: string, modelId: string, dest?: string): Promise<string[]> {
  const out: string[] = [];
  const pageUrl = `https://library.ldraw.org/omr/sets/${setId}`;
  const page = await fetch(pageUrl, { signal: AbortSignal.timeout(30_000) });
  const html = await page.text();
  const cookies = page.headers.getSetCookie().map((c) => c.split(';')[0]);
  const csrf = html.match(/<meta name="csrf-token" content="([^"]+)"/)?.[1] ?? html.match(/data-csrf="([^"]+)"/)?.[1];
  const updateUri = unescapeHtml(html.match(/data-update-uri="([^"]+)"/)?.[1] ?? '/livewire/update');
  const at = html.indexOf(`model\\u0022:${modelId}}`);
  const snaps = [...html.matchAll(/wire:snapshot="([^"]+)"/g)];
  const snap = snaps.filter((m) => at < 0 || m.index < at).at(-1) ?? snaps[0];
  out.push(`# livewire set ${setId} model ${modelId}: csrf ${csrf ? 'yes' : 'no'}, update ${updateUri}, ${snaps.length} components, action at ${at}`);
  if (!csrf || !snap) return out;
  for (const method of ['downloadModel', 'viewModel']) {
    const body = {
      _token: csrf,
      components: [{ snapshot: unescapeHtml(snap[1]), updates: {}, calls: [{ path: '', method: 'mountAction', params: [method, { model: Number(modelId) }, { recordKey: modelId }] }] }],
    };
    const res = await fetch(new URL(updateUri, pageUrl), {
      method: 'POST',
      signal: AbortSignal.timeout(60_000),
      headers: { 'content-type': 'application/json', 'x-livewire': '', 'x-csrf-token': csrf, cookie: cookies.join('; '), referer: pageUrl },
      body: JSON.stringify(body),
    });
    const text = await res.text();
    out.push(`## ${method}: HTTP ${res.status}, ${text.length} bytes, ${res.headers.get('content-type')}`);
    let json: any;
    try {
      json = JSON.parse(text);
    } catch {
      out.push(`   ${text.slice(0, 300).replace(/\s+/g, ' ')}`);
      continue;
    }
    const eff = json.components?.[0]?.effects ?? {};
    out.push(`   effects: ${Object.keys(eff).join(', ')}`);
    const { html: effHtml, ...rest } = eff;
    const dl = rest.download;
    if (dl?.content) {
      const name = String(dl.name ?? `${setId}-${modelId}.mpd`);
      mkdirSync(paths.omr, { recursive: true });
      writeFileSync(dest ?? join(paths.omr, name.toLowerCase().replace(/\s+/g, '-')), Buffer.from(dl.content, 'base64'));
      out.push(`   downloaded ${name} (${Buffer.from(dl.content, 'base64').length} bytes)`);
      delete rest.download.content;
    }
    out.push(`   ${JSON.stringify(rest).slice(0, 600)}`);
    const urls = [...new Set([...String(effHtml ?? '').matchAll(/https?:\/\/[^"'\s<>]+/g)].map((m) => m[0]))].filter((u) => /omr|library|\.mpd|\.ldr/i.test(u));
    out.push(...urls.slice(0, 20).map((u) => `   url ${u}`));
  }
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  if (flag('livewire')) {
    // --livewire setId:modelId [setId:modelId...]
    const i = process.argv.indexOf('--livewire');
    for (const pair of process.argv.slice(i + 1).filter((a) => !a.startsWith('--'))) {
      const [setId, modelId] = pair.split(':');
      try {
        console.log((await livewireDownload(setId, modelId)).join('\n'));
      } catch (e) {
        console.log(`# livewire ${pair}: ${e}`);
      }
    }
  } else if (flag('discover')) {
    const i = process.argv.indexOf('--discover');
    await discover(process.argv[i + 1]?.startsWith('--') ? undefined : process.argv[i + 1]);
  } else {
    let failed = 0;
    for (const s of omrSets()) {
      try {
        if (s.livewire) {
          if (!existsSync(omrPath(s))) {
            const [setId, modelId] = s.livewire.split(':');
            const log = await livewireDownload(setId, modelId, omrPath(s));
            if (!existsSync(omrPath(s))) throw new Error(log.join(' | '));
          }
          console.log(`have    ${omrPath(s)}`);
          continue;
        }
        await download(s.url ?? OMR_BASE + encodeURIComponent(s.file), omrPath(s), 3650);
      } catch (e) {
        failed++;
        console.error(`FAILED ${s.set} ${s.file}: ${e}`);
      }
    }
    process.exit(failed ? 1 : 0);
  }
}
