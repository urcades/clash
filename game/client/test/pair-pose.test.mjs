// Two items carried (stage 3D-1, planning call 13): each one-handed blade
// or short item low at its own side (Attack.CARRIES.side, `Attack.carry`
// with `paired`), posed one arm at a time; a lone item's carry unchanged;
// a bare punch beside a held item thrown with one arm (`swing.oneArm`).
import test from "node:test";
import assert from "node:assert/strict";
import { rig, ARMS } from "../tools/record-strike-lines.mjs";
import { segmentGap } from "../tools/swing-metrics.mjs";
import { loneCarries, emptyPunch } from "./one-item-pins.mjs";

const { Rig, Motion, Attack, Weapons, Overhead } = window;

const SWORD = ARMS.weapons.broadsword, DAGGER = ARMS.weapons.dagger, MACE = ARMS.weapons.mace, FIST = ARMS.weapons.fist;
const ROWS = { broadsword: SWORD, dagger: DAGGER, mace: MACE };
const root = { pos: [0, 0, 0], yaw: 0 }; // facing −z, its left −x (as attack.test.mjs's FWD, LEFT)
const standing = { speed: 0, stride: 0, air: 0, boost: 0, t: 3 };
const walking = (k, n) => ({ speed: 5, stride: (2.3 * k) / n, air: 0, boost: 0, t: 3 });
const crouched = { ...standing, crouch: 0.3 };
const FRAME = 1000 / 60;
const ARM = { right: ["upper-right-arm", "lower-right-arm", "right-hand", "right-fingers"], left: ["upper-left-arm", "lower-left-arm", "left-hand", "left-fingers"] };
const other = (hand) => (hand === "left" ? "right" : "left");

const snap = (a) => Object.fromEntries(Object.keys(rig.joints).filter((k) => a[k]).map((k) => [k, Array.from(a[k])]));
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dist = (a, b) => Math.hypot(...sub(a, b));
const mid = (s) => s.base.map((v, k) => (v + s.tip[k]) / 2);
const bladeOf = (a, row, hand) => Attack.blade(rig, Rig.matrices(rig, root, a), row, hand);
// the least distance between two segments (one sampled finely against the other)
function gap(s, t) {
  let least = Infinity;
  for (let i = 0; i <= 200; i++) {
    const p = s.base.map((v, k) => v + ((s.tip[k] - v) * i) / 200);
    least = Math.min(least, segmentGap(p, t.base, t.tip));
  }
  return least;
}
// a pair carried: `right` in the right hand, `left` in the left
function pair(m, right, left, order = ["right", "left"]) {
  const a = Motion.angles(rig, m);
  for (const hand of order) Attack.carry(rig, a, hand === "right" ? right : left, hand, 1, true);
  return a;
}
// Rig.clamp would change nothing: the largest change it makes, degrees
function clampMoves(a) {
  const b = Rig.clamp(rig, JSON.parse(JSON.stringify(snap(a))));
  let most = 0;
  for (const k in b) if (Array.isArray(b[k])) b[k].forEach((v, i) => { most = Math.max(most, Math.abs(v - a[k][i])); });
  return most;
}
const swingOf = (id, kind, variant, hand, t0, opts = {}) =>
  Attack.wield(Attack.start(ARMS.attacks[`${id}/${kind}`], kind, variant, t0, { pitch: 0 }), ROWS[id] || ARMS.weapons[id], { hand, grip: 1, ...opts });

// recorded at ced5c11 (before 3D) by one-item-pins.mjs: never re-record
const LONE_CARRIES_CED5C11 = "1513a416089e047d1ba055b4e465d8759236b74d", EMPTY_PUNCH_CED5C11 = "78273ae02c3bca44981502298f48ec9d0193869c";

