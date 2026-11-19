// The clever clone's wind and dash (pace.js, stage 3E-4, design section 9):
// pacing instead of the rest rule, the player's breath read from the body,
// pressing, the dash out and in, the duck, running; clone.pace 0 leaving
// every decision exactly as slice 6's.
import test from "node:test";
import assert from "node:assert/strict";
import { rig, PLAYER, CLONE } from "../tools/record-strike-lines.mjs";
import { ARMS } from "../tools/record-clash-lines.mjs";
import { load } from "./load.mjs";

load(["rack.js", "wind.js", "mind.js", "crouch.js", "mortal.js", "bout.js", "feet.js", "blade.js", "senses.js", "guard.js", "ward.js", "pace.js"]);
const { Bout, Feet, Mind, Move, Wind, Pace } = window;
const KNOBS = { light: 0.6, heavy: 0.25, charged: 0.15, pauseMin: 400, pauseMax: 900, chargeMs: 800, cloneRest: 250, cloneReady: 700, mind: 1, skill: 10, bold: 0.4, blade: 1, guard: 1, walk: 1.6 };
const ON = { ...KNOBS, pace: 1 };
const SEES = { kind: "sees", oneEye: false, blind: false, heard: null, struck: null };
const NO_ERR = () => 0.3 / 1.3; // (a misjudgement of nothing)
const holds = () => new Map([[`${CLONE}:1`, { item: 10, weapon: "broadsword" }], [`${PLAYER}:1`, { item: 20, weapon: "broadsword" }]]);
// the clone at `at` facing the player at the origin; `away`: the player turned from it
function viewOf({ at = [0, 0, 1.6], wind = 1000, look = {}, away = false, swing = null, playerAt = [0, 0, 0] } = {}) {
  const yaw = Math.atan2(at[0] - playerAt[0], at[2] - playerAt[2]);
  const self = { pos: at, yaw, posture: 0, caps: null, holds: holds(), arms: ARMS, radius: Move.BODY_RADIUS, wind, capacity: 1000 };
  const other = { id: PLAYER, pos: playerAt, yaw: away ? yaw : yaw + Math.PI, posture: 0, caps: null, radius: Move.BODY_RADIUS, chest: 1.3, top: 1.8, look, ...(swing ? { swing } : {}) };
  return Bout.view(Bout.fighter(CLONE, PLAYER), true, self, other, [], rig);
}
const ctxOf = (extra = {}) => ({ guard: false, ward: null, wind: Wind.DEFAULTS, gasping: false, ready: true, crouchDrop: 0.3, crouchMs: 150, chargeMs: 800, ...extra });
const decisionOf = (extra = {}) => ({ goal: [0, 1.2], face: 0, attack: null, take: null, crouch: false, pace: null, intent: "hold", mode: "fight", ...extra });
const LIGHT = { kind: "light", holdMs: 0, height: 1.3, hand: "right" };

test("off_is_identity", () => {
  const off = { ...KNOBS, pace: 0 };
  assert.equal(Pace.knobs(off), off);
  const d = decisionOf({ attack: LIGHT }), p = Pace.create();
  const r = Pace.decide(p, viewOf({ wind: 100, look: { breath: "gasping" } }), d, SEES, ctxOf({ guard: true }), off, 1000, NO_ERR);
  assert.equal(r.decision, d);
  assert.equal(r.guard, true);
  // and through the feet: the same decisions with pace off as with no pace knob
  const run = (k) => { const f = Feet.create(), m = Mind.create(), out = []; for (let t = 0; t < 3000; t += 100) out.push(Feet.decide(f, m, viewOf({ wind: 200 }), Pace.knobs(k), t, NO_ERR)); return out; };
  assert.deepEqual(run(off), run(KNOBS));
});

