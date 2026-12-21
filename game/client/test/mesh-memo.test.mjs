// (performance pass, slice 5) A wound rebuilds only what it touches:
// Voxels.exposed with a body's memo (Voxels.cache) gives the same arrays as
// exposed worked out whole, for a body taking one wound after another
// (cuts, a sever, crushes, burns, bruises, scars, armour on and off, a
// break, a new tone, a body made anew), and reworks only the voxels near
// each change.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { load } from "./load.mjs";

load(["mat.js", "rig.js", "voxels.js", "net.js"]);
const { Rig, Voxels, Net } = window;
// The whole build to compare with: this voxels.js without a memo, or with
// OLD_VOXELS=<path> an older voxels.js (as before the slice) in a context
// of its own.
const Whole = (() => {
  if (!process.env.OLD_VOXELS) return Voxels;
  const ctx = vm.createContext({});
  ctx.window = ctx;
  vm.runInContext(fs.readFileSync(process.env.OLD_VOXELS, "utf8"), ctx);
  return ctx.Voxels;
})();
const whole = (set, o, sk, wear, look) => Whole.exposed(set, o, sk, wear, look);
const SKIN = 0, FAT = 1, BONE = 3, CRUSHED = 1, CHARRED = 2;

const fixture = JSON.parse(fs.readFileSync(new URL("../../tests/fixtures/poses.json", import.meta.url), "utf8"));
const MM = fixture.voxel_mm;
const rig = Rig.build(fixture.anatomy, MM);
const skin = Rig.skin(rig, MM);
const origins = Voxels.origins(fixture.anatomy, MM);
const ix = (id) => rig.parts.findIndex((p) => p.id === id);
const bytes = fs.readFileSync(new URL("./fixtures/clone.bin", import.meta.url));
const CLONE = Net.decode(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)).voxels;

function fresh() {
  const set = Voxels.create();
  for (const v of CLONE) Voxels.put(set, v.part, v.x, v.y, v.z, v.tissue, v.state, null, v.mark);
  return set;
}
const FIELDS = ["parts", "positions", "colors", "normals", "ao", "bones", "bones2", "weights", "pushes", "pre", "codes", "instance"];
// main.js's instanceMap as it was: per voxel of the set, its instance.
function instanceMap(set, exposed) {
  const index = new Map();
  let k = 0;
  const key = (part, x, y, z) => ((part * 256 + x + 128) * 256 + y + 128) * 256 + z + 128;
  for (const v of set.voxels.values()) index.set(key(v.part, v.x, v.y, v.z), k++);
  const out = new Int32Array(k).fill(-1), p = exposed.positions;
  for (let i = 0; i < exposed.count - exposed.caps; i++) {
    const at = index.get(key(exposed.parts[i], p[3 * i], p[3 * i + 1], p[3 * i + 2]));
    if (at !== undefined) out[at] = i;
  }
  return out;
}
function same(a, b, what) {
  assert.equal(a.count, b.count, `${what}: count`);
  assert.equal(a.caps, b.caps, `${what}: caps`);
  for (const f of FIELDS) {
    if (f === "instance" && !b.instance) continue; // (an older voxels.js: none; checked against instanceMap)
    assert.equal(a[f].length, b[f].length, `${what}: ${f} length`);
    for (let i = 0; i < a[f].length; i++) if (!Object.is(a[f][i], b[f][i])) assert.fail(`${what}: ${f}[${i}] ${a[f][i]} vs ${b[f][i]}`);
  }
}
// A seeded random, so a failure repeats.
function rand(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}
const near = (set, part, cx, cy, cz, r) => Array.from(set.voxels.values()).filter((v) => v.part === part && Math.max(Math.abs(v.x - cx), Math.abs(v.y - cy), Math.abs(v.z - cz)) <= r);
const surfaceOf = (set, part) => {
  const ex = Voxels.exposed(set, origins, skin);
  const out = [];
  for (let i = 0; i < ex.count - ex.caps; i++) if (ex.parts[i] === part) out.push([ex.positions[3 * i], ex.positions[3 * i + 1], ex.positions[3 * i + 2]]);
  set.dirty = true;
  return out;
};
const put = (set, v, o) => Voxels.put(set, v.part, v.x, v.y, v.z, o.tissue ?? v.tissue, o.state ?? v.state, o.rgb === undefined ? v.rgb || null : o.rgb, o.mark ?? v.mark);

