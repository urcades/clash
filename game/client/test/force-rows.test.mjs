// The force model's slice 2: the tools' copy of the server's derived
// clicked rows (tools/force-rows.mjs) gives exactly the server's table
// (game/src/force.rs pins the same rows, `the_whole_table_is_pinned`), so
// swing-physics.mjs and duel-sim.mjs run on what the server serves.
import test from "node:test";
import assert from "node:assert/strict";
import { derivedArms, effective } from "../tools/force-rows.mjs";
import { ALL_ARMS } from "../tools/swing-physics.mjs";
import { ARMS } from "../tools/record-clash-lines.mjs";

const TABLE = [
  ["broadsword", "light", [88, 180, 160, 260]],
  ["broadsword", "light-2h", [117, 150, 133, 433]],
  ["broadsword", "heavy", [500, 420, 200, 480]],
  ["broadsword", "heavy-2h", [667, 350, 167, 800]],
  ["dagger", "light", [80, 120, 110, 180]],
  ["dagger", "heavy", [220, 280, 140, 320]],
  ["spear", "light", [80, 220, 180, 300]],
  ["spear", "light-1h", [57, 311, 255, 424]],
  ["spear", "heavy", [90, 460, 220, 520]],
  ["spear", "heavy-1h", [64, 651, 311, 735]],
  ["mace", "light", [140, 260, 180, 340]],
  ["mace", "light-2h", [187, 217, 150, 567]],
  ["mace", "heavy", [785, 520, 220, 600]],
  ["mace", "heavy-2h", [1047, 433, 183, 1000]],
  ["morning-star", "light", [160, 300, 190, 380]],
  ["morning-star", "light-2h", [213, 250, 158, 633]],
  ["morning-star", "heavy", [780, 580, 230, 660]],
  ["morning-star", "heavy-2h", [1040, 483, 192, 1100]],
  ["scimitar", "light", [78, 145, 129, 210]],
  ["scimitar", "heavy", [442, 339, 161, 387]],
  ["falchion", "light", [81, 140, 125, 202]],
  ["falchion", "heavy", [462, 327, 156, 374]],
  ["machete", "light", [65, 85, 76, 123]],
  ["machete", "heavy", [367, 199, 95, 227]],
  ["katana", "light", [81, 136, 121, 197]],
  ["katana", "light-2h", [107, 114, 101, 328]],
  ["katana", "heavy", [459, 318, 151, 363]],
  ["katana", "heavy-2h", [612, 265, 126, 606]],
  ["rapier", "light", [57, 132, 117, 191]],
  ["rapier", "heavy", [326, 308, 147, 352]],
  ["zweihander", "light", [160, 343, 304, 990]],
  ["zweihander", "heavy", [915, 800, 382, 1828]],
  ["executioners-sword", "light", [145, 231, 205, 666]],
  ["executioners-sword", "heavy", [824, 539, 257, 1231]],
  ["sledgehammer", "light", [301, 473, 327, 1237]],
  ["sledgehammer", "heavy", [1684, 945, 399, 2182]],
  ["axe", "light", [98, 170, 117, 222]],
  ["axe", "heavy", [550, 339, 144, 392]],
];

test("the_tools_rows_are_the_servers", () => {
  const D = derivedArms(ALL_ARMS).attacks;
  for (const [w, a, [b, wu, ac, re]] of TABLE) {
    const d = D[`${w}/${a}`];
    assert.deepEqual([d.base_momentum, d.windup_ms, d.active_ms, d.recover_ms], [b, wu, ac, re], `${w}/${a}`);
  }
});

test("fists_gloves_shields_the_dagger_and_the_morning_star_keep_their_rows", () => {
  for (const w of ["fist", "gloves", "round-shield", "kite-shield", "buckler", "dagger", "morning-star", "mace", "broadsword"]) for (const a of ["light", "heavy"]) {
    assert.deepEqual(effective(ARMS, w, a), ARMS.attacks[`${w}/${a}`], `${w}/${a}`);
  }
});

// Slice 4: each derived row carries the server's wind figure
// (force::wind_pm, pinned in force.rs `the_wind_follows_the_matter`); the
// references and the rows not derived 1000.
test("the_tools_copy_gives_the_servers_wind", () => {
  const D = derivedArms(ALL_ARMS).attacks;
  const WIND = {
    "broadsword/light": 1000, "broadsword/heavy": 1000, "broadsword/light-2h": 1000, "broadsword/heavy-2h": 1000,
    "mace/light": 1000, "mace/heavy-2h": 1000, "morning-star/heavy": 1000, "spear/light": 1000, "spear/heavy": 1000,
    "dagger/light": 1000, "fist/heavy": 1000, "gloves/light": 1000, "round-shield/light": 1000,
    "machete/light": 474, "machete/heavy": 474, "katana/light": 757, "katana/heavy-2h": 757, "scimitar/light": 807,
    "falchion/light": 778, "rapier/light": 733, "zweihander/light": 2285, "zweihander/heavy": 2285,
    "executioners-sword/heavy": 1539, "sledgehammer/light": 2182, "sledgehammer/heavy": 2182, "axe/light": 653,
    "spear/light-1h": 707, "spear/heavy-1h": 707,
  };
  for (const [k, want] of Object.entries(WIND)) assert.equal(D[k].wind_pm, want, k);
});
