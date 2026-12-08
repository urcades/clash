import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { load } from "./load.mjs";

load(["movement.js", "camera.js", "mat.js", "rig.js"]);
const { Camera, Rig } = window;
const fixture = JSON.parse(fs.readFileSync(new URL("../../tests/fixtures/poses.json", import.meta.url), "utf8"));
const rig = Rig.build(fixture.anatomy, fixture.voxel_mm);
const ids = rig.parts.map((p) => p.id);
const DEG = Math.PI / 180;
const near = (a, b, eps = 1e-9) => a.every((v, k) => Math.abs(v - b[k]) <= eps);

test("looking_level_or_up_the_eye_is_where_it_was", () => {
  for (const pitch of [0, 0.2, 0.8, 1.55]) for (const yaw of [0, 1, Math.PI]) {
    assert.ok(near(Camera.eyeOffset(pitch, yaw), [0, 0, 0]), `pitch ${pitch} yaw ${yaw}`);
    assert.deepEqual(Camera.firstPersonEye([1, 1.62, -4], pitch, yaw), [1, 1.62, -4]);
  }
});

test("looking_down_60_the_eye_leans_forward_and_down", () => {
  // facing −z (yaw 0) and +z (yaw π): 0.25 m along the heading, 0.05 m down
  assert.ok(near(Camera.eyeOffset(-60 * DEG, 0), [0, -0.05, -0.25]));
  assert.ok(near(Camera.eyeOffset(-60 * DEG, Math.PI), [0, -0.05, 0.25]));
  assert.ok(near(Camera.eyeOffset(-60 * DEG, Math.PI / 2), [-0.25, -0.05, 0]));
  // further down it holds there; between, eased and growing with the pitch
  assert.ok(near(Camera.eyeOffset(-80 * DEG, Math.PI), [0, -0.05, 0.25]));
  let last = 0;
  for (let d = 0; d <= 60; d += 5) {
    const f = Camera.eyeOffset(-d * DEG, Math.PI)[2];
    assert.ok(f >= last - 1e-12, `${d}°: ${f}`);
    last = f;
  }
  assert.ok(Camera.eyeOffset(-5 * DEG, Math.PI)[2] < 0.01, "barely any lean just below level");
  // the tuning values, when the server sends them, replace the defaults
  assert.ok(near(Camera.eyeOffset(-60 * DEG, Math.PI, { down_forward: 0.4, down_drop: 0.1 }), [0, -0.1, 0.4]));
  assert.ok(near(Camera.eyeOffset(-60 * DEG, Math.PI, { fov_deg: 90 }), [0, -0.05, 0.25]));
});

test("the_eye_never_leans_through_a_wall", () => {
  const eye = Camera.firstPersonEye([0, 1.62, 11.6], -70 * DEG, Math.PI, undefined, 11.8);
  assert.equal(eye[2], 11.8);
  assert.ok(Math.abs(eye[1] - 1.57) < 1e-9);
});

test("first_person_hides_exactly_the_head_neck_torso_hips_and_upper_arms", () => {
  const fp = Camera.hidden(ids, { firstPerson: true });
  assert.deepEqual([...fp].map((i) => ids[i]).sort(), ["head", "hips", "neck", "torso", "upper-left-arm", "upper-right-arm"]);
  // the forearms, hands, fingers, legs and feet are drawn
  for (const id of ["lower-right-arm", "right-hand", "right-fingers", "left-hand", "left-leg", "right-foot"]) assert.ok(!fp.has(ids.indexOf(id)), id);
  assert.equal(Camera.hidden(ids, { firstPerson: false }).size, 0, "third person hides nothing");
  assert.equal(Camera.hidden(ids).size, 0);
});
