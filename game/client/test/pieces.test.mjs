import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { load } from "./load.mjs";

load(["movement.js", "mat.js", "rig.js", "ik.js", "motion.js", "attack.js", "cut.js", "pieces.js"]);
const { Pieces, Rig, Mat, Cut } = window;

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

// --- falling, resting, waking ---

const VOX = 0.025, G = 27.5; // G: Move's default sv_gravity, m/s²
// The voxel centres (flat, metres) of an nx × ny × nz block centred on
// `at`, axis-aligned: a piece's points under its frozen pose.
function block(nx, ny, nz, at = [0, 0, 0]) {
  const out = [];
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) for (let k = 0; k < nz; k++) {
    out.push(at[0] + (i - (nx - 1) / 2) * VOX, at[1] + (j - (ny - 1) / 2) * VOX, at[2] + (k - (nz - 1) / 2) * VOX);
  }
  return Float32Array.from(out);
}
// Every voxel cube corner of `points`, where `piece`'s transform puts it.
function corners(piece, points) {
  const m = Pieces.transform(piece), out = [];
  for (let i = 0; i < points.length; i += 3) {
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
      out.push(Mat.transformPoint(m, [points[i] + sx * VOX / 2, points[i + 1] + sy * VOX / 2, points[i + 2] + sz * VOX / 2]));
    }
  }
  return out;
}
const lowest = (piece, points) => Math.min(...corners(piece, points).map((p) => p[1]));
// A world that steps in fixed frames, so nothing depends on frame timing.
function stepper(state) {
  const env = { gravity: G, now: 0 };
  return (seconds, each) => {
    for (let t = 0; t < seconds - 1e-9; t += 1 / 60) {
      env.now += 1000 / 60;
      Pieces.step(state, 1 / 60, env);
      if (each && each(t) === false) return;
    }
  };
}
// A state holding piece 1000 (a forearm-sized block), as loaded on
// connect (`over` changes its entry), and its points.
function loaded(over = {}, points = block(4, 16, 4)) {
  const state = Pieces.create();
  Pieces.sync(state, new Map([[1000, entry(1000, { at: [0, 1300, 0, 0, 0, 0, 10000], ...over })]]), 0);
  const piece = state.pieces.get(1000);
  Pieces.setShape(piece, points, VOX / 2);
  return { state, piece, points, run: stepper(state) };
}
// A state holding piece 1000 freed by a strike now (after the connect's
// frame), held until released.
function struck(over = {}, points = block(4, 16, 4)) {
  const state = Pieces.create();
  Pieces.sync(state, new Map(), 0);
  Pieces.sync(state, new Map([[1000, entry(1000, { at: [0, 1300, 0, 0, 0, 0, 10000], ...over })]]), 0);
  const piece = state.pieces.get(1000);
  Pieces.setShape(piece, points, VOX / 2);
  return { state, piece, points, run: stepper(state) };
}
const energy = (piece) => {
  const { v, w, c } = piece.sim;
  return 0.5 * (v[0] ** 2 + v[1] ** 2 + v[2] ** 2) + 0.5 * piece.shape.inertia * (w[0] ** 2 + w[1] ** 2 + w[2] ** 2) + G * c[1];
};

test("a_dropped_piece_comes_to_rest_on_the_floor", () => {
  const { piece, points, run } = loaded();
  let at = null;
  run(3, (t) => { if (piece.rested) { at = t; return false; } });
  assert.ok(at !== null, "rested within 3 s");
  const low = lowest(piece, points);
  assert.ok(Math.abs(low) <= 0.005, `lowest point ${low}`);
});

test("a_flung_piece_stays_inside_the_walls", () => {
  const { state, piece, points, run } = struck({ vel: [30000, 8000, -22000, 9000, -15000, 20000] });
  Pieces.release(state, 1000);
  let worst = 0;
  run(6, () => {
    for (const p of corners(piece, points)) worst = Math.max(worst, Math.abs(p[0]) - 11.6, Math.abs(p[2]) - 11.6, -p[1]);
  });
  assert.ok(worst <= 0.02, `out by ${worst} m`);
  assert.ok(piece.rested, "it settles");
});

