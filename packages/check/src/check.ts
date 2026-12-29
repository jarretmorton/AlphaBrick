import {
  canonicalName,
  ConnectionModel,
  flattenModel,
  modelFiles,
  orthonormalize,
  partMesh,
  rotationError,
  type LDrawDocument,
  type LDrawFile,
  type PartInstance,
  type Resolver,
  type ShadowLibrary,
} from '@alphabrick/core';
import { checkL1, ref } from './l1.ts';
import { checkL2, clearanceInset, partBounds } from './l2.ts';
import { areLooseItems, groupId, legacyGroupId, partSetKey, recommendLoose, suggestReplacements, type CatalogPart, type LooseOk } from './advice.ts';
import { checkL3, DEFAULT_L3, nearJoint, touchesPart, UnionFind, type Edge, type L3Result, type L3Tolerances } from './l3.ts';
import { MeshStore } from './meshes.ts';
import { checkL4, checkPool, type FixedColors, type PoolData, type RealWorldData } from './realworld.ts';
import { CHECKER_VERSION, levelStatus, type CheckReport, type Issue } from './report.ts';
import { studioBrickLinkColor, studioPartCandidates } from './studio.ts';

export const DEFAULT_INSET = 0.5;

/**
 * Parts that deform in use and legitimately overlap rigid geometry in LDraw
 * models (rubber stretched over rims, flexible tubing...). Matched against the
 * part's LDraw description (following "~Moved to" aliases). Chain links
 * interlock by design (lane C: 92338c01 links 208/209 in serpent-island).
 * Exempt parts are listed in the L2 stats. Loose cable counts, whether it is
 * called wire or cable (held-out 7: 39 mirrored pieces of 993); cables sold
 * with their plugs do not, since a plug is a rigid part.
 */
export const FLEXIBLE_DESCRIPTION =
  /^[~=]*(Tyre|Tire|Rubber|Hose Flexible|String|Sticker|Electric Wire|Electric Cable\b(?!.*\b(Converter|Extension|with (.* )?Plugs?)\b)|Electric (Mindstorms NXT|Power Functions\b.*\bRibbon) Cable (Segment|End)|Electric Technic Fiber Optics Cable|Cable (\S+ Curved )?Flexible|Technic Flex Cable|Chain)\b/i;

/**
 * Minifig parts come assembled and their LDraw geometry overlaps at the
 * pivots (hips/legs, torso/arms, hands): exempt from L2.
 */
export const MINIFIG_DESCRIPTION = /^[~=]*Minifig\b/i;

/**
 * The other figures (Friends, Elves, Fabuland, Duplo, Troll...): two different
 * body parts or worn parts of a figure overlap where they join, as a minifig's
 * do (held-out 7, hair on a Friends head). Only such pairs are exempt: a figure
 * pushed into a brick, or a "Figure Friends" knife into a fork, still collides.
 */
const FIGURE_DESCRIPTION =
  /^[~=]*Figure (?!Fuel)(?:(?! with ).)*?\b(Head|Hair(?! (?:Brush|Dryer))|Torso|Hips|Legs?|Arm|Hand(?! Mirror|-held)|Body|Neck|Bust|Cap|Hat|Helmet|Skirt|Cape|Glasses|Sunglasses|Wrist Cuff|Feet|Shoes)\b/i;
export function figurePair(a: string, b: string): boolean {
  const x = FIGURE_DESCRIPTION.exec(a)?.[1].toLowerCase();
  const y = FIGURE_DESCRIPTION.exec(b)?.[1].toLowerCase();
  return !!x && !!y && x !== y;
}

/**
 * Parts with interference fits by design: clips spread to grip tile edges and
 * bars, towball sockets grip the ball. Pairs with one of these are tested at
 * COMPLIANT_INSET. Calibration (OMR 1621-1, 7140-1): these overlaps clear at
 * 1.25–2 LDU.
 */
export const COMPLIANT_DESCRIPTION = /\b(Clip|Towball Socket|Control Stick)\b/i;
export const COMPLIANT_INSET = 2;

/** Stickers (approved Dec 13 late night): no connection data, attached to the face they lie on within 2 LDU. */
export const STICKER_DESCRIPTION = /^[~=]*Sticker\b/i;

