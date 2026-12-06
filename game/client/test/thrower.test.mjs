// The clone throws (thrower.js, throwing slice 2; the throwing design's
// section 5): what it throws, when, its wind-up and aim, the let-down,
// drawing what it has stowed after, and its sidestep from your wind-up.
import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

load(["bow.js", "attack.js", "throw.js", "archer.js", "thrower.js"]);
const { Thrower, Throw, Archer, Bow } = globalThis;

const DENSITY = { steel: 7850, wood: 700 };
function row(length_mm, grip_mm, hands, zones, parts) {
  const ps = parts.map(([name, from_mm, to_mm, width_mm, thickness_mm, material]) => ({
    name, from_mm, to_mm, width_mm, thickness_mm, material,
    weight_g: Math.floor(((to_mm - from_mm) * width_mm * thickness_mm * DENSITY[material]) / 1e6),
  }));
  return { length_mm, grip_mm, hands, zones, parts: ps, weight_g: ps.reduce((s, p) => s + p.weight_g, 0) };
}
const z = (from_mm, to_mm, contact, extra = {}) => ({ from_mm, to_mm, contact, half_thickness_mm: 2, contact_area: 45, pointed: false, soft: false, spikes: 0, pierce_pm: 1000, ...extra });
const ROWS = {
  dagger: row(280, 100, 1, [z(0, 280, "edged", { pointed: true })], [["pommel", -118, -100, 22, 22, "steel"], ["grip", -100, -8, 26, 20, "wood"], ["guard", -8, 0, 70, 8, "steel"], ["blade", 0, 280, 26, 3, "steel"]]),
  spear: row(1600, 800, 2, [z(0, 1300, "blunt"), z(1300, 1600, "piercing", { pointed: true })], [["shaft", -800, 1300, 28, 28, "wood"], ["head", 1300, 1600, 32, 5, "steel"]]),
  broadsword: row(900, 120, 1, [z(0, 900, "edged")], [["pommel", -150, -120, 28, 28, "steel"], ["grip", -120, -10, 30, 24, "wood"], ["guard", -10, 0, 160, 10, "steel"], ["blade", 0, 900, 38, 3, "steel"]]),
  "round-shield": row(600, 0, 1, [z(0, 600, "blunt")], [["board", 0, 600, 459, 15, "wood"]]),
};
const SHAPE = { dagger: "point", spear: "point", broadsword: "tumble", "round-shield": "flat" };
const held = (item, weapon, hands = 1) => ({ item, weapon, row: ROWS[weapon], shape: SHAPE[weapon] || null, hands });
const TK = Throw.knobs({}), K = Thrower.knobs({}), AK = Archer.knobs({});
const view = (dist = 7, o = {}) => ({ self: { pos: [0, 0, 0], yaw: 0, radius: 0.25, reach: 1.2 }, other: { pos: [0, 0, -dist], radius: 0.25, reach: 1.2, chest: 1.3, alive: true, look: { guard: null }, hands: { shield: null }, ...o } });
const ctx = (o = {}) => ({
  guard: false, bow: false, winding: null, mine: { right: held(5, "spear", 2), left: held(5, "spear", 2) }, stowed: null, throwK: TK, muscle: 1000, armPm: 1000,
  wind: 1000, sees: true, swinging: false, wrapping: false, locked: false, struck: false, pulling: false, shield: false, incoming: false, ...o,
});
const d = { mode: "fight", intent: "in", goal: [0, -6], attack: null };

test("what_it_throws_points_first_or_its_weapon_with_another_stowed", () => {
  assert.deepEqual(Thrower.pick(ctx()) && [Thrower.pick(ctx()).hand, Thrower.pick(ctx()).hands, Thrower.pick(ctx()).weapon], [1, 2, "spear"]);
  // (a dagger in the left beside a sword: the dagger)
  const dag = Thrower.pick(ctx({ mine: { right: held(2, "broadsword"), left: held(3, "dagger") } }));
  assert.deepEqual([dag.hand, dag.weapon], [0, "dagger"]);
  // (its only sword: never; with a mace stowed: the sword; a shield stowed is no weapon)
  assert.equal(Thrower.pick(ctx({ mine: { right: held(2, "broadsword"), left: null } })), null);
  assert.equal(Thrower.pick(ctx({ mine: { right: held(2, "broadsword"), left: null }, stowed: { weapon: "mace", shape: "tumble" } })).weapon, "broadsword");
  assert.equal(Thrower.pick(ctx({ mine: { right: held(2, "broadsword"), left: null }, stowed: { weapon: "round-shield", shape: "flat" } })), null);
  // (a shield in hand is never thrown)
  assert.equal(Thrower.pick(ctx({ mine: { right: null, left: held(8, "round-shield") }, stowed: { weapon: "mace", shape: "tumble" } })), null);
});

