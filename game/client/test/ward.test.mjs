// The clever clone's guard (ward.js, stage 3E-3, design section 8): reading
// a swing it perceives, stepping out, guarding, parrying, striking first,
// the held guard, feints, its injuries, blind and half-blind; clone.guard 0
// leaving every decision exactly as it was.
import test from "node:test";
import assert from "node:assert/strict";
import { rig, PLAYER, CLONE } from "../tools/record-strike-lines.mjs";
import { ARMS } from "../tools/record-clash-lines.mjs";
import { load } from "./load.mjs";

load(["rack.js", "wind.js", "mind.js", "crouch.js", "mortal.js", "bout.js", "feet.js", "blade.js", "senses.js", "guard.js", "ward.js"]);
const { Bout, Feet, Mind, Move, Senses, Guard, Weapons, Ward } = window;
const lcg = (seed) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const KNOBS = { light: 0.6, heavy: 0.25, charged: 0.15, pauseMin: 400, pauseMax: 900, chargeMs: 800, cloneRest: 200, cloneReady: 700, mind: 1, skill: 5, bold: 0.4, blade: 1, walk: 1.6 };
const ON = { ...KNOBS, guard: 1 };
const SEES = { kind: "sees", oneEye: false, blind: false, heard: null, struck: null };
const holdsOf = (mine, theirs) => {
  const m = new Map();
  const put = (body, list, base) => list.forEach(([h, w], i) => m.set(`${body}:${h === "right" ? 1 : 0}`, { item: list.length === 2 && list[0][1] === list[1][1] ? base : base + i, weapon: w }));
  put(CLONE, mine, 10);
  put(PLAYER, theirs, 20);
  return m;
};
const SWORD = [["right", "broadsword"]], BUCKLER = [["right", "broadsword"], ["left", "buckler"]], SHIELD = [["right", "broadsword"], ["left", "round-shield"]], KITE = [["left", "kite-shield"]];
// the clone at `at` facing the player at the origin (who faces it)
function viewOf(mine = SWORD, at = [0, 0, 1.4], you = {}, me = {}, playerAt = [0, 0, 0]) {
  const holds = holdsOf(mine, [["right", "broadsword"]]);
  const self = { pos: at, yaw: Math.atan2(at[0] - playerAt[0], at[2] - playerAt[2]), posture: 0, caps: null, holds, arms: ARMS, radius: Move.BODY_RADIUS, wind: 1000, capacity: 1000, ...me };
  const other = { id: PLAYER, pos: playerAt, yaw: Math.atan2(at[0] - playerAt[0], at[2] - playerAt[2]) + Math.PI, posture: 0, caps: null, radius: Move.BODY_RADIUS, chest: 1.3, top: 1.8, look: {}, ...you };
  return Bout.view(Bout.fighter(CLONE, PLAYER), true, self, other, [], rig);
}
// what main.js's cloneGear gives (full wind: no stretch of the rise)
function gearOf(mine, extra = {}) {
  const holds = holdsOf(mine, []), hs = Guard.hands(ARMS, holds, CLONE);
  const rows = Weapons.items(holds, CLONE, ARMS).filter((e) => hs.includes(e.hand)).map((e) => ARMS.weapons[e.weapon]);
  const own = Weapons.swingFor(ARMS, holds, CLONE, "light", "right") || Weapons.swingFor(ARMS, holds, CLONE, "light");
  return {
    guards: hs.length > 0, shield: rows.some((r) => Weapons.style(r) === "shield"), lowers: Guard.swingLowers(ARMS, holds, CLONE, "right"),
    riseMs: Guard.raiseMs(120, Guard.grams(ARMS, holds, CLONE), 2900), windowMs: rows.reduce((m, r) => Math.max(m, r.parry_ms > 0 ? r.parry_ms : 240), 0) || 240,
    restMs: 300, up: false, downAt: -Infinity, own: own ? { windup: own.def.windup_ms, active: own.def.active_ms } : null, ...extra,
  };
}
// a swing of the player's (Attack.start's shape) with the sword's timings
function swingOf(kind, t0, { variant = "slash", pitch = 0, held = false, hand = "right" } = {}) {
  const def = ARMS.attacks[`broadsword/${kind}`];
  return { kind, variant, hand, t0, aim: { pitch }, windup: def.windup_ms, active: def.active_ms, baseActive: def.active_ms, recover: def.recover_ms, held, holdMs: 0, charge: 0 };
}
const DECISION = Object.freeze({ goal: [0, 1.4], face: 0, attack: null, take: null, crouch: false, resting: false, pace: null, intent: "hold", mode: "fight" });
// one frame: the swing as perceived `late` ms ago
function frame(w, s, now, { mine = SWORD, at, playerAt, you = {}, me = {}, gear, knobs = ON, rng = lcg(1), late = 250, belief = SEES, d = DECISION } = {}) {
  const v = viewOf(mine, at, { ...you, swing: s ? Ward.seen(s, now - late) : null }, me, playerAt);
  return Ward.decide(w, v, d, belief, gear || gearOf(mine), knobs, now, rng);
}
// run a swing begun at 0 from `from` to `to` ms, every 16 ms; what it did
function run(s, opts = {}, from = 0, to = 1400) {
  const w = Ward.create(), out = [];
  for (let t = from; t <= to; t += 16) out.push({ t, ...frame(w, typeof s === "function" ? s(t) : s, t, opts) });
  return { w, out };
}
const NO_ROOM = [10.2, 0, 0]; // the player at x 10.2, the clone between them and the east wall
const wallOpts = (o = {}) => ({ at: [11.1, 0, 0], playerAt: NO_ROOM, ...o });

