import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

load(["voxels.js"]);
const { Voxels } = window;

const block = (set, part, n = 3) => {
  for (let x = 0; x < n; x++) for (let y = 0; y < n; y++) for (let z = 0; z < n; z++) Voxels.put(set, part, x, y, z, 3, 0);
};
const has = (r, x, y, z) => {
  for (let i = 0; i < r.count; i++) {
    if (r.positions[3 * i] === x && r.positions[3 * i + 1] === y && r.positions[3 * i + 2] === z) return true;
  }
  return false;
};

test("solid_cube_shows_only_its_shell", () => {
  const set = Voxels.create();
  block(set, 0);
  const r = Voxels.exposed(set);
  assert.equal(r.count, 26);
  assert.equal(r.parts.length, 26);
  assert.equal(r.positions.length, 78);
  assert.equal(r.colors.length, 78);
  assert.ok(!has(r, 1, 1, 1));
});

test("a_hole_reveals_the_inside", () => {
  const set = Voxels.create();
  block(set, 0);
  Voxels.remove(set, 0, 1, 1, 0);
  const r = Voxels.exposed(set);
  assert.equal(r.count, 26);
  assert.ok(has(r, 1, 1, 1));
  assert.ok(!has(r, 1, 1, 0));
});

test("parts_do_not_hide_each_other", () => {
  const set = Voxels.create();
  Voxels.put(set, 0, 0, 0, 0, 2, 0);
  Voxels.put(set, 1, 1, 0, 0, 2, 0);
  const r = Voxels.exposed(set);
  assert.equal(r.count, 2);
  assert.deepEqual(Array.from(r.parts).sort(), [0, 1]);
});

test("crushed_is_darker", () => {
  const set = Voxels.create();
  Voxels.put(set, 0, 0, 0, 0, 3, 1);
  Voxels.put(set, 0, 5, 0, 0, 3, 0);
  const r = Voxels.exposed(set);
  const colour = (x) => {
    for (let i = 0; i < r.count; i++) if (r.positions[3 * i] === x) return Array.from(r.colors.subarray(3 * i, 3 * i + 3));
  };
  assert.deepEqual(colour(0), [120, 119, 112]);
  assert.deepEqual(colour(5), [240, 238, 225]);
});

test("put_replaces_a_voxel_and_negative_coordinates_work", () => {
  const set = Voxels.create();
  Voxels.put(set, 2, -3, -1, 4, 0, 0);
  Voxels.put(set, 2, -3, -1, 4, 9, 0);
  const r = Voxels.exposed(set);
  assert.equal(r.count, 1);
  assert.deepEqual(Array.from(r.positions), [-3, -1, 4]);
  assert.deepEqual(Array.from(r.colors), [140, 145, 155]);
});

test("dirty_flag", () => {
  const set = Voxels.create();
  Voxels.put(set, 0, 0, 0, 0, 0, 0);
  assert.equal(set.dirty, true);
  Voxels.exposed(set);
  assert.equal(set.dirty, false);
  Voxels.remove(set, 0, 0, 0, 0);
  assert.equal(set.dirty, true);
});

// --- body space, caps, smooth normals, ambient occlusion ---

const SKIN = Voxels.COLORS[0], MUSCLE = 2;
// Index of the instance of `part` at part cell (x, y, z), or -1.
const find = (r, part, x, y, z) => {
  for (let i = 0; i < r.count; i++) {
    if (r.parts[i] === part && r.positions[3 * i] === x && r.positions[3 * i + 1] === y && r.positions[3 * i + 2] === z) return i;
  }
  return -1;
};
const normalOf = (r, i) => Array.from(r.normals.subarray(3 * i, 3 * i + 3)).map((c) => c / 127);
const colourOf = (r, i) => Array.from(r.colors.subarray(3 * i, 3 * i + 3));
const isCap = (r, i) => i >= r.count - r.caps;
// Fill the box [x0, x1) × [y0, y1) × [z0, z1) of body cells; `partOf(x, y, z)`
// picks the part, whose origin is subtracted to get the part cell.
const fill = (set, origins, box, partOf, tissue = MUSCLE) => {
  const [x0, x1, y0, y1, z0, z1] = box;
  for (let x = x0; x < x1; x++) for (let y = y0; y < y1; y++) for (let z = z0; z < z1; z++) {
    const p = partOf(x, y, z), o = origins[p];
    Voxels.put(set, p, x - o[0], y - o[1], z - o[2], tissue, 0);
  }
};

