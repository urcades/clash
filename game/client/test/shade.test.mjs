// Stats and builds, slice 1b: a body's look (Voxels.look from its figures)
// shades its own surface; drawing only, and a default body exactly as
// before.
import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

load(["voxels.js"]);
const { Voxels } = window;
const SKIN = 0, MUSCLE = 2, BONE = 3, INTACT = 0;

// A slab of flesh 9 × 9 × 5 with a bump of muscle on top (a belly), a
// notch cut into it (a groove), and a bar of bone one cell under the skin
// along x on the far side (a rib).
function slab() {
  const set = Voxels.create();
  for (let x = -4; x <= 4; x++) for (let y = 0; y < 5; y++) for (let z = -4; z <= 4; z++) {
    if (y === 4 && x === 0 && z <= 0) continue; // the groove
    const outer = x === -4 || x === 4 || y === 0 || y === 4 || z === -4 || z === 4 || (y === 3 && x === 0 && z <= 0);
    const bone = y === 3 && z === 3 && x >= -2 && x <= 2;
    Voxels.put(set, 0, x, y, z, outer ? SKIN : bone ? BONE : MUSCLE, INTACT, null, 0);
  }
  for (let x = -2; x <= -1; x++) for (let z = -3; z <= -2; z++) Voxels.put(set, 0, x, 5, z, SKIN, INTACT, null, 0); // the belly
  return set;
}
const at = (r, x, y, z) => {
  for (let i = 0; i < r.count; i++) {
    const p = r.positions;
    if (p[3 * i] === x && p[3 * i + 1] === y && p[3 * i + 2] === z) return Array.from(r.colors.subarray(3 * i, 3 * i + 3));
  }
  return null;
};
const sum = (c) => c[0] + c[1] + c[2];

test("a_default_body_is_drawn_exactly_as_before", () => {
  assert.equal(Voxels.look(null), null);
  assert.equal(Voxels.look({ frame: 1000, muscle: 1000, fat: 1000, endurance: 1000, speed: 1000, weight: 76705 }), null);
  // frame, endurance and speed alone change nothing drawn
  assert.equal(Voxels.look({ frame: 1200, muscle: 1000, fat: 1000, endurance: 700, speed: 1200 }), null);
  const plain = Voxels.exposed(slab());
  for (const look of [null, undefined, { define: 0, gaunt: 0 }]) {
    assert.deepEqual(Voxels.exposed(slab(), null, null, undefined, look), plain);
  }
});

test("the_look_scales_continuously_with_the_figures", () => {
  const herc = Voxels.look({ muscle: 7200, fat: 500 }), musc = Voxels.look({ muscle: 2000, fat: 500 });
  const ema = Voxels.look({ muscle: 300, fat: 50 }), slight = Voxels.look({ muscle: 600, fat: 500 });
  assert.ok(herc.define > musc.define && musc.define > 0, `${herc.define} ${musc.define}`);
  assert.equal(herc.gaunt, 0);
  assert.ok(ema.gaunt > slight.gaunt && slight.gaunt > 0, `${ema.gaunt} ${slight.gaunt}`);
  assert.ok(Math.abs(ema.gaunt - 1) < 0.01);
  // a little past the default, a little definition
  const near = Voxels.look({ muscle: 1100, fat: 1000 });
  assert.ok(near.define > 0 && near.define < 0.05, `${near.define}`);
});

test("definition_lights_the_bellies_and_darkens_the_grooves_drawing_only", () => {
  const plain = Voxels.exposed(slab()), defined = Voxels.exposed(slab(), null, null, undefined, { define: 1, gaunt: 0 });
  // nothing but the colours changes
  for (const k of ["count", "caps", "parts", "positions", "normals", "ao", "bones", "bones2", "weights", "pushes"]) {
    assert.deepEqual(defined[k], plain[k], k);
  }
  // the belly's top is lit, the groove's floor darkened
  assert.ok(sum(at(defined, -2, 5, -3)) > sum(at(plain, -2, 5, -3)), "belly");
  assert.ok(sum(at(defined, 0, 3, -2)) < sum(at(plain, 0, 3, -2)), "groove");
});

test("a_gaunt_body_shows_the_bone_under_thin_skin", () => {
  const plain = Voxels.exposed(slab()), gaunt = Voxels.exposed(slab(), null, null, undefined, { define: 0, gaunt: 1 });
  // the skin over the rib (z 4, above bone at z 3) goes pale toward bone;
  // the skin of the same face away from it does not
  const over = at(gaunt, 0, 3, 4), off = at(gaunt, 0, 1, 4);
  assert.ok(sum(over) > sum(at(plain, 0, 3, 4)) + 20, `${over}`);
  assert.ok(Math.abs(sum(off) - sum(at(plain, 0, 1, 4))) < 20, `${off}`);
});