test("clone_guard_off_decides_exactly_as_before", () => {
  // off (0) or not told: the decision itself back, untouched, no guard, for every scene
  for (const guard of [0, undefined]) {
    const K = { ...KNOBS, guard };
    const w = Ward.create();
    for (const [kind, t] of [["heavy", 300], ["light", 200], [null, 0]]) {
      const v = viewOf(SWORD, [0, 0, 1.4], { swing: kind ? Ward.seen(swingOf(kind, 0), t) : null });
      const r = Ward.decide(w, v, DECISION, SEES, gearOf(SWORD), K, t + 250, lcg(3));
      assert.equal(r.decision, DECISION);
      assert.equal(r.guard, false);
      assert.equal(r.aim, null);
    }
  }
  // the whole pipeline (feet, senses, then the guard off) deep-equals the feet and senses alone
  const v = viewOf(SWORD, [0, 0, 1.6]);
  for (const now of [0, 800, 2600, 4000]) {
    const a = Senses.steer(Senses.create(), Feet.decide(Feet.create(), Mind.create(), v, KNOBS, now, lcg(7)), v, Mind.create(), now);
    const b = Ward.decide(Ward.create(), v, Senses.steer(Senses.create(), Feet.decide(Feet.create(), Mind.create(), v, KNOBS, now, lcg(7)), v, Mind.create(), now), SEES, gearOf(SWORD), { ...KNOBS, guard: 0 }, now, lcg(7)).decision;
    assert.deepEqual(b, a);
  }
});

test("what_it_sees_of_a_swing_and_when_it_lands", () => {
  const s = swingOf("heavy", 1000);
  const a = Ward.seen(s, 1100);
  assert.equal(a.stage, "windup");
  assert.equal(a.landAt, 1000 + 420 + 100); // the windup, then half the active stage
  // held past its windup: no landing to read until it is let go
  const h = { ...swingOf("heavy", 1000), held: true };
  assert.equal(Ward.seen(h, 1600).stage, "hold");
  assert.equal(Ward.seen(h, 1600).landAt, null);
  assert.equal(Ward.seen(s, 1000 + 420 + 200 + 480 + 1), null); // over
  // the aim's height gives the level; a chop comes from above
  assert.equal(Ward.level(Ward.seen(swingOf("light", 0, { pitch: 0.3 }), 10).height, "slash"), 1);
  assert.equal(Ward.level(Ward.seen(swingOf("light", 0, { pitch: 0 }), 10).height, "slash"), 0);
  assert.equal(Ward.level(Ward.seen(swingOf("light", 0, { pitch: -0.4 }), 10).height, "slash"), -1);
  assert.equal(Ward.level(1.0, "chop"), 1);
  // the side: a right-handed sweep comes to its left, a backhand to its right
  assert.ok(Ward.side({ variant: "sweep", hand: "right" }) > 0 && Ward.side({ variant: "backhand", hand: "right" }) < 0);
});

