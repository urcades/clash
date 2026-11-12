import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

load(["mat.js", "rig.js", "movement.js"]);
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
const rig = Rig.build(anatomy);
const ix = (id) => anatomy.findIndex((p) => p.id === id);
const calm = { pos: [0, 0, 0], yaw: 0, pitch: 0, speed: 0, stride: 0, air: false, boost: false };
const mat = (m, i) => m.subarray(16 * i, 16 * i + 16);
const origin = (m, i) => [m[16 * i + 12], m[16 * i + 13], m[16 * i + 14]];
const rotX = (m, i) => Math.atan2(m[16 * i + 6], m[16 * i + 5]);
let seed = 7;
const rnd = (a, b) => { seed = (seed * 1664525 + 1013904223) >>> 0; return a + (b - a) * (seed / 4294967296); };
const randomState = () => ({
  pos: [rnd(-20, 20), rnd(0, 5), rnd(-20, 20)], yaw: rnd(-7, 7), pitch: rnd(-1.5, 1.5),
  speed: rnd(0, 12), stride: rnd(0, 50), air: rnd(0, 1) < 0.3, boost: rnd(0, 1) < 0.3,
});

test("build_orders_parents_first_and_uses_metres", () => {
  assert.equal(rig.parts.length, 16);
  assert.deepEqual(rig.parts[ix("neck")].pivot, [0, 0.52, 0]);
  assert.equal(rig.parts[ix("hips")].parent, null);
  assert.equal(rig.parts[ix("head")].parent, ix("neck"));
  const seen = new Set();
  for (const i of rig.order) {
    const p = rig.parts[i].parent;
    assert.ok(p === null || seen.has(p));
    seen.add(i);
  }
  assert.equal(seen.size, 16);
});

test("rest_pose_stands_on_the_floor", () => {
  const m = Rig.pose(rig, calm);
  assert.equal(m.length, 256);
  const foot = origin(m, ix("left-foot"));
  assert.ok(Math.abs(foot[1] - 0.1) < 0.05, `foot y ${foot[1]}`);
  const head = origin(m, ix("head"))[1];
  assert.ok(head > 1.5 && head < 1.75, `head y ${head}`);
});

test("children_stay_attached", () => {
  for (let n = 0; n < 50; n++) {
    const m = Rig.pose(rig, randomState());
    rig.parts.forEach((p, i) => {
      if (p.parent === null) return;
      const want = Mat.transformPoint(mat(m, p.parent), p.pivot);
      const got = origin(m, i);
      for (let k = 0; k < 3; k++) assert.ok(Math.abs(want[k] - got[k]) < 1e-4, `${p.id} axis ${k}`);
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
  const m = Rig.pose(rig, { ...calm, pitch: 0.5 });
  const fwd = Mat.transformPoint(mat(m, ix("head")), [0, 0, 1]);
  const o = origin(m, ix("head"));
  assert.ok(fwd[1] - o[1] > 0.4, "forward vector of the head points up");
});

test("legs_alternate", () => {
  const m = Rig.pose(rig, { ...calm, speed: 8, stride: 0.45 });
  const l = rotX(m, ix("left-leg")), r = rotX(m, ix("right-leg"));
  assert.ok(Math.abs(l) > 0.3 && Math.abs(r) > 0.3);
  assert.ok(Math.sign(l) === -Math.sign(r), `${l} ${r}`);
  const arm = rotX(m, ix("upper-left-arm"));
  assert.ok(Math.sign(arm) === -Math.sign(l), "arm swings against its leg");
});

test("all_matrices_are_finite", () => {
  for (let n = 0; n < 200; n++) {
    const m = Rig.pose(rig, randomState());
    for (const v of m) assert.ok(Number.isFinite(v));
  }
});
