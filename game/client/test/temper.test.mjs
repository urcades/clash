// The ladder, slice 4: the clone's temper in the ring and the openings it
// presses on (Feet.temper; Blade.seen's healing, staggered, blinded).
import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

load(["rack.js", "wind.js", "mind.js", "bout.js", "feet.js", "blade.js"]);
const { Feet, Blade } = globalThis;

const even = { mine: { frame: 600, muscle: 600 }, yours: { frame: 600, muscle: 600 }, reach: [1, 1], suit: [0, 0], hurt: 0, wind: 1 };

test("an even fight leaves its boldness as told", () => {
  assert.equal(Feet.temper(0.4, even), 0.4);
});

test("bigger, longer and better armoured it is bolder; hurt or winded, less", () => {
  const big = Feet.temper(0.4, { ...even, mine: { frame: 900, muscle: 900 }, reach: [1.4, 1], suit: [8, 0] });
  assert.ok(big > 0.75, `big ${big}`);
  const hurt = Feet.temper(0.4, { ...even, hurt: 800, wind: 0.2 });
  assert.ok(hurt < 0.05, `hurt ${hurt}`);
  assert.ok(Feet.temper(0.4, { ...even, yours: { frame: 1000, muscle: 1200 } }) < 0.4);
});

test("the player's openings count as weakenings", () => {
  const view = { self: { pos: [0, 0, 2], yaw: Math.PI }, other: { pos: [0, 0, 0], yaw: 0, hands: { armed: true, hand: "right" }, look: {} } };
  const base = Blade.weakness(Blade.seen(view));
  for (const k of ["healing", "staggered", "blinded"]) {
    const v = { ...view, other: { ...view.other, look: { [k]: true } } };
    assert.equal(Blade.weakness(Blade.seen(v)), base + 1, k);
  }
});
