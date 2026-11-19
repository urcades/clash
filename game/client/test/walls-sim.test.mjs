// Walls and floor (the force model, slice 5) in the headless duel: the
// clone fights on by a wall, its swings stopped there, and on open floor
// nothing changes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { simulate } from "../tools/duel-sim.mjs";

test("in the corner the clone's spear is stopped by the walls and it fights on", () => {
  const r = simulate({ loadout: "spear", scenario: "corner", seed: 1, seconds: 30 });
  assert.ok(r.walls.swingStops > 0, JSON.stringify(r.walls));
  assert.ok(r.blowsPerMin >= 15, `${r.blowsPerMin}`);
  assert.ok(r.landed > 0);
});

test("on open floor no swing meets a wall", () => {
  for (const scenario of ["circling", "runaway"]) {
    const r = simulate({ loadout: "sword+round", scenario, seed: 1, seconds: 30 });
    assert.equal(r.walls.swingStops + r.walls.wallMet, 0, scenario);
  }
});
