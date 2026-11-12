import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { load } from "./load.mjs";

load(["mat.js", "rig.js", "ik.js"]);
const { Rig, Ik } = window;

// The real anatomy and voxel size, from the fixture the server shares.
const fixture = JSON.parse(fs.readFileSync(new URL("../../tests/fixtures/poses.json", import.meta.url), "utf8"));
const rig = Rig.build(fixture.anatomy, fixture.voxel_mm);
// yaw −π makes the root's rotation the identity: world = body frame
const BODY = { pos: [0, 0, 0], yaw: -Math.PI };
const DEG = Math.PI / 180;
let seed = 7;
const rnd = (a, b) => { seed = (seed * 1664525 + 1013904223) >>> 0; return a + (b - a) * (seed / 4294967296); };

const boneOf = (key) => rig.bones.findIndex((b) => b.joint === key);
// 3×3 rotation (column-major, 9) of bone i from Rig.matrices' output
const rot3 = (m, i) => { const o = 16 * i; return [m[o], m[o + 1], m[o + 2], m[o + 4], m[o + 5], m[o + 6], m[o + 8], m[o + 9], m[o + 10]]; };
const angleBetween = (a, b) => {
  const d = (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / Math.hypot(...a) / Math.hypot(...b);
  return Math.acos(Math.max(-1, Math.min(1, d))) / DEG;
};
// largest angle (degrees) between corresponding columns of two rotations
const rotDiff = (a, b) => Math.max(...[0, 3, 6].map((c) => angleBetween(a.slice(c, c + 3), b.slice(c, c + 3))));
// the joint's local rotation from posed matrices: parentᵀ × bone
function local(m, key) {
  const i = boneOf(key), p = rig.bones[i].parent;
  return Ik.tmul(rot3(m, p), rot3(m, i));
}
// random dofs inside the joint's limits (a margin keeps clear of the edges)
function randomDofs(key) {
  return Float64Array.from(rig.joints[key].dofs.map((d) => rnd(d.lo + 1, d.hi - 1)));
}

// Every joint the motion and the sword drive, on both sides of the body.
const KEYS = ["torso", "neck", "head"];
for (const side of ["left", "right"]) {
  KEYS.push(`${side}-leg`, `${side}-knee`, `${side}-foot`, `upper-${side}-arm`, `lower-${side}-arm`, `${side}-hand`);
}

test("rotation_matches_the_rig_for_every_joint", () => {
  for (const key of KEYS) for (let n = 0; n < 40; n++) {
    const a = Rig.zero(rig);
    a[key] = randomDofs(key);
    const m = Rig.matrices(rig, BODY, a);
    const r = Ik.rotation(rig.joints[key], a[key]);
    assert.ok(rotDiff(r, local(m, key)) < 1e-3, `${key} ${Array.from(a[key])}`);
  }
});

test("dofs_round_trip_through_rig_matrices", () => {
  for (const key of KEYS) {
    const j = rig.joints[key];
    for (let n = 0; n < 200; n++) {
      const a = Rig.zero(rig);
      a[key] = randomDofs(key);
      // a parent turned too, so the joint's frame is not the body's
      const parent = rig.bones[rig.bones[boneOf(key)].parent].joint;
      if (parent) a[parent] = randomDofs(parent);
      const m = Rig.matrices(rig, BODY, a, new Float64Array(16 * rig.bones.length));
      const got = Ik.dofs(j, local(m, key), new Float64Array(j.dofs.length));
      got.forEach((v, k) => assert.ok(Math.abs(v - a[key][k]) < 1e-3, `${key} ${j.dofs[k].name}: ${v} vs ${a[key][k]}`));
    }
  }
});

test("dofs_of_a_two_dof_joint_drop_only_the_missing_turn", () => {
  // a wrist turned also about its own long axis (which it cannot do): the
  // two dofs it has are still found
  for (const key of ["right-hand", "left-foot"]) {
    const j = rig.joints[key];
    for (let n = 0; n < 50; n++) {
      const v = randomDofs(key);
      const r = Ik.mul(Ik.rotation(j, v), Ik.axisAngle([0, 1, 0], rnd(-20, 20) * DEG));
      const got = Ik.dofs(j, r, new Float64Array(2));
      got.forEach((x, k) => assert.ok(Math.abs(x - v[k]) < 1e-6, `${key}: ${x} vs ${v[k]}`));
    }
  }
});

test("aim_points_a_bone_where_asked", () => {
  // the bone's rest direction: from the joint to its child's pivot
  const child = { "left-leg": "left-knee", "right-leg": "right-knee", "upper-left-arm": "lower-left-arm", "upper-right-arm": "lower-right-arm",
    "left-knee": "left-foot", "right-knee": "right-foot", "lower-left-arm": "left-hand", "lower-right-arm": "right-hand",
    "left-foot": null, "right-foot": null, "left-hand": "left-fingers", "right-hand": "right-fingers" };
  const restDir = (key) => {
    const b = rig.bones[boneOf(key)];
    if (b.knee) { const f = rig.parts.find((p) => p.id === key.replace("knee", "foot")).pivot; return f.map((v, k) => v - b.knee[k]); }
    if (key.endsWith("-leg")) return rig.bones.find((x) => x.id === key.replace("leg", "shin")).knee;
    if (child[key] === null) return [0, 0, 1]; // the foot: its toe
    return rig.parts.find((p) => p.id === child[key]).pivot;
  };
  for (const key in child) {
    const j = rig.joints[key], rest = restDir(key);
    for (let n = 0; n < 100; n++) {
      const v = randomDofs(key);
      const R = Ik.rotation(j, v);
      const want = Ik.apply(R, rest);
      if (j.dofs.length === 3) {
        // with the roll: the bone's x axis (a hinge) where asked
        const side = Ik.apply(R, [1, 0, 0]);
        const got = Ik.aim(j, rest, want, new Float64Array(3), [1, 0, 0], side);
        got.forEach((x, k) => assert.ok(Math.abs(x - v[k]) < 1e-3, `${key} ${j.dofs[k].name}: ${x} vs ${v[k]}`));
      } else {
        const got = Ik.aim(j, rest, want, new Float64Array(j.dofs.length));
        assert.ok(angleBetween(Ik.apply(Ik.rotation(j, got), rest), want) < 1e-3, `${key}: ${Array.from(got)} vs ${Array.from(v)}`);
      }
    }
  }
  // out of reach: a 2-dof joint points as near as its limits let it
  const j = rig.joints["right-hand"], g = [0, Math.sin(15 * DEG), Math.cos(15 * DEG)];
  const got = Ik.aim(j, g, [-1, 0, 0], new Float64Array(2));
  got.forEach((x, k) => assert.ok(x >= j.dofs[k].lo - 1e-9 && x <= j.dofs[k].hi + 1e-9, `${x}`));
});

test("two_bone_reaches_the_target_with_the_mid_joint_toward_the_pole", () => {
  const l1 = 0.43, l2 = 0.39;
  for (let n = 0; n < 200; n++) {
    const root = [rnd(-1, 1), rnd(0, 2), rnd(-1, 1)];
    const dir = [rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)], len = Math.hypot(...dir);
    const d = rnd(0.1, 0.81);
    const target = root.map((v, k) => v + (dir[k] / len) * d);
    const pole = [rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)];
    const s = Ik.twoBone(root, target, l1, l2, pole);
    const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    assert.ok(Math.abs(dist(root, s.mid) - l1) < 1e-9 && Math.abs(dist(s.mid, s.end) - l2) < 1e-9);
    assert.ok(dist(s.end, target) < 1e-9, "reaches");
    // the mid joint is on the pole's side of the root-target line
    const u = dir.map((v) => v / len), m = s.mid.map((v, k) => v - root[k]);
    const off = m.map((v, k) => v - u[k] * (m[0] * u[0] + m[1] * u[1] + m[2] * u[2]));
    assert.ok(off[0] * pole[0] + off[1] * pole[1] + off[2] * pole[2] >= -1e-9);
  }
  // too far: straight, toward the target
  const s = Ik.twoBone([0, 0, 0], [0, -2, 0], l1, l2, [0, 0, 1]);
  assert.ok(Math.abs(s.end[1] + (l1 + l2) * Ik.REACH) < 1e-9 && Math.abs(s.end[0]) < 1e-12);
});
