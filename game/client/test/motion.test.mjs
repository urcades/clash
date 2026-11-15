import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

load(["mat.js", "rig.js", "ik.js", "motion.js"]);
const { Mat, Rig, Motion } = window;

// A sculpted body's anatomy as the server sent it at 15 mm voxels (fixture
// data: the code reads pivots from the message and hard-codes none).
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
const dof = (key, name) => rig.joints[key].dofs.findIndex((d) => d.name === name);
const get = (a, key, name) => a[key][dof(key, name)];
const DEG = Math.PI / 180;
const idle = { pos: [0, 0, 0], yaw: 0, speed: 0, stride: 0, air: 0, boost: 0, t: 0, vy: 0 };
const near = (a, b, what, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${what}: ${a} vs ${b}`);
let seed = 11;
const rnd = (a, b) => { seed = (seed * 1664525 + 1013904223) >>> 0; return a + (b - a) * (seed / 4294967296); };

test("look_yaw_is_shared_by_head_neck_and_waist", () => {
  const a = Motion.angles(rig, { ...idle, look: { yaw: 60 * DEG, pitch: 0 } });
  near(get(a, "head", "yaw"), 30, "head");
  near(get(a, "neck", "yaw"), 12, "neck");
  near(get(a, "torso", "twist"), 18, "waist");
  const b = Motion.angles(rig, { ...idle, look: { yaw: 150 * DEG, pitch: 0 } });
  assert.deepEqual([get(b, "head", "yaw"), get(b, "neck", "yaw"), get(b, "torso", "twist")], [45, 25, 35]);
  const c = Motion.angles(rig, { ...idle, look: { yaw: -150 * DEG, pitch: 0 } });
  assert.deepEqual([get(c, "head", "yaw"), get(c, "neck", "yaw"), get(c, "torso", "twist")], [-45, -25, -35]);
});

test("look_pitch_is_shared_by_head_neck_and_waist", () => {
  const a = Motion.angles(rig, { ...idle, look: { yaw: 0, pitch: 40 * DEG } });
  near(get(a, "head", "pitch"), 24, "head");
  near(get(a, "neck", "pitch"), 8, "neck");
  near(get(a, "torso", "bend"), -8, "waist bends back to look up");
  const up = Motion.angles(rig, { ...idle, look: { yaw: 0, pitch: 150 * DEG } });
  assert.deepEqual([get(up, "head", "pitch"), get(up, "neck", "pitch"), get(up, "torso", "bend")], [30, 20, -15]);
  const down = Motion.angles(rig, { ...idle, look: { yaw: 0, pitch: -150 * DEG } });
  assert.deepEqual([get(down, "head", "pitch"), get(down, "neck", "pitch"), get(down, "torso", "bend")], [-30, -15, 30]);
});

test("idle_hangs_the_arms_and_breathes", () => {
  const a = Motion.angles(rig, idle);
  near(get(a, "upper-left-arm", "abd"), 4, "arm abduction");
  near(get(a, "upper-right-arm", "abd"), 4, "arm abduction");
  near(get(a, "lower-left-arm", "bend"), 8, "elbow");
  const range = (key, name) => {
    let lo = Infinity, hi = -Infinity;
    for (let t = 0; t < 4; t += 0.05) {
      const v = get(Motion.angles(rig, { ...idle, t }), key, name);
      lo = Math.min(lo, v); hi = Math.max(hi, v);
    }
    return (hi - lo) / 2;
  };
  const bend = range("torso", "bend"), rise = range("upper-left-arm", "abd");
  assert.ok(bend >= 1 && bend <= 1.5, `breathing bend ±${bend}`);
  assert.ok(rise >= 1 && rise <= 1.5, `shoulder rise ±${rise}`);
});

// one full gait cycle (two steps) at a speed
const CYCLE = (speed) => Motion.cycle(speed);
const walk = (speed, stride) => Motion.angles(rig, { ...idle, speed, stride });

test("walk_moves_the_legs_in_antiphase_and_flexes_the_knees", () => {
  for (const speed of [2, 5, 8]) {
    const L = CYCLE(speed);
    let maxKnee = 0, lo = Infinity, hi = -Infinity;
    for (let st = 0; st < L; st += L / 120) {
      const a = walk(speed, st), b = walk(speed, st + L / 2);
      // the right leg does half a cycle later what the left does
      for (const name of ["flex", "abd"]) near(get(a, "left-leg", name), get(b, "right-leg", name), `${speed} m/s antiphase ${name}`, 1e-6);
      near(get(a, "left-knee", "bend"), get(b, "right-knee", "bend"), `${speed} m/s antiphase knee`, 1e-6);
      for (const side of ["left", "right"]) {
        const k = get(a, `${side}-knee`, "bend");
        assert.ok(k >= 0, `knee ${k}`);
        maxKnee = Math.max(maxKnee, k);
      }
      lo = Math.min(lo, get(a, "left-leg", "flex")); hi = Math.max(hi, get(a, "left-leg", "flex"));
    }
    // the knee folds through the swing (a run tucks the heel up behind)
    assert.ok(maxKnee > (speed > 4 ? 80 : 40), `${speed} m/s: knee reaches ${maxKnee}`);
    // the thigh swings through a good range, inside the hip's extension
    assert.ok(hi - lo > (speed > 4 ? 50 : 30) && lo >= -20, `${speed} m/s: hip ${lo}..${hi}`);
  }
  // elbows bent more at a run (near 90°) than walking; leaning in at speed
  const mean = (speed, f) => { let t = 0; for (let i = 0; i < 40; i++) t += f(walk(speed, (CYCLE(speed) * i) / 40)); return t / 40; };
  const elbow = (a) => get(a, "lower-left-arm", "bend"), lean = (a) => get(a, "torso", "bend");
  assert.ok(Math.abs(mean(8, elbow) - 90) < 15 && mean(2, elbow) < 40, "running elbow near 90°, walking less");
  assert.ok(mean(8, lean) > 11 && mean(8, lean) > mean(2, lean) + 4, "leans forward at speed");
});

test("feet_stay_above_the_floor_while_walking", () => {
  // Sole points of a foot, in its own frame: heel and toe at floor level in
  // the rest pose.
  const rest = Rig.pose(rig, idle);
  for (const speed of [2, 5, 8]) {
    let lowest = Infinity;
    for (let st = 0; st < CYCLE(speed); st += CYCLE(speed) / 360) {
      const m = Rig.pose(rig, { ...idle, speed, stride: st });
      for (const id of ["left-foot", "right-foot"]) {
        const i = ix(id), h = rest[16 * i + 13];
        for (const z of [-0.07, 0.17]) {
          const y = Mat.transformPoint(m.subarray(16 * i, 16 * i + 16), [0, -h, z])[1];
          lowest = Math.min(lowest, y);
        }
      }
    }
    console.log(`# speed ${speed}: lowest sole point ${lowest.toFixed(3)} m`);
    assert.ok(lowest >= -0.01, `speed ${speed}: a foot reaches y ${lowest}`);
    assert.ok(lowest <= 0.02, `speed ${speed}: feet stay on the ground (lowest ${lowest})`);
  }
});