/**
 * Soft parts (held-out 2 cluster 4, approved Dec 13 late night): pneumatic
 * tube ends, rubber rigging, string, rope and sails deform where they press
 * on other parts. Pairs with one are compared at COMPLIANT_INSET; everything
 * else stays at the base inset. "Rope" also matches LSynth rope files
 * ("ropeLQ-2").
 */
export const SOFT_DESCRIPTION = /\bPneumatic Tube End\b|\bRigging\b|\bString\b|\bSail\b|\bRope/i;

/**
 * Flexible segments (J4 #1): pieces of hose or tubing placed scaled or
 * mirrored to draw a bent hose. LSynth-generated segment files that a model
 * defines for itself (e.g. `8258 - ls70.dat`) count too.
 */
export const SEGMENT_DESCRIPTION = /\b(Tube|Tubing|Hose|Cable)\b.*\bSegment\b|^~?Rubber Band\b|\bLSynth\b/i;
const LSYNTH_NAME = /(^|[\s-])ls\d+\.dat$/i;

/**
 * The parts each LDCad path file stretches along its path (`PATH_SKIN`
 * `donPart`), by file: a cable or rubber band drawn from many short pieces.
 * Only where the generated path places them; the same part anywhere else is
 * judged as usual (held-out 8, a cable and two rubber bands). Chain and tread
 * links follow a path too, but are rigid, so they are left out by the caller.
 */
function pathPieces(doc: LDrawDocument): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const f of doc.files.values())
    for (const l of f.lines) {
      const m = l.kind === 0 && /^\s*!LDCAD\s+PATH_SKIN\b.*\[donPart=([^\]]+)\]/.exec(l.text);
      if (m) out.set(f.name, (out.get(f.name) ?? new Set()).add(canonicalName(m[1])));
    }
  return out;
}

/**
 * Drive parts whose teeth or dogs mesh with each other; a pair of two is
 * compared at COMPLIANT_INSET (J4 #2). Known limit: gear discs are thin, so at
 * this inset two gears overlapping in one plane are not caught either (two
 * 16-tooth gears 6 LDU apart clear at 1.5). Only the gear spacing would tell.
 * Toothed parts outside the Technic names count too (held-out 7: a rack winder
 * on its rack, a monorail motor on its track), but two pieces of track do not:
 * they butt together and have nothing to mesh.
 */
export const DRIVE_DESCRIPTION =
  /^[~=]*(Technic (Gear|Worm|Differential|Transmission|Chain Tread|Link Tread|Steering Rack)|Rack|Plate Gear|Monorail Track)\b|\b(Clutch|Sprocket|Gears? \d+ (Large )?Tooth|(\d+|Twelve) Tooth (Double Bevel )?Gears?|Partial Gear|Inner Gear|Gear Rack|Gear Tips|Hole for (Gear )?Worm)\b/i;
const TRACK_DESCRIPTION = /^[~=]*(Monorail Track|Track with Gear Rack)\b/i;
export function drivePair(a: string, b: string): boolean {
  return DRIVE_DESCRIPTION.test(a) && DRIVE_DESCRIPTION.test(b) && !(TRACK_DESCRIPTION.test(a) && TRACK_DESCRIPTION.test(b));
}

export interface CheckOptions {
  /** Collision inset in LDU (Plan Section 8: start 0.5 LDU = 0.2 mm). */
  inset?: number;
  /** Valid LDConfig color codes; empty skips the color check. */
  colors?: Set<number>;
  tolerances?: Partial<L3Tolerances>;
  realWorld?: RealWorldData;
  pool?: PoolData;
  /** Skip the per-step check (faster). */
  noSteps?: boolean;
  /** Parts excluded from L2 (flexible parts and the like). */
  l2Exempt?: (part: string) => boolean;
  /** Judge minifig parts in L2 too (figures, sacks, handlebars), which are exempt because posed joints overlap. */
  l2Minifigs?: boolean;
  /** Label for the report (path of the model). */
  label?: string;
  /** Calibration: also measure the inset needed to clear each collision. */
  clearance?: number[];
  /**
   * LDraw color code for a BrickLink color id (from the part map), so a
   * Studio color (100000 + BrickLink id) is checked as its LDraw color (J2).
   */
  brickLinkColor?: (bl: number) => number | null;
  /** Library parts (file, description) for replacement suggestions (J2); read only when needed. */
  catalog?: () => CatalogPart[];
  /** build.yaml `loose_ok:`: floating groups approved as loose by design; reported as info (J3). */
  looseOk?: LooseOk[];
}

