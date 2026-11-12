import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { load } from "./load.mjs";

load(["mat.js", "rig.js", "ik.js", "motion.js", "attack.js", "voxels.js", "cut.js"]);
const { Rig, Voxels, Cut } = window;

// The real anatomy, voxel size and the server's joint order.
const fixture = JSON.parse(fs.readFileSync(new URL("../../tests/fixtures/poses.json", import.meta.url), "utf8"));
const rig = Rig.build(fixture.anatomy, fixture.voxel_mm);
const skin = Rig.skin(rig, fixture.voxel_mm);
const VOXEL = fixture.voxel_mm / 1000;

// A vertical blade at x, from y 1 to y 2 (z 0).
const bladeAt = (x) => ({ base: [x, 1, 0], tip: [x, 2, 0] });

test("touches_only_within_reach", () => {
  const point = [0.05, 1.5, 0]; // 5 cm from the blade at x = 0
  assert.equal(Cut.touches(bladeAt(0), point, 0.02), false);
  assert.equal(Cut.touches(bladeAt(0.04), point, 0.02), true); // 1 cm
  assert.equal(Cut.touches(bladeAt(0), [], 0.02), false);
  assert.equal(Cut.touches(bladeAt(0), new Float32Array(0), 0.02), false);
  // past the tip counts by distance to the tip, not to the line
  assert.equal(Cut.touches(bladeAt(0), [0, 2.05, 0], 0.02), false);
  assert.equal(Cut.touches(bladeAt(0), [0, 2.01, 0], 0.02), true);
  // any of several points
  assert.equal(Cut.touches(bladeAt(0), [3, 3, 3, 0.01, 1.2, 0.01], 0.02), true);
});

test("first_touch_finds_where_between_frames_the_blade_met", () => {
  const point = [0.5, 1.5, 0];
  // the blade jumps from 0 to 1 in one frame: a test of the end alone misses
  assert.equal(Cut.touches(bladeAt(1), point, 0.02), false);
  const f = Cut.firstTouch(bladeAt(0), bladeAt(1), point, 0.02);
  assert.ok(f > 0.45 && f <= 0.55, `fraction ${f}`);
  assert.equal(Cut.firstTouch(bladeAt(0), bladeAt(0.4), point, 0.02), -1);
  // no previous frame: the blade where it is
  assert.equal(Cut.firstTouch(null, bladeAt(0.5), point, 0.02), 1);
  assert.equal(Cut.firstTouch(null, bladeAt(0), point, 0.02), -1);
});

test("joint_order_is_the_servers", () => {
  assert.deepEqual(Cut.JOINT_ORDER, fixture.joint_order);
});

// A pose with a few known values, an unknown key and a missing one.
function knownPose() {
  const angles = Rig.zero(rig);
  angles.torso[0] = 10.5;
  angles.torso[1] = -3;
  angles["right-knee"][0] = 45;
  angles.lift = -0.04;
  angles.bogus = Float64Array.of(77); // not the server's: never sent
  delete angles["left-foot"]; // missing: sent as 0
  angles["upper-left-arm"][2] = -12.346;
  return { pos: [1.5, 0, -2], yaw: 4, angles }; // 4 rad wraps to 4 − 2π
}
const twoSamples = [
  { base: [0.1, 1.2, -0.3], tip: [0.8, 1.25, -0.31] },
  { base: [-0.0104, 1.2, 0.5], tip: [-0.9, 1.3, 0.7] },
];

test("request_has_the_server_format", () => {
  const line = Cut.request({ attacker: 1, target: 2 }, "broadsword", "heavy", "sweep-left", 2.5, knownPose(), twoSamples);
  const w = line.split(" ");
  assert.equal(w.length, 1 + 6 + 40 + 1 + 12);
  assert.deepEqual(w.slice(0, 7), ["strike", "1", "2", "broadsword", "heavy", "sweep-left", "2500"]);
  const pose = w.slice(7, 47).map(Number);
  assert.deepEqual(pose.slice(0, 5), [1500, 0, -2000, Math.round((4 - 2 * Math.PI) * 1000), -40]);
  const angles = pose.slice(5);
  assert.equal(angles.length, 35);
  assert.deepEqual(angles.slice(0, 3), [1050, -300, 0]); // torso, centidegrees
  // upper-left-arm is joint 3: dofs 9..11; its twist is dof 11
  assert.equal(angles[11], -1235);
  // left-foot (joint 12, after 3+3+3+3+1+2+1+3+1+2+1+3 = 26 dofs) is missing: 0 0
  assert.deepEqual(angles.slice(26, 28), [0, 0]);
  assert.equal(angles[34], 4500); // right-knee, the last
  assert.ok(!line.includes("7700"), "an unknown joint is not sent");
  assert.equal(w[47], "2");
  const s = w.slice(48).map(Number);
  assert.deepEqual(s, [100, 1200, -300, 800, 1250, -310, -10, 1200, 500, -900, 1300, 700]);
  assert.ok(w.every((x) => x !== "" && x !== "-0" && !x.includes(".")), line);
});

