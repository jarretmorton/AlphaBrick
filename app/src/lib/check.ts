/**
 * Reads check.json written by `brick check` (plan Section 8; schema in
 * packages/check/src/report.ts, version 1). The reader stays tolerant of
 * other shapes so an older or newer report still shows something useful.
 */

export type LevelStatus = 'pass' | 'fail' | 'warn' | 'skip' | 'unknown';

/** A part an issue points at (report.ts PartRef). */
export interface CheckPartRef {
  /** Index in the checker's flattening of the main model. */
  id?: number;
  part: string;
  color?: number;
  file?: string;
  line?: number;
}

export interface CheckItem {
  severity: 'error' | 'warning' | 'info';
  message: string;
  /** file:line, model or step, when given. */
  where?: string;
  code?: string;
  /** Model file the issue was found in. */
  model?: string;
  /** 1-based step, when the issue is about a step. */
  step?: number;
  refs?: CheckPartRef[];
  /** A floating group's parts as "<file>:<line>", as `loose_ok:` in build.yaml lists them (DECISIONS J3). */
  group?: string[];
  /** The checker's view of a floating group: loose by design, or a mistake, and why (J3). */
  recommendation?: LooseRecommendation;
}

export interface LooseRecommendation {
  kind: 'loose' | 'mistake' | 'unknown';
  reason: string;
}

/**
 * The J3 fields on a floating issue, read tolerantly until lane A's schema is
 * final: `recommendation` as a word ("loose", "loose-ok", "mistake", "fix") or
 * an object {verdict|kind|value, reason}; `reason` beside it. The group is
 * `group` when it is a list, else the parts' "<file>:<line>" (the builds
 * repo's loose_ok: format).
 */
export function readLoose(x: Record<string, unknown>, refs: CheckPartRef[] | undefined): Pick<CheckItem, 'group' | 'recommendation'> {
  const out: Pick<CheckItem, 'group' | 'recommendation'> = {};
  const r = x.recommendation ?? x.recommend ?? x.suggestion;
  let word = '';
  let reason = typeof x.reason === 'string' ? x.reason : '';
  if (typeof r === 'string') word = r;
  else if (isObj(r)) {
    word = String(r.verdict ?? r.kind ?? r.value ?? r.type ?? '');
    if (typeof r.reason === 'string') reason = r.reason;
  } else if (r == null) return out;
  const w = word.toLowerCase();
  const kind: LooseRecommendation['kind'] = /mistake|fix|error|connect|bug/.test(w) ? 'mistake' : /loose|ok|approve|design|accessor|cargo/.test(w) ? 'loose' : 'unknown';
  out.recommendation = { kind, reason };
  if (Array.isArray(x.group) && x.group.length && x.group.every((g) => typeof g === 'string')) out.group = x.group as string[];
  else if (refs?.length && refs.every((r) => r.file && r.line != null)) out.group = refs.map((r) => `${r.file}:${r.line}`);
  else if (typeof x.group === 'string' && x.group) out.group = [x.group];
  return out;
}

export interface CheckLevel {
  id: string;
  label: string;
  gate: 'Block' | 'Warn' | 'Advisory' | 'Info';
  status: LevelStatus;
  items: CheckItem[];
  note?: string;
  stats?: Record<string, number | string>;
}

export interface CheckSummary {
  ok: boolean | null;
  commit?: string;
  date?: string;
  /** e.g. "brick 0.1.0, inset 0.5 LDU" */
  checker?: string;
  blocking?: number;
  warnings?: number;
  ms?: number;
  levels: CheckLevel[];
}

export const LEVELS: { id: string; label: string; gate: CheckLevel['gate']; aliases: string[] }[] = [
  { id: 'L1', label: 'File', gate: 'Block', aliases: ['l1', 'file'] },
  { id: 'L2', label: 'Collisions', gate: 'Block', aliases: ['l2', 'collisions', 'collision'] },
  { id: 'L3', label: 'Connectivity', gate: 'Block', aliases: ['l3', 'connectivity', 'connections'] },
  { id: 'L4', label: 'Real-world', gate: 'Warn', aliases: ['l4', 'realworld', 'real-world', 'real_world'] },
  { id: 'step', label: 'Steps', gate: 'Warn', aliases: ['step', 'steps'] },
  { id: 'pool', label: 'Pool', gate: 'Warn', aliases: ['pool'] },
];

