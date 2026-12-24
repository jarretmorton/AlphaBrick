#!/usr/bin/env node
/** brick: the AlphaBrick command line. */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { CHECKER_VERSION } from '@alphabrick/check';
import { parseArgs, type Args } from './args.ts';
import * as check from './commands/check.ts';
import * as compare from './commands/compare.ts';
import * as diff from './commands/diff.ts';
import * as draft from './commands/draft.ts';
import * as find from './commands/find.ts';
import * as fitCamera from './commands/fit-camera.ts';
import * as measure from './commands/measure.ts';
import * as pack from './commands/pack.ts';
import * as partbuild from './commands/partbuild.ts';
import * as parts from './commands/parts.ts';
import * as pool from './commands/pool.ts';
import * as render from './commands/render.ts';

interface Command {
  help: string;
  run(a: Args): Promise<number>;
}
const commands: Record<string, Command> = { check, render, measure, 'fit-camera': fitCamera, compare, pack, find, pool, parts, diff, draft, part: partbuild };
const VALUED = ['camera', 'points', 'at', 'on', 'crop', 'try', 'photo', 'trust', 'start', 'inset', 'out', 'size', 'step', 'limit', 'python', 'message'];

const USAGE = `brick: brick-compatible CAD checks and tools

${Object.values(commands).map((c) => c.help.split('\n')[0]).join('\n')}

brick <command> --help for details. Parts data: LDraw (CC BY 4.0), LDCad
Shadow library (CC BY-SA 4.0), Rebrickable. LEGO is a trademark of the LEGO
Group, which does not sponsor or endorse this project.`;

async function main(argv: string[]): Promise<number> {
  const [name, ...rest] = argv;
  if (!name || name === '--help' || name === '-h' || name === 'help') {
    console.log(USAGE);
    return 0;
  }
  if (name === '--version' || name === 'version') {
    console.log(`brick ${CHECKER_VERSION} (${commit()})`);
    return 0;
  }
  const cmd = commands[name];
  if (!cmd) {
    console.error(`unknown command "${name}"\n\n${USAGE}`);
    return 2;
  }
  const a = parseArgs(rest, VALUED);
  if (a.flags.help || a.flags.h) {
    console.log(cmd.help);
    return 0;
  }
  return cmd.run(a);
}

/** The AlphaBrick commit this CLI runs from (git checkout or bundle VERSION.json). */
function commit(): string {
  const v = new URL('./VERSION.json', import.meta.url);
  if (existsSync(v)) return JSON.parse(readFileSync(v, 'utf8')).commit.slice(0, 12);
  try {
    return execFileSync('git', ['rev-parse', '--short=12', 'HEAD'], { cwd: new URL('.', import.meta.url), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return 'unknown commit';
  }
}

main(process.argv.slice(2)).then(
  (code) => process.exit(code),
  (e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  },
);