test("air_tucks_the_legs_and_raises_the_arms", () => {
  const a = Motion.angles(rig, { ...idle, air: 1, vy: 0 });
  near(get(a, "left-leg", "flex"), 25, "hip");
  near(get(a, "right-knee", "bend"), 50, "knee");
  assert.ok(get(a, "upper-left-arm", "abd") > 15 && get(a, "lower-left-arm", "bend") > 20);
  const up = Motion.angles(rig, { ...idle, air: 1, vy: 6 }), down = Motion.angles(rig, { ...idle, air: 1, vy: -6 });
  assert.notEqual(get(up, "left-knee", "bend"), get(down, "left-knee", "bend"));
  assert.equal(a.lift, 0, "no planting in the air");
});

test("boost_leans_toward_the_travel_direction", () => {
  const fwd = Motion.angles(rig, { ...idle, speed: 12, boost: 1, travel: [0, 1] });
  near(get(fwd, "torso", "bend"), 25, "forward lean");
  assert.ok(get(fwd, "right-leg", "flex") < 0, "trailing leg extended back");
  const back = Motion.angles(rig, { ...idle, speed: 12, boost: 1, travel: [0, -1] });
  assert.equal(get(back, "torso", "bend"), -15, "back lean, at its limit");
  const left = Motion.angles(rig, { ...idle, speed: 12, boost: 1, travel: [1, 0] });
  const m = Rig.matrices(rig, { pos: [0, 0, 0], yaw: 0 }, left);
  // body +x is world -x at yaw 0: the head leans toward the body's left
  assert.ok(-m[16 * ix("head") + 12] > 0.05, "leans left");
  assert.ok(get(left, "right-leg", "abd") > 10, "the right leg trails out");
});

test("blending_has_no_pops", () => {
  for (const stride of [0, 0.2, 0.45, 0.7, 1.3]) {
    for (const look of [{ yaw: 0, pitch: 0 }, { yaw: 1, pitch: 0.4 }]) {
      const states = [];
      for (let v = 0; v <= 1.0001; v += 0.005) states.push({ ...idle, speed: v, stride, look, t: 1 });
      for (let f = 0; f <= 1.0001; f += 0.01) states.push({ ...idle, speed: 1, stride, look, air: f, vy: 3, t: 1 });
      for (let f = 0; f <= 1.0001; f += 0.01) states.push({ ...idle, speed: 1, stride, look, air: 1, vy: 3, boost: f, travel: [0.6, 0.8], t: 1 });
      // one state object and its walker record, stepped each frame, as
      // main.js keeps one per body
      let prev = null;
      const live = { ...idle, feet: Motion.feet() };
      for (const s of states) {
        Motion.step(rig, Object.assign(live, s), 1 / 120);
        const a = Motion.angles(rig, live);
        if (prev) for (const key in rig.joints) a[key].forEach((x, k) => {
          assert.ok(Math.abs(x - prev[key][k]) <= 3, `${key}[${k}] jumps ${prev[key][k]} -> ${x} at ${JSON.stringify(s)}`);
        });
        prev = JSON.parse(JSON.stringify(a, (k, v) => (ArrayBuffer.isView(v) ? Array.from(v) : v)));
      }
    }
  }
});

