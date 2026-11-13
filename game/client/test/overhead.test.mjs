import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

load(["mat.js", "overhead.js", "hud.js"]);
const { Mat, Overhead, Hud } = window;
const DEG = Math.PI / 180;
const K = Overhead.DEFAULTS;
const UP = [0, 1, 0];
const near = (a, b, eps, what) => assert.ok(Math.abs(a - b) <= eps, `${what}: ${a} vs ${b}`);

// The overhead camera's view-projection for `focus`, a view w × h px.
function camera(focus, w = 1920, h = 1080) {
  const proj = Mat.perspective(K.over_fov_deg * DEG, w / h, 1, 200);
  return Mat.multiply(proj, Mat.lookAt(Overhead.eye(focus, K), focus, UP));
}
// A world point's pixel (CSS px from the top-left corner).
function pixel(vp, p, w = 1920, h = 1080) {
  const c = Mat.transformPoint(vp, p);
  return { x: (c[0] + 1) * w / 2, y: (1 - c[1]) * h / 2, known: true };
}

test("the eye sits south of and above the focus at the pitch and distance", () => {
  const e = Overhead.eye([0, 1, 0], K);
  near(e[0], 0, 1e-6, "x");
  near(e[1], 1 + 22 * Math.sin(50 * DEG), 1e-6, "y");
  near(e[2], 22 * Math.cos(50 * DEG), 1e-6, "z");
});

test("a standing character is about a tenth of the screen tall", () => {
  const vp = camera([0, 1, 0]);
  const tall = pixel(vp, [0, 0, 0]).y - pixel(vp, [0, 1.8, 0]).y;
  assert.ok(tall >= 85 && tall <= 125, `height ${tall} px`);
});

test("screen up is north", () => {
  const vp = camera([0, 1, 0]);
  const o = pixel(vp, [0, 0, 0]), n = pixel(vp, [0, 0, -1]), e = pixel(vp, [1, 0, 0]);
  assert.ok(n.y < o.y, "−z is up the screen");
  near(n.x, o.x, 1e-3, "straight up");
  assert.ok(e.x > o.x, "+x is to the right");
  near(e.y, o.y, 1e-3, "level");
});

test("the ray through a projected point returns to it", () => {
  const focus = [2, 1, -3], vp = camera(focus), inv = Mat.invert(vp);
  for (const p of [[0, 0, 0], [2, 0, -3], [5, 0, -6], [-4, 0, 1.5]]) {
    const ray = Overhead.ray(pixel(vp, p), inv, 1920, 1080);
    near(Math.hypot(...ray.dir), 1, 1e-9, "unit");
    const at = Overhead.floorPoint(ray);
    assert.ok(Math.hypot(at[0] - p[0], at[1], at[2] - p[2]) < 1e-3, `${at} vs ${p}`);
  }
});

test("no ray without a known cursor", () => {
  const inv = Mat.invert(camera([0, 1, 0]));
  assert.equal(Overhead.ray({ x: 960, y: 540, known: false }, inv, 1920, 1080), null);
  assert.equal(Overhead.ray(null, inv, 1920, 1080), null);
  assert.equal(Overhead.ray({ x: 960, y: 540, known: true }, null, 1920, 1080), null, "no camera yet");
  assert.equal(Overhead.floorPoint(null), null);
  assert.equal(Overhead.floorPoint({ from: [0, 5, 0], dir: [0, 1, 0] }), null, "rising");
  assert.equal(Overhead.floorPoint({ from: [0, 5, 0], dir: [1, 0, 0] }), null, "level");
});

test("the cursor yaw faces the point; a point at the feet keeps the yaw", () => {
  near(Overhead.cursorYaw([0, 0, 0], [0, 0, -3], 1), 0, 1e-12, "north");
  near(Overhead.cursorYaw([0, 0, 0], [-3, 0, 0], 1), Math.PI / 2, 1e-12, "west is the left turn");
  near(Math.abs(Overhead.cursorYaw([2, 0, 2], [2, 0, 5], 1)), Math.PI, 1e-12, "south");
  assert.equal(Overhead.cursorYaw([0, 0, 0], [0.1, 0, 0.1], 1.25), 1.25, "within 0.2 m");
  assert.equal(Overhead.cursorYaw([0, 0, 0], [0, 0, 0], 1.25), 1.25, "on the feet");
  assert.equal(Overhead.cursorYaw([0, 0, 0], null, 1.25), 1.25, "no point");
});

