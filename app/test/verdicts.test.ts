/** verdicts.yaml (DECISIONS J9): parsing, matching an issue to its entry by code and parts, fixed since, score history. */
import { describe, expect, it } from 'vitest';
import { readCheck } from '../src/lib/check.ts';
import { itemKey, matchKey, readVerdictsYaml, scoreHistory, verdictCounts, VerdictIndex } from '../src/lib/verdicts.ts';

/** As the builds repo writes it (templates/verdicts.yaml), comments and all. */
const YAML = `# Test record for one set (DECISIONS J9).
set: 928-1                # the set number
runs:
  - date: 2026-12-12      # YYYY-MM-DD
    commit: 62606dc
    blocking: 16
    official: true        # the one held-out run
    source: holdout
    note: "Held-out result (Dec 12), recorded unchanged"
  - date: 2026-12-13
    commit: 7e8eed1
    blocking: 7
    source: rerun
  - date: 2026-12-15
    commit: 7bc62a9
    blocking: 3
    source: builds
entries:
  - code: collision
    parts: ["928 - space ship.ldr:47", "928 - space ship.ldr:225"]
    message: "3020.dat \\"Plate 2 x 4\\" (line 47 of 928 - space ship.ldr) intersects 3940.dat \\"Moved to 3940b\\" (line 225 of 928 - space ship.ldr)"
    verdict: model-error
    note: "3020 plate × 3940 support, clears at 1 (triage: model, L)"
    commit: ef6b559
    date: 2026-12-13
  - code: floating
    parts: ["928 - space ship.ldr:225"]
    message: "1 part not connected to the main body in 928 - main model.ldr: 3940.dat (line 225)"
    verdict: open
    note: "10.00 LDU off the plates: misplaced, or stud holders the data lacks (triage gives both readings)"
    commit: ef6b559
    date: 2026-12-13
  - code: floating
    parts: ["928 - white minifig2.ldr:581"]
    message: "1 part not connected to the main body in 928 - main model.ldr: 3959.dat (line 581)"
    verdict: data-fixed
    note: "torch 0.62 LDU from the 3820 hand clip axis; second clip position"
    decision: "J4 #6"     # a quoted value with a hash
    commit: 4fa7f71
    date: 2026-12-13
  - code: floating
    parts: ['928 - base.ldr:429']
    message: '1 part not connected: 3062b.dat (line 429)'
    verdict: data-fixed
    note: round brick between four studs
    commit: 7b255d2
    date: 2026-12-13
`;

const part = (file: string, line: number, p = '3001.dat') => ({ id: 0, part: p, color: 7, file, line });
const issue = (level: string, code: string, parts: ReturnType<typeof part>[], message = 'x', model?: string) => ({ level, severity: 'block', code, message, parts, ...(model ? { model } : {}) });

/** check.json now: the two 3940 issues remain, the 3940 floating repeated for the submodel. */
const CHECK = {
  version: 1,
  summary: { pass: false, blocking: 3, warnings: 0 },
  levels: {
    L1: { status: 'pass', issues: [] },
    L2: { status: 'fail', issues: [issue('L2', 'collision', [part('928 - space ship.ldr', 225), part('928 - Space Ship.ldr', 47)], 'reworded message')] },
    L3: {
      status: 'fail',
      issues: [
        issue('L3', 'floating', [part('928 - space ship.ldr', 225)], '1 part …', '928 - main model.ldr'),
        issue('L3', 'floating', [part('928 - space ship.ldr', 225)], '1 part …', '928 - space ship.ldr'),
      ],
    },
  },
};

describe('readVerdictsYaml', () => {
  const rec = readVerdictsYaml(YAML);
  it('reads set, runs and entries', () => {
    expect(rec.set).toBe('928-1');
    expect(rec.runs).toEqual([
      { date: '2026-12-12', commit: '62606dc', blocking: 16, official: true, source: 'holdout', note: 'Held-out result (Dec 12), recorded unchanged' },
      { date: '2026-12-13', commit: '7e8eed1', blocking: 7, source: 'rerun' },
      { date: '2026-12-15', commit: '7bc62a9', blocking: 3, source: 'builds' },
    ]);
    expect(rec.entries).toHaveLength(4);
  });
  it('unquotes JSON strings and lists, keeps a quoted hash, drops comments', () => {
    const [a, , c, d] = rec.entries;
    expect(a.parts).toEqual(['928 - space ship.ldr:47', '928 - space ship.ldr:225']);
    expect(a.message).toBe('3020.dat "Plate 2 x 4" (line 47 of 928 - space ship.ldr) intersects 3940.dat "Moved to 3940b" (line 225 of 928 - space ship.ldr)');
    expect(a.note).toBe('3020 plate × 3940 support, clears at 1 (triage: model, L)');
    expect(c.decision).toBe('J4 #6');
    expect(c.commit).toBe('4fa7f71');
    expect(d.parts).toEqual(['928 - base.ldr:429']);
    expect(d.message).toBe('1 part not connected: 3062b.dat (line 429)');
    expect(d.note).toBe('round brick between four studs');
  });
  it('tolerates an empty or partial file', () => {
    expect(readVerdictsYaml('')).toEqual({ runs: [], entries: [] });
    expect(readVerdictsYaml('set: 1-1\nruns: []\nentries:\n  - verdict: open\n')).toEqual({ set: '1-1', runs: [], entries: [] });
  });
  it('parts with apostrophes and commas inside quotes', () => {
    const r = readVerdictsYaml(`entries:\n  - code: mirrored\n    parts: ["8258 - m-1l''''a.ldr:7979", "a, b.ldr:3"]\n    verdict: model-error\n`);
    expect(r.entries[0].parts).toEqual(["8258 - m-1l''''a.ldr:7979", 'a, b.ldr:3']);
  });
});