test("reading_is_right_with_its_figure_and_worse_one_eyed_or_hurt", () => {
  const rate = (knobs, belief = SEES, me = {}) => {
    const rng = lcg(11);
    let right = 0;
    for (let i = 0; i < 1500; i++) {
      const r = frame(Ward.create(), swingOf("heavy", 0, { pitch: 0.3 }), 300, wallOpts({ knobs, rng, belief, me, gear: gearOf(SWORD, { up: true }) }));
      if (r.guard && r.aim.level === 1) right++;
    }
    return right / 1500;
  };
  const r0 = rate({ ...ON, skill: 0 }), r5 = rate(ON), r10 = rate({ ...ON, skill: 10 });
  assert.ok(Math.abs(r0 - 0.5) < 0.05 && Math.abs(r5 - 0.75) < 0.05 && Math.abs(r10 - 0.95) < 0.03, `${r0} ${r5} ${r10}`);
  assert.ok(rate(ON, { ...SEES, oneEye: true }) < r5 - 0.1);
  assert.ok(rate(ON, SEES, { body: { caps: 0b11111100, names: [], breaks: [], wounds: [] } }) < r5 - 0.05); // both hands gone: hurt 400
});

test("a_wrong_reading_guards_the_wrong_level_and_side", () => {
  const r = frame(Ward.create(), swingOf("heavy", 0, { pitch: 0.3, variant: "sweep" }), 300, wallOpts({ rng: () => 0.99, gear: gearOf(SWORD, { up: true }) }));
  assert.equal(r.guard, true);
  assert.equal(r.aim.level, 0); // read high, guarded the middle
  assert.ok(r.aim.side < 0); // a sweep to its left, guarded to its right
  const ok = frame(Ward.create(), swingOf("heavy", 0, { pitch: 0.3, variant: "sweep" }), 300, wallOpts({ rng: () => 0.01, gear: gearOf(SWORD, { up: true }) }));
  assert.deepEqual([ok.aim.level, ok.aim.side > 0], [1, true]);
});

test("each_defence_in_the_situation_the_design_gives", () => {
  // careful, room behind it, a heavy read early: it steps out (its goal past the reach)
  const step = frame(Ward.create(), swingOf("heavy", 0), 260, { knobs: { ...ON, bold: 0.2 } });
  assert.match(step.say, /stepped out/);
  assert.ok(Math.hypot(step.decision.goal[0], step.decision.goal[1]) > 1.4);
  assert.equal(step.guard, false);
  // careful, its back to the wall: it guards
  const g = frame(Ward.create(), swingOf("heavy", 0), 260, wallOpts({ knobs: { ...ON, bold: 0.2 } }));
  assert.equal(g.guard, true);
  assert.match(g.say, /guarding/);
  // the default (0.4), no room, a heavy: it waits, then a fresh raise (a parry)
  const p = run(swingOf("heavy", 0), wallOpts({ rng: () => 0.5 }), 250, 700).out;
  const raised = p.find((x) => x.guard);
  assert.match(p[0].say, /waiting to parry/);
  assert.ok(raised && Math.abs(raised.t - (520 - (120 + 240) / 2)) <= 16, `raised at ${raised && raised.t}`);
  // a light is never parried (too short a windup to time): guarded if there is time, else too late
  assert.match(frame(Ward.create(), swingOf("light", 0), 260, wallOpts()).say, /too late/);
  // bold, a heavy's long windup, the player in its reach: it strikes first
  // (the sword's light lands 260 ms after it is asked: before a heavy read at skill 10, 180 ms in; not at skill 5)
  assert.doesNotMatch(frame(Ward.create(), swingOf("heavy", 0), 250, { at: [0, 0, 1.2], late: 250, knobs: { ...ON, bold: 0.8 } }).say, /striking first/);
  const s = frame(Ward.create(), swingOf("heavy", 0), 180, { at: [0, 0, 1.2], late: 180, knobs: { ...ON, bold: 0.8, skill: 10 } });
  assert.match(s.say, /striking first/);
  assert.equal(s.decision.attack.kind, "light");
  assert.equal(s.guard, false);
  // noticed after it landed: nothing but too late
  assert.match(frame(Ward.create(), swingOf("heavy", 0), 900, wallOpts({ late: 250 + 400 })).say, /too late|guarding/);
});

