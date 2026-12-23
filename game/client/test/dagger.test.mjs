// The dagger stabs (style "dagger"): every attack drives the point along
// the blade, from the guard at the hip and ribs out to full extension.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { load } from "./load.mjs";
import { DAGGER_VARIANTS, DAGGER_LIMITS, DAGGER_STRAIGHT, daggerRun, stabFiguresOf, stabMissesOf, stabTextOf } from "../tools/swing-metrics.mjs";

load(["movement.js", "mat.js", "rig.js", "ik.js", "motion.js", "attack.js", "cut.js", "voxels.js", "weapons.js"]);
const { Rig, Motion, Attack, Weapons } = window;
const fixture = JSON.parse(fs.readFileSync(new URL("../../tests/fixtures/poses.json", import.meta.url), "utf8"));
const rig = Rig.build(fixture.anatomy, fixture.voxel_mm);

// the rows as game/src/arms.rs seeds them (provisional, read from here)
const zone = (from_mm, to_mm, contact, half_thickness_mm, contact_area, flags = {}) => ({ from_mm, to_mm, contact, half_thickness_mm, contact_area, pointed: false, soft: false, spikes: 0, ...flags });
const row = (grip_mm, length_mm, hands, zones) => ({ grip_mm, contact: zones[0].contact, half_thickness_mm: zones[0].half_thickness_mm, contact_area: zones[0].contact_area, blade_mm: length_mm, length_mm, hands, zones });
const DAGGER = row(100, 280, 1, [zone(0, 280, "edged", 2, 25, { pointed: true, pierce_pm: 500 })]);
const SWORD = row(120, 900, 1, [zone(0, 900, "edged", 2, 45)]);
const MACE = row(120, 700, 1, [zone(0, 520, "blunt", 12, 1900), zone(520, 700, "blunt", 45, 1700)]);
const STAR = row(120, 850, 1, [zone(0, 660, "blunt", 12, 1900), zone(660, 850, "blunt", 50, 1850, { spikes: 3 })]);
const DEFS = { light: { windup_ms: 120, active_ms: 110, recover_ms: 180 }, heavy: { windup_ms: 280, active_ms: 140, recover_ms: 320 } };
const KINDS = ["light", "heavy"];
const base = Motion.angles(rig, { speed: 0, stride: 0, air: 0, boost: 0, t: 3 });
const ENV = { rig, Attack, row: DAGGER, defs: DEFS, base };
const copy = (a) => { const o = {}; for (const k in a) o[k] = a[k] instanceof Float64Array ? Float64Array.from(a[k]) : a[k]; return o; };
const PITCHES = [-0.6, 0, 0.35]; // aimed at the knee, the chest, the face, 0.65 m ahead

test("the_dagger_has_its_own_style_and_every_input_stabs", () => {
  assert.equal(Attack.style(DAGGER), "dagger");
  for (const w of [SWORD, MACE, STAR]) assert.equal(Attack.style(w), "blade");
  assert.equal(Attack.carryOf(DAGGER), "short");
  const v = (m) => Attack.variant({ fwd: 0, side: 0, ground: true, boost: null, ...m }, "dagger");
  assert.equal(v({}), "stab");
  assert.equal(v({ fwd: 1 }), "stab");
  assert.equal(v({ boost: true }), "lunge");
  assert.equal(v({ side: 1 }), "hook-stab-right");
  assert.equal(v({ side: -1 }), "hook-stab-left");
  assert.equal(v({ fwd: -1 }), "draw-stab");
  assert.equal(v({ ground: false }), "plunge");
  // every one a thrust: it starts outside the skin, the server's axis rule
  // applies and the reticle is the ring
  for (const variant of DAGGER_VARIANTS) {
    const s = Attack.wield(Attack.start(DEFS.light, "light", variant, 0), DAGGER);
    assert.equal(s.style, "dagger");
    assert.equal(Attack.drivesIn(s, DAGGER), true, variant);
  }
  // the sword's swings are as they were
  assert.equal(Attack.variant({ fwd: 0, side: 1, ground: true, boost: null }, "blade"), "sweep");
});

