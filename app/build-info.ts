/**
 * Build information injected into the app with Vite `define`: the version
 * from app/package.json, the commit (GITHUB_SHA in the deploy Action, git
 * locally) and the build date (UTC).
 */
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface BuildInfo {
  version: string;
  /** Full commit SHA, or '' when unknown (no git, no GITHUB_SHA). */
  commit: string;
  /** YYYY-MM-DD, UTC. */
  date: string;
}

function gitHead(): string {
  try {
    return execSync('git rev-parse HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    return '';
  }
}

export function buildInfo(env: Record<string, string | undefined> = process.env, now = new Date()): BuildInfo {
  const pkg = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'package.json'), 'utf8')) as { version: string };
  const commit = (env.GITHUB_SHA || gitHead()).trim();
  return { version: pkg.version, commit: /^[0-9a-f]{7,40}$/i.test(commit) ? commit.toLowerCase() : '', date: now.toISOString().slice(0, 10) };
}
