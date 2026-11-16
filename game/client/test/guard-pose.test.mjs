// The guard poses (stage 3B-2, Task 4): `Attack.guard` raises what is held
// into its style's guard (`Attack.GUARDS`, `Attack.guardFamily`), swept by
// the look between low, middle and high and turned a little to the look's
// side, blended in the joints by the guard's weight. Measured with the
// browser's own solids (`Bout.solids`: what the server places from the pose
// a strike carries), not judged by feel. With no guard asked for (weight 0)
// not a bit of the pose changes.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { ARMS } from "../tools/record-clash-lines.mjs"; // (loads the browser modules too)

const { Rig, Motion, Attack, Bout, Cut, Net, Voxels } = window;

const fixture = JSON.parse(fs.readFileSync(new URL("../../tests/fixtures/poses.json", import.meta.url), "utf8"));
const rig = Rig.build(fixture.anatomy, fixture.voxel_mm);
const VOXEL_M = fixture.voxel_mm / 1000;
const W = ARMS.weapons;

const standing = { speed: 0, stride: 0, air: 0, boost: 0, t: 3 };
const walking = { speed: 5, stride: 2.3, air: 0, boost: 0, t: 3 };
const BODY = { pos: [0, 0, 0], yaw: Math.PI }; // the body frame is the world's: x the body's left, z ahead
const LEVELS = [-1, -0.5, 0, 0.5, 1], SIDES = [-1, 0, 1];
const ARM_R = ["upper-right-arm", "lower-right-arm", "right-hand"], ARM_L = ["upper-left-arm", "lower-left-arm", "left-hand"];
const PALM_L = Attack._internals.PALM_L;

// Every style's guard, as a body holds it: the weapon row (the shape row of
// its grip), the hands it may be in, its grip. The gloves are a solid per
// hand; bare hands (no row) none.
const CASES = [
  { name: "broadsword", family: "blade", row: W.broadsword, hands: ["right", "left"], grip: 1 },
  { name: "mace", family: "blade", row: W.mace, hands: ["right", "left"], grip: 1 },
  { name: "morning-star", family: "blade", row: W["morning-star"], hands: ["right", "left"], grip: 1 },
  { name: "broadsword-2h", family: "blade2", row: W.broadsword, hands: ["right"], grip: 2 },
  { name: "mace-2h", family: "blade2", row: W.mace, hands: ["right"], grip: 2 },
  { name: "morning-star-2h", family: "blade2", row: W["morning-star"], hands: ["right"], grip: 2 },
  { name: "dagger", family: "short", row: W.dagger, hands: ["right", "left"], grip: 1 },
  { name: "spear", family: "spear", row: W.spear, hands: ["right"], grip: 2 },
  { name: "spear-1h", family: "spear1", row: W["spear-1h"], hands: ["right", "left"], grip: 1 },
  { name: "gloves", family: "fists", row: W.gloves, hands: ["right"], grip: 1 },
  { name: "bare", family: "fists", row: null, hands: ["right"], grip: undefined },
];
const ACROSS = ["blade", "blade2", "spear", "spear1"];

const copy = (a) => { const o = {}; for (const k in a) o[k] = a[k] instanceof Float64Array ? Float64Array.from(a[k]) : a[k]; return o; };
// The carried pose (as Hands.poseFists makes it: holding nothing, the arms
// as motion has them), for `state` and the root's `lift`.
function carried(cs, hand, state = standing, lift) {
  const a = Motion.angles(rig, state);
  const b = copy(a);
  if (lift !== undefined) b.lift = lift;
  if (cs.row) Attack.apply(rig, b, null, 0, cs.row, hand, cs.grip);
  return b;
}
// The guard on it, and with `second` the left hand on the weapon after it
// (Attack.offHand / Attack.twoHands, as the frame follows a swing).
function guarded(cs, hand, aim, weight = 1, state = standing, lift, second = false) {
  const a = Attack.guard(rig, carried(cs, hand, state, lift), cs.row, hand, cs.grip, aim, weight);
  if (second && cs.family === "blade2") Attack.offHand(rig, a, cs.row);
  if (second && cs.family === "spear") Attack.twoHands(rig, a, cs.row);
  return a;
}
const weaponsOf = (cs, hand) =>
  !cs.row ? [] : cs.family === "fists" ? ["left", "right"].map((h) => ({ row: cs.row, hand: h, grip: 1 })) : [{ row: cs.row, hand: cs.family === "spear" || cs.family === "blade2" ? "right" : hand, grip: cs.grip }];
const solidsOf = (cs, hand, a) => Bout.solids(null, rig, Rig.matrices(rig, BODY, a), weaponsOf(cs, hand));
const mid3 = (s) => [0, 1, 2].map((k) => (s.base[k] + s.tip[k]) / 2);
const middle = (ss) => { const m = [0, 0, 0]; for (const s of ss) { const c = mid3(s); for (let k = 0; k < 3; k++) m[k] += c[k] / ss.length; } return m; };
const axis = (s) => { const d = [0, 1, 2].map((k) => s.tip[k] - s.base[k]), l = Math.hypot(...d); return d.map((v) => v / l); };
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const pos = (m, i) => [m[16 * i + 12], m[16 * i + 13], m[16 * i + 14]];
const part = (id) => rig.parts.findIndex((p) => p.id === id);

test("every_guard_stays_inside_the_joint_limits", () => {
  let checked = 0;
  for (const cs of CASES) for (const hand of cs.hands) for (const [sname, state, lift] of [["standing", standing], ["walking", walking], ["lift -0.3", standing, -0.3]])
    for (const level of LEVELS) for (const side of SIDES) for (const weight of [0.5, 1]) {
      const a = guarded(cs, hand, { level, side }, weight, state, lift), b = Rig.clamp(rig, copy(a));
      for (const k in rig.joints) for (let i = 0; i < a[k].length; i++)
        assert.ok(Math.abs(a[k][i] - b[k][i]) <= 1e-6, `${cs.name} ${hand} ${sname} level ${level} side ${side} weight ${weight}: ${k}[${i}] ${a[k][i]} is past its limit`);
      checked++;
    }
  assert.ok(checked > 1000);
});

test("a_two_handed_guard_keeps_both_hands_on_the_weapon", () => {
  let worst = 0, where = "";
  for (const cs of CASES.filter((c) => c.family === "blade2" || c.family === "spear")) for (const [sname, state, lift] of [["standing", standing], ["walking", walking], ["lift -0.3", standing, -0.3]])
    for (const level of LEVELS) for (const side of SIDES) {
      const a = guarded(cs, "right", { level, side }, 1, state, lift, true), m = Rig.matrices(rig, BODY, a);
      let gap;
      if (cs.family === "blade2") gap = Attack.offHandGap(rig, m, cs.row);
      else {
        // the left palm to the shaft's line (rear palm → point)
        const h = part("left-hand"), R = [0, 1, 2].map((c) => [0, 1, 2].map((r) => m[16 * h + 4 * c + r]));
        const palm = [0, 1, 2].map((r) => m[16 * h + 12 + r] + R[0][r] * PALM_L[0] + R[1][r] * PALM_L[1] + R[2][r] * PALM_L[2]);
        const { base, tip } = Attack.blade(rig, m, cs.row, "right"), d = axis({ base, tip }), t = [0, 1, 2].reduce((s, k) => s + (palm[k] - base[k]) * d[k], 0);
        gap = t < 0 ? dist(palm, base) : dist(palm, base.map((v, k) => v + d[k] * t));
      }
      if (gap > worst) { worst = gap; where = `${cs.name} ${sname} level ${level} side ${side}`; }
      assert.ok(gap <= 0.03, `${cs.name} ${sname} level ${level} side ${side}: the left palm ${gap.toFixed(3)} m off the weapon`);
    }
  console.log(`# the left palm at most ${(1000 * worst).toFixed(1)} mm off the weapon (${where})`);
});