type J = Record<string, unknown>;
const isObj = (v: unknown): v is J => !!v && typeof v === 'object' && !Array.isArray(v);

function statusOf(v: J): LevelStatus | null {
  const s = v.status ?? v.result ?? v.state;
  if (typeof s === 'string') {
    const t = s.toLowerCase();
    if (['pass', 'passed', 'ok', 'success'].includes(t)) return 'pass';
    if (['fail', 'failed', 'error', 'blocked'].includes(t)) return 'fail';
    if (['warn', 'warning', 'warnings'].includes(t)) return 'warn';
    if (['skip', 'skipped', 'n/a', 'none'].includes(t)) return 'skip';
  }
  for (const k of ['pass', 'passed', 'ok']) if (typeof v[k] === 'boolean') return v[k] ? 'pass' : 'fail';
  return null;
}

function whereOf(o: J): string | undefined {
  const parts: string[] = [];
  if (typeof o.file === 'string') parts.push(o.line != null ? `${o.file}:${o.line}` : o.file);
  else if (o.line != null) parts.push(`line ${o.line}`);
  if (typeof o.model === 'string') parts.push(o.model);
  for (const k of ['part', 'parts', 'step', 'submodel']) {
    const v = o[k];
    if (v == null) continue;
    if (Array.isArray(v) && v.some(isObj)) continue; // part refs: shown by highlighting, not as text
    parts.push(`${k} ${Array.isArray(v) ? v.join(', ') : String(v)}`);
  }
  return parts.length ? parts.join(' · ') : undefined;
}

function refsOf(o: J): CheckPartRef[] | undefined {
  const v = o.parts;
  if (!Array.isArray(v)) return typeof o.part === 'string' ? [{ part: o.part, file: typeof o.file === 'string' ? o.file : undefined, line: typeof o.line === 'number' ? o.line : undefined }] : undefined;
  const refs = v.filter(isObj).filter((r) => typeof r.part === 'string').map((r) => ({
    id: typeof r.id === 'number' ? r.id : undefined,
    part: String(r.part),
    color: typeof r.color === 'number' ? r.color : undefined,
    file: typeof r.file === 'string' ? r.file : undefined,
    line: typeof r.line === 'number' ? r.line : undefined,
  }));
  return refs.length ? refs : undefined;
}

function itemsOf(v: unknown, defaultSeverity: CheckItem['severity']): CheckItem[] {
  if (!Array.isArray(v)) return [];
  return v.map((x) => {
    if (typeof x === 'string') return { severity: defaultSeverity, message: x };
    if (isObj(x)) {
      const sev = String(x.severity ?? x.level ?? x.type ?? '').toLowerCase();
      const severity: CheckItem['severity'] = /err|fail|block/.test(sev) ? 'error' : /warn/.test(sev) ? 'warning' : /info/.test(sev) ? 'info' : defaultSeverity;
      const message = String(x.message ?? x.msg ?? x.text ?? x.reason ?? JSON.stringify(x));
      const item: CheckItem = { severity, message, where: whereOf(x) };
      if (typeof x.code === 'string') item.code = x.code;
      if (typeof x.model === 'string') item.model = x.model;
      if (typeof x.step === 'number') item.step = x.step;
      const refs = refsOf(x);
      if (refs) item.refs = refs;
      Object.assign(item, readLoose(x, refs));
      return item;
    }
    return { severity: defaultSeverity, message: String(x) };
  });
}

