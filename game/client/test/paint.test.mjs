import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

load(["voxels.js", "paint.js", "render.js"]);
const { Paint, Voxels, Render } = window;

const floor = (u, v) => ({ kind: "floor", surface: 0, u, v });
const body = (b, part, x, y, z) => ({ kind: "body", body: b, part, x, y, z });

// Steps `state` for `seconds` at 60 fps; returns every batch handed out.
function run(state, seconds, bodies = new Map()) {
  const out = [];
  for (let i = 0; i < Math.round(seconds * 60); i++) {
    const b = Paint.step(state, 1 / 60, bodies);
    if (b.body.length || b.arena.length) out.push(b);
  }
  return out;
}

test("a_landing_paints_its_cell", () => {
  const s = Paint.create();
  Paint.land(s, floor(3, -4));
  assert.equal(Paint.arenaLevel(s, 0, 3, -4), 1);
  assert.equal(Paint.arenaLevel(s, 0, 4, -4), 0);
  Paint.land(s, { kind: "wall", surface: 2, u: -10, v: 50 });
  assert.equal(Paint.arenaLevel(s, 2, -10, 50), 1);
  assert.equal(Paint.arenaLevel(s, 1, -10, 50), 0);
  Paint.land(s, body(2, 1, 0, 3, -2));
  assert.equal(Paint.bodyLevel(s, 2, Paint.key(1, 0, 3, -2)), 1);
  // the texels say so too
  const t = Paint.takeTexels(s);
  assert.ok(t.floor.includes((-4 + 600) * 1200 + 3 + 600));
  // outside the arena: nothing
  Paint.land(s, floor(600, 0));
  Paint.land(s, { kind: "wall", surface: 1, u: 0, v: 200 });
  assert.equal(Paint.takeTexels(s).floor.length, 0);
});

test("more_blood_raises_the_level_to_three_and_no_further", () => {
  const s = Paint.create();
  for (let i = 1; i <= 3; i++) {
    Paint.land(s, body(2, 4, 1, 1, 1));
    Paint.land(s, { kind: "wall", surface: 3, u: 0, v: 100 });
    assert.equal(Paint.bodyLevel(s, 2, Paint.key(4, 1, 1, 1)), i);
    assert.equal(Paint.arenaLevel(s, 3, 0, 100), i);
  }
  Paint.land(s, body(2, 4, 1, 1, 1));
  Paint.land(s, { kind: "wall", surface: 3, u: 0, v: 100 });
  assert.equal(Paint.bodyLevel(s, 2, Paint.key(4, 1, 1, 1)), 3);
  assert.equal(Paint.arenaLevel(s, 3, 0, 100), 3);
  assert.deepEqual(Paint.tint([200, 200, 200], 3), Paint.BLOOD);
  assert.deepEqual(Paint.tint([200, 200, 200], 0), [200, 200, 200]);
  const t1 = Paint.tint([200, 200, 200], 1), t2 = Paint.tint([200, 200, 200], 2);
  assert.ok(t1[1] > t2[1] && t2[1] > Paint.BLOOD[1]);
});

// A column of `n` voxels of part 0 at x = z = 0, y = 0..n−1, upright in the
// world (25 mm voxels), all on the surface.
function column(n) {
  const voxels = Array.from({ length: n }, (_, y) => ({ part: 0, x: 0, y, z: 0 }));
  const instance = Int32Array.from(voxels.map((_, i) => i));
  const world = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) world[3 * i + 1] = 1 + 0.025 * i;
  return { voxels, shape: Paint.shape(voxels, instance, [[0, 0, 0]]), world };
}

test("a_streak_runs_down_and_thins", () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    const s = Paint.create({ seed }), c = column(10);
    for (let i = 0; i < 3; i++) Paint.land(s, body(2, 0, 0, 9, 0));
    assert.equal(Paint.bodyLevel(s, 2, Paint.key(0, 0, 9, 0)), 3);
    run(s, 2, new Map([[2, { world: c.world, shape: c.shape, half: 0.0125 }]]));
    const levels = Array.from({ length: 10 }, (_, y) => Paint.bodyLevel(s, 2, Paint.key(0, 0, y, 0)));
    const painted = levels.slice(0, 9).filter((l) => l > 0).length;
    assert.ok(painted >= 5, `seed ${seed}: ${levels}`);
    for (let y = 0; y < 9; y++) assert.ok(levels[y] <= levels[y + 1], `seed ${seed}: grows downward ${levels}`);
    assert.ok(levels[9 - painted] < 3, `seed ${seed}: the tail thins ${levels}`);
  }
});

