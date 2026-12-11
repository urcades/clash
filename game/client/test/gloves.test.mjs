// The gloves drawn as boxing gloves: a rounded glove on each hand, the
// strike's segment inside it, the hands hidden under it, the pair on the
// rack.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { load } from "./load.mjs";

load(["movement.js", "camera.js", "mat.js", "rig.js", "ik.js", "motion.js", "attack.js", "voxels.js", "weapons.js", "rack.js", "paint.js"]);
const { Rig, Attack, Weapons, Rack, Camera, Voxels } = window;

const fixture = JSON.parse(fs.readFileSync(new URL("../../tests/fixtures/poses.json", import.meta.url), "utf8"));
const rig = Rig.build(fixture.anatomy, fixture.voxel_mm);
const VOXEL = fixture.voxel_mm, M = VOXEL / 1000;
const ids = rig.parts.map((p) => p.id);
const GLOVES = {
  contact: "blunt", grip_mm: 0, length_mm: 110, blade_mm: 110, hands: 2, half_thickness_mm: 42, contact_area: 300,
  zones: [{ from_mm: 0, to_mm: 110, contact: "blunt", half_thickness_mm: 42, contact_area: 300, soft: true }],
};
const DEFS = { light: { windup_ms: 100, active_ms: 120, recover_ms: 160 }, heavy: { windup_ms: 220, active_ms: 140, recover_ms: 260 } };
const ROOT = { pos: [0.3, 0, -2], yaw: 0.7 };
// whether point `p` (in the glove's frame, metres) is inside the glove's
// voxels (a cell's cube, centred on its index × the voxel)
const inside = (cells, p) => cells.some((c) => Math.abs(c.x * M - p[0]) <= M / 2 && Math.abs(c.y * M - p[1]) <= M / 2 && Math.abs(c.z * M - p[2]) <= M / 2);
const extent = (cells, k) => { const v = cells.map((c) => [c.x, c.y, c.z][k] * M); return [Math.min(...v), Math.max(...v)]; };

test("a_boxing_glove_is_a_rounded_ball_on_the_fist", () => {
  const g = Weapons.glove(VOXEL, "right");
  const ball = g.filter((c) => c.rgb === Weapons.GLOVE_RGB);
  // a ball about 150 mm across (radius 70-80 mm), a little longer along
  // the forearm (y) than across
  const [x0, x1] = extent(ball, 0), [y0, y1] = extent(ball, 1), [z0, z1] = extent(ball, 2);
  for (const [lo, hi, what] of [[x0, x1, "across"], [z0, z1, "through"]]) assert.ok(hi - lo + M >= 0.14 - 1e-9 && hi - lo + M <= 0.17, `${what}: ${(hi - lo + M).toFixed(3)} m`);
  assert.ok(y1 - y0 >= x1 - x0, "longer along the forearm");
  // rounded: the middle slice is much wider than the slices near its ends
  const slice = (y) => ball.filter((c) => Math.abs(c.y * M - y) < M / 2).length;
  const mid = Weapons.GLOVE_CENTRE[1];
  assert.ok(slice(mid) > 2 * slice(y1), `a slice through the middle (${slice(mid)}) and by the wrist (${slice(y1)})`);
  // flattened on the knuckle face: its lowest slice is broad, not a point
  assert.ok(slice(y0) >= 0.3 * slice(mid), `the knuckle face (${slice(y0)} cells)`);
  // a cuff toward the wrist, narrower than the ball, a different colour
  const cuff = g.filter((c) => c.rgb !== Weapons.GLOVE_RGB);
  assert.ok(cuff.length > 0 && extent(cuff, 1)[1] > y1, "a cuff above the ball");
  assert.ok(extent(cuff, 0)[1] - extent(cuff, 0)[0] < x1 - x0);
  // the left glove is the right's mirror image
  const left = Weapons.glove(VOXEL, "left");
  assert.equal(left.length, g.length);
  const key = (c) => `${c.x},${c.y},${c.z}`, rights = new Set(g.map(key));
  assert.ok(left.every((c) => rights.has(`${-c.x},${c.y},${c.z}`)));
  // the pair: the left on part 0, the right on part 1
  const pair = Weapons.gloves(VOXEL);
  assert.equal(pair.filter((c) => c.part === 0).length, left.length);
  assert.equal(pair.filter((c) => c.part === 1).length, g.length);
});

