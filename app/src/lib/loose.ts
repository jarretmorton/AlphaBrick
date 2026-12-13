/**
 * `loose_ok:` in build.yaml (DECISIONS J3): floating groups Jarret approved
 * as loose by design, each with the checker's reason and the date. The
 * checker then reports them as info instead of blocking.
 *
 *   loose_ok:
 *     - group: "hut roof:2219 +61"
 *       reason: "cargo: crates sit loose in the hold"
 *       date: 2026-12-13
 */

export interface LooseOk {
  group: string;
  reason: string;
  date: string;
}

const unq = (s: string) => {
  const t = s.trim().replace(/\s+#.*$/, '');
  if (/^"/.test(t)) {
    try {
      return JSON.parse(t) as string;
    } catch {
      return t.slice(1, -1);
    }
  }
  return t.replace(/^'(.*)'$/, '$1');
};

/** Lines of the top-level `loose_ok:` key: [start, end) of its block, or null. */
function block(lines: string[]): [number, number] | null {
  const i = lines.findIndex((l) => /^loose_ok:/.test(l));
  if (i < 0) return null;
  let j = i + 1;
  while (j < lines.length && (/^\s/.test(lines[j]) || lines[j].trim() === '' || /^-\s/.test(lines[j]))) j++;
  // trailing blank lines belong to whatever comes next
  while (j > i + 1 && lines[j - 1].trim() === '') j--;
  return [i, j];
}

/** The approved groups (empty when there is no `loose_ok:`). */
export function readLooseOk(yaml: string): LooseOk[] {
  const lines = yaml.split(/\r?\n/);
  const b = block(lines);
  if (!b) return [];
  const out: LooseOk[] = [];
  let cur: Partial<LooseOk> | null = null;
  for (const l of lines.slice(b[0] + 1, b[1])) {
    const m = /^\s*(-\s+)?(group|reason|date):\s*(.*)$/.exec(l);
    if (!m) continue;
    if (m[1] || !cur) {
      if (cur?.group) out.push({ group: cur.group, reason: cur.reason ?? '', date: cur.date ?? '' });
      cur = {};
    }
    cur[m[2] as keyof LooseOk] = unq(m[3]);
  }
  if (cur?.group) out.push({ group: cur.group, reason: cur.reason ?? '', date: cur.date ?? '' });
  return out;
}

/** build.yaml with one more approved group (unchanged if the group is already there). */
export function addLooseOk(yaml: string, e: LooseOk): string {
  if (readLooseOk(yaml).some((x) => x.group === e.group)) return yaml;
  const nl = yaml.includes('\r\n') ? '\r\n' : '\n';
  const entry = [`  - group: ${JSON.stringify(e.group)}`, `    reason: ${JSON.stringify(e.reason)}`, `    date: ${e.date}`];
  const lines = yaml.split(/\r?\n/);
  const b = block(lines);
  if (!b) {
    while (lines.length && lines[lines.length - 1] === '') lines.pop();
    return [...lines, 'loose_ok:            # floating groups approved as loose by design (DECISIONS J3)', ...entry, ''].join(nl);
  }
  // `loose_ok: []` (or any inline value) becomes a block list
  lines[b[0]] = lines[b[0]].replace(/^loose_ok:\s*(\[\s*\]|\{\s*\}|null|~)?/, 'loose_ok:');
  lines.splice(b[1], 0, ...entry);
  return lines.join(nl);
}

/** Commit message: "serpent-island: loose_ok for 10 parts in rock door (3023, 3020, …): reason". */
export function looseMessage(slug: string, group: string, parts: string[], where: string | undefined, reason: string): string {
  const ids = [...new Set(parts.map((p) => p.replace(/\.dat$/i, '')))];
  const list = ids.slice(0, 4).join(', ') + (ids.length > 4 ? ', …' : '');
  const n = parts.length;
  return `${slug}: loose_ok for ${n} part${n === 1 ? '' : 's'}${where ? ` in ${where}` : ''}${list ? ` (${list})` : ''}${reason ? `: ${reason}` : ''}\n\nApproved in the AlphaBrick app as loose by design (DECISIONS J3); group ${JSON.stringify(group)} added to build.yaml loose_ok:.`;
}
