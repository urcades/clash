import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

const { Grid, Place } = load(["grid.js"]);

// Two coincident roofs cross chunk boundaries. The lower material number
// wins a tie, so snow lies on stone, but never on the water-pattern roof.
// The soft leaves extend above both roofs and don't support snow or water.
function place() {
  return Place.build(Place.parse([
    "plan 0",
    "field -2000 -1500 -2000 2000 6000 2000",
    "material ground earth earth 87 92 102 0 1600",
    "material stone stone ashlar 115 120 140 0 2500",
    "material pool stone water 115 120 140 0 2500",
    "material leaves earth grass 35 90 21 0 15",
    "ground 250 -1500 4000 0 1 ground ground 4000 0",
    "box first pool -500 1800 -500 500 2000 500 1000 200 1000 0 0",
    "box second stone -500 1800 -500 500 2000 500 1000 200 1000 0 0",
    "box canopy leaves -500 3000 -500 500 3500 500 1000 500 1000 0 0",
    "soft leaves",
  ].join("\n")));
}

const wet = { ck: 3, col: 0, floor: 0, mat: 0, packed: 0, loose: 0, ice: 0, water: 400, kind: 0, tint: 0, flow: [0, 0, 0, 0] };
const start = { epoch: 1, step: 10, fallen: 1000, cells: [wet], changes: [] };

test("snow takes only the top, water still finds the ground below a roof", () => {
  const b = place(), g = Grid.load(Grid.make(b), start);
  for (const x of [-0.01, 0.01]) for (const z of [-0.01, 0.01]) {
    assert.equal(Grid.snowAt(g, x, 2, z).floor, 2);
    assert.equal(Grid.snowAt(g, x, 0, z), null);
  }
  assert.equal(Grid.snowAt(g, 0.501, 0, 0).floor, 0);
  assert.equal(g.spans.size, 0);
  assert.equal(Grid.waterAt(g, 0, 0, 0).top, 0.004);
  assert.equal(Grid.waterAt(g, 0, 2, 0), null);
  assert.equal(g.spans.size, 1);
  const pool = b.groundCount, stone = pool + 1;
  Grid.placeChanged(g, Place.apply(b, [[stone, Place.GONE, 0]], true));
  assert.equal(g.spans.size, 0);
  assert.equal(Grid.snowAt(g, 0, 2, 0), null);
  Grid.placeChanged(g, Place.apply(b, [[pool, Place.GONE, 0]], true));
  assert.equal(Grid.snowAt(g, 0, 0, 0).floor, 0);
  Grid.placeChanged(g, Place.apply(b, [[stone, 0, 100]], true));
  assert.equal(Grid.snowAt(g, 0, 2, 0).floor, 1.9);
});

test("wear keeps cached heights, and wakes resting liquids as before", () => {
  const b = place(), g = Grid.load(Grid.make(b), start);
  const before = Grid.snowAt(g, 0, 2, 0);
  Grid.waterAt(g, 0, 0, 0);
  const tops = [...g.tops.values()], spans = [...g.spans.values()];
  g.active.clear();
  g.wakeAll = false;
  Grid.placeChanged(g, Place.apply(b, [[b.groundCount, 1, 0]], true));
  assert.equal([...g.tops.values()][0], tops[0]);
  assert.equal([...g.spans.values()][0], spans[0]);
  assert.deepEqual(Grid.snowAt(g, 0, 2, 0), before);
  assert.ok(g.wakeAll && g.active.has(wet.ck));
  Grid.placeChanged(g);
  assert.equal(g.tops.size + g.spans.size, 0);
});

test("the remote grid sends no terrain for a chip, but sends a drop or removal", t => {
  const sent = [];
  globalThis.Worker = class { postMessage(m) { sent.push(structuredClone(m)); } };
  t.after(() => { delete globalThis.Worker; });
  const b = place(), g = Grid.remote(b, "/grid-worker.js");
  Grid.load(g, start);
  Grid.snowAt(g, 0, 2, 0);
  const id = b.groundCount + 1;
  Grid.placeChanged(g, Place.apply(b, [[id, 2, 0]], true));
  assert.ok(g.tops.size);
  assert.equal(sent.at(-1).t, "wake");
  assert.equal(sent.at(-1).blocks, undefined);
  Grid.placeChanged(g, Place.apply(b, [[id, 2, 200]], true));
  assert.equal(sent.at(-1).t, "place");
  assert.equal(sent.at(-1).blocks[7 * id + 4], 1800);
  assert.equal(g.tops.size, 0);
  Grid.placeChanged(g, Place.apply(b, [[id, Place.GONE, 200]], true));
  assert.equal(sent.at(-1).level[id], Place.GONE);
});

test("even an exhausted snow mesh budget processes the nearest chunk", t => {
  const g = Grid.load(Grid.make(place()), start);
  let now = 0;
  t.mock.method(performance, "now", () => (now += 100));
  Grid.snowMesh(g, [1, 0, 1]);
  assert.deepEqual([...g.snowDirty], [0, 1, 2]);
  Grid.snowMesh(g, [-1, 0, -1]);
  assert.deepEqual([...g.snowDirty], [1, 2]);
});
