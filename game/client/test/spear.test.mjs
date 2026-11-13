import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { load } from "./load.mjs";
import { spearLines, SPEAR_LIMITS, SPEAR_VARIANTS, thrustFigures, thrustMisses, thrustText, segmentGap } from "../tools/swing-metrics.mjs";

load(["movement.js", "mat.js", "rig.js", "ik.js", "motion.js", "attack.js", "cut.js", "voxels.js", "weapons.js"]);
const { Move, Mat, Rig, Motion, Attack, Weapons } = window;

const fixture = JSON.parse(fs.readFileSync(new URL("../../tests/fixtures/poses.json", import.meta.url), "utf8"));
const rig = Rig.build(fixture.anatomy, fixture.voxel_mm);
const index = (id) => rig.parts.findIndex((p) => p.id === id);
const HAND = index("right-hand"), LEFT_HAND = index("left-hand");

// The rows as the server seeds them (game/src/arms.rs); the spear's numbers
// are provisional and read from here.
const zone = (from_mm, to_mm, contact, half_thickness_mm, contact_area, flags = {}) => ({
  from_mm, to_mm, contact, half_thickness_mm, contact_area, pointed: false, soft: false, spikes: 0, ...flags,
});
const row = (grip_mm, length_mm, hands, zones) => ({
  grip_mm, contact: zones[0].contact, half_thickness_mm: zones[0].half_thickness_mm, contact_area: zones[0].contact_area,
  blade_mm: length_mm, length_mm, hands, zones,
});
const SPEAR = row(300, 2100, 2, [zone(0, 1800, "blunt", 15, 20), zone(1800, 2100, "piercing", 6, 4, { pointed: true })]);
const SWORD = row(120, 900, 1, [zone(0, 900, "edged", 2, 45)]);
const DAGGER = row(100, 280, 1, [zone(0, 280, "edged", 2, 25, { pointed: true })]);
const GLOVES = row(0, 110, 2, [zone(0, 110, "blunt", 45, 40, { soft: true })]);
const DEFS = { light: { base_momentum: 120, windup_ms: 220, active_ms: 180, recover_ms: 300 }, heavy: { base_momentum: 520, windup_ms: 460, active_ms: 220, recover_ms: 520 } };
const KINDS = ["light", "heavy"];

// standing at the origin, facing −z (Move's yaw 0): body frame = world
// turned half a turn about y
const root = { pos: [0, 0, 0], yaw: 0 };
const standing = { speed: 0, stride: 0, air: 0, boost: 0, t: 3 };
const base = Motion.angles(rig, standing);
const copy = (a) => {
  const out = {};
  for (const k in a) out[k] = a[k] instanceof Float64Array || Array.isArray(a[k]) ? Float64Array.from(a[k]) : a[k];
  return out;
};
const body = (p) => [-p[0], p[1], -p[2]]; // world → body frame for this root
const sub = (a, b) => a.map((v, i) => v - b[i]);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
const angle = (a, b) => (Math.acos(Math.max(-1, Math.min(1, dot(unit(a), unit(b))))) * 180) / Math.PI;
const swingOf = (kind, variant, pitch = 0, t0 = 1000, hold) => Attack.wield(Attack.start(DEFS[kind], kind, variant, t0, { pitch }, hold), SPEAR);
const SPEAR_LINES = spearLines(Attack.spearSpot(SPEAR));
// The posed angles (the left hand on the shaft; `state` carries its easing
// from call to call, as main.js keeps it per body) and the spear, body frame.
function poseAt(swing, t, weapon = SPEAR, state) {
  const a = Rig.clamp(rig, Attack.apply(rig, copy(base), swing, t, weapon));
  const hold = Attack.twoHands(rig, a, weapon, state, t);
  const m = Rig.matrices(rig, root, a), b = Attack.blade(rig, m, weapon);
  const tip = body(b.tip), bse = body(b.base), y = unit(sub(tip, bse));
  return { a, m, hold, tip, base: bse, y, grip: bse.map((v, k) => v - y[k] * weapon.grip_mm / 1000) };
}
function activeStage(swing, n = 80) {
  const out = [];
  for (let i = 0; i <= n; i++) out.push(poseAt(swing, swing.t0 + swing.windup + Math.min(swing.active - 1e-3, (swing.active * i) / n)));
  return out;
}

