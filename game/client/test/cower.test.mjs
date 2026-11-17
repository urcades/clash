// The helpless clone's poses (cower.js, stage 3E-3): cowering, its arms over
// its head, and pleading, its open hands raised; each arm its own, the left
// the right's mirror image, inside the joints' limits at every blend and
// through every ease, no forearm, hand or finger through the head or torso,
// never a guard. Measured on the spawned body (fixtures/clone.bin).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import "../tools/record-clash-lines.mjs"; // (loads the browser modules)
import { load } from "./load.mjs";

load(["cower.js"]);
const { Rig, Motion, Net, Cower } = window;

const fixture = JSON.parse(fs.readFileSync(new URL("../../tests/fixtures/poses.json", import.meta.url), "utf8"));
const rig = Rig.build(fixture.anatomy, fixture.voxel_mm);
const VM = fixture.voxel_mm / 1000;
const BODY = { pos: [0, 0, 0], yaw: Math.PI }; // the body frame is the world's: x the body's left, z ahead
const part = (id) => rig.parts.findIndex((p) => p.id === id);
const bone = (id) => rig.bones.findIndex((b) => b.part === part(id) && !b.knee);
const bytes = fs.readFileSync(new URL("./fixtures/clone.bin", import.meta.url));
const VOXELS = Net.decode(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)).voxels;
const box = (id) => {
  const mine = VOXELS.filter((v) => v.part === part(id));
  return { id, bone: bone(id), lo: ["x", "y", "z"].map((k) => Math.min(...mine.map((v) => v[k])) * VM - VM / 2), hi: ["x", "y", "z"].map((k) => Math.max(...mine.map((v) => v[k])) * VM + VM / 2) };
};
const BOXES = [box("head"), box("torso")];
// each arm's forearm, hand and finger voxels (every second one), in their bones' frames
const ARM_PARTS = (side) => [`lower-${side}-arm`, `${side}-hand`, `${side}-fingers`];
const PTS = {};
for (const side of ["left", "right"]) for (const id of ARM_PARTS(side)) PTS[id] = VOXELS.filter((v) => v.part === part(id)).filter((_, i) => i % 2 === 0).map((v) => [v.x * VM, v.y * VM, v.z * VM]);
const world = (m, b, l) => { const o = 16 * b; return [0, 1, 2].map((k) => m[o + 12 + k] + l[0] * m[o + k] + l[1] * m[o + 4 + k] + l[2] * m[o + 8 + k]); };
function gap(m, b, p) {
  const o = 16 * b.bone, d = [p[0] - m[o + 12], p[1] - m[o + 13], p[2] - m[o + 14]];
  const l = [0, 1, 2].map((c) => d[0] * m[o + 4 * c] + d[1] * m[o + 4 * c + 1] + d[2] * m[o + 4 * c + 2]);
  return Math.hypot(...l.map((v, k) => Math.max(b.lo[k] - v, 0, v - b.hi[k])));
}
// the least gap from either working arm's forearm, hand and fingers to the head and torso
function clearance(a, sides = ["left", "right"]) {
  const m = Rig.matrices(rig, BODY, Rig.clamp(rig, a));
  let g = Infinity;
  for (const side of sides) for (const id of ARM_PARTS(side)) for (const l of PTS[id]) { const w = world(m, bone(id), l); for (const b of BOXES) g = Math.min(g, gap(m, b, w)); }
  return g;
}
const copy = (a) => { const o = {}; for (const k in a) o[k] = a[k] instanceof Float64Array ? Float64Array.from(a[k]) : a[k]; return o; };
const STATES = {
  standing: { speed: 0, stride: 0, air: 0, boost: 0, t: 3 },
  walking: { speed: 1.6, stride: 0.9, air: 0, boost: 0, t: 3 },
  crouched: { speed: 0, stride: 0, air: 0, boost: 0, t: 3, crouch: 0.3 },
};
const base = (name) => Motion.angles(rig, STATES[name]);
const rec = (cower, plead, flinch = 0, seed = 1) => ({ ...Cower.create(seed), cower, plead, flinch });
const posed = (name, c, opts = {}) => Cower.pose(rig, copy(base(name)), c, { t: 0.37, ...opts });
const inLimits = (a, label) => {
  const b = Rig.clamp(rig, copy(a));
  for (const k in rig.joints) for (let i = 0; i < a[k].length; i++) assert.ok(Math.abs(a[k][i] - b[k][i]) <= 1e-9, `${label}: ${k}[${i}] ${a[k][i]} past its limit`);
};
const U = [0, 0.1, 0.25, 0.4, 0.5, 0.6, 0.75, 0.9, 1];
const T = [0, 0.03, 0.07, 0.11, 0.19, 0.37];
// every blend: cower and plead (their sum at most 1), each flinch, through the tremble
function* blends() {
  for (const c of U) for (const p of U) if (c + p <= 1 + 1e-9) for (const fl of [0, 0.5, 1]) for (const t of T) yield { c, p, fl, t };
}

