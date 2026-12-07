// Stats and builds, slice 2: choosing a body (Chooser), the server's
// answers for it (Net), and the ` menu's bodies (Panel's pure parts).
import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

load(["net.js", "voxels.js", "panel.js", "chooser.js"]);
const { Net, Voxels, Panel, Chooser } = window;

test("the_servers_answers_are_read", () => {
  assert.deepEqual(Net.decode("life 0"), { type: "life", on: false });
  assert.deepEqual(Net.decode("life 1"), { type: "life", on: true });
  const m = Net.decode("lineup\n0 default 1000 1000 1000 1000 1000 76705\n4 herculean 1200 7200 500 800 950 134764\nbad\n");
  assert.equal(m.type, "lineup");
  assert.equal(m.bodies.length, 2);
  assert.deepEqual(m.bodies[1], { index: 4, name: "herculean", figures: { frame: 1200, muscle: 7200, fat: 500, endurance: 800, speed: 950, weight: 134764 } });
  // kind 4: a named body's voxels, its place in the lineup for a body id
  const buf = new Uint8Array([4, 3, 0, 0, 0, 1, 0, 0, 0, 2, 0xff, 5, 1, 0, 0, 0]).buffer;
  const b = Net.decode(buf);
  assert.equal(b.type, "lineupBody");
  assert.equal(b.index, 3);
  assert.deepEqual(b.voxels[0], { part: 2, x: -1, y: 5, z: 1, tissue: 0, state: 0, mark: 0 });
});

test("keys_move_along_the_row_and_choose", () => {
  const s = Chooser.create();
  Chooser.lineup(s, ["default", "slight", "emaciated", "muscled", "herculean", "pudgy"].map((name, index) => ({ index, name, figures: { weight: 1 } })));
  assert.equal(Chooser.ready(s), false);
  assert.equal(Chooser.key(s, "ArrowRight"), null);
  assert.equal(s.sel, 1);
  Chooser.key(s, "KeyA"); Chooser.key(s, "KeyA");
  assert.equal(s.sel, 5, "wraps round");
  assert.deepEqual(Chooser.key(s, "Enter"), { pick: 5 });
  assert.deepEqual(Chooser.key(s, "Digit5"), { pick: 4 });
  assert.equal(s.sel, 4);
  assert.equal(Chooser.key(s, "Digit9"), null);
  assert.equal(Chooser.key(s, "KeyW"), null);
  for (const b of s.bodies) Chooser.body(s, b.index, [{ part: 0, x: 0, y: 0, z: 0, tissue: 0 }]);
  assert.equal(Chooser.ready(s), true);
  assert.deepEqual(Chooser.text({ name: "pudgy", figures: { frame: 1200, muscle: 1000, fat: 2000, endurance: 750, speed: 880, weight: 108345 } }), [
    "pudgy", "frame 1200  muscle 1000  fat 2000", "endurance 750  speed 880", "108.3 kg",
  ]);
});

test("a_body_is_seen_from_the_front_nearest_last", () => {
  // a 3 × 3 × 3 block of skin in one part at origin [0, 10, 0]
  const vox = [];
  for (let x = -1; x <= 1; x++) for (let y = 0; y < 3; y++) for (let z = -1; z <= 1; z++) vox.push({ part: 0, x, y, z, tissue: 0 });
  const v = Chooser.project(vox, [[0, 10, 0]], null);
  assert.deepEqual(v.lo, [-1, 10]);
  assert.deepEqual(v.hi, [1, 12]);
  assert.ok(v.cells.length > 0 && v.cells.length < 27, `${v.cells.length}`);
  for (let i = 1; i < v.cells.length; i++) assert.ok(v.cells[i].z >= v.cells[i - 1].z);
  // the front face is lit more than the back
  const front = v.cells.find((c) => c.z === 1 && c.x === 0 && c.y === 11), back = v.cells.find((c) => c.z === -1 && c.x === 0 && c.y === 11);
  assert.ok(front.rgb[0] > back.rgb[0], `${front.rgb} ${back.rgb}`);
});

