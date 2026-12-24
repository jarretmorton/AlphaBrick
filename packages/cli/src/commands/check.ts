import { existsSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { checkModel, DEFAULT_INSET, type CheckReport, type Issue } from '@alphabrick/check';
import { str, type Args } from '../args.ts';
import { brickLinkColor, libraryColors, loadModel, partMap } from '../context.ts';
import { cameraFile } from '../photo.ts';
import { photoLevelResult } from '../photolevel.ts';
import { poolData, realWorld } from '../rebrickable.ts';
import { ldrawCatalog } from './find.ts';

export const help = `brick check <model> [--inset LDU] [--json] [--out file] [--no-write] [--all] [--minifigs]
  Runs L1–L4, step and pool checks, and with a refs/camera.txt scores the
  model against its photo (L5, information only). Writes check.json next to model.mpd in a
  models/<slug>/ folder (unless --no-write). Exit code 1 if L1–L3 fail.
  --minifigs: look for collisions of minifig parts too (a hand in a bar, a box
  in a sack), which the gate leaves out. For a look only: writes no check.json.`;

export async function run(a: Args): Promise<number> {
  const target = a._[0];
  if (!target) throw new Error(help);
  const ctx = loadModel(target);
  const inset = str(a, 'inset') ? Number(str(a, 'inset')) : DEFAULT_INSET;
  const haveMap = !!partMap().generated;
  const pool = ctx.build.pool?.length ? poolData(ctx.build.pool) : undefined;
  const report = await checkModel(ctx.doc, ctx.resolver, ctx.shadow, {
    inset,
    l2Minifigs: !!a.flags.minifigs,
    // without the library's LDConfig, the model's own !COLOUR lines are not a full table
    colors: libraryColors().size ? new Set(ctx.colors.keys()) : new Set(),
    realWorld: haveMap ? realWorld([...ctx.doc.files.values()].flatMap((f) => f.refs.map((r) => r.file))) : undefined,
    pool,
    brickLinkColor: brickLinkColor(),
    catalog: ldrawCatalog,
    looseOk: ctx.build.loose_ok,
    label: relative(ctx.buildsRoot ?? process.cwd(), ctx.file).replace(/\\/g, '/'),
  });
  if (!haveMap) report.levels.L4.note = 'data/part-map.json not built yet';
  else if (!report.levels.L4.issues.length && report.levels.L4.status === 'skipped')
    report.levels.L4.note = 'Rebrickable dumps not fetched (node scripts/fetch-rebrickable.ts)';
  if (ctx.build.pool?.length && !pool) report.levels.pool.note = 'Rebrickable dumps not fetched; pool not checked';

  if (existsSync(cameraFile(ctx))) report.levels.L5 = await photoLevelResult(ctx);

  const out = str(a, 'out') ?? (ctx.isBuildFolder && !a.flags['no-write'] && !a.flags.minifigs ? join(ctx.dir, 'check.json') : undefined);
  if (out) writeFileSync(out, JSON.stringify(report, null, 2) + '\n');
  if (a.flags.json) console.log(JSON.stringify(report, null, 2));
  else console.log(formatReport(report, !!a.flags.all) + (out ? `\nwrote ${out}` : ''));
  return report.summary.pass ? 0 : 1;
}

const NAMES: Record<string, string> = { L1: 'L1 file', L2: 'L2 collisions', L3: 'L3 connectivity', L4: 'L4 real-world', L5: 'L5 photo match', step: 'step', pool: 'pool' };

export function formatReport(r: CheckReport, all = false): string {
  const lines = [`brick check ${r.model}`];
  for (const [k, l] of Object.entries(r.levels)) {
    const n = l.issues.filter((i) => i.severity !== 'info').length;
    const status = l.status === 'fail' ? 'FAIL' : l.status;
    const extra = n ? `${n} issue${n > 1 ? 's' : ''}` : (l.note ?? '');
    lines.push(`  ${NAMES[k].padEnd(16)} ${status.padEnd(8)} ${extra}`);
  }
  lines.push(
    `  ${r.summary.pass ? 'PASS' : 'FAIL'}: ${r.summary.blocking} blocking, ${r.summary.warnings} warnings; ${r.summary.parts} parts, ${r.summary.submodels} submodels, ${r.summary.steps} steps, ${(r.summary.ms / 1000).toFixed(1)} s (inset ${r.checker.inset} LDU)`,
  );
  const issues: Issue[] = Object.values(r.levels).flatMap((l) => l.issues);
  const order = { block: 0, warn: 1, info: 2 };
  issues.sort((x, y) => order[x.severity] - order[y.severity]);
  const shown = all ? issues : issues.filter((i) => i.severity !== 'info').slice(0, 25);
  if (shown.length) lines.push('');
  for (const i of shown) lines.push(`  ${i.severity === 'block' ? '✗' : i.severity === 'warn' ? '!' : '·'} ${i.level} ${i.code}: ${i.message}`);
  if (shown.length < issues.length) lines.push(`  … ${issues.length - shown.length} more (--all, or see check.json)`);
  return lines.join('\n');
}
