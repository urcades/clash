// A sword, mace or morning star held in two hands (style "blade2"): the
// two-handed swings (attack.js ARM_KEYS_2H), the left hand on the grip
// below the right (Attack.offHand), the variants (a grounded heavy is the
// cleave), and that the one-handed swings did not move.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { load } from "./load.mjs";
import { TWO_LIMITS, TWO_VARIANTS, TWO_PLAYED, TWO_THRUSTS, TWO_CUTS, TWO_CENTRED, twoFloor, twoGapMost, stabFigures, twoStage, edgeFigures, centreFigure } from "../tools/swing-metrics.mjs";

load(["mat.js", "rig.js", "ik.js", "motion.js", "attack.js"]);
const { Rig, Motion, Attack } = window;

const fixture = JSON.parse(fs.readFileSync(new URL("../../tests/fixtures/poses.json", import.meta.url), "utf8"));
const rig = Rig.build(fixture.anatomy, fixture.voxel_mm);

// The rows as the server seeds them (game/src/arms.rs): the weapons, their
// one-handed attacks and their two-handed ones (`<kind>-2h`); the mace's and
// morning star's as tools/record-one-handed.mjs recorded them with.
const ROWS = {
  broadsword: { grip_mm: 120, length_mm: 900, blade_mm: 900, hands: 1, contact: "edged", zones: [{ from_mm: 0, to_mm: 900, contact: "edged", half_thickness_mm: 2 }] },
  mace: { grip_mm: 120, length_mm: 700, blade_mm: 700, hands: 1, contact: "blunt", zones: [{ from_mm: 0, to_mm: 520, contact: "blunt", half_thickness_mm: 12 }, { from_mm: 520, to_mm: 700, contact: "blunt", half_thickness_mm: 45 }] },
  "morning-star": { grip_mm: 120, length_mm: 850, blade_mm: 850, hands: 1, contact: "blunt", zones: [{ from_mm: 0, to_mm: 660, contact: "blunt", half_thickness_mm: 12 }, { from_mm: 660, to_mm: 850, contact: "blunt", half_thickness_mm: 50, spikes: 3 }] },
};
const DEFS = {
  "broadsword/light": { windup_ms: 180, active_ms: 160, recover_ms: 260 }, "broadsword/heavy": { windup_ms: 420, active_ms: 200, recover_ms: 480 },
  "mace/light": { windup_ms: 260, active_ms: 180, recover_ms: 340 }, "mace/heavy": { windup_ms: 520, active_ms: 220, recover_ms: 600 },
  "morning-star/light": { windup_ms: 300, active_ms: 190, recover_ms: 380 }, "morning-star/heavy": { windup_ms: 580, active_ms: 230, recover_ms: 660 },
  "broadsword/light-2h": { windup_ms: 150, active_ms: 133, recover_ms: 325 }, "broadsword/heavy-2h": { windup_ms: 350, active_ms: 167, recover_ms: 600 },
  "mace/light-2h": { windup_ms: 217, active_ms: 150, recover_ms: 425 }, "mace/heavy-2h": { windup_ms: 433, active_ms: 183, recover_ms: 750 },
  "morning-star/light-2h": { windup_ms: 250, active_ms: 158, recover_ms: 475 }, "morning-star/heavy-2h": { windup_ms: 483, active_ms: 192, recover_ms: 825 },
};
const WEAPONS = ["broadsword", "mace", "morning-star"];
const KINDS = ["light", "heavy"];
// the figures (tools/swing-metrics.mjs, as tools/swing-keys.mjs `check`
// measures them): every variant; the swings `variant` makes with two
// hands, by kind (the cleave has its own figures:
// the_cleave_comes_from_overhead); the left palm's gap (m); the head's top
// standing (the swing tool's head ball, 1.66 + 0.16 m)
const VARIANTS_2H = TWO_VARIANTS, PLAYED = TWO_PLAYED, OFF_HAND_HOLDS = TWO_LIMITS.gap, HEAD_TOP = TWO_LIMITS.headTop;

