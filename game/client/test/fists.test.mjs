// The fists (the gloves: style "fists"): the guard, jabs, crosses, hooks
// and the hammer, the left fist for a light attack and the right for a
// heavy one, the strike's segment on the striking fist, and the gloves'
// tint on the hands.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { load } from "./load.mjs";
import { fistRun, fistFigures, fistMisses, FIST_LIMITS, FIST_STRAIGHTS } from "../tools/swing-metrics.mjs";

load(["movement.js", "mat.js", "rig.js", "ik.js", "motion.js", "attack.js", "voxels.js", "weapons.js"]);
const { Rig, Attack, Voxels, Weapons } = window;

const fixture = JSON.parse(fs.readFileSync(new URL("../../tests/fixtures/poses.json", import.meta.url), "utf8"));
const rig = Rig.build(fixture.anatomy, fixture.voxel_mm);
const ix = (id) => rig.parts.findIndex((p) => p.id === id);
// the gloves' row as game/src/arms.rs seeds it
const GLOVES = {
  contact: "blunt", grip_mm: 0, length_mm: 110, blade_mm: 110, hands: 2, half_thickness_mm: 42, contact_area: 300,
  zones: [{ from_mm: 0, to_mm: 110, contact: "blunt", half_thickness_mm: 42, contact_area: 300, soft: true }],
};
const DEFS = { light: { windup_ms: 100, active_ms: 120, recover_ms: 160 }, heavy: { windup_ms: 220, active_ms: 140, recover_ms: 260 } };
const ENV = { rig, Rig, Attack, gloves: GLOVES, defs: DEFS };
const KEYS = ["torso", "upper-left-arm", "lower-left-arm", "left-hand", "upper-right-arm", "lower-right-arm", "right-hand"];
const LIMITS = KEYS.flatMap((k) => rig.joints[k].dofs);
const ROOT = { pos: [0, 0, 0], yaw: Math.PI }; // body frame = world
const VARIANTS = ["jab", "straight", "lunging-straight", "hook-left", "hook-right", "hammer"];
const swingOf = (kind, variant, pitch = 0) => Attack.wield(Attack.start(DEFS[kind], kind, variant, 0, { pitch }), GLOVES);
const posedAt = (swing, t) => {
  const a = Rig.zero(rig);
  Attack.apply(rig, a, swing, t, GLOVES);
  return { a, bones: Rig.matrices(rig, ROOT, Rig.clamp(rig, a)) };
};
const origin = (b, i) => [b[16 * i + 12], b[16 * i + 13], b[16 * i + 14]];
const guardOf = (kind) => fistRun(ENV, kind, kind === "light" ? "jab" : "cross").samples[0].guard;

test("the_fists_check_passes_for_both_arms", () => {
  // every variant, the left fist (light) and the right (heavy), aimed at
  // -0.4, 0 and 0.4, uncharged and fully charged
  const lines = [];
  for (const v of VARIANTS) for (const kind of ["light", "heavy"]) for (const pitch of [-0.4, 0, 0.4]) for (const charge of [0, 1]) {
    const run = fistRun(ENV, kind, v, { pitch, charge });
    const f = fistFigures(run.swing.variant, run, Attack.fistSpot(rig, run.swing), LIMITS, guardOf(kind));
    const m = fistMisses(f);
    if (m.length) lines.push(`${kind} ${run.swing.variant} pitch ${pitch} charge ${charge}: ${m.join("; ")}`);
    if (pitch === 0 && charge === 0) console.log(`# ${kind} ${run.swing.variant}: near ${f.near.toFixed(3)} m, travel ${f.travel.toFixed(2)} m, along ${(100 * f.along).toFixed(1)}%, turn ${f.turn.toFixed(0)}°, sideways ${(100 * f.lateral).toFixed(0)}%, down ${(100 * f.down).toFixed(0)}%, joint step ${f.jump.toFixed(1)}°`);
  }
  assert.deepEqual(lines, []);
});

