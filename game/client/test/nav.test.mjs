import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { load } from "./load.mjs";

load(["movement.js", "nav.js"]);
const { Place, Nav } = window;
const PLAN = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "../../models/place.txt"), "utf8");
const arena = Place.build(Place.parse(PLAN));
const nav = Nav.build(arena);
const kinds = (w) => w.reduce((o, p) => ((o[p.kind] = (o[p.kind] || 0) + 1), o), {});
const end = (w) => w[w.length - 1];
const topY = (w) => Math.max(...w.map((p) => p.y));
const drops = (w) => w.map((p, i) => (p.kind === "drop" ? w[i - 1].y - p.y : 0)).filter((d) => d > 0);

test("the_map_grows_a_few_ms_at_a_time_to_the_same_map", () => {
  const n = Nav.create(arena);
  let frames = 0;
  while (!Nav.grow(n, 2)) frames++;
  assert.ok(frames > 3, `grown over ${frames} frames`);
  assert.equal(Nav.digest(n), Nav.digest(nav));
  assert.equal(Nav.find(Nav.create(arena), [0, 0, 0], [1, 0, 0]), null, "no way before it is built");
});

test("up_the_stone_stair_to_the_upper_floor_walking_and_the_wooden_one_to_the_gallery", () => {
  const up = Nav.find(nav, [0, 0, -2], [7, 3, 0]);
  assert.equal(end(up).y, 3);
  assert.deepEqual(Object.keys(kinds(up)), ["walk"]);
  const gal = Nav.find(nav, [0, 0, 0], [-8.5, 3, 3]);
  assert.equal(end(gal).y, 3);
  assert.ok(!kinds(gal).drop && (kinds(gal).jump || 0) <= 1, JSON.stringify(kinds(gal))); // (onto the wooden stair's side, a jump)
  // and over the bridge from the gallery to the upper floor, at 3 m
  const over = Nav.find(nav, [-8.5, 3, 3], [7, 3, 2]);
  assert.ok(over.every((p) => p.y >= 2.9), "it stays up: the bridge");
});

test("onto_the_one_metre_platform_by_a_jump_or_the_ramp", () => {
  const w = Nav.find(nav, [0, 0, 3], [0, 1, 6.3]);
  assert.equal(end(w).y, 1);
  assert.equal(kinds(w).jump, 1, "straight at it: one jump");
});

test("down_from_the_upper_floor_it_drops_no_more_than_it_is_let", () => {
  const safe = Nav.find(nav, [7, 3, 0], [11.5, -1, -2], 2.2);
  assert.ok(end(safe).y < -0.9, "it gets to the hollow");
  assert.ok(drops(safe).every((d) => d <= 2.2), `${drops(safe)}`);
  const any = Nav.find(nav, [7, 3, 0], [11.5, -1, -2], Infinity);
  assert.ok(Math.max(...drops(any)) > 2.2, "let drop anything: off the upper floor");
  assert.ok(any.length < safe.length, "and it is the shorter way");
  const floor = Nav.find(nav, [7, 3, -2], [2, 0, -2], 0.4);
  assert.ok(drops(floor).every((d) => d <= 0.4) && end(floor).y === 0, "with no drop at all: the stair");
  assert.ok(topY(floor) === 3);
});

test("a_body_walks_straight_on_one_level_and_not_through_walls_or_off_ledges", () => {
  assert.ok(Nav.clear(arena, [0, 0, 0], [3, 0, -3]));
  assert.ok(!Nav.clear(arena, [0, 0, 8], [0, 0, 12]), "the north wall");
  assert.ok(!Nav.clear(arena, [0, 0, 3], [0, 1, 6.3]), "the platform's edge is a jump");
  assert.ok(!Nav.clear(arena, [8, 3, 0], [11.5, -1, 0]), "the upper floor's face is a drop");
  const flat = Place.flat();
  assert.ok(Nav.clear(flat, [0, 0, 3.5], [0, 0, -3]) && Nav.clear(flat, [11, 0, 11], [-11, 0, -11]), "the old room: always straight");
});

test("the_route_is_the_goal_itself_when_straight_else_its_way_with_a_jump_at_the_edge", () => {
  const r = Nav.router();
  assert.deepEqual(Nav.route(r, nav, [0, 0, 0], [2, 0, 1], {}, 0), { goal: [2, 1], jump: false });
  // to the platform from in front of it: the waypoint, then the jump at its edge
  const r2 = Nav.router();
  const far = Nav.route(r2, nav, [0, 0, 3], [0, 1, 6.3], {}, 0);
  assert.ok(far.routed && !far.jump);
  const near = Nav.route(r2, nav, [0.25, 0, 4.7], [0, 1, 6.3], {}, 100);
  assert.ok(near.jump, JSON.stringify(near));
  // in the old room nothing is asked of a map: straight
  assert.deepEqual(Nav.route(Nav.router(), null, [0, 0, 3.5], [0, 0, 0], {}, 0), { goal: [0, 0], jump: false });
});