/** An embedded part file named for an official part: "<model> - 2540.dat", "s/8110 - 32269s01.dat". */
const EMBEDDED_NAME = /^((?:[a-z0-9]+\/)*)[^/]*? - ([^/]+\.dat)$/i;
/** Largest bounding-box difference (LDU) for an embedded copy to count as the official part. */
export const EMBEDDED_BOX_TOLERANCE = 0.5;

/**
 * Embedded part files that carry no connection data of their own. One named
 * for an official part ("<model> - <part>.dat") whose bounding box agrees with
 * the official part's within 0.5 LDU takes that part's Shadow data and
 * description, listed as info; any other warns (DECISIONS, Dec 13 late night).
 * A copy so named whose own snap lines all lack a position counts as having
 * none (J17b); if the boxes differ it keeps them, with a warning.
 */
async function embeddedOfficial(resolver: Resolver, cm: ConnectionModel, placed: string[]): Promise<{ official: Map<string, string>; issues: Issue[] }> {
  const official = new Map<string, string>();
  const issues: Issue[] = [];
  const box = (name: string) => {
    const m = partMesh(resolver, name);
    return m.triangleCount ? [...m.min, ...m.max] : null;
  };
  for (const part of placed.sort()) {
    if (resolver.get(part)?.origin !== 'inline') continue;
    const m = EMBEDDED_NAME.exec(canonicalName(part));
    const unplaced = m != null && cm.hasOnlyUnplacedData(part);
    if (cm.hasOwnData(part) && !unplaced) continue;
    let why = 'no official part of that name';
    if (m) {
      const name = `${m[1]}${m[2]}`;
      await resolver.loadTree(name);
      const r = resolver.get(name);
      if (r && r.origin !== 'inline') {
        const a = box(part);
        const b = box(name);
        const diff = a && b ? Math.max(...a.map((v, i) => Math.abs(v - b[i]))) : Infinity;
        if (diff <= EMBEDDED_BOX_TOLERANCE) {
          await cm.preload(name);
          cm.alias(part, name);
          official.set(part, name);
          issues.push({
            level: 'L3',
            severity: 'info',
            code: 'embedded-official',
            subject: part,
            message: `embedded ${part} checked with the connection data and description of official ${name} (bounding boxes agree within ${r3(diff)} LDU)`,
          });
          continue;
        }
        why = Number.isFinite(diff) ? `bounding box differs from official ${name} by ${r3(diff)} LDU` : `no geometry to compare with official ${name}`;
      }
    } else why = 'not named for an official part';
    const message = unplaced
      ? `embedded part whose connection points have no positions: ${part} (${why}); they are all taken to be at its origin`
      : `embedded part without connection data: ${part} (${why}); it connects only by its studs and by contact`;
    issues.push({ level: 'L3', severity: 'warn', code: 'embedded-no-connection-data', subject: part, message });
  }
  return { official, issues };
}
const r3 = (n: number) => Math.round(n * 1000) / 1000;

