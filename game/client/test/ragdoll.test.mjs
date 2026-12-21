// Readout and bodies, slice 1: the ragdoll (ragdoll.js).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { load } from "./load.mjs";

load(["movement.js", "mat.js", "rig.js", "ik.js", "motion.js", "attack.js", "voxels.js", "net.js", "cut.js", "pieces.js", "ragdoll.js"]);
const { Rig, Cut, Net, Voxels, Pieces, Ragdoll, Place } = window;

const poses = JSON.parse(fs.readFileSync(new URL("../../tests/fixtures/poses.json", import.meta.url)));
const rig = Rig.build(poses.anatomy, poses.voxel_mm);
const skin = Rig.skin(rig, poses.voxel_mm);
const VM = poses.voxel_mm / 1000, HALF = VM / 2;

// the clone as a fresh arena spawns it, whole
function wholeBody() {
  const bytes = fs.readFileSync(new URL("./fixtures/clone.bin", import.meta.url));
  const msg = Net.decode(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  const set = Voxels.create();
  for (const v of msg.voxels) Voxels.put(set, v.part, v.x, v.y, v.z, v.tissue, v.state);
  return Cut.rigid(set, skin, VM);
}
// the body standing at `pos` facing yaw
function standing(pos = [0, 0, 0], yaw = 0) {
  return Rig.matrices(rig, { pos, yaw, pitch: 0, roll: 0 }, Rig.zero(rig));
}
const ints = (pos = [0, 0, 0], yaw = 0) => [pos[0] * 1000, pos[1] * 1000, pos[2] * 1000, yaw * 1000, 0, 0, 0, ...new Array(35).fill(0)];
const env = { gravity: 9.81, place: Place.current() };

function run(rd, seconds, fps = 60) {
  const out = [];
  for (let t = 0; t < seconds; t += 1 / fps) out.push(Ragdoll.step(rd, 1 / fps, env));
  return out;
}
// the lowest point of the body's voxels as the pose ints draw it
function lowest(body, bones) {
  const w = Cut.place(body, bones);
  let lo = Infinity;
  for (let i = 0; i < body.count; i++) lo = Math.min(lo, w[3 * i + 1]);
  return lo - HALF;
}
const drawn = (p) => { const { root, angles } = Pieces.pose(rig, p); return Rig.matrices(rig, root, Rig.clamp(rig, angles)); };

test("a_body_of_one_bone_is_no_ragdoll", () => {
  const body = wholeBody(), keep = [];
  for (let i = 0; i < body.count; i++) if (body.bone[i] === 0) keep.push(i);
  const one = { count: keep.length, bone: Uint16Array.from(keep.map((i) => body.bone[i])), local: Float32Array.from(keep.flatMap((i) => [body.local[3 * i], body.local[3 * i + 1], body.local[3 * i + 2]])) };
  assert.equal(Ragdoll.make(rig, one, HALF, standing()), null);
});

test("a_whole_body_is_its_rig_bones_jointed", () => {
  const rd = Ragdoll.make(rig, wholeBody(), HALF, standing(), { voxelM: VM, density: 1000 });
  assert.equal(rd.bodies.length, rig.bones.length);
  assert.equal(rd.joints.length, rig.bones.length - 1);
  assert.equal(rig.bones[rd.root].id, "hips");
  // standing as made: read back as the pose it was made in
  const p = Ragdoll.pose(rd, ints([1, 0, 2], 0.5));
  assert.deepEqual(p.slice(0, 7), ints([0, 0, 0], 0).slice(0, 7));
  for (let i = 7; i < 42; i++) assert.ok(Math.abs(p[i]) <= 1, `${i}: ${p[i]}`);
  const turned = Ragdoll.make(rig, wholeBody(), HALF, standing([1, 0, 2], 0.5), { voxelM: VM });
  const q = Ragdoll.pose(turned, null);
  assert.deepEqual(q.slice(0, 7).map((v) => Math.round(v / 2)), [500, 0, 1000, 250, 0, 0, 0]);
});

test("a_limp_body_falls_folds_and_lies_on_the_floor_inside_its_limits", () => {
  const body = wholeBody(), rd = Ragdoll.make(rig, body, HALF, standing(), { voxelM: VM, density: 1000 });
  // a small push forward at the chest: it topples
  Ragdoll.impulse(rd, [0, 1.4, 0.1], [0, 0, -15]);
  const steps = run(rd, 5);
  assert.ok(steps.some((s) => s.touched));
  const p = Ragdoll.pose(rd, null), bones = drawn(p);
  // lying: the hips low, the head low
  assert.ok(bones[16 * rd.root + 13] < 0.45, `hips at ${bones[16 * rd.root + 13]}`);
  const head = rig.bones.findIndex((b) => b.id === "head");
  assert.ok(bones[16 * head + 13] < 0.5, `head at ${bones[16 * head + 13]}`);
  // on the floor, not through it (a voxel's worth)
  const lo = lowest(body, bones);
  assert.ok(lo > -0.04 && lo < 0.05, `lowest ${lo}`);
  // every angle inside its joint's limits (the server's clamp changes nothing)
  let at = 7;
  for (const [key, cnt] of Cut.JOINT_ORDER) {
    const dofs = rig.joints[key].dofs;
    for (let d = 0; d < cnt; d++, at++) assert.ok(p[at] >= dofs[d].lo * 100 && p[at] <= dofs[d].hi * 100, `${key} ${d}: ${p[at]}`);
  }
  // drawn where it is simulated: each bone's place within a few cm
  for (let b = 0; b < rig.bones.length; b++) {
    const m = Ragdoll.boneMatrix(rd, b);
    const d = Math.hypot(m[12] - bones[16 * b + 12], m[13] - bones[16 * b + 13], m[14] - bones[16 * b + 14]);
    assert.ok(d < 0.03, `${rig.bones[b].id} drawn ${d.toFixed(3)} m off`);
  }
  assert.ok(rd.asleep, "it comes to rest");
});

test("a_hard_meeting_with_the_floor_is_a_blow_once_dropped_high", () => {
  const rd = Ragdoll.make(rig, wholeBody(), HALF, standing([0, 1.5, 0]), { voxelM: VM });
  Ragdoll.start(rd, [0, 0, 0, 0.5, 0, 0]);
  const blows = run(rd, 2).filter((s) => s.blow);
  assert.ok(blows.length > 0 && blows[0].blow.speed > 3, JSON.stringify(blows[0]));
  // lying still on the floor, nothing more
  const after = run(rd, 1).filter((s) => s.blow);
  assert.equal(after.length, 0);
});

test("a_piece_reads_back_as_its_at_and_frozen_angles_below_its_root", () => {
  const body = wholeBody(), arm = [];
  const ids = new Set(["lower-left-arm", "left-hand", "left-fingers"].map((id) => rig.bones.findIndex((b) => b.id === id)));
  for (let i = 0; i < body.count; i++) if (ids.has(body.bone[i])) arm.push(i);
  const piece = { world: new Float32Array(3 * arm.length), count: arm.length, bone: Uint16Array.from(arm.map((i) => body.bone[i])), local: Float32Array.from(arm.flatMap((i) => [body.local[3 * i], body.local[3 * i + 1], body.local[3 * i + 2]])) };
  const frozen = ints([0.5, 0, 0.5], 1);
  frozen[7 + 3] = 3000; // the left shoulder raised 30°
  const bones = drawn(frozen);
  const rd = Ragdoll.make(rig, piece, HALF, bones, { voxelM: VM, frozen });
  assert.equal(rd.bodies.length, 3);
  assert.equal(rig.bones[rd.root].id, "lower-left-arm");
  const r0 = Ragdoll.pieceAt(rd, frozen);
  assert.ok(Math.hypot(...r0.at.slice(0, 3)) < 1e-3 && Math.abs(r0.at[6]) > 0.9999, `fresh: ${r0.at}`);
  run(rd, 3);
  const r = Ragdoll.pieceAt(rd, frozen);
  // above the root: as frozen
  assert.deepEqual(r.frozen.slice(0, 7 + 6), frozen.slice(0, 7 + 6));
  // drawn by at × matrices(frozen) where the bodies lie
  const base = drawn(r.frozen), t = Pieces.transform({ at: r.at });
  for (const b of ids) {
    const m = window.Mat.multiply(t, base.subarray(16 * b, 16 * b + 16)), s = Ragdoll.boneMatrix(rd, b);
    assert.ok(Math.hypot(m[12] - s[12], m[13] - s[13], m[14] - s[14]) < 0.02, rig.bones[b].id);
  }
  // on the floor
  const lo = lowest(piece, Pieces.bones(rig, { at: r.at, frozen: r.frozen }));
  assert.ok(lo > -0.04 && lo < 0.05, `lowest ${lo}`);
});

test("a_walker_pushes_a_body_out_of_its_way", () => {
  const rd = Ragdoll.make(rig, wholeBody(), HALF, standing(), { voxelM: VM });
  Ragdoll.impulse(rd, [0, 1.4, 0.1], [0, 0, -15]);
  run(rd, 4);
  const c0 = Ragdoll.centre(rd);
  const kg = Ragdoll.push(rd, [c0[0] - 0.3, 0, c0[2]], 0.4, 1.8, [1.5, 0, 0], 0.5);
  assert.ok(kg > 0 && !rd.asleep);
  run(rd, 0.5);
  assert.ok(Ragdoll.centre(rd)[0] > c0[0] + 0.05);
});

test("cost_a_tumbling_body_a_frame", () => {
  const rd = Ragdoll.make(rig, wholeBody(), HALF, standing([0, 1, 0]), { voxelM: VM });
  Ragdoll.start(rd, [1, 0, 0, 0, 0, 2]);
  const t0 = performance.now();
  let frames = 0;
  for (; frames < 60 && !rd.asleep; frames++) { Ragdoll.step(rd, 1 / 60, env); Ragdoll.pose(rd, null); }
  const ms = (performance.now() - t0) / frames;
  console.log(`ragdoll: ${ms.toFixed(3)} ms a frame moving (${rd.bodies.reduce((s, B) => s + B.pts.length, 0)} contact points)`);
  assert.ok(ms < 4, `${ms} ms`);
});

test("a_new_unrested_corpse_falls_without_a_hit_and_reports_its_fold_once", () => {
  const id = 1001, state = Pieces.create();
  Pieces.sync(state, new Map(), 0);
  const row = [id, Pieces.BODY, 2, 1000, "-", 0, 0, 0, 0, 0, 0, 0, 10000, 0, 0, 0, 0, 0, 0, 42, ...ints()];
  Pieces.sync(state, Net.decode("pieces~\n" + row.join(" ")).pieces, 10);
  const pc = state.pieces.get(id);
  const body = wholeBody(), options = { voxelM: VM, density: 1000 };
  assert.ok(Pieces.setBody(rig, pc, body, HALF, options));
  const head = rig.bones.findIndex((b) => b.id === "head");
  const height = (piece) => Pieces.bones(rig, piece)[head * 16 + 13];
  const step = (s, frame) => Pieces.step(s, 1 / 60, { now: 10 + frame * 1000 / 60, gravity: window.Move.C.sv_gravity, place: env.place });
  assert.ok(height(pc) > 1.4);
  for (let i = 1; i <= 300; i++) step(state, i);
  assert.ok(height(pc) < 0.4);
  assert.ok(pc.rag.asleep && pc.rested);
  const rests = Pieces.reports(state).filter((line) => line.startsWith("rest "));
  assert.equal(rests.length, 1);
  const [, , ...fold] = rests[0].split(" ");
  const fresh = Pieces.create();
  const stored = [id, Pieces.BODY, 2, 1000, "-", 1, ...fold.slice(0, 7), 0, 0, 0, 0, 0, 0, ...fold.slice(7)];
  Pieces.sync(fresh, Net.decode("pieces\n" + stored.join(" ")).pieces, 10);
  const saved = fresh.pieces.get(id);
  assert.ok(Pieces.setBody(rig, saved, body, HALF, options));
  step(fresh, 1);
  assert.ok(saved.rag.asleep && saved.rested && height(saved) < 0.4);
  assert.deepEqual(Pieces.reports(fresh), []);
  Pieces.blow(fresh, id, Ragdoll.centre(saved.rag), [0, 2, -15], VM ** 3 * 1000);
  assert.ok(!saved.rag.asleep && !saved.rested);
});

for (const [kind, other] of [[Pieces.BODY, "another_corpse"], [1, "a_loose_part"]]) test("a_corpse_shares_one_awake_slot_with_" + other, () => {
  const s = Pieces.create(), body = wholeBody();
  const rows = [1001, 1002].map((id, i) =>
    [id, i ? kind : Pieces.BODY, i + 1, 1000, "-", 0, 0, 0, 0, 0, 0, 0, 10000, 0, 0, 0, 0, 0, 0, 42, ...ints([2 * i, 0, 0])].join(" "));
  Pieces.sync(s, new Map(), 0);
  Pieces.sync(s, Net.decode("pieces~\n" + rows.join("\n")).pieces, 10);
  Pieces.release(s, 1002);
  const head = rig.bones.findIndex((b) => b.id === "head");
  const k = { ...Ragdoll.DEFAULTS, awakeMax: 1 };
  for (const p of s.pieces.values()) assert.ok(Pieces.setBody(rig, p, body, HALF, { voxelM: VM, density: 1000 }));
  const heights = () => [...s.pieces.values()].map((p) => Pieces.bones(rig, p)[head * 16 + 13]);
  let last = heights();
  for (let i = 1; i <= 600; i++) {
    Pieces.step(s, 1 / 60, { now: i * 1000 / 60, gravity: window.Move.C.sv_gravity, place: env.place, rag: k });
    const next = heights();
    assert.ok(next.filter((y, j) => y !== last[j]).length <= 1, "only one body advances per frame");
    if (i === 60) assert.ok(next.every((y) => y < 1.4), "neither body waits for the other's rest");
    last = next;
  }
  const rests = Pieces.reports(s).filter((l) => l.startsWith("rest "));
  assert.ok(rests.some((l) => l.startsWith("rest 1001 ")));
  if (kind === Pieces.BODY) assert.equal(rests.length, 2);
  assert.ok(heights().every((y) => y < 0.4), "neither body was frozen in the air");
});