test("you_keeping_away_four_to_ten_m_for_its_wait_it_winds_up", () => {
  const t = Thrower.create();
  assert.equal(Thrower.decide(t, view(7), d, ctx(), K, AK, 0).windup, null);
  assert.equal(Thrower.decide(t, view(7), d, ctx(), K, AK, K.waitMs - 20).windup, null);
  const out = Thrower.decide(t, view(7), d, ctx(), K, AK, K.waitMs + 20);
  assert.equal(out.windup, 1);
  assert.deepEqual(out.decision.goal, [0, 0], "it stands");
  // (nearer than near, farther than far, resting, or out of the fight: never)
  for (const [v, dd] of [[view(3.5), d], [view(11), d], [view(7), { ...d, resting: true }], [view(7), { ...d, mode: "rearm" }]]) {
    const t2 = Thrower.create();
    Thrower.decide(t2, v, dd, ctx(), K, AK, 0);
    assert.equal(Thrower.decide(t2, v, dd, ctx(), K, AK, K.waitMs + 20).windup, null);
  }
  // (a sword that cannot carry 10 m, wound up for 20 m: not wound up)
  const far = { ...K, farM: 25 }, t3 = Thrower.create(), sw = ctx({ mine: { right: held(2, "broadsword"), left: null }, stowed: { weapon: "mace", shape: "tumble" } });
  Thrower.decide(t3, view(20), d, sw, far, AK, 0);
  const o3 = Thrower.decide(t3, view(20), d, sw, far, AK, K.waitMs + 20);
  assert.equal(o3.windup, null);
  assert.match(o3.say, /too far/);
});

test("a_full_wind_up_throws_by_the_arc_at_your_chest", () => {
  const t = Thrower.create(), winding = { hand: 1, item: 5, since: 0 };
  const half = Thrower.decide(t, view(7), d, ctx({ winding }), K, AK, TK.windupMs / 2);
  assert.equal(half.throw, null);
  assert.equal(half.letDown, false);
  const out = Thrower.decide(t, view(7), d, ctx({ winding }), K, { ...AK, aimRad: 0 }, TK.windupMs);
  assert.ok(out.throw, JSON.stringify(out));
  // (flown by its own speed and drag, it passes the mark at your chest)
  const speed = Throw.fullSpeed(TK, ROWS.spear, 2), c = Throw.dragPerM(TK, Throw.figures(ROWS.spear, "point"));
  let s = { p: out.throw.from.slice(), v: out.throw.dir.map((x) => x * speed) };
  while (s.p[2] > -7) s = Bow.step(s, 1 / 600, c);
  assert.ok(Math.abs(s.p[1] - 1.3) < 0.05 && Math.abs(s.p[0]) < 0.02, `${s.p}`);
  assert.equal(t.throws, 1);
});

test("a_blow_or_your_coming_near_lets_its_wind_up_down", () => {
  const winding = { hand: 1, item: 5, since: 0 };
  assert.equal(Thrower.decide(Thrower.create(), view(7), d, ctx({ winding, struck: true }), K, AK, 100).letDown, true);
  assert.equal(Thrower.decide(Thrower.create(), view(2), d, ctx({ winding }), K, AK, 100).letDown, true);
  assert.equal(Thrower.decide(Thrower.create(), view(7), d, ctx({ winding, mine: { right: null, left: null } }), K, AK, 100).letDown, true);
  // (off: let down, the decision as it came)
  const off = Thrower.decide(Thrower.create(), view(7), d, ctx({ winding }), { ...K, on: false }, AK, 100);
  assert.equal(off.letDown, true);
  assert.equal(off.decision, d);
});

test("after_a_throw_it_draws_what_it_has_stowed", () => {
  const t = Thrower.create(), sword = held(2, "broadsword"), stowed = { weapon: "mace", shape: "tumble" };
  Thrower.decide(t, view(7), d, ctx({ mine: { right: sword, left: null }, stowed, winding: { hand: 1, item: 2, since: 0 } }), K, AK, TK.windupMs);
  assert.equal(t.throws, 1);
  // (its hand empty: `draw 2 1`, asked again a second on if not answered)
  const a = Thrower.decide(t, view(7), d, ctx({ mine: { right: null, left: null }, stowed }), K, AK, TK.windupMs + 100);
  assert.equal(a.line, "draw 2 1");
  assert.equal(Thrower.decide(t, view(7), d, ctx({ mine: { right: null, left: null }, stowed }), K, AK, TK.windupMs + 500).line, null);
  assert.equal(Thrower.decide(t, view(7), d, ctx({ mine: { right: null, left: null }, stowed }), K, AK, TK.windupMs + 100 + Thrower.DRAW_RETRY_MS).line, "draw 2 1");
  // (drawn: done)
  Thrower.decide(t, view(7), d, ctx({ mine: { right: held(4, "mace"), left: null }, stowed: null }), K, AK, TK.windupMs + 2000);
  assert.equal(t.threw, null);
});