test("pace_replaces_the_rest_rule", () => {
  // the plain mind rests at 200 wind (under clone_rest 250); with pace on it does not
  const v = viewOf({ wind: 200 });
  assert.equal(Mind.decide(Mind.create(), v, KNOBS, 0, NO_ERR).resting, true);
  assert.equal(Mind.decide(Mind.create(), v, Pace.knobs(ON), 0, NO_ERR).resting, false);
});

test("breath_is_read_from_the_drawn_body", () => {
  assert.equal(Pace.breathOf(null), "easy");
  assert.equal(Pace.breathOf({ depth: 0.2, sag: 0, gasp: 0 }), "easy");
  assert.equal(Pace.breathOf({ depth: 0.6, sag: 0.3, gasp: 0 }), "hard");
  assert.equal(Pace.breathOf({ depth: 1, sag: 1, gasp: 0.8 }), "gasping");
  // what Wind.breath draws, followed for a while at each wind
  const drawn = (wind, gasp) => { const w = Wind.create(); w.wind = wind; if (gasp) w.gaspUntil = 1e9; let b; for (let t = 0; t < 3000; t += 16) b = Wind.breath(w, 16, t, Wind.DEFAULTS); return Pace.breathOf(b); };
  assert.equal(drawn(900), "easy");
  assert.equal(drawn(250), "hard");
  assert.equal(drawn(0, true), "gasping");
});

test("its_floor_is_set_by_boldness", () => {
  assert.equal(Pace.figures({ bold: 0 }, Wind.DEFAULTS).floor, 600);
  assert.equal(Pace.figures({ bold: 0.4 }, Wind.DEFAULTS).floor, 500);
  assert.equal(Pace.figures({ bold: 1 }, Wind.DEFAULTS).floor, 350);
  assert.equal(Pace.figures({ skill: 0 }, Wind.DEFAULTS).misjudge, 150);
  assert.equal(Pace.figures({ skill: 10 }, Wind.DEFAULTS).misjudge, 15);
  assert.equal(Pace.cost({ kind: "heavy", holdMs: 800 }, Wind.DEFAULTS, 800), 240);
  assert.equal(Pace.cost(LIGHT, Wind.DEFAULTS, 800), 70);
});

test("it_keeps_its_wind_and_steps_out_to_breathe", () => {
  const p = Pace.create();
  // 560 wind, a light costs 70: under its floor of 500 after it, so no blow; out to breathe
  let r = Pace.decide(p, viewOf({ wind: 560 }), decisionOf({ attack: LIGHT }), SEES, ctxOf(), ON, 0, NO_ERR);
  assert.equal(r.decision.attack, null);
  assert.match(r.decision.mode, /breathing/);
  const back = Math.hypot(r.decision.goal[0], r.decision.goal[1]);
  assert.ok(back > 2.4, `backs off: ${back}`);
  // still breathing at 650, done at 700 (its floor + 200)
  r = Pace.decide(p, viewOf({ wind: 650 }), decisionOf({ attack: LIGHT }), SEES, ctxOf(), ON, 100, NO_ERR);
  assert.match(r.decision.mode, /breathing/);
  r = Pace.decide(p, viewOf({ wind: 700 }), decisionOf({ attack: LIGHT }), SEES, ctxOf(), ON, 200, NO_ERR);
  assert.equal(r.decision.mode, "fight");
  assert.deepEqual(r.decision.attack, LIGHT);
  // gasping, it always breathes
  r = Pace.decide(Pace.create(), viewOf({ wind: 900 }), decisionOf({ attack: LIGHT }), SEES, ctxOf({ gasping: true }), ON, 0, NO_ERR);
  assert.match(r.decision.mode, /breathing/);
  assert.equal(r.decision.attack, null);
});

