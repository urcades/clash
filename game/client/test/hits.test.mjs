// Instant hits, slice 2 (hits.js): what a page's own blow meets first at
// contact, the first layer of flesh it goes through, the guessed momentum
// and the splash; and that a reply after a pause begun at contact keeps it
// (Bout.answer, Bout.pause).
import test from "node:test";
import assert from "node:assert/strict";
import { rig, VOXEL_MM, PLAYER, CLONE, PATH_SAMPLES, CASES, cloneScene, playerScene } from "../tools/record-strike-lines.mjs";
import { load } from "./load.mjs";

load(["blood.js", "bout.js", "hits.js"]);
const { Hits, Cut, Bout, Blood } = window;

const SKIN = 0, MUSCLE = 2, BONE = 3, ARMOR = 9;
// A slab of 6 × 6 × 8 voxels, 20 mm apart, from the origin: z 0 skin, z 1-3
// muscle, z 4 on bone; a placed record with the voxels Cut.rigid keeps.
const STEP = 0.02, N = [6, 6, 8];
function slab(tissueAt = (z) => (z === 0 ? SKIN : z < 4 ? MUSCLE : BONE)) {
  const voxels = [], world = [];
  for (let z = 0; z < N[2]; z++) for (let y = 0; y < N[1]; y++) for (let x = 0; x < N[0]; x++) {
    voxels.push({ part: 0, x, y, z, tissue: tissueAt(z), state: 0 });
    world.push(x * STEP, y * STEP, z * STEP);
  }
  return { id: CLONE, rigid: { count: voxels.length, world: Float32Array.from(world), voxels } };
}
// A vertical blade at (x, z) and a thrust of it along +z, from z0 to z1.
const vertical = (x, z) => ({ base: [x, -0.5, z], tip: [x, 0.5, z] });
const alongZ = (x, z0, z1, n) => Array.from({ length: n }, (_, i) => vertical(x, z0 + ((z1 - z0) * i) / (n - 1)));
const REACH = Cut.reach({ half_thickness_mm: 2 }, 20);

test("the first thing met is the body's first voxel in the server's order, and what it is", () => {
  const body = slab(), path = alongZ(0.05, -0.1, 0.2, 7);
  const met = Hits.first(path, [body], REACH, [], null, null);
  const want = Cut.preview(path, body.rigid, REACH);
  assert.equal(met.kind, "flesh");
  assert.equal(met.body, CLONE);
  assert.equal(met.voxel, body.rigid.voxels[want.first], "Cut.preview's first");
  assert.equal(met.firstAt, want.firstAt);
  assert.deepEqual(met.at, Array.from(body.rigid.world.slice(3 * want.first, 3 * want.first + 3)));
  assert.equal(met.voxel.tissue, SKIN);
  // a worn piece over it: armour
  assert.equal(Hits.first(path, [body], REACH, [], null, () => true).kind, "armour");
  // a body's own shell, or bone, met first
  assert.equal(Hits.first(path, [slab(() => ARMOR)], REACH, [], null, null).kind, "armour");
  assert.equal(Hits.first(path, [slab(() => BONE)], REACH, [], null, null).kind, "bone");
  // nothing in reach, no path, no voxels kept
  assert.equal(Hits.first(alongZ(0.5, -0.1, 0.2, 7), [body], REACH, [], null, null), null);
  assert.equal(Hits.first([], [body], REACH, [], null, null), null);
  assert.equal(Hits.first(path, [{ id: 2, rigid: { count: 1, world: new Float32Array(3) } }], REACH, [], null, null), null);
});

test("of two bodies, the one met first", () => {
  const near = slab(), far = slab();
  far.id = 1000;
  far.rigid.world = far.rigid.world.map((v, i) => (i % 3 === 2 ? v + 0.3 : v));
  const path = alongZ(0.05, -0.1, 0.5, 13);
  assert.equal(Hits.first(path, [far, near], REACH, [], null, null).body, CLONE);
  assert.equal(Hits.first(path.slice().reverse(), [near, far], REACH, [], null, null).body, 1000);
});

