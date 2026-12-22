// The Wheel's ornaments are applied after the full arena, including the
// ceiling. A saved hole, a bot's path and a shot must still mean the same
// thing as they did on the unadorned floor.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { load } from "./load.mjs";

const { Place } = load(["place.js"]);
const read = name => readFileSync(new URL(`../../models/yard-${name}.txt`, import.meta.url), "utf8");
const wheel = read("wheel") + read("floor");
const bare = Place.build(Place.parse(wheel));
const carved = Place.build(Place.parse(wheel + read("carvings")));

test("ornament keeps all the Wheel's block IDs, spawns and collision geometry", () => {
  assert.deepEqual(carved.blocks.subarray(0, bare.blocks.length), bare.blocks);
  assert.deepEqual(carved.ground, bare.ground);
  assert.deepEqual(carved.cols, bare.cols);
  assert.deepEqual(carved.anchors, bare.anchors);
  assert.ok(carved.plan.materials.length <= 32);
  assert.ok(carved.count > bare.count && carved.count - bare.count <= 3300);
  for (let id = bare.count; id < carved.count; id++) {
    assert.ok(carved.plan.soft.includes(carved.blocks[7 * id + 6]));
  }
  const throughHalo = b => Place.ray(b, [-9.852, 3.3, -45.5], [0, 0, -1], 4);
  assert.equal(throughHalo(carved).at[2], -47.53);
  assert.deepEqual(throughHalo(carved), throughHalo(bare));
});

test("all four portal surrounds leave the full 4 m by 4.5 m door visible", () => {
  for (const part of carved.plan.parts) {
    if (!part.name.startsWith("portal-")) continue;
    const [x0, y0, z0, x1, y1, z1] = part.box;
    const across = Math.abs(x0) < 3000 ? [x0, x1] : [z0, z1];
    assert.ok(y0 >= 7500 || y1 <= 3000 || across[0] >= 2000 || across[1] <= -2000, part.name);
  }
});

const part = id => carved.plan.parts[carved.boxes[carved.owner[id]].part].name;

test("every soft carving has a point inside its own masonry, even across chunks", () => {
  const linked = new Set();
  const supports = {
    vigil: /^ruin-11-shrine(-roof)?$/,
    fallen: /^ruin-3-shrine-roof$/,
    portal: /^keep-1-0-wall$/,
    ionic: /^gallery-col(-base|-cap)?$/,
    stair: /^(cloister-stair-nz|wheel-floor)$/,
  };
  assert.equal(bare.attached, null);
  for (const [host, details] of carved.attached) {
    assert.ok(host < bare.count);
    for (const id of details) {
      assert.ok(id >= bare.count && !linked.has(id));
      linked.add(id);
      const [role, pos] = part(id).split("@");
      assert.match(part(host), supports[role.split("-")[0]]);
      const p = pos.split(",").map(Number);
      for (let k = 0; k < 3; k++) {
        assert.ok(carved.blocks[7 * host + k] <= p[k] && p[k] < carved.blocks[7 * host + k + 3], role);
      }
    }
  }
  assert.equal(linked.size, carved.count - bare.count);
});

test("a crack keeps a fitting, collapse or removal sheds it and repair restores it", () => {
  const key = id => Place.chunkKey(carved, id);
  const [stone, details] = [...carved.attached].find(([host, ids]) => ids.some(id => key(id) !== key(host)));
  const detail = details.find(id => key(id) !== key(stone));
  const draw = changes => {
    const { keys } = Place.redraw(carved, Place.apply(carved, changes));
    assert.ok(keys.has(key(detail)));
    return Place.mesh(carved, { keys }).some(chunk => chunk.block.includes(detail));
  };
  assert.equal(draw([[stone, 1, 0]]), true);
  assert.equal(draw([[stone, Place.GONE, 0]]), false);
  assert.equal(draw([]), true);
  assert.equal(draw([[stone, 1, 180]]), false);
  assert.equal(draw([]), true);
});
