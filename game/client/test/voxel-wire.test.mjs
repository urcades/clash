import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

const { Net, Voxels } = load(["net.js", "voxels.js"]);
const base = (1n << 60n) + 15n;
const item = 0x87654321;
const u16 = n => [n & 255, (n >>> 8) & 255];
const u32 = n => [...u16(n), ...u16(n >>> 16)];
const u64 = n => [...u32(Number(n & 0xffffffffn)), ...u32(Number(n >> 32n))];
const frame = (kind, count, ...payload) =>
  new Uint8Array([kind, ...u32(item), ...u32(count), ...payload.flat()]).buffer;
const columns = rows => rows.length ? rows[0].flatMap((_, k) => rows.map(row => row[k])) : [];
const v = n => [...u16(-32768 + n), ...u16(32767 - n), ...u16(-513), n, 2, 3, 4, 5, 6, 7, 251, 9];
const snapshot = (keys, epoch = base) => frame(136, keys.length, u64(epoch),
  columns(keys.map((key, i) => [...v(i), ...u16(key - i)])));
const patch = (rows, before = base, epoch = before + 1n) =>
  frame(9, rows.length, u64(before), u64(epoch), rows.flat());
const remove = key => [...u16(key), 0];
const replace = (key, n) => [...u16(key), 1, ...v(n)];

test("byte columns preserve signed coordinates, removals and legacy item attributes", () => {
  const voxels = [[3, 254, 5, 128, 3, 0, 9], [4, 1, 2, 3, 0, 255, 2], [0, 127, 128, 250, 2, 1, 5]];
  for (const [kind, rows] of [[1, voxels], [2, voxels], [5, [v(1), v(2), v(3)]]]) {
    const ordinary = Net.decode(frame(kind, rows.length, rows.flat()));
    assert.ok(ordinary);
    assert.deepEqual(Net.decode(frame(128 + kind, rows.length, columns(rows))), ordinary);
    assert.deepEqual(Net.decode(frame(128 + kind, 0)), Net.decode(frame(kind, 0)));
  }
});

test("a body takes its decoded snapshot once, preserving replacement order and marks", () => {
  const rows = [[3, 254, 5, 128, 3, 0, 9], [255, 127, 128, 250, 2, 1, 5], [3, 254, 5, 128, 1, 2, 7]];
  for (const kind of [1, 129]) {
    const data = frame(kind, rows.length, kind === 1 ? rows.flat() : columns(rows));
    const { voxels } = Net.decode(data);
    const set = Voxels.takeSnapshot(voxels);
    const reference = Voxels.create();
    for (const v of voxels) Voxels.put(reference, v.part, v.x, v.y, v.z, v.tissue, v.state, null, v.mark);
    assert.deepEqual([...set.voxels], [...reference.voxels]);
    assert.equal(set.dirty, true);
    assert.equal(set.voxels.get(Voxels.key(3, -2, 5, -128)), voxels[2]);

    // A respawn or reconnect starts with fresh cells even if the data are identical.
    const next = Voxels.takeSnapshot(Net.decode(data).voxels);
    voxels[2].rgb = [10, 20, 30];
    Voxels.remove(set, 255, 127, -128, -6);
    assert.deepEqual(next, reference);
    const empty = Voxels.takeSnapshot(Net.decode(frame(kind, 0)).voxels);
    assert.equal(empty.dirty, true);
    assert.equal(empty.voxels.size, 0);
  }
});

test("keyed items restore sparse original keys and keep exact u64 epochs", () => {
  const keys = [0, 3, 5, 515, 65535];
  const msg = Net.decode(snapshot(keys));
  assert.equal(msg.type, "itemVoxels");
  assert.equal(msg.item, item);
  assert.equal(msg.epoch, base);
  assert.deepEqual(msg.keys, keys);
  assert.deepEqual(msg.voxels[0], {
    x: -32768, y: 32767, z: -513, material: 0, purpose: 2, zone: 3, state: 4, mark: 5, rgb: [6, 7, 251], part: 9,
  });
  assert.deepEqual(Net.decode(snapshot([])), { type: "itemVoxels", item, voxels: [], keys: [], epoch: base });
});