test("the turn is limited and takes the short way", () => {
  const step = 540 * DEG * 0.01;
  const a = Overhead.turn(3.0, -3.0, K, 0.01);
  near(a, 3.0 + step, 1e-12, "up through π, not down through 0");
  const b = Overhead.turn(3.1, -3.0, K, 0.01);
  near(b, 3.1 + step - 2 * Math.PI, 1e-12, "wrapped past π");
  assert.ok(b >= -Math.PI && b <= Math.PI);
  near(Overhead.turn(0, 0.05, K, 0.01), 0.05, 1e-12, "a small turn arrives");
  assert.equal(Overhead.turn(0.5, NaN, K, 0.01), 0.5, "no target: no turn");
});

test("the focus leans toward the cursor by at most over_lean and eases", () => {
  // first: the target at once, 1 m above the floor, leaning LEAN_SHARE of
  // the cursor's offset, at most 1 m
  near(Overhead.LEAN_SHARE, 0.15, 1e-12, "the share");
  const f0 = Overhead.focus(null, [0, 0, 0], [0, 0, -5], K, 0.016);
  assert.deepEqual(f0.map((v) => +v.toFixed(9)), [0, 1, -0.75], "15 % of 5 m");
  const far = Overhead.focus(null, [0, 0, 0], [0, 0, -10], K, 0.016);
  assert.deepEqual(far.map((v) => +v.toFixed(9)), [0, 1, -1], "15 % of 10 m is past the 1 m limit");
  const short = Overhead.focus(null, [1, 0.4, 1], [1.3, 0, 1.4], K, 0.016);
  assert.deepEqual(short.map((v) => +v.toFixed(9)), [1.045, 1, 1.06], "a near cursor: 15 % of the way to it");
  assert.deepEqual(Overhead.focus(null, [2, 0, 3], null, K, 0.016), [2, 1, 3], "no cursor: no lean");
  // then eased: 1 − e^(−8 dt) of the way
  const f1 = Overhead.focus([0, 1, 0], [4, 0, 0], null, K, 0.1);
  near(f1[0], 4 * (1 - Math.exp(-0.8)), 1e-12, "eased x");
  near(f1[1], 1, 1e-12, "y");
  let f = [0, 1, 0];
  for (let k = 0; k < 20; k++) f = Overhead.focus(f, [4, 0, 0], null, K, 1 / 60);
  assert.ok(4 - f[0] < 0.4, `caught up within a third of a second: ${f[0]}`);
});

test("keys are read in the body's frame", () => {
  const ax = (fwd, side, yaw) => { const a = Overhead.axes(fwd, side, yaw); return { fwd: +a.fwd.toFixed(9) + 0, side: +a.side.toFixed(9) + 0 }; };
  assert.deepEqual(ax(1, 0, 0), { fwd: 1, side: 0 });
  assert.deepEqual(ax(1, 0, Math.PI), { fwd: -1, side: 0 }, "W facing down the screen is back");
  assert.deepEqual(ax(0, -1, Math.PI), { fwd: 0, side: 1 }, "A facing the camera is the body's right");
  assert.deepEqual(ax(0, 1, Math.PI / 2), { fwd: -1, side: 0 }, "D facing screen-left is back");
  assert.deepEqual(ax(0, 0, 1), { fwd: 0, side: 0 });
  const d = Overhead.axes(1, 1, Math.PI / 4);
  assert.ok(Math.abs(d.fwd) <= 1 && Math.abs(d.side) <= 1, "each in [−1, 1]");
});

