// The armour stand (6d, slice 1): the mannequins' places, the aim at a
// piece, the overhead rule, the line, and a mannequin's model (Stand).
import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

load(["movement.js", "rack.js", "stand.js"]);
const { Stand, Rack } = window;

// A look from yaw `yaw` (movement.js: forward is (−sin, −cos)) at `pitch`.
const look = (yaw, pitch) => [-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];
const FACE_MINUS_X = Math.PI / 2; // facing −x: the player at its own stand

test("each_body_has_four_mannequins_on_its_own_side_wall", () => {
  const ms = Stand.mannequins();
  assert.equal(ms.length, 8);
  const mine = ms.filter((m) => m.body === 1), its = ms.filter((m) => m.body === 2);
  assert.deepEqual(mine.map((m) => m.suit), [1, 2, 3, 4]);
  for (const m of mine) {
    assert.ok(Math.abs(m.pos[0] + 11.4) < 1e-9, "on the −x wall");
    assert.ok(Math.abs(m.pos[2] + 4) <= 1.5, "near the player's spawn");
    assert.deepEqual(m.facing, [1, 0]);
  }
  // (the clone's mirrored through the middle)
  its.forEach((m, i) => {
    assert.deepEqual(m.pos.map((v) => (v === 0 ? 0 : -v)), mine[i].pos.map((v) => v || 0));
    assert.deepEqual(m.facing, [-1, 0]);
  });
  // (clear of the racks, which reach REACH out from the ±z walls)
  for (const m of ms) assert.ok(Math.abs(m.pos[2]) < 12 - 2 * Rack.REACH);
  assert.equal(new Set(ms.map((m) => m.draw)).size, 8);
});

test("only_a_faced_mannequin_of_its_own_stand_in_reach_is_offered", () => {
  const m = Stand.mannequins().find((x) => x.body === 1 && x.suit === 3);
  const at = [m.pos[0] + 1, 0, m.pos[2]];
  assert.equal(Stand.nearest(at, FACE_MINUS_X, 1).m.suit, 3);
  assert.equal(Stand.nearest(at, -FACE_MINUS_X, 1), null, "turned away");
  assert.equal(Stand.nearest(at, FACE_MINUS_X, 2), null, "not the clone's");
  assert.equal(Stand.nearest([m.pos[0] + 2, 0, m.pos[2]], FACE_MINUS_X, 1), null, "out of reach");
  const c = Stand.mannequins().find((x) => x.body === 2 && x.suit === 1);
  assert.equal(Stand.nearest([c.pos[0] - 1, 0, c.pos[2]], -FACE_MINUS_X, 2).m.suit, 1);
});

// Light plate hanging whole on the player's stand, its middles (metres, in
// the mannequin's frame: x its left, y up).
const SUIT = 3;
const stand = Array.from({ length: 16 }, (_, piece) => ({ item: 100 + piece, suit: SUIT, piece }));
const middles = new Map([
  [0, [0, 1.7]], [1, [0, 1.5]], [2, [0, 1.3]], [3, [0, 1.0]], [4, [0.22, 1.35]], [5, [-0.22, 1.35]],
  [6, [0.25, 1.05]], [7, [-0.25, 1.05]], [8, [0.27, 0.8]], [9, [-0.27, 0.8]], [10, [0.1, 0.7]], [11, [-0.1, 0.7]],
  [12, [0.1, 0.3]], [13, [-0.1, 0.3]], [14, [0.1, 0.05]], [15, [-0.1, 0.05]],
]);
const m3 = Stand.mannequins().find((x) => x.body === 1 && x.suit === SUIT);
const feet = [m3.pos[0] + 1, 0, m3.pos[2]], eye = [feet[0], 1.6, feet[2]];
const aim = (pitch, side = 0, more = {}) => {
  // (a turn of `side` radians, as yaw turns: + toward +z, the mannequin's right here)
  const yaw = FACE_MINUS_X + side;
  return Stand.target({ eye, dir: look(yaw, pitch), over: false, pos: feet, yaw, body: 1, stand, worn: [], middles, ...more });
};

test("the_look_up_and_down_picks_the_piece_from_head_to_feet", () => {
  assert.equal(aim(0.1).piece, 0); // (a little up: the helmet)
  assert.equal(aim(-0.3).piece, 2); // (the chest)
  assert.equal(aim(-0.92).piece, 12); // (well down: a shin)
  assert.equal(aim(-1.35).piece, 14); // (the feet)
  const t = aim(0.1);
  assert.equal(t.on, true);
  assert.equal(t.item, 100);
  assert.equal(t.suit, SUIT);
  assert.equal(Stand.line(t), "don 1 3 0");
  assert.equal(Stand.hint(t), "hold E: put on the light plate helmet");
  assert.equal(Stand.key(t), "stand:1:3:0");
});

