// The breath (stage 3C Task 5): wind shown on the body, with no meter.
// Wind.breath turns a body's wind record into how it breathes ({ phase,
// depth, sag, gasp }); Motion.angles poses it (motion.test.mjs pins the
// layer's limits and its no-op).
import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

load(["mat.js", "rig.js", "ik.js", "motion.js", "wind.js"]);
const { Rig, Motion, Wind } = window;

const FRAME = 1000 / 60;
const knobs = (o = {}) => ({ ...Wind.DEFAULTS, ...o });
const near = (a, b, what, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${what}: ${a} vs ${b}`);

// the sculpted body's anatomy at 15 mm voxels (as motion.test.mjs)
const ROWS = [
  ["head", "neck", [0, 120, -15]], ["neck", "torso", [0, 390, 0]], ["torso", "hips", [0, 105, 0]],
  ["hips", null, [0, 952, 0]],
  ["upper-left-arm", "torso", [195, 330, 0]], ["lower-left-arm", "upper-left-arm", [45, -255, -15]],
  ["left-hand", "lower-left-arm", [45, -240, 15]], ["left-fingers", "left-hand", [15, -105, 0]],
  ["upper-right-arm", "torso", [-195, 330, 0]], ["lower-right-arm", "upper-right-arm", [-45, -255, -15]],
  ["right-hand", "lower-right-arm", [-45, -240, 15]], ["right-fingers", "right-hand", [-15, -105, 0]],
  ["left-leg", "hips", [90, -45, 0]], ["left-foot", "left-leg", [15, -810, -15]],
  ["right-leg", "hips", [-90, -45, 0]], ["right-foot", "right-leg", [-15, -810, -15]],
];
const rig = Rig.build(ROWS.map(([id, parent, pivot]) => ({ id, parent, pivot })), 15);
const ix = (id) => rig.parts.findIndex((p) => p.id === id);
const idle = { pos: [0, 0, 0], yaw: 0, speed: 0, stride: 0, air: 0, boost: 0, t: 0, vy: 0 };
const bend = (a) => a.torso[1];

// `w` at `wind`, its breath settled there: `ms` of frames from `from`
function settle(w, from, ms, k = knobs()) {
  let now = from, b = null;
  for (let t = 0; t < ms - 1e-9; t += FRAME) {
    now += FRAME;
    b = Wind.breath(w, FRAME, now, k);
  }
  return { b, now };
}
// the phase's advance over one second of frames (turns, unwrapped)
function turnsPerSecond(w, from, k = knobs()) {
  let now = from, turns = 0, last = Wind.breath(w, 0, now, k).phase;
  for (let t = 0; t < 1000 - 1e-9; t += FRAME) {
    now += FRAME;
    const p = Wind.breath(w, FRAME, now, k).phase;
    turns += (p - last + 1) % 1;
    last = p;
  }
  return turns;
}

test("breathing_quickens_and_deepens_as_wind_falls", () => {
  const rows = [];
  for (const wind of [1000, 750, 500, 250, 0]) {
    const w = Wind.create();
    w.wind = wind;
    const { b, now } = settle(w, 0, 2000);
    rows.push({ wind, depth: b.depth, hz: turnsPerSecond(w, now) });
  }
  for (let i = 1; i < rows.length; i++) {
    assert.ok(rows[i].depth > rows[i - 1].depth, `deeper at ${rows[i].wind}: ${rows[i].depth} vs ${rows[i - 1].depth}`);
    assert.ok(rows[i].hz > rows[i - 1].hz, `faster at ${rows[i].wind}: ${rows[i].hz} vs ${rows[i - 1].hz}`);
  }
  near(rows[0].depth, 0.05, "fresh depth");
  near(rows[0].hz, 0.25, "fresh rate", 1e-3);
  near(rows[4].depth, 1, "empty depth");
  near(rows[4].hz, 1.6, "empty rate", 1e-3);
  // a gasp breathes at the empty rate and depth whatever is left
  const g = Wind.create();
  g.wind = 600;
  g.gaspUntil = 100000;
  const { b, now } = settle(g, 0, 1000);
  near(b.depth, 1, "gasping depth");
  near(turnsPerSecond(g, now), 1.6, "gasping rate", 1e-3);
  console.log(`# breath: ${rows.map((r) => `${r.wind}: depth ${r.depth.toFixed(2)}, ${r.hz.toFixed(2)} Hz`).join("; ")}`);
});