test("random_states_give_finite_in_limit_poses", () => {
  for (let n = 0; n < 500; n++) {
    const s = {
      pos: [rnd(-20, 20), rnd(0, 5), rnd(-20, 20)], yaw: rnd(-7, 7), speed: rnd(0, 14), stride: rnd(0, 50),
      air: rnd(0, 1), boost: rnd(0, 1), t: rnd(0, 1000), vy: rnd(-20, 20),
      look: { yaw: rnd(-4, 4), pitch: rnd(-2, 2) }, travel: [rnd(-1, 1), rnd(-1, 1)],
    };
    const a = Motion.angles(rig, s);
    for (const key in rig.joints) rig.joints[key].dofs.forEach((d, k) => {
      assert.ok(a[key][k] >= d.lo && a[key][k] <= d.hi, `${key} ${d.name} ${a[key][k]}`);
    });
    for (const v of Rig.pose(rig, s)) assert.ok(Number.isFinite(v));
  }
});

test("demo_sweeps_every_joint_within_its_limits", () => {
  const reached = new Map();
  for (let t = 0; t <= 120; t += 0.02) {
    const a = Motion.demo(rig, t);
    for (const key in rig.joints) rig.joints[key].dofs.forEach((d, k) => {
      const v = a[key][k];
      assert.ok(v >= d.lo && v <= d.hi, `${key} ${d.name} ${v} at ${t}`);
      const r = reached.get(`${key}.${k}`) || [0, 0];
      reached.set(`${key}.${k}`, [Math.min(r[0], v), Math.max(r[1], v)]);
    });
  }
  for (const key in rig.joints) rig.joints[key].dofs.forEach((d, k) => {
    const [lo, hi] = reached.get(`${key}.${k}`);
    near(lo, d.lo, `${key} ${d.name} low`, 0.5);
    near(hi, d.hi, `${key} ${d.name} high`, 0.5);
  });
  // the legs take turns, so one always stands
  for (let t = 0; t <= 120; t += 0.02) {
    const a = Motion.demo(rig, t);
    assert.ok(!(get(a, "left-leg", "flex") > 30 && get(a, "right-leg", "flex") > 30), `both hips up at ${t}`);
    assert.ok(!(get(a, "left-knee", "bend") > 30 && get(a, "right-knee", "bend") > 30), `both knees bent at ${t}`);
  }
  // starts from rest, so pressing J does not jump
  for (const key in rig.joints) Motion.demo(rig, 0)[key].forEach((v) => near(v, 0, key));
});

test("first_person_eye_bobs_only_a_little_and_only_on_the_ground", () => {
  near(Motion.eyeBob({ ...idle }), 0, "idle");
  near(Motion.eyeBob({ ...idle, t: 3.3 }), 0, "idle, breathing");
  let worst = 0, moved = 0;
  for (let st = 0; st < CYCLE(12); st += CYCLE(12) / 180) {
    worst = Math.max(worst, Math.abs(Motion.eyeBob({ ...idle, speed: 12, stride: st })));
    moved = Math.max(moved, Math.abs(Motion.eyeBob({ ...idle, speed: 8, stride: st })));
    near(Motion.eyeBob({ ...idle, speed: 8, stride: st, air: 1 }), 0, "in the air");
  }
  assert.ok(worst <= 0.02, `sprint bob ${worst}`);
  assert.ok(moved > 0.01, `running bobs (${moved})`);
  // continuous through the idle/walk blend and take-off
  let prev = null;
  for (let v = 0; v <= 2; v += 0.005) {
    const b = Motion.eyeBob({ ...idle, speed: v, stride: 0.45 });
    if (prev !== null) assert.ok(Math.abs(b - prev) < 0.001, `jump at ${v}`);
    prev = b;
  }
  prev = null;
  for (let f = 0; f <= 1; f += 0.01) {
    const b = Motion.eyeBob({ ...idle, speed: 8, stride: 0.45, air: f });
    if (prev !== null) assert.ok(Math.abs(b - prev) < 0.001, `jump at air ${f}`);
    prev = b;
  }
});

const LEFT_ARM = ["upper-left-arm", "lower-left-arm", "left-hand", "left-fingers"];
const RIGHT_ARM = ["upper-right-arm", "lower-right-arm", "right-hand", "right-fingers"];
const bit = (id) => 1 << ix(id);

test("limp_parts_do_not_swing", () => {
  const limp = LEFT_ARM.reduce((m, id) => m | bit(id), 0);
  const rest = Motion.angles(rig, { ...idle, limp });
  let lo = Infinity, hi = -Infinity;
  for (let st = 0; st < CYCLE(8); st += CYCLE(8) / 40) {
    const a = Motion.angles(rig, { ...idle, speed: 8, stride: st, t: st, limp });
    for (const key of LEFT_ARM) a[key].forEach((v, k) => near(v, rest[key][k], `${key}[${k}] at stride ${st}`));
    const f = get(a, "upper-right-arm", "flex");
    lo = Math.min(lo, f); hi = Math.max(hi, f);
  }
  assert.ok(hi - lo > 40, `the right arm still swings (${lo}..${hi})`);
  // the limp arm hangs: shoulder straight down, elbow barely bent
  near(get(rest, "upper-left-arm", "flex"), 0, "shoulder flex", 1);
  near(get(rest, "upper-left-arm", "abd"), 0, "shoulder abduction", 1);
  assert.ok(get(rest, "lower-left-arm", "bend") <= 10, "elbow sags only a little");
  // the right arm, not limp, is untouched by the mask
  const free = Motion.angles(rig, { ...idle, speed: 8, stride: 0.3 });
  const half = Motion.angles(rig, { ...idle, speed: 8, stride: 0.3, limp });
  for (const key of RIGHT_ARM) free[key].forEach((v, k) => near(half[key][k], v, key));
});