test("a_heavy_guard_started_too_late_does_not_rise_in_time", () => {
  const kite = gearOf(KITE), sword = gearOf(SWORD);
  assert.ok(kite.riseMs > 200 && sword.riseMs === 120, `${kite.riseMs}`);
  // a heavy seen at 360 ms: 160 ms left; the sword's guard rises in time, the kite's does not
  const at = 360, opts = wallOpts({ knobs: { ...ON, bold: 0.2 }, late: 0 });
  assert.equal(frame(Ward.create(), swingOf("heavy", 0), at, { ...opts, gear: sword }).guard, true);
  const k = frame(Ward.create(), swingOf("heavy", 0), at, { ...opts, mine: KITE, gear: kite });
  assert.equal(k.guard, false);
  assert.match(k.say, /too late/);
});

test("the_buckler_parries_a_blow_the_swords_window_misses", () => {
  const land = 520;
  assert.equal(Ward.parries(land - 300, land, 120, 240), false);
  assert.equal(Ward.parries(land - 300, land, 120, 400), true);
  // seeded: how often its timed raise parries, at the default dials, its back to the wall
  const rates = {};
  for (const [name, mine] of [["sword", SWORD], ["shield", SHIELD], ["buckler", BUCKLER]]) for (const kind of ["light", "heavy"]) {
    const gear = gearOf(mine), rng = lcg(5);
    let ok = 0;
    for (let i = 0; i < 400; i++) {
      const w = Ward.create(), s = swingOf(kind, 0), land = Ward.seen(s, 0).landAt;
      let at = null;
      for (let t = 250; t <= land && at === null; t += 4) if (frame(w, s, t, wallOpts({ mine, gear, rng })).guard && w.read && w.read.answered === "parry") at = t;
      if (at !== null && Ward.parries(at, land, gear.riseMs, gear.windowMs)) ok++;
    }
    rates[`${name} vs ${kind}`] = ok / 400;
  }
  console.log("parry rates", JSON.stringify(rates));
  assert.equal(rates["sword vs light"], 0);
  assert.equal(rates["buckler vs light"], 0);
  assert.ok(rates["buckler vs heavy"] > rates["sword vs heavy"]);
  assert.ok(rates["sword vs heavy"] > 0.3);
  // better with skill: skill 10 parries more often than skill 0
  const at = (skill) => { const rng = lcg(9); let n = 0; for (let i = 0; i < 400; i++) { const a = Ward.parryAt(520, 120, 240, Ward.figures({ ...ON, skill }).parryErr, rng); if (Ward.parries(a, 520, 120, 240)) n++; } return n; };
  assert.ok(at(10) > at(0));
});

// (the held guard answers a player coming in on it: a ward that has seen them close)
const comingIn = () => Object.assign(Ward.create(), { comingUntil: Infinity });
test("the_held_guard_rises_in_reach_and_comes_down_to_strike_rest_and_breathe", () => {
  // a player standing still with a weapon at rest: no guard (clone fix 1)
  assert.equal(frame(Ward.create(), null, 0, {}).guard, false);
  const w = comingIn();
  // in the player's reach, coming in, a blow ready: held, toward their weapon side
  let r = frame(w, null, 0, {});
  assert.equal(r.guard, true);
  assert.match(r.say, /holding its guard/);
  // out of reach: down
  assert.equal(frame(comingIn(), null, 0, { at: [0, 0, 3] }).guard, false);
  // the player recovering: down
  assert.equal(frame(comingIn(), null, 0, { you: { look: { recovering: true } } }).guard, false);
  // wind low: lowered to breathe, and up again only once it has recovered past OK_WIND
  const t = comingIn();
  frame(t, null, 0, {});
  assert.equal(frame(t, null, 400, { me: { wind: 300 } }).guard, false);
  assert.equal(frame(t, null, 800, { me: { wind: 450 } }).guard, false);
  assert.equal(frame(t, null, 1200, { me: { wind: 600 } }).guard, true);
  // not for ever: a weapon guard down after HOLD_MS for REST_MS; a shield's far longer
  const hold = (mine) => { const h = comingIn(); let last = 0; for (let ms = 0; ms <= 12000; ms += 50) { if (frame(h, null, ms, { mine, gear: gearOf(mine) }).guard) last = ms; else break; } return last; };
  assert.ok(hold(SWORD) >= Ward.HOLD_MS - 50 && hold(SWORD) <= Ward.HOLD_MS + 50);
  assert.ok(hold(SHIELD) >= Ward.HOLD_MS * Ward.SHIELD_HOLD - 50);
  // to strike: a weapon guard comes down; a shield stays up while the sword swings
  const atk = { ...DECISION, attack: { kind: "light", holdMs: 0, height: 1.3, hand: "right" } };
  const ws = frame(comingIn(), null, 0, { d: atk });
  assert.deepEqual([ws.guard, !!ws.decision.attack], [false, true]);
  const sh = frame(comingIn(), null, 0, { d: atk, mine: SHIELD, gear: gearOf(SHIELD) });
  assert.deepEqual([sh.guard, !!sh.decision.attack], [true, true]);
});