test("left_and_right_pick_a_pairs_side_and_a_pair_is_one_kind", () => {
  // (the mannequin's left is −z here: a turn toward −z, yaw down)
  const left = aim(-0.25, -0.2), right = aim(-0.25, 0.2);
  assert.equal(left.piece, 4);
  assert.equal(right.piece, 5);
  assert.equal(Stand.key(left), Stand.key(right), "one kind: one hold");
  assert.equal(Stand.hint(left), "hold E: put on the light plate upper arms");
});

test("a_bare_place_of_a_piece_worn_is_taken_off", () => {
  const without = stand.filter((s) => s.piece !== 0);
  const worn = [{ item: 100, piece: 0, suit: SUIT }, { item: 300, piece: 2, suit: 2 }];
  const t = aim(0.1, 0, { stand: without, worn });
  assert.equal(t.piece, 0);
  assert.equal(t.on, false);
  assert.equal(t.item, null);
  assert.equal(Stand.hint(t), "hold E: take off the light plate helmet");
  assert.equal(Stand.line(t), "don 1 3 0");
  // (a piece worn from another suit is not this mannequin's to take off;
  // its place here still hangs, and is put on)
  assert.equal(aim(-0.3, 0, { stand: without, worn }).on, true);
  // (nothing hangs and nothing of it is worn: nothing)
  assert.equal(aim(0, 0, { stand: [], worn: [] }), null);
});

test("overhead_takes_the_next_piece_down_from_the_top", () => {
  const over = (list) => Stand.target({ eye: null, dir: null, over: true, pos: feet, yaw: FACE_MINUS_X, body: 1, stand: list, worn: [], middles });
  assert.equal(over(stand).piece, 0);
  assert.equal(over(stand.filter((s) => s.piece > 0)).piece, 1);
  assert.equal(over(stand.filter((s) => s.piece > 3)).piece, 4, "a pair: its left side");
  assert.equal(over([]), null);
});

test("a_mannequin_is_a_post_with_a_head_and_shoulders_and_its_pieces_where_they_sit", () => {
  // (origins in cells: hips at 50 up, the neck at 75, the head at 80, the
  // arms at 72, ±10 across; parts 0 head, 1 neck, 3 hips, 4 and 5 arms)
  const origins = [[0, 80, 0], [0, 75, 0], [0, 60, 0], [0, 50, 0], [10, 72, 0], [-10, 72, 0]];
  const parts = { hips: 3, neck: 1, head: 0, upperLeft: 4, upperRight: 5 };
  const helmet = [{ part: 0, x: 0, y: 9, z: 0, rgb: [190, 196, 206] }, { part: 0, x: 1, y: 9, z: 0, rgb: [190, 196, 206] }];
  const cells = Stand.model(origins, parts, [{ piece: 0, cells: helmet }], null);
  const at = (x, y, z) => cells.find((c) => c.x === x && c.y === y && c.z === z);
  assert.ok(at(0, 0, 0) && at(-1, 75, -1), "the post, floor to neck");
  assert.ok(at(10, 72, 0) && at(-10, 71, -1), "the shoulders");
  assert.ok(at(0, 84, 3), "the head");
  assert.deepEqual(at(0, 89, 0).rgb, [190, 196, 206], "the helmet where it sits");
  assert.ok(cells.every((c) => c.part === 0));
  const lit = Stand.model(origins, parts, [{ piece: 0, cells: helmet }], 0);
  const glow = lit.find((c) => c.x === 0 && c.y === 89 && c.z === 0).rgb;
  assert.ok(glow[0] > 190 && glow[2] < 206, `${glow}`);
  // (its middle, metres: as the browser keeps it for a bare place)
  const mid = Stand.middle(helmet, origins, Stand.centreOf(origins, 3), 20);
  assert.ok(Math.abs(mid[0] - 0.01) < 1e-9 && Math.abs(mid[1] - 1.78) < 1e-9, `${mid}`);
});

test("the_matrix_turns_a_mannequin_to_face_into_the_arena", () => {
  const m = Stand.mannequins().find((x) => x.body === 1 && x.suit === 1);
  const M = Stand.matrix(m);
  // (its front, model +z, faces +x; its left, model +x, is −z)
  assert.deepEqual([M[8], M[9], M[10]], [1, 0, 0]);
  assert.deepEqual([M[0], M[1], M[2]], [0, 0, -1]);
  for (let i = 0; i < 3; i++) assert.ok(Math.abs(M[12 + i] - m.pos[i]) < 1e-5);
  // (Stand.local undoes it)
  const p = [m.pos[0] + 0.5, 1, m.pos[2] - 0.2];
  const l = Stand.local(m, p);
  assert.ok(Math.abs(l[0] - 0.2) < 1e-9 && Math.abs(l[2] - 0.5) < 1e-9 && l[1] === 1, `${l}`);
});

test("a_refused_take_at_the_stand_is_shown_as_a_refused_swap", () => {
  assert.equal(Rack.errorKind("don: body 1's stand has no light-plate helmet"), "swap");
  assert.equal(Rack.errorKind("don: slow down"), "hidden");
});
