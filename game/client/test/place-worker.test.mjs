// Run the real worker with an explicit timer queue and transferable buffers.
// This small map exercises a tall column, a face spanning cube boundaries
// and multiple keys that contribute to a single cube.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { load } from "./load.mjs";

const { Place, Lod, Render } = load(["mat.js", "sight.js", "noise.js", "lod.js", "render.js"]);
const source = fs.readFileSync(new URL("../place-worker.js", import.meta.url), "utf8");
const plan = [
  "plan 0",
  "field -160000 -2000 -160000 160000 200000 160000",
  "material stone stone ashlar 115 120 140 0 2500",
  "ground 16000 -2000 4000 0 1 stone stone 4000 0",
  "box pole stone 62000 0 2000 66000 144000 4000 4000 48000 2000 0 0",
  "anchor player 58000 0 4000 0",
].join("\n");
const b = Place.build(Place.parse(plan));
const size = Lod.cubeSize(b);

function worker(fetch = undefined) {
  const queue = [], messages = [];
  class WorkerGlobalScope {}
  const self = new WorkerGlobalScope();
  self.postMessage = (msg, transfer = []) => {
    const copy = structuredClone(msg, { transfer });
    if (msg.t === "error") throw Error(msg.message);
    messages.push(copy);
  };
  vm.runInNewContext(source, { WorkerGlobalScope, self, window: { Place, Lod }, fetch, performance, setTimeout: (f) => queue.push(f) });
  return {
    messages,
    post: (data) => self.onmessage({ data }),
    drain() { while (queue.length) queue.shift()(); },
  };
}

function loadAll(lod, sharedQuads = false) {
  const w = worker();
  w.post({ t: "build", id: 1, text: plan, lod, sharedQuads });
  w.drain();
  assert.equal(w.messages.at(-1).digest, b.digest);
  return w.messages.flatMap((m) => m.chunks || []);
}

test("worker cubes match the old split after packing, including UV, bounds, IDs and retained ground", () => {
  const old = loadAll(false);
  assert.equal(size, 64000);
  assert.equal(Lod.cubeSize(Place.flat()), 0);
  assert.ok(old.every((c) => !c.box));
  const expected = Lod.split(old, size).map((m) => ({ ...Place.pack(m), box: m.box, ground: Lod.ground(m, b.groundCount) }));
  const key = (c) => [c.key, ...c.box].join("/");
  const chunks = loadAll(true);
  assert.ok(chunks.length > old.length);
  assert.ok(chunks.some((c) => c.ground));
  assert.deepEqual(new Map(chunks.map((c) => [key(c), c])), new Map(expected.map((c) => [key(c), c])));
});

test("initial and subsequent batches fit both budgets, skipping local edits and admitting a single oversize mesh", () => {
  const queue = [30, 40, 90, 1, 2, 3].map((faces, i) => ({ key: i, faces })), local = new Set();
  const take = () => Place.takeChunks(queue, local, 60, 2).map((c) => c.faces);
  assert.deepEqual(take(), [30]);
  local.add(1);
  assert.deepEqual(take(), [90]);
  assert.deepEqual(take(), [1, 2]);
  assert.deepEqual(take(), [3]);
  assert.deepEqual(take(), []);
});

test("split keys append across frames, and a local remesh supersedes the entire key", () => {
  const queue = loadAll(true).filter((c) => c.key === "0,0"), local = new Set();
  assert.ok(queue.length >= 3);
  const gl = new Proxy({}, { get: () => () => ({}) });
  const r = { gl, arena: { version: 0, chunks: [], moving: [], falling: [] } };
  const take = () => Place.takeChunks(queue, local, 60000, 1);
  Render.setPlace(r, take(), b.plan.materials, b.field, null, { size, groundCount: b.groundCount });
  Render.addChunks(r, take());
  assert.equal(r.arena.chunks.length, 2);
  local.add("0,0");
  Render.updateChunks(r, [{ key: "0,0", faces: 0, index: new Uint32Array(0), pos: new Float32Array(0) }]);
  Render.addChunks(r, take());
  assert.equal(queue.length, 0);
  assert.deepEqual(r.arena.chunks.map((c) => c.count), [0]);
});

test("stopping a worker job leaves no later chunks or completion for that job", () => {
  const w = worker();
  w.post({ t: "build", id: 1, text: plan, lod: true });
  w.post({ t: "stop", id: 1 });
  w.messages.length = 0;
  w.post({ t: "build", id: 2, text: plan, lod: false });
  w.drain();
  assert.ok(w.messages.every((m) => m.id === 2));
  assert.equal(w.messages.at(-1).digest, b.digest);
});

test("negotiated workers omit only the common index prefix, for both plain chunks and cubes", () => {
  for (const lod of [false, true]) {
    const old = loadAll(lod), compact = loadAll(lod, true);
    assert.equal(old.length, compact.length);
    for (const [i, m] of compact.entries()) {
      assert.equal(m.index, null);
      assert.deepEqual({ ...m, index: Place.quadIndices(m.faces) }, old[i]);
    }
  }
});

