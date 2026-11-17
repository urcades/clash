import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { load } from "./load.mjs";
import { ARMS as TOOL_ARMS } from "../tools/record-clash-lines.mjs";

// Stage 3D-4, slice 2: a stow or a draw takes a moment (stow.move_ms), and
// the arm goes to the resting place and back meanwhile.

load(["movement.js", "mat.js", "rig.js", "ik.js", "motion.js", "attack.js", "voxels.js", "weapons.js", "rack.js", "input.js", "net.js", "pieces.js", "paint.js"]);
const { Rig, Motion, Attack, Weapons, Net } = window;

const fixture = JSON.parse(fs.readFileSync(new URL("../../tests/fixtures/poses.json", import.meta.url), "utf8"));
const rig = Rig.build(fixture.anatomy, fixture.voxel_mm);
const VOXEL_MM = fixture.voxel_mm, V = VOXEL_MM / 1000;
const bytes = fs.readFileSync(new URL("./fixtures/clone.bin", import.meta.url));
const VOXELS = Net.decode(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)).voxels;
const ROWS = TOOL_ARMS.weapons;
const MS = 500; // (a move's length as the tuning frame would say it; any)
const STOWABLE = ["broadsword", "dagger", "mace", "morning-star", "spear", "round-shield", "kite-shield", "buckler"];

const standing = () => Rig.clamp(rig, Motion.angles(rig, { speed: 0, stride: 0, air: 0, boost: 0, t: 3 }));
const ARM = { right: ["upper-right-arm", "lower-right-arm", "right-hand"], left: ["upper-left-arm", "lower-left-arm", "left-hand"] };
const pix = (id) => rig.parts.findIndex((p) => p.id === id);
const apply = (m, p) => [0, 1, 2].map((r) => m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r]);
const move = (kind, hand, id, extra) => Attack.stowMove({ kind, hand, weapon: ROWS[id], id, item: 7, ...extra }, 1000, MS);

test("the_move_knob_is_read_from_the_tuning_frame_not_restated", () => {
  const main = fs.readFileSync(new URL("../main.js", import.meta.url), "utf8");
  assert.match(main, /key === "stow\.move_ms"\) stowMs = /);
  assert.doesNotMatch(main, /stowMs = 500/);
  assert.equal(move("stow", "right", "broadsword").ms, MS);
});

test("the_item_is_in_the_hand_then_at_rest_for_a_stow_and_the_other_way_for_a_draw", () => {
  const stow = move("stow", "right", "broadsword"), draw = move("draw", "left", "round-shield");
  assert.equal(Attack.stowItemAt(stow, 1000), "hand", "a stow starts in the hand");
  assert.equal(Attack.stowItemAt(stow, 1249), "hand");
  assert.equal(Attack.stowItemAt(stow, 1250), "rest", "changed at the middle");
  assert.equal(Attack.stowItemAt(stow, 1499), "rest");
  assert.equal(Attack.stowItemAt(draw, 1000), "rest", "a draw starts at rest");
  assert.equal(Attack.stowItemAt(draw, 1250), "hand");
  assert.equal(Attack.stowRunning(stow, 1499), true);
  assert.equal(Attack.stowRunning(stow, 1500), false, "made at the end");
  // shown: the stow's item in the hand (as it was held), then stowed; the
  // draw's stowed, then in the hand (as the server holds it)
  const held = new Map([["1:1", { item: 7, weapon: "broadsword" }]]);
  const before = Attack.stowMove({ kind: "stow", hand: "right", weapon: ROWS.broadsword, id: "broadsword", item: 7, entries: [...held] }, 1000, MS);
  const serverStowed = new Map([[1, { item: 7, weapon: "broadsword" }]]);
  let s = Attack.stowShown(before, 1100, new Map(), serverStowed, 1);
  assert.deepEqual([...s.holds], [...held]);
  assert.equal(s.stowed.has(1), false);
  s = Attack.stowShown(before, 1300, new Map(), serverStowed, 1);
  assert.equal(s.holds.size, 0);
  assert.deepEqual(s.stowed.get(1), { item: 7, weapon: "broadsword" });
  s = Attack.stowShown(before, 1500, new Map(), serverStowed, 1);
  assert.equal(s.holds.size, 0, "once made, as the server says");
  const drawing = move("draw", "left", "round-shield");
  const serverHeld = new Map([["1:0", { item: 7, weapon: "round-shield" }], ["1:1", { item: 1, weapon: "broadsword" }]]);
  s = Attack.stowShown(drawing, 1100, serverHeld, new Map(), 1);
  assert.deepEqual([...s.holds.keys()], ["1:1"], "the other hand's item stays");
  assert.deepEqual(s.stowed.get(1), { item: 7, weapon: "round-shield" });
  s = Attack.stowShown(drawing, 1300, serverHeld, new Map(), 1);
  assert.deepEqual([...s.holds.keys()], ["1:0", "1:1"]);
  assert.equal(s.stowed.has(1), false);
});