test("one_lame_leg_shortens_its_stride", () => {
  const range = (side, stand) => {
    let lo = Infinity, hi = -Infinity;
    for (let st = 0; st < CYCLE(4); st += CYCLE(4) / 90) {
      const f = get(Motion.angles(rig, { ...idle, speed: 4, stride: st, stand }), `${side}-leg`, "flex");
      lo = Math.min(lo, f); hi = Math.max(hi, f);
    }
    return hi - lo;
  };
  const lame = [false, true];
  assert.ok(range("left", lame) < 0.7 * range("right", lame), "the lame leg swings less");
  near(range("right", lame), range("right", [true, true]), "the good leg keeps its stride", 1e-6);
  // the body leans over the lame side (−side bend leans left)
  assert.ok(get(Motion.angles(rig, { ...idle, stand: lame }), "torso", "side") < -2);
});

const hipsY = (s) => Rig.pose(rig, s)[16 * ix("hips") + 13];

test("down_lowers_the_body", () => {
  const standing = hipsY(idle);
  for (const downFor of [0.4, 3]) {
    const s = { ...idle, down: true, downFor };
    assert.ok(hipsY(s) <= standing - 0.35, `hips ${hipsY(s)} vs ${standing} after ${downFor}s`);
    const a = Motion.angles(rig, s);
    for (const key in rig.joints) rig.joints[key].dofs.forEach((d, k) => {
      assert.ok(a[key][k] >= d.lo && a[key][k] <= d.hi, `${key} ${d.name} ${a[key][k]}`);
    });
    assert.ok(get(a, "left-knee", "bend") > 90 && get(a, "left-leg", "flex") > 5, "hips and knees flexed");
    assert.ok(get(a, "torso", "bend") >= 20, "bent forward");
    // kneeling: the knees on the floor, the feet not under it
    const m = Rig.pose(rig, s), rest = Rig.pose(rig, idle);
    for (const side of ["left", "right"]) {
      const shin = rig.bones.findIndex((b) => b.id === `${side}-shin`);
      const knee = Mat.transformPoint(m.subarray(16 * shin, 16 * shin + 16), rig.bones[shin].knee)[1];
      assert.ok(knee >= 0 && knee <= 0.1, `${side} knee at ${knee}`);
      const i = ix(`${side}-foot`), h = rest[16 * i + 13];
      for (const z of [-0.07, 0.17]) {
        const y = Mat.transformPoint(m.subarray(16 * i, 16 * i + 16), [0, -h, z])[1];
        assert.ok(y >= -0.03, `${side} foot at ${y}`);
      }
    }
  }
  // dead: the head and arms hang limp as well
  const dead = Motion.angles(rig, { ...idle, down: true, downFor: 1, dead: true, look: { yaw: 1, pitch: 0.5 } });
  const alive = Motion.angles(rig, { ...idle, down: true, downFor: 1, look: { yaw: 1, pitch: 0.5 } });
  assert.ok(get(dead, "head", "pitch") < 0 && get(dead, "head", "yaw") === 0, "a dead head droops");
  assert.ok(get(alive, "head", "yaw") > 10, "a living one still looks");
});

test("down_is_continuous", () => {
  let prev = null;
  for (let i = 0; i <= 20; i++) {
    const a = Motion.angles(rig, { ...idle, down: true, downFor: (0.4 * i) / 20 });
    if (prev) for (const key in rig.joints) a[key].forEach((x, k) => {
      assert.ok(Math.abs(x - prev[key][k]) <= 12, `${key}[${k}] jumps ${prev[key][k]} -> ${x} at step ${i}`);
    });
    if (i === 0) for (const key in rig.joints) a[key].forEach((x, k) => near(x, Motion.angles(rig, idle)[key][k], `starts standing: ${key}`));
    prev = JSON.parse(JSON.stringify(a, (k, v) => (ArrayBuffer.isView(v) ? Array.from(v) : v)));
  }
});