// The wounds, each a change to the set (and maybe its skin or look).
function wounds() {
  const r = rand(7), list = [];
  const at = (set, part) => { const s = surfaceOf(set, part); return s[Math.floor(r() * s.length)]; };
  const parts = rig.parts.length;
  // cuts: a few voxels gone around a surface point
  for (let k = 0; k < 6; k++) list.push(["cut", (set) => { const p = Math.floor(r() * parts), c = at(set, p); if (c) for (const v of near(set, p, ...c, 1 + (k % 2))) Voxels.remove(set, v.part, v.x, v.y, v.z); }]);
  // a deep cut through a forearm, into the bone
  list.push(["deep cut", (set) => { const p = ix("lower-left-arm"); for (const v of Array.from(set.voxels.values())) if (v.part === p && v.y === -5 && v.z >= 0) Voxels.remove(set, v.part, v.x, v.y, v.z); }]);
  // crushed with dents, skin over crushed tissue
  for (let k = 0; k < 4; k++) list.push(["crush", (set) => { const p = Math.floor(r() * parts), c = at(set, p); if (c) for (const v of near(set, p, c[0], c[1], c[2], 2)) if (r() < 0.6) put(set, v, { state: CRUSHED, mark: 1 + Math.floor(r() * 26) }); }]);
  // burnt skin, fat, muscle
  for (let k = 0; k < 3; k++) list.push(["burn", (set) => { const p = Math.floor(r() * parts), c = at(set, p); if (c) for (const v of near(set, p, ...c, 2)) if (v.tissue <= 2 && v.state === 0) put(set, v, { state: CHARRED }); }]);
  // bruises (1..3) and scars on intact skin and fat
  for (let k = 0; k < 4; k++) list.push(["bruise", (set) => { const p = Math.floor(r() * parts), c = at(set, p); if (c) for (const v of near(set, p, ...c, 2)) if ((v.tissue === SKIN || v.tissue === FAT) && v.state === 0) put(set, v, { mark: (v.mark & Voxels.SCAR) | (1 + (k % 3)) }); }]);
  for (let k = 0; k < 3; k++) list.push(["scar", (set) => { const p = Math.floor(r() * parts), c = at(set, p); if (c) for (const v of near(set, p, ...c, 2)) if ((v.tissue === SKIN || v.tissue === FAT) && v.state === 0) put(set, v, { mark: Voxels.SCAR }); }]);
  // a wound healed: removed voxels back (at the end of the map's order)
  list.push(["grown back", (set) => { const p = ix("lower-left-arm"); for (const v of CLONE) if (v.part === p && v.y === -5 && v.z >= 0 && v.z < 2) Voxels.put(set, v.part, v.x, v.y, v.z, v.tissue, v.state, null, v.mark); }]);
  // armour on (its cells colour the body's voxels in place, as dressSet), then off
  const ARM = [178, 180, 186];
  list.push(["armour on", (set) => { const p = ix("torso"); for (const v of set.voxels.values()) if (v.part === p && v.tissue === SKIN && v.y > 2) v.rgb = ARM; }]);
  list.push(["armour off", (set) => { for (const v of set.voxels.values()) if (v.rgb === ARM && r() < 0.7) delete v.rgb; }]);
  // a sever: a whole hand and fingers gone
  list.push(["sever", (set) => { for (const id of ["right-hand", "right-fingers"]) { const p = ix(id); for (const v of Array.from(set.voxels.values())) if (v.part === p) Voxels.remove(set, v.part, v.x, v.y, v.z); } }]);
  // a crush of many voxels (past the share that reworks the whole body)
  list.push(["big crush", (set) => { let n = 0; for (const v of Array.from(set.voxels.values())) if (v.tissue === 2 && n++ % 2 === 0) put(set, v, { state: CRUSHED, mark: 5 }); }]);
  list.push(["cut after", (set) => { const p = ix("head"), c = at(set, p); if (c) for (const v of near(set, p, ...c, 2)) Voxels.remove(set, v.part, v.x, v.y, v.z); }]);
  return list;
}

