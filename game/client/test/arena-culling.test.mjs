import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

const { Render, Mat } = load(["mat.js", "sight.js", "noise.js", "render.js"]);
const box = (lo, hi) => ({ count: 6, lo, hi });

test("static chunks are rejected only wholly outside a clip plane", () => {
  const planes = Render.viewPlanes(Mat.identity());
  for (let axis = 0; axis < 3; axis++) for (const side of [-1, 1]) {
    const at = (distance) => {
      const lo = [-2, -2, -2], hi = [2, 2, 2];
      if (side < 0) hi[axis] = -distance;
      else lo[axis] = distance;
      return box(lo, hi);
    };
    const crossing = at(0.5), touching = at(1), close = at(1.000001);
    assert.deepEqual(Render.visibleChunks([crossing, touching, close, at(1.01)], planes), [crossing, touching, close]);
  }
});

test("camera turns and zoom recompute the list without changing the arena or retaining old chunks", () => {
  const eye = [5, 2, 1];
  const planes = (sign, fov) => Render.viewPlanes(Mat.multiply(
    Mat.perspective(fov, 1, 0.05, 100),
    Mat.lookAt(eye, [5 + sign, 2, 1], [0, 1, 0]),
  ));
  const left = box([0, 1, 0], [1, 3, 2]);
  const right = box([9, 1, 0], [10, 3, 2]);
  const side = box([9, 1, 4], [10, 3, 5]);
  const surrounding = box([-10, -10, -10], [10, 10, 10]);
  const noBounds = { count: 3 };
  const chunks = Object.freeze([left, right, side, surrounding, { count: 0 }, noBounds]);
  const out = [];
  assert.equal(Render.visibleChunks(chunks, planes(1, Math.PI / 2), out), out);
  assert.deepEqual(out, [right, side, surrounding, noBounds]);
  Render.visibleChunks(chunks, planes(1, Math.PI / 4), out);
  assert.deepEqual(out, [right, surrounding, noBounds]);
  Render.visibleChunks(chunks, planes(-1, Math.PI / 2), out);
  assert.deepEqual(out, [left, surrounding, noBounds]);
});

test("perspective clipping keeps boxes crossing near and far, including boxes containing the camera", () => {
  const planes = Render.viewPlanes(Mat.perspective(Math.PI / 2, 16 / 9, 0.05, 100));
  const onZ = (z0, z1) => box([-1, -1, z0], [1, 1, z1]);
  const near = onZ(-0.06, 1), far = onZ(-110, -99);
  assert.deepEqual(Render.visibleChunks([near, far, onZ(1, 3), onZ(-120, -101)], planes), [near, far]);
});
