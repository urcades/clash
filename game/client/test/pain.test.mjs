import { test } from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

const { Pain, Net, SoundEvents, Feet, Mortal, Panel } = load(["net.js", "pain.js", "sound-events.js", "feet.js", "mortal.js", "panel.js"]);

const frame = (line) => Net.decode(`pain\n${line}\n`).pain;

test("the_pain_frame_is_read_and_fades", () => {
  const s = Pain.create();
  Pain.take(s, frame("2 800 833 0 0 0 1000"), 0);
  assert.equal(Pain.level(s, 2, 0), 800);
  assert.equal(Math.round(Pain.level(s, 2, 8000)), 400);
  assert.ok(Pain.wear(s, 2, 0) > 0.8);
  assert.equal(Pain.wear(s, 1, 0), 0, "unknown: none");
});

test("grit_raises_the_threshold", () => {
  const s = Pain.create();
  Pain.take(s, frame("1 500 0 0 0 0 2000"), 0);
  assert.equal(Pain.wear(s, 1, 0), 0);
  Pain.take(s, frame("1 500 0 0 0 0 1000"), 0);
  assert.ok(Pain.wear(s, 1, 0) > 0);
});

test("a_flinch_is_seen_once_and_a_surge_holds_wear_then_crashes", () => {
  const s = Pain.create();
  Pain.take(s, frame("2 900 1000 400 6000 8000 1000"), 0);
  assert.deepEqual(Pain.flinches(s), [2]);
  assert.deepEqual(Pain.flinches(s), []);
  assert.ok(Pain.surging(s, 2, 1000));
  assert.equal(Pain.wear(s, 2, 1000), 0, "held off while it surges");
  assert.equal(Pain.strain(s, 2, 1000, 1000), 1, "a racing heart");
  assert.equal(Pain.pace(s, 2, 1000), 1.15);
  assert.deepEqual(Pain.crashes(s, 1000), []);
  assert.deepEqual(Pain.crashes(s, 6500), [2]);
  assert.deepEqual(Pain.crashes(s, 7000), [], "once");
  assert.ok(Pain.crashing(s, 2, 7000));
});

test("wear_slows_recovery_and_shakes", () => {
  const held = { def: { recovery_ms: 400 } };
  assert.equal(Pain.tired(held, 0), held);
  assert.equal(Pain.tired(held, 1).def.recovery_ms, 600);
  assert.equal(Pain.shake(1, 0), 0);
  assert.notEqual(Pain.shake(1.01, 1), 0);
});

test("pain_replaces_the_stand_ins", () => {
  // the sound's strain: with pain told, the voxels lost do not count
  assert.equal(SoundEvents.strainOf({ lost: 0.9, pain: 0.1 }), 0.1);
  assert.ok(SoundEvents.strainOf({ lost: 0.9 }) > 0.1, "without pain, as before");
  // the clone's hurt: its pain and blood
  assert.equal(Feet.hurt({ caps: 255, pain: 300, bloodPm: 1000 }).hurt, 300);
  assert.equal(Feet.hurt({ caps: 255, pain: 0, bloodPm: 500 }).hurt, 800);
});

test("a_flinch_refusal_is_quiet_and_the_menu_lines", () => {
  assert.ok(Mortal.quietRefusal("strike: flinched"));
  assert.equal(Panel.painLine(1, "600"), "pain 1 600");
  assert.equal(Panel.surgeLine(2), "surge 2");
  assert.equal(Panel.gritLine(2, "9000"), "grit 2 3000");
});