test("every_input_gives_a_fist_variant", () => {
  const v = (move) => Attack.variant({ fwd: 0, side: 0, ground: true, boost: null, ...move }, "fists");
  assert.equal(v({}), "jab");
  assert.equal(v({ fwd: 1 }), "straight");
  assert.equal(v({ fwd: -1 }), "jab");
  assert.equal(v({ side: 1 }), "hook-right");
  assert.equal(v({ side: -1 }), "hook-left");
  assert.equal(v({ ground: false }), "hammer");
  assert.equal(v({ boost: 50 }), "lunging-straight");
  // a heavy jab is a cross, a light cross a jab
  assert.equal(swingOf("heavy", "jab").variant, "cross");
  assert.equal(swingOf("light", "cross").variant, "jab");
  assert.equal(swingOf("light", "hook-left").variant, "hook-left");
});

test("light_is_the_left_fist_and_heavy_the_right", () => {
  assert.equal(swingOf("light", "jab").hand, "left");
  assert.equal(swingOf("heavy", "cross").hand, "right");
  for (const [kind, moving, still] of [["light", "upper-left-arm", "upper-right-arm"], ["heavy", "upper-right-arm", "upper-left-arm"]]) {
    for (const v of VARIANTS) {
      const s = swingOf(kind, v), mid = s.windup + s.active / 2;
      const guard = posedAt(null, 0).a, hit = posedAt(s, mid).a;
      assert.notDeepEqual(Array.from(hit[moving]), Array.from(guard[moving]), `${kind} ${v}: ${moving} punches`);
      assert.deepEqual(Array.from(hit[still]), Array.from(guard[still]), `${kind} ${v}: ${still} keeps its guard`);
    }
  }
  // the left arm's punch is the right arm's mirrored: light and heavy share
  // the straight's keys, and at mid-strike (σ 0 for both) the wrists mirror
  // about the body's centre plane
  const sl = swingOf("light", "straight"), sr = swingOf("heavy", "straight");
  const lt = posedAt(sl, sl.windup + sl.active * 0.5), rt = posedAt(sr, sr.windup + sr.active * 0.5);
  const kl = origin(lt.bones, ix("left-hand")), kr = origin(rt.bones, ix("right-hand"));
  assert.ok(Math.abs(kl[0] + kr[0]) < 0.03 && Math.abs(kl[1] - kr[1]) < 0.03 && Math.abs(kl[2] - kr[2]) < 0.03, `mirrored: ${kl} / ${kr}`);
});

test("the_punch_segment_is_the_striking_fist", () => {
  for (const [kind, hand] of [["light", "left-hand"], ["heavy", "right-hand"]]) {
    const s = swingOf(kind, "jab"), { bones } = posedAt(s, s.windup + s.active / 2);
    const seg = Attack.blade(rig, bones, GLOVES, s.hand), h = ix(hand);
    assert.deepEqual(seg.base, origin(bones, h), `${kind}: from the ${hand}'s wrist`);
    const along = seg.tip.map((v, k) => v - seg.base[k]);
    assert.ok(Math.abs(Math.hypot(...along) - 0.11) < 1e-6, "110 mm: the zone's 0..110");
    const down = [-bones[16 * h + 4], -bones[16 * h + 5], -bones[16 * h + 6]];
    assert.ok(along.every((v, k) => Math.abs(v / 0.11 - down[k]) < 1e-6), "along the hand toward the knuckles");
    // Attack.path's samples (what the strike sends) are the same segment
    const path = Attack.path(rig, ROOT, Rig.zero(rig), GLOVES, s, 0.5, 1)[0];
    assert.ok(path.base.every((v, k) => Math.abs(v - seg.base[k]) < 1e-6) && path.tip.every((v, k) => Math.abs(v - seg.tip[k]) < 1e-6));
  }
  // the sword's segment is unchanged by the hand argument
  const SWORD = { contact: "edged", grip_mm: 120, blade_mm: 900, length_mm: 900, half_thickness_mm: 10, contact_area: 45 };
  const bones = Rig.matrices(rig, ROOT, Rig.zero(rig));
  assert.deepEqual(Attack.blade(rig, bones, SWORD, "left"), Attack.blade(rig, bones, SWORD));
});