test("every_blend_and_ease_is_inside_the_joint_limits", () => {
  let n = 0;
  for (const name of Object.keys(STATES)) for (const { c, p, fl, t } of blends()) {
    inLimits(posed(name, rec(c, p, fl), { t }), `${name} cower ${c} plead ${p} flinch ${fl} t ${t}`);
    n++;
  }
  console.log(`# ${n} poses inside the limits`);
});

test("no_forearm_hand_or_finger_through_the_head_or_torso", () => {
  let least = Infinity, full = Infinity, at = "";
  for (const name of Object.keys(STATES)) for (const { c, p, fl, t } of blends()) {
    const g = clearance(posed(name, rec(c, p, fl), { t }));
    if (g < least) { least = g; at = `${name} cower ${c} plead ${p} flinch ${fl}`; }
    if (c === 1 || p === 1) full = Math.min(full, g);
    assert.ok(g > 0, `${name} cower ${c} plead ${p} flinch ${fl} t ${t}: an arm voxel inside the head or torso (${g})`);
  }
  assert.ok(full >= 0.03, `the full poses ${full.toFixed(3)} m clear`);
  console.log(`# least clearance ${least.toFixed(3)} m (${at}); the full poses ${full.toFixed(3)} m`);
});

test("the_left_arm_is_the_right_mirrored", () => {
  for (const [c, p] of [[1, 0], [0, 1], [0.5, 0.5]]) {
    const a = posed("standing", rec(c, p, 0.5), { t: 0.25 });
    for (const [L, R] of [["upper-left-arm", "upper-right-arm"], ["lower-left-arm", "lower-right-arm"], ["left-hand", "right-hand"]]) {
      // (the tremble differs a little per arm: the shoulder's flexion only)
      for (let i = 0; i < a[L].length; i++) assert.ok(Math.abs(a[L][i] - a[R][i]) <= (L.startsWith("upper") && i === 0 ? Cower.TREMBLE_DEG : 1e-9), `${L}[${i}]`);
    }
    const m = Rig.matrices(rig, BODY, posed("standing", rec(c, p, 0.5), { t: 0 }));
    const hl = m.slice(16 * bone("left-hand") + 12, 16 * bone("left-hand") + 15), hr = m.slice(16 * bone("right-hand") + 12, 16 * bone("right-hand") + 15);
    assert.ok(Math.abs(hl[0] + hr[0]) < 0.01 && Math.abs(hl[1] - hr[1]) < 0.01 && Math.abs(hl[2] - hr[2]) < 0.01, `hands ${Array.from(hl)} ${Array.from(hr)}`);
  }
});