test("spin_and_speed_decay", () => {
  const { state, piece, run } = struck({ vel: [3000, 2000, 1000, 10000, 5000, -7000] });
  Pieces.release(state, 1000);
  run(0.05);
  const spin0 = Math.hypot(...piece.sim.w);
  run(1);
  const spin1 = Math.hypot(...piece.sim.w);
  assert.ok(spin1 < spin0 / 2, `spin ${spin0} then ${spin1}`);
  run(3);
  assert.ok(piece.rested);
  assert.equal(Math.hypot(...piece.sim.v), 0);
  assert.equal(Math.hypot(...piece.sim.w), 0);
});

test("energy_never_grows", () => {
  const { state, piece, run } = struck({ at: [0, 1000, 0, 0.2, 0.1, 0, 0.97 * 10000], vel: [4000, 1000, 2000, 6000, -3000, 8000] });
  Pieces.release(state, 1000);
  run(1 / 60);
  const e0 = energy(piece);
  let worst = -Infinity;
  run(5, () => { worst = Math.max(worst, energy(piece) - e0); });
  assert.ok(worst <= 0.01 * e0, `energy grew by ${worst} (of ${e0})`);
});

test("a_walk_nudges_a_resting_piece", () => {
  // resting on the floor, as stored: the block's half height above it
  const { state, piece, run } = loaded({ at: [1000, 200, 0, 0, 0, 0, 10000], rested: 1 });
  run(0.5);
  assert.deepEqual(piece.at.slice(0, 3), [1, 0.2, 0], "a stored rest stays put");
  Pieces.nudge(state, [1, 0, -1], [0, 0, 4]); // too far
  Pieces.nudge(state, [1, 0, -0.2], [0, 0, 0]); // standing still
  assert.ok(piece.sim.asleep);
  Pieces.nudge(state, [1, 0, -0.2], [0, 0, 4]);
  assert.ok(!piece.sim.asleep, "woken");
  assert.ok(Math.abs(piece.sim.v[2] - 2) < 1e-9, `pushed at ${piece.sim.v}`);
  run(3);
  assert.ok(piece.at[2] > 0.1, `moved to ${piece.at.slice(0, 3)}`);
  assert.ok(piece.sim.asleep);
  // above the knee: left alone
  const high = loaded({ at: [0, 1300, 0, 0, 0, 0, 10000], rested: 1 });
  high.run(0.1);
  Pieces.nudge(high.state, [0, 0, 0], [0, 0, 4]);
  assert.ok(high.piece.sim.asleep);
});

test("a_piece_is_released_when_its_cut_is_flushed", () => {
  const { state, piece, run } = struck({ vel: [0, 0, -2000, 0, 0, 0] });
  const q = Cut.pending();
  Cut.hold(q, [{ part: 7, x: 0, y: 0, z: 0, tissue: 1, state: 0, body: 1000 }]);
  Cut.free(q, [1000]);
  run(0.3);
  assert.deepEqual(piece.at, [0, 1.3, 0, 0, 0, 0, 1], "held where it was cut");
  assert.equal(Cut.flush(q).length, 1);
  for (const id of Cut.freed(q)) Pieces.release(state, id);
  assert.deepEqual(Cut.freed(q), [], "taken once");
  run(0.1);
  assert.ok(piece.at[2] < -0.1 && piece.at[1] < 1.3, `moving: ${piece.at.slice(0, 3)}`);
  // released before its record came (a late `pieces` line): it starts on arrival
  const late = Pieces.create();
  Pieces.sync(late, new Map(), 0);
  Pieces.release(late, 1001);
  Pieces.sync(late, new Map([[1001, entry(1001, { at: [0, 1300, 0, 0, 0, 0, 10000], vel: [0, 0, -2000, 0, 0, 0] })]]), 0);
  Pieces.setShape(late.pieces.get(1001), block(2, 2, 2), VOX / 2);
  stepper(late)(0.1);
  assert.ok(late.pieces.get(1001).at[2] < -0.1);
});

