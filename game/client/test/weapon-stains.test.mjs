// The ladder, slice 6: a weapon's stains as plain pairs, and back.
import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

load(["paint.js"]);
const { Paint } = globalThis;

test("a weapon's kept stains round-trip through plain pairs", () => {
  const a = Paint.create({ seed: 1 });
  a.weapons.set(7, new Map([[123456, 2], [123457, 3]]));
  const saved = JSON.parse(JSON.stringify(Paint.weaponStains(a, null)));
  const b = Paint.create({ seed: 2 });
  for (const id of Object.keys(saved)) Paint.keepWeapon(b, Number(id), saved[id]);
  assert.deepEqual([...b.weapons.get(7)], [[123456, 2], [123457, 3]]);
  // (an item with stains of its own keeps them)
  Paint.keepWeapon(b, 7, [[1, 1]]);
  assert.equal(b.weapons.get(7).size, 2);
});