test("running_needs_the_world_down_not_the_body_down", () => {
  // the same column turned upside down in the world: paint at cell 9 is now
  // at the bottom and runs nowhere
  const s = Paint.create(), c = column(10);
  for (let i = 0; i < 10; i++) c.world[3 * i + 1] = 2 - 0.025 * i;
  for (let i = 0; i < 3; i++) Paint.land(s, body(2, 0, 0, 9, 0));
  run(s, 2, new Map([[2, { world: c.world, shape: c.shape, half: 0.0125 }]]));
  assert.equal(Paint.bodyLevel(s, 2, Paint.key(0, 0, 8, 0)), 0);
});

test("a_pool_spreads_only_when_full", () => {
  const s = Paint.create();
  // a wet cell takes the next landing to solid: two landings fill it
  for (let i = 0; i < 2; i++) Paint.land(s, floor(0, 0));
  const around = () => [[1, 0], [-1, 0], [0, 1], [0, -1]].reduce((a, [u, v]) => a + Paint.arenaLevel(s, 0, u, v), 0);
  assert.equal(Paint.arenaLevel(s, 0, 0, 0), 3);
  assert.equal(around(), 0);
  Paint.land(s, floor(0, 0));
  assert.equal(Paint.arenaLevel(s, 0, 0, 0), 3);
  assert.equal(around(), 1);
  // keeps spreading outward, never past level 3
  for (let i = 0; i < 60; i++) Paint.land(s, floor(0, 0));
  const counts = { wet: 0, solid: 0 };
  let total = 0;
  for (let u = -6; u <= 6; u++) for (let v = -6; v <= 6; v++) {
    const l = Paint.arenaLevel(s, 0, u, v);
    assert.ok(l <= 3);
    total += l;
    if (l >= 1) counts.wet++;
    if (l === 3) counts.solid++;
  }
  // (the edge of a pool is wetted wider than the landings alone would, so
  // the total is more than the 63 landings that spread)
  assert.ok(total >= 63, String(total));
  assert.ok(counts.wet > counts.solid, JSON.stringify(counts));
});

test("a_full_wall_cell_drips_one_step", () => {
  const s = Paint.create();
  for (let i = 0; i < 3; i++) Paint.land(s, { kind: "wall", surface: 4, u: 5, v: 80 });
  run(s, 2);
  assert.equal(Paint.arenaLevel(s, 4, 5, 79), 2);
  assert.equal(Paint.arenaLevel(s, 4, 5, 78), 0);
});

test("batches_are_at_most_256_and_ten_a_second", () => {
  const s = Paint.create();
  for (let i = 0; i < 3000; i++) Paint.land(s, floor((i % 100) - 50, Math.floor(i / 100)));
  for (let i = 0; i < 300; i++) Paint.land(s, body(2, 3, i % 20, Math.floor(i / 20), 0));
  const batches = run(s, 1);
  assert.ok(batches.length <= 10 && batches.length >= 9, `${batches.length}`);
  for (const b of batches) assert.ok(b.body.length + b.arena.length <= 256);
  // the rest wait, and are all sent in the end, each once
  const rest = run(s, 3);
  const all = batches.concat(rest);
  assert.equal(all.reduce((a, b) => a + b.arena.length, 0), 3000);
  assert.equal(all.reduce((a, b) => a + b.body.length, 0), 300);
  const l = Paint.line({ body: [{ body: 2, part: 3, x: -1, y: 2, z: 0, s: 2 }], arena: [{ surface: 0, u: -5, v: 7, s: 1 }] });
  assert.equal(l, "paint 2 b 2 3 -1 2 0 2 a 0 -5 7 1");
  assert.equal(Paint.line({ body: [], arena: [] }), null);
});