test("every_input_gives_a_thrust_variant", () => {
  const seen = new Set();
  for (const ground of [true, false]) for (const boost of [true, 0, 100, 400, null]) for (const fwd of [-1, 0, 1]) for (const side of [-1, 0, 1]) {
    const v = Attack.variant({ fwd, side, ground, boost }, "spear");
    assert.ok(SPEAR_VARIANTS.includes(v), `${JSON.stringify({ fwd, side, ground, boost })}: ${v}`);
    seen.add(v);
  }
  assert.deepEqual([...seen].sort(), [...SPEAR_VARIANTS].sort(), "every variant is reachable");
  const v = (m) => Attack.variant({ fwd: 0, side: 0, ground: true, boost: null, ...m }, "spear");
  assert.equal(v({}), "thrust");
  assert.equal(v({ fwd: 1 }), "thrust");
  assert.equal(v({ boost: true }), "lunge");
  assert.equal(v({ side: 1 }), "jab-right");
  assert.equal(v({ side: -1 }), "jab-left");
  assert.equal(v({ fwd: -1 }), "draw-thrust");
  assert.equal(v({ ground: false }), "plunge");
  // the style comes from the row; the sword's variants are as they were
  assert.equal(Weapons.style(SPEAR), "spear");
  assert.equal(Weapons.style(SWORD), "blade");
  assert.equal(Weapons.style(DAGGER), "blade");
  assert.equal(Weapons.style(GLOVES), "fists");
  assert.equal(Attack.variant({ fwd: 0, side: 1, ground: true, boost: null }, "blade"), "sweep");
  assert.equal(Attack.variant({ fwd: 0, side: 1, ground: true, boost: null }), "sweep");
});

test("the_search_tools_check_passes", () => {
  const tool = fileURLToPath(new URL("../tools/swing-keys.mjs", import.meta.url));
  const out = execFileSync(process.execPath, [tool, "check"], { encoding: "utf8" });
  assert.match(out, /all keyed swings pass/);
  for (const v of SPEAR_VARIANTS) assert.match(out, new RegExp(`spear:${v}: score`));
});

test("thrusts_run_straight_along_the_aim_line", () => {
  // light and heavy, aimed low, level and high, through Attack.apply: the
  // point within 0.04 m of its line (level: the variant's aim line; aimed
  // off level: the straight line it runs on), at least 92% of its motion
  // along the shaft and every step at least 0.9 along it (the server
  // pierces only a point running along the shaft), travelling at least
  // 0.45 m, passing within 0.05 m of the aimed spot (Attack.spearSpot from
  // the row, its height as the sword's stab's); the plunge within 0.06 m of
  // its line and 0.15 m of its spot
  const report = [];
  for (const variant of SPEAR_VARIANTS) for (const kind of KINDS) for (const pitch of [-0.4, 0, 0.4]) {
    const st = activeStage(swingOf(kind, variant, pitch));
    let line = SPEAR_LINES[variant];
    if (pitch !== 0) {
      const dir = unit(sub(st[st.length - 1].tip, st[0].tip));
      const h = Math.min(2.0, Math.max(0.25, 1.3 + 1.5 * Math.tan(pitch)));
      line = { spot: variant === "plunge" ? st[0].tip : [0, h, Attack.spearSpot(SPEAR)], dir };
      // the line it runs on: through its own first point
      const f0 = thrustFigures(st, { spot: st[0].tip, dir });
      assert.ok(f0.off <= (variant === "plunge" ? SPEAR_LIMITS.plungeOff : SPEAR_LIMITS.off), `${kind} ${variant} ${pitch}: off its own line by ${f0.off.toFixed(3)} m`);
    }
    const f = thrustFigures(st, line);
    report.push(`${kind} ${variant} ${pitch}: ${thrustText(f)}`);
    const misses = thrustMisses(variant, f).filter((m) => pitch === 0 || !/aim line/.test(m)).filter((m) => !(variant === "plunge" && pitch !== 0 && /spot/.test(m)));
    assert.deepEqual(misses, [], `${kind} ${variant} ${pitch}`);
  }
  console.log(`# spear thrusts: ${report.join("; ")}`);
});

test("no_spear_variant_sweeps", () => {
  for (const variant of SPEAR_VARIANTS) for (const kind of KINDS) for (const pitch of [-0.4, 0, 0.4]) {
    const st = activeStage(swingOf(kind, variant, pitch), 40);
    const worst = Math.max(...st.map((o) => angle(o.y, st[0].y)));
    assert.ok(worst <= 25, `${kind} ${variant} ${pitch}: the shaft turns ${worst.toFixed(1)}°`);
  }
});

