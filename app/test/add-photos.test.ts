// @vitest-environment happy-dom
/** Add photos (DECISIONS J11a): view tags, names in refs/, the missing-views note, and saving through the contents API. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addPhotos } from '../src/lib/add-photos.ts';
import { GitHubClient } from '../src/lib/github.ts';
import { missingNote, photoFileName, photoTag } from '../src/lib/photos.ts';
import { saveSettings } from '../src/lib/settings.ts';
import { ModelPage } from '../src/ui/model-page.ts';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
async function until(cond: () => boolean, ms = 3000) {
  const t0 = Date.now();
  while (!cond()) {
    if (Date.now() - t0 > ms) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 10));
  }
}
const jpg = (name: string, body = name) => new File([body], name, { type: 'image/jpeg' });

/** A builds repo that takes contents-API writes; `puts` records them. */
interface Put {
  path: string;
  message: string;
  text: string;
  branch: string;
  auth: string;
}
function repo(files: Record<string, string>, opts: { onPut?: (path: string, n: number) => Response | null } = {}) {
  const puts: Put[] = [];
  let tries = 0;
  const fetch = async (url: string, init?: RequestInit) => {
    const u = new URL(url);
    if (u.pathname === '/repos/me/builds') return json({ full_name: 'me/builds', private: true, default_branch: 'main' });
    const path = decodeURIComponent(u.pathname).replace('/repos/me/builds/contents/', '');
    if (init?.method === 'PUT') {
      const no = opts.onPut?.(path, ++tries);
      if (no) return no;
      if (path in files) return json({ message: `Invalid request.\n\n"sha" wasn't supplied.` }, 422);
      const b = JSON.parse(String(init.body)) as { message: string; content: string; branch: string };
      files[path] = atob(b.content);
      puts.push({ path, message: b.message, text: files[path], branch: b.branch, auth: (init.headers as Record<string, string>).Authorization });
      return json({ commit: { sha: `c${puts.length}` } }, 201);
    }
    if (path in files) return new Response(files[path], { status: 200 });
    const inside = Object.keys(files).filter((f) => f.startsWith(`${path}/`));
    if (!inside.length) return json({ message: 'Not Found' }, 404);
    return json(inside.map((f) => ({ name: f.slice(path.length + 1), path: f, type: 'file', sha: f, size: files[f].length })));
  };
  return { puts, files, fetch, client: new GitHubClient({ repo: 'me/builds', token: 'tok' }, { fetch }) };
}

describe('view tags', () => {
  it('come from a word in the file name', () => {
    expect(['front.jpg', 'alphy-front.jpg', 'Left side.PNG', 'rocket_right.jpg', 'top-2.jpg'].map(photoTag)).toEqual(['front', 'front', 'side', 'side', 'top']);
    // part of a word is not a view
    expect(['IMG_2041.JPG', 'laptop.jpg', 'sidecar.jpg', 'alphy-back.jpg', 'constructor.jpg'].map(photoTag)).toEqual(['other', 'other', 'other', 'other', 'other']);
  });
  it('the note lists the views still missing', () => {
    expect(missingNote([])).toBe('missing: front, side, top');
    expect(missingNote(['front.jpg'])).toBe('missing: side, top');
    expect(missingNote(['alphy-front.jpg', 'alphy-side.jpg', 'alphy-back.jpg'])).toBe('missing: top');
    expect(missingNote(['front.jpg', 'left.jpg', 'top.png', 'img-1.jpg'])).toBe('');
  });
});

