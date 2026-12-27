// @vitest-environment happy-dom
/** Photos tab: refs/ images listed in build.yaml order, thumbnails, tap to enlarge. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GitHubClient } from '../src/lib/github.ts';
import { orderPhotos, photoLabel } from '../src/lib/photos.ts';
import { saveSettings } from '../src/lib/settings.ts';
import { RepoSource } from '../src/source.ts';
import { ModelPage } from '../src/ui/model-page.ts';
import { noNetwork } from './included.ts';
import CART from '../test-fixtures/small-cart.mpd?raw';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
async function until(cond: () => boolean, ms = 3000) {
  const t0 = Date.now();
  while (!cond()) {
    if (Date.now() - t0 > ms) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 10));
  }
}

const file = (path: string, size = 1000) => ({ name: path.split('/').pop()!, path, type: 'file', sha: path, size });
/** models/alphy as it is in AlphaBrick-Builds: three photos, listed front, side, back in sources:. */
const ALPHY_YAML = 'title: Alphy (AlphaBrick mascot)\nstatus: draft\nlocked: false\nsources: ["refs/alphy-front.jpg", "refs/alphy-side.jpg", "refs/alphy-back.jpg"]\n';
const ALPHY_REFS = [file('models/alphy/refs/alphy-back.jpg'), file('models/alphy/refs/alphy-front.jpg'), file('models/alphy/refs/alphy-side.jpg')];
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0xff, 0xd9]);

/** Requests seen by the stubbed repo, as [path, Accept]. */
let seen: [string, string][] = [];
function stubRepo(files: Record<string, unknown>) {
  saveSettings(localStorage, { repo: 'me/builds', token: 't', branch: '', tokenExpires: '' });
  seen = [];
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const path = decodeURIComponent(new URL(url).pathname).replace('/repos/me/builds/contents/', '');
    seen.push([path, String((init?.headers as Record<string, string>)?.Accept)]);
    const body = files[path];
    if (body == null) return json({ message: 'Not Found' }, 404);
    if (body instanceof Uint8Array) return new Response(new Blob([body as Uint8Array<ArrayBuffer>]), { status: 200, headers: { 'content-type': 'image/jpeg' } });
    return typeof body === 'string' ? new Response(body, { status: 200 }) : json(body);
  });
}

beforeEach(() => {
  localStorage.clear();
  document.body.replaceChildren();
  document.body.className = '';
});
afterEach(() => vi.unstubAllGlobals());

describe('photo order and labels', () => {
  it('labels drop the extension and the model slug', () => {
    expect(photoLabel('alphy-front.jpg', 'alphy')).toBe('Front');
    expect(photoLabel('IMG_2041.JPG', 'alphy')).toBe('IMG 2041');
    expect(photoLabel('alphy.png', 'alphy')).toBe('Alphy');
  });
  it('images only, in sources: order, then the rest by name', () => {
    const entries = [...ALPHY_REFS, file('x/refs/model.io'), file('x/refs/a2.png'), file('x/refs/a10.png'), { ...file('x/refs/old'), type: 'dir' }];
    const names = orderPhotos(entries, ['refs/alphy-front.jpg', 'refs/alphy-side.jpg', 'refs/alphy-back.jpg', 'https://example.com/x.io']).map((e) => e.name);
    expect(names).toEqual(['alphy-front.jpg', 'alphy-side.jpg', 'alphy-back.jpg', 'a2.png', 'a10.png']);
    expect(orderPhotos(ALPHY_REFS).map((e) => e.name)).toEqual(['alphy-back.jpg', 'alphy-front.jpg', 'alphy-side.jpg']);
  });
});

describe('RepoSource photos', () => {
  it('lists refs/ and loads each photo as raw bytes', async () => {
    stubRepo({ 'models/alphy/refs': ALPHY_REFS, 'models/alphy/build.yaml': ALPHY_YAML, 'models/alphy/refs/alphy-front.jpg': JPEG });
    const src = new RepoSource({ repo: 'me/builds', token: 't', branch: '', tokenExpires: '' }, new GitHubClient({ repo: 'me/builds', token: 't' }));
    const photos = await src.photos('alphy');
    expect(photos.map((p) => p.name)).toEqual(['alphy-front.jpg', 'alphy-side.jpg', 'alphy-back.jpg']);
    const blob = await src.photo(photos[0]);
    expect(blob.size).toBe(JPEG.length);
    expect(seen.find(([p]) => p.endsWith('alphy-front.jpg'))?.[1]).toBe('application/vnd.github.raw+json');
    await expect(src.photo(photos[1])).rejects.toThrow(/no longer in the repo/);
  });
  it('a model without refs/ has no photos', async () => {
    stubRepo({ 'models/rover/build.yaml': 'title: Rover\n' });
    const src = new RepoSource({ repo: 'me/builds', token: 't', branch: '', tokenExpires: '' });
    expect(await src.photos('rover')).toEqual([]);
  });
});