const standing = { speed: 0, stride: 0, air: 0, boost: 0, t: 3 };
const base = Motion.angles(rig, standing);
const BODY = { pos: [0, 0, 0], yaw: Math.PI }; // the body frame is the world's: x left, z ahead
const copy = (a) => { const o = {}; for (const k in a) o[k] = a[k] instanceof Float64Array ? Float64Array.from(a[k]) : a[k]; return o; };
const sub = (a, b) => a.map((v, k) => v - b[k]);
const swingOf = (id, kind, variant, pitch = 0, grip = 1) =>
  Attack.wield(Attack.start(DEFS[`${id}/${kind}${grip === 2 ? "-2h" : ""}`], kind, variant, 1000, { pitch }), ROWS[id], { grip });
const instants = (s, n = 24) => { const total = s.windup + s.active + s.recover; return Array.from({ length: n }, (_, i) => s.t0 + (total * i) / (n - 1)); };
// The pose at `t` with the left hand put on the grip, and its bones.
function held(id, swing, t) {
  const a = Attack.apply(rig, copy(base), swing, t, ROWS[id]);
  const h = Attack.offHand(rig, a, ROWS[id]);
  return { a, h, bones: Rig.matrices(rig, BODY, a) };
}
const ARMS = ["torso", "upper-right-arm", "lower-right-arm", "right-hand", "upper-left-arm", "lower-left-arm", "left-hand"];

// Every pitch a swing can be aimed with (TWO_LIMITS.pitches: the camera's
// ±1.55 and between; every aim's turn is held short of these).
const PITCHES = TWO_LIMITS.pitches;
test("every_two_handed_swing_keeps_the_left_hand_on", () => {
  let worst = 0, where = "";
  for (const id of WEAPONS) {
    // the two-handed guard, no swing, through the waist's whole twist
    for (const twist of [-35, -25, -15, 0, 15, 25, 35]) {
      const b = copy(base);
      b.torso[0] = twist;
      const g = Attack.apply(rig, b, null, 0, ROWS[id], "right", 2);
      Attack.offHand(rig, g, ROWS[id]);
      const guard = Attack.offHandGap(rig, Rig.matrices(rig, BODY, g), ROWS[id]);
      assert.ok(guard <= OFF_HAND_HOLDS, `${id} guard, the waist turned ${twist}°: the left palm ${guard.toFixed(3)} m off its spot`);
    }
    for (const kind of KINDS) for (const variant of VARIANTS_2H) for (const pitch of PITCHES) {
      const s = swingOf(id, kind, variant, pitch, 2);
      assert.equal(s.style, "blade2");
      for (const t of instants(s)) {
        const gap = Attack.offHandGap(rig, held(id, s, t).bones, ROWS[id]);
        assert.ok(gap <= twoGapMost(s, t), `the left palm ${gap.toFixed(3)} m off its spot: ${id} ${kind} ${variant} pitch ${pitch} at ${t - s.t0} ms`);
        if (gap > worst) { worst = gap; where = `${id} ${kind} ${variant} pitch ${pitch} at ${t - s.t0} ms`; }
      }
    }
  }
  console.log(`# the left palm at most ${(1000 * worst).toFixed(1)} mm off its spot (${where})`);
});

// The pose as `apply` makes it and `offHand` leaves it, before any
// Rig.clamp, inside the limits: the right arm and the waist are `apply`'s
// alone (this fails when a swing poses them past a limit). The left arm is
// held to its limits inside `offHand`'s solve, joint by joint as it goes,
// so where the hold costs reach it shows as the palm's gap after it
// (every_two_handed_swing_keeps_the_left_hand_on, which can fail); how far
// the solve wanted past a limit before it held (`past`, °) is printed.
test("two_handed_swings_stay_inside_joint_limits", () => {
  let past = 0, where = "";
  for (const id of WEAPONS) for (const kind of KINDS) for (const variant of VARIANTS_2H) for (const pitch of PITCHES) {
    const s = swingOf(id, kind, variant, pitch, 2);
    for (const t of instants(s)) {
      const { a, h } = held(id, s, t), b = Rig.clamp(rig, copy(a));
      for (const j of ARMS) for (let d = 0; d < a[j].length; d++) {
        assert.ok(Math.abs(a[j][d] - b[j][d]) < 1e-6, `${id} ${kind} ${variant} pitch ${pitch} at ${t - s.t0} ms: ${j}[${d}] ${a[j][d]} past its limit`);
      }
      if (h.past > past) { past = h.past; where = `${id} ${kind} ${variant} pitch ${pitch} at ${t - s.t0} ms`; }
    }
  }
  console.log(`# the left arm's solve wanted at most ${past.toFixed(2)}° past a limit before holding it (${where})`);
});