test("the_left_hand_holds_the_shaft_and_lets_it_run", () => {
  // The reach test (Attack.twoHands): the shaft is in reach when the left
  // arm, held to its limits, puts the palm within 1 cm of some point of it
  // from its own place (0.45 m up the shaft) back to the right hand. In the
  // guard, through the windup and the hold of every variant the shaft is
  // in reach and the palm within 0.03 m of the shaft (between the right
  // hand and the tip), the left arm inside its limits; in the active stage
  // it holds while it can, then lets go (easing over ≥ 80 ms, never past a
  // limit); by the end of the recovery it holds the shaft again. Time runs
  // on in 10 ms steps with the easing carried over.
  const PALM_L = [0.02, -0.045, -0.01];
  let slideLo = Infinity, slideHi = -Infinity, worst = 0;
  const report = [];
  const gapOf = (o) => {
    const m = o.m, h = 16 * LEFT_HAND;
    const palm = [0, 1, 2].map((r) => m[h + 12 + r] + m[h + r] * PALM_L[0] + m[h + 4 + r] * PALM_L[1] + m[h + 8 + r] * PALM_L[2]);
    return segmentGap(body(palm), o.grip, o.tip);
  };
  const inLimits = (o, what) => {
    const c = Rig.clamp(rig, copy(o.a));
    for (const j of ["upper-left-arm", "lower-left-arm", "left-hand"]) for (let d = 0; d < o.a[j].length; d++) assert.ok(Math.abs(c[j][d] - o.a[j][d]) < 1e-6, `${what}: ${j} past its limit`);
  };
  const holds = (o, what) => {
    assert.ok(o.hold.reach, `${what}: the shaft is out of the left hand's reach (misses ${o.hold.miss.toFixed(3)} m)`);
    const gap = gapOf(o);
    worst = Math.max(worst, gap);
    assert.ok(gap <= 0.03, `${what}: the left palm is ${gap.toFixed(3)} m off the shaft`);
    slideLo = Math.min(slideLo, o.hold.slide); slideHi = Math.max(slideHi, o.hold.slide);
  };
  holds(poseAt(null, 0), "carried");
  for (const variant of SPEAR_VARIANTS) for (const kind of KINDS) {
    const state = {}, held = swingOf(kind, variant, 0, 1000, { chargeMs: 900, quicken: 0.25 });
    for (let t = 900; t < 1000; t += 10) holds(poseAt(null, t, SPEAR, state), `${kind} ${variant} guard`);
    for (let t = 1000; t <= 1000 + held.windup + 900; t += 10) {
      const o = poseAt(held, t, SPEAR, state);
      holds(o, `${kind} ${variant} ${t - 1000 < held.windup ? "windup" : "hold"} at ${t - 1000} ms`);
      inLimits(o, `${kind} ${variant}`);
    }
    const s = Attack.release(held, 1000 + held.windup + 900);
    const a0 = s.t0 + s.windup + s.holdMs, a1 = a0 + s.active, end = a1 + s.recover;
    let on = 0, n = 0, lastW = 1;
    for (let t = a0 + 10; t <= end; t += 10) {
      const o = poseAt(s, t, SPEAR, state);
      inLimits(o, `${kind} ${variant} at ${(t - s.t0).toFixed(0)} ms`);
      assert.ok(Math.abs(o.hold.w - lastW) <= 10 / 80 + 1e-9, `${kind} ${variant}: the left hand snaps (${lastW.toFixed(2)} → ${o.hold.w.toFixed(2)} in 10 ms)`);
      lastW = o.hold.w;
      if (t <= a1) { n++; if (o.hold.on && gapOf(o) <= 0.03) on++; }
    }
    const last = poseAt(s, end, SPEAR, state);
    assert.ok(last.hold.on && gapOf(last) <= 0.03, `${kind} ${variant}: back on the shaft by the end of the recovery (${gapOf(last).toFixed(3)} m)`);
    report.push(`${kind} ${variant} ${(100 * on / n).toFixed(0)}%`);
  }
  console.log(`# the left hand: within ${worst.toFixed(4)} m of the shaft in guard, windup and hold, sliding ${slideLo.toFixed(3)}..${slideHi.toFixed(3)} m toward the right hand; on the shaft for this share of the active stage: ${report.join(", ")}`);
});

