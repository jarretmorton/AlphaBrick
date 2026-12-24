/**
 * The catch test (DECISIONS J10h): applies each break in
 * tests/calibration/catch/breaks.yaml to a temporary copy of a reference set
 * that passes, runs `brick check` on the copy, and records which breaks a
 * blocking issue names. The models in AlphaBrick-Builds are only read.
 *
 * Usage: node scripts/catch-test.ts --builds ../AlphaBrick-Builds [--dry-run | --rescore]
 *   --dry-run  verify every edit and check the unbroken sets; no broken copy is checked
 *   --rescore  score the issues recorded in results.json again, without running the checker
 * Runs once: it stops if tests/calibration/catch/results.json exists.
 * Needs: scripts/fetch-ldraw.ts and scripts/fetch-shadow.ts.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml } from 'yaml';
import type { CheckReport, Issue } from '@alphabrick/check';
import { arg, flag } from './lib.ts';

export interface Expectation {
  code: string;
  parts: string[];
  only?: boolean;
}

export interface Break {
  id: string;
  set: string;
  what: string;
  line: number;
  from: string;
  to: string;
  broken: string[];
  expect: 'missed' | Expectation[];
  never?: string[];
  note?: string;
}

/** File names compare in lower case: LDraw ignores case, and the checker reports them lowered. */
const names = (i: Issue) => (i.parts ?? []).map((p) => `${p.file}:${p.line}`.toLowerCase());
/** A floating group is the same finding whether the main model or a submodel reports it. */
const codeOf = (i: Issue) => (i.code === 'submodel-floating' ? 'floating' : i.code);
const issuesOf = (r: CheckReport) => Object.values(r.levels).flatMap((l) => l.issues);

/** The model text with one line changed, deleted (left blank) or duplicated. */
export function applyBreak(text: string, b: Break): string {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/);
  const now = lines[b.line - 1];
  if (now !== b.from) throw new Error(`break ${b.id}: line ${b.line} is "${now}", expected "${b.from}"`);
  if (b.to === 'delete') lines[b.line - 1] = '';
  else if (b.to === 'duplicate') lines.splice(b.line, 0, b.from);
  else lines[b.line - 1] = b.to;
  return lines.join(eol);
}

/** Each part line as check.json names it: "<file>:<line>". */
export function partLines(text: string): Set<string> {
  const out = new Set<string>();
  let file = '';
  text.split(/\r?\n/).forEach((l, i) => {
    const m = /^0 FILE (.+?)\s*$/.exec(l);
    if (m) file = m[1];
    else if (/^\s*1\s/.test(l)) out.add(`${file}:${i + 1}`);
  });
  return out;
}

/** Judge one broken copy's report against the frozen expectation. `clean` is the unbroken set's report. */
export function judge(b: Break, report: CheckReport, clean: CheckReport) {
  const broken = b.broken.map((n) => n.toLowerCase());
  const blocking = issuesOf(report).filter((i) => i.severity === 'block');
  const naming = blocking.filter((i) => names(i).some((n) => broken.includes(n)));
  const caught = naming.length > 0;

  const differences: string[] = [];
  if (b.expect === 'missed') {
    if (caught) differences.push('caught, though a miss was expected');
  } else {
    for (const e of b.expect) {
      const same = blocking.filter((i) => codeOf(i) === e.code);
      const hit = same.find((i) => e.parts.every((p) => names(i).includes(p.toLowerCase())));
      if (!hit) differences.push(`no blocking ${e.code} issue names ${e.parts.join(', ')}`);
      else if (e.only && (same.length !== 1 || names(hit).length !== e.parts.length))
        differences.push(`expected one ${e.code} issue with exactly ${e.parts.length} parts; got ${same.length}, this one with ${names(hit).length}`);
    }
  }
  for (const c of b.never ?? []) if (blocking.some((i) => codeOf(i) === c)) differences.push(`blocking ${c} reported, though none was expected`);

  // a duplicated line moves every later line down by one
  const original = (n: string) => {
    const at = n.lastIndexOf(':');
    const line = Number(n.slice(at + 1));
    return b.to === 'duplicate' && line > b.line ? `${n.slice(0, at)}:${line - 1}` : n;
  };
  const key = (i: Issue, back: (n: string) => string) => `${i.severity} ${i.code} ${names(i).map(back).sort().join(' ')} ${i.subject ?? ''}`;
  const known = new Set(issuesOf(clean).map((i) => key(i, (n) => n)));
  const collateral = issuesOf(report).filter((i) => i.severity !== 'info' && !naming.includes(i) && !known.has(key(i, original)));

  return { caught, asExpected: differences.length === 0, differences, naming: naming.map(slim), collateral: collateral.map(slim) };
}

const slim = (i: Issue) => ({ level: i.level, severity: i.severity, code: i.code, message: i.message, parts: names(i) });

type Recorded = Omit<Issue, 'parts'> & { parts: string[] };

/**
 * Score the recorded run again. results.json keeps every blocking issue of each
 * broken copy (the unbroken sets have none) and every new warning.
 */
