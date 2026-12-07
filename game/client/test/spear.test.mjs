import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { load } from "./load.mjs";
import { SPEAR_LIMITS, SPEAR_VARIANTS, SPEAR_FULL, SPEAR_JAB, strokeRun, thrustFigures, thrustMisses, thrustText, segmentGap, serverCos } from "../tools/swing-metrics.mjs";

load(["movement.js", "mat.js", "rig.js", "ik.js", "motion.js", "attack.js", "cut.js", "voxels.js", "weapons.js"]);
const { Move, Mat, Rig, Motion, Attack, Weapons } = window;

const fixture = JSON.parse(fs.readFileSync(new URL("../../tests/fixtures/poses.json", import.meta.url), "utf8"));
const rig = Rig.build(fixture.anatomy, fixture.voxel_mm);
const index = (id) => rig.parts.findIndex((p) => p.id === id);
const HAND = index("right-hand"), LEFT_HAND = index("left-hand");

// The rows as the server seeds them (game/src/arms.rs): the spear held a
// third of the way up (800 mm of butt behind the rear hand, 1600 mm ahead:
// shaft to 1300, head to 1600); the old row (grip 300, length 2100) is
// still thrust straight. The numbers are provisional and read from here.
const zone = (from_mm, to_mm, contact, half_thickness_mm, contact_area, flags = {}) => ({
  from_mm, to_mm, contact, half_thickness_mm, contact_area, pointed: false, soft: false, spikes: 0, ...flags,
});
const row = (grip_mm, length_mm, hands, zones) => ({
  grip_mm, contact: zones[0].contact, half_thickness_mm: zones[0].half_thickness_mm, contact_area: zones[0].contact_area,
  blade_mm: length_mm, length_mm, hands, zones,
});
const SPEAR = row(800, 1600, 2, [zone(0, 1300, "blunt", 15, 20), zone(1300, 1600, "piercing", 6, 4, { pointed: true })]);
const OLD_SPEAR = row(300, 2100, 2, [zone(0, 1800, "blunt", 15, 20), zone(1800, 2100, "piercing", 6, 4, { pointed: true })]);
const HEAD = (w) => [w.zones[1].from_mm / w.length_mm, 0.9, 0.95, 1]; // where the server judges the point (serverCos)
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
const swingOf = (kind, variant, pitch = 0, t0 = 1000, hold, weapon = SPEAR) => Attack.wield(Attack.start(DEFS[kind], kind, variant, t0, { pitch }, hold), weapon);
const ENV = { rig, Attack, row: SPEAR, defs: DEFS, base };
// The posed angles (the left hand on the shaft; `state` carries its easing
// from call to call, as main.js keeps it per body) and the spear, body frame.
function poseAt(swing, t, weapon = SPEAR, state, from = base) {
  const a = Rig.clamp(rig, Attack.apply(rig, copy(from), swing, t, weapon));
  const hold = Attack.twoHands(rig, a, weapon, state, t);
  const m = Rig.matrices(rig, root, a), b = Attack.blade(rig, m, weapon);
  const tip = body(b.tip), bse = body(b.base), y = unit(sub(tip, bse));
  return { a, m, hold, tip, base: bse, y };
}

