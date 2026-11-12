import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

load(["movement.js", "input.js"]);
const { Input } = window;

test("wasd_maps_to_axes", () => {
  const i = Input.create();
  Input.keyDown(i, "KeyW", 0, false);
  assert.equal(Input.sample(i).fwd, 1);
  Input.keyDown(i, "KeyS", 10, false);
  assert.equal(Input.sample(i).fwd, 0);
  Input.keyUp(i, "KeyW", 20);
  assert.equal(Input.sample(i).fwd, -1);
  Input.keyUp(i, "KeyS", 30);
  Input.keyDown(i, "KeyA", 40, false);
  assert.equal(Input.sample(i).side, -1);
  Input.keyDown(i, "KeyD", 50, false);
  assert.equal(Input.sample(i).side, 0);
  Input.keyUp(i, "KeyA", 60);
  assert.equal(Input.sample(i).side, 1);
});

test("sample_reports_yaw_and_jump", () => {
  const i = Input.create();
  Input.mouse(i, 100, 0, 1);
  Input.keyDown(i, "Space", 0, false);
  const s = Input.sample(i);
  assert.equal(s.jump, true);
  assert.ok(Math.abs(s.yaw - 0.1) < 1e-9);
  Input.keyUp(i, "Space", 5);
  assert.equal(Input.sample(i).jump, false);
});

test("key_repeat_is_not_a_tap", () => {
  const i = Input.create();
  Input.keyDown(i, "KeyW", 0, false);
  for (let t = 30; t < 600; t += 30) Input.keyDown(i, "KeyW", t, true);
  assert.equal(Input.sample(i).boost, null);
  Input.keyUp(i, "KeyW", 600);
  Input.keyDown(i, "KeyW", 650, true);
  assert.equal(Input.sample(i).boost, null);
});

test("double_tap_sets_boost_once", () => {
  const i = Input.create();
  Input.keyDown(i, "KeyW", 0, false);
  Input.keyUp(i, "KeyW", 60);
  Input.keyDown(i, "KeyW", 120, false);
  assert.equal(Input.sample(i).boost, "KeyW");
  assert.equal(Input.sample(i).boost, null);
});

test("release_all_clears_held_keys", () => {
  const i = Input.create();
  Input.keyDown(i, "KeyW", 0, false);
  Input.keyDown(i, "Space", 0, false);
  Input.releaseAll(i);
  const s = Input.sample(i);
  assert.equal(s.fwd, 0);
  assert.equal(s.jump, false);
  // A release arriving afterwards (the key's keyup) is harmless.
  Input.keyUp(i, "KeyW", 100);
  assert.equal(Input.sample(i).fwd, 0);
});

test("pitch_is_clamped", () => {
  const i = Input.create();
  Input.mouse(i, 0, 1e6, 1);
  assert.equal(i.pitch, 1.55);
  Input.mouse(i, 0, -1e9, 1);
  assert.equal(i.pitch, -1.55);
  Input.mouse(i, 0, 500, 2);
  assert.ok(Math.abs(i.pitch - (-1.55 + 1)) < 1e-9);
});

test("v_toggles_camera", () => {
  const i = Input.create();
  assert.equal(i.third, false);
  Input.keyDown(i, "KeyV", 0, false);
  assert.equal(i.third, true);
  Input.keyDown(i, "KeyV", 50, true);
  assert.equal(i.third, true);
  Input.keyDown(i, "KeyV", 100, false);
  assert.equal(i.third, false);
});

test("backquote_toggles_panel", () => {
  const i = Input.create();
  assert.equal(i.panel, false);
  Input.keyDown(i, "Backquote", 0, false);
  assert.equal(i.panel, true);
  Input.keyDown(i, "Backquote", 100, false);
  assert.equal(i.panel, false);
});

test("opening_the_panel_releases_held_keys", () => {
  const i = Input.create();
  Input.keyDown(i, "KeyW", 0, false);
  Input.keyDown(i, "Backquote", 10, false);
  assert.equal(Input.sample(i).fwd, 0);
});

test("j_is_held_for_the_joint_demo_and_moves_nothing", () => {
  const i = Input.create();
  Input.keyDown(i, "KeyJ", 0, false);
  assert.ok(i.held.has("KeyJ"));
  const s = Input.sample(i);
  assert.deepEqual([s.fwd, s.side, s.jump, s.boost], [0, 0, false, null]);
  Input.keyUp(i, "KeyJ", 10);
  assert.ok(!i.held.has("KeyJ"));
  Input.keyDown(i, "KeyJ", 20, false);
  Input.keyDown(i, "Backquote", 30, false); // opening the panel lets go
  assert.ok(!i.held.has("KeyJ"));
});