test("near ties keep the last choice; a clear axis wins", () => {
  const s = (fwd, side, last = null) => Overhead.snapAxes({ fwd, side }, last);
  assert.deepEqual(s(0.9, 0.2), { fwd: 1, side: 0 }, "clear forward");
  assert.deepEqual(s(-0.1, -0.95), { fwd: 0, side: -1 }, "clear left");
  assert.deepEqual(s(0.9, 0.5), { fwd: 1, side: 1 }, "a real diagonal keeps both");
  assert.deepEqual(s(0, 0), { fwd: 0, side: 0 });
  assert.deepEqual(s(0, 0, { fwd: 1, side: 0 }), { fwd: 0, side: 0 }, "no input: nothing, whatever came last");
  // near a tie (within 0.15) the last pick holds; outside it the axis decides
  assert.deepEqual(s(0.72, 0.65, { fwd: 0, side: 1 }), { fwd: 0, side: 1 });
  assert.deepEqual(s(0.65, 0.72, { fwd: 1, side: 0 }), { fwd: 1, side: 0 });
  assert.deepEqual(s(0.9, 0.3, { fwd: 0, side: 1 }), { fwd: 1, side: 0 });
  // circling: the pick does not flicker across the diagonal
  let last = null;
  const picks = [];
  for (let deg = 30; deg <= 60; deg += 2) {
    last = s(Math.cos(deg * DEG), Math.sin(deg * DEG), last);
    picks.push(`${last.fwd},${last.side}`);
  }
  assert.ok(picks.every((p, k) => k === 0 || p === picks[k - 1] || picks.slice(k).every((q) => q === p)), `changes once at most: ${picks}`);
});

test("a wall between the eye and the focus is hidden, the far one is not", () => {
  const focus = [0, 1, 0], eye = Overhead.eye(focus, K);
  assert.equal(Overhead.hides({ axis: "z", at: 12 }, eye, focus), true, "the near (south) wall");
  assert.equal(Overhead.hides({ axis: "z", at: -12 }, eye, focus), false, "the far wall");
  assert.equal(Overhead.hides({ axis: "x", at: 12 }, eye, focus), false, "side walls");
  assert.equal(Overhead.hides({ axis: "x", at: -12 }, eye, focus), false);
});

// Review focus 1: the cursor has never moved, or left: the heading holds
// and nothing is NaN.
test("a cursor never seen keeps the heading, centres the camera and gives no NaN", () => {
  const vp = camera([0, 1, 0]), inv = Mat.invert(vp);
  let yaw = 2.2, focus = null;
  for (const cursor of [{ x: 0, y: 0, known: false }, { x: 400, y: 300, known: false }]) {
    const ray = Overhead.ray(cursor, inv, 1920, 1080), floor = Overhead.floorPoint(ray);
    const target = Overhead.cursorYaw([0, 0, -4], floor, yaw);
    yaw = Overhead.turn(yaw, target, K, 0.016);
    focus = Overhead.focus(focus, [0, 0, -4], floor, K, 0.016);
  }
  assert.equal(yaw, 2.2);
  assert.deepEqual(focus, [0, 1, -4]);
  assert.ok(Overhead.eye(focus, K).every(Number.isFinite));
});

// Review focus 2: the cursor on the character's own feet: the body keeps
// its yaw rather than spinning.
test("a cursor on the feet does not spin the body", () => {
  const feet = [1, 0, -2], vp = camera([1, 1, -2]), inv = Mat.invert(vp);
  let yaw = -0.7;
  for (const p of [[1, 0, -2], [1.05, 0, -2.1], [0.9, 0, -1.9], [1.1, 0, -2.12]]) {
    const floor = Overhead.floorPoint(Overhead.ray(pixel(vp, p), inv, 1920, 1080));
    yaw = Overhead.turn(yaw, Overhead.cursorYaw(feet, floor, yaw), K, 0.016);
  }
  assert.equal(yaw, -0.7);
});

// The lean goes by the cursor through the camera with no lean.
test("the unleaned floor point is the floor under the cursor through the camera looking at the feet", () => {
  const feet = [2, 0, -3], vp = camera([2, 1, -3]), inv = Mat.invert(vp);
  for (const c of [{ x: 960, y: 540 }, { x: 300, y: 200 }, { x: 1700, y: 1000 }]) {
    const cursor = { ...c, known: true };
    const want = Overhead.floorPoint(Overhead.ray(cursor, inv, 1920, 1080)), got = Overhead.unleanedFloor(cursor, feet, K, 1920, 1080);
    for (let k = 0; k < 3; k++) near(got[k], want[k], 1e-4, `${c.x},${c.y}[${k}]`);
  }
  assert.equal(Overhead.unleanedFloor({ x: 1, y: 1, known: false }, feet, K, 1920, 1080), null);
  assert.equal(Overhead.unleanedFloor(null, feet, K, 1920, 1080), null);
});