describe('names in refs/', () => {
  it('the tag, lowercase, numbered when taken in any format', () => {
    expect(photoFileName('front', jpg('IMG_1.JPEG'), [])).toBe('front.jpg');
    expect(photoFileName('side', new File([''], 'x.png', { type: 'image/png' }), ['front.jpg'])).toBe('side.png');
    expect(photoFileName('front', jpg('a.jpg'), ['Front.PNG', 'front-2.jpg'])).toBe('front-3.jpg');
  });
  it('"other" keeps its own name in lowercase with hyphens, unless that names a view', () => {
    expect(photoFileName('other', jpg('IMG_2041 (Copy).JPG'), [])).toBe('img-2041-copy.jpg');
    expect(photoFileName('other', jpg('Front.jpg'), [])).toBe('photo.jpg');
    expect(photoFileName('other', jpg('写真.jpg'), ['photo.jpg'])).toBe('photo-2.jpg');
  });
  it('refuses what is not a photo', () => {
    expect(() => photoFileName('front', new File([''], 'model.io'), [])).toThrow(/not a JPEG, PNG or WebP/);
    expect(() => photoFileName('front', new File([''], 'a.heic', { type: 'image/heic' }), [])).toThrow(/not a JPEG/);
  });
});

describe('addPhotos', () => {
  const YAML = 'title: Sled\nstatus: draft\nlocked: false\n';
  it('one commit per photo in models/<slug>/refs/, with the same token, bytes unchanged', async () => {
    const r = repo({ 'models/sled/build.yaml': YAML, 'models/sled/refs/front.jpg': 'old' });
    const names = await addPhotos(r.client, 'sled', [{ file: jpg('a.jpg', 'A\u00ff'), tag: 'front' }, { file: jpg('b.jpg'), tag: 'side' }, { file: jpg('c.jpg'), tag: 'side' }]);
    expect(names).toEqual(['front-2.jpg', 'side.jpg', 'side-2.jpg']);
    expect(r.puts.map((p) => p.path)).toEqual(names.map((n) => `models/sled/refs/${n}`));
    expect(r.puts[0]).toMatchObject({ branch: 'main', auth: 'Bearer tok', text: 'A\u00c3\u00bf' });
    expect(r.puts[1].message).toMatch(/^sled: add side photo refs\/side\.jpg\n/);
    expect(r.files['models/sled/refs/front.jpg']).toBe('old');
  });
  it('never touches a locked model, also when it is locked part way', async () => {
    const r = repo({ 'models/sled/build.yaml': 'locked: true   # frozen\n' });
    await expect(addPhotos(r.client, 'sled', [{ file: jpg('a.jpg'), tag: 'front' }])).rejects.toThrow(/locked/);
    expect(r.puts).toEqual([]);
    const s = repo({ 'models/sled/build.yaml': YAML });
    const done: string[] = [];
    await expect(
      addPhotos(s.client, 'sled', [{ file: jpg('a.jpg'), tag: 'front' }, { file: jpg('b.jpg'), tag: 'side' }], (_, n) => {
        done.push(n);
        s.files['models/sled/build.yaml'] = 'locked: true\n';
      }),
    ).rejects.toThrow(/locked/);
    expect(done).toEqual(['front.jpg']);
    expect(s.puts).toHaveLength(1);
  });
  it('tries again when the branch moved, and says when the token is read-only', async () => {
    const r = repo({ 'models/sled/build.yaml': YAML }, { onPut: (_, n) => (n === 1 ? json({ message: 'is at x but expected y' }, 409) : null) });
    expect(await addPhotos(r.client, 'sled', [{ file: jpg('a.jpg'), tag: 'top' }])).toEqual(['top.jpg']);
    const ro = repo({ 'models/sled/build.yaml': YAML }, { onPut: () => json({ message: 'Resource not accessible' }, 403) });
    await expect(addPhotos(ro.client, 'sled', [{ file: jpg('a.jpg'), tag: 'top' }])).rejects.toMatchObject({ kind: 'read-only' });
  });
});