function rescore(dir: string): number {
  const out = join(dir, 'results.json');
  const { breaks } = parseYaml(readFileSync(join(dir, 'breaks.yaml'), 'utf8')) as { breaks: Break[] };
  const recorded = JSON.parse(readFileSync(out, 'utf8'));
  const asIssue = (r: Recorded): Issue => ({
    ...r,
    parts: r.parts.map((n) => ({ id: 0, part: '', color: 0, file: n.slice(0, n.lastIndexOf(':')), line: Number(n.slice(n.lastIndexOf(':') + 1)) })),
  });
  const report = (issues: Issue[]) => ({ levels: { all: { issues } } }) as unknown as CheckReport;
  const results = breaks.map((b) => {
    const was = recorded.results.find((r: { id: string }) => r.id === b.id);
    return { id: b.id, set: b.set, what: b.what, ...judge(b, report([...was.naming, ...was.collateral].map(asIssue)), report([])) };
  });
  writeResults(out, { ...recorded, results });
  return 0;
}

function writeResults(out: string, r: { results: ({ id: string; what: string } & ReturnType<typeof judge>)[] } & Record<string, unknown>): void {
  for (const x of r.results) console.log(`${x.id.padEnd(3)} ${x.caught ? 'caught' : 'MISSED'}  ${x.asExpected ? 'as expected' : 'DIFFERS: ' + x.differences.join('; ')}  (${x.what})`);
  const caught = r.results.filter((x) => x.caught).length;
  console.log(`\ncaught ${caught} of ${r.results.length}; ${r.results.filter((x) => !x.asExpected).length} differ from what was expected`);
  writeFileSync(out, JSON.stringify({ ...r, caught }, null, 2) + '\n');
}

function main(): number {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const dir = join(root, 'tests/calibration/catch');
  const out = join(dir, 'results.json');
  const builds = resolve(arg('builds') ?? join(root, '../AlphaBrick-Builds'));
  const dry = flag('dry-run');
  if (flag('rescore')) return rescore(dir);
  if (!dry && existsSync(out)) throw new Error(`${out} exists: the catch test runs once`);

  // the checker must be the one the builds repo is pinned to
  const pin = readFileSync(join(builds, '.alphabrick-version'), 'utf8').replace(/^#.*$/gm, '').trim();
  const git = (...a: string[]) => execFileSync('git', a, { cwd: root, encoding: 'utf8' }).trim();
  const changed = git('diff', '--name-only', pin, '--', 'packages', 'data', 'connections', 'package-lock.json');
  if (changed) throw new Error(`the checker differs from the pinned ${pin}:\n${changed}`);

  const { breaks } = parseYaml(readFileSync(join(dir, 'breaks.yaml'), 'utf8')) as { breaks: Break[] };
  const read = (set: string, f: string) => readFileSync(join(builds, 'models', set, f), 'utf8');
  const tmp = mkdtempSync(join(tmpdir(), 'catch-'));
  const check = (id: string, set: string, text: string): CheckReport => {
    const folder = join(tmp, id, 'models', set);
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, 'model.mpd'), text);
    writeFileSync(join(folder, 'build.yaml'), read(set, 'build.yaml'));
    const r = spawnSync(process.execPath, [join(root, 'packages/cli/src/brick.ts'), 'check', folder, '--json', '--no-write'], { encoding: 'utf8', maxBuffer: 1 << 28 });
    if (r.status !== 0 && r.status !== 1) throw new Error(`${id}: brick check exited ${r.status}\n${r.stderr}`);
    try {
      return JSON.parse(r.stdout);
    } catch {
      throw new Error(`${id}: brick check wrote no report\n${r.stdout.slice(0, 500)}\n${r.stderr}`);
    }
  };

  try {
    // every edit applies as written, and every named part exists, before anything is checked
    const broken = breaks.map((b) => {
      const text = applyBreak(read(b.set, 'model.mpd'), b);
      const parts = partLines(text);
      const named = [...b.broken, ...(b.expect === 'missed' ? [] : b.expect.flatMap((e) => e.parts))];
      for (const n of named) if (!parts.has(n)) throw new Error(`break ${b.id}: no part line at ${n}`);
      return text;
    });
    const clean = new Map<string, CheckReport>();
    for (const set of new Set(breaks.map((b) => b.set))) {
      const r = check('clean', set, read(set, 'model.mpd'));
      console.log(`${set}: ${r.summary.blocking} blocking, unbroken`);
      if (!r.summary.pass) throw new Error(`${set} does not pass unbroken`);
      if (issuesOf(r).some((i) => i.code === 'no-color-table')) throw new Error('LDConfig.ldr not found: run scripts/fetch-ldraw.ts');
      clean.set(set, r);
    }
    if (dry) {
      console.log(`${breaks.length} edits apply as written; no broken copy was checked`);
      return 0;
    }

    const results = breaks.map((b, n) => {
      const r = judge(b, check(b.id, b.set, broken[n]), clean.get(b.set)!);
      return { id: b.id, set: b.set, what: b.what, ...r };
    });
    writeResults(out, {
      run: new Date().toISOString(),
      checker: pin,
      breaksCommit: git('log', '-1', '--format=%H', '--', 'tests/calibration/catch/breaks.yaml'),
      builds: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: builds, encoding: 'utf8' }).trim(),
      caught: 0,
      of: results.length,
      results,
    });
    return 0;
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = main();
