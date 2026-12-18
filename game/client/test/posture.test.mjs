import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { load } from "./load.mjs";

load(["movement.js", "mat.js", "rig.js", "ik.js", "motion.js", "attack.js", "voxels.js", "net.js", "cut.js", "pieces.js", "clone.js"]);
const { Rig, Motion, Voxels, Net, Cut, Pieces, Clone } = window;

// The real anatomy and voxel size, and the clone's voxels as a fresh arena
// spawns it (cut by deleting voxels, as the clone tests do).
const fixture = JSON.parse(fs.readFileSync(new URL("../../tests/fixtures/poses.json", import.meta.url), "utf8"));
const rig = Rig.build(fixture.anatomy, fixture.voxel_mm);
const skin = Rig.skin(rig, fixture.voxel_mm);
const VOXEL = fixture.voxel_mm / 1000, HALF = VOXEL / 2;
const RAD = 180 / Math.PI;
const msg = (() => {
  const bytes = fs.readFileSync(new URL("./fixtures/clone.bin", import.meta.url));
  return Net.decode(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
})();
const ids = rig.parts.map((p) => p.id);
const bone = (id) => rig.bones.findIndex((b) => b.id === id);
const legPart = (side) => ids.indexOf(`${side}-leg`), footPart = (side) => ids.indexOf(`${side}-foot`);
const knee = skin.splits.find((sp) => sp.part === legPart("left")).below;
// cuts: a shin through its middle, a thigh above the knee
const shinCut = (side) => (v) => v.part === footPart(side) || (v.part === legPart(side) && v.y < knee - 8);
const thighCut = (side) => (v) => v.part === footPart(side) || (v.part === legPart(side) && v.y < knee + 6);
function body(drop) {
  const set = Voxels.create();
  for (const v of msg.voxels) if (!drop || !drop(v)) Voxels.put(set, v.part, v.x, v.y, v.z, v.tissue, v.state);
  return Cut.rigid(set, skin, VOXEL);
}
const WHOLE = body(null);

// A clone's pose state settled in `which` (lame side `lame`), on `rigid`.
function state(which, lame, rigid, extra) {
  const s = {
    pos: [1, 0, 2], yaw: 0.7, speed: 0, stride: 0, air: 0, boost: 0, t: 1, vy: 0, look: { yaw: 0, pitch: 0 }, travel: [0, -1],
    lame, hands: [true, true], hull: Motion.hull(rig, rigid, HALF), ...extra,
  };
  Motion.settle(s, which, s.fall);
  return s;
}
// Its voxels in the world as drawn: { lo, hi, by bone: lowest }, and the root.
function placed(s, a, rigid) {
  const root = Motion.root(s, a), bones = Rig.matrices(rig, root, a), w = Cut.place(rigid, bones);
  let lo = Infinity, hi = -Infinity;
  const low = new Map();
  for (let i = 0; i < rigid.count; i++) {
    const y = w[3 * i + 1], b = rigid.bone[i];
    lo = Math.min(lo, y - HALF); hi = Math.max(hi, y + HALF);
    low.set(b, Math.min(low.has(b) ? low.get(b) : Infinity, y - HALF));
  }
  const of = (names) => Math.min(...names.map((n) => (low.has(bone(n)) ? low.get(bone(n)) : Infinity)));
  return { lo, hi, of, root, bones, world: w };
}
const outside = (a) => {
  const out = [];
  for (const key in rig.joints) rig.joints[key].dofs.forEach((d, k) => { if (a[key][k] < d.lo - 1e-6 || a[key][k] > d.hi + 1e-6) out.push(`${key}.${d.name} ${a[key][k].toFixed(1)}`); });
  return out;
};
const SIDES = ["left", "right"];
const leg = (side) => [`${side}-leg`, `${side}-shin`, `${side}-foot`];
const hand = (side) => [`${side}-hand`, `${side}-fingers`];

test("each_posture_puts_its_supports_on_the_floor", () => {
  const cases = [];
  SIDES.forEach((side, m) => {
    const other = SIDES[1 - m];
    cases.push({ name: `kneeling on the ${side} knee stump`, which: 1, m, rigid: body(shinCut(side)), supports: [leg(side), leg(other)] });
    cases.push({ name: `kneeling on the lame ${side} knee`, which: 1, m, rigid: WHOLE, supports: [leg(side), leg(other)] });
    cases.push({ name: `sitting, the ${side} thigh cut`, which: 2, m, rigid: body(thighCut(side)), supports: [leg(other), hand("left"), hand("right")] });
  });
  const rigidDrag = body((v) => shinCut("left")(v) || shinCut("right")(v));
  const trunk = ["hips", "torso", "left-leg", "right-leg", "left-shin", "right-shin"];
  const forearm = (side) => [`lower-${side}-arm`];
  // (an army crawl: on the forearms, not the hands)
  cases.push({ name: "dragging", which: 3, m: 0, rigid: rigidDrag, supports: [trunk, forearm("left"), forearm("right")] });
  // holding the sword: that hand is not leaned on, its arm carries it
  const holding = Net.decode("holds\n2 1 2 broadsword").holds;
  SIDES.forEach((side, m) => cases.push({ name: `sitting with the sword, the ${side} thigh cut`, which: 2, m, rigid: body(thighCut(side)), supports: [leg(SIDES[1 - m]), hand("left")], hands: [true, false], holds: holding }));
  cases.push({ name: "kneeling with the sword", which: 1, m: 1, rigid: body(shinCut("right")), supports: [leg("right"), leg("left")], hands: [true, false], holds: holding });
  for (const c of cases) {
    const s = state(c.which, c.m, c.rigid, c.hands ? { hands: c.hands } : {});
    const a = Motion.angles(rig, s, Rig.zero(rig));
    if (c.holds) Clone.arm(rig, a, c.holds, 1000, c.which);
    assert.deepEqual(outside(a), [], `${c.name}: joints outside their limits`);
    const p = placed(s, a, c.rigid);
    assert.ok(p.lo >= -0.015, `${c.name}: a voxel is ${(-p.lo * 1000).toFixed(0)} mm under the floor`);
    for (const sup of c.supports) {
      const y = p.of(sup);
      assert.ok(Math.abs(y) <= 0.015, `${c.name}: ${sup.join("/")} is ${(y * 1000).toFixed(0)} mm off the floor`);
    }
  }
});

// The pose state stepped through a change to `to` at 60 frames a second,
// each frame from the angle set drawn the frame before; per frame the
// joints' and root's largest move.
function stumble(from, to, lame, rigid, extra) {
  const s = state(from, lame, rigid, extra);
  let last = Motion.angles(rig, s, Rig.zero(rig)), lastRoot = Motion.root(s, last);
  let joint = 0, rootMove = 0, tilt = 0;
  const frames = [];
  for (let f = 0; f < 80; f++) {
    s.t += 1 / 60;
    Motion.posture(rig, s, to, 1 / 60, last);
    const a = Motion.angles(rig, s, Rig.zero(rig)), r = Motion.root(s, a);
    for (const key in rig.joints) for (let k = 0; k < a[key].length; k++) joint = Math.max(joint, Math.abs(a[key][k] - last[key][k]));
    const d = Math.hypot(r.pos[0] - lastRoot.pos[0], r.pos[1] + r.lift - lastRoot.pos[1] - lastRoot.lift, r.pos[2] - lastRoot.pos[2]);
    rootMove = Math.max(rootMove, d);
    tilt = Math.max(tilt, Math.abs(r.pitch - lastRoot.pitch) * RAD, Math.abs(r.roll - lastRoot.roll) * RAD);
    frames.push({ a, r, s: { ...s } });
    last = a; lastRoot = { ...r, pos: r.pos.slice() };
  }
  return { joint, rootMove, tilt, frames, s, last };
}

test("the_stumble_is_continuous", () => {
  const cases = [
    [0, 1, 0, body(shinCut("left"))], [0, 1, 1, body(shinCut("right"))], [0, 2, 1, body(thighCut("right"))],
    [0, 3, 0, body((v) => shinCut("left")(v) || shinCut("right")(v))], [0, 4, 0, WHOLE], [1, 3, 0, body((v) => shinCut("left")(v) || shinCut("right")(v))],
    [1, 4, 0, body(shinCut("left"))],
  ];
  for (const [from, to, lame, rigid] of cases) {
    const r = stumble(from, to, lame, rigid, { fall: "back" });
    const what = `${from} → ${to} (side ${lame})`;
    assert.ok(r.joint <= 25, `${what}: a joint moved ${r.joint.toFixed(1)}° in a frame`);
    // (prone and rising: legs giving way from standing, it falls forward
    // off its knees onto its hands, quicker)
    const most = from === 0 && to === 3 ? 0.09 : 0.06;
    assert.ok(r.rootMove <= most, `${what}: the root moved ${(r.rootMove * 1000).toFixed(0)} mm in a frame`);
    assert.ok(r.tilt <= 25, `${what}: the root tilted ${r.tilt.toFixed(1)}° in a frame`);
    assert.equal(r.s.posture.u, 1, `${what}: the blend is done after a second`);
  }
  // going down onto the lost side, the root rolls toward it on the way
  const r = stumble(0, 1, 0, body(shinCut("left")));
  const most = Math.min(...r.frames.map((f) => f.r.roll)) * RAD; // the left (+x) down: roll −
  const end = r.frames[r.frames.length - 1].r.roll * RAD;
  assert.ok(most < end - 5 && most >= -20, `rolled to ${most.toFixed(1)}°, settles at ${end.toFixed(1)}°`);
});

test("a_crumpled_body_lies_flat", () => {
  for (const fall of ["forward", "back", "left", "right"]) {
    const s = state(4, 0, WHOLE, { fall, dead: true });
    const a = Motion.angles(rig, s, Rig.zero(rig));
    const p = placed(s, a, WHOLE);
    assert.ok(p.hi < 0.45, `${fall}: its highest point is ${p.hi.toFixed(3)} m up`);
    assert.ok(p.lo >= -0.015, `${fall}: a voxel is ${(-p.lo * 1000).toFixed(0)} mm under the floor`);
    assert.ok(p.lo <= 0.015, `${fall}: it floats ${(p.lo * 1000).toFixed(0)} mm`);
    const tilt = Math.acos(Math.cos(a.pitch) * Math.cos(a.roll)) * RAD;
    assert.ok(tilt >= 70, `${fall}: tilted ${tilt.toFixed(0)}°`);
  }
  // and it lies still
  const s = state(4, 0, WHOLE, { fall: "left", dead: true });
  const a = Motion.angles(rig, s, Rig.zero(rig));
  s.t += 3; s.look = { yaw: 1, pitch: 0.4 };
  const b = Motion.angles(rig, s, Rig.zero(rig));
  for (const key in rig.joints) assert.deepEqual(Array.from(b[key]), Array.from(a[key]), key);
});

test("crumple_direction_follows_the_blow", () => {
  // a body facing yaw 0 (its front is world −z, its left world −x)
  const yaw = 0;
  const cases = [
    { travel: [0, 0, -1], fall: "forward" }, // the blade comes from behind, going its way
    { travel: [0, 0, 1], fall: "back" },
    { travel: [-1, 0, 0], fall: "right" }, // toward its left: the chest tips to its right... and it falls the blade's way
    { travel: [1, 0, 0], fall: "left" },
  ];
  for (const c of cases) {
    const f = Cut.flinch(2, c.travel, yaw, 0);
    // the waist bends with the blow; the body falls the same way
    const got = Motion.fallOf(f);
    const s = state(4, 0, WHOLE, { fall: got, dead: true, yaw, pos: [0, 0, 0] });
    const a = Motion.angles(rig, s, Rig.zero(rig));
    const p = placed(s, a, WHOLE);
    const head = [p.bones[16 * bone("head") + 12], p.bones[16 * bone("head") + 14]];
    // the head lies the way the blade travelled (from the hips, over pos)
    const along = head[0] * c.travel[0] + head[1] * c.travel[2];
    assert.ok(along > 0.3, `${c.fall}: fell ${got}, the head is ${along.toFixed(2)} m along the blow`);
  }
  assert.equal(Motion.fallOf(null), "forward");
});

test("shuffling_moves_the_body_and_keeps_a_support_planted", () => {
  const cases = [
    { name: "kneeling", which: 1, rigid: body(shinCut("left")), supports: [leg("left"), leg("right")], speed: Clone.SPEEDS[1] },
    { name: "sitting", which: 2, rigid: body(thighCut("left")), supports: [leg("right"), hand("left"), hand("right")], speed: Clone.SPEEDS[2] },
    { name: "dragging", which: 3, rigid: body((v) => shinCut("left")(v) || shinCut("right")(v)), supports: [[`lower-left-arm`], [`lower-right-arm`]], speed: Clone.SPEEDS[3] }, // (an army crawl: the forearms)
  ];
  for (const c of cases) {
    const s = state(c.which, 0, c.rigid, { yaw: 0.4 });
    // backing away: body-frame travel [0, −1], so world +[sin yaw, cos yaw]
    const dir = [Math.sin(s.yaw), Math.cos(s.yaw)];
    const start = s.pos.slice();
    const track = c.supports.map(() => ({ planted: null, slide: 0, lifted: false, plants: 0 }));
    let last = null;
    for (let f = 0; f < 60 * 6; f++) {
      const dt = 1 / 60, d = c.speed * dt;
      s.pos[0] += dir[0] * d; s.pos[2] += dir[1] * d; s.stride += d; s.speed = c.speed; s.t += dt;
      Motion.posture(rig, s, c.which, dt, last);
      const a = Motion.angles(rig, s, Rig.zero(rig));
      last = a;
      if (f < 60) continue; // (the steps' lift fading in)
      const p = placed(s, a, c.rigid);
      c.supports.forEach((sup, k) => {
        const t = track[k], bs = new Set(sup.map(bone));
        // the support's lowest voxel, followed as a material point while planted
        let best = -1, y = Infinity;
        for (let i = 0; i < c.rigid.count; i++) if (bs.has(c.rigid.bone[i]) && p.world[3 * i + 1] < y) { y = p.world[3 * i + 1]; best = i; }
        y -= HALF;
        if (y > 0.02) t.lifted = true;
        if (y < 0.006) {
          if (t.planted === null) { t.planted = best; t.at = [p.world[3 * best], p.world[3 * best + 2]]; t.plants++; }
          const q = t.planted;
          t.slide = Math.max(t.slide, Math.hypot(p.world[3 * q] - t.at[0], p.world[3 * q + 2] - t.at[1]));
        } else t.planted = null;
      });
    }
    const moved = Math.hypot(s.pos[0] - start[0], s.pos[2] - start[2]);
    assert.ok(moved > 0.5, `${c.name}: moved ${moved.toFixed(2)} m`);
    track.forEach((t, k) => {
      const what = `${c.name}: ${c.supports[k][0]}`;
      assert.ok(t.lifted, `${what} never stepped`);
      assert.ok(t.plants >= 2, `${what} planted ${t.plants} times`);
      assert.ok(t.slide < 0.03, `${what} slid ${(t.slide * 1000).toFixed(0)} mm while planted`);
    });
  }
});

test("the_pose_sent_with_a_strike_has_the_lying_tilt", () => {
  const s = state(4, 0, WHOLE, { fall: "back", dead: true });
  const cloneState = Clone.create();
  cloneState.pos = s.pos; cloneState.yaw = s.yaw;
  const a = Rig.clamp(rig, Motion.angles(rig, s, Rig.zero(rig)));
  const root = Motion.root(s, a);
  const drawn = Rig.matrices(rig, root, a);
  const line = Cut.request(1, "broadsword", 0, 0, 3, 1, 100, [{ base: [0, 1, 0], tip: [0, 1, 1] }], [Clone.target(cloneState, a, root)]);
  const words = line.split(" "), at = words.indexOf("A");
  const ints = words.slice(at + 1, at + 43).map(Number);
  assert.equal(ints.length, 42);
  assert.ok(Math.abs(ints[5]) >= 1000, `pitch ${ints[5]} mrad`);
  assert.equal(ints[5], Math.round(root.pitch * 1000));
  assert.equal(ints[6], Math.round(root.roll * 1000));
  assert.ok(Math.abs(ints[4]) <= 2000, `lift ${ints[4]} mm within the server's bounds`);
  // the server's pose (as a piece freezes it) is the drawn body
  const sent = Pieces.pose(rig, ints), bones = Rig.matrices(rig, sent.root, sent.angles);
  let worst = 0;
  for (let b = 0; b < rig.bones.length; b++) for (const k of [12, 13, 14]) worst = Math.max(worst, Math.abs(bones[16 * b + k] - drawn[16 * b + k]));
  assert.ok(worst < 0.005, `the sent pose is ${(worst * 1000).toFixed(1)} mm from the drawn one`);
});

test("a_reload_starts_in_the_stored_posture_without_a_stumble", () => {
  // what main does with the connect's `stance` frame
  const stored = Net.decode("stance\n2 1000 0 2000 700 -1500 0 4").stances.get(2);
  const cs = Clone.create();
  Clone.restore(cs, stored);
  const s = state(0, 0, WHOLE, { dead: true, pos: cs.pos, yaw: cs.yaw });
  Motion.settle(s, cs.posture, Motion.fallOfTilt(cs.pitch, cs.roll));
  const first = Motion.angles(rig, s, Rig.zero(rig));
  assert.ok(first.pitch < -1.2, `lies on its back at once: pitch ${first.pitch.toFixed(2)}`);
  // the next frames hold it: no blend runs
  Motion.posture(rig, s, cs.posture, 1 / 60, first);
  assert.equal(s.posture.u, 1);
  const next = Motion.angles(rig, s, Rig.zero(rig));
  for (const key in rig.joints) assert.deepEqual(Array.from(next[key]), Array.from(first[key]), key);
  assert.ok(Math.abs(next.lift - first.lift) < 1e-6, `lift ${next.lift} vs ${first.lift}`);
  // and what it tells the server is what it was told
  assert.equal(Clone.report(cs, 1e6), null);
  // a kneeling one, likewise
  const k = state(0, 1, body(shinCut("right")));
  Motion.settle(k, 1);
  const kneel = Motion.angles(rig, k, Rig.zero(rig));
  const settled = state(1, 1, body(shinCut("right")));
  const want = Motion.angles(rig, settled, Rig.zero(rig));
  for (const key in rig.joints) assert.deepEqual(Array.from(kneel[key]), Array.from(want[key]), key);
});

test("the_stance_sent_carries_the_lying_tilt", () => {
  const cs = Clone.create();
  Clone.restore(cs, null);
  const s = state(0, 0, WHOLE, { dead: true, fall: "left", pos: cs.pos, yaw: cs.yaw });
  let last = Motion.angles(rig, s, Rig.zero(rig));
  let now = 0, sentLine = null, firstLine = null;
  cs.posture = 4;
  for (let f = 0; f < 120; f++) {
    now += 1000 / 60;
    Motion.posture(rig, s, 4, 1 / 60, last);
    last = Motion.angles(rig, s, Rig.zero(rig));
    const r = Motion.root(s, last);
    // as main does: the tilt it is settling into is kept
    cs.pitch = s.posture.pitch; cs.roll = s.posture.roll;
    cs.still += 1 / 60;
    const l = Clone.report(cs, now);
    if (l) { Clone.sent(cs, l, now); sentLine = l; firstLine = firstLine || l; }
  }
  // the first, sent on the change itself, already says how it will lie
  assert.ok(Math.abs(Number(firstLine.split(" ")[7])) > 1000, `first stance: ${firstLine}`);
  const w = sentLine.split(" ").map(Number);
  assert.equal(w[8], 4);
  const r = Motion.root(s, last);
  assert.equal(w[6], Math.round(r.pitch * 1000));
  assert.equal(w[7], Math.round(r.roll * 1000));
  assert.ok(Math.abs(w[7]) > 1000, `roll ${w[7]} mrad: on its side`);
});

test("standing_is_unchanged", () => {
  // a body with a posture record settled at standing is posed exactly as
  // one without (the gait, idle, look, limp and down paths are the same)
  const base = { pos: [0, 0, 0], yaw: 0.3, speed: 0, stride: 0, air: 0, boost: 0, t: 0.7, vy: 0, look: { yaw: 0.4, pitch: -0.2 }, travel: [0, 1] };
  const plain = { ...base, feet: Motion.feet() }, rec = { ...base, feet: Motion.feet() };
  Motion.settle(rec, 0);
  for (let f = 0; f < 120; f++) {
    for (const s of [plain, rec]) {
      s.speed = Math.min(3, f * 0.05); s.stride += s.speed / 60; s.t += 1 / 60;
      Motion.step(rig, s, 1 / 60);
      if (s === rec) Motion.posture(rig, s, 0, 1 / 60, null);
    }
    const a = Motion.angles(rig, plain, Rig.zero(rig)), b = Motion.angles(rig, rec, Rig.zero(rig));
    for (const key in rig.joints) assert.deepEqual(Array.from(b[key]), Array.from(a[key]), `${key} at frame ${f}`);
    assert.equal(b.lift, a.lift);
    assert.ok(!b.pitch && !b.roll);
  }
});

test("posing_a_posture_is_cheap", () => {
  // printed, not asserted: the cost per frame of Motion.angles for a body
  // sitting on two hands (the dearest posture), moving and still
  const rigid = body(thighCut("left"));
  const s = state(2, 0, rigid);
  const a = Rig.zero(rig);
  const frame = (moving) => {
    if (moving) { s.stride += 0.3 / 60; s.speed = 0.3; } else s.speed = 0;
    Motion.posture(rig, s, 2, 1 / 60, a);
    Motion.angles(rig, s, a);
  };
  for (let i = 0; i < 120; i++) frame(true); // warm
  let t = performance.now();
  for (let i = 0; i < 600; i++) frame(true);
  const moving = (performance.now() - t) / 600;
  for (let i = 0; i < 120; i++) frame(false); // the steps' lift fades
  t = performance.now();
  for (let i = 0; i < 600; i++) frame(false);
  const still = (performance.now() - t) / 600;
  // the standing pose alone, for comparison (what every frame pays anyway)
  const st = { ...s, posture: null };
  t = performance.now();
  for (let i = 0; i < 600; i++) Motion.angles(rig, st, a);
  const standing = (performance.now() - t) / 600;
  console.log(`posture timing: sitting, moving ${moving.toFixed(3)} ms/frame, still ${still.toFixed(3)} ms/frame; standing pose alone ${standing.toFixed(3)} ms`);
  assert.ok(moving < 5, `${moving} ms`);
});

test("a_blow_does_not_sink_a_body_in_any_posture", () => {
  const cases = [
    [1, 0, body(shinCut("left"))], [1, 1, body(shinCut("right"))], [2, 0, body(thighCut("left"))],
    [3, 0, body((v) => shinCut("left")(v) || shinCut("right")(v))], [4, 0, WHOLE],
  ];
  const holding = Net.decode("holds\n2 1 2 broadsword").holds;
  for (const [which, lame, rigid] of cases) {
    for (const fall of ["forward", "back", "left", "right"]) {
      for (const travel of [[0, 0, -1], [0, 0, 1], [1, 0, 0], [-1, 0, 0]]) {
        const s = state(which, lame, rigid, { fall, dead: which === 4, yaw: 0 });
        const f = Cut.flinch(1e9, travel, s.yaw, 5000); // the largest flinch, at its height
        const a = Motion.angles(rig, s, Rig.zero(rig));
        Clone.finish(rig, s, a, which === 4 ? new Map() : holding, f, 5000);
        const p = placed(s, a, rigid);
        assert.ok(p.lo >= -0.015, `posture ${which} (${fall}), blow along ${travel}: ${(p.lo * 1000).toFixed(0)} mm under the floor`);
      }
    }
  }
});

test("a_lying_body_that_loses_a_part_settles_over_a_moment", () => {
  // crumpled on its left side, on that arm; the arm is cut off and it
  // comes down (face down it lies on its chest, prone and rising)
  const s = state(4, 0, WHOLE, { fall: "left", dead: true });
  let a = Rig.zero(rig);
  for (let i = 0; i < 5; i++) { Motion.posture(rig, s, 4, 1 / 60, a); a = Motion.angles(rig, s, Rig.zero(rig)); }
  const before = a.lift;
  const arm = ["upper-left-arm", "lower-left-arm", "left-hand", "left-fingers"].map((id) => ids.indexOf(id));
  const headless = body((v) => arm.includes(v.part));
  s.hull = Motion.hull(rig, headless, HALF);
  const lifts = [];
  for (let i = 0; i < 30; i++) {
    Motion.posture(rig, s, 4, 1 / 60, a);
    a = Motion.angles(rig, s, Rig.zero(rig));
    lifts.push(a.lift);
    assert.ok(placed(s, a, headless).lo >= -0.015, `frame ${i}: under the floor`);
  }
  const end = lifts[lifts.length - 1], drop = before - end;
  assert.ok(drop > 0.01, `it came down ${(drop * 1000).toFixed(0)} mm`);
  assert.ok(before - lifts[0] < 0.5 * drop, `not in one frame (${((before - lifts[0]) * 1000).toFixed(0)} of ${(drop * 1000).toFixed(0)} mm)`);
  assert.ok(Math.abs(lifts[17] - end) < 0.002, "settled within 0.3 s");
});

// The player's pose state as main.js makes it.
const playerState = () => ({
  pos: [0.4, 0, -3], yaw: 2.1, speed: 0, stride: 0, air: 0, boost: 0, t: 1.3, vy: 0,
  look: { yaw: 0, pitch: 0 }, travel: [0, 1], feet: Motion.feet(),
});

test("a standing root is the pose itself", () => {
  // with no posture, and settled at standing: the root to draw and to send
  // is the pose's own place and yaw, untilted
  for (const settled of [false, true]) {
    const s = playerState();
    if (settled) Motion.settle(s, 0);
    const root = Motion.root(s, Motion.angles(rig, s, Rig.zero(rig)), { pos: [0, 0, 0] });
    assert.deepEqual(root.pos, s.pos);
    assert.equal(root.yaw, s.yaw);
    assert.ok(!root.pitch, `pitch ${root.pitch}`);
    assert.ok(!root.roll, `roll ${root.roll}`);
  }
});

test("a kneeling root is lowered", () => {
  const s = playerState();
  Motion.settle(s, Clone.KNEELING);
  const a = Motion.angles(rig, s, Rig.zero(rig));
  const bones = Rig.matrices(rig, Motion.root(s, a), a);
  const y = bones[16 * bone("head") + 13];
  assert.ok(y < 1.2 && y > 0.4, `head at ${y.toFixed(2)} m`);
});
