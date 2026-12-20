import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";
import { shadowScene } from "./shadow-scene.mjs";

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

test("LOD stays stable between the entry and return thresholds at each scale", () => {
  const r = { arena: { lod: { queue: new Set(), drawId: 0 } } };
  for (const scale of [1, 4]) {
    const c = { ...box([0, 0, 0], [64, 64, 64]), level: 0, lods: [{ count: 3 }, { count: 3 }] };
    const level = d => {
      Render.lodChunks(r, [c], [-d * scale, 0, 0], 540);
      return c.level;
    };
    const fine = scale === 1 ? 0 : 1;
    assert.equal(level(340), fine);
    for (let i = 0; i < 8; i++) assert.equal(level(400), fine + 1);
    assert.equal(level(300), fine + 1);
    assert.equal(level(280), fine);
    assert.equal(level(300), fine);
  }
});

test("lower render budgets never increase the air ray count across the size threshold", t => {
  const before = globalThis.devicePixelRatio;
  t.after(() => { globalThis.devicePixelRatio = before; });
  globalThis.devicePixelRatio = 2;
  const canvas = { clientWidth: 1280, clientHeight: 720 };
  const rays = budget => {
    const div = Render.fit({ canvas, gl: { viewport() {} } }, budget);
    return Math.ceil(canvas.width / div) * Math.ceil(canvas.height / div);
  };
  assert.deepEqual([0, 1, 2].map(rays), [230400, 90000, 57600]);
  globalThis.devicePixelRatio = 1;
  assert.deepEqual([0, 1, 2].map(rays), [230400, 230400, 230400]);
});

test("sun cascades keep off-camera casters on maps without LOD and reuse unchanged caches", () => {
  const behind = { ...box([-1, 1, 1], [1, 3, 2]), vao: "behind" };
  const far = { ...box([25, 0, -30], [26, 1, -29]), vao: "far" };
  const out = { ...box([80, 0, 0], [81, 1, 1]), vao: "out" };
  const { r, draws } = shadowScene([behind, far, out]);
  const draw = () => Render.shadowPass(r, { bodies: [] }, { key: [0, 1, 0], color: [1, 1, 1] }, [0, 0, 0], [0, 0, -1]);
  draw();
  assert.deepEqual(draws.map(d => [d.view, d.vao]), [[0, "behind"], [1, "behind"], [1, "far"]]);
  draws.length = 0;
  draw();
  assert.equal(draws.length, 0);
  r.arena.version++;
  draw();
  assert.equal(draws.length, 3);
});

test("flame faces keep seam crossings and reject nearby chunks outside each face", () => {
  const { r, draws } = shadowScene([
    { ...box([4, -1, -1], [5, 1, 1]), vao: "east" },
    { ...box([4, -1, 4], [5, 1, 5]), vao: "seam" },
    { ...box([30, -1, 0], [31, 1, 1]), vao: "out" },
  ]);
  r.flames.cast = [{ slot: 0, redo: true, light: { p: [0, 0, 0], reach: 24 } }];
  Render.flameShadowPass(r, { bodies: [] });
  assert.deepEqual(draws.map(d => [d.view, d.vao]), [[0, "east"], [0, "seam"], [4, "seam"]]);
});

test("live flame slots restore old moving shadows after inactivity and on reassignment", () => {
  const { r, copies } = shadowScene([]);
  const draw = (redo = false, bodies = []) => {
    r.cube.frame++;
    r.flames.cast = [{ slot: 0, redo, light: { p: [0, 0, 0], reach: 24 } }];
    Render.flameShadowPass(r, { bodies });
    return copies.length;
  };
  assert.equal(draw(true), 1);
  assert.equal(draw(), 1);
  r.bodies.set(1, { count: 1 });
  const body = { id: 1, bones: Mat.identity(), rest: [0, 0, 0] };
  body.bones[12] = 2;
  assert.equal(draw(false, [body]), 1);
  r.flames.cast = [];
  Render.flameShadowPass(r, { bodies: [] });
  assert.equal(draw(), 2);
  assert.equal(draw(), 2);
  r.arena.falling.push({ count: 6, lift: 1 });
  assert.equal(draw(), 2);
  assert.equal(draw(), 3);
  r.arena.falling.length = 0;
  assert.equal(draw(), 4);
  assert.equal(draw(), 4);
  assert.equal(draw(true), 5);
});
