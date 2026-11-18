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
  ["dagger", "light", [30, 163, 133, 222]],
  ["dagger", "heavy", [33, 341, 163, 386]],
  ["spear", "light", [80, 220, 180, 300]],
  ["spear", "light-1h", [57, 311, 255, 424]],
  ["spear", "heavy", [90, 460, 220, 520]],
  ["spear", "heavy-1h", [64, 651, 311, 735]],
  ["mace", "light", [99, 260, 231, 376]],
  ["mace", "light-2h", [132, 217, 192, 626]],
  ["mace", "heavy", [565, 608, 289, 694]],
  ["mace", "heavy-2h", [753, 506, 242, 1157]],
  ["morning-star", "light", [103, 323, 287, 466]],
  ["morning-star", "light-2h", [137, 269, 238, 776]],
  ["morning-star", "heavy", [584, 753, 358, 860]],
  ["morning-star", "heavy-2h", [779, 627, 299, 1433]],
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
  ["sledgehammer", "light", [211, 475, 421, 1370]],
  ["sledgehammer", "heavy", [1203, 1108, 528, 2532]],
  ["axe", "light", [73, 177, 157, 256]],
  ["axe", "heavy", [412, 413, 197, 472]],
];

test("the_tools_rows_are_the_servers", () => {
  const D = derivedArms(ALL_ARMS).attacks;
  for (const [w, a, [b, wu, ac, re]] of TABLE) {
    const d = D[`${w}/${a}`];
    assert.deepEqual([d.base_momentum, d.windup_ms, d.active_ms, d.recover_ms], [b, wu, ac, re], `${w}/${a}`);
  }
});

test("fists_gloves_and_shields_keep_their_rows", () => {
  for (const w of ["fist", "gloves", "round-shield", "kite-shield", "buckler"]) for (const a of ["light", "heavy"]) {
    assert.deepEqual(effective(ARMS, w, a), ARMS.attacks[`${w}/${a}`], `${w}/${a}`);
  }
});