test("a_piece_reports_rest_once_per_settling", () => {
  const { state, piece, run } = loaded({ at: [2000, 1300, 0, 0, 0, 0, 10000] });
  run(3);
  assert.ok(piece.rested);
  run(2);
  const first = Pieces.reports(state);
  assert.equal(first.length, 1, String(first));
  const words = first[0].split(" ");
  assert.equal(words[0], "rest");
  assert.equal(words[1], "1000");
  assert.equal(words.length, 9);
  assert.ok(words.slice(2).every((w) => /^-?\d+$/.test(w)));
  assert.deepEqual(Pieces.reports(state), [], "taken once");
  Pieces.nudge(state, [piece.at[0], 0, piece.at[2] - 0.1], [0, 0, 3]);
  run(4);
  assert.equal(Pieces.reports(state).length, 1, "again after it settles once more");
});

test("the_reported_transform_reproduces_the_drawn_one", () => {
  const { state, piece, run } = struck({ vel: [3000, 4000, 1000, 9000, -6000, 4000] });
  Pieces.release(state, 1000);
  for (const t of [0.2, 0.4, 3]) {
    run(t);
    const drawn = Pieces.transform(piece);
    const ints = Pieces.restLine(piece).split(" ").slice(2).map(Number);
    assert.ok(ints[6] >= 0, "w is not negative");
    const back = Pieces.create();
    Pieces.sync(back, new Map([[1000, entry(1000, { at: ints, rested: 1 })]]), 0);
    const again = Pieces.transform(back.pieces.get(1000));
    for (let i = 0; i < 16; i++) assert.ok(Math.abs(drawn[i] - again[i]) < 1e-3, `t ${t} element ${i}: ${drawn[i]} vs ${again[i]}`);
  }
});

test("reset_drops_pieces_in_flight", () => {
  const { state, piece, run } = struck({ vel: [0, 3000, 0, 0, 0, 0] });
  Pieces.release(state, 1000);
  Pieces.release(state, 1001); // a piece whose record has not come yet
  run(0.1);
  assert.ok(!piece.sim.asleep);
  assert.deepEqual(Pieces.reset(state), [1000]);
  assert.equal(Pieces.list(state).length, 0);
  run(3);
  assert.deepEqual(Pieces.reports(state), []);
  // a record for the pending id that comes after the reset is not released
  Pieces.sync(state, new Map([[1001, entry(1001, { at: [0, 1300, 0, 0, 0, 0, 10000] })]]), 3100); // the clock after 3.1 s
  Pieces.setShape(state.pieces.get(1001), block(2, 2, 2), VOX / 2);
  run(0.3);
  assert.deepEqual(state.pieces.get(1001).at.slice(0, 3), [0, 1.3, 0]);
  // the server's empty frame drops a piece in flight too
  const other = struck({ vel: [0, 3000, 0, 0, 0, 0] });
  Pieces.release(other.state, 1000);
  other.run(0.1);
  assert.deepEqual(Pieces.sync(other.state, new Map(), 0), [1000]);
  other.run(3);
  assert.deepEqual(Pieces.reports(other.state), []);
});

test("a_server_echo_does_not_move_a_live_piece", () => {
  const { state, piece, run } = loaded();
  run(0.2);
  const at = piece.at.slice();
  Pieces.sync(state, new Map([[1000, entry(1000, { at: [5000, 0, 0, 0, 0, 0, 10000], rested: 1 })]]), 0);
  assert.deepEqual(state.pieces.get(1000).at, at);
  assert.ok(!state.pieces.get(1000).sim.asleep, "still falling");
});

test("a_new_shape_keeps_the_drawn_place", () => {
  const { piece, run } = loaded();
  run(0.15);
  const before = Pieces.transform(piece).slice();
  Pieces.setShape(piece, block(4, 8, 4, [0, -0.1, 0]), VOX / 2); // the top half cut away
  const after = Pieces.transform(piece);
  for (let i = 0; i < 16; i++) assert.ok(Math.abs(before[i] - after[i]) < 1e-6);
});

