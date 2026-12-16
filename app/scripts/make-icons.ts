/**
 * Writes the app icons from one geometry, so the vector and the PNGs can't
 * diverge.
 *
 * The mark is Alphy, the AlphaBrick mascot (Jarret's own build, models/alphy
 * in the builds repo): white head with round eyes and a fin, antennas on light
 * bluish grey ears, a light bluish grey torso with a white grille, white arm
 * bar, both open-O clip hands (61252) raised, on a green baseplate. Every
 * icon crops to his head and antennas, without the hands (option 43), so it
 * still reads at 16 px; the `body` crop (head, torso, hands) is kept for reuse.
 *
 *   app/public/icon.svg            master: rounded tile with baseplate studs
 *   app/public/favicon.svg         the same, plain green (studs are noise at 16-32 px);
 *                                  the tab icon and the header mark
 *   app/public/favicon-32.png      for browsers that ignore SVG favicons
 *   app/public/apple-touch-icon.png  180 px, square and full-bleed (iOS rounds it)
 *   app/public/icon-192.png, icon-512.png  home-screen icons named in site.webmanifest
 *   app/public/icon-maskable-192.png, -512.png  the manifest's only icons, "any maskable":
 *                                  the same picture shrunk to 2/3 on a baseplate that runs
 *                                  to the edges. Android treats a web app's icon as a full
 *                                  108 dp adaptive layer and shows only the middle 72 dp, so
 *                                  the full-size picture came out 1.5x zoomed on the home
 *                                  screen; at 2/3 the launcher's crop is exactly the 73 frame.
 *                                  Both purposes, because Edge on Android may pick the "any"
 *                                  icon and crop it the same way (HarkenJot found the same).
 *
 *   node scripts/make-icons.ts
 *
 * Rasterises with the Playwright that is preinstalled in the dev container
 * (not an app dependency), like scripts/perf.ts.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const out = join(new URL('..', import.meta.url).pathname, 'public');

const WHITE = '#F4F4F4';
const LBG = '#A0A5A9'; // light bluish grey
const BLACK = '#222222';
const GREEN = '#4B9F4A';
const STUD = '#5DB55B';
const STUD_EDGE = '#3E8A3C';
const OUTLINE = '#2E6B2D';

/** Alphy in a 100 x 100 box (full body); the crop transform is applied by the caller. */
function alphy(opts: { hands: boolean; outline: number } = { hands: true, outline: 0.55 }): string {
  const o = `stroke="${OUTLINE}" stroke-opacity=".6"`;
  const ant = (x: number) =>
    `<line x1="${x}" y1="10" x2="${x}" y2="34" ${o} stroke-width="3.1" stroke-linecap="round"/>` +
    `<circle cx="${x}" cy="9.6" r="3.2" fill="${OUTLINE}" fill-opacity=".6"/>` +
    `<line x1="${x}" y1="10" x2="${x}" y2="34" stroke="${LBG}" stroke-width="1.9" stroke-linecap="round"/>` +
    `<circle cx="${x}" cy="9.6" r="2.6" fill="${LBG}"/>`;
  const clip = (x: number) => `M${x - 2.2} 44.8 A3.7 3.7 0 1 0 ${x + 2.2} 44.8`;
  const eye = (x: number) => `<circle cx="${x}" cy="35.7" r="4.7" fill="${LBG}"/><circle cx="${x}" cy="35.7" r="3" fill="${BLACK}"/>`;
  return [
    ant(34.3),
    ant(65.7),
    opts.hands ? `<path d="${clip(25)}" fill="none" ${o} stroke-width="4.2"/><path d="${clip(75)}" fill="none" ${o} stroke-width="4.2"/>` : '',
    `<g ${o} stroke-width="${opts.outline}" stroke-linejoin="round">`,
    `<polygon points="42.5,17 57,25 57,29 42.5,29" fill="${WHITE}"/>`,
    `<rect x="31" y="31" width="5.5" height="10.5" rx="2.7" fill="${LBG}"/><rect x="63.5" y="31" width="5.5" height="10.5" rx="2.7" fill="${LBG}"/>`,
    `<rect x="33.5" y="27.6" width="33" height="16.2" rx="8.1" fill="${WHITE}"/>`,
    eye(41.6),
    eye(58.4),
    `<rect x="42" y="43.8" width="16" height="4.2" fill="${WHITE}"/>`,
    `<rect x="34" y="47.9" width="32" height="6.3" rx="1" fill="${WHITE}"/>`,
    `<rect x="19" y="56.6" width="62" height="8.8" rx="2.6" fill="${WHITE}"/>`,
    `<rect x="34" y="54.2" width="32" height="17.4" fill="${LBG}"/>`,
    [54.6, 61.3, 68].map((y) => `<rect x="34" y="${y}" width="32" height="2.7" fill="${WHITE}"/>`).join(''),
    `<rect x="34" y="54.6" width="1.9" height="16.1" fill="${WHITE}"/><rect x="64.1" y="54.6" width="1.9" height="16.1" fill="${WHITE}"/>`,
    opts.hands ? `<rect x="21.8" y="52.8" width="6.4" height="17.6" rx=".8" fill="${WHITE}"/><rect x="71.8" y="52.8" width="6.4" height="17.6" rx=".8" fill="${WHITE}"/>` : '',
    `<rect x="35.5" y="71.6" width="13" height="10" fill="${WHITE}"/><rect x="51.5" y="71.6" width="13" height="10" fill="${WHITE}"/>`,
    `</g>`,
    opts.hands ? `<path d="${clip(25)}" fill="none" stroke="${WHITE}" stroke-width="3.1"/><path d="${clip(75)}" fill="none" stroke="${WHITE}" stroke-width="3.1"/>` : '',
  ].join('');
}

