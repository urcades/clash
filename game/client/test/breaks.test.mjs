// A fully broken limb hangs from where it broke (Rig.hinges, breakSkin,
// breakRest, hinge), and the condition list names cracks and breaks.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { load } from "./load.mjs";

load(["movement.js", "mat.js", "rig.js", "ik.js", "motion.js", "attack.js", "voxels.js", "net.js", "cut.js", "pieces.js", "clone.js", "hud.js"]);
const { Rig, Voxels, Net, Cut, Clone, Hud } = window;

const fixture = JSON.parse(fs.readFileSync(new URL("../../tests/fixtures/poses.json", import.meta.url), "utf8"));
const MM = fixture.voxel_mm, M = MM / 1000;
const rig = Rig.build(fixture.anatomy, MM);
const skin = Rig.skin(rig, MM);
const rest = Rig.rest(rig);
const origins = Voxels.origins(fixture.anatomy, MM);
const NB = rig.bones.length, ALL = NB + Rig.BREAK_BONES;
const ix = (id) => rig.parts.findIndex((p) => p.id === id);
const UPPER = ix("upper-left-arm"), FOREARM = ix("lower-left-arm"), HAND = ix("left-hand"), FINGERS = ix("left-fingers");
const LEG = ix("left-leg"), FOOT = ix("left-foot"), SHIN = rig.bones.findIndex((b) => b.id === "left-shin");
const CLONE = 2;

