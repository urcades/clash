// The TAB paper doll (bodies, slice 5): its words, marks, drags and the
// strap's lines (doll.js; the floor frame's `shed` block in net.js).
import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

const { Doll, Net } = load(["net.js", "doll.js"]);

test("the_build_in_words_no_numbers", () => {
  const w = Doll.build({ frame: 1000, muscle: 1000, fat: 1000, endurance: 1000, speed: 1000 });
  assert.deepEqual(w, ["middling of frame", "neither lean nor heavy", "fairly strong", "of fair wind", "of fair speed"]);
  const big = Doll.build({ frame: 1200, muscle: 4000, fat: 200, endurance: 1800, speed: 1200 });
  assert.deepEqual(big, ["big-boned", "lean", "mighty", "long-winded", "quick"]);
  for (const x of [...w, ...big]) assert.ok(!/\d/.test(x), x);
});

test("the_state_in_words", () => {
  const snap = { caps: 0xffff, posture: 0, breathless: false, bloodPm: 1000, faintPm: 400, woozyPm: 700, surge: false, crash: false, aflame: false, under: false };
  assert.deepEqual(Doll.state(snap), ["steady"]);
  assert.deepEqual(Doll.state({ ...snap, bloodPm: 600, aflame: true }), ["light-headed", "burning"]);
  assert.deepEqual(Doll.state({ ...snap, caps: 0 }), ["dead"]);
  assert.deepEqual(Doll.state({ ...snap, breathless: true, under: true }), ["you can't breathe", "under water"]);
});

test("a_parts_words_say_wounds_breaks_arrows_and_what_wont_work", () => {
  const view = {
    wounds: [{ part: 10, seq: 3, cell: [0, 0, 0], size: 10, drain: 5000, artery: true, rolls: 0 }],
    breaks: [{ part: 12, segment: 1, level: 2 }],
    arrows: [{ arrow: 77, part: 2, cell: [1, 2, 3] }],
    parts: 0xffff & ~(1 << 10),
    caps: 0xffff & ~(1 << 6),
  };
  assert.deepEqual(Doll.partWords(10, view), ["a deep wound, blood pumping", "won't close"]);
  assert.deepEqual(Doll.partWords(12, view), ["shin broken"]);
  assert.deepEqual(Doll.partWords(2, view), ["an arrow in it"]);
  assert.deepEqual(Doll.partWords(0, view), ["the left eye dark"]);
  for (const p of [0, 2, 10, 12]) for (const x of Doll.partWords(p, view)) assert.ok(!/\d/.test(x), x);
  assert.ok(Doll.hurt(view).get(10) > Doll.hurt(view).get(2));
});

test("the_marks_sit_on_the_body_and_say_whether_a_hand_reaches", () => {
  const origins = Array.from({ length: 16 }, (_, p) => [p, 10 * p, 0]);
  const view = {
    grasp: { left: false, right: true },
    belt: [{ slot: 0, item: 5 }],
    wounds: [
      { part: 10, seq: 3, cell: [1, 1, 1], size: 4, drain: 100, rolls: 0 }, // right forearm: only the left would reach
      { part: 2, seq: 4, cell: [0, 0, 0], size: 4, drain: 100, rolls: 0 },
      { part: 2, seq: 5, cell: [0, 0, 0], size: 4, drain: 0, rolls: 0 }, // closed: no mark
    ],
    arrows: [{ arrow: 77, part: 5, cell: [1, 2, 3], dir: [0, 0, 1000] }],
  };
  const m = Doll.marks(view, origins);
  assert.deepEqual(m.map((x) => [x.kind, x.seq ?? x.arrow, x.can]), [["wound", 3, false], ["wound", 4, true], ["arrow", 77, true]]);
  assert.deepEqual(m[0].at, [11, 101, 1]);
  assert.equal(Doll.marks({ ...view, belt: [] }, origins)[1].can, false, "no roll: nothing to wrap with");
});