// The whole loop as main.js runs it, 120 frames at 60 Hz, the cursor never
// moving: the drawn camera (last frame's) → the cursor's ray → its floor
// point (what the body turns to) and, through the camera with no lean, the
// lean's target → the focus → the next drawn camera.
function settle(cursorAt, yaw0, frames = 120) {
  const feet = [1, 0, -4], dt = 1 / 60;
  const cursor = { ...pixel(camera([feet[0], 1, feet[2]]), cursorAt), known: true }; // placed through the camera with no lean
  let focus = null, inv = null, yaw = yaw0;
  const trace = [];
  for (let i = 0; i < frames; i++) {
    const floor = Overhead.floorPoint(Overhead.ray(cursor, inv, 1920, 1080));
    yaw = Overhead.turn(yaw, Overhead.cursorYaw(feet, floor, yaw), K, dt);
    focus = Overhead.focus(focus, feet, Overhead.unleanedFloor(cursor, feet, K, 1920, 1080), K, dt);
    inv = Mat.invert(camera(focus));
    trace.push({ focus, yaw, floor });
  }
  return { feet, trace };
}

test("a still cursor settles the lean: no chase, the lean the unleaned offset within over_lean", () => {
  for (const [east, south] of [[0.15, 0], [0.6, 0.3], [3, -2]]) {
    const { feet, trace } = settle([1 + east, 0, -4 + south], 0.3);
    const a = trace[trace.length - 2].focus, b = trace[trace.length - 1].focus;
    assert.ok(Math.hypot(b[0] - a[0], b[2] - a[2]) < 0.001, `${east},${south}: converged`);
    const off = Math.hypot(east, south), lean = Math.min(Overhead.LEAN_SHARE * off, K.over_lean);
    near(b[0] - feet[0], (east / off) * lean, 1e-3, `${east},${south}: lean x`);
    near(b[2] - feet[2], (south / off) * lean, 1e-3, `${east},${south}: lean z`);
  }
});

test("once settled a still cursor's floor point is fixed, so the body's yaw is constant", () => {
  // 0.5 m east through the camera with no lean: the camera leans 15 % of
  // that, 0.075 m east, so the drawn cursor sits 0.575 m east of the feet
  // (outside the 0.2 m slack): the body turns to face east (yaw −π/2) and
  // stays there
  const { feet, trace } = settle([1.5, 0, -4], 0.3);
  const end = trace[trace.length - 1];
  near(end.floor[0] - feet[0], 0.5 + Overhead.LEAN_SHARE * 0.5, 2e-3, "the drawn floor point");
  near(end.yaw, -Math.PI / 2, 1e-3, "faces it");
  for (const f of trace.slice(60)) near(f.yaw, end.yaw, 1e-9, "constant once settled");
});

test("a cursor drawn on the character's feet keeps the yaw", () => {
  // 0.08 m through the camera with no lean: drawn 0.092 m off the feet once
  // leaned, within the slack every frame
  for (const at of [[1.08, 0, -4], [1, 0, -3.92], [0.95, 0, -4.05]]) {
    const { feet, trace } = settle(at, 1.1);
    for (const f of trace) {
      assert.ok(!f.floor || Math.hypot(f.floor[0] - feet[0], f.floor[2] - feet[2]) < 0.2, "drawn within the slack");
      assert.equal(f.yaw, 1.1);
    }
  }
});