test("the surface: flesh in the order met, up to bone, at most the cap", () => {
  const body = slab(), path = alongZ(0.05, -0.1, 0.2, 7);
  const met = Hits.first(path, [body], REACH, [], null, null, 400);
  const all = Hits.surface(met, 400);
  assert.ok(all.length > 0);
  assert.ok(all.every((e) => e.voxel.tissue !== BONE), "no bone");
  assert.deepEqual(all.map((e) => e.index), Array.from(met.hits).slice(0, all.length), "in the order met");
  assert.equal(body.rigid.voxels[met.hits[all.length]].tissue, BONE, "it stops at the first bone");
  assert.deepEqual(Hits.surface(met, 5), all.slice(0, 5));
  assert.deepEqual(Hits.surface(met, 0), []);
  assert.deepEqual(Hits.surface({ ...met, kind: "armour" }, 24), [], "armour first: no flesh cut at contact");
  assert.deepEqual(Hits.surface(null, 24), []);
});

test("a held weapon met before the body is a meeting of weapons", () => {
  const clone = cloneScene(), p = playerScene(CASES[0], 0), weapon = p.weapon;
  const f = Bout.fighter(PLAYER, CLONE);
  Object.assign(f, { swing: p.swing, root: p.root, angles: p.angles, position: p.position, velocity: p.velocity });
  const env = { rig, bodies: [clone.body], target: () => clone.target(), voxelMm: VOXEL_MM, thrustCos: Cut.THRUST_COS, pathSamples: PATH_SAMPLES };
  const out = Bout.strikeLine(f, env, p.now, weapon, 0, true);
  assert.ok(out, "the sword's light reaches the clone");
  const reach = Cut.reach(weapon, VOXEL_MM, false);
  const met = Hits.first(out.samples, [clone.body], reach, [], weapon, null);
  assert.ok(met && met.kind !== "weapon", "the body");
  assert.ok(Number.isInteger(met.voxel.tissue));
  // a weapon held across the path at its very start
  const s = out.samples[0], mid = [0, 1, 2].map((k) => (s.base[k] + s.tip[k]) / 2);
  const solid = { base: [mid[0], mid[1] - 0.4, mid[2]], tip: [mid[0], mid[1] + 0.4, mid[2]], zones: [{ from: 0, to: 1, half: 0.01 }], hands: 1 };
  const w = Hits.first(out.samples, [clone.body], reach, [solid], weapon, null);
  assert.equal(w.kind, "weapon");
  assert.equal(w.solid, 0);
});

test("the guessed momentum and the splash", () => {
  assert.equal(Hits.swingMomentum({ base_momentum: 88 }, 0, 1500), 88);
  assert.equal(Hits.swingMomentum({ base_momentum: 500 }, 1, 1500), 1250);
  assert.equal(Hits.swingMomentum({ base_momentum: 500 }, 0.5, 1500), 875);
  assert.equal(Hits.swingMomentum(null, 1, 1500), 0);
  const k = Blood.knobs();
  // a third of a fresh spurt's first burst of that size
  const full = Blood.freshDrops(24, 1, k), sp = Hits.splash(24, [1, 0, 0], 1 / 3, k);
  assert.equal(sp.n, Math.round(full / 3));
  assert.ok(sp.n > 0);
  assert.ok(Math.abs(Math.hypot(...sp.dir) - 1) < 1e-9 && sp.dir[0] > 0.9 && sp.dir[1] > 0, "along the travel, lifted");
  assert.equal(Hits.splash(0, [1, 0, 0], 1 / 3, k), null, "no flesh: none");
  assert.equal(Hits.splash(24, [1, 0, 0], 0, k), null, "the knob at 0: none");
  assert.ok(Blood.freshDrops(6, 1, k) < full && Blood.freshDrops(100, 1, k) === Blood.freshDrops(12, 1, k), "by size, to a full wound's");
});

test("a reply after a pause begun at contact keeps it; with none, as before", () => {
  const mk = () => {
    const f = Bout.fighter(PLAYER, CLONE);
    f.swing = { id: 3, t0: 0, windup: 100, active: 200, recover: 100, stoppedAt: null, kind: "light" };
    f.cut = { swing: f.swing, pending: true, q: { held: [] }, uAt: 0.2, uEnd: 1, targets: new Set([CLONE]) };
    return f;
  };
  const reply = { stoppedPm: 500, pieces: [] };
  // as before: no pause running, the reply's pause from now
  const a = mk();
  Bout.answer([a], { owner: PLAYER, id: 3 }, reply, 150, 60);
  assert.deepEqual(a.swing.pause, { from: 150, until: 210 });
  // felt at contact (paused at 140), the reply with 0 keeps that pause whole
  const b = mk();
  Bout.pause(b.swing, 140, 60);
  Bout.answer([b], { owner: PLAYER, id: 3 }, reply, 150, 0);
  assert.deepEqual(b.swing.pause, { from: 140, until: 200 });
  assert.ok(b.swing.stoppedAt !== null, "still stopped where the server says");
});