test("a_small_piece_rests_at_any_frame_rate", () => {
  // a hand-sized piece (the browser check found one buzzing at 120 fps)
  for (const fps of [30, 60, 120, 144]) {
    const { state, piece } = struck({ vel: [350, -260, 0, -30, 0, -4000] }, block(4, 4, 3));
    Pieces.release(state, 1000);
    const env = { gravity: G, now: 0 };
    for (let f = 0; f < 3 * fps && !piece.rested; f++) { env.now += 1000 / fps; Pieces.step(state, 1 / fps, env); }
    assert.ok(piece.rested, `${fps} fps: rested within 3 s`);
    assert.equal(Pieces.reports(state).length, 1);
  }
});

test("a_late_rest_for_a_piece_that_changed_is_dropped", () => {
  const { state, piece, run } = loaded({ at: [2000, 1300, 0, 0, 0, 0, 10000] });
  run(3);
  assert.ok(piece.rested);
  // its voxels changed (it was cut where it lay) before the rest was sent
  Pieces.setShape(piece, block(4, 8, 4), VOX / 2);
  assert.deepEqual(Pieces.reports(state), []);
  run(3);
  assert.equal(Pieces.reports(state).length, 1, "it rests again, and says so");
  // a piece removed before its rest went: nothing
  run(0); Pieces.nudge(state, [piece.at[0], 0, piece.at[2] - 0.1], [0, 0, 3]);
  run(4);
  Pieces.sync(state, new Map(), 0);
  assert.deepEqual(Pieces.reports(state), []);
});

test("early_releases_do_not_pile_up", () => {
  const state = Pieces.create();
  Pieces.sync(state, new Map(), 0);
  for (let id = 5000; id < 5010; id++) Pieces.release(state, id); // never come
  for (let i = 0; i < 6; i++) Pieces.sync(state, new Map(), i);
  assert.equal(state.early.size, 0);
  // one that comes in time still goes at once
  Pieces.release(state, 1003);
  Pieces.sync(state, new Map(), 10);
  Pieces.sync(state, new Map([[1003, entry(1003)]]), 11);
  assert.equal(state.pieces.get(1003).go, true);
  assert.equal(state.early.size, 0);
  Pieces.release(state, 1004);
  Pieces.reset(state);
  assert.equal(state.early.size, 0);
});

test("an_item_placed_here_keeps_its_place_over_a_later_pieces_frame", () => {
  // loaded unreported (the server's zero transform), dropped above the
  // clone's place by this browser before its shape is known; the next
  // `pieces` frame still says zero, and must not put it back at the origin
  const state = Pieces.create();
  const zero = { kind: 2, origin: 2, bornMs: 1000, item: "broadsword", rested: 0, at: [0, 0, 0, 0, 0, 0, 10000], vel: [0, 0, 0, 0, 0, 0], frozen: [] };
  Pieces.sync(state, new Map([[1001, zero]]), 0);
  const rec = state.pieces.get(1001);
  Pieces.placeItems(state, null, [2, 0, 3]);
  const placed = rec.at.slice();
  assert.ok(Math.abs(placed[0] - 2) < 1e-9 && placed[1] > 0.5, "dropped from above the clone");
  Pieces.sync(state, new Map([[1001, { ...zero }]]), 100);
  assert.deepEqual(rec.at, placed);
  // a piece (not an item) still follows the server until it moves
  Pieces.sync(state, new Map([[1001, zero], [1002, { ...zero, kind: 1, at: [500, 0, 0, 0, 0, 0, 10000] }]]), 200);
  Pieces.sync(state, new Map([[1001, zero], [1002, { ...zero, kind: 1, at: [700, 0, 0, 0, 0, 0, 10000] }]]), 300);
  assert.equal(state.pieces.get(1002).at[0], 0.7);
});