test("the_glove_is_not_blood_nor_a_bruise", () => {
  // its leather is far in colour from blood paint, a sore and every bruise
  const BLOOD = [107, 8, 10], gap = (a, b) => Math.hypot(...a.map((v, k) => v - b[k]));
  for (const c of [BLOOD, Voxels.SORE, ...Voxels.BRUISE]) assert.ok(gap(Weapons.GLOVE_RGB, c) > 80, `${Weapons.GLOVE_RGB} against ${c}`);
  // and it is brown: green well above blue, red above green
  const [r, g, b] = Weapons.GLOVE_RGB;
  assert.ok(r > g && g > b + 25);
});

test("the_strike_segment_is_inside_the_glove", () => {
  // the fist's segment (the wrist to length_mm along the hand toward the
  // knuckles: Attack.blade) lies inside the drawn glove, on each hand, in
  // the guard and through every punch
  const cells = { left: Weapons.glove(VOXEL, "left"), right: Weapons.glove(VOXEL, "right") };
  const check = (a, what) => {
    const bones = Rig.matrices(rig, ROOT, Rig.clamp(rig, a)), G = Attack.gloveMatrices(rig, bones);
    for (const [hand, o] of [["left", 0], ["right", 16]]) {
      const seg = Attack.blade(rig, bones, GLOVES, hand);
      for (let i = 0; i <= 10; i++) {
        const t = i / 10, p = seg.base.map((v, k) => v + (seg.tip[k] - v) * t);
        // world → the glove's frame (its matrix is a rotation and a move)
        const q = [0, 1, 2].map((k) => p[k] - G[o + 12 + k]), local = [0, 1, 2].map((c) => G[o + 4 * c] * q[0] + G[o + 4 * c + 1] * q[1] + G[o + 4 * c + 2] * q[2]);
        assert.ok(inside(cells[hand], local), `${what}, ${hand} hand: the segment at ${t} is outside the glove (${local.map((v) => v.toFixed(3))})`);
      }
    }
  };
  check(Attack.apply(rig, Rig.zero(rig), null, 0, GLOVES), "guard");
  // every punch, light (the left fist) and heavy (the right), aimed low,
  // level and high, every 20 ms through the whole swing
  for (const kind of ["light", "heavy"]) for (const variant of Attack._internals.FIST_VARIANTS) for (const pitch of [-0.5, 0, 0.4]) {
    const s = Attack.wield(Attack.start(DEFS[kind], kind, variant, 0, { pitch }), GLOVES);
    for (let t = 0; t <= s.windup + s.active + s.recover; t += 20) check(Attack.apply(rig, Rig.zero(rig), s, t, GLOVES), `${kind} ${s.variant} ${pitch} at ${t} ms`);
  }
  // the glove's matrices are the hands' own bone matrices
  const bones = Rig.matrices(rig, ROOT, Rig.zero(rig)), G = Attack.gloveMatrices(rig, bones);
  assert.deepEqual(Array.from(G.subarray(0, 16)), Array.from(bones.subarray(16 * ids.indexOf("left-hand"), 16 * ids.indexOf("left-hand") + 16)));
  assert.deepEqual(Array.from(G.subarray(16, 32)), Array.from(bones.subarray(16 * ids.indexOf("right-hand"), 16 * ids.indexOf("right-hand") + 16)));
});

test("a_wearers_hands_are_hidden_under_the_gloves", () => {
  const names = (set) => [...set].map((i) => ids[i]).sort();
  assert.deepEqual(names(Camera.hidden(ids, { gloves: true })), ["left-fingers", "left-hand", "right-fingers", "right-hand"]);
  assert.deepEqual(names(Camera.hidden(ids, { firstPerson: true, gloves: true })), ["head", "hips", "left-fingers", "left-hand", "neck", "right-fingers", "right-hand", "torso", "upper-left-arm", "upper-right-arm"]); // (the first person hides the upper arms too: a clear centre)
  assert.equal(Camera.hidden(ids, { gloves: false }).size, 0, "without gloves nothing is hidden");
});

test("the_gloves_hang_on_the_rack_as_a_pair", () => {
  const cells = Rack.gloves(VOXEL), one = Weapons.glove(VOXEL, "right");
  assert.equal(cells.length, 2 * one.length);
  assert.ok(cells.every((c) => c.y < 0 && c.part === 0 && c.rgb), "under the bar");
  // side by side, apart
  const keys = new Set(cells.map((c) => `${c.x},${c.y},${c.z}`));
  assert.equal(keys.size, cells.length, "the two do not overlap");
  const xs = cells.map((c) => c.x);
  assert.ok(Math.max(...xs) - Math.min(...xs) + 1 >= (2 * 0.14) / M);
});