// A player tracking a part: the cursor is put on a fixed world point (a
// part's middle, within about 3 m of the feet) and kept on it, re-projected
// each frame through the drawn camera; the camera leans only its share of
// the way, so the cursor comes to rest on screen within a few frames
// instead of sliding on. (A point far enough off for the lean to reach its
// 1 m limit settles at the follow ease's own pace, about 25 frames.)
test("tracking a fixed point, the cursor's screen position converges within 2 px in under 20 frames", () => {
  const feet = [1, 0, -4], dt = 1 / 60, w = 1920, h = 1080;
  for (const target of [[1, 1.67, -6.5], [3.5, 1.1, -5], [-1.5, 0.6, -2.5], [1.6, 1.67, -1.5]]) {
    let focus = Overhead.focus(null, feet, null, K, dt); // settled, no lean
    const shown = [];
    for (let i = 0; i < 200; i++) {
      const cursor = pixel(camera(focus, w, h), target, w, h); // where the drawn camera shows the point
      shown.push(cursor);
      focus = Overhead.focus(focus, feet, Overhead.unleanedFloor(cursor, feet, K, w, h), K, dt);
    }
    const end = shown[shown.length - 1], off = (c) => Math.hypot(c.x - end.x, c.y - end.y);
    let settled = shown.length;
    while (settled > 0 && off(shown[settled - 1]) <= 2) settled--;
    assert.ok(settled < 20, `${target}: within 2 px of where it rests from frame ${settled} (it moved ${off(shown[0]).toFixed(1)} px)`);
    assert.ok(off(shown[shown.length - 2]) < 1e-3, `${target}: at rest`);
  }
});

test("a held tie keeps the last pick only while it goes the same way", () => {
  const s = (fwd, side, last) => Overhead.snapAxes({ fwd, side }, last);
  assert.deepEqual(s(-0.72, -0.65, { fwd: 1, side: 1 }), { fwd: -1, side: -1 }, "W+D to S+A in one frame");
  assert.deepEqual(s(0.72, -0.65, { fwd: 1, side: 1 }), { fwd: 1, side: -1 }, "one key turned");
  assert.deepEqual(s(0.72, 0.65, { fwd: 1, side: 0 }), { fwd: 1, side: 0 }, "the same way holds");
});

// ---- picking the part under the cursor ----
const VOX = 0.025;
// A body `id` of blocks: each { part, at (centre), size [x, y, z] metres },
// filled with voxels VOX apart, as main.js keeps a placed body (rigid's
// world positions and its voxels' parts, in one order).
function bodyOf(id, blocks) {
  const pts = [], voxels = [];
  for (const b of blocks) {
    const n = b.size.map((d) => Math.max(1, Math.round(d / VOX)));
    for (let i = 0; i < n[0]; i++) for (let j = 0; j < n[1]; j++) for (let k = 0; k < n[2]; k++) {
      pts.push(b.at[0] + (i - (n[0] - 1) / 2) * VOX, b.at[1] + (j - (n[1] - 1) / 2) * VOX, b.at[2] + (k - (n[2] - 1) / 2) * VOX);
      voxels.push({ part: b.part });
    }
  }
  return { id, rigid: { count: voxels.length, world: Float32Array.from(pts) }, voxels };
}
const FOCUS = [0, 1, -4], VP = camera(FOCUS), W_ = 1920, H_ = 1080, SLACK = K.over_pick_px;
const cur = (p, dx = 0, dy = 0, w = W_, h = H_, vp = VP) => { const q = Hud.project(p, vp, w, h); return { x: q.x + dx, y: q.y + dy, known: true }; };
const HEAD = 3, TORSO = 1, FOREARM = 9;
const clone = () => bodyOf(2, [
  { part: HEAD, at: [0, 1.65, -6], size: [0.2, 0.25, 0.2] },
  { part: TORSO, at: [0, 1.2, -6], size: [0.35, 0.55, 0.2] },
  { part: FOREARM, at: [0.45, 1.1, -6], size: [0.3, 0.05, 0.05] },
]);

test("the part under the cursor is picked", () => {
  const parts = Overhead.parts([clone()]);
  assert.deepEqual(parts.map((p) => p.part).sort(), [TORSO, HEAD, FOREARM].sort());
  const head = parts.find((p) => p.part === HEAD);
  for (let k = 0; k < 3; k++) near(head.centre[k], [0, 1.65, -6][k], 1e-5, `the head's centre [${k}]`);
  assert.ok(head.points.length <= 8 && head.points.length >= 2);
  for (const [part, at] of [[HEAD, [0, 1.7, -6]], [TORSO, [0.05, 1.1, -6]], [FOREARM, [0.5, 1.1, -6]]]) {
    const got = Overhead.pick(cur(at), parts, VP, W_, H_, SLACK);
    assert.equal(got && got.body, 2);
    assert.equal(got.part, part, `at ${at}`);
  }
});