test("its_last_wind_only_at_an_opening_worth_it", () => {
  const heavy = { kind: "heavy", holdMs: 0, height: 1.3, hand: "right" };
  // 600 wind, a heavy (140) would take it to 460: not thrown at a guarded player
  let r = Pace.decide(Pace.create(), viewOf({ wind: 600 }), decisionOf({ attack: heavy }), SEES, ctxOf(), ON, 0, NO_ERR);
  assert.equal(r.decision.attack, null);
  // thrown at a player knocked open, even its last wind
  r = Pace.decide(Pace.create(), viewOf({ wind: 100, look: { opened: true } }), decisionOf({ attack: heavy }), SEES, ctxOf(), ON, 0, NO_ERR);
  assert.deepEqual(r.decision.attack, heavy);
  // a bold clone spends deeper: 600 − 140 = 460 is over its floor of 350
  r = Pace.decide(Pace.create(), viewOf({ wind: 600 }), decisionOf({ attack: heavy }), SEES, ctxOf(), { ...ON, bold: 1 }, 0, NO_ERR);
  assert.deepEqual(r.decision.attack, heavy);
});

test("low_skill_misjudges_its_wind", () => {
  // at 540 a skill-10 clone does not swing; a skill-0 one hoping for 150 more does
  const hopeful = () => 1;
  let r = Pace.decide(Pace.create(), viewOf({ wind: 540 }), decisionOf({ attack: LIGHT }), SEES, ctxOf(), { ...ON, skill: 0 }, 0, hopeful);
  assert.deepEqual(r.decision.attack, LIGHT);
  r = Pace.decide(Pace.create(), viewOf({ wind: 540 }), decisionOf({ attack: LIGHT }), SEES, ctxOf(), { ...ON, skill: 10 }, 0, hopeful);
  assert.equal(r.decision.attack, null);
});

test("it_presses_a_gasping_player", () => {
  const r = Pace.decide(Pace.create(), viewOf({ at: [0, 0, 2.4], look: { breath: "gasping" } }), decisionOf(), SEES, ctxOf(), ON, 0, NO_ERR);
  assert.match(r.decision.mode, /pressing/);
  const d = Math.hypot(r.decision.goal[0], r.decision.goal[1]);
  assert.ok(d < 1.2, `to its striking distance: ${d}`);
  // the breath seen only: on memory it does not press
  const m = Pace.decide(Pace.create(), viewOf({ at: [0, 0, 2.4], look: { breath: "gasping" } }), decisionOf(), { ...SEES, kind: "memory" }, ctxOf(), ON, 0, NO_ERR);
  assert.equal(m.decision.mode, "fight");
  // hard breathing lowers its floor by 75: a light at 560 goes
  const h = Pace.decide(Pace.create(), viewOf({ wind: 560, look: { breath: "hard" } }), decisionOf({ attack: LIGHT }), SEES, ctxOf(), ON, 0, NO_ERR);
  assert.deepEqual(h.decision.attack, LIGHT);
});

// a sword heavy slash seen at chest height, landing `left` ms on, read too late
function lateRead(left, height = 1.3, variant = "slash", level = 0) {
  const now = 1000, swing = { t0: 500, kind: "heavy", variant, hand: "right", height, stage: "windup", landAt: now + left, endAt: now + left + 100 };
  return { now, swing, ward: { read: { t0: 500, level, plan: { act: "late" } } } };
}

test("it_dashes_out_of_a_blow_it_read_too_late", () => {
  const { now, swing, ward } = lateRead(150);
  let r = Pace.decide(Pace.create(), viewOf({ at: [0, 0, 1.4], swing }), decisionOf(), SEES, ctxOf({ ward, guard: true }), ON, now, NO_ERR);
  assert.equal(r.decision.dash, true);
  assert.equal(r.decision.dashIn, false);
  assert.equal(r.guard, false);
  assert.match(r.decision.mode, /dashing/);
  // not when the dash's cost (180) would make it gasp
  r = Pace.decide(Pace.create(), viewOf({ at: [0, 0, 1.4], swing, wind: 150 }), decisionOf(), SEES, ctxOf({ ward }), ON, now, NO_ERR);
  assert.ok(!r.decision.dash);
  // nor when it would land before the dash carries it out
  const late = lateRead(20);
  r = Pace.decide(Pace.create(), viewOf({ at: [0, 0, 1.4], swing: late.swing }), decisionOf(), SEES, ctxOf({ ward: late.ward }), ON, late.now, NO_ERR);
  assert.ok(!r.decision.dash);
  // nor with a wall behind it
  r = Pace.decide(Pace.create(), viewOf({ at: [0, 0, 10.6], playerAt: [0, 0, 9.2], swing }), decisionOf(), SEES, ctxOf({ ward }), ON, now, NO_ERR);
  assert.ok(!r.decision.dash);
});

