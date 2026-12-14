/**
 * Which file of data/part-colours/ holds a part's produced colours. Shared by
 * scripts/build-part-colours.ts (writes them) and the app (loads one on first
 * use), so both must agree: FNV-1a of the bare lowercase part id, mod SHARDS.
 */
export const SHARDS = 32;

/** "3001.dat", "parts/3001.DAT" → "3001". */
export const colourKey = (part: string) => part.toLowerCase().replace(/\\/g, '/').replace(/\.dat$/, '').split('/').pop()!;

export function colourShard(part: string): string {
  let h = 0x811c9dc5;
  for (const ch of colourKey(part)) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return (h % SHARDS).toString(16).padStart(2, '0');
}
