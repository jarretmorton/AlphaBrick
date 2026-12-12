// Golden files in expected/ agree with what is known about the real parts.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "vitest";

const DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "expected");
const load = (p) => JSON.parse(readFileSync(join(DIR, `${p}.json`), "utf8"));
const pins = (e) => e.snaps.filter((s) => s.id === "connhol3");

test("every covered part has a golden file", () => {
  const have = readdirSync(DIR).filter((f) => f.endsWith(".json")).map((f) => f.replace(".json", ""));
  for (const p of ["45601", "54675", "54696", "37316", "37308", "37312"]) {
    assert.ok(have.includes(p), p);
    assert.ok(have.includes(`${p}c01`), `${p}c01`);
  }
});

for (const motor of ["54675", "54696", "54696p01", "54696p02"]) {
  test(`${motor}: drive hub has 4 pin holes and an axle hole on its face`, () => {
    const e = load(motor);
    const face = pins(e).filter((s) => s.pos[1] === -41);
    const xz = face.map((s) => `${s.pos[0]},${s.pos[2]}`).sort();
    assert.deepEqual(xz, ["-20,0", "0,-20", "0,20", "20,0"]);
    assert.equal(e.openings_by_face["-Y"].axle, 1);
    assert.equal(e.openings_by_face["-Y"].pin, 4);
  });
}

test("hub 45601: 44 pin-hole openings on six faces, 6 port sockets", () => {
  const e = load("45601");
  assert.equal(pins(e).length, 44);
  assert.equal(e.snaps.filter((s) => s.group === "pwrFnc2Plg").length, 6);
  const total = Object.values(e.openings_by_face).reduce((n, f) => n + f.pin, 0);
  assert.equal(total, 44);
});

test("sensors: 6 pin holes each; force sensor button takes an axle", () => {
  for (const p of ["37316", "37308"]) assert.equal(pins(load(p)).length, 6, p);
  const f = load("37312");
  assert.equal(pins(f).length, 14);
  assert.equal(f.openings_by_face["-Z"].axle, 1);
});

test("cable variants keep the body's connections and add one plug", () => {
  for (const p of ["54675", "54696", "37316", "37308", "37312"]) {
    const a = load(p), b = load(`${p}c01`);
    assert.equal(pins(b).length, pins(a).length, p);
    assert.deepEqual(b.openings_by_face, a.openings_by_face, p);
    assert.equal(b.snaps.filter((s) => s.group === "pwrFnc2Plg" && s.gender === "M").length, 1, p);
  }
});