test("going_limp_eases_in", () => {
  // the left arm goes limp mid-swing: over LIMP_S (0.2 s) its joints pass
  // from the swing to hanging, with no jump; with no clock given, at once
  const limp = LEFT_ARM.reduce((m, id) => m | bit(id), 0);
  const base = { ...idle, speed: 4, stride: 0.5, t: 1 };
  const free = Motion.angles(rig, base), hanging = Motion.angles(rig, { ...base, limp });
  const limpFor = new Float32Array(16);
  const at = (s) => { limpFor.fill(s); return Motion.angles(rig, { ...base, limp, limpFor }); };
  for (const key of LEFT_ARM) {
    at(0)[key].forEach((v, k) => near(v, free[key][k], `${key}[${k}] starts where it was`));
    at(0.2)[key].forEach((v, k) => near(v, hanging[key][k], `${key}[${k}] hangs after 0.2 s`));
    at(5)[key].forEach((v, k) => near(v, hanging[key][k], `${key}[${k}] stays hanging`));
  }
  let prev = at(0);
  prev = JSON.parse(JSON.stringify(prev, (k, v) => (ArrayBuffer.isView(v) ? Array.from(v) : v)));
  let moved = 0;
  for (let i = 1; i <= 40; i++) {
    const a = at((0.25 * i) / 40);
    for (const key in rig.joints) a[key].forEach((x, k) => {
      const d = Math.abs(x - prev[key][k]);
      assert.ok(d <= 4, `${key}[${k}] jumps ${prev[key][k]} -> ${x} at step ${i}`);
      moved = Math.max(moved, d);
    });
    prev = JSON.parse(JSON.stringify(a, (k, v) => (ArrayBuffer.isView(v) ? Array.from(v) : v)));
  }
  assert.ok(moved > 0, "it does move");
  // a limp head eases from the look to its slack, too
  const head = bit("head"), look = { yaw: 1, pitch: 0.4 };
  const looking = Motion.angles(rig, { ...idle, look });
  const startHead = Motion.angles(rig, { ...idle, look, limp: head, limpFor: new Float32Array(16) });
  near(get(startHead, "head", "yaw"), get(looking, "head", "yaw"), "the head starts on the look");
  const slack = Motion.angles(rig, { ...idle, look, limp: head });
  const done = Motion.angles(rig, { ...idle, look, limp: head, limpFor: new Float32Array(16).fill(1) });
  near(get(done, "head", "pitch"), get(slack, "head", "pitch"), "and ends slack");
});

test("the waist's share of the look can be raised; unset it is 0.3", () => {
  // the head, neck and torso as they were before the share could be set
  const before = {
    0.4: { head: [11.053658467089921, 10.509438566549266, 1.6566416703730777], neck: [4.583662361046587, 3.437746770784939, 0], torso: [6.875493541569879, -3.437746770784939, 0] },
    "-1.1": { head: [-30.421051686113877, 11.747744423136346, -4.272351671274926], neck: [-12.605071492878112, 3.437746770784939, 0], torso: [-18.907607239317166, -3.437746770784939, 0] },
    2.5: { head: [45, 17.73525469790631, 7.013667946905128], neck: [25, 3.437746770784939, 0], torso: [35, -3.437746770784939, 0] },
  };
  for (const [yaw, want] of Object.entries(before)) {
    const a = Motion.angles(rig, { ...idle, look: { yaw: Number(yaw), pitch: 0.3 } });
    for (const key of ["head", "neck", "torso"]) assert.deepEqual(Array.from(a[key]), want[key], `${key} at ${yaw}`);
  }
  // raised to a half: 60° of look twists the waist 30°; 90° reaches the rig's 35°
  const half = Motion.angles(rig, { ...idle, look: { yaw: 60 * DEG, pitch: 0, waist: 0.5 } });
  near(get(half, "torso", "twist"), 30, "waist at 60°");
  near(get(half, "neck", "yaw"), 12, "the neck's share stays 0.2");
  const right = Motion.angles(rig, { ...idle, look: { yaw: 90 * DEG, pitch: 0, waist: 0.5 } });
  assert.equal(get(right, "torso", "twist"), 35, "waist at 90°: the rig's limit");
});

// ---- the crouch (stage 3B-2): a layer on a standing pose ----
const DROP = 0.3;
// The toe tips (world, the root at the origin) of a pose state's angles.
const restBones = Rig.pose(rig, idle);
function toes(a) {
  const m = Rig.matrices(rig, { pos: [0, 0, 0], yaw: 0 }, a);
  return ["left-foot", "right-foot"].map((id) => {
    const i = ix(id), h = restBones[16 * i + 13];
    return Mat.transformPoint(m.subarray(16 * i, 16 * i + 16), [0, -h, 0.17]);
  });
}
const plain = (a) => JSON.parse(JSON.stringify(a, (k, v) => (ArrayBuffer.isView(v) ? Array.from(v) : v)));

test("a_crouch_lowers_the_root_and_keeps_the_feet", () => {
  const L = CYCLE(0.8);
  const states = [idle, { ...idle, t: 1.7, look: { yaw: 0.4, pitch: -0.3 } }, ...[0, 0.25, 0.5, 0.75].map((f) => ({ ...idle, speed: 0.8, stride: f * L }))];
  let worst = 0, lowered = [];
  for (const s of states) {
    const a = Motion.angles(rig, s), c = Motion.angles(rig, { ...s, crouch: DROP });
    near(a.lift - c.lift, DROP, `root lowered by the drop (${JSON.stringify(s)})`, 0.005);
    lowered.push((a.lift - c.lift).toFixed(4));
    const was = toes(a), now = toes(c);
    for (let n = 0; n < 2; n++) {
      const d = Math.hypot(...now[n].map((v, k) => v - was[n][k]));
      worst = Math.max(worst, d);
      assert.ok(d <= 0.005, `toe ${n} moved ${(d * 1000).toFixed(1)} mm (${JSON.stringify(s)})`);
    }
    // the hips lower with the root
    const hips = (x) => Rig.matrices(rig, { pos: [0, 0, 0], yaw: 0 }, x)[16 * ix("hips") + 13];
    near(hips(a) - hips(c), DROP, "hips", 0.005);
  }
  console.log(`# crouch ${DROP} m: root lowered ${lowered.join(", ")} m; toes moved at most ${(worst * 1000).toFixed(2)} mm`);
});

