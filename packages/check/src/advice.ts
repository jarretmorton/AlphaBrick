/**
 * Advice the app shows beside check issues (DECISIONS J2, J3):
 * - replacements: LDraw parts to use for an unresolved or Studio-only part;
 * - floating groups: a stable group id (as build.yaml `loose_ok:` names it)
 *   and a recommendation, loose by design or likely a mistake, with a reason.
 */
import type { PartRef } from './report.ts';
import { studioPartCandidates } from './studio.ts';

export interface Replacement {
  /** LDraw part file, e.g. "2431.dat". */
  part: string;
  /** LDraw part name (header description). */
  name: string;
  /** Why it is suggested, in a few words. */
  reason: string;
}

export interface LooseRecommendation {
  verdict: 'loose' | 'mistake';
  /** One line. */
  reason: string;
}

/** An entry of build.yaml `loose_ok:` (written by the app, DECISIONS J3). */
export interface LooseOk {
  /**
   * The group's parts as "<file>:<line>", as check.json's part refs name them
   * (the app's format), or one string: a `group` id or the fallback id.
   */
  group: string | string[];
  reason?: string;
}

/** Order-free, case-free key of a set of "<file>:<line>" part refs. */
export function partSetKey(refs: string[]): string {
  return `parts:${[...new Set(refs.map((r) => r.trim().toLowerCase()))].sort().join('|')}`;
}

/** A part of the library, for suggestions: file name and description. */
export interface CatalogPart {
  part: string;
  name: string;
}

const strip = (n: string) => n.toLowerCase().replace(/\.dat$/, '');

/**
 * 2–3 LDraw parts to use instead of `name`, best first. `known` gives an
 * LDraw part's description, or null when the library has no such part;
 * `catalog` (optional) lists library parts for the family search.
 */
export function suggestReplacements(
  name: string,
  standIn: string | null,
  known: (part: string) => string | null,
  catalog: CatalogPart[] = [],
  limit = 3,
): Replacement[] {
  const out: Replacement[] = [];
  const seen = new Set<string>([strip(name)]);
  const add = (part: string, reason: string) => {
    const k = strip(part);
    if (seen.has(k) || out.length >= limit) return;
    const file = /\.dat$/i.test(part) ? part : `${part}.dat`;
    const desc = known(file);
    if (desc == null || desc.startsWith('~Moved to')) return;
    seen.add(k);
    out.push({ part: file, name: desc, reason });
  };
  const base = strip(name).replace(/^bl_/, '');
  const printed = /(pb|pr|pat|p)\d+[a-z]?$/.test(base);
  // 1. the part the check used in its place
  if (standIn) add(standIn, printed ? 'same part without the print (checked as this)' : 'LDraw number for this Studio part (checked as this)');
  // 2. other names the Studio/BrickLink name points at
  for (const c of studioPartCandidates(name)) add(c, c.replace(/\.dat$/, '') === base ? 'same number in LDraw' : 'same part without the print');
  // 3. library parts of the same family (the stand-in's number, then the
  // original's): same mould first, printed versions first when the original
  // was printed, else mould variants and assemblies first
  const unprint = (k: string) => k.replace(/(pb|pr|pat|p)\d+[a-z]?$/, '');
  const plains = [...new Set([...(standIn ? [unprint(strip(standIn))] : []), unprint(base)])];
  for (const plain of plains) {
    const stem = plain.replace(/[a-z]$/, '');
    if (stem.length < 3 || !catalog.length) continue;
    const family = catalog
      .filter((c) => {
        const k = strip(c.part);
        // same number: a mould letter, an assembly (c01) and/or a print (p01, pb848)
        return k !== plain && k.startsWith(stem) && /^[a-z]?(c\d+)?((pb|pr|pat|p)[0-9a-z]+)?$/.test(k.slice(stem.length));
      })
      .sort((a, b) => Number(!strip(a.part).startsWith(plain)) - Number(!strip(b.part).startsWith(plain)) || a.part.length - b.part.length || a.part.localeCompare(b.part));
    const prints = family.filter((c) => /(pb|pr|pat|p)[0-9a-z]+$/.test(strip(c.part).slice(stem.length)));
    const moulds = family.filter((c) => !prints.includes(c));
    for (const c of printed ? [...prints, ...moulds] : [...moulds, ...prints]) {
      const rest = strip(c.part).slice(stem.length);
      add(c.part, prints.includes(c) ? 'a printed version in LDraw' : /c\d+$/.test(rest) ? 'an assembled version of the same part' : 'a mould variant of the same part');
    }
  }
  return out;
}

