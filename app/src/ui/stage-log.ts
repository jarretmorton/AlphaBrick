/**
 * Messages written on the wall behind the build: each one types itself out
 * under the last, stays long enough to read, then fades. They lie behind the
 * (see-through) canvas, so they never cover the model or take a tap.
 */
import { h } from './dom.ts';

/** Messages shown at once; older ones go first. */
const KEEP = 4;
const FADE = 900;

/** Letters shown `ms` after a message starts: a quick typing speed, and long messages take no more than 1.2 s. */
export function typedLength(length: number, ms: number): number {
  const all = Math.min(1200, length * 18);
  return ms >= all ? length : Math.floor((length * Math.max(0, ms)) / all);
}

/** How long a message stays after it is typed out: 4 s and reading time. */
export const readTime = (length: number) => 4000 + length * 45;

export class StageLog {
  readonly el: HTMLElement;
  private lines = h('div', { class: 'log-lines', 'aria-hidden': 'true' });
  /** The same words in one go, for screen readers. */
  private spoken = h('div', { class: 'sr-only', role: 'status' });
  private timers = new Map<HTMLElement, ReturnType<typeof setTimeout>>();

  constructor() {
    this.el = h('div', { class: 'stage-log' }, this.lines, this.spoken);
  }

  /** Write a message; `hold` times the usual reading time. Returns a way to take it down early. */
  say(text: string, hold = 1): () => void {
    this.spoken.textContent = text;
    // the untyped rest keeps its room, so words do not jump to the next line half typed
    const shown = h('span', null);
    const rest = h('span', { class: 'log-rest' }, text);
    const line = h('p', null, shown, rest);
    this.lines.append(line);
    while (this.lines.children.length > KEEP) this.drop(this.lines.firstElementChild as HTMLElement);
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const start = performance.now();
    const type = () => {
      const n = still ? text.length : typedLength(text.length, performance.now() - start);
      shown.textContent = text.slice(0, n);
      rest.textContent = text.slice(n);
      if (n < text.length) return void this.timers.set(line, setTimeout(type, 30));
      this.timers.set(line, setTimeout(() => this.fade(line), readTime(text.length) * hold));
    };
    type();
    return () => this.drop(line);
  }

  private fade(line: HTMLElement) {
    line.classList.add('gone');
    this.timers.set(line, setTimeout(() => this.drop(line), FADE));
  }

  private drop(line: HTMLElement) {
    clearTimeout(this.timers.get(line));
    this.timers.delete(line);
    line.remove();
  }

  dispose() {
    for (const t of this.timers.values()) clearTimeout(t);
    this.timers.clear();
  }
}
