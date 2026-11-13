import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

load(["voxels.js", "paint.js"]);
const { Paint, Voxels } = window;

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
  for (let i = 0; i < 3; i++) Paint.land(s, floor(0, 0));
  const around = () => [[1, 0], [-1, 0], [0, 1], [0, -1]].reduce((a, [u, v]) => a + Paint.arenaLevel(s, 0, u, v), 0);
  assert.equal(Paint.arenaLevel(s, 0, 0, 0), 3);
  assert.equal(around(), 0);
  Paint.land(s, floor(0, 0));
  assert.equal(Paint.arenaLevel(s, 0, 0, 0), 3);
  assert.equal(around(), 1);
  // keeps spreading outward, never past level 3
  for (let i = 0; i < 60; i++) Paint.land(s, floor(0, 0));
  let total = 0;
  for (let u = -6; u <= 6; u++) for (let v = -6; v <= 6; v++) {
    const l = Paint.arenaLevel(s, 0, u, v);
    assert.ok(l <= 3);
    total += l;
  }
  assert.equal(total, 64);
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
  Paint.land(s, floor(9, 9)); // forgotten by a load
  Paint.paintBlade(s, [Paint.key(0, 0, 5, 0)]);
  Paint.load(s, [
    { kind: "body", body: 1000, part: 7, x: 1, y: -2, z: 3, s: 2 },
    { kind: "arena", surface: 0, u: -600, v: 599, s: 3 },
    { kind: "arena", surface: 4, u: 10, v: 0, s: 1 },
  ]);
  assert.equal(Paint.bodyLevel(s, 1000, Paint.key(7, 1, -2, 3)), 2);
  assert.equal(Paint.arenaLevel(s, 0, -600, 599), 3);
  assert.equal(Paint.arenaLevel(s, 4, 10, 0), 1);
  assert.equal(Paint.arenaLevel(s, 0, 9, 9), 0);
  assert.equal(Paint.bodyLevel(s, Paint.BLADE, Paint.key(0, 0, 5, 0)), 3, "a reload of paint keeps the blade's");
  assert.equal(run(s, 1).length, 0, "loaded paint is not sent back");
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
