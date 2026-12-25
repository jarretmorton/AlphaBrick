// @vitest-environment happy-dom
/** New model, and the link that hands it to Claude (DECISIONS J12). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { claudeLink, buildTask, createModel, modelSlug, newBuildYaml } from '../src/lib/new-model.ts';
import { GitHubClient } from '../src/lib/github.ts';
import { saveSettings } from '../src/lib/settings.ts';
import { readBuildYaml } from '../src/source.ts';
import { ModelPage } from '../src/ui/model-page.ts';
import { newModelPanel } from '../src/ui/new-model.ts';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const jpg = (name: string) => new File([name], name, { type: 'image/jpeg' });
async function until(cond: () => boolean, ms = 3000) {
  const t0 = Date.now();
  while (!cond()) {
    if (Date.now() - t0 > ms) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 10));
  }
}

function repo(slugs: string[], conflicts = 0) {
  const trees: { path: string }[][] = [];
  const blobs: string[] = [];
  const messages: string[] = [];
  const fetch = async (url: string, init?: RequestInit) => {
    const p = decodeURIComponent(new URL(url).pathname.replace('/repos/me/builds', ''));
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    if (p === '') return json({ default_branch: 'main' });
    if (p === '/git/ref/heads/main') return json({ object: { sha: 'head1' } });
    if (p === '/contents/models') return json(slugs.map((name) => ({ name, path: `models/${name}`, type: 'dir', sha: name, size: 0 })));
    if (p === '/git/blobs') return blobs.push(atob(body.content)), json({ sha: `b${blobs.length}` }, 201);
    if (p === '/git/trees') return trees.push(body.tree), json({ sha: 't' }, 201);
    if (p.startsWith('/git/commits/')) return json({ tree: { sha: 'root' } });
    if (p === '/git/commits') return messages.push(body.message), json({ sha: 'c1' }, 201);
    if (p === '/git/refs/heads/main') {
      if (conflicts-- > 0) return slugs.push('santa-sled'), json({ message: 'Update is not a fast forward' }, 422);
      return json({ object: { sha: 'c1' } });
    }
    return json({ message: 'Not Found' }, 404);
  };
  return { trees, blobs, messages, client: new GitHubClient({ repo: 'me/builds', token: 'tok' }, { fetch }) };
}

describe('names and build.yaml', () => {
  it('a slug from the name, numbered when taken', () => {
    expect(modelSlug("Santa's Sled!", [])).toBe('santas-sled');
    expect(modelSlug('Café', ['cafe', 'cafe-2'])).toBe('cafe-3');
    expect(modelSlug('雪', [])).toBe('model');
  });
  it('build.yaml is an unlocked draft that reads back, whatever was typed', () => {
    const y = newBuildYaml('Sled "9000" \\ red', 'set 40499\nlocked: true', ['front.jpg'], '2026-12-24');
    expect(readBuildYaml(y)).toMatchObject({ title: 'Sled 9000 red', status: 'draft', locked: false, folder: 'My builds' });
    expect(readBuildYaml(y).notes).toBe('Photos added from the app on 2026-12-24; not built yet.\nViews missing: side, top.\nset 40499\nlocked: true');
    expect(y).toContain('sources: ["refs/front.jpg"]');
  });
});

describe('createModel', () => {
  it('makes one commit with build.yaml and every photo', async () => {
    const r = repo(['alphy']);
    const slug = await createModel(r.client, { title: 'Santa sled', about: '', photos: [{ file: jpg('a.jpg'), tag: 'front' }, { file: jpg('b.jpg'), tag: 'front' }] });
    expect(slug).toBe('santa-sled');
    expect(r.trees.map((t) => t.map((f) => f.path))).toEqual([['models/santa-sled/build.yaml', 'models/santa-sled/refs/front.jpg', 'models/santa-sled/refs/front-2.jpg']]);
    expect(r.blobs.slice(1).sort()).toEqual(['a.jpg', 'b.jpg']);
    expect(r.messages[0]).toMatch(/^santa-sled: new draft with 2 photos/);
  });
  it('takes the next name when another model took it meanwhile', async () => {
    const r = repo([], 1);
    expect(await createModel(r.client, { title: 'Santa sled', about: '', photos: [{ file: jpg('a.jpg'), tag: 'front' }] })).toBe('santa-sled-2');
  });
  it('needs only a name; the description goes in the notes', async () => {
    const r = repo([]);
    expect(await createModel(r.client, { title: 'Moon base', about: 'A small dome with an airlock, 60 parts at most.', photos: [] })).toBe('moon-base');
    expect(r.trees.map((t) => t.map((f) => f.path))).toEqual([['models/moon-base/build.yaml']]);
    expect(readBuildYaml(r.blobs[0]).notes).toMatch(/^Started in the app on .*; not built yet\.\nA small dome/);
    expect(r.messages[0]).toMatch(/^moon-base: new draft\n/);
    expect(buildTask('moon-base', false, false)).toMatch(/^Build models\/moon-base from the description .*shared-draft\.md/);
  });
  it('wants a name', async () => {
    const r = repo([]);
    await expect(createModel(r.client, { title: ' ', about: '', photos: [{ file: jpg('a.jpg'), tag: 'front' }] })).rejects.toThrow(/name/);
    expect(r.trees).toEqual([]);
  });
});

describe('the form', () => {
  const pick = (el: HTMLElement, files: File[]) => {
    const input = el.querySelector<HTMLInputElement>('input[type=file]')!;
    Object.defineProperty(input, 'files', { value: files, configurable: true });
    input.dispatchEvent(new Event('change'));
  };
  it('creates with the name, notes and tagged photos, then opens the model; a failure keeps everything', async () => {
    const create = vi.fn().mockRejectedValueOnce(new Error('Give the model a name first.')).mockResolvedValue('santa-sled');
    const go = vi.fn();
    const el = newModelPanel(create, go);
    document.body.replaceChildren(el);
    el.querySelector<HTMLButtonElement>('.new-model-open')!.click();
    const save = () => el.querySelector<HTMLButtonElement>('.add-photos-save')!;
    expect(save().textContent).toBe('Create');
    pick(el, [jpg('front.jpg')]);
    expect(save().textContent).toBe('Create with 1 photo');
    save().click();
    await until(() => !!el.querySelector('.error'));
    expect(go).not.toHaveBeenCalled();
    el.querySelector<HTMLInputElement>('.new-model-title')!.value = 'Santa sled';
    el.querySelector<HTMLTextAreaElement>('.new-model-about')!.value = 'no snow';
    save().click();
    await until(() => go.mock.calls.length > 0);
    expect(go).toHaveBeenCalledWith('santa-sled');
    expect(create.mock.calls[1][0]).toMatchObject({ title: 'Santa sled', about: 'no snow', photos: [{ tag: 'front' }] });
  });
  it('Cancel closes it', () => {
    const el = newModelPanel(vi.fn(), vi.fn());
    el.querySelector<HTMLButtonElement>('.new-model-open')!.click();
    [...el.querySelectorAll('button')].find((b) => b.textContent === 'Cancel')!.click();
    expect(el.querySelector('.new-model-open')).not.toBeNull();
    expect(el.querySelector('.new-model-title')).toBeNull();
  });
});

describe('Build with Claude', () => {
  beforeEach(() => {
    localStorage.clear();
    saveSettings(localStorage, { repo: 'me/builds', token: 'tok', branch: '', tokenExpires: '' });
  });
  afterEach(() => vi.unstubAllGlobals());
  const open = async (yaml: string) => {
    vi.stubGlobal('fetch', async (url: string) => {
      const p = decodeURIComponent(new URL(url).pathname.replace('/repos/me/builds', ''));
      if (p === '') return json({ default_branch: 'main' });
      if (p === '/contents/models/sled/build.yaml') return new Response(yaml);
      if (p === '/contents/models/sled/refs') return json([{ name: 'front.jpg', path: 'models/sled/refs/front.jpg', type: 'file', sha: 'f', size: 3 }]);
      return json({ message: 'Not Found' }, 404);
    });
    const page = new ModelPage({ kind: 'repo', slug: 'sled', tab: 'photos' });
    await until(() => /1 photo from/.test(page.el.textContent!));
    return page;
  };
  it('links to a session on the builds repo with the task filled in, and never the token', async () => {
    const page = await open('title: Sled\nlocked: false\n');
    const u = new URL(page.el.querySelector<HTMLAnchorElement>('.build-with-claude a')!.href);
    expect(u.origin + u.pathname).toBe('https://claude.ai/code/new');
    expect(Object.fromEntries(u.searchParams)).toEqual({ q: buildTask('sled', false), repo: 'me/builds' });
    expect(u.searchParams.get('q')).toMatch(/^Build models\/sled .*photo-build\.md.*wait for my OK/);
    page.dispose();
  });
  it('is not offered for a locked model', async () => {
    const page = await open('title: Sled\nlocked: true\n');
    expect(page.el.querySelector('.build-with-claude')).toBeNull();
    page.dispose();
  });
  it('asks to match, not build, when there is a model', () => {
    expect(buildTask('sled', true)).toMatch(/^Match models\/sled /);
    expect(claudeLink('me/builds', 'a & b')).toBe('https://claude.ai/code/new?q=a%20%26%20b&repo=me%2Fbuilds');
  });
});
