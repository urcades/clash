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