/** FNV-1a, 32-bit, as 8 hex digits. */
function hash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/**
 * Stable id of a floating group: the file of its first part, its size and a
 * hash of its parts and colors. Moving lines or editing other parts keeps it;
 * changing the group itself makes a new id (to be reviewed again).
 * Example: "rock door.ldr: 10 parts #3f9a2c1d".
 */
export function groupId(refs: PartRef[]): string {
  const file = refs[0]?.file ?? '';
  const content = refs.map((r) => `${strip(r.part)}|${r.color}`).sort();
  return `${file}: ${refs.length} part${refs.length === 1 ? '' : 's'} #${hash(`${file}\n${content.join('\n')}`)}`;
}

/** The id the app makes when check.json gives none: "<file>:<line> +<n-1>". */
export function legacyGroupId(refs: PartRef[]): string {
  const r = refs[0];
  return r ? `${r.file}:${r.line}${refs.length > 1 ? ` +${refs.length - 1}` : ''}` : '';
}

/** Items people leave loose on purpose: coins, food, tools, cargo, animals, plants. */
export const LOOSE_DESCRIPTION =
  /\b(Coin|Minifig\b.*\b(Tool|Weapon|Utensil|Food|Cup|Goblet|Bottle|Key|Flag|Sword|Gun|Shield|Bag|Backpack|Camera|Lantern|Torch|Bow|Arrow|Quiver|Wand|Staff|Spear|Axe|Lance|Pistol|Rifle|Book|Map|Paper|Envelope|Telescope|Hook|Plume|Oar|Paddle|Whip|(?:Push)?broom|Shovel|Pick|Hammer|Wrench|Saw|Rope|Ladder|Treasure|Jewel)|Utensil|Food|Fruit|Banana|Carrot|Apple|Cherry|Bottle|Cup|Goblet|Jewel|Gem|Diamond|Treasure|Barrel|Crate|Animal|Fish|Bird|Parrot|Frog|Rat|Snake|Spider|Bat|Bone|Skull|Ball|Rock|Ice Cream|Cake|Pizza|Croissant|Loaf|Sausage|Drumstick|Flower|Leaves|Plant)\b/i;
/** Minifig body parts: a figure placed loose is usually standing or sitting. */
export const FIGURE_DESCRIPTION = /^~?Minifig\b.*\b(Torso|Legs?|Hips|Head|Hair|Hat|Helmet|Cap|Headgear|Arm|Hand)\b/i;
/** Parts that hold a model together: rarely loose on purpose. */
export const STRUCTURAL_DESCRIPTION = /^~?(Brick|Plate|Tile|Slope|Wedge|Panel|Bracket|Hinge|Technic (Beam|Brick|Plate|Axle|Pin|Connector|Liftarm|Bush|Panel)|Baseplate|Window|Door|Wall|Support|Arch|Bar|Cylinder|Cone|Dish)\b/i;

/**
 * Items that may lie loose without blocking (J26): food, tools, weapons, utensils
 * and other things a minifig holds, whole animals, gems, coins, barrels and crates.
 * Matched from the start of the name and narrower than LOOSE_DESCRIPTION, which
 * only gives advice: plants, balls and parts with a loose word in a print's name
 * stay out.
 */
const LOOSE_ITEM =
  /^~?(Minifig (Accessory )?(Food|Tool|Weapon|Utensil|Cup|Goblet|Bottle|Key|Sword|Gun|Shield|Bag|Camera|Lantern|Torch|Bow|Arrow|Quiver|Wand|Staff|Spear|Axe|Lance|Pistol|Rifle|Book|Map|Paper|Envelope|Telescope|Oar|Paddle|Whip|(Push)?broom|Shovel|Pick|Pickaxe|Hammer|Wrench|Saw|Treasure|Jewel|Coin)|Food|Animal|Rock +1 x +1|Barrel|Crate|Coin)\b/i;
