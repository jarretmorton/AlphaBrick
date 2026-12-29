/** The shared draft's bar, its building buttons, the way into it, and its notes. The page does the work. */
import { parseLDraw } from '@alphabrick/core';
import type { DraftStatus, RemoteChange } from '../lib/draft.ts';
import { deviceOf } from '../lib/github.ts';
import type { LiveResult } from '../lib/live-check.ts';
import { claudeLink } from '../lib/new-model.ts';
import { ask } from './ask.ts';
import { copyText, h } from './dom.ts';

/** "Build together" on a model's 3D tab, or on the page of a model with no parts yet. `leaving` gives the question to ask first, if any. */
export function draftCard(o: { href: string; blocked: string | null; empty?: boolean; leaving?: () => string | null }): HTMLElement {
  const slot = h('div');
  const open = async (e: Event) => {
    const text = o.leaving?.();
    if (!text) return;
    e.preventDefault();
    if (await ask(slot, { text, yes: 'Leave them', danger: true })) location.hash = o.href;
  };
  return h(
    'section',
    { class: 'draft-card' },
    h('h3', null, 'Build together'),
    o.blocked
      ? h('p', { class: 'hint' }, `${o.blocked} To build on it, change one part here and save: that makes a copy, and the copy can have a shared draft.`)
      : [
          h('p', { class: 'hint' }, 'Add parts yourself and ask Claude for changes on the same working draft. Edits save as you go; the saved version changes only when you save the finished one.'),
          h('a', { class: 'button primary big', href: o.href, onclick: open }, o.empty ? 'Start building' : 'Open the shared draft'),
          slot,
        ],
  );
}

export function draftTask(slug: string): string {
  return `Work with me on the shared draft of models/${slug}. Follow shared-draft.md. What I want: `;
}

/** On the 3D tab of an open draft: the building buttons, how to bring Claude in, and how to drop the draft. */
export function draftHelp(o: { build: HTMLElement; repo: string; slug: string; saved: string; /** Its question goes in `slot`, under the buttons. */ discard: (slot: HTMLElement) => void }): HTMLElement {
  const note = h('span', { class: 'hint', role: 'status' });
  const slot = h('div');
  const task = draftTask(o.slug);
  return h(
    'section',
    { class: 'draft-card', 'aria-label': 'Building' },
    o.build,
    h('p', { class: 'hint' }, 'Tell Claude what you want in the Claude app. Its changes show up here by themselves and glow green.'),
    h(
      'div',
      { class: 'actions' },
      h('a', { class: 'button', href: claudeLink(o.repo, task), target: '_blank', rel: 'noopener' }, 'Ask Claude'),
      h('button', { type: 'button', onclick: async () => (note.textContent = (await copyText(task)) ? 'Copied: paste it into a Claude chat on this project and add what you want.' : task) }, 'Copy the task'),
      h('button', { type: 'button', class: 'danger', onclick: () => o.discard(slot) }, 'Discard draft'),
    ),
    slot,
    note,
    h('p', { class: 'hint' }, h('a', { href: o.saved }, 'See the saved version'), ', with its full check.'),
  );
}

const STATE: Record<DraftStatus['state'], string> = { saved: 'Saved', unsaved: 'Saving…', saving: 'Saving…', offline: 'Not saved yet, trying again', stopped: 'Not saving' };

export interface DraftBarOptions {
  status: DraftStatus;
  /** The latest check, null before the first one. */
  live: LiveResult | null;
  /** A newer check is running: the last counts stay in place, so nothing moves. */
  checking: boolean;
  liveError: string | null;
  problems(level: string): void;
  openCheck(): void;
}

export interface DraftActionsOptions {
  status: DraftStatus;
  canUndo: boolean;
  canRedo: boolean;
  busy: boolean;
  /** Save finished was tapped once and waits for the second tap. */
  confirming: boolean;
  add(): void;
  undo(): void;
  redo(): void;
  finish(): void;
}

/** The buttons for building, under the model on the 3D tab. */
export function draftActions(o: DraftActionsOptions): HTMLElement[] {
  return [
    h('button', { type: 'button', class: 'primary draft-add', onclick: o.add }, '+ Add part'),
    h('button', { type: 'button', disabled: !o.canUndo, onclick: o.undo }, 'Undo'),
    h('button', { type: 'button', disabled: !o.canRedo, onclick: o.redo }, 'Redo'),
    h('button', { type: 'button', disabled: o.busy || o.status.state === 'stopped', onclick: o.finish }, o.busy ? 'Saving…' : o.confirming ? 'Tap again to save' : 'Save finished'),
  ];
}

export function draftBar(o: DraftBarOptions): (HTMLElement | null)[] {
  const { live, status } = o;
  const chip = (n: number, one: string, many: string, onclick: () => void) => (n ? h('button', { type: 'button', class: 'small draft-chip', disabled: o.checking, onclick }, `${n} ${n === 1 ? one : many}`) : null);
  const clean = live && !live.collisions && !live.loose && !live.other;
  return [
    h('span', { class: `draft-state state-${status.state}`, title: status.error?.message ?? '' }, STATE[status.state]),
    o.liveError ? h('span', { class: 'draft-check' }, 'Check unavailable') : !live || (o.checking && clean) ? h('span', { class: 'draft-check muted' }, 'Checking…') : clean ? h('span', { class: 'draft-check ok' }, 'No problems') : null,
    live ? chip(live.collisions, 'collision', 'collisions', () => o.problems('L2')) : null,
    live ? chip(live.loose, 'loose group', 'loose groups', () => o.problems('L3')) : null,
    live ? chip(live.other, 'other problem', 'other problems', o.openCheck) : null,
    status.error && status.state !== 'saved' && status.state !== 'saving'
      ? h('p', { class: 'draft-error', role: 'alert' }, `${status.error.message} Your edits are kept on this device.`, status.state === 'stopped' ? h('a', { href: '#/settings' }, ' Open settings') : null)
      : null,
  ];
}

/** What to say about someone else's edits, '' when no part changed. */
export function remoteText(c: RemoteChange, summary: string, partName: (part: string) => string): string {
  const device = deviceOf(c.message);
  const who = c.by === 'claude' ? 'Claude' : device ? `Your other device (${device})` : 'Your other device';
  const out: string[] = [];
  if (summary) out.push(`${who}: ${summary.replace(/ -> /g, ' → ')}.`);
  if (c.conflicts.length) {
    const names = [...new Set(c.conflicts.map((x) => parseLDraw(x.base).files.values().next().value?.refs[0]?.file).filter((f): f is string => !!f).map(partName))];
    out.push(`You both changed ${names.length ? names.slice(0, 3).join(', ') : 'the same line'}${names.length > 3 ? ` and ${names.length - 3} more` : ''}: yours stayed.`);
  }
  // Claude's side found the clash and stepped back (brick draft push)
  const kept = /^Kept the draft's version: (.+)$/m.exec(c.message);
  if (kept && c.by === 'claude') out.push(`Claude had also changed ${kept[1]}: yours stayed.`);
  return out.join(' ');
}
