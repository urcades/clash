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
  const h = Math.SQRT1_2;
  const m = Pieces.transform({ at: [1, 2, 3, 0, 0, 0.7071, 0.7071] }, new Float32Array(16));
  const p = Mat.transformPoint(m, [1, 0, 0]);
  assert.ok(Math.abs(p[0] - 1) < 1e-4 && Math.abs(p[1] - 3) < 1e-4 && Math.abs(p[2] - 3) < 1e-4, String(p));
  assert.ok(h > 0);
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