test("the_guard_follows_the_look", () => {
  for (const cs of CASES.filter((c) => c.row)) {
    const heights = LEVELS.map((level) => middle(solidsOf(cs, "right", guarded(cs, "right", { level, side: 0 })))[1]);
    console.log(`# ${cs.name}: the solid's middle at ${heights.map((h) => h.toFixed(2)).join(", ")} m for level ${LEVELS.join(", ")}`);
    for (let i = 1; i < heights.length; i++) assert.ok(heights[i] > heights[i - 1] + 0.005, `${cs.name}: the middle does not rise from level ${LEVELS[i - 1]} to ${LEVELS[i]} (${heights[i - 1].toFixed(3)} → ${heights[i].toFixed(3)})`);
  }
  for (const cs of CASES.filter((c) => c.family === "blade")) {
    const [hi] = solidsOf(cs, "right", guarded(cs, "right", { level: 1, side: 0 })), [lo] = solidsOf(cs, "right", guarded(cs, "right", { level: -1, side: 0 }));
    const top = Math.max(hi.base[1], hi.tip[1]), bottom = Math.min(lo.base[1], lo.tip[1]);
    assert.ok(top > 1.6, `${cs.name}: the high guard's highest point ${top.toFixed(3)} m`);
    // The low guard is the lowest of the three, by at least 0.15 m at its
    // middle and 0.25 m at its lowest point (Task 5b moved it up from
    // before the thighs, lowest point below 0.75 m, to where the clone's
    // slash comes down the left side toward the legs, the hand at the belly
    // and the blade out to the left and up; test/guard-meets.test.mjs)
    const [mi] = solidsOf(cs, "right", guarded(cs, "right", { level: 0, side: 0 }));
    const lowMid = mid3(lo)[1], midMid = mid3(mi)[1], midLow = Math.min(mi.base[1], mi.tip[1]), hiMid = mid3(hi)[1];
    console.log(`# ${cs.name}: the low guard from ${bottom.toFixed(2)} m, middle ${lowMid.toFixed(2)} m (middle guard ${midMid.toFixed(2)}, high ${hiMid.toFixed(2)})`);
    assert.ok(lowMid < midMid - 0.15 && lowMid < hiMid - 0.15, `${cs.name}: the low guard's middle ${lowMid.toFixed(3)} m against ${midMid.toFixed(3)} and ${hiMid.toFixed(3)}`);
    assert.ok(bottom < 1.05 && bottom < midLow - 0.03 && bottom < Math.min(hi.base[1], hi.tip[1]) - 0.25, `${cs.name}: the low guard's lowest point ${bottom.toFixed(3)} m (the middle guard's ${midLow.toFixed(3)})`);
  }
});

test("a_guard_lies_across_the_blows_way", () => {
  let worst = 0, where = "";
  for (const cs of CASES.filter((c) => ACROSS.includes(c.family))) for (const level of LEVELS) for (const side of SIDES) {
    const [s] = solidsOf(cs, "right", guarded(cs, "right", { level, side })), along = Math.abs(axis(s)[2]);
    if (along > worst) { worst = along; where = `${cs.name} level ${level} side ${side}`; }
    assert.ok(along <= 0.6, `${cs.name} level ${level} side ${side}: |axis · forward| ${along.toFixed(3)}`);
  }
  console.log(`# |axis · forward| at most ${worst.toFixed(3)} (${where})`);
});

test("the_guard_is_ahead_of_the_body", () => {
  let lo = Infinity, hi = -Infinity;
  for (const cs of CASES.filter((c) => c.row)) for (const level of LEVELS) for (const side of SIDES) {
    // (each zone's stretch of the centre line, widened by its half thickness)
    for (const s of solidsOf(cs, "right", guarded(cs, "right", { level, side }))) for (const z of s.zones) {
      const at = (f) => s.base[2] + (s.tip[2] - s.base[2]) * f, near = Math.min(at(z.from), at(z.to)) - z.half, far = Math.max(at(z.from), at(z.to)) + z.half;
      lo = Math.min(lo, near); hi = Math.max(hi, far);
      assert.ok(near >= 0.15 && far <= 0.7, `${cs.name} level ${level} side ${side}: the solid runs ${near.toFixed(3)} to ${far.toFixed(3)} m ahead`);
    }
  }
  console.log(`# every solid between ${lo.toFixed(3)} and ${hi.toFixed(3)} m ahead of the root`);
});

// Where the look cannot move the guard: the two-handed blade's low guard
// (level −1, and −0.5 on the way to it). Held across low in two hands, the
// right (upper) hand's arm is at its limits (adduction −30°, twist −60°, the
// wrist −50° and ±20°) and the left hand reaches no further right, so
// neither side has room; there it is asserted only not to move the wrong
// way, and the figure is printed (reported in task-4-report.md).
const STILL = (cs, level) => cs.family === "blade2" && level <= -0.5;
test("the_look_turns_the_guard_a_little", () => {
  // (side +1: the look turned to the body's left, +x; −1 to its right)
  for (const cs of CASES.filter((c) => c.row)) for (const level of LEVELS) {
    const at = (side) => middle(solidsOf(cs, "right", guarded(cs, "right", { level, side })));
    const m0 = at(0), left = at(1)[0] - m0[0], right = m0[0] - at(-1)[0];
    if (STILL(cs, level)) {
      console.log(`# ${cs.name} level ${level}: side ±1 moves the middle ${left.toFixed(3)} m left, ${right.toFixed(3)} m right (held at the arm's limits)`);
      assert.ok(left >= -0.03 && right >= -0.03, `${cs.name} level ${level}: the look moves the guard the wrong way (${left.toFixed(3)}, ${right.toFixed(3)})`);
      continue;
    }
    assert.ok(left >= 0.05 && left <= 0.3, `${cs.name} level ${level}: side +1 moves the middle ${left.toFixed(3)} m left`);
    assert.ok(right >= 0.05 && right <= 0.3, `${cs.name} level ${level}: side -1 moves the middle ${right.toFixed(3)} m right`);
  }
});