test("load_then_clear", () => {
  const s = Paint.create();
  Paint.land(s, floor(9, 9)); // not sent yet (the socket was closed): kept through a load
  Paint.paintBlade(s, [Paint.key(0, 0, 5, 0)]);
  Paint.load(s, [
    { kind: "body", body: 1000, part: 7, x: 1, y: -2, z: 3, s: 2 },
    { kind: "arena", surface: 0, u: -600, v: 599, s: 3 },
    { kind: "arena", surface: 4, u: 10, v: 0, s: 1 },
  ]);
  assert.equal(Paint.bodyLevel(s, 1000, Paint.key(7, 1, -2, 3)), 2);
  assert.equal(Paint.arenaLevel(s, 0, -600, 599), 3);
  assert.equal(Paint.arenaLevel(s, 4, 10, 0), 1);
  assert.equal(Paint.arenaLevel(s, 0, 9, 9), 1);
  assert.equal(Paint.bodyLevel(s, Paint.BLADE, Paint.key(0, 0, 5, 0)), 3, "a reload of paint keeps the blade's");
  const sent = run(s, 1).flatMap((b) => [...b.body, ...b.arena]);
  assert.deepEqual(sent, [{ surface: 0, u: 9, v: 9, s: 1 }], "loaded paint is not sent back; what waited is");
  assert.ok(Paint.takeTexels(s).full);
  Paint.takeTints(s);
  Paint.clear(s);
  assert.equal(Paint.bodyLevel(s, 1000, Paint.key(7, 1, -2, 3)), 0);
  assert.equal(Paint.bodyLevel(s, Paint.BLADE, Paint.key(0, 0, 5, 0)), 0);
  assert.equal(Paint.arenaLevel(s, 0, -600, 599), 0);
  const tints = Paint.takeTints(s);
  assert.ok(tints.get(1000).has(Paint.key(7, 1, -2, 3)), "a cleared voxel is re-tinted");
  assert.ok(Paint.takeTexels(s).full);
});

test("paint_follows_a_voxel_to_its_piece_and_goes_with_a_removed_one", () => {
  const s = Paint.create();
  for (let i = 0; i < 2; i++) Paint.land(s, body(2, 9, 1, 2, 3));
  Paint.land(s, body(2, 9, 1, 0, 0));
  // the strike: the source's removals, then the piece's voxels
  Paint.removed(s, 2, 9, 1, 2, 3);
  Paint.removed(s, 2, 9, 1, 0, 0);
  Paint.added(s, 1000, 9, 1, 2, 3);
  assert.equal(Paint.bodyLevel(s, 2, Paint.key(9, 1, 2, 3)), 0);
  assert.equal(Paint.bodyLevel(s, 1000, Paint.key(9, 1, 2, 3)), 2);
  // the other was cut away, not moved: gone for good after a while
  run(s, 4);
  Paint.added(s, 1001, 9, 1, 0, 0);
  assert.equal(Paint.bodyLevel(s, 1001, Paint.key(9, 1, 0, 0)), 0);
  // the other order: the piece's voxel first
  Paint.land(s, body(2, 5, 0, 0, 0));
  Paint.added(s, 1002, 5, 0, 0, 0);
  Paint.removed(s, 2, 5, 0, 0, 0);
  assert.equal(Paint.bodyLevel(s, 1002, Paint.key(5, 0, 0, 0)), 1);
});

test("skin_near_a_cut_is_discoloured_and_far_skin_is_not", () => {
  // an 11×5×5 bar, skin outside and muscle inside (two parts, joined at
  // x = 4|5: an intact joint seam), then cut through at x = 7
  const set = Voxels.create();
  for (let x = 0; x < 11; x++) for (let y = 0; y < 5; y++) for (let z = 0; z < 5; z++) {
    const inside = x > 0 && x < 10 && y > 0 && y < 4 && z > 0 && z < 4;
    Voxels.put(set, x < 5 ? 0 : 1, x < 5 ? x : x - 5, y, z, inside ? 2 : 0, 0);
  }
  const origins = [[0, 0, 0], [5, 0, 0]];
  const colourAt = (r, part, x, y, z) => {
    for (let i = 0; i < r.count; i++) {
      const p = r.positions;
      if (r.parts[i] === part && p[3 * i] === x && p[3 * i + 1] === y && p[3 * i + 2] === z) return Array.from(r.colors.slice(3 * i, 3 * i + 3));
    }
    return null;
  };
  const skin = Voxels.COLORS[0];
  const intact = Voxels.exposed(set, origins);
  for (let i = 0; i < intact.count; i++) assert.deepEqual(Array.from(intact.colors.slice(3 * i, 3 * i + 3)), skin, "no reddening at an intact seam");
  for (let y = 0; y < 5; y++) for (let z = 0; z < 5; z++) Voxels.remove(set, 1, 2, y, z); // x = 7
  const cut = Voxels.exposed(set, origins);
  // skin at (x, 0, 2) is max(|x − 6|, 1) from the cut face's muscle at x = 6
  const d1 = colourAt(cut, 1, 1, 0, 2), d1b = colourAt(cut, 1, 0, 0, 2), d2 = colourAt(cut, 0, 4, 0, 2), d3 = colourAt(cut, 0, 3, 0, 2), d4 = colourAt(cut, 0, 2, 0, 2);
  assert.deepEqual(d1, d1b);
  assert.ok(d1[0] < d2[0] && d2[0] < d3[0] && d3[0] < skin[0], `${d1} ${d2} ${d3}`);
  assert.deepEqual(d4, skin);
  // the piece's side (x = 8) is discoloured too
  assert.deepEqual(colourAt(cut, 1, 3, 0, 2), d1);
  // the cut face itself shows its tissue, not tinted
  assert.deepEqual(colourAt(cut, 1, 1, 2, 2), Voxels.COLORS[2]);
});

