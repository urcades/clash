import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { load } from "./load.mjs";

load(["mat.js", "rig.js", "motion.js", "attack.js"]);
const { Rig, Motion, Attack } = window;

// The real anatomy and voxel size, from the fixture the server shares.
const fixture = JSON.parse(fs.readFileSync(new URL("../../tests/fixtures/poses.json", import.meta.url), "utf8"));
const rig = Rig.build(fixture.anatomy, fixture.voxel_mm);
const HIPS = rig.parts.findIndex((p) => p.id === "hips");
const HAND = rig.parts.findIndex((p) => p.id === "right-hand");

// The `arms` message's rows, as the server seeds them.
const ARMS = {
  weapons: { broadsword: { contact: "edged", grip_mm: 120, blade_mm: 900, half_thickness_mm: 10, contact_area: 45 } },
  attacks: {
    "broadsword/light": { base_momentum: 90, windup_ms: 180, active_ms: 160, recover_ms: 260 },
    "broadsword/heavy": { base_momentum: 150, windup_ms: 420, active_ms: 200, recover_ms: 480 },
  },
};
const SWORD = ARMS.weapons.broadsword;
const KINDS = ["light", "heavy"];
const VARIANTS = ["sweep-left", "sweep-right", "thrust", "chop", "lunge"];
const ARM_JOINTS = ["upper-right-arm", "lower-right-arm", "right-hand"];

// Somewhere off the origin, turned, so nothing depends on the body frame
// coinciding with the world.
const root = { pos: [1.5, 0, -2], yaw: 0.7 };
const FWD = [-Math.sin(root.yaw), 0, -Math.cos(root.yaw)];
const LEFT = [-Math.cos(root.yaw), 0, Math.sin(root.yaw)];
const standing = { speed: 0, stride: 0, air: 0, boost: 0, t: 3 };
const walking = { speed: 5, stride: 2.3, air: 0, boost: 0, t: 3 };

const sub = (a, b) => a.map((v, i) => v - b[i]);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const dist = (a, b) => Math.hypot(...sub(a, b));
const origin = (m, i) => [m[16 * i + 12], m[16 * i + 13], m[16 * i + 14]];
const copy = (a) => {
  const out = { lift: a.lift };
  for (const key in rig.joints) out[key] = Float64Array.from(a[key]);
  return out;
};
const swingOf = (kind, variant, t0 = 1000) => Attack.start(ARMS.attacks[`broadsword/${kind}`], kind, variant, t0);
const length = (s) => s.windup + s.active + s.recover;

// The blade over the active stage, from a standing pose.
function sweepOf(kind, variant, n = 24, base = standing) {
  const angles = Motion.angles(rig, base);
  return Attack.path(rig, root, angles, SWORD, swingOf(kind, variant), 0, n);
}
// Those samples' tips relative to the hips, in the body's terms: forward,
// left, and height above the floor. The hips move with the pose, so each is
// posed again (path returns only the blade).
function relative(samples, kind, variant) {
  const angles = Motion.angles(rig, standing);
  const swing = swingOf(kind, variant);
  return samples.map((s, i) => {
    const u = i / (samples.length - 1);
    const t = swing.t0 + swing.windup + u * swing.active;
    const a = Rig.clamp(rig, Attack.apply(rig, copy(angles), swing, t));
    const hips = origin(Rig.matrices(rig, root, a), HIPS);
    const v = sub(s.tip, hips);
    return { fwd: dot(v, FWD), left: dot(v, LEFT), up: s.tip[1] - root.pos[1] };
  });
}