test("weight_zero_changes_nothing_and_the_rise_is_continuous", () => {
  for (const cs of CASES) for (const hand of cs.hands) for (const state of [standing, walking]) {
    const a = carried(cs, hand, state), before = copy(a);
    const out = Attack.guard(rig, a, cs.row, hand, cs.grip, { level: 0.7, side: -0.4 }, 0);
    assert.equal(out, a);
    for (const k in before) {
      if (before[k] instanceof Float64Array) assert.deepEqual(Array.from(a[k]), Array.from(before[k]), `${cs.name} ${hand}: ${k} changed at weight 0`);
      else assert.ok(Object.is(a[k], before[k]), `${cs.name} ${hand}: ${k} changed at weight 0`);
    }
  }
  // the tip (each glove's knuckles; bare: each wrist) moves under 0.08 m a
  // weight step raising the guard; sweeping it by level or side, a 0.05
  // step moves it under SWEEP_STEP (no jump: the look's own pace sets how
  // fast it sweeps)
  const tips = (cs, a) => {
    const m = Rig.matrices(rig, BODY, a);
    return cs.row ? solidsOf(cs, "right", a).map((s) => s.tip) : [pos(m, part("left-hand")), pos(m, part("right-hand"))];
  };
  let worst = 0, where = "";
  const SWEEP_STEP = 0.15;
  let sweep = 0, sweepAt = "";
  const step = (cs, hand, what, A, B, most = 0.08) => {
    const ta = tips(cs, A), tb = tips(cs, B);
    for (let i = 0; i < ta.length; i++) {
      const d = dist(ta[i], tb[i]);
      if (most === 0.08 && d > worst) { worst = d; where = `${cs.name} ${hand} ${what}`; }
      if (most !== 0.08 && d > sweep) { sweep = d; sweepAt = `${cs.name} ${hand} ${what}`; }
      assert.ok(d < most, `${cs.name} ${hand} ${what}: the tip moves ${d.toFixed(3)} m`);
    }
  };
  for (const cs of CASES) for (const hand of cs.hands) {
    for (const level of [-1, 0, 1]) for (const side of SIDES) {
      let prev = guarded(cs, hand, { level, side }, 0);
      for (let w = 0.05; w <= 1 + 1e-9; w += 0.05) { const a = guarded(cs, hand, { level, side }, w); step(cs, hand, `level ${level} side ${side} weight ${w.toFixed(2)}`, prev, a); prev = a; }
    }
    for (const side of SIDES) {
      let prev = guarded(cs, hand, { level: -1, side });
      for (let l = -0.95; l <= 1 + 1e-9; l += 0.05) { const a = guarded(cs, hand, { level: l, side }); step(cs, hand, `side ${side} level ${l.toFixed(2)}`, prev, a, SWEEP_STEP); prev = a; }
    }
    for (const level of [-1, 0, 1]) {
      let prev = guarded(cs, hand, { level, side: -1 });
      for (let sd = -0.95; sd <= 1 + 1e-9; sd += 0.05) { const a = guarded(cs, hand, { level, side: sd }); step(cs, hand, `level ${level} side ${sd.toFixed(2)}`, prev, a, SWEEP_STEP); prev = a; }
    }
  }
  console.log(`# a 0.05 weight step moves the tip at most ${(1000 * worst).toFixed(1)} mm (${where}); a 0.05 sweep step at most ${(1000 * sweep).toFixed(1)} mm (${sweepAt})`);
});

// A one-handed weapon in the left hand: the left arm alone is posed (the
// right keeps its carried values). The blade's (sword, mace, morning star)
// has its own keys (GUARDS.blade.left, Task 5b fix round 1: the guard stands
// where the clone's slash comes down, the player's left, which a mirror of
// the right hand's would leave), and holds the right hand's figures: across
// the blows' way, ahead of the body, rising with the look, moved by the
// side. The dagger and the one-handed spear (no left keys) are the
// right-handed guard mirrored, as before.
test("a_left_handed_guard_poses_the_left_arm", () => {
  for (const cs of CASES.filter((c) => c.hands.includes("left"))) {
    const own = cs.family === "blade", heights = [];
    for (const level of LEVELS) for (const side of SIDES) {
      const r = guarded(cs, "right", { level, side: -side }), l = guarded(cs, "left", { level, side }), kept = carried(cs, "left");
      for (let j = 0; j < 3; j++) assert.deepEqual(Array.from(l[ARM_R[j]]), Array.from(kept[ARM_R[j]]), `${cs.name}: the free right arm moved`);
      const moved = ARM_L.some((id) => Array.from(l[id]).some((v, i) => Math.abs(v - kept[id][i]) > 1));
      assert.ok(moved, `${cs.name} level ${level} side ${side}: the left arm is not posed`);
      const [sl] = solidsOf(cs, "left", l);
      if (!own) {
        // (the mirror: the left arm's values the right's at the opposite side)
        for (let j = 0; j < 3; j++) for (let i = 0; i < r[ARM_R[j]].length; i++) assert.ok(Math.abs(l[ARM_L[j]][i] - r[ARM_R[j]][i]) < 1e-9, `${cs.name} level ${level} side ${side}: ${ARM_L[j]}[${i}] is not the right's`);
        const [sr] = solidsOf(cs, "right", r);
        for (const key of ["base", "tip"]) assert.ok(dist(sl[key], [-sr[key][0], sr[key][1], sr[key][2]]) < 1e-5, `${cs.name}: the left ${key} is not the right's mirrored`);
        continue;
      }
      const along = Math.abs(axis(sl)[2]);
      assert.ok(along <= 0.6, `${cs.name} left level ${level} side ${side}: |axis · forward| ${along.toFixed(3)}`);
      for (const z of sl.zones) {
        const at = (f) => sl.base[2] + (sl.tip[2] - sl.base[2]) * f, near = Math.min(at(z.from), at(z.to)) - z.half, far = Math.max(at(z.from), at(z.to)) + z.half;
        assert.ok(near >= 0.15 && far <= 0.7, `${cs.name} left level ${level} side ${side}: the solid runs ${near.toFixed(3)} to ${far.toFixed(3)} m ahead`);
      }
      // (held on the left of the centre line, where the clone's slash comes down)
      assert.ok(sl.base[0] > 0.1, `${cs.name} left level ${level} side ${side}: the hilt ${sl.base[0].toFixed(3)} m to the left`);
      if (side === 0) heights.push(mid3(sl)[1]);
      if (side === 0) {
        const at = (sd) => mid3(solidsOf(cs, "left", guarded(cs, "left", { level, side: sd }))[0])[0];
        const left = at(1) - mid3(sl)[0], right = mid3(sl)[0] - at(-1);
        assert.ok(left >= 0.05 && left <= 0.3 && right >= 0.05 && right <= 0.3, `${cs.name} left level ${level}: side moves the middle ${left.toFixed(3)} / ${right.toFixed(3)} m`);
      }
    }
    if (own) {
      console.log(`# ${cs.name} in the left hand: the solid's middle at ${heights.map((h) => h.toFixed(2)).join(", ")} m for level ${LEVELS.join(", ")}`);
      for (let i = 1; i < heights.length; i++) assert.ok(heights[i] > heights[i - 1] + 0.005, `${cs.name} left: the middle does not rise from level ${LEVELS[i - 1]} to ${LEVELS[i]}`);
    }
  }
});