test("a_lone_weapons_carry_is_unchanged", () => {
  // every carried family in either hand, as before this stage: today's call,
  // and Attack.carry with `paired` false and absent
  assert.equal(loneCarries(rig), LONE_CARRIES_CED5C11, "Attack.apply's carry");
  assert.equal(loneCarries(rig, "carry"), LONE_CARRIES_CED5C11, "Attack.carry, paired false");
  assert.equal(loneCarries(rig, "absent"), LONE_CARRIES_CED5C11, "Attack.carry, paired absent");
  for (const id of ["broadsword", "mace", "dagger"]) for (const hand of ["right", "left"]) for (const m of [standing, walking(3, 8)]) {
    const today = Attack.apply(rig, Motion.angles(rig, m), null, 0, ROWS[id], hand, 1);
    assert.deepEqual(snap(Attack.carry(rig, Motion.angles(rig, m), ROWS[id], hand, 1, false)), snap(today), `${id} ${hand}`);
    assert.deepEqual(snap(Attack.carry(rig, Motion.angles(rig, m), ROWS[id], hand, 1)), snap(today), `${id} ${hand}, paired absent`);
    assert.deepEqual(snap(Attack.apply(rig, Motion.angles(rig, m), null, 0, ROWS[id], hand, 1, false)), snap(today));
  }
  // the family: today's without `paired`, the side carry with it
  assert.equal(Attack.carryOf(SWORD, 1), "blade");
  assert.equal(Attack.carryOf(DAGGER, 1, false), "short");
  assert.equal(Attack.carryOf(SWORD, 1, true), "side");
  assert.equal(Attack.carryOf(DAGGER, 1, true), "side");
  assert.equal(Attack.carryOf(ARMS.weapons.spear, 2, true), "spear", "not a blade or short item: its own carry");
  assert.equal(Attack.carryOf(ARMS.weapons["spear-1h"], 1, true), "spear1");
  assert.equal(Attack.carryOf(FIST, 1, true), "fists");
  assert.ok(Attack.CARRIES.side, "the side carry is a carried family");
});

test("a_pair_is_carried_low_at_the_sides", () => {
  const a = pair(standing, SWORD, DAGGER), m = Rig.matrices(rig, root, a);
  const hips = rig.parts.findIndex((p) => p.id === "hips"), centre = m[16 * hips + 12];
  const hand = (side) => { const i = rig.parts.findIndex((p) => p.id === `${side}-hand`); return [m[16 * i + 12], m[16 * i + 13], m[16 * i + 14]]; };
  const r = bladeOf(a, SWORD, "right"), l = bladeOf(a, DAGGER, "left");
  assert.ok(r.tip[1] < hand("right")[1], `the sword's tip is lower than its hand (${r.tip[1].toFixed(3)} / ${hand("right")[1].toFixed(3)})`);
  assert.ok(l.tip[1] < hand("left")[1], `the dagger's tip is lower than its hand (${l.tip[1].toFixed(3)} / ${hand("left")[1].toFixed(3)})`);
  // the body's left is −x in the world at yaw 0
  const rOut = mid(r)[0] - centre, lOut = centre - mid(l)[0];
  assert.ok(rOut >= 0.15 && rOut <= 0.45, `the sword's middle ${rOut.toFixed(3)} m to the right`);
  assert.ok(lOut >= 0.15 && lOut <= 0.45, `the dagger's middle ${lOut.toFixed(3)} m to the left`);
  // the two solids (their middle lines less their half thicknesses)
  const apart = gap(r, l) - (SWORD.half_thickness_mm + DAGGER.half_thickness_mm) / 1000;
  assert.ok(apart >= 0.3, `the two solids ${apart.toFixed(3)} m apart`);
  // the point forward and down: 35° below level, 10° outward (within 3°)
  for (const [s, out] of [[r, 1], [l, -1]]) {
    const d = sub(s.tip, s.base), len = Math.hypot(...d);
    assert.ok(Math.abs(Math.asin(-d[1] / len) * 180 / Math.PI - 35) < 3, "35° below level");
    assert.ok(Math.abs(Math.atan2(out * d[0], -d[2]) * 180 / Math.PI - 10) < 3, "10° outward");
  }
});

test("the_side_carry_stays_inside_the_joint_limits", () => {
  const poses = [["standing", standing], ["crouched", crouched], ...Array.from({ length: 16 }, (_, k) => [`walking ${k}/16`, walking(k, 16)])];
  for (const [name, m] of poses) {
    for (const [right, left] of [[SWORD, DAGGER], [DAGGER, SWORD], [MACE, SWORD]]) {
      const a = pair(m, right, left);
      assert.equal(clampMoves(a), 0, `${name}: Rig.clamp changes nothing`);
    }
  }
});

