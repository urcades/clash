import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { load } from "./load.mjs";

load(["mat.js", "rig.js", "ik.js", "motion.js", "movement.js"]);
const { Mat, Rig, Move } = window;

// The server's anatomy message, as `anatomy_json()` sends it: `parent` is the
// parent's id (null for the root), pivots in millimetres.
const ROWS = [
  ["head", "neck", [0, 80, 0]], ["neck", "torso", [0, 520, 0]], ["torso", "hips", [0, 90, 0]],
  ["hips", null, [0, 950, 0]],
  ["upper-left-arm", "torso", [225, 470, 0]], ["lower-left-arm", "upper-left-arm", [0, -290, 0]],
  ["left-hand", "lower-left-arm", [0, -260, 0]], ["left-fingers", "left-hand", [0, -100, 0]],
  ["upper-right-arm", "torso", [-225, 470, 0]], ["lower-right-arm", "upper-right-arm", [0, -290, 0]],
  ["right-hand", "lower-right-arm", [0, -260, 0]], ["right-fingers", "right-hand", [0, -100, 0]],
  ["left-leg", "hips", [95, -60, 0]], ["left-foot", "left-leg", [0, -760, 0]],
  ["right-leg", "hips", [-95, -60, 0]], ["right-foot", "right-leg", [0, -760, 0]],
];
const anatomy = ROWS.map(([id, parent, pivot]) => ({ id, parent, pivot }));
const MM = 20;
const rig = Rig.build(anatomy, MM);
const ix = (id) => anatomy.findIndex((p) => p.id === id);
const calm = { pos: [0, 0, 0], yaw: 0, speed: 0, stride: 0, air: false, boost: false };
const mat = (m, i) => m.subarray(16 * i, 16 * i + 16);
const origin = (m, i) => [m[16 * i + 12], m[16 * i + 13], m[16 * i + 14]];
const rotX = (m, i) => Math.atan2(m[16 * i + 6], m[16 * i + 5]);
let seed = 7;
const rnd = (a, b) => { seed = (seed * 1664525 + 1013904223) >>> 0; return a + (b - a) * (seed / 4294967296); };
const randomState = () => ({
  pos: [rnd(-20, 20), rnd(0, 5), rnd(-20, 20)], yaw: rnd(-7, 7), look: { yaw: rnd(-3, 3), pitch: rnd(-1.5, 1.5) },
  speed: rnd(0, 12), stride: rnd(0, 50), air: rnd(0, 1) < 0.3, boost: rnd(0, 1) < 0.3, t: rnd(0, 100), vy: rnd(-9, 9),
});

test("build_orders_parents_first_and_uses_metres", () => {
  assert.equal(rig.parts.length, 16);
  assert.equal(rig.bones.length, 18);
  assert.deepEqual(rig.parts[ix("neck")].pivot, [0, 0.52, 0]);
  assert.equal(rig.parts[ix("hips")].parent, null);
  assert.equal(rig.parts[ix("head")].parent, ix("neck"));
  const seen = new Set();
  for (const i of rig.order) {
    const p = rig.bones[i].parent;
    assert.ok(p === null || seen.has(p));
    seen.add(i);
  }
  assert.equal(seen.size, 18);
});

test("rest_pose_stands_on_the_floor", () => {
  const m = Rig.pose(rig, calm);
  assert.equal(m.length, 18 * 16);
  const foot = origin(m, ix("left-foot"));
  assert.ok(Math.abs(foot[1] - 0.1) < 0.05, `foot y ${foot[1]}`);
  const head = origin(m, ix("head"))[1];
  assert.ok(head > 1.5 && head < 1.75, `head y ${head}`);
});

test("children_stay_attached", () => {
  for (let n = 0; n < 50; n++) {
    const m = Rig.pose(rig, randomState());
    rig.bones.forEach((b, i) => {
      if (b.parent === null) return;
      const at = b.knee || rig.parts[i].pivot; // a shin turns about its knee
      const want = Mat.transformPoint(mat(m, b.parent), at);
      const got = b.knee ? Mat.transformPoint(mat(m, i), b.knee) : origin(m, i);
      for (let k = 0; k < 3; k++) assert.ok(Math.abs(want[k] - got[k]) < 1e-4, `${b.id} axis ${k}`);
    });
  }
});