test("gloves_and_bare_hands_raise_both_forearms", () => {
  const hang = Rig.matrices(rig, BODY, Motion.angles(rig, standing));
  for (const cs of CASES.filter((c) => c.family === "fists")) for (const level of LEVELS) for (const side of SIDES) {
    const m = Rig.matrices(rig, BODY, guarded(cs, "right", { level, side }));
    for (const s of ["left", "right"]) {
      const elbow = pos(m, part(`lower-${s}-arm`)), wrist = pos(m, part(`${s}-hand`)), rest = pos(hang, part(`${s}-hand`));
      const up = (wrist[1] - elbow[1]) / dist(wrist, elbow);
      assert.ok(up > 0.3, `${cs.name} level ${level} side ${side}: the ${s} forearm is not up (${up.toFixed(2)})`);
      assert.ok(wrist[1] > rest[1] + 0.25, `${cs.name} level ${level} side ${side}: the ${s} wrist only ${(wrist[1] - rest[1]).toFixed(2)} m above its hang`);
      assert.ok(wrist[2] > 0.15, `${cs.name} level ${level} side ${side}: the ${s} wrist is not in front (${wrist[2].toFixed(2)})`);
    }
    // (the higher the guard, the higher the fists)
  }
  for (const cs of CASES.filter((c) => c.family === "fists")) {
    const y = LEVELS.map((level) => { const m = Rig.matrices(rig, BODY, guarded(cs, "right", { level, side: 0 })); return (pos(m, part("left-hand"))[1] + pos(m, part("right-hand"))[1]) / 2; });
    for (let i = 1; i < y.length; i++) assert.ok(y[i] > y[i - 1], `${cs.name}: the fists do not rise from level ${LEVELS[i - 1]} to ${LEVELS[i]}`);
  }
});

// The solid's silhouette on the body's frontal plane (x, y): the union of
// its zones, each a capsule of its half thickness about its stretch of the
// centre line, counted on a 1 mm grid (m²). And which of the body's parts
// lie behind it, seen from the front: the share of each part's voxels
// (the clone's body, test/fixtures/clone.bin) whose centre the silhouette
// covers, widened by half a voxel, and that lie behind the solid there.
function silhouette(ss) {
  const caps = [];
  for (const s of ss) for (const z of s.zones) {
    const a = [0, 1, 2].map((k) => s.base[k] + (s.tip[k] - s.base[k]) * z.from), b = [0, 1, 2].map((k) => s.base[k] + (s.tip[k] - s.base[k]) * z.to);
    caps.push({ a, b, r: z.half });
  }
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const c of caps) { x0 = Math.min(x0, c.a[0] - c.r, c.b[0] - c.r); x1 = Math.max(x1, c.a[0] + c.r, c.b[0] + c.r); y0 = Math.min(y0, c.a[1] - c.r, c.b[1] - c.r); y1 = Math.max(y1, c.a[1] + c.r, c.b[1] + c.r); }
  const near = (x, y, grow) => {
    let best = null;
    for (const c of caps) {
      const dx = c.b[0] - c.a[0], dy = c.b[1] - c.a[1], l2 = dx * dx + dy * dy;
      const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - c.a[0]) * dx + (y - c.a[1]) * dy) / l2)) : 0;
      const d = Math.hypot(x - c.a[0] - dx * t, y - c.a[1] - dy * t);
      if (d <= c.r + grow) { const z = c.a[2] + (c.b[2] - c.a[2]) * t; if (!best || z > best.z) best = { z }; }
    }
    return best;
  };
  const step = 0.001;
  let n = 0;
  for (let x = x0 + step / 2; x < x1; x += step) for (let y = y0 + step / 2; y < y1; y += step) if (near(x, y, 0)) n++;
  return { area: n * step * step, near };
}
const cloneBody = (() => {
  const bytes = fs.readFileSync(new URL("./fixtures/clone.bin", import.meta.url));
  const msg = Net.decode(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  const set = Voxels.create();
  for (const v of msg.voxels) Voxels.put(set, v.part, v.x, v.y, v.z, v.tissue, v.state);
  return Cut.rigid(set, Rig.skin(rig, fixture.voxel_mm), VOXEL_M);
})();
function covers(cs, a, sil) {
  const m = Rig.matrices(rig, BODY, a), world = Cut.place(cloneBody, m), total = {}, hidden = {};
  for (let i = 0; i < cloneBody.count; i++) {
    const b = rig.bones[cloneBody.bone[i]], name = b ? rig.parts[b.part].id : "?";
    total[name] = (total[name] || 0) + 1;
    const x = world[3 * i], y = world[3 * i + 1], z = world[3 * i + 2], hit = sil.near(x, y, VOXEL_M / 2);
    if (hit && hit.z > z) hidden[name] = (hidden[name] || 0) + 1;
  }
  return Object.keys(hidden).map((k) => [k, hidden[k] / total[k]]).filter(([, f]) => f >= 0.05).sort((p, q) => q[1] - p[1]);
}
test("what_each_guard_covers", () => {
  const area = {};
  for (const cs of CASES.filter((c) => c.row)) {
    const lines = [];
    for (const level of [-1, 0, 1]) {
      const a = guarded(cs, "right", { level, side: 0 }), sil = silhouette(solidsOf(cs, "right", a));
      if (level === 0) area[cs.name] = sil.area;
      const parts = covers(cs, a, sil).map(([k, f]) => `${k} ${Math.round(100 * f)}%`).join(", ") || "nothing";
      lines.push(`level ${level}: ${(1e4 * sil.area).toFixed(0)} cm², hides ${parts}`);
    }
    console.log(`# ${cs.name}: ${lines.join("; ")}`);
  }
  assert.ok(area.dagger < area.broadsword / 4, `the dagger covers ${(1e4 * area.dagger).toFixed(1)} cm², the sword ${(1e4 * area.broadsword).toFixed(1)} cm²`);
  for (const k in area) if (k !== "spear") assert.ok(area.spear > area[k], `the spear across (${(1e4 * area.spear).toFixed(0)} cm²) covers less than ${k} (${(1e4 * area[k]).toFixed(0)} cm²)`);
});

test("the_guard_pose_is_fast", () => {
  const inputs = CASES.flatMap((cs) => cs.hands.map((hand) => ({ cs, hand, a: carried(cs, hand) })));
  const run = (n) => {
    for (let i = 0; i < n; i++) {
      const { cs, hand, a } = inputs[i % inputs.length];
      Attack.guard(rig, copy(a), cs.row, hand, cs.grip, { level: Math.sin(i * 0.37), side: Math.cos(i * 0.21) }, 0.5 + 0.5 * Math.sin(i));
    }
  };
  run(400); // (warm: every family's keys made)
  const n = 4000, t0 = process.hrtime.bigint();
  run(n);
  const ms = Number(process.hrtime.bigint() - t0) / 1e6 / n;
  console.log(`# Attack.guard: ${(1000 * ms).toFixed(1)} µs a call`);
  assert.ok(ms < 0.2, `${ms.toFixed(3)} ms a call`);
});

test("guard_family_names_every_style", () => {
  for (const cs of CASES) assert.equal(Attack.guardFamily(cs.row, cs.grip), cs.family, cs.name);
  for (const f of ["blade", "blade2", "spear", "spear1", "short", "fists"]) for (const k of ["low", "mid", "high"]) {
    const g = Attack.GUARDS[f][k];
    assert.ok(g && g.p.length === 3 && g.y.length === 3, `${f}.${k}`);
  }
});

test("a_family_without_guard_keys_is_a_fault_not_a_blade", () => {
  // a missing or misspelt family's keys throw, never guarding as the blade
  // (the code pass on Task 7): the dagger's keys taken away for the test
  const kept = Attack.GUARDS.short;
  delete Attack.GUARDS.short;
  try {
    assert.throws(() => Attack.guardFamily(W.dagger, 1), /no guard keys for the family "short"/);
    assert.throws(() => Attack.guard(rig, carried(CASES.find((c) => c.name === "dagger"), "right"), W.dagger, "right", 1, { level: 0, side: 0 }, 1), /short/);
  } finally {
    Attack.GUARDS.short = kept;
  }
  assert.equal(Attack.guardFamily(W.dagger, 1), "short");
});

// -- the shield raised (stage 3D-3, Task 8) ----------------------------------

const SHIELD_ROWS = [["round-shield", W["round-shield"]], ["kite-shield", W["kite-shield"]], ["buckler", W.buckler]];
const TO_DEG = 180 / Math.PI;
// the bearer's own solids, as boxes in their bones' frames: each part's
// voxels (the spawned body, fixtures/clone.bin) with half a voxel round them
const BODY_BOXES = (() => {
  const bytes = fs.readFileSync(new URL("./fixtures/clone.bin", import.meta.url));
  const voxels = Net.decode(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)).voxels;
  const box = (id, bone, mine) => ({ id, bone, lo: ["x", "y", "z"].map((k) => Math.min(...mine.map((v) => v[k])) * VOXEL_M - VOXEL_M / 2), hi: ["x", "y", "z"].map((k) => Math.max(...mine.map((v) => v[k])) * VOXEL_M + VOXEL_M / 2) });
  const out = ["head", "torso"].map((id) => box(id, rig.bones.findIndex((b) => b.part === part(id) && !b.knee), voxels.filter((v) => v.part === part(id))));
  // a leg: its thigh (the leg bone, above the knee) and its shin (the shin bone, below)
  for (const side of ["left", "right"]) {
    const p = part(`${side}-leg`), shin = rig.bones.findIndex((b) => b.part === p && b.knee), ky = rig.bones[shin].knee[1];
    out.push(box(`${side}-thigh`, rig.bones.findIndex((b) => b.part === p && !b.knee), voxels.filter((v) => v.part === p && v.y * VOXEL_M > ky)));
    out.push(box(`${side}-shin`, shin, voxels.filter((v) => v.part === p && v.y * VOXEL_M < ky)));
  }
  return out;
})();
// the distance from world point `p` to box `b` of the body posed by `m`
function boxGap(m, b, p) {
  const o = 16 * b.bone, d = [p[0] - m[o + 12], p[1] - m[o + 13], p[2] - m[o + 14]];
  const l = [0, 1, 2].map((c) => d[0] * m[o + 4 * c] + d[1] * m[o + 4 * c + 1] + d[2] * m[o + 4 * c + 2]);
  return Math.hypot(...l.map((v, k) => Math.max(b.lo[k] - v, 0, v - b.hi[k])));
}
const shieldCase = (row) => ({ name: "shield", family: "shield", row, grip: 1 });
// a shield raised in `hand` (carried, then Attack.guard), with `others` the
// other hand's item carried beside it first (paired)
function raised(row, hand, aim, weight = 1, state = standing, other = null) {
  const a = Motion.angles(rig, state);
  if (other) Attack.carry(rig, a, other, hand === "left" ? "right" : "left", 1, true);
  Attack.carry(rig, a, row, hand, 1, !!other);
  return Attack.guard(rig, a, row, hand, 1, aim, weight);
}
// what the raised plate measures: its normal (the face's side, `n`: the
// right hand's −x, the left's +x) against the body's forward (+z here), its
// middle, its top and low end, and its corners' least gap to the bearer's
// head, torso and legs
function plateFigures(row, hand, a) {
  const m = Rig.matrices(rig, BODY, a), P = Attack.plate(rig, m, row, hand), h = 16 * part(`${hand}-hand`);
  const n = [m[h], m[h + 1], m[h + 2]].map((v) => (hand === "left" ? v : -v)), nl = Math.hypot(...n);
  const c = [0, 1, 2].map((k) => P.corners.reduce((s, p) => s + p[k], 0) / P.corners.length), ys = P.corners.map((p) => p[1]);
  const chest = pos(m, rig.bones.findIndex((b) => b.part === part("torso") && !b.knee));
  return {
    face: Math.acos(Math.max(-1, Math.min(1, n[2] / nl))) * TO_DEG, middle: c, lateral: Math.abs(c[0]), ahead: c[2] - chest[2],
    top: Math.max(...ys), low: Math.min(...ys),
    // (the brief's: the head, torso and thighs; `any`: the shins too)
    gap: Math.min(...BODY_BOXES.filter((b) => !b.id.endsWith("shin")).flatMap((b) => P.corners.map((p) => boxGap(m, b, p)))),
    any: Math.min(...BODY_BOXES.flatMap((b) => P.corners.map((p) => boxGap(m, b, p)))),
  };
}
const inLimits = (a) => { const b = Rig.clamp(rig, copy(a)); for (const k in rig.joints) for (let i = 0; i < a[k].length; i++) if (Math.abs(a[k][i] - b[k][i]) > 1e-6) return `${k}[${i}]`; return null; };