test("request_wraps_yaw_and_never_sends_a_negative_speed", () => {
  const pose = knownPose();
  pose.yaw = -Math.PI; // the same heading as +π: sent as +π
  const w = Cut.request({ attacker: 1, target: 2 }, "broadsword", "light", "thrust", -3, pose, twoSamples).split(" ");
  assert.equal(w[6], "0");
  assert.equal(Number(w[10]), Math.round(Math.PI * 1000));
  pose.yaw = 0.25 + 4 * Math.PI;
  assert.equal(Number(Cut.request({ attacker: 1, target: 2 }, "broadsword", "light", "thrust", 0, pose, twoSamples).split(" ")[10]), 250);
});

test("request_caps_samples_at_64", () => {
  const many = Array.from({ length: 100 }, (_, i) => ({ base: [i / 1000, 1, 0], tip: [i / 1000, 2, 0] }));
  const w = Cut.request({ attacker: 1, target: 2 }, "broadsword", "light", "thrust", 0, knownPose(), many).split(" ");
  assert.equal(w[47], "64");
  assert.equal(w.length, 48 + 6 * 64);
  const s = w.slice(48).map(Number);
  assert.equal(s[0], 0, "keeps the first sample");
  assert.equal(s[6 * 63], 99, "keeps the last sample");
  for (let i = 1; i < 64; i++) assert.ok(s[6 * i] > s[6 * (i - 1)], "in order, none repeated");
});

// Removals at increasing distance along a sweep in +x.
const removal = (x) => ({ part: 0, x: 0, y: 0, z: 0, removed: true, p: [x, 1.5, 0] });
const pointOf = (c) => c.p;

test("held_changes_are_released_as_the_blade_reaches_them", () => {
  const q = Cut.pending();
  const [a, b, c] = [removal(0.2), removal(0.5), removal(0.8)];
  Cut.hold(q, [a, b, c]);
  assert.deepEqual(Cut.release(q, bladeAt(0.0), pointOf, 0.02), []);
  assert.deepEqual(Cut.release(q, bladeAt(0.1), pointOf, 0.02), []);
  assert.deepEqual(Cut.release(q, bladeAt(0.3), pointOf, 0.02), [a]); // passed between frames
  assert.deepEqual(Cut.release(q, bladeAt(0.45), pointOf, 0.02), []);
  assert.deepEqual(Cut.release(q, bladeAt(0.5), pointOf, 0.02), [b]);
  assert.deepEqual(Cut.release(q, bladeAt(0.7), pointOf, 0.02), []);
  assert.deepEqual(Cut.release(q, bladeAt(0.9), pointOf, 0.02), [c]);
  assert.deepEqual(Cut.flush(q), []);
});

test("changes_arriving_late_are_released_where_the_blade_has_been", () => {
  const q = Cut.pending();
  for (const x of [0, 0.3, 0.6]) Cut.release(q, bladeAt(x), pointOf, 0.02);
  const behind = removal(0.2), ahead = removal(0.8);
  Cut.hold(q, [behind, ahead]);
  // no new blade position (e.g. after the active stage): only the trail
  assert.deepEqual(Cut.release(q, null, pointOf, 0.02), [behind]);
  assert.deepEqual(Cut.release(q, bladeAt(0.9), pointOf, 0.02), [ahead]);
});

test("flush_returns_everything_left", () => {
  const q = Cut.pending();
  const near = removal(0.2), far = { part: 0, x: 0, y: 0, z: 0, removed: true, p: [5, 5, 5] };
  const crush = { part: 0, x: 1, y: 0, z: 0, removed: false, state: 1, p: [0.25, 1.5, 0] };
  const unplaced = { part: 99, x: 0, y: 0, z: 0, removed: true, p: null };
  Cut.hold(q, [near, far, crush, unplaced]);
  assert.deepEqual(Cut.release(q, bladeAt(0.3), pointOf, 0.02), []); // a single position, at 0.3
  assert.deepEqual(Cut.release(q, bladeAt(0.6), pointOf, 0.02), []); // swept 0.3 → 0.6
  assert.deepEqual(Cut.flush(q), [near, far, crush, unplaced]);
  assert.deepEqual(Cut.flush(q), []);
});

test("drop_discards", () => {
  const q = Cut.pending();
  Cut.hold(q, [removal(0.2), removal(5)]);
  Cut.release(q, bladeAt(0), pointOf, 0.02);
  Cut.drop(q);
  assert.deepEqual(Cut.release(q, bladeAt(1), pointOf, 0.02), []);
  assert.deepEqual(Cut.flush(q), []);
});

