/**
 * The checker, run on the shared draft while it is being built: L1-L3 with
 * the same code as `brick check`, in a worker so the 3D view stays smooth.
 * Not a replacement for the full check: no step, real-world or pool checks.
 */
import type { CheckReport, LooseOk } from '@alphabrick/check';
import { readCheck, type CheckSummary } from './check.ts';
import { SITE_PARTS } from './library.ts';
import type { CheckRequest } from './live-check.worker.ts';

export interface LiveResult {
  /** The text this result is about. */
  text: string;
  summary: CheckSummary;
  /** Parts that overlap, floating groups, and other blocking problems. */
  collisions: number;
  loose: number;
  other: number;
}

export function readLive(text: string, report: CheckReport): LiveResult {
  const n = (l: 'L1' | 'L2' | 'L3', code?: string) => report.levels[l].issues.filter((i) => i.severity === 'block' && (!code || i.code === code)).length;
  const loose = n('L3', 'floating');
  return { text, summary: readCheck(report), collisions: n('L2'), loose, other: n('L1') + n('L3') - loose };
}

type Port = Pick<Worker, 'postMessage' | 'terminate'> & { onmessage: ((e: MessageEvent) => void) | null; onerror: ((e: ErrorEvent) => void) | null };

export class LiveCheck {
  onResult: (r: LiveResult) => void = () => {};
  onError: (message: string) => void = () => {};
  private worker: Port | null = null;
  private busy: string | null = null;
  private next: string | null = null;
  private packed: string | null;
  private looseOk: LooseOk[];
  private make: () => Port;

  constructor(o: { packed: string | null; looseOk?: LooseOk[]; worker?: () => Port }) {
    this.packed = o.packed;
    this.looseOk = o.looseOk ?? [];
    this.make = o.worker ?? (() => new Worker(new URL('./live-check.worker.ts', import.meta.url), { type: 'module' }) as Port);
  }

  /** Check this text; while one check runs, only the newest text waits. */
  run(text: string) {
    if (this.busy != null) {
      this.next = text;
      return;
    }
    if (!this.worker) {
      this.worker = this.make();
      this.worker.onmessage = (e) => this.done(e.data as { report?: CheckReport; error?: string });
      this.worker.onerror = (e) => {
        this.worker?.terminate();
        this.worker = null;
        this.done({ error: e.message || 'the check could not start' });
      };
      this.post({ packed: this.packed, looseOk: this.looseOk, site: new URL(SITE_PARTS, document.baseURI).href, text });
    } else this.post({ text });
    this.busy = text;
  }

  private post(m: CheckRequest) {
    this.worker!.postMessage(m);
  }

  private done(r: { report?: CheckReport; error?: string }) {
    const text = this.busy;
    this.busy = null;
    if (text != null && this.next == null) {
      if (r.report) this.onResult(readLive(text, r.report));
      else this.onError(r.error ?? 'the check failed');
    }
    const next = this.next;
    this.next = null;
    if (next != null) this.run(next);
  }

  stop() {
    this.worker?.terminate();
    this.worker = null;
    this.busy = this.next = null;
    this.onResult = this.onError = () => {};
  }
}