test("a_raised_shield_faces_forward_and_clears_its_bearer", () => {
  for (const [id, row] of SHIELD_ROWS) for (const hand of ["right", "left"]) for (const other of [null, W.broadsword]) {
    assert.equal(Attack.guardFamily(row, 1), "shield", id);
    const key = `${id} ${hand}${other ? " beside a sword" : ""}`, f = plateFigures(row, hand, raised(row, hand, { level: 0, side: 0 }, 1, standing, other));
    console.log(`# ${key}: face ${f.face.toFixed(1)}°, ${f.lateral.toFixed(3)} m off the midline, ${f.ahead.toFixed(3)} m ahead, top ${f.top.toFixed(3)}, low ${f.low.toFixed(3)}, gap ${f.gap.toFixed(3)}`);
    assert.ok(f.face <= 25, `${key}: the face ${f.face.toFixed(1)}° off forward`);
    // (stage 3D-3b) the buckler, held at its middle, 0.20 m: its middle is
    // the palm, 110 mm nearer the hand than the round shield's
    const lateral = id === "buckler" ? 0.2 : 0.15;
    assert.ok(f.lateral <= lateral, `${key}: the middle ${f.lateral.toFixed(3)} m off the centre line`);
    assert.ok(f.ahead >= 0.25, `${key}: the middle ${f.ahead.toFixed(3)} m ahead of the chest joint`);
    if (id === "kite-shield") {
      assert.ok(f.top >= 1.45, `${key}: the top at ${f.top.toFixed(3)} m, under the chin`);
      assert.ok(f.low <= 0.6, `${key}: the point at ${f.low.toFixed(3)} m, above mid-thigh`);
    }
    // every plate's middle at chest height, by the same check for each row
    // (measured: the round shield and the buckler 1.275 m, the kite 1.261)
    assert.ok(f.middle[1] >= 1.15 && f.middle[1] <= 1.45, `${key}: the middle at ${f.middle[1].toFixed(3)} m`);
    assert.ok(f.gap >= 0.03, `${key}: a corner ${f.gap.toFixed(3)} m from the bearer`);
  }
  // nowhere through the bearer: every level, every weight of the rise,
  // standing and at a guarded walk (Guard.moveInput: the walking pace, 2.8
  // m/s) through a whole stride, inside the joints' limits; standing and
  // risen, no corner within 0.03 m
  const strides = Array.from({ length: 10 }, (_, k) => ({ speed: 2.8, stride: 0.3 * k, air: 0, boost: 0, t: 3 }));
  const least = { "round-shield": Infinity, "kite-shield": Infinity, buckler: Infinity };
  for (const [id, row] of SHIELD_ROWS) for (const hand of ["right", "left"]) for (const [sname, state] of [["standing", standing], ...strides.map((w, k) => [`walking ${k}`, w])])
    for (let i = 0; i <= 20; i++) for (const weight of [0.25, 0.5, 0.75, 1]) {
      const level = -1 + i / 10, a = raised(row, hand, { level, side: 0 }, weight, state), key = `${id} ${hand} ${sname} level ${level.toFixed(2)} weight ${weight}`;
      assert.equal(inLimits(a), null, `${key}: past a limit`);
      const f = plateFigures(row, hand, a);
      assert.ok(f.any > 0, `${key}: a corner inside the bearer (${f.any.toFixed(3)} m)`);
      if (state !== standing) least[id] = Math.min(least[id], f.any);
      if (weight === 1 && state === standing) assert.ok(f.gap >= 0.03, `${key}: a corner ${f.gap.toFixed(3)} m from the bearer`);
    }
  // (the code pass on Task 8: the figure each holds, not only > 0) the
  // round shield 11 mm (its least, the left hand mid-stride), held to at
  // least 10 mm, under the brief's 0.03 m; the kite, which has one raised
  // position, 8 mm from the forward thigh in mid-stride, held to at least
  // 8 mm (its point at 0.575 m: no lift of it clears more, see
  // task-9-report.md)
  console.log(`# walking, the nearest plate corner: round ${(1000 * least["round-shield"]).toFixed(0)} mm, kite ${(1000 * least["kite-shield"]).toFixed(0)} mm, buckler ${(1000 * least.buckler).toFixed(0)} mm from the bearer`);
  assert.ok(least["round-shield"] >= 0.01, `walking, the round shield ${least["round-shield"].toFixed(3)} m from the bearer`);
  assert.ok(least["kite-shield"] >= 0.008, `walking, the kite ${least["kite-shield"].toFixed(3)} m from the bearer`);
  assert.ok(least.buckler >= 0.01, `walking, the buckler ${least.buckler.toFixed(3)} m from the bearer`);
});