test("the_left_side_carry_is_the_rights_mirror", () => {
  // (the waist upright, so the mirror is the body's own)
  const base = () => { const a = Motion.angles(rig, standing); a.torso[0] = a.torso[1] = a.torso[2] = 0; return a; };
  for (const row of [SWORD, DAGGER, MACE]) {
    const r = Attack.carry(rig, base(), row, "right", 1, true), l = Attack.carry(rig, base(), row, "left", 1, true);
    for (let n = 0; n < 3; n++) {
      const rv = Array.from(r[ARM.right[n]]), lv = Array.from(l[ARM.left[n]]);
      rv.forEach((v, i) => assert.ok(Math.abs(v - lv[i]) < 1e-9, `${ARM.left[n]}[${i}]: the same values (mirrored by the rig's sign)`));
    }
    const rb = bladeOf(r, row, "right"), lb = bladeOf(l, row, "left");
    for (const k of ["base", "tip"]) {
      assert.ok(Math.abs(rb[k][0] + lb[k][0]) < 1e-6 && Math.abs(rb[k][1] - lb[k][1]) < 1e-6 && Math.abs(rb[k][2] - lb[k][2]) < 1e-6, `the ${k} mirrored`);
    }
  }
});

test("a_swing_from_the_side_carry_starts_and_ends_without_a_jump", () => {
  const T0 = 1000;
  const cases = [];
  for (const kind of ["light", "heavy"]) {
    for (const v of ["slash", "sweep", "backhand", "stab", "chop", "lunge"]) for (const hand of ["right", "left"]) cases.push(["broadsword", kind, v, hand]);
    for (const v of ["stab", "lunge", "draw-stab", "hook-stab-right", "hook-stab-left"]) for (const hand of ["right", "left"]) cases.push(["dagger", kind, v, hand]);
  }
  for (const [id, kind, v, hand] of cases) {
    const row = ROWS[id], partner = id === "broadsword" ? DAGGER : SWORD;
    const swing = swingOf(id, kind, v, hand, T0, { paired: true });
    assert.equal(swing.carry, "side", "a swing of one of two items starts from the side carry");
    const end = T0 + swing.windup + swing.active + swing.recover;
    const frame = (t, sw) => {
      const a = pair(standing, hand === "right" ? row : partner, hand === "right" ? partner : row);
      if (sw) Attack.apply(rig, a, sw, t, row, hand, 1, true);
      return bladeOf(a, row, hand).tip;
    };
    const carried = frame(T0 - FRAME, null);
    const first = frame(T0 + FRAME, swing), last = frame(end - FRAME, swing), after = frame(end + FRAME, swing);
    assert.ok(dist(carried, first) < 0.08, `${id} ${kind} ${v} ${hand}: into the windup ${dist(carried, first).toFixed(3)} m`);
    assert.ok(dist(last, carried) < 0.08, `${id} ${kind} ${v} ${hand}: out of the recovery ${dist(last, carried).toFixed(3)} m`);
    assert.ok(dist(after, carried) < 1e-9, `${id} ${kind} ${v} ${hand}: done, back in the side carry`);
  }
});

test("posing_both_arms_composes", () => {
  for (const m of [standing, walking(5, 8)]) {
    assert.deepEqual(snap(pair(m, SWORD, DAGGER, ["right", "left"])), snap(pair(m, SWORD, DAGGER, ["left", "right"])));
    assert.deepEqual(snap(pair(m, DAGGER, MACE, ["right", "left"])), snap(pair(m, DAGGER, MACE, ["left", "right"])));
  }
  // a swing in one hand leaves the other arm's carry untouched
  for (const [hand, id, v] of [["right", "broadsword", "slash"], ["left", "broadsword", "sweep"], ["right", "dagger", "stab"], ["left", "dagger", "hook-stab-left"]]) {
    const row = ROWS[id], partner = id === "broadsword" ? DAGGER : SWORD;
    const swing = swingOf(id, "heavy", v, hand, 1000, { paired: true });
    for (const t of [1000 + FRAME, 1000 + swing.windup / 2, 1000 + swing.windup + swing.active / 2, 1000 + swing.windup + swing.active + swing.recover / 2]) {
      const a = pair(standing, hand === "right" ? row : partner, hand === "right" ? partner : row);
      const was = snap(a);
      Attack.apply(rig, a, swing, t, row, hand, 1, true);
      const now = snap(a);
      for (const k of ARM[other(hand)]) assert.deepEqual(now[k], was[k], `${hand} ${id} ${v} at ${t}: ${k} untouched`);
      assert.notDeepEqual(ARM[hand].map((k) => now[k]), ARM[hand].map((k) => was[k]), "the swinging arm moves");
    }
  }
});

