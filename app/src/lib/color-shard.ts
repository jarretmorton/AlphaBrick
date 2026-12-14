/**
 * Which file of data/part-colors/ holds a part's produced colors. Shared by
 * scripts/build-part-colors.ts (writes them) and the app (loads one on first
 * use), so both must agree: FNV-1a of the bare lowercase part id, mod SHARDS.
 */
export const SHARDS = 32;

/** "3001.dat", "parts/3001.DAT" → "3001". */
export const colorKey = (part: string) => part.toLowerCase().replace(/\\/g, '/').replace(/\.dat$/, '').split('/').pop()!;

export function colorShard(part: string): string {
  let h = 0x811c9dc5;
  for (const ch of colorKey(part)) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return (h % SHARDS).toString(16).padStart(2, '0');
}