test("a_crouched_walk_stays_inside_the_joint_limits", () => {
  const L = CYCLE(0.8);
  let n = 0;
  for (let st = 0; st <= L; st += L / 60, n++) {
    const a = Motion.angles(rig, { ...idle, speed: 0.8, stride: st, crouch: DROP });
    const before = plain(a);
    assert.deepEqual(plain(Rig.clamp(rig, a)), before, `stride ${st.toFixed(3)}: Rig.clamp changed the crouched walk`);
    for (const key in rig.joints) rig.joints[key].dofs.forEach((d, k) => {
      assert.ok(a[key][k] >= d.lo && a[key][k] <= d.hi, `${key} ${d.name} ${a[key][k]}`);
    });
  }
  assert.ok(n >= 60);
});

test("no_crouch_leaves_the_pose_unchanged", () => {
  const states = [idle, { ...idle, speed: 0.8, stride: 0.4 }, { ...idle, speed: 5, stride: 1.1 }, { ...idle, air: 1, vy: 2 }, { ...idle, boost: 1, speed: 12, travel: [1, 0] }];
  for (const s of states) {
    const want = plain(Motion.angles(rig, s));
    assert.deepEqual(plain(Motion.angles(rig, { ...s, crouch: 0 })), want, `crouch 0: ${JSON.stringify(s)}`);
    assert.deepEqual(plain(Motion.angles(rig, { ...s, crouch: undefined })), want, "crouch undefined");
    // after a crouch has eased out, into the same angle set: nothing kept
    const out = Rig.zero(rig);
    Motion.angles(rig, { ...s, crouch: DROP }, out);
    Motion.angles(rig, { ...s, crouch: DROP / 3 }, out);
    assert.deepEqual(plain(Motion.angles(rig, { ...s, crouch: 0 }, out)), want, "eased out");
  }
});

test("an_injury_posture_ignores_the_crouch", () => {
  // down (no posture record: the player's sink to the knees) and each of
  // the four postures, settled and mid-blend: the crouch changes nothing
  const down = { ...idle, down: true, downFor: 1 };
  assert.deepEqual(plain(Motion.angles(rig, { ...down, crouch: DROP })), plain(Motion.angles(rig, down)), "down");
  for (const which of [1, 2, 3, 4]) for (const u of [1, 0.5]) {
    const make = () => {
      const s = { ...idle, look: { yaw: 0, pitch: 0 }, travel: [0, 1], lame: 1, hands: [true, true], stand: [false, true], down: true, downFor: 1 };
      Motion.settle(s, which, "forward");
      if (u < 1) { s.posture.from = 0; s.posture.u = u; }
      return s;
    };
    const a = plain(Motion.angles(rig, make())), c = plain(Motion.angles(rig, { ...make(), crouch: DROP }));
    assert.deepEqual(c, a, `posture ${which} at ${u}`);
  }
});

// ---- the dash's drop (3C Task 3): the crouch layer on a dashing pose ----
load(["crouch.js"]);
const { Crouch } = window;
const DASH_DROP = 0.35;
const DASH_WAYS = { forward: [0, 1], back: [0, -1], left: [1, 0], right: [-1, 0] };
// a body mid-dash: boost 1 at the dash's speed along `travel`, `stride`
// metres into it
const dashing = (travel, stride = 0, crouch = 0) => ({ ...idle, boost: 1, speed: 12.5, stride, travel, crouch });

test("a_dash_pose_stays_inside_the_joint_limits", () => {
  // (forward and back the whole 0.35 m; sideways the trailing leg, swung
  // out, reaches less: Crouch.dashDepth holds that way to what it reaches)
  const worst = {}, depth = {};
  for (const [way, travel] of Object.entries(DASH_WAYS)) {
    worst[way] = 0;
    depth[way] = Crouch.dashDepth(DASH_DROP, travel);
    const drops = [];
    for (let d = 0; d < depth[way] - 1e-9; d += 0.05) drops.push(d);
    drops.push(depth[way]);
    // every 20 ms of the dash (12.5 m/s: a quarter metre of stride apart)
    for (let ms = 0; ms <= 200; ms += 20) {
      const stride = 12.5 * ms / 1000, base = toes(Motion.angles(rig, dashing(travel, stride)));
      for (const d of drops) {
        const a = Motion.angles(rig, dashing(travel, stride, d)), before = plain(a), after = plain(Rig.clamp(rig, a));
        for (const key in before) {
          if (!Array.isArray(before[key])) continue;
          before[key].forEach((v, k) => assert.ok(Math.abs(v - after[key][k]) <= 1e-6, `${way} ${ms} ms, drop ${d.toFixed(2)}: Rig.clamp moved ${key}[${k}] ${v} → ${after[key][k]}`));
        }
        const now = toes(a);
        for (let n = 0; n < 2; n++) {
          const off = Math.hypot(...now[n].map((v, k) => v - base[n][k]));
          worst[way] = Math.max(worst[way], off);
          assert.ok(off <= 0.010, `${way} ${ms} ms, drop ${d.toFixed(2)}: toe ${n} moved ${(off * 1000).toFixed(1)} mm`);
        }
      }
    }
  }
  assert.equal(depth.forward, DASH_DROP);
  assert.equal(depth.back, DASH_DROP);
  console.log(`# dash poses: ${Object.keys(DASH_WAYS).map((w) => `${w} to ${depth[w].toFixed(3)} m, toes within ${(worst[w] * 1000).toFixed(2)} mm`).join("; ")}`);
});

