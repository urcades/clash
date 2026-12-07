// The clever clone's gear (gear.js, stage 3E-5, design section 10).
import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

load(["rack.js", "wind.js", "mind.js", "crouch.js", "mortal.js", "bout.js", "feet.js", "blade.js", "senses.js", "guard.js", "ward.js", "pace.js", "gear.js"]);
const { Gear } = globalThis;

const row = (style) => ({ style });
globalThis.Weapons = { ...(globalThis.Weapons || {}), style: (r) => (r && r.style) || "blade" };
const view = (o = {}) => ({ self: { pos: [0, 0, 0], yaw: 0, radius: 0.25, reach: 1.3 }, other: { pos: [0, 0, -1.5], radius: 0.25, reach: 1.3, look: { guard: null, opened: false }, down: false, ...o } });
const ctx = (o = {}) => ({
  guard: false, mine: { right: { item: 2, weapon: "broadsword", row: row("blade") }, left: { item: 8, weapon: "round-shield", row: row("shield") } }, grip: 1, stowed: null, rack: [],
  blade: () => null, reach: () => 1.3, grips: () => [1, 2], speed: 6, youSpeed: 2, you: "broadsword", swinging: false, pending: false, regearMs: 20000, ...o,
});
const d = { mode: "fight", intent: "in", attack: { kind: "light", hand: "right", height: 1.3 } };

test("off_it_is_the_decision_as_it_came", () => {
  const g = Gear.create(), out = Gear.decide(g, view(), d, ctx(), { gear: 0 }, 0);
  assert.equal(out.decision, d);
  assert.equal(out.line, null);
});

test("blows_into_the_guard_are_counted_and_a_landed_one_clears_them", () => {
  const g = Gear.create();
  Gear.blow(g, "guarded"); Gear.blow(g, "missed");
  assert.equal(g.stopped, 2); assert.equal(g.guardStops, 0);
  Gear.blow(g, "landed");
  assert.equal(g.stopped, 0);
});

test("a_downed_player_puts_its_shield_on_its_back_and_asks_for_two_hands", () => {
  const g = Gear.create(), k = { gear: 1 };
  const a = Gear.decide(g, view({ down: true }), d, ctx(), k, 0);
  assert.equal(a.line, "stow 2 0");
  const b = Gear.decide(g, view({ down: true }), d, ctx({ stowed: "round-shield", mine: { right: ctx().mine.right, left: null } }), k, 600);
  assert.equal(b.line, "grip 2 2");
});

test("after_two_blows_into_the_guard_close_enough_it_shoves_with_the_shield", () => {
  const g = Gear.create();
  Gear.blow(g, "guarded"); Gear.blow(g, "guarded");
  const out = Gear.decide(g, view({ pos: [0, 0, -0.6] }), d, ctx({ reach: () => 0.5 }), { gear: 1 }, 0);
  assert.equal(out.decision.attack.hand, "left");
  assert.equal(g.guardStops, 0);
});

// (fix-ups, call 1: the spear won every trip to the rack) It picks at
// random among the rack items scoring within gear.pick_margin_pm of the
// best, drawn from its mind's chance; with no chance, or no margin, the best.
test("at_the_rack_it_picks_among_the_items_near_the_best", () => {
  const reach = { broadsword: 1.3, spear: 1.9, zweihander: 1.85, rapier: 1.65 };
  const rack = ["spear", "zweihander", "rapier"].map((weapon, i) => ({ place: 3 + i, item: 20 + i, weapon, row: row("blade"), pos: [i, 1, -3] }));
  const pick = (knobs, rng) => {
    const g = Gear.create();
    for (let i = 0; i < Gear.STOPPED_N; i++) Gear.blow(g, "missed"); // (it is not getting through)
    const out = Gear.decide(g, view(), d, ctx({ rack, reach: (w) => reach[w], youSpeed: 0.1 }), { gear: 1, ...knobs }, 100000, rng);
    assert.equal(out.decision.mode, "regear", out.say);
    return g.trip.weapon;
  };
  // the scores: the reach over theirs, half a point a metre (spear 0.3, zweihander 0.275, rapier 0.175)
  assert.equal(pick({ pickMargin: 0 }, () => 0.99), "spear");
  assert.equal(pick({ pickMargin: 0.05 }), "spear", "no chance: the best");
  assert.equal(pick({ pickMargin: 0.05 }, () => 0.99), "zweihander");
  assert.equal(pick({ pickMargin: 0.05 }, () => 0), "spear");
  // the default margin takes in the rapier too; each is drawn
  assert.equal(Gear.PICK_MARGIN, 0.2);
  const seen = new Set([0, 0.4, 0.8].map((x) => pick({}, () => x)));
  assert.deepEqual([...seen].sort(), ["rapier", "spear", "zweihander"]);
  // what was picked, and what from, kept for the simulator
  const g = Gear.create();
  for (let i = 0; i < Gear.STOPPED_N; i++) Gear.blow(g, "missed");
  Gear.decide(g, view(), d, ctx({ rack, reach: (w) => reach[w], youSpeed: 0.1 }), { gear: 1 }, 100000, () => 0.5);
  assert.equal(g.picks.length, 1);
  assert.equal(g.picks[0].near, 3);
});