test("hooks_come_round_and_straights_go_straight", () => {
  for (const kind of ["light", "heavy"]) {
    for (const v of VARIANTS) {
      const run = fistRun(ENV, kind, v), f = fistFigures(run.swing.variant, run, Attack.fistSpot(rig, run.swing), LIMITS, guardOf(kind));
      if (FIST_STRAIGHTS.has(v)) {
        assert.ok(f.along >= FIST_LIMITS.along && f.travel >= FIST_LIMITS.travel, `${kind} ${v}: ${(100 * f.along).toFixed(1)}%, ${f.travel.toFixed(2)} m`);
        assert.ok(f.turn < 45, `${kind} ${v} does not come round: ${f.turn.toFixed(0)}°`);
      } else if (v === "hammer") {
        assert.ok(f.down >= FIST_LIMITS.down, `${kind} hammer: ${(100 * f.down).toFixed(0)}% down`);
      } else {
        assert.ok(f.turn >= FIST_LIMITS.turn && f.lateral >= FIST_LIMITS.lateral, `${kind} ${v}: ${f.turn.toFixed(0)}°, ${(100 * f.lateral).toFixed(0)}% sideways`);
        assert.ok(f.along < 0.6, `${kind} ${v} is no straight`);
      }
    }
  }
  // the hooks travel the way they are named (x: the body's left)
  const way = (kind, v) => {
    const act = fistRun(ENV, kind, v).samples.filter((x) => x.stage === "active");
    return act[act.length - 1].knuckles[0] - act[0].knuckles[0];
  };
  for (const kind of ["light", "heavy"]) {
    assert.ok(way(kind, "hook-left") > 0.2, `${kind} hook-left travels left`);
    assert.ok(way(kind, "hook-right") < -0.2, `${kind} hook-right travels right`);
  }
});

test("the_guard_holds_both_fists_up", () => {
  const { a, bones } = posedAt(null, 0);
  for (const side of ["left", "right"]) {
    const h = ix(`${side}-hand`), e = ix(`lower-${side}-arm`), w = origin(bones, h), el = origin(bones, e);
    const k = w.map((v, r) => v - bones[16 * h + 4 + r] * 0.11);
    assert.ok(k[1] > 1.38 && k[1] < 1.6, `${side} fist at the chin's height: ${k[1].toFixed(2)}`);
    assert.ok(k[2] > 0.15 && k[2] < 0.4, `${side} fist in front: ${k[2].toFixed(2)}`);
    assert.ok(Math.abs(k[0]) < 0.2 && (side === "left" ? k[0] > 0 : k[0] < 0), `${side} fist on its side of the chin: ${k[0].toFixed(2)}`);
    assert.ok(el[1] < w[1] - 0.1, `${side} elbow down`);
    assert.ok(Math.abs(el[0]) < 0.25, `${side} elbow in: ${el[0].toFixed(2)}`);
    assert.equal(a[`${side}-fingers`][0], 90, "a fist");
    // in view looking level in first person: below the eye, within the
    // lower part of a 90° view
    const eye = [0, window.Move.eye(), 0];
    const below = Math.atan2(eye[1] - k[1], k[2]) * 180 / Math.PI;
    assert.ok(below > 5 && below < 40, `${side} fist ${below.toFixed(0)}° below the eye`);
  }
  // the left shoulder a little forward: the waist turned right
  assert.ok(a.torso[0] < -4 && a.torso[0] > -15, `twist ${a.torso[0]}`);
  // the legs untouched
  const plain = Rig.zero(rig);
  for (const key of ["left-leg", "right-leg", "left-knee", "right-knee", "left-foot", "right-foot"]) assert.deepEqual(Array.from(a[key]), Array.from(plain[key]));
});