test("every_stab_drives_along_the_blade_to_the_spot", () => {
  // light and heavy, uncharged and fully charged, aimed at the knee, the
  // chest and the face: the server's cosine at least 0.9 over the last 60%
  // of the active stage (the hooks' last 40%); within 0.05 m of the aimed
  // spot; the straight stabs and the lunge travel at least 0.45 m; a hook
  // comes in from its side; the plunge comes down
  const rows = [];
  for (const variant of DAGGER_VARIANTS) for (const kind of KINDS) for (const pitch of PITCHES) for (const charge of [0, 1]) {
    const f = stabFiguresOf(variant, daggerRun(ENV, kind, variant, { pitch, charge }));
    assert.deepEqual(stabMissesOf(f), [], `${kind} ${variant} pitch ${pitch} charge ${charge}: ${stabTextOf(f)}`);
    if (pitch === 0) rows.push(`${kind} ${variant} ${charge}: ${stabTextOf(f)}`);
  }
  console.log(`# dagger stabs (aimed level): ${rows.join("; ")}`);
});

test("a_charge_draws_the_stab_further_back", () => {
  for (const variant of ["stab", "draw-stab"]) for (const kind of KINDS) {
    const t = [0, 1].map((charge) => stabFiguresOf(variant, daggerRun(ENV, kind, variant, { charge })).travel);
    assert.ok(t[1] > t[0] + 0.05, `${kind} ${variant}: ${t.map((x) => x.toFixed(2))}`);
  }
  // heavy draws back further than light
  for (const variant of ["stab", "draw-stab"]) {
    const t = KINDS.map((kind) => stabFiguresOf(variant, daggerRun(ENV, kind, variant, {})).travel);
    assert.ok(t[1] > t[0], `${variant}: light ${t[0].toFixed(2)}, heavy ${t[1].toFixed(2)}`);
  }
});

test("the_aimed_spot_runs_from_the_thigh_to_the_face", () => {
  // the stab's spot (Attack.daggerSpot) as the camera pitches: from at or
  // under 0.85 m (the thigh: a low aim no longer dips the body, so standing
  // the stab reaches no lower; it reached the knee, 0.55 m, with the dip)
  // up to at least 1.5 m (the face), rising with the pitch, about 0.6 m
  // ahead, and the stab passes within 0.05 m of it all the way
  let lo = Infinity, hi = -Infinity, last = -Infinity;
  for (let pitch = -1.2; pitch <= 0.9 + 1e-9; pitch += 0.1) {
    const run = daggerRun(ENV, "light", "stab", { pitch }), f = stabFiguresOf("stab", run);
    assert.ok(run.spot[1] >= last - 1e-9, `pitch ${pitch.toFixed(1)}: the spot rises with the pitch`);
    last = run.spot[1];
    if (f.near <= DAGGER_LIMITS.near) { lo = Math.min(lo, run.spot[1]); hi = Math.max(hi, run.spot[1]); }
  }
  assert.ok(lo <= 0.85 && hi >= 1.5, `the spot reached runs ${lo.toFixed(2)}..${hi.toFixed(2)} m`);
  console.log(`# dagger: the aimed spot runs ${lo.toFixed(2)}..${hi.toFixed(2)} m high`);
});

test("no_joint_leaves_its_limits_or_jumps", () => {
  // every 5 ms through every variant's whole swing (windup from the short
  // guard, hold, active, recovery back to it), uncharged and charged,
  // aimed low, level and high: Rig.clamp changes nothing on the right arm
  // and the waist; no joint turns more than 12° in 5 ms outside the active
  // stage, nor more than ACTIVE_JUMP in it (a stab drives 0.4-0.7 m in
  // 80-140 ms: the elbow straightens and the wrist turns that fast)
  const J = ["torso", "upper-right-arm", "lower-right-arm", "right-hand"], ACTIVE_JUMP = 22;
  let worst = 0, worstOff = 0;
  for (const variant of DAGGER_VARIANTS) for (const kind of KINDS) for (const pitch of PITCHES) for (const charge of [0, 1]) {
    const s = Attack.wield(Attack.start(DEFS[kind], kind, variant, 0, { pitch }, { chargeMs: 900, quicken: 0.25 }), DAGGER);
    Attack.release(s, s.windup + 900 * charge);
    let prev = null;
    for (let t = 0; t <= s.windup + s.holdMs + s.active + s.recover + 5; t += 5) {
      const a = Attack.apply(rig, copy(base), s, t, DAGGER), c = Rig.clamp(rig, copy(a)), q = J.flatMap((j) => Array.from(a[j]));
      for (const j of J) for (let d = 0; d < a[j].length; d++) assert.ok(Math.abs(c[j][d] - a[j][d]) < 1e-6, `${kind} ${variant} ${pitch} at ${t} ms: ${j} past its limit`);
      if (prev) {
        const step = Math.max(...q.map((x, k) => Math.abs(x - prev[k]))), stage = Attack.phase(s, t).stage, active = stage === "active" || Attack.phase(s, t - 5).stage === "active";
        if (active) worst = Math.max(worst, step); else worstOff = Math.max(worstOff, step);
        assert.ok(step <= (active ? ACTIVE_JUMP : DAGGER_LIMITS.jump), `${kind} ${variant} ${pitch} charge ${charge} at ${t} ms (${stage}): a joint turns ${step.toFixed(1)}° in 5 ms`);
      }
      prev = q;
    }
  }
  console.log(`# dagger: a joint turns at most ${worstOff.toFixed(1)}° in 5 ms outside the active stage, ${worst.toFixed(1)}° in it`);
});