test("a_fresh_body_barely_moves", () => {
  // a whole store: at every point of the breath no joint is more than 0.2°
  // from the pose with no breath, the root no lower
  const w = Wind.create();
  let now = 0, worst = 0;
  for (const s of [idle, { ...idle, speed: 1.2, stride: 0.5 }, { ...idle, speed: 6, stride: 1.4 }]) {
    const plain = Motion.angles(rig, s);
    for (let t = 0; t < 4000; t += FRAME) {
      now += FRAME;
      const b = Wind.breath(w, FRAME, now, knobs());
      const a = Motion.angles(rig, { ...s, breath: b });
      for (const key in rig.joints) for (let k = 0; k < a[key].length; k++) worst = Math.max(worst, Math.abs(a[key][k] - plain[key][k]));
      near(a.lift, plain.lift, "the root", 1e-9);
    }
  }
  assert.ok(worst <= 0.2, `worst joint ${worst}°`);
  console.log(`# a fresh body's breath moves a joint at most ${worst.toFixed(3)}°`);
});

test("the_shoulders_sag_only_below_the_fresh_mark", () => {
  const sagAt = (wind) => {
    const w = Wind.create();
    w.wind = wind;
    return settle(w, 0, 2000).b.sag;
  };
  for (const wind of [1000, 800, 600, 500]) assert.equal(sagAt(wind), 0, `no sag at ${wind}`);
  assert.ok(sagAt(400) > 0);
  near(sagAt(250), 0.5, "half way to empty");
  near(sagAt(0), 1, "empty");
  // and the posed body: the spine bowed forward, the free arms closer in
  const s = { ...idle, look: { yaw: 0, pitch: 0 } };
  const up = Motion.angles(rig, { ...s, breath: { phase: 0, depth: 0, sag: 0, gasp: 0 } });
  const down = Motion.angles(rig, { ...s, breath: { phase: 0, depth: 0, sag: 1, gasp: 0 } });
  near(bend(down) - bend(up), 6, "the spine bowed 6°", 1e-9);
  assert.ok(down["upper-left-arm"][1] < up["upper-left-arm"][1], "the shoulders dropped");
  // a fresh mark of 0 never sags
  const z = Wind.create();
  z.wind = 0;
  assert.equal(settle(z, 0, 1000, knobs({ fresh: 0 })).b.sag, 0);
});

