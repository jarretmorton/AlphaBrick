/** Folders and model management (DECISIONS J7): folders.yaml, grouping, move and delete commits. */
import { describe, expect, it } from 'vitest';
import {
  deleteBlock,
  deleteMessage,
  folderNames,
  folderOf,
  groupByFolder,
  moveBlock,
  namedSource,
  readFoldersYaml,
  setFolder,
  sourcedBy,
  type FolderModel,
} from '../src/lib/folders.ts';
import { fromBase64, GitHubClient, GitHubError, toBase64 } from '../src/lib/github.ts';
import { deleteModel, moveModel } from '../src/lib/manage.ts';
import { versionBuildYaml } from '../src/lib/swap.ts';
import { readBuildYaml } from '../src/source.ts';
import { FOLDERS_YAML } from './folders-yaml.ts';


describe('folders.yaml', () => {
  it('reads the four starting folders in order, with descriptions and the locked sets by slug', () => {
    const f = readFoldersYaml(FOLDERS_YAML);
    expect(f.map((x) => x.name)).toEqual(['My builds', 'Reference', 'Evals', 'Held-out']);
    expect(f[0].description).toBe("Jarret's own models, built from photos or by hand, and their new versions.");
    expect(f[1].models).toEqual(['omr-1621-1-lunar-mpv-vehicle', 'omr-8256-1-go-kart', 'omr-8260-1-tractor', 'omr-889-1-radar-truck']);
    expect(f[2].models).toEqual([]);
  });
  it('takes quoted values and trailing comments, skips other keys and nameless or repeated folders', () => {
    const f = readFoldersYaml(`version: 1\nfolders:\n  - name: "Odd: one"   # note\n    description: 'Quoted'\n    colour: red\n  - description: no name\n  - name: Odd: one\n    description: again\nother:\n  - name: not a folder\n`);
    expect(f).toEqual([{ name: 'Odd: one', description: 'Quoted', models: [] }]);
    expect(readFoldersYaml('')).toEqual([]);
  });
});

const folders = readFoldersYaml(FOLDERS_YAML);
const models: (FolderModel & { holdout?: number })[] = [
  { slug: 'alphy', folder: 'My builds' },
  { slug: 'serpent-island', folder: 'My builds' },
  { slug: 'serpent-island-v2', folder: 'My builds', sources: ['models/serpent-island'] },
  { slug: 'omr-889-1-radar-truck', locked: true },
  { slug: 'eval-t01-2026-12-12', folder: 'Evals' },
  { slug: 'omr-374-1-fire-station', folder: 'Held-out', holdout: 1 },
  { slug: 'scratch', folder: 'Sketches' },
  { slug: 'loose' },
];

describe('grouping', () => {
  it('build.yaml folder: first, then folders.yaml by slug, else unfiled', () => {
    expect(folderOf(models[0], folders)).toBe('My builds');
    expect(folderOf(models[3], folders)).toBe('Reference');
    expect(folderOf({ slug: 'omr-889-1-radar-truck', folder: 'Evals' }, folders)).toBe('Evals');
    expect(folderOf(models[7], folders)).toBeNull();
  });
  it('groups in folders.yaml order (empty ones kept), then other named folders, then unfiled', () => {
    const g = groupByFolder(models, folders);
    expect(g.map((x) => [x.name, x.models.map((m) => m.slug)])).toEqual([
      ['My builds', ['alphy', 'serpent-island', 'serpent-island-v2']],
      ['Reference', ['omr-889-1-radar-truck']],
      ['Evals', ['eval-t01-2026-12-12']],
      ['Held-out', ['omr-374-1-fire-station']],
      ['Sketches', ['scratch']],
      [null, ['loose']],
    ]);
    expect(g[1].description).toMatch(/^Locked OMR sets/);
    expect(g[4].description).toBe('');
    expect(groupByFolder([], folders).map((x) => x.models.length)).toEqual([0, 0, 0, 0]);
    expect(folderNames(models, folders)).toEqual(['My builds', 'Reference', 'Evals', 'Held-out', 'Sketches']);
  });
  it('without folders.yaml, groups by folder: lines alone', () => {
    expect(groupByFolder(models.slice(0, 2), []).map((x) => x.name)).toEqual(['My builds']);
  });
});

