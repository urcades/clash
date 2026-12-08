// Items as matter, slice 3b: the clone reads the armour it faces (design
// section 7): the fit rule (Blade.stuffOf, Blade.through, Blade.gaps), its
// gear's choice at the rack, its aim at the gaps, and nothing changed when
// nothing is worn or clone.armour is 0.
import test from "node:test";
import assert from "node:assert/strict";
import { simulate } from "../tools/duel-sim.mjs";
import { ARMS } from "../tools/record-clash-lines.mjs";
import { load } from "./load.mjs";

load(["net.js"]);
const { Blade, Net } = globalThis;
const row = (w) => ARMS.weapons[w];

test("each_suits_pieces_are_made_of_what_the_server_dresses", () => {
  // (armour::spec: cloth everywhere but hands and feet; mail's body and arms
  // over cloth legs; plate everywhere)
  assert.deepEqual([0, 2, 7, 8, 10, 13, 14].map((p) => Blade.stuffOf(1, p)), ["cloth", "cloth", "cloth", "none", "cloth", "cloth", "none"]);
  assert.deepEqual([0, 2, 7, 8, 10, 13, 15].map((p) => Blade.stuffOf(2, p)), ["mail", "mail", "mail", "none", "cloth", "cloth", "none"]);
  for (const suit of [3, 4]) for (let p = 0; p < 16; p++) assert.equal(Blade.stuffOf(suit, p), "plate");
  assert.equal(Blade.stuffOf(0, 2), "none");
  assert.deepEqual(Blade.suitPieces(2), [2, 2, 2, 2, 2, 2, 2, 2, 0, 0, 2, 2, 2, 2, 0, 0]);
});

test("what_gets_through_as_the_clone_reads_it", () => {
  const light = Blade.suitPieces(3), heavy = Blade.suitPieces(4), mail = Blade.suitPieces(2), cloth = Blade.suitPieces(1);
  // nothing worn, or cloth: every blow
  for (const w of ["broadsword", "dagger", "mace", "spear"]) {
    assert.ok(Blade.through(row(w), "slash", null, "chest"), w);
    assert.ok(Blade.through(row(w), "slash", cloth, "chest"), w);
  }
  // mail: a blunt head or a point, not a cut
  assert.ok(!Blade.through(row("broadsword"), "slash", mail, "chest"));
  assert.ok(Blade.through(row("broadsword"), "stab", mail, "chest"));
  assert.ok(Blade.through(row("dagger"), "stab", mail, "chest"));
  assert.ok(Blade.through(row("spear"), "thrust", mail, "chest"));
  assert.ok(Blade.through(row("mace"), "slash", mail, "chest"));
  // (mail's legs are cloth: a cut gets through there)
  assert.ok(Blade.through(row("broadsword"), "slash", mail, "right-leg"));
  // plate: a blunt head; a point only at a gap; light plate's face is open
  for (const suit of [light, heavy]) {
    assert.ok(Blade.through(row("mace"), "slash", suit, "chest"));
    assert.ok(!Blade.through(row("broadsword"), "slash", suit, "chest"));
    assert.ok(!Blade.through(row("broadsword"), "stab", suit, "chest"));
    assert.ok(!Blade.through(row("spear"), "thrust", suit, "chest"));
    assert.ok(Blade.through(row("dagger"), "stab", suit, "neck"));
    assert.ok(!Blade.through(row("broadsword"), "slash", suit, "neck"));
  }
  assert.ok(Blade.through(row("broadsword"), "slash", light, "head"));
  assert.ok(!Blade.through(row("broadsword"), "slash", heavy, "head"));
  assert.ok(!Blade.through(row("dagger"), "stab", heavy, "head"));
});