test("origins_follow_the_hierarchy", () => {
  const parts = [
    { id: "root", parent: null, pivot: [0, 1000, 0] },
    { id: "child", parent: "root", pivot: [200, 400, 0] },
    { id: "grandchild", parent: "child", pivot: [0, -300, 0] },
  ];
  assert.deepEqual(Voxels.origins(parts, 20), [[0, 50, 0], [10, 70, 0], [10, 55, 0]]);
  // children may come before their parents in the list
  assert.deepEqual(Voxels.origins([parts[2], parts[0], parts[1]], 20), [[10, 55, 0], [0, 50, 0], [10, 70, 0]]);
  // The root may sit a fraction of a voxel off the grid (the server lifts the
  // body half a voxel so the soles rest on the floor); every part shares it.
  const lifted = [{ ...parts[0], pivot: [0, 950, 0] }, parts[1], parts[2]];
  assert.deepEqual(Voxels.origins(lifted, 20), [[0, 47, 0], [10, 67, 0], [10, 52, 0]]);
  // relative pivots must still be whole voxels
  assert.throws(() => Voxels.origins([parts[0], { ...parts[1], pivot: [200, 410, 0] }], 20), /child.*grid/);
  assert.throws(() => Voxels.origins([parts[0], { ...parts[1], parent: null }], 20), /root/);
  assert.throws(() => Voxels.origins([parts[0], { id: "a", parent: "nope", pivot: [0, 0, 0] }], 20), /parent/);
});

test("out_of_range_cells_and_parts_without_origins_are_rejected", () => {
  const set = Voxels.create();
  assert.throws(() => Voxels.put(set, 0, 128, 0, 0, 0, 0), /range/);
  assert.throws(() => Voxels.put(set, 0, 0, -129, 0, 0, 0), /range/);
  assert.throws(() => Voxels.put(set, 256, 0, 0, 0, 0, 0), /range/);
  Voxels.put(set, 0, 127, -128, 0, 0, 0);
  Voxels.put(set, 1, 0, 0, 0, 0, 0);
  assert.throws(() => Voxels.exposed(set, [[0, 0, 0]]), /origin/);
});

test("parts_hide_each_other_in_body_space", () => {
  // Two single voxels whose body cells are adjacent along x: the shared
  // face counts as covered, so each one's normal leans away from the other.
  const origins = [[0, 0, 0], [1, 0, 0]];
  const set = Voxels.create();
  Voxels.put(set, 0, 0, 0, 0, MUSCLE, 0);
  Voxels.put(set, 1, 0, 0, 0, MUSCLE, 0);
  const r = Voxels.exposed(set, origins);
  assert.equal(r.count, 2);
  assert.equal(r.caps, 0);
  assert.ok(normalOf(r, find(r, 0, 0, 0, 0))[0] < -0.9);
  assert.ok(normalOf(r, find(r, 1, 0, 0, 0))[0] > 0.9);

  // A 4×3×3 block split at x = 2: the inner pair (1,1,1)/(2,1,1) is enclosed
  // in body space, so neither is exposed (they are joint caps instead).
  const set2 = Voxels.create();
  const o2 = [[0, 0, 0], [2, 0, 0]];
  fill(set2, o2, [0, 4, 0, 3, 0, 3], (x) => (x < 2 ? 0 : 1));
  const r2 = Voxels.exposed(set2, o2);
  assert.equal(r2.count - r2.caps, 4 * 3 * 3 - 2);
  assert.ok(isCap(r2, find(r2, 0, 1, 1, 1)));
  assert.ok(isCap(r2, find(r2, 1, 0, 1, 1)));
});