// A small voxel set: a torso voxel, and left-leg voxels above and below the knee.
function smallSet() {
  const set = Voxels.create();
  const part = (id) => rig.parts.findIndex((p) => p.id === id);
  Voxels.put(set, part("torso"), 3, 5, 2, 0, 0);
  Voxels.put(set, part("left-leg"), 0, -2, 0, 0, 0); // just below the hip
  Voxels.put(set, part("left-leg"), 1, -38, 0, 0, 0); // below the knee
  return set;
}

test("rigid_places_each_voxel_on_its_part_or_shin", () => {
  const set = smallSet();
  const body = Cut.rigid(set, skin, VOXEL);
  assert.equal(body.count, 3);
  const angles = Rig.zero(rig);
  angles["left-knee"][0] = 90;
  angles.torso[0] = 20;
  const root = { pos: [1, 0, 2], yaw: 0.6 };
  const bones = Rig.matrices(rig, root, angles);
  const world = Cut.place(body, bones);
  const voxels = Array.from(set.voxels.values());
  const shin = rig.bones.findIndex((b) => b.id === "left-shin");
  voxels.forEach((v, i) => {
    const bone = v.part === rig.parts.findIndex((p) => p.id === "left-leg") && v.y === -38 ? shin : v.part;
    const o = 16 * bone, l = [v.x * VOXEL, v.y * VOXEL, v.z * VOXEL];
    for (let r = 0; r < 3; r++) {
      const want = bones[o + r] * l[0] + bones[o + 4 + r] * l[1] + bones[o + 8 + r] * l[2] + bones[o + 12 + r];
      assert.ok(Math.abs(world[3 * i + r] - want) < 1e-5, `voxel ${i} axis ${r}`);
    }
    // and one change's point is the same
    const p = Cut.point(v, bones, skin, VOXEL);
    for (let r = 0; r < 3; r++) assert.ok(Math.abs(p[r] - world[3 * i + r]) < 1e-5);
  });
  // the voxel below the bent knee is not where the leg's own frame puts it
  const leg = 16 * rig.parts.findIndex((p) => p.id === "left-leg");
  const legY = bones[leg + 5] * -38 * VOXEL + bones[leg + 13];
  assert.ok(Math.abs(world[7] - legY) > 0.1, "below the knee follows the shin");
  assert.equal(Cut.point({ part: 200, x: 0, y: 0, z: 0 }, bones, skin, VOXEL), null);
});

test("flinch_leans_away_from_the_blow_and_fades", () => {
  const yaw = 0.6;
  const root = { pos: [0, 0, 0], yaw };
  const neck = rig.parts.findIndex((p) => p.id === "neck");
  const neckAt = (angles) => {
    const m = Rig.matrices(rig, root, Rig.clamp(rig, angles));
    return [m[16 * neck + 12], m[16 * neck + 13], m[16 * neck + 14]];
  };
  const still = neckAt(Rig.zero(rig));
  // a blow travelling toward the body's back, and one toward its left
  const front = [-Math.sin(yaw), 0, -Math.cos(yaw)], left = [-Math.cos(yaw), 0, Math.sin(yaw)];
  for (const dir of [front.map((v) => -v), left, [0.6 * left[0] + 0.8 * front[0], 0, 0.6 * left[2] + 0.8 * front[2]]]) {
    const f = Cut.flinch(1000, dir, yaw, 5000);
    const a = Cut.lean(f, 5000, Rig.zero(rig));
    const tilt = Math.hypot(a.torso[1], a.torso[2]);
    assert.ok(Math.abs(tilt - 15) < 1e-9, `capped at 15°: ${tilt}`);
    const moved = neckAt(a).map((v, i) => v - still[i]);
    const along = moved[0] * dir[0] + moved[2] * dir[2];
    assert.ok(along > 0.05, `the chest goes with the blow: ${along}`);
    assert.ok(Math.abs(moved[0] * dir[2] - moved[2] * dir[0]) < 0.25 * along, "and not much sideways");
  }
  // proportional below the cap; fades to nothing by 300 ms
  const f = Cut.flinch(50, left, yaw, 1000);
  const at = (t) => { const a = Cut.lean(f, t, Rig.zero(rig)); return Math.hypot(a.torso[1], a.torso[2]); };
  const big = Cut.flinch(100, left, yaw, 1000);
  const bigAt = Math.hypot(...Cut.lean(big, 1000, Rig.zero(rig)).torso.slice(1));
  assert.ok(at(1000) > 0 && at(1000) < 15 && Math.abs(bigAt - 2 * at(1000)) < 1e-9, "proportional");
  assert.ok(at(1150) < at(1100) && at(1100) < at(1000), "decays");
  assert.equal(at(1300), 0);
  assert.equal(at(2000), 0);
  // nothing absorbed, or no flinch at all, leaves the angles alone
  const a = Rig.zero(rig);
  a.torso[1] = 7;
  assert.equal(Cut.lean(Cut.flinch(0, left, yaw, 0), 10, a).torso[1], 7);
  assert.equal(Cut.lean(null, 10, a).torso[1], 7);
});
