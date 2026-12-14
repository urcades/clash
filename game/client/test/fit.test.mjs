// Deeper cuts, slice 6: a swing fits its range (Bout.fit, Attack.fit).
import test from "node:test";
import assert from "node:assert/strict";
import { rig } from "../tools/record-strike-lines.mjs";
import { ALL_ARMS } from "../tools/swing-physics.mjs";
import { load } from "./load.mjs";

load(["bout.js"]);
const { Bout, Attack, Motion, Rig } = window;
const W = ALL_ARMS.weapons, A = ALL_ARMS.attacks;
const K = Bout.fitKnobs({});

function swingOf(id, key, variant, grip) {
  const kind = key.startsWith("heavy") ? "heavy" : "light";
  const s = Attack.wield(Attack.start(A[`${id}/${key}`], kind, variant, 0, { pitch: 0 }), W[id], { grip });
  s.row = W[id]; s.grip = grip;
  return s;
}
const ROOT = { pos: [0, 0, 0], yaw: 0, pitch: 0, roll: 0, lift: 0 };
const base = () => Motion.angles(rig, { ...ROOT, speed: 0, stride: 0, air: 0, boost: 0, t: 1, look: { yaw: 0, pitch: 0 }, travel: [0, 1] }, Rig.zero(rig));
const me = (v = [0, 0, 0]) => ({ position: [0, 0, 0], velocity: v, root: { yaw: 0 } });
const foeAt = (d, side = 0) => ({ position: [side, 0, -d], velocity: [0, 0, 0] });

test("a_swing_without_a_fit_is_as_it_was", () => {
  const a = swingOf("katana", "heavy-2h", "cleave", 2), b = swingOf("katana", "heavy-2h", "cleave", 2);
  Attack.fit(b, 0);
  assert.equal(b.fit, 0);
  assert.deepEqual(Attack.path(rig, ROOT, base(), W.katana, a, 0, 8), Attack.path(rig, ROOT, base(), W.katana, b, 0, 8));
});

test("a_fit_moves_the_arc_along_the_front_without_turning_it", () => {
  for (const [id, key, v, grip] of [["katana", "light", "sweep", 1], ["katana", "heavy-2h", "cleave", 2], ["katana", "light", "chop", 1]]) {
    for (const m of [0.1, -0.1]) {
      const a = swingOf(id, key, v, grip), b = swingOf(id, key, v, grip);
      Attack.fit(b, m);
      const pa = Attack.path(rig, ROOT, base(), W[id], a, 0, 10), pb = Attack.path(rig, ROOT, base(), W[id], b, 0, 10);
      let fwd = 0;
      pa.forEach((p, i) => {
        fwd += -(pb[i].base[2] - p.base[2]) / pa.length;
        const u = (s) => { const d = [0, 1, 2].map((k) => s.tip[k] - s.base[k]), l = Math.hypot(...d); return d.map((x) => x / l); };
        const ua = u(p), ub = u(pb[i]);
        assert.ok(ua[0] * ub[0] + ua[1] * ub[1] + ua[2] * ub[2] > Math.cos((2 * Math.PI) / 180), `${id} ${v} ${m}: the blade turns`);
      });
      assert.ok(Math.abs(fwd - m) < 0.03, `${id} ${v} ${m}: moved ${fwd.toFixed(3)}`);
    }
  }
});

test("a_fit_is_set_once_when_let_go_and_eased_in_after_a_hold", () => {
  const s = Attack.wield(Attack.start(A["katana/heavy"], "heavy", "slash", 0, { pitch: 0 }, { chargeMs: 1000, quicken: 0.25 }), W.katana);
  Attack.fit(s, 0.2);
  assert.equal(s.fit, undefined); // (still held)
  Attack.release(s, s.windup + 500);
  Attack.fit(s, 0.2);
  Attack.fit(s, -0.2);
  assert.equal(s.fit, 0.2);
  assert.equal(s.fitEase, true);
  assert.equal(Attack.fitAt(s, "windup", 1), 0);
  assert.equal(Attack.fitAt(s, "active", 0), 0);
  assert.equal(Attack.fitAt(s, "active", 0.5), 0.2);
});