test("joint_voxels_are_capped_in_skin", () => {
  const o = [[0, 0, 0], [3, 0, 0]];
  const set = Voxels.create();
  fill(set, o, [0, 6, 0, 6, 0, 6], (x) => (x < 3 ? 0 : 1));
  const r = Voxels.exposed(set, o);
  assert.equal(r.count - r.caps, 6 * 6 * 6 - 4 * 4 * 4);
  assert.equal(r.caps, 2 * 4 * 4);
  for (let y = 1; y < 5; y++) for (let z = 1; z < 5; z++) {
    for (const i of [find(r, 0, 2, y, z), find(r, 1, 0, y, z)]) {
      assert.ok(i >= 0 && isCap(r, i));
      assert.deepEqual(colourOf(r, i), SKIN);
    }
  }
  // the shell keeps its tissue colour
  assert.deepEqual(colourOf(r, find(r, 0, 0, 0, 0)), Voxels.COLORS[MUSCLE]);
  // interior voxels away from the cut are not drawn
  assert.equal(find(r, 0, 1, 2, 2), -1);

  // A 10³ block split at x = 5: cut voxels 4 or more from the shell are skipped.
  const o3 = [[0, 0, 0], [5, 0, 0]];
  const set3 = Voxels.create();
  fill(set3, o3, [0, 10, 0, 10, 0, 10], (x) => (x < 5 ? 0 : 1));
  const r3 = Voxels.exposed(set3, o3);
  assert.equal(r3.caps, 2 * (8 * 8 - 2 * 2));
  assert.equal(find(r3, 0, 4, 4, 4), -1);
  assert.equal(find(r3, 1, 0, 5, 5), -1);
  assert.ok(isCap(r3, find(r3, 0, 4, 4, 3)));
});

test("smooth_normals_point_outward", () => {
  const set = Voxels.create();
  fill(set, [[0, 0, 0]], [0, 7, 0, 7, 0, 7], () => 0);
  const r = Voxels.exposed(set, [[0, 0, 0]]);
  const face = normalOf(r, find(r, 0, 6, 3, 3));
  assert.ok(face[0] > 0.99 && Math.abs(face[1]) < 0.01 && Math.abs(face[2]) < 0.01, `${face}`);
  const corner = normalOf(r, find(r, 0, 6, 6, 6));
  assert.ok(corner[0] > 0.5 && corner[0] === corner[1] && corner[1] === corner[2], `${corner}`);

  const ball = Voxels.create();
  const R = 6;
  for (let x = -R; x <= R; x++) for (let y = -R; y <= R; y++) for (let z = -R; z <= R; z++) {
    if (x * x + y * y + z * z <= R * R) Voxels.put(ball, 0, x, y, z, MUSCLE, 0);
  }
  const rb = Voxels.exposed(ball, [[0, 0, 0]]);
  assert.ok(rb.count > 100);
  for (let i = 0; i < rb.count; i++) {
    const p = Array.from(rb.positions.subarray(3 * i, 3 * i + 3));
    const n = normalOf(rb, i);
    const cos = (p[0] * n[0] + p[1] * n[1] + p[2] * n[2]) / (Math.hypot(...p) * Math.hypot(...n));
    assert.ok(cos > Math.cos((25 * Math.PI) / 180), `voxel ${p}: normal ${n}`);
  }
});

test("ao_darkens_creases", () => {
  const slab = Voxels.create();
  fill(slab, [[0, 0, 0]], [0, 9, 0, 3, 0, 9], () => 0);
  const rs = Voxels.exposed(slab, [[0, 0, 0]]);
  assert.ok(rs.ao[find(rs, 0, 4, 2, 4)] >= 230, `${rs.ao[find(rs, 0, 4, 2, 4)]}`);

  // a 1-wide, 3-deep groove along z at x = 4, cut into a 9×6×9 block
  const block9 = Voxels.create();
  fill(block9, [[0, 0, 0]], [0, 9, 0, 6, 0, 9], () => 0);
  for (let y = 3; y < 6; y++) for (let z = 0; z < 9; z++) Voxels.remove(block9, 0, 4, y, z);
  const rg = Voxels.exposed(block9, [[0, 0, 0]]);
  const bottom = find(rg, 0, 4, 2, 4);
  assert.ok(rg.ao[bottom] <= 140, `${rg.ao[bottom]}`);
  assert.ok(normalOf(rg, bottom)[1] > 0.99);
});