// Through every played swing at 60 Hz with a carried state (as main.js
// will call it), aimed level and down: the left palm stays on the grip and
// the elbow's swivel turns at most 12.5° a frame (OFF_SWIVEL_RATE), but
// where that would let go of the grip at most 33.3° (OFF_SWIVEL_FAST), in
// at most 2% of the frames.
test("the_left_elbow_turns_smoothly_and_the_hand_holds_at_60_hz", () => {
  let gap = 0, step = 0, where = "", frames = 0, fast = 0;
  for (const id of WEAPONS) for (const kind of KINDS) for (const variant of [...PLAYED[kind], "cleave"]) for (const pitch of [-0.6, -0.3, 0, 0.4]) {
    const s = swingOf(id, kind, variant, pitch, 2), state = {}, end = s.t0 + s.windup + s.active + s.recover;
    let was = null;
    // (taking hold in the guard first)
    for (let t = s.t0 - 500; t <= end; t += 1000 / 60) {
      const a = Attack.apply(rig, copy(base), t < s.t0 ? null : s, t, ROWS[id], "right", 2), h = Attack.offHand(rig, a, ROWS[id], state, t);
      if (t < s.t0) { was = h.swivel; continue; }
      const g = Attack.offHandGap(rig, Rig.matrices(rig, BODY, a), ROWS[id]);
      assert.ok(g <= twoGapMost(s, t), `the left palm ${g.toFixed(3)} m off: ${id} ${kind} ${variant} pitch ${pitch} at ${(t - s.t0).toFixed(0)} ms`);
      if (g > gap) { gap = g; where = `${id} ${kind} ${variant} pitch ${pitch} at ${(t - s.t0).toFixed(0)} ms`; }
      step = Math.max(step, Math.abs(h.swivel - was));
      frames++;
      if (Math.abs(h.swivel - was) > 12.5 + 1e-9) fast++;
      was = h.swivel;
    }
  }
  console.log(`# at 60 Hz the left palm at most ${(1000 * gap).toFixed(1)} mm off (${where}), the swivel at most ${step.toFixed(1)}° a frame, over 12.5° in ${fast} of ${frames} frames`);
  assert.ok(step <= 2000 / 60 + 1e-9, `the swivel turns ${step.toFixed(1)}° in a frame`);
  assert.ok(fast <= 0.02 * frames, `the swivel turns over 12.5° in ${fast} of ${frames} frames`);
});