test("the_round_shield_follows_the_look", () => {
  const row = W["round-shield"];
  for (const hand of ["right", "left"]) {
    const at = (level) => plateFigures(row, hand, raised(row, hand, { level, side: 0 }));
    const hi = at(1), lo = at(-1);
    console.log(`# round shield ${hand}: high top ${hi.top.toFixed(3)} m, low end ${lo.low.toFixed(3)} m`);
    assert.ok(hi.top >= 1.75, `${hand}: high, its top at ${hi.top.toFixed(3)} m`);
    // ruling S7: at or below 0.58 m (the arm's reach standing; crouching covers lower)
    assert.ok(lo.low <= 0.58, `${hand}: low, its low end at ${lo.low.toFixed(3)} m`);
    assert.ok(lo.face <= 15, `${hand}: low, the face ${lo.face.toFixed(1)}° off forward`);
    // it rises with the look (never back down by 2 mm), and the blend
    // between the keys stays continuous (no step over 0.06 m between levels
    // 0.002 apart); the face within 25° of forward at every level but
    // where the wrist turns over (GUARDS.shield: between the keys at 0.625
    // and 0.63), there within 26° (25.5° at worst)
    let prev = null, worst = 0, where = 0;
    for (let i = 0; i <= 1000; i++) {
      const level = -1 + i / 500, f = at(level);
      if (prev) {
        assert.ok(f.middle[1] >= prev.middle[1] - 0.002, `${hand} level ${level.toFixed(3)}: the middle sinks`);
        assert.ok(Math.hypot(...f.middle.map((v, k) => v - prev.middle[k])) < 0.06, `${hand} level ${level.toFixed(3)}: a jump`);
      }
      const turning = level > 0.625 && level < 0.63;
      assert.ok(f.face <= (turning ? 26 : 25), `${hand} level ${level.toFixed(3)}: the face ${f.face.toFixed(1)}° off forward`);
      if (f.face > worst) { worst = f.face; where = level; }
      prev = f;
    }
    // the turning band (S9) sampled every 0.0001 of level from 0.62 to
    // 0.635: no spike between the coarse samples above (the joints run
    // straight between the keys there, so the face moves smoothly)
    let band = 0, bandAt = 0;
    for (let i = 0; i <= 150; i++) {
      const level = 0.62 + i / 10000, f = at(level);
      if (f.face > band) { band = f.face; bandAt = level; }
      assert.ok(f.face <= 26, `${hand} level ${level.toFixed(4)}: the face ${f.face.toFixed(2)}° off forward`);
    }
    console.log(`# round shield ${hand}: the face at most ${worst.toFixed(1)}° off forward (level ${where.toFixed(3)}); in the turning band at most ${band.toFixed(2)}° (level ${bandAt.toFixed(4)})`);
  }
});

test("the_kite_has_one_raised_position", () => {
  const row = W["kite-shield"];
  for (const hand of ["right", "left"]) {
    const at = (aim) => { const a = raised(row, hand, aim); return [`upper-${hand}-arm`, `lower-${hand}-arm`, `${hand}-hand`].flatMap((k) => Array.from(a[k])); };
    const mid = at({ level: 0, side: 0 });
    for (const aim of [{ level: -1, side: 0 }, { level: 1, side: 0 }, { level: 0.4, side: 1 }, { level: -0.7, side: -1 }]) assert.deepEqual(at(aim), mid, `${hand} ${JSON.stringify(aim)}`);
  }
  // read from the outline (an along-extent of 1000 mm or more), not the name
  const tall = { ...W["round-shield"], plate: { ...W["round-shield"].plate, outline: W["round-shield"].plate.outline.map(([a, l]) => [a, l * 2]) } };
  const a = (level) => Array.from(raised(tall, "right", { level, side: 0 })["upper-right-arm"]);
  assert.deepEqual(a(1), a(0));
  assert.notDeepEqual(Array.from(raised(W["round-shield"], "right", { level: 1, side: 0 })["upper-right-arm"]), Array.from(raised(W["round-shield"], "right", { level: 0, side: 0 })["upper-right-arm"]));
});

