// Held (charged) attacks: pressing starts the windup, holding past it holds
// the drawn-back pose while the charge rises, releasing runs the active
// stage, quicker the more it was charged; a cancel ends the hold unstruck.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { load } from "./load.mjs";

load(["mat.js", "rig.js", "ik.js", "motion.js", "attack.js", "cut.js"]);
const { Rig, Motion, Attack, Cut } = window;

const fixture = JSON.parse(fs.readFileSync(new URL("../../tests/fixtures/poses.json", import.meta.url), "utf8"));
const rig = Rig.build(fixture.anatomy, fixture.voxel_mm);

// The server's seed rows and the charge knobs' defaults.
const ATTACKS = {
  light: { base_momentum: 88, windup_ms: 180, active_ms: 160, recover_ms: 260 },
  heavy: { base_momentum: 500, windup_ms: 420, active_ms: 200, recover_ms: 480 },
};
const SWORD = { contact: "edged", grip_mm: 120, blade_mm: 900, half_thickness_mm: 2, contact_area: 45 };
const HOLD = { chargeMs: 900, quicken: 0.25 };
const KINDS = ["light", "heavy"];
const VARIANTS = ["slash", "sweep", "backhand", "stab", "lunge", "chop"];
const EACH = KINDS.flatMap((kind) => VARIANTS.map((variant) => [kind, variant]));

const root = { pos: [1.5, 0, -2], yaw: 0.7 };
const standing = { speed: 0, stride: 0, air: 0, boost: 0, t: 3 };
const T0 = 1000;
const click = (kind, variant, pitch = 0.1) => Attack.start(ATTACKS[kind], kind, variant, T0, { pitch });
const press = (kind, variant, pitch = 0.1) => Attack.start(ATTACKS[kind], kind, variant, T0, { pitch }, HOLD);
const windupEnd = (s) => s.t0 + s.windup;
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

// The pose (angles after apply) and blade at clock `t` of `swing`, standing.
function posedAt(swing, t) {
  const a = Attack.apply(rig, Motion.angles(rig, standing), swing, t);
  const angles = {};
  for (const key in rig.joints) angles[key] = Array.from(a[key]);
  angles.lift = a.lift || 0;
  return { angles, raw: a, blade: Attack.blade(rig, Rig.matrices(rig, root, Rig.clamp(rig, a)), SWORD) };
}
const tipAt = (swing, t) => posedAt(swing, t).blade.tip;
const pathOf = (swing) => Attack.path(rig, root, Motion.angles(rig, standing), SWORD, swing, 0, 12);

test("a_press_released_at_once_is_todays_click", () => {
  for (const [kind, variant] of EACH) {
    const want = click(kind, variant);
    const end = want.t0 + want.windup + want.active + want.recover;
    for (const at of [T0, T0 + want.windup / 2, T0 + want.windup]) {
      const what = `${kind} ${variant} released at +${at - T0} ms`;
      const s = Attack.release(press(kind, variant), at);
      assert.equal(s.held, false, what);
      assert.equal(Attack.charge(s, at), 0, what);
      assert.equal(s.active, want.active, what);
      for (let t = T0 - 10; t <= end + 10; t += 7) assert.deepEqual(Attack.phase(s, t), Attack.phase(want, t), `${what} at ${t}`);
      assert.equal(Attack.activeEnd(s), Attack.activeEnd(want), what);
      assert.deepEqual(pathOf(s), pathOf(want), what);
      for (const t of [T0 + 50, windupEnd(want) + 20, windupEnd(want) + want.active + 30]) {
        assert.deepEqual(posedAt(s, t).angles, posedAt(want, t).angles, `${what}: the pose at ${t}`);
      }
    }
  }
});

test("holding_past_the_windup_holds_the_drawn_back_pose_as_the_charge_rises", () => {
  for (const [kind, variant] of EACH) {
    const what = `${kind} ${variant}`;
    const s = press(kind, variant), w = windupEnd(s);
    // the windup runs as a click's; the charge waits for its end
    assert.deepEqual(Attack.phase(s, T0 + 10), Attack.phase(click(kind, variant), T0 + 10), what);
    assert.equal(Attack.charge(s, T0 + 10), 0, what);
    assert.equal(Attack.activeEnd(s), Infinity, `${what}: no active stage while held`);
    // 0 → 1 over chargeMs, then full for as long as it is held
    for (const [after, want] of [[0, 0], [225, 0.25], [450, 0.5], [900, 1], [3000, 1]]) {
      assert.equal(Attack.phase(s, w + after).stage, "hold", what);
      assert.ok(Math.abs(Attack.charge(s, w + after) - want) < 1e-9, `${what}: charge at +${after}`);
    }
    // the hold starts from where the windup ends
    assert.ok(dist(tipAt(s, w), tipAt(click(kind, variant), w)) < 1e-3, `${what}: from the windup's end`);
    // over any 500 ms of holding, the tip stays within 30 mm of where it was
    let most = 0;
    for (const from of [0, 225, 450, 675, 900, 1400]) {
      const start = tipAt(s, w + from);
      for (let dt = 5; dt <= 500; dt += 5) most = Math.max(most, dist(tipAt(s, w + from + dt), start));
    }
    assert.ok(most < 0.03, `${what}: the tip moved ${(most * 1000).toFixed(1)} mm`);
    // a sign of life: the waist winds on as it charges
    const twist = (t) => posedAt(s, t).angles.torso[0];
    assert.ok(Math.abs(twist(w + 900) - twist(w)) >= 1, `${what}: ${twist(w)} → ${twist(w + 900)}`);
    // in the limits all along, unclamped
    for (const after of [0, 300, 900, 1234]) {
      const { raw } = posedAt(s, w + after);
      const clamped = Rig.clamp(rig, Object.fromEntries(Object.keys(rig.joints).map((k) => [k, Float64Array.from(raw[k])])));
      for (const key of ["torso", "upper-right-arm", "lower-right-arm", "right-hand"]) {
        raw[key].forEach((v, d) => assert.ok(Math.abs(v - clamped[key][d]) < 1e-6, `${what} +${after}: ${key}[${d}] ${v}`));
      }
    }
  }
});