// The owner's spear through plate (design section 19): a spear's thrust
// from a strong enough body: muscle 2000 light plate, 4000 heavy.
test("a_strong_bodys_spear_thrust_gets_through_plate", () => {
  const light = Blade.suitPieces(3), heavy = Blade.suitPieces(4);
  assert.ok(!Blade.through(row("spear"), "thrust", light, "chest", 1000));
  assert.ok(Blade.through(row("spear"), "thrust", light, "chest", 2000));
  assert.ok(!Blade.through(row("spear"), "thrust", heavy, "chest", 2000));
  assert.ok(Blade.through(row("spear"), "thrust", heavy, "chest", 4000));
  // (a cut, or another point, as ever)
  assert.ok(!Blade.through(row("spear"), "slash", heavy, "chest", 11000));
  assert.ok(!Blade.through(row("broadsword"), "stab", heavy, "chest", 11000));
  // and no gaps aimed at first when it gets through
  const seen = { ...Blade.seen({ self: { pos: [0, 0, 0] }, other: { pos: [0, 0, -1.5], look: { suit: heavy } } }) };
  assert.deepEqual(Blade.gaps(seen, row("spear"), 4000), []);
  assert.deepEqual(Blade.gaps(seen, row("spear"), 1000).map((t) => t.part), ["neck", "right-elbow", "left-elbow"]);
});

test("against_plate_its_gaps_are_the_face_and_neck_or_the_neck_alone", () => {
  const seen = (suit) => ({ ...Blade.seen({ self: { pos: [0, 0, 0] }, other: { pos: [0, 0, -1.5], look: suit ? { suit } : {} } }) });
  // (the clone's armour tactics: and, the guard lowered and seen from the
  // front, the inner elbows)
  assert.deepEqual(Blade.gaps(seen(Blade.suitPieces(3)), row("broadsword")).map((t) => t.part), ["head", "neck", "right-elbow", "left-elbow"]);
  assert.deepEqual(Blade.gaps(seen(Blade.suitPieces(4)), row("broadsword")).map((t) => t.part), ["neck", "right-elbow", "left-elbow"]);
  // (none with a blunt head, none against mail or nothing)
  assert.deepEqual(Blade.gaps(seen(Blade.suitPieces(4)), row("mace")), []);
  assert.deepEqual(Blade.gaps(seen(Blade.suitPieces(2)), row("broadsword")), []);
  assert.deepEqual(Blade.gaps(seen(null), row("broadsword")), []);
  // (nothing worn: what it sees has no suit, as before)
  assert.equal("suit" in seen(null), false);
  assert.equal("suit" in seen(new Array(16).fill(0)), false);
});

test("the_wire_names_each_pieces_suit", () => {
  const a = Net.decode("floor\narmour\n1 50 0 4\n1 51 2 4\n").armour.get(1);
  assert.deepEqual(a.map((x) => x.suit), [4, 4]);
});

test("by_the_rack_against_plate_it_changes_an_edge_for_a_blunt_head_and_lands_more", () => {
  for (const scenario of ["rackplate", "rackheavy"]) {
    const before = simulate({ loadout: "sword", scenario, seed: 1, seconds: 40, knobs: { armour: 0 } });
    // (fix-ups, call 1: the best pick, as this was written: no margin)
    const after = simulate({ loadout: "sword", scenario, seed: 1, seconds: 40, knobs: { pickMargin: 0 } });
    assert.equal(before.landed, 0, `${scenario}: before, ${before.landed} landed`);
    assert.ok(after.gear.trips >= 1, `${scenario}: no trip`);
    const held = after.gear.holds.split(" ").map((h) => h.split("=")[1]);
    assert.ok(held.some((w) => ["mace", "morning-star", "sledgehammer"].includes(w)), `${scenario}: ends holding ${held}`);
    assert.ok(after.landed >= 3, `${scenario}: ${after.landed} landed against ${before.landed}`);
    // (with the pick's margin it may take another near the best, the spear
    // against plate on seed 1: never the sword back, and it lands more)
    const varied = simulate({ loadout: "sword", scenario, seed: 1, seconds: 40 });
    const kept = varied.gear.holds.split(" ").map((h) => h.split("=")[1]);
    assert.ok(!kept.includes("broadsword"), `${scenario}: kept its sword`);
    assert.ok(varied.landed >= 3, `${scenario}: ${varied.landed} landed with the pick's margin`);
  }
});

test("a_weapon_that_fits_stays_in_hand", () => {
  for (const scenario of ["rackplate", "rackheavy"]) {
    const r = simulate({ loadout: "mace", scenario, seed: 1, seconds: 30 });
    assert.equal(r.gear.trips, 0, `${scenario}: ${r.gear.trips} trips with a mace`);
  }
});