test("the_menu_sends_a_bodys_figures_within_their_ranges", () => {
  const now = { frame: 1200, muscle: 7200, fat: 500, endurance: 800, speed: 950, weight: 134764 };
  assert.equal(Panel.figuresLine(2, now, "fat", "900"), "figures 2 1200 7200 900 800 950");
  assert.equal(Panel.figuresLine(1, null, "muscle", "99999"), "figures 1 1000 11000 1000 1000 1000");
  assert.equal(Panel.figuresLine(1, null, "frame", "1.2"), null);
  assert.equal(Panel.namedLine(1, "herculean"), "figures 1 1200 11000 500 800 950");
  assert.equal(Panel.namedLine(2, "nobody"), null);
  assert.equal(Panel.NAMED.length, 6);
});

// Items as matter, slice 3a-1: after a body, the suit: the keys move along
// the five suits and choose one; the last one picked stays selected.
test("after_a_body_the_keys_choose_a_suit", () => {
  const s = Chooser.create();
  assert.deepEqual(Chooser.SUITS, ["none", "padded cloth", "mail", "light plate", "heavy plate"]);
  s.step = "suit";
  assert.equal(Chooser.key(s, "ArrowRight"), null);
  assert.equal(Chooser.key(s, "KeyD"), null);
  assert.equal(s.suit, 2);
  assert.deepEqual(Chooser.key(s, "Enter"), { suit: 2 });
  assert.deepEqual(Chooser.key(s, "Digit4"), { suit: 3 });
  assert.equal(Chooser.key(s, "ArrowLeft"), null);
  assert.equal(s.suit, 2);
  assert.equal(Chooser.key(s, "ArrowLeft") || Chooser.key(s, "ArrowLeft") || Chooser.key(s, "ArrowLeft"), null);
  assert.equal(s.suit, 4, "round from none to heavy plate");
  assert.equal(Chooser.key(s, "Digit6"), null, "there are five");
  assert.equal(Chooser.key(s, "Escape"), null);
  assert.equal(s.step, "body");
});

// Creatures, slice 1a: two rows, the men and the women; ↑/↓ or W/S move
// between them, the place along the row kept; a pick is the body's lineup
// index, and a woman's line ends ` female`.
test("two_rows_the_men_and_the_women", () => {
  const m = Net.decode("lineup\n0 default 1000 1000 1000 1000 1000 76705\n6 default 1000 1000 1000 1000 1000 77413 female\n7 slight 850 600 500 1300 1120 60000 female\n6 x 1 1 1 1 1 1 male\n");
  assert.equal(m.bodies.length, 3);
  assert.equal(m.bodies[0].form, undefined);
  assert.equal(m.bodies[1].form, 1);
  const s = Chooser.create();
  const names = ["default", "slight", "emaciated", "muscled", "herculean", "pudgy"];
  Chooser.lineup(s, [...names.map((name, index) => ({ index, name, figures: { weight: 1 } })), ...names.map((name, i) => ({ index: 6 + i, name, form: 1, figures: { weight: 1 } }))]);
  assert.equal(s.row, 0);
  assert.deepEqual(Chooser.shown(s).map((b) => b.index), [0, 1, 2, 3, 4, 5]);
  Chooser.key(s, "ArrowRight");
  assert.equal(Chooser.key(s, "ArrowDown"), null);
  assert.equal(s.row, 1);
  assert.deepEqual(Chooser.shown(s).map((b) => b.index), [6, 7, 8, 9, 10, 11]);
  assert.deepEqual(Chooser.key(s, "Enter"), { pick: 7 }, "the same place along the row");
  assert.deepEqual(Chooser.key(s, "Digit6"), { pick: 11 });
  assert.equal(Chooser.chooseLine(Chooser.byIndex(s, 11)), "choose pudgy female");
  assert.equal(Chooser.chooseLine(Chooser.byIndex(s, 4)), "choose herculean");
  Chooser.key(s, "KeyW");
  assert.equal(s.row, 0);
  Chooser.key(s, "KeyS"); Chooser.key(s, "ArrowUp");
  assert.equal(s.row, 0);
  assert.deepEqual(Chooser.key(s, "Digit1"), { pick: 0 });
});

test("the_kind_frame_is_read", () => {
  const k = Net.decode("kind\n2 0 1\n1003 0 1\nbad\n");
  assert.equal(k.type, "kind");
  assert.deepEqual([...k.kinds], [[2, { kind: 0, form: 1 }], [1003, { kind: 0, form: 1 }]]);
  assert.equal(Net.decode("kind\n").kinds.size, 0);
});
