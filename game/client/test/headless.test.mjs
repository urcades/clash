// Performance pass, slice 1: the bots' host draws nothing, so it finds which
// voxels show (for paint) by Voxels.shownIndex, not Voxels.exposed. The two
// must agree voxel for voxel: main.js's instanceMap over exposed's output is
// what the page with a screen uses.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { load } from "./load.mjs";

load(["mat.js", "rig.js", "voxels.js", "net.js"]);
const { Rig, Voxels, Net } = window;

// main.js's instanceMap: each voxel of `set` (its order) → its index among
// exposed's shown voxels, −1 for none.
function instanceMap(set, exposed) {
  const index = new Map();
  let k = 0;
  const key = (part, x, y, z) => ((part * 256 + x + 128) * 256 + y + 128) * 256 + z + 128;
  for (const v of set.voxels.values()) index.set(key(v.part, v.x, v.y, v.z), k++);
  const out = new Int32Array(k).fill(-1), p = exposed.positions;
  for (let i = 0; i < exposed.count - exposed.caps; i++) {
    const at = index.get(key(exposed.parts[i], p[3 * i], p[3 * i + 1], p[3 * i + 2]));
    if (at !== undefined) out[at] = i;
  }
  return out;
}

const fixture = JSON.parse(fs.readFileSync(new URL("../../tests/fixtures/poses.json", import.meta.url), "utf8"));
const rig = Rig.build(fixture.anatomy, fixture.voxel_mm);
const skin = Rig.skin(rig, fixture.voxel_mm);
const origins = Voxels.origins(fixture.anatomy, fixture.voxel_mm);
function body() {
  const bytes = fs.readFileSync(new URL("./fixtures/clone.bin", import.meta.url));
  const msg = Net.decode(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  const set = Voxels.create();
  for (const v of msg.voxels) Voxels.put(set, v.part, v.x, v.y, v.z, v.tissue, v.state, null, v.mark);
  return { set, voxels: msg.voxels };
}

test("the_headless_host_finds_the_same_shown_voxels_as_the_drawn_page", () => {
  const { set, voxels } = body();
  const same = (label) => {
    for (const o of [origins, null]) {
      set.dirty = true;
      const want = instanceMap(set, Voxels.exposed(set, o, o ? skin : null));
      assert.equal(set.dirty, false);
      set.dirty = true;
      const got = Voxels.shownIndex(set, o);
      assert.equal(set.dirty, false, "cleared, as exposed clears it");
      assert.deepEqual(Array.from(got), Array.from(want), `${label}, origins ${o ? "given" : "none"}`);
      assert.ok(got.some((i) => i >= 0) && got.some((i) => i < 0));
    }
  };
  same("whole");
  // a cut through a forearm, a hole into the chest, a finger gone, crushed skin
  let k = 0;
  for (const v of voxels) {
    if (v.part === 5 && v.y === -5) Voxels.remove(set, v.part, v.x, v.y, v.z);
    if (v.part === 2 && Math.abs(v.x) <= 2 && Math.abs(v.y) <= 2 && v.z > 0) Voxels.remove(set, v.part, v.x, v.y, v.z);
    if (v.part === 2 && v.y === 3 && k++ % 2) Voxels.put(set, v.part, v.x, v.y, v.z, v.tissue, 1, null, 0);
  }
  for (const v of voxels) if (v.part === 9) { Voxels.remove(set, v.part, v.x, v.y, v.z); break; }
  same("wounded");
});

test("shown_index_throws_where_exposed_throws", () => {
  const set = Voxels.create();
  Voxels.put(set, 0, 0, 0, 0, 0, 0);
  Voxels.put(set, 40, 0, 0, 0, 0, 0);
  assert.throws(() => Voxels.exposed(set, [[0, 0, 0]], null));
  assert.throws(() => Voxels.shownIndex(set, [[0, 0, 0]]));
  assert.deepEqual(Array.from(Voxels.shownIndex(Voxels.create(), origins)), []);
});
