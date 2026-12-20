import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

const { Lod, Render, Place } = load(["mat.js", "sight.js", "noise.js", "lod.js", "render.js"]);

// Pieces from different columns can share a 64m box. Each has its own
// ground prefix. Use the real coarse mesher with separated blocks on both sides of a cube boundary.
function scene() {
  const b = {
    count: 3, groundCount: 0, level: new Uint8Array(3), drop: new Int32Array(3),
    blocks: new Int32Array([
      8000, 0, 8000, 24000, 16000, 24000, 0,
      40000, 0, 8000, 56000, 16000, 24000, 0,
      72000, 0, 8000, 88000, 16000, 24000, 0,
    ]),
  };
  const size = 64000, index = Lod.index(b, size);
  const coarse = (box, ground, cell) => Lod.coarse(b, box, ground, cell, index, size);
  const gl = new Proxy({}, { get: () => () => ({}) });
  const r = { gl, arena: { chunks: [], moving: [], falling: [], version: 0 } };
  Render.setPlace(r, [], [], [], null, { size, coarse, budget: Infinity });
  const piece = (key, faces = 0) => ({
    key, box: [0, 0, 0, size, size, size], lo: [0, 0, 0], hi: [64, 64, 64],
    index: null, data: new ArrayBuffer(4 * 28 * 5), faces: 5,
    ground: faces ? {
      faces, pos: new Float32Array(12 * faces), uv: new Uint16Array(16 * faces),
      info: new Uint8Array(16 * faces), block: new Uint32Array(4 * faces),
    } : null,
  });
  const draw = (distance = 500, list = r.arena.chunks) => Render.lodChunks(r, list.slice(), [-distance, 0, 0], 540);
  return { b, r, piece, draw };
}

test("streamed pieces share only coarse cells and retain each visible ground prefix", () => {
  const { r, piece, draw } = scene();
  Render.addChunks(r, [piece("a", 1)]);
  draw();
  const [a] = draw();
  assert.ok(a.count > 6);
  Render.addChunks(r, [piece("b", 2), piece("c")]);
  const all = r.arena.chunks;
  assert.deepEqual(draw(), [a, all[1], all[2]]); // still building
  const [b, c] = all.slice(1).map(p => p.lods[0]);
  assert.equal(b.count, c.count + 12);
  assert.deepEqual(draw(), [a, { vao: b.vao, count: 12 }]);
  assert.equal(r.arena.lod.drawn, (a.count + 12) / 3);
  assert.deepEqual(draw(500, [all[2], all[0]]), [c, { vao: a.vao, count: 6 }]);
  assert.deepEqual(draw(500, [all[1]]), [b]);
  assert.deepEqual(draw(5), all); // fine pieces have distinct geometry
});

test("selection groups actual cell sizes even while a coarser level is building", () => {
  const { r, piece, draw } = scene();
  Render.addChunks(r, [piece("a"), piece("b")]);
  const [a, b] = r.arena.chunks;
  draw(2000, [a]);
  draw(500, [b]);
  assert.deepEqual(draw(2000), [a.lods[1], b.lods[0]]);
  assert.deepEqual(draw(2000), [a.lods[1]]);
});

test("edits keep pre-edit cells separate and newly streamed pieces join the current group", () => {
  const { b, r, piece, draw } = scene();
  Render.addChunks(r, [piece("a"), piece("b")]);
  draw();
  const [old] = draw();
  b.level[1] = Place.GONE;
  Render.updateChunks(r, [piece("b")]);
  draw();
  const current = r.arena.chunks[1].lods[0];
  assert.ok(current.count > 0 && current.count < old.count);
  assert.deepEqual(draw(), [old, current]);
  Render.addChunks(r, [piece("c")]);
  draw();
  assert.deepEqual(draw(), [old, current]);
});

test("distinct boxes keep their cells at the same level and edit generation", () => {
  const { r, piece, draw } = scene();
  const next = { ...piece("adjacent"), box: [64000, 0, 0, 128000, 64000, 64000], lo: [64, 0, 0], hi: [128, 64, 64] };
  Render.addChunks(r, [piece("a"), next]);
  draw();
  assert.deepEqual(draw(), r.arena.chunks.map(c => c.lods[0]));
});
