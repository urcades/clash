// Searches the keyed swings' arm keys (attack.js ARM_KEYS, WAIST_KEYS)
// against the acceptance figures in tools/swing-metrics.mjs (the ones the
// client tests check), plus a few preferences the figures do not state.
//
//   node game/client/tools/swing-keys.mjs check
//     Each keyed swing (the sword's slash, sweep, backhand, stab, lunge),
//     light and heavy, measured from the committed keys, the fists' punches
//     and the spear's thrusts (below): their figures, and whether they
//     pass. Exits 1 if any does not.
//   node game/client/tools/swing-keys.mjs search <variant> [iterations] [seed.json]
//     A (1+1) evolution strategy from the committed keys (or from seed.json,
//     a flat array as it writes), default 40000 iterations: prints the
//     score before and after, the figures, and new rows for ARM_KEYS and
//     WAIST_KEYS to paste into attack.js by hand; writes the flat result to
//     <variant>-keys.json in the working directory. It is random: run it a
//     few times (feeding a result back as the seed) and keep the best.
//     Then run `node --test game/client/test/` (the tests measure through
//     Attack.apply, this tool through the same forward kinematics, standing
//     and aimed level).
//
// What is searched: per swing, the arm's six keys (shoulder flex, abd,
// twist; elbow; wrist flex, dev, degrees, at σ -1.4 .. 1.4) and the waist's
// three twist keys (σ -1, 0, 1); the waist's lean keys stay as committed
// (a stab 0°, a lunge 15° more). The score: each figure's miss of its limit
// with a margin (light's stage σ -1..1 and heavy's -1.1..1.1), every joint
// 3° inside its limits, the waist's twist within 32°, the keys smooth, the
// hand and blade out of the torso and head; slashes also draw back
// further to σ -1.4 and follow through to 1.4 (heavy), the hand reaching the
// centre line, the sweeps level; a stab's grip starts by the hip and the
// point runs at least 0.62 m. SWING_SIGMA (environment) sets the search's
// first step size (default 2): larger explores further from the seed.
//
// The spear (style "spear": attack.js SPEAR_PATHS): its thrusts are not
// keyed but solved along straight paths of the rear palm (Attack's
// strokeArm, from the reference arm SPEAR_REF). `check` measures every
// variant, light and heavy, aimed at -0.4, 0 and 0.4, uncharged, half and
// fully charged, through Attack.path (swing-metrics strokeRun /
// thrustFigures, the server's cosine serverCos), and the lead hand on the
// shaft in the guard, windup and hold (Attack.twoHands).
// The dagger (style "dagger": attack.js DAGGER_PATHS) stabs the same way;
// `check` measures every variant, light and heavy, aimed at -0.6, 0 and
// 0.35 (the knee, the chest, the face 0.65 m ahead), uncharged and fully
// charged (swing-metrics daggerRun / stabFiguresOf).
//   node game/client/tools/swing-keys.mjs dagger-refs
//     prints DAGGER_REF for the committed DAGGER_PATHS, as spear-refs does.
//   node game/client/tools/swing-keys.mjs spear-refs
//     prints SPEAR_REF for the committed SPEAR_PATHS: the arm solved
//     along each path from s = 0.5 both ways (the start the best of random
//     ones), at 11 evenly spaced s, to paste into attack.js.
//   node game/client/tools/swing-keys.mjs spear-path <low|level|high> [iterations]
//     a local random search from the committed path: the rear palm's ends,
//     the shaft's pitch and yaw and the waist's lean (the twist runs from
//     -35°), scored by the arm's miss along it, the lead hand's reach
//     through the draw (to s 0.75), the point's travel (at least 0.86 m)
//     and its line along the shaft (cos 0.93), and the spot's height (low
//     0.98 m, level 1.3 m, high 1.75 m, standing; aimed low the body also
//     crouches) and its place on the centre line; prints each better path
//     to paste into SPEAR_PATHS (then run spear-refs).
//
// The fists (style "fists": the gloves): `check` also measures every fist
// variant, light (the left fist) and heavy (the right), aimed at pitch
// -0.4, 0 and 0.4, uncharged and fully charged, through Attack.apply
// (swing-metrics fistRun / fistFigures), and the guarding fist in the
// body's frame. Their keys (attack.js FIST_KEYS, the right arm's; the left
// arm throws them mirrored) were found by an IK design along each path and
// refined against the same figures by
//   node game/client/tools/swing-keys.mjs search fists:<straight|hook|hammer> [iterations]
// a (1+1)-ES over that path's 36 arm keys (the waist keys stay as
// committed), scoring the variants that use the path, light and heavy, at
// pitch -0.4, 0 and 0.4; it prints the rows to paste into FIST_KEYS.
import fs from "node:fs";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import path from "node:path";
import {
  LIMITS, TARGET, segmentGap, slashFigures, slashMisses, slashText, stabFigures, stabMisses, stabText,
  SPEAR_VARIANTS, strokeRun, thrustFigures, thrustMisses, thrustText, serverCos,
  DAGGER_VARIANTS, daggerRun, stabFiguresOf, stabMissesOf, stabTextOf,
  fistRun, fistFigures, fistMisses, fistText,
} from "./swing-metrics.mjs";