test("a_round_piece_rests_on_the_floor_not_in_it", () => {
  // a ball of voxels, and the clone's real head (20 mm voxels), dropped
  // turning several ways: at rest the lowest corner is within 5 mm of the floor
  load(["voxels.js", "net.js"]);
  const ball = [];
  for (let i = -4; i <= 4; i++) for (let j = -4; j <= 4; j++) for (let k = -4; k <= 4; k++) if (i * i + j * j + k * k <= 16.5) ball.push(i * VOX, j * VOX, k * VOX);
  const bytes = fs.readFileSync(new URL("./fixtures/clone.bin", import.meta.url));
  const msg = window.Net.decode(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  const head = [];
  for (const v of msg.voxels) if (v.part === 0) head.push(v.x * 0.02, v.y * 0.02, v.z * 0.02);
  assert.ok(head.length > 300, `${head.length} head voxels`);
  for (const [name, pts, half] of [["ball", Float32Array.from(ball), VOX / 2], ["head", Float32Array.from(head), 0.01]]) {
    for (const vel of [[0, 0, 0, 0, 0, 0], [1500, 0, 0, 4000, 0, 2500], [0, 0, -1200, -3000, 6000, 0], [800, 0, 800, 0, 0, -7000]]) {
      const state = Pieces.create();
      Pieces.sync(state, new Map(), 0);
      Pieces.sync(state, new Map([[1000, entry(1000, { at: [0, 600, 0, 0, 0, 0, 10000], vel })]]), 0);
      const piece = state.pieces.get(1000);
      Pieces.setShape(piece, pts, half);
      Pieces.release(state, 1000);
      const run = stepper(state);
      run(5, () => !piece.rested);
      assert.ok(piece.rested, `${name} ${vel}: rested`);
      const m = Pieces.transform(piece);
      let low = Infinity;
      for (let i = 0; i < pts.length; i += 3) for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
        low = Math.min(low, Mat.transformPoint(m, [pts[i] + sx * half, pts[i + 1] + sy * half, pts[i + 2] + sz * half])[1]);
      }
      assert.ok(Math.abs(low) <= 0.005, `${name} ${vel}: lowest corner ${(low * 1000).toFixed(1)} mm`);
    }
  }
});

test("a_moving_piece_says_which_planes_it_touched_and_where", () => {
  // sliding along the floor toward the +x wall
  const { state, piece, run } = struck({ at: [11000, 60, 0, 0, 0, 0, 10000], vel: [6000, 0, 0, 0, 0, 0] });
  Pieces.release(state, 1000);
  let floor = null, wall = null;
  run(1.5, () => {
    if (piece.sim.touch & 1) floor = piece.sim.touchAt[0];
    if (piece.sim.touch & 2) wall = piece.sim.touchAt[1];
  });
  assert.ok(floor && Math.abs(floor[1]) < 1e-6, `on the floor: ${floor}`);
  assert.ok(wall && Math.abs(wall[0] - 11.6) < 1e-6, `at wall 1: ${wall}`);
  // asleep: touching nothing new
  run(3);
  assert.ok(piece.rested);
  assert.equal(piece.sim.touch, 0);
});

test("a_piece_says_once_when_it_first_comes_down_on_the_floor", () => {
  // freed in the air: falls, lands, bounces and slides; told once
  const { state, piece } = struck({ at: [0, 600, 0, 0, 0, 0, 10000], vel: [1500, 0, 0, 0, 0, 0] });
  Pieces.release(state, 1000);
  const env = { gravity: G, now: 0 }, told = [];
  for (let i = 0; i < 240; i++) {
    env.now += 1000 / 60;
    for (const l of Pieces.step(state, 1 / 60, env)) told.push({ ...l, frame: i });
  }
  assert.equal(told.length, 1, JSON.stringify(told));
  assert.equal(told[0].id, 1000);
  assert.ok(Math.abs(told[0].at[1]) < 1e-6 && told[0].frame > 5, `on the floor, after falling: ${JSON.stringify(told[0])}`);
  assert.ok(piece.rested);
  // one found at rest on connect never says it
  const { state: was, run } = loaded({ rested: 1 });
  const env2 = { gravity: G, now: 0 };
  assert.deepEqual(Pieces.step(was, 1 / 60, env2), []);
  run(1);
});