test("per_part_mode_still_fills_normals_and_ao", () => {
  const set = Voxels.create();
  block(set, 0);
  const r = Voxels.exposed(set);
  assert.equal(r.caps, 0);
  assert.equal(r.normals.length, 3 * r.count);
  assert.equal(r.ao.length, r.count);
});

// Direct 5×5×5 reference in body coordinates. Normalise before testing
// which side of the tangent plane a sample lies on. At grazing angles
// the sign can differ from a dot product with the integer normal.
function directShade(x, y, z, solid) {
  const neighbours = [];
  let nx = 0, ny = 0, nz = 0;
  for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++) for (let dz = -2; dz <= 2; dz++) {
    if (!dx && !dy && !dz) continue;
    const filled = solid(x + dx, y + dy, z + dz);
    neighbours.push([dx, dy, dz, filled]);
    if (filled) { nx -= dx; ny -= dy; nz -= dz; }
  }
  const length = Math.hypot(nx, ny, nz);
  if (length) { nx /= length; ny /= length; nz /= length; }
  let empty = 0, total = 0;
  for (const [dx, dy, dz, filled] of neighbours) {
    if (length && dx * nx + dy * ny + dz * nz <= 0) continue;
    total++;
    if (!filled) empty++;
  }
  return [...Int8Array.from([nx, ny, nz], n => Math.round(127 * n)), Math.round(255 * (0.3 + 0.7 * (empty / total)))];
}

test("exposed normals and AO match a direct cube on irregular surfaces, joint caps and grazing samples", () => {
  const origins = [[0, 0, 0], [2, -1, 3]];
  const set = Voxels.create();
  // An irregular two-part surface with an intact joint through its middle.
  let seed = 37;
  fill(set, origins, [-4, 5, -4, 5, -4, 5], x => x < 0 ? 0 : 1);
  for (const { part, x, y, z } of set.voxels.values()) {
    const [a, b, c] = origins[part];
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    if (Math.max(Math.abs(x + a), Math.abs(y + b), Math.abs(z + c)) > 2 && seed >>> 31) {
      Voxels.remove(set, part, x, y, z);
    }
  }
  // Two isolated patches. The first centre has a zero normal despite
  // occupied neighbours. The second has direction (1,4,5), with (1,1,-1)
  // very slightly outward after division by the length.
  for (const dx of [-1, 0, 1]) Voxels.put(set, 0, -10 + dx, -3, -2, MUSCLE, 0);
  for (const [dx, dy, dz] of [[0, 0, 0], [1, 1, -1], [-2, -2, -2], [-1, -2, -1], [1, -1, -1]]) {
    Voxels.put(set, 0, dx - 10, dy + 5, dz - 2, MUSCLE, 0);
  }
  const cells = new Map();
  for (const { part, x, y, z } of set.voxels.values()) {
    const [a, b, c] = origins[part];
    cells.set([x + a, y + b, z + c].join(), part);
  }
  const r = Voxels.exposed(set, origins);
  assert.ok(r.caps > 0);
  assert.ok(find(r, 0, -10, -3, -2) >= 0 && find(r, 0, -10, 5, -2) >= 0);
  for (let i = 0; i < r.count; i++) {
    const part = r.parts[i], cap = isCap(r, i);
    const [x, y, z] = origins[part].map((o, k) => o + r.positions[3 * i + k]);
    const expected = directShade(x, y, z, (a, b, c) => {
      const other = cells.get([a, b, c].join());
      return cap ? other === part : other !== undefined;
    });
    assert.deepEqual([...r.normals.subarray(3 * i, 3 * i + 3), r.ao[i]], expected,
      `part ${part} at ${x},${y},${z} cap=${cap}`);
  }
});