test("the_dagger_reaches_further_with_a_stab", () => {
  // the point's furthest from the body's centre (horizontally), per
  // variant, aimed level, fully charged: at least 0.7 m for the straight
  // stabs and the lunge (the sword's swings got it to 0.65-0.82 m)
  const rows = [];
  for (const variant of DAGGER_VARIANTS) {
    const f = stabFiguresOf(variant, daggerRun(ENV, "heavy", variant, { charge: 1 }));
    if (DAGGER_STRAIGHT.has(variant)) assert.ok(f.reach >= 0.7, `${variant} reaches ${f.reach.toFixed(2)} m`);
    rows.push(`${variant} ${f.reach.toFixed(2)} m`);
  }
  console.log(`# dagger reach: ${rows.join(", ")}`);
});

test("the_carried_dagger_is_the_short_guard_and_swings_ease_back_to_it", () => {
  const guard = Attack.apply(rig, copy(base), null, 0, DAGGER);
  for (const variant of DAGGER_VARIANTS) {
    const s = Attack.wield(Attack.start(DEFS.light, "light", variant, 0), DAGGER);
    assert.deepEqual(Attack.apply(rig, copy(base), s, s.windup + s.active + s.recover + 1, DAGGER), guard, `${variant}: back in the guard`);
    // the windup begins from it (continuously)
    const a0 = Attack.apply(rig, copy(base), s, 0, DAGGER);
    for (const j of ["upper-right-arm", "lower-right-arm", "right-hand"]) for (let d = 0; d < a0[j].length; d++) assert.ok(Math.abs(a0[j][d] - guard[j][d]) < 1e-6, `${variant}: starts from the guard`);
  }
});

test("crouched_a_dagger_or_spear_plunges_unless_it_strafes_or_steps_in", () => {
  const v = (m, style, kind = "light") => Attack.variant({ fwd: 0, side: 0, ground: true, boost: null, crouch: true, ...m }, style, kind);
  for (const style of ["dagger", "spear", "spear1"]) {
    for (const m of [{}, { fwd: -1 }, { boost: true }]) assert.equal(v(m, style), "crouch-plunge", `${style} ${JSON.stringify(m)}`);
    for (const m of [{}, { fwd: -1 }, { boost: true }, { fwd: 1 }]) assert.equal(v(m, style, "heavy"), "crouch-plunge", `${style} heavy ${JSON.stringify(m)}`);
    // strafing, its blow to that side; a light one moving forward, its thrust
    for (const kind of ["light", "heavy"]) for (const side of [1, -1]) assert.equal(v({ side }, style, kind), Attack.variant({ fwd: 0, side, ground: true, boost: null }, style, kind), `${style} ${kind} side ${side}`);
    assert.equal(v({ fwd: 1 }, style), Attack.variant({ fwd: 1, side: 0, ground: true, boost: null }, style), `${style} forward`);
  }
  // a shield's heavy drives the rim down, its light is still the shove
  assert.equal(v({}, "shield", "heavy"), "rim-down");
  assert.equal(v({}, "shield", "light"), "shove");
  // the gloves and bare fists stamp (both kinds; in the air still the hammer)
  assert.equal(v({}, "fists"), "stomp");
  assert.equal(v({ fwd: 1 }, "fists", "heavy"), "stomp");
  assert.equal(v({ ground: false }, "fists"), "hammer");
  // the sword, the mace and the morning star slam (attack.test.mjs has theirs)
  assert.equal(v({}, "blade"), "slam");
  assert.equal(v({}, "blade2", "heavy"), "slam");
  // not crouched: as before
  assert.equal(Attack.variant({ fwd: 0, side: 0, ground: true, boost: null, crouch: false }, "dagger"), "stab");
  assert.equal(Attack.variant({ fwd: 0, side: 0, ground: true, boost: null }, "spear"), "thrust");
});