test("a_hand_that_cannot_grasp_does_not_punch", () => {
  const all = { left: true, right: true };
  assert.equal(Attack.canSwing(GLOVES, "light", all), true);
  assert.equal(Attack.canSwing(GLOVES, "heavy", all), true);
  assert.equal(Attack.canSwing(GLOVES, "light", { left: false, right: true }), false, "no left: no jab");
  assert.equal(Attack.canSwing(GLOVES, "heavy", { left: false, right: true }), true, "the right still crosses");
  assert.equal(Attack.canSwing(GLOVES, "heavy", { left: true, right: false }), false, "no right: no cross");
  assert.equal(Attack.canSwing(GLOVES, "light", { left: true, right: false }), true);
  // any other weapon: the right hand, as before
  const SWORD = { contact: "edged", grip_mm: 120, blade_mm: 900, half_thickness_mm: 10, contact_area: 45 };
  assert.equal(Attack.canSwing(SWORD, "light", { left: false, right: true }), true);
  assert.equal(Attack.canSwing(SWORD, "light", { left: true, right: false }), false);
  // and a swing is not begun without it (Attack.step with a maker that asks)
  const make = (grasp) => (kind) => (Attack.canSwing(GLOVES, kind, grasp) ? Attack.wield(Attack.start(DEFS[kind], kind, "jab", 0), GLOVES) : null);
  const press = (grasp, kind) => Attack.step({ swing: null, early: null }, { pressed: kind, down: () => true, cancel: false, pitch: 0 }, 0, make(grasp)).swing;
  assert.equal(press({ left: false, right: true }, "light"), null);
  assert.equal(press({ left: false, right: true }, "heavy").hand, "right");
});

test("the_other_arm_keeps_its_guard_through_a_punch", () => {
  for (const kind of ["light", "heavy"]) for (const v of VARIANTS) for (const charge of [0, 1]) {
    const run = fistRun(ENV, kind, v, { charge });
    const g = guardOf(kind);
    let worst = 0;
    for (const x of run.samples) worst = Math.max(worst, Math.hypot(...x.guard.map((c, k) => c - g[k])));
    assert.ok(worst <= FIST_LIMITS.guard, `${kind} ${v}: the other fist ${worst.toFixed(3)} m off its guard`);
  }
  // and it comes back to the guard after the punch
  const s = swingOf("heavy", "hook-left"), after = posedAt(s, s.windup + s.active + s.recover + 1).a, guard = posedAt(null, 0).a;
  for (const k of ["upper-right-arm", "lower-right-arm", "right-hand", "upper-left-arm"]) assert.deepEqual(Array.from(after[k]), Array.from(guard[k]));
});

test("a_held_punch_is_drawn_back_and_held", () => {
  const s = Attack.wield(Attack.start(DEFS.heavy, "heavy", "jab", 0, { pitch: 0 }, { chargeMs: 1000, quicken: 0.25 }), GLOVES);
  const atEnd = posedAt(s, s.windup).a, later = posedAt(s, s.windup + 600).a;
  assert.deepEqual(Array.from(later["upper-right-arm"]), Array.from(atEnd["upper-right-arm"]), "held still while it charges");
  assert.equal(Attack.phase(s, s.windup + 600).stage, "hold");
  Attack.release(s, s.windup + 600);
  assert.ok(s.charge > 0.5);
  const hit = posedAt(s, s.windup + 600 + s.active * 0.9).a;
  assert.notDeepEqual(Array.from(hit["upper-right-arm"]), Array.from(atEnd["upper-right-arm"]), "let go, it is thrown");
});

test("gloves_darken_the_wearers_hands", () => {
  const set = Voxels.create();
  const HAND = ix("right-hand"), ARM = ix("lower-right-arm");
  Voxels.put(set, HAND, 0, -2, 0, 0, 0, null, 0);
  Voxels.put(set, HAND, 3, -2, 0, 0, 0, null, 2); // bruised
  Voxels.put(set, ARM, 0, -2, 0, 0, 0);
  const wear = { parts: new Set([HAND]), rgb: [62, 42, 30], mix: 0.8 };
  const plain = Voxels.exposed(set), worn = Voxels.exposed(set, null, null, wear);
  const colour = (r, part, x) => {
    for (let i = 0; i < r.count; i++) if (r.parts[i] === part && r.positions[3 * i] === x) return Array.from(r.colors.subarray(3 * i, 3 * i + 3));
  };
  const glove = Voxels.COLORS[0].map((k, c) => Math.round(k + (wear.rgb[c] - k) * 0.8));
  assert.deepEqual(colour(worn, HAND, 0), glove);
  assert.notDeepEqual(colour(worn, HAND, 3), glove, "a bruise still shows on top");
  assert.deepEqual(colour(worn, ARM, 0), colour(plain, ARM, 0), "the forearm is bare");
  assert.deepEqual(Voxels.exposed(set, null, null, null).colors, plain.colors, "none worn: as before");
});
