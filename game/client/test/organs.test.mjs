import { test } from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

const { Organs, Net, Mortal, Rack, Belt } = load(["net.js", "organs.js", "mortal.js", "rack.js", "belt.js"]);

test("retching_comes_in_waves_from_the_frame", () => {
  const s = Organs.create();
  Organs.take(s, Net.decode("organs\n2 500 6000 0\n1 0 0 0\n").organs, 10000);
  // began at 9500: a wave to 11000, none to 15500, the next from 15500
  assert.ok(Organs.retching(s, 2, 10000));
  assert.ok(!Organs.retching(s, 2, 11100));
  assert.ok(Organs.retching(s, 2, 15600));
  assert.ok(!Organs.retching(s, 1, 10000));
  assert.ok(!Organs.breathless(s, 2));
  Organs.take(s, Net.decode("organs\n1 0 0 300\n").organs, 0);
  assert.ok(Organs.breathless(s, 1));
});

test("spills_are_read_and_drawn", () => {
  const w = Net.decode("wounds\n2 0 2 0 -5 3 0 0 1000 8 1 0 9 30000 0 0 0 0 1\n").wounds.get("2:0");
  assert.equal(w.spilled, true);
  assert.deepEqual(Organs.spills([w], 2), [w]);
  assert.ok(Organs.spillModel().length > 5);
});

test("suffocated_and_retching_are_worded_and_quiet", () => {
  assert.equal(Mortal.cause({ cause: "suffocated", weapon: "-" }), "Suffocated");
  assert.ok(Mortal.quietRefusal("strike: retching") && Mortal.quietRefusal("guard: retching"));
  assert.ok(Mortal.quietRefusal("strike: clashed") && !Mortal.quietRefusal("strike: nonsense"));
});

test("spill_draw_ids_are_clear_of_the_others", () => {
  const taken = new Set([Rack.BAR, Rack.BAR2, Rack.BAR3, Rack.BAR4]);
  for (let p = 0; p < Rack.COUNT; p++) taken.add(Rack.bodyOf(p));
  for (const b of [1, 2]) for (let s = 0; s < Belt.SLOTS; s++) taken.add(Belt.drawId(b, s));
  for (const b of [1, 2]) for (let k = 0; k < 5; k++) assert.ok(!taken.has(920 + 5 * (b - 1) + k));
});