test("bout_fit_judges_the_foe_where_it_will_be", () => {
  const s = swingOf("katana", "heavy-2h", "cleave", 2);
  Attack.release(s, 1);
  const own = Bout.fitReach(rig, s, K.atPm);
  assert.ok(own && own.reach > 0.5 && own.reach < 1.6, JSON.stringify(own));
  // no foe, a foe behind or aside, a foe out of reach: none
  assert.equal(Bout.fit(rig, me(), null, s, 0, K), 0);
  assert.equal(Bout.fit(rig, me(), foeAt(-1), s, 0, K), 0);
  assert.equal(Bout.fit(rig, me(), foeAt(0.5, 1.5), s, 0, K), 0);
  assert.equal(Bout.fit(rig, me(), foeAt(own.reach + K.aheadM + 0.2), s, 0, K), 0);
  // standing at its own reach: none to speak of; a little further: out
  assert.ok(Math.abs(Bout.fit(rig, me(), foeAt(own.reach), s, 0, K)) < 1e-9);
  assert.ok(Math.abs(Bout.fit(rig, me(), foeAt(own.reach + 0.1), s, 0, K) - 0.1) < 1e-9);
  // walking in: the foe will be nearer, never nearer than the bodies allow
  const walking = Bout.fit(rig, me([0, 0, -2.8]), foeAt(1.6), s, 0, K);
  assert.ok(walking < 0, `${walking}`);
  assert.equal(Bout.fit(rig, me([0, 0, -8]), foeAt(1.6), s, 0, K), Math.max(-K.backM, K.nearM - own.reach));
  // off: none
  assert.equal(Bout.fit(rig, me(), foeAt(own.reach + 0.1), s, 0, Bout.fitKnobs({ "swing.fit": 0 })), 0);
  // not a blade's swing: none
  assert.equal(Bout.fit(rig, me(), foeAt(1), { ...s, style: "spear" }, 0, K), 0);
});

// (slice 6b) Too near for the waist alone: the body plants and steps back.
test("bout_fit_plan_steps_back_when_the_waist_is_not_enough", () => {
  const s = swingOf("katana", "heavy-2h", "cleave", 2);
  Attack.release(s, 1);
  const own = Bout.fitReach(rig, s, K.atPm), back = Attack.fitRange(rig, s)[0];
  assert.ok(back < -0.05 && back > -K.backM, `${back}`);
  // at its reach, or near within what the waist can carry back: no plant
  for (const d of [own.reach, own.reach + back + 0.01]) {
    const p = Bout.fitPlan(rig, me(), foeAt(d), s, 0, K);
    assert.equal(p.plant, false); assert.equal(p.step, 0);
  }
  // standing pressed close (0.55 m): no step (the waist alone)
  assert.equal(Bout.fitPlan(rig, me(), foeAt(0.55), s, 0, K).step, 0);
  // walking in pressed close: planted, the waist at its most, the rest a step
  const W = [0, 0, -2.8];
  const near = Bout.fitPlan(rig, me(W), foeAt(0.55), s, 0, K), want = Math.min(K.stepM, back + own.reach - 0.55);
  assert.equal(near.plant, true);
  assert.ok(near.step > 0.05 && Math.abs(near.step - want) < 1e-9, `${near.step} ${want}`);
  assert.ok(Math.abs(near.shift - (0.55 - own.reach + near.step)) < 1e-9, `${near.shift}`);
  assert.ok(Math.abs(near.away[0]) < 1e-9 && Math.abs(near.away[1] - 1) < 1e-9, JSON.stringify(near.away)); // (the foe at −z: back is +z)
  // walking in from near: planted (its own approach stops)
  assert.equal(Bout.fitPlan(rig, me([0, 0, -2.8]), foeAt(own.reach), s, 0, K).plant, true);
  // in the air, or with no step: none
  assert.equal(Bout.fitPlan(rig, me(W), foeAt(0.55), s, 0, K, false).plant, false);
  assert.equal(Bout.fitPlan(rig, me(W), foeAt(0.55), s, 0, Bout.fitKnobs({ "swing.step_mm": 0 })).step, 0);
  // running in from far: stopped it would fall short, so it comes on (no plant)
  assert.equal(Bout.fitPlan(rig, me([0, 0, -8]), foeAt(1.6), s, 0, K).plant, false);
  // fit is the plan's shift
  assert.equal(Bout.fit(rig, me(W), foeAt(0.55), s, 0, K), near.shift);
});