const client = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
globalThis.window = globalThis;
for (const f of ["mat.js", "rig.js", "ik.js", "motion.js", "attack.js"]) vm.runInThisContext(fs.readFileSync(path.join(client, f), "utf8"), { filename: f });
const { Rig, Ik, Attack } = globalThis;
const fixture = JSON.parse(fs.readFileSync(path.join(client, "../tests/fixtures/poses.json"), "utf8"));
const rig = Rig.build(fixture.anatomy, fixture.voxel_mm);
const I = Attack._internals, c = I.cache(rig), J = c.joint;
const DEG = Math.PI / 180, NK = 6;
// the broadsword's weapon (grip 120 mm, blade 900 mm); the spear's row as
// game/src/arms.rs seeds it (the one copy here: the rear hand a third of
// the way up, 800 mm of butt behind it, 1600 mm ahead)
const SPEAR_ROW = {
  grip_mm: 800, length_mm: 1600, blade_mm: 1600, hands: 2,
  zones: [{ from_mm: 0, to_mm: 1300, contact: "blunt", half_thickness_mm: 15 }, { from_mm: 1300, to_mm: 1600, contact: "piercing", half_thickness_mm: 6, pointed: true }],
};
const WEAPON = { blade: { grip: 0.12, tip: 1.02 } };
const DOFS = [...J.shoulder.dofs, ...J.elbow.dofs, ...J.wrist.dofs];
const VARIANTS = ["slash", "sweep", "backhand", "stab", "lunge"];
const styleOf = () => "blade";
const nameOf = (v) => v;
const keysOf = (v) => I.ARM_KEYS[v];
const waistOf = (v) => I.WAIST_KEYS[v];

const sub = (a, b) => a.map((v, i) => v - b[i]), dist = (a, b) => Math.hypot(...sub(a, b));
const hinge = (x) => (x > 0 ? x : 0);

// A swing's parameters, flat: 36 arm angles, then the 3 waist twists.
const flatOf = (v) => [...keysOf(v).flat(), ...waistOf(v).map((k) => k[0])];
function decode(v, x) {
  const keys = [], lean = waistOf(v).map((k) => k[1]);
  for (let i = 0; i < NK; i++) keys.push(x.slice(6 * i, 6 * i + 6));
  return { keys, waist: [0, 1, 2].map((k) => [x[6 * NK + k], lean[k]]), weapon: WEAPON[styleOf(v)] };
}
// The sword at σ, body frame, standing and aimed level (as Attack poses a
// keyed swing there).
const Q = new Array(6), W = [0, 0];
function poseAt(d, sig) {
  I.along(d.keys, (sig + I.ARM_SPAN) / (2 * I.ARM_SPAN), Q);
  I.keysAt({ a: [-1, 1], w: [-1, 1], waist: d.waist }, sig, W);
  const sh = I.shoulderOf(c, { torso: [W[0], W[1], 0], lift: 0 }), o = I.armSword(c, Q, {});
  const B = (v) => Ik.apply(sh.Rw, v), grip = B(o.p).map((v, k) => v + sh.at[k]), y = B(o.y);
  return {
    q: Q.slice(), twist: W[0], grip, y, edge: B(o.z), shoulder: sh.at,
    base: grip.map((v, k) => v + y[k] * d.weapon.grip), tip: grip.map((v, k) => v + y[k] * d.weapon.tip),
    elbow: B(Ik.apply(Ik.rotation(J.shoulder, Q.slice(0, 3)), c.upper)).map((v, k) => v + sh.at[k]),
  };
}
const STANDING = Rig.zero(rig);
// The active stage σ lo..hi at n + 1 samples, each with the tip's velocity.
function stage(d, lo, hi, n) {
  const out = [], h = (hi - lo) / n / 4;
  for (let i = 0; i <= n; i++) {
    const sig = lo + ((hi - lo) * i) / n, o = poseAt(d, sig);
    o.v = sub(poseAt(d, Math.min(hi, sig + h)).tip, poseAt(d, Math.max(lo, sig - h)).tip);
    out.push(o);
  }
  return out;
}
const STAGES = [["light", -1, 1], ["heavy", -1.1, 1.1]];