test("a_feint_draws_its_guard_and_leaves_it_open", () => {
  // a held charge draws its guard and keeps it while it is held
  const held = { ...swingOf("heavy", 0), held: true };
  const h = run(held, wallOpts(), 250, 2000).out;
  assert.ok(h.filter((x) => x.t > 400).every((x) => x.guard));
  // the charge let go of (dropped) unthrown: fooled, it answers nothing for OPEN_MS
  const w = Ward.create();
  for (let t = 250; t <= 1200; t += 16) frame(w, held, t, wallOpts());
  const after = frame(w, null, 1216, wallOpts());
  assert.match(after.say, /fooled by a feint/);
  const next = frame(w, swingOf("heavy", 1000), 1300, wallOpts({ late: 50 }));
  assert.equal(next.guard, false);
  assert.ok(w.openUntil > 1300);
  // an aim moved while held: re-read with its reading; a failed re-read keeps the first level and is fooled
  const moved = (t) => ({ ...swingOf("heavy", 0, { pitch: t < 900 ? 0.3 : -0.4 }), held: true });
  const fooled = Ward.create();
  let rolls = 0;
  const rng = () => (rolls++ === 0 ? 0.01 : 0.99); // read right first, then fail the re-read
  for (let t = 250; t <= 1400; t += 16) frame(fooled, moved(t), t, wallOpts({ rng }));
  assert.equal(fooled.read.level, 1); // still guarding high, the blade now aimed low
  frame(fooled, null, 1416, wallOpts({ rng }));
  assert.ok(fooled.openUntil > 1416);
  // a skilled clone is fooled less: its re-read succeeds more often
  assert.ok(Ward.figures({ ...ON, skill: 10 }).reading > Ward.figures({ ...ON, skill: 0 }).reading);
});

test("it_keeps_its_hurt_side_and_level_covered", () => {
  // a broken left leg: held guard low and to its left; a doubtful reading falls on the low guard
  const names = ["left-leg", "left-foot", "right-leg", "right-foot"];
  const body = { caps: null, names, parts: 0b1111, breaks: [{ part: 0, level: 2 }], wounds: [] };
  const r = frame(comingIn(), null, 0, { me: { body } });
  assert.equal(r.aim.level, -1);
  assert.match(r.say, /what is hurt/);
  const eye = { caps: 0xffff & ~(1 << 6), names: [], breaks: [], wounds: [] }; // the left eye gone
  const e = frame(comingIn(), null, 0, { me: { body: eye } });
  assert.deepEqual([e.aim.level, e.aim.side > 0], [1, true]);
  // a middle blow misread: the neighbour it guards is the hurt (low) level
  const m = frame(Ward.create(), swingOf("heavy", 0), 300, wallOpts({ rng: () => 0.99, me: { body }, gear: gearOf(SWORD, { up: true }) }));
  assert.equal(m.aim.level, -1);
});

test("blind_it_guards_the_middle_on_a_swing_heard_close_or_a_blow_felt", () => {
  const blind = (heard, struck = null) => ({ kind: "blind", blind: true, oneEye: false, heard, struck });
  const near = frame(Ward.create(), null, 1000, { belief: blind({ kind: "swing", pos: [0, 0, 0.3], t: 700, noticeAt: 950 }) });
  assert.deepEqual([near.guard, near.aim.level], [true, 0]);
  assert.equal(frame(Ward.create(), null, 1000, { belief: blind({ kind: "step", pos: [0, 0, 0.3], t: 700, noticeAt: 950 }) }).guard, false);
  assert.equal(frame(Ward.create(), null, 1000, { belief: blind(null) }).guard, false);
  const felt = frame(Ward.create(), null, 1000, { belief: blind(null, { pos: [0.8, 0, 1.4], t: 990 }) });
  assert.equal(felt.guard, true);
  // it reads no swing blind, even one on its view
  const r = frame(Ward.create(), swingOf("heavy", 0), 300, { belief: blind(null) });
  assert.equal(r.guard, false);
});

