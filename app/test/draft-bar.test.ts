// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import type { DraftStatus } from '../src/lib/draft.ts';
import type { LiveResult } from '../src/lib/live-check.ts';
import { draftBar } from '../src/ui/draft-bar.ts';

const live = (n: Partial<LiveResult>) => ({ text: '', summary: {}, collisions: 0, loose: 0, other: 0, ...n }) as LiveResult;
const bar = (l: LiveResult | null, checking: boolean, liveError: string | null = null) =>
  draftBar({ status: { state: 'saved', error: null } as unknown as DraftStatus, live: l, checking, liveError, problems() {}, openCheck() {} }).filter((e) => e !== null);
const words = (els: HTMLElement[]) => els.map((e) => e.textContent);

describe('the draft bar', () => {
  it('keeps the counts in place while a newer check runs, so the view below does not move', () => {
    const before = bar(live({ loose: 11 }), false);
    const during = bar(live({ loose: 11 }), true);
    expect(words(before)).toEqual(['Saved', '11 loose groups']);
    expect(words(during)).toEqual(words(before));
    // the old counts point at lines that may have moved
    expect((during[1] as HTMLButtonElement).disabled).toBe(true);
    expect((before[1] as HTMLButtonElement).disabled).toBe(false);
  });

  it('never says No problems about parts it has not checked', () => {
    expect(words(bar(null, true))).toEqual(['Saved', 'Checking…']);
    expect(words(bar(live({}), true))).toEqual(['Saved', 'Checking…']);
    expect(words(bar(live({}), false))).toEqual(['Saved', 'No problems']);
    expect(words(bar(null, true, 'x'))).toEqual(['Saved', 'Check unavailable']);
  });
});