// The score (0 is as good as it gets) and, with `report`, the figures.
function score(v, x, report) {
  const d = decode(v, x), stab = v === "stab" || v === "lunge", figures = {};
  let cost = 0;
  const parts = {}, mark = (name) => { parts[name] = cost - Object.values(parts).reduce((a, b) => a + b, 0); };
  for (const [kind, lo, hi] of STAGES) {
    const st = stage(d, lo, hi, stab ? 80 : 120);
    if (stab) {
      const f = (figures[kind] = stabFigures(st));
      cost += 60 * hinge(f.off - (LIMITS.off - 0.015)) + 80 * hinge(LIMITS.share + 0.02 - f.share) + 10 * hinge(f.side - (LIMITS.side - 0.05));
      if (kind === "light") {
        cost += 10 * hinge(0.62 - (f.to - f.from));
        const g = st[0].grip;
        cost += 10 * hinge(g[1] - 1.2) + 10 * hinge(0.95 - g[1]) + 10 * hinge(g[2] - 0.05);
      }
    } else {
      const f = (figures[kind] = slashFigures(v, st)), way = v === "backhand" ? -1 : 1;
      cost += 20 * hinge(LIMITS.travel + 0.07 - f.travel * way) + 100 * hinge(LIMITS.centre + 0.03 - f.centre) + 0.2 * hinge(LIMITS.turn + 12 - f.turn);
      cost += 30 * hinge(f.along - (LIMITS.along - 0.07)) + 30 * hinge(LIMITS.edge + 0.06 - f.edge);
      cost += 40 * hinge(f.near - 0.02) + 20 * hinge(Math.abs(f.nearAt - 0.5) - (LIMITS.mid - 0.05));
      if (v === "slash") {
        cost += 10 * hinge(TARGET[1] + LIMITS.above + 0.07 - f.start[1]) + 10 * hinge(f.start[0] + 0.06);
        cost += 10 * hinge(f.end[1] - (TARGET[1] - LIMITS.below - 0.08)) + 10 * hinge(0.06 - f.end[0]);
      } else {
        let level = 0;
        for (const o of st) level = Math.max(level, Math.abs(o.tip[1] - TARGET[1]));
        cost += 20 * hinge(level - 0.15);
      }
    }
  }
  mark("figures");
  // heavy: drawn back further along the path (and slashes follow through)
  const tip = (sig) => poseAt(d, sig).tip, mid = tip(0);
  const draw = dist(tip(-1.4), mid) - dist(tip(-1), mid);
  cost += 10 * hinge((stab ? 0.22 : 0.32) - draw);
  if (!stab) {
    const e1 = tip(1.1), way = sub(e1, tip(1.05)), wl = Math.hypot(...way);
    cost += 10 * hinge(0.2 - Ik.dot(sub(tip(1.4), e1), way) / wl);
  }
  mark("draw");
  // the hand, elbow and blade out of the torso (a box in the twisted
  // chest's frame) and the head (a ball)
  let inside = 0;
  for (let i = 0; i <= 28; i++) {
    const o = poseAt(d, -1.4 + i * 0.1), Rt = Ik.axisTurn(1, -o.twist * DEG);
    for (const P of [o.grip, o.elbow, ...[0.15, 0.4, 0.7, 1.0].map((t) => o.grip.map((v, k) => v + o.y[k] * t))]) {
      const L = Ik.apply(Rt, [P[0], P[1] - 1.07, P[2]]);
      if (L[1] > -0.2 && L[1] < 0.45) inside += 40 * hinge(0.17 - Math.abs(L[0])) * hinge(0.15 - Math.abs(L[2] - 0.01));
      inside += 5 * hinge(0.16 - Math.hypot(P[0], P[1] - 1.66, P[2] + 0.01));
    }
  }
  cost += 30 * inside;
  mark("inside");
  // limits, smoothness
  let lim = 0, smooth = 0;
  for (let i = 0; i < NK; i++) for (let k = 0; k < 6; k++) {
    const val = x[6 * i + k], dof = DOFS[k];
    lim += hinge(dof.lo + 3 - val) + hinge(val - dof.hi + 3);
    if (i > 0 && i < NK - 1) smooth += (x[6 * (i + 1) + k] - 2 * val + x[6 * (i - 1) + k]) ** 2;
  }
  for (let k = 0; k < 3; k++) lim += hinge(Math.abs(x[6 * NK + k]) - 32);
  cost += lim;
  mark("limits");
  cost += 0.001 * smooth;
  mark("smooth");
  return report ? { cost, figures, parts } : cost;
}

