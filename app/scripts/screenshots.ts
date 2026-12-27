/**
 * Takes the README screenshots (docs/screenshots/) on a phone viewport,
 * using real models from a local checkout of the builds repo.
 *
 *   node scripts/screenshots.ts --builds ../../alphabrick-builds [--no-build] [--only a,b]
 *
 * Builds the app, serves dist/, and opens it in headless Chromium with the
 * GitHub API answered from the local checkout (repo info, directory
 * listings, raw files, commit history), so no token or network is needed
 * for the builds repo. Library geometry is not fetched: packed.mpd carries
 * its parts. Uses the Playwright preinstalled in the dev container (not an
 * app dependency), like scripts/perf.ts.
 */
import { execFileSync, execSync } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { extname, join, resolve } from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const args = process.argv.slice(2);
const opt = (k: string, d: string) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
const root = new URL('..', import.meta.url).pathname;
const dist = join(root, 'dist');
const builds = resolve(opt('--builds', join(root, '../../alphabrick-builds')));
const outDir = resolve(opt('--out', join(root, '../docs/screenshots')));
const only = opt('--only', '').split(',').filter(Boolean);
const REPO = 'jarretmorton/AlphaBrick-Builds';

if (!existsSync(join(builds, 'models'))) throw new Error(`no models/ in ${builds}: pass --builds <checkout>`);
if (!args.includes('--no-build')) execSync('npx vite build', { cwd: root, stdio: 'inherit' });

const types: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const server = createServer((req, res) => {
  const p = join(dist, decodeURIComponent((req.url ?? '/').split('?')[0]).replace(/\/$/, '/index.html'));
  if (!p.startsWith(dist) || !existsSync(p) || !statSync(p).isFile()) return void res.writeHead(404).end();
  res.writeHead(200, { 'content-type': types[extname(p)] ?? 'application/octet-stream' });
  createReadStream(p).pipe(res);
});
await new Promise<void>((r) => server.listen(0, r));
const port = (server.address() as { port: number }).port;

const git = (...a: string[]) => execFileSync('git', ['-C', builds, ...a], { encoding: 'utf8' });
const head = git('rev-parse', 'HEAD').trim();