test("the_weapon_arm_stays_where_it_was_when_the_shield_rises", () => {
  for (const [id, row] of SHIELD_ROWS) for (const hand of ["right", "left"]) for (const other of [W.broadsword, W.mace, W.dagger]) {
    const o = hand === "left" ? "right" : "left";
    const down = raised(row, hand, { level: 0.3, side: 0 }, 0, standing, other), up = raised(row, hand, { level: 0.3, side: 0 }, 1, standing, other);
    for (const k of [`upper-${o}-arm`, `lower-${o}-arm`, `${o}-hand`, `${o}-fingers`, "torso"]) assert.deepEqual(Array.from(up[k]), Array.from(down[k]), `${id} ${hand}: ${k}`);
    assert.notDeepEqual(Array.from(up[`upper-${hand}-arm`]), Array.from(down[`upper-${hand}-arm`]), `${id} ${hand}: the shield arm rises`);
  }
});

test("an_existing_guard_pose_is_unchanged", () => {
  // recorded from the code before Task 8 (e21fd56 + 671094f): the arm's
  // angles, guard weight 1, aim side 0.5
  const BEFORE = {
    "broadsword -1": [20.944638, -30, -60, 8.677559, -32.275204, 20],
    "broadsword 0": [17.220543, -29.265291, -60, 20.499498, -16.678851, 0.327494],
    "broadsword 1": [28.911766, -29.014005, -52.698008, 63.658319, -50, -20],
    "broadsword-left -1": [27.560095, 2.7276, 39.236487, 0, 11.85341, -14.861111],
    "broadsword-left 0": [31.356478, 0.371979, 26.12895, 11.113813, 17.189361, -12.436502],
    "broadsword-left 1": [68.860694, 53.373327, -13.541249, 37.872056, -32.824856, -11.050332],
    "spear -1": [-60, 84.687387, 13.975493, 81.312462, -25.492416, 20],
    "spear 0": [-56.052027, 97.167296, 18.553215, 63.682935, -8.967366, -20],
    "spear 1": [-31.84369, 95.161024, 8.848476, 52.322667, 2.994158, 20],
  };
  for (const [name, row, hand, grip] of [["broadsword", W.broadsword, "right", 1], ["broadsword-left", W.broadsword, "left", 1], ["spear", W.spear, "right", 2]]) for (const level of [-1, 0, 1]) {
    const a = Motion.angles(rig, standing);
    Attack.apply(rig, a, null, 0, row, hand, grip);
    Attack.guard(rig, a, row, hand, grip, { level, side: 0.5 }, 1);
    const got = (hand === "left" ? ARM_L : ARM_R).flatMap((k) => Array.from(a[k]));
    BEFORE[`${name} ${level}`].forEach((v, i) => assert.ok(Math.abs(got[i] - v) < 1e-5, `${name} ${level}: [${i}] ${got[i]} was ${v}`));
  }
});

// -- the code pass on Task 8 (stage 3D-3) --------------------------------------

// two shields raised, one in each hand, as main.js and Clone.finish raise
// them (Attack.guards with Guard.raised's list)
function pairRaised(lrow, rrow, aim, weight = 1, state = standing) {
  const a = Motion.angles(rig, state);
  Attack.carry(rig, a, rrow, "right", 1, true);
  Attack.carry(rig, a, lrow, "left", 1, true);
  return Attack.guards(rig, a, [{ hand: "left", row: lrow, grip: 1 }, { hand: "right", row: rrow, grip: 1 }], aim, weight);
}
// the centre plane (x = 0 here: x the body's left) between the two plates:
// how far the left's nearest corner and the right's are from it, less each
// plate's half thickness (> 0: the plates cannot meet)
function apart(lrow, rrow, a) {
  const m = Rig.matrices(rig, BODY, a), L = Attack.plate(rig, m, lrow, "left"), R = Attack.plate(rig, m, rrow, "right");
  return { left: Math.min(...L.corners.map((p) => p[0])) - L.half, right: -Math.max(...R.corners.map((p) => p[0])) - R.half };
}

test("two_raised_shields_keep_each_to_its_own_side", () => {
  const PAIRS = [["round-shield", "kite-shield"], ["kite-shield", "round-shield"], ["round-shield", "round-shield"], ["kite-shield", "kite-shield"],
    // (stage 3D-3b) the buckler beside either, both ways round
    ["buckler", "round-shield"], ["round-shield", "buckler"], ["buckler", "kite-shield"], ["kite-shield", "buckler"]];
  for (const [lid, rid] of PAIRS) for (const level of [0, -1, 1]) {
    const l = W[lid], r = W[rid], a = pairRaised(l, r, { level, side: 0 }), key = `${lid} left, ${rid} right, level ${level}`;
    assert.equal(inLimits(a), null, `${key}: past a limit`);
    const s = apart(l, r, a);
    console.log(`# ${key}: the plates ${s.left.toFixed(3)} / ${s.right.toFixed(3)} m clear of the centre plane`);
    assert.ok(s.left > 0.005 && s.right > 0.005, `${key}: a plate across the centre plane (${s.left.toFixed(3)}, ${s.right.toFixed(3)})`);
    for (const [hand, row] of [["left", l], ["right", r]]) {
      const f = plateFigures(row, hand, a);
      assert.ok(f.face <= 25, `${key}: the ${hand} face ${f.face.toFixed(1)}° off forward`);
      assert.ok(f.gap >= 0.03, `${key}: the ${hand} plate ${f.gap.toFixed(3)} m from the bearer`);
    }
  }
  // the rise and the walk: never across, never inside the bearer
  const strides = Array.from({ length: 10 }, (_, k) => ({ speed: 2.8, stride: 0.3 * k, air: 0, boost: 0, t: 3 }));
  for (const [lid, rid] of PAIRS) for (const state of [standing, ...strides]) for (let i = 0; i <= 10; i++) for (const weight of [0.25, 0.5, 0.75, 1]) {
    const l = W[lid], r = W[rid], level = -1 + i / 5, a = pairRaised(l, r, { level, side: 0 }, weight, state), key = `${lid}/${rid} level ${level.toFixed(1)} weight ${weight}`;
    assert.equal(inLimits(a), null, `${key}: past a limit`);
    const s = apart(l, r, a);
    // (a plane x = constant between them: the plates cannot meet)
    assert.ok(s.left + s.right > 0, `${key}: the plates meet (${(s.left + s.right).toFixed(3)} m)`);
    for (const [hand, row] of [["left", l], ["right", r]]) assert.ok(plateFigures(row, hand, a).any > 0, `${key}: the ${hand} plate inside the bearer`);
  }
  // one shield beside a sword is raised as before (no pair)
  const one = Motion.angles(rig, standing), alone = Motion.angles(rig, standing);
  Attack.carry(rig, one, W.broadsword, "right", 1, true); Attack.carry(rig, one, W["round-shield"], "left", 1, true);
  Attack.carry(rig, alone, W.broadsword, "right", 1, true); Attack.carry(rig, alone, W["round-shield"], "left", 1, true);
  Attack.guards(rig, one, [{ hand: "left", row: W["round-shield"], grip: 1 }], { level: 0.2, side: 0 }, 1);
  Attack.guard(rig, alone, W["round-shield"], "left", 1, { level: 0.2, side: 0 }, 1);
  assert.deepEqual(Array.from(one["upper-left-arm"]), Array.from(alone["upper-left-arm"]));
});