test("a_released_thrust_does_not_follow_the_camera", () => {
  const begin = (kind) => Attack.wield(Attack.start(DEFS[kind], kind, "thrust", 1000, { pitch: 0 }, { chargeMs: 900, quicken: 0.25 }), SPEAR);
  let st = Attack.step({ swing: null, early: null }, { pressed: "heavy", down: () => true, cancel: false, pitch: 0 }, 1000, begin);
  // held: it aims with the camera
  st = Attack.step(st, { pressed: null, down: () => true, cancel: false, pitch: 0.3 }, 1200, begin);
  assert.equal(st.swing.aim.pitch, 0.3);
  // let go: the aim is frozen where it was
  st = Attack.step(st, { pressed: null, down: () => false, cancel: false, pitch: 0.3 }, 1600, begin);
  const swing = st.swing, path0 = Attack.path(rig, root, base, SPEAR, swing, 0, 8);
  for (const [t, pitch] of [[1650, -0.5], [1700, 0.6], [1750, 0]]) {
    st = Attack.step(st, { pressed: null, down: () => false, cancel: false, pitch }, t, begin);
    assert.equal(st.swing, swing);
    assert.equal(swing.aim.pitch, 0.3, `at ${t} the aim is still the release's`);
  }
  const path1 = Attack.path(rig, root, base, SPEAR, swing, 0, 8);
  assert.deepEqual(path1, path0, "its path is the one it was released on");
});

test("the_dagger_is_in_view_and_the_swords_guard_is_unchanged", () => {
  // first person at the default field of view (90°, wide or tall), looking
  // level from the standing eye: the dagger's point in the carried pose is
  // on screen, at the lower right
  const eye = [0, Move.eye(), 0];
  const view = Mat.lookAt(eye, [0, Move.eye(), -1], [0, 1, 0]);
  const a = Rig.clamp(rig, Attack.apply(rig, copy(base), null, 0, DAGGER)), m = Rig.matrices(rig, root, a), b = Attack.blade(rig, m, DAGGER);
  for (const aspect of [16 / 9, 800 / 1452]) {
    const vp = Mat.multiply(Mat.perspective(Math.PI / 2, aspect, 0.05, 100), view);
    for (const p of [b.tip, b.base]) {
      const w = vp[3] * p[0] + vp[7] * p[1] + vp[11] * p[2] + vp[15];
      const x = (vp[0] * p[0] + vp[4] * p[1] + vp[8] * p[2] + vp[12]) / w, y = (vp[1] * p[0] + vp[5] * p[1] + vp[9] * p[2] + vp[13]) / w;
      assert.ok(w > 0.05 && Math.abs(x) < 0.95 && Math.abs(y) < 0.95, `aspect ${aspect.toFixed(2)}: the dagger at ${x.toFixed(2)}, ${y.toFixed(2)}`);
      if (p === b.tip) assert.ok(x > 0 && y < 0, "at the lower right");
    }
  }
  // the sword's carried pose (and the mace's: no length under 400 mm) is
  // the guard it was
  const guard = (w) => Attack.apply(rig, copy(base), null, 0, w);
  assert.deepEqual(guard(SWORD), Attack.apply(rig, copy(base), null, 0));
  assert.notDeepEqual(guard(DAGGER), guard(SWORD));
  assert.equal(Attack.carryOf(DAGGER), "short");
  assert.equal(Attack.carryOf(SWORD), "blade");
  assert.equal(Attack.carryOf(SPEAR), "spear");
  // a swing's windup and recovery ease from and to its weapon's guard
  const s = Attack.wield(Attack.start(DEFS.light, "light", "slash", 0), DAGGER);
  assert.deepEqual(Attack.apply(rig, copy(base), s, s.windup + s.active + s.recover + 1), guard(DAGGER));
});

test("the_spear_is_carried_diagonally_across_the_body", () => {
  const o = poseAt(null, 0);
  // the point forward, up, and to the left of the right hand
  assert.ok(o.y[2] > 0.4 && o.y[1] > 0.2 && o.y[0] > 0.1, `the shaft points ${o.y.map((v) => v.toFixed(2))}`);
  assert.ok(o.tip[0] > o.grip[0] + 0.3, "the point well to the left of the right hand");
  assert.ok(o.hold.miss < 0.03);
});