test("a_dashing_head_is_lower_by_the_drop", () => {
  // (the head bone's origin, where the neck meets it, the root at the origin)
  const headAt = (a) => Rig.matrices(rig, { pos: [0, 0, 0], yaw: 0 }, a)[16 * ix("head") + 13];
  const out = [];
  for (const [way, travel] of Object.entries(DASH_WAYS)) {
    const drop = Crouch.dashDepth(DASH_DROP, travel);
    const up = headAt(Motion.angles(rig, dashing(travel, 1))), down = headAt(Motion.angles(rig, dashing(travel, 1, drop)));
    assert.ok(Math.abs(up - down - drop) <= 0.020, `${way}: head ${up.toFixed(3)} → ${down.toFixed(3)}, drop ${drop}`);
    if (way === "forward" || way === "back") assert.ok(Math.abs(up - down - DASH_DROP) <= 0.020, `${way}: the whole drop`);
    out.push(`${way} ${(up - down).toFixed(3)}`);
  }
  console.log(`# a dashing head lowered by ${out.join(", ")} m`);
});

test("a_dash_pose_stays_inside_the_joint_limits_every_15_degrees", () => {
  // the four ways above, and every way between: 24 directions of travel,
  // every 20 ms of the dash, drops 0 → the way's depth by 0.05 and the depth
  let worst = 0, at = 0;
  for (let deg = 0; deg < 360; deg += 15) {
    const travel = [Math.sin(deg * DEG), Math.cos(deg * DEG)], depth = Crouch.dashDepth(DASH_DROP, travel);
    const drops = [];
    for (let d = 0; d < depth - 1e-9; d += 0.05) drops.push(d);
    drops.push(depth);
    for (let ms = 0; ms <= 200; ms += 20) {
      const stride = 12.5 * ms / 1000, base = toes(Motion.angles(rig, dashing(travel, stride)));
      for (const d of drops) {
        const a = Motion.angles(rig, dashing(travel, stride, d)), before = plain(a), after = plain(Rig.clamp(rig, a));
        for (const key in before) {
          if (!Array.isArray(before[key])) continue;
          before[key].forEach((v, k) => assert.ok(Math.abs(v - after[key][k]) <= 1e-6, `${deg}° ${ms} ms, drop ${d.toFixed(2)}: Rig.clamp moved ${key}[${k}]`));
        }
        const now = toes(a);
        for (let n = 0; n < 2; n++) {
          const off = Math.hypot(...now[n].map((v, k) => v - base[n][k]));
          if (off > worst) { worst = off; at = deg; }
          assert.ok(off <= 0.010, `${deg}° ${ms} ms, drop ${d.toFixed(2)}: toe ${n} moved ${(off * 1000).toFixed(1)} mm`);
        }
      }
    }
  }
  console.log(`# dash poses every 15°: toes within ${(worst * 1000).toFixed(2)} mm (worst at ${at}°)`);
});

// ---- the breath (3C Task 5): wind seen on the body ----
// Wind.breath's record as Motion.angles takes it (`s.breath`)
const BREATHS = [];
for (const depth of [0.05, 0.5, 1]) for (const sag of [0, 1]) for (const gasp of [0, 0.5, 1]) for (const phase of [0, 0.25, 0.5, 0.75]) BREATHS.push({ phase, depth, sag, gasp });
// bit for bit: every joint value the same number (and the same zero sign)
function same(a, b, what) {
  for (const key in a) {
    if (ArrayBuffer.isView(a[key])) a[key].forEach((v, k) => assert.ok(Object.is(v, b[key][k]), `${what}: ${key}[${k}] ${v} vs ${b[key][k]}`));
    else assert.ok(Object.is(a[key], b[key]), `${what}: ${key} ${a[key]} vs ${b[key]}`);
  }
}
// standing, walking, running, crouched, dashing, in the air, guarding (as
// Motion sees it: walking at the guard's pace, the look down a little; its
// arms are Attack's, posed after), a lame leg, down
const BREATH_STATES = {
  standing: idle,
  walking: { ...idle, speed: 1.4, stride: 0.6 },
  running: { ...idle, speed: 7, stride: 2.1 },
  crouched: { ...idle, crouch: 0.3 },
  "crouched walking": { ...idle, speed: 0.8, stride: 0.4, crouch: 0.3 },
  dashing: { ...idle, boost: 1, speed: 12.5, stride: 1.2, travel: [0, 1], crouch: 0.35 },
  air: { ...idle, air: 1, vy: 2 },
  guarding: { ...idle, speed: 2.8, stride: 1.1, look: { yaw: 0.3, pitch: -0.4 } },
  "looking down": { ...idle, look: { yaw: 0, pitch: -1.2 } },
  lame: { ...idle, speed: 1, stride: 0.5, stand: [false, true] },
  down: { ...idle, down: true, downFor: 1 },
};

