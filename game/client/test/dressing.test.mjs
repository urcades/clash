// (performance pass, slice 5) A body's dressing kept (Dressing): the same
// body voxels coloured and the same shell, voxel for voxel and in order, as
// main.js's dressSet gives, as the body is wounded under its armour and its
// armour changes.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { load } from "./load.mjs";

load(["mat.js", "rig.js", "voxels.js", "net.js", "dressing.js"]);
const { Voxels, Net, Dressing } = window;

// main.js's dressSet as it is.
function dressSet(set, items) {
  if (set.armourKeys) for (const k of set.armourKeys) { const v = set.voxels.get(k); if (v) delete v.rgb; }
  set.armourKeys = [];
  if (!items.length) return null;
  const shell = Voxels.create();
  const near = (c) => {
    for (const [a, b, d] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
      for (const k of [1, 2]) if (set.voxels.has(Voxels.key(c.part, c.x + a * k, c.y + b * k, c.z + d * k))) return true;
    }
    return false;
  };
  for (const known of items) {
    for (const c of known.cells) {
      const k = Voxels.key(c.part, c.x, c.y, c.z), v = set.voxels.get(k);
      if (v) { v.rgb = c.rgb; set.armourKeys.push(k); } else if (near(c)) Voxels.put(shell, c.part, c.x, c.y, c.z, 0, 0, c.rgb);
    }
  }
  return shell.voxels.size ? shell : null;
}

const bytes = fs.readFileSync(new URL("./fixtures/clone.bin", import.meta.url));
const CLONE = Net.decode(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)).voxels;
const fresh = () => {
  const set = Voxels.create();
  for (const v of CLONE) Voxels.put(set, v.part, v.x, v.y, v.z, v.tissue, v.state, null, v.mark);
  return set;
};
function rand(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}
// Armour: a plate over parts, its cells the body's skin voxels and the
// cells one and two out from them (as a worn piece lies on and over the skin).
function plate(parts, rgb, out) {
  const cells = [], seen = new Set();
  for (const v of CLONE) {
    if (!parts.includes(v.part) || v.tissue !== 0) continue;
    for (const [dx, dz] of [[0, 0], [out, 0], [-out, 0], [0, out], [0, -out]]) {
      const c = { part: v.part, x: v.x + dx, y: v.y, z: v.z + dz, rgb };
      const k = `${c.part},${c.x},${c.y},${c.z}`;
      if (!seen.has(k)) { seen.add(k); cells.push(c); }
    }
  }
  return { cells };
}
const look = (set) => Array.from(set.voxels, ([k, v]) => [k, v.rgb || null]);
const shellOf = (s) => (s ? Array.from(s.voxels, ([k, v]) => [k, v.part, v.x, v.y, v.z, v.tissue, v.state, v.mark, v.rgb]) : null);

test("a_body_dressed_from_its_memo_is_dressed_as_dresssets", () => {
  const r = rand(3), A = [178, 180, 186], B = [120, 90, 60];
  const chest = plate([2], A, 1), arms = plate([4, 5], B, 2), over = plate([2, 3], B, 1);
  const got = fresh(), want = fresh(), memo = Dressing.create();
  let items = [chest, arms];
  const step = (what) => {
    const s1 = Dressing.dress(memo, got, items).shell, s2 = dressSet(want, items);
    assert.deepEqual(look(got), look(want), `${what}: the body's colours`);
    assert.deepEqual(shellOf(s1), shellOf(s2), `${what}: the shell`);
  };
  step("dressed");
  const both = (f) => { f(got); f(want); };
  for (let n = 0; n < 40; n++) {
    const all = Array.from(want.voxels.values()).filter((v) => [2, 3, 4, 5].includes(v.part));
    const picks = Array.from({ length: 1 + Math.floor(r() * 12) }, () => all[Math.floor(r() * all.length)]);
    const kind = n % 4;
    both((set) => {
      for (const v of picks) {
        if (kind === 0 || kind === 1) Voxels.remove(set, v.part, v.x, v.y, v.z); // a cut
        else if (kind === 2) Voxels.put(set, v.part, v.x, v.y, v.z, v.tissue, 1, null, 3); // a crush (a new voxel, no colour)
        else { const c = CLONE[Math.floor((v.x + 200) * 7 + n) % CLONE.length]; Voxels.put(set, c.part, c.x, c.y, c.z, c.tissue, c.state, null, c.mark); } // grown back
      }
    });
    if (n === 10) items = [chest, arms, over]; // more put on (one overlapping)
    if (n === 20) items = [over]; // taken off
    if (n === 30) items = []; // bare
    if (n === 33) items = [arms, chest];
    step(`step ${n}`);
  }
  assert.ok(memo.stats.redone > 0 && memo.stats.whole <= 6, JSON.stringify(memo.stats));
});

test("a_body_sent_anew_is_dressed_whole", () => {
  const memo = Dressing.create(), items = [plate([0, 1], [10, 20, 30], 1)];
  const a = fresh();
  Dressing.dress(memo, a, items);
  const b = fresh(), want = fresh();
  assert.deepEqual(shellOf(Dressing.dress(memo, b, items).shell), shellOf(dressSet(want, items)));
  assert.deepEqual(look(b), look(want));
  assert.equal(memo.stats.whole, 2);
});
