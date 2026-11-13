import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

load(["mat.js", "overhead.js"]);
const { Mat, Overhead } = window;
const DEG = Math.PI / 180;
const K = Overhead.DEFAULTS;
const UP = [0, 1, 0];
const near = (a, b, eps, what) => assert.ok(Math.abs(a - b) <= eps, `${what}: ${a} vs ${b}`);

// The overhead camera's view-projection for `focus`, a view w × h px.
function camera(focus, w = 1920, h = 1080, knobs = K) {
  const proj = Mat.perspective(knobs.over_fov_deg * DEG, w / h, 1, 200);
  return Mat.multiply(proj, Mat.lookAt(Overhead.eye(focus, knobs), focus, UP));
}
// A world point's pixel (CSS px from the top-left corner).
function pixel(vp, p, w = 1920, h = 1080) {
  const c = Mat.transformPoint(vp, p);
  return { x: (c[0] + 1) * w / 2, y: (1 - c[1]) * h / 2, known: true };
}

test("the eye sits south of and above the focus at the pitch and distance", () => {
  const e = Overhead.eye([0, 1, 0], K);
  near(e[0], 0, 1e-6, "x");
  near(e[1], 1 + 34 * Math.sin(50 * DEG), 1e-6, "y");
  near(e[2], 34 * Math.cos(50 * DEG), 1e-6, "z");
});

// The brief asked for 85–125 px at the seeds; the seeds (34 m, 30°) give
// about 68 px (a sixteenth of the screen). A tenth needs over_dist ≈ 22 m
// (or over_fov_deg ≈ 20°): a tuning call left to the owner (see the report).
test("a standing character's height on screen: 68 px at the seeds, a tenth of the screen at 22 m", () => {
  const tall = (knobs) => {
    const vp = camera([0, 1, 0], 1920, 1080, knobs);
    return pixel(vp, [0, 0, 0]).y - pixel(vp, [0, 1.8, 0]).y;
  };
  const seeds = tall(K), closer = tall({ ...K, over_dist: 22 });
  assert.ok(seeds >= 64 && seeds <= 72, `at the seeds ${seeds} px`);
  assert.ok(closer >= 85 && closer <= 125, `at 22 m ${closer} px`);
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
  // first: the target at once, 1 m above the floor, leaning at most 1 m
  const f0 = Overhead.focus(null, [0, 0, 0], [0, 0, -5], K, 0.016);
  assert.deepEqual(f0.map((v) => +v.toFixed(9)), [0, 1, -1]);
  const short = Overhead.focus(null, [1, 0.4, 1], [1.3, 0, 1.4], K, 0.016);
  assert.deepEqual(short.map((v) => +v.toFixed(9)), [1.3, 1, 1.4], "nearer than the lean: right under it");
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