test("shared quad indices grow in place, survive chunk removal, and leave explicit topology alone", () => {
  const deleted = [], uploads = [];
  let bound, vao;
  const gl = {
    ARRAY_BUFFER: 1, ELEMENT_ARRAY_BUFFER: 2,
    createVertexArray: () => ({}), createBuffer: () => ({}),
    bindVertexArray(v) { vao = v; },
    bindBuffer(target, buffer) {
      bound = buffer;
      if (target === this.ELEMENT_ARRAY_BUFFER) vao.elements = buffer;
    },
    bufferData(target, data) {
      if (target === this.ELEMENT_ARRAY_BUFFER) { bound.data = data; uploads.push(bound); }
    },
    enableVertexAttribArray() {}, vertexAttribPointer() {}, vertexAttribIPointer() {},
    deleteVertexArray() {}, deleteBuffer(v) { deleted.push(v); },
  };
  const r = { gl, arena: { version: 0, chunks: [], moving: [], falling: [] } };
  const chunk = (key, faces) => ({ key, faces, data: new ArrayBuffer(4 * 28 * faces), index: null });
  Render.setPlace(r, [chunk("a", 2)], [], b.field, null);
  Render.addChunks(r, [chunk("b", 1200), chunk("c", 1)]);
  assert.equal(uploads.length, 2);
  assert.equal(uploads[0], uploads[1]);
  const shared = uploads[0];
  for (const c of r.arena.chunks) assert.equal(c.vao.elements, shared);
  assert.deepEqual(r.arena.chunks.map((c) => c.count), [12, 7200, 6]);
  assert.deepEqual([...shared.data.slice(0, 12)], [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
  assert.deepEqual([...shared.data.slice(7194, 7200)], [4796, 4797, 4798, 4796, 4798, 4799]);
  const other = { ...chunk("a", 1), index: new Uint32Array([0, 2, 1]) };
  Render.updateChunks(r, [other]);
  assert.equal(r.arena.chunks[0].count, 3);
  assert.equal(uploads[2].data, other.index);
  Render.setPlace(r, [chunk("new", 3)], [], b.field, null);
  assert.equal(r.arena.chunks[0].vao.elements, shared);
  assert.ok(!deleted.includes(shared));
  assert.ok(deleted.includes(uploads[2]));
});

test("a fight's changes drawn again by the worker match the page's own drawing", () => {
  const mine = Place.build(Place.parse(plan)), w = worker();
  mine.stirred = new Set();
  w.post({ t: "build", id: 7, text: plan, lod: false, sharedQuads: true });
  w.drain();
  const first = mine.groundCount;
  const asks = [
    [[first, 2, 0], [first + 1, Place.GONE, 0]],
    [[first + 1, Place.GONE, 0], [first + 2, 1, 700]],
    [], // (the arena put back)
  ];
  // each answered by itself, then all of them waiting drawn as one
  for (const together of [false, true]) {
    asks.forEach((list, i) => {
      const changes = Place.apply(mine, list), { keys } = Place.redraw(mine, changes);
      const skip = i === 1 ? [first + 2] : [];
      w.post({ t: "redraw", id: 7, seq: i + 1, keys: [...keys], rows: Place.stirrings(mine), skip, loose: [] });
      if (together && i < asks.length - 1) return;
      w.drain();
      const m = w.messages.at(-1);
      assert.deepEqual([m.t, m.id, m.seq], ["redrawn", 7, i + 1]);
      const all = Place.mesh(mine, { keys: new Set(m.keys), skip: new Set(skip), sharedQuads: true }).filter((c) => c.faces).map(Place.pack);
      const by = (list) => new Map(list.map((c) => [c.key, c]));
      assert.ok(m.keys.length > 0);
      assert.deepEqual(by(m.chunks), by(all));
    });
  }
});

test("a place with damage already comes from the worker with it", () => {
  const mine = Place.build(Place.parse(plan)), w = worker();
  const changes = [[mine.groundCount, 2, 0], [mine.groundCount + 1, Place.GONE, 0], [mine.groundCount + 2, 1, 700]];
  Place.apply(mine, changes);
  w.post({ t: "build", id: 8, text: plan, lod: false, sharedQuads: true, changes });
  w.drain();
  const by = (list) => new Map(list.map((c) => [c.key, c]));
  const came = w.messages.filter((m) => m.t === "chunks").flatMap((m) => m.chunks);
  assert.deepEqual(by(came), by(Place.mesh(mine, { sharedQuads: true }).filter((c) => c.faces).map(Place.pack)));
});

test("a build asked by path fetches the plan itself, from where the page has since been put", async () => {
  const w = worker(async () => ({ ok: true, text: async () => plan }));
  w.post({ t: "build", id: 0, path: "/place/yard.txt?h=0", lod: false, sharedQuads: true, focus: null });
  w.post({ t: "focus", id: 0, at: [-150, -150], y: 0 });
  await new Promise((r) => setImmediate(r));
  w.drain();
  assert.deepEqual({ ...w.messages[0] }, { t: "text", id: 0, text: plan });
  assert.equal(w.messages.at(-1).digest, b.digest);
  const by = (list) => new Map(list.map((c) => [c.key, c])), came = w.messages.flatMap((m) => m.chunks || []);
  assert.deepEqual(by(came), by(loadAll(false, true)));
  const mid = (c) => Math.hypot((c.lo[0] + c.hi[0]) / 2 + 150, (c.lo[2] + c.hi[2]) / 2 + 150);
  assert.ok(mid(came[0]) < 60);
});