/** Run L1–L4, step and pool checks on a parsed model. */
export async function checkModel(
  doc: LDrawDocument,
  resolver: Resolver,
  shadow: ShadowLibrary,
  opts: CheckOptions = {},
): Promise<CheckReport> {
  const t0 = performance.now();
  const inset = opts.inset ?? DEFAULT_INSET;
  const tol = { ...DEFAULT_L3, ...opts.tolerances };
  resolver.addDocument(doc);

  // load every file the model needs, then connection data for every placed part
  const missing = new Map<string, string[]>();
  for (const f of modelFiles(doc, resolver)) {
    const r = await resolver.loadTree(f.name);
    for (const [k, v] of r.missing) missing.set(k, [...(missing.get(k) ?? []), ...v]);
  }
  // Studio-only part names and colors (J2, J4 #10): checked as the plain LDraw
  // part or color, with a warning; the file itself is untouched
  const studio = await studioSubstitutes(doc, resolver, missing, opts);
  const flat = (root?: string) => studio.apply(flattenModel(doc, resolver, root).parts);
  const parts = flat();
  const cm = new ConnectionModel(resolver, shadow);
  await Promise.all([...new Set(parts.map((p) => p.part))].map((p) => cm.preload(p)));
  const store = new MeshStore(resolver, inset);
  // embedded copies of official parts take the official part's connection data and description
  const embedded = await embeddedOfficial(resolver, cm, [...new Set(parts.filter((p) => p.origin === 'inline').map((p) => p.part))]);

  const description = (part: string) => partDescription(resolver, embedded.official.get(part) ?? part);
  const segmentPart = (part: string) => SEGMENT_DESCRIPTION.test(description(part)) || (resolver.get(part)?.origin === 'inline' && LSYNTH_NAME.test(part));
  const pieces = pathPieces(doc);
  const segment = (p: PartInstance) => segmentPart(p.part) || (!!pieces.get(p.file)?.has(p.part) && !DRIVE_DESCRIPTION.test(description(p.part)));
  // L2/L3 judge the intended pose: rounded rotations are snapped to the nearest
  // rotation; flexible segments keep their scale (it is their length)
  const pose = (p: PartInstance) => (segment(p) ? p : proper(p));
  const l1 = checkL1(doc, resolver, parts, missing, {
    colors: opts.colors ?? new Set(),
    // flat stickers and rotationally symmetric flexible segments are mirrored in real OMR files
    mirrorOk: (part) => FLEXIBLE_DESCRIPTION.test(description(part)),
    scaleOk: segment,
  });
  l1.push(...studio.issues(description));
  await addReplacements(l1, resolver, description, studio.standIn, opts.catalog);
  const usable = parts.filter((p) => p.origin !== 'missing').map(pose);

  const flexible = (part: string) => FLEXIBLE_DESCRIPTION.test(description(part)) || MINIFIG_DESCRIPTION.test(description(part));
  const exempt = (p: PartInstance) =>
    opts.l2Exempt ? opts.l2Exempt(p.part) : (opts.l2Minifigs ? FLEXIBLE_DESCRIPTION.test(description(p.part)) : flexible(p.part)) || segment(p);
  const exemptParts = [...new Set(usable.filter(exempt).map((p) => p.part))];

  // generated hose paths (LDCad PATH_CAP / PATH_POINT metas): their tube ends join the hose run (held-out 2 cluster 4)
  const hosePaths = new Set([...doc.files.values()].filter((f) => f.lines.some((l) => l.kind === 0 && /^\s*!LDCAD\s+PATH_(CAP|POINT|SKIN)\b/.test(l.text))).map((f) => f.name));
  const hosePath = (file: string) => hosePaths.has(file);
  // stickers: attached to the face they lie on within 2 LDU (held-out 2 cluster 10)
  const sticker = (part: string) => STICKER_DESCRIPTION.test(description(part));

  // L3 on the main model and on each submodel on its own
  const l3Issues: Issue[] = [...embedded.issues];
  const stepIssues: Issue[] = [];
  const l3Stats: Record<string, number | string> = {};
  const models = byDepth(doc, modelFiles(doc, resolver));
  let totalSteps = 0;
  // Each floating part is reported once: from the outermost model that finds it
  // floating (the main model first). A submodel group whose parts were all
  // reported already is a repeat of the same cause.
  const reported = new Set<string>();
  const mainReported = new Set<string>();
  let repeats = 0;
  // Studio files use submodels as areas, not sub-assemblies (J4 #7): a group
  // that floats only inside its submodel but is connected in the full model warns
  const studioFile = isStudioFile(doc);
  let studioWarned = 0;
  // approvals keyed by group id, fallback id, or the set of their part refs (the app's list form)
  const looseOk = new Map<string, LooseOk & { label: string }>();
  for (const g of opts.looseOk ?? []) {
    if (!g?.group || (Array.isArray(g.group) && !g.group.length)) continue;
    const label = Array.isArray(g.group) ? g.group.join(', ') : String(g.group);
    const entry = { ...g, label };
    if (Array.isArray(g.group)) looseOk.set(partSetKey(g.group.map(String)), entry);
    else {
      looseOk.set(String(g.group), entry);
      looseOk.set(partSetKey([String(g.group)]), entry); // a one-part group written as one string
    }
  }
  let looseApproved = 0;
  let looseItems = 0;
  const usedLooseOk = new Set<string>();
  // the main model's parts are `usable`, in the same order: its edges index `usable`
  let mainEdges: Edge[] | undefined;
  for (const f of models) {
    const own = flat(f.name).filter((p) => p.origin !== 'missing').map(pose);
    if (!own.length) continue;
    const r = checkL3(own, cm, store, f.name, tol, { separateModels: f.name === doc.main, segment, hosePath, sticker });
    const advise = floatingAdvisor(own, store, description);
    const looseItem = looseItemTest(own, cm, store, description, tol);
    for (const i of r.issues) {
      // the main model covers every part: report missing connection data and flexible runs once, from it
      if (f.name !== doc.main && (i.code === 'no-connection-data' || i.code === 'flexible-run')) continue;
      if (i.code === 'floating') {
        const keys = (i.parts ?? []).map((p) => `${p.file}:${p.line}`);
        if (f.name !== doc.main && keys.length && keys.every((k) => reported.has(k))) {
          repeats++;
          continue;
        }
        for (const k of keys) reported.add(k);
        if (f.name === doc.main) for (const k of keys) mainReported.add(k);
        else if (studioFile && keys.length && !keys.some((k) => mainReported.has(k))) {
          i.severity = 'warn';
          i.code = 'submodel-floating';
          i.message += ' (connected in the full model; Studio submodels are areas, not sub-assemblies)';
          studioWarned++;
        }
        // J3: group id, recommendation, and build.yaml loose_ok approvals
        advise(i);
        const legacy = legacyGroupId(i.parts ?? []);
        const ok = looseOk.get(partSetKey(keys)) ?? looseOk.get(i.group!) ?? looseOk.get(legacy);
        if (ok) {
          usedLooseOk.add(ok.label);
          i.severity = 'info';
          i.code = 'loose-ok';
          i.message += ` (approved as loose in build.yaml loose_ok${ok.reason ? `: ${ok.reason}` : ''})`;
          looseApproved++;
        } else if (i.severity === 'block' && looseItem(i)) {
          i.severity = 'warn';
          i.code = 'loose-item';
          i.message += ' (a small item often left loose, so it does not block)';
          looseItems++;
        }
      }
      l3Issues.push(i);
    }
    if (f.name === doc.main) {
      Object.assign(l3Stats, r.stats);
      if (own.length === usable.length) mainEdges = r.edges;
    } else l3Stats.submodelFloating = Number(l3Stats.submodelFloating ?? 0) + r.stats.floating;
    totalSteps += f.stepCount;
    if (!opts.noSteps) stepIssues.push(...stepCheck(own, r, f.name));
  }
  l3Stats.repeatsDropped = repeats;
  if (studioFile) l3Stats.studioSubmodelWarnings = studioWarned;
  if (looseItems) l3Stats.looseItems = looseItems;
  if (looseOk.size) l3Stats.looseApproved = looseApproved;
  // an approval whose group no longer floats, or changed, is reported so it can be reviewed again
  for (const g of new Set(looseOk.values())) {
    if (usedLooseOk.has(g.label)) continue;
    l3Issues.push({
      level: 'L3',
      severity: 'warn',
      code: 'loose-ok-unmatched',
      group: g.label,
      message: `build.yaml loose_ok group "${g.label}" matches no floating group: it is connected now, or its parts changed (review it again)`,
    });
  }

  const compliant = { test: (part: string) => COMPLIANT_DESCRIPTION.test(description(part)) || SOFT_DESCRIPTION.test(description(part)), store: new MeshStore(resolver, Math.max(COMPLIANT_INSET, inset)) };
  // pairs joined by an axle, pin or bar (J4 #3) or by a ball in its socket (J8b) are nominal fits: compared at the compliant inset
  const fitPairs = new Set((mainEdges ?? []).filter((e) => e.fit).map((e) => `${e.a},${e.b}`));
  const meshing = { test: (a: string, b: string) => drivePair(description(a), description(b)), store: compliant.store };
  const exemptPair = opts.l2Minifigs ? undefined : (a: string, b: string) => figurePair(description(a), description(b));
  const l2 = checkL2(store, usable, { exempt, exemptPair, compliant, fits: { pairs: fitPairs, store: compliant.store }, meshing });
  if (opts.clearance) {
    const stores = opts.clearance.map((i) => new MeshStore(resolver, i));
    for (const [k, [i, j]] of l2.pairs.entries()) {
      const need = clearanceInset(stores, usable[i], usable[j]);
      l2.issues[k].message += ` [clears at inset ${need === Infinity ? '>' + opts.clearance.at(-1) : need}]`;
    }
  }

  const fixed = fixedColors(resolver);
  const l4Issues = opts.realWorld ? checkL4(usable, opts.realWorld, fixed) : [];
  const pool = opts.pool ? checkPool(usable, opts.pool, fixed) : null;

  const levels: CheckReport['levels'] = {
    L1: { status: levelStatus(l1), issues: l1, stats: { parts: parts.length, unresolved: missing.size } },
    L2: { status: levelStatus(l2.issues), issues: l2.issues, stats: { ...l2.stats, inset, exempt: exemptParts.join(' ') } },
    L3: { status: levelStatus(l3Issues), issues: l3Issues, stats: l3Stats },
    L4: {
      status: levelStatus(l4Issues, !opts.realWorld),
      issues: l4Issues,
      note: opts.realWorld ? undefined : 'Rebrickable data or part map not available',
    },
    step: {
      status: levelStatus(stepIssues, !!opts.noSteps),
      issues: stepIssues,
      note: 'L3 runs on every cumulative step; L2 at a step is a subset of the final L2, so only final collisions are listed.',
    },
    pool: pool
      ? { status: levelStatus(pool.issues), issues: pool.issues, stats: { sets: opts.pool!.sets.join(' '), overage: pool.overage } }
      : { status: 'skipped', issues: [], note: 'no pool in build.yaml' },
  };
  const blocking = [levels.L1, levels.L2, levels.L3].reduce((n, l) => n + l.issues.filter((i) => i.severity === 'block').length, 0);
  const warnings = Object.values(levels).reduce((n, l) => n + l.issues.filter((i) => i.severity === 'warn').length, 0);
  return {
    version: 1,
    model: opts.label ?? doc.main,
    checker: { version: CHECKER_VERSION, inset },
    summary: {
      pass: blocking === 0,
      blocking,
      warnings,
      parts: parts.length,
      submodels: models.length - 1,
      steps: totalSteps,
      ms: Math.round(performance.now() - t0),
    },
    levels,
  };
}