function gauss() { let u = 0; while (!u) u = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * Math.random()); }
// (1+1)-ES: each step moves about a third of the parameters.
function search(v, x0, iters) {
  let x = x0.slice(), fx = score(v, x), sigma = Number(process.env.SWING_SIGMA) || 2; // a larger SWING_SIGMA explores further
  for (let it = 0; it < iters; it++) {
    // (each candidate on the 0.1° grid the keys are written on, so the
    // result is scored as it will be pasted)
    const y = x.map((val) => (Math.random() < 0.3 ? Math.round((val + sigma * gauss()) * 10) / 10 : val));
    const fy = score(v, y);
    if (fy <= fx) { x = y; fx = fy; sigma = Math.min(20, sigma * 1.1); } else sigma = Math.max(0.05, sigma * 0.985);
  }
  return x.map((val) => Math.round(val * 10) / 10);
}

const missesOf = (v, f) => (v === "stab" || v === "lunge" ? stabMisses(f) : slashMisses(v, f));
const textOf = (v, f) => (v === "stab" || v === "lunge" ? stabText(f) : slashText(v, f));
const show = (v, figures) => {
  for (const kind in figures) {
    const f = figures[kind], misses = missesOf(v, f);
    console.log(`  ${kind} ${v}: ${textOf(v, f)}${misses.length ? `  MISSES: ${misses.join("; ")}` : ""}`);
  }
  return Object.values(figures).every((f) => missesOf(v, f).length === 0);
};

const [cmd, variant, itersArg, seedFile] = process.argv.slice(2);
// The fists' check (see the header).
const GLOVES_ROW = { contact: "blunt", grip_mm: 0, length_mm: 110, blade_mm: 110, hands: 2, half_thickness_mm: 42, contact_area: 300, zones: [{ from_mm: 0, to_mm: 110, contact: "blunt", half_thickness_mm: 42, contact_area: 300, soft: true }] };
const FIST_DEFS = { light: { windup_ms: 100, active_ms: 120, recover_ms: 160 }, heavy: { windup_ms: 220, active_ms: 140, recover_ms: 260 } };
function checkFists() {
  const env = { rig, Rig, Attack, gloves: GLOVES_ROW, defs: FIST_DEFS };
  const limits = ["torso", "upper-left-arm", "lower-left-arm", "left-hand", "upper-right-arm", "lower-right-arm", "right-hand"].flatMap((k) => rig.joints[k].dofs);
  const guardOf = (kind) => fistRun(env, kind === "light" ? "light" : "heavy", kind === "light" ? "jab" : "cross").samples[0].guard;
  let ok = true;
  for (const v of I.FIST_VARIANTS) {
    if (v === "cross") continue; // (the heavy jab)
    for (const kind of ["light", "heavy"]) {
      let worst = null, misses = [];
      for (const pitch of [-0.4, 0, 0.4]) for (const charge of [0, 1]) {
        const run = fistRun(env, kind, v, { pitch, charge }), f = fistFigures(run.swing.variant, run, Attack.fistSpot(rig, run.swing), limits, guardOf(kind));
        const m = fistMisses(f);
        if (m.length) misses.push(`pitch ${pitch} charge ${charge}: ${m.join("; ")}`);
        if (pitch === 0 && charge === 0) worst = f;
      }
      console.log(`  fists:${kind === "light" ? "left" : "right"} ${kind} ${worst.variant}: ${fistText(worst)}${misses.length ? `  MISSES: ${misses.join(" | ")}` : ""}`);
      ok = ok && !misses.length;
    }
  }
  return ok;
}

