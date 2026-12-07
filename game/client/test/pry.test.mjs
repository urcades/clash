// Creatures, slice 4 (design 8.4): prying an automaton's plate off with E.
import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

load(["pry.js"]);
const { Pry } = window;
const ALL = Array.from({ length: 16 }, (_, i) => i);

test("the_piece_under_the_look_is_the_worn_plate_at_that_height", () => {
  assert.equal(Pry.pieceAt(1.7, 0, ALL), 0, "the helmet");
  assert.equal(Pry.pieceAt(1.3, 0, ALL), 2, "the cuirass");
  assert.equal(Pry.pieceAt(1.0, 0, ALL), 3, "the fauld");
  assert.equal(Pry.pieceAt(0.6, 1, ALL), 10, "its left thigh");
  assert.equal(Pry.pieceAt(0.3, -1, ALL), 13, "its right shin");
  assert.equal(Pry.pieceAt(1.3, 1, ALL), 4, "out to its left at the chest: its upper arm");
  assert.equal(Pry.pieceAt(0.8, -1, ALL), 9, "its right hand hangs at the hip");
  // (gone: the nearest worn one)
  assert.equal(Pry.pieceAt(1.3, 0, [0, 3]), 3);
  assert.equal(Pry.pieceAt(1.3, 0, []), null);
});

test("a_look_at_an_automaton_within_reach_finds_a_plate_and_a_far_one_none", () => {
  const eye = [0, 1.6, 0], feet = [0, 0, -1.0];
  const dir = (y) => { const v = [0, y, -1]; const n = Math.hypot(...v); return v.map((x) => x / n); };
  assert.equal(Pry.target({ eye, dir: dir(-0.3), feet, yaw: 0, worn: ALL }).piece, 2);
  assert.equal(Pry.target({ eye, dir: dir(0.1), feet, yaw: 0, worn: ALL }).piece, 0);
  assert.equal(Pry.target({ eye, dir: dir(-0.3), feet: [0, 0, -3], yaw: 0, worn: ALL }), null, "out of reach");
  assert.equal(Pry.target({ eye, dir: [1, 0, 0], feet, yaw: 0, worn: ALL }), null, "looking away");
  assert.equal(Pry.target({ eye, dir: dir(-0.3), feet, yaw: 0, worn: [] }), null);
});

test("a_pry_is_held_for_its_time_and_stopped_when_let_go", () => {
  assert.equal(Pry.ms({ "auto.pry_ms": 3000000 }, 2, false), 3000);
  assert.equal(Pry.ms({ "auto.pry_ms": 3000000 }, 2, true), 1500);
  assert.equal(Pry.ms({ "auto.pry_ms": 3000000, "bandage.one_hand_pm": 1500000 }, 1, false), 4500);
  const st = Pry.create(), base = { can: true, abandon: false, ms: 3000, body: 1, target: 2, piece: 2 };
  assert.equal(Pry.frame(st, { ...base, held: true, now: 0 }), "pry 1 2 2");
  assert.equal(Pry.frame(st, { ...base, held: true, now: 1000 }), null);
  assert.ok(Math.abs(Pry.progress(st, 1500, 3000) - 0.5) < 1e-9);
  assert.equal(Pry.frame(st, { ...base, held: true, now: 3000 }), "pry-done 1 2 2");
  assert.equal(Pry.frame(st, { ...base, held: true, now: 3100 }), null, "not again at once");
  assert.equal(Pry.frame(st, { ...base, held: true, now: 4000 }), "pry 1 2 2");
  assert.equal(Pry.frame(st, { ...base, held: false, now: 4100 }), "pry-stop 1");
  assert.equal(Pry.frame(st, { ...base, held: true, abandon: true, now: 5000 }), null);
});