test("only_the_swing_it_perceives_a_reaction_late", () => {
  // the senses on: a swing begun behind it, silent, draws no defence
  const K = { ...ON, senses: 1, hear: 0 };
  const s = Senses.create(), w = Ward.create(), eyes = { left: 0, right: 0 };
  Senses.prime(s, null, 0);
  const behind = viewOf(SWORD, [0, 0, 1.2], {}, { yaw: Math.PI }); // facing away from the player
  for (let t = 0; t <= 1200; t += 16) {
    const truth = { ...behind, other: { ...behind.other, swing: Ward.seen(swingOf("heavy", 100), t) } };
    const seen = Senses.perceive(s, truth, eyes, K, t, lcg(2));
    const r = Ward.decide(w, seen, DECISION, s.belief, gearOf(SWORD), K, t, lcg(2));
    assert.ok(!/read/.test(r.say), `${t}: ${r.say}`);
  }
  // a reaction time longer than the swing: always late
  const K2 = { ...K, react: 5 }, s2 = Senses.create(), w2 = Ward.create(), front = viewOf(SWORD, [0, 0, 1.2]);
  Senses.prime(s2, null, 0);
  let raisedBefore = false;
  for (let t = 0; t <= 1500; t += 16) {
    const truth = { ...front, other: { ...front.other, swing: Ward.seen(swingOf("light", 100), t) } };
    const seen = Senses.perceive(s2, truth, eyes, K2, t, lcg(2));
    const r = Ward.decide(w2, seen, DECISION, s2.belief, gearOf(SWORD), { ...K2, bold: 0.2 }, t, lcg(2));
    if (/read/.test(r.say) && t < 100 + 180 + 80) raisedBefore = true;
  }
  assert.equal(raisedBefore, false);
});

test("helpless_passive_and_rearming", () => {
  // helpless (flee, cower, plead): never a guard
  for (const mode of ["flee", "cower", "plead"]) assert.equal(frame(Ward.create(), swingOf("heavy", 0), 300, { d: { ...DECISION, intent: "helpless", mode } }).guard, false);
  // passive (not fighting): nothing
  const v = viewOf(SWORD, [0, 0, 1.4], { swing: Ward.seen(swingOf("heavy", 0), 50) });
  assert.equal(Ward.decide(Ward.create(), { ...v, fighting: false }, DECISION, SEES, gearOf(SWORD), ON, 300, lcg(1)).guard, false);
  // re-arming: no held guard; a blow read is guarded only with a shield
  const rearm = { ...DECISION, intent: "rearm", mode: "rearm" };
  const shieldOnly = [["left", "round-shield"]];
  assert.equal(frame(Ward.create(), null, 0, { d: rearm, mine: shieldOnly, gear: gearOf(shieldOnly) }).guard, false);
  assert.equal(frame(Ward.create(), swingOf("heavy", 0), 300, wallOpts({ d: rearm, mine: shieldOnly, gear: gearOf(shieldOnly, { up: true }) })).guard, true);
  assert.equal(frame(Ward.create(), swingOf("heavy", 0), 300, wallOpts({ d: rearm, gear: gearOf([], { guards: false }) })).guard, false);
});

test("every_loadout_guards_with_what_guards", () => {
  for (const mine of [SWORD, [["right", "dagger"]], [["right", "spear"], ["left", "spear"]], [["right", "mace"]], [["right", "morning-star"]], [["right", "gloves"], ["left", "gloves"]], SHIELD, BUCKLER, KITE]) {
    const g = gearOf(mine);
    assert.ok(g.guards, JSON.stringify(mine));
    const r = frame(comingIn(), null, 0, { mine, gear: g });
    assert.equal(r.guard, true, JSON.stringify(mine));
  }
  // bare-handed: nothing guards, no guard
  assert.equal(frame(comingIn(), null, 0, { mine: [], gear: gearOf([]) }).guard, gearOf([]).guards);
});

test("reading_is_cheap", () => {
  const w = Ward.create(), gear = gearOf(SWORD), v0 = viewOf(SWORD, [0, 0, 1.4]);
  const s = swingOf("heavy", 0), t0 = performance.now();
  for (let t = 0; t < 6000; t += 16) {
    const v = { ...v0, other: { ...v0.other, swing: Ward.seen(s, t % 1200) } };
    Ward.decide(w, v, DECISION, SEES, gear, ON, t, Math.random);
  }
  const per = (performance.now() - t0) / 375;
  assert.ok(per < 0.05, `${per} ms a frame`);
});