describe('Photos tab', () => {
  beforeEach(() => {
    localStorage.clear();
    document.body.replaceChildren();
    saveSettings(localStorage, { repo: 'me/builds', token: 'tok', branch: '', tokenExpires: '' });
  });
  afterEach(() => vi.unstubAllGlobals());
  const open = async (files: Record<string, string>, opts = {}) => {
    const r = repo(files, opts);
    vi.stubGlobal('fetch', r.fetch);
    const page = new ModelPage({ kind: 'repo', slug: 'sled', tab: 'photos' });
    document.body.append(page.el);
    await until(() => !!page.el.querySelector('.photos-note') && !/Loading/.test(page.el.querySelector('.photos-note')!.textContent!));
    return { r, page, $: <T extends HTMLElement>(s: string) => page.el.querySelector<T>(s) };
  };
  const pick = (input: HTMLInputElement, files: File[]) => {
    Object.defineProperty(input, 'files', { value: files, configurable: true });
    input.dispatchEvent(new Event('change'));
  };
  // no model.mpd yet: a draft waiting for its photos
  const DRAFT = { 'models/sled/build.yaml': 'title: Sled\nstatus: draft\nlocked: false\n' };

  it('asks for three views, the original file and a ruler; saves any number, tagged; notes what is missing', async () => {
    const { r, page, $ } = await open({ ...DRAFT });
    expect($('.photos-missing')!.textContent).toBe('missing: front, side, top');
    $<HTMLButtonElement>('.add-photos-open')!.click();
    expect($('.add-photos-guide')!.textContent).toMatch(/front, side and top.*not a screenshot.*ruler: a minifig or a 2 x 4 brick/);
    pick($<HTMLInputElement>('.add-photos input[type=file]')!, [jpg('my front.jpg'), jpg('IMG_2.JPG'), new File(['x'], 'notes.pdf', { type: 'application/pdf' })]);
    const selects = [...page.el.querySelectorAll<HTMLSelectElement>('.add-photos-list select')];
    expect(selects.map((s) => s.value)).toEqual(['front', 'other']);
    expect([...selects[0].options].map((o) => o.value)).toEqual(['front', 'side', 'top', 'other']);
    expect($('.add-photos')!.textContent).toContain('notes.pdf');
    expect($('.add-photos-missing')!.textContent).toContain('missing: side, top');
    selects[1].value = 'side';
    selects[1].dispatchEvent(new Event('change'));
    expect($('.add-photos-missing')!.textContent).toContain('missing: top');

    expect($('.add-photos-save')!.textContent).toBe('Save 2 photos');
    $<HTMLButtonElement>('.add-photos-save')!.click();
    await until(() => page.el.querySelectorAll('.photo-thumb').length === 2);
    expect(r.puts.map((p) => p.path)).toEqual(['models/sled/refs/front.jpg', 'models/sled/refs/side.jpg']);
    expect($('.photos-missing')!.textContent).toBe('missing: top');
    expect($('.add-photos-open')).not.toBeNull();
    page.dispose();
  });

  it('a failed save keeps the photos that are left, and says why', async () => {
    const { page, $ } = await open({ ...DRAFT }, { onPut: (p: string) => (p.endsWith('side.jpg') ? json({ message: 'no' }, 403) : null) });
    $<HTMLButtonElement>('.add-photos-open')!.click();
    pick($<HTMLInputElement>('.add-photos input[type=file]')!, [jpg('front.jpg'), jpg('side.jpg')]);
    $<HTMLButtonElement>('.add-photos-save')!.click();
    await until(() => !!$('.add-photos .error'));
    expect($('.add-photos .error')!.textContent).toMatch(/^1 saved, the rest not\. .*read-only/);
    expect(page.el.querySelectorAll('.add-photos-list li')).toHaveLength(1);
    page.dispose();
  });

  it('a locked model has no Add photos and no missing note', async () => {
    const { page, $ } = await open({ 'models/sled/build.yaml': 'title: Sled\nlocked: true\n', 'models/sled/refs/front.jpg': 'x' });
    expect($('.add-photos')).toBeNull();
    expect($('.photos-missing')).toBeNull();
    expect(page.el.textContent).toContain('This model is locked, so no photos can be added.');
    page.dispose();
  });
});
