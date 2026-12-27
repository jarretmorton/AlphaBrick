/**
 * Measures model open time on a phone-sized viewport (plan Section 11:
 * ≤3 s on the phone). Builds the app with whatever fixtures exist (run
 * `npm run fixtures` first for the real-part models), serves dist/, and opens
 * each demo model in headless Chromium emulating a Pixel 7 with 4x CPU
 * throttling and a throttled network.
 *
 *   node scripts/perf.ts [--runs 3] [--cpu 4] [--no-build] [--models a,b]
 *
 * Headless Chromium renders WebGL in software (SwiftShader), so "first frame"
 * is pessimistic compared with a phone GPU; fetch, parse and mesh times are
 * CPU-bound and are what the CPU throttle approximates.
 */
import { execSync } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { extname, join } from 'node:path';

const require = createRequire(import.meta.url);
// Playwright is preinstalled in the dev container, not an app dependency (not type-checked)
const { chromium, devices } = require('playwright');

const args = process.argv.slice(2);
const opt = (k: string, d: string) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
const runs = Number(opt('--runs', '3'));
const cpu = Number(opt('--cpu', '4'));
const root = new URL('..', import.meta.url).pathname;
const dist = join(root, 'dist');

if (!args.includes('--no-build')) execSync('npx vite build', { cwd: root, stdio: 'inherit' });

const types: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.map': 'application/json' };
const server = createServer((req, res) => {
  const p = join(dist, decodeURIComponent((req.url ?? '/').split('?')[0]).replace(/\/$/, '/index.html'));
  if (!p.startsWith(dist) || !existsSync(p) || !statSync(p).isFile()) {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, { 'content-type': types[extname(p)] ?? 'application/octet-stream' });
  createReadStream(p).pipe(res);
});
await new Promise<void>((r) => server.listen(0, r));
const port = (server.address() as { port: number }).port;
const base = `http://localhost:${port}/`;

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const listPage = await browser.newPage();
await listPage.goto(base);
const slugs: string[] = await listPage.$$eval('a.model-link', (as) => as.map((a) => (a as HTMLAnchorElement).hash.split('/')[2]));
await listPage.close();
const wanted = opt('--models', '');
const models = slugs.map(decodeURIComponent).filter((s) => !wanted || wanted.split(',').includes(s));

interface Run { cold: number; warm: number; fetch: number; parse: number; meshes: number; firstFrame: number; parts: number; distinct: number; triangles: number; kb: number }
const results: Record<string, Run[]> = {};
for (const slug of models) {
  results[slug] = [];
  for (let i = 0; i < runs; i++) {
    const ctx = await browser.newContext({ ...devices['Pixel 7'] });
    const page = await ctx.newPage();
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
    // roughly "fast 4G": 150 ms RTT, 9 Mbit/s down
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: (9e6 / 8), uploadThroughput: (3e6 / 8) });
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${base}#/demo/${encodeURIComponent(slug)}/view`);
    await page.waitForFunction(() => window.__alphabrick?.timing.total != null || window.__alphabrick?.error, null, { timeout: 120_000 });
    const a = await page.evaluate(() => window.__alphabrick!);
    if (a.error || errors.length) throw new Error(`${slug}: ${a.error ?? errors.join('; ')}`);
    const t = a.timing;
    results[slug].push({ cold: t.start + t.total!, warm: t.total!, fetch: t.fetch!, parse: t.parse!, meshes: t.meshes!, firstFrame: t.firstFrame!, parts: t.parts!, distinct: t.distinctParts!, triangles: t.triangles!, kb: Math.round(t.bytes! / 1024) });
    await ctx.close();
  }
}
await browser.close();
server.close();

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const rows = Object.entries(results).map(([slug, rs]) => {
  const m = (k: keyof Run) => Math.round(median(rs.map((r) => r[k])));
  return { model: slug, parts: m('parts'), distinct: m('distinct'), ktris: Math.round(m('triangles') / 1000), kb: m('kb'), fetch: m('fetch'), parse: m('parse'), meshes: m('meshes'), firstFrame: m('firstFrame'), warm: m('warm'), cold: m('cold') };
});
console.log(`\nPixel 7 viewport, ${cpu}x CPU throttle, 150 ms RTT / 9 Mbit/s, SwiftShader WebGL; median of ${runs} (ms)`);
console.table(rows);
mkdirSync(join(root, 'perf-results'), { recursive: true });
writeFileSync(join(root, 'perf-results', `perf-${new Date().toISOString().replace(/[:.]/g, '-')}.json`), JSON.stringify({ cpu, runs, rows, results }, null, 2));
