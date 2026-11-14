// The fists (the gloves: style "fists"): the guard, jabs, crosses, hooks
// and the hammer, the left fist for a light attack and the right for a
// heavy one, the strike's segment on the striking fist, and the gloves'
// tint on the hands.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { load } from "./load.mjs";
import { fistRun, fistFigures, fistMisses, FIST_LIMITS, FIST_STRAIGHTS } from "../tools/swing-metrics.mjs";

load(["movement.js", "mat.js", "rig.js", "ik.js", "motion.js", "attack.js", "voxels.js", "weapons.js", "paint.js"]);
const { Rig, Attack, Voxels, Weapons, Paint } = window;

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
  }
  assert.deepEqual(lines, []);
});

test("every_input_gives_a_fist_variant", () => {
  const v = (move) => Attack.variant({ fwd: 0, side: 0, ground: true, boost: null, ...move }, "fists");
  assert.equal(v({}), "jab");
  assert.equal(v({ fwd: 1 }), "straight");
  assert.equal(v({ fwd: -1 }), "jab");
  // strafing either way: a hook, the kind's fist's (named by the fist)
  assert.equal(swingOf("light", v({ side: 1 })).variant, "hook-left");
  assert.equal(swingOf("light", v({ side: -1 })).variant, "hook-left");
  assert.equal(swingOf("heavy", v({ side: 1 })).variant, "hook-right");
  assert.equal(swingOf("heavy", v({ side: -1 })).variant, "hook-right");
  assert.equal(v({ ground: false }), "hammer");
  assert.equal(v({ boost: 50 }), "lunging-straight");
  // a heavy jab is a cross, a light cross a jab
  assert.equal(swingOf("heavy", "jab").variant, "cross");
  assert.equal(swingOf("light", "cross").variant, "jab");
  assert.equal(swingOf("light", "hook-right").variant, "hook-left", "a light hook is the left fist's");
});

