/** Plan D7 model states and the check result shown with them. */
import { describe, expect, it } from 'vitest';
import { readCheck } from '../src/lib/check.ts';
import { blockingLine, checkResult, modelState } from '../src/lib/state.ts';
import { readBuildYaml } from '../src/source.ts';
import { failingReport } from './check-reports.ts';

describe('modelState', () => {
  it('reads draft, ready and locked; locked wins over status', () => {
    expect(modelState({ status: 'draft', locked: false })).toBe('draft');
    expect(modelState({ status: 'ready' })).toBe('ready');
    expect(modelState({ status: 'ready', locked: true })).toBe('locked');
    expect(modelState({ status: 'draft', locked: true })).toBe('locked');
  });
  it('treats missing fields, missing build.yaml and unknown words as draft, unlocked', () => {
    expect(modelState({})).toBe('draft');
    expect(modelState(null)).toBe('draft');
    expect(modelState(undefined)).toBe('draft');
    expect(modelState({ status: 'wip' })).toBe('draft');
    expect(modelState({ status: ' Ready ' })).toBe('ready');
  });
  it('from build.yaml text, tolerating missing keys and YAML 1.1 booleans', () => {
    expect(modelState(readBuildYaml('title: A\n'))).toBe('draft');
    expect(modelState(readBuildYaml('title: A\nstatus: ready\n'))).toBe('ready');
    expect(modelState(readBuildYaml('status: ready\nlocked: true\n'))).toBe('locked');
    expect(modelState(readBuildYaml('locked: yes\n'))).toBe('locked');
    expect(modelState(readBuildYaml('locked: True # set by Jarret\n'))).toBe('locked');
    expect(modelState(readBuildYaml('status: ready\nlocked: false\n'))).toBe('ready');
    expect(modelState(readBuildYaml('status: ready\nlocked:\n'))).toBe('ready');
    expect(modelState(readBuildYaml('status: "ready"\n'))).toBe('ready');
    expect(modelState(readBuildYaml(''))).toBe('draft');
  });
});

describe('checkResult', () => {
  it('passing, failing with blocking counts per level, not checked yet', () => {
    expect(checkResult(readCheck({ version: 1, summary: { pass: true, blocking: 0, warnings: 3 }, levels: {} })).label).toBe('passing');
    expect(checkResult(null)).toMatchObject({ state: 'unchecked', label: 'not checked yet' });
    const r = checkResult(readCheck(failingReport));
    expect(r).toMatchObject({ state: 'failing', label: 'failing (6 blocking)', blocking: 6, byLevel: [['L1', 2], ['L2', 1], ['L3', 3]] });
    expect(blockingLine(r)).toBe('6 blocking: L1 2, L2 1, L3 3');
  });
  it('counts only blocking issues in gating levels (warnings and step issues are left out)', () => {
    const r = checkResult(readCheck(failingReport));
    expect(r.byLevel.map(([id]) => id)).toEqual(['L1', 'L2', 'L3']);
  });
  it('uses the listed issues when summary.blocking is missing; no line for passing or unchecked', () => {
    const { summary, ...rest } = failingReport;
    const r = checkResult(readCheck({ ...rest, summary: { pass: false } }));
    expect(r.label).toBe('failing (6 blocking)');
    expect(blockingLine(checkResult(null))).toBeNull();
    expect(blockingLine(checkResult(readCheck({ summary: { pass: true } })))).toBeNull();
  });
  it('an unreadable check.json is not reported as passing or unchecked', () => {
    expect(checkResult(readCheck({ error: 'check.json is not valid JSON' })).state).toBe('unreadable');
  });
});
