import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

const { Net, Gun, Dm } = load(["net.js", "gun.js", "dm.js"]);

test("ammo commits preserve unrelated rounds and reconcile confirmed and spent flights", () => {
  const { arrows } = Net.decode("floor\narrows\n0 71 9 0\n0 72 9 1\n0 73 9 2\n");
  const flying = new Map([[71, { round: true }], [72, { round: true }]]);
  const delta = Net.decode("arrows~\narrows\n1 71 1\n-1 72\n");
  assert.equal(delta.type, "ammo");
  Gun.applyAmmo(arrows, flying, delta);
  assert.equal(flying.get(71).confirmed, true);
  assert.equal(flying.has(72), false);
  assert.deepEqual([...arrows], [[71, { kind: "flying", by: 1 }], [73, { kind: "quiver", bow: 9, slot: 2 }]]);
  Gun.applyAmmo(arrows, flying, Net.decode("arrows~\narrows\n3 71 2 4 1 2 3 0 0 1000\n"));
  assert.equal(flying.size, 0);
  assert.equal(arrows.get(71).kind, "lodged");
});

test("a rejected round cannot erase the rest of a burst or another player's tracer", () => {
  const flying = new Map([[1, { round: true }], [2, { round: true }], [3, { round: true, ghost: true }], [4, { round: true, confirmed: true }]]);
  for (const id of [2, 3, 4]) Gun.refused(flying, `fire: body 1: round ${id}: too soon`);
  assert.deepEqual([...flying.keys()], [1, 3, 4]);
});

test("interpolation ignores one late packet but adapts to repeated jitter", () => {
  const tr = Dm.track();
  for (let i = 0; i < 15; i++) Dm.push(tr, 33 * i, { pos: [0, 0, 0], yaw: 0 }, 33 * i);
  tr.need.push(120);
  Dm.at(tr, 600, 100, 40);
  assert.equal(tr.lag, 40);
  tr.need.push(120);
  Dm.at(tr, 700, 100, 40);
  assert.equal(tr.lag, 50);
});
