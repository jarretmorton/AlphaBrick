/** check.json reports (brick check v1 schema) shared by the tests. */
const issue = (level: string, severity: string, code: string, n: number) =>
  Array.from({ length: n }, (_, i) => ({ level, severity, code, message: `${code} ${i + 1}`, parts: [{ id: i, part: '3001.dat', color: 4, file: 'model.ldr', line: 3 + i }] }));

export const failingReport = {
  version: 1,
  model: 'models/test/model.mpd',
  checker: { version: '0.1.0', inset: 0.5 },
  summary: { pass: false, blocking: 6, warnings: 2, parts: 9, submodels: 0, steps: 2, ms: 40 },
  levels: {
    L1: { status: 'fail', issues: issue('L1', 'block', 'unresolved', 2) },
    L2: { status: 'fail', issues: issue('L2', 'block', 'collision', 1) },
    L3: { status: 'fail', issues: [...issue('L3', 'block', 'floating', 3), ...issue('L3', 'warn', 'no-connection-data', 1)] },
    L4: { status: 'skipped', issues: [] },
    step: { status: 'warn', issues: issue('step', 'warn', 'floating-at-step', 1) },
    pool: { status: 'skipped', issues: [] },
  },
};

export const passingReport = {
  ...failingReport,
  summary: { ...failingReport.summary, pass: true, blocking: 0 },
  levels: { L1: { status: 'pass', issues: [] }, L2: { status: 'pass', issues: [] }, L3: { status: 'pass', issues: [] } },
};