test("nothing_worn_or_the_knob_off_it_fights_as_before", () => {
  for (const [loadout, scenario] of [["sword", "still"], ["sword+round", "rackguard"], ["spear", "across"]]) {
    const on = simulate({ loadout, scenario, seed: 2, seconds: 20 }), off = simulate({ loadout, scenario, seed: 2, seconds: 20, knobs: { armour: 0 } });
    for (const k of ["blows", "landed", "missed", "guarded", "turned"]) assert.equal(on[k], off[k], `${loadout} ${scenario}: ${k}`);
    assert.equal(on.gear.holds, off.gear.holds);
    assert.equal(on.turned, 0);
  }
});

test("without_a_rack_against_light_plate_its_thrusts_find_the_face_and_neck", () => {
  const before = simulate({ loadout: "dagger", scenario: "still", seed: 1, seconds: 40, suit: 3, knobs: { armour: 0 } });
  const after = simulate({ loadout: "dagger", scenario: "still", seed: 1, seconds: 40, suit: 3 });
  assert.equal(before.landed, 0);
  assert.ok(after.landed > after.turned, `${after.landed} landed, ${after.turned} turned`);
});

// The clone's armour tactics (2026-12-08): plate's gaps where the player's
// pose and facing open them, and the pieces it sees battered.
test("it_finds_plates_gaps_as_the_player_stands", () => {
  const heavy = Blade.suitPieces(4);
  // the player at the origin facing −z (yaw 0); joints posed, world
  const joints = (rightUp) => ({
    "right-shoulder": [0.2, 1.45, 0], "left-shoulder": [-0.2, 1.45, 0],
    "right-elbow": rightUp ? [0.3, 1.42, -0.2] : [0.24, 1.15, 0], "left-elbow": [-0.24, 1.15, 0],
    "right-knee": [0.1, 0.5, 0], "left-knee": [-0.1, 0.5, 0],
  });
  const seen = (at, rightUp, guard = null) => Blade.seen({ self: { pos: at }, other: { pos: [0, 0, 0], yaw: 0, top: 1.8, joints: joints(rightUp), look: { suit: heavy, guard } } });
  const parts = (s) => Blade.gaps(s, row("broadsword")).map((t) => t.part);
  // in front, arms hanging: the neck, the inner elbows
  assert.deepEqual(parts(seen([0, 0, -1.5], false)), ["neck", "right-elbow", "left-elbow"]);
  // its right arm raised, the clone on that side: the right armpit first
  assert.deepEqual(parts(seen([1.5, 0, -0.3], true)).slice(0, 1), ["right-armpit"]);
  // the same arm raised, seen from the other side: no armpit
  assert.ok(!parts(seen([-1.5, 0, -0.3], true)).includes("right-armpit"));
  // behind: the backs of the knees, before the neck; no inner elbows
  const behind = parts(seen([0, 0, 1.5], false));
  assert.deepEqual(behind, ["right-knee-back", "left-knee-back", "neck"]);
  // where the knee is, as posed
  const k = Blade.gaps(seen([0, 0, 1.5], false), row("broadsword"))[0];
  assert.ok(Math.abs(k.h - 0.5) < 1e-9 && Math.abs(k.side - 0.1) < 1e-9);
  // a thrust there gets through plate, a cut does not
  assert.ok(Blade.through(row("broadsword"), "stab", heavy, "right-knee-back"));
  assert.ok(!Blade.through(row("broadsword"), "slash", heavy, "right-knee-back"));
});

test("it_goes_for_the_piece_it_sees_battered", () => {
  const heavy = Blade.suitPieces(4), wear = new Array(16).fill(0);
  const seen = (w) => Blade.seen({ self: { pos: [0, 0, -1.5] }, other: { pos: [0, 0, 0], top: 1.8, look: { suit: heavy, wear: w } } });
  assert.deepEqual(Blade.weakened(seen(wear)), []);
  wear[11] = Blade.WORN; wear[2] = 3 * Blade.WORN;
  assert.deepEqual(Blade.weakened(seen(wear)).map((t) => t.part), ["chest", "right-leg"]);
  // (nothing worn, or no damage told: none)
  assert.deepEqual(Blade.weakened(Blade.seen({ self: { pos: [0, 0, -1.5] }, other: { pos: [0, 0, 0], look: {} } })), []);
});