test("an item dropped by the player's hand starts at the hand", () => {
  const state = Pieces.create();
  Pieces.sync(state, new Map(), 0);
  Pieces.sync(state, new Map([[1001, entry(1001, { kind: 2, origin: 1, item: "broadsword", at: [0, 0, 0, 0, 0, 0, 10000] })]]), 10);
  const rec = state.pieces.get(1001);
  rec.fromHand = true;
  const hand = Mat.identity ? Mat.identity() : new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  hand[12] = 1; hand[13] = 1.2; hand[14] = 3;
  Pieces.placeItems(state, null, null, [5, 0, 5], hand);
  assert.deepEqual(rec.at.slice(0, 3).map((v) => +v.toFixed(6)), [1, 1.2, 3]);
  assert.equal(rec.go, true, "it falls at once");
  assert.equal(rec.placed, true);
});

test("an item put down by a swap starts at the feet", () => {
  const state = Pieces.create();
  Pieces.sync(state, new Map(), 0);
  Pieces.sync(state, new Map([[1001, entry(1001, { kind: 2, origin: 1, item: "broadsword", at: [0, 0, 0, 0, 0, 0, 10000] })]]), 10);
  const rec = state.pieces.get(1001);
  rec.fromHand = false;
  const hand = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 1, 1.2, 3, 1]);
  Pieces.placeItems(state, null, null, [5, 0, 5], hand);
  assert.deepEqual(rec.at.slice(0, 3), [5, 0.5, 5]);
  assert.equal(rec.go, true);
});

test("an_item_put_down_outside_a_cut_does_not_wait", () => {
  const hand = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 1, 1.2, 3, 1]);
  const sword = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 7, 1.1, 2, 1]);
  const fresh = (origin) => {
    const state = Pieces.create();
    Pieces.sync(state, new Map(), 0);
    Pieces.sync(state, new Map([[1001, entry(1001, { kind: 2, origin, item: "broadsword", at: [0, 0, 0, 0, 0, 0, 10000] })]]), 10);
    return { state, rec: state.pieces.get(1001) };
  };
  // the clone's, no cut strikes the clone: from its hand at once
  const a = fresh(2);
  Pieces.placeItems(a.state, sword, [2, 0, 3], [5, 0, 5], hand, () => false);
  assert.deepEqual(a.rec.at.slice(0, 3).map((v) => +v.toFixed(6)), [7, 1.1, 2]);
  assert.equal(a.rec.go, true, "it falls at once");
  // (no hand to follow: from above its place, at once)
  const a2 = fresh(2);
  Pieces.placeItems(a2.state, null, [2, 0, 3], [5, 0, 5], hand, () => false);
  assert.deepEqual(a2.rec.at.slice(0, 3), [2, 1, 3]);
  assert.equal(a2.rec.go, true);
  // the clone's while a cut strikes it: at its hand, waiting (as before)
  const b = fresh(2);
  Pieces.placeItems(b.state, sword, [2, 0, 3], [5, 0, 5], hand, (o) => o === 2);
  assert.deepEqual(b.rec.at.slice(0, 3).map((v) => +v.toFixed(6)), [7, 1.1, 2]);
  assert.ok(!b.rec.go, "it waits for the reveal");
  // the player's while a cut strikes the player: at the player's hand, waiting
  const c = fresh(1);
  c.rec.fromHand = true;
  Pieces.placeItems(c.state, sword, [2, 0, 3], [5, 0, 5], hand, (o) => o === 1);
  assert.deepEqual(c.rec.at.slice(0, 3).map((v) => +v.toFixed(6)), [1, 1.2, 3]);
  assert.ok(!c.rec.go, "it waits for the reveal");
  // ...and once no cut strikes it, it is already placed: the reveal (Pieces.release) lets it go
  Pieces.placeItems(c.state, sword, [2, 0, 3], [5, 0, 5], hand, () => false);
  assert.ok(!c.rec.go);
  // until then it stays with the player's hand (never the clone's sword), and follows it
  assert.deepEqual(c.rec.at.slice(0, 3).map((v) => +v.toFixed(6)), [1, 1.2, 3]);
  const moved = hand.slice();
  moved[12] = 1.5;
  Pieces.placeItems(c.state, sword, [2, 0, 3], [5, 0, 5], moved, () => false);
  assert.deepEqual(c.rec.at.slice(0, 3).map((v) => +v.toFixed(6)), [1.5, 1.2, 3]);
  // once let go it stays where it is (it falls from there)
  Pieces.release(c.state, 1001);
  Pieces.placeItems(c.state, sword, [2, 0, 3], [5, 0, 5], hand, () => false);
  assert.deepEqual(c.rec.at.slice(0, 3).map((v) => +v.toFixed(6)), [1.5, 1.2, 3]);
  // the mirror: the clone's held by a cut on the clone stays with the
  // clone's sword after that cut, never the player's hand
  const m = fresh(2);
  Pieces.placeItems(m.state, sword, [2, 0, 3], [5, 0, 5], hand, (o) => o === 2);
  Pieces.placeItems(m.state, sword, [2, 0, 3], [5, 0, 5], hand, () => false);
  assert.deepEqual(m.rec.at.slice(0, 3).map((v) => +v.toFixed(6)), [7, 1.1, 2]);
  assert.ok(!m.rec.go);
  // the player's with no cut: at once, as before (and with the predicate omitted)
  for (const waits of [() => false, undefined]) {
    const d = fresh(1);
    d.rec.fromHand = true;
    Pieces.placeItems(d.state, sword, [2, 0, 3], [5, 0, 5], hand, waits);
    assert.deepEqual(d.rec.at.slice(0, 3).map((v) => +v.toFixed(6)), [1, 1.2, 3]);
    assert.equal(d.rec.go, true);
  }
  // and the clone's with the predicate omitted waits, as before
  const e = fresh(2);
  Pieces.placeItems(e.state, sword, [2, 0, 3], [5, 0, 5], hand);
  assert.ok(!e.rec.go);
});