test("variant_follows_movement", () => {
  const still = { fwd: 0, side: 0, ground: true, boost: null };
  assert.equal(Attack.variant({ ...still, ground: false }), "chop", "in the air");
  assert.equal(Attack.variant({ ...still, ground: false, boost: 0 }), "chop", "the air wins over a boost");
  assert.equal(Attack.variant({ ...still, boost: 0 }), "lunge", "during a boost");
  assert.equal(Attack.variant({ ...still, boost: true }), "lunge", "during a boost, as a flag");
  assert.equal(Attack.variant({ ...still, boost: 150 }), "lunge", "150 ms after a boost");
  assert.equal(Attack.variant({ ...still, boost: 151 }), "sweep-right", "too long after a boost");
  assert.equal(Attack.variant({ ...still, fwd: 1 }), "thrust", "moving forward");
  assert.equal(Attack.variant({ ...still, fwd: 1, side: 0.4 }), "thrust", "forward, a little sideways");
  assert.equal(Attack.variant({ ...still, fwd: 1, side: -1 }), "sweep-left", "diagonal forward-left");
  assert.equal(Attack.variant({ ...still, side: -1 }), "sweep-left", "moving left");
  assert.equal(Attack.variant({ ...still, side: 1 }), "sweep-right", "moving right");
  assert.equal(Attack.variant({ ...still, fwd: -1, side: 1 }), "sweep-right", "back and right");
  assert.equal(Attack.variant(still), "sweep-right", "standing still");
  assert.equal(Attack.variant({ ...still, fwd: -1 }), "sweep-right", "backing off");
});

test("phases_follow_the_attack_row", () => {
  const s = Attack.start({ base_momentum: 90, windup_ms: 180, active_ms: 160, recover_ms: 260 }, "light", "thrust", 1000);
  assert.equal(s.kind, "light");
  assert.equal(s.variant, "thrust");
  assert.equal(s.stoppedAt, null);
  assert.deepEqual(Attack.phase(s, 1000 + 100).stage, "windup");
  assert.equal(Attack.phase(s, 1000 + 250).stage, "active");
  assert.equal(Attack.phase(s, 1000 + 400).stage, "recover");
  assert.equal(Attack.phase(s, 1000 + 700).stage, "done");
  assert.ok(Math.abs(Attack.phase(s, 1000 + 90).u - 0.5) < 1e-9);
  assert.ok(Math.abs(Attack.phase(s, 1000 + 260).u - 0.5) < 1e-9);
  assert.ok(Math.abs(Attack.phase(s, 1000 + 470).u - 0.5) < 1e-9);
  assert.equal(Attack.phase(s, 900).stage, "windup", "a clock behind the start holds at the start");
  assert.equal(Attack.phase(s, 900).u, 0);
});

test("a_stopped_swing_freezes", () => {
  const s = swingOf("light", "sweep-right");
  s.stoppedAt = 0.4;
  let sawActive = false;
  for (let t = s.t0; t <= s.t0 + length(s) + 50; t += 5) {
    const p = Attack.phase(s, t);
    assert.ok(p.u >= 0 && p.u <= 1, `u ${p.u} at ${t}`);
    if (p.stage === "active") { sawActive = true; assert.ok(p.u <= 0.4 + 1e-12, `u ${p.u} at ${t}`); }
  }
  assert.ok(sawActive);
  assert.equal(Attack.phase(s, s.t0 + length(s) + 1).stage, "done");
  // the recovery starts from where the blade stopped, without a jump
  const angles = Motion.angles(rig, standing);
  const bladeAt = (t) => Attack.blade(rig, Rig.matrices(rig, root, Rig.clamp(rig, Attack.apply(rig, copy(angles), s, t))), SWORD);
  const end = s.t0 + s.windup + s.active;
  assert.ok(dist(bladeAt(end - 0.01).tip, bladeAt(end + 0.01).tip) < 0.01);
});

test("apply_only_touches_the_right_arm_and_waist", () => {
  for (const kind of KINDS) for (const variant of [...VARIANTS, null]) {
    const base = Motion.angles(rig, walking);
    const swing = variant && swingOf(kind, variant);
    for (const dt of [0, 100, 300, 500, 2000]) {
      const a = Attack.apply(rig, copy(base), swing, 1000 + dt);
      assert.equal(a.lift, base.lift);
      for (const key in rig.joints) {
        if (ARM_JOINTS.includes(key)) continue;
        if (key === "torso") {
          assert.equal(a.torso[2], base.torso[2], "the waist does not bend sideways");
          if (variant !== "lunge") assert.equal(a.torso[1], base.torso[1], `${variant} leaves the lean alone`);
          continue;
        }
        assert.deepEqual(Array.from(a[key]), Array.from(base[key]), `${kind} ${variant} ${key} at ${dt}`);
      }
    }
  }
});

