export type Level = 'L1' | 'L2' | 'L3' | 'L4' | 'L5' | 'step' | 'pool';
export type Severity = 'block' | 'warn' | 'info';

export interface PartRef {
  id: number;
  part: string;
  color: number;
  /** File and line of the type 1 line that placed the part. */
  file: string;
  line: number;
}

export interface Issue {
  level: Level;
  severity: Severity;
  code: string;
  message: string;
  parts?: PartRef[];
  /** Model file the issue was found in (main model or a submodel). */
  model?: string;
  step?: number;
  /** L1 unresolved and studio-part: the part name the issue is about. */
  subject?: string;
  /**
   * L1 unresolved and studio-part (DECISIONS J2): 2–3 LDraw parts to use
   * instead, best first. For a Studio-only part the first is the part the
   * check used in its place.
   */
  replacements?: { part: string; name: string; reason: string }[];
  /**
   * L3 floating, submodel-floating, loose-item and loose-ok (DECISIONS J3): stable id of
   * the group, "<file>: <n> parts #<hash>". It survives moved lines and edits
   * to other parts; build.yaml `loose_ok:` names groups by it.
   */
  group?: string;
  /** L3 floating groups (J3): loose by design, or likely a mistake, with a one-line reason. */
  recommendation?: { verdict: 'loose' | 'mistake'; reason: string };
}

export interface LevelResult {
  /** `info`: measured, not judged (L5). */
  status: 'pass' | 'fail' | 'warn' | 'skipped' | 'info';
  issues: Issue[];
  /** Free-form measurements (pair tests, timings...). */
  stats?: Record<string, number | string>;
  note?: string;
  /** L5: outline overlap (IoU, 0-1) per color class; colors a photo cannot tell apart share one. */
  colors?: { name: string; codes: number[]; iou: number }[];
}

export interface CheckReport {
  version: 1;
  model: string;
  checker: { version: string; inset: number };
  summary: {
    /** True when L1–L3 have no blocking issues. */
    pass: boolean;
    blocking: number;
    warnings: number;
    parts: number;
    submodels: number;
    steps: number;
    ms: number;
  };
  /** L5 (photo match, advisory) only when the model has refs/camera.txt. */
  levels: Record<Exclude<Level, 'L5'>, LevelResult> & { L5?: LevelResult };
}

export const CHECKER_VERSION = '0.1.0';

export function levelStatus(issues: Issue[], skipped = false): LevelResult['status'] {
  if (skipped) return 'skipped';
  if (issues.some((i) => i.severity === 'block')) return 'fail';
  if (issues.some((i) => i.severity === 'warn')) return 'warn';
  return 'pass';
}