// The tip's travel (metres, its path's length) and the waist's twist range
// (degrees) over the active stage, standing, aimed level.
function arc(id, s) {
  const p = Attack.path(rig, BODY, base, ROWS[id], s, 0, 61);
  let travel = 0;
  for (let i = 1; i < p.length; i++) travel += Math.hypot(...sub(p[i].tip, p[i - 1].tip));
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i <= 60; i++) {
    const tw = Attack.apply(rig, copy(base), s, s.t0 + s.windup + (s.active * i) / 60, ROWS[id]).torso[0];
    lo = Math.min(lo, tw); hi = Math.max(hi, tw);
  }
  return { travel, waist: hi - lo };
}
// Each swing `variant` makes in two hands against the same weapon's
// one-handed swing of the name: the tip's travel and the waist's turn.
const ratios = (id, kind, variant) => {
  const one = arc(id, swingOf(id, kind, variant)), two = arc(id, swingOf(id, kind, variant, 0, 2));
  return { one, two, tip: two.travel / one.travel, waist: two.waist / one.waist };
};
// A cut arcs wider, the body turning into it: at least TWO_LIMITS.tip
// (1.25×) the tip's travel and TWO_LIMITS.waist (1.3×) the waist's turn,
// the backhand and heavy chop TWO_LIMITS.waistMost (1.25×: 1.3× would be
// more than the waist's whole range; swing-metrics says why).
test("two_handed_cuts_arc_wider", () => {
  const report = [];
  for (const id of WEAPONS) for (const kind of KINDS) for (const variant of PLAYED[kind]) {
    if (TWO_THRUSTS.has(variant)) continue;
    const { one, two, tip, waist } = ratios(id, kind, variant);
    report.push(`${id} ${kind} ${variant}: tip ×${tip.toFixed(2)}, waist ×${waist.toFixed(2)}`);
    assert.ok(tip >= twoFloor(kind, variant, "tip"), `${id} ${kind} ${variant}: the tip travels ${two.travel.toFixed(2)} m, ${tip.toFixed(2)}× the one-handed ${one.travel.toFixed(2)} m`);
    assert.ok(waist >= twoFloor(kind, variant, "waist"), `${id} ${kind} ${variant}: the waist turns ${two.waist.toFixed(1)}°, ${waist.toFixed(2)}× the one-handed ${one.waist.toFixed(1)}°`);
  }
  console.log(`# two-handed cuts against one-handed: ${report.join("; ")}`);
});
// A thrust (stab, lunge) is no arc: its own figures (TWO_LIMITS.thrust).
// Its point stays within 0.04 m of the aim line through the active stage
// (judged with the sword, as the one-handed stab is: swing-metrics), it
// travels at least 0.7× and the waist turns at least 0.4× the one-handed
// thrust's (the left palm's 0.03 m: every_two_handed_swing_keeps_the_left_hand_on).
test("two_handed_thrusts_keep_to_the_aim_line", () => {
  const T = TWO_LIMITS.thrust, report = [];
  for (const kind of KINDS) for (const variant of PLAYED[kind]) {
    if (!TWO_THRUSTS.has(variant)) continue;
    const s = swingOf("broadsword", kind, variant, 0, 2), st = [];
    for (let i = 0; i <= 60; i++) {
      const t = s.t0 + s.windup + Math.min((s.active * i) / 60, s.active - 1e-3);
      const a = Attack.apply(rig, copy(base), s, t, ROWS.broadsword), b = Attack.blade(rig, Rig.matrices(rig, BODY, a), ROWS.broadsword);
      const d = sub(b.tip, b.base), l = Math.hypot(...d);
      st.push({ tip: b.tip, y: d.map((v) => v / l), grip: b.base, shoulder: [0, 0, 0] });
    }
    const off = stabFigures(st).off;
    assert.ok(off <= T.line, `${kind} ${variant}: the point leaves the aim line by ${off.toFixed(3)} m`);
    for (const id of WEAPONS) {
      const { tip, waist } = ratios(id, kind, variant);
      report.push(`${id} ${kind} ${variant}: tip ×${tip.toFixed(2)}, waist ×${waist.toFixed(2)}`);
      assert.ok(tip >= T.tip, `${id} ${kind} ${variant}: the tip ×${tip.toFixed(2)}`);
      assert.ok(waist >= T.waist, `${id} ${kind} ${variant}: the waist ×${waist.toFixed(2)}`);
    }
    report.push(`sword ${kind} ${variant} off the line ${off.toFixed(3)} m`);
  }
  console.log(`# two-handed thrusts: ${report.join("; ")}`);
});

