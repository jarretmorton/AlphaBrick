/**
 * `loose_ok:` in build.yaml (DECISIONS J3): floating groups Jarret approved
 * as loose by design. The format is the builds repo's (templates/build.yaml):
 * `group` lists every part of the group as "<file>:<line>", as check.json
 * names them; `reason` is the checker's; `approved` is the date. The checker
 * then reports the group as info instead of blocking.
 *
 *   loose_ok:
 *     - group: ["cargo:1593", "cargo:1595"]
 *       reason: "fish lying in the cargo hold"
 *       approved: 2026-12-13
 */

export interface LooseOk {
  /** The group's parts, "<file>:<line>". */
  group: string[];
  reason: string;
  /** YYYY-MM-DD */
  approved: string;
}

/** One key per group, whatever the order of its parts. */
export function groupKey(group: string[]): string {
  return [...group].sort().join('\n');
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

/** A flow list ["a:1", 'b:2', c:3] → its items. */
function flowList(v: string): string[] {
  const inner = v.trim().replace(/\s+#.*$/, '').replace(/^\[/, '').replace(/\]$/, '');
  return [...inner.matchAll(/"((?:[^"\\]|\\.)*)"|'([^']*)'|([^,\s][^,]*)/g)].map((m) => (m[1] != null ? unq(`"${m[1]}"`) : (m[2] ?? m[3]).trim())).filter(Boolean);
}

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

/** The approved groups (empty when there is no `loose_ok:`). Reads `date:` too. */
export function readLooseOk(yaml: string): LooseOk[] {
  const lines = yaml.split(/\r?\n/);
  const b = block(lines);
  if (!b) return [];
  const out: LooseOk[] = [];
  let cur: Partial<LooseOk> | null = null;
  let inGroup = false;
  const flush = () => {
    if (cur?.group?.length) out.push({ group: cur.group, reason: cur.reason ?? '', approved: cur.approved ?? '' });
  };
  for (const l of lines.slice(b[0] + 1, b[1])) {
    const m = /^\s*(-\s+)?(group|reason|approved|date):\s*(.*)$/.exec(l);
    if (!m) {
      // block-list items under `group:`
      const item = /^\s*-\s+(.+)$/.exec(l);
      if (inGroup && cur && item) cur.group = [...(cur.group ?? []), unq(item[1])];
      continue;
    }
    if (m[1] || !cur) {
      flush();
      cur = {};
    }
    inGroup = false;
    const v = m[3];
    if (m[2] === 'group') {
      if (/^\[/.test(v.trim())) cur.group = flowList(v);
      else if (v.trim() && !/^#/.test(v.trim())) cur.group = [unq(v)];
      else inGroup = true;
    } else if (m[2] === 'reason') cur.reason = unq(v);
    else cur.approved = unq(v);
  }
  flush();
  return out;
}

/** build.yaml with one more approved group (unchanged if the group is already there). */
export function addLooseOk(yaml: string, e: LooseOk): string {
  const key = groupKey(e.group);
  if (readLooseOk(yaml).some((x) => groupKey(x.group) === key)) return yaml;
  const nl = yaml.includes('\r\n') ? '\r\n' : '\n';
  const entry = [`  - group: [${e.group.map((g) => JSON.stringify(g)).join(', ')}]`, `    reason: ${JSON.stringify(e.reason)}`, `    approved: ${e.approved}`];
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
export function looseMessage(slug: string, parts: string[], where: string | undefined, reason: string): string {
  const ids = [...new Set(parts.map((p) => p.replace(/\.dat$/i, '')))];
  const list = ids.slice(0, 4).join(', ') + (ids.length > 4 ? ', …' : '');
  const n = parts.length;
  return `${slug}: loose_ok for ${n} part${n === 1 ? '' : 's'}${where ? ` in ${where}` : ''}${list ? ` (${list})` : ''}${reason ? `: ${reason}` : ''}\n\nApproved in the AlphaBrick app as loose by design (DECISIONS J3); added to build.yaml loose_ok:.`;
}

/** An approval waiting to be saved, with what its commit message names. */
export interface LooseApproval {
  entry: LooseOk;
  /** Part names of the group, for the message. */
  parts: string[];
  /** The file the group is in, for the message. */
  where?: string;
}

/** "slug: loose_ok for 2 parts in cab.ldr (3024): reason" without the "slug: ". */
export function looseSummary(a: LooseApproval): string {
  return looseMessage('', a.parts, a.where, a.entry.reason).split('\n')[0].replace(/^: /, '');
}

/**
 * A group's "<file>:<line>" items after lines were removed from model.mpd in
 * the same save. check.json counts lines through the whole model.mpd (as the
 * parser does), so each removed line above an item moves it up one. Items
 * whose own line was removed are dropped.
 */
export function renumberGroup(group: string[], removed: number[]): string[] {
  if (!removed.length) return group;
  const out: string[] = [];
  for (const item of group) {
    const m = /^(.*):(\d+)$/.exec(item);
    if (!m) {
      out.push(item);
      continue;
    }
    const n = Number(m[2]);
    if (removed.includes(n)) continue;
    out.push(`${m[1]}:${n - removed.filter((r) => r < n).length}`);
  }
  return out;
}
