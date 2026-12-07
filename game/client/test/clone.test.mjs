import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { load } from "./load.mjs";
import { loneFinish } from "./one-item-pins.mjs";

load(["movement.js", "mat.js", "rig.js", "ik.js", "motion.js", "attack.js", "voxels.js", "net.js", "cut.js", "pieces.js", "clone.js"]);
const { Rig, Motion, Attack, Voxels, Net, Cut, Pieces, Clone, Mat } = window;

// The real anatomy and voxel size, and the clone as a fresh arena spawns it.
const fixture = JSON.parse(fs.readFileSync(new URL("../../tests/fixtures/poses.json", import.meta.url), "utf8"));
const rig = Rig.build(fixture.anatomy, fixture.voxel_mm);
const skin = Rig.skin(rig, fixture.voxel_mm);
const VOXEL = fixture.voxel_mm / 1000;
const SWORD = { contact: "edged", grip_mm: 120, blade_mm: 900, half_thickness_mm: 10, contact_area: 45 };
function fixtureClone() {
  const bytes = fs.readFileSync(new URL("./fixtures/clone.bin", import.meta.url));
  const msg = Net.decode(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  const set = Voxels.create();
  for (const v of msg.voxels) Voxels.put(set, v.part, v.x, v.y, v.z, v.tissue, v.state);
  return set;
}
const HAND = rig.parts.findIndex((p) => p.id === "right-hand");
const FINGERS = rig.parts.findIndex((p) => p.id === "right-fingers");
const HOLDING = Net.decode("holds\n1 1 1 broadsword\n2 1 2 broadsword").holds;

// The clone posed standing at `root` (its motion, then its arm as `holds` says).
function poseClone(root, holds) {
  const s = { ...root, speed: 0, stride: 0, air: 0, boost: 0, t: 1, look: { yaw: 0, pitch: 0 }, travel: [0, 1] };
  const a = Clone.arm(rig, Motion.angles(rig, s, Rig.zero(rig)), holds, 1000);
  return Rig.matrices(rig, root, Rig.clamp(rig, a));
}

// The sword's voxel centres in its model frame (flat, metres).
const swordPoints = () => Float32Array.from(Attack.sword(SWORD, fixture.voxel_mm).flatMap((v) => [v.x * VOXEL, v.y * VOXEL, v.z * VOXEL]));

test("holds_decode", () => {
  assert.deepEqual([...HOLDING], [["1:1", { item: 1, weapon: "broadsword" }], ["2:1", { item: 2, weapon: "broadsword" }]]);
  assert.equal(Net.decode("holds\n").holds.size, 0);
  assert.equal(Net.decode("holds").holds.size, 0);
  assert.equal(Net.decode("holds\n2 x 2 broadsword\n2 1 2\n").holds.size, 0); // malformed lines are skipped
});

test("the_clone_carries_a_sword", () => {
  // somewhere off the origin, turned
  const root = { pos: [3, 0, -2], yaw: 1.1 };
  const bones = poseClone(root, HOLDING);
  const m = Attack.swordMatrix(rig, bones, SWORD, VOXEL);
  // the grip (model frame: between its two columns, from the pommel to the
  // guard) is within 0.02 m of the clone's right hand or fingers there (the
  // nearest of their voxels, as cubes)
  const g = Math.round(SWORD.grip_mm / fixture.voxel_mm);
  const body = Cut.rigid(fixtureClone(), skin, VOXEL);
  const world = Cut.place(body, bones);
  let best = Infinity;
  const half = VOXEL / 2;
  for (let y = -g; y <= -2; y += 0.25) {
    const grip = Mat.transformPoint(m, [-0.5 * VOXEL, y * VOXEL, 0]);
    for (let i = 0; i < body.count; i++) {
      if (body.bone[i] !== HAND && body.bone[i] !== FINGERS) continue; // (a hand's bone is its part's)
      const d = Math.hypot(...[0, 1, 2].map((k) => Math.max(0, Math.abs(world[3 * i + k] - grip[k]) - half)));
      if (d < best) best = d;
    }
  }
  assert.ok(best <= 0.02, `the grip is ${best.toFixed(3)} m from the clone's right hand`);
  // and the arm is the carried pose, not the hanging arm
  const hanging = poseClone(root, new Map());
  const d = Math.hypot(...[12, 13, 14].map((k) => bones[16 * HAND + k] - hanging[16 * HAND + k]));
  assert.ok(d > 0.05, `the carrying hand is ${d.toFixed(3)} m from the hanging one`);
});

test("the_clone_sword_is_hidden_when_holds_is_empty", () => {
  assert.equal(Clone.weapon(HOLDING).id, "broadsword");
  assert.equal(Clone.weapon(Net.decode("holds\n").holds), null);
  assert.equal(Clone.weapon(Net.decode("holds\n1 1 1 broadsword").holds), null); // only the player's
  assert.equal(Clone.weapon(Net.decode("holds\n2 0 2 broadsword").holds).hand, "left"); // either hand
  assert.equal(Clone.weapon(null), null); // not told yet
  // without it the arm is left to motion
  const s = { pos: [0, 0, 4], yaw: 0, speed: 0, stride: 0, air: 0, boost: 0, t: 1, look: { yaw: 0, pitch: 0 }, travel: [0, 1] };
  const a = Motion.angles(rig, s, Rig.zero(rig)), before = Float64Array.from(a["upper-right-arm"]);
  Clone.arm(rig, a, new Map(), 1000);
  assert.deepEqual(Array.from(a["upper-right-arm"]), Array.from(before));
});

// A decoded `pieces` entry for an item.
const item = (id, over = {}) => ({
  kind: 2, origin: 2, bornMs: 1000, item: "broadsword", rested: 0,
  at: [0, 0, 0, 0, 0, 0, 10000], vel: [0, 0, 0, 0, 0, 0], frozen: [], ...over,
});

test("an_item_is_placed_where_the_sword_was", () => {
  const state = Pieces.create();
  Pieces.sync(state, new Map(), 0); // connected
  Pieces.sync(state, new Map([[1000, item(1000)]]), 10); // a strike dropped it
  const rec = state.pieces.get(1000);
  Pieces.setShape(rec, swordPoints(), VOXEL / 2);
  const bones = poseClone({ pos: [1, 0, 3], yaw: 0.4 }, HOLDING);
  const m = Attack.swordMatrix(rig, bones, SWORD, VOXEL);
  Pieces.placeItems(state, m, [1, 0, 3]);
  const t = Pieces.transform(rec);
  for (let i = 0; i < 16; i++) assert.ok(Math.abs(t[i] - m[i]) < 1e-5, `element ${i}: ${t[i]} vs ${m[i]}`);
  // held there while not released, then it leaves from there
  Pieces.step(state, 1 / 60, { gravity: 9.8, now: 20 });
  assert.equal(rec.sim, null);
  Pieces.release(state, 1000);
  Pieces.step(state, 1 / 60, { gravity: 9.8, now: 30 });
  assert.ok(rec.sim, "moving once released");
  assert.ok(Math.hypot(rec.at[0] - m[12], rec.at[1] - m[13], rec.at[2] - m[14]) < 0.01, "it starts from the hand");
});

// The lowest world height of the sword's voxel corners under `piece`'s transform.
function lowest(piece) {
  const t = Pieces.transform(piece), p = swordPoints(), h = VOXEL / 2;
  let low = Infinity;
  for (let i = 0; i < p.length; i += 3) {
    for (const dx of [-h, h]) for (const dy of [-h, h]) for (const dz of [-h, h]) {
      low = Math.min(low, Mat.transformPoint(t, [p[i] + dx, p[i + 1] + dy, p[i + 2] + dz])[1]);
    }
  }
  return low;
}

test("an_item_falls_and_reports_rest", () => {
  const state = Pieces.create();
  Pieces.sync(state, new Map(), 0);
  Pieces.sync(state, new Map([[1000, item(1000, { vel: [800, 500, -300, 0, 0, 0] })]]), 10);
  const rec = state.pieces.get(1000);
  Pieces.setShape(rec, swordPoints(), VOXEL / 2);
  Pieces.placeItems(state, Attack.swordMatrix(rig, poseClone({ pos: [0, 0, 4], yaw: 0 }, HOLDING), SWORD, VOXEL), [0, 0, 4]);
  Pieces.release(state, 1000);
  const lines = [];
  for (let i = 0; i < 60 * 8 && !lines.length; i++) {
    Pieces.step(state, 1 / 60, { gravity: 9.8, now: 20 + i * 16 });
    lines.push(...Pieces.reports(state));
  }
  assert.equal(lines.length, 1, "one rest report");
  assert.match(lines[0], /^rest 1000( -?\d+){7}$/);
  assert.ok(Math.abs(lowest(rec)) < 0.01, `it lies on the floor (lowest corner ${lowest(rec)})`);
  // the reported ints reproduce where it is drawn
  const n = lines[0].split(" ").slice(2).map(Number);
  const back = Pieces.create();
  Pieces.sync(back, new Map([[1000, item(1000, { rested: 1, at: n })]]), 0);
  const a = Pieces.transform(rec), b = Pieces.transform(back.pieces.get(1000));
  for (let i = 0; i < 16; i++) assert.ok(Math.abs(a[i] - b[i]) < 2e-3, `element ${i}`);
  // loaded rested, it lies there and does not move
  const r = back.pieces.get(1000);
  Pieces.setShape(r, swordPoints(), VOXEL / 2);
  Pieces.placeItems(back, null, null);
  Pieces.step(back, 1 / 60, { gravity: 9.8, now: 0 });
  assert.equal(r.sim.asleep, true);
  assert.deepEqual(Pieces.reports(back), []);
});

test("an_unreported_item_loads_above_the_clone", () => {
  const state = Pieces.create();
  Pieces.sync(state, new Map([[1000, item(1000)]]), 0); // on connect, never placed
  const rec = state.pieces.get(1000);
  Pieces.setShape(rec, swordPoints(), VOXEL / 2);
  // the clone's place is not known yet: it waits
  Pieces.placeItems(state, null, null);
  Pieces.step(state, 1 / 60, { gravity: 9.8, now: 0 });
  assert.equal(rec.sim, null);
  // then from 1 m above the clone's stored place
  Pieces.placeItems(state, null, [2, 0, -3]);
  assert.deepEqual(rec.at.slice(0, 3), [2, 1, -3]);
  const lines = [];
  for (let i = 0; i < 60 * 8 && !lines.length; i++) {
    Pieces.step(state, 1 / 60, { gravity: 9.8, now: i * 16 });
    lines.push(...Pieces.reports(state));
  }
  assert.equal(lines.length, 1);
  assert.ok(Math.abs(lowest(rec)) < 0.01, "on the floor");
  assert.ok(Math.hypot(rec.at[0] - 2, rec.at[2] + 3) < 1, "near where the clone stands");
  // one reported once (a non-zero transform) is not moved there
  const other = Pieces.create();
  Pieces.sync(other, new Map([[1001, item(1001, { at: [500, 100, 500, 0, 0, 0, 10000] })]]), 0);
  Pieces.placeItems(other, null, [2, 0, -3]);
  assert.deepEqual(other.pieces.get(1001).at.slice(0, 3), [0.5, 0.1, 0.5]);
});

// ---- its place ----
const KNOBS = { evade: true, range: 1.8 };
const forward = (yaw) => [-Math.sin(yaw), -Math.cos(yaw)];
// A clone whose place is known (home), as after a bare `stance` frame.
function known() {
  const s = Clone.create();
  Clone.restore(s, null);
  return s;
}
// Steps `s` for `seconds` at 60 fps; returns the speeds it moved at.
function run(s, seconds, player, posture = 0, knobs = KNOBS) {
  const out = [];
  for (let i = 0; i < Math.round(seconds * 60); i++) out.push(Clone.step(s, 1 / 60, player, posture, knobs).speed);
  return out;
}
const facing = (s, player) => {
  const f = forward(s.yaw), dx = player[0] - s.pos[0], dz = player[2] - s.pos[2], d = Math.hypot(dx, dz);
  return (f[0] * dx + f[1] * dz) / d; // cosine of the angle off the player
};

test("it_turns_to_face_the_player", () => {
  const s = known();
  const player = [5, 0, 4]; // to its side, out of range
  // standing: up to 180°/s, so a quarter turn takes half a second
  Clone.step(s, 0.25, player, 0, KNOBS);
  assert.ok(Math.abs(s.yaw - -Math.PI / 4) < 1e-9, `turning at 180°/s: ${s.yaw}`);
  run(s, 0.5, player);
  assert.ok(facing(s, player) > 0.9999, "facing the player");
  // kneeling: 60°/s
  const k = known();
  Clone.step(k, 0.5, player, 1, KNOBS);
  assert.ok(Math.abs(k.yaw - -Math.PI / 6) < 1e-9, `turning at 60°/s: ${k.yaw}`);
  // crumpled: not at all
  const c = known();
  run(c, 2, player, 4);
  assert.equal(c.yaw, 0);
  // the player behind it: it comes round the short way
  const b = known();
  run(b, 1.2, [0.3, 0, 10]);
  assert.ok(facing(b, [0.3, 0, 10]) > 0.9999);
});

test("it_backs_away_inside_the_range_and_not_outside", () => {
  // out of range: it stays where it is
  const s = known();
  run(s, 2, [0, 0, 4 - 2.5]);
  assert.deepEqual(s.pos, [0, 0, 4]);
  // inside: straight away from the player, at its posture's pace
  for (const [posture, speed] of [[0, 2.8], [1, 0.45], [2, 0.3], [3, 0.2]]) {
    const c = known(), player = [0, 0, 3];
    const speeds = run(c, 0.5, player, posture);
    assert.ok(c.pos[2] > 4 && Math.abs(c.pos[0]) < 1e-9, `posture ${posture}: away along +z (${c.pos})`);
    assert.ok(Math.abs(Math.max(...speeds) - speed) < 1e-9, `posture ${posture}: at most ${speed} m/s (${Math.max(...speeds)})`);
  }
  // crumpled: not at all
  const c = known();
  run(c, 1, [0, 0, 3], 4);
  assert.deepEqual(c.pos, [0, 0, 4]);
  // it stops past the range and walks with the gait's travel: backwards, facing the player
  const w = known(), player = [0, 0, 3];
  run(w, 0.1, player);
  assert.ok(w.travel[1] < -0.99, `moving backwards (${w.travel})`);
  run(w, 5, player);
  const d = Math.hypot(w.pos[0] - player[0], w.pos[2] - player[2]);
  assert.ok(d > 1.8 + 0.3 && d < 1.8 + 0.3 + 0.7, `stopped just past the range (${d})`); // (0.4 at 1.6 m/s; it eases out from 2.8)
  assert.equal(w.speed, 0);
});

test("it_does_not_walk_through_a_wall", () => {
  const s = known();
  s.pos[0] = 11; s.pos[2] = 0;
  // the player on its inside, a little off the wall's normal: it backs to the wall and slides along it
  const player = [10, 0, 0.5];
  let lastZ = s.pos[2];
  for (let i = 0; i < 600; i++) {
    Clone.step(s, 1 / 60, player, 0, KNOBS);
    assert.ok(Math.abs(s.pos[0]) <= 11.4 + 1e-9 && Math.abs(s.pos[2]) <= 11.4 + 1e-9, `inside (${s.pos})`);
    assert.ok(s.pos[2] <= lastZ + 1e-12, "sliding one way only");
    lastZ = s.pos[2];
  }
  assert.ok(Math.abs(s.pos[0] - 11.4) < 1e-9, "at the wall, 0.6 m off it");
  assert.ok(s.pos[2] < -1, `slid along it (${s.pos[2]})`);
  // cornered: it stops
  const c = known();
  c.pos[0] = 11.4; c.pos[2] = 11.4;
  run(c, 1, [10.8, 0, 10.8]);
  assert.deepEqual([c.pos[0], c.pos[2]], [11.4, 11.4]);
  assert.equal(c.speed, 0);
});

test("evade_off_stands_still", () => {
  const s = known();
  run(s, 2, [0.2, 0, 3.5], 0, { evade: false, range: 1.8 });
  assert.deepEqual(s.pos, [0, 0, 4]);
  assert.equal(s.yaw, 0);
  assert.equal(s.speed, 0);
});

test("no_jitter_at_the_range_boundary", () => {
  // the player creeps up and stops just inside the range, then sways to
  // and fro by 15 cm (more than it takes the clone to slow to a stop, less
  // than the 0.3 m it backs off past the range)
  const s = known();
  const player = [0, 0, 1.5];
  let starts = 0, moving = false;
  for (let i = 0; i < 60 * 20; i++) {
    const t = i / 60;
    if (t < 3) player[2] = 1.5 + 0.3 * t; // to z 2.4: 1.6 m from the clone
    else player[2] = 2.4 + 0.15 * Math.sin((t - 3) * 2);
    const v = Clone.step(s, 1 / 60, player, 0, KNOBS).speed;
    if (v > 0 && !moving) starts++;
    moving = v > 0;
  }
  assert.equal(starts, 1, "it backed off once");
  assert.equal(moving, false, "and stays put");
});

test("posture_from_caps_and_legs", () => {
  const ALL = (1 << 2) | (1 << 3) | (1 << 4) | (1 << 5) | 1 | 2;
  const caps = (without = []) => ({ parts: 0xffff, caps: without.reduce((c, b) => c & ~(1 << b), ALL) });
  const whole = fixtureClone();
  const ids = fixture.anatomy.map((p) => p.id);
  const LL = ids.indexOf("left-leg"), LF = ids.indexOf("left-foot"), RL = ids.indexOf("right-leg"), RF = ids.indexOf("right-foot");
  const knee = skin.splits.find((sp) => sp.part === LL).below;
  // the voxels left once a leg is cut at part-local cell y `at` (all below it gone, its foot too)
  const cut = (set, leg, foot, at) => Array.from(set.voxels.values()).filter((v) => v.part !== foot && !(v.part === leg && v.y < at));
  const legs = (voxels) => Clone.legs(voxels, skin, ids);
  const intact = legs(whole.voxels.values());
  const belowL = legs(cut(whole, LL, LF, knee - 8)); // 8 cells below the knee
  const aboveL = legs(cut(whole, LL, LF, knee + 6)); // 6 cells above it
  const bothBelow = Clone.legs(cut({ voxels: new Map(cut(whole, LL, LF, knee - 8).map((v, i) => [i, v])) }, RL, RF, knee - 8), skin, ids);
  assert.ok(intact.left.shin > 0 && intact.left.thigh > 0 && intact.left.foot > 0);
  const cases = [
    ["whole", caps(), intact, 0],
    ["unconscious", caps([4]), intact, 4],
    ["dead", caps([5]), intact, 4],
    ["the left leg cannot stand (nerve), whole", caps([2]), intact, 1],
    ["the left leg lost below the knee", caps([2]), belowL, 1],
    ["the left leg lost above the knee", caps([2]), aboveL, 2],
    ["lost above the knee, the right cannot stand", caps([2, 3]), aboveL, 3],
    ["both legs lost below the knee", caps([2, 3]), bothBelow, 3],
  ];
  for (const [what, c, l, want] of cases) assert.equal(Clone.posture(c, l), want, what);
  // the voxels decide when the caps still say it stands
  assert.equal(Clone.posture(caps(), aboveL), 2);
  assert.equal(Clone.posture(null, null), 0);
});

// The stance lines a clone sends over `frames` 60 fps frames from `t0`
// (ms), its posture `postureAt(frame)` and the player at `playerAt(frame)`.
function told(s, frames, playerAt, postureAt = () => 0, t0 = 0) {
  const out = [];
  for (let i = 0; i < frames; i++) {
    const now = t0 + (i * 1000) / 60;
    Clone.step(s, 1 / 60, playerAt(i), postureAt(i), KNOBS);
    const l = Clone.report(s, now);
    if (l) { Clone.sent(s, l, now); out.push({ i, now, l }); }
  }
  return out;
}

test("stance_is_sent_when_still_and_on_posture_change_only", () => {
  // standing still out of range, facing the player already: nothing changed, nothing sent
  const s = known();
  assert.deepEqual(told(s, 120, () => [0, 0, 0]), []);
  // the player steps in for a moment: it backs off, then once still for 0.5 s it says where
  const lines = told(s, 300, (i) => (i < 30 ? [0, 0, 3] : [0, 0, -5]));
  assert.equal(lines.length, 1, lines.map((x) => x.l).join(" | "));
  assert.match(lines[0].l, /^stance 2 0 0 \d+ 0 0 0 0$/);
  const stopped = lines[0];
  // it was still for 0.5 s before it said so
  assert.ok(Number(stopped.l.split(" ")[4]) > 4000);
  // the posture changes: at once, though it does not move
  const more = told(s, 60, () => [0, 0, -5], (i) => (i < 10 ? 0 : 1), 10000);
  assert.equal(more.length, 1);
  assert.equal(more[0].i, 10);
  assert.match(more[0].l, / 1$/);
  // the server sent nothing new and nothing changed: silence
  assert.deepEqual(told(s, 120, () => [0, 0, -5], () => 1, 20000), []);
  // not before the stored stance is known
  const fresh = Clone.create();
  assert.deepEqual(told(fresh, 120, () => [0, 0, 3]), []);
});

test("stance_is_rate_limited_to_five_a_second", () => {
  // the posture flickers every frame (the worst case): at most 5 lines in any second
  const s = known();
  const lines = told(s, 60 * 4, () => [0, 0, -5], (i) => i % 2);
  for (const a of lines) {
    const within = lines.filter((b) => b.now >= a.now && b.now < a.now + 1000).length;
    assert.ok(within <= 5, `${within} within a second of ${a.now}`);
  }
  assert.ok(lines.length >= 12, `still told (${lines.length})`);
});

test("the_clone_starts_from_the_stored_stance", () => {
  const msg = Net.decode("stance\n2 -3000 0 6500 1571 0 0 1");
  assert.equal(msg.type, "stance");
  const s = Clone.create();
  Clone.restore(s, msg.stances.get(2));
  assert.deepEqual(s.pos, [-3, 0, 6.5]);
  assert.ok(Math.abs(s.yaw - 1.571) < 1e-12);
  assert.equal(s.posture, 1);
  // it says nothing back: the server has it
  assert.equal(Clone.report(s, 0), null);
  assert.deepEqual(told(s, 60, () => [5, 0, -5], () => 1), []);
  // a bare frame: home, standing, facing the player's spawn
  const bare = Net.decode("stance\n");
  assert.equal(bare.stances.size, 0);
  Clone.restore(s, bare.stances.get(2) || null);
  assert.deepEqual(s.pos, [0, 0, 4]);
  assert.equal(s.yaw, 0);
  assert.equal(s.posture, 0);
  // reset likewise
  run(s, 1, [0, 0, 3]);
  Clone.reset(s);
  assert.deepEqual(s.pos, [0, 0, 4]);
  assert.equal(s.yaw, 0);
});

test("the_strike_targets_the_live_clone_position", () => {
  const s = known();
  run(s, 1, [0.5, 0, 3]); // it has moved and turned
  assert.ok(s.pos[2] > 4.5 && s.yaw !== 0);
  const angles = Rig.zero(rig);
  const blade = { base: [0, 1, 0], tip: [0, 1, 1] };
  const line = Cut.request(1, "broadsword", "light", "slash", 0, 0, 100, [blade, blade], [Clone.target(s, angles)]);
  const words = line.split(" ");
  const at = words.indexOf("A");
  assert.equal(words[at - 1], "2");
  assert.deepEqual(words.slice(at + 1, at + 5).map(Number), [Math.round(s.pos[0] * 1000), 0, Math.round(s.pos[2] * 1000), Math.round(s.yaw * 1000)]);
});

test("the_sword_leaves_the_hand_with_the_cut", () => {
  // the strike that cuts the sword hand is answered (holds without it)
  // before the blade reaches the forearm: the frame waits for the reveal,
  // so the arm still carries and a new item starts where the sword was
  const root = { pos: [1, 0, 3], yaw: 0.4 };
  const gate = Clone.holdsGate(HOLDING);
  const atStrike = Attack.swordMatrix(rig, poseClone(root, gate.shown), SWORD, VOXEL);
  Clone.holdsArrive(gate, Net.decode("holds\n1 1 1 broadsword").holds, true); // a cut runs
  assert.equal(Clone.weapon(gate.shown).id, "broadsword", "still carried until the reveal");
  const state = Pieces.create();
  Pieces.sync(state, new Map(), 0);
  Pieces.sync(state, new Map([[1001, item(1001)]]), 10);
  const rec = state.pieces.get(1001);
  Pieces.setShape(rec, swordPoints(), VOXEL / 2);
  // frames while the blade travels: the sword where the carried arm has it
  Pieces.placeItems(state, Attack.swordMatrix(rig, poseClone(root, gate.shown), SWORD, VOXEL), root.pos);
  // the reveal: the hand piece and the item go, the frame is shown
  Pieces.release(state, 1001);
  Clone.holdsReveal(gate);
  assert.equal(Clone.weapon(gate.shown), null);
  Pieces.step(state, 1 / 60, { gravity: 9.8, now: 30 });
  const d = Math.hypot(rec.at[0] - atStrike[12], rec.at[1] - atStrike[13], rec.at[2] - atStrike[14]);
  assert.ok(d < 0.05, `the item starts ${d.toFixed(3)} m from the sword at the strike`);
  // (shown at once, the arm would have dropped it from the hanging hand)
  const hanging = Attack.swordMatrix(rig, poseClone(root, gate.shown), SWORD, VOXEL);
  assert.ok(Math.hypot(hanging[12] - atStrike[12], hanging[13] - atStrike[13], hanging[14] - atStrike[14]) > 0.05);
  // with no cut running, a frame is shown at once
  Clone.holdsArrive(gate, HOLDING, false);
  assert.equal(Clone.weapon(gate.shown).id, "broadsword");
});

test("a_swap_during_a_reveal_is_shown_at_once", () => {
  // the player's own hands (a swap) never wait for a cut; the clone's do
  const gate = Clone.holdsGate(Net.decode("holds\n1 1 1 broadsword\n2 1 2 broadsword").holds);
  Clone.holdsArrive(gate, Net.decode("holds\n1 1 3 mace\n2 1 2 broadsword").holds, true);
  assert.deepEqual(gate.shown.get("1:1"), { item: 3, weapon: "mace" }, "the taken weapon is in the hand at once");
  assert.deepEqual(gate.shown.get("2:1"), { item: 2, weapon: "broadsword" });
  // the clone lets its sword go in the same running cut: that waits
  Clone.holdsArrive(gate, Net.decode("holds\n1 1 3 mace").holds, true);
  assert.deepEqual(gate.shown.get("1:1"), { item: 3, weapon: "mace" });
  assert.deepEqual(gate.shown.get("2:1"), { item: 2, weapon: "broadsword" }, "the clone still carries until the reveal");
  Clone.holdsReveal(gate);
  assert.equal(gate.shown.has("2:1"), false);
  assert.deepEqual(gate.shown.get("1:1"), { item: 3, weapon: "mace" });
});

test("a_dragging_or_crumpled_clone_never_carries_the_sword", () => {
  const s = { pos: [0, 0, 4], yaw: 0, speed: 0, stride: 0, air: 0, boost: 0, t: 1, look: { yaw: 0, pitch: 0 }, travel: [0, 1] };
  for (const posture of [Clone.DRAGGING, Clone.CRUMPLED]) {
    const a = Motion.angles(rig, s, Rig.zero(rig)), before = Float64Array.from(a["upper-right-arm"]);
    Clone.arm(rig, a, HOLDING, 1000, posture);
    assert.deepEqual(Array.from(a["upper-right-arm"]), Array.from(before), `posture ${posture}`);
    assert.equal(Clone.carries(HOLDING, posture), false);
  }
  assert.equal(Clone.carries(HOLDING, Clone.KNEELING), true);
});

test("it_slides_along_a_wall_at_a_steady_pace_at_any_frame_rate", () => {
  // at the +x wall, the player 1.2 m off at 30°, 45° and 60° from the
  // wall's normal: it slides along the wall at its speed's share that way
  const most = { 30: 0.7, 45: 1.0, 60: 1.2 };
  for (const deg of [30, 45, 60]) {
    const th = (deg * Math.PI) / 180, got = [];
    for (const hz of [60, 144]) {
      const c = known();
      c.pos[0] = 11.4; c.pos[2] = 0;
      for (let i = 0; i < hz * 1.5; i++) {
        Clone.step(c, 1 / hz, [c.pos[0] - 1.2 * Math.cos(th), 0, c.pos[2] - 1.2 * Math.sin(th)], 0, KNOBS);
      }
      got.push(c.speed);
    }
    assert.ok(Math.abs(got[0] - got[1]) <= 0.1 * Math.max(...got), `${deg}°: ${got.map((v) => v.toFixed(2)).join(" vs ")} m/s at 60 and 144 Hz`);
    assert.ok(Math.min(...got) >= most[deg], `${deg}°: ${got.map((v) => v.toFixed(2)).join(", ")} m/s`);
    console.log(`wall slide ${deg}°: ${got.map((v) => v.toFixed(2)).join(" m/s (60 Hz), ")} m/s (144 Hz)`);
  }
});

test("cornered_it_does_not_bank_speed", () => {
  // held in a corner with the player close, then the player moves round:
  // it eases away instead of leaving at full speed
  const c = known();
  c.pos[0] = 11.4; c.pos[2] = 11.4;
  run(c, 1, [10.8, 0, 10.8]);
  assert.equal(c.v, 0);
  Clone.step(c, 1 / 60, [11.4, 0, 10.2], 0, KNOBS); // now it can go along the wall
  assert.ok(c.speed <= 6 / 60 + 1e-9, `left at ${c.speed.toFixed(2)} m/s`);
});

test("the_clone_carries_in_either_hand", () => {
  const h = (k, item, weapon) => new Map([[k, { item, weapon }]]);
  const left = Clone.weapon(h("2:0", 2, "mace"));
  assert.deepEqual(left, { id: "mace", weapon: "mace", hand: "left" });
  assert.equal(Clone.carries(h("2:0", 2, "mace"), 0), true);
  assert.equal(Clone.carries(h("2:0", 2, "mace"), 4), false);
  assert.equal(Clone.weapon(h("2:1", 2, "mace")).hand, "right");
  assert.equal(Clone.weapon(new Map([["2:0", { item: 1, weapon: "dagger" }], ["2:1", { item: 2, weapon: "mace" }]])).id, "mace", "right first");
  assert.equal(Clone.weapon(null), null);
});

test("the_carried_pose_is_in_the_holding_hand", () => {
  const s = { pos: [0, 0, 4], yaw: 0, speed: 0, stride: 0, air: 0, boost: 0, t: 1, look: { yaw: 0, pitch: 0 }, travel: [0, 1] };
  const hold = (k) => new Map([[k, { item: 2, weapon: "broadsword" }]]);
  const joints = (side) => ["upper", "lower"].map((p) => `${p}-${side}-arm`);
  const run = (holds) => {
    const base = Motion.angles(rig, s, Rig.zero(rig));
    const before = Object.fromEntries(["left", "right"].map((side) => [side, joints(side).map((j) => Array.from(base[j]))]));
    Clone.arm(rig, base, holds, 1000, 0, SWORD);
    const moved = (side) => joints(side).some((j, n) => Array.from(base[j]).some((v, k) => v !== before[side][n][k]));
    return { left: moved("left"), right: moved("right") };
  };
  assert.deepEqual(run(hold("2:0")), { left: true, right: false });
  assert.deepEqual(run(hold("2:1")), { left: false, right: true });
});

// ---- its place when it has somewhere to go (the mind's goal) ----
test("step_with_a_goal_walks_and_turns", () => {
  const s = known(); // at [0, 0, 4], facing −z
  const goal = [3, 4], knobs = { goal, face: -Math.PI / 2, walk: 1.2 };
  const speeds = [];
  for (let i = 0; i < 30; i++) speeds.push(Clone.step(s, 1 / 60, [0, 0, 0], 0, knobs).speed);
  assert.ok(s.pos[0] > 0 && Math.abs(s.pos[2] - 4) < 1e-9, `toward +x (${s.pos})`);
  assert.ok(Math.max(...speeds) <= 1.2 + 1e-9 && speeds[0] < speeds[10], "eased up to at most the walk speed");
  assert.ok(Math.abs(s.yaw - -Math.PI / 2) < 1e-9, `turned toward face (${s.yaw})`);
  // no face: it keeps its yaw
  const k = known();
  Clone.step(k, 0.5, [0, 0, 0], 0, { goal: [3, 4], face: null, walk: 1.2 });
  assert.equal(k.yaw, 0);
});

test("step_with_a_goal_stops_at_it", () => {
  const s = known();
  const goal = [2, 3];
  for (let i = 0; i < 600; i++) Clone.step(s, 1 / 60, [0, 0, 0], 0, { goal, face: null, walk: 1.6 });
  assert.ok(Math.hypot(s.pos[0] - goal[0], s.pos[2] - goal[1]) <= 0.05 + 1e-9, `at the goal (${s.pos})`);
  assert.equal(s.speed, 0);
  // a null goal: it stays, and still turns
  const t = known();
  for (let i = 0; i < 60; i++) Clone.step(t, 1 / 60, [0, 0, 0], 0, { goal: null, face: 1, walk: 1.6 });
  assert.deepEqual(t.pos, [0, 0, 4]);
  assert.ok(Math.abs(t.yaw - 1) < 1e-9);
  // a goal beyond the wall: held inside LIMIT
  const w = known();
  for (let i = 0; i < 1200; i++) Clone.step(w, 1 / 60, [0, 0, 0], 0, { goal: [30, 30], face: null, walk: 1.6 });
  assert.ok(Math.abs(w.pos[0] - 11.4) < 1e-9 && Math.abs(w.pos[2] - 11.4) < 1e-9);
});

test("a_downed_clone_shuffles_at_its_posture_speed", () => {
  for (const [posture, speed] of [[1, 0.45], [2, 0.3], [3, 0.2]]) {
    const s = known();
    const speeds = [];
    for (let i = 0; i < 60; i++) speeds.push(Clone.step(s, 1 / 60, [0, 0, 0], posture, { goal: [8, 4], face: null, walk: 1.6 }).speed);
    assert.ok(Math.abs(Math.max(...speeds) - speed) < 1e-9, `posture ${posture}: ${Math.max(...speeds)}`);
  }
  const c = known();
  for (let i = 0; i < 60; i++) Clone.step(c, 1 / 60, [0, 0, 0], 4, { goal: [8, 4], face: 1, walk: 1.6 });
  assert.deepEqual(c.pos, [0, 0, 4]);
  assert.equal(c.yaw, 0);
});

test("step_without_a_goal_is_todays", () => {
  // numbers recorded from the function before the goal mode existed (120 steps of 1/60 from home);
  // the first re-recorded 2026-12-07 on the owner's word, when the standing pace went 1.6 -> 2.8 m/s
  const recorded = [
    [[0.4, 0, 3], 0, { pos: [-0.6239363362748933, 0, 5.55984084068724], yaw: -0.38050637711236396, speed: 0, travel: [-4.8593941370794825e-14, -1.0000000000000002] }],
    [[5, 0, 4], 1, { pos: [0, 0, 4], yaw: -1.5707963267948966, speed: 0, travel: [0, 1] }],
  ];
  for (const [player, posture, want] of recorded) {
    const s = known();
    let r;
    for (let i = 0; i < 120; i++) r = Clone.step(s, 1 / 60, player, posture, KNOBS);
    const got = [...r.pos, r.yaw, r.speed, ...r.travel], exp = [...want.pos, want.yaw, want.speed, ...want.travel];
    got.forEach((g, k) => assert.ok(Math.abs(g - exp[k]) < 1e-9, `value ${k}: ${g} vs ${exp[k]}`));
  }
  // extra knobs without a `goal` key change nothing
  const a = known(), b = known();
  for (let i = 0; i < 120; i++) {
    Clone.step(a, 1 / 60, [0.4, 0, 3], 0, KNOBS);
    Clone.step(b, 1 / 60, [0.4, 0, 3], 0, { ...KNOBS, walk: 3, face: 2 });
  }
  assert.deepEqual(a.pos, b.pos);
});

test("a_missing_walk_speed_falls_back_to_standing_pace", () => {
  for (const walk of [undefined, NaN, Infinity]) {
    const s = known();
    for (let i = 0; i < 60; i++) Clone.step(s, 1 / 60, [0, 0, 0], 0, { goal: [8, 4], face: null, walk });
    assert.ok(Number.isFinite(s.pos[0]) && s.pos[0] > 0.5 && s.speed <= 2.8 + 1e-9, `walk ${walk}: ${s.pos}`);
  }
});

test("the_holds_gate_takes_a_set_of_bodies", () => {
  const { Clone, Net } = window;
  const before = Net.decode("holds\n1 1 1 broadsword\n2 1 2 broadsword").holds;
  const after = Net.decode("holds\n1 1 3 mace").holds;
  // a set of one is today's number
  const one = Clone.holdsArrive(Clone.holdsGate(before), after, true, new Set([2]));
  const num = Clone.holdsArrive(Clone.holdsGate(before), after, true);
  assert.deepEqual([...one.shown], [...num.shown]);
  // both gated: both hands as shown until the reveal
  const both = Clone.holdsArrive(Clone.holdsGate(before), after, true, new Set([1, 2]));
  assert.deepEqual([...both.shown].sort(), [...before].sort());
  assert.equal(both.waiting, after);
  // the player's alone gated: the clone's let go at once, the player's waits
  const mine = Clone.holdsArrive(Clone.holdsGate(before), after, true, new Set([1]));
  assert.deepEqual([...mine.shown], [["1:1", before.get("1:1")]]);
  // an empty set, or no cut: all at once
  assert.deepEqual([...Clone.holdsArrive(Clone.holdsGate(before), after, true, new Set()).shown], [...after]);
  assert.deepEqual([...Clone.holdsArrive(Clone.holdsGate(before), after, false, new Set([1, 2])).shown], [...after]);
  assert.equal(Clone.holdsReveal(both).shown, after);
});

// --- the clone swings (stage 3A-3, task 4) ---

load(["overhead.js", "weapons.js", "hands.js"]);
const { Weapons, Hands, Overhead } = window;
const ROWS = {
  broadsword: { contact: "edged", grip_mm: 120, blade_mm: 900, length_mm: 900, hands: 1, half_thickness_mm: 2, contact_area: 45, zones: [{ from_mm: 0, to_mm: 900, contact: "edged", half_thickness_mm: 2, contact_area: 45 }] },
  fist: { contact: "blunt", grip_mm: 0, blade_mm: 60, length_mm: 60, hands: 1, half_thickness_mm: 30, contact_area: 30, zones: [{ from_mm: 0, to_mm: 60, contact: "blunt", half_thickness_mm: 30, contact_area: 30, soft: true }] },
};
const ARMS4 = {
  weapons: ROWS,
  attacks: {
    "broadsword/light": { base_momentum: 88, windup_ms: 180, active_ms: 160, recover_ms: 260 },
    "fist/light": { base_momentum: 30, windup_ms: 100, active_ms: 100, recover_ms: 160 },
  },
};
const standing4 = () => ({ pos: [0, 0, 4], yaw: 0, pitch: 0, roll: 0, lift: 0, speed: 0, stride: 0, air: 0, boost: 0, t: 1, look: { yaw: 0, pitch: 0 }, travel: [0, 1] });
// A clicked swing of `kind` with what `holds` give the clone, begun at 0.
function swingOf(holds, kind = "light") {
  const held = Weapons.swingFor(ARMS4, holds, 2, kind);
  const s = Overhead.beginSwing(held, kind, Attack.variant({ fwd: 0, side: 0, ground: true, boost: false }, Attack.style(held.row, held.grip), kind), 0, null, { over: true, hover: { centre: [0, 1.25, 0] }, feet: 0 }, rig, { left: true, right: true });
  return { held, s, mid: s.windup + s.active / 2, done: s.windup + s.active + s.recover + 1 };
}
const ARMSET = ["upper-right-arm", "lower-right-arm", "right-hand", "upper-left-arm", "lower-left-arm", "left-hand", "torso"];
const snap = (a) => ARMSET.map((k) => Array.from(a[k]));

test("finish_without_a_swing_is_unchanged", () => {
  for (const holds of [HOLDING, new Map()]) {
    const s1 = standing4(), s2 = standing4();
    const a = Motion.angles(rig, s1, Rig.zero(rig)), b = Motion.angles(rig, s2, Rig.zero(rig));
    const flinch = { at: 900, side: 1, push: 0.6 };
    Clone.finish(rig, s1, a, holds, flinch, 1000, holds.size ? SWORD : null, false, 1);
    Clone.finish(rig, s2, b, holds, flinch, 1000, holds.size ? SWORD : null, false, 1, null, 2);
    for (const k of Object.keys(rig.joints)) assert.deepEqual(Array.from(b[k]), Array.from(a[k]), k);
    assert.equal(b.lift, a.lift);
  }
});

test("the_clone_arm_follows_its_swing", () => {
  const holds = Net.decode("holds\n2 1 2 broadsword").holds, { held, s, mid } = swingOf(holds);
  const carry = Clone.finish(rig, standing4(), Motion.angles(rig, standing4(), Rig.zero(rig)), holds, null, mid, held.row, false, 1);
  const swung = Clone.finish(rig, standing4(), Motion.angles(rig, standing4(), Rig.zero(rig)), holds, null, mid, held.row, false, 1, s);
  // the swinging arm is not the carry's
  const d = Math.hypot(...swung["upper-right-arm"].map((v, i) => v - carry["upper-right-arm"][i]));
  assert.ok(d > 0.1, `the swinging arm is ${d.toFixed(3)} rad from the carry`);
  // it is Attack.apply's on a bare rig, held to the limits (as the player's)
  const bare = Rig.clamp(rig, Attack.apply(rig, Motion.angles(rig, standing4(), Rig.zero(rig)), s, mid, held.row, "right", 1));
  assert.deepEqual(snap(swung), snap(bare));
});

test("an_unarmed_clone_poses_a_punch", () => {
  const holds = new Map(), { held, s, mid, done } = swingOf(holds);
  assert.equal(held.weapon, Weapons.BARE);
  const hanging = Clone.finish(rig, standing4(), Motion.angles(rig, standing4(), Rig.zero(rig)), holds, null, mid, null, false, undefined);
  const punch = Clone.finish(rig, standing4(), Motion.angles(rig, standing4(), Rig.zero(rig)), holds, null, mid, null, false, undefined, s);
  const d = Math.max(...ARMSET.slice(0, 6).map((k) => Math.hypot(...punch[k].map((v, i) => v - hanging[k][i]))));
  assert.ok(d > 0.2, `the punching arm moved ${d.toFixed(3)} rad`);
  // and once it is over the arms hang as motion has them again
  const after = Clone.finish(rig, standing4(), Motion.angles(rig, standing4(), Rig.zero(rig)), holds, null, done, null, false, undefined, s);
  const still = Clone.finish(rig, standing4(), Motion.angles(rig, standing4(), Rig.zero(rig)), holds, null, done, null, false, undefined);
  assert.deepEqual(snap(after), snap(still));
  // an arm that does not work keeps hanging under the punch
  // (the light punch is the left fist's)
  const s2 = { ...standing4(), armsWork: [false, true] };
  const lame = Clone.finish(rig, s2, Motion.angles(rig, s2, Rig.zero(rig)), holds, null, mid, null, false, undefined, s);
  assert.ok(Math.hypot(...punch["upper-left-arm"].map((v, i) => v - hanging["upper-left-arm"][i])) > 0.2);
  assert.deepEqual(Array.from(lame["upper-left-arm"]), Array.from(hanging["upper-left-arm"]));
});

test("a_crumpled_clone_does_not_give", () => {
  // a clash's give (s.give, Bout.giving's) pushes a standing clone's
  // weapon arm, but not a crumpled clone's: its arms are its posture's
  const holds = Net.decode("holds\n2 1 2 broadsword").holds;
  const give = { dir: [1, 0, 0], amount: 1, metres: 0.3 };
  const posed = (s) => snap(Clone.finish(rig, s, Motion.angles(rig, s, Rig.zero(rig)), holds, null, 1000, SWORD, false, 1));
  const standing = posed(standing4()), knocked = posed({ ...standing4(), give });
  assert.notDeepEqual(knocked, standing);
  const crumpled = () => ({ ...standing4(), posture: { from: Clone.CRUMPLED, to: Clone.CRUMPLED, u: 1, snap: null, fall: 0, go: 0 } });
  assert.deepEqual(posed({ ...crumpled(), give }), posed(crumpled()));
});

test("the_give_is_as_far_as_its_knob_says", () => {
  // s.give.metres (clash.give_mm): twice the metres, the arm moves further
  const holds = Net.decode("holds\n2 1 2 broadsword").holds;
  const tipAt = (metres) => {
    const s = { ...standing4(), give: metres === null ? null : { dir: [1, 0, 0], amount: 1, metres } };
    const a = Clone.finish(rig, s, Motion.angles(rig, s, Rig.zero(rig)), holds, null, 1000, SWORD, false, 1);
    return Attack.blade(rig, Rig.matrices(rig, { pos: s.pos, yaw: s.yaw, pitch: 0, roll: 0, lift: a.lift || 0 }, a), SWORD, "right").tip;
  };
  const still = tipAt(null), near = tipAt(0.15), far = tipAt(0.3);
  assert.ok(far[0] - still[0] > near[0] - still[0] + 0.03, `0.15 m: ${near[0] - still[0]}, 0.3 m: ${far[0] - still[0]}`);
  assert.deepEqual(tipAt(0), still);
});

// --- the clone's test guard (stage 3B-2 Task 5) ---

const allJoints = (a) => Object.keys(rig.joints).map((k) => [k, Array.from(a[k])]);

test("finish_poses_the_guard_when_asked", () => {
  const holds = Net.decode("holds\n2 1 2 broadsword").holds, aim = { level: 0.5, side: -0.3 };
  const posed = (s, swing = null) => Clone.finish(rig, s, Motion.angles(rig, s, Rig.zero(rig)), holds, null, 1000, SWORD, false, 1, swing);
  // after the carried pose (Clone.arm), before the give and the second
  // hand: Attack.guard in the holding hand, then the limits and the floor
  const s = { ...standing4(), guard: { aim, weight: 1 } }, got = posed(s);
  const e = standing4(), want = Motion.angles(rig, e, Rig.zero(rig));
  Clone.arm(rig, want, holds, 1000, 0, SWORD, 1);
  Attack.guard(rig, want, SWORD, "right", 1, aim, 1);
  Motion.floor(rig, e, Rig.clamp(rig, want));
  assert.deepEqual(allJoints(got), allJoints(want));
  assert.equal(got.lift, want.lift);
  // it is not the carry's, and half risen lies between
  const carry = posed(standing4()), half = posed({ ...standing4(), guard: { aim, weight: 0.5 } });
  const d = (a, b) => Math.hypot(...a["upper-right-arm"].map((v, i) => v - b["upper-right-arm"][i]));
  assert.ok(d(got, carry) > 0.1, `the guard moved the arm ${d(got, carry)}`);
  assert.ok(d(half, carry) > 0.01 && d(half, got) > 0.01, "half risen is neither");
  // a swing running, or crumpled: no guard (the swing's arm, the posture's)
  const { s: swing, mid } = swingOf(holds);
  const swinging = (g) => Clone.finish(rig, { ...standing4(), guard: g }, Motion.angles(rig, standing4(), Rig.zero(rig)), holds, null, mid, SWORD, false, 1, swing);
  assert.deepEqual(allJoints(swinging({ aim, weight: 1 })), allJoints(swinging(undefined)));
  const crumpled = (g) => ({ ...standing4(), guard: g, posture: { from: Clone.CRUMPLED, to: Clone.CRUMPLED, u: 1, snap: null, fall: 0, go: 0 } });
  assert.deepEqual(allJoints(posed(crumpled({ aim, weight: 1 }))), allJoints(posed(crumpled(undefined))));
  // unarmed: both forearms up; an arm that does not work keeps hanging
  const bare = (s) => Clone.finish(rig, s, Motion.angles(rig, s, Rig.zero(rig)), new Map(), null, 1000, null, false, undefined);
  const hanging = bare(standing4()), up = bare({ ...standing4(), guard: { aim, weight: 1 } });
  for (const k of ["upper-left-arm", "upper-right-arm"]) assert.ok(Math.hypot(...up[k].map((v, i) => v - hanging[k][i])) > 0.2, k);
  const lame = bare({ ...standing4(), armsWork: [false, true], guard: { aim, weight: 1 } });
  assert.deepEqual(Array.from(lame["upper-left-arm"]), Array.from(hanging["upper-left-arm"]));
  assert.deepEqual(Array.from(lame["upper-right-arm"]), Array.from(up["upper-right-arm"]));
});

test("no_guard_leaves_finish_unchanged", () => {
  for (const holds of [HOLDING, new Map()]) {
    const row = holds.size ? SWORD : null;
    const flinch = { at: 900, side: 1, push: 0.6 };
    const base = (extra) => { const s = { ...standing4(), ...extra }; return Clone.finish(rig, s, Motion.angles(rig, s, Rig.zero(rig)), holds, flinch, 1000, row, false, 1); };
    const plain = base({});
    for (const extra of [{ guard: null }, { guard: undefined }, { guard: { aim: { level: 1, side: 1 }, weight: 0 } }, { guard: { aim: { level: 1, side: 1 }, weight: -0.1 } }]) {
      const got = base(extra);
      assert.deepEqual(allJoints(got), allJoints(plain), JSON.stringify(extra));
      assert.equal(got.lift, plain.lift);
    }
  }
});

// ---- 3D-1: two items (planning calls 13 and 16) ----
const DAGGER6 = { contact: "edged", grip_mm: 100, blade_mm: 280, length_mm: 280, hands: 1, half_thickness_mm: 2, contact_area: 25, zones: [{ from_mm: 0, to_mm: 280, contact: "edged", half_thickness_mm: 2, contact_area: 25, pointed: true }] };
const ARMS6 = { weapons: { ...ROWS, dagger: DAGGER6 }, attacks: { ...ARMS4.attacks, "dagger/light": { base_momentum: 50, windup_ms: 120, active_ms: 110, recover_ms: 180 } } };
const PAIR = new Map([["2:1", { item: 2, weapon: "broadsword" }], ["2:0", { item: 6, weapon: "dagger" }]]);
const LONE = Net.decode("holds\n2 1 2 broadsword").holds;
const LEFT_ARM = ["upper-left-arm", "lower-left-arm", "left-hand"], RIGHT_ARM = ["upper-right-arm", "lower-right-arm", "right-hand"];
const handAt = (a, s, side) => {
  // (from its shoulder: a tired body also heaves lower as a whole)
  const m = Rig.matrices(rig, { pos: s.pos, yaw: s.yaw, pitch: 0, roll: 0, lift: a.lift || 0 }, a), i = rig.parts.findIndex((p) => p.id === `${side}-hand`), j = rig.parts.findIndex((p) => p.id === `upper-${side}-arm`);
  return [0, 1, 2].map((k) => m[16 * i + 12 + k] - m[16 * j + 12 + k]);
};

test("the_clones_weapon_hand_is_the_right_else_the_left", () => {
  const h = (entries) => new Map(entries.map(([k, item, weapon]) => [k, { item, weapon }]));
  assert.equal(Clone.weapon(PAIR).hand, "right", "the right when it holds a weapon");
  assert.equal(Clone.weapon(PAIR).weapon, "broadsword");
  assert.equal(Clone.weapon(h([["2:0", 6, "dagger"]])).hand, "left", "else the left");
  assert.equal(Clone.weapon(h([["2:1", 3], ["2:0", 6, "dagger"]])).hand, "left", "an item whose weapon is not known holds nothing");
  assert.equal(Clone.weapon(h([["1:1", 2, "broadsword"]])), null, "another body's");
  assert.equal(Clone.weapon(h([["1:0", 2, "mace"]]), 1).hand, "left", "any body's by `body`");
  assert.equal(Clone.weapon(new Map()), null);
});

test("finish_poses_both_carried_items", () => {
  const s = standing4(), got = Clone.finish(rig, s, Motion.angles(rig, s, Rig.zero(rig)), PAIR, null, 1000, SWORD, false, 1, null, 2, ARMS6);
  const e = standing4(), want = Motion.angles(rig, e, Rig.zero(rig));
  Attack.carry(rig, want, DAGGER6, "left", 1, true);
  Attack.carry(rig, want, ROWS.broadsword, "right", 1, true);
  Motion.floor(rig, e, Rig.clamp(rig, want));
  assert.deepEqual(allJoints(got), allJoints(want));
  // without the rows it is today's: the weapon hand's carry only
  const today = Clone.finish(rig, standing4(), Motion.angles(rig, standing4(), Rig.zero(rig)), PAIR, null, 1000, SWORD, false, 1);
  assert.notDeepEqual(LEFT_ARM.map((k) => Array.from(got[k])), LEFT_ARM.map((k) => Array.from(today[k])), "the left arm carries the dagger");
  // a swing of the weapon hand's item: its own arm only, the dagger's carry kept
  const held = { ...Weapons.swingFor(ARMS6, PAIR, 2, "light", "right"), paired: true };
  const swing = Overhead.beginSwing(held, "light", "slash", 0, null, { over: false, pitch: 0, feet: 0 }, rig, { left: true, right: true });
  assert.equal(swing.carry, "side");
  for (const t of [swing.windup / 2, swing.windup + swing.active / 2, swing.windup + swing.active + swing.recover / 2]) {
    const sw = Clone.finish(rig, standing4(), Motion.angles(rig, standing4(), Rig.zero(rig)), PAIR, null, t, held.row, false, 1, swing, 2, ARMS6);
    for (const k of LEFT_ARM) assert.deepEqual(Array.from(sw[k]), Array.from(got[k]), `${k} keeps the dagger's carry at ${t}`);
    assert.notDeepEqual(Array.from(sw["upper-right-arm"]), Array.from(got["upper-right-arm"]));
  }
  // a guard of the guarding item (here the sword: Guard.hand's) raises only its arm
  const aim = { level: 0, side: 0 };
  const up = Clone.finish(rig, { ...standing4(), guard: { aim, weight: 1, hand: "right", row: ROWS.broadsword } }, Motion.angles(rig, standing4(), Rig.zero(rig)), PAIR, null, 1000, SWORD, false, 1, null, 2, ARMS6);
  for (const k of LEFT_ARM) assert.deepEqual(Array.from(up[k]), Array.from(got[k]), `${k}: the dagger stays carried`);
  assert.notDeepEqual(Array.from(up["upper-right-arm"]), Array.from(got["upper-right-arm"]));
  const upLeft = Clone.finish(rig, { ...standing4(), guard: { aim, weight: 1, hand: "left", row: DAGGER6 } }, Motion.angles(rig, standing4(), Rig.zero(rig)), PAIR, null, 1000, SWORD, false, 1, null, 2, ARMS6);
  for (const k of RIGHT_ARM) assert.deepEqual(Array.from(upLeft[k]), Array.from(got[k]), `${k}: the sword stays carried`);
});

test("finish_with_one_item_is_unchanged", () => {
  // as before this stage (recorded at ced5c11 by one-item-pins.mjs: never
  // re-record): fresh, tired, guarding, knocked; without the rows and with
  assert.equal(loneFinish(rig), "08b7dc24fdec3987e7af55f9b88f008ab97e2b3e");
  assert.equal(loneFinish(rig, true), "08b7dc24fdec3987e7af55f9b88f008ab97e2b3e", "given the rows");
  const flinch = { at: 900, side: 1, push: 0.6 }, aim = { level: 0.5, side: -0.3 };
  for (const holds of [LONE, new Map([["2:0", { item: 6, weapon: "dagger" }]]), new Map()]) {
    const row = holds.size ? (holds.has("2:0") ? DAGGER6 : SWORD) : null;
    for (const extra of [{}, { breath: { sag: 1, gasp: 0.5 } }, { guard: { aim, weight: 1 } }, { guard: { aim, weight: 0.4 }, breath: { sag: 0.7, gasp: 0 } }, { give: { dir: [1, 0, 0], amount: 1, metres: 0.3 } }]) {
      const run = (arms) => { const s = { ...standing4(), ...extra }; return Clone.finish(rig, s, Motion.angles(rig, s, Rig.zero(rig)), holds, flinch, 1000, row, false, 1, null, 2, arms); };
      const today = run(undefined), now = run(ARMS6);
      assert.deepEqual(allJoints(now), allJoints(today), JSON.stringify(extra));
      assert.equal(now.lift, today.lift);
    }
    if (!holds.size) continue;
    // with a swing too
    const { held, s: swing, mid } = swingOf(holds === LONE ? holds : LONE);
    const sw = (arms) => Clone.finish(rig, standing4(), Motion.angles(rig, standing4(), Rig.zero(rig)), LONE, null, mid, held.row, false, 1, swing, 2, arms);
    assert.deepEqual(allJoints(sw(ARMS6)), allJoints(sw(undefined)));
  }
});

test("a_one_arm_punch_keeps_the_held_items_carry", () => {
  // one item held, a punch from the empty hand's button (one arm: Weapons
  // swingFor's oneArm): the arm holding the item keeps its carry the whole punch
  for (const [held, button] of [["right", "left"], ["left", "right"]]) {
    const holds = new Map([[`2:${held === "right" ? 1 : 0}`, { item: 2, weapon: "broadsword" }]]);
    const h = Weapons.swingFor(ARMS4, holds, 2, "light", button);
    assert.equal(h.oneArm, true);
    const swing = Overhead.beginSwing(h, "light", "jab", 0, null, { over: false, pitch: 0, feet: 0 }, rig, { left: true, right: true });
    assert.equal(swing.hand, button);
    const carried = Clone.finish(rig, standing4(), Motion.angles(rig, standing4(), Rig.zero(rig)), holds, null, 1000, SWORD, false, 1);
    const arm = held === "right" ? RIGHT_ARM : LEFT_ARM, fist = held === "right" ? LEFT_ARM : RIGHT_ARM;
    for (const t of [10, swing.windup, swing.windup + swing.active / 2, swing.windup + swing.active + swing.recover / 2]) {
      const a = Clone.finish(rig, standing4(), Motion.angles(rig, standing4(), Rig.zero(rig)), holds, null, t, SWORD, false, 1, swing);
      for (const k of arm) assert.deepEqual(Array.from(a[k]), Array.from(carried[k]), `${held} holds, ${button} punches at ${t}: ${k} carried`);
    }
    const mid = Clone.finish(rig, standing4(), Motion.angles(rig, standing4(), Rig.zero(rig)), holds, null, swing.windup + swing.active / 2, SWORD, false, 1, swing);
    assert.notDeepEqual(Array.from(mid[fist[0]]), Array.from(carried[fist[0]]), "the punching arm moves");
  }
});

test("a_guard_hand_without_its_row_or_a_missing_row_is_said_aloud", () => {
  const was = console.error, said = [];
  console.error = (m) => said.push(m);
  try {
    const aim = { level: 0, side: 0 };
    const posed = (g, arms = ARMS6, holds = PAIR) => Clone.finish(rig, { ...standing4(), guard: g }, Motion.angles(rig, standing4(), Rig.zero(rig)), holds, null, 1000, SWORD, false, 1, null, 2, arms);
    // the left named without its row: the weapon hand guards, said once
    const got = posed({ aim, weight: 1, hand: "left" }), mine = posed({ aim, weight: 1 });
    assert.deepEqual(allJoints(got), allJoints(mine));
    assert.equal(said.length, 1);
    posed({ aim, weight: 1, hand: "left" });
    assert.equal(said.length, 1, "once");
    // the weapon hand named without a row: its own row, nothing said
    assert.deepEqual(allJoints(posed({ aim, weight: 1, hand: "right" })), allJoints(mine));
    assert.equal(said.length, 1);
    // the grip is kept: given, or the weapon hand's
    const g2 = posed({ aim, weight: 1, hand: "right", row: ROWS.broadsword, grip: 1 });
    assert.deepEqual(allJoints(g2), allJoints(posed({ aim, weight: 1, hand: "right", row: ROWS.broadsword })));
    // a held item with no row in the arms rows: its carry is not posed, said
    posed(undefined, { weapons: { broadsword: ROWS.broadsword }, attacks: ARMS6.attacks });
    assert.equal(said.length, 2);
    assert.ok(/dagger/.test(said[1]));
  } finally { console.error = was; }
});

test("a_tired_pair_hangs_lower_on_both_sides", () => {
  const run = (holds, breath, arms, row = SWORD) => { const s = { ...standing4(), ...(breath ? { breath } : {}) }; return { s, a: Clone.finish(rig, s, Motion.angles(rig, s, Rig.zero(rig)), holds, null, 1000, row, false, 1, null, 2, arms) }; };
  const fresh = run(PAIR, null, ARMS6), tired = run(PAIR, { sag: 1, gasp: 0 }, ARMS6);
  // the same tired body with both items carried and no sag
  const unsagged = (() => {
    const s = { ...standing4(), breath: { sag: 1, gasp: 0 } }, a = Motion.angles(rig, s, Rig.zero(rig));
    Attack.carry(rig, a, DAGGER6, "left", 1, true);
    Attack.carry(rig, a, ROWS.broadsword, "right", 1, true);
    return { s, a: Motion.floor(rig, s, Rig.clamp(rig, a)) };
  })();
  for (const side of ["left", "right"]) {
    const u = handAt(unsagged.a, unsagged.s, side)[1], t = handAt(tired.a, tired.s, side)[1];
    assert.ok(t < u - 0.005, `the ${side} hand hangs lower than its carry (${t.toFixed(3)} / ${u.toFixed(3)})`);
  }
  for (const side of ["left", "right"]) {
    // (the side carry already hangs near the arm's reach: about 2 cm lower at full sag, Hands.lower stops at straight down)
    const f = handAt(fresh.a, fresh.s, side)[1], t = handAt(tired.a, tired.s, side)[1];
    assert.ok(t < f - 0.005, `the ${side} hand hangs lower tired (${t.toFixed(3)} / ${f.toFixed(3)})`);
  }
  // as a guard rises only the guarding hand's sag lessens
  const guarded = run(PAIR, { sag: 1, gasp: 0 }, ARMS6);
  const g = (() => { const s = { ...standing4(), breath: { sag: 1, gasp: 0 }, guard: { aim: { level: 0, side: 0 }, weight: 1, hand: "right", row: ROWS.broadsword } }; return { s, a: Clone.finish(rig, s, Motion.angles(rig, s, Rig.zero(rig)), PAIR, null, 1000, SWORD, false, 1, null, 2, ARMS6) }; })();
  for (const k of LEFT_ARM) assert.deepEqual(Array.from(g.a[k]), Array.from(guarded.a[k]), `${k}: the carried dagger still hangs tired`);
  // a lone item's tired pose is today's
  const lone = run(LONE, { sag: 1, gasp: 0.4 }, ARMS6), today = run(LONE, { sag: 1, gasp: 0.4 }, undefined);
  assert.deepEqual(allJoints(lone.a), allJoints(today.a));
});

// ---- 3C: the clone's test dash (T; R4) ----
const DT = 1 / 60;
const PASSIVE_STILL = { evade: false, range: 1.8 };
// `s` stepped `n` frames of 1/60 against the player at `player`, the dash
// order given on the first frame only (`order`), with `knobs`.
function dashRun(s, n, player, knobs, order = { dash: true }, posture = 0) {
  const seen = [];
  for (let i = 0; i < n; i++) {
    Clone.step(s, DT, player, posture, knobs, undefined, i === 0 ? order : undefined);
    seen.push({ pos: s.pos.slice(), dash: s.dash ? { ...s.dash } : null });
  }
  return seen;
}

test("the_test_dash_goes_straight_back_about_two_and_a_half_metres", () => {
  const frames = Math.ceil(window.Move.C.BOOST_MS / (1000 * DT)); // the dash's own frames
  for (const [name, knobs] of [["passive", PASSIVE_STILL], ["passive evading", KNOBS], ["fighting", { goal: null, face: 0, walk: 1.6 }]]) {
    const s = known(); // at [0, 0, 4], facing the player at the centre
    const seen = dashRun(s, frames, [0, 0, 0], knobs);
    assert.ok(seen[0].dash && seen[0].dash.elapsed > 0, `${name}: dashing on the first frame`);
    assert.equal(s.dashes, 1, `${name}: counted`);
    assert.equal(s.dash, null, `${name}: over after BOOST_MS`);
    assert.ok(Math.abs(s.pos[0]) < 1e-9, `${name}: straight back (${s.pos})`);
    const back = s.pos[2] - 4;
    assert.ok(Math.abs(back - window.Move.C.BOOST_SPEED * window.Move.C.BOOST_MS / 1000) < 0.05, `${name}: ${back.toFixed(3)} m in the dash`);
    // then it slides to a stop as the player does after a tap (speed at
    // most BOOST_EXIT, Move's friction): about 4 m in all, not much more
    for (let i = 0; i < 180; i++) Clone.step(s, DT, [0, 0, 0], 0, knobs);
    const all = s.pos[2] - 4;
    assert.ok(all > back + 0.5 && all < 4.3, `${name}: ${all.toFixed(3)} m in all`);
    assert.ok(Math.abs(s.yaw) < 1e-9, `${name}: still facing the player`);
  }
  // tired, slower (boostScale): shorter in the same time
  const t = known();
  dashRun(t, frames, [0, 0, 0], PASSIVE_STILL, { dash: true, boostScale: 0.5 });
  assert.ok(Math.abs(t.pos[2] - 4 - 1.25) < 0.05, `tired: ${t.pos[2] - 4}`);
  // the pose's drop follows the dash's time (Crouch.dashDrop reads `elapsed`)
  const d = known();
  const seen = dashRun(d, frames, [0, 0, 0], PASSIVE_STILL);
  for (let i = 1; i < seen.length; i++) if (seen[i].dash) assert.ok(seen[i].dash.elapsed > seen[i - 1].dash.elapsed);
});

test("the_test_dash_uses_the_players_dash_rule", () => {
  // one rule for both bodies: the clone's test dash asks Move for its
  // speed, its length and its exit (Move.dashSpeed / dashLeft / dashOver /
  // dashExit), so a change to the player's dash reaches it
  const M = window.Move, kept = { dashSpeed: M.dashSpeed, dashLeft: M.dashLeft, dashOver: M.dashOver, dashExit: M.dashExit };
  const asked = { dashSpeed: 0, dashLeft: 0, dashOver: 0, dashExit: 0 };
  for (const k of Object.keys(kept)) M[k] = (...a) => { asked[k]++; return kept[k](...a); };
  try {
    const s = known();
    dashRun(s, Math.ceil(M.C.BOOST_MS / (1000 * DT)) + 1, [0, 0, 0], PASSIVE_STILL);
    for (const [k, n] of Object.entries(asked)) assert.ok(n > 0, `${k} asked ${n} times`);
  } finally {
    Object.assign(M, kept);
  }
  // and the player's own dash keeps its figures through them
  assert.equal(M.dashSpeed(0.5), M.C.BOOST_SPEED * 0.5);
  assert.equal(M.dashSpeed(undefined), M.C.BOOST_SPEED);
  assert.equal(M.dashExit(12.5, 0), M.C.BOOST_EXIT);
  assert.equal(M.dashExit(12.5, 8), 8);
  assert.equal(M.dashOver(M.C.BOOST_MS), true);
});

test("the_test_dash_stops_at_the_wall", () => {
  const s = Clone.create();
  Clone.restore(s, { pos: [0, 0, 10500], yaw: 0, posture: 0 });
  dashRun(s, 60, [0, 0, 8], PASSIVE_STILL);
  assert.ok(Math.abs(s.pos[2] - Clone.LIMIT) < 1e-9, `held at the wall's limit (${s.pos})`);
  assert.ok(Math.abs(s.pos[0]) < 1e-9);
  // along a wall: it slides, held inside
  const a = Clone.create();
  Clone.restore(a, { pos: [11000, 0, 0], yaw: 0, posture: 0 });
  dashRun(a, 60, [9, 0, -1], PASSIVE_STILL);
  assert.ok(a.pos[0] <= Clone.LIMIT + 1e-9 && a.pos[2] > 0.3, `${a.pos}`);
});

test("no_dash_when_down_or_already_dashing", () => {
  for (const posture of [1, 2, 3, 4]) {
    const s = known();
    dashRun(s, 30, [0, 0, 0], PASSIVE_STILL, { dash: true }, posture);
    assert.equal(s.dashes, 0, `posture ${posture}`);
    assert.deepEqual(s.pos, [0, 0, 4]);
  }
  // asked while down (crouched, opened: Move's `down`): refused
  const c = known();
  dashRun(c, 30, [0, 0, 0], PASSIVE_STILL, { dash: true, down: true });
  assert.equal(c.dashes, 0);
  // asked again while dashing: the one running goes on, not counted twice
  const r = known();
  Clone.step(r, DT, [0, 0, 0], 0, PASSIVE_STILL, undefined, { dash: true });
  const at = r.dash.elapsed;
  Clone.step(r, DT, [0, 0, 0], 0, PASSIVE_STILL, undefined, { dash: true });
  assert.equal(r.dashes, 1);
  assert.ok(r.dash.elapsed > at);
  // a body going down mid-dash ends it (as Move's `down`)
  const g = known();
  Clone.step(g, DT, [0, 0, 0], 0, PASSIVE_STILL, undefined, { dash: true });
  Clone.step(g, DT, [0, 0, 0], 0, PASSIVE_STILL, undefined, { down: true });
  assert.equal(g.dash, null);
  const k = known();
  Clone.step(k, DT, [0, 0, 0], 0, PASSIVE_STILL, undefined, { dash: true });
  Clone.step(k, DT, [0, 0, 0], 1, PASSIVE_STILL);
  assert.equal(k.dash, null);
  // the R key (restore) forgets a running dash
  const h = known();
  Clone.step(h, DT, [0, 0, 0], 0, PASSIVE_STILL, undefined, { dash: true });
  Clone.reset(h);
  assert.equal(h.dash, null);
  assert.deepEqual(h.pos, Clone.HOME);
});

test("no_order_is_todays_step", () => {
  // bit-identical with no order, an undefined one or one asking nothing,
  // both paths (evading, and walking to a goal)
  const paths = [
    [KNOBS, (i) => [0.4 + 0.01 * i, 0, 3]],
    [{ goal: [3, 2], face: 1, walk: 1.6 }, () => [0, 0, 0]],
    [{ goal: [-2, 6], face: -0.5, walk: 1.2 }, () => [0, 0, 0]],
  ];
  for (const [knobs, playerAt] of paths) {
    const a = known(), b = known(), c = known();
    for (let i = 0; i < 240; i++) {
      const ra = Clone.step(a, DT, playerAt(i), 0, knobs);
      const rb = Clone.step(b, DT, playerAt(i), 0, knobs, undefined, undefined);
      const rc = Clone.step(c, DT, playerAt(i), 0, knobs, undefined, { dash: false });
      assert.deepEqual(rb, ra);
      assert.deepEqual(rc, ra);
    }
    assert.deepEqual(b, a);
    assert.deepEqual(c, a);
  }
});

// --- N: the clone's loadouts (stage 3D-3, Task 9) ---

// What the server does with a loadout line (rack.rs): `swap 2 rack <p> 0`
// takes place p's item into the left, the left's item going home; `put 2
// 0 home` puts the left's item home. Each item's home: the spawn's place.
function served(line, holds, rack) {
  const HOMES = { 3: 1, 4: 2, 5: 3, 6: 4, 7: 5, 8: 6, 9: 7, 10: 8 };
  const left = holds.get("2:0"), m = line.match(/^swap 2 rack (\d) 0$/), put = /^put 2 0 home$/.test(line);
  assert.ok(m || put, line);
  if (left) rack.set(HOMES[left.item], left);
  holds.delete("2:0");
  if (m) { holds.set("2:0", rack.get(Number(m[1]))); rack.set(Number(m[1]), null); }
}
const sameRack = (a, b) => JSON.stringify([...a]) === JSON.stringify([...b]);

test("n_steps_through_five_loadouts", () => {
  // (stage 3D-3b: the buckler after the kite; four loadouts in stage 3D-3)
  load(["rack.js"]);
  const { Rack } = window, holds = Rack.spawnHolds(1, 2), rack = Rack.SPAWN();
  assert.deepEqual(Clone.LOADOUTS, ["round-shield", "kite-shield", "buckler", "dagger", null]);
  const steps = [];
  for (let i = 0; i < 5; i++) {
    const s = Clone.loadoutStep(holds, rack);
    assert.ok(s, `step ${i}`);
    steps.push([s.line, s.note]);
    served(s.line, holds, rack);
  }
  assert.deepEqual(steps, [
    ["swap 2 rack 7 0", "clone: broadsword + kite shield"],
    ["swap 2 rack 8 0", "clone: broadsword + buckler"],
    ["swap 2 rack 4 0", "clone: broadsword + dagger"],
    ["put 2 0 home", "clone: broadsword"],
    ["swap 2 rack 6 0", "clone: broadsword + round shield"],
  ]);
  // back to the first, nothing left on the floor
  assert.deepEqual([...holds].sort(), [...Rack.spawnHolds(1, 2)].sort());
  assert.ok(sameRack(rack, Rack.SPAWN()));
  // a swap names the item it asks for (Rack.swapSent's), a put none
  assert.equal(Clone.loadoutStep(holds, rack).item, 9);
});

test("n_skips_a_loadout_whose_item_is_taken", () => {
  load(["rack.js"]);
  const { Rack } = window, holds = Rack.spawnHolds(1, 2), rack = new Map([...Rack.SPAWN()].filter(([p]) => p < Rack.PER)); // (the player's rack alone: the clone's copies, stage 3E-5, would stand in)
  // the player has taken the kite: from the round shield, the buckler
  // (stage 3D-3b; the dagger in stage 3D-3)
  rack.set(7, null);
  const b = Clone.loadoutStep(holds, rack);
  assert.deepEqual([b.line, b.note, b.item], ["swap 2 rack 8 0", "clone: broadsword + buckler (no kite shield on the rack)", 10]);
  // the buckler taken too: the dagger
  rack.set(8, null);
  const s = Clone.loadoutStep(holds, rack);
  assert.equal(s.line, "swap 2 rack 4 0");
  assert.equal(s.note, "clone: broadsword + dagger (no kite shield, no buckler on the rack)");
  assert.equal(s.item, 6);
  // the dagger taken too: the sword alone
  rack.set(4, null);
  assert.deepEqual([Clone.loadoutStep(holds, rack).line, Clone.loadoutStep(holds, rack).note], ["put 2 0 home", "clone: broadsword (no kite shield, no buckler, no dagger on the rack)"]);
  // the sword alone, the round shield taken: the kite, if it is back
  holds.delete("2:0"); rack.set(6, null); rack.set(7, { item: 9, weapon: "kite-shield" });
  assert.equal(Clone.loadoutStep(holds, rack).note, "clone: broadsword + kite shield (no round shield on the rack)");
  // nothing on the rack to take and nothing to put: no step
  rack.set(7, null);
  assert.equal(Clone.loadoutStep(holds, rack), null);
});

test("n_skips_the_buckler_when_the_player_has_it", () => {
  // (stage 3D-3b) place 8 empty: after the kite comes the dagger
  load(["rack.js"]);
  const { Rack } = window, holds = Rack.spawnHolds(1, 2), rack = new Map([...Rack.SPAWN()].filter(([p]) => p < Rack.PER)); // (the player's rack alone: the clone's copies, stage 3E-5, would stand in)
  rack.set(8, null);
  const k = Clone.loadoutStep(holds, rack);
  assert.deepEqual([k.line, k.note], ["swap 2 rack 7 0", "clone: broadsword + kite shield"]);
  served(k.line, holds, rack);
  const s = Clone.loadoutStep(holds, rack);
  assert.deepEqual([s.line, s.note, s.item], ["swap 2 rack 4 0", "clone: broadsword + dagger (no buckler on the rack)", 6]);
});

test("n_is_gated_as_a_rack_action_and_its_note_follows_what_was_sent", () => {
  load(["rack.js"]);
  const { Rack } = window, holds = Rack.spawnHolds(1, 2), rack = Rack.SPAWN();
  const at = { holds, rack, panel: false, swinging: false, connected: true };
  // not connected: said, nothing sent
  assert.deepEqual(Clone.loadoutOrder({ ...at, connected: false }), { error: "not connected: the clone's loadout was not changed" });
  // a panel open, or the clone mid-swing: nothing sent and no note
  assert.equal(Clone.loadoutOrder({ ...at, panel: true }), null);
  assert.equal(Clone.loadoutOrder({ ...at, swinging: true }), null);
  // allowed: the step loadoutStep gives
  assert.deepEqual(Clone.loadoutOrder(at), Clone.loadoutStep(holds, rack));
  // nothing else to make: a note alone, no line
  const bare = new Map([["2:1", { item: 2, weapon: "broadsword" }]]);
  assert.deepEqual(Clone.loadoutOrder({ ...at, holds: bare, rack: new Map() }), { note: "clone: no other loadout on the rack" });
  // the server refuses the swap the note named: the note is withdrawn;
  // another body's refusal, or another item's, keeps it
  const s = Clone.loadoutOrder(at), note = { text: s.note, since: 0, item: s.item };
  assert.equal(Clone.loadoutKept(note, { owner: 2, item: s.item, at: 0 }), null);
  assert.equal(Clone.loadoutKept(note, { owner: 1, item: s.item, at: 0 }), note);
  assert.equal(Clone.loadoutKept(note, { owner: 2, item: s.item + 100, at: 0 }), note);
  assert.equal(Clone.loadoutKept({ text: "x", since: 0, item: null }, { owner: 2, item: 3, at: 0 }).text, "x");
  assert.equal(Clone.loadoutKept(null, { owner: 2, item: 3, at: 0 }), null);
});