// The height a slash (its pass AIM_DIST ahead) or a stab (its point's
// height 1 m ahead, or its straight line's there when it starts past it) aimed with pitch p reaches, standing, as
// attack.test.mjs judges the one-handed ones (within 0.025 m, its stance
// and 200 samples).
const AIM_BASE = Motion.angles(rig, { speed: 0, stride: 0, air: 0, boost: 0, t: 0 });
const aimedPath = (id, s, p) => Attack.path(rig, BODY, AIM_BASE, ROWS[id], { ...s, aim: { ...s.aim, pitch: p } }, 0, 200);
function passHeight(id, s, p) {
  let best = { miss: Infinity, h: NaN };
  for (const q of aimedPath(id, s, p)) {
    const a = q.base, b = q.tip, dx = b[0] - a[0], dz = b[2] - a[2], l2 = dx * dx + dz * dz;
    const t = l2 > 0 ? Math.max(0, Math.min(1, (-a[0] * dx + (1 - a[2]) * dz) / l2)) : 0;
    const miss = Math.hypot(a[0] + t * dx, a[2] + t * dz - 1);
    if (miss < best.miss) best = { miss, h: a[1] + t * (b[1] - a[1]) };
  }
  return best.h;
}
function tipHeight(id, s, p) {
  const pts = aimedPath(id, s, p).map((q) => q.tip);
  for (let i = 1; i < pts.length; i++) if (pts[i - 1][2] < 1 && pts[i][2] >= 1) {
    const k = (1 - pts[i - 1][2]) / (pts[i][2] - pts[i - 1][2]);
    return pts[i - 1][1] + k * (pts[i][1] - pts[i - 1][1]);
  }
  const a = pts[0], b = pts[pts.length - 1];
  return a[2] >= 1 ? a[1] + ((1 - a[2]) * (b[1] - a[1])) / (b[2] - a[2]) : NaN;
}
test("two_handed_swings_cross_the_aimed_height", () => {
  const report = [];
  // (as the one-handed: the sword's and mace's slash, the sword's stab)
  for (const [id, variant, real] of [["broadsword", "slash", passHeight], ["mace", "slash", passHeight], ["broadsword", "stab", tipHeight]]) {
    const s = swingOf(id, "light", variant, 0, 2), row = ROWS[id];
    const lowP = Attack.aimPitch(s, row, -5, rig), highP = Attack.aimPitch(s, row, 5, rig);
    const low = real(id, s, lowP), high = real(id, s, highP);
    let worst = 0;
    for (const h of [0.3, 0.6, 0.9, 1.3, 1.7]) {
      const p = Attack.aimPitch(s, row, h, rig);
      if (h < low - 0.025) assert.equal(p, lowP, `${id} ${variant} ${h}: below its lowest ${low.toFixed(3)}, the limit's pitch`);
      else if (h > high + 0.025) assert.equal(p, highP, `${id} ${variant} ${h}: above its highest ${high.toFixed(3)}, the limit's pitch`);
      else {
        const got = real(id, s, p);
        assert.ok(Math.abs(got - h) <= 0.025, `${id} ${variant} aimed at ${h} m reaches ${got.toFixed(3)} m`);
        worst = Math.max(worst, Math.abs(got - h));
      }
    }
    report.push(`${id} ${variant} [${low.toFixed(2)}..${high.toFixed(2)}] worst ${(1000 * worst).toFixed(0)} mm`);
  }
  console.log(`# two-handed aimed heights: ${report.join("; ")}`);
});

test("a_grounded_heavy_is_a_cleave", () => {
  const moves = [
    { fwd: 0, side: 0, ground: true, boost: null }, { fwd: 1, side: 0, ground: true, boost: null },
    { fwd: -1, side: 0, ground: true, boost: null },
    // (strafing, a level cut from that side, as a light one)
    { fwd: 0, side: 1, ground: true, boost: null }, { fwd: 0, side: -1, ground: true, boost: null },
    { fwd: 1, side: 1, ground: true, boost: 400 },
  ];
  for (const m of moves) {
    assert.equal(Attack.variant(m, "blade2", "heavy"), m.side > 0 ? "sweep" : m.side < 0 ? "backhand" : "cleave", JSON.stringify(m));
    assert.equal(Attack.variant(m, "blade2", "light"), Attack.variant(m, "blade"), `light ${JSON.stringify(m)}`);
    assert.equal(Attack.variant(m, "blade2"), Attack.variant(m, "blade"), `no kind ${JSON.stringify(m)}`);
    assert.equal(Attack.variant(m, "blade", "heavy"), Attack.variant(m, "blade"), `one hand ${JSON.stringify(m)}`);
  }
  // a cleave swung is a keyed two-handed swing
  const s = swingOf("broadsword", "heavy", "cleave", 0, 2);
  assert.ok(Attack._internals.keysOf(s), "the cleave has keys");
});