test("yaw_turns_the_body", () => {
  const at = (yaw) => origin(Rig.pose(rig, { ...calm, yaw }), ix("upper-left-arm"));
  // Yaw 0 faces -z, so the body's left (+x in the anatomy) is world -x.
  const a = at(0);
  assert.ok(Math.abs(a[0] + 0.225) < 1e-5 && Math.abs(a[2]) < 1e-5, `at ${a}`);
  // A positive yaw turns left: the front goes from -z to -x, the left arm from -x to +z.
  const b = at(Math.PI / 2);
  assert.ok(Math.abs(b[0]) < 1e-5 && Math.abs(b[2] - 0.225) < 1e-5, `at ${b}`);
  assert.ok(Math.abs(b[1] - a[1]) < 1e-5);
});

test("body_faces_where_it_moves", () => {
  const floor = { hits: (p) => p[1] < 0, autohop: true };
  for (const yaw of [0, 0.7, Math.PI / 2, 2.5, -1.2, 4]) {
    const s = Move.make([0, 0, 0]);
    for (let t = 0; t < 1000; t += Move.C.TICK * 1000) {
      Move.advance(s, Move.C.TICK * 1000, () => ({ yaw, fwd: 1, side: 0, jump: false, boost: null }), floor);
    }
    const len = Math.hypot(s.p[0], s.p[2]);
    assert.ok(len > 1, `moved ${len}`);
    const root = Rig.pose(rig, { ...calm, yaw }).subarray(16 * ix("hips"), 16 * ix("hips") + 16);
    const o = Mat.transformPoint(root, [0, 0, 0]);
    const f = Mat.transformPoint(root, [0, 0, 1]);
    assert.ok(Math.abs(f[0] - o[0] - s.p[0] / len) < 1e-3, `yaw ${yaw} x`);
    assert.ok(Math.abs(f[2] - o[2] - s.p[2] / len) < 1e-3, `yaw ${yaw} z`);
  }
});

test("build_rejects_an_unknown_parent", () => {
  assert.throws(() => Rig.build([{ id: "arm", parent: "nope", pivot: [0, 0, 0] }]), /arm/);
});

test("pitch_looks_up", () => {
  const m = Rig.pose(rig, { ...calm, look: { yaw: 0, pitch: 0.5 } });
  const fwd = Mat.transformPoint(mat(m, ix("head")), [0, 0, 1]);
  const o = origin(m, ix("head"));
  assert.ok(fwd[1] - o[1] > 0.4, "forward vector of the head points up");
});

test("legs_alternate", () => {
  // at the point of the stride where the left thigh is furthest ahead of
  // the right
  const L = Motion.cycle(8);
  let m = null, best = -Infinity;
  for (let st = 0; st < L; st += L / 60) {
    const p = Rig.pose(rig, { ...calm, speed: 8, stride: st }), d = rotX(p, ix("left-leg")) - rotX(p, ix("right-leg"));
    if (Math.abs(d) > best) { best = Math.abs(d); m = p; }
  }
  const l = rotX(m, ix("left-leg")), r = rotX(m, ix("right-leg"));
  assert.ok(Math.abs(l) > 0.15 && Math.abs(r) > 0.15 && Math.abs(l - r) > 0.8, `${l} ${r}`);
  assert.ok(Math.sign(l) === -Math.sign(r), `${l} ${r}`);
  const arm = rotX(m, ix("upper-left-arm"));
  assert.ok(Math.sign(arm) === -Math.sign(l), "arm swings against its leg");
});

test("all_matrices_are_finite", () => {
  for (let n = 0; n < 500; n++) {
    const m = Rig.pose(rig, randomState());
    for (const v of m) assert.ok(Number.isFinite(v));
  }
});

// --- joints, limits, matrices, the virtual knee ---

const DEG = Math.PI / 180;
const close = (a, b, eps, what) => {
  for (let k = 0; k < 3; k++) assert.ok(Math.abs(a[k] - b[k]) < eps, `${what}: ${a} vs ${b}`);
};
const root = { pos: [0, 0, 0], yaw: 0 };
const shin = (side) => rig.bones.findIndex((b) => b.id === `${side}-shin`);
// Every joint key with its dof list, from the rig's own table.
const joints = () => Object.entries(rig.joints);
const dof = (key, name) => rig.joints[key].dofs.findIndex((d) => d.name === name);
const randomAngles = () => {
  const a = Rig.zero(rig);
  for (const [key, j] of joints()) j.dofs.forEach((d, k) => { a[key][k] = rnd(d.lo, d.hi); });
  return a;
};
// Body-space rest origin of each part: the sum of the pivots from the root.
const restOrigin = (i) => {
  const p = rig.parts[i];
  const up = p.parent === null ? [0, 0, 0] : restOrigin(p.parent);
  return [up[0] + p.pivot[0], up[1] + p.pivot[1], up[2] + p.pivot[2]];
};

