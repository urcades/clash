import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { load } from "./load.mjs";

load(["movement.js", "mat.js", "rig.js", "ik.js", "motion.js", "attack.js", "cut.js", "pieces.js"]);
const { Pieces, Rig, Mat } = window;

// A decoded `pieces` entry (Net's raw integers).
const entry = (id, over = {}) => ({
  kind: 1, origin: 2, bornMs: 1000, item: null, rested: 0,
  at: [1000, 2000, 3000, 0, 0, 0, 10000], vel: [0, 0, 0, 0, 0, 0], frozen: [], ...over,
});

test("sync_adds_updates_and_removes", () => {
  const state = Pieces.create();
  Pieces.sync(state, new Map([[1000, entry(1000)], [1001, entry(1001, { kind: 2 })]]), 50);
  assert.deepEqual(Pieces.list(state).map((p) => p.id).sort(), [1000, 1001]);
  const a = Pieces.list(state).find((p) => p.id === 1000);
  assert.deepEqual(a.at.slice(0, 3), [1, 2, 3]); // metres
  assert.equal(a.live, true);
  Pieces.sync(state, new Map([[1000, entry(1000, { at: [4000, 0, 0, 0, 0, 0, 10000], rested: 1 })]]), 60);
  assert.deepEqual(Pieces.list(state).map((p) => p.id), [1000]);
  const b = Pieces.list(state)[0];
  assert.equal(b.at[0], 4);
  assert.equal(b.rested, true);
  Pieces.sync(state, new Map(), 70);
  assert.equal(Pieces.list(state).length, 0);
});

test("sync_reports_removed_ids", () => {
  const state = Pieces.create();
  Pieces.sync(state, new Map([[1000, entry(1000)]]), 0);
  assert.deepEqual(Pieces.sync(state, new Map(), 1), [1000]);
});

test("transform_is_translation_times_rotation", () => {
  const m = Pieces.transform({ at: [1, 2, 3, 0, 0, 0.7071, 0.7071] }, new Float32Array(16));
  const p = Mat.transformPoint(m, [1, 0, 0]);
  assert.ok(Math.abs(p[0] - 1) < 1e-4 && Math.abs(p[1] - 3) < 1e-4 && Math.abs(p[2] - 3) < 1e-4, String(p));
});

test("a_fresh_piece_is_drawn_where_it_was_on_the_body", () => {
  const poses = JSON.parse(fs.readFileSync(new URL("../../tests/fixtures/poses.json", import.meta.url)));
  const rig = Rig.build(poses.anatomy, poses.voxel_mm);
  const frozen = [1500, 0, 2500, 700, 30, ...Array(35).fill(0)];
  frozen[5 + 9] = 2000; // upper-left-arm first dof: 20 degrees
  const piece = { at: [0, 0, 0, 0, 0, 0, 1], frozen };
  const bones = Pieces.bones(rig, piece);
  const a = Rig.zero(rig);
  a.lift = 0.03;
  a["upper-left-arm"][0] = 20;
  const want = Rig.matrices(rig, { pos: [1.5, 0, 2.5], yaw: 0.7 }, Rig.clamp(rig, a));
  for (let i = 0; i < want.length; i++) assert.ok(Math.abs(bones[i] - want[i]) < 1e-5, `element ${i}`);
});