/**
 * Find stand-ins for Studio-only names placed in the model (bl_2431pb848 →
 * 2431, 4790b → 52395) and Studio color codes (100167 → BrickLink 167 →
 * LDraw 402). Stand-ins are aliased in the resolver and removed from missing.
 */
async function studioSubstitutes(doc: LDrawDocument, resolver: Resolver, missing: Map<string, string[]>, opts: CheckOptions) {
  const placed = flattenModel(doc, resolver).parts;
  const partSubs = new Map<string, string>();
  for (const name of new Set(placed.filter((p) => p.origin === 'missing').map((p) => p.part))) {
    for (const cand of studioPartCandidates(name)) {
      const r = await resolver.loadTree(cand);
      if (!r.missing.size && resolver.alias(name, cand)) {
        partSubs.set(name, cand);
        missing.delete(name);
        break;
      }
    }
  }
  const colorSubs = new Map<number, number>();
  const known = opts.colors ?? new Set<number>();
  if (known.size && opts.brickLinkColor) {
    for (const c of new Set(placed.map((p) => p.color))) {
      if (known.has(c) || c === 16 || c === 24) continue;
      const bl = studioBrickLinkColor(c);
      const ld = bl == null ? null : opts.brickLinkColor(bl);
      if (ld != null && known.has(ld)) colorSubs.set(c, ld);
    }
  }
  return {
    apply(ps: PartInstance[]): PartInstance[] {
      if (!partSubs.size && !colorSubs.size) return ps;
      return ps.map((p) => {
        if (!partSubs.has(p.part) && !colorSubs.has(p.color)) return p;
        return { ...p, part: partSubs.get(p.part) ?? p.part, color: colorSubs.get(p.color) ?? p.color };
      });
    },
    /** The LDraw part a Studio-only name was checked as. */
    standIn: (name: string) => partSubs.get(name) ?? null,
    issues(description: (part: string) => string): Issue[] {
      const out: Issue[] = [];
      for (const [name, sub] of partSubs) {
        const at = placed.filter((p) => p.part === name);
        out.push({
          level: 'L1',
          severity: 'warn',
          code: 'studio-part',
          subject: name,
          message: `${name} is not an LDraw part (a Studio/BrickLink name); checked as ${sub} (${description(sub)}) ×${at.length}`,
          parts: at.map(ref),
        });
      }
      for (const [code, sub] of colorSubs) {
        const at = placed.filter((p) => p.color === code);
        out.push({
          level: 'L1',
          severity: 'warn',
          code: 'studio-color',
          message: `color ${code} is a Studio code (BrickLink color ${studioBrickLinkColor(code)}); checked as LDraw color ${sub} ×${at.length}`,
          parts: at.map(ref),
        });
      }
      return out;
    },
  };
}

