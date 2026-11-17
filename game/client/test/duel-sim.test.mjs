// The clone actually fights (clone fix 1): the whole stack run headless
// against a scripted player (tools/duel-sim.mjs), its numbers pinned loosely
// so a later slice cannot quietly make it passive or miss again.
import test from "node:test";
import assert from "node:assert/strict";
import { simulate } from "../tools/duel-sim.mjs";

const runs = (loadout, scenario, seconds = 30, seeds = [1, 2]) => seeds.map((seed) => simulate({ loadout, scenario, seed, seconds }));
const land = (rs) => rs.reduce((x, r) => x + r.landed, 0) / Math.max(1, rs.reduce((x, r) => x + r.landed + r.missed + r.guarded, 0));

test("against_a_still_player_it_attacks_often_and_lands_most_blows", () => {
  for (const lo of ["sword", "sword+round", "mace"]) {
    const rs = runs(lo, "still");
    for (const r of rs) {
      assert.ok(r.blowsPerMin >= 15, `${lo}: ${r.blowsPerMin} blows a minute`);
      assert.ok(r.firstBlowS !== null && r.firstBlowS - r.inReachS <= 1.5, `${lo}: first blow ${r.firstBlowS} s, in reach at ${r.inReachS} s`);
    }
    assert.ok(land(rs) >= 0.7, `${lo}: lands ${land(rs)}`);
  }
});

test("a_shield_is_not_a_resting_guard_against_a_player_who_only_holds_a_weapon", () => {
  // the owner's recording: a still player holding a sword at rest, the clone with sword and round shield
  for (const r of runs("sword+round", "still", 16)) {
    assert.ok(r.guardShare <= 0.2, `guard up ${r.guardShare}`);
    assert.ok(r.blows >= 4, `${r.blows} blows in 16 s`);
  }
});

test("a_turned_back_is_struck_soon_and_the_blows_land", () => {
  for (const lo of ["sword", "sword+round", "mace", "spear"]) {
    const rs = runs(lo, "away");
    for (const r of rs) assert.ok(r.firstLandS !== null && r.firstLandS <= 4, `${lo}: first landed at ${r.firstLandS} s`);
    assert.ok(land(rs) >= 0.8, `${lo}: lands ${land(rs)}`);
  }
});

test("a_player_walking_away_is_led_chased_and_struck_in_the_back", () => {
  // (clone fix 2: it judges their velocity from its late sight and stands where they will be)
  for (const lo of ["sword", "mace"]) {
    const rs = runs(lo, "walkaway");
    assert.ok(land(rs) >= 0.65, `${lo}: lands ${land(rs)}`);
    for (const r of rs) assert.ok(r.blowsPerMin >= 8, `${lo}: ${r.blowsPerMin} blows a minute`);
  }
});

test("a_player_strafing_across_it_or_circling_it_is_tracked_and_struck", () => {
  // (clone fix 3: the angle led, the blow's facing kept off the line to them, the player's turn rate)
  for (const [lo, sc] of [["sword", "across"], ["mace", "across"], ["sword", "circling"]]) {
    const rs = runs(lo, sc, 30, [1, 2, 3]);
    assert.ok(land(rs) >= 0.45, `${lo} ${sc}: lands ${land(rs)}`);
    for (const r of rs) assert.ok(r.blowsPerMin >= 8, `${lo} ${sc}: ${r.blowsPerMin} blows a minute`);
  }
});