function levelFrom(def: (typeof LEVELS)[number], v: unknown): CheckLevel {
  const items: CheckItem[] = [];
  let status: LevelStatus | null = null;
  if (isObj(v)) {
    status = statusOf(v);
    items.push(...itemsOf(v.errors ?? v.failures, 'error'));
    items.push(...itemsOf(v.warnings, 'warning'));
    items.push(...itemsOf(v.issues ?? v.items ?? v.findings, def.gate === 'Block' ? 'error' : 'warning'));
    items.push(...itemsOf(v.overage, 'warning'));
    items.push(...itemsOf(v.floating, 'error'));
  } else if (Array.isArray(v)) {
    items.push(...itemsOf(v, def.gate === 'Block' ? 'error' : 'warning'));
  } else if (typeof v === 'boolean') {
    status = v ? 'pass' : 'fail';
  } else if (typeof v === 'string') {
    status = statusOf({ status: v });
  }
  const lvl: Partial<CheckLevel> = {};
  if (isObj(v)) {
    if (typeof v.note === 'string') lvl.note = v.note;
    if (isObj(v.stats)) lvl.stats = v.stats as Record<string, number | string>;
  }
  if (!status) status = items.some((i) => i.severity === 'error') ? 'fail' : items.some((i) => i.severity === 'warning') ? 'warn' : items.length ? 'pass' : 'unknown';
  return { id: def.id, label: def.label, gate: def.gate, status, items, ...lvl };
}

/** Normalise a parsed check.json. Unknown shapes give levels with status "unknown". */
export function readCheck(json: unknown): CheckSummary {
  const root = isObj(json) ? json : {};
  let levelsSrc: J = {};
  if (isObj(root.levels)) levelsSrc = root.levels;
  else if (Array.isArray(root.levels)) {
    for (const l of root.levels) if (isObj(l)) levelsSrc[String(l.id ?? l.level ?? l.name ?? '')] = l;
  } else levelsSrc = root;
  const lowered = new Map(Object.entries(levelsSrc).map(([k, v]) => [k.toLowerCase(), v]));
  // top-level arrays tagged with a level (e.g. warnings: [{level: 'L4', ...}])
  const tagged = new Map<string, unknown[]>();
  for (const key of ['errors', 'warnings', 'issues']) {
    const arr = root[key];
    if (!Array.isArray(arr)) continue;
    for (const x of arr) {
      if (!isObj(x)) continue;
      const lv = String(x.level ?? x.check ?? '').toLowerCase();
      if (!lv) continue;
      const withSev = { severity: key === 'errors' ? 'error' : 'warning', ...x };
      tagged.set(lv, [...(tagged.get(lv) ?? []), withSev]);
    }
  }
  const levels = LEVELS.map((def) => {
    const src = def.aliases.map((a) => lowered.get(a)).find((x) => x !== undefined);
    const lvl = levelFrom(def, src);
    const extra = def.aliases.flatMap((a) => tagged.get(a) ?? []);
    if (extra.length) {
      lvl.items.push(...itemsOf(extra, 'warning'));
      if (lvl.status === 'unknown' || lvl.status === 'pass')
        lvl.status = lvl.items.some((i) => i.severity === 'error') ? 'fail' : 'warn';
    }
    return lvl;
  });
  const summary = isObj(root.summary) ? root.summary : {};
  const okRaw = summary.pass ?? root.ok ?? root.pass ?? root.passed;
  const ok =
    typeof okRaw === 'boolean'
      ? okRaw
      : levels.some((l) => l.status !== 'unknown')
        ? !levels.some((l) => l.gate === 'Block' && l.status === 'fail')
        : null;
  const checker = isObj(root.checker)
    ? `brick ${root.checker.version ?? '?'}${root.checker.inset != null ? `, inset ${root.checker.inset} LDU` : ''}`
    : undefined;
  const num = (x: unknown) => (typeof x === 'number' ? x : undefined);
  return {
    ok,
    checker,
    blocking: num(summary.blocking),
    warnings: num(summary.warnings),
    ms: num(summary.ms),
    commit: typeof root.commit === 'string' ? root.commit : undefined,
    date: typeof (root.date ?? root.generated ?? root.checkedAt) === 'string' ? String(root.date ?? root.generated ?? root.checkedAt) : undefined,
    levels,
  };
}
