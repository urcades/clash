// The bow (ranged, part 1, slice 1): the draw by muscle as the server has
// it, the flight under gravity and a little drag, the room's floor, walls
// and wood, the arrow's matrix, and Net's arrows block.
import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

load(["bow.js", "net.js"]);
const { Bow, Net } = window;

const K = Bow.knobs({});
const near = (a, b, eps) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);

test("the_draw_is_by_muscle_as_the_servers", () => {
  // (game/src/shot.rs the_draw_is_by_muscle)
  assert.equal(Bow.fullMs(K, 1000, 1000), 900);
  assert.equal(Bow.fullMs(K, 1000, 4000), 500);
  assert.equal(Bow.fullMs(K, 1000, 800), 1125);
  assert.equal(Bow.capPm(K, 1000, 700), 1000);
  assert.equal(Bow.capPm(K, 1000, 560), 800);
  assert.equal(Bow.sharePm(K, 1000, 1000, 450), 500);
  assert.equal(Bow.sharePm(K, 1000, 560, 100000), 800);
  // holding costs wind, more for a weaker body
  assert.ok(Bow.holdCost(K, 1000, 500, 1000, 1) > Bow.holdCost(K, 1000, 1000, 1000, 1));
  near(Bow.holdCost(K, 1000, 1000, 1000, 1), 40, 1e-9);
});

test("a_full_draw_keeps_about_97_per_cent_over_the_room", () => {
  // level, from 1.5 m up at 50 m/s, 24 m on
  const c = Bow.dragPerM(K, Bow.REF_KG);
  let s = { p: [0, 1.5, -12], v: [0, 0, 50] };
  let t = 0;
  while (s.p[2] < 12) { s = Bow.step(s, 1 / 600, c); t += 1 / 600; }
  const kept = Math.hypot(...s.v) / 50;
  assert.ok(kept > 0.96 && kept < 0.99, `${kept}`);
  // and it fell under gravity on the way: ½ g t², a little more for the drag
  near(1.5 - s.p[1], 0.5 * 9.81 * t * t, 0.05);
  // a heavier arrow keeps more by the same rule
  assert.ok(Bow.dragPerM(K, 0.1) < c);
});

test("a_lob_gathers_speed_as_it_falls", () => {
  const c = Bow.dragPerM(K, Bow.REF_KG);
  let s = { p: [0, 1.5, 0], v: [0, 20, 10] };
  let top = Infinity;
  for (let i = 0; i < 2000 && s.p[1] > 0; i++) { s = Bow.step(s, 1 / 200, c); top = Math.min(top, Math.hypot(...s.v)); }
  assert.ok(Math.hypot(...s.v) > top + 5, "faster at the end than at the top");
});

test("the_flight_is_stepped_finer_than_a_body", () => {
  const steps = Bow.fly({ p: [0, 1.5, 0], v: [0, 0, 50] }, 1 / 30, Bow.dragPerM(K, Bow.REF_KG));
  assert.ok(steps.length >= 34, `${steps.length}`);
  for (const s of steps) assert.ok(Math.hypot(...s.to.p.map((x, i) => x - s.from.p[i])) <= Bow.STEP_M + 1e-9);
});

test("the_room_earth_stone_and_wood", () => {
  // into the floor steeply at full speed: it sticks, sunk along its flight
  const down = Bow.meets([0, 0.2, 0], [0, -0.2, 0.3]);
  assert.equal(down.kind, "floor");
  const stuck = Bow.landing(down, [0, -30, 40], K);
  assert.ok(stuck.stuck && stuck.at[1] < 0, JSON.stringify(stuck));
  // glancing along the floor: it falls, lying
  const skim = Bow.meets([0, 0.01, 0], [0, -0.001, 1]);
  const lies = Bow.landing(skim, [0, -1, 50], K);
  assert.ok(!lies.stuck && lies.at[1] > 0);
  // the stone wall drops it at its foot
  const wall = Bow.meets([11.9, 1.5, 0], [12.1, 1.5, 0]);
  assert.equal(wall.kind, "wall");
  const dropped = Bow.landing(wall, [50, 0, 0], K);
  assert.ok(!dropped.stuck && dropped.at[0] < 12000);
  // the player's rack on the −z wall is wood, and holds a point
  const rack = Bow.meets([0, 1.5, -11.9], [0, 1.5, -12.1]);
  assert.equal(rack.kind, "wood");
  assert.ok(Bow.landing(rack, [0, 0, -50], K).stuck);
  // the −z wall away from the rack is stone
  assert.equal(Bow.meets([-8, 1.5, -11.9], [-8, 1.5, -12.1]).kind, "wall");
});