// A capsule-and-sphere figure split into six parts, at `mm` per voxel. All
// pivots are multiples of 60 mm, so they lie on both the 15 and 20 mm grids.
function figure(mm) {
  const anatomy = [
    { id: "torso", parent: null, pivot: [0, 960, 0] },
    { id: "head", parent: "torso", pivot: [0, 480, 0] },
    { id: "left-arm", parent: "torso", pivot: [240, 420, 0] },
    { id: "right-arm", parent: "torso", pivot: [-240, 420, 0] },
    { id: "left-leg", parent: "torso", pivot: [120, -60, 0] },
    { id: "right-leg", parent: "torso", pivot: [-120, -60, 0] },
  ];
  const origins = Voxels.origins(anatomy, mm);
  const capsule = (a, b, r) => (p) => {
    const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], ap = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
    const t = Math.max(0, Math.min(1, (ab[0] * ap[0] + ab[1] * ap[1] + ab[2] * ap[2]) / (ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2)));
    return Math.hypot(ap[0] - t * ab[0], ap[1] - t * ab[1], ap[2] - t * ab[2]) <= r;
  };
  const shapes = [ // first match wins
    [1, capsule([0, 1600, 0], [0, 1600, 0], 110)],
    [2, capsule([250, 1380, 0], [280, 800, 0], 50)],
    [3, capsule([-250, 1380, 0], [-280, 800, 0], 50)],
    [4, capsule([110, 900, 0], [110, 80, 0], 64)],
    [5, capsule([-110, 900, 0], [-110, 80, 0], 64)],
    [0, capsule([0, 950, 0], [0, 1350, 0], 135)],
  ];
  const set = Voxels.create();
  const lo = Math.floor(-400 / mm), hi = Math.ceil(1800 / mm);
  for (let x = lo; x <= hi; x++) for (let y = 0; y <= hi; y++) for (let z = lo; z <= hi; z++) {
    const p = [x * mm, y * mm, z * mm];
    const hit = shapes.find(([, inside]) => inside(p));
    if (!hit) continue;
    const part = hit[0], o = origins[part];
    Voxels.put(set, part, x - o[0], y - o[1], z - o[2], MUSCLE, 0);
  }
  return { set, origins };
}

test("rebuild_is_fast_enough", () => {
  for (const mm of [20, 15]) {
    const { set, origins } = figure(mm);
    // every limb blends 80 mm into the torso, as the hips do
    const skin = { parent: Int16Array.from([-1, 0, 0, 0, 0, 0]), radius: new Float32Array(6).fill(80 / mm), splits: [] };
    skin.radius[0] = 0;
    Voxels.exposed(set, origins, skin); // warm up
    const runs = 5, start = performance.now();
    let r;
    for (let i = 0; i < runs; i++) r = Voxels.exposed(set, origins, skin);
    const ms = (performance.now() - start) / runs;
    console.log(`# ${mm} mm figure: ${set.voxels.size} voxels, ${r.count - r.caps} exposed, ${r.caps} caps, ${r.weights.filter((w) => w > 0).length} blended, ${ms.toFixed(1)} ms per rebuild`);
    assert.ok(ms < 80, `${ms} ms (budget 30 ms on the real body)`);
  }
});

// --- soft skinning: a second bone and a weight per instance ---

// A joint's band is one rigid piece, halfway between its two bones, so its
// voxels stay on one grid: R layers either side of the cut, all at 0.5.
const weightAt = (k, R) => (k <= Math.round(R) ? 0.5 : 0);

// A 5×5×40 bar along y, split at y = 20 into part 0 (below) and part 1.
function bar() {
  const origins = [[0, 0, 0], [0, 20, 0]];
  const set = Voxels.create();
  fill(set, origins, [0, 5, 0, 40, 0, 5], (x, y) => (y < 20 ? 0 : 1));
  const skin = { parent: Int16Array.from([-1, 0]), radius: Float32Array.from([0, 4]), splits: [] };
  return { set, origins, skin };
}
const bodyY = (r, i, origins) => r.positions[3 * i + 1] + origins[r.parts[i]][1];