// The fists' search (see the header).
const FIST_PATH_VARIANTS = { straight: ["jab", "lunging-straight"], hook: ["hook-left"], hammer: ["hammer"] };
function searchFists(name, iters) {
  const env = { rig, Rig, Attack, gloves: GLOVES_ROW, defs: FIST_DEFS };
  const limits = ["torso", "upper-left-arm", "lower-left-arm", "left-hand", "upper-right-arm", "lower-right-arm", "right-hand"].flatMap((k) => rig.joints[k].dofs);
  const guard = { light: fistRun(env, "light", "jab").samples[0].guard, heavy: fistRun(env, "heavy", "cross").samples[0].guard };
  const K = I.FIST_KEYS[name], variants = FIST_PATH_VARIANTS[name];
  const put = (x) => { for (let i = 0; i < NK; i++) for (let k = 0; k < 6; k++) K[i][k] = x[6 * i + k]; };
  const score = (x) => {
    put(x);
    let c = 0;
    for (let i = 0; i < NK; i++) for (let k = 0; k < 6; k++) c += 2 * (hinge(DOFS[k].lo + 3 - x[6 * i + k]) + hinge(x[6 * i + k] - DOFS[k].hi + 3));
    for (const pitch of [-0.4, 0, 0.4]) for (const kind of ["light", "heavy"]) for (const v of variants) {
      const run = fistRun(env, kind, v, { pitch }), f = fistFigures(run.swing.variant, run, Attack.fistSpot(rig, run.swing), limits, guard[kind]);
      const w = pitch === 0 ? 3 : 1;
      c += w * (200 * hinge(f.near - 0.035) + 5 * f.atLimit + 2 * hinge(f.jump - 9) + 100 * hinge(f.guard - 0.1));
      if (name === "hammer") c += w * 50 * hinge(0.7 - f.down);
      else if (name === "hook") c += w * (50 * hinge(0.7 - f.lateral) + 0.5 * hinge(80 - f.turn) + (f.inward ? 0 : 20));
      else c += w * (200 * hinge(0.915 - f.along) + 100 * hinge(0.38 - f.travel));
    }
    return c;
  };
  let x = K.flat(), fx = score(x), sigma = Number(process.env.SWING_SIGMA) || 2;
  console.log(`fists:${name}: score ${fx.toFixed(3)} before`);
  for (let it = 0; it < iters; it++) {
    const y = x.map((val) => (Math.random() < 0.3 ? Math.round((val + sigma * gauss()) * 10) / 10 : val));
    const fy = score(y);
    // (a candidate no better is not taken once every figure is met: the
    // keys do not wander)
    if (fy < fx || (fy === fx && fx > 0)) { x = y; fx = fy; sigma = Math.min(10, sigma * 1.1); } else sigma = Math.max(0.1, sigma * 0.985);
  }
  put(x);
  console.log(`fists:${name}: score ${fx.toFixed(3)} after`);
  console.log(`\n    ${JSON.stringify(name)}: [\n${K.map((k) => `      [${k.join(", ")}],`).join("\n")}\n    ],`);
}