/** Answers the app's GitHub API calls for the builds repo from the local checkout. */
function api(url: URL, accept: string): { status: number; body?: string | Buffer; type?: string } {
  const prefix = `/repos/${REPO}`;
  if (url.pathname.toLowerCase() === prefix.toLowerCase()) return { status: 200, body: JSON.stringify({ full_name: REPO, private: true, default_branch: 'main', permissions: { push: true } }) };
  const rest = url.pathname.slice(prefix.length);
  if (rest.startsWith('/git/ref/heads/')) return { status: 200, body: JSON.stringify({ object: { sha: head } }) };
  if (rest === '/commits') {
    const path = url.searchParams.get('path') ?? '';
    const n = url.searchParams.get('per_page') ?? '30';
    const log = git('log', `-n${n}`, '--format=%H%x09%an%x09%aI%x09%s', '--', path).trim();
    const list = log ? log.split('\n').map((l) => { const [sha, name, date, msg] = l.split('\t'); return { sha, commit: { message: msg, author: { name, date } }, author: null }; }) : [];
    return { status: 200, body: JSON.stringify(list) };
  }
  if (rest.startsWith('/contents')) {
    const path = decodeURIComponent(rest.slice('/contents'.length).replace(/^\//, ''));
    const p = join(builds, path);
    if (!p.startsWith(builds) || !existsSync(p)) return { status: 404, body: '{"message":"Not Found"}' };
    if (statSync(p).isDirectory()) {
      const list = readdirSync(p, { withFileTypes: true }).filter((d) => !d.name.startsWith('.')).map((d) => ({
        name: d.name, path: path ? `${path}/${d.name}` : d.name, type: d.isDirectory() ? 'dir' : 'file', sha: head, size: d.isDirectory() ? 0 : statSync(join(p, d.name)).size,
      }));
      return { status: 200, body: JSON.stringify(list) };
    }
    if (accept.includes('raw')) return { status: 200, body: readFileSync(p), type: 'application/octet-stream' };
    return { status: 200, body: JSON.stringify({ name: path.split('/').pop(), path, sha: head, encoding: 'base64', content: readFileSync(p).toString('base64') }) };
  }
  return { status: 404, body: '{"message":"Not Found"}' };
}

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
mkdirSync(outDir, { recursive: true });

async function shot(name: string, hash: string, opts: { theme?: 'light' | 'dark'; wait?: string; then?: (page: any) => Promise<void>; width?: number; height?: number; scale?: number } = {}) {
  if (only.length && !only.includes(name)) return;
  const ctx = await browser.newContext({
    viewport: { width: opts.width ?? 390, height: opts.height ?? 844 },
    deviceScaleFactor: opts.scale ?? 2,
    isMobile: (opts.width ?? 390) < 600,
    hasTouch: (opts.width ?? 390) < 600,
  });
  await ctx.addInitScript(([theme, repo]: string[]) => {
    localStorage.setItem('alphabrick.theme', theme);
    localStorage.setItem('alphabrick.settings.v1', JSON.stringify({ repo, token: 'screenshot', branch: '', tokenExpires: '2099-01-01' }));
  }, [opts.theme ?? 'light', REPO]);
  await ctx.route('https://api.github.com/**', async (route: any) => {
    const req = route.request();
    const r = api(new URL(req.url()), req.headers()['accept'] ?? '');
    await route.fulfill({ status: r.status, body: r.body, headers: { 'content-type': r.type ?? 'application/json', 'access-control-allow-origin': '*', 'access-control-expose-headers': 'etag' } });
  });
  const page = await ctx.newPage();
  await page.goto(`http://localhost:${port}/${hash}`);
  if (opts.wait) await page.getByText(opts.wait, { exact: false }).first().waitFor({ timeout: 120_000 });
  if (opts.then) await opts.then(page);
  await page.waitForTimeout(800);
  await page.screenshot({ path: join(outDir, `${name}.png`) });
  await ctx.close();
  console.log(`docs/screenshots/${name}.png`);
}

/** Scrolls the page so the first element with this text sits just under the sticky header. */
async function top(page: any, text: string, offset = 12) {
  await page.getByText(text, { exact: false }).first().evaluate((el: Element, off: number) => { el.scrollIntoView({ block: 'start' }); document.querySelector('main')!.scrollBy(0, -off); }, offset);
}

const LUNAR = 'omr-1621-1-lunar-mpv-vehicle';
await shot('models', '#/', { wait: 'Reference', then: (p) => p.locator('details.folder', { hasText: 'Reference' }).locator('summary').first().click() });
await shot('view', `#/repo/${LUNAR}/view`, { wait: 'Opened in' });
await shot('alphy', '#/repo/alphy/view', { wait: 'Opened in' });
await shot('steps', '#/repo/alphy/steps?step=8', { wait: 'Step 8' });
await shot('parts', `#/repo/${LUNAR}/parts`, { wait: 'BrickLink', then: (p) => top(p, 'rows checked') });
await shot('photos', '#/repo/alphy/photos', { wait: 'Front', then: async (p) => { await p.waitForFunction(() => [...document.images].filter((i) => i.complete && i.naturalWidth > 0).length >= 3, null, { timeout: 60_000 }); await top(p, 'Front', 330); } });
await shot('check', '#/repo/serpent-island/check', { wait: 'Tap an issue', then: (p) => top(p, 'blocking ·', 150) });
await shot('view-dark', `#/repo/${LUNAR}/view`, { wait: 'Opened in', theme: 'dark' });
await shot('desktop', `#/repo/${LUNAR}/view`, { wait: 'Opened in', width: 1280, height: 800, scale: 1 });

await browser.close();
server.close();