test("a_one_arm_punch_leaves_the_other_arm_alone", () => {
  const T0 = 1000;
  for (const [punching, held] of [["left", "right"], ["right", "left"]]) for (const kind of ["light", "heavy"]) {
    // the press's hand punches, whatever the kind (the item in the other hand)
    const holds = new Map([[`1:${held === "right" ? 1 : 0}`, { item: 7, weapon: "broadsword" }]]);
    const h = Weapons.swingFor(ARMS, holds, 1, kind, punching);
    assert.equal(h.bare, true);
    assert.equal(h.oneArm, true);
    const swing = Overhead.beginSwing(h, kind, Attack.variant({ fwd: 0, side: 0, ground: true, boost: 1e6 }, "fists", kind), T0, null, { over: false, pitch: 0, feet: 0 }, rig, { left: true, right: true });
    assert.equal(swing.hand, punching, `a ${kind} punch from the ${punching} button is the ${punching} fist's`);
    assert.equal(swing.oneArm, true);
    assert.ok(punching === "left" ? ["jab", "hook-left", "straight", "lunging-straight", "hammer"].includes(swing.variant) : swing.variant !== "jab");
    for (const t of [T0 + FRAME, T0 + swing.windup, T0 + swing.windup + swing.active / 2, T0 + swing.windup + swing.active + swing.recover / 2, T0 + 5000]) {
      const a = Attack.carry(rig, Motion.angles(rig, standing), SWORD, held, 1);
      const was = snap(a);
      Attack.apply(rig, a, swing, t, FIST, punching, 1);
      const now = snap(a);
      for (const k of ARM[held]) assert.deepEqual(now[k], was[k], `${kind} ${punching} at ${t}: ${k} untouched`);
      assert.equal(clampMoves(a), 0);
    }
    const a = Attack.carry(rig, Motion.angles(rig, standing), SWORD, held, 1), was = snap(a);
    Attack.apply(rig, a, swing, T0 + swing.windup + swing.active / 2, FIST, punching, 1);
    assert.notDeepEqual(snap(a)[ARM[punching][0]], was[ARM[punching][0]], "the punching arm moves");
    assert.notDeepEqual(snap(a).torso, was.torso, "and the waist turns");
  }
});

test("a_two_arm_punch_is_unchanged", () => {
  // both hands empty: the punch as before this stage, by kind or by either button
  assert.equal(emptyPunch(rig), EMPTY_PUNCH_CED5C11);
  assert.equal(emptyPunch(rig, "left"), EMPTY_PUNCH_CED5C11, "the left button");
  assert.equal(emptyPunch(rig, "right"), EMPTY_PUNCH_CED5C11, "the right button");
  // (no oneArm; the kind's fist; both arms)
  const T0 = 1000;
  for (const kind of ["light", "heavy"]) {
    const h = Weapons.swingFor(ARMS, new Map(), 1, kind, "left");
    assert.equal(h.oneArm, undefined);
    const begin = (held) => Overhead.beginSwing(held, kind, "jab", T0, null, { over: false, pitch: 0, feet: 0 }, rig, { left: true, right: true });
    const swing = begin(h), today = begin(Weapons.swingFor(ARMS, new Map(), 1, kind));
    assert.equal(swing.oneArm, undefined);
    assert.equal(swing.hand, kind === "heavy" ? "right" : "left", "the kind's fist, as today");
    const plain = Attack.wield(Attack.start(ARMS.attacks[`fist/${kind}`], kind, "jab", T0, { pitch: 0 }), FIST, { hand: "right", grasp: { left: true, right: true } });
    const off = Attack.wield(Attack.start(ARMS.attacks[`fist/${kind}`], kind, "jab", T0, { pitch: 0 }), FIST, { hand: "right", grasp: { left: true, right: true }, oneArm: false });
    assert.deepEqual({ ...off }, { ...plain });
    for (const t of [T0 + FRAME, T0 + swing.windup + swing.active / 2, T0 + swing.windup + swing.active + swing.recover / 2]) {
      const a = Attack.apply(rig, Motion.angles(rig, standing), swing, t, FIST, "right", 1);
      const b = Attack.apply(rig, Motion.angles(rig, standing), today, t, FIST, "right", 1);
      assert.deepEqual(snap(a), snap(b));
      // the other arm in the fists' guard
      const guard = swing.hand === "left" ? ARM.right : ARM.left, q = Attack._internals.FIST_GUARD;
      if (t === T0 + FRAME) assert.deepEqual([...snap(a)[guard[1]], ...snap(a)[guard[2]]], q.slice(3));
    }
  }
});
