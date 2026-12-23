// The shield fixture is current (stage 3D-3, Task 10): recording it again
// with the poses and code as they are now (tools/record-shield-lines.mjs)
// gives the committed file byte for byte, so a change to a swing, a guard,
// a plate's placing or the contact test cannot leave the server's shield
// examples replaying lines no browser would send; and every scene meets
// what its name says.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { record, format as asFile, SCENES, run } from "../tools/record-shield-lines.mjs";
import { ARMS } from "../tools/record-clash-lines.mjs";

const { Guard } = globalThis;

const file = fs.readFileSync(new URL("./fixtures/shield-lines.json", import.meta.url), "utf8");
const all = record();

test("the_shield_lines_are_current", () => {
  assert.deepEqual(Object.keys(all), SCENES.map((c) => c.name));
  assert.ok(asFile(all) === file, "shield-lines.json differs from a fresh recording");
});

// What each scene's name says its blow meets first in the browser.
const MEETS = {
  "sword-light-on-round": "left round-shield", "sword-heavy-on-round": "left round-shield",
  "sword-light-on-kite": "left kite-shield", "sword-heavy-on-kite": "left kite-shield",
  "mace-heavy-on-round": "left round-shield", "mace-heavy-on-kite": "left kite-shield",
  "spear-charged-on-round": "left round-shield", "spear-charged-on-kite": "left kite-shield",
  "sword-light-under-high-round": "flesh", "sword-light-on-high-round": "left round-shield", "spear-past-the-kite": "flesh",
  "sword-light-at-the-shield-flank": "left round-shield", "sword-light-at-the-sword-flank": "flesh",
  "sword-light-from-behind-the-kite": "flesh",
  "clone|sword-light-on-raised-round": "left round-shield", "clone|sword-light-on-raised-sword": "right broadsword",
  "shove-round-at-the-chest": "flesh", "rim-round-at-the-forearm": "flesh", "shove-kite-at-the-chest": "flesh", "rim-kite-at-the-forearm": "flesh",
  "shove-round-on-a-sword-guard": "right broadsword", "sword-light-on-a-sword-guard": "right broadsword",
  "sword-heavy-on-the-pair-round": "left round-shield", "sword-heavy-on-the-pair-kite": "right kite-shield",
  // the buckler (stage 3D-3b)
  "sword-light-on-buckler": "left buckler", "sword-heavy-on-buckler": "left buckler",
  "mace-heavy-on-buckler": "left buckler", "spear-charged-on-buckler": "left buckler",
  "sword-light-under-the-buckler": "flesh", "clone|sword-light-on-raised-buckler": "left buckler",
};

// The body part nearest the blade at the first contact (`nearest`): for a
// "flesh" entry, what the blow lands on (the shove on the chest, the rim
// blow on the forearm, the blow under the high shield on the thigh); for a
// plate's, the part beside or behind the plate.
const NEAREST = {
  "sword-light-on-round": "left-fingers", "sword-heavy-on-round": "left-hand",
  "sword-light-on-kite": "left-fingers", "sword-heavy-on-kite": "left-hand",
  "mace-heavy-on-round": "upper-left-arm", "mace-heavy-on-kite": "upper-left-arm",
  "spear-charged-on-round": "lower-left-arm", "spear-charged-on-kite": "lower-left-arm",
  "sword-light-under-high-round": "left-leg", "sword-light-on-high-round": "head", "spear-past-the-kite": "upper-right-arm",
  "sword-light-at-the-shield-flank": "torso", "sword-light-at-the-sword-flank": "torso",
  "sword-light-from-behind-the-kite": "torso",
  "clone|sword-light-on-raised-round": "torso", "clone|sword-light-on-raised-sword": "torso",
  "shove-round-at-the-chest": "torso", "rim-round-at-the-forearm": "lower-right-arm", "shove-kite-at-the-chest": "torso", "rim-kite-at-the-forearm": "lower-right-arm",
  "shove-round-on-a-sword-guard": "right-fingers", "sword-light-on-a-sword-guard": "torso",
  "sword-heavy-on-the-pair-round": "upper-left-arm", "sword-heavy-on-the-pair-kite": "torso",
  "sword-light-on-buckler": "left-fingers", "sword-heavy-on-buckler": "left-fingers",
  "mace-heavy-on-buckler": "left-hand", "spear-charged-on-buckler": "lower-left-arm",
  "sword-light-under-the-buckler": "left-leg", "clone|sword-light-on-raised-buckler": "left-fingers",
};

test("every_scene_meets_what_it_names", () => {
  assert.deepEqual(Object.keys(MEETS).sort(), SCENES.map((c) => c.name).sort());
  for (const c of SCENES) {
    const e = all[c.name];
    assert.equal(e.met, MEETS[c.name], c.name);
    assert.equal(e.nearest, NEAREST[c.name], c.name);
    // whose line, struck standing still at full wind
    assert.equal(e.by, c.by, c.name);
    assert.match(e.line, new RegExp(`^strike ${c.by === "player" ? 1 : 2} `), c.name);
    // the struck body's guard level: Guard.aim's of the look the scene gives
    // it (as main.js aims the clone's guard), null with its guard down
    const struck = c.by === "player" ? "clone" : "player", pitch = c.guard[struck];
    assert.equal(e.level, pitch === undefined ? null : Guard.aim({ over: false, pitch, lookYaw: 0, hover: null, feet: 0 }).level, c.name);
    // every plate the struck body holds, placed: seven or sixteen corners
    // (a plate row: the round shield, the kite or the buckler)
    const shields = Object.values(c[struck]).filter((h) => ARMS.weapons[h[0]].plate).length;
    assert.equal(e.plates.length, shields, c.name);
    // a strike from one of two held items names its hand (`h`)
    const two = Object.keys(c[c.by]).length === 2;
    if (two) assert.match(e.line, new RegExp(` h ${c.swing.hand === "left" ? 0 : 1}$`), c.name);
    else assert.doesNotMatch(e.line, / h [01]$/, c.name);
  }
  // the levels in words: level 0 for every raised guard but scene 4's, the
  // high guard (level 1) there and in its contrast
  for (const c of SCENES) {
    const e = all[c.name];
    if (e.level !== null) assert.equal(e.level, /-high-round$/.test(c.name) ? 1 : 0, c.name);
  }
  // scene 7: the player's sword from behind its own kite names hand 1
  assert.match(all["sword-light-from-behind-the-kite"].line, / h 1$/);
  // the shield's own swings: the shove is the shield's light, the rim its heavy
  for (const s of ["round", "kite"]) {
    assert.match(all[`shove-${s}-at-the-chest`].line, new RegExp(`^strike 1 ${s}-shield light `));
    assert.match(all[`rim-${s}-at-the-forearm`].line, new RegExp(`^strike 1 ${s}-shield heavy `));
  }
});

// Scene 7: the player's kite is raised (its guard at level 0) and the
// sword's path, from the start of its active stage to the clone, never meets
// the player's own plate: the blow comes from behind the shield, not
// through it.
test("the_thrust_from_behind_the_kite_never_meets_its_own_plate", () => {
  const c = SCENES.find((s) => s.name === "sword-light-from-behind-the-kite");
  assert.equal(c.guard.player, 0);
  assert.deepEqual(run(c, false, true), { ownPlates: 1, ownTouched: false });
  // (the check sees a meeting where there is one: the shove's blade is its
  // own plate)
  const shove = SCENES.find((s) => s.name === "shove-kite-at-the-chest");
  assert.deepEqual(run(shove, false, true), { ownPlates: 1, ownTouched: true });
});