test("patch edits use Fold3 keys after holes, preserve references and convert only replacements", () => {
  const { voxels: cells, keys, epoch } = Net.decode(snapshot([1, 3, 7, 258, 65535]));
  const previous = { cells, keys, epoch };
  const change = Net.decode(patch([remove(1), replace(7, 28), remove(258)]));
  assert.equal(change.type, "itemPatch");
  assert.equal(change.item, item);
  assert.equal(change.before, base);
  assert.equal(change.epoch, base + 1n);
  assert.deepEqual(change.changes[0], { key: 1, voxel: null });
  const converted = [];
  const after = Net.applyItemPatch(previous, change, v => {
    converted.push(v);
    return { ...v, painted: true };
  });
  assert.deepEqual(converted, [change.changes[1].voxel]);
  assert.deepEqual(after.keys, [3, 7, 65535]);
  assert.equal(after.cells[0], cells[1]);
  assert.equal(after.cells[2], cells[4]);
  assert.equal(after.cells[1].material, 28);
  assert.equal(after.cells[1].painted, true);
  assert.equal(after.epoch, base + 1n);
  assert.deepEqual(previous.keys, [1, 3, 7, 258, 65535]);
  assert.equal(previous.cells[2].material, 2);
  const next = Net.applyItemPatch(after, Net.decode(patch([replace(65535, 42)], after.epoch, base + 8n)));
  assert.equal(next.cells[1], after.cells[1]);
  assert.equal(next.cells[2].material, 42);
  assert.deepEqual(Net.applyItemPatch(next, Net.decode(patch(next.keys.map(remove), next.epoch))),
    { cells: [], keys: [], epoch: base + 9n });
});

test("missing, wrong and superseded baselines must request a whole item", () => {
  const { voxels: cells, keys, epoch } = Net.decode(snapshot([1, 3]));
  const state = { cells, keys, epoch };
  const msg = Net.decode(patch([remove(1)]));
  assert.equal(Net.applyItemPatch(null, msg), null);
  assert.equal(Net.applyItemPatch({ cells }, msg), null);
  assert.equal(Net.applyItemPatch({ cells: [], keys, epoch }, msg), null);
  assert.equal(Net.applyItemPatch({ ...state, epoch: epoch - 1n }, msg), null);
  assert.equal(Net.applyItemPatch(Net.applyItemPatch(state, msg), msg), null);
  for (const key of [0, 2, 4]) {
    for (const row of [remove(key), replace(key, 99)]) {
      assert.equal(Net.applyItemPatch(state, Net.decode(patch([row]))), null);
    }
  }
});

test("new frames require exact lengths and valid counts, keys, epochs and operations", () => {
  for (const data of [frame(129, 1, [1, 2, 3, 4, 5, 6, 7]), frame(130, 0),
    frame(133, 1, v(1)), snapshot([2, 4]), patch([replace(1, 7), remove(2)])]) {
    for (let i = 0; i < data.byteLength; i++) assert.equal(Net.decode(data.slice(0, i)), null);
    assert.equal(Net.decode(new Uint8Array([...new Uint8Array(data), 0]).buffer), null);
    new DataView(data).setUint32(5, 0xffffffff, true);
    assert.equal(Net.decode(data), null);
  }
  for (const bad of [
    snapshot([8, 8]), snapshot([7, 3]), snapshot([1, 65536]),
    patch([[1, 0, 2]]), patch([remove(2), remove(1)]), patch([remove(2), replace(2, 1)]),
    patch([remove(1)], base, base), patch([remove(1)], base, base - 1n),
  ]) assert.equal(Net.decode(bad), null);
});