test("drags_ask_for_the_worlds_lines", () => {
  const view = {
    grasp: { left: true, right: true },
    holds: [null, { item: 9, weapon: "broadsword" }],
    stowed: { item: 8, weapon: "dagger" },
    belt: [{ slot: 2, item: 5 }],
    armour: [{ item: 30, piece: 0, suit: 3 }],
    feet: [{ id: 31, piece: 1, suit: 3 }],
  };
  const lines = (r) => r.lines.map((l) => l.line);
  assert.deepEqual(lines(Doll.act({ kind: "hand", hand: 1 }, { kind: "sheath" }, view)), ["stow 1 1"]);
  assert.deepEqual(lines(Doll.act({ kind: "sheath" }, { kind: "hand", hand: 0 }, view)), ["draw 1 0"]);
  assert.deepEqual(lines(Doll.act({ kind: "hand", hand: 1 }, { kind: "away" }, view)), ["put 1 1 feet"]);
  assert.deepEqual(lines(Doll.act({ kind: "hand", hand: 1 }, { kind: "hand", hand: 0 }, view)), ["grip 1 2"]);
  assert.deepEqual(lines(Doll.act({ kind: "belt", slot: 2 }, { kind: "hand", hand: 0 }, view)), ["unbelt 1 2 0"]);
  const away = Doll.act({ kind: "sheath" }, { kind: "away" }, view, 500);
  assert.deepEqual(away.lines, [{ line: "draw 1 0", after: 0 }, { line: "put 1 0 feet", after: 560 }]);
  assert.deepEqual(Doll.act({ kind: "worn", piece: 0 }, { kind: "away" }, view).strap, { what: Doll.STRIP, target: 0 });
  assert.deepEqual(Doll.act({ kind: "feet", id: 31 }, { kind: "doll" }, view).strap, { what: Doll.WEAR, target: 31 });
  // (inventory, slice 1: a sword to the belt is sent; the server judges its size)
  assert.deepEqual(Doll.act({ kind: "hand", hand: 1 }, { kind: "belt" }, view).lines.map((l) => l.line), ["belt 1 1"]);
  const rolled = { ...view, holds: [{ item: 5, weapon: "roll" }, null] };
  assert.deepEqual(lines(Doll.act({ kind: "hand", hand: 0 }, { kind: "belt" }, rolled)), ["belt 1 0"]);
});

test("refusals_are_said_in_felt_words", () => {
  assert.equal(Doll.refusalWords("body 1: no hand will close"), "Your hands won't close.");
  assert.equal(Doll.refusalWords("body 1: hand 0 will not close"), "Your left hand won't close.");
  assert.equal(Doll.refusalWords("body 1: wears a helmet already"), "You wear one already.");
  assert.equal(Doll.refusalWords("something new"), "You can't do that now.");
});

test("the_strap_starts_finishes_and_stops_one_rule_for_both_bodies", () => {
  const st = Doll.strapCreate();
  const at = (o) => Doll.strapFrame(st, { held: true, can: true, abandon: false, ms: 2000, body: 2, what: Doll.STRIP, target: 4, ...o });
  assert.equal(at({ now: 0 }), "strip 2 4");
  assert.equal(at({ now: 1000 }), null);
  assert.equal(at({ now: 2000 }), "strip-done 2 4");
  assert.equal(at({ now: 2100 }), null, "a pause before the next");
  assert.equal(at({ now: 2400 }), "strip 2 4");
  assert.equal(at({ now: 2500, target: 6 }), "strip-stop 2", "another piece: stopped");
  assert.equal(at({ now: 3000, what: Doll.WEAR, target: 31, body: 1 }), "wear 1 31");
  assert.equal(at({ now: 3100, what: Doll.WEAR, target: 31, body: 1, abandon: true }), "wear-stop 1");
  assert.equal(Doll.strapMs({ "armour.strap_ms": 2000000, "bandage.one_hand_pm": 1600000 }, 2), 2000);
  assert.equal(Doll.strapMs({ "armour.strap_ms": 2000000, "bandage.one_hand_pm": 1600000 }, 1), 3200);
});

test("the_heaviest_kind_is_shed_first", () => {
  const worn = [{ item: 1, piece: 0, suit: 3 }, { item: 2, piece: 2, suit: 3 }, { item: 3, piece: 14, suit: 3 }, { item: 4, piece: 15, suit: 3 }];
  const cells = { 1: 60, 2: 300, 3: 40, 4: 40 };
  assert.equal(Doll.heaviest(worn, (id) => Array(cells[id])), 2);
  assert.equal(Doll.heaviest([], () => []), null);
});

test("the_floor_frame_names_the_loose_armour_pieces", () => {
  const msg = Net.decode("floor\narmour\nstand\nshed\n31 1\n32 14\narrows\n");
  assert.equal(msg.shed.get(31), 1);
  assert.equal(msg.shed.get(32), 14);
});

// Fix-ups, call 5: the chest's breaks are ribs, counted in words; the
// head's the skull.
test("ribs_and_the_skull_in_words", () => {
  const view = { breaks: [{ part: 2, segment: 1, level: 2 }, { part: 2, segment: 17, level: 2 }, { part: 0, segment: 0, level: 1 }] };
  assert.deepEqual(Doll.partWords(2, view), ["two ribs broken"]);
  assert.deepEqual(Doll.partWords(0, view), ["skull cracked"]);
  assert.deepEqual(Doll.partWords(0, { breaks: [{ part: 0, segment: 0, level: 2 }] }), ["skull crushed"]);
  assert.deepEqual(Doll.partWords(2, { breaks: [{ part: 2, segment: 4, level: 2 }] }), ["a rib broken"]);
});