// A slab of voxels 20 wide (x), 100 high (y) and 3 thick (z), part 0,
// standing on the floor turned `tilt` radians about the world z axis (its
// cell x then rises with y). Only its surface is drawn.
function slab(tilt) {
  const voxels = [], vox = 0.025;
  for (let z = 0; z < 3; z++) for (let y = 0; y < 100; y++) for (let x = 0; x < 20; x++) voxels.push({ part: 0, x, y, z });
  const instance = Int32Array.from(voxels.map((v, i) => (v.z === 1 && v.x > 0 && v.x < 19 && v.y > 0 && v.y < 99 ? -1 : i)));
  const world = new Float32Array(3 * voxels.length), c = Math.cos(tilt), s = Math.sin(tilt);
  voxels.forEach((v, i) => {
    world[3 * i] = (v.x * c - v.y * s) * vox;
    world[3 * i + 1] = 0.5 + (v.x * s + v.y * c) * vox;
    world[3 * i + 2] = v.z * vox;
  });
  return { voxels, shape: Paint.shape(voxels, instance, [[0, 0, 0]]), world, half: vox / 2 };
}
// The painted voxels of body 2 on the slab's z = 2 face, as [x, y].
const face = (s) => Array.from(Paint.bodyPaint(s, 2).keys()).map(Paint.unkey).filter((v) => v.z === 2).map((v) => [v.x, v.y]);

test("a_streak_on_an_upright_face_runs_straight_down", () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    const s = Paint.create({ seed }), sl = slab(0);
    const bodies = new Map([[2, { world: sl.world, shape: sl.shape, half: sl.half }]]);
    // blood keeps landing on one voxel for a while
    for (let t = 0; t < 40; t++) {
      Paint.land(s, body(2, 0, 5, 90, 2));
      run(s, 0.1, bodies);
    }
    run(s, 3, bodies);
    const painted = face(s);
    const low = Math.min(...painted.map((p) => p[1]));
    assert.ok(low <= 82, `seed ${seed}: it ran (${low})`);
    for (const [x, y] of painted) assert.ok(Math.abs(x - 5) <= 1, `seed ${seed}: (${x}, ${y}) strays from column 5`);
  }
});

test("a_streak_on_a_tilted_face_drifts_to_the_low_side", () => {
  const s = Paint.create({ seed: 3 }), sl = slab((30 * Math.PI) / 180);
  const bodies = new Map([[2, { world: sl.world, shape: sl.shape, half: sl.half }]]);
  for (let t = 0; t < 40; t++) {
    Paint.land(s, body(2, 0, 12, 90, 2));
    run(s, 0.1, bodies);
  }
  run(s, 3, bodies);
  const painted = face(s);
  const lowest = painted.reduce((a, b) => (b[1] < a[1] ? b : a));
  assert.ok(lowest[0] <= 12 - 4, `it drifts toward low x: ${JSON.stringify(painted)}`);
});

