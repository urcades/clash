import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { load } from "./load.mjs";

load(["movement.js", "mat.js", "rig.js", "ik.js", "motion.js", "attack.js", "voxels.js", "net.js", "cut.js", "pieces.js", "clone.js"]);
const { Rig, Motion, Attack, Voxels, Net, Cut, Pieces, Clone, Mat } = window;

// The real anatomy and voxel size, and the clone as a fresh arena spawns it.
const fixture = JSON.parse(fs.readFileSync(new URL("../../tests/fixtures/poses.json", import.meta.url), "utf8"));
const rig = Rig.build(fixture.anatomy, fixture.voxel_mm);
const skin = Rig.skin(rig, fixture.voxel_mm);
const VOXEL = fixture.voxel_mm / 1000;
const SWORD = { contact: "edged", grip_mm: 120, blade_mm: 900, half_thickness_mm: 10, contact_area: 45 };
function fixtureClone() {
  const bytes = fs.readFileSync(new URL("./fixtures/clone.bin", import.meta.url));
  const msg = Net.decode(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  const set = Voxels.create();
  for (const v of msg.voxels) Voxels.put(set, v.part, v.x, v.y, v.z, v.tissue, v.state);
  return set;
}
const HAND = rig.parts.findIndex((p) => p.id === "right-hand");
const FINGERS = rig.parts.findIndex((p) => p.id === "right-fingers");
const HOLDING = Net.decode("holds\n1 1 broadsword\n2 1 broadsword").holds;

// The clone posed standing at `root` (its motion, then its arm as `holds` says).
function poseClone(root, holds) {
  const s = { ...root, speed: 0, stride: 0, air: 0, boost: 0, t: 1, look: { yaw: 0, pitch: 0 }, travel: [0, 1] };
  const a = Clone.arm(rig, Motion.angles(rig, s, Rig.zero(rig)), holds, 1000);
  return Rig.matrices(rig, root, Rig.clamp(rig, a));
}

// The sword's voxel centres in its model frame (flat, metres).
const swordPoints = () => Float32Array.from(Attack.sword(SWORD, fixture.voxel_mm).flatMap((v) => [v.x * VOXEL, v.y * VOXEL, v.z * VOXEL]));

test("holds_decode", () => {
  assert.deepEqual([...HOLDING], [["1:1", "broadsword"], ["2:1", "broadsword"]]);
  assert.equal(Net.decode("holds\n").holds.size, 0);
  assert.equal(Net.decode("holds").holds.size, 0);
  assert.equal(Net.decode("holds\n2 x broadsword\n2 1\n").holds.size, 0); // malformed lines are skipped
});

test("the_clone_carries_a_sword", () => {
  // somewhere off the origin, turned
  const root = { pos: [3, 0, -2], yaw: 1.1 };
  const bones = poseClone(root, HOLDING);
  const m = Attack.swordMatrix(rig, bones, SWORD, VOXEL);
  // the grip (model frame: between its two columns, from the pommel to the
  // guard) is within 0.02 m of the clone's right hand or fingers there (the
  // nearest of their voxels, as cubes)
  const g = Math.round(SWORD.grip_mm / fixture.voxel_mm);
  const body = Cut.rigid(fixtureClone(), skin, VOXEL);
  const world = Cut.place(body, bones);
  let best = Infinity;
  const half = VOXEL / 2;
  for (let y = -g; y <= -2; y += 0.25) {
    const grip = Mat.transformPoint(m, [-0.5 * VOXEL, y * VOXEL, 0]);
    for (let i = 0; i < body.count; i++) {
      if (body.bone[i] !== HAND && body.bone[i] !== FINGERS) continue; // (a hand's bone is its part's)
      const d = Math.hypot(...[0, 1, 2].map((k) => Math.max(0, Math.abs(world[3 * i + k] - grip[k]) - half)));
      if (d < best) best = d;
    }
  }
  assert.ok(best <= 0.02, `the grip is ${best.toFixed(3)} m from the clone's right hand`);
  // and the arm is the carried pose, not the hanging arm
  const hanging = poseClone(root, new Map());
  const d = Math.hypot(...[12, 13, 14].map((k) => bones[16 * HAND + k] - hanging[16 * HAND + k]));
  assert.ok(d > 0.05, `the carrying hand is ${d.toFixed(3)} m from the hanging one`);
});

test("the_clone_sword_is_hidden_when_holds_is_empty", () => {
  assert.equal(Clone.weapon(HOLDING), "broadsword");
  assert.equal(Clone.weapon(Net.decode("holds\n").holds), null);
  assert.equal(Clone.weapon(Net.decode("holds\n1 1 broadsword").holds), null); // only the player's
  assert.equal(Clone.weapon(Net.decode("holds\n2 0 broadsword").holds), null); // the left hand is not the sword hand
  assert.equal(Clone.weapon(null), null); // not told yet
  // without it the arm is left to motion
  const s = { pos: [0, 0, 4], yaw: 0, speed: 0, stride: 0, air: 0, boost: 0, t: 1, look: { yaw: 0, pitch: 0 }, travel: [0, 1] };
  const a = Motion.angles(rig, s, Rig.zero(rig)), before = Float64Array.from(a["upper-right-arm"]);
  Clone.arm(rig, a, new Map(), 1000);
  assert.deepEqual(Array.from(a["upper-right-arm"]), Array.from(before));
});

// A decoded `pieces` entry for an item.
const item = (id, over = {}) => ({
  kind: 2, origin: 2, bornMs: 1000, item: "broadsword", rested: 0,
  at: [0, 0, 0, 0, 0, 0, 10000], vel: [0, 0, 0, 0, 0, 0], frozen: [], ...over,
});

test("an_item_is_placed_where_the_sword_was", () => {
  const state = Pieces.create();
  Pieces.sync(state, new Map(), 0); // connected
  Pieces.sync(state, new Map([[1000, item(1000)]]), 10); // a strike dropped it
  const rec = state.pieces.get(1000);
  Pieces.setShape(rec, swordPoints(), VOXEL / 2);
  const bones = poseClone({ pos: [1, 0, 3], yaw: 0.4 }, HOLDING);
  const m = Attack.swordMatrix(rig, bones, SWORD, VOXEL);
  Pieces.placeItems(state, m, [1, 0, 3]);
  const t = Pieces.transform(rec);
  for (let i = 0; i < 16; i++) assert.ok(Math.abs(t[i] - m[i]) < 1e-5, `element ${i}: ${t[i]} vs ${m[i]}`);
  // held there while not released, then it leaves from there
  Pieces.step(state, 1 / 60, { gravity: 9.8, now: 20 });
  assert.equal(rec.sim, null);
  Pieces.release(state, 1000);
  Pieces.step(state, 1 / 60, { gravity: 9.8, now: 30 });
  assert.ok(rec.sim, "moving once released");
  assert.ok(Math.hypot(rec.at[0] - m[12], rec.at[1] - m[13], rec.at[2] - m[14]) < 0.01, "it starts from the hand");
});

// The lowest world height of the sword's voxel corners under `piece`'s transform.
function lowest(piece) {
  const t = Pieces.transform(piece), p = swordPoints(), h = VOXEL / 2;
  let low = Infinity;
  for (let i = 0; i < p.length; i += 3) {
    for (const dx of [-h, h]) for (const dy of [-h, h]) for (const dz of [-h, h]) {
      low = Math.min(low, Mat.transformPoint(t, [p[i] + dx, p[i + 1] + dy, p[i + 2] + dz])[1]);
    }
  }
  return low;
}

test("an_item_falls_and_reports_rest", () => {
  const state = Pieces.create();
  Pieces.sync(state, new Map(), 0);
  Pieces.sync(state, new Map([[1000, item(1000, { vel: [800, 500, -300, 0, 0, 0] })]]), 10);
  const rec = state.pieces.get(1000);
  Pieces.setShape(rec, swordPoints(), VOXEL / 2);
  Pieces.placeItems(state, Attack.swordMatrix(rig, poseClone({ pos: [0, 0, 4], yaw: 0 }, HOLDING), SWORD, VOXEL), [0, 0, 4]);
  Pieces.release(state, 1000);
  const lines = [];
  for (let i = 0; i < 60 * 8 && !lines.length; i++) {
    Pieces.step(state, 1 / 60, { gravity: 9.8, now: 20 + i * 16 });
    lines.push(...Pieces.reports(state));
  }
  assert.equal(lines.length, 1, "one rest report");
  assert.match(lines[0], /^rest 1000( -?\d+){7}$/);
  assert.ok(Math.abs(lowest(rec)) < 0.01, `it lies on the floor (lowest corner ${lowest(rec)})`);
  // the reported ints reproduce where it is drawn
  const n = lines[0].split(" ").slice(2).map(Number);
  const back = Pieces.create();
  Pieces.sync(back, new Map([[1000, item(1000, { rested: 1, at: n })]]), 0);
  const a = Pieces.transform(rec), b = Pieces.transform(back.pieces.get(1000));
  for (let i = 0; i < 16; i++) assert.ok(Math.abs(a[i] - b[i]) < 2e-3, `element ${i}`);
  // loaded rested, it lies there and does not move
  const r = back.pieces.get(1000);
  Pieces.setShape(r, swordPoints(), VOXEL / 2);
  Pieces.placeItems(back, null, null);
  Pieces.step(back, 1 / 60, { gravity: 9.8, now: 0 });
  assert.equal(r.sim.asleep, true);
  assert.deepEqual(Pieces.reports(back), []);
});

test("an_unreported_item_loads_above_the_clone", () => {
  const state = Pieces.create();
  Pieces.sync(state, new Map([[1000, item(1000)]]), 0); // on connect, never placed
  const rec = state.pieces.get(1000);
  Pieces.setShape(rec, swordPoints(), VOXEL / 2);
  // the clone's place is not known yet: it waits
  Pieces.placeItems(state, null, null);
  Pieces.step(state, 1 / 60, { gravity: 9.8, now: 0 });
  assert.equal(rec.sim, null);
  // then from 1 m above the clone's stored place
  Pieces.placeItems(state, null, [2, 0, -3]);
  assert.deepEqual(rec.at.slice(0, 3), [2, 1, -3]);
  const lines = [];
  for (let i = 0; i < 60 * 8 && !lines.length; i++) {
    Pieces.step(state, 1 / 60, { gravity: 9.8, now: i * 16 });
    lines.push(...Pieces.reports(state));
  }
  assert.equal(lines.length, 1);
  assert.ok(Math.abs(lowest(rec)) < 0.01, "on the floor");
  assert.ok(Math.hypot(rec.at[0] - 2, rec.at[2] + 3) < 1, "near where the clone stands");
  // one reported once (a non-zero transform) is not moved there
  const other = Pieces.create();
  Pieces.sync(other, new Map([[1001, item(1001, { at: [500, 100, 500, 0, 0, 0, 10000] })]]), 0);
  Pieces.placeItems(other, null, [2, 0, -3]);
  assert.deepEqual(other.pieces.get(1001).at.slice(0, 3), [0.5, 0.1, 0.5]);
});
