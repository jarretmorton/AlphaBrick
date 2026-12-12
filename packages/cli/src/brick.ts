#!/usr/bin/env node
/** brick: the AlphaBrick command line. */
import { parseArgs, type Args } from './args.ts';
import * as check from './commands/check.ts';
import * as diff from './commands/diff.ts';
import * as find from './commands/find.ts';
import * as pack from './commands/pack.ts';
import * as partbuild from './commands/partbuild.ts';
import * as parts from './commands/parts.ts';
import * as pool from './commands/pool.ts';
import * as render from './commands/render.ts';

interface Command {
  help: string;
  run(a: Args): Promise<number>;
}
const commands: Record<string, Command> = { check, render, pack, find, pool, parts, diff, part: partbuild };
const VALUED = ['inset', 'out', 'size', 'step', 'limit', 'python'];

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

main(process.argv.slice(2)).then(
  (code) => process.exit(code),
  (e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  },
);