test("apply_stays_within_limits_after_clamp", () => {
  for (const kind of KINDS) for (const variant of VARIANTS) {
    const swing = swingOf(kind, variant);
    for (let t = swing.t0 - 10; t <= swing.t0 + length(swing) + 10; t += 4) {
      const a = Attack.apply(rig, Motion.angles(rig, walking), swing, t);
      // the arm's poses are in range as made, so clamping cannot bend a swing
      for (const key of ARM_JOINTS) {
        rig.joints[key].dofs.forEach((d, k) => {
          assert.ok(a[key][k] >= d.lo - 1e-9 && a[key][k] <= d.hi + 1e-9, `${variant} ${key}[${k}] = ${a[key][k]} at ${t}`);
        });
      }
      Rig.clamp(rig, a);
      for (const key in rig.joints) {
        rig.joints[key].dofs.forEach((d, k) => {
          assert.ok(Number.isFinite(a[key][k]) && a[key][k] >= d.lo && a[key][k] <= d.hi, `${variant} ${key}[${k}]`);
        });
      }
    }
  }
});

// The tip's bearing around the body, degrees, positive to the left,
// unwrapped along the path.
function bearings(rel) {
  const out = [];
  for (const r of rel) {
    let b = (Math.atan2(r.left, r.fwd) * 180) / Math.PI;
    if (out.length) while (b - out[out.length - 1] > 180) b -= 360;
    if (out.length) while (b - out[out.length - 1] < -180) b += 360;
    out.push(b);
  }
  return out;
}

test("sweep_is_horizontal_and_wide", () => {
  for (const kind of KINDS) {
    const travel = {};
    for (const variant of ["sweep-left", "sweep-right"]) {
      const rel = relative(sweepOf(kind, variant), kind, variant);
      const mean = rel.reduce((s, r) => s + r.up, 0) / rel.length;
      for (const r of rel) assert.ok(Math.abs(r.up - mean) <= 0.25, `${kind} ${variant}: tip at ${r.up.toFixed(2)} m, mean ${mean.toFixed(2)}`);
      const b = bearings(rel);
      travel[variant] = b[b.length - 1] - b[0];
      assert.ok(Math.abs(travel[variant]) >= 100, `${kind} ${variant}: ${travel[variant].toFixed(0)}°`);
      // one way only: the bearing never turns back
      for (let i = 1; i < b.length; i++) assert.ok((b[i] - b[i - 1]) * Math.sign(travel[variant]) > -1, `${kind} ${variant} turns back at ${i}`);
    }
    // from the side named, across the front: a right sweep goes right to left
    assert.ok(travel["sweep-right"] > 0 && travel["sweep-left"] < 0, JSON.stringify(travel));
  }
});

test("thrust_goes_forward", () => {
  for (const kind of KINDS) for (const variant of ["thrust", "lunge"]) {
    const rel = relative(sweepOf(kind, variant), kind, variant);
    const first = rel[0], last = rel[rel.length - 1];
    assert.ok(last.fwd - first.fwd >= 0.8, `${kind} ${variant}: ${first.fwd.toFixed(2)} → ${last.fwd.toFixed(2)} m`);
    // the point leads: it stays in front and on the right of the centre line
    for (const r of rel) assert.ok(r.up > 1.0 && r.up < 1.6, `${variant} tip at ${r.up.toFixed(2)} m`);
  }
  // a lunge leans 15° further than a thrust at the waist
  const base = Motion.angles(rig, standing);
  for (const kind of KINDS) {
    const t = swingOf(kind, "thrust"), l = swingOf(kind, "lunge");
    const mid = t.t0 + t.windup + t.active / 2;
    const bend = (s) => Attack.apply(rig, copy(base), s, mid).torso[1];
    assert.ok(Math.abs(bend(l) - bend(t) - 15) < 1e-9, `${kind}: ${bend(l)} vs ${bend(t)}`);
  }
});

