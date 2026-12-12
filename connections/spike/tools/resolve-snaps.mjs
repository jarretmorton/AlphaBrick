#!/usr/bin/env node
// Resolve the LDCad snap (connection) info of an LDraw part the way LDCad
// does: a file's own shadow metas, plus everything inherited from the
// subfiles it references, transformed into the part's coordinates.
//
// Usage:
//   node resolve-snaps.mjs --ldraw <dir> --shadow <dir> [--patch <dir>] <part.dat>...
//
// <dir>s hold parts/, parts/s/ and p/ like the LDraw library. A file in
// --patch replaces the shadow library's file of the same name. Output is
// JSON on stdout: { "<part>": [snap, ...] }.
//
// Handled: SNAP_CYL/CLP/FGR/GEN, SNAP_INCL (with pos/ori/grid), SNAP_CLEAR
// (all or by id), [scale=none|YOnly|ROnly|YandR], [grid=...] expansion.
// No dependencies. Code in tools/ and test/ is MIT; the data in this folder
// (parts/, expected/) is CC BY-SA 4.0.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const SEARCH = ["parts", "parts/s", "p"];

export function makeLibrary({ ldraw, shadow, patch }) {
  const cache = new Map();
  const find = (root, name) => {
    const n = name.toLowerCase().replace(/\\/g, "/");
    for (const dir of SEARCH) {
      const p = join(root, dir, n);
      if (existsSync(p)) return p;
    }
    // case-insensitive fallback for "s/..." and "48/..." prefixes
    const p = join(root, n);
    return existsSync(p) ? p : null;
  };
  return {
    part(name) {
      const key = "L:" + name.toLowerCase();
      if (!cache.has(key)) {
        const p = find(ldraw, name);
        cache.set(key, p ? readFileSync(p, "utf8") : null);
      }
      return cache.get(key);
    },
    shadow(name) {
      const key = "S:" + name.toLowerCase();
      if (!cache.has(key)) {
        let p = patch ? find(patch, name) : null;
        if (!p && shadow) p = find(shadow, name);
        cache.set(key, p ? readFileSync(p, "utf8") : null);
      }
      return cache.get(key);
    },
  };
}

// --- small 3x4 affine helpers: m = { r: [9] row-major, t: [3] } ---
const ident = () => ({ r: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0, 0, 0] });
const mul = (a, b) => {
  const r = new Array(9).fill(0);
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++)
      for (let k = 0; k < 3; k++) r[i * 3 + j] += a.r[i * 3 + k] * b.r[k * 3 + j];
  return { r, t: apply(a, b.t) };
};
const apply = (m, v) => [0, 1, 2].map((i) => m.r[i * 3] * v[0] + m.r[i * 3 + 1] * v[1] + m.r[i * 3 + 2] * v[2] + m.t[i]);
const col = (m, j) => [m.r[j], m.r[3 + j], m.r[6 + j]];
const len = (v) => Math.hypot(...v);
const round = (x, d = 4) => {
  const v = Math.round(x * 10 ** d) / 10 ** d;
  return Object.is(v, -0) ? 0 : v;
};

export function parseMeta(line) {
  const m = line.match(/^0\s+!LDCAD\s+(SNAP_\w+)\s*(.*)$/i);
  if (!m) return null;
  const params = {};
  for (const [, k, v] of m[2].matchAll(/\[(\w+)=([^\]]*)\]/g)) params[k.toLowerCase()] = v.trim();
  return { kind: m[1].toUpperCase(), params };
}

function nums(s, n, dflt) {
  if (s === undefined) return dflt;
  const v = s.trim().split(/\s+/).map(Number);
  if (v.length !== n || v.some(Number.isNaN)) throw new Error(`bad number list: ${s}`);
  return v;
}

// Expand [grid=...] into local offsets (LDCad: [C] cx [C] cz stepx stepz).
export function gridOffsets(grid) {
  if (!grid) return [[0, 0, 0]];
  const t = grid.trim().split(/\s+/);
  const read = () => {
    let centred = false;
    if (t[0] && t[0].toUpperCase() === "C") { centred = true; t.shift(); }
    return { centred, n: Number(t.shift()) };
  };
  const gx = read(), gz = read();
  const sx = Number(t.shift()), sz = Number(t.shift());
  const axis = (g, s) => {
    const out = [];
    for (let i = 0; i < g.n; i++) out.push(g.centred ? (i - (g.n - 1) / 2) * s : i * s);
    return out;
  };
  const out = [];
  for (const x of axis(gx, sx)) for (const z of axis(gz, sz)) out.push([x, 0, z]);
  return out;
}

function scaleSecs(secs, ys, rs) {
  if (!secs) return secs;
  const t = secs.trim().split(/\s+/);
  const out = [];
  for (let i = 0; i + 2 < t.length; i += 3) {
    out.push(t[i], String(round(Number(t[i + 1]) * rs)), String(round(Number(t[i + 2]) * ys)));
  }
  return out.join(" ");
}

