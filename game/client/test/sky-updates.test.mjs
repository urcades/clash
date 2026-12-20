import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

const { Place, Render, Sky } = load(["sky.js", "mat.js", "sight.js", "noise.js", "render.js"]);
function arena() {
  return Place.build(Place.parse(`
    plan 0
    field -4000 -1000 -3000 4000 16000 3000
    material stone stone ashlar 120 130 140 0 2400
    material leaves timber grass 10 100 30 0 700
    soft leaves
    ground 500 -1000 4000 0 1 stone stone 4000 0
    box lintel stone -1500 2000 -250 1500 2500 250 3000 500 500 0 0
    box tree leaves -500 3000 -500 500 4000 500 1000 1000 1000 0 0
    box roof stone -250 4500 -500 250 5000 500 500 500 1000 0 0
    box edge stone 3125 500 2375 4125 750 3375 1000 250 1000 0 0
  `));
}

test("local sky updates agree with complete rasterization through damage, motion and reset", () => {
  const b = arena(), m = Sky.map(b), patches = [];
  const lintel = b.groundCount, tree = lintel + 1, roof = tree + 1, edge = roof + 1;
  const box = [-1.5, -0.5, 1.5, 0.5];
  function check(box) {
    const full = Sky.map(b), changed = full.top.some((v, i) => v !== m.top[i]);
    const version = m.version, n = patches.length;
    assert.equal(Sky.touch(m, b, box, patches), changed);
    assert.deepEqual(m.top, full.top);
    assert.equal(m.version, version + Number(changed));
    assert.equal(patches.length, n + Number(changed));
  }
  check([-30, -30, -20, -20]);
  Place.apply(b, [[lintel, 1, 0]], true);
  check(box); // cosmetic chip
  Place.setOff(b, [roof], true);
  check(box);
  assert.equal(Sky.topAt(m, 0, 0), 4); // soft canopy omitted from collision columns
  Place.apply(b, [[tree, Place.GONE, 0]], true);
  check(box);
  Place.raise(b, [lintel], 1800);
  check(box);
  Place.raise(b, [lintel], 0);
  Place.apply(b, [[lintel, 1, 700]], true);
  check(box);
  Place.setOff(b, [roof], false);
  check(box);
  Place.apply(b, [[edge, Place.GONE, 0]], true);
  check([3.125, 2.375, 4.125, 3.375]);
  Place.apply(b, [[0, Place.GONE, 0]], true);
  check([-4, -3, -3.5, -2.5]);
  assert.equal(Sky.topAt(m, -4, -3), Sky.LOW);
  Place.apply(b, []);
  check([-4, -3, 4, 3]);
  assert.deepEqual(m.top, Sky.map(arena()).top);
});

test("sky texture patches use the original row stride and a full upload after a map or version change", () => {
  let pixels, stride = 0, width, whole = 0, patched = 0;
  const gl = {
    UNPACK_ROW_LENGTH: 1, UNPACK_ALIGNMENT: 2,
    bindTexture() {},
    pixelStorei(key, value) { if (key === this.UNPACK_ROW_LENGTH) stride = value; },
    texImage2D(target, level, internal, w, h, border, format, type, data) {
      whole++;
      width = w;
      pixels = data.slice();
    },
    texSubImage2D(target, level, x, y, w, h, format, type, data, offset) {
      assert.equal(stride, width);
      patched += w * h;
      for (let j = 0; j < h; j++) {
        const i = offset + j * stride;
        pixels.set(data.subarray(i, i + w), x + (y + j) * width);
      }
    },
  };
  const r = { gl, sky: {} }, b = arena(), m = Sky.map(b), patches = [];
  Render.setSkyMap(r, m);
  Place.apply(b, [[0, Place.GONE, 0], [b.count - 1, Place.GONE, 0]]);
  Sky.touch(m, b, [-4, -3, -3.5, -2.5], patches);
  Sky.touch(m, b, [3.125, 2.375, 4.125, 3.375], patches);
  Render.setSkyMap(r, m, patches);
  assert.equal(whole, 1);
  assert.ok(patched > 0 && patched < m.top.length / 4);
  assert.equal(stride, 0);
  assert.deepEqual(pixels, Sky.map(b).top);
  // A missed upload must force a complete refresh.
  Place.apply(b, []);
  Sky.touch(m, b, [-4, -3, -3.5, -2.5]);
  const last = [];
  Sky.touch(m, b, [3.125, 2.375, 4.125, 3.375], last);
  Render.setSkyMap(r, m, last);
  assert.equal(whole, 2);
  assert.deepEqual(pixels, Sky.map(b).top);
  const fresh = Sky.map(b);
  Render.setSkyMap(r, fresh, []);
  assert.equal(whole, 3);
  Render.setSkyMap(r, null);
  Render.setSkyMap(r, fresh, []);
  assert.equal(whole, 4);
  const burst = [];
  for (let i = 0; i < 33; i++) {
    Place.setOff(b, [b.count - 1], i % 2 === 0);
    Sky.touch(fresh, b, [3.125, 2.375, 4.125, 3.375], burst);
  }
  Render.setSkyMap(r, fresh, burst);
  assert.equal(whole, 5);
  assert.deepEqual(pixels, Sky.map(b).top);
  Place.setOff(b, [b.count - 1], false);
  const retry = [];
  Sky.touch(fresh, b, [3.125, 2.375, 4.125, 3.375], retry);
  gl.texSubImage2D = () => { throw Error("mock upload failure"); };
  assert.throws(() => Render.setSkyMap(r, fresh, retry), /mock upload failure/);
  assert.equal(stride, 0);
});
