// The armour stand, slice 2: the clone dresses at its own stand at the start
// (the stand design, section 6): the choice by the player's weapon
// (Dress.choose), what it still wants (Dress.wants), the trip (Dress.decide:
// off at clone.stand 0, only a bare new clone, the take at the mannequin as
// the player must stand, one at a time, the break off), and the duel
// simulator's stand.
import test from "node:test";
import assert from "node:assert/strict";
import { simulate } from "../tools/duel-sim.mjs";
import { ARMS } from "../tools/record-clash-lines.mjs";
import { load } from "./load.mjs";

load(["stand.js", "dress.js"]);
const { Dress, Attack, Stand } = globalThis;
const choice = (w, grip = 1, muscle = 1000) => Dress.choose(ARMS.weapons[w], Attack.style(ARMS.weapons[w], grip), muscle);
// (the kinds head to feet: helmet, gorget, cuirass, fauld, upper arms,
// forearms, gauntlets, thighs, shins, boots; 0 none, 1 cloth, 2 mail, 3
// light plate, 4 heavy plate)

test("against_a_sword_it_is_mostly_mail", () => {
  // (mail turns its cuts, a stab in four gets through: mail stops it; no
  // gauntlets or boots in mail, and mail's legs are cloth: light plate there)
  assert.deepEqual(choice("broadsword"), [2, 2, 2, 2, 2, 2, 3, 3, 3, 3]);
});

test("against_a_mace_it_is_plate", () => {
  // (nothing stops a blunt head as the clone reads it; plate bears the blow
  // and is the lightest that helps; never heavy, which stops no more)
  assert.deepEqual(choice("mace"), new Array(10).fill(3));
});

test("against_a_spear_plate_unless_the_body_behind_it_is_strong", () => {
  // (a point gets through mail; light plate stops it but at the open face,
  // so heavy plate's helmet; the neck's seam takes a thrust: no gorget helps)
  assert.deepEqual(choice("spear", 2), [4, 0, 3, 3, 3, 3, 3, 3, 3, 3]);
  // (muscled, Blade.LANCE_MUSCLE: through light plate, so heavy plate)
  assert.deepEqual(choice("spear", 2, 2000), [4, 0, 4, 4, 4, 4, 4, 4, 4, 4]);
  // (muscle 4000: through heavy plate too: nothing stops it, nothing helps)
  assert.deepEqual(choice("spear", 2, 4000), new Array(10).fill(0));
});

test("where_nothing_stops_it_the_lightest_that_helps_or_none", () => {
  // (a dagger's stabs: mail lets them through, plate stops them, but at the
  // neck a thrust finds the seam of every gorget, and none helps there)
  assert.deepEqual(choice("dagger"), [4, 0, 3, 3, 3, 3, 3, 3, 3, 3]);
  // (no weapon known: nothing)
  assert.deepEqual(Dress.choose(null, null), new Array(10).fill(0));
});

test("it_wants_what_it_chose_and_does_not_wear_and_that_hangs", () => {
  const sword = choice("broadsword"), full = [];
  for (const s of [1, 2, 3, 4]) for (let p = 0; p < 16; p++) if (Stand.has(s, p)) full.push({ suit: s, piece: p });
  const bare = new Array(16).fill(0);
  assert.equal(Dress.wants(sword, bare, full).length, 10);
  // (the mail helmet worn, the light plate gauntlets gone from the stand)
  const worn = bare.slice(); worn[0] = 2;
  const w = Dress.wants(sword, worn, full.filter((h) => !(h.suit === 3 && (h.piece === 8 || h.piece === 9))));
  assert.deepEqual(w.map((t) => t.kind), [1, 2, 3, 4, 5, 7, 8, 9]);
  assert.deepEqual(w[0], { kind: 1, suit: 2, piece: 1 });
});

// A bare clone at `pos` facing `yaw`, the player at `you` with a broadsword.
function frame(st, { pos, yaw, you = [0, 0, -3], swinging = false, worn = new Array(16).fill(0), hanging, stand = 1, now = 0, struck = false, refused = false }) {
  const full = [];
  for (const s of [1, 2, 3, 4]) for (let p = 0; p < 16; p++) if (Stand.has(s, p)) full.push({ suit: s, piece: p });
  const view = { self: { pos, yaw, radius: 0.3 }, other: { pos: you, reach: 1.3, radius: 0.3, swinging } };
  const d = { mode: "fight", goal: [you[0], you[2]], attack: { kind: "light" } };
  const row = ARMS.weapons.broadsword;
  const ctx = { worn, hanging: hanging || full, you: row, youStyle: Attack.style(row, 1), youMuscle: 1000, swinging: false, struck, refused };
  return Dress.decide(st, view, d, ctx, { stand }, now);
}
const facing = (from, to) => Math.atan2(from[0] - to[0], from[1] - to[1]);