test("the_step_jumps_onto_the_platform_and_falls_off_the_upper_floor_by_moves_rules", () => {
  const o = { gravity: 27.5, jumpSpeed: Math.sqrt(2 * 27.5 * 1.2) };
  const s = { pos: [0, 0, 4.7], vy: 0, air: false };
  let jumped = false;
  for (let f = 0; f < 90; f++) {
    const from = s.pos.slice();
    s.pos[2] = Math.min(5.8, s.pos[2] + 0.05);
    Nav.stepBody(s, arena, from, 1 / 60, !jumped && !s.air, o);
    jumped = true;
  }
  assert.ok(Math.abs(s.pos[1] - 1) < 1e-6 && s.pos[2] > 5.5 && !s.air, JSON.stringify(s));
  const t = { pos: [9, 3, -2], vy: 0, air: false };
  let air = 0;
  for (let f = 0; f < 120; f++) {
    const from = t.pos.slice();
    t.pos[0] = Math.min(11.5, t.pos[0] + 0.05);
    Nav.stepBody(t, arena, from, 1 / 60, false, o);
    if (t.air) air++;
  }
  assert.ok(t.pos[1] < -0.9 && !t.air && air > 5, JSON.stringify(t));
});

test("its_drops_by_its_legs_and_its_wounds", () => {
  assert.ok(Math.abs(Nav.safeDrop(2400, 2) - 2.2) < 1e-9);
  assert.ok(Math.abs(Nav.safeDrop(2400, 1) - 1.0) < 1e-9);
  assert.equal(Nav.safeDrop(2400, 0), 0);
  const k = Nav.knobs({});
  assert.ok(Math.abs(Nav.maxDrop({ giveMm: 2400, legs: 2, mine: 1000, yours: 1000, below: true }, k) - 2.2) < 1e-9);
  // (2026-12-21) any drop short of a deadly one (fall.lethal_mm, 15 m unless given)
  assert.ok(Math.abs(Nav.maxDrop({ giveMm: 2400, legs: 2, fleeing: true }, k) - 14.8) < 1e-9);
  assert.ok(Math.abs(Nav.maxDrop({ giveMm: 2400, legs: 2, fleeing: true, lethalM: 10 }, k) - 9.8) < 1e-9);
  assert.ok(Math.abs(Nav.maxDrop({ giveMm: 2400, legs: 2, below: true, mine: 600, yours: 900 }, k) - 14.8) < 1e-9, "losing with you below");
  assert.ok(Nav.maxDrop({ giveMm: 2400, legs: 2, below: false, mine: 600, yours: 900 }, k) < 3, "losing, you not below");
});

test("with_a_bow_the_high_ground_and_against_yours_cover", () => {
  const hg = Nav.highGround(nav, [0, 0, 8], [0, 0, -4]);
  assert.ok(hg && hg.y >= 1.5, JSON.stringify(hg));
  assert.ok(!Place.segment(arena, [hg.x, hg.y + 1.5, hg.z], [0, 1.4, -4]), "it sees you from there");
  const cv = Nav.nextCover(nav, [0, 0, 20], [0, 0, -4]);
  assert.ok(cv && Nav.covered(arena, [0, 1.6, -4], [cv.x, cv.y, cv.z]) && Math.hypot(cv.x, cv.z + 4) < 22.5, JSON.stringify(cv));
});

// (hazards, slice 1) the clone's step on ice holds as Move's feet do
test("on_the_undercrofts_ice_the_step_slides_and_off_it_stops_as_asked", () => {
  assert.equal(Place.footing(arena, [5, -2.85, 3.9]), "ice");
  assert.notEqual(Place.footing(arena, [0, 0, 0]), "ice");
  const go = (start) => {
    const s = { pos: start.slice(), vy: 0, air: false };
    for (let f = 0; f < 30; f++) {
      const from = s.pos.slice();
      s.pos[0] += 4 / 60;
      Nav.stepBody(s, arena, from, 1 / 60, false, {});
    }
    const x0 = s.pos[0];
    for (let f = 0; f < 30; f++) {
      const from = s.pos.slice();
      Nav.stepBody(s, arena, from, 1 / 60, false, {});
    }
    return s.pos[0] - x0;
  };
  assert.ok(go([4.6, -2.85, 3.9]) > 0.3, "it slides on after it stops asking");
  assert.ok(Math.abs(go([-2, 0, -2])) < 1e-9, "on the keep's floor it stops at once");
});

// (hazards) a body on the keep's floor over the undercroft stands on the
// floor's level, not the cellar's under its feet
test("over_the_undercroft_the_floor_is_where_it_stands", () => {
  const n = Nav.nodeAt(nav, [0.3, 0, 7.82]);
  assert.ok(n >= 0 && Math.abs(Nav.nodeXYZ(nav, n)[1]) < 0.15, JSON.stringify(Nav.nodeXYZ(nav, n)));
  const w = Nav.find(nav, [0.3, 0, 7.82], [0, 0, -2], 2.2);
  assert.ok(w && Math.abs(end(w).z + 2) < 0.6 && Math.max(...w.map((p) => Math.abs(p.y))) < 0.15, JSON.stringify(w && end(w)));
});