test("a_wounded_body_drawn_from_its_memo_is_the_body_drawn_whole", () => {
  for (const look of [undefined, { define: 0.4, gaunt: 0.3 }]) {
    const set = fresh(), memo = Voxels.cache();
    let sk = skin, tone = look;
    same(Voxels.exposed(set, origins, sk, undefined, tone, memo), whole(set, origins, sk, undefined, tone), "fresh");
    const steps = wounds();
    // a break (a new skin) and a new tone in the middle
    steps.splice(8, 0, ["break", () => { sk = Rig.breakSkin(rig, skin, Rig.hinges(rig, [{ part: ix("lower-left-arm"), segment: 0, y: -6 }], set.voxels.values(), MM, null)); }]);
    steps.splice(12, 0, ["break again", () => { sk = Rig.breakSkin(rig, skin, Rig.hinges(rig, [{ part: ix("lower-left-arm"), segment: 0, y: -6 }], set.voxels.values(), MM, null)); }]);
    steps.splice(16, 0, ["tone", () => { tone = look ? { define: 0.5, gaunt: 0.3 } : { define: 0.2, gaunt: 0.5 }; }]);
    steps.splice(20, 0, ["tone gone", () => { tone = look ? { define: 0.5, gaunt: 0 } : undefined; }]);
    let redone = 0, all = 0;
    for (const [what, wound] of steps) {
      wound(set);
      const before = memo.stats.redone;
      const got = Voxels.exposed(set, origins, sk, undefined, tone, memo), want = whole(set, origins, sk, undefined, tone);
      same(got, want, what);
      assert.deepEqual(got.instance, instanceMap(set, want), `${what}: instance map`);
      if (what === "cut" || what === "bruise") { redone += memo.stats.redone - before; all += want.count; }
    }
    // a small wound reworks a small share of the surface
    assert.ok(redone < 0.25 * all, `${redone} of ${all} reworked`);
    assert.ok(memo.stats.full <= 2 && memo.stats.builds > 20, JSON.stringify(memo.stats));
    if (process.env.MEMO_SAY) console.log(redone, all, memo.stats);
    // the body made anew (all its voxels new objects, the same values)
    const anew = fresh();
    same(Voxels.exposed(anew, origins, sk, undefined, tone, memo), whole(anew, origins, sk, undefined, tone), "made anew");
  }
});

test("a_body_whose_voxels_did_not_change_reworks_nothing", () => {
  const set = fresh(), memo = Voxels.cache();
  Voxels.exposed(set, origins, skin, undefined, undefined, memo);
  for (let k = 0; k < 2; k++) {
    same(Voxels.exposed(set, origins, skin, undefined, undefined, memo), whole(set, origins, skin), "again");
    const { builds, full, changed, redone, still } = memo.stats;
    assert.deepEqual({ builds, full, changed, redone, still }, { builds: 2 + k, full: 1, changed: 0, redone: 0, still: 1 + k });
  }
});

// Many small random edits anywhere in the body (inside it too, by the
// joints, under the skin): voxels gone, crushed, burnt, bruised, back.
test("random_small_edits_drawn_from_the_memo_are_the_body_drawn_whole", () => {
  const r = rand(11), set = fresh(), memo = Voxels.cache(), tone = { define: 0.3, gaunt: 0.6 };
  Voxels.exposed(set, origins, skin, undefined, tone, memo);
  for (let step = 0; step < 60; step++) {
    const all = Array.from(set.voxels.values());
    for (let k = 0; k < 1 + Math.floor(r() * 6); k++) {
      const v = all[Math.floor(r() * all.length)], what = Math.floor(r() * 5);
      if (what === 0) Voxels.remove(set, v.part, v.x, v.y, v.z);
      else if (what === 1) put(set, v, { state: CRUSHED, mark: 1 + Math.floor(r() * 26) });
      else if (what === 2) put(set, v, { state: CHARRED });
      else if (what === 3) put(set, v, { mark: 1 + Math.floor(r() * 3) });
      else { const c = CLONE[Math.floor(r() * CLONE.length)]; Voxels.put(set, c.part, c.x, c.y, c.z, c.tissue, c.state, null, c.mark); }
    }
    same(Voxels.exposed(set, origins, skin, undefined, tone, memo), whole(set, origins, skin, undefined, tone), `step ${step}`);
  }
});