test("at_clone_stand_0_it_does_not_go", () => {
  const st = Dress.create(), out = frame(st, { pos: [0, 0, 3.5], yaw: 0, stand: 0 });
  assert.equal(out.dressing, false);
  assert.equal(out.line, null);
  assert.equal(out.decision.mode, "fight");
});

test("a_dressed_clone_does_not_go_and_a_bare_one_walks_to_its_stand", () => {
  const worn = new Array(16).fill(0); worn[2] = 3;
  const dressed = Dress.create();
  assert.equal(frame(dressed, { pos: [0, 0, 3.5], yaw: 0, worn }).dressing, false);
  assert.equal(frame(dressed, { pos: [0, 0, 3.5], yaw: 0, worn, now: Dress.START_MS + 1 }).dressing, false);
  assert.equal(dressed.phase, "done");
  // (bare: to its stand, the nearest mannequin it wants first, running, no blow)
  const st = Dress.create(), out = frame(st, { pos: [0, 0, 3.5], yaw: 0 });
  assert.equal(out.dressing, true);
  assert.equal(out.line, null);
  assert.equal(out.decision.attack, null);
  assert.equal(out.decision.mode, "dress");
  assert.equal(out.decision.run, true);
  const want = Dress.mannequin(3).spot; // (light plate nearest of the two it wants from z 3.5)
  assert.deepEqual(out.decision.goal, want);
});

test("it_takes_at_the_mannequin_as_the_player_must_one_at_a_time", () => {
  const st = Dress.create(), { m, spot } = Dress.mannequin(2);
  const pos = [spot[0], 0, spot[1]], yaw = facing(spot, [m.pos[0], m.pos[2]]);
  assert.equal(Stand.nearest(pos, yaw, 2).m.suit, 2);
  // (its back to the mannequin: not yet)
  assert.equal(frame(st, { pos, yaw: yaw + Math.PI }).line, null);
  const a = frame(st, { pos, yaw, now: 10 });
  assert.equal(a.line, "don 2 2 0"); // (the mail helmet: head to feet)
  // (unanswered: nothing more)
  assert.equal(frame(st, { pos, yaw, now: 400 }).line, null);
  // (answered: the next, after its gap)
  const worn = new Array(16).fill(0); worn[0] = 2;
  assert.equal(frame(st, { pos, yaw, worn, now: 10 + Dress.GAP_MS - 1 }).line, null);
  assert.equal(frame(st, { pos, yaw, worn, now: 10 + Dress.GAP_MS }).line, "don 2 2 1");
  assert.equal(st.took, 1);
  // (refused: that kind given up, the next one asked)
  assert.equal(frame(st, { pos, yaw, worn, now: 2000, refused: true }).line, "don 2 2 2");
  assert.ok(st.tried.has("1:2"));
});

test("attacked_at_the_stand_it_breaks_off_and_keeps_what_it_has_on", () => {
  const { m, spot } = Dress.mannequin(2), pos = [spot[0], 0, spot[1]], yaw = facing(spot, [m.pos[0], m.pos[2]]);
  // (a swing seen out of reach does not)
  const st = Dress.create();
  assert.equal(frame(st, { pos, yaw, you: [0, 0, 0], swinging: true }).dressing, true);
  // (within reach it does, for good)
  const near = [pos[0] - 1.5, 0, pos[2]];
  const out = frame(st, { pos, yaw, you: near, swinging: true, now: 50 });
  assert.equal(out.dressing, false);
  assert.equal(out.decision.mode, "fight");
  assert.ok(st.broke);
  assert.equal(frame(st, { pos, yaw, now: 100 }).dressing, false);
  // (struck, unseen: the same)
  const hit = Dress.create();
  frame(hit, { pos, yaw });
  assert.equal(frame(hit, { pos, yaw, struck: true, now: 20 }).dressing, false);
  assert.ok(hit.broke);
});

test("the_simulator_gives_the_clone_its_stand", () => {
  const off = simulate({ loadout: "sword", scenario: "still", seed: 1, seconds: 12 });
  assert.equal(off.dress, null);
  const on = simulate({ loadout: "sword", scenario: "still", seed: 1, seconds: 12, knobs: { stand: 1 } });
  assert.equal(on.dress.worn, "2222223333");
  assert.equal(on.dress.took, 10);
  assert.ok(!on.dress.broke);
  assert.ok(on.dress.ended > 2 && on.dress.ended < 8, on.dress.ended);
  assert.ok(on.modes.dress > 0);
});