test("a_crouch_lowers_the_low_guard_and_it_clears_the_thighs", () => {
  // ruling S7, crouching covers lower: the lift is the walk's (the gait's
  // thigh swing), not the crouch's flexion; crouched, the floor is only as
  // high as clears the forward-coming thighs (CROUCH_RISE)
  const row = W["round-shield"];
  for (const hand of ["right", "left"]) {
    const low = (state) => plateFigures(row, hand, raised(row, hand, { level: -1, side: 0 }, 1, state));
    const stand = low(standing);
    for (const drop of [0.02, 0.05, 0.1, 0.15, 0.2, 0.25, 0.3]) {
      const f = low({ ...standing, crouch: drop }), key = `${hand} crouched ${drop} m`;
      console.log(`# round shield ${key}: low end ${f.low.toFixed(3)} m (standing ${stand.low.toFixed(3)}), ${f.gap.toFixed(3)} m from the bearer`);
      assert.ok(f.low < stand.low, `${key}: the low end ${f.low.toFixed(3)} m, standing ${stand.low.toFixed(3)}`);
      assert.ok(f.any >= 0.01, `${key}: a corner ${f.any.toFixed(3)} m from the bearer`);
    }
  }
  // (stage 3D-3b) the buckler on the round shield's keys: crouched 0.02 to
  // 0.3 m, every corner at least 0.01 m clear, inside the limits
  for (const hand of ["right", "left"]) for (const drop of [0.02, 0.05, 0.1, 0.15, 0.2, 0.25, 0.3]) {
    const a = raised(W.buckler, hand, { level: -1, side: 0 }, 1, { ...standing, crouch: drop }), f = plateFigures(W.buckler, hand, a), key = `buckler ${hand} crouched ${drop} m`;
    console.log(`# ${key}: low end ${f.low.toFixed(3)} m, ${f.any.toFixed(3)} m from the bearer, face ${f.face.toFixed(1)}°`);
    assert.equal(inLimits(a), null, `${key}: past a limit`);
    assert.ok(f.any >= 0.01, `${key}: a corner ${f.any.toFixed(3)} m from the bearer`);
  }
  // standing still crouched there is no walking lift; walking, as before
  // the kite (one position) crouched: its arm eased to its crouched key
  // (kiteCrouch), the point lower than standing's and every corner clear of
  // the thighs the crouch brings forward (0.029 m its least, at 0.1 m)
  const kite = W["kite-shield"];
  for (const hand of ["right", "left"]) {
    const low = (state) => plateFigures(kite, hand, raised(kite, hand, { level: 0, side: 0 }, 1, state));
    const stand = low(standing);
    for (const drop of [0.02, 0.05, 0.1, 0.15, 0.2, 0.25, 0.3]) {
      const a = raised(kite, hand, { level: 0, side: 0 }, 1, { ...standing, crouch: drop }), f = plateFigures(kite, hand, a), key = `kite ${hand} crouched ${drop} m`;
      console.log(`# ${key}: low end ${f.low.toFixed(3)} m (standing ${stand.low.toFixed(3)}), ${f.any.toFixed(3)} m from the bearer, face ${f.face.toFixed(1)}°`);
      assert.equal(inLimits(a), null, `${key}: past a limit`);
      assert.ok(f.low < stand.low, `${key}: the low end ${f.low.toFixed(3)} m`);
      assert.ok(f.any >= 0.02, `${key}: a corner ${f.any.toFixed(3)} m from the bearer`);
      assert.ok(f.face <= 25, `${key}: the face ${f.face.toFixed(1)}°`);
    }
  }
  const crouched = Motion.angles(rig, { ...standing, crouch: 0.3 }), I = Attack._internals;
  const l = crouched["left-leg"][0], r = crouched["right-leg"][0];
  assert.ok(Math.abs(l - r) < 1e-6, "a still crouch flexes both thighs alike");
  assert.ok(Math.abs(I.shieldFloor(crouched) - (-1 + 0.009 * (Math.min(l, r) - 8))) < 1e-9, "the crouch's floor only");
  const stride = Motion.angles(rig, { speed: 2.8, stride: 0.6, air: 0, boost: 0, t: 3 });
  assert.ok(I.shieldFloor(stride) > -1, "walking lifts it");
  assert.equal(I.kiteCrouch(Motion.angles(rig, standing)), 0, "standing: the kite's one position");
  assert.equal(I.kiteCrouch(stride), 0, "walking: the kite's one position");
  assert.ok(I.kiteCrouch(crouched) > 0.99, "a 0.3 m crouch: its crouched key");
});

// -- the buckler (stage 3D-3b, Task 2) -----------------------------------------

test("the_buckler_follows_the_look", () => {
  // on the round shield's keys (its outline under 1000 mm along): low,
  // middle and high are three poses, the middle higher at each; the face
  // within 25° of forward at every level, 26° in the band where the wrist
  // turns over (ruling S9, levels 0.62 to 0.635)
  const row = W.buckler;
  for (const hand of ["right", "left"]) {
    const at = (level) => plateFigures(row, hand, raised(row, hand, { level, side: 0 }));
    const arm = (level) => [`upper-${hand}-arm`, `lower-${hand}-arm`, `${hand}-hand`].flatMap((k) => Array.from(raised(row, hand, { level, side: 0 })[k]));
    const [lo, mid, hi] = [-1, 0, 1].map(at);
    for (const [level, f] of [[-1, lo], [0, mid], [1, hi]]) console.log(`# buckler ${hand} level ${level}: top ${f.top.toFixed(3)} m, low end ${f.low.toFixed(3)} m, middle ${f.middle[1].toFixed(3)} m, face ${f.face.toFixed(1)}°, gap ${f.gap.toFixed(3)} m`);
    assert.notDeepEqual(arm(-1), arm(0), `${hand}: low and middle one pose`);
    assert.notDeepEqual(arm(0), arm(1), `${hand}: middle and high one pose`);
    assert.ok(mid.middle[1] > lo.middle[1] && hi.middle[1] > mid.middle[1], `${hand}: the middle at ${lo.middle[1].toFixed(3)}, ${mid.middle[1].toFixed(3)}, ${hi.middle[1].toFixed(3)} m`);
    let worst = 0, where = 0;
    for (let i = 0; i <= 1000; i++) {
      const level = -1 + i / 500, f = at(level), band = level >= 0.62 && level <= 0.635;
      assert.ok(f.face <= (band ? 26 : 25), `${hand} level ${level.toFixed(3)}: the face ${f.face.toFixed(1)}° off forward`);
      if (f.face > worst) { worst = f.face; where = level; }
    }
    for (let i = 0; i <= 150; i++) {
      const level = 0.62 + i / 10000, f = at(level);
      assert.ok(f.face <= 26, `${hand} level ${level.toFixed(4)}: the face ${f.face.toFixed(2)}° off forward`);
      if (f.face > worst) { worst = f.face; where = level; }
    }
    console.log(`# buckler ${hand}: the face at most ${worst.toFixed(2)}° off forward (level ${where.toFixed(4)})`);
  }
});
