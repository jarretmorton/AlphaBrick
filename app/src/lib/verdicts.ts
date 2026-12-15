/**
 * The test record of a held-out or reference set (DECISIONS J9):
 * `models/<slug>/verdicts.yaml` in the builds repo, format in its
 * `templates/verdicts.yaml`. `runs:` keeps the score history (the official
 * held-out run first); `entries:` holds one verdict per failure the checker
 * has ever reported. An issue in check.json matches its entry by code and
 * parts ("<file>:<line>", any order, case ignored), so a floating group
 * reported again for a submodel matches the same entry. Entries no longer in
 * check.json are the failures fixed since.
 */
import type { CheckItem, CheckSummary } from './check.ts';

export type Verdict = 'checker-fixed' | 'data-fixed' | 'model-error' | 'known-limit' | 'open';

export const VERDICTS: Verdict[] = ['model-error', 'known-limit', 'open', 'checker-fixed', 'data-fixed'];

export const VERDICT_LABEL: Record<Verdict, string> = {
  'checker-fixed': 'checker fixed',
  'data-fixed': 'data fixed',
  'model-error': 'model error',
  'known-limit': 'known limit',
  open: 'open',
};

export const VERDICT_DESC: Record<Verdict, string> = {
  'checker-fixed': 'The model was right; a checker change fixed this',
  'data-fixed': 'Connection data was missing or wrong; a data change fixed this',
  'model-error': 'The model is wrong; the check blocks it correctly',
  'known-limit': 'The checker cannot judge this; a decision leaves it blocking',
  open: 'Not settled yet: see the note',
};

export interface VerdictRun {
  /** YYYY-MM-DD */
  date: string;
  /** The AlphaBrick commit whose checker ran. */
  commit: string;
  blocking: number;
  /** The one held-out run. */
  official?: boolean;
  /** holdout | calibrate | builds | rerun */
  source?: string;
  note?: string;
}

export interface VerdictEntry {
  code: string;
  /** "<file>:<line>", as check.json names them. */
  parts: string[];
  message: string;
  /** One of VERDICTS; anything else is kept as written and shown as unknown. */
  verdict: string;
  note: string;
  decision?: string;
  commit?: string;
  date?: string;
}

export interface VerdictRecord {
  set?: string;
  runs: VerdictRun[];
  entries: VerdictEntry[];
}

export const isVerdict = (v: string): v is Verdict => (VERDICTS as string[]).includes(v);

/** A scalar: "JSON-quoted", 'single-quoted', or plain up to a comment. */
function scalar(raw: string): string {
  const t = raw.trim();
  if (t.startsWith('"')) {
    const m = /^"((?:[^"\\]|\\.)*)"/.exec(t);
    if (m) {
      try {
        return JSON.parse(`"${m[1]}"`) as string;
      } catch {
        return m[1];
      }
    }
  }
  if (t.startsWith("'")) {
    const m = /^'((?:[^']|'')*)'/.exec(t);
    if (m) return m[1].replace(/''/g, "'");
  }
  return t.replace(/\s+#.*$/, '').trim();
}

/** A one-line flow list ["a:1", 'b:2', c:3] → its items. */
function flowList(raw: string): string[] {
  const t = raw.trim();
  if (!t.startsWith('[')) return t && !t.startsWith('#') ? [scalar(t)] : [];
  const out: string[] = [];
  const re = /\s*(?:"((?:[^"\\]|\\.)*)"|'((?:[^']|'')*)'|([^,\]]+?))\s*(?:,|\])/gy;
  re.lastIndex = 1;
  let m: RegExpExecArray | null;
  while ((m = re.exec(t))) {
    if (m[1] != null) out.push(scalar(`"${m[1]}"`));
    else if (m[2] != null) out.push(m[2].replace(/''/g, "'"));
    else if (m[3]?.trim()) out.push(m[3].trim());
    if (t[re.lastIndex - 1] === ']') break;
  }
  return out;
}