test("it_ducks_a_level_blow_at_its_head_when_the_trial_clears_it", () => {
  const v0 = viewOf({ at: [0, 0, 1.0] });
  assert.ok(v0.other.blade, "the player's blade is seen");
  // a sword sweep at the head from 1 m: the crouch clears it; a chop does not
  assert.equal(Pace.ducks(v0.other.blade, { kind: "light", variant: "sweep", height: 1.65 }, 1.0, 0.3), true);
  assert.equal(Pace.ducks(v0.other.blade, { kind: "light", variant: "chop", height: 1.65 }, 1.0, 0.3), false);
  assert.equal(Pace.ducks(v0.other.blade, { kind: "light", variant: "sweep", height: 1.3 }, 1.0, 0.3), false);
  const { now, swing, ward } = lateRead(250, 1.65, "sweep", 1);
  const p = Pace.create();
  let r = Pace.decide(p, viewOf({ at: [0, 0, 1.0], swing }), decisionOf(), SEES, ctxOf({ ward }), ON, now, NO_ERR);
  assert.equal(r.decision.crouch, true);
  assert.ok(!r.decision.dash, "ducks rather than dashes");
  assert.match(r.decision.mode, /ducking/);
  // too little time for the crouch (150 ms): no duck
  const q = lateRead(120, 1.65, "sweep", 1);
  r = Pace.decide(Pace.create(), viewOf({ at: [0, 0, 1.0], swing: q.swing }), decisionOf(), SEES, ctxOf({ ward: q.ward }), ON, q.now, NO_ERR);
  assert.ok(!r.decision.crouch);
  // misread as a middle blow: no duck
  r = Pace.decide(Pace.create(), viewOf({ at: [0, 0, 1.0], swing }), decisionOf(), SEES, ctxOf({ ward: { read: { ...ward.read, level: 0 } } }), ON, now, NO_ERR);
  assert.ok(!r.decision.crouch);
});

test("it_lunges_in_at_an_opening_scaled_to_its_striking_distance", () => {
  for (const look of [{ opened: true }, { recovering: true }]) {
    const p = Pace.create();
    const r = Pace.decide(p, viewOf({ at: [0, 0, 3], look }), decisionOf(), SEES, ctxOf(), ON, 0, NO_ERR);
    assert.equal(r.decision.dash, true);
    assert.equal(r.decision.dashIn, true);
    const strikeAt = Feet.strike(viewOf().self.reach, 2 * Move.BODY_RADIUS);
    assert.ok(Math.abs(Pace.dashLength(r.decision.dashScale) - (3 - strikeAt)) < 0.01);
    // not twice in a row without need
    const again = Pace.decide(p, viewOf({ at: [0, 0, 3], look }), decisionOf(), SEES, ctxOf(), ON, 500, NO_ERR);
    assert.ok(!again.decision.dash);
    assert.match(again.decision.mode, /lunging/);
    assert.ok(Pace.decide(p, viewOf({ at: [0, 0, 3], look }), decisionOf(), SEES, ctxOf(), ON, 1600, NO_ERR).decision.dash);
  }
  // a turned back too
  assert.ok(Pace.decide(Pace.create(), viewOf({ at: [0, 0, 3], away: true }), decisionOf(), SEES, ctxOf(), ON, 0, NO_ERR).decision.dashIn);
  // not: its pause not over, no opening, a walk's gap, too far, or wind it lacks
  assert.ok(!Pace.decide(Pace.create(), viewOf({ at: [0, 0, 3], look: { opened: true } }), decisionOf(), SEES, ctxOf({ ready: false }), ON, 0, NO_ERR).decision.dash);
  assert.ok(!Pace.decide(Pace.create(), viewOf({ at: [0, 0, 3] }), decisionOf(), SEES, ctxOf(), ON, 0, NO_ERR).decision.dash);
  assert.ok(!Pace.decide(Pace.create(), viewOf({ at: [0, 0, 1.5], look: { opened: true } }), decisionOf(), SEES, ctxOf(), ON, 0, NO_ERR).decision.dash);
  assert.ok(!Pace.decide(Pace.create(), viewOf({ at: [0, 0, 8], away: true }), decisionOf(), SEES, ctxOf(), ON, 0, NO_ERR).decision.dash);
  assert.ok(!Pace.decide(Pace.create(), viewOf({ at: [0, 0, 3], away: true, wind: 700 }), decisionOf(), SEES, ctxOf(), ON, 0, NO_ERR).decision.dash);
});