// The spear's check (see the header).
const SPEAR_DEFS = { light: { windup_ms: 220, active_ms: 180, recover_ms: 300 }, heavy: { windup_ms: 460, active_ms: 220, recover_ms: 520 } };
const SPEAR_TS = [1300 / 1600, 0.9, 0.95, 1.0]; // (the head, as fractions of base → tip, where the server judges the point)
const STAND = globalThis.Motion.angles(rig, { speed: 0, stride: 0, air: 0, boost: 0, t: 3 });
const copyAngles = (a) => { const o = {}; for (const k in a) o[k] = a[k] instanceof Float64Array ? Float64Array.from(a[k]) : a[k]; return o; };
function spearFigures(kind, variant, pitch, charge) {
  const env = { rig, Attack, row: SPEAR_ROW, defs: SPEAR_DEFS, base: STAND };
  const run = strokeRun(env, kind, variant, { pitch, charge }), f = thrustFigures(run.st, run.spot);
  f.server = 1;
  for (const u of [0, 0.25, 0.5, 0.75, 0.9]) f.server = Math.min(f.server, serverCos(Attack.path(rig, { pos: [0, 0, 0], yaw: Math.PI }, STAND, SPEAR_ROW, run.swing, u, 12), SPEAR_TS));
  return f;
}
// whether the lead hand holds the shaft (Attack.twoHands, no easing) for
// the pose of `swing` at `t` (null: the guard)
function leadHolds(swing, t) {
  const a = Rig.clamp(rig, Attack.apply(rig, copyAngles(STAND), swing, t, SPEAR_ROW)), h = Attack.twoHands(rig, a, SPEAR_ROW);
  return h.reach ? h : null;
}
function checkSpear() {
  let ok = true;
  const guard = leadHolds(null, 0);
  if (!guard) ok = false;
  console.log(`  spear guard: the lead hand ${guard ? `holds ${guard.place.toFixed(2)} m up the shaft` : "MISSES the shaft"}`);
  for (const v of SPEAR_VARIANTS) for (const kind of ["light", "heavy"]) {
    const misses = [], lines = [];
    for (const pitch of [-0.4, 0, 0.4]) for (const charge of [0, 0.5, 1]) {
      const f = spearFigures(kind, v, pitch, charge);
      // (aimed high the spot is past the spear's reach: judged level and low)
      const m = thrustMisses(v, f, { charge: pitch === 0 ? charge : null, aimed: pitch <= 0 });
      if (m.length) misses.push(`pitch ${pitch} charge ${charge}: ${m.join("; ")}`);
      if (pitch === 0 && charge !== 0.5) lines.push(`charge ${charge}: ${thrustText(f)}`);
    }
    // the lead hand through the windup and the hold (every 10% of the charge)
    const s = Attack.wield(Attack.start(SPEAR_DEFS[kind], kind, v, 0, { pitch: 0 }, { chargeMs: 1000, quicken: 0.25 }), SPEAR_ROW);
    const lost = [];
    for (let i = 0; i <= 20; i++) { const t = (i / 20) * s.windup; if (!leadHolds(s, t)) lost.push(`windup ${(i / 20).toFixed(2)}`); }
    for (let i = 0; i <= 10; i++) { const t = s.windup + i * 100; if (!leadHolds(s, t)) lost.push(`hold ${(i / 10).toFixed(1)}`); }
    if (lost.length) misses.push(`the lead hand lets go at ${lost.join(", ")}`);
    console.log(`  spear:${v} ${kind}: ${lines.join(" | ")}${misses.length ? `  MISSES: ${misses.join(" | ")}` : ""}`);
    ok = ok && !misses.length;
  }
  return ok;
}

// A stroke style's reference arm along each of its paths (see the
// header): the spear's (SPEAR_REF) or the dagger's (DAGGER_REF).
const DAGGER_ROW = { grip_mm: 100, length_mm: 280, blade_mm: 280, hands: 1, zones: [{ from_mm: 0, to_mm: 280, contact: "edged", half_thickness_mm: 2, pointed: true }] };
function strokeRefs(style) {
  const lerp = (a, b, t) => a + (b - a) * t, stroke = I.STROKES[style], L = stroke.lever(style === "spear" ? SPEAR_ROW : DAGGER_ROW);
  const out = [];
  for (const [fam, paths] of Object.entries(stroke.families)) {
    const rows = {};
    for (const name of Object.keys(paths)) {
      const P = paths[name], W = (s) => [lerp(P.waist[0][0], P.waist[1][0], s), lerp(P.waist[0][1], P.waist[1][1], s), 0];
      const missAt = (q, s) => {
        const D = I.pathDir(P, s), sh = I.shoulderOf(c, { torso: W(s), lift: 0 }), o = I.armSword(c, q, {}), p = Ik.apply(sh.Rw, o.p).map((v, k) => v + sh.at[k]), y = Ik.apply(sh.Rw, o.y), at = I.pathPalm(P, s);
        return Math.hypot(...p.map((v, k) => v + L * y[k] - at[k] - L * D[k])) + Math.hypot(...p.map((v, k) => v - at[k]));
      };
      let best = null;
      for (let k = 0; k < 80; k++) {
        const q = I.strokeArm(c, W(0.5), I.pathPalm(P, 0.5), I.pathDir(P, 0.5), L, DOFS.map((d) => d.lo + Math.random() * (d.hi - d.lo)), new Array(6), 60);
        if (!best || missAt(q, 0.5) < missAt(best, 0.5)) best = q;
      }
      const r = new Array(11);
      let worst = 0;
      for (const dir of [1, -1]) {
        let q = best.slice();
        for (let i = 0; i <= 50; i++) {
          const s = 0.5 + (dir * i) / 100;
          q = I.strokeArm(c, W(s), I.pathPalm(P, s), I.pathDir(P, s), L, q, new Array(6), 30);
          worst = Math.max(worst, missAt(q, s));
          if (i % 10 === 0) r[Math.round(s * 10)] = q.map((v) => Math.round(v * 10) / 10);
        }
      }
      rows[name] = { r, worst };
    }
    out.push({ fam, rows });
  }
  const body = (rows, pad) => Object.entries(rows).map(([name, { r, worst }]) => `${pad}${JSON.stringify(name)}: [ // the palm and point miss at most ${(1000 * worst).toFixed(0)} mm\n${r.map((x) => `${pad}  [${x.join(", ")}],`).join("\n")}\n${pad}],`).join("\n");
  if (style === "spear") console.log(body(out[0].rows, "    "));
  else console.log(out.map(({ fam, rows }) => `    ${JSON.stringify(fam)}: {\n${body(rows, "      ")}\n    },`).join("\n"));
}