test("the_lunge_and_the_air_chop_are_kept", () => {
  for (const kind of KINDS) {
    assert.equal(Attack.variant({ fwd: 1, side: 0, ground: true, boost: true }, "blade2", kind), "lunge", kind);
    assert.equal(Attack.variant({ fwd: 0, side: 0, ground: true, boost: 100 }, "blade2", kind), "lunge", kind);
    assert.equal(Attack.variant({ fwd: 0, side: 0, ground: false, boost: null }, "blade2", kind), "chop", kind);
    assert.equal(Attack.variant({ fwd: 0, side: 0, ground: false, boost: true }, "blade2", kind), "chop", kind);
  }
});

// A cut leads with its edge (TWO_LIMITS.edge*, judged with the sword:
// swing-metrics `edgeFigures`), standing, aimed level.
const STAGE_ENV = { rig, Rig, Attack, base, rows: ROWS, defs: DEFS };
test("two_handed_cuts_lead_with_the_edge", () => {
  const report = [];
  for (const kind of KINDS) for (const variant of [...PLAYED[kind], "cleave"]) {
    if (!TWO_CUTS.has(variant)) continue;
    const e = edgeFigures(variant, twoStage(STAGE_ENV, "broadsword", swingOf("broadsword", kind, variant, 0, 2), 40));
    report.push(`${kind} ${variant}: ${(100 * e.within).toFixed(0)}% within ${TWO_LIMITS.edge}°, worst ${e.worst.toFixed(0)}°`);
    assert.ok(e.within >= TWO_LIMITS.edgeShare, `${kind} ${variant}: the edge leads within ${TWO_LIMITS.edge}° in ${(100 * e.within).toFixed(0)}% of the stage`);
    assert.ok(e.worst <= TWO_LIMITS.edgeMost, `${kind} ${variant}: the edge ${e.worst.toFixed(0)}° off its travel`);
  }
  console.log(`# two-handed edges: ${report.join("; ")}`);
});

// The cleave and the chop come down the middle: where the blade is 1.3–1.7
// m up and 0.8–1.0 m ahead it passes within 0.10 m of the centre plane
// (swing-metrics `centreFigure`), every weapon, light and heavy, aimed
// level and at the chop's aim's limits.
test("the_cleave_and_the_chop_come_down_the_middle", () => {
  const report = [];
  for (const id of WEAPONS) for (const kind of KINDS) for (const variant of TWO_CENTRED) for (const pitch of [-0.35, 0, 0.35]) {
    const c = centreFigure(twoStage(STAGE_ENV, id, swingOf(id, kind, variant, pitch, 2), 60));
    if (pitch === 0) report.push(`${id} ${kind} ${variant}: ${c.toFixed(3)} m`);
    assert.ok(c <= TWO_LIMITS.centre, `${id} ${kind} ${variant} pitch ${pitch}: the blade passes ${c.toFixed(3)} m from the centre plane`);
  }
  console.log(`# down the middle: ${report.join("; ")}`);
});