test("the_arrows_matrix_puts_its_tip_where_it_is", () => {
  for (const d of [[0, 0, 1], [1, 0, 0], [0, -1, 0], [0.6, -0.48, 0.64]]) {
    const m = Bow.matrix([1, 2, 3], d);
    // the model's tip, LENGTH_M up its +y, lands on the tip
    const tip = [0, 1, 2].map((k) => m[12 + k] + m[4 + k] * Bow.LENGTH_M);
    for (let k = 0; k < 3; k++) near(tip[k], [1, 2, 3][k], 1e-5);
    // and the land transform turns +y the same way
    const t = Bow.transform([1, 2, 3], d), m2 = Bow.matrixAt(t);
    for (let k = 0; k < 16; k++) near(m2[k], m[k], 2e-3);
  }
});

test("net_decodes_the_arrows_block", () => {
  const f = Net.decode("floor\narmour\nstand\narrows\n0 2097154 2097152 0\n1 2097155 1\n2 2097156 10 -40 3000 0 0 0 10000\n3 2097157 2 12 0 4 -1 0 0 1000\n4 2097158 8 -5 1 -98 0 0 -1000\n");
  assert.deepEqual([...f.arrows.entries()], [
    [2097154, { kind: "quiver", bow: 2097152, slot: 0 }],
    [2097155, { kind: "flying", by: 1 }],
    [2097156, { kind: "stuck", at: [10, -40, 3000, 0, 0, 0, 10000] }],
    [2097157, { kind: "lodged", body: 2, part: 12, cell: [0, 4, -1], dir: [0, 0, 1000] }],
    [2097158, { kind: "shield", item: 8, at: [-5, 1, -98], dir: [0, 0, -1000] }],
  ]);
  assert.equal(f.stand.size, 0);
  // the bows' quivers
  assert.deepEqual(Bow.quiver(f.arrows, 2097152), [{ arrow: 2097154, slot: 0 }]);
  const holds = new Map([["1:0", { item: 2097152, weapon: "bow" }], ["1:1", { item: 2097152, weapon: "bow" }]]);
  const arms = { bows: { bow: { draw_pm: 1000, speed_mm_s: 50000 } }, weapons: {} };
  assert.equal(Bow.held(holds, arms, 1).item, 2097152);
  assert.equal(Bow.held(new Map([["1:1", { item: 2097152, weapon: "bow" }]]), arms, 1), null);
  assert.equal(Bow.carried(new Map(), new Map([[1, { item: 2097152, weapon: "bow" }]]), arms, 1), 2097152);
  // E by a stuck arrow
  assert.equal(Bow.nearest(f.arrows, [0, 0, 3.5], 1.2).arrow, 2097156);
  assert.equal(Bow.nearest(f.arrows, [0, 0, 6], 1.2), null);
});

test("the_hit_mark_drops_with_the_draw", () => {
  const c = Bow.dragPerM(K, Bow.REF_KG);
  const full = Bow.markAt([0, 1.5, -10], Bow.leaving([0, 0, 1], 50, 1, null), c, null);
  const half = Bow.markAt([0, 1.5, -10], Bow.leaving([0, 0, 1], 50, 0.5, null), c, null);
  // level from 1.5 m: the full draw reaches the far wall, the half draw
  // drops to the floor well short of it
  near(full[2], 12, 1e-6);
  near(half[1], 0, 1e-6);
  assert.ok(half[2] < full[2] - 5, `${half}`);
  // a body in the way is met first
  const wall = (a, b) => (a.p[2] < 0 && b.p[2] >= 0 ? (0 - a.p[2]) / (b.p[2] - a.p[2]) : -1);
  near(Bow.markAt([0, 1.5, -10], [0, 0, 50], c, wall)[2], 0, 1e-6);
});