test("bar_weights_follow_the_formula_and_are_symmetric", () => {
  const { set, origins, skin } = bar();
  const r = Voxels.exposed(set, origins, skin);
  assert.equal(r.bones.length, r.count);
  assert.equal(r.bones2.length, r.count);
  assert.equal(r.weights.length, r.count);
  const byLayer = new Map();
  for (let i = 0; i < r.count; i++) {
    const y = bodyY(r, i, origins), part = r.parts[i];
    const k = part === 0 ? 20 - y : y - 19; // layers from the cut, 1 adjacent
    const w = weightAt(k, 4);
    assert.equal(r.bones[i], part);
    assert.equal(r.weights[i], Math.round(w * 255), `part ${part} y ${y}`);
    assert.equal(r.bones2[i], w > 0 ? 1 - part : part, `part ${part} y ${y}`);
    byLayer.set(`${part}:${k}`, r.weights[i]);
  }
  for (let k = 1; k <= 6; k++) assert.equal(byLayer.get(`0:${k}`), byLayer.get(`1:${k}`), `symmetric at ${k}`);
  for (let k = 1; k < 6; k++) assert.ok(byLayer.get(`0:${k}`) >= byLayer.get(`0:${k + 1}`), "monotonic");
  assert.equal(byLayer.get("0:5"), 0, "0 once s ≥ R");
  // caps on the cut blend the same way
  assert.ok(r.caps > 0);
  for (let i = r.count - r.caps; i < r.count; i++) {
    assert.equal(r.weights[i], Math.round(0.5 * 255));
    assert.equal(r.bones2[i], 1 - r.parts[i]);
  }
});

test("without_skin_every_voxel_has_one_bone", () => {
  const { set, origins } = bar();
  for (const r of [Voxels.exposed(set, origins), Voxels.exposed(set)]) {
    assert.deepEqual(Array.from(r.bones), Array.from(r.parts));
    assert.deepEqual(Array.from(r.bones2), Array.from(r.parts));
    assert.ok(r.weights.every((w) => w === 0));
  }
});

test("a_split_gives_the_voxels_below_a_plane_their_own_bone", () => {
  // part 0 the hips, part 1 a leg hanging 30 layers from its pivot; bone 2 is
  // the shin, taking the leg's voxels below y = -9.5 (part cells).
  const origins = [[0, 40, 0], [0, 35, 0]];
  const set = Voxels.create();
  fill(set, origins, [0, 3, 6, 41, 0, 3], (x, y) => (y >= 36 ? 0 : 1));
  const skin = {
    parent: Int16Array.from([-1, 0, 1]), radius: Float32Array.from([0, 2, 3]),
    splits: [{ part: 1, bone: 2, below: -9.5 }],
  };
  const r = Voxels.exposed(set, origins, skin);
  let seen = 0;
  for (let i = 0; i < r.count; i++) {
    if (r.parts[i] !== 1) continue;
    const y = r.positions[3 * i + 1];
    if (y < -9.5) {
      assert.equal(r.bones[i], 2, `leg cell y ${y} is shin`);
      const k = -9 - y; // 1 for the layer just below the plane
      assert.equal(r.weights[i], Math.round(weightAt(k, 3) * 255), `y ${y}`);
      if (k <= 3) { assert.equal(r.bones2[i], 1); seen++; }
    } else {
      assert.equal(r.bones[i], 1, `leg cell y ${y} is thigh`);
      const kKnee = y + 10, kHip = 1 - y; // layers to the shin and to the hips
      const want = Math.max(weightAt(kKnee, 3), weightAt(kHip, 2));
      assert.equal(r.weights[i], Math.round(want * 255), `y ${y}`);
      assert.equal(r.bones2[i], want === 0 ? 1 : kKnee < 4 ? 2 : 0, `y ${y}`);
    }
  }
  assert.ok(seen > 0);
});

test("a_voxel_may_carry_its_own_colour", () => {
  const set = Voxels.create();
  Voxels.put(set, 0, 0, 0, 0, 3, 0, [188, 194, 204]);
  Voxels.put(set, 0, 5, 0, 0, 3, 1, [100, 50, 20]);
  Voxels.put(set, 0, 9, 0, 0, 3, 0);
  const r = Voxels.exposed(set);
  const colour = (x) => {
    for (let i = 0; i < r.count; i++) if (r.positions[3 * i] === x) return Array.from(r.colors.subarray(3 * i, 3 * i + 3));
  };
  assert.deepEqual(colour(0), [188, 194, 204]);
  assert.deepEqual(colour(5), [50, 25, 10], "crushed still darkens");
  assert.deepEqual(colour(9), [240, 238, 225], "without one, the tissue's");
});