test("a cursor 10 px beside a 6 px wide forearm still picks it; 30 px away picks nothing", () => {
  const parts = Overhead.parts([bodyOf(2, [{ part: FOREARM, at: [0, 1.1, -6], size: [0.3, 0.1, 0.05] }])]);
  const ys = parts[0].points.map((p) => Hud.project(p, VP, W_, H_).y), wide = Math.max(...ys) - Math.min(...ys);
  assert.ok(wide > 4 && wide < 8, `the forearm is ${wide.toFixed(1)} px wide on screen`);
  const mid = Hud.project(parts[0].centre, VP, W_, H_), edge = Math.max(...ys);
  const at = (dy) => ({ x: mid.x, y: edge + dy, known: true });
  assert.equal(Overhead.pick(at(10), parts, VP, W_, H_, SLACK)?.part, FOREARM, "10 px below its edge");
  assert.equal(Overhead.pick({ x: mid.x, y: Math.min(...ys) - 10, known: true }, parts, VP, W_, H_, SLACK)?.part, FOREARM, "10 px above");
  assert.equal(Overhead.pick(at(30), parts, VP, W_, H_, SLACK), null, "30 px away");
});

test("between two overlapping parts the nearer projected centre wins", () => {
  const parts = Overhead.parts([clone()]);
  // the cursor between the head and the torso, in both boxes (grown by the
  // slack): the one whose centre is drawn nearer wins
  const h = Hud.project([0, 1.65, -6], VP, W_, H_), t = Hud.project([0, 1.2, -6], VP, W_, H_);
  const between = (k) => ({ x: h.x, y: h.y + (t.y - h.y) * k, known: true });
  assert.equal(Overhead.pick(between(0.3), parts, VP, W_, H_, 40).part, HEAD);
  assert.equal(Overhead.pick(between(0.7), parts, VP, W_, H_, 40).part, TORSO);
  // drawn on the same spot, the one nearer the camera wins
  const eye = Overhead.eye(FOCUS, K), far = [0, 0.6, -7], d = far.map((v, k) => eye[k] - v), l = Math.hypot(...d);
  const nearer = far.map((v, k) => v + (d[k] / l) * 1.5);
  const two = Overhead.parts([bodyOf(2, [{ part: TORSO, at: far, size: [0.2, 0.2, 0.2] }]), bodyOf(1005, [{ part: 0, at: nearer, size: [0.2, 0.2, 0.2] }])]);
  for (const order of [two, [...two].reverse()]) assert.equal(Overhead.pick(cur(far), order, VP, W_, H_, SLACK).body, 1005);
});

// Review focus 4: the hovered part cut away, or the body changed, between
// frames: the parts are made again from the voxels there are now.
test("a part with no voxels left cannot be picked", () => {
  const body = clone(), at = [0, 1.72, -6];
  assert.equal(Overhead.pick(cur(at), Overhead.parts([body]), VP, W_, H_, SLACK).part, HEAD);
  // the head cut away: main.js remakes the body's entry from its new set
  const left = bodyOf(2, [{ part: TORSO, at: [0, 1.2, -6], size: [0.35, 0.55, 0.2] }, { part: FOREARM, at: [0.45, 1.1, -6], size: [0.3, 0.05, 0.05] }]);
  Object.assign(body, left);
  const parts = Overhead.parts([body]);
  assert.ok(!parts.some((p) => p.part === HEAD), "no head");
  const got = Overhead.pick(cur(at), parts, VP, W_, H_, SLACK);
  assert.ok(got === null || got.part === TORSO, "the stump's part or nothing");
  // a stump: the head's last voxels lie on the torso's top: they are the head
  const stump = bodyOf(2, [{ part: TORSO, at: [0, 1.2, -6], size: [0.35, 0.55, 0.2] }, { part: HEAD, at: [0, 1.5, -6], size: [0.1, 0.05, 0.1] }]);
  const sp = Overhead.parts([stump]).find((p) => p.part === HEAD);
  near(sp.centre[1], 1.5, 1e-5, "the stump's middle");
  // voxels with no bone (placed at infinity) are not there
  const lost = clone(); lost.rigid.world.fill(Infinity, 0, 3 * 10 * 10 * 8);
  assert.ok(!Overhead.parts([lost]).some((p) => p.part === HEAD));
  assert.deepEqual(Overhead.parts([{ id: 2, rigid: { count: 0, world: new Float32Array(0) }, voxels: [] }]), []);
});