test("every_input_gives_a_thrust_variant", () => {
  const seen = new Set();
  for (const crouch of [false, true]) for (const ground of [true, false]) for (const boost of [true, 0, 100, 400, null]) for (const fwd of [-1, 0, 1]) for (const side of [-1, 0, 1]) {
    const v = Attack.variant({ fwd, side, ground, boost, crouch }, "spear");
    assert.ok(SPEAR_VARIANTS.includes(v), `${JSON.stringify({ fwd, side, ground, boost, crouch })}: ${v}`);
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
  assert.equal(Weapons.style(DAGGER), "dagger");
  assert.equal(Weapons.style(GLOVES), "fists");
  assert.equal(Attack.variant({ fwd: 0, side: 1, ground: true, boost: null }, "blade"), "sweep");
  assert.equal(Attack.variant({ fwd: 0, side: 1, ground: true, boost: null }), "sweep");
});

test("the_search_tools_check_passes", () => {
  const tool = fileURLToPath(new URL("../tools/swing-keys.mjs", import.meta.url));
  const out = execFileSync(process.execPath, [tool, "check"], { encoding: "utf8" });
  assert.match(out, /all keyed swings pass/);
  for (const v of SPEAR_VARIANTS) assert.match(out, new RegExp(`spear:${v} light:`));
});

test("thrusts_run_straight_along_the_shaft", () => {
  // Every variant, light and heavy, aimed low, level and high, uncharged,
  // half and fully charged, through Attack.path (swing-metrics strokeRun):
  // the point within 0.04 m of its own straight line (the plunge 0.06), at
  // least 92% of its motion along the shaft and every step at least 0.85
  // along it, and as the server judges the 12 samples a strike sends at
  // least 0.9 (from contacts at u 0 .. 0.9); passing within 0.05 m of the
  // aimed spot (Attack.spearSpot: the point at mid-thrust for that charge)
  // looking level and low (high, the spot is past the spear's reach and
  // it thrusts as high as it can).
  const report = [];
  for (const variant of SPEAR_VARIANTS) for (const kind of KINDS) for (const pitch of [-0.4, 0, 0.4]) for (const charge of [0, 0.5, 1]) {
    const run = strokeRun(ENV, kind, variant, { pitch, charge }), f = thrustFigures(run.st, run.spot);
    f.server = 1;
    for (const u of [0, 0.25, 0.5, 0.75, 0.9]) f.server = Math.min(f.server, serverCos(Attack.path(rig, { pos: [0, 0, 0], yaw: Math.PI }, base, SPEAR, run.swing, u, 12), HEAD(SPEAR)));
    const misses = thrustMisses(variant, f, { charge: pitch === 0 ? charge : null, aimed: pitch <= 0 });
    assert.deepEqual(misses, [], `${kind} ${variant} pitch ${pitch} charge ${charge}`);
    if (pitch === 0 && charge !== 0.5) report.push(`${kind} ${variant} ${charge}: ${thrustText(f)}`);
  }
  console.log(`# spear thrusts (level): ${report.join("; ")}`);
});

test("no_spear_variant_sweeps", () => {
  // the shaft turns at most 25° through the active stage, every variant,
  // light and heavy, aimed low, level and high, uncharged and charged
  let most = 0;
  for (const variant of SPEAR_VARIANTS) for (const kind of KINDS) for (const pitch of [-0.4, 0, 0.4]) for (const charge of [0, 1]) {
    const st = strokeRun(ENV, kind, variant, { pitch, charge }).st;
    const worst = Math.max(...st.map((o) => angle(o.y, st[0].y)));
    most = Math.max(most, worst);
    assert.ok(worst <= 25, `${kind} ${variant} ${pitch} charge ${charge}: the shaft turns ${worst.toFixed(1)}°`);
  }
  console.log(`# spear: the shaft turns at most ${most.toFixed(2)}° through an active stage`);
});

test("a_charge_draws_further_back_and_the_thrust_ends_in_the_same_place", () => {
  // looking level: an uncharged thrust's point travels 0.40-0.55 m (a
  // quick jab), a fully charged thrust's at least 0.85 m (the thrust,
  // lunge and draw-thrust); at the end of the active stage the point is
  // in the same place whatever the charge; the further it starts back,
  // the more it charged
  const rows = [];
  for (const variant of SPEAR_VARIANTS) for (const kind of KINDS) {
    const runs = [0, 0.5, 1].map((charge) => strokeRun(ENV, kind, variant, { charge }).st);
    const travel = runs.map((st) => Math.hypot(...sub(st[st.length - 1].tip, st[0].tip)));
    if (SPEAR_JAB.has(variant)) assert.ok(travel[0] >= SPEAR_LIMITS.jab[0] && travel[0] <= SPEAR_LIMITS.jab[1], `${kind} ${variant}: an uncharged thrust travels ${travel[0].toFixed(2)} m`);
    if (SPEAR_FULL.has(variant)) assert.ok(travel[2] >= SPEAR_LIMITS.full, `${kind} ${variant}: a charged thrust travels ${travel[2].toFixed(2)} m`);
    assert.ok(travel[0] < travel[1] && travel[1] < travel[2], `${kind} ${variant}: the charge draws it back further (${travel.map((t) => t.toFixed(2))})`);
    for (const st of runs) assert.ok(Math.hypot(...sub(st[st.length - 1].tip, runs[0][runs[0].length - 1].tip)) < 0.01, `${kind} ${variant}: the same full extension`);
    rows.push(`${kind} ${variant} ${travel.map((t) => t.toFixed(2)).join("/")}`);
  }
  console.log(`# spear point travel (uncharged / half / full): ${rows.join(", ")}`);
});

test("held_the_draw_deepens_and_the_shaft_does_not_turn", () => {
  // through the hold, every 50 ms from the end of the windup to full
  // charge, aimed low, level and high: the shaft's direction stays within
  // 1° of where it was at the end of the windup; the rear hand travels
  // back at least 0.3 m (the thrust's); the waist winds back (twist) and
  // leans back as the charge builds
  const rows = [];
  for (const variant of ["thrust", "lunge", "draw-thrust"]) for (const kind of KINDS) for (const pitch of [-0.4, 0, 0.4]) {
    const s = swingOf(kind, variant, pitch, 0, { chargeMs: 900, quicken: 0.25 });
    const first = poseAt(s, s.windup);
    let worst = 0, last = first;
    for (let t = s.windup; t <= s.windup + 900; t += 50) {
      const o = poseAt(s, t);
      worst = Math.max(worst, angle(o.y, first.y));
      assert.ok(o.a.torso[0] <= last.a.torso[0] + 1e-6 && o.a.torso[1] <= last.a.torso[1] + 0.5, `${kind} ${variant} ${pitch}: the waist winds back as it charges`);
      last = o;
    }
    const back = dot(sub(first.base, last.base), first.y);
    assert.ok(worst < 1, `${kind} ${variant} ${pitch}: the shaft turns ${worst.toFixed(2)}° while held`);
    // (aimed low the deepest draw is held back, so the lead hand keeps the shaft)
    if (variant === "thrust") assert.ok(back >= (pitch < 0 ? 0.03 : 0.3), `${kind} ${variant} ${pitch}: the rear hand draws back only ${back.toFixed(2)} m`);
    if (pitch !== 0.4) rows.push(`${kind} ${variant} ${pitch}: drawn back ${back.toFixed(2)} m, waist ${first.a.torso[0].toFixed(0)}°/${first.a.torso[1].toFixed(0)}° → ${last.a.torso[0].toFixed(0)}°/${last.a.torso[1].toFixed(0)}° (twist/lean), shaft turns ${worst.toFixed(2)}°`);
  }
  console.log(`# the draw while held: ${rows.join("; ")}`);
});

test("the_server_finds_every_thrust_running_along_its_shaft_walking_too", () => {
  // the server's judgement (serverCos) while walking (motion's gait at 4
  // m/s under the thrust), uncharged, half and fully charged, aimed low,
  // level and high: at least 0.9 everywhere
  const rows = [];
  const walking = Motion.angles(rig, { speed: 4, stride: 0.75, air: 0, boost: 0, t: 3 });
  for (const variant of SPEAR_VARIANTS) for (const kind of KINDS) {
    let worst = 1;
    for (const charge of [0, 0.5, 1]) for (const pitch of [-0.4, 0, 0.4]) {
      const s = swingOf(kind, variant, pitch, 1000, { chargeMs: 900, quicken: 0.25 });
      Attack.release(s, 1000 + s.windup + 900 * charge);
      for (const u of [0, 0.25, 0.5, 0.75, 0.9]) {
        const c = serverCos(Attack.path(rig, root, walking, SPEAR, s, u, 12), HEAD(SPEAR));
        worst = Math.min(worst, c);
        assert.ok(c >= 0.9, `${kind} ${variant} charge ${charge} pitch ${pitch} walking from u ${u}: the server finds only ${c.toFixed(3)}`);
      }
    }
    rows.push(`${kind} ${variant} ${worst.toFixed(3)}`);
  }
  console.log(`# the server's least cosine walking: ${rows.join(", ")}`);
});

test("the_old_row_thrusts_straight_too", () => {
  // the row as it was (grip 300, length 2100): the same paths, its point
  // 2.1 m ahead of the rear hand; straight and pierced, level and low
  for (const variant of SPEAR_VARIANTS) for (const kind of KINDS) for (const pitch of [-0.4, 0]) for (const charge of [0, 1]) {
    const run = strokeRun({ ...ENV, row: OLD_SPEAR }, kind, variant, { pitch, charge }), f = thrustFigures(run.st, run.spot);
    f.server = 1;
    for (const u of [0, 0.5, 0.9]) f.server = Math.min(f.server, serverCos(Attack.path(rig, { pos: [0, 0, 0], yaw: Math.PI }, base, OLD_SPEAR, run.swing, u, 12), HEAD(OLD_SPEAR)));
    assert.deepEqual(thrustMisses(variant, f, { aimed: true }), [], `old row: ${kind} ${variant} pitch ${pitch} charge ${charge}`);
  }
});

test("no_joint_leaves_its_limits", () => {
  // the right arm and the waist, every 10 ms through every variant's whole
  // swing (guard, windup, hold, active, recovery), uncharged and charged,
  // aimed low, level and high: Rig.clamp changes nothing
  for (const variant of SPEAR_VARIANTS) for (const kind of KINDS) for (const pitch of [-0.4, 0, 0.4]) for (const charge of [0, 1]) {
    const s = swingOf(kind, variant, pitch, 0, { chargeMs: 900, quicken: 0.25 });
    Attack.release(s, s.windup + 900 * charge);
    for (let t = 0; t <= s.windup + s.holdMs + s.active + s.recover; t += 10) {
      const a = Attack.apply(rig, copy(base), s, t, SPEAR), c = Rig.clamp(rig, copy(a));
      for (const j of ["torso", "upper-right-arm", "lower-right-arm", "right-hand"]) for (let d = 0; d < a[j].length; d++) {
        assert.ok(Math.abs(c[j][d] - a[j][d]) < 1e-6, `${kind} ${variant} ${pitch} at ${t} ms: ${j} past its limit`);
      }
    }
  }
});

test("the_spear_is_held_up_the_shaft_with_the_butt_behind", () => {
  // the weapon's base (Attack.blade) is the rear palm; the model's butt
  // (grip_mm of it) runs on behind the hand: Attack.swordMatrix puts the
  // model's row 0 at the palm, and its last butt row grip_mm behind it
  const a = Rig.clamp(rig, Attack.apply(rig, copy(base), null, 0, SPEAR)), m = Rig.matrices(rig, root, a), b = Attack.blade(rig, m, SPEAR);
  const h = 16 * HAND, P = Attack._internals.PALM, palm = [0, 1, 2].map((r) => m[h + 12 + r] + m[h + r] * P[0] + m[h + 4 + r] * P[1] + m[h + 8 + r] * P[2]);
  assert.ok(Math.hypot(...sub(b.base, palm)) < 1e-6, "the base is the palm");
  assert.ok(Math.abs(Math.hypot(...sub(b.tip, b.base)) - 1.6) < 1e-6);
  const M = Attack.swordMatrix(rig, m, SPEAR, 0.02), at = (y) => [0, 1, 2].map((r) => M[12 + r] + M[4 + r] * y * 0.02 - M[r] * 0.01);
  const cells = Weapons.model(SPEAR, 20), lo = Math.min(...cells.map((c) => c.y));
  assert.ok(Math.hypot(...sub(at(0), b.base)) < 0.015, "row 0 at the palm");
  assert.ok(Math.abs(dot(sub(at(lo), b.base), unit(sub(b.tip, b.base))) + 0.8) < 0.04, "the butt 0.8 m behind");
  // a one-handed weapon's base is still grip_mm ahead of the palm
  const s = Attack.blade(rig, m, SWORD);
  assert.ok(Math.abs(Math.hypot(...sub(s.base, palm)) - 0.12) < 1e-6);
});

test("the_left_hand_holds_the_shaft_and_lets_it_run", () => {
  // The lead hand (Attack.twoHands) holds where the shaft passes its own
  // spot in front of the lower chest, so the shaft slides through it.
  // Light and heavy, uncharged, half and fully charged, aimed from -0.4
  // (low: there the deepest draw is held back, SPEAR_LOW_DRAW) to +0.2,
  // standing (and walking, aimed level), time running on in 5 ms steps with the hand's state
  // carried over (from a fresh state 300 ms before the guard is judged):
  // in the guard, through the windup and the hold it holds, within 0.03 m
  // of the shaft; it lets go only after the first tenth of the active stage (as
  // the rear hand comes up to it); by the end of the recovery it holds
  // again. Throughout: the left arm inside its limits, no left-arm joint
  // turning more than 12° in 5 ms, and while it holds the palm moving at
  // most 30 mm in 5 ms in the body's frame (the shaft slides through the
  // hand; the hand does not jump; in the active stage, the chest lunging
  // in and letting go included, 45 mm).
  const PALM_L = Attack._internals.PALM_L;
  let lo = Infinity, hi = -Infinity, worst = 0, worstStep = 0, worstTurn = 0, worstActive = 0;
  const report = [];
  const palmOf = (o) => {
    const m = o.m, h = 16 * LEFT_HAND;
    return body([0, 1, 2].map((r) => m[h + 12 + r] + m[h + r] * PALM_L[0] + m[h + 4 + r] * PALM_L[1] + m[h + 8 + r] * PALM_L[2]));
  };
  const gapOf = (o) => segmentGap(palmOf(o), o.base, o.tip);
  const ARMJ = ["upper-left-arm", "lower-left-arm", "left-hand"];
  const anglesOf = (o) => ARMJ.flatMap((j) => Array.from(o.a[j]));
  const inLimits = (o, what) => {
    const c = Rig.clamp(rig, copy(o.a));
    for (const j of ARMJ) for (let d = 0; d < o.a[j].length; d++) assert.ok(Math.abs(c[j][d] - o.a[j][d]) < 1e-6, `${what}: ${j} past its limit`);
  };
  const holds = (o, what) => {
    assert.ok(o.hold.reach && o.hold.on, `${what}: the left hand does not hold the shaft (misses ${o.hold.miss.toFixed(3)} m)`);
    const gap = gapOf(o);
    worst = Math.max(worst, gap);
    assert.ok(gap <= 0.03, `${what}: the left palm is ${gap.toFixed(3)} m off the shaft`);
    lo = Math.min(lo, o.hold.place); hi = Math.max(hi, o.hold.place);
  };
  const guard = poseAt(null, 0);
  holds(guard, "carried");
  assert.ok(guard.hold.place >= 0.45 && guard.hold.place <= 0.55, `in the guard the lead hand is ${guard.hold.place.toFixed(2)} m up the shaft`);
  const runs = [];
  for (const pitch of [-0.4, -0.2, 0, 0.2]) for (const charge of [0, 0.5, 1]) for (const speed of pitch === 0 ? [0, 4] : [0]) runs.push({ pitch, charge, speed });
  for (const variant of SPEAR_VARIANTS) for (const kind of KINDS) for (const { pitch, charge, speed } of runs) {
    const what = `${kind} ${variant} pitch ${pitch}${charge ? ` charged ${charge}` : ""}${speed ? " walking" : ""}`;
    const from = Motion.angles(rig, { speed, stride: 0.3, air: 0, boost: 0, t: 3 });
    const state = {}, s = swingOf(kind, variant, pitch, 1000, { chargeMs: 900, quicken: 0.25 });
    const rel = 1000 + s.windup + 900 * charge;
    let prev = null, firstOff = null, end = Infinity;
    for (let t = 600; t <= end; t += 5) {
      if (t === rel) { Attack.release(s, rel); end = s.t0 + s.windup + s.holdMs + s.active + s.recover; }
      const swing = t < 1000 ? null : s, o = poseAt(swing, t, SPEAR, state, from), ph = swing ? Attack.phase(s, t) : { stage: "guard", u: 0 };
      inLimits(o, `${what} at ${t - 1000} ms`);
      if (t >= 900 && (ph.stage === "guard" || ph.stage === "windup" || ph.stage === "hold")) holds(o, `${what} ${ph.stage} at ${t - 1000} ms`);
      if (ph.stage === "active" && firstOff === null && !o.hold.on) firstOff = ph.u;
      const now = { ang: anglesOf(o), palm: palmOf(o), on: o.hold.on, tip: o.tip };
      if (prev && t >= 900) {
        const turn = Math.max(...now.ang.map((x, k) => Math.abs(x - prev.ang[k])));
        worstTurn = Math.max(worstTurn, turn);
        assert.ok(turn <= 12, `${what} at ${t - 1000} ms: a left-arm joint turns ${turn.toFixed(1)}° in 5 ms`);
        if (now.on && prev.on) {
          // (in the active stage the body itself lunges in)
          const step = Math.hypot(...sub(now.palm, prev.palm)), most = ph.stage === "active" ? 0.045 : 0.03;
          if (ph.stage !== "active") worstStep = Math.max(worstStep, step); else worstActive = Math.max(worstActive, step);
          assert.ok(step <= most, `${what} at ${t - 1000} ms (${ph.stage}): the palm jumps ${(1000 * step).toFixed(1)} mm in 5 ms`);
        }
      }
      prev = now;
      if (t > end - 5) assert.ok(o.hold.on && gapOf(o) <= 0.03, `${what}: back on the shaft by the end of the recovery (${gapOf(o).toFixed(3)} m)`);
    }
    assert.ok(firstOff === null || firstOff >= 0.1, `${what}: it lets go at ${firstOff} of the active stage`);
    if (!speed && charge !== 0.5) report.push(`${kind} ${variant} ${pitch}${charge ? " charged" : ""} ${firstOff === null ? "never" : firstOff.toFixed(2)}`);
  }
  console.log(`# the lead hand: within ${worst.toFixed(4)} m of the shaft in guard, windup and hold, ${lo.toFixed(2)}..${hi.toFixed(2)} m up the shaft (guard ${guard.hold.place.toFixed(2)}); holding, the palm moves at most ${(1000 * worstStep).toFixed(1)} mm in 5 ms outside the active stage, ${(1000 * worstActive).toFixed(1)} mm in it; a joint turns at most ${worstTurn.toFixed(1)}° in 5 ms; lets go at (of the active stage, standing): ${report.join(", ")}`);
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
  // the gloves (style fists, 110 mm) are not a short weapon: no carried
  // weapon pose but the fists' own guard (Task 12: both arms; fists.test.mjs)
  assert.equal(Attack.carryOf(GLOVES), "fists");
  const fists = Attack.apply(rig, copy(base), null, 0, GLOVES);
  assert.deepEqual(Array.from(fists["upper-right-arm"]), Attack._internals.FIST_GUARD.slice(0, 3));
  assert.deepEqual(Array.from(fists["upper-left-arm"]), Attack._internals.FIST_GUARD.slice(0, 3));
  // a swing's windup and recovery ease from and to its weapon's guard
  const s = Attack.wield(Attack.start(DEFS.light, "light", "slash", 0), DAGGER);
  assert.deepEqual(Attack.apply(rig, copy(base), s, s.windup + s.active + s.recover + 1), guard(DAGGER));
});

test("the_spears_guard_is_low_and_forward", () => {
  // the shaft 15-30° above level, the point forward (and turned in across
  // the body), both hands on it
  const o = poseAt(null, 0), up = (Math.asin(o.y[1]) * 180) / Math.PI;
  assert.ok(up >= 15 && up <= 30, `the shaft is ${up.toFixed(1)}° above level`);
  assert.ok(o.y[2] > 0.8, `the point forward: ${o.y.map((v) => v.toFixed(2))}`);
  assert.ok(o.hold.on && o.hold.miss < 0.03);
  console.log(`# spear guard: the shaft ${up.toFixed(1)}° up, the lead hand ${o.hold.place.toFixed(2)} m up the shaft`);
});

// (fix-ups, call 3) The finishing blow crouched is the drive: the shaft
// pitched well down (the old low thrust along the floor was 8°), in two
// hands and in one, not turned by the aim; through Attack.path the point
// comes down at the floor ahead.
test("the_spears_finishing_blow_drives_down", () => {
  const I = Attack._internals, v = I.SPEAR_VARIANTS["crouch-plunge"];
  assert.equal(v.family, "drive");
  assert.equal(v.aim, 0);
  assert.ok(I.SPEAR_DRIVE_PATHS.drive.pitch <= -20, "two hands: 20° down or more");
  assert.ok(I.SPEAR1_DRIVE_PATHS.drive.pitch <= -40, "one hand: 40° down or more");
  assert.ok(I.STROKES.spear.families.drive === I.SPEAR_DRIVE_PATHS && I.STROKES.spear1.families.drive === I.SPEAR1_DRIVE_PATHS);
});