describe('setFolder', () => {
  it('replaces the folder: line, keeping its comment and everything else', () => {
    const y = 'title: Alphy\nstatus: draft          # draft | ready\nlocked: false          # true: Claude may not edit\nfolder: My builds      # a folder in folders.yaml (DECISIONS J7b)\npool: []\n';
    const out = setFolder(y, 'Evals');
    expect(out).toBe(y.replace('folder: My builds      #', 'folder: Evals          #'));
    expect(readBuildYaml(out).folder).toBe('Evals');
  });
  it('adds a folder: line after locked:, or status:, title:, or at the top', () => {
    expect(setFolder('title: T\nstatus: draft\nlocked: false\npool: []\n', 'Held-out')).toBe('title: T\nstatus: draft\nlocked: false\nfolder: Held-out       # a folder in folders.yaml (DECISIONS J7b)\npool: []\n');
    expect(setFolder('title: T\nnotes: x\n', 'Evals').split('\n')[1]).toMatch(/^folder: Evals {10}#/);
    expect(setFolder('notes: x\n', 'Evals').split('\n')[0]).toMatch(/^folder: Evals/);
  });
  it('quotes a name YAML would misread, and keeps CRLF', () => {
    const out = setFolder('title: T\r\nfolder: A\r\n', 'Odd: one #2');
    expect(out).toBe('title: T\r\nfolder: "Odd: one #2"\r\n');
    expect(readBuildYaml(out).folder).toBe('Odd: one #2');
  });
});

describe('guards (J7a)', () => {
  it('a sources: entry names a model only as models/<slug>', () => {
    expect(namedSource('models/rover')).toBe('rover');
    expect(namedSource('./models/rover/')).toBe('rover');
    expect(namedSource('refs/rover.jpg')).toBeNull();
    expect(namedSource('models/rover/refs/a.jpg')).toBeNull();
    expect(namedSource('https://library.ldraw.org/omr/sets/98')).toBeNull();
    expect(sourcedBy('serpent-island', models)).toEqual(['serpent-island-v2']);
  });
  it('blocks deleting a locked model and one a new version names, with the reason', () => {
    expect(deleteBlock(models[3], models)).toMatch(/^omr-889-1-radar-truck is locked, so it can't be deleted/);
    expect(deleteBlock(models[1], models)).toBe("serpent-island can't be deleted while serpent-island-v2 names it in sources: (a new version of it). Delete serpent-island-v2 first.");
    expect(deleteBlock(models[2], models)).toBeNull();
    expect(deleteBlock(models[0], models)).toBeNull();
  });
  it("explains that a locked model can't be moved", () => {
    expect(moveBlock(models[3], folders)).toBe(
      "omr-889-1-radar-truck is locked, so it can't be moved: a locked model's build.yaml is never changed. It is in Reference because folders.yaml lists it there. To move it, list its slug under another folder's models: in folders.yaml, or unlock it first (locked: false).",
    );
    expect(moveBlock(models[0], folders)).toBeNull();
  });
  it('the delete message names the model', () => {
    expect(deleteMessage('alphy', 'Alphy (AlphaBrick mascot)', 9, 'abcdef0123').split('\n')[0]).toBe('Delete model alphy (Alphy (AlphaBrick mascot))');
    expect(deleteMessage('x', 'x', 1, 'abcdef0123')).toMatch(/^Delete model x\n\n.*models\/x\/, 1 file\. .*git checkout abcdef0 -- models\/x/);
  });
});

describe('new versions keep the folder', () => {
  it("copies the original's folder: line, or takes the folder folders.yaml lists a locked original in", () => {
    const own = versionBuildYaml('title: A\nlocked: false\nfolder: My builds      # x\npool: []\n', 'a', 'A', 'Changes: x.', '2026-12-15');
    expect(readBuildYaml(own).folder).toBe('My builds');
    const listed = versionBuildYaml('title: R\nlocked: true\npool: []\n', 'r', 'R', 'Changes: x.', '2026-12-15', 'Reference');
    expect(listed.split('\n')[3]).toMatch(/^folder: Reference {6}# a folder in folders.yaml/);
    expect(readBuildYaml(versionBuildYaml(null, 'n', undefined, 's', 'd')).folder).toBeUndefined();
  });
});

// ---- commits -------------------------------------------------------------------

const b64 = (s: string) => toBase64(new TextEncoder().encode(s));
const json = (j: unknown, status = 200) => new Response(JSON.stringify(j), { status, headers: { 'content-type': 'application/json' } });

/** A fake builds repo behind the GitHub API: build.yaml per model, and a tree under each model folder. */
function server(yamls: Record<string, string | null>, opts: { conflicts?: number; readOnly?: boolean; tree?: Record<string, string[]>; truncated?: boolean } = {}) {
  const calls: { method: string; path: string; body?: any }[] = [];
  let heads = 0;
  let conflicts = opts.conflicts ?? 0;
  const tree = opts.tree ?? {};
  const fetch = async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    const u = new URL(url);
    const p = decodeURIComponent(u.pathname.replace('/repos/me/builds', '')) + u.search.replace(/[?&]ref=[^&]*/, '');
    calls.push({ method, path: p, body });
    const accept = (init?.headers as Record<string, string>)?.Accept ?? '';
    if (p === '/git/ref/heads/main') return json({ object: { sha: `head${++heads}` } });
    if (p === '/contents/models') return json(Object.keys(yamls).map((name) => ({ name, path: `models/${name}`, type: 'dir', sha: name, size: 0 })));
    const y = /^\/contents\/models\/([^/]+)\/build\.yaml$/.exec(p);
    if (y) {
      const t = yamls[y[1]];
      if (t == null) return json({ message: 'Not Found' }, 404);
      return accept.includes('raw') ? new Response(t) : json({ type: 'file', sha: `y-${y[1]}`, encoding: 'base64', content: b64(t) });
    }
    if (p.startsWith('/git/commits/')) return json({ tree: { sha: 'root' } });
    if (p === '/git/trees/root') return json({ tree: [{ path: 'models', type: 'tree', sha: 'models' }, { path: 'README.md', type: 'blob', sha: 'r' }] });
    if (p === '/git/trees/models') return json({ tree: Object.keys(yamls).map((s) => ({ path: s, type: 'tree', sha: `t-${s}` })) });
    const t = /^\/git\/trees\/t-([^?]+)\?recursive=1$/.exec(p);
    if (t) return json({ tree: [...(tree[t[1]] ?? ['build.yaml']).map((f) => ({ path: f, type: 'blob' })), { path: 'renders', type: 'tree' }], truncated: !!opts.truncated });
    if (method === 'POST' && opts.readOnly) return json({ message: 'Resource not accessible by personal access token' }, 403);
    if (p === '/git/blobs') return json({ sha: `blob${calls.length}` }, 201);
    if (p === '/git/trees') return json({ sha: 'tree1' }, 201);
    if (p === '/git/commits') return json({ sha: 'c0ffee123456' }, 201);
    if (p === '/git/refs/heads/main') return conflicts-- > 0 ? json({ message: 'Update is not a fast forward' }, 422) : json({ object: { sha: 'c0ffee123456' } });
    return json({ message: 'Not Found' }, 404);
  };
  return { client: new GitHubClient({ repo: 'me/builds', token: 'tok', branch: 'main' }, { fetch }), calls };
}
const posted = (calls: { method: string; path: string; body?: any }[], path: string) => calls.filter((c) => c.method === 'POST' && c.path === path);

describe('moveModel', () => {
  const ALPHY = 'title: Alphy\nstatus: draft\nlocked: false\nfolder: My builds      # a folder in folders.yaml (DECISIONS J7b)\npool: []\n';
  it('commits build.yaml with the new folder: line, one file, the message naming both folders', async () => {
    const { client, calls } = server({ alphy: ALPHY });
    const r = await moveModel(client, 'alphy', 'Evals');
    expect(r).toMatchObject({ commit: 'c0ffee123456', changed: true });
    expect(r.message.split('\n')[0]).toBe('alphy: move to folder Evals (from My builds)');
    const blobs = posted(calls, '/git/blobs');
    expect(blobs).toHaveLength(1);
    expect(new TextDecoder().decode(fromBase64(blobs[0].body.content))).toBe(ALPHY.replace('folder: My builds      #', 'folder: Evals          #'));
    expect(posted(calls, '/git/trees')[0].body.tree).toEqual([{ path: 'models/alphy/build.yaml', mode: '100644', type: 'blob', sha: expect.any(String) }]);
  });
  it('commits nothing when the model is already there; names the shown folder for a model with no folder: line', async () => {
    const same = server({ alphy: ALPHY });
    expect(await moveModel(same.client, 'alphy', 'My builds')).toMatchObject({ changed: false, commit: 'head1' });
    expect(posted(same.calls, '/git/commits')).toHaveLength(0);
    const bare = server({ bare: 'title: Bare\nlocked: false\n' });
    expect((await moveModel(bare.client, 'bare', 'Evals', { from: null })).message).toMatch(/^bare: move to folder Evals \(from unfiled\)/);
  });
  it('refuses a locked model, read at the branch head, and changes nothing', async () => {
    const { client, calls } = server({ radar: 'title: Radar\nstatus: ready\nlocked: true\n' });
    await expect(moveModel(client, 'radar', 'Evals')).rejects.toThrow(/radar is locked, so it can't be moved/);
    expect(calls.filter((c) => c.method !== 'GET')).toHaveLength(0);
  });
  it('starts over when the branch moved; a read-only token says so', async () => {
    const one = server({ alphy: ALPHY }, { conflicts: 1 });
    expect((await moveModel(one.client, 'alphy', 'Evals')).commit).toBe('c0ffee123456');
    expect(one.calls.filter((c) => c.path === '/git/ref/heads/main')).toHaveLength(2);
    const ro = server({ alphy: ALPHY }, { readOnly: true });
    await expect(moveModel(ro.client, 'alphy', 'Evals')).rejects.toMatchObject({ kind: 'read-only' });
  });
});

describe('deleteModel', () => {
  const yamls = {
    alphy: 'title: Alphy (AlphaBrick mascot)\nlocked: false\nsources: ["refs/alphy-front.jpg"]\n',
    island: 'title: Serpent Island\nlocked: false\nsources: ["refs/Serpent Island Submitted.io"]\n',
    'island-v2': 'title: Serpent Island (new version)\nlocked: false\nsources: ["models/island"]\n',
    radar: 'title: Radar\nstatus: ready\nlocked: true\n',
  };
  it('removes every file under the folder in one commit whose message names the model', async () => {
    const { client, calls } = server(yamls, { tree: { alphy: ['build.yaml', 'model.mpd', 'packed.mpd', 'check.json', 'refs/alphy-front.jpg', 'renders/front.png'] } });
    const r = await deleteModel(client, 'alphy');
    expect(r).toMatchObject({ commit: 'c0ffee123456', changed: true, files: 6 });
    expect(r.message.split('\n')[0]).toBe('Delete model alphy (Alphy (AlphaBrick mascot))');
    expect(posted(calls, '/git/blobs')).toHaveLength(0);
    const tree = posted(calls, '/git/trees')[0].body;
    expect(tree.base_tree).toBe('root');
    expect(tree.tree.map((e: any) => [e.path, e.sha])).toEqual(
      ['build.yaml', 'model.mpd', 'packed.mpd', 'check.json', 'refs/alphy-front.jpg', 'renders/front.png'].map((f) => [`models/alphy/${f}`, null]),
    );
    expect(posted(calls, '/git/commits')[0].body).toMatchObject({ parents: ['head1'], message: r.message });
    expect(calls.find((c) => c.method === 'PATCH')!.body).toEqual({ sha: 'c0ffee123456', force: false });
  });
  it('a new version may go; its original, a locked model, or a missing one may not, and nothing is written', async () => {
    expect((await deleteModel(server(yamls).client, 'island-v2')).message).toMatch(/^Delete model island-v2 \(Serpent Island \(new version\)\)/);
    for (const [slug, why] of [
      ['island', "island can't be deleted while island-v2 names it in sources: (a new version of it). Delete island-v2 first."],
      ['radar', "radar is locked, so it can't be deleted"],
      ['gone', 'models/gone is not on main: it may already be deleted'],
    ]) {
      const { client, calls } = server(yamls);
      await expect(deleteModel(client, slug)).rejects.toThrow(why);
      expect(calls.filter((c) => c.method !== 'GET')).toHaveLength(0);
    }
  });
  it('refuses a folder too big to list whole, and starts over when the branch moved', async () => {
    await expect(deleteModel(server(yamls, { truncated: true }).client, 'alphy')).rejects.toBeInstanceOf(GitHubError);
    const moved = server(yamls, { conflicts: 1 });
    expect((await deleteModel(moved.client, 'alphy')).commit).toBe('c0ffee123456');
    expect(moved.calls.filter((c) => c.path === '/git/ref/heads/main')).toHaveLength(2);
    await expect(deleteModel(server(yamls, { readOnly: true }).client, 'alphy')).rejects.toMatchObject({ kind: 'read-only' });
  });
});