function studs(from = 10, to = 100): string {
  let s = '';
  for (let x = from; x < to; x += 16)
    for (let y = from; y < to; y += 16)
      s += `<circle cx="${x}" cy="${y}" r="4.6" fill="${STUD}" stroke="${STUD_EDGE}" stroke-width=".7"/>`;
  return s;
}

/**
 * The crops: `up` (option 73, used for every icon) is head, torso and raised
 * clip hands, moved up so the fin sits at the top edge and the bottom-right
 * corner, where Android draws the browser's badge, holds only the end of a hand;
 * the antenna balls run off the top. `body` (8g, the first icon) is the same
 * crop centred; `head` (43) is the head alone, no hands. Both kept for reuse.
 */
const CROPS = {
  up: { transform: 'translate(-17.5,-19) scale(1.35)', hands: true, outline: 0.55 },
  body: { transform: 'translate(-17.5,-6.5) scale(1.35)', hands: true, outline: 0.55 },
  head: { transform: 'translate(-55,-2.5) scale(2.1)', hands: false, outline: 0.36 },
} as const;

/** Android's adaptive-icon viewport: the middle 72 dp of a 108 dp layer. */
const ADAPTIVE = 72 / 108;

function svg(opts: { studs: boolean; rounded: boolean; crop: keyof typeof CROPS; adaptive?: boolean }): string {
  const crop = CROPS[opts.crop];
  // adaptive: the whole picture at 2/3 about the centre, studs carried out past the edges
  const inner = opts.adaptive ? `<g transform="translate(50,50) scale(${ADAPTIVE}) translate(-50,-50)">` : '';
  const clip = opts.rounded ? '<defs><clipPath id="t"><rect width="100" height="100" rx="22"/></clipPath></defs>' : '';
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">' +
    clip +
    `<g${opts.rounded ? ' clip-path="url(#t)"' : ''}>` +
    `<rect width="100" height="100" fill="${GREEN}"/>` +
    inner +
    (opts.studs ? (opts.adaptive ? studs(-38, 150) : studs()) : '') +
    `<g transform="${crop.transform}">${alphy({ hands: crop.hands, outline: crop.outline })}</g>` +
    (opts.adaptive ? '</g>' : '') +
    '</g></svg>\n'
  );
}

mkdirSync(out, { recursive: true });
const master = svg({ studs: true, rounded: true, crop: 'up' });
const favicon = svg({ studs: false, rounded: true, crop: 'up' });
const square = svg({ studs: true, rounded: false, crop: 'up' });
const adaptive = svg({ studs: true, rounded: false, crop: 'up', adaptive: true });
writeFileSync(join(out, 'icon.svg'), master);
writeFileSync(join(out, 'favicon.svg'), favicon);

const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 1 });
async function png(source: string, size: number, name: string) {
  const src = 'data:image/svg+xml;base64,' + Buffer.from(source).toString('base64');
  await page.setContent(`<body style="margin:0;background:transparent"><img id="i" src="${src}" width="${size}" height="${size}" style="display:block"></body>`);
  await page.waitForFunction(() => (document.getElementById('i') as HTMLImageElement).complete);
  await page.locator('#i').screenshot({ path: join(out, name), omitBackground: true });
}
await png(favicon, 32, 'favicon-32.png');
await png(square, 180, 'apple-touch-icon.png');
await png(master, 192, 'icon-192.png');
await png(master, 512, 'icon-512.png');
// the manifest's icons: 2/3 size, so Android's adaptive crop shows the 73 frame
await png(adaptive, 192, 'icon-maskable-192.png');
await png(adaptive, 512, 'icon-maskable-512.png');
await browser.close();
console.log('wrote icon.svg, favicon.svg, favicon-32.png, apple-touch-icon.png, icon-192.png, icon-512.png, icon-maskable-192.png, icon-maskable-512.png to app/public/');
