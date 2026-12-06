import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

load(["rig.js", "cut.js", "fall.js"]);
const { Fall } = window;

// a body's feet frame by frame: (y, grounded, pushing)
const run = (frames) => {
  const s = Fall.create(), out = [];
  for (const [y, g, push] of frames) {
    const l = Fall.step(s, y, g, push);
    if (l) out.push(l);
  }
  return out;
};

test("a_walk_off_a_ledge_lands_with_its_drop_from_the_ledge", () => {
  const out = run([[3, true], [3, true], [2.9, false], [1.5, false], [0, true], [0, true]]);
  assert.equal(out.length, 1);
  assert.deepEqual({ ...out[0] }, { top: 3, y: 0, drop: 3, pushed: false });
  assert.ok(Fall.worth(out[0], 0.3));
});

test("a_jump_counts_from_its_highest", () => {
  const out = run([[0, true], [0.5, false], [1.2, false], [0.4, false], [-1, true]]);
  assert.equal(out[0].top, 1.2);
  assert.ok(Math.abs(out[0].drop - 2.2) < 1e-9);
});

test("a_stair_walked_down_is_not_worth_sending", () => {
  const out = run([[0.4, true], [0.3, false], [0.2, true]]);
  assert.equal(out.length, 1);
  assert.ok(!Fall.worth(out[0], 0.3));
  assert.ok(!Fall.worth(null, 0.3));
});

test("a_push_that_sends_it_off_its_ground_lands_it_off_its_feet", () => {
  // pushed on the last frame on the ground, then falls
  assert.equal(run([[3, true, true], [2.8, false], [0, true]])[0].pushed, true);
  // pushed long before: not
  assert.equal(run([[3, true, true], [3, true], [2.8, false], [0, true]])[0].pushed, false);
  // the next fall forgets it
  const s = Fall.create();
  for (const [y, g, p] of [[3, true, true], [2, false], [0, true]]) Fall.step(s, y, g, p);
  Fall.step(s, 0.5, false);
  assert.equal(Fall.step(s, -2, true).pushed, false);
});

test("the_line_carries_the_top_in_mm_the_feet_and_the_pose", () => {
  const pose = { pos: [1, 0, -2], yaw: 0, pitch: 0, roll: 0, angles: {} };
  const line = Fall.line(2, { top: 3.0004, y: 0, drop: 3, pushed: false }, true, pose).split(" ");
  assert.deepEqual(line.slice(0, 7), ["fall", "2", "3000", "1", "1000", "0", "-2000"]);
  // the pose is the strike's posed target's: 7 + the joints' angles
  assert.equal(line.length, 4 + window.Cut.poseWords(pose).length);
  assert.equal(Fall.line(1, { top: 1, y: 0, drop: 1, pushed: true }, false, pose).split(" ")[3], "0");
});
