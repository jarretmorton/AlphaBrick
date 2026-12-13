/**
 * Studio-only part names and colour codes (J2, J4 #10). BrickLink Studio
 * writes some parts under BrickLink numbers (bl_2431pb848, 3626cpb2145, 4790b)
 * and some colours under its own codes (100000 + BrickLink colour id). The
 * checker resolves each to the plain LDraw part or colour and warns; the
 * imported file is never changed.
 */

/** Studio/BrickLink numbers whose LDraw part has another number (checked in the current library). */
export const STUDIO_PARTS: Record<string, string> = {
  // BrickLink 4790b (ship's wheel, slotted pin) is LDraw 52395 "Boat Ship Wheel with Pin"
  '4790b': '52395',
};

/**
 * LDraw names to try for an unresolved part, best first: the explicit table,
 * then without Studio's bl_ prefix, then without a BrickLink print suffix
 * (pb848, pr0012), which leaves the plain part.
 */
export function studioPartCandidates(name: string): string[] {
  const base = name.toLowerCase().replace(/\.dat$/, '');
  const out: string[] = [];
  const add = (n: string) => {
    if (n && n !== base && !out.includes(`${n}.dat`)) out.push(`${n}.dat`);
  };
  if (STUDIO_PARTS[base]) add(STUDIO_PARTS[base]);
  const plain = base.replace(/^bl_/, '');
  if (STUDIO_PARTS[plain]) add(STUDIO_PARTS[plain]);
  add(plain);
  const unprinted = plain.replace(/(pb|pr|pat)\d+[a-z]?$/, '');
  if (unprinted !== plain) add(unprinted);
  return out;
}

/** Studio colour codes are 100000 + a BrickLink colour id. */
export function studioBrickLinkColour(code: number): number | null {
  return code >= 100000 && code < 200000 ? code - 100000 : null;
}