function cloneSet() {
  const bytes = fs.readFileSync(new URL("./fixtures/clone.bin", import.meta.url));
  const msg = Net.decode(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  const set = Voxels.create();
  for (const v of msg.voxels) Voxels.put(set, v.part, v.x, v.y, v.z, v.tissue, v.state, null, v.mark);
  return set;
}
const SET = cloneSet();
const brk = (part, segment, y, level = 2, body = CLONE) => ({ body, part, segment, level, y });
const hingesOf = (list, prev) => Rig.hinges(rig, Rig.breaksOf(list, CLONE), SET.voxels.values(), MM, prev);

// Angles with some joints set (degrees), and the world matrices for them,
// with room for the break bones.
function anglesWith(set = {}) {
  const a = Rig.zero(rig);
  for (const [key, values] of Object.entries(set)) a[key].set(values);
  return Rig.clamp(rig, a);
}
const ROOT = { pos: [0, 0, 0], yaw: 0.3 };
const posed = (a, root = ROOT) => Rig.matrices(rig, root, a, new Float32Array(16 * ALL));
// x in the frame of the rigid matrix at bones[16 b..]: Rᵀ (x − t)
function localIn(bones, b, x) {
  const o = 16 * b, d = [x[0] - bones[o + 12], x[1] - bones[o + 13], x[2] - bones[o + 14]];
  return [0, 1, 2].map((c) => bones[o + 4 * c] * d[0] + bones[o + 4 * c + 1] * d[1] + bones[o + 4 * c + 2] * d[2]);
}
const worldOf = (bones, b, p) => [0, 1, 2].map((r) => bones[16 * b + r] * p[0] + bones[16 * b + 4 + r] * p[1] + bones[16 * b + 8 + r] * p[2] + bones[16 * b + 12 + r]);
const near = (a, b, eps, what) => a.forEach((x, i) => assert.ok(Math.abs(x - b[i]) < eps, `${what}: ${a} vs ${b}`));
// The angle (degrees) between bone b's −y axis and straight down.
const fromDown = (bones, b) => (Math.acos(Math.max(-1, Math.min(1, bones[16 * b + 5]))) * 180) / Math.PI;
// How far hinge h's pendulum (the way it hangs, before its kink) is from
// straight down, degrees.
const swingFromDown = (h) => (Math.acos(Math.max(-1, Math.min(1, -h.swing.d[1]))) * 180) / Math.PI;
// Hanging, settled: the pendulum down, the far part bent by its 25° kink.
function hangs(bones, b, h, what) {
  assert.ok(swingFromDown(h) < 20, `${what}: it hangs ${swingFromDown(h).toFixed(1)}° from down`);
  const o = 16 * b, d = h.swing.d;
  const off = (Math.acos(Math.max(-1, Math.min(1, -(bones[o + 4] * d[0] + bones[o + 5] * d[1] + bones[o + 6] * d[2])))) * 180) / Math.PI;
  assert.ok(Math.abs(off - 25) < 3, `${what}: the far part ${off.toFixed(1)}° off the way it hangs (its 25° kink)`);
}

// Runs the hinges for `seconds` at 60 Hz with the body held in pose `a`
// (recomputed each frame, as main.js does); the last matrices.
function swing(hs, a, seconds, root = ROOT) {
  let bones = null;
  for (let t = 0; t < seconds; t += 1 / 60) {
    bones = Rig.matrices(rig, root, a, bones || new Float32Array(16 * ALL));
    Rig.hinge(rig, hs, bones, 1 / 60);
  }
  return bones;
}

test("a_break_bone_hinges_at_its_row", () => {
  const hs = hingesOf([brk(FOREARM, 0, -6)]);
  assert.equal(hs.length, 1);
  const h = hs[0];
  assert.equal(h.bone, NB);
  assert.equal(h.owner, FOREARM);
  // the hinge: the centre of row −6 of the forearm's voxels
  const row = Array.from(SET.voxels.values()).filter((v) => v.part === FOREARM && v.y === -6);
  const mean = (k) => row.reduce((s, v) => s + v[k], 0) / row.length;
  near(h.h, [mean("x") * M, -6 * M, mean("z") * M], 1e-9, "hinge point");
  // rows −6 and beyond follow the break bone, a hard split; the hand blends with it
  const bs = Rig.breakSkin(rig, skin, hs);
  assert.equal(Cut.boneOf(FOREARM, -5, bs), FOREARM);
  assert.equal(Cut.boneOf(FOREARM, -6, bs), NB);
  assert.equal(Cut.boneOf(FOREARM, -11, bs), NB);
  assert.equal(bs.parent[NB], FOREARM);
  assert.equal(bs.radius[NB], 0);
  assert.equal(bs.parent[HAND], NB);
  const ex = Voxels.exposed(SET, origins, bs);
  for (let i = 0; i < ex.count; i++) {
    if (ex.parts[i] !== FOREARM) continue;
    assert.equal(ex.bones[i], ex.positions[3 * i + 1] <= -6 ? NB : FOREARM);
    if (ex.bones[i] === NB) assert.ok(ex.bones2[i] === NB || ex.bones2[i] === HAND, "the break bone blends only with the hand");
  }
  // with the forearm held forward, the far side swings down about that point
  const a = anglesWith({ "lower-left-arm": [90] });
  const before = posed(a);
  const bones = swing(hs, a, 0.5);
  near(worldOf(bones, NB, h.h), worldOf(before, FOREARM, h.h), 1e-6, "the hinge stays where it was");
  assert.ok(fromDown(bones, NB) < fromDown(before, FOREARM) - 30, "it has turned toward the ground");
  // its rest origin is its owner's
  const r = Rig.breakRest(rig, rest, hs);
  assert.deepEqual(Array.from(r.subarray(3 * NB, 3 * NB + 3)), Array.from(rest.subarray(3 * FOREARM, 3 * FOREARM + 3)));
});

test("the_far_side_hangs_down_whatever_the_pose", () => {
  const poses = {
    "arm raised": [anglesWith({ "upper-left-arm": [170, 0, 0] }), ROOT],
    "arm forward, elbow bent": [anglesWith({ "upper-left-arm": [90, 20, 0], "lower-left-arm": [120] }), ROOT],
    "arm out to the side": [anglesWith({ "upper-left-arm": [0, 90, 0] }), ROOT],
    // tilted as a fall tilts it, high enough that the floor is out of reach
    "tilted on its back": [anglesWith({}), { pos: [0, 1.5, 0], yaw: 1, pitch: Math.PI / 2 }],
    "tilted on its side": [anglesWith({ "upper-left-arm": [60, 0, 0] }), { pos: [0, 1.5, 0], yaw: -2, roll: Math.PI / 2 }],
  };
  for (const [what, [a, root]] of Object.entries(poses)) {
    for (const part of [UPPER, FOREARM]) {
      const hs = hingesOf([brk(part, 0, part === UPPER ? -7 : -6)]);
      const bones = swing(hs, a, 1, root);
      hangs(bones, NB, hs[0], `${what}, part ${part}, after 1 s`);
      assert.ok(bones.every(Number.isFinite));
    }
  }
  // eased in: the first frame draws it as it was, then it falls over a moment
  const a = anglesWith({ "upper-left-arm": [90, 0, 0] });
  const hs = hingesOf([brk(FOREARM, 0, -6)]);
  const first = swing(hs, a, 1 / 60);
  const unbroken = posed(a);
  near(first.subarray(16 * NB, 16 * NB + 16), unbroken.subarray(16 * FOREARM, 16 * FOREARM + 16), 1e-6, "first frame");
  const soon = swing(hs, a, 0.05);
  assert.ok(fromDown(soon, NB) > 45, "still falling after 50 ms");
  // it sways with the body: a sudden sideways shove swings it off the vertical
  const settled = hingesOf([brk(FOREARM, 0, -6)]);
  swing(settled, a, 2);
  let bones = null;
  for (let i = 0; i < 6; i++) {
    bones = Rig.matrices(rig, { pos: [i * i * 0.004, 0, 0], yaw: 0.3 }, a, bones || new Float32Array(16 * ALL));
    Rig.hinge(rig, settled, bones, 1 / 60);
  }
  assert.ok(swingFromDown(settled[0]) > 3, `a shove swings it: ${swingFromDown(settled[0]).toFixed(1)}°`);
  // any frame time, even none or a long stall, stays finite
  for (const dt of [0, 1e-6, 0.5, 10, NaN]) {
    const b = posed(a);
    Rig.hinge(rig, settled, b, dt);
    assert.ok(b.every(Number.isFinite), `dt ${dt}`);
  }
});

test("a_limb_broken_near_the_floor_lies_on_it", () => {
  // lying on its back, the broken arm cannot hang through the floor: its far
  // end comes to rest on it; so does a broken shin kneeling
  const cases = [
    ["forearm, lying on its back", brk(FOREARM, 0, -6), anglesWith({ "upper-left-arm": [30, 0, 0] }), { pos: [0, 0.12, 0], yaw: 1, pitch: -Math.PI / 2 }],
    ["upper arm, lying on its side", brk(UPPER, 0, -6), anglesWith({}), { pos: [0, 0.2, 0], yaw: -2, roll: Math.PI / 2 }],
    ["shin, kneeling", brk(LEG, 1, -29), anglesWith({ "left-leg": [90, 0, 0], "left-knee": [90] }), { pos: [0, -0.35, 0], yaw: 0.5 }],
  ];
  for (const [what, b, a, root] of cases) {
    const hs = hingesOf([b]);
    assert.ok(hs[0].reach > 0.1, `${what}: reach ${hs[0].reach}`);
    const bones = swing(hs, a, 1.5, root);
    const H = worldOf(bones, NB, hs[0].h), down = -bones[16 * NB + 5]; // the far axis's y
    assert.ok(H[1] + hs[0].reach * down > -1e-6, `${what}: the far end at ${(H[1] + hs[0].reach * down).toFixed(3)} m`);
    // (it lies on the floor: the way it hangs is held there; its kink is taken back as far as the floor needs)
    if (H[1] < hs[0].reach) assert.ok(Math.abs(H[1] + hs[0].reach * hs[0].swing.d[1]) < 0.02, `${what}: it rests on the floor`);
    // and what hangs from it is not under the floor (to a couple of voxels:
    // the reach is taken along the far axis)
    const unbroken = Rig.matrices(rig, root, a);
    for (const k of hs[0].kids) {
      assert.ok(unbroken[16 * k + 13] > -M, `${what}: the pose itself puts bone ${k} under the floor`);
      assert.ok(bones[16 * k + 13] > -2 * M, `${what}: bone ${k} at ${bones[16 * k + 13].toFixed(3)}`);
    }
  }
});

test("the_hand_follows_a_broken_forearm", () => {
  const a = anglesWith({ "upper-left-arm": [80, 10, 0], "lower-left-arm": [60], "left-hand": [20, 0] });
  const hs = hingesOf([brk(FOREARM, 0, -6)]);
  const before = posed(a);
  const bones = swing(hs, a, 1);
  const unbroken = posed(a);
  // the hand and fingers keep their place relative to the far side of the break
  for (const b of [HAND, FINGERS]) {
    const p = [0.01, -0.05, 0.02];
    near(localIn(bones, NB, worldOf(bones, b, p)), localIn(unbroken, FOREARM, worldOf(unbroken, b, p)), 1e-5, `part ${b}`);
  }
  assert.ok(Math.hypot(...[12, 13, 14].map((k) => bones[16 * HAND + k] - before[16 * HAND + k])) > 0.05, "the hand moved with it");
  // the near side of the forearm and everything above stay
  for (const b of [FOREARM, UPPER, ix("torso")]) near(bones.subarray(16 * b, 16 * b + 16), unbroken.subarray(16 * b, 16 * b + 16), 1e-6, `bone ${b}`);
  // a hand broken too hangs from the forearm's break
  const both = hingesOf([brk(HAND, 0, -2), brk(FOREARM, 0, -6)]);
  assert.deepEqual(both.map((h) => h.owner), [FOREARM, HAND], "the forearm's hinge first");
  const bb = swing(both, a, 2); // (one swinging from the other settles a little later)
  const handBreak = both[1].bone;
  near(localIn(bb, both[0].bone, worldOf(bb, handBreak, both[1].h)), localIn(unbroken, FOREARM, worldOf(unbroken, HAND, both[1].h)), 1e-5, "hand hinge on the far side");
  hangs(bb, handBreak, both[1], "the hand's break");
});

test("a_thigh_break_takes_the_shin_and_foot_with_it", () => {
  const knee = skin.splits.find((sp) => sp.part === LEG).below;
  assert.ok(knee < -12);
  const thigh = hingesOf([brk(LEG, 0, -8)]);
  assert.equal(thigh[0].owner, LEG);
  const bs = Rig.breakSkin(rig, skin, thigh);
  assert.equal(Cut.boneOf(LEG, -7, bs), LEG);
  assert.equal(Cut.boneOf(LEG, -8, bs), NB);
  assert.equal(Cut.boneOf(LEG, Math.ceil(knee), bs), NB); // the last thigh row
  assert.equal(Cut.boneOf(LEG, Math.floor(knee), bs), SHIN); // the first shin row
  assert.equal(Cut.boneOf(LEG, -40, bs), SHIN);
  assert.equal(bs.parent[SHIN], NB);
  assert.equal(bs.parent[FOOT], SHIN);
  // Voxels.weigh agrees with Cut.boneOf for every voxel of the leg
  const ex = Voxels.exposed(SET, origins, bs);
  for (let i = 0; i < ex.count; i++) if (ex.parts[i] === LEG) assert.equal(ex.bones[i], Cut.boneOf(LEG, ex.positions[3 * i + 1], bs));
  // the leg raised forward: what is below the break hangs, shin and foot with it
  const a = anglesWith({ "left-leg": [90, 0, 0] });
  const unbroken = posed(a);
  const bones = swing(thigh, a, 1);
  hangs(bones, NB, thigh[0], "the thigh's break");
  for (const b of [SHIN, FOOT]) {
    const p = [0, -0.02, 0.01];
    near(localIn(bones, NB, worldOf(bones, b, p)), localIn(unbroken, LEG, worldOf(unbroken, b, p)), 1e-5, `bone ${b}`);
  }
  const hinge = worldOf(bones, NB, thigh[0].h);
  assert.ok(bones[16 * FOOT + 13] < hinge[1] - 0.3, "the foot hangs below the break");
  // a shin break hinges below the knee, and takes only the foot
  const shin = hingesOf([brk(LEG, 1, -30)]);
  assert.equal(shin[0].owner, SHIN);
  const ss = Rig.breakSkin(rig, skin, shin);
  assert.equal(Cut.boneOf(LEG, -8, ss), LEG);
  assert.equal(Cut.boneOf(LEG, Math.floor(knee), ss), SHIN);
  assert.equal(Cut.boneOf(LEG, -29, ss), SHIN);
  assert.equal(Cut.boneOf(LEG, -30, ss), NB);
  assert.equal(ss.parent[FOOT], NB);
  assert.equal(ss.parent[SHIN], LEG);
  const sb = swing(shin, a, 1);
  for (const b of [LEG, SHIN]) near(sb.subarray(16 * b, 16 * b + 16), unbroken.subarray(16 * b, 16 * b + 16), 1e-6, `bone ${b}`);
  hangs(sb, NB, shin[0], "the shin's break");
  // both: the shin's hinge hangs from the thigh's
  const two = hingesOf([brk(LEG, 1, -30), brk(LEG, 0, -8)]);
  assert.deepEqual(two.map((h) => h.owner), [LEG, SHIN]);
  const ts = Rig.breakSkin(rig, skin, two);
  assert.equal(Cut.boneOf(LEG, -8, ts), two[0].bone);
  assert.equal(Cut.boneOf(LEG, -20, ts), two[0].bone); // still the thigh
  assert.equal(Cut.boneOf(LEG, -25, ts), SHIN);
  assert.equal(Cut.boneOf(LEG, -30, ts), two[1].bone);
  assert.ok(swing(two, a, 1).every(Number.isFinite));
});

test("nine_breaks_do_not_overflow", () => {
  const all = [
    brk(UPPER, 0, -6), brk(FOREARM, 0, -6), brk(HAND, 0, -2), brk(ix("upper-right-arm"), 0, -6), brk(ix("lower-right-arm"), 0, -6),
    brk(ix("right-hand"), 0, -2), brk(LEG, 0, -8), brk(LEG, 1, -30), brk(ix("right-leg"), 0, -8), brk(ix("right-leg"), 1, -30),
  ];
  const hs = hingesOf(all);
  assert.equal(hs.length, Rig.BREAK_BONES);
  assert.deepEqual(hs.map((h) => h.bone).sort((a, b) => a - b), [18, 19, 20, 21, 22, 23, 24, 25]);
  // the 9th and 10th (the right leg's) are not hinged
  assert.ok(!hs.some((h) => h.part === ix("right-leg")));
  const bs = Rig.breakSkin(rig, skin, hs);
  assert.equal(bs.parent.length, ALL);
  const ex = Voxels.exposed(SET, origins, bs);
  assert.ok(ex.bones.every((b) => b < ALL) && ex.bones2.every((b) => b < ALL));
  const bones = swing(hs, anglesWith({ "upper-left-arm": [120, 0, 0] }), 1);
  assert.equal(bones.length, 16 * ALL);
  assert.ok(bones.every(Number.isFinite));
  // duplicates, unknown parts and segments, and partial breaks are not hinged
  assert.equal(hingesOf([brk(FOREARM, 0, -6), brk(FOREARM, 0, -7), brk(FOREARM, 1, -6), brk(40, 0, -6), brk(UPPER, 0, -6, 1), brk(UPPER, 0, -6, 2, 1)]).length, 1);
});

test("breaks_do_not_change_bones_0_to_17", () => {
  assert.equal(rig.bones.length, 18);
  const a = anglesWith({ "upper-left-arm": [40, 20, 0], "lower-left-arm": [50], "left-leg": [30, 0, 0], "left-knee": [40] });
  const unbroken = posed(a);
  const hs = hingesOf([brk(FOREARM, 0, -6), brk(LEG, 1, -30)]);
  const bones = swing(hs, a, 0.5);
  // bones 0..17 keep their indices; only what hangs below a break moves
  const moved = new Set([HAND, FINGERS, FOOT]);
  for (let b = 0; b < NB; b++) {
    const same = bones.subarray(16 * b, 16 * b + 16).every((x, k) => Math.abs(x - unbroken[16 * b + k]) < 1e-6);
    assert.equal(same, !moved.has(b), `bone ${b} (${rig.bones[b].id})`);
  }
  // the rig, its joints and the skin it was built with are untouched
  assert.equal(rig.bones.length, 18);
  assert.deepEqual(Object.keys(Rig.zero(rig)), Object.keys(anglesWith({})));
  assert.deepEqual(Rig.skin(rig, MM), skin);
  // an unbroken part's split is kept as it was (the right knee)
  const right = ix("right-leg");
  assert.equal(Rig.breakSkin(rig, skin, hs).splits.find((sp) => sp.part === right), skin.splits.find((sp) => sp.part === right));
});

test("the_strike_pose_ignores_breaks", () => {
  const a = anglesWith({ "upper-left-arm": [90, 0, 0], "lower-left-arm": [30] });
  const state = { pos: [1, 0, -2], yaw: 0.4 };
  const root = { pos: [1, 0, -2], yaw: 0.4, pitch: 0, roll: 0 };
  const samples = [{ base: [0, 1, 0], tip: [0, 1, -1] }, { base: [0.1, 1, 0], tip: [0.2, 1, -1] }];
  const line = () => Cut.request(1, "mace", "heavy", "slash", 1, 1, 100, samples, [Clone.target(state, a, root)]);
  const before = line();
  const copy = JSON.stringify(a, (k, v) => (ArrayBuffer.isView(v) ? Array.from(v) : v));
  const hs = hingesOf([brk(FOREARM, 0, -6), brk(LEG, 0, -8)]);
  const bones = Rig.matrices(rig, root, a, new Float32Array(16 * ALL));
  for (let i = 0; i < 30; i++) Rig.hinge(rig, hs, bones, 1 / 60);
  assert.equal(line(), before);
  assert.equal(JSON.stringify(a, (k, v) => (ArrayBuffer.isView(v) ? Array.from(v) : v)), copy, "the angles are untouched");
});

test("an_unbroken_body_is_drawn_exactly_as_before", () => {
  const hs = hingesOf([]);
  assert.deepEqual(hs, []);
  assert.equal(Rig.breakSkin(rig, skin, hs), skin, "the same skin");
  const a = anglesWith({ "upper-left-arm": [40, 20, 0], "left-knee": [40] });
  const unbroken = Rig.matrices(rig, ROOT, a);
  const bones = Rig.hinge(rig, hs, Rig.matrices(rig, ROOT, a), 1 / 60);
  assert.deepEqual(Array.from(bones), Array.from(unbroken));
  const r = Rig.breakRest(rig, rest, hs);
  assert.deepEqual(Array.from(r.subarray(0, 3 * NB)), Array.from(rest));
  const F = ["parts", "positions", "colors", "normals", "ao", "bones", "bones2", "weights", "pushes"];
  const was = Voxels.exposed(SET, origins, skin), now = Voxels.exposed(SET, origins, Rig.breakSkin(rig, skin, hs));
  for (const f of F) assert.deepEqual(Array.from(now[f]), Array.from(was[f]), f);
  // a partly broken segment (level 1) and other bodies' breaks hinge nothing
  assert.deepEqual(hingesOf([brk(FOREARM, 0, -6, 1), brk(FOREARM, 0, -6, 2, 1)]), []);
});

test("reset_clears_breaks", () => {
  const b = Rig.breakage();
  Rig.setBreaks(b, Net.decode("breaks\n2 5 0 2 -6\n1 5 0 2 -6\n2 4 0 1 -3").breaks, CLONE);
  assert.deepEqual(b.list, [brk(FOREARM, 0, -6)]);
  assert.ok(b.stale);
  b.hinges = Rig.hinges(rig, b.list, SET.voxels.values(), MM, b.hinges);
  b.stale = false;
  assert.equal(b.hinges.length, 1);
  // R: nothing broken at once (the server's bare frame follows)
  Rig.clearBreaks(b);
  assert.deepEqual(b.list, []);
  assert.deepEqual(b.hinges, []);
  assert.ok(b.stale);
  assert.equal(Rig.breakSkin(rig, skin, b.hinges), skin);
  Rig.setBreaks(b, Net.decode("breaks\n").breaks, CLONE);
  assert.deepEqual(b.list, []);
  // a break that comes back after a reset falls afresh
  Rig.setBreaks(b, Net.decode("breaks\n2 5 0 2 -6").breaks, CLONE);
  const again = Rig.hinges(rig, b.list, SET.voxels.values(), MM, b.hinges);
  assert.ok(again[0].swing.fresh);
});

test("the_condition_list_says_cracked_and_broken", () => {
  const NAMES = rig.parts.map((p) => p.id);
  const ALL_PARTS = 0xffff, ALL_CAPS = 0x3f;
  const GRASP_LEFT = 0, STAND_LEFT = 2;
  const without = (bits, ...i) => i.reduce((x, k) => x & ~(1 << k), bits);
  const b = (part, segment, level) => ({ part, segment, level });
  // a cracked upper arm still works
  assert.deepEqual(Hud.conditions(ALL_PARTS, ALL_CAPS, NAMES, [b(UPPER, 0, 1)]), ["left upper arm cracked"]);
  // a broken forearm: broken, not disabled
  assert.deepEqual(Hud.conditions(without(ALL_PARTS, FOREARM, HAND, FINGERS), without(ALL_CAPS, GRASP_LEFT), NAMES, [b(FOREARM, 0, 2)]),
    ["cannot grasp (left)", "left forearm broken"]);
  // both, top down
  assert.deepEqual(Hud.conditions(without(ALL_PARTS, FOREARM, HAND, FINGERS), without(ALL_CAPS, GRASP_LEFT), NAMES, [b(FOREARM, 0, 2), b(UPPER, 0, 1)]),
    ["cannot grasp (left)", "left upper arm cracked", "left forearm broken"]);
  // legs by thigh and shin
  assert.deepEqual(Hud.conditions(without(ALL_PARTS, LEG, FOOT), without(ALL_CAPS, STAND_LEFT), NAMES, [b(LEG, 1, 2)]),
    ["cannot stand (left)", "left shin broken"]);
  assert.deepEqual(Hud.conditions(without(ALL_PARTS, LEG, FOOT), without(ALL_CAPS, STAND_LEFT), NAMES, [b(LEG, 1, 2), b(LEG, 0, 2)]),
    ["cannot stand (left)", "left thigh broken", "left shin broken"]);
  assert.deepEqual(Hud.conditions(ALL_PARTS, ALL_CAPS, NAMES, [b(LEG, 0, 1)]), ["left thigh cracked"]);
  // a forearm lost to a cut is disabled; a hand broken below it is still said
  assert.deepEqual(Hud.conditions(without(ALL_PARTS, FOREARM, HAND, FINGERS), without(ALL_CAPS, GRASP_LEFT), NAMES, [b(HAND, 0, 2)]),
    ["cannot grasp (left)", "left forearm disabled", "left hand broken"]);
  // no breaks: as before
  assert.deepEqual(Hud.conditions(without(ALL_PARTS, FOREARM, HAND, FINGERS), without(ALL_CAPS, GRASP_LEFT), NAMES),
    ["cannot grasp (left)", "left forearm disabled"]);
  assert.deepEqual(Hud.conditions(ALL_PARTS, without(ALL_CAPS, 5), NAMES, [b(FOREARM, 0, 2)]), ["dead"]);
});

test("eight_breaks_swinging_timing", () => {
  const all = [
    brk(UPPER, 0, -6), brk(FOREARM, 0, -6), brk(HAND, 0, -2), brk(ix("upper-right-arm"), 0, -6), brk(ix("lower-right-arm"), 0, -6),
    brk(ix("right-hand"), 0, -2), brk(LEG, 0, -8), brk(LEG, 1, -30),
  ];
  const hs = hingesOf(all);
  assert.equal(hs.length, 8);
  const a = anglesWith({ "upper-left-arm": [60, 10, 0] });
  const bones = new Float32Array(16 * ALL);
  const N = 2000;
  for (let i = 0; i < 200; i++) Rig.hinge(rig, hs, Rig.matrices(rig, { pos: [Math.sin(i / 9), 0, 0], yaw: i / 50 }, a, bones), 1 / 60);
  const t0 = performance.now();
  for (let i = 0; i < N; i++) Rig.hinge(rig, hs, Rig.matrices(rig, { pos: [Math.sin(i / 9), 0, 0], yaw: i / 50 }, a, bones), 1 / 60);
  const per = (performance.now() - t0) / N;
  console.log(`8 breaks swinging: ${(per * 1000).toFixed(1)} µs a frame (Rig.matrices + Rig.hinge)`);
  assert.ok(bones.every(Number.isFinite));
});

test("a_break_shows_a_kink_even_hanging_at_rest", () => {
  const a = anglesWith({}); // standing, the arm hanging straight
  const unbroken = posed(a);
  const hs = hingesOf([brk(FOREARM, 0, -6)]);
  const bones = swing(hs, a, 1);
  // the far part's axis against the near part's
  const o = 16 * FOREARM, q = 16 * NB;
  const between = (Math.acos(bones[o + 4] * bones[q + 4] + bones[o + 5] * bones[q + 5] + bones[o + 6] * bones[q + 6]) * 180) / Math.PI;
  assert.ok(between >= 20 && between <= 30, `bent ${between.toFixed(1)}° at the break`);
  // the far end (the fingers) has moved
  const moved = Math.hypot(...[12, 13, 14].map((k) => bones[16 * FINGERS + k] - unbroken[16 * FINGERS + k]));
  assert.ok(moved >= 0.06, `the fingers moved ${(moved * 1000).toFixed(0)} mm`);
  // with no dents it bends forward (+z of the forearm); otherwise it folds
  // away from the striker, the way the weapon travelled: dents running −z
  // (a blow from the front) fold it back, dents running +z (from behind)
  // fold it forward
  const fwd = localIn(bones, FOREARM, worldOf(bones, HAND, [0, 0, 0]));
  assert.ok(fwd[2] > 0.03, `forward: ${fwd}`);
  const folded = (dz) => {
    const set = cloneSet();
    for (const v of Array.from(set.voxels.values())) {
      if (v.part === FOREARM && v.y === -6) Voxels.put(set, v.part, v.x, v.y, v.z, v.tissue, 1, null, Voxels.dentCode(0, 0, dz));
    }
    const hs = Rig.hinges(rig, [brk(FOREARM, 0, -6)], set.voxels.values(), MM, null), b = swing(hs, a, 1);
    return localIn(b, FOREARM, worldOf(b, HAND, [0, 0, 0]));
  };
  const fromFront = folded(-1), fromBehind = folded(1);
  assert.ok(fromFront[2] < -0.03, `a blow from the front folds it back: ${fromFront}`);
  assert.ok(fromBehind[2] > 0.03, `a blow from behind folds it forward: ${fromBehind}`);
});

test("a_piece_leaves_a_hanging_limb_from_where_it_hangs", () => {
  // forearm broken with the arm raised forward; then the far part is cut off
  const cases = [
    [brk(FOREARM, 0, -6), anglesWith({ "upper-left-arm": [90, 0, 0] }), ROOT, [HAND, FINGERS], (v) => v.part === FOREARM && v.y <= -6],
    [brk(UPPER, 0, -6), anglesWith({ "upper-left-arm": [170, 0, 0] }), ROOT, [FOREARM, HAND, FINGERS], (v) => false],
    [brk(LEG, 0, -8), anglesWith({ "left-leg": [100, 0, 0] }), { pos: [0, 0.2, 0], yaw: 1, pitch: -Math.PI / 2 }, [FOOT], (v) => v.part === LEG && v.y <= -8],
  ];
  for (const [b, a, root, parts, also] of cases) {
    const hs = hingesOf([b]);
    const drawn = swing(hs, a, 1, root);
    const frozen = Rig.matrices(rig, root, a, new Float32Array(16 * ALL)); // the server's unbroken pose
    const piece = Array.from(SET.voxels.values()).filter((v) => parts.includes(v.part) || also(v));
    const bs = Rig.breakSkin(rig, skin, hs);
    const at = Rig.carry(rig, hs, piece, [0, 0, 0, 0, 0, 0, 1]);
    // the piece's point: R(at) · (its voxel under the frozen pose) + pos
    const [x, y, z, qx, qy, qz, qw] = at;
    const turn = (p) => {
      const tx = 2 * (qy * p[2] - qz * p[1]), ty = 2 * (qz * p[0] - qx * p[2]), tz = 2 * (qx * p[1] - qy * p[0]);
      return [p[0] + qw * tx + (qy * tz - qz * ty) + x, p[1] + qw * ty + (qz * tx - qx * tz) + y, p[2] + qw * tz + (qx * ty - qy * tx) + z];
    };
    let worst = 0;
    for (const v of piece.slice(0, 200)) {
      const was = Cut.point(v, drawn, bs, M), now = turn(Cut.point(v, frozen, skin, M));
      worst = Math.max(worst, Math.hypot(was[0] - now[0], was[1] - now[1], was[2] - now[2]));
    }
    assert.ok(worst < 0.02, `part ${b.part}: the piece starts ${(worst * 1000).toFixed(0)} mm from where it was drawn`);
  }
  // a piece not hanging from a break is not moved
  const hs = hingesOf([brk(FOREARM, 0, -6)]);
  swing(hs, anglesWith({ "upper-left-arm": [90, 0, 0] }), 1);
  const head = Array.from(SET.voxels.values()).filter((v) => v.part === ix("head"));
  assert.deepEqual(Rig.carry(rig, hs, head, [1, 2, 3, 0, 0, 0, 1]), [1, 2, 3, 0, 0, 0, 1]);
});

test("a_long_pause_does_not_kick_the_limb", () => {
  const a = anglesWith({});
  const hs = hingesOf([brk(FOREARM, 0, -6)]);
  swing(hs, a, 2);
  const before = Array.from(hs[0].swing.d);
  // a 3 s stall, and the body a metre on when it comes back
  const bones = Rig.matrices(rig, { pos: [1, 0, 0], yaw: 0.3 }, a, new Float32Array(16 * ALL));
  Rig.hinge(rig, hs, bones, 3);
  for (let i = 0; i < 10; i++) Rig.hinge(rig, hs, Rig.matrices(rig, { pos: [1, 0, 0], yaw: 0.3 }, a, bones), 1 / 60);
  const d = hs[0].swing.d, turned = (Math.acos(Math.min(1, before[0] * d[0] + before[1] * d[1] + before[2] * d[2])) * 180) / Math.PI;
  assert.ok(turned < 5, `swung ${turned.toFixed(1)}° by the pause`);
});

test("a_moved_break_row_keeps_its_swing", () => {
  const a = anglesWith({ "upper-left-arm": [90, 0, 0] });
  const hs = hingesOf([brk(FOREARM, 0, -6)]);
  swing(hs, a, 1);
  const later = hingesOf([brk(FOREARM, 0, -8)], hs);
  assert.equal(later[0].swing, hs[0].swing, "the same swing: no second fall");
  assert.equal(later[0].swing.fresh, false);
  assert.equal(later[0].y, -8);
  const bones = swing(later, a, 1 / 60);
  assert.ok(swingFromDown(later[0]) < 20, "still hanging");
  assert.ok(bones.every(Number.isFinite));
});

test("raising_a_broken_arm_never_flips_it", () => {
  // the arm swept from down to straight up and back: the far part's axis
  // moves a little each frame, never a jump
  const hs = hingesOf([brk(UPPER, 0, -6)]);
  let bones = null, last = null, worst = 0;
  const step = (flex) => {
    bones = Rig.matrices(rig, ROOT, anglesWith({ "upper-left-arm": [flex, 0, 0] }), bones || new Float32Array(16 * ALL));
    Rig.hinge(rig, hs, bones, 1 / 60);
    const f = [16 * NB + 4, 16 * NB + 5, 16 * NB + 6].map((k) => bones[k]);
    if (last) worst = Math.max(worst, (Math.acos(Math.min(1, f[0] * last[0] + f[1] * last[1] + f[2] * last[2])) * 180) / Math.PI);
    last = f;
  };
  for (let i = 0; i < 60; i++) step(0);
  for (let f = 0; f <= 170; f += 1) step(f);
  for (let i = 0; i < 120; i++) step(170);
  for (let f = 170; f >= 0; f -= 1) step(f);
  assert.ok(worst < 15, `the largest jump in a frame: ${worst.toFixed(1)}°`);
});

test("a_piece_cut_off_a_hand_broken_below_a_broken_forearm_starts_where_it_was_drawn", () => {
  // nested: the forearm's hinge, and the hand's hanging from it
  const a = anglesWith({ "upper-left-arm": [90, 0, 0] });
  const hs = hingesOf([brk(HAND, 0, -2), brk(FOREARM, 0, -6)]);
  const drawn = swing(hs, a, 1.5), frozen = Rig.matrices(rig, ROOT, a, new Float32Array(16 * ALL));
  const bs = Rig.breakSkin(rig, skin, hs);
  const piece = Array.from(SET.voxels.values()).filter((v) => v.part === FINGERS || (v.part === HAND && v.y <= -2));
  const at = Rig.carry(rig, hs, piece, [0, 0, 0, 0, 0, 0, 1]);
  let worst = 0;
  for (const v of piece) {
    const was = Cut.point(v, drawn, bs, M), now = turnBy(at, Cut.point(v, frozen, skin, M));
    worst = Math.max(worst, Math.hypot(was[0] - now[0], was[1] - now[1], was[2] - now[2]));
  }
  assert.ok(worst < 0.02, `the hand's piece starts ${(worst * 1000).toFixed(0)} mm from where it was drawn`);
});

test("a_strikes_pieces_leave_from_where_the_limb_hung_whatever_rebuilds_come_between", () => {
  // the hinges as they hung when the strike was sent (Rig.snapshot); then
  // the break goes (the far part is cut off) and another rebuild comes
  // before the piece's voxels: the piece still starts where it was drawn
  const a = anglesWith({ "upper-left-arm": [90, 0, 0] });
  let hs = hingesOf([brk(FOREARM, 0, -6)]);
  const drawn = swing(hs, a, 1), frozen = Rig.matrices(rig, ROOT, a, new Float32Array(16 * ALL));
  const bs = Rig.breakSkin(rig, skin, hs);
  const snap = Rig.snapshot(hs);
  hs = hingesOf([], hs); // the rebuild with the break gone
  swing(hingesOf([brk(LEG, 0, -8)], hs), a, 0.2); // and another, with something else
  const piece = Array.from(SET.voxels.values()).filter((v) => v.part === HAND || v.part === FINGERS || (v.part === FOREARM && v.y <= -6));
  assert.deepEqual(Rig.carry(rig, hs, piece, [0, 0, 0, 0, 0, 0, 1]), [0, 0, 0, 0, 0, 0, 1], "the live hinges have lost it");
  const at = Rig.carry(rig, snap, piece, [0, 0, 0, 0, 0, 0, 1]);
  let worst = 0;
  for (const v of piece.slice(0, 200)) {
    const was = Cut.point(v, drawn, bs, M), now = turnBy(at, Cut.point(v, frozen, skin, M));
    worst = Math.max(worst, Math.hypot(was[0] - now[0], was[1] - now[1], was[2] - now[2]));
  }
  assert.ok(worst < 0.02, `${(worst * 1000).toFixed(0)} mm`);
  // a snapshot is a copy: later swinging does not move it
  const R0 = Array.from(snap[0].swing.R);
  swing(hingesOf([brk(FOREARM, 0, -6)]), anglesWith({}), 0.5);
  assert.deepEqual(Array.from(snap[0].swing.R), R0);
});

// p turned by a piece transform `at` (x y z, then a unit quaternion x y z w)
function turnBy(at, p) {
  const [x, y, z, qx, qy, qz, qw] = at;
  const tx = 2 * (qy * p[2] - qz * p[1]), ty = 2 * (qz * p[0] - qx * p[2]), tz = 2 * (qx * p[1] - qy * p[0]);
  return [p[0] + qw * tx + (qy * tz - qz * ty) + x, p[1] + qw * ty + (qz * tx - qx * tz) + y, p[2] + qw * tz + (qx * ty - qy * tx) + z];
}
