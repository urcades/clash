// Held (charged) attacks: pressing starts the windup, holding past it holds
// the drawn-back pose while the charge rises, releasing runs the active
// stage, quicker the more it was charged; a cancel ends the hold unstruck.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { load } from "./load.mjs";

load(["mat.js", "rig.js", "ik.js", "motion.js", "attack.js", "cut.js", "wind.js"]);
const { Rig, Motion, Attack, Cut, Wind } = window;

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

test("the_path_of_a_swing_held_in_its_windup_is_the_clicks", () => {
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
      const line = Cut.request(1, "broadsword", kind, variant, 0, Attack.charge(s, at + 50), s.active, pathOf(s), [{ body: 2, pose }]);
      assert.equal(line.split(" ")[6], String(Math.round(charge * 1000)), what);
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

test("the_reticle_path_while_holding_is_the_path_of_a_release_then", () => {
  for (const [kind, variant] of EACH) {
    for (const after of [0, 300, 900, 1500]) {
      const what = `${kind} ${variant} holding +${after} ms`;
      const s = press(kind, variant), t = windupEnd(s) + after;
      assert.equal(Attack.phase(s, t).stage, "hold", what);
      // what the reticle asks about while it is held (the swing stays held)
      const shown = pathOf(Attack.asReleased(s, t));
      assert.equal(s.held, true, `${what}: asking does not let it go`);
      // let go at that moment, the blade goes where the reticle showed
      Attack.release(s, t);
      const n = shown.length;
      shown.forEach((sample, i) => {
        const at = t + (i / (n - 1)) * s.active;
        const blade = posedAt(s, at).blade;
        assert.ok(dist(sample.tip, blade.tip) < 1e-6 && dist(sample.base, blade.base) < 1e-6, `${what}: sample ${i}`);
      });
      assert.deepEqual(shown, pathOf(s), what);
    }
  }
});

// -- one frame of the swing's control (Attack.step) ------------------------

// Runs Attack.step over `frames`: [t, { pressed, down: [kinds held], cancel }],
// starting from no swing; `begin` makes held swings of the row's kind (the
// variant and aim recorded with the time each began). Returns the swings
// begun, in order, and the last state.
function run(frames, variant = "slash") {
  let state = { swing: null, early: null };
  const begun = [];
  for (const [t, f] of frames) {
    const down = new Set(f.down || []);
    const input = { pressed: f.pressed || null, down: (k) => down.has(k), cancel: !!f.cancel, pitch: f.pitch ?? 0 };
    const out = Attack.step(state, input, t, (k) => Attack.start(ATTACKS[k], k, variant, t, { pitch: input.pitch }, HOLD));
    if (out.begun) begun.push({ kind: out.begun.kind, t, pitch: out.begun.aim.pitch, swing: out.begun });
    state = { swing: out.swing, early: out.early };
  }
  return { begun, state };
}
// The light click's timeline from T0: windup 180, active 160, recover 260 → done at T0 + 600.
const LIGHT_DONE = T0 + 600;

test("a_press_held_through_the_end_of_a_swing_starts_a_held_swing_then", () => {
  for (const [stage, at] of [["active", T0 + 250], ["recover", T0 + 450]]) {
    const { begun, state } = run([
      [T0, { pressed: "light", down: ["light"] }],
      [T0 + 20, { down: [] }], // a click
      [at, { pressed: "heavy", down: ["heavy"] }], // pressed early …
      [LIGHT_DONE - 10, { down: ["heavy"], pitch: 0.2 }],
      [LIGHT_DONE + 5, { down: ["heavy"], pitch: -0.25 }], // … and still held when the swing ends
      [LIGHT_DONE + 400, { down: ["heavy"], pitch: -0.3 }],
    ]);
    assert.deepEqual(begun.map((b) => [b.kind, b.t]), [["light", T0], ["heavy", LIGHT_DONE + 5]], stage);
    // its aim taken when it began, then following the camera while held
    assert.equal(begun[1].pitch, -0.25, stage);
    assert.equal(begun[1].swing.aim.pitch, -0.3, stage);
    assert.equal(begun[1].swing.t0, LIGHT_DONE + 5, stage);
    assert.equal(state.swing, begun[1].swing, stage);
    assert.equal(state.swing.held, true, `${stage}: held, charging`);
    assert.equal(Attack.phase(state.swing, LIGHT_DONE + 400).stage, "windup", stage);
  }
});

test("an_early_press_let_go_before_the_swing_ends_is_dropped", () => {
  const { begun, state } = run([
    [T0, { pressed: "light", down: ["light"] }],
    [T0 + 20, { down: [] }],
    [T0 + 300, { pressed: "light", down: ["light"] }],
    [T0 + 350, { down: [] }], // let go during the recovery
    [LIGHT_DONE + 5, { down: [] }],
    [LIGHT_DONE + 300, { down: [] }],
  ]);
  assert.deepEqual(begun.map((b) => b.t), [T0]);
  assert.equal(state.swing, null);
  assert.equal(state.early, null);
  // pressed again later and held through the end: that one counts
  const again = run([
    [T0, { pressed: "light", down: ["light"] }],
    [T0 + 20, { down: [] }],
    [T0 + 300, { pressed: "light", down: ["light"] }],
    [T0 + 350, { down: [] }],
    [T0 + 400, { pressed: "light", down: ["light"] }],
    [LIGHT_DONE + 1, { down: ["light"] }],
  ]);
  assert.deepEqual(again.begun.map((b) => b.t), [T0, LIGHT_DONE + 1]);
});

test("pressing_the_other_kind_while_holding_is_dropped", () => {
  const { begun, state } = run([
    [T0, { pressed: "light", down: ["light"] }],
    [T0 + 500, { pressed: "heavy", down: ["light", "heavy"] }], // holding the light, charging
    [T0 + 900, { down: ["heavy"] }], // the light let go: it strikes …
    [T0 + 900 + 720 + 260 + 50, { down: ["heavy"] }], // … and ends, the heavy still down
    [T0 + 3000, { down: ["heavy"] }],
  ]);
  assert.deepEqual(begun.map((b) => b.kind), ["light"], "no heavy from a press made while holding");
  assert.equal(state.swing, null);
  // a press in a click's windup is dropped too (only the active stage and recovery keep one)
  const windup = run([
    [T0, { pressed: "light", down: ["light"] }],
    [T0 + 20, { down: [] }],
    [T0 + 100, { pressed: "heavy", down: ["heavy"] }],
    [LIGHT_DONE + 5, { down: ["heavy"] }],
  ]);
  assert.deepEqual(windup.begun.map((b) => b.kind), ["light"]);
});

test("a_cancel_drops_a_held_swing_and_an_early_press", () => {
  const held = run([
    [T0, { pressed: "light", down: ["light"] }],
    [T0 + 500, { cancel: true }],
  ]);
  assert.equal(held.state.swing, null);
  // dropped is reported for the caller to end its cut
  let state = { swing: Attack.start(ATTACKS.light, "light", "slash", T0, { pitch: 0 }, HOLD), early: null };
  const input = { pressed: null, down: () => true, cancel: true, pitch: 0 };
  const out = Attack.step(state, input, T0 + 500, () => assert.fail("nothing begins"));
  assert.equal(out.dropped, state.swing);
  assert.equal(out.swing, null);
  const early = run([
    [T0, { pressed: "light", down: ["light"] }],
    [T0 + 20, { down: [] }],
    [T0 + 300, { pressed: "heavy", down: ["heavy"] }],
    [T0 + 400, { cancel: true }],
    [LIGHT_DONE + 5, { down: ["heavy"] }],
  ]);
  assert.deepEqual(early.begun.map((b) => b.kind), ["light"]);
  // a click let go (in its windup) is the player's: a cancel does not stop it
  const clicked = run([
    [T0, { pressed: "light", down: ["light"] }],
    [T0 + 20, { down: [] }],
    [T0 + 100, { cancel: true }],
  ]);
  assert.ok(clicked.state.swing, "still swinging");
  // no swing can begin (no grasp): the press is lost, nothing kept
  const none = { swing: null, early: null };
  const o = Attack.step(none, { pressed: "light", down: () => true, cancel: false, pitch: 0 }, T0, () => null);
  assert.deepEqual([o.swing, o.early, o.begun], [null, null, null]);
});

test("a_held_swing_follows_its_own_button", () => {
  // (3D-1) a press is { hand, kind }: `begin` is called with it, an early
  // press keeps it, and a held swing follows the button of the hand that
  // pressed it, whatever the other hand's button does
  function runHands(frames) {
    let state = { swing: null, early: null };
    const begun = [], asked = [], seen = [];
    for (const [t, f] of frames) {
      const down = new Set(f.down || []);
      const input = { pressed: f.pressed || null, down: (p) => { asked.push(p); return down.has(p.hand); }, cancel: false, pitch: 0 };
      const out = Attack.step(state, input, t, (p) => {
        begun.push({ t, press: p });
        return Attack.start(ATTACKS[p.kind], p.kind, "slash", t, { pitch: 0 }, HOLD);
      });
      state = { swing: out.swing, early: out.early };
      seen.push({ t, held: !!(out.swing && out.swing.held), swing: out.swing, early: out.early });
    }
    return { begun, asked, seen, state };
  }
  const L = { hand: "left", kind: "light" }, R = { hand: "right", kind: "heavy" };
  const held = runHands([
    [T0, { pressed: L, down: ["left"] }],
    [T0 + 100, { down: ["left", "right"] }], // the right button too: nothing of its own
    [T0 + 300, { down: ["left"] }], // the right let go: the left's swing still holds
    [T0 + 500, { down: ["left"] }],
    [T0 + 520, { down: ["right"] }], // the left let go: it is released, the right still down
  ]);
  assert.deepEqual(held.begun.map((b) => b.press), [L], "begun with the press");
  assert.equal(held.state.swing.press, L, "the press kept on the swing");
  assert.deepEqual(held.seen.map((s) => s.held), [true, true, true, true, false]);
  assert.ok(held.asked.every((p) => p === L), "asked by the press that began it");
  // an early press keeps its hand and kind, and begins when its own button is still down
  const early = runHands([
    [T0, { pressed: L, down: ["left"] }],
    [T0 + 20, { down: [] }], // a click
    [T0 + 250, { pressed: R, down: ["right"] }], // in the active stage: kept
    [LIGHT_DONE + 5, { down: ["right"] }],
    [LIGHT_DONE + 400, { down: ["right"] }],
  ]);
  assert.equal(early.seen[2].early, R);
  assert.deepEqual(early.begun.map((b) => b.press), [L, R]);
  assert.equal(early.state.swing.kind, "heavy");
  assert.ok(early.state.swing.held, "the right's heavy holds while the right button is down");
  // the same early press whose button was let go meanwhile is dropped
  const dropped = runHands([
    [T0, { pressed: L, down: ["left"] }],
    [T0 + 20, { down: [] }],
    [T0 + 250, { pressed: R, down: ["right"] }],
    [T0 + 300, { down: ["left"] }], // the right let go, the left held: not the right's button
    [LIGHT_DONE + 5, { down: ["left"] }],
  ]);
  assert.deepEqual(dropped.begun.map((b) => b.press), [L]);
  assert.equal(dropped.state.swing, null);
});

const near = (a, b, what, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${what}: ${a} vs ${b}`);
const r9 = (x) => Math.round(x * 1e9) / 1e9 + 0; // (to a billionth: the stage's share is the same number, not the same bits)
const roundAngles = (a) => Object.fromEntries(Object.entries(a).map(([key, v]) => [key, Array.isArray(v) ? v.map(r9) : r9(v)]));
const roundPath = (p) => p.map((s) => ({ base: s.base.map(r9), tip: s.tip.map(r9) }));

// --- wind (3C Task 7, R6): a tired swing starts from the row with its
// windup stretched (Wind.windup); only the time it takes changes ---

test("a_stretched_windup_changes_no_pose_at_a_given_stage", () => {
  const k = { ...Wind.DEFAULTS };
  for (const [kind, variant] of EACH) {
    const what = `${kind} ${variant}`;
    const fresh = Attack.start(ATTACKS[kind], kind, variant, T0, { pitch: 0.1 });
    const tired = Attack.start(Wind.windup(ATTACKS[kind], 0, k), kind, variant, T0, { pitch: 0.1 });
    near(tired.windup, fresh.windup * 1.4, `${what}: the windup`);
    assert.equal(tired.active, fresh.active, `${what}: the active stage`);
    assert.equal(tired.recover, fresh.recover, `${what}: the recovery`);
    // the same share of each stage: the same pose
    for (const share of [0, 0.3, 0.7, 1]) {
      const a = posedAt(fresh, T0 + fresh.windup * share).angles, b = posedAt(tired, T0 + tired.windup * share).angles;
      assert.deepEqual(roundAngles(b), roundAngles(a), `${what}: ${share} of the windup`);
    }
    for (const share of [0.2, 0.6]) {
      const a = posedAt(fresh, windupEnd(fresh) + fresh.active * share).angles, b = posedAt(tired, windupEnd(tired) + tired.active * share).angles;
      assert.deepEqual(roundAngles(b), roundAngles(a), `${what}: ${share} of the active stage`);
    }
    // and the path it cuts is the fresh one's
    assert.deepEqual(roundPath(pathOf(tired)), roundPath(pathOf(fresh)), `${what}: the path`);
  }
});
