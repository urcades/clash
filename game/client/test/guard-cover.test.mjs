// What each raised guard really covers (fix-ups 3, call 4): Blade.COVER is
// what tools/guard-cover.mjs measures from the guard poses with the
// browser's own contact code, so a change to a guard pose or a swing that
// moves what a guard turns shows here (measure again and paste the tool's
// table). Measured again: the one-handed blade's and the round shield's
// rows (the others take as long each; the tool prints them all), and every
// family's shape.
import test from "node:test";
import assert from "node:assert/strict";
import { measure, FAMILIES, CLASSES, LEVELS } from "../tools/guard-cover.mjs";
import { load } from "./load.mjs";

load(["rack.js", "wind.js", "mind.js", "crouch.js", "mortal.js", "bout.js", "feet.js", "blade.js"]);
const { Blade } = window;

test("the_guard_cover_has_every_family_class_and_level", () => {
  assert.deepEqual(Blade.COVER_LEVELS, LEVELS);
  assert.deepEqual(Object.keys(Blade.COVER), Object.keys(FAMILIES));
  for (const [f, cs] of Object.entries(Blade.COVER)) {
    assert.deepEqual(Object.keys(cs), Object.keys(CLASSES), f);
    for (const rows of Object.values(cs)) assert.equal(rows.length, LEVELS.length, f);
  }
});

test("the_guard_cover_is_what_the_poses_turn", () => {
  for (const f of ["blade", "round-shield"]) for (const c of Object.keys(CLASSES)) {
    LEVELS.forEach((l, i) => assert.deepEqual(measure(f, l, c), Blade.COVER[f][c][i], `${f} ${c} at ${l}`));
  }
});

// Each class of the clone's blows by its variants (Attack.variant's names).
test("every_blow_has_its_class", () => {
  const want = { slash: "cut", cleave: "cut", stab: "thrust", sweep: "sweep", backhand: "backhand", thrust: "thrust", "jab-left": "thrust", "jab-right": "thrust",
    "hook-stab-left": "thrust", jab: "thrust", straight: "thrust", "hook-left": "thrust", shove: "cut", rim: "cut" };
  for (const [v, c] of Object.entries(want)) assert.equal(Blade.blowClass(v), c, v);
});
