// Hazards, slice 3: fire in the browser (Fire): the `fire` frame read, a
// body by a fire, the smoke at a head, the points drawn; the torches and
// pots on their places (Rack); a charred voxel drawn dark (Voxels).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { load } from "./load.mjs";

load(["place.js", "net.js", "fire.js", "wind.js", "rack.js"]);
const { Place, Net, Fire, Wind, Rack } = window;
const PLAN = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "../../models/place.txt"), "utf8");
const arena = Place.build(Place.parse(PLAN));

test("the fire frame: blocks, smoke, things and bodies", () => {
  const msg = Net.decode("fire\nb 60000 700 1 0\nb 60001 120 0 300\ns 2 450\ni 4194304 1 1000\no 1 3 1 120\n");
  assert.equal(msg.type, "fire");
  assert.deepEqual(msg.blocks.get(60000), { heat: 700, lit: true, oil: 0 });
  assert.deepEqual(msg.blocks.get(60001), { heat: 120, lit: false, oil: 300 });
  assert.equal(msg.smoke.get(2), 450);
  assert.deepEqual(msg.items.get(4194304), { lit: true, heat: 1000 });
  assert.deepEqual(msg.bodies.get(1), { aflame: 3, oiled: true, metal: 120 });
  assert.deepEqual(Net.decode("lit\n1 arrow 2097160"), { type: "lit", body: 1, what: "arrow", item: 2097160 });
  assert.deepEqual(Net.decode("lit\n2 torch"), { type: "lit", body: 2, what: "torch", item: null });
  assert.equal(Net.decode("lit\n2 bonfire"), null);
});

test("a body by a burning block is near it; the smoke is its room's", () => {
  const F = Fire.make();
  // a block of the keep's bridge deck (any block will do: its box is the rule)
  const id = arena.groundCount + 10;
  const o = 7 * id, box = Array.from(arena.blocks.slice(o, o + 6), (v) => v / 1000);
  Fire.set(F, { blocks: new Map([[id, { heat: 700, lit: true, oil: 0 }]]), smoke: new Map(), items: new Map(), bodies: new Map() });
  const top = [(box[0] + box[3]) / 2, box[4] + 0.5, (box[2] + box[5]) / 2];
  assert.ok(Fire.near(F, arena, top, 1.5) !== null);
  assert.equal(Fire.near(F, arena, [top[0] + 10, top[1], top[2]], 1.5), null);
  assert.equal(Fire.burning(F, arena).length, 1);
  // an unlit block with oil is not burning
  Fire.set(F, { blocks: new Map([[id, { heat: 100, lit: false, oil: 500 }]]), smoke: new Map(), items: new Map(), bodies: new Map() });
  assert.equal(Fire.near(F, arena, top, 1.5), null);
  // the tower's first floor's smoke
  const t1 = arena.plan.rooms.findIndex((r) => r.name === "tower-1");
  assert.ok(t1 >= 0);
  const r = arena.plan.rooms[t1].box, mid = [(r[0] + r[3]) / 2000, (r[1] + r[4]) / 2000, (r[2] + r[5]) / 2000];
  Fire.set(F, { blocks: new Map(), smoke: new Map([[t1, 600]]), items: new Map(), bodies: new Map() });
  assert.equal(Fire.room(arena, mid), t1);
  assert.equal(Fire.smokeAt(F, arena, mid), 0.6);
  assert.equal(Fire.smokeAt(F, arena, [0, 1.6, -20]), 0, "in the open, none");
  assert.ok(Fire.tint(F, arena, mid)[3] > 0.5, "thick smoke hazes the screen");
  const pts = Fire.points(F, arena, 1.5, [{ p: [0, 1, 0], size: 0.3 }]);
  // (fix 7: a torch's flame is a few dozen small rising voxels, no glow)
  assert.ok(pts.flames.count >= 20 && pts.flames.count <= 64, `${pts.flames.count} voxels at the torch`);
  for (let i = 0; i < pts.flames.count; i++) {
    assert.equal(pts.flames.data[6 * i + 4], 0, "each a flame");
    assert.ok(pts.flames.data[6 * i + 3] >= 0.008 && pts.flames.data[6 * i + 3] <= 0.07, "voxel-sized");
  }
  assert.ok(pts.smoke.count >= 2);
});

test("smoke and flames spend wind (one rule for both bodies)", () => {
  const k = { ...Wind.DEFAULTS };
  const a = Wind.create(), b = Wind.create();
  Wind.step(a, 1000, {}, 0, k);
  Wind.step(b, 1000, { smoky: true }, 0, k);
  assert.ok(b.wind < a.wind, `${b.wind} < ${a.wind}`);
  const c = Wind.create();
  Wind.step(c, 1000, { aflame: true }, 0, k);
  assert.ok(c.wind < b.wind, "flames take more than smoke");
  assert.equal(Wind.knob(k, "wind.smoke_per_s", 40000), true);
  assert.equal(k.smoke_per_s, 40);
});

test("the torches and the oil pots stand on places 38..47, at their anchors", () => {
  Rack.setPlace(arena);
  // (weapons, batch 2: the third row's ten after them, 48..57)
  assert.equal(Rack.COUNT, 80); // (firearms, slice 1: and the guns' 58, 59; slice 3: 60..63)
  assert.equal(Rack.isFire(48), false);
  const spawn = Rack.SPAWN();
  assert.deepEqual(spawn.get(38), { item: 1 << 22, weapon: "torch" });
  assert.deepEqual(spawn.get(47), { item: (1 << 22) + 9, weapon: "oil-pot" });
  const places = Rack.places();
  const keepN = places.find((p) => p.place === 38), a = arena.plan.anchors.get("torch-keep-n");
  assert.deepEqual(keepN.pos, [a[0] / 1000, a[1] / 1000, a[2] / 1000]);
  // reached standing under it, not from the floor below the tower's shelves
  const shelf = places.find((p) => p.place === 42);
  const under = [shelf.pos[0] - 0.8, shelf.pos[1] - 1.2, shelf.pos[2]];
  const near = Rack.nearest(under, -Math.PI / 2, spawn, []);
  assert.ok(near && near.place >= 42, JSON.stringify(near));
  const below = [under[0], under[1] - 4, under[2]];
  const far = Rack.nearest(below, -Math.PI / 2, spawn, []);
  assert.ok(!far || far.place < 42, JSON.stringify(far));
  assert.equal(new Set(Array.from({ length: 10 }, (_, i) => Rack.bodyOf(38 + i))).size, 10);
  assert.equal(Rack.bodyOf(38), 170);
  assert.equal(Rack.errorKind("light: no fire in reach"), "swap");
  assert.equal(Rack.errorKind("heat: slow down"), "hidden");
});