/** Model files ordered by nesting depth from the main model (main first), then file order. */
function byDepth(doc: LDrawDocument, models: LDrawFile[]): LDrawFile[] {
  const names = new Set(models.map((m) => m.name));
  const depth = new Map<string, number>([[doc.main, 0]]);
  const queue = [doc.main];
  while (queue.length) {
    const n = queue.shift()!;
    for (const r of doc.files.get(n)?.refs ?? []) {
      if (names.has(r.file) && !depth.has(r.file)) {
        depth.set(r.file, depth.get(n)! + 1);
        queue.push(r.file);
      }
    }
  }
  return models.map((m, i) => ({ m, i })).sort((a, b) => (depth.get(a.m.name) ?? 99) - (depth.get(b.m.name) ?? 99) || a.i - b.i).map((x) => x.m);
}

/**
 * J2: attach 2–3 LDraw replacements to unresolved and Studio-only part issues.
 * Candidate names are loaded first, so `known` can tell which exist.
 */
async function addReplacements(
  issues: Issue[],
  resolver: Resolver,
  description: (part: string) => string,
  standIn: (name: string) => string | null,
  catalogFn?: () => CatalogPart[],
): Promise<void> {
  let catalog: CatalogPart[] | undefined;
  let byName = new Map<string, string>();
  for (const i of issues) {
    if ((i.code !== 'unresolved' && i.code !== 'studio-part') || !i.subject) continue;
    // parts only: not submodels, subparts or primitives
    if (!/\.dat$/i.test(i.subject) || /^(s|48|8)[\\/]/i.test(i.subject)) continue;
    if (!catalog) {
      catalog = catalogFn?.() ?? [];
      byName = new Map(catalog.map((c) => [c.part.toLowerCase(), c.name]));
    }
    const sub = standIn(i.subject);
    for (const c of [...(sub ? [sub] : []), ...studioPartCandidates(i.subject)]) await resolver.loadTree(c).catch(() => undefined);
    const known = (part: string) => (resolver.get(part) ? description(part) : (byName.get(part.toLowerCase()) ?? null));
    const r = suggestReplacements(i.subject, sub, known, catalog);
    if (r.length) i.replacements = r;
  }
}

