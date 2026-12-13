/**
 * Which placed parts a check issue is about, so the Check tab can highlight
 * and zoom to them. Most issues carry part refs (checker ids, verified by part
 * name); L1 "unresolved file" issues carry only the file name, so they are
 * matched by name: the parts placed under that name, else the parts that use
 * the missing file inside them.
 */
import { canonicalName, normalizeName, type PartInstance } from '@alphabrick/core';
import type { CheckItem, CheckPartRef } from './check.ts';

/** Instance ids for part refs (the checker flattens model.mpd the same way, so ids line up; checked by name). */
export function refInstanceIds(refs: CheckPartRef[], parts: PartInstance[]): number[] {
  const out = new Set<number>();
  for (const r of refs) {
    const name = canonicalName(r.part);
    const byId = r.id != null ? parts[r.id] : undefined;
    if (byId && canonicalName(byId.part) === name && (r.color == null || byId.color === r.color)) {
      out.add(byId.id);
      continue;
    }
    // fallback: every instance of that part (and colour) placed by that file
    for (const p of parts) if (canonicalName(p.part) === name && (r.color == null || p.color === r.color) && (!r.file || p.file === normalizeName(r.file))) out.add(p.id);
  }
  return [...out];
}

/** "unresolved file x.dat (referenced by a.dat, b.dat, …)" → the missing name and its users. */
export function unresolvedName(message: string): { name: string; from: string[] } | null {
  const m = /^unresolved file (.+?)(?: \(referenced by (.*)\))?$/.exec(message.trim());
  if (!m) return null;
  return { name: m[1], from: (m[2] ?? '').split(', ').filter((x) => x && x !== '…') };
}

/** The checker's stand-in for a Studio-only part: "… checked as 2431.dat (Tile 1 x 4 …)" → "2431". */
export function checkedAs(message: string): string | null {
  const m = /checked as (\S+?)(?:\.dat)?\s+\(/.exec(message) ?? /checked as (\S+?)(?:\.dat)?\b/.exec(message);
  return m ? m[1].toLowerCase() : null;
}

/** Instance ids an issue points at, or [] when it names no part. */
export function issueInstanceIds(item: CheckItem, parts: PartInstance[]): number[] {
  if (item.refs?.length) return refInstanceIds(item.refs, parts);
  const u = item.code === 'unresolved' || /^unresolved file /.test(item.message) ? unresolvedName(item.message) : null;
  if (!u) return [];
  const name = canonicalName(u.name);
  const direct = parts.filter((p) => canonicalName(p.part) === name).map((p) => p.id);
  if (direct.length) return direct;
  const users = new Set(u.from.map(canonicalName));
  return parts.filter((p) => users.has(canonicalName(p.part))).map((p) => p.id);
}

/** Issues whose parts may be swapped for an official one from the Check tab. */
export function offersAlternates(item: CheckItem): boolean {
  return item.code === 'studio-part' || item.code === 'unresolved' || /^unresolved file /.test(item.message);
}