// Small parts drawn on top of each other (a forearm, its hand): the part
// hovered last holds until another's centre is clearly nearer the cursor.
const HAND = 10;
const arm = (withHand = true) => bodyOf(2, [
  { part: FOREARM, at: [0.4, 1.1, -6], size: [0.2, 0.05, 0.05] },
  ...(withHand ? [{ part: HAND, at: [0.49, 1.1, -6], size: [0.06, 0.05, 0.05] }] : []),
]);

test("a cursor moving 1 px back and forth across a tie between small parts does not change the pick", () => {
  const parts = Overhead.parts([arm()]);
  const f = Hud.project(parts.find((p) => p.part === FOREARM).centre, VP, W_, H_), h = Hud.project(parts.find((p) => p.part === HAND).centre, VP, W_, H_);
  const gap = Math.hypot(h.x - f.x, h.y - f.y);
  assert.ok(gap > Overhead.HOLD_PX && gap < 12, `the centres are ${gap.toFixed(1)} px apart`);
  const mid = { x: (f.x + h.x) / 2, y: (f.y + h.y) / 2 };
  const at = (dx) => ({ x: mid.x + dx, y: mid.y, known: true });
  // without a held part the pick flips as the cursor crosses the middle
  assert.notEqual(Overhead.pick(at(-1), parts, VP, W_, H_, SLACK).part, Overhead.pick(at(1), parts, VP, W_, H_, SLACK).part, "a tie");
  for (const start of [-1, 1]) {
    let held = Overhead.pick(at(start), parts, VP, W_, H_, SLACK);
    const first = held.part;
    for (let k = 1; k <= 10; k++) {
      held = Overhead.pick(at(k % 2 ? -start : start), parts, VP, W_, H_, SLACK, held);
      assert.equal(held.part, first, `from ${start}, step ${k}`);
    }
  }
});

test("moving clearly onto the other small part picks it", () => {
  const parts = Overhead.parts([arm()]);
  const f = Hud.project(parts.find((p) => p.part === FOREARM).centre, VP, W_, H_), h = Hud.project(parts.find((p) => p.part === HAND).centre, VP, W_, H_);
  let held = Overhead.pick({ ...f, known: true }, parts, VP, W_, H_, SLACK);
  assert.equal(held.part, FOREARM);
  held = Overhead.pick({ ...h, known: true }, parts, VP, W_, H_, SLACK, held);
  assert.equal(held.part, HAND, "on the hand's centre");
  held = Overhead.pick({ ...f, known: true }, parts, VP, W_, H_, SLACK, held);
  assert.equal(held.part, FOREARM, "and back");
  // a held part no longer under the cursor (outside its grown box) is let go
  const away = Overhead.pick({ x: f.x, y: f.y - 200, known: true }, parts, VP, W_, H_, SLACK, held);
  assert.equal(away, null);
});

test("a held part that has no voxels left is dropped", () => {
  const before = Overhead.parts([arm()]);
  const h = Hud.project(before.find((p) => p.part === HAND).centre, VP, W_, H_), cursor = { ...h, known: true };
  const held = Overhead.pick(cursor, before, VP, W_, H_, SLACK);
  assert.equal(held.part, HAND);
  const after = Overhead.parts([arm(false)]);
  const got = Overhead.pick(cursor, after, VP, W_, H_, SLACK, held);
  assert.ok(got && got.part === FOREARM, "the hand is gone: the forearm under it");
  assert.equal(Overhead.pick(cursor, [], VP, W_, H_, SLACK, held), null, "nothing left at all");
});

test("a loose piece is one target", () => {
  const piece = bodyOf(1004, [{ part: 5, at: [1, 0.1, -5], size: [0.3, 0.1, 0.1] }, { part: 6, at: [1.3, 0.1, -5], size: [0.3, 0.1, 0.1] }]);
  const parts = Overhead.parts([piece]);
  assert.equal(parts.length, 1);
  assert.equal(parts[0].part, -1);
  near(parts[0].centre[0], 1.15, 1e-5, "the whole piece's middle");
  assert.equal(Overhead.pick(cur([1.25, 0.1, -5]), parts, VP, W_, H_, SLACK).body, 1004);
});