// The dagger's check (see the header).
const DAGGER_DEFS = { light: { windup_ms: 120, active_ms: 110, recover_ms: 180 }, heavy: { windup_ms: 280, active_ms: 140, recover_ms: 320 } };
function checkDagger() {
  const env = { rig, Attack, row: DAGGER_ROW, defs: DAGGER_DEFS, base: STAND };
  let ok = true;
  for (const v of DAGGER_VARIANTS) for (const kind of ["light", "heavy"]) {
    const misses = [], lines = [];
    for (const pitch of [-0.6, 0, 0.35]) for (const charge of [0, 1]) {
      const f = stabFiguresOf(v, daggerRun(env, kind, v, { pitch, charge })), m = stabMissesOf(f);
      if (m.length) misses.push(`pitch ${pitch} charge ${charge}: ${m.join("; ")}`);
      if (pitch === 0) lines.push(`charge ${charge}: ${stabTextOf(f)}`);
    }
    console.log(`  dagger:${v} ${kind}: ${lines.join(" | ")}${misses.length ? `  MISSES: ${misses.join(" | ")}` : ""}`);
    ok = ok && !misses.length;
  }
  return ok;
}

// A search for one of the spear's paths (see the header).
function spearPathSearch(name, iters) {
  const lerp = (a, b, t) => a + (b - a) * t, L = SPEAR_ROW.length_mm / 1000, target = { low: 0.98, level: 1.3, high: 1.75 }[name];
  const rnd = (a, b) => a + Math.random() * (b - a);
  function judge(P) {
    const D = I.pathDir(P), W = (s) => [lerp(P.waist[0][0], P.waist[1][0], s), lerp(P.waist[0][1], P.waist[1][1], s), 0];
    const missAt = (q, s) => {
      const sh = I.shoulderOf(c, { torso: W(s), lift: 0 }), o = I.armSword(c, q, {}), p = Ik.apply(sh.Rw, o.p).map((v, k) => v + sh.at[k]), y = Ik.apply(sh.Rw, o.y), at = I.pathPalm(P, s);
      return Math.max(Math.hypot(...p.map((v, k) => v + L * y[k] - at[k] - L * D[k])), Math.hypot(...p.map((v, k) => v - at[k])));
    };
    let best = null;
    for (let k = 0; k < 20; k++) {
      const q = I.strokeArm(c, W(0.5), I.pathPalm(P, 0.5), D, L, DOFS.map((d) => d.lo + Math.random() * (d.hi - d.lo)), new Array(6), 40);
      if (!best || missAt(q, 0.5) < missAt(best, 0.5)) best = q;
    }
    let err = 0, lead = 0;
    for (const dir of [1, -1]) {
      let q = best.slice();
      for (let i = 0; i <= 5; i++) {
        const s = 0.5 + (dir * i) / 10;
        q = I.strokeArm(c, W(s), I.pathPalm(P, s), D, L, q, new Array(6), 25);
        err = Math.max(err, missAt(q, s));
        if (s <= 0.75) {
          const a = copyAngles(STAND);
          a.torso[0] = W(s)[0]; a.torso[1] = W(s)[1];
          a["upper-right-arm"].set(q.slice(0, 3)); a["lower-right-arm"][0] = q[3]; a["right-hand"][0] = q[4]; a["right-hand"][1] = q[5];
          lead = Math.max(lead, Attack.twoHands(rig, a, SPEAR_ROW).miss);
        }
      }
    }
    const T = P.to.map((v, k) => v - P.from[k]), travel = Math.hypot(...T), cos = T.reduce((x, v, k) => x + v * D[k], 0) / travel, spot = I.pathPoint(P, 0.745, L);
    const score = 1000 * err + 300 * hinge(lead - 0.02) + 300 * hinge(0.86 - travel) + 1000 * hinge(0.93 - cos) + 200 * Math.abs(spot[1] - target) + 300 * hinge(Math.abs(spot[0] + 0.01) - 0.02);
    return { score, err, lead, travel, cos, spot };
  }
  let best = { P: I.SPEAR_PATHS[name] };
  best.r = judge(best.P);
  console.log(`spear-path ${name}: score ${best.r.score.toFixed(1)} committed`);
  for (let i = 0; i < iters; i++) {
    const b = best.P, g = (x, sd) => x + sd * (Math.random() * 2 - 1);
    const P = { from: b.from.map((v) => g(v, 0.03)), to: b.to.map((v) => g(v, 0.03)), pitch: g(b.pitch, 2), yaw: Math.max(0, g(b.yaw, 2)), waist: [[-35, Math.min(-1, g(b.waist[0][1], 2))], [Math.max(-34, Math.min(34, g(b.waist[1][0], 4))), Math.min(29, g(b.waist[1][1], 2))]] };
    const r = judge(P);
    if (r.score < best.r.score) {
      best = { P, r };
      const n = (v) => Math.round(v * 1000) / 1000;
      console.log(`  ${r.score.toFixed(1)}: { from: [${P.from.map(n)}], to: [${P.to.map(n)}], pitch: ${n(P.pitch)}, yaw: ${n(P.yaw)}, waist: [[${P.waist[0].map(n)}], [${P.waist[1].map(n)}]] } (arm misses ${(1000 * r.err).toFixed(0)} mm, lead hand ${(1000 * r.lead).toFixed(0)} mm, travel ${r.travel.toFixed(2)} m, cos ${r.cos.toFixed(3)}, spot ${r.spot.map((v) => v.toFixed(2))})`);
    }
  }
}

