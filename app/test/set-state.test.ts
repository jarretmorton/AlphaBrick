import { describe, expect, it } from 'vitest';
import { GitHubClient } from '../src/lib/github.ts';
import { applyMove, moveModel, setYamlLine } from '../src/lib/set-state.ts';
import { FakeGitHub } from './fake-github.ts';

const YAML = 'title: Cart\nstatus: draft          # draft | ready\nlocked: false          # true: Claude may not edit\nnotes: |\n  locked: maybe\n';
const PATH = 'models/cart/build.yaml';

describe('draft, ready, locked', () => {
  it('changes one line and keeps its comment', () => {
    expect(applyMove(YAML, 'ready')).toBe(YAML.replace('status: draft', 'status: ready'));
    const locked = applyMove(YAML, 'lock');
    expect(locked).toBe(YAML.replace('locked: false', 'locked: true'));
    expect(applyMove(locked, 'unlock')).toBe(YAML);
    expect(setYamlLine('title: x', 'locked', 'true')).toBe('title: x\nlocked: true\n');
    expect(setYamlLine('a: 1\r\nstatus: draft\r\n', 'status', 'ready')).toBe('a: 1\r\nstatus: ready\r\n');
  });

  it('goes draft, ready, locked and back, one commit each, and refuses a jump', async () => {
    const gh = new FakeGitHub({ [PATH]: YAML });
    const client = new GitHubClient({ repo: 'me/builds', token: 't' }, { fetch: gh.fetch });
    await expect(moveModel(client, 'cart', 'lock')).rejects.toThrow(/is draft now/);
    await moveModel(client, 'cart', 'ready');
    await moveModel(client, 'cart', 'lock');
    expect(gh.read('main', PATH)).toContain('status: ready          # draft | ready\nlocked: true ');
    await expect(moveModel(client, 'cart', 'draft')).rejects.toThrow(/is locked now/);
    await moveModel(client, 'cart', 'unlock');
    await moveModel(client, 'cart', 'draft');
    expect(gh.read('main', PATH)).toBe(YAML);
  });
});