test("each_dropped_item_starts_where_its_own_hand_held_it", () => {
  // (3D-1 Task 7) the start places may be asked per item: a body that held
  // two lets each fall from its own hand
  const state = Pieces.create();
  Pieces.sync(state, new Map(), 0);
  Pieces.sync(state, new Map([
    [1001, entry(1001, { kind: 2, origin: 2, item: "broadsword", at: [0, 0, 0, 0, 0, 0, 10000] })],
    [1002, entry(1002, { kind: 2, origin: 2, item: "dagger", at: [0, 0, 0, 0, 0, 0, 10000] })],
  ]), 10);
  const at = (x) => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, 1, 3, 1]);
  const asked = [];
  const swordAt = (piece) => { asked.push(piece.id); return piece.item === "dagger" ? at(-0.3) : at(0.3); };
  Pieces.placeItems(state, swordAt, [9, 0, 9], null, null, () => false);
  assert.deepEqual(state.pieces.get(1001).at.slice(0, 3).map((v) => +v.toFixed(6)), [0.3, 1, 3]);
  assert.deepEqual(state.pieces.get(1002).at.slice(0, 3).map((v) => +v.toFixed(6)), [-0.3, 1, 3]);
  assert.deepEqual(asked.sort(), [1001, 1002]);
  // one with no place of its own (null) falls from the drop place
  const other = Pieces.create();
  Pieces.sync(other, new Map(), 0);
  Pieces.sync(other, new Map([[1003, entry(1003, { kind: 2, origin: 2, item: "mace", at: [0, 0, 0, 0, 0, 0, 10000] })]]), 10);
  Pieces.placeItems(other, () => null, [2, 0, -3], null, null, () => false);
  assert.equal(other.pieces.get(1003).placed, true);
  assert.deepEqual(other.pieces.get(1003).at.slice(0, 3).map((v) => +v.toFixed(6)), [2, +(other.pieces.get(1003).at[1]).toFixed(6), -3]);
});

// Where a dropped item starts (3D-1, Task 8 fix f): Pieces.dropRecord picks
// one of the body's hands' last records for each piece; within one frame
// (one `claimed` set) two pieces never take the same record.
const rec = (item, weapon, x, heldAt) => ({ item, weapon, at: new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, 1, 0, 1]), heldAt });

