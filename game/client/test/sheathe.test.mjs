import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { load } from "./load.mjs";
import { ARMS as TOOL_ARMS } from "../tools/record-clash-lines.mjs";

// Stage 3D-4, slice 1: an item stowed at the hip or on the back, and Q +
// a hand's button choosing a stow or a draw.

load(["movement.js", "mat.js", "rig.js", "ik.js", "motion.js", "attack.js", "voxels.js", "weapons.js", "rack.js", "input.js", "net.js", "pieces.js", "paint.js"]);
const { Rig, Motion, Attack, Weapons, Rack, Input, Net } = window;

const fixture = JSON.parse(fs.readFileSync(new URL("../../tests/fixtures/poses.json", import.meta.url), "utf8"));
const rig = Rig.build(fixture.anatomy, fixture.voxel_mm);
const VOXEL_MM = fixture.voxel_mm, V = VOXEL_MM / 1000;
const bytes = fs.readFileSync(new URL("./fixtures/clone.bin", import.meta.url));
const VOXELS = Net.decode(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)).voxels;
const ROWS = TOOL_ARMS.weapons;

test("the_holds_frame_carries_what_is_stowed", () => {
  const msg = Net.decode("holds\n1 0 6 dagger\n2 1 2 broadsword\n1 stowed 1 broadsword\n2 stowed 8 round-shield\n");
  assert.equal(msg.type, "holds");
  assert.deepEqual([...msg.holds.keys()], ["1:0", "2:1"], "the stowed lines are not holds");
  assert.deepEqual([...msg.stowed.entries()], [[1, { item: 1, weapon: "broadsword" }], [2, { item: 8, weapon: "round-shield" }]]);
  assert.equal(Net.decode("holds\n").stowed.size, 0);
  assert.equal(Net.decode("holds\n1 stowed x broadsword\n1 stowed 3 -\n1 stowed 3\n").stowed.size, 0, "malformed lines skipped");
});

test("hip_or_back_is_decided_by_the_row", () => {
  // a row with a plate or longer than the hip takes goes on the back
  for (const id of ["broadsword", "dagger", "mace", "morning-star"]) assert.equal(Attack.stowSpot(ROWS[id]), "hip", id);
  for (const id of ["spear", "round-shield", "kite-shield", "buckler"]) assert.equal(Attack.stowSpot(ROWS[id]), "back", id);
  assert.equal(Attack.stowSpot(ROWS.gloves), null, "the gloves are never stowed");
  assert.equal(Attack.stowSpot(null), null);
  // by data, not by name: a sword with a plate goes on the back, a long one too
  const plate = ROWS["round-shield"].plate;
  assert.equal(Attack.stowSpot({ ...ROWS.broadsword, plate }), "back");
  assert.equal(Attack.stowSpot({ ...ROWS.broadsword, length_mm: 1800, blade_mm: 1800 }), "back");
  assert.equal(Attack.stowSpot({ ...ROWS.spear, grip_mm: 100, length_mm: 600, blade_mm: 600 }), "hip");
});

test("q_and_a_hand_stows_a_full_hand_and_draws_into_an_empty_one", () => {
  const holds = Net.decode("holds\n1 1 1 broadsword\n").holds;
  const none = new Map(), some = new Map([[1, { item: 6, weapon: "dagger" }]]);
  assert.equal(Rack.sheatheLine(holds, none, "right", 1), "stow 1");
  assert.equal(Rack.sheatheLine(holds, some, "right", 1), "stow 1", "the server says one is stowed already");
  assert.equal(Rack.sheatheLine(holds, some, "left", 1), "draw 0");
  assert.equal(Rack.sheatheLine(holds, none, "left", 1), null, "an empty hand, nothing stowed: nothing");
  assert.equal(Rack.sheatheLine(holds, undefined, "left", 1), null);
  assert.equal(Rack.sheatheLine(null, some, "left", 1), "draw 0");
  // two hands on the spear: either hand stows it
  const spear = Net.decode("holds\n1 0 5 spear\n1 1 5 spear\n").holds;
  assert.equal(Rack.sheatheLine(spear, none, "left", 1), "stow 0");
  assert.equal(Rack.sheatheLine(spear, some, "left", 1), "stow 0");
  // another body names itself
  assert.equal(Rack.sheatheLine(Net.decode("holds\n2 1 2 broadsword\n").holds, none, "right", 2), "stow 2 1");
  // its refusals show on the HUD as a refused put-down does
  assert.equal(Rack.errorKind("stow: hand 1 holds nothing"), "swap");
  assert.equal(Rack.errorKind("draw: hand 0 is full"), "swap");
  assert.equal(Rack.errorKind("draw: body 1 is still recovering for 10 ms"), "hidden");
  assert.equal(Rack.errorKind("stow: slow down"), "hidden");
});