test("joint_table_has_the_required_limits", () => {
  const lim = (key, name) => { const d = rig.joints[key].dofs[dof(key, name)]; return [d.lo, d.hi]; };
  assert.deepEqual(lim("torso", "twist"), [-35, 35]);
  assert.deepEqual(lim("torso", "bend"), [-15, 30]);
  assert.deepEqual(lim("torso", "side"), [-15, 15]);
  assert.deepEqual(lim("neck", "yaw"), [-25, 25]);
  assert.deepEqual(lim("neck", "pitch"), [-15, 20]);
  assert.deepEqual(lim("head", "yaw"), [-45, 45]);
  assert.deepEqual(lim("head", "pitch"), [-30, 30]);
  for (const side of ["left", "right"]) {
    assert.deepEqual(lim(`upper-${side}-arm`, "flex"), [-60, 170]);
    assert.deepEqual(lim(`upper-${side}-arm`, "abd"), [-30, 150]);
    assert.deepEqual(lim(`upper-${side}-arm`, "twist"), [-60, 60]);
    assert.deepEqual(lim(`lower-${side}-arm`, "bend"), [0, 145]);
    assert.deepEqual(lim(`${side}-hand`, "flex"), [-50, 50]);
    assert.deepEqual(lim(`${side}-hand`, "dev"), [-20, 20]);
    assert.deepEqual(lim(`${side}-fingers`, "curl"), [0, 90]);
    assert.deepEqual(lim(`${side}-leg`, "flex"), [-20, 110]);
    assert.deepEqual(lim(`${side}-leg`, "abd"), [-10, 45]);
    assert.deepEqual(lim(`${side}-leg`, "twist"), [-30, 30]);
    assert.deepEqual(lim(`${side}-knee`, "bend"), [0, 140]);
    assert.deepEqual(lim(`${side}-foot`, "pitch"), [-35, 25]);
    assert.deepEqual(lim(`${side}-foot`, "roll"), [-10, 10]);
  }
  assert.equal(rig.joints.hips, undefined, "the root has no joint");
});

test("clamp_holds_every_axis_to_its_limits", () => {
  const a = Rig.zero(rig);
  for (const [key, j] of joints()) j.dofs.forEach((_, k) => { a[key][k] = -1000; });
  Rig.clamp(rig, a);
  for (const [key, j] of joints()) j.dofs.forEach((d, k) => assert.equal(a[key][k], d.lo, `${key} ${d.name}`));
  assert.equal(a["lower-left-arm"][0], 0, "elbow never negative");
  assert.equal(a["left-knee"][0], 0, "knee never negative");
  assert.equal(a["upper-right-arm"][dof("upper-right-arm", "abd")], -30, "the shoulder adducts 30° at most");
  for (const [key, j] of joints()) j.dofs.forEach((_, k) => { a[key][k] = 1000; });
  Rig.clamp(rig, a);
  for (const [key, j] of joints()) j.dofs.forEach((d, k) => assert.equal(a[key][k], d.hi, `${key} ${d.name}`));
  // in-limit values pass through
  const b = randomAngles(), c = JSON.parse(JSON.stringify(b, (k, v) => (ArrayBuffer.isView(v) ? Array.from(v) : v)));
  Rig.clamp(rig, b);
  for (const [key] of joints()) assert.deepEqual(Array.from(b[key]), c[key]);
});

test("knee_sits_52_percent_down_the_leg_on_a_voxel_boundary", () => {
  for (const side of ["left", "right"]) {
    const leg = rig.parts[ix(`${side}-leg`)], foot = rig.parts[ix(`${side}-foot`)];
    const k = rig.bones[shin(side)].knee;
    const cells = (k[1] * 1000) / MM;
    assert.ok(Math.abs(cells + 0.5 - Math.round(cells + 0.5)) < 1e-9, `knee y ${k[1]} is on a boundary`);
    assert.ok(Math.abs(k[1] - 0.52 * foot.pivot[1]) <= MM / 2000 + 1e-9, `knee y ${k[1]}`);
    assert.equal(rig.bones[shin(side)].part, ix(`${side}-leg`));
    assert.equal(rig.bones[ix(`${side}-foot`)].parent, shin(side), "the foot hangs from the shin");
    assert.ok(leg);
  }
  assert.equal(shin("left"), 16);
  assert.equal(shin("right"), 17);
});