// Edits just inside the reach of a joint's caps (3 to 4 cells from one),
// where a cap is found by whether any cell near it is open.
test("edits_by_the_joints_drawn_from_the_memo_are_the_body_drawn_whole", () => {
  const r = rand(5), set = fresh(), memo = Voxels.cache();
  for (let step = 0; step < 40; step++) {
    const ex = Voxels.exposed(set, origins, skin, undefined, undefined, memo);
    const capAt = ex.count - ex.caps + Math.floor(r() * ex.caps);
    const p = ex.parts[capAt], o = origins[p];
    const c = [0, 1, 2].map((k) => ex.positions[3 * capAt + k] + o[k]);
    const d = 3 + Math.floor(r() * 2);
    const around = Array.from(set.voxels.values()).filter((v) => {
      const w = origins[v.part];
      return Math.max(Math.abs(v.x + w[0] - c[0]), Math.abs(v.y + w[1] - c[1]), Math.abs(v.z + w[2] - c[2])) === d;
    });
    for (let k = 0; k < 3 && around.length; k++) {
      const v = around[Math.floor(r() * around.length)];
      if (r() < 0.7) Voxels.remove(set, v.part, v.x, v.y, v.z);
      else put(set, v, { state: CRUSHED, mark: 1 + Math.floor(r() * 26) });
    }
    same(Voxels.exposed(set, origins, skin, undefined, undefined, memo), whole(set, origins, skin), `step ${step}`);
  }
});

// (after the performance pass) A memo let go (Voxels.forget: a body left
// unbuilt a while) holds no record on the body's voxels; its next build is
// worked out whole, the same arrays, and it is a memo again after.
test("a_memo_let_go_holds_nothing_and_builds_the_body_whole", () => {
  const set = fresh(), memo = Voxels.cache();
  Voxels.exposed(set, origins, skin, undefined, undefined, memo);
  const held = (s) => Array.from(s.voxels.values()).filter((v) => Object.getOwnPropertySymbols(v).some((k) => v[k] !== undefined)).length;
  assert.ok(held(set) > 0, "records kept on the voxels");
  Voxels.forget(memo);
  assert.equal(held(set), 0, "none kept after");
  const wounds = [];
  for (const v of Array.from(set.voxels.values())) if (v.part === ix("chest") && wounds.length < 30) wounds.push(v);
  for (const v of wounds) Voxels.remove(set, v.part, v.x, v.y, v.z);
  const full = memo.stats.full;
  same(Voxels.exposed(set, origins, skin, undefined, undefined, memo), whole(set, origins, skin), "after forget");
  assert.equal(memo.stats.full, full + 1, "worked out whole");
  put(set, Array.from(set.voxels.values()).find((v) => v.part === ix("head") && v.tissue === SKIN), { state: CRUSHED, mark: 2 });
  same(Voxels.exposed(set, origins, skin, undefined, undefined, memo), whole(set, origins, skin), "a memo again");
  assert.equal(memo.stats.full, full + 1, "and from the memo after");
});

// (after the performance pass) A body with no voxels left, built from its
// memo, is drawn as with none (it threw: `memo.map`, which a memo has not
// got, and the body kept its last mesh); and its memo serves it after.
test("an_emptied_body_built_from_its_memo_is_drawn_as_without_one", () => {
  const set = fresh(), memo = Voxels.cache();
  Voxels.exposed(set, origins, skin, undefined, undefined, memo);
  const all = Array.from(set.voxels.values());
  for (const v of all) Voxels.remove(set, v.part, v.x, v.y, v.z);
  same(Voxels.exposed(set, origins, skin, undefined, undefined, memo), whole(set, origins, skin), "emptied");
  for (const v of all.slice(0, 500)) Voxels.put(set, v.part, v.x, v.y, v.z, v.tissue, v.state, null, v.mark);
  same(Voxels.exposed(set, origins, skin, undefined, undefined, memo), whole(set, origins, skin), "filled again");
});

test("a_local_rebuild_keeps_cell_order_paint_and_blend_weights", () => {
  const set = fresh(), memo = Voxels.cache(), sk = Rig.skin(rig, MM);
  const palette = Voxels.COLORS.map((rgb) => rgb.slice()), paint = new Map();
  const look = { palette, paint, define: 0.2, gaunt: 0.1 };
  const compare = (s, step) => {
    const packed = Voxels.exposed(s, origins, sk, undefined, look, memo);
    same(packed, whole(s, origins, sk, undefined, look), step);
  };
  compare(set, "cold");
  const [k, v] = set.voxels.entries().next().value;
  paint.set(k, [27, 37, 47]);
  compare(set, "new paint");
  paint.get(k)[1] = 200;
  palette[SKIN][0] = 14;
  compare(set, "paint and palette changed");
  sk.radius[ix("head")] += 1;
  compare(set, "new blend radius");
  Voxels.remove(set, v.part, v.x, v.y, v.z);
  compare(set, "cut");
  put(set, v, { state: CRUSHED, mark: 1 });
  compare(set, "after insertion at the end");
});