test("q_held_with_a_hand_is_a_sheathe_a_plain_q_is_the_grip", () => {
  const i = Input.create();
  // a plain press and release: the grip, as before (on the release)
  Input.keyDown(i, "KeyQ", 0, false);
  assert.equal(Input.takeGrip(i), false, "not yet: Q may still be joined by a hand");
  Input.keyUp(i, "KeyQ", 50);
  assert.equal(Input.takeGrip(i), true);
  assert.equal(Input.takeSheathe(i), null);
  // Q held, then the right button: a sheathe with the right, no attack, no grip
  i.locked = true;
  Input.keyDown(i, "KeyQ", 100, false);
  Input.mouseDown(i, 2);
  assert.equal(Input.takeSheathe(i), "right");
  assert.equal(Input.takeSheathe(i), null, "taken once");
  assert.equal(Input.takeAttack(i), null, "not an attack");
  assert.equal(Input.attackHeld(i, "right"), false, "not held as one");
  Input.keyDown(i, "KeyZ", 120, false);
  assert.equal(Input.takeSheathe(i), "left", "Z is the left hand's");
  Input.keyUp(i, "KeyQ", 150);
  assert.equal(Input.takeGrip(i), false, "Q used with a hand: no grip");
  // after Q is let go the buttons attack again
  Input.mouseDown(i, 0);
  assert.deepEqual(Input.takeAttack(i), { hand: "left", kind: "light" });
  // E held wins: a take, as before
  const e = Input.create();
  Input.keyDown(e, "KeyE", 0, false);
  Input.keyDown(e, "KeyQ", 0, false);
  Input.keyDown(e, "KeyG", 0, false);
  assert.equal(Input.takeHand(e), "right");
  assert.equal(Input.takeSheathe(e), null);
  // losing focus forgets Q: its release is no grip
  const f = Input.create();
  Input.keyDown(f, "KeyQ", 0, false);
  Input.releaseAll(f);
  Input.keyUp(f, "KeyQ", 10);
  assert.equal(Input.takeGrip(f), false);
});

// The bearer's own parts as boxes in their bones' frames: each part's
// voxels (the spawned body) with half a voxel round them.
const BOX_PARTS = ["torso", "hips", "left-leg", "right-leg"];
const boxes = BOX_PARTS.map((id) => {
  const part = rig.parts.findIndex((q) => q.id === id), mine = VOXELS.filter((v) => v.part === part);
  const lo = ["x", "y", "z"].map((k) => Math.min(...mine.map((v) => v[k])) * V - V / 2), hi = ["x", "y", "z"].map((k) => Math.max(...mine.map((v) => v[k])) * V + V / 2);
  return { id, part, lo, hi };
});
const inBox = (bones, b, p) => {
  const o = 16 * b.part, d = [p[0] - bones[o + 12], p[1] - bones[o + 13], p[2] - bones[o + 14]];
  const l = [0, 1, 2].map((c) => d[0] * bones[o + 4 * c] + d[1] * bones[o + 4 * c + 1] + d[2] * bones[o + 4 * c + 2]);
  return l.every((v, k) => v > b.lo[k] && v < b.hi[k]);
};
const apply = (m, p) => [0, 1, 2].map((r) => m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r]);

test("a_stowed_item_rests_clear_of_the_torso_hips_and_legs", () => {
  const fit = Attack.stowFit(VOXELS, rig, V);
  const standing = Rig.clamp(rig, Motion.angles(rig, { speed: 0, stride: 0, air: 0, boost: 0, t: 3 }));
  for (const root of [{ pos: [0, 0, 0], yaw: 0 }, { pos: [1.5, 0, -2], yaw: 0.7 }]) {
    const bones = Rig.matrices(rig, root, standing);
    const hips = 16 * rig.parts.findIndex((q) => q.id === "hips");
    const left = [bones[hips], bones[hips + 1], bones[hips + 2]], back = [-bones[hips + 8], -bones[hips + 9], -bones[hips + 10]];
    const mid = [bones[hips + 12], bones[hips + 13], bones[hips + 14]];
    for (const id of ["broadsword", "dagger", "mace", "morning-star", "spear", "round-shield", "kite-shield", "buckler"]) {
      const row = ROWS[id], cells = Weapons.model(row, VOXEL_MM);
      assert.ok(cells.length > 0, id);
      const m = Attack.stowMatrix(rig, bones, row, V, fit, Attack.cellsBox(cells));
      const pts = cells.map((c) => apply(m, [c.x * V, c.y * V, c.z * V]));
      for (const p of pts) for (const b of boxes) assert.ok(!inBox(bones, b, p), `${id}: a cell inside the ${b.id}`);
      // where it is: the hip items out at the left hip, the back items behind
      const c = [0, 1, 2].map((k) => pts.reduce((s, p) => s + p[k], 0) / pts.length);
      const d = c.map((v, k) => v - mid[k]);
      const sideways = d[0] * left[0] + d[1] * left[1] + d[2] * left[2], behind = d[0] * back[0] + d[1] * back[1] + d[2] * back[2];
      if (Attack.stowSpot(row) === "hip") assert.ok(sideways > 0.15, `${id}: at the left hip (${sideways.toFixed(3)} m)`);
      else assert.ok(behind > 0.1 && Math.abs(sideways) < 0.2, `${id}: on the back (${behind.toFixed(3)} m behind, ${sideways.toFixed(3)} aside)`);
      // above the floor
      for (const p of pts) assert.ok(p[1] > 0.05, `${id}: above the floor (${p[1].toFixed(3)})`);
    }
  }
});

test("a_stowed_item_follows_the_body", () => {
  const fit = Attack.stowFit(VOXELS, rig, V), row = ROWS.broadsword, box = Attack.cellsBox(Weapons.model(row, VOXEL_MM));
  const a = Rig.zero(rig);
  const at = (root) => Attack.stowMatrix(rig, Rig.matrices(rig, root, a), row, V, fit, box);
  const m0 = at({ pos: [0, 0, 0], yaw: 0 }), m1 = at({ pos: [2, 0, 1], yaw: 0 });
  assert.ok(Math.abs(m1[12] - m0[12] - 2) < 1e-6 && Math.abs(m1[14] - m0[14] - 1) < 1e-6, "moved with the body");
  // a right-handed matrix: the model is not drawn inside out
  const det = m0[0] * (m0[5] * m0[10] - m0[9] * m0[6]) - m0[4] * (m0[1] * m0[10] - m0[9] * m0[2]) + m0[8] * (m0[1] * m0[6] - m0[5] * m0[2]);
  assert.ok(Math.abs(det - 1) < 1e-6, `det ${det}`);
});