test("chop_comes_down", () => {
  for (const kind of KINDS) {
    const rel = relative(sweepOf(kind, "chop"), kind, "chop");
    assert.ok(rel[0].up > 1.7, `${kind}: starts at ${rel[0].up.toFixed(2)} m`);
    assert.ok(rel[rel.length - 1].up < 0.9, `${kind}: ends at ${rel[rel.length - 1].up.toFixed(2)} m`);
    for (let i = 1; i < rel.length; i++) assert.ok(rel[i].up <= rel[i - 1].up + 0.02, `${kind}: rises at ${i}`);
    // in the forward plane: it ends in front, never far to the side
    assert.ok(rel[rel.length - 1].fwd > 0.5);
    for (const r of rel) assert.ok(Math.abs(r.left) < 0.5, `${kind}: ${r.left.toFixed(2)} m to the side`);
  }
});

test("blade_has_the_weapon_length", () => {
  const poses = [Rig.zero(rig), Motion.angles(rig, walking)];
  for (const variant of VARIANTS) poses.push(Rig.clamp(rig, Attack.apply(rig, Motion.angles(rig, standing), swingOf("light", variant), 1250)));
  for (const a of poses) {
    const m = Rig.matrices(rig, root, a);
    const b = Attack.blade(rig, m, SWORD);
    assert.ok(Math.abs(dist(b.tip, b.base) - 0.9) < 1e-5, `blade ${dist(b.tip, b.base)}`);
    assert.ok(Math.abs(dist(b.base, origin(m, HAND)) - 0.12) < 1e-5, `grip ${dist(b.base, origin(m, HAND))}`);
  }
  // at rest the blade points forward and slightly up
  const b = Attack.blade(rig, Rig.matrices(rig, root, Rig.zero(rig)), SWORD);
  const d = sub(b.tip, b.base).map((v) => v / 0.9);
  assert.ok(dot(d, FWD) > 0.9, `forward ${dot(d, FWD)}`);
  assert.ok(d[1] > 0.05 && d[1] < 0.45, `up ${d[1]}`);
});

test("carried_sword_is_held_forward_in_front_of_the_hip", () => {
  for (const s of [standing, walking]) {
    const a = Rig.clamp(rig, Attack.apply(rig, Motion.angles(rig, s), null, 0));
    const m = Rig.matrices(rig, root, a);
    const b = Attack.blade(rig, m, SWORD);
    const hand = sub(origin(m, HAND), origin(m, HIPS));
    assert.ok(dot(hand, FWD) > 0.1, "the hand is in front of the body");
    assert.ok(dot(hand, LEFT) < 0, "on the right");
    assert.ok(Math.abs(hand[1]) < 0.2, `near hip height (${hand[1].toFixed(2)})`);
    const d = sub(b.tip, b.base).map((v) => v / 0.9);
    assert.ok(dot(d, FWD) > 0.8 && d[1] > 0.1 && d[1] < 0.6, `points forward and up: ${d.map((v) => v.toFixed(2))}`);
  }
  // and a finished swing is back in the carried pose
  const base = Motion.angles(rig, standing);
  const swing = swingOf("light", "chop");
  assert.deepEqual(Attack.apply(rig, copy(base), swing, swing.t0 + length(swing) + 1), Attack.apply(rig, copy(base), null, 0));
});

test("path_is_continuous", () => {
  const base = Motion.angles(rig, walking);
  const before = copy(base);
  for (const kind of KINDS) for (const variant of VARIANTS) {
    const swing = swingOf(kind, variant);
    const p = Attack.path(rig, root, base, SWORD, swing, 0, 12);
    assert.equal(p.length, 12);
    for (let i = 1; i < p.length; i++) assert.ok(dist(p[i].tip, p[i - 1].tip) < 0.5, `${kind} ${variant} step ${i}: ${dist(p[i].tip, p[i - 1].tip).toFixed(2)} m`);
    // the samples are the blade at those points of the active stage
    const t = swing.t0 + swing.windup + swing.active * 0.5;
    const half = Attack.path(rig, root, base, SWORD, swing, 0.5, 3)[0];
    const posed = Attack.blade(rig, Rig.matrices(rig, root, Rig.clamp(rig, Attack.apply(rig, copy(base), swing, t))), SWORD);
    assert.ok(dist(half.tip, posed.tip) < 1e-6);
    assert.ok(dist(p[11].tip, Attack.path(rig, root, base, SWORD, swing, 1, 1)[0].tip) < 1e-6);
  }
  assert.deepEqual(base, before, "path leaves its angles alone");
});