// (fix-ups, 4.3) A shove that knocks the guard open is followed at once by
// a quick blow: the weapon hand's light, uncharged, while it is open; not
// once gear.follow_ms has passed.
test("a_shove_that_opens_the_guard_is_followed_by_a_quick_blow", () => {
  const shove = (g) => {
    Gear.blow(g, "guarded"); Gear.blow(g, "guarded");
    const out = Gear.decide(g, view({ pos: [0, 0, -0.6] }), d, ctx({ reach: () => 0.5 }), { gear: 1 }, 0);
    assert.equal(out.decision.attack.hand, "left");
  };
  const opened = view({ pos: [0, 0, -0.6], look: { guard: null, opened: true } });
  const g = Gear.create();
  shove(g);
  Gear.decide(g, view({ pos: [0, 0, -0.6] }), { ...d, attack: null }, ctx({ reach: () => 0.5 }), { gear: 1 }, 2000); // (the shove over)
  const out = Gear.decide(g, opened, { ...d, attack: null }, ctx({ reach: () => 0.5 }), { gear: 1 }, 2100);
  assert.deepEqual([out.decision.attack.hand, out.decision.attack.kind, out.decision.attack.holdMs], ["right", "light", 0]);
  assert.equal(g.follows, 1);
  // looked for only until follow_ms after it
  const late = Gear.create();
  shove(late);
  Gear.decide(late, view({ pos: [0, 0, -0.6] }), { ...d, attack: null }, ctx({ reach: () => 0.5 }), { gear: 1, followMs: 50 }, 2000);
  Gear.decide(late, opened, { ...d, attack: null }, ctx({ reach: () => 0.5 }), { gear: 1, followMs: 50 }, 2100);
  assert.equal(late.follows, 0);
});

// (fix-ups, 4.4) The spear in one hand, the other free, over a lying
// player: two hands on it (no shield to stow), and one again once it is up.
test("a_spear_in_one_hand_takes_two_over_a_downed_player", () => {
  const spear = { item: 4, weapon: "spear", row: row("spear") };
  const c = (o) => ctx({ mine: { right: spear, left: null }, blade: (w, h, g) => ({ style: g === 2 ? "spear" : "spear1" }), ...o });
  const g = Gear.create(), k = { gear: 1 };
  const a = Gear.decide(g, view({ down: true }), d, c(), k, 0);
  assert.equal(a.line, "grip 2 2");
  // held in two: it stays so while the player lies there
  const b = Gear.decide(g, view({ down: true }), d, c({ grip: 2, mine: { right: spear, left: spear } }), k, 600);
  assert.equal(b.line, null);
  // up and closed a while: one hand again, nothing to draw
  Gear.decide(g, view(), d, c({ grip: 2, mine: { right: spear, left: spear } }), k, 1000);
  const e = Gear.decide(g, view(), d, c({ grip: 2, mine: { right: spear, left: spear } }), k, 1000 + 5000);
  assert.equal(e.line, "grip 2 1");
  Gear.decide(g, view(), d, c(), k, 1000 + 5100);
  assert.equal(g.two, null);
  // a sword in one hand does not
  const s = Gear.create();
  const f = Gear.decide(s, view({ down: true }), d, ctx({ mine: { right: ctx().mine.right, left: null }, blade: () => ({ style: "blade" }) }), k, 0);
  assert.equal(f.line, null);
});
