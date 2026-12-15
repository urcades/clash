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

// The new-game screens: the title, the body (the slight man or woman),
// the kit, Start; Esc goes back a step; nothing but Start answers.
test("the_screens_go_title_body_kit_start_and_back", () => {
  const s = Chooser.create();
  const names = ["default", "slight", "emaciated"];
  Chooser.lineup(s, [...names.map((name, index) => ({ index, name, figures: { weight: 1 } })), ...names.map((name, i) => ({ index: 3 + i, name, form: 1, figures: { weight: 1 } }))]);
  assert.deepEqual(Chooser.offered(s).map((b) => b.index), [1, 4], "the slight man and the slight woman");
  assert.equal(s.step, "title");
  assert.equal(Chooser.key(s, "Enter"), null);
  assert.equal(s.step, "body");
  assert.equal(Chooser.key(s, "Enter"), null);
  assert.equal(s.step, "body", "not before the bodies' voxels");
  for (const b of s.bodies) Chooser.body(s, b.index, [{ part: 0, x: 0, y: 0, z: 0, tissue: 0 }]);
  assert.equal(Chooser.ready(s), true);
  Chooser.key(s, "ArrowRight");
  assert.equal(s.sel, 1);
  Chooser.key(s, "KeyD");
  assert.equal(s.sel, 0, "wraps round");
  Chooser.key(s, "Digit2");
  assert.equal(s.step, "look", "(body cosmetics) the look's step");
  Chooser.key(s, "Enter");
  assert.equal(s.step, "kit");
  assert.equal(Chooser.chosen(s).index, 4);
  Chooser.key(s, "ArrowLeft");
  assert.equal(s.kit, s.kits.length - 1);
  assert.equal(Chooser.key(s, "Digit9"), null);
  assert.equal(s.step, "kit");
  Chooser.key(s, "Digit3");
  assert.equal(s.step, "start");
  Chooser.key(s, "Escape");
  assert.equal(s.step, "kit");
  Chooser.key(s, "Enter");
  assert.deepEqual(Chooser.key(s, "Enter"), { start: true });
  assert.deepEqual(Chooser.startLines(s), ["choose slight female", "kit 2"]);
  assert.equal(Chooser.chooseLine(Chooser.offered(s)[0]), "choose slight");
  Chooser.key(s, "Escape"); Chooser.key(s, "Escape"); Chooser.key(s, "Escape"); Chooser.key(s, "Backspace");
  assert.equal(s.step, "title");
  Chooser.key(s, "Escape");
  assert.equal(s.step, "title");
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

// (the new-game screens, slice 3) a kit's look: frame 6, drawn over the body
test("a_kits_look_is_read_and_drawn_over_the_body", () => {
  const buf = new Uint8Array([6, 18, 0, 0, 0, 1, 0, 0, 0, 1, 0, 2, 0, 9, 0, 0, 0, 0, 0, 0, 10, 20, 30, 0]).buffer;
  assert.deepEqual(Net.decode(buf), { type: "kitLook", index: 1, kit: 2, cells: [{ part: 0, x: 1, y: 2, z: 9, rgb: [10, 20, 30] }] });
  const vox = [{ part: 0, x: 0, y: 0, z: 0, tissue: 0 }];
  const v = Chooser.project(vox, [[0, 0, 0]], null, [{ part: 0, x: 0, y: 0, z: 0, rgb: [200, 0, 0] }, { part: 0, x: 0, y: 5, z: 3, rgb: [0, 200, 0] }]);
  assert.equal(v.cells.length, 2, "the kit's cell in place of the body's");
  assert.ok(v.cells.every((c) => c.rgb[2] === 0));
  assert.deepEqual(v.hi, [0, 5]);
  assert.equal(v.cells[v.cells.length - 1].z, 3, "nearest last");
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

// Creatures, slice 1a: a woman's line ends ` female`.
test("a_womans_lineup_line_ends_female", () => {
  const m = Net.decode("lineup\n0 default 1000 1000 1000 1000 1000 76705\n6 default 1000 1000 1000 1000 1000 77413 female\n7 slight 850 600 500 1300 1120 60000 female\n6 x 1 1 1 1 1 1 male\n");
  assert.equal(m.bodies.length, 3);
  assert.equal(m.bodies[0].form, undefined);
  assert.equal(m.bodies[1].form, 1);
});

test("the_kits_frame_is_read", () => {
  assert.deepEqual(Net.decode("kits\n0 naked\n1 page\nbad line here\n"), { type: "kits", kits: ["naked", "page"], guns: [] });
  assert.deepEqual(Net.decode("kits\n0 naked\n1 trooper guns\n").guns, [1]); // (Shellshock)
  const s = Chooser.create();
  Chooser.kits(s, ["naked", "page"]);
  assert.equal(Chooser.kitName(s, 1), "Page");
});

test("the_kind_frame_is_read", () => {
  const k = Net.decode("kind\n2 0 1\n1003 0 1\nbad\n");
  assert.equal(k.type, "kind");
  assert.deepEqual([...k.kinds], [[2, { kind: 0, form: 1 }], [1003, { kind: 0, form: 1 }]]);
  assert.equal(Net.decode("kind\n").kinds.size, 0);
});
