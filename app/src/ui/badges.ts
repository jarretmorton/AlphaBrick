/** Badges for a model's D7 state (Draft · Ready · Locked) and its check result. */
import { readCheck } from '../lib/check.ts';
import { checkResult, modelState, STATE_LABEL, type CheckResult, type StateFields } from '../lib/state.ts';
import { h } from './dom.ts';

export function stateBadge(b: StateFields | null | undefined): HTMLElement {
  const s = modelState(b);
  return h('span', { class: `badge state state-${s}`, title: STATE_DESC[s] }, STATE_LABEL[s]);
}

const STATE_DESC = {
  draft: 'Draft: in work; may fail checks',
  ready: 'Ready: must pass L1–L3',
  locked: 'Locked: frozen; Claude never edits it',
};

export function checkBadge(r: CheckResult): HTMLElement {
  return h('span', { class: `badge check check-${r.state}`, title: 'brick check (check.json)' }, r.label);
}

/** A placeholder check badge, replaced once check.json arrives. */
export function pendingCheckBadge(): HTMLElement {
  return h('span', { class: 'badge check check-pending' }, 'checking…');
}

/** check.json (parsed, or null) to a check badge; a failed fetch shows as such. */
export async function loadCheckBadge(fetchCheck: () => Promise<unknown | null>): Promise<{ badge: HTMLElement; result: CheckResult | null }> {
  try {
    const j = await fetchCheck();
    const result = checkResult(j == null ? null : readCheck(j));
    return { badge: checkBadge(result), result };
  } catch {
    return { badge: h('span', { class: 'badge check check-unreadable', title: 'Could not fetch check.json' }, 'check not loaded'), result: null };
  }
}
