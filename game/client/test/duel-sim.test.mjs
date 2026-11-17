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

// Stage 3E-5, gear: by the rack against a guard nothing gets through it
// goes and changes weapon, but does not live at the rack; at a downed
// player it puts its shield on its back for two hands and draws it again.
test("against_a_guard_it_cannot_get_through_it_changes_weapon_at_the_rack_but_seldom", () => {
  for (const r of runs("sword", "rackguard", 40, [1, 2])) {
    assert.ok(r.gear.takes >= 1, `took ${r.gear.takes}`);
    assert.ok(r.gear.tripsPerMin <= 3, `${r.gear.tripsPerMin} trips a minute`);
    assert.ok(r.blowsPerMin >= 10, `${r.blowsPerMin} blows a minute`);
  }
});

test("at_a_downed_player_a_shield_goes_on_its_back_for_two_hands_and_comes_back", () => {
  for (const r of runs("sword+round", "downed", 20, [1, 2])) {
    assert.deepEqual(r.gear.lines.slice(0, 2), ["stow 2 0", "grip 2 2"], r.gear.lines.join(", "));
    assert.ok(r.gear.lines.includes("draw 2 0"), r.gear.lines.join(", "));
    assert.equal(r.gear.stowed, null);
  }
});

// Stage 3E-5b: with its own rack behind it, it changes weapon there, not
// across the arena at the player's.
test("with_its_own_rack_behind_it_it_changes_weapon_there", () => {
  const rs = runs("sword", "rackswap", 30, [1, 2]);
  for (const r of rs) assert.ok(r.gear.took && r.gear.took.place >= 9, `took from ${JSON.stringify(r.gear.took)}`);
});

// Clone fix 4: at a lying player (the sim's body now lies as Motion poses a
// fallen one, tools/lying-body.mjs) it finishes the fight: the first blow
// soon after the walk over, then blow on blow into the body, not one walked
// out of. The finishing blow (crouched, the body sunk into it): the dagger
// and the spear plunge down into it as the sword and the mace cut; what
// reaches nothing lying (the gloves, until the stomp) throws nothing at it.
test("at_a_downed_player_it_strikes_the_lying_body_again_and_again", () => {
  for (const [lo, least] of [["sword", 3], ["sword+round", 3], ["mace", 2], ["dagger", 3], ["spear", 2]]) {
    for (const r of runs(lo, "downed", 10, [1, 2])) {
      assert.ok(r.firstBlowS !== null && r.firstBlowS <= 3, `${lo}: first blow at ${r.firstBlowS} s`);
      assert.ok(r.gear.landedDown >= least, `${lo}: ${r.gear.landedDown} of ${r.gear.blowsDown} blows landed on the lying body`);
      assert.ok(r.gear.landedDown >= 0.8 * r.gear.blowsDown, `${lo}: ${r.gear.landedDown} of ${r.gear.blowsDown} landed`);
    }
  }
  for (const lo of ["gloves"]) for (const r of runs(lo, "downed", 12, [1, 2])) assert.equal(r.gear.blowsDown, 0, `${lo}: swung at a body it cannot reach`);
});

// Clone fix 4: its shove is thrown from where the plate's own path meets
// the guard, and it keeps in through it: most shoves touch.
test("its_shield_shove_at_a_guard_touches", () => {
  for (const lo of ["sword+round", "sword+buckler"]) {
    const rs = runs(lo, "guard", 40, [1, 2]), met = rs.reduce((x, r) => x + r.gear.shoveMet, 0), missed = rs.reduce((x, r) => x + r.gear.shoveMissed, 0);
    assert.ok(met + missed >= 4, `${lo}: ${met + missed} shoves`);
    assert.ok(met >= 0.5 * (met + missed), `${lo}: ${met} of ${met + missed} shoves touched`);
  }
});
