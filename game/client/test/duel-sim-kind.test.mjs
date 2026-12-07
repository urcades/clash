// Creatures, slice 5 (design 12.2): the duel simulator's creature rows,
// pinned loosely: each kind's flags and stand-ins on the scripted players.
import test from "node:test";
import assert from "node:assert/strict";
import { simulate, CREATURE_ROWS, HAZARD_SCENARIOS } from "../tools/duel-sim.mjs";

const run = (name, seeds = [1, 2], seconds = 20, over = {}) => { const R = CREATURE_ROWS[name]; return seeds.map((seed) => simulate({ scenario: R.scenario, seed, seconds, kind: R.kind, creature: R.creature, start: R.start || 3.5, ...over })); };
const feared = (r) => ["helpless", "flee", "cower", "plead", "evade"].reduce((x, m) => x + (r.creature.modes[m] || 0), 0);

test("an_undead_with_no_hands_comes_on_where_a_man_is_helpless", () => {
  for (const r of run("undeadhurt")) {
    assert.equal(feared(r), 0);
    assert.ok(r.creature.firstNear !== null, "it reached you");
  }
  for (const r of run("undeadhurt", [1, 2], 20, { kind: null })) assert.ok(feared(r) > 10000, `${feared(r)} ms`);
});

test("an_undead_with_its_legs_gone_crawls_to_you_and_strikes", () => {
  for (const r of run("undeadlegs")) {
    assert.equal(feared(r), 0);
    assert.ok(r.creature.firstNear !== null && r.blows > 0, `${r.creature.firstNear} ${r.blows}`);
  }
});

test("a_headless_skeleton_finds_a_noisy_player_and_not_a_silent_one", () => {
  for (const r of run("headless")) assert.ok(r.creature.blind.heard > 0 && r.creature.blind.swings > 0 && r.landed > 0, JSON.stringify(r.creature.blind));
  for (const r of run("headless still")) assert.equal(r.blows, 0);
});

test("an_automaton_slows_as_its_oil_runs_out_and_stops_dry", () => {
  for (const r of run("oil", [1], 44)) {
    const o = r.creature.oil, per = (i) => o.dist[i] / Math.max(1, o.frames[i]);
    assert.ok(per(9) < per(1) / 3, `${per(1)} then ${per(9)}`);
    assert.ok(Math.abs(o.seizedS - 40) < 0.1, `${o.seizedS}`);
    assert.equal(feared(r), 0);
  }
});

test("an_automaton_with_its_elbow_jammed_takes_its_sword_up_left_handed", () => {
  for (const r of run("jam elbow")) {
    assert.ok(r.creature.took && r.creature.took.hand === "left", JSON.stringify(r.creature.took));
    assert.ok(r.landed > 0);
  }
});

test("an_automaton_in_the_cistern_never_sheds_or_puts_down", () => {
  const A = HAZARD_SCENARIOS.cisternplate;
  for (const seed of [1]) {
    const r = simulate({ scenario: "still", seed, seconds: 20, kind: "automaton", arena: { ...A, plate: 0 }, loadout: "sword" });
    assert.equal(r.hazards.shed, 0);
    assert.equal(r.hazards.dropped, 0);
    assert.ok(Object.keys(r.hazards.says).every((k) => k === "walks the bottom out"), JSON.stringify(r.hazards.says));
  }
});