test("it_runs_on_a_turned_back_at_the_rack_and_to_a_weapon", () => {
  let r = Pace.decide(Pace.create(), viewOf({ at: [0, 0, 8], away: true }), decisionOf(), SEES, ctxOf(), ON, 0, NO_ERR);
  assert.equal(r.decision.run, true);
  assert.match(r.decision.mode, /running/);
  // at the rack (facing it, its back not turned from the clone's side)
  r = Pace.decide(Pace.create(), viewOf({ at: [0, 0, -4], playerAt: [0, 0, -10.5] }), decisionOf(), SEES, ctxOf(), ON, 0, NO_ERR);
  assert.equal(r.decision.run, true);
  // a weapon far off while re-arming
  r = Pace.decide(Pace.create(), viewOf({ at: [0, 0, 3] }), decisionOf({ intent: "rearm", mode: "rearm", goal: [5, 5] }), SEES, ctxOf(), ON, 0, NO_ERR);
  assert.equal(r.decision.run, true);
  // not short of wind, nor facing it in the open
  assert.ok(!Pace.decide(Pace.create(), viewOf({ at: [0, 0, 8], away: true, wind: 580 }), decisionOf(), SEES, ctxOf(), ON, 0, NO_ERR).decision.run);
  assert.ok(!Pace.decide(Pace.create(), viewOf({ at: [0, 0, 8] }), decisionOf(), SEES, ctxOf(), ON, 0, NO_ERR).decision.run);
});

test("helpless_is_left_to_the_feet", () => {
  const d = decisionOf({ intent: "helpless", mode: "flee", dash: true });
  const r = Pace.decide(Pace.create(), viewOf({ wind: 100 }), d, SEES, ctxOf(), ON, 0, NO_ERR);
  assert.equal(r.decision, d);
});

test("the_dash_in_goes_at_the_player", () => {
  const s = Clone.create();
  s.pos[0] = 0; s.pos[2] = 3; s.known = true;
  Clone.step(s, 0.1, [0, 0, 0], 0, { goal: null, face: null, walk: 1.6 }, undefined, { dash: true, boostScale: 1, toward: true });
  assert.ok(s.pos[2] < 3, `toward: ${s.pos[2]}`);
  const t = Clone.create();
  t.pos[0] = 0; t.pos[2] = 3;
  Clone.step(t, 0.1, [0, 0, 0], 0, { goal: null, face: null, walk: 1.6 }, undefined, { dash: true, boostScale: 1 });
  assert.ok(t.pos[2] > 3, `away: ${t.pos[2]}`);
});