test("facing_your_wind_up_it_sidesteps_or_raises_its_shield", () => {
  const t = Thrower.create(), rng = () => 0.25;
  const out = Thrower.decide(t, view(7, { look: { guard: null, winding: true } }), d, ctx({ mine: { right: held(2, "broadsword"), left: null } }), K, AK, 0, rng);
  assert.equal(out.guard, false);
  assert.equal(out.decision.run, true);
  assert.ok(Math.abs(Math.abs(out.decision.goal[0]) - AK.weaveM) < 1e-9 && Math.abs(out.decision.goal[1] + Archer.AHEAD_M) < 1e-9, JSON.stringify(out.decision.goal));
  const sh = Thrower.decide(Thrower.create(), view(7), d, ctx({ shield: true, incoming: true }), K, AK, 0, rng);
  assert.equal(sh.guard, true);
  assert.equal(sh.decision.run, false);
  // (within its striking distance + CLOSE_PAD it fights)
  const near = Thrower.decide(Thrower.create(), view(2.5, { look: { guard: null, winding: true } }), d, ctx(), K, AK, 0, rng);
  assert.equal(near.decision, d);
});

// ---- throwing, slice 3: its bow, thrown when the Archer says ----
const BOW_ROW = row(750, 60, 2, [z(0, 750, "blunt")], [["lower limb", -810, -60, 30, 18, "wood"], ["handle", -60, 0, 32, 24, "wood"], ["upper limb", 0, 750, 30, 18, "wood"]]);
const bowHeld = () => ({ item: 9, weapon: "bow", row: BOW_ROW, shape: "tumble", hands: 2, bow: true });
const withBow = (o = {}) => ctx({ bow: true, mine: { right: bowHeld(), left: bowHeld() }, stowed: { weapon: "broadsword", shape: "tumble" }, ...o });

test("its_bow_is_thrown_only_when_the_archer_says_and_at_once", () => {
  // (a bow is never picked by itself, a weapon stowed or not)
  assert.equal(Thrower.pick(withBow()), null);
  assert.equal(Thrower.decide(Thrower.create(), view(4), d, withBow(), K, AK, 0).windup, null);
  // (the Archer says: wound up at once, standing, both hands on it)
  const p = Thrower.pick(withBow({ bowThrow: true }));
  assert.deepEqual([p.hand, p.hands, p.weapon], [1, 2, "bow"]);
  const out = Thrower.decide(Thrower.create(), view(4), d, withBow({ bowThrow: true }), K, AK, 0);
  assert.equal(out.windup, 1);
  assert.deepEqual(out.decision.goal, [0, 0]);
  // (struck, or out of wind: not now)
  assert.equal(Thrower.decide(Thrower.create(), view(4), d, withBow({ bowThrow: true, struck: true }), K, AK, 0).windup, null);
});

test("its_bow_wound_up_is_thrown_full_or_at_what_it_has_when_you_come_in_then_its_weapon_drawn", () => {
  const winding = { hand: 1, item: 9, since: 0 };
  // (a full wind-up at 4 m: thrown, even with the Archer no longer saying so)
  const t = Thrower.create();
  assert.equal(Thrower.decide(t, view(4), d, withBow({ winding }), K, AK, TK.windupMs / 2).throw, null);
  const full = Thrower.decide(t, view(4), d, withBow({ winding }), K, AK, TK.windupMs);
  assert.ok(full.throw && full.throw.weapon === "bow", JSON.stringify(full));
  // (then its stowed weapon into the hand that threw)
  const after = Thrower.decide(t, view(4), d, ctx({ mine: { right: null, left: null }, stowed: { weapon: "broadsword", shape: "tumble" } }), K, AK, TK.windupMs + 100);
  assert.equal(after.line, "draw 2 1");
  // (you come within its striking distance + CLOSE_PAD: thrown at what it has, if a quarter or more)
  const early = Thrower.decide(Thrower.create(), view(2), d, withBow({ winding }), K, AK, TK.windupMs / 2);
  assert.ok(early.throw, JSON.stringify(early));
  const tooSoon = Thrower.decide(Thrower.create(), view(2), d, withBow({ winding }), K, AK, TK.windupMs / 10);
  assert.equal(tooSoon.letDown, true);
});