test("zero_angles_reproduce_the_rest_pose", () => {
  for (const r of [root, { pos: [1, 2, -3], yaw: 0.8 }]) {
    const m = Rig.matrices(rig, r, Rig.zero(rig));
    assert.equal(m.length, 18 * 16);
    const body = Mat.multiply(Mat.translate(...r.pos), Mat.rotateY(r.yaw + Math.PI));
    rig.parts.forEach((p, i) => {
      const want = Mat.multiply(body, Mat.translate(...restOrigin(i)));
      for (let k = 0; k < 16; k++) assert.ok(Math.abs(m[16 * i + k] - want[k]) < 1e-5, `${p.id} [${k}]`);
    });
    for (const side of ["left", "right"]) {
      for (let k = 0; k < 16; k++) assert.ok(Math.abs(m[16 * shin(side) + k] - m[16 * ix(`${side}-leg`) + k]) < 1e-6);
    }
  }
});

test("bones_stay_attached_under_any_in_limit_angles", () => {
  for (let n = 0; n < 100; n++) {
    const r = { pos: [rnd(-5, 5), rnd(0, 2), rnd(-5, 5)], yaw: rnd(-7, 7) };
    const m = Rig.matrices(rig, r, randomAngles());
    rig.bones.forEach((b, i) => {
      if (b.parent === null) return;
      if (b.knee) {
        // the shin turns about the knee point inside its leg
        close(Mat.transformPoint(mat(m, i), b.knee), Mat.transformPoint(mat(m, b.parent), b.knee), 1e-4, b.id);
      } else {
        close(origin(m, i), Mat.transformPoint(mat(m, b.parent), rig.parts[i].pivot), 1e-4, b.id);
      }
    });
  }
});

// Body-frame position (yaw 0, so body +z is world -z and body +x world -x).
const bodyPoint = (m, i) => { const o = origin(m, i); return [-o[0], o[1], -o[2]]; };

test("elbow_bends_forward", () => {
  const a = Rig.zero(rig);
  a["lower-left-arm"][0] = 90;
  const rest = Rig.matrices(rig, root, Rig.zero(rig)), bent = Rig.matrices(rig, root, a);
  const hand0 = bodyPoint(rest, ix("left-hand")), hand = bodyPoint(bent, ix("left-hand"));
  const elbow = bodyPoint(bent, ix("lower-left-arm"));
  assert.ok(hand[2] - hand0[2] > 0.2, `hand moves forward: ${hand0} -> ${hand}`);
  assert.ok(hand[1] - hand0[1] > 0.2, "and up");
  const len = (p) => Math.hypot(p[0] - elbow[0], p[1] - elbow[1], p[2] - elbow[2]);
  assert.ok(Math.abs(len(hand) - len(hand0)) < 1e-5);
});

test("knee_bends_backward", () => {
  const a = Rig.zero(rig);
  a["left-knee"][0] = 90;
  const rest = Rig.matrices(rig, root, Rig.zero(rig)), bent = Rig.matrices(rig, root, a);
  const foot0 = bodyPoint(rest, ix("left-foot")), foot = bodyPoint(bent, ix("left-foot"));
  assert.ok(foot0[2] - foot[2] > 0.2, `foot moves back: ${foot0} -> ${foot}`);
  assert.ok(foot[1] - foot0[1] > 0.2, "and up");
  close(bodyPoint(bent, ix("left-leg")), bodyPoint(rest, ix("left-leg")), 1e-6, "thigh origin");
  for (let k = 0; k < 16; k++) assert.equal(bent[16 * ix("left-leg") + k], rest[16 * ix("left-leg") + k]);
});