// Snaps defined by a file's own shadow metas, in that file's coordinates.
function ownSnaps(lib, name, stack) {
  const text = lib.shadow(name);
  const snaps = [];
  let clear = null; // null: inherit all; "all": inherit none; Set of ids
  if (!text) return { snaps, clear };
  for (const line of text.split(/\r?\n/)) {
    const meta = parseMeta(line.trim());
    if (!meta) continue;
    const p = meta.params;
    if (meta.kind === "SNAP_CLEAR") {
      if (p.id) { if (clear !== "all") (clear ??= new Set()).add(p.id.toLowerCase()); }
      else clear = "all";
      continue;
    }
    const pos = nums(p.pos, 3, [0, 0, 0]);
    const ori = nums(p.ori, 9, [1, 0, 0, 0, 1, 0, 0, 0, 1]);
    for (const off of gridOffsets(p.grid)) {
      const m = mul({ r: ori, t: pos }, { r: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: off });
      if (meta.kind === "SNAP_INCL") {
        if (!p.ref) continue;
        for (const s of resolve(lib, p.ref, m, stack)) snaps.push(s);
      } else {
        snaps.push({ kind: meta.kind, params: p, m, source: [] });
      }
    }
  }
  return { snaps, clear };
}

function placed(s, m, via) {
  return { ...s, m: mul(m, s.m), source: [via, ...s.source] };
}

// All snaps of `name`, placed by matrix m.
export function resolve(lib, name, m = ident(), stack = []) {
  const key = name.toLowerCase();
  if (stack.includes(key)) return [];
  const st = [...stack, key];
  const own = ownSnaps(lib, name, st);
  let inherited = [];
  if (own.clear !== "all") {
    const text = lib.part(name);
    if (text) {
      for (const line of text.split(/\r?\n/)) {
        const t = line.trim().split(/\s+/);
        if (t[0] !== "1" || t.length < 15) continue;
        const v = t.slice(2, 14).map(Number);
        const sub = t.slice(14).join(" ");
        const sm = { r: v.slice(3, 12), t: v.slice(0, 3) };
        for (const s of resolve(lib, sub, ident(), st)) inherited.push(placed(s, sm, sub));
      }
    }
    if (own.clear instanceof Set)
      inherited = inherited.filter((s) => !own.clear.has((s.params.id || "").toLowerCase()));
  }
  return dedupe([...own.snaps, ...inherited]).map((s) => ({ ...s, m: mul(m, s.m) }));
}

// Keep the first of snaps that are identical in kind, gender, group, shape and
// pose (as core's dedupeSnaps does). Two patches that add the same hole, or a
// part reaching one subpart through two paths, then count it once.
export function dedupe(snaps) {
  const r = (v) => (Math.round(v * 1000) / 1000 || 0).toFixed(3);
  const seen = new Set();
  return snaps.filter((s) => {
    const p = s.params;
    const key = [
      s.kind, p.gender || "", p.group || "", p.caps || "", p.scale || "", p.secs || "",
      p.center || "", ...s.m.t.map(r), ...col(s.m, 1).map(r),
    ].join("|");
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// Final form: drop scaled snaps per their scale rule; report axis = local Y.
export function finalize(snaps) {
  const out = [];
  for (const s of snaps) {
    const cx = col(s.m, 0), cy = col(s.m, 1), cz = col(s.m, 2);
    const sx = len(cx), sy = len(cy), sz = len(cz);
    const rule = (s.params.scale || "none").toLowerCase();
    const scaled = Math.abs(sx - 1) > 1e-6 || Math.abs(sy - 1) > 1e-6 || Math.abs(sz - 1) > 1e-6;
    const ys = rule === "yonly" || rule === "yandr" ? sy : 1;
    const rs = rule === "ronly" || rule === "yandr" ? (sx + sz) / 2 : 1;
    const det =
      cx[0] * (cy[1] * cz[2] - cy[2] * cz[1]) -
      cx[1] * (cy[0] * cz[2] - cy[2] * cz[0]) +
      cx[2] * (cy[0] * cz[1] - cy[1] * cz[0]);
    const snap = {
      kind: s.kind,
      id: s.params.id || null,
      gender: s.params.gender || null,
      secs: s.kind === "SNAP_CYL" && scaled ? scaleSecs(s.params.secs, ys, rs) : s.params.secs || null,
      center: (s.params.center || "false").toLowerCase() === "true",
      pos: s.m.t.map((x) => round(x, 3)),
      axis: cy.map((x) => round(x / sy, 4)),
      mirrored: det < 0,
      source: s.source.join(" > ") || "(own)",
    };
    for (const k of ["caps", "group", "bounding", "slide"]) if (s.params[k]) snap[k] = s.params[k];
    out.push(snap);
  }
  return out;
}

export function resolvePart(lib, name) {
  return finalize(resolve(lib, name));
}

function main(argv) {
  const opts = { parts: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--ldraw" || a === "--shadow" || a === "--patch") opts[a.slice(2)] = argv[++i];
    else opts.parts.push(a);
  }
  if (!opts.ldraw || !opts.parts.length) {
    console.error("usage: resolve-snaps.mjs --ldraw <dir> --shadow <dir> [--patch <dir>] <part.dat>...");
    process.exit(2);
  }
  const lib = makeLibrary(opts);
  const result = {};
  for (const p of opts.parts) {
    if (!lib.part(p)) { console.error(`not found: ${p}`); process.exit(1); }
    result[p] = resolvePart(lib, p);
  }
  process.stdout.write(JSON.stringify(result, null, 1) + "\n");
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main(process.argv.slice(2));
