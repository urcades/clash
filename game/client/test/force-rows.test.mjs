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
  ["scimitar", "light", [78, 144, 128, 209]],
  ["scimitar", "heavy", [444, 337, 161, 385]],
  ["falchion", "light", [82, 140, 125, 203]],
  ["falchion", "heavy", [468, 328, 156, 375]],
  ["machete", "light", [65, 84, 74, 121]],
  ["machete", "heavy", [370, 195, 93, 223]],
  ["katana", "light", [83, 140, 124, 202]],
  ["katana", "light-2h", [110, 116, 103, 336]],
  ["katana", "heavy", [470, 326, 155, 372]],
  ["katana", "heavy-2h", [627, 271, 130, 620]],
  ["rapier", "light", [76, 173, 154, 250]],
  ["rapier", "heavy", [432, 405, 193, 462]],
  ["zweihander", "light", [169, 361, 320, 1041]],
  ["zweihander", "heavy", [962, 841, 401, 1923]],
  ["executioners-sword", "light", [144, 227, 201, 655]],
  ["executioners-sword", "heavy", [822, 530, 253, 1211]],
  ["sledgehammer", "light", [299, 475, 328, 1240]],
  ["sledgehammer", "heavy", [1672, 947, 400, 2187]],
  ["axe", "light", [102, 177, 122, 231]],
  ["axe", "heavy", [573, 354, 150, 408]],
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
    "machete/light": 464, "machete/heavy": 464, "katana/light": 776, "katana/heavy-2h": 776, "scimitar/light": 803,
    "falchion/light": 780, "rapier/light": 963, "zweihander/light": 2404, "zweihander/heavy": 2404,
    "executioners-sword/heavy": 1513, "sledgehammer/light": 2187, "sledgehammer/heavy": 2187, "axe/light": 680,
    "spear/light-1h": 707, "spear/heavy-1h": 707,
  };
  for (const [k, want] of Object.entries(WIND)) assert.equal(D[k].wind_pm, want, k);
});