test("the_arm_goes_to_the_resting_place_and_back_inside_its_limits", () => {
  const fit = Attack.stowFit(VOXELS, rig, V);
  const root = { pos: [0, 0, 0], yaw: 0 };
  for (const id of STOWABLE) for (const hand of ["right", "left"]) {
    const row = ROWS[id], box = Attack.cellsBox(Weapons.model(row, VOXEL_MM));
    const m = move("stow", hand, id), base = standing();
    const arm = ARM[hand], q = (a) => [a[arm[0]][0], a[arm[0]][1], a[arm[0]][2], a[arm[1]][0], a[arm[2]][0], a[arm[2]][1]];
    const start = q(base);
    for (const t of [1000, 1100, 1200, 1250, 1300, 1400, 1499, 1500]) {
      const a = Attack.stowPose(rig, standing(), m, t);
      // every joint of the arm inside its limits, all the way
      arm.forEach((n, j) => rig.joints[n].dofs.forEach((d, k) => {
        const v = a[n][k];
        assert.ok(v >= d.lo - 1e-9 && v <= d.hi + 1e-9, `${id} ${hand} ${t}: ${n}[${k}] ${v}`);
      }));
      if (t === 1000 || t === 1500) assert.deepEqual(q(a), start, `${id} ${hand} ${t}: the arm as it was`);
      // the other arm untouched
      const other = ARM[hand === "left" ? "right" : "left"];
      assert.deepEqual(q(Attack.stowPose(rig, standing(), m, t)).length, 6);
      for (const n of other) assert.deepEqual([...a[n]], [...base[n]], `${id} ${hand}: the other arm`);
    }
    // at the middle the palm is at the item where it rests
    const a = Attack.stowPose(rig, standing(), m, 1250), bones = Rig.matrices(rig, root, a);
    const sm = Attack.stowMatrix(rig, bones, row, V, fit, box), mid = (k) => ((box.lo[k] + box.hi[k]) / 2) * V;
    const spot = Attack.stowSpot(row);
    // (a hip item by its grip, from the hilt up; a back item anywhere along its middle)
    const top = spot === "hip" ? Math.min(0, box.hi[1]) : box.hi[1];
    const A = apply(sm, [mid(0), box.lo[1] * V, mid(2)]), B = apply(sm, [mid(0), top * V, mid(2)]);
    const h = 16 * pix(`${hand}-hand`), f = 16 * pix(`${hand}-fingers`);
    const palm = [0, 1, 2].map((k) => (bones[h + 12 + k] + bones[f + 12 + k]) / 2);
    const ab = A.map((v, k) => B[k] - v), ap = A.map((v, k) => palm[k] - v);
    const u = Math.max(0, Math.min(1, (ab[0] * ap[0] + ab[1] * ap[1] + ab[2] * ap[2]) / (ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2)));
    const d = Math.hypot(...[0, 1, 2].map((k) => A[k] + ab[k] * u - palm[k]));
    assert.ok(d <= Attack.STOW_REACH, `${id} ${hand}: the palm ${d.toFixed(3)} m from where it rests`);
    // a back item is reached over the shoulder
    if (spot === "back") {
      const sh = 16 * pix(`upper-${hand}-arm`);
      assert.ok(palm[1] >= bones[sh + 13] - 0.02, `${id} ${hand}: over the shoulder (${(palm[1] - bones[sh + 13]).toFixed(3)} m)`);
    }
  }
});

test("the_moving_hand_is_busy_and_the_other_is_free", () => {
  const m = move("draw", "right", "broadsword");
  assert.equal(Attack.stowBusy(m, "right", 1000), true);
  assert.equal(Attack.stowBusy(m, "right", 1499), true);
  assert.equal(Attack.stowBusy(m, "left", 1200), false, "the other hand is free");
  assert.equal(Attack.stowBusy(m, "right", 1500), false, "free once made");
  assert.equal(Attack.stowBusy(null, "right", 1200), false);
  // the spear in two hands: both busy
  const two = move("stow", "left", "spear", { both: true });
  assert.equal(Attack.stowBusy(two, "right", 1200), true);
  // a click on the busy hand does nothing; on the other, it is the attack
  assert.equal(Attack.stowPress({ hand: "right", kind: "light" }, m, 1200), null);
  assert.deepEqual(Attack.stowPress({ hand: "left", kind: "light" }, m, 1200), { hand: "left", kind: "light" });
  assert.deepEqual(Attack.stowPress({ hand: "right", kind: "heavy" }, m, 1500), { hand: "right", kind: "heavy" });
  assert.equal(Attack.stowPress(null, m, 1200), null);
  // F: not raised while every guarding hand is busy (or nothing is held)
  assert.equal(Attack.stowGuardBlocked(m, ["right"], 1200), true);
  assert.equal(Attack.stowGuardBlocked(m, ["left"], 1200), false, "the shield in the other hand guards");
  assert.equal(Attack.stowGuardBlocked(m, ["left", "right"], 1200), false);
  assert.equal(Attack.stowGuardBlocked(m, [], 1200), true);
  assert.equal(Attack.stowGuardBlocked(m, ["right"], 1500), false);
  assert.equal(Attack.stowGuardBlocked(null, [], 1200), false);
});