test("the_cleave_comes_from_overhead", () => {
  const SIDE = Math.sin((15 * Math.PI) / 180);
  const ix = (id) => rig.parts.findIndex((p) => p.id === id);
  const SH = [ix("upper-left-arm"), ix("upper-right-arm")], HIP = Rig.matrices(rig, BODY, Rig.zero(rig))[16 * ix("left-leg") + 13];
  const report = [];
  for (const id of WEAPONS) for (const kind of KINDS) {
    const s = swingOf(id, kind, "cleave", 0, 2), row = ROWS[id];
    const at = (u) => {
      const t = s.t0 + s.windup + u * s.active, a = Attack.apply(rig, copy(base), s, t, row), m = Rig.matrices(rig, BODY, a);
      return { tip: Attack.blade(rig, m, row).tip, shoulders: (m[16 * SH[0] + 14] + m[16 * SH[1] + 14]) / 2 };
    };
    const first = at(0), last = at(1);
    assert.ok(first.tip[1] >= HEAD_TOP, `${id} ${kind}: the tip starts ${first.tip[1].toFixed(2)} m up, under the head's top`);
    assert.ok(first.tip[2] < first.shoulders, `${id} ${kind}: the tip starts ${first.tip[2].toFixed(2)} m ahead, not behind the shoulders (${first.shoulders.toFixed(2)})`);
    assert.ok(last.tip[1] < HIP, `${id} ${kind}: the tip ends ${last.tip[1].toFixed(2)} m up, above the hips (${HIP.toFixed(2)})`);
    assert.ok(last.tip[2] > last.shoulders, `${id} ${kind}: the tip ends ${last.tip[2].toFixed(2)} m ahead, not in front`);
    // every step of the tip within 15° of the body's forward-vertical plane
    const p = Attack.path(rig, BODY, base, row, s, 0, 41);
    let worst = 0;
    for (let i = 1; i < p.length; i++) { const d = sub(p[i].tip, p[i - 1].tip); worst = Math.max(worst, Math.abs(d[0]) / Math.hypot(...d)); }
    assert.ok(worst <= SIDE, `${id} ${kind}: a step of the tip ${(Math.asin(worst) * 180 / Math.PI).toFixed(1)}° off the forward-vertical plane`);
    report.push(`${id} ${kind}: ${first.tip[1].toFixed(2)}/${first.tip[2].toFixed(2)} → ${last.tip[1].toFixed(2)}/${last.tip[2].toFixed(2)} m (height/ahead), at most ${(Math.asin(worst) * 180 / Math.PI).toFixed(1)}° aside`);
  }
  console.log(`# cleaves: ${report.join("; ")}`);
});

test("one_handed_swings_are_untouched", () => {
  // recorded before the two-handed swings by tools/record-one-handed.mjs
  const recorded = JSON.parse(fs.readFileSync(new URL("./fixtures/one-handed-poses.json", import.meta.url), "utf8"));
  let worst = 0, count = 0;
  for (const key of Object.keys(recorded)) {
    const [id, kind, variant, pitch] = key.split("|"), row = ROWS[id];
    for (const opts of [undefined, { grip: 1 }]) {
      const s = Attack.wield(Attack.start(DEFS[`${id}/${kind}`], kind, variant, 1000, { pitch: Number(pitch) }), row, opts);
      assert.equal(s.style, "blade");
      const total = s.windup + s.active + s.recover;
      recorded[key].forEach((want, i) => {
        // (the joints of the standing pose alone, as recorded)
        const a = {};
        for (const j in rig.joints) a[j] = Float64Array.from(base[j]);
        Attack.apply(rig, a, s, 1000 + (total * (i + 0.5)) / 12, row);
        for (const j in rig.joints) for (let d = 0; d < a[j].length; d++) { worst = Math.max(worst, Math.abs(a[j][d] - want[j][d])); count++; }
        assert.equal(Number.isFinite(a.lift), want.lift !== null, `${key} lift`);
        if (want.lift !== null) worst = Math.max(worst, Math.abs(a.lift - want.lift));
      });
    }
  }
  assert.ok(count > 0);
  assert.ok(worst < 1e-9, `a one-handed pose moved by ${worst}°`);
  // the carried pose: grip 1 or none is the one-handed guard
  for (const id of WEAPONS) assert.deepEqual(Attack.apply(rig, copy(base), null, 0, ROWS[id], "right", 1), Attack.apply(rig, copy(base), null, 0, ROWS[id]), id);
});