test("two_of_a_kind_dropped_together_land_at_two_hands", () => {
  // death holding two maces: both pieces in one frame, nothing held now
  const left = rec(11, "mace", -0.3, 100), right = rec(12, "mace", 0.3, 200);
  const claimed = new Set();
  const a = Pieces.dropRecord([left, right], { item: "mace" }, new Set(), claimed);
  const b = Pieces.dropRecord([left, right], { item: "mace" }, new Set(), claimed);
  assert.ok(a && b);
  assert.notEqual(a, b);
  assert.deepEqual([a.at[12], b.at[12]].map((x) => +x.toFixed(6)).sort(), [-0.3, 0.3]);
  // asked again next frame (a fresh set), in the same order: the same answers
  const again = new Set();
  assert.equal(Pieces.dropRecord([left, right], { item: "mace" }, new Set(), again), a);
  assert.equal(Pieces.dropRecord([left, right], { item: "mace" }, new Set(), again), b);
});

test("one_of_two_of_a_kind_lands_at_the_hand_that_let_go", () => {
  const left = rec(11, "mace", -0.3, 100), right = rec(12, "mace", 0.3, 200);
  // the left one (item 11) dropped; the right still holds item 12
  for (const claimed of [null, new Set()]) {
    assert.equal(Pieces.dropRecord([left, right], { item: "mace" }, new Set([12]), claimed), left);
  }
});

test("a_single_dropped_item_starts_as_before", () => {
  const sword = rec(1, "broadsword", 0.3, 100), dagger = rec(6, "dagger", -0.3, 50);
  // its own weapon's record; else the latest record of any; none known: null
  assert.equal(Pieces.dropRecord([sword], { item: "broadsword" }, new Set(), new Set()), sword);
  assert.equal(Pieces.dropRecord([sword, dagger], { item: "dagger" }, new Set([1]), new Set()), dagger);
  assert.equal(Pieces.dropRecord([sword, dagger], { item: "mace" }, new Set(), null), sword);
  assert.equal(Pieces.dropRecord([{ ...sword, at: null }], { item: "broadsword" }, new Set(), null), null);
  assert.equal(Pieces.dropRecord([], { item: "broadsword" }, new Set(), null), null);
  // all of them claimed already: as before, the best of all (never null)
  const claimed = new Set([sword]);
  assert.equal(Pieces.dropRecord([sword], { item: "broadsword" }, new Set(), claimed), sword);
});

test("a_dropped_shield_comes_to_rest_lying_flat", async () => {
  // a shield let go (its model's voxels, Weapons.model, as main.js gives a
  // piece its shape) falls from about hand height, tilted and turning, and
  // rests on one of its faces: the plate's normal (its model's z) upright
  load(["voxels.js", "weapons.js"]);
  const { ARMS } = await import("../tools/record-clash-lines.mjs");
  for (const id of ["round-shield", "kite-shield", "buckler"]) for (const vel of [[0, 0, 0, 3000, 0, 0], [500, 0, 0, -2500, 0, 1500], [0, 0, 300, 0, 4000, -3000]]) {
    const pts = Float32Array.from(window.Weapons.model(ARMS.weapons[id], 25).flatMap((c) => [c.x * VOX, c.y * VOX, c.z * VOX]));
    const state = Pieces.create();
    Pieces.sync(state, new Map(), 0);
    Pieces.sync(state, new Map([[1000, entry(1000, { at: [0, 1200, 0, 2588, 0, 0, 9659], vel })]]), 0); // (tilted 30° about x)
    const piece = state.pieces.get(1000);
    Pieces.setShape(piece, pts, VOX / 2);
    Pieces.release(state, 1000);
    const run = stepper(state);
    run(8, () => !piece.rested);
    assert.ok(piece.rested, `${id} ${vel}: rested`);
    const m = Pieces.transform(piece), up = Math.abs(m[9]) / Math.hypot(m[8], m[9], m[10]);
    assert.ok(up > Math.cos((10 * Math.PI) / 180), `${id} ${vel}: its normal ${((Math.acos(up) * 180) / Math.PI).toFixed(1)}° from upright`);
  }
});