test("nothing_is_taken_while_it_cannot_be_sent", () => {
  const s = Paint.create();
  Paint.land(s, floor(1, 1));
  Paint.land(s, body(2, 3, 0, 0, 0));
  for (let i = 0; i < 60; i++) {
    const b = Paint.step(s, 1 / 60, new Map(), false);
    assert.equal(b.body.length + b.arena.length, 0);
  }
  // sent once it can be
  const b = Paint.step(s, 1 / 60, new Map(), true);
  assert.equal(b.body.length + b.arena.length, 2);
  // a batch that did not go waits again, behind nothing newer of its own
  Paint.putBack(s, b);
  Paint.land(s, body(2, 3, 0, 0, 0)); // raised to 2 meanwhile
  const again = run(s, 0.5).flatMap((x) => [...x.body, ...x.arena]);
  assert.equal(again.length, 2);
  assert.equal(again.find((e) => e.body === 2).s, 2);
  // the queue is bounded, the oldest dropped
  const big = Paint.create();
  for (let u = 0; u < 5000; u++) Paint.land(big, floor(u % 1000 - 500, Math.floor(u / 1000)));
  const all = [];
  for (let i = 0; i < 200; i++) { const x = Paint.step(big, 0.1, new Map()); all.push(...x.arena); }
  assert.equal(all.length, 4096);
  assert.ok(!all.some((e) => e.v === 0 && e.u < -500 + 904), "the oldest went");
});

test("a_waiting_spot_follows_its_voxel_to_a_piece", () => {
  // landed (waiting to be sent), then the voxel moves to piece 1000: the
  // server must hear of it on the piece
  for (const order of ["removed first", "added first"]) {
    const s = Paint.create();
    Paint.land(s, body(2, 9, 1, 2, 3));
    if (order === "removed first") { Paint.removed(s, 2, 9, 1, 2, 3); Paint.added(s, 1000, 9, 1, 2, 3); }
    else { Paint.added(s, 1000, 9, 1, 2, 3); Paint.removed(s, 2, 9, 1, 2, 3); }
    const sent = run(s, 0.5).flatMap((x) => x.body);
    assert.deepEqual(sent, [{ body: 1000, part: 9, x: 1, y: 2, z: 3, s: 1 }], order);
  }
  // a piece's unpainted voxels are not kept waiting for paint that cannot come
  const s = Paint.create();
  for (let x = 0; x < 50; x++) Paint.added(s, 1000, 4, x, 0, 0);
  assert.equal(s.added.size, 0);
  Paint.land(s, body(2, 4, 7, 0, 0));
  Paint.added(s, 1001, 4, 7, 0, 0);
  assert.equal(s.added.size, 1);
});

test("many_scattered_rows_upload_as_one_band", () => {
  const W = 1200, cells = [];
  for (let y = 0; y < 40; y++) cells.push(y * 7 * W + ((y * 13) % 1000)); // 40 rows far apart, far from a box
  const few = Render.paintSpans(cells.slice(0, 10), W);
  assert.equal(few.length, 10); // a span a row
  assert.ok(few.every((s) => s.h === 1));
  const many = Render.paintSpans(cells, W);
  assert.equal(many.length, 1); // over 32 rows: one band
  const [b] = many;
  for (const i of cells) {
    const x = i % W, y = (i - x) / W;
    assert.ok(x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h, `cell ${x},${y} inside the band`);
  }
});

test("a_raised_spot_is_the_newest_in_the_queue", () => {
  // 4096 spots wait (the cap); the first is raised, then one more lands:
  // the oldest that went is the second, not the raised first
  const s = Paint.create();
  Paint.land(s, floor(0, 0));
  for (let u = 1; u < 4096; u++) Paint.land(s, floor((u % 1000) - 500, 1 + Math.floor(u / 1000)));
  Paint.land(s, floor(0, 0)); // raised
  Paint.land(s, floor(0, 50)); // over the cap
  const all = [];
  for (let i = 0; i < 200; i++) all.push(...Paint.step(s, 0.1, new Map()).arena);
  assert.equal(all.length, 4096);
  const first = all.find((e) => e.u === 0 && e.v === 0);
  assert.ok(first && first.s === 3, "the raised spot is still waiting, at its new level (a wet cell goes to solid)");
  assert.ok(!all.some((e) => e.u === -499 && e.v === 1), "the second spot, now the oldest, went");
  assert.ok(all.some((e) => e.u === -498 && e.v === 1), "and only it");
});

test("a_body_made_anew_in_play_loses_its_unsent_spots_and_a_reconnect_keeps_them", () => {
  for (const [unsent, kept] of [[true, 0], [false, 1]]) {
    const s = Paint.create();
    Paint.land(s, body(2, 3, 0, 0, 0));
    Paint.land(s, body(1000, 3, 0, 0, 0)); // another body's stays either way
    Paint.dropBody(s, 2, unsent);
    const sent = run(s, 0.5).flatMap((x) => x.body);
    assert.equal(sent.filter((e) => e.body === 2).length, kept, unsent ? "respawned in play" : "sent again on a reconnect");
    assert.equal(sent.filter((e) => e.body === 1000).length, 1);
  }
});