test("deciding_is_cheap", () => {
  const p = Pace.create(), v = viewOf({ at: [0, 0, 3], look: { opened: true } });
  const t0 = performance.now();
  for (let i = 0; i < 200; i++) Pace.decide(p, v, decisionOf(), SEES, ctxOf(), ON, i * 16, NO_ERR);
  assert.ok((performance.now() - t0) / 200 < 0.5);
});

// ---- slice 4 follow-up: the pace plans on real costs and its burdened dash ----

test("it_plans_on_its_blows_real_cost", () => {
  // what it would pay (Wind.swingCost) for a heavy weapon's swing, and a thrust's
  const heavy = { style: "blade2", variant: "slash", windPm: 2187 };
  assert.equal(Pace.cost(LIGHT, Wind.DEFAULTS, 800, heavy), Wind.swingCost({ ...heavy, kind: "light", charge: 0 }, Wind.DEFAULTS));
  assert.ok(Math.abs(Pace.cost({ kind: "heavy", holdMs: 800 }, Wind.DEFAULTS, 800, heavy) - 240 * 2.187) < 1e-9);
  assert.ok(Math.abs(Pace.cost(LIGHT, Wind.DEFAULTS, 800, { style: "spear", variant: "thrust", windPm: 1000 }) - 28) < 1e-9);
  // 700 wind: a sword's light (70) leaves 630 over its floor of 500, so it is thrown;
  // the sledgehammer's light (153) would take it to 547: thrown; at 640, the
  // sword's is thrown (570) and the hammer's (487) is not
  const at = (wind, swing) => Pace.decide(Pace.create(), viewOf({ wind }), decisionOf({ attack: LIGHT }), SEES, ctxOf({ swing: () => swing }), ON, 0, NO_ERR).decision.attack;
  assert.deepEqual(at(640, { style: "blade", variant: "slash", windPm: 1000 }), LIGHT);
  assert.equal(at(640, heavy), null);
  // its cheap thrust is thrown lower still
  assert.deepEqual(at(600, { style: "spear", variant: "thrust", windPm: 1000 }), LIGHT);
  // with no swing told, as before
  assert.deepEqual(at(640, null), LIGHT);
});

test("its_planned_dash_is_its_burdened_dash", () => {
  const strikeAt = Feet.strike(viewOf().self.reach, 2 * Move.BODY_RADIUS);
  for (const dash of [0.749, 1, 1.163]) {
    const r = Pace.decide(Pace.create(), viewOf({ at: [0, 0, 3], look: { opened: true } }), decisionOf(), SEES, ctxOf({ burden: { step: 1, dash, dashCost: 1 } }), ON, 0, NO_ERR);
    assert.equal(r.decision.dash, true, `dash ${dash}`);
    // the scale it asks, times the burden's dash it will make, carries it to its striking distance
    assert.ok(Math.abs(Pace.dashLength(r.decision.dashScale, dash) - (3 - strikeAt)) < 0.01, `dash ${dash}`);
    assert.ok(Math.abs(Pace.dashLength(r.decision.dashScale * dash) - (3 - strikeAt)) < 0.01, `dash ${dash}: as Move dashes it`);
  }
  // a gap past what its burdened dash carries: no lunge
  assert.ok(Pace.dashLength(1, 0.55) < Pace.dashLength(1));
  assert.equal(Pace.dashScale(Pace.dashLength(1, 0.55) + 0.05, 0.55), null);
  // and its dash costs its burden's (at its recovery, not an opening worth its last wind): at 770 a dash of 180 and a light of 70
  // leave 520 over its floor of 500 (it lunges); a dash costing 234 leaves 466 (it does not)
  const lunge = (dashCost) => Pace.decide(Pace.create(), viewOf({ at: [0, 0, 3], wind: 770, look: { recovering: true } }), decisionOf(), SEES, ctxOf({ burden: { step: 1, dash: 1, dashCost } }), ON, 0, NO_ERR).decision.dash;
  assert.equal(lunge(1), true);
  assert.ok(!lunge(1.3));
});