describe('Photos tab', () => {
  const alphy = () =>
    stubRepo({
      'models/alphy/packed.mpd': CART,
      'models/alphy/build.yaml': ALPHY_YAML,
      'models/alphy/refs': ALPHY_REFS,
      'models/alphy/refs/alphy-front.jpg': JPEG,
      'models/alphy/refs/alphy-side.jpg': JPEG,
      'models/alphy/refs/alphy-back.jpg': JPEG,
    });

  it('is a tab between Parts and Check', async () => {
    noNetwork();
    const page = new ModelPage({ kind: 'demo', slug: 'alphy', tab: 'view' });
    await until(() => page.el.querySelectorAll('.tabs a').length > 0);
    expect([...page.el.querySelectorAll('.tabs a')].map((a) => a.textContent)).toEqual(['3D', 'Steps', 'Parts', 'Photos', 'Check', 'Diff']);
    page.dispose();
  });

  it('models/alphy: front, side, back thumbnails; tap to enlarge, arrows to page, Escape to close', async () => {
    alphy();
    const page = new ModelPage({ kind: 'repo', slug: 'alphy', tab: 'photos' });
    document.body.append(page.el);
    // the 3D view cannot start here (no WebGL); the photos show regardless
    await until(() => page.el.querySelectorAll('.photo-thumb img[src^="blob:"]').length === 3);
    const thumbs = [...page.el.querySelectorAll<HTMLButtonElement>('.photo-thumb')];
    expect(thumbs.map((t) => t.querySelector('.photo-label')!.textContent)).toEqual(['Front', 'Side', 'Back']);
    expect(page.el.querySelector('.photos-note')!.textContent).toMatch(/^3 photos from refs\//);

    thumbs[1].click();
    const lb = document.querySelector('.lightbox') as HTMLElement;
    expect(lb).not.toBeNull();
    expect(document.body.classList.contains('lb-open')).toBe(true);
    const caption = () => lb.querySelector('.lb-caption')!.textContent;
    const img = lb.querySelector('.lb-img') as HTMLImageElement;
    await until(() => img.getAttribute('src')?.startsWith('blob:') ?? false);
    expect(caption()).toBe('Side · 2 of 3 · alphy-side.jpg');
    // the full view reuses the thumbnail's image: no second download
    expect(seen.filter(([p]) => p.endsWith('alphy-side.jpg'))).toHaveLength(1);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
    expect(caption()).toBe('Back · 3 of 3 · alphy-back.jpg');
    (lb.querySelector('.lb-next') as HTMLButtonElement).click();
    expect(caption()).toBe('Front · 1 of 3 · alphy-front.jpg');
    (lb.querySelector('.lb-prev') as HTMLButtonElement).click();
    expect(caption()).toBe('Back · 3 of 3 · alphy-back.jpg');

    // tap the photo for full size, again to fit
    await until(() => !lb.classList.contains('loading'));
    img.click();
    expect(lb.classList.contains('zoomed')).toBe(true);
    img.click();
    expect(lb.classList.contains('zoomed')).toBe(false);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(document.querySelector('.lightbox')).toBeNull();
    expect(document.body.classList.contains('lb-open')).toBe(false);

    // close button and a tap outside the photo close it too
    thumbs[0].click();
    (document.querySelector('.lb-close') as HTMLButtonElement).click();
    expect(document.querySelector('.lightbox')).toBeNull();
    thumbs[0].click();
    (document.querySelector('.lb-frame') as HTMLElement).click();
    expect(document.querySelector('.lightbox')).toBeNull();
    page.dispose();
  });

  it('a model with no photos, and the included model, say so', async () => {
    stubRepo({ 'models/rover/packed.mpd': CART, 'models/rover/build.yaml': 'title: Rover\n' });
    const page = new ModelPage({ kind: 'repo', slug: 'rover', tab: 'photos' });
    await until(() => /No photos/.test(page.el.querySelector('.panel')!.textContent ?? ''));
    expect(page.el.querySelector('.photos-note')!.textContent).toBe('No photos in models/rover/refs/ yet.');
    expect(page.el.querySelector('.photos-missing')!.textContent).toBe('missing: front, side, top');
    page.dispose();
    noNetwork();
    const demo = new ModelPage({ kind: 'demo', slug: 'small-cart', tab: 'photos' });
    await until(() => /included model/.test(demo.el.querySelector('.panel')!.textContent ?? ''));
    demo.dispose();
  });

  it('a folder with photos but no model.mpd yet shows them under the notes', async () => {
    stubRepo({ 'models/alphy/build.yaml': ALPHY_YAML + 'notes: |\n  Waiting for a model.\n', 'models/alphy/refs': ALPHY_REFS, 'models/alphy/refs/alphy-front.jpg': JPEG, 'models/alphy/refs/alphy-side.jpg': JPEG, 'models/alphy/refs/alphy-back.jpg': JPEG });
    const page = new ModelPage({ kind: 'repo', slug: 'alphy', tab: 'view' });
    document.body.append(page.el);
    await until(() => page.el.querySelectorAll('.no-model .photo-thumb').length === 3);
    expect(page.el.querySelector('.no-model .photos h3')!.textContent).toBe('Photos');
    page.dispose();
  });
});