/**
 * verdicts.yaml as the builds repo writes it (templates/verdicts.yaml):
 * `set:`, then `runs:` and `entries:` as lists of one-line `key: value`
 * maps. Comments, blank lines and unknown keys are skipped; an entry with
 * no code is dropped.
 */
export function readVerdictsYaml(text: string): VerdictRecord {
  const rec: VerdictRecord = { runs: [], entries: [] };
  let list: 'runs' | 'entries' | null = null;
  let cur: Record<string, string | string[]> | null = null;
  const flush = () => {
    if (!cur || !list) return;
    const s = (k: string) => (typeof cur![k] === 'string' ? (cur![k] as string) : undefined);
    if (list === 'runs') {
      const blocking = Number(s('blocking'));
      if (Number.isFinite(blocking)) {
        const run: VerdictRun = { date: s('date') ?? '', commit: s('commit') ?? '', blocking };
        if (/^(true|yes|on)$/i.test(s('official') ?? '')) run.official = true;
        if (s('source')) run.source = s('source');
        if (s('note')) run.note = s('note');
        rec.runs.push(run);
      }
    } else if (s('code')) {
      const e: VerdictEntry = {
        code: s('code')!,
        parts: Array.isArray(cur.parts) ? cur.parts : [],
        message: s('message') ?? '',
        verdict: s('verdict') ?? 'open',
        note: s('note') ?? '',
      };
      for (const k of ['decision', 'commit', 'date'] as const) if (s(k)) e[k] = s(k);
      rec.entries.push(e);
    }
    cur = null;
  };
  for (const raw of text.split(/\r?\n/)) {
    if (!raw.trim() || /^\s*#/.test(raw)) continue;
    const top = /^([A-Za-z_]+):\s*(.*)$/.exec(raw);
    if (top) {
      flush();
      const [, k, v] = top;
      list = k === 'runs' || k === 'entries' ? k : null;
      if (k === 'set') rec.set = scalar(v);
      continue;
    }
    if (!list) continue;
    const m = /^\s*(-\s+)?([A-Za-z_]+):\s*(.*)$/.exec(raw);
    if (!m) continue;
    const [, dash, key, value] = m;
    if (dash) {
      flush();
      cur = {};
    }
    if (!cur) continue;
    cur[key] = key === 'parts' ? flowList(value) : scalar(value);
  }
  flush();
  return rec;
}

/** The match key: code and the parts as a set (case ignored); the message when there are no parts. */
export function matchKey(code: string | undefined, parts: string[], message: string): string {
  const ps = [...new Set(parts.map((p) => p.trim().toLowerCase()))].sort();
  return `${code ?? ''}\n${ps.length ? ps.join('\n') : `msg:${message}`}`;
}

/** A check issue's parts as "<file>:<line>", in the form verdicts.yaml lists them. */
export function itemParts(i: CheckItem): string[] {
  return (i.refs ?? []).filter((r) => r.file && r.line != null).map((r) => `${r.file}:${r.line}`);
}

export const itemKey = (i: CheckItem) => matchKey(i.code, itemParts(i), i.message);
export const entryKey = (e: VerdictEntry) => matchKey(e.code, e.parts, e.message);

/** Entries by key, for matching check.json issues. A key listed twice keeps its first entry. */
export class VerdictIndex {
  private byKey = new Map<string, VerdictEntry>();
  readonly record: VerdictRecord;
  constructor(record: VerdictRecord) {
    this.record = record;
    for (const e of record.entries) {
      const k = entryKey(e);
      if (!this.byKey.has(k)) this.byKey.set(k, e);
    }
  }
  match(i: CheckItem): VerdictEntry | null {
    return this.byKey.get(itemKey(i)) ?? null;
  }
  /** Entries matched by no issue in this check (any level or severity): the failures fixed since. */
  fixedSince(check: CheckSummary | null): VerdictEntry[] {
    const now = new Set(check ? check.levels.flatMap((l) => l.items.map(itemKey)) : []);
    const seen = new Set<string>();
    return this.record.entries.filter((e) => {
      const k = entryKey(e);
      if (now.has(k) || seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }
}

/** The blocking issues of a check (L1–L3). */
export function blockingItems(check: CheckSummary): CheckItem[] {
  return check.levels.filter((l) => l.gate === 'Block').flatMap((l) => l.items.filter((i) => i.severity === 'error'));
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "20 model errors, 26 open, 1 known limit, 2 without a verdict"; "all model errors" when there is one kind. */
export function verdictCounts(items: CheckItem[], index: VerdictIndex): string {
  if (!items.length) return '';
  const counts = new Map<string, number>();
  for (const i of items) {
    const v = index.match(i)?.verdict;
    const k = v == null ? 'none' : isVerdict(v) ? v : 'unknown';
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const name = (k: string, n: number, all = false): string => {
    switch (k) {
      case 'model-error':
        return all ? 'model errors' : plural(n, 'model error');
      case 'known-limit':
        return all ? 'known limits' : plural(n, 'known limit');
      case 'open':
        return all ? 'open' : `${n} open`;
      case 'checker-fixed':
      case 'data-fixed':
        return all ? `marked ${VERDICT_LABEL[k]}` : `${n} marked ${VERDICT_LABEL[k]}`;
      case 'unknown':
        return all ? 'with an unknown verdict' : `${n} with an unknown verdict`;
      default:
        return all ? 'without a verdict' : `${n} without a verdict`;
    }
  };
  const order = [...VERDICTS, 'unknown', 'none'];
  const keys = [...counts.keys()].sort((a, b) => order.indexOf(a) - order.indexOf(b));
  if (keys.length === 1) return items.length === 1 ? name(keys[0], 1) : `all ${name(keys[0], items.length, true)}`;
  return keys.map((k) => name(k, counts.get(k)!)).join(', ');
}

export interface ScoreHistory {
  /** The official held-out run, else the first recorded run. */
  start: VerdictRun | null;
  /** The latest: check.json when given (it is newer than any recorded run), else the last run. */
  latest: { blocking: number; date?: string; commit?: string; fromCheck: boolean } | null;
  /** e.g. "119 → 3, all model errors"; "654 → 47: 20 model errors, 27 open". */
  summary: string;
}

/**
 * The set's score history as the Held-out and Reference folders show it:
 * the official run (or, for a reference set, the first run), then the
 * latest, with the latest blocking issues counted by verdict.
 */
export function scoreHistory(record: VerdictRecord, check: CheckSummary | null): ScoreHistory {
  const start = record.runs.find((r) => r.official) ?? record.runs[0] ?? null;
  const last = record.runs[record.runs.length - 1];
  const fromCheck = !!check && (check.blocking != null || check.ok != null);
  const latest = fromCheck
    ? { blocking: check!.blocking ?? (check!.ok ? 0 : blockingItems(check!).length), fromCheck: true, date: check!.date, commit: check!.commit }
    : last
      ? { blocking: last.blocking, date: last.date, commit: last.commit, fromCheck: false }
      : null;
  if (!start && !latest) return { start, latest, summary: '' };
  const head = start && latest ? `${start.blocking} → ${latest.blocking}` : String((start ?? latest)!.blocking);
  let tail = '';
  if (latest && latest.blocking === 0) tail = start && start.blocking > 0 ? ', all fixed' : ', passing';
  else if (fromCheck) tail = `, ${verdictCounts(blockingItems(check!), new VerdictIndex(record))}`;
  return { start, latest, summary: head + (tail === ', ' ? '' : tail) };
}

/** "official 2026-12-14 (d7ff990)" or "first run 2026-12-12 (36eebdc)". */
export function runLabel(r: VerdictRun): string {
  return `${r.official ? 'official run' : 'first run'} ${r.date}${r.commit ? ` (${r.commit.slice(0, 7)})` : ''}`;
}

/** Every run, one per line, for a tooltip. */
export function runsTitle(record: VerdictRecord): string {
  return record.runs.map((r) => `${r.date} ${r.commit.slice(0, 7)}: ${r.blocking} blocking${r.official ? ' (official)' : ''}${r.note ? `, ${r.note}` : ''}`).join('\n');
}