test("a_frozen_pose_of_42_ints_carries_root_tilt", () => {
  const poses = JSON.parse(fs.readFileSync(new URL("../../tests/fixtures/poses.json", import.meta.url)));
  const rig = Rig.build(poses.anatomy, poses.voxel_mm);
  // pos mm, yaw mrad, lift mm, pitch mrad, roll mrad, then the angles
  const frozen = [1500, 0, 2500, 700, 30, 400, -250, ...Array(35).fill(0)];
  frozen[7 + 9] = 2000; // upper-left-arm first dof: 20 degrees
  const { root, angles } = Pieces.pose(rig, frozen);
  assert.deepEqual(root, { pos: [1.5, 0, 2.5], yaw: 0.7, pitch: 0.4, roll: -0.25 });
  assert.equal(angles["upper-left-arm"][0], 20);
  const bones = Pieces.bones(rig, { at: [0, 0, 0, 0, 0, 0, 1], frozen });
  const a = Rig.zero(rig);
  a.lift = 0.03;
  a["upper-left-arm"][0] = 20;
  const want = Rig.matrices(rig, { pos: [1.5, 0, 2.5], yaw: 0.7, pitch: 0.4, roll: -0.25 }, Rig.clamp(rig, a));
  for (let i = 0; i < want.length; i++) assert.ok(Math.abs(bones[i] - want[i]) < 1e-5, `element ${i}`);
  // the fixture's tilted poses, as a fresh piece, are the server's matrices
  for (const { pose, matrices } of poses.cases) {
    const got = Pieces.bones(rig, { at: [0, 0, 0, 0, 0, 0, 1], frozen: pose });
    matrices.forEach((m, b) => m.forEach((w, e) => {
      const t = e >= 12 && e < 15;
      assert.ok(Math.abs((t ? got[16 * b + e] * 1000 : got[16 * b + e]) - w) <= (t ? 0.02 : 1e-4), `${pose.slice(0, 7)}: bone ${b} [${e}]`);
    }));
  }
});

test("a_frozen_pose_of_40_ints_is_untilted", () => {
  const poses = JSON.parse(fs.readFileSync(new URL("../../tests/fixtures/poses.json", import.meta.url)));
  const rig = Rig.build(poses.anatomy, poses.voxel_mm);
  const frozen = [1500, 0, 2500, 700, 30, 400, ...Array(34).fill(0)];
  const { root, angles } = Pieces.pose(rig, frozen);
  assert.deepEqual(root, { pos: [1.5, 0, 2.5], yaw: 0.7, pitch: 0, roll: 0 });
  assert.equal(angles.torso[0], 4, "the sixth int is the first angle");
});

test("the_transform_moves_every_bone", () => {
  const poses = JSON.parse(fs.readFileSync(new URL("../../tests/fixtures/poses.json", import.meta.url)));
  const rig = Rig.build(poses.anatomy, poses.voxel_mm);
  const frozen = Array(40).fill(0);
  const still = Pieces.bones(rig, { at: [0, 0, 0, 0, 0, 0, 1], frozen });
  const moved = Pieces.bones(rig, { at: [1, 2, 3, 0, 0, 0, 1], frozen });
  for (let b = 0; b < rig.bones.length; b++) {
    for (let k = 0; k < 3; k++) assert.ok(Math.abs(moved[16 * b + 12 + k] - still[16 * b + 12 + k] - [1, 2, 3][k]) < 1e-5);
  }
});

// --- which voxel sets to free ---

test("sweep_frees_unlisted_old_piece_sets", () => {
  const state = Pieces.create();
  Pieces.sync(state, new Map([[1000, entry(1000)]]), 0);
  const sets = new Map([[1, { madeAt: 0 }], [2, { madeAt: 0 }], [1000, { madeAt: 0 }], [1001, { madeAt: 0 }]]);
  assert.deepEqual(Pieces.unlisted(state, sets, 10000), [1001]); // never 1 or 2, never a listed piece
});

test("sweep_spares_a_young_set_not_yet_listed", () => {
  const state = Pieces.create();
  const sets = new Map([[1001, { madeAt: 9000 }]]);
  assert.deepEqual(Pieces.unlisted(state, sets, 10000), []); // voxels may beat their `pieces` line
  assert.deepEqual(Pieces.unlisted(state, sets, 11000), [1001]); // swept after the grace period
});

test("sweep_frees_dropped_pieces_at_once", () => {
  const state = Pieces.create();
  Pieces.sync(state, new Map([[1000, entry(1000)]]), 0);
  const gone = Pieces.sync(state, new Map(), 1);
  assert.deepEqual(gone, [1000]);
  const sets = new Map([[1000, { madeAt: 0 }]]);
  assert.deepEqual(Pieces.unlisted(state, sets, 2), [], "a young set is left to the grace period");
  assert.deepEqual(Pieces.unlisted(state, sets, 5000), [1000]);
});