test("the_gasp_bends_the_body_forward_and_eases_out", () => {
  const k = knobs(), w = Wind.create();
  w.wind = 0;
  settle(w, 0, 2000);
  // the gasp starts at 2000 ms (1 s long): in over 150 ms, out over 300
  w.gaspUntil = 3000;
  let now = 2000, b = null;
  const at = {};
  while (now < 3400) {
    now += FRAME;
    b = Wind.breath(w, FRAME, now, k);
    at[Math.round(now - 2000)] = b.gasp;
    if (now > 2000 + 150 + FRAME && now < 3000) assert.equal(b.gasp, 1, `held at ${now}`);
  }
  const series = Object.entries(at).map(([t, g]) => [Number(t), g]);
  const inAt = series.find(([, g]) => g >= 1)[0];
  assert.ok(inAt >= 150 && inAt <= 150 + FRAME + 1, `in by ${inAt} ms`);
  const outAt = series.find(([t, g]) => t > 1000 && g <= 0)[0];
  assert.ok(outAt >= 1300 && outAt <= 1300 + FRAME + 1, `out by ${outAt} ms`);
  for (let i = 1; i < series.length; i++) assert.ok(Math.abs(series[i][1] - series[i - 1][1]) < 0.25, `smooth at ${series[i][0]}`);
  // posed: the waist bent forward as far as it goes (its limit, 30°, a
  // half degree kept), the head down; the feet where they were
  const s = { ...idle, look: { yaw: 0, pitch: 0 } };
  const calm = Motion.angles(rig, { ...s, breath: { phase: 0.5, depth: 1, sag: 1, gasp: 0 } });
  const gasp = Motion.angles(rig, { ...s, breath: { phase: 0.5, depth: 1, sag: 1, gasp: 1 } });
  assert.ok(bend(gasp) - bend(calm) >= 20, `bent forward ${bend(gasp) - bend(calm)}°`);
  assert.ok(bend(gasp) <= rig.joints.torso.dofs[1].hi, "inside the waist's limit");
  const headPitch = (a) => {
    const m = Rig.matrices(rig, { pos: [0, 0, 0], yaw: 0 }, a), h = 16 * ix("head");
    // the head's front (+z in its frame) against the level: down is negative
    return Math.asin(m[h + 9]) * 180 / Math.PI;
  };
  assert.ok(headPitch(gasp) < headPitch(calm) - 15, `the head down: ${headPitch(calm)} → ${headPitch(gasp)}`);
  // eased out, the pose comes back
  const after = Motion.angles(rig, { ...s, breath: { phase: 0.5, depth: 1, sag: 1, gasp: 0 } });
  assert.deepEqual(Array.from(after.torso), Array.from(calm.torso));
});

test("phase_is_continuous_across_a_rate_change", () => {
  // a dash's spend changes the rate at once; the phase only ever moves on
  // by what one frame at the faster rate allows, and never back
  const k = knobs(), w = Wind.create();
  let now = 0, last = Wind.breath(w, 0, now, k).phase;
  for (let i = 0; i < 600; i++) {
    now += FRAME;
    if (i % 60 === 30) Wind.spend(w, 180, now, k, { defer: true });
    if (i % 60 === 31) Wind.dashEnded(w, now, k);
    const p = Wind.breath(w, FRAME, now, k).phase;
    const step = (p - last + 1) % 1;
    assert.ok(step >= 0 && step <= 1.6 * FRAME / 1000 + 1e-9, `frame ${i}: ${last} → ${p}`);
    last = p;
  }
  // a long frame (a hidden tab) is clamped as Wind.step's
  const w2 = Wind.create(), p0 = Wind.breath(w2, 0, 0, k).phase;
  const p1 = Wind.breath(w2, 60000, 60000, k).phase;
  assert.ok((p1 - p0 + 1) % 1 <= 0.25 * 0.25 + 1e-9, "at most 250 ms of breath");
});

test("a_gasp_is_heard_at_its_start_and_middle", () => {
  // (call 12) the breath noise: once when a gasp starts, once at its middle
  const k = knobs(), w = Wind.create();
  let now = 0, heard = [];
  for (let i = 0; i < 180; i++) {
    now += FRAME;
    if (i === 30) Wind.spend(w, 2000, now, k); // more than is left: a gasp
    const n = Wind.heard(w, now, k);
    for (let j = 0; j < n; j++) heard.push(Math.round(now));
  }
  assert.equal(heard.length, 2, `heard at ${heard}`);
  assert.ok(Math.abs(heard[0] - 31 * FRAME) < 1);
  assert.ok(heard[1] - heard[0] >= 500 && heard[1] - heard[0] < 500 + FRAME + 1, `middle ${heard[1] - heard[0]} ms in`);
  // not gasping: nothing
  assert.equal(Wind.heard(Wind.create(), 0, k), 0);
});