test("the_reticle_path_of_a_held_swing_is_where_a_release_would_go", () => {
  for (const [kind, variant] of EACH) {
    const s = press(kind, variant);
    // still in the windup: the click's path
    assert.deepEqual(pathOf(s), pathOf(click(kind, variant)), `${kind} ${variant}`);
    assert.equal(s.held, true, "asking does not release it");
  }
});

test("release_at_charge_c_quickens_the_active_stage_and_sends_c", () => {
  const pose = { pos: [0, 0, 4], yaw: 0, angles: Rig.zero(rig) };
  for (const [kind, variant] of EACH) {
    for (const c of [0.25, 0.5, 0.8, 1, 2]) {
      const what = `${kind} ${variant} at charge ${c}`;
      const s = press(kind, variant), w = windupEnd(s), at = w + c * HOLD.chargeMs;
      const before = tipAt(s, at - 1);
      Attack.release(s, at);
      const charge = Math.min(1, c), base = ATTACKS[kind].active_ms;
      assert.ok(Math.abs(Attack.charge(s, at + 1000) - charge) < 1e-9, what);
      assert.ok(Math.abs(s.active - base * (1 - HOLD.quicken * charge)) < 1e-9, `${what}: active ${s.active}`);
      assert.equal(Attack.phase(s, at - 1).stage, "hold", what);
      assert.deepEqual(Attack.phase(s, at), { stage: "active", u: 0 }, what);
      assert.ok(Math.abs(Attack.activeEnd(s) - (at + s.active)) < 1e-9, what);
      assert.equal(Attack.phase(s, at + s.active + s.recover - 1).stage, "recover", what);
      assert.equal(Attack.phase(s, at + s.active + s.recover).stage, "done", what);
      // let go, the blade sets off from the held pose
      assert.ok(dist(tipAt(s, at), before) < 0.03, `${what}: ${(dist(tipAt(s, at), before) * 1000).toFixed(1)} mm at release`);
      // and the strike says how charged it was, in thousandths
      const line = Cut.request({ attacker: 1, target: 2 }, "broadsword", kind, variant, 0, Attack.charge(s, at + 50), pose, pathOf(s));
      assert.equal(line.split(" ")[7], String(Math.round(charge * 1000)), what);
    }
  }
});

test("a_held_swing_aims_with_the_camera_until_it_is_let_go", () => {
  for (const [kind, variant] of EACH) {
    const what = `${kind} ${variant}`;
    const s = press(kind, variant, 0), w = windupEnd(s);
    assert.equal(Attack.follow(s, { down: true, cancel: false, pitch: -0.3 }, w + 100), s, what);
    assert.equal(s.aim.pitch, -0.3, what);
    assert.equal(s.held, true, what);
    assert.equal(Attack.follow(s, { down: false, cancel: false, pitch: 0.2 }, w + 450), s, what);
    assert.equal(s.held, false, `${what}: let go`);
    assert.ok(Math.abs(Attack.charge(s, w + 500) - 0.5) < 1e-9, what);
    // released, it keeps the aim it had
    assert.equal(s.aim.pitch, -0.3, what);
    Attack.follow(s, { down: true, cancel: false, pitch: 0.5 }, w + 460);
    assert.equal(s.aim.pitch, -0.3, `${what}: a press during the swing changes nothing`);
    assert.equal(s.held, false, what);
  }
});

test("a_cancel_ends_a_hold_without_a_strike", () => {
  for (const [kind, variant] of EACH) {
    const what = `${kind} ${variant}`;
    // in the windup or holding: the swing is gone (the carried pose, no active stage)
    for (const t of [T0 + 20, T0 + 2000]) {
      assert.equal(Attack.follow(press(kind, variant), { down: false, cancel: true, pitch: 0 }, t), null, `${what} at ${t}`);
      assert.equal(Attack.follow(press(kind, variant), { down: true, cancel: true, pitch: 0 }, t), null, `${what} at ${t}`);
    }
    // once let go, the swing is the player's: a cancel does not take it back
    const s = Attack.release(press(kind, variant), T0 + 600);
    assert.equal(Attack.follow(s, { down: false, cancel: true, pitch: 0 }, T0 + 650), s, what);
    // a click is never held
    const c = click(kind, variant);
    assert.equal(Attack.follow(c, { down: false, cancel: true, pitch: 0 }, T0 + 20), c, what);
  }
});