test("a_wall_drip_stops_running_once_it_has_fed_the_cell_below", () => {
  const s = Paint.create();
  for (let i = 0; i < 3; i++) Paint.land(s, { kind: "wall", surface: 4, u: 5, v: 80 });
  for (let i = 0; i < 3; i++) Paint.land(s, { kind: "wall", surface: 2, u: 0, v: 0 }); // the bottom row
  assert.equal(s.runners.size, 2);
  run(s, 2);
  assert.equal(Paint.arenaLevel(s, 4, 5, 79), 2);
  assert.equal(s.runners.size, 0, "nothing left running");
});

// Landings at one floor point: how many cells are wet (≥ 1) and solid (3).
function pool(n, seed = 1) {
  const s = Paint.create({ seed });
  for (let i = 0; i < n; i++) Paint.land(s, floor(0, 0));
  let wet = 0, solid = 0;
  for (let u = -80; u <= 80; u++) for (let v = -80; v <= 80; v++) {
    const l = Paint.arenaLevel(s, 0, u, v);
    if (l >= 1) wet++;
    if (l === 3) solid++;
  }
  return { wet, solid };
}

test("blood_that_keeps_landing_makes_a_wide_pool", () => {
  // before this change (POOL_WALK 32, no soak, no film), measured: 150
  // landings 55 wet / 45 solid, 400: 130 / 111, 1000: 224 / 197
  const before = { 150: 55, 400: 130, 1000: 224 };
  for (const n of [150, 400, 1000]) {
    const p = pool(n);
    assert.ok(p.wet >= 1.8 * before[n], `${n}: ${p.wet} wet vs ${before[n]} before`);
    assert.ok(p.solid >= 0.75 * p.wet, `${n}: ${p.solid} solid of ${p.wet}`);
  }
});

test("a_spray_zone_fills_to_solid_in_two_landings", () => {
  const s = Paint.create();
  Paint.land(s, floor(7, 7));
  assert.equal(Paint.arenaLevel(s, 0, 7, 7), 1);
  Paint.land(s, floor(7, 7));
  assert.equal(Paint.arenaLevel(s, 0, 7, 7), 3);
});

test("a_pool_stays_inside_the_floor_and_the_send_cap", () => {
  const s = Paint.create();
  for (let i = 0; i < 20000; i++) Paint.land(s, floor(-CELLS_EDGE, 599));
  assert.ok(s.outBody.size + s.outArena.size <= 4096);
  for (let u = -600; u < 600; u += 7) assert.ok(Paint.arenaLevel(s, 0, u, 599) <= 3);
});
const CELLS_EDGE = 599;

test("blood_that_keeps_landing_on_a_wall_runs_down_it", () => {
  const s = Paint.create();
  const wall = (v) => Paint.arenaLevel(s, 3, 0, v);
  for (let i = 0; i < 3; i++) Paint.land(s, { kind: "wall", surface: 3, u: 0, v: 100 });
  const before = [wall(100), wall(99), wall(98)];
  assert.deepEqual(before, [3, 0, 0]);
  for (let i = 0; i < 12; i++) Paint.land(s, { kind: "wall", surface: 3, u: 0, v: 100 });
  // 12 more landings went down the wall: 4 cells solid below the first
  for (let v = 96; v <= 100; v++) assert.equal(wall(v), 3, `v ${v}`);
  assert.equal(wall(95), 0);
  // at the bottom row it stops
  for (let i = 0; i < 40; i++) Paint.land(s, { kind: "wall", surface: 3, u: 5, v: 0 });
  assert.equal(Paint.arenaLevel(s, 3, 5, 0), 3);
});

test("a_landing_on_a_body_is_wet_longer", () => {
  assert.equal(Paint.WET, 24); // twice the old run of about 12 voxels
  const s = Paint.create(), c = column(30);
  for (let i = 0; i < 3; i++) Paint.land(s, body(2, 0, 0, 29, 0));
  run(s, 4, new Map([[2, { world: c.world, shape: c.shape, half: 0.0125 }]]));
  let painted = 0;
  for (let y = 0; y < 29; y++) if (Paint.bodyLevel(s, 2, Paint.key(0, 0, y, 0)) > 0) painted++;
  assert.ok(painted >= 14, String(painted));
});