test("each_arm_its_own_one_arm_none_a_held_item_lying", () => {
  const plain = base("standing");
  for (const [c, p] of [[1, 0], [0, 1]]) {
    const one = posed("standing", rec(c, p), { works: [false, true] });
    for (const id of ["upper-left-arm", "lower-left-arm", "left-hand", "left-fingers"]) assert.deepEqual(Array.from(one[id]), Array.from(plain[id]), `a useless left arm moved: ${id}`);
    assert.notDeepEqual(Array.from(one["upper-right-arm"]), Array.from(plain["upper-right-arm"]));
    assert.ok(clearance(one, ["right"]) >= 0.03);
    const none = posed("standing", rec(c, p), { works: [false, false] });
    for (const side of ["left", "right"]) assert.deepEqual(Array.from(none[`upper-${side}-arm`]), Array.from(plain[`upper-${side}-arm`]));
    // a shield in the left hand stays carried (low)
    const held = posed("standing", rec(c, p), { held: [true, false] });
    assert.deepEqual(Array.from(held["upper-left-arm"]), Array.from(plain["upper-left-arm"]));
    // on the floor: not a bit changes
    const lying = posed("standing", rec(c, p), { lying: true });
    for (const k in plain) if (plain[k] instanceof Float64Array) assert.deepEqual(Array.from(lying[k]), Array.from(plain[k]), k);
  }
  // weights 0: not a bit changes
  const zero = posed("standing", rec(0, 0, 1));
  for (const k in plain) if (plain[k] instanceof Float64Array) assert.deepEqual(Array.from(zero[k]), Array.from(plain[k]), k);
});

test("the_poses_ease_and_never_weigh_more_than_one", () => {
  const c = Cower.create(5), modes = ["cower", "plead", "cower", "flee", "plead", null, "plead", "cower"];
  let t = 0;
  for (const mode of modes) for (let i = 0; i < 40; i++, t += 16) {
    Cower.step(c, mode, mode === "cower" ? 1 : 0, 16);
    assert.ok(c.cower + c.plead <= 1 + 1e-9 && c.cower >= 0 && c.plead >= 0, JSON.stringify(c));
  }
  const d = Cower.create(5);
  Cower.step(d, "cower", 0, Cower.RISE_MS / 2);
  assert.ok(Math.abs(d.cower - 0.5) < 1e-9);
  Cower.step(d, "cower", 0, Cower.RISE_MS);
  assert.equal(d.cower, 1);
  Cower.step(d, "cower", 1, Cower.FLINCH_RISE_MS);
  assert.equal(d.flinch, 1);
  Cower.step(d, "flee", 0, Cower.FLINCH_FALL_MS);
  assert.equal(d.cower, 0);
  assert.equal(d.flinch, 0);
  // (a pose: no guard asked for anywhere)
  assert.ok(!("guard" in d) && !Object.keys(Cower).some((k) => /guard/i.test(k)));
});

test("pleading_the_hands_are_open_palms_toward_the_player_forearms_up", () => {
  for (const name of Object.keys(STATES)) {
    const a = posed(name, rec(0, 1), { t: 0 }), m = Rig.matrices(rig, BODY, a);
    for (const side of ["left", "right"]) {
      const o = 16 * bone(`${side}-hand`), f = 16 * bone(`${side}-fingers`), e = 16 * bone(`lower-${side}-arm`);
      // (the palm's normal: the hand's x, toward the body's middle hanging; the left's mirrored)
      const palmZ = (side === "right" ? 1 : -1) * m[o + 2];
      const up = (m[f + 13] - m[o + 13]) / Math.hypot(m[f + 12] - m[o + 12], m[f + 13] - m[o + 13], m[f + 14] - m[o + 14]);
      assert.ok(palmZ > 0.5, `${name} ${side}: the palm ${palmZ.toFixed(2)} toward the front`);
      assert.ok(up > 0.5 && m[o + 13] > m[e + 13], `${name} ${side}: the fingers and forearm up`);
      assert.ok(a[`${side}-fingers`][0] <= Cower.OPEN_CURL + 1e-9, "open");
    }
  }
});
