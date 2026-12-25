/**
 * Draft, ready, locked: the owner's moves between a model's states, each one
 * commit that changes a single line of build.yaml. An unlock may change
 * nothing else, or the builds repo's lock guard refuses it.
 */
import { decodeText, encodeText, GitHubError, type GitHubClient } from './github.ts';
import { modelState, type ModelState } from './state.ts';
import { readBuildYaml } from '../source.ts';

export type Move = 'ready' | 'draft' | 'lock' | 'unlock';

/** The moves a state allows: locking comes after ready. */
export const MOVES: Record<ModelState, Move[]> = { draft: ['ready'], ready: ['lock', 'draft'], locked: ['unlock'] };

/** Set a one-line key, keeping its comment and every other line as they are. */
export function setYamlLine(text: string, key: string, value: string): string {
  const re = new RegExp(`^(${key}:[ \\t]*)([^#\\r\\n]*?)([ \\t]*(?:#[^\\r\\n]*)?)(?=\\r?$)`, 'm');
  if (re.test(text)) return text.replace(re, (_, k: string, _old: string, tail: string) => `${k.trimEnd()} ${value}${tail}`);
  return `${text}${text === '' || text.endsWith('\n') ? '' : '\n'}${key}: ${value}\n`;
}

export function applyMove(yaml: string, move: Move): string {
  if (move === 'lock' || move === 'unlock') return setYamlLine(yaml, 'locked', String(move === 'lock'));
  return setYamlLine(yaml, 'status', move);
}

const WHAT: Record<Move, string> = { ready: 'mark ready', draft: 'back to draft', lock: 'lock', unlock: 'unlock' };

export async function moveModel(client: GitHubClient, slug: string, move: Move): Promise<string> {
  const path = `models/${slug}/build.yaml`;
  const branch = await client.branch();
  for (let attempt = 0; ; attempt++) {
    const head = await client.head(branch);
    const file = await client.file(path, head);
    if (!file) throw new Error(`${path} is not on ${branch}.`);
    const { text, encoding } = decodeText(file.bytes);
    const state = modelState(readBuildYaml(text));
    if (!MOVES[state].includes(move)) throw new Error(`The model is ${state} now, so it was left as it is. Reload to see it.`);
    try {
      return await client.commitFiles(branch, head, [{ path, bytes: encodeText(applyMove(text, move), encoding) }], `${slug}: ${WHAT[move]}\n\nSaved from the AlphaBrick app.`);
    } catch (e) {
      if (e instanceof GitHubError && e.kind === 'conflict' && attempt < 2) continue;
      throw e;
    }
  }
}
