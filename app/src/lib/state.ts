/**
 * Model states (plan D7, amended Dec 12, 2026): draft may sit on main with
 * failing checks; ready must pass L1–L3; locked is frozen (D5). Plus the
 * check result from check.json, as one short label.
 */
import type { CheckSummary } from './check.ts';

export type ModelState = 'draft' | 'ready' | 'locked';

/** What build.yaml says, as read by readBuildYaml (fields may be missing). */
export interface StateFields {
  status?: string;
  locked?: boolean;
}

/**
 * Locked wins over status; anything but `ready` (missing, misspelled, any
 * other word) counts as draft, the state with the fewest promises.
 */
export function modelState(b: StateFields | null | undefined): ModelState {
  if (b?.locked) return 'locked';
  return b?.status?.trim().toLowerCase() === 'ready' ? 'ready' : 'draft';
}

export const STATE_LABEL: Record<ModelState, string> = { draft: 'Draft', ready: 'Ready', locked: 'Locked' };

export type CheckState = 'passing' | 'failing' | 'unchecked' | 'unreadable';

export interface CheckResult {
  state: CheckState;
  /** e.g. "passing", "failing (158 blocking)", "not checked yet" */
  label: string;
  /** Blocking issues, when known. */
  blocking?: number;
  /** Blocking issues per gating level, e.g. [['L1', 8], ['L2', 14], ['L3', 136]]. */
  byLevel: [string, number][];
}

/** null means no check.json next to the model. */
export function checkResult(c: CheckSummary | null | undefined): CheckResult {
  if (!c) return { state: 'unchecked', label: 'not checked yet', byLevel: [] };
  if (c.ok == null) return { state: 'unreadable', label: 'check unreadable', byLevel: [] };
  if (c.ok) return { state: 'passing', label: 'passing', blocking: 0, byLevel: [] };
  const byLevel = c.levels
    .filter((l) => l.gate === 'Block')
    .map((l): [string, number] => [l.id, l.items.filter((i) => i.severity === 'error').length])
    .filter(([, n]) => n > 0);
  const listed = byLevel.reduce((s, [, n]) => s + n, 0);
  const blocking = c.blocking ?? (listed || undefined);
  return { state: 'failing', label: blocking != null ? `failing (${blocking} blocking)` : 'failing', blocking, byLevel };
}

/** One line for a failing model, e.g. "158 blocking: L1 8, L2 14, L3 136". */
export function blockingLine(r: CheckResult): string | null {
  if (r.state !== 'failing') return null;
  const levels = r.byLevel.map(([id, n]) => `${id} ${n}`).join(', ');
  const head = r.blocking != null ? `${r.blocking} blocking` : 'Failing';
  return levels ? `${head}: ${levels}` : head;
}
