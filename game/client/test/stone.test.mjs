// Items as matter, slice 2b: the `stone` line a weapon meeting stone sends
// (Live.stoneLine), as the server parses it (game/src/wire.rs).
import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

load(["movement.js", "mat.js", "rig.js", "ik.js", "motion.js", "attack.js", "cut.js", "voxels.js", "weapons.js", "live.js"]);
const { Live } = window;

test("a_swing_into_a_wall_says_where_how_and_how_fast", () => {
  // a heavy cut along the blade's side into the +x wall, its tip at 12 m/s
  assert.equal(Live.stoneLine(1, "right", "heavy", "tip", [12, 0, 0], [0, 1, 0], "wall", [1, 0, 0]), "stone 1 1 heavy 1000 0 12000 1");
  // the clone's left hand's live weapon driven in along itself into the floor
  assert.equal(Live.stoneLine(2, "left", null, "tip", [0, -3, 0], [0, -1, 0], "floor", [0, -1, 0]), "stone 2 0 - 1000 1000 3000 0");
  // the walls, as paint numbers them
  const s = (n) => Live.stoneLine(1, "right", "light", "base", [1, 0, 0], [1, 0, 0], "wall", n).split(" ").pop();
  assert.deepEqual([[-1, 0, 0], [0, 0, 1], [0, 0, -1]].map(s), ["2", "3", "4"]);
  // still: no speed, no line along it
  assert.equal(Live.stoneLine(1, "right", "light", "base", [0, 0, 0], [1, 0, 0], "floor", [0, -1, 0]), "stone 1 1 light 0 0 0 0");
});

test("(the arena, slice 4) an underside is surface 5, and the block met is named last", () => {
  assert.equal(Live.stoneLine(1, "right", "heavy", "tip", [0, 9, 0], [1, 0, 0], "wall", [0, 1, 0], 61234), "stone 1 1 heavy 1000 0 9000 5 61234");
  assert.equal(Live.stoneLine(1, "right", "heavy", "tip", [9, 0, 0], [0, 1, 0], "wall", [1, 0, 0], null), "stone 1 1 heavy 1000 0 9000 1", "no block, no tail");
  assert.equal(Live.surfaceOf([0, -1, 0]), 0);
  assert.equal(Live.surfaceOf([0, 1, 0]), 5);
  assert.equal(Live.surfaceOf([-1, 0, 0]), 2);
});