/**
 * J3: for a floating issue of one model, set its group id and the checker's
 * recommendation. The gap is the box distance to the nearest other part.
 */
function floatingAdvisor(own: PartInstance[], store: MeshStore, description: (part: string) => string): (i: Issue) => void {
  let bounds: ReturnType<typeof partBounds> | undefined;
  const index = new Map(own.map((p, k) => [p.id, k]));
  return (i) => {
    const refs = i.parts ?? [];
    if (!refs.length) return;
    i.group = groupId(refs);
    bounds ??= partBounds(store, own);
    const members = new Set(refs.map((r) => index.get(r.id)).filter((k): k is number => k !== undefined));
    let gap = Infinity;
    if (members.size * own.length <= 4e6) {
      for (const a of members) {
        const ba = bounds[a];
        for (let b = 0; b < own.length; b++) {
          if (members.has(b)) continue;
          const bb = bounds[b];
          let d2 = 0;
          for (let k = 0; k < 3; k++) {
            const d = Math.max(bb.min[k] - ba.max[k], ba.min[k] - bb.max[k], 0);
            d2 += d * d;
          }
          gap = Math.min(gap, Math.sqrt(d2));
        }
      }
    }
    i.recommendation = recommendLoose(refs.map((r) => description(r.part)), gap);
  };
}