if (cmd === "spear-refs" || cmd === "dagger-refs") {
  strokeRefs(cmd === "spear-refs" ? "spear" : "dagger");
} else if (cmd === "spear-path" && I.SPEAR_PATHS[variant]) {
  spearPathSearch(variant, Number(itersArg || 100));
} else if (cmd === "search" && /^fists:/.test(variant || "")) {
  const name = variant.slice(6);
  if (!FIST_PATH_VARIANTS[name]) { console.log(`fists paths: ${Object.keys(FIST_PATH_VARIANTS).join(", ")}`); process.exit(2); }
  searchFists(name, Number(itersArg || 2000));
} else if (cmd === "check") {
  let ok = checkFists();
  ok = checkSpear() && ok;
  ok = checkDagger() && ok;
  for (const v of VARIANTS) {
    const { cost, figures, parts } = score(v, flatOf(v), true);
    console.log(`${v}: score ${cost.toFixed(3)} (${Object.entries(parts).map(([k, x]) => `${k} ${x.toFixed(2)}`).join(", ")})`);
    ok = show(v, figures) && ok;
  }
  console.log(ok ? "all keyed swings pass" : "some keyed swings miss");
  process.exit(ok ? 0 : 1);
} else if (cmd === "search" && VARIANTS.includes(variant)) {
  const x0 = seedFile ? JSON.parse(fs.readFileSync(seedFile, "utf8")) : flatOf(variant);
  console.log(`${variant}: score ${score(variant, x0).toFixed(3)} before`);
  const x = search(variant, x0, Number(itersArg || 40000)), { cost, figures, parts } = score(variant, x, true);
  console.log(`${variant}: score ${cost.toFixed(3)} after (${Object.entries(parts).map(([k, v]) => `${k} ${v.toFixed(2)}`).join(", ")})`);
  show(variant, figures);
  fs.writeFileSync(`${variant.replace(":", "-")}-keys.json`, JSON.stringify(x));
  const d = decode(variant, x), name = JSON.stringify(nameOf(variant));
  console.log(`\n    ${name}: [\n${d.keys.map((k) => `      [${k.join(", ")}],`).join("\n")}\n    ],`);
  console.log(`    ${name}: [${d.waist.map((w) => `[${w[0]}, ${w[1]}]`).join(", ")}],`);
} else {
  console.log(`usage: node game/client/tools/swing-keys.mjs check | search <${VARIANTS.join("|")}> [iterations] [seed.json] | search fists:<straight|hook|hammer> [iterations] | spear-refs | spear-path <low|level|high> [iterations]`);
  process.exit(2);
}
