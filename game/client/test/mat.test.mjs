import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

load(["mat.js"]);
const { Mat } = window;
const near = (a, b, eps = 1e-5) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < eps, `${a} vs ${b}`));
const IDENTITY = Array.from(Mat.identity());

test("look_at_maps_the_target_down_minus_z", () => {
  near(Mat.transformPoint(Mat.lookAt([0, 0, 5], [0, 0, 0], [0, 1, 0]), [0, 0, 0]), [0, 0, -5]);
});

test("perspective_maps_near_and_far_to_clip_depth", () => {
  const p = Mat.perspective(1, 1.5, 0.1, 100);
  near([Mat.transformPoint(p, [0, 0, -0.1])[2]], [-1]);
  near([Mat.transformPoint(p, [0, 0, -100])[2]], [1], 1e-4);
});

test("invert_gives_the_identity", () => {
  const rigid = Mat.multiply(Mat.multiply(Mat.translate(1, -2, 3), Mat.rotateY(0.7)), Mat.rotateX(0.3));
  near(Array.from(Mat.multiply(rigid, Mat.invert(rigid))), IDENTITY);
  const persp = Mat.perspective(1.1, 1.6, 0.1, 100);
  near(Array.from(Mat.multiply(persp, Mat.invert(persp))), IDENTITY);
  assert.equal(Mat.invert(new Float32Array(16)), null);
});

test("multiply_applies_the_right_operand_first", () => {
  const m = Mat.multiply(Mat.translate(10, 0, 0), Mat.rotateZ(Math.PI / 2));
  near(Mat.transformPoint(m, [1, 0, 0]), [10, 1, 0]);
});