/**
 * Is a floating group a few small items left loose (J26)? Food, tools, weapons,
 * animals or gems, by name. One that touches a minifig hand or nearly makes a
 * joint is misplaced instead, and keeps blocking.
 */
function looseItemTest(own: PartInstance[], cm: ConnectionModel, store: MeshStore, description: (part: string) => string, tol: L3Tolerances): (i: Issue) => boolean {
  let bounds: ReturnType<typeof partBounds> | undefined;
  const index = new Map(own.map((p, k) => [p.id, k]));
  const hand = (part: string) => /^~?Minifig Hand\b/i.test(description(part));
  return (i) => {
    const refs = i.parts ?? [];
    if (!areLooseItems(refs.map((r) => description(r.part)))) return false;
    const group = new Set(refs.map((r) => index.get(r.id)).filter((k): k is number => k !== undefined));
    if (group.size !== refs.length) return false;
    bounds ??= partBounds(store, own);
    return !touchesPart(group, own, store, bounds, hand, tol.contact) && !nearJoint(group, own, cm, bounds, tol);
  };
}

/** A file saved by BrickLink Studio: it carries Studio's own header metas. */
export function isStudioFile(doc: LDrawDocument): boolean {
  return [...doc.files.values()].some((f) => f.lines.some((l) => l.kind === 0 && /^\s*(CustomBrick|FlexibleBrickControlPointUnitLength|NumOfBricks)\b/.test(l.text)));
}

function proper(p: PartInstance): PartInstance {
  const { orthoError, det } = rotationError(p.matrix);
  return orthoError > 2e-3 && det > 0 ? { ...p, matrix: orthonormalize(p.matrix) } : p;
}

/** Step check: L3 on each cumulative step of one model file (warn only, D14). */
export function stepCheck(parts: PartInstance[], l3: L3Result, model: string): Issue[] {
  const issues: Issue[] = [];
  const steps = [...new Set(parts.map((p) => p.step))].sort((a, b) => a - b);
  for (const s of steps.slice(0, -1)) {
    const members = parts.map((p, i) => (p.step <= s ? i : -1)).filter((i) => i >= 0);
    const inStep = new Set(members);
    const uf = new UnionFind(parts.length);
    for (const e of l3.edges) if (inStep.has(e.a) && inStep.has(e.b)) uf.union(e.a, e.b);
    const comps = uf.groups(members);
    const loose = comps.slice(1).reduce((n, c) => n + c.length, 0);
    if (loose > 0) {
      issues.push({
        level: 'step',
        severity: 'warn',
        code: 'floating-at-step',
        model,
        step: s + 1,
        message: `${model} step ${s + 1}: ${loose} part${loose > 1 ? 's' : ''} in ${comps.length - 1} separate group${comps.length > 2 ? 's' : ''} until a later step`,
      });
    }
  }
  return issues;
}

/**
 * A part's LDraw description, following "~Moved to X" aliases (the alias file
 * holds one reference to its new name) so rules match the part it became.
 */
/** Colors a part hard-codes anywhere in its geometry (16 and 24 excluded), first seen first. */
export function fixedColors(resolver: Resolver): FixedColors {
  const memo = new Map<string, number[]>();
  return (part) => {
    if (memo.has(part)) return memo.get(part)!;
    const out: number[] = [];
    const seen = new Set<string>();
    const walk = (name: string, depth: number) => {
      const f = resolver.get(name)?.file;
      if (!f || seen.has(name) || depth > 8) return;
      seen.add(name);
      for (const l of f.lines) {
        if (l.kind === 0) continue;
        if (l.color !== 16 && l.color !== 24 && !out.includes(l.color)) out.push(l.color);
        if (l.kind === 1) walk(l.file, depth + 1);
      }
    };
    walk(part, 0);
    memo.set(part, out);
    return out;
  };
}

export function partDescription(resolver: Resolver, part: string, depth = 0): string {
  const f = resolver.get(part)?.file;
  const d = f?.description ?? '';
  if (depth < 4 && /^~Moved to\b/i.test(d) && f?.refs.length === 1) return partDescription(resolver, f.refs[0].file, depth + 1);
  return d;
}