test("the_change_over_by_the_sheathe_key", () => {
  // (the server's rule, game/src/rack.rs stow and draw)
  const arms = { bows: { bow: { draw_pm: 1000, speed_mm_s: 50000 } }, weapons: {} };
  const bow = { item: 2097152, weapon: "bow" }, sword = { item: 1, weapon: "broadsword" };
  const two = new Map([["1:0", bow], ["1:1", bow]]), none = new Map();
  const backs = Net.decode("holds\n1 1 1 broadsword\n1 back 2097152 bow\n").backs;
  assert.deepEqual([...backs], [[1, bow]]);
  // (no back line: no backs key, the frame as before)
  assert.equal(Net.decode("holds\n1 1 1 broadsword\n").backs, undefined);
  // the bow in hand: it goes to the back (and what is stowed comes out)
  assert.equal(Bow.changeOver(two, new Map([[1, sword]]), new Map(), arms, 1, "right"), "stow 1");
  assert.equal(Bow.changeOver(two, new Map(), new Map(), arms, 1, "left"), "stow 1");
  // the sword in hand, the bow on the back: the reverse
  assert.equal(Bow.changeOver(new Map([["1:1", sword]]), new Map(), backs, arms, 1, "right"), "stow 1");
  assert.equal(Bow.changeOver(new Map([["1:1", sword]]), new Map(), backs, arms, 1, "left"), "stow 1");
  // empty hands, only the bow on the back: drawn
  assert.equal(Bow.changeOver(none, new Map(), backs, arms, 1, "right"), "draw 1");
  // empty hands and something stowed: as ever (null: Q's own rule)
  assert.equal(Bow.changeOver(none, new Map([[1, sword]]), backs, arms, 1, "right"), null);
  // no bow anywhere: as ever
  assert.equal(Bow.changeOver(new Map([["1:1", sword]]), new Map(), new Map(), arms, 1, "right"), null);
  // the quiver is the back bow's
  assert.equal(Bow.carried(none, new Map(), arms, 1, backs), 2097152);
});

test("an_arrow_in_a_shield_goes_with_the_shields_matrix", () => {
  // (slice 2) a shield drawn turned a quarter about y and 1 m up: its
  // model's x is the world's −z, its z the world's x; its middle plane
  // 0.01 m up its z
  const m = new Float32Array([0, 0, -1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 1, 0, 1]);
  const a = Bow.inShield(m, [100, 200, -98], [0, 0, -1000], 0.01);
  near(a.p[0], -0.088, 1e-6);
  near(a.p[1], 1.2, 1e-6);
  near(a.p[2], -0.1, 1e-6);
  assert.deepEqual(a.d.map((c) => Math.round(c)), [-1, 0, 0]);
});

// (throwing, slice 3) A body's arrows carried with no bow: `5 <arrow>
// <body> <slot>`, by slot.
test("net_decodes_the_arrows_a_body_carries_with_no_bow", () => {
  const f = Net.decode("floor\narmour\nstand\narrows\n5 2097160 2 1\n5 2097161 2 0\n5 2097162 1 0\n0 2097154 2097152 0\n");
  assert.deepEqual(f.arrows.get(2097160), { kind: "carried", body: 2, slot: 1 });
  assert.deepEqual(Bow.carriedBy(f.arrows, 2), [{ arrow: 2097161, slot: 0 }, { arrow: 2097160, slot: 1 }]);
  assert.deepEqual(Bow.carriedBy(f.arrows, 1), [{ arrow: 2097162, slot: 0 }]);
  assert.deepEqual(Bow.quiver(f.arrows, 2097152), [{ arrow: 2097154, slot: 0 }]);
});