test("no_breath_leaves_the_pose_unchanged", () => {
  for (const [name, s] of Object.entries(BREATH_STATES)) {
    const want = Motion.angles(rig, s);
    same(Motion.angles(rig, { ...s, breath: undefined }), want, `${name}: no breath`);
    same(Motion.angles(rig, { ...s, breath: null }), want, `${name}: null`);
    for (const phase of [0, 0.3, 0.5]) same(Motion.angles(rig, { ...s, breath: { phase, depth: 0, sag: 0, gasp: 0 } }), want, `${name}: all 0 at ${phase}`);
    // into an angle set that breathed hard last: nothing kept
    const out = Rig.zero(rig);
    Motion.angles(rig, { ...s, breath: { phase: 0.1, depth: 1, sag: 1, gasp: 1 } }, out);
    same(Motion.angles(rig, { ...s, breath: { phase: 0.1, depth: 0, sag: 0, gasp: 0 } }, out), want, `${name}: after a gasp`);
  }
  assert.equal(Motion.eyeBreath(null), 0);
  assert.equal(Motion.eyeBreath({ phase: 0, depth: 0, sag: 0, gasp: 0 }), 0);
});

test("breathing_and_gasping_stay_inside_the_joint_limits", () => {
  // every breath on every state, and on each injury posture settled and
  // mid-blend: no joint outside its limits, and the clamp moves nothing
  const check = (a, what) => {
    const before = plain(a), after = plain(Rig.clamp(rig, a));
    for (const key in before) {
      if (!Array.isArray(before[key])) continue;
      before[key].forEach((v, k) => assert.ok(Math.abs(v - after[key][k]) <= 1e-6, `${what}: ${key}[${k}] ${v} outside its limits`));
    }
  };
  let n = 0;
  for (const [name, s] of Object.entries(BREATH_STATES)) for (const b of BREATHS) { check(Motion.angles(rig, { ...s, breath: b }), `${name} ${JSON.stringify(b)}`); n++; }
  for (const which of [1, 2, 3, 4]) for (const u of [1, 0.5]) for (const b of BREATHS) {
    const s = { ...idle, look: { yaw: 0, pitch: 0 }, travel: [0, 1], lame: 1, hands: [true, true], stand: [false, true], down: true, downFor: 1, breath: b };
    Motion.settle(s, which, "forward");
    if (u < 1) { s.posture.from = 0; s.posture.u = u; }
    check(Motion.angles(rig, s), `posture ${which} at ${u} ${JSON.stringify(b)}`);
    n++;
  }
  // the gasp's bend reaches the waist's limit (a half degree short) when
  // standing up straight, and the breath's swing still shows there
  const w = (phase) => get(Motion.angles(rig, { ...idle, breath: { phase, depth: 1, sag: 1, gasp: 1 } }), "torso", "bend");
  near(w(0), 29.5, "breathed out: bent the most", 1e-6);
  near(w(0.5), 29.5 - 5, "breathed in: the chest up by the breath's whole swing", 1e-6);
  console.log(`# breath poses in their limits: ${n}`);
});

test("breathing_does_not_move_the_feet", () => {
  // the heave lowers the root on bent knees; the toes stay (within 2 mm)
  // standing, walking, crouched and guarding, at every point of the breath
  let worst = 0, deepest = 0;
  for (const name of ["standing", "walking", "crouched", "crouched walking", "guarding"]) {
    const s = BREATH_STATES[name], base = Motion.angles(rig, s), was = toes(base);
    for (const b of BREATHS) {
      const a = Motion.angles(rig, { ...s, breath: b }), now = toes(a);
      deepest = Math.max(deepest, base.lift - a.lift);
      for (let n = 0; n < 2; n++) {
        const off = Math.hypot(...now[n].map((v, k) => v - was[n][k]));
        worst = Math.max(worst, off);
        assert.ok(off <= 0.002, `${name} ${JSON.stringify(b)}: toe ${n} moved ${(off * 1000).toFixed(2)} mm`);
      }
    }
  }
  // breathed out at full depth the body sinks the heave's 25 mm; breathed in, not at all
  const out = Motion.angles(rig, { ...idle, breath: { phase: 0, depth: 1, sag: 0, gasp: 0 } }), inn = Motion.angles(rig, { ...idle, breath: { phase: 0.5, depth: 1, sag: 0, gasp: 0 } });
  const still = Motion.angles(rig, idle);
  near(still.lift - out.lift, 0.025, "the heave", 1e-3);
  near(still.lift - inn.lift, 0, "breathed in", 1e-9);
  // and the first-person eye sinks up to 15 mm with it
  near(Motion.eyeBreath({ phase: 0, depth: 1, sag: 0, gasp: 0 }), -0.015, "the eye breathed out", 1e-12);
  near(Motion.eyeBreath({ phase: 0.5, depth: 1, sag: 0, gasp: 0 }), 0, "the eye breathed in", 1e-12);
  console.log(`# breathing: toes within ${(worst * 1000).toFixed(2)} mm; root down at most ${(deepest * 1000).toFixed(1)} mm`);
});