test("an unknown cursor picks nothing", () => {
  const parts = Overhead.parts([clone()]), c = cur([0, 1.65, -6]);
  assert.equal(Overhead.pick({ ...c, known: false }, parts, VP, W_, H_, SLACK), null);
  assert.equal(Overhead.pick(null, parts, VP, W_, H_, SLACK), null);
  assert.equal(Overhead.pick({ x: NaN, y: 3, known: true }, parts, VP, W_, H_, SLACK), null);
  assert.equal(Overhead.pick(c, parts, null, W_, H_, SLACK), null);
  assert.equal(Overhead.pick(c, [], VP, W_, H_, SLACK), null);
});

// Review focus 5: picking is in the canvas's CSS pixels, as the HUD draws:
// a resized view (any size, any device pixel ratio: CSS px either way)
// picks what is drawn under the cursor.
test("picking follows the view's CSS size as the HUD's projection does", () => {
  const parts = Overhead.parts([clone()]);
  for (const [w, h] of [[1280, 720], [640, 900], [2560, 1440]]) {
    const proj = Mat.perspective(K.over_fov_deg * DEG, w / h, 1, 200), vp = Mat.multiply(proj, Mat.lookAt(Overhead.eye(FOCUS, K), FOCUS, UP));
    assert.equal(Overhead.pick(cur([0, 1.7, -6], 0, 0, w, h, vp), parts, vp, w, h, SLACK).part, HEAD, `${w}×${h}`);
    assert.equal(Overhead.pick(cur([0.5, 1.1, -6], 0, 0, w, h, vp), parts, vp, w, h, SLACK).part, FOREARM, `${w}×${h}`);
  }
});

test("in overhead a swing aims at the hovered part's middle, else at the chest; elsewhere the camera's pitch", () => {
  const calls = [];
  const saved = window.Attack;
  window.Attack = { aimPitch: (s, row, h, rig) => { calls.push(h); return 0.25; } };
  try {
    assert.equal(Overhead.swingPitch({ over: false, pitch: -0.3, hover: { centre: [0, 1.5, 0] }, feet: 0 }, {}, {}, null), -0.3);
    assert.equal(calls.length, 0);
    assert.equal(Overhead.swingPitch({ over: true, pitch: -0.3, hover: { centre: [0, 1.9, 0] }, feet: 0.4 }, {}, {}, null), 0.25);
    assert.equal(Overhead.swingPitch({ over: true, pitch: -0.3, hover: null, feet: 0.4 }, {}, {}, null), 0.25);
    near(calls[0], 1.5, 1e-12, "the part's middle above the feet");
    assert.equal(calls[1], Overhead.CHEST);
  } finally {
    window.Attack = saved;
  }
});

test("the hovered part is tinted bright when the swing meets its body, dim when it cannot reach", () => {
  assert.equal(Overhead.hoverTint(null, new Set([2]), false), null, "nothing hovered");
  const head = { body: 2, part: HEAD, centre: [0, 1.65, -6] };
  const bright = Overhead.hoverTint(head, new Set([2]), false), dim = Overhead.hoverTint(head, new Set(), false);
  assert.equal(bright.body, 2);
  assert.equal(bright.part, HEAD);
  assert.ok(dim.amount >= 0.45, "out of reach still shows at a few pixels wide");
  assert.ok(dim.color[2] > dim.color[1] && dim.color[1] > dim.color[0], "out of reach is cool: a blue-grey, not a fainter yellow");
  assert.ok(bright.color[0] >= bright.color[1] && bright.color[1] > bright.color[2], "bright is warm: toward white-yellow");
  assert.deepEqual(Overhead.hoverTint(head, new Set([1004]), false), dim, "another body met: this one cannot be reached");
  assert.deepEqual(Overhead.hoverTint(head, new Set([2]), true), dim, "too close counts as cannot reach");
  assert.equal(Overhead.hoverTint({ body: 1004, part: -1, centre: [1, 0.1, -5] }, new Set([1004]), false).part, -1, "a loose piece: the whole of it");
});
