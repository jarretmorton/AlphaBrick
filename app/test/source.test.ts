import { describe, expect, it } from 'vitest';
import { GitHubClient } from '../src/lib/github.ts';
import { readBuildYaml, RepoSource, NotFoundError } from '../src/source.ts';
import { SPIKE_NOTES, SPIKE_YAML } from './spike-rover-yaml.ts';

function repo(files: Record<string, string>, dirs: Record<string, string[]> = {}) {
  const seen: string[] = [];
  const client = new GitHubClient(
    { repo: 'me/builds', token: 't' },
    {
      fetch: async (url) => {
        const u = new URL(url);
        const path = decodeURIComponent(u.pathname.replace(/^\/repos\/me\/builds\/contents\//, ''));
        const ref = u.searchParams.get('ref') ?? 'HEAD';
        seen.push(`${path}@${ref}`);
        if (dirs[path]) return new Response(JSON.stringify(dirs[path].map((n) => ({ name: n, path: `${path}/${n}`, type: 'dir', sha: n, size: 0 }))), { status: 200 });
        const body = files[`${path}@${ref}`] ?? files[path];
        return body == null ? new Response('{"message":"Not Found"}', { status: 404 }) : new Response(body, { status: 200 });
      },
      cache: null,
    },
  );
  return { src: new RepoSource({ repo: 'me/builds', token: 't', branch: '', tokenExpires: '' }, client), seen };
}

describe('RepoSource', () => {
  it('prefers packed.mpd and falls back to model.mpd', async () => {
    expect(await repo({ 'models/r/packed.mpd': 'P', 'models/r/model.mpd': 'M' }).src.packed('r')).toEqual({ kind: 'model', text: 'P', file: 'packed.mpd' });
    expect(await repo({ 'models/r/model.mpd': 'M' }).src.packed('r')).toEqual({ kind: 'model', text: 'M', file: 'model.mpd' });
    await expect(repo({}).src.packed('r')).rejects.toBeInstanceOf(NotFoundError);
  });
  it('returns build.yaml for a folder with no model yet instead of failing', async () => {
    expect(await repo({ 'models/spike-rover/build.yaml': SPIKE_YAML }).src.packed('spike-rover')).toEqual({
      kind: 'none',
      build: { title: 'SPIKE rover (as built)', status: 'draft', locked: false, notes: SPIKE_NOTES },
    });
  });
  it('reads check.json, or null when absent, and flags bad JSON', async () => {
    expect(await repo({ 'models/r/check.json': '{"ok":true}' }).src.check('r')).toEqual({ ok: true });
    expect(await repo({}).src.check('r')).toBeNull();
    expect(await repo({ 'models/r/check.json': '{' }).src.check('r')).toEqual({ error: 'check.json is not valid JSON' });
  });
  it('fetches both files at a commit', async () => {
    const { src, seen } = repo({ 'models/r/model.mpd@abc': 'M1', 'models/r/packed.mpd@abc': 'P1' });
    expect(await src.at('r', 'abc')).toEqual({ model: 'M1', packed: 'P1' });
    expect(seen.sort()).toEqual(['models/r/model.mpd@abc', 'models/r/packed.mpd@abc']);
  });
  it('lists model folders with build.yaml titles, folder, held-out batch and sources', async () => {
    const { src } = repo(
      {
        'models/rover/build.yaml': 'title: SPIKE rover (as built)\nstatus: draft          # draft | ready\nlocked: true\n',
        'models/fire/build.yaml': 'title: 374-1 Fire Station (OMR)\nlocked: false\nfolder: Held-out       # a folder in folders.yaml\nholdout: 1             # batch\nsources: ["https://library.ldraw.org/omr/sets/1171"]\n',
      },
      { models: ['rover', 'cart', 'fire'] },
    );
    expect(await src.list()).toEqual([
      { slug: 'rover', title: 'SPIKE rover (as built)', status: 'draft', locked: true, sources: [] },
      { slug: 'cart', title: 'cart' },
      { slug: 'fire', title: '374-1 Fire Station (OMR)', locked: false, folder: 'Held-out', holdout: 1, sources: ['https://library.ldraw.org/omr/sets/1171'] },
    ]);
  });
  it('reads folders.yaml, or no folders when there is none', async () => {
    expect((await repo({ 'folders.yaml': 'folders:\n  - name: Evals\n    description: Test prompts\n' }).src.folders())).toEqual([{ name: 'Evals', description: 'Test prompts', models: [] }]);
    expect(await repo({}).src.folders()).toEqual([]);
  });
});

describe('readBuildYaml', () => {
  it('reads folded notes, as in the spike-rover draft', () => {
    expect(readBuildYaml(SPIKE_YAML).notes).toBe(SPIKE_NOTES);
    expect(readBuildYaml('notes: |\n  line one\n  line two\nsources: []\n').notes).toBe('line one\nline two');
    expect(readBuildYaml('notes: ""\n').notes).toBeUndefined();
  });
  it('reads quoted titles and ignores comments', () => {
    expect(readBuildYaml('title: "Cart: v2"\nstatus: ready # done\nlocked: false\n')).toEqual({ title: 'Cart: v2', status: 'ready', locked: false });
  });
});
