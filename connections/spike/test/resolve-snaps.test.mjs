// npx vitest run --root connections/spike
import assert from "node:assert/strict";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "vitest";
import { gridOffsets, makeLibrary, parseMeta, resolvePart } from "../tools/resolve-snaps.mjs";

const FX = join(dirname(fileURLToPath(import.meta.url)), "fixtures");
const lib = (patch = false) =>
  makeLibrary({ ldraw: join(FX, "ldraw"), shadow: join(FX, "shadow"), patch: patch ? join(FX, "patch") : undefined });
const at = (snaps, x, y, z) => snaps.filter((s) => s.pos[0] === x && s.pos[1] === y && s.pos[2] === z);

test("parseMeta reads kind and params", () => {
  const m = parseMeta("0 !LDCAD SNAP_CYL [id=connhol3] [gender=F] [secs=R 6 16   R 8 2] [pos=0 -1 0]");
  assert.equal(m.kind, "SNAP_CYL");
  assert.equal(m.params.id, "connhol3");
  assert.equal(m.params.secs, "R 6 16   R 8 2");
  assert.equal(parseMeta("0 // comment"), null);
});

test("grid offsets, centred and not", () => {
  assert.deepEqual(gridOffsets("C 2 1 20 0"), [[-10, 0, 0], [10, 0, 0]]);
  assert.deepEqual(gridOffsets("C 2 C 2 20 20"), [[-10, 0, -10], [-10, 0, 10], [10, 0, -10], [10, 0, 10]]);
  assert.deepEqual(gridOffsets("1 C 3 0 20"), [[0, 0, -20], [0, 0, 0], [0, 0, 20]]);
  assert.deepEqual(gridOffsets(undefined), [[0, 0, 0]]);
});

test("snaps inherit through subfile references with their transform", () => {
  const s = resolvePart(lib(), "beam.dat");
  // hole.dat at z=-20, identity: meta pos 0 -1 0
  const a = at(s, 0, -1, -20);
  assert.equal(a.length, 1);
  assert.equal(a[0].id, "pin");
  assert.deepEqual(a[0].axis, [0, 1, 0]);
  assert.equal(a[0].source, "hole.dat");
});

test("scale=YOnly stretches the length; unscaled info keeps its size", () => {
  const s = resolvePart(lib(), "beam.dat");
  const axle = s.find((x) => x.id === "axle");
  assert.equal(axle.secs, "A 6 10");
  assert.deepEqual(axle.pos, [40, 10, 0]);
  // hole.dat referenced with a Y scale of 2 and scale=none: size unchanged
  const pin = at(s, -40, -2, 0)[0];
  assert.equal(pin.secs, "R 6 16");
});

test("nested parts carry snaps up and offset them", () => {
  const s = resolvePart(lib(), "wrapped.dat");
  assert.equal(at(s, 100, -1, -20).length, 1);
  assert.equal(at(s, 140, 10, 0).length, 1);
});

test("SNAP_CLEAR by id drops matching inherited info and keeps the rest", () => {
  const s = resolvePart(lib(), "cleared.dat");
  assert.equal(s.filter((x) => x.id === "pin").length, 0);
  assert.equal(s.filter((x) => x.id === "axle").length, 1);
  const studs = s.filter((x) => x.gender === "M");
  assert.deepEqual(studs.map((x) => x.pos), [[-10, 0, 0], [10, 0, 0]]);
});

test("a patch file replaces the shadow file of the same name", () => {
  const without = resolvePart(lib(false), "beam.dat");
  const withPatch = resolvePart(lib(true), "beam.dat");
  assert.equal(withPatch.length, without.length + 1);
  assert.equal(at(withPatch, 0, -1, 60).length, 1);
});

test("identical snaps reached twice count once", () => {
  const once = resolvePart(lib(), "beam.dat");
  const twice = resolvePart(lib(), "twice.dat");
  assert.equal(twice.length, once.length);
});
