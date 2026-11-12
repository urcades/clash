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
