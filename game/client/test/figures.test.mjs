// Stats and builds, slice 1: a body's figures (the server's figures frame)
// in the browser: its arm's push, its swings' timing, its wind and its
// feet. The default body (or none) is exactly as before.
import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

load(["net.js", "movement.js", "wind.js", "attack.js", "weapons.js", "live.js"]);
const { Net, Move, Wind, Weapons, Live } = window;

const HERCULEAN = { frame: 1200, muscle: 7200, fat: 500, endurance: 800, speed: 950, weight: 134764 };
const EMACIATED = { frame: 1000, muscle: 300, fat: 50, endurance: 700, speed: 1150, weight: 63320 };
const PUDGY = { frame: 1200, muscle: 1000, fat: 2000, endurance: 750, speed: 880, weight: 108345 };
const DEFAULT = { frame: 1000, muscle: 1000, fat: 1000, endurance: 1000, speed: 1000, weight: Move.DEFAULT_BODY_G };

test("the_figures_frame_is_read", () => {
  const m = Net.decode("figures\n1 1000 1000 1000 1000 1000 76705\n2 1200 7200 500 800 950 134764\nbad line\n");
  assert.equal(m.type, "figures");
  assert.deepEqual(m.figures.get(2), HERCULEAN);
  assert.equal(m.figures.get(1).weight, 76705);
  assert.equal(m.figures.size, 2);
});

test("a_default_body_moves_as_before", () => {
  for (const g of [0, 600, 1169, 4000]) {
    assert.deepEqual(Move.burden(g, 1169, DEFAULT), Move.burden(g, 1169));
    assert.deepEqual(Move.burden(g, 1169, null), Move.burden(g, 1169));
  }
  assert.equal(Move.pace(DEFAULT), 1);
});

test("a_heavy_body_is_slower_and_a_light_quick_one_quicker", () => {
  const sword = (b) => Move.burden(1169, 1169, b);
  assert.ok(sword(PUDGY).step < sword(DEFAULT).step, `${sword(PUDGY).step}`);
  assert.ok(sword(PUDGY).dash < sword(DEFAULT).dash);
  assert.ok(sword(EMACIATED).step > sword(DEFAULT).step, `${sword(EMACIATED).step}`);
  // the herculean body's legs carry most of its weight
  assert.ok(sword(HERCULEAN).step > sword(PUDGY).step);
  assert.ok(sword(HERCULEAN).step < sword(EMACIATED).step);
});

test("endurance_is_the_winds_size_and_return", () => {
  const knobs = Wind.DEFAULTS;
  const spend = (pm) => { const w = Wind.setEndurance(Wind.create(), pm); Wind.spend(w, 300, 0, knobs); return w.wind; };
  assert.equal(spend(1000), Wind.spend(Wind.create(), 300, 0, knobs).wind);
  assert.ok(spend(2000) > spend(1000) && spend(1000) > spend(500));
  // and it comes back sooner
  const back = (pm) => { const w = Wind.setEndurance(Wind.create(), pm); w.wind = 100; Wind.step(w, 100, {}, 1e9, knobs); return w.wind; };
  assert.ok(back(2000) > back(1000));
  // a reset keeps the body's endurance
  const w = Wind.setEndurance(Wind.create(), 800);
  Wind.reset(w);
  assert.equal(w.endurance, 0.8);
});

test("muscle_is_the_arms_push_and_the_swings_timing", () => {
  assert.equal(Live.push(1, 1, 1000), Live.push(1, 1));
  assert.equal(Live.push(2, 1, 7200), 7.2 * Live.push(2, 1));
  const def = { base_momentum: 500, windup_ms: 420, active_ms: 200, recover_ms: 480 };
  Weapons.setSwing(7, 1000);
  assert.equal(Weapons.quickened(7, def), def);
  Weapons.setSwing(7, Math.floor(Math.sqrt(7200 * 1000)));
  const q = Weapons.quickened(7, def);
  assert.equal(q.windup_ms, Math.round((420 * 1000) / 2683));
  assert.equal(Weapons.quickened(7, def), q, "the same row each time");
  Weapons.setSwing(7, 1000);
  assert.equal(Weapons.quickened(7, def), def);
});

// Stats and builds, 1c: a great weapon in one hand, by strength.
test("a_strong_enough_body_unlocks_a_great_weapons_one_hand", async () => {
  const { oneHand } = await import("../tools/force-rows.mjs");
  const { ALL_ARMS } = await import("../tools/swing-physics.mjs");
  const { ARMS } = await import("../tools/record-clash-lines.mjs");
  const every = { ...ARMS, weapons: { ...ALL_ARMS.weapons, ...ARMS.weapons }, attacks: { ...ALL_ARMS.attacks, ...ARMS.attacks } };
  // the tools' copy agrees with the server's (build.rs, arms.rs tests)
  const zw = oneHand(every, "zweihander");
  assert.equal(zw.push_pm, 5780);
  assert.equal(zw["heavy-1h"].windup_ms, 1010);
  assert.equal(oneHand(every, "executioners-sword").push_pm, 2291);
  assert.equal(oneHand(every, "broadsword"), null);
  assert.equal(oneHand(every, "spear"), null);
  const arms = { weapons: { ...every.weapons, zweihander: { ...every.weapons.zweihander, one_hand: zw } }, attacks: every.attacks };
  // the default body: today's grips; a body without figures likewise
  Weapons.setMuscle(31, 1000);
  assert.deepEqual(Weapons.grips(arms, "zweihander", 31), [2]);
  assert.deepEqual(Weapons.grips(arms, "zweihander"), [2]);
  // a muscled body (2000) does not reach it; the herculean (7200) does
  Weapons.setMuscle(31, 2000);
  assert.deepEqual(Weapons.grips(arms, "zweihander", 31), [2]);
  Weapons.setMuscle(31, 7200);
  assert.deepEqual(Weapons.grips(arms, "zweihander", 31), [1, 2]);
  assert.equal(Weapons.attackRow(arms, "zweihander", "heavy-1h"), zw["heavy-1h"]);
  // held in one hand, its swing is the one-handed sword family's, with the derived row
  const holds = new Map([["31:1", { item: 5, weapon: "zweihander" }]]);
  const h = Weapons.swingFor(arms, holds, 31, "heavy");
  assert.equal(h.attack, "heavy-1h");
  assert.equal(h.def.windup_ms, zw["heavy-1h"].windup_ms);
  assert.equal(h.hands, 1);
  assert.equal(window.Attack.style(h.row, 1), "blade");
  Weapons.setMuscle(31, 1000);
});