test("aim_tables_are_kept_apart", () => {
  const I = Attack._internals, fresh = Rig.build(fixture.anatomy, fixture.voxel_mm), row = ROWS.broadsword;
  const one = swingOf("broadsword", "light", "slash"), two = swingOf("broadsword", "light", "slash", 0, 2);
  const t2 = I.measuredTable(fresh, row, two), t1 = I.measuredTable(fresh, row, one);
  assert.notEqual(t1, t2, "separate tables");
  assert.deepEqual(Array.from(t1), Array.from(I.measuredTable(Rig.build(fixture.anatomy, fixture.voxel_mm), row, one)), "the one-handed table is its own");
  assert.notDeepEqual(Array.from(t1), Array.from(t2), "each measured from its own swing");
  const s1 = swingOf("broadsword", "light", "stab"), s2 = swingOf("broadsword", "light", "stab", 0, 2);
  const p2 = I.stabPitches(fresh, s2), p1 = I.stabPitches(fresh, s1);
  assert.notEqual(p1, p2, "separate stab limits");
  assert.deepEqual(p1, I.stabPitches(Rig.build(fixture.anatomy, fixture.voxel_mm), s1), "the one-handed stab's limits are its own");
});

test("the_left_hand_eases_onto_the_grip_and_off_it", () => {
  // the two-handed guard, from the standing pose's left arm: a fresh state
  // eases onto the grip over some frames (EASE_RATE), then holds it
  const row = ROWS.broadsword, state = {}, gapAt = (a) => Attack.offHandGap(rig, Rig.matrices(rig, BODY, a), row);
  let first = null, held = null;
  for (let t = 0; t <= 1000; t += 16) {
    const a = Attack.apply(rig, copy(base), null, t, row, "right", 2), h = Attack.offHand(rig, a, row, state, t);
    if (first === null) first = { on: h.on, gap: gapAt(a) };
    if (h.on && held === null) held = t;
  }
  assert.equal(first.on, false, "not on the grip at once");
  assert.ok(first.gap > OFF_HAND_HOLDS, `the first frame's palm ${first.gap.toFixed(3)} m off`);
  assert.ok(held !== null && held > 0 && held < 600, `on the grip after ${held} ms`);
  // the one-handed guard (out of the left arm's reach): it lets go, easing
  // toward the relaxed arm
  const a = Attack.apply(rig, copy(base), null, 1016, row), h = Attack.offHand(rig, a, row, state, 1016);
  assert.equal(h.reach, false);
  assert.equal(h.on, false);
  // without a state: holds where it reaches, at once
  const b = Attack.apply(rig, copy(base), null, 0, row, "right", 2), g = Attack.offHand(rig, b, row);
  assert.equal(g.on, true);
  assert.ok(gapAt(b) <= OFF_HAND_HOLDS);
});

test("the_two_handed_guard_keeps_the_blade_out_of_the_eye_line", () => {
  // the camera at the head bone (EYE_ABOVE_HEAD 0.08 m above it, as main.js
  // puts the first-person eye), looking ahead level: no point of the
  // carried blade within 12° of the view's centre, every weapon, standing
  const HEAD = rig.parts.findIndex((p) => p.id === "head"), DEG_ = 180 / Math.PI, report = [];
  for (const id of WEAPONS) {
    const a = Attack.apply(rig, copy(base), null, 0, ROWS[id], "right", 2);
    Attack.offHand(rig, a, ROWS[id]);
    const m = Rig.matrices(rig, BODY, a), b = Attack.blade(rig, m, ROWS[id]), eye = [m[16 * HEAD + 12], m[16 * HEAD + 13] + 0.08, m[16 * HEAD + 14]];
    let least = 180;
    for (let i = 0; i <= 60; i++) {
      const d = b.base.map((x, k) => x + ((b.tip[k] - x) * i) / 60 - eye[k]);
      least = Math.min(least, Math.atan2(Math.hypot(d[0], d[1]), d[2]) * DEG_);
    }
    report.push(`${id} ${least.toFixed(1)}°`);
    assert.ok(least >= 12, `${id}: the carried blade ${least.toFixed(1)}° from the view's centre`);
  }
  console.log(`# the two-handed guard's blade from the view's centre: ${report.join(", ")}`);
});
