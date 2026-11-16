// The shield fixture is current (stage 3D-3, Task 10): recording it again
// with the poses and code as they are now (tools/record-shield-lines.mjs)
// gives the committed file byte for byte, so a change to a swing, a guard,
// a plate's placing or the contact test cannot leave the server's shield
// examples replaying lines no browser would send; and every scene meets
// what its name says.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { record, format as asFile, SCENES } from "../tools/record-shield-lines.mjs";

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
  "sword-light-under-high-round": "flesh", "spear-past-the-kite": "flesh",
  "sword-light-at-the-shield-flank": "left round-shield", "sword-light-at-the-sword-flank": "flesh",
  "sword-light-from-behind-the-kite": "flesh",
  "clone|sword-light-on-raised-round": "left round-shield", "clone|sword-light-on-raised-sword": "right broadsword",
  "shove-round-at-the-chest": "flesh", "rim-round-at-the-chest": "flesh", "shove-kite-at-the-chest": "flesh", "rim-kite-at-the-chest": "flesh",
  "shove-round-on-a-sword-guard": "right broadsword", "sword-light-on-a-sword-guard": "right broadsword",
  "sword-heavy-on-the-pair-round": "left round-shield", "sword-heavy-on-the-pair-kite": "right kite-shield",
};

test("every_scene_meets_what_it_names", () => {
  assert.deepEqual(Object.keys(MEETS).sort(), SCENES.map((c) => c.name).sort());
  for (const c of SCENES) {
    const e = all[c.name];
    assert.equal(e.met, MEETS[c.name], c.name);
    // whose line, struck standing still at full wind
    assert.equal(e.by, c.by, c.name);
    assert.match(e.line, new RegExp(`^strike ${c.by === "player" ? 1 : 2} `), c.name);
    // the struck body's guard level as the scene raised it
    const struck = c.by === "player" ? "clone" : "player", level = c.guard[struck];
    assert.equal(e.level, level === undefined ? null : level, c.name);
    // every plate the struck body holds, placed: seven or sixteen corners
    const shields = Object.values(c[struck]).filter((h) => /shield/.test(h[0])).length;
    assert.equal(e.plates.length, shields, c.name);
    // a strike from one of two held items names its hand (`h`)
    const two = Object.keys(c[c.by]).length === 2;
    if (two) assert.match(e.line, new RegExp(` h ${c.swing.hand === "left" ? 0 : 1}$`), c.name);
    else assert.doesNotMatch(e.line, / h [01]$/, c.name);
  }
  // scene 7: the player's sword from behind its own kite names hand 1
  assert.match(all["sword-light-from-behind-the-kite"].line, / h 1$/);
  // the shield's own swings: the shove is the shield's light, the rim its heavy
  for (const s of ["round", "kite"]) {
    assert.match(all[`shove-${s}-at-the-chest`].line, new RegExp(`^strike 1 ${s}-shield light `));
    assert.match(all[`rim-${s}-at-the-chest`].line, new RegExp(`^strike 1 ${s}-shield heavy `));
  }
});
