// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { readTime, StageLog, typedLength } from '../src/ui/stage-log.ts';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const lines = (log: StageLog) => [...log.el.querySelectorAll('.log-lines p')];

test('a message types itself out, stays to be read, then goes', () => {
  const log = new StageLog();
  const text = 'Claude: added 2x Brick 2 x 2.';
  log.say(text);
  const shown = () => lines(log)[0].firstElementChild!.textContent!;
  vi.advanceTimersByTime(200);
  expect(shown().length).toBeGreaterThan(0);
  expect(shown().length).toBeLessThan(text.length);
  expect(log.el.querySelector('[role=status]')!.textContent).toBe(text);
  vi.advanceTimersByTime(1300);
  expect(shown()).toBe(text);
  vi.advanceTimersByTime(readTime(text.length) - 1500);
  expect(lines(log)).toHaveLength(1);
  vi.advanceTimersByTime(3000);
  expect(lines(log)).toHaveLength(0);
});

test('messages stack down, the oldest leaving first', () => {
  const log = new StageLog();
  for (const n of [1, 2, 3, 4, 5]) log.say(`message ${n}`);
  expect(lines(log).map((l) => l.textContent)).toEqual(['message 2', 'message 3', 'message 4', 'message 5']);
  log.dispose();
});

test('a long message types faster', () => {
  expect(typedLength(20, 180)).toBe(10);
  expect(typedLength(400, 1200)).toBe(400);
});