test("a_joint_face_with_no_neighbour_shows_tissue", () => {
  // two 5-cell blocks meeting at x = 5; the cell of part 1 right at the joint
  // in the middle is cut away, so part 0 shows its own tissue (red muscle)
  // there, while joint faces that still have a neighbour stay skin
  const o = [[0, 0, 0], [5, 0, 0]];
  const set = Voxels.create();
  fill(set, o, [0, 10, 0, 5, 0, 5], (x) => (x < 5 ? 0 : 1), MUSCLE);
  Voxels.remove(set, 1, 0, 2, 2);
  const r = Voxels.exposed(set, o);
  const open = find(r, 0, 4, 2, 2);
  assert.ok(open >= 0 && !isCap(r, open));
  assert.deepEqual(colourOf(r, open), Voxels.COLORS[MUSCLE]);
  const joint = find(r, 0, 4, 2, 3);
  assert.ok(joint >= 0 && isCap(r, joint));
  assert.deepEqual(colourOf(r, joint), SKIN);
});

// A skin plane 11 × 11 over muscle 5 deep (so no cut face is within the sore
// reach of its middle); `eye` ([tissue, state]) replaces the skin voxel at
// (5, 0, 5), or leaves a hole when null.
const eyePlane = (eye) => {
  const set = Voxels.create();
  for (let x = 0; x < 11; x++) for (let z = 0; z < 11; z++) {
    for (let y = -5; y < 0; y++) Voxels.put(set, 0, x, y, z, 2, 0);
    if (x === 5 && z === 5) { if (eye) Voxels.put(set, 0, x, 0, z, eye[0], eye[1]); } else Voxels.put(set, 0, x, 0, z, 0, 0);
  }
  return Voxels.exposed(set, [[0, 0, 0]], null);
};
const rgbAt = (r, x, y, z) => {
  for (let i = 0; i < r.count; i++) {
    if (r.positions[3 * i] === x && r.positions[3 * i + 1] === y && r.positions[3 * i + 2] === z) return [...r.colors.slice(3 * i, 3 * i + 3)];
  }
  return null;
};

test("an intact eye on the surface does not redden the skin round it", () => {
  for (const t of [Voxels.EYE_LEFT, Voxels.EYE_RIGHT]) {
    const r = eyePlane([t, 0]);
    for (const x of [4, 6]) assert.deepEqual(rgbAt(r, x, 0, 5), Voxels.COLORS[0]);
  }
});

test("a removed eye does", () => {
  const r = eyePlane(null);
  const near = rgbAt(r, 4, 0, 5);
  assert.ok(near[1] < Voxels.COLORS[0][1], `skin beside the hole ${near} is sore`);
});

test("a crushed eye is a wound like any other", () => {
  const r = eyePlane([Voxels.EYE_LEFT, 1]);
  assert.ok(rgbAt(r, 4, 0, 5)[1] < Voxels.COLORS[0][1]);
});

test("eyes have their own colour", () => {
  assert.ok(Voxels.isEye(10) && Voxels.isEye(11) && !Voxels.isEye(0) && !Voxels.isEye(9));
  const r = eyePlane([Voxels.EYE_LEFT, 0]);
  const c = rgbAt(r, 5, 0, 5);
  assert.deepEqual(c, Voxels.COLORS[Voxels.EYE_LEFT]);
  assert.notDeepEqual(c, Voxels.COLORS[0]);
  // a darker shade of the skin, not black: each channel 55–75 % of the skin's
  for (let k = 0; k < 3; k++) assert.ok(c[k] > 0.55 * Voxels.COLORS[0][k] && c[k] < 0.75 * Voxels.COLORS[0][k], String(c));
  // every exposed face is that colour: a lone eye voxel shows nothing else
  const set = Voxels.create();
  Voxels.put(set, 0, 0, 0, 0, Voxels.EYE_RIGHT, 0);
  assert.deepEqual(rgbAt(Voxels.exposed(set), 0, 0, 0), Voxels.COLORS[Voxels.EYE_RIGHT]);
});