describe('matching an issue to its entry by code and parts', () => {
  const index = new VerdictIndex(readVerdictsYaml(YAML));
  const c = readCheck(CHECK);
  const [l2, , l3] = [c.levels[1], null, c.levels[2]];
  it('order and case of the parts do not matter; the message does not', () => {
    expect(index.match(l2.items[0])?.verdict).toBe('model-error');
  });
  it('a group reported again for a submodel matches the same entry', () => {
    expect(l3.items.map((i) => index.match(i)?.verdict)).toEqual(['open', 'open']);
  });
  it('the same parts under another code do not match', () => {
    const other = readCheck({ levels: { L2: { issues: [issue('L2', 'collision', [part('928 - space ship.ldr', 225)])] } } }).levels[1].items[0];
    expect(index.match(other)).toBeNull();
  });
  it('different parts do not match, nor a subset of a group', () => {
    const sub = readCheck({ levels: { L3: { issues: [issue('L3', 'floating', [part('928 - space ship.ldr', 47)])] } } }).levels[2].items[0];
    expect(index.match(sub)).toBeNull();
  });
  it('an issue with no parts matches by code and message', () => {
    expect(matchKey('parse', [], 'bad line')).toBe(itemKey({ severity: 'error', code: 'parse', message: 'bad line' }));
    expect(matchKey('parse', [], 'bad line')).not.toBe(matchKey('parse', [], 'other'));
  });
  it('fixed since: entries no current issue matches', () => {
    expect(index.fixedSince(c).map((e) => e.parts[0])).toEqual(['928 - white minifig2.ldr:581', '928 - base.ldr:429']);
    expect(index.fixedSince(null)).toHaveLength(4);
  });
});

describe('score history', () => {
  const rec = readVerdictsYaml(YAML);
  it('official run, then the latest check, counted by verdict', () => {
    const s = scoreHistory(rec, readCheck(CHECK));
    expect(s.start?.commit).toBe('62606dc');
    expect(s.latest).toMatchObject({ blocking: 3, fromCheck: true });
    expect(s.summary).toBe('16 → 3, 1 model error, 2 open');
  });
  it('"all model errors" when every remaining issue is one', () => {
    const one = readCheck({ summary: { pass: false, blocking: 1 }, levels: { L2: CHECK.levels.L2 } });
    const two = readCheck({ summary: { pass: false, blocking: 2 }, levels: { L2: { issues: [CHECK.levels.L2.issues[0], CHECK.levels.L2.issues[0]] } } });
    expect(scoreHistory(rec, one).summary).toBe('16 → 1, 1 model error');
    expect(scoreHistory(rec, two).summary).toBe('16 → 2, all model errors');
  });
  it('issues with no entry are counted as without a verdict', () => {
    const idx = new VerdictIndex(rec);
    const items = readCheck({ levels: { L3: { issues: [issue('L3', 'floating', [part('x.ldr', 1)]), issue('L3', 'floating', [part('928 - space ship.ldr', 225)])] } } }).levels[2].items;
    expect(verdictCounts(items, idx)).toBe('1 open, 1 without a verdict');
  });
  it('without check.json the last run is the latest; a pass says so', () => {
    expect(scoreHistory(rec, null).summary).toBe('16 → 3');
    expect(scoreHistory(rec, readCheck({ summary: { pass: true, blocking: 0 }, levels: {} })).summary).toBe('16 → 0, all fixed');
  });
  it('a reference set with no official run starts from its first run', () => {
    const ref = readVerdictsYaml('set: 889-1\nruns:\n  - date: 2026-12-12\n    commit: d207c3f\n    blocking: 0\nentries: []\n');
    const s = scoreHistory(ref, readCheck({ summary: { pass: true, blocking: 0 }, levels: {} }));
    expect(s.start?.official).toBeUndefined();
    expect(s.summary).toBe('0 → 0, passing');
  });
});