test("in_first_person_both_gloves_show_at_the_lower_edge", () => {
  // looking level from the standing eye, the guard puts both gloves'
  // middles on screen, in the lower half
  load(["movement.js"]);
  const { Mat, Move } = window;
  const root = { pos: [0, 0, 0], yaw: 0 };
  const a = Rig.clamp(rig, Attack.apply(rig, Motion.angles(rig, { speed: 0, stride: 0, air: 0, boost: 0, t: 3 }), null, 0, GLOVES));
  const bones = Rig.matrices(rig, root, a), G = Attack.gloveMatrices(rig, bones);
  const eye = [0, Move.eye(), 0], view = Mat.lookAt(eye, [0, Move.eye(), -1], [0, 1, 0]);
  const vp = Mat.multiply(Mat.perspective(Math.PI / 2, 16 / 9, 0.05, 100), view);
  const c = Weapons.GLOVE_CENTRE;
  for (const [o, mx] of [[0, -1], [16, 1]]) {
    const l = [mx * c[0], c[1], c[2]], p = [0, 1, 2].map((k) => G[o + 12 + k] + G[o + k] * l[0] + G[o + 4 + k] * l[1] + G[o + 8 + k] * l[2]);
    const w = vp[3] * p[0] + vp[7] * p[1] + vp[11] * p[2] + vp[15];
    const x = (vp[0] * p[0] + vp[4] * p[1] + vp[8] * p[2] + vp[12]) / w, y = (vp[1] * p[0] + vp[5] * p[1] + vp[9] * p[2] + vp[13]) / w;
    assert.ok(w > 0.05 && Math.abs(x) < 1 && y > -1 && y < 0, `glove ${o ? "right" : "left"} at ${x.toFixed(2)}, ${y.toFixed(2)}`);
  }
});

test("wearing_the_gloves_the_eye_leans_only_a_little_so_it_stays_behind_them", () => {
  const DEG = Math.PI / 180, { Move } = window;
  const d = Camera.eyeOffset(-60 * DEG, Math.PI, undefined, true);
  assert.ok(Math.abs(d[2] - Camera.GUARD_FORWARD) < 1e-9 && Math.abs(d[1] + 0.05) < 1e-9);
  // in the guard (standing, facing +z: yaw π), every glove voxel stays
  // clear of the eye at any pitch down; the full lean would be inside them
  const root = { pos: [0, 0, 0], yaw: Math.PI };
  const a = Rig.clamp(rig, Attack.apply(rig, Motion.angles(rig, { speed: 0, stride: 0, air: 0, boost: 0, t: 3 }), null, 0, GLOVES));
  const G = Attack.gloveMatrices(rig, Rig.matrices(rig, root, a)), cells = Weapons.gloves(VOXEL);
  const nearest = (eye) => Math.min(...cells.map((c) => {
    const o = 16 * c.part, l = [c.x * M, c.y * M, c.z * M];
    return Math.hypot(...[0, 1, 2].map((k) => G[o + 12 + k] + G[o + k] * l[0] + G[o + 4 + k] * l[1] + G[o + 8 + k] * l[2] - eye[k]));
  }));
  for (const deg of [0, 30, 50, 60, 70]) {
    const eye = Camera.firstPersonEye([0, Move.eye(), 0], -deg * DEG, Math.PI, undefined, Infinity, true);
    assert.ok(nearest(eye) > 0.08, `${deg}° down: a glove voxel ${nearest(eye).toFixed(3)} m from the eye`);
  }
  console.log(`# gloves: nearest glove voxel to the eye at 60° down: ${nearest(Camera.firstPersonEye([0, Move.eye(), 0], -60 * DEG, Math.PI, undefined, Infinity, true)).toFixed(3)} m (with the full lean ${nearest(Camera.firstPersonEye([0, Move.eye(), 0], -60 * DEG, Math.PI)).toFixed(3)} m)`);
});

test("a_missing_hand_hides_its_glove", () => {
  const hide = Weapons.gloveHides(false, true);
  assert.ok(hide.includes(0), "the left glove (part 0) is hidden");
  assert.ok(!hide.includes(1), "the right glove (part 1) shows");
});