/** Pieces of a figure or an animal, and its tack, that belong on a body. */
const BODY_PIECE = /\b(Torso|Legs?|Hips|Head|Body|Arms?|Wings?|Tail|Neck|Jaw|Claw|Tentacle|Horn|Fin|Ears?|Trunk|Flipper|Antlers|Cattlehorns|Saddle|Barding|Bridle|Blanket|Hitching|Emblem)\b/i;
/** Small tiles printed as something people leave lying: food, paper, a phone, dynamite (J35). Larger tiles are signs. */
const PRINTED_ITEM =
  /^Tile (1 x 1|1 x 2|2 x 2)\b.*\bwith\b.*\b(Pizza(?! Takeaway)|Cookie|Biscuit|Donut|Doughnut|Waffle|Pancake|Sushi|Egg|Bread|Fruit|Fruitcake|Pretzels?|Chocolate Bar|Coin|Money|Envelope|Letter and (Detailed )?(Seal|Stamp)|Newspaper|Map|Dynamite|Ticket|Playing Cards?|(Cell |Smart)phone)\b.*Pattern/i;
/** Whole things that stand on their own wheels; a bare frame or board is a part missing its wheels (J35). */
const WHOLE_RIDE = /^(Minifig (Bicycle|Scooter|Skateboard|Hand Truck|Shopping Cart)\b.*(\(Complete\)|Wheels)|Minifig Scooter|Wheelbarrow\b.*\(Complete\))$/i;
/** The largest group that can pass as loose items (J26). */
const LOOSE_ITEMS = 3;

/** Is a part, by name, an item people leave loose (J26, J35)? */
function isLooseItem(description: string): boolean {
  const d = description.trim().replace(/\s+/g, ' ');
  if (PRINTED_ITEM.test(d) || WHOLE_RIDE.test(d)) return true;
  const base = d.replace(/ with .*/i, '');
  return LOOSE_ITEM.test(base) && !BODY_PIECE.test(base);
}

/** One to three parts, each an item people leave loose (J26). */
export function areLooseItems(descriptions: string[]): boolean {
  return descriptions.length > 0 && descriptions.length <= LOOSE_ITEMS && descriptions.every(isLooseItem);
}

/**
 * The checker's view of a floating group (J3). `descriptions` are the parts'
 * names; `gap` is the box distance to the nearest part outside the group
 * (Infinity when there is none), in LDU.
 */
export function recommendLoose(descriptions: string[], gap: number): LooseRecommendation {
  const n = descriptions.length;
  const loose = descriptions.filter((d) => LOOSE_DESCRIPTION.test(d));
  const body = descriptions.filter((d) => FIGURE_DESCRIPTION.test(d) && !LOOSE_DESCRIPTION.test(d));
  const structural = descriptions.filter((d) => STRUCTURAL_DESCRIPTION.test(d) && !LOOSE_DESCRIPTION.test(d));
  const figure = descriptions.some((d) => /\bTorso\b/i.test(d)) && descriptions.some((d) => /\b(Legs?|Hips)\b/i.test(d));
  const name = (d: string) => d.replace(/^~/, '').replace(/\s+/g, ' ');
  const sample = (ds: string[]) => {
    const counts = new Map<string, number>();
    for (const d of ds) counts.set(name(d), (counts.get(name(d)) ?? 0) + 1);
    return [...counts].slice(0, 2).map(([d, k]) => (k > 1 ? `${k} × ${d}` : d)).join(', ');
  };
  const near = gap === Infinity ? 'nothing else nearby' : gap <= 0.5 ? 'touches the model' : `${gap.toFixed(1)} LDU from the nearest part`;
  if (figure && structural.length === 0) return { verdict: 'loose', reason: `a minifig placed loose (standing or seated), ${near}` };
  if (!figure && body.length) return { verdict: 'mistake', reason: `minifig parts (${sample(body)}) not joined to their figure; ${near}` };
  if (loose.length === n) return { verdict: 'loose', reason: `loose items (${sample(loose)}) are often left free; ${near}` };
  if (n > 20) return { verdict: 'mistake', reason: `${n} parts, ${sample(structural.length ? structural : descriptions)} among them: a large group is likely missing one connection` };
  if (gap <= 0.5) return { verdict: 'mistake', reason: `${near}, but no stud, pin or clip joins it: likely misplaced slightly (${sample(structural.length ? structural : descriptions)})` };
  if (structural.length) return { verdict: 'mistake', reason: `${near}; ${sample(structural)} rarely sits loose` };
  return { verdict: 'loose', reason: `no structural parts and ${near}: likely loose by design` };
}