test("light_is_the_left_fist_and_heavy_the_right", () => {
  assert.equal(swingOf("light", "jab").hand, "left");
  assert.equal(swingOf("heavy", "cross").hand, "right");
  for (const [kind, moving, still] of [["light", "upper-left-arm", "upper-right-arm"], ["heavy", "upper-right-arm", "upper-left-arm"]]) {
    for (const v of VARIANTS) {
      const s = swingOf(kind, v), mid = s.windup + s.active / 2;
      const guard = posedAt(null, 0).a, hit = posedAt(s, mid).a, low = still.replace("upper", "lower");
      assert.notDeepEqual(Array.from(hit[moving]), Array.from(guard[moving]), `${kind} ${v}: ${moving} punches`);
      // the guarding arm's elbow as in the guard (its shoulder turned against the waist's twist)
      assert.deepEqual(Array.from(hit[low]), Array.from(guard[low]), `${kind} ${v}: ${low} keeps its guard`);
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
  // the sword's segment: the right hand's when no hand is given; in the
  // left hand, the mirror of the right's (here the body frame is the world:
  // either-hand.test.mjs)
  const SWORD = { contact: "edged", grip_mm: 120, blade_mm: 900, length_mm: 900, half_thickness_mm: 10, contact_area: 45 };
  const bones = Rig.matrices(rig, ROOT, Rig.zero(rig));
  assert.deepEqual(Attack.blade(rig, bones, SWORD, "right"), Attack.blade(rig, bones, SWORD));
  const l = Attack.blade(rig, bones, SWORD, "left"), r = Attack.blade(rig, bones, SWORD);
  for (const end of ["base", "tip"]) assert.ok(Math.hypot(l[end][0] + r[end][0], l[end][1] - r[end][1], l[end][2] - r[end][2]) < 1e-6, `the left ${end} mirrors the right's`);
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
  // a hook sweeps inward across the body from its fist's own side (x: the
  // body's left): the left fist's from +x toward and past the centre
  // plane, the right's from −x; at the spot it travels that way
  const run = (kind) => fistRun(ENV, kind, "hook-left").samples.filter((x) => x.stage === "active");
  const L = run("light"), R = run("heavy");
  assert.ok(L[0].knuckles[0] > 0.15 && L[L.length - 1].knuckles[0] < 0, `left hook: x ${L[0].knuckles[0].toFixed(2)} → ${L[L.length - 1].knuckles[0].toFixed(2)}`);
  assert.ok(R[0].knuckles[0] < -0.15 && R[R.length - 1].knuckles[0] > 0, `right hook: x ${R[0].knuckles[0].toFixed(2)} → ${R[R.length - 1].knuckles[0].toFixed(2)}`);
  for (const kind of ["light", "heavy"]) {
    const r = fistRun(ENV, kind, "hook-left"), f = fistFigures(r.swing.variant, r, Attack.fistSpot(rig, r.swing), LIMITS, guardOf(kind));
    assert.ok(f.inward, `${kind} hook arrives sweeping inward`);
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
  // one grasping hand punches for both kinds (Attack.fistHand)
  assert.equal(Attack.canSwing(GLOVES, "light", { left: false, right: true }), true, "no left: the right jabs too");
  assert.equal(Attack.canSwing(GLOVES, "heavy", { left: false, right: true }), true, "the right still crosses");
  assert.equal(Attack.canSwing(GLOVES, "heavy", { left: true, right: false }), true, "no right: the left crosses too");
  assert.equal(Attack.canSwing(GLOVES, "light", { left: true, right: false }), true);
  assert.equal(Attack.canSwing(GLOVES, "light", { left: false, right: false }), false, "no hand: no punch");
  // any other weapon: the hand that holds it (the right when not given)
  const SWORD = { contact: "edged", grip_mm: 120, blade_mm: 900, half_thickness_mm: 10, contact_area: 45 };
  assert.equal(Attack.canSwing(SWORD, "light", { left: false, right: true }), true);
  assert.equal(Attack.canSwing(SWORD, "light", { left: true, right: false }), false);
  assert.equal(Attack.canSwing(SWORD, "light", { left: true, right: false }, "left"), true, "held in the left");
  // and a swing is not begun without it (Attack.step with a maker that asks)
  const make = (grasp) => (kind) => (Attack.canSwing(GLOVES, kind, grasp) ? Attack.wield(Attack.start(DEFS[kind], kind, "jab", 0), GLOVES, { grasp }) : null);
  const press = (grasp, kind) => Attack.step({ swing: null, early: null }, { pressed: kind, down: () => true, cancel: false, pitch: 0 }, 0, make(grasp)).swing;
  assert.equal(press({ left: false, right: false }, "light"), null);
  assert.equal(press({ left: false, right: true }, "light").hand, "right");
  assert.equal(press({ left: false, right: true }, "heavy").hand, "right");
});

test("the_other_arm_keeps_its_guard_through_a_punch", () => {
  // in the body's frame: the guarding fist within FIST_LIMITS.guard (0.12 m)
  // of where it is in the guard, through every punch, aimed high and low
  assert.equal(FIST_LIMITS.guard, 0.12);
  for (const kind of ["light", "heavy"]) for (const v of VARIANTS) for (const charge of [0, 1]) for (const pitch of [-0.4, 0, 0.4]) {
    const run = fistRun(ENV, kind, v, { charge, pitch });
    const g = guardOf(kind);
    let worst = 0;
    for (const x of run.samples) worst = Math.max(worst, Math.hypot(...x.guard.map((c, k) => c - g[k])));
    assert.ok(worst <= FIST_LIMITS.guard, `${kind} ${v} pitch ${pitch}: the other fist ${worst.toFixed(3)} m off its guard`);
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

test("a_hammer_from_a_jump_comes_down_on_the_head", () => {
  // thrown with the feet `h` above the floor, aimed (at the world height a
  // standing aim gives) at the face of a standing clone just ahead: the
  // knuckles pass within 0.08 m of it wherever the arm can reach it
  const FACE = [0, 1.6, 0.6], pitch = Math.atan2(FACE[1] - 1.3, FACE[2]);
  const reached = [];
  for (const h of [0.2, 0.6, 1.0]) for (const kind of ["light", "heavy"]) {
    const run = fistRun(ENV, kind, "hammer", { pitch, height: h }), spot = [FACE[0], FACE[1] - h, FACE[2]];
    const act = run.samples.filter((x) => x.stage === "active");
    let near = Infinity, reach = 0;
    // (how far the knuckles get from the shoulder: the arm's reach)
    const { bones } = posedAt(run.swing, run.swing.windup + run.swing.active / 2);
    const sh = origin(bones, ix(kind === "light" ? "upper-left-arm" : "upper-right-arm"));
    for (const x of act) {
      near = Math.min(near, Math.hypot(...x.knuckles.map((v, k) => v - spot[k])));
      reach = Math.max(reach, Math.hypot(...x.knuckles.map((v, k) => v - sh[k])));
    }
    const reachable = Math.hypot(...spot.map((v, k) => v - sh[k])) <= reach;
    if (reachable) {
      assert.ok(near <= 0.08, `from ${h} m (${kind}): ${near.toFixed(3)} m from the face`);
      reached.push(h);
    } else {
      // out of reach: it still comes down toward it, as low as it can
      assert.ok(act[act.length - 1].knuckles[1] < act[0].knuckles[1] - 0.2, `from ${h} m (${kind}) it still comes down`);
    }
  }
  assert.ok(reached.includes(0.2), "it connects from a low jump");
});

test("stains_wait_for_their_strikes_reply", () => {
  const q = Paint.stainQueue();
  // a reply in time: nothing painted until it says something was removed
  assert.deepEqual(Paint.stainKeep(q, 1, ["a", "b"]), []);
  assert.deepEqual(Paint.stainReply(q, 1, 4).sort(), ["a", "b"]);
  assert.deepEqual(Paint.stainKeep(q, 1, ["c"]), ["c"], "after it, contact paints at once");
  // a bruise only: never painted
  Paint.stainKeep(q, 2, ["d"]);
  assert.deepEqual(Paint.stainReply(q, 2, 0), []);
  assert.deepEqual(Paint.stainKeep(q, 2, ["e"]), []);
  assert.equal(q.get(2).keys.size, 0, "a late frame after a bruise keeps nothing");
  // a late reply (its cut long over) still paints
  Paint.stainKeep(q, 3, ["f"]);
  Paint.stainKeep(q, 4, ["g"]); // a second strike before the first's reply
  assert.deepEqual(Paint.stainReply(q, 4, 2), ["g"]);
  assert.deepEqual(Paint.stainReply(q, 3, 1), ["f"]);
  // refused: forgotten
  Paint.stainKeep(q, 5, ["h"]);
  Paint.stainRefused(q, 5);
  assert.deepEqual(Paint.stainReply(q, 5, 3), []);
  // bounded: the last STAIN_STRIKES strikes
  for (let id = 10; id < 30; id++) Paint.stainKeep(q, id, [`k${id}`]);
  assert.ok(q.size <= Paint.STAIN_STRIKES);
  assert.deepEqual(Paint.stainReply(q, 29, 1), ["k29"]);
  assert.deepEqual(Paint.stainReply(q, 10, 1), [], "the oldest was dropped");
});
