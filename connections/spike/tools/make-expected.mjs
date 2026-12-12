#!/usr/bin/env node
// Write expected/<part>.json: the resolved connection points of each SPIKE
// part (Shadow library + this folder's patches), and how many hole openings
// each face has, so the data can be checked against the real part and used
// as a golden file by the checker's own resolver.
//
// Usage: node make-expected.mjs --ldraw <dir> --shadow <dir> [--note <text>]

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { makeLibrary, resolvePart } from "./resolve-snaps.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..");

// The SPIKE parts this folder covers (base part and with-cable variant).
export const PARTS = {
  "45601": "Large Hub (SPIKE Prime)",
  "45601c01": "Large Hub with battery",
  "54675": "Large Angular Motor",
  "54675c01": "Large Angular Motor with cable",
  "54696": "Medium Angular Motor",
  "54696c01": "Medium Angular Motor with cable",
  "54696p01": "Medium Angular Motor, Medium Azure back and hub",
  "54696p02": "Medium Angular Motor, Light Bluish Grey back and hub",
  "37316": "Distance Sensor",
  "37316c01": "Distance Sensor with cable",
  "37308": "Color Sensor",
  "37308c01": "Color Sensor with cable",
  "37312": "Force Sensor",
  "37312c01": "Force Sensor with cable",
};

const CABLE = /^u9218/i;

// Bounding box of a part's own geometry (lines 3 and 4), recursively,
// leaving out subfiles whose name matches `skip`.
export function bbox(lib, name, skip = null) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  const walk = (n, m, stack) => {
    const text = lib.part(n);
    if (!text || stack.includes(n.toLowerCase())) return;
    for (const line of text.split(/\r?\n/)) {
      const t = line.trim().split(/\s+/);
      if (t[0] === "3" || t[0] === "4") {
        const k = t[0] === "3" ? 3 : 4;
        for (let i = 0; i < k; i++) {
          const v = t.slice(2 + 3 * i, 5 + 3 * i).map(Number);
          const w = [0, 1, 2].map((r) => m[r * 4] * v[0] + m[r * 4 + 1] * v[1] + m[r * 4 + 2] * v[2] + m[r * 4 + 3]);
          for (let a = 0; a < 3; a++) { min[a] = Math.min(min[a], w[a]); max[a] = Math.max(max[a], w[a]); }
        }
      } else if (t[0] === "1" && t.length >= 15) {
        const v = t.slice(2, 14).map(Number);
        const s = [v[3], v[4], v[5], v[0], v[6], v[7], v[8], v[1], v[9], v[10], v[11], v[2]];
        const c = new Array(12).fill(0);
        for (let r = 0; r < 3; r++) {
          for (let j = 0; j < 4; j++) {
            for (let k = 0; k < 3; k++) c[r * 4 + j] += m[r * 4 + k] * s[k * 4 + j];
            if (j === 3) c[r * 4 + 3] += m[r * 4 + 3];
          }
        }
        const sub = t.slice(14).join(" ");
        if (!skip || !skip.test(sub)) walk(sub, c, [...stack, n.toLowerCase()]);
      }
    }
  };
  walk(name, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0], []);
  return { min: min.map((x) => Math.round(x * 100) / 100), max: max.map((x) => Math.round(x * 100) / 100) };
}

function length(secs) {
  const t = (secs || "").trim().split(/\s+/);
  let l = 0;
  for (let i = 2; i < t.length; i += 3) l += Number(t[i]);
  return l;
}

const FACE = ["X", "Y", "Z"];
// Faces a hole opens on: an end of the snap's shape lying on the bounding box.
export function openings(snap, box, tol = 2.5) {
  if (snap.kind !== "SNAP_CYL" || snap.gender !== "F") return [];
  const L = length(snap.secs);
  const a = snap.axis;
  const ends = snap.center
    ? [snap.pos.map((p, i) => p + (a[i] * L) / 2), snap.pos.map((p, i) => p - (a[i] * L) / 2)]
    : [snap.pos, snap.pos.map((p, i) => p - a[i] * L)];
  const out = [];
  for (const e of ends) {
    for (let i = 0; i < 3; i++) {
      if (Math.abs(a[i]) < 0.99) continue;
      if (Math.abs(e[i] - box.min[i]) < tol) out.push("-" + FACE[i]);
      if (Math.abs(e[i] - box.max[i]) < tol) out.push("+" + FACE[i]);
    }
  }
  return out;
}

export function expectedFor(lib, part) {
  const snaps = resolvePart(lib, `${part}.dat`);
  // Faces are those of the part's body: the coiled cable (u9218c01) of a
  // with-cable variant is left out of the box.
  const box = bbox(lib, `${part}.dat`, CABLE);
  const faces = {};
  for (const s of snaps) {
    const kind = s.id === "connhol3" || s.id === "connhole" ? "pin" : /axle/i.test(s.id || "") || /^A /.test(s.secs || "") ? "axle" : null;
    if (!kind) continue;
    for (const f of openings(s, box)) {
      faces[f] ??= { pin: 0, axle: 0 };
      faces[f][kind]++;
    }
  }
  const key = (s) => [s.kind, s.id || "", s.gender || "", ...s.pos.map((x) => x.toFixed(3).padStart(10))].join("|");
  snaps.sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
  return {
    part: `${part}.dat`,
    bbox_ldu: box,
    openings_by_face: Object.fromEntries(Object.entries(faces).sort()),
    snaps: snaps.map(({ source, mirrored, ...s }) => ({ ...s, source })),
  };
}

function main(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i++) opts[argv[i].replace(/^--/, "")] = argv[++i];
  if (!opts.ldraw || !opts.shadow) {
    console.error("usage: make-expected.mjs --ldraw <dir> --shadow <dir> [--note <text>]");
    process.exit(2);
  }
  const lib = makeLibrary({ ldraw: opts.ldraw, shadow: opts.shadow, patch: ROOT });
  mkdirSync(join(ROOT, "expected"), { recursive: true });
  for (const [part, title] of Object.entries(PARTS)) {
    if (!lib.part(`${part}.dat`)) { console.error(`not found: ${part}.dat`); process.exit(1); }
    const e = { title, note: opts.note || "", ...expectedFor(lib, part) };
    writeFileSync(join(ROOT, "expected", `${part}.json`), JSON.stringify(e, null, 1) + "\n");
    const pins = e.snaps.filter((s) => s.id === "connhol3").length;
    console.log(`${part}: ${e.snaps.length} snaps (${pins} pin), faces ${JSON.stringify(e.openings_by_face)}`);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main(process.argv.slice(2));