test("positive_angles_follow_the_stated_directions", () => {
  const moved = (key, name, deg, part) => {
    const a = Rig.zero(rig);
    a[key][dof(key, name)] = deg;
    const p0 = bodyPoint(Rig.matrices(rig, root, Rig.zero(rig)), ix(part));
    const p1 = bodyPoint(Rig.matrices(rig, root, a), ix(part));
    return [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
  };
  assert.ok(moved("upper-left-arm", "flex", 60, "left-hand")[2] > 0.1, "shoulder flexion raises forward");
  assert.ok(moved("upper-left-arm", "abd", 60, "left-hand")[0] > 0.1, "left abduction goes to +x (its outside)");
  assert.ok(moved("upper-right-arm", "abd", 60, "right-hand")[0] < -0.1, "right abduction goes to -x");
  assert.ok(moved("left-leg", "flex", 60, "left-foot")[2] > 0.1, "hip flexion lifts the leg forward");
  assert.ok(moved("torso", "bend", 30, "head")[2] > 0.05, "waist bend leans forward");
  assert.ok(moved("torso", "twist", 30, "upper-left-arm")[2] < -0.05, "positive twist turns left: the left shoulder goes back");
  // pitch: positive looks up, so a point in front of the face rises
  const a = Rig.zero(rig);
  a.head[dof("head", "pitch")] = 30;
  const m = Rig.matrices(rig, root, a);
  const ahead = Mat.transformPoint(mat(m, ix("head")), [0, 0, 1]);
  assert.ok(ahead[1] - origin(m, ix("head"))[1] > 0.4);
});

test("skin_describes_bones_radii_and_knee_splits_in_voxels", () => {
  const s = Rig.skin(rig, MM);
  assert.equal(s.parent.length, 18);
  assert.equal(s.parent[ix("hips")], -1);
  assert.equal(s.parent[ix("left-foot")], shin("left"));
  assert.equal(s.parent[shin("left")], ix("left-leg"));
  assert.equal(s.radius[ix("torso")], 100 / MM);
  assert.equal(s.radius[ix("left-leg")], 80 / MM);
  assert.equal(s.radius[shin("right")], 60 / MM);
  assert.equal(s.radius[ix("left-fingers")], 20 / MM);
  assert.deepEqual(s.splits.map((sp) => [sp.part, sp.bone]), [[ix("left-leg"), 16], [ix("right-leg"), 17]]);
  for (const sp of s.splits) assert.equal(sp.below, (rig.bones[sp.bone].knee[1] * 1000) / MM);
});

// The voxel shader's skinning (render.js), on the CPU: a cell in bone b1's
// frame, blended with bone b2 by w, needs the cell moved into b2's frame.
const skinned = (m, rest, b1, b2, w, local) => {
  const p1 = Mat.transformPoint(mat(m, b1), local);
  const shifted = [0, 1, 2].map((k) => local[k] + rest[3 * b1 + k] - rest[3 * b2 + k]);
  const p2 = Mat.transformPoint(mat(m, b2), shifted);
  return p1.map((v, k) => v * (1 - w) + p2[k] * w);
};

test("rest_origins_let_blended_voxels_keep_their_rest_place", () => {
  const rest = Rig.rest(rig);
  assert.equal(rest.length, 3 * 18);
  rig.parts.forEach((_, i) => close(Array.from(rest.subarray(3 * i, 3 * i + 3)), restOrigin(i), 1e-6, rig.parts[i].id));
  close(Array.from(rest.subarray(3 * 16, 3 * 16 + 3)), restOrigin(ix("left-leg")), 1e-6, "shin");
  // at rest, any blend leaves a voxel where it was
  const m = Rig.matrices(rig, { pos: [1, 0, 2], yaw: 0.4 }, Rig.zero(rig));
  const local = [0.03, -0.05, 0.015];
  const want = Mat.transformPoint(mat(m, ix("upper-left-arm")), local);
  close(skinned(m, rest, ix("upper-left-arm"), ix("torso"), 0.4, local), want, 1e-6, "arm voxel blended toward torso");
  // bent, a voxel on the cut lands halfway between where each bone puts it
  const a = Rig.zero(rig);
  a["lower-left-arm"][0] = 90;
  const bent = Rig.matrices(rig, root, a);
  const atCut = [0, 0, 0]; // the elbow pivot, in the forearm's frame
  close(skinned(bent, rest, ix("lower-left-arm"), ix("upper-left-arm"), 0.5, atCut), origin(bent, ix("lower-left-arm")), 1e-6, "pivot stays");
  // off the axis: a voxel 3 cells below the elbow, weight w toward the upper
  // arm, lands on the weighted mix of where each bone alone would carry it
  const below = [0, -3 * MM / 1000, 0], w = 0.3;
  const lower = Mat.transformPoint(mat(bent, ix("lower-left-arm")), below);
  const inBody = restOrigin(ix("lower-left-arm")).map((v, k) => v + below[k]);
  const upperFrame = inBody.map((v, k) => v - restOrigin(ix("upper-left-arm"))[k]);
  const upper = Mat.transformPoint(mat(bent, ix("upper-left-arm")), upperFrame);
  close(skinned(bent, rest, ix("lower-left-arm"), ix("upper-left-arm"), w, below),
    lower.map((v, k) => (1 - w) * v + w * upper[k]), 1e-5, "off-axis blend");
  assert.ok(Math.hypot(...lower.map((v, k) => v - upper[k])) > 0.05, "the two bones disagree here");
});

// --- the contract with the server's port (game/src/rig.rs) ---

const fixture = () => JSON.parse(fs.readFileSync(new URL("../../tests/fixtures/poses.json", import.meta.url), "utf8"));

test("matches_the_server_limits_and_knee", () => {
  const fx = fixture();
  const srv = Rig.build(fx.anatomy, fx.voxel_mm);
  // every dof's limits, in the server's joint order then dof order
  const got = fx.joint_order.flatMap(([key]) => srv.joints[key].dofs.map((d) => [d.lo, d.hi]));
  assert.equal(fx.limits.length, 35);
  assert.deepEqual(got, fx.limits);
  // the part-local y, in cells, below which a leg voxel follows its shin
  const splits = Rig.skin(srv, fx.voxel_mm).splits;
  assert.equal(splits.length, 2);
  for (const sp of splits) {
    const side = srv.parts[sp.part].id.replace("-leg", "");
    assert.equal(sp.below, fx.knee_below[side], side);
  }
});

test("matches_the_server_rig", () => {
  const fx = fixture();
  const srv = Rig.build(fx.anatomy, fx.voxel_mm);
  // the server lists a pose's angles joint by joint in this order
  assert.equal(fx.joint_order.length, Object.keys(srv.joints).length);
  for (const [key, count] of fx.joint_order) assert.equal(srv.joints[key].dofs.length, count, key);
  const worst = [0, 0]; // translation (mm), rotation
  let tilted = 0;
  for (const { pose, matrices } of fx.cases) {
    assert.equal(pose.length, 42);
    // pos mm, yaw mrad, lift mm, pitch and roll mrad, then the angles
    const root = { pos: pose.slice(0, 3).map((v) => v / 1000), yaw: pose[3] / 1000, pitch: pose[5] / 1000, roll: pose[6] / 1000 };
    if (pose[5] && pose[6]) tilted++;
    const a = Rig.zero(srv);
    a.lift = pose[4] / 1000;
    let n = 7;
    for (const [key, count] of fx.joint_order) for (let k = 0; k < count; k++) a[key][k] = pose[n++] / 100;
    const m = Rig.matrices(srv, root, a);
    assert.equal(matrices.length, srv.bones.length);
    matrices.forEach((want, b) => want.forEach((w, e) => {
      const translation = e >= 12 && e < 15;
      const got = translation ? m[16 * b + e] * 1000 : m[16 * b + e];
      const err = Math.abs(got - w);
      worst[translation ? 0 : 1] = Math.max(worst[translation ? 0 : 1], err);
      assert.ok(err <= (translation ? 0.02 : 1e-4), `pose ${pose.slice(0, 5)}: bone ${srv.bones[b].id} [${e}] ${got} vs ${w}`);
    }));
  }
  assert.ok(tilted >= 2, "the fixture holds tilted poses");
  console.log(`rig contract: largest difference ${worst[0]} mm (translation), ${worst[1]} (rotation)`);
});

test("root_tilts_by_pitch_then_roll", () => {
  // the root is T(pos + lift) · Ry(yaw + π) · Rx(pitch) · Rz(roll)
  const r = { pos: [1, 0.2, -3], yaw: 0.8, pitch: 0.5, roll: -0.3 };
  const a = Rig.zero(rig);
  a.lift = 0.05;
  const m = Rig.matrices(rig, r, a);
  const want = Mat.multiply(
    Mat.multiply(Mat.multiply(Mat.translate(1, 0.25, -3), Mat.rotateY(0.8 + Math.PI)), Mat.rotateX(0.5)),
    Mat.rotateZ(-0.3));
  const hips = rig.bones.findIndex((b) => b.parent === null);
  const p = rig.parts[hips].pivot;
  const at = Mat.multiply(want, Mat.translate(p[0], p[1], p[2]));
  for (let e = 0; e < 16; e++) assert.ok(Math.abs(m[16 * hips + e] - at[e]) < 1e-5, `element ${e}: ${m[16 * hips + e]} vs ${at[e]}`);
  // with no pitch or roll given, the root is upright, as before
  const upright = Rig.matrices(rig, { pos: r.pos, yaw: r.yaw }, a);
  const zero = Rig.matrices(rig, { ...r, pitch: 0, roll: 0 }, a);
  assert.deepEqual(Array.from(upright), Array.from(zero));
});
