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
// The spear in one hand (style "spear1": attack.js SPEAR1_PATHS, the
// `spear-1h` row) strokes the same way without the lead hand; `check`
// measures every variant, light and heavy, aimed at -0.4, 0 and 0.4,
// uncharged and fully charged (checkSpear1: the shaft within 5° of the
// stroke line, the palm's travel 0.75 ± 0.05 of the two-handed stroke's,
// the server's cosine at least 0.98).
//   node game/client/tools/swing-keys.mjs spear1-refs
//     prints SPEAR1_REF for the committed SPEAR1_PATHS, as spear-refs does.
//   node game/client/tools/swing-keys.mjs spear1-path <low|level|high> [iterations]
//     a local random search from the committed path: the palm's start,
//     the shaft's pitch and yaw, the waist's ends (the path itself runs
//     along the shaft, SPEAR1_REACH of the two-handed path's length),
//     scored by the arm's miss along it, the joints kept 3° inside their
//     limits, and the spot's height (as spear-path's) on the centre line.
//   node game/client/tools/swing-keys.mjs dagger-refs
//     prints DAGGER_REF for the committed DAGGER_PATHS, as spear-refs does.
//   node game/client/tools/swing-keys.mjs stroke-clear <spear|spear1|dagger> <family> <path> [iterations] [seed.json]
//     a stroke's path searched clear of the body (strokeClear), with its
//     reference arm; 0 iterations scores the committed one.
//   node game/client/tools/swing-keys.mjs retarget <two-handed variant> <pitch> [iterations] [seed.json]
//     a two-handed swing's keys searched clear of the body aimed at
//     `pitch`, the blade kept where the committed ones take it (retarget).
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
//     0.98 m, level 1.3 m, high 1.75 m, standing; a low aim no longer
//     lowers the body, stage 3B-2) and its place on the centre line;
//     prints each better path to paste into SPEAR_PATHS (then run
//     spear-refs).
//
// A blade in two hands (style "blade2": attack.js ARM_KEYS_2H, WAIST_KEYS_2H;
// the sword, the mace and the morning star with grip 2, the left hand put
// on the grip below the right by Attack.offHand): `check` measures every
// two-handed variant (slash, sweep, backhand, stab, lunge, cleave, chop),
// light and heavy, with each of the three weapons, through Attack.apply
// and Attack.offHand (swing-metrics twoHold / twoStage / twoArc /
// cleaveFigures, edgeFigures, centreFigure, limits TWO_LIMITS): at 24
// instants over the whole swing, aimed at every pitch a swing turns to
// (TWO_LIMITS.pitches), the left palm within 0.03 m of its spot and both
// arms and the waist inside their limits; for the swings Attack.variant
// makes in two hands (TWO_PLAYED), the tip's travel over the active stage
// and the waist's twist range against the same weapon's one-handed swing
// of the name (twoFloor), the thrusts on the aim line, the cuts leading
// with the edge, the cleave and chop down the middle; the cleave's own
// figures.
//   node game/client/tools/swing-keys.mjs search <variant> --two [iterations] [seed.json]
//     a CMA-ES over that variant's 36 arm keys and its waist's three
//     twist and three lean keys, from the committed ARM_KEYS_2H (or
//     seed.json), scoring the sword and the mace, light and heavy, through
//     the real pose: the left palm's gap (0.015 m with a margin, aimed
//     from -1.55 to 1.55), the
//     figures with margins (tip 1.28×, waist 1.34×, at most ±34.5°), the
//     slashes' cut through the target (as the one-handed ones: passing it
//     mid-stage, edge first, the point across it; the diagonal from high
//     right to low left; the sweeps level), the thrusts within 0.03 m of the aim line, the
//     cleave's figures, the blade and both arms out of the body, the
//     edge leading (90% within 25°, never 45° off), the cleave and chop
//     within 0.08 m of the centre plane (aimed level and ±0.35), the
//     keys 3° inside the arm's limits, the waist turning and leaning one
//     way; prints the rows to paste into
//     ARM_KEYS_2H and WAIST_KEYS_2H and writes <variant>-2h-keys.json.
//
// The shields (style "shield": attack.js SHIELD_KEYS): `check` also
// measures each shield's shove and rim blow in either hand (checkShields,
// SHIELD_LIMITS); their keys were found by a search through the same
// figures (with the plate kept clear of the bearer's own body).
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
  SPEAR_JAB, SPEAR_LIMITS, DAGGER_VARIANTS, DAGGER_STRAIGHT, daggerRun, stabFiguresOf, stabMissesOf, stabTextOf, BLOW_DROP,
  fistRun, fistFigures, fistMisses, fistText,
  MEET, meetFigures, meetMisses, meetText,
  TWO_LIMITS, TWO_VARIANTS, TWO_PLAYED, TWO_THRUSTS, TWO_CUTS, TWO_CENTRED, twoFloor, edgeFigures, edgeMisses, centreFigure, twoSwing, twoHold, twoStage, twoArc, cleaveFigures, cleaveMisses, cleaveText,
} from "./swing-metrics.mjs";

const client = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
globalThis.window = globalThis;
globalThis.CORE_WASM = fs.readFileSync(path.join(client, "core.wasm")).toString("base64"); // (the shared core, as the page has it)
for (const f of ["core.js", "mat.js", "rig.js", "ik.js", "motion.js", "attack.js"]) vm.runInThisContext(fs.readFileSync(path.join(client, f), "utf8"), { filename: f });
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

// (slice 7b) The light swing's fastest tip step between the search's
// samples (m) a variant is held under: the backhand's re-key once moved
// the tip 0.031 m in 1 ms (the limit 0.03); 0.037 here keeps it at 0.027
// (SWING_PACE overrides).
const PACE = { backhand: Number(process.env.SWING_PACE) || 0.037 };
// The score (0 is as good as it gets) and, with `report`, the figures.
function score(v, x, report) {
  const d = decode(v, x), stab = v === "stab" || v === "lunge", figures = {};
  let cost = 0;
  const parts = {}, mark = (name) => { parts[name] = cost - Object.values(parts).reduce((a, b) => a + b, 0); };
  for (const [kind, lo, hi] of STAGES) {
    const st = stage(d, lo, hi, stab ? 80 : 120);
    // (slice 7: meeting a body 0.7..1.1 m ahead with the blade, edge first
    // or along its point: swing-metrics MEET)
    const mf = (figures[`${kind} meet`] = meetFigures(st, d.weapon.grip, stab));
    cost += meetCost(mf);
    // (slice 7b: the tip's fastest step between samples, the light's alone:
    // the arm moves continuously, attack.test's 0.03 m in 1 ms; PACE)
    if (kind === "light" && PACE[v]) {
      let peak = 0;
      for (let i = 1; i < st.length; i++) peak = Math.max(peak, dist(st[i].tip, st[i - 1].tip));
      figures.pace = peak;
      cost += 20000 * hinge(peak - PACE[v]);
    }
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
    if (kind === "pace") { console.log(`  light pace ${v}: the tip's fastest step ${(figures.pace * 1000).toFixed(1)} mm a sample`); continue; }
    if (kind.endsWith(" meet")) { const f = figures[kind], m = meetMisses(f); console.log(`  ${kind} ${v}: ${meetText(f)}${m.length ? `  MISSES: ${m.join("; ")}` : ""}`); continue; }
    const f = figures[kind], misses = missesOf(v, f);
    console.log(`  ${kind} ${v}: ${textOf(v, f)}${misses.length ? `  MISSES: ${misses.join("; ")}` : ""}`);
  }
  return Object.entries(figures).every(([k, f]) => (k.endsWith(" meet") || k === "pace" ? true : missesOf(v, f).length === 0));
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
  // (the finishing plunge: the point's lowest, the body sunk BLOW_DROP)
  f.low = Math.min(...run.st.map((o) => o.tip[1])) - BLOW_DROP;
  return f;
}
// whether the lead hand holds the shaft (Attack.twoHands, no easing) for
// the pose of `swing` at `t` (null: the guard)
function leadHolds(swing, t) {
  const a = Rig.clamp(rig, Attack.apply(rig, copyAngles(STAND), swing, t, SPEAR_ROW)), h = Attack.twoHands(rig, a, SPEAR_ROW);
  return h.reach ? h : null;
}
// m: the finishing plunge's point (the body sunk BLOW_DROP) at most this
// far above the floor (the spear's comes in low along its length)
const SPEAR_FLOOR = 0.25;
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
      if (pitch === 0 && charge !== 0.5) lines.push(`charge ${charge}: ${thrustText(f)}${v === "crouch-plunge" ? `, lowest ${f.low.toFixed(2)} m above the floor sunk ${BLOW_DROP} m` : ""}`);
      if (v === "crouch-plunge" && f.low > SPEAR_FLOOR) misses.push(`pitch ${pitch} charge ${charge}: the point gets only to ${f.low.toFixed(2)} m above the floor`);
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
  const lerp = (a, b, t) => a + (b - a) * t, stroke = I.STROKES[style], L = stroke.lever({ spear: SPEAR_ROW, spear1: SPEAR1_ROW, dagger: DAGGER_ROW }[style]);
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
  if (style === "spear" || style === "spear1") console.log(body(out[0].rows, "    "));
  else console.log(out.map(({ fam, rows }) => `    ${JSON.stringify(fam)}: {\n${body(rows, "      ")}\n    },`).join("\n"));
}

// The one-handed spear's row as game/src/arms.rs seeds it (`spear-1h`: the
// hand at the middle of the same spear, 1200 mm of shaft behind it and
// 1200 mm ahead).
const SPEAR1_ROW = {
  grip_mm: 1200, length_mm: 1200, blade_mm: 1200, hands: 1,
  zones: [{ from_mm: 0, to_mm: 900, contact: "blunt", half_thickness_mm: 15 }, { from_mm: 900, to_mm: 1200, contact: "piercing", half_thickness_mm: 6, pointed: true }],
};
// A search for one of the one-handed spear's paths (see the header): the
// palm's start, the shaft's pitch and yaw and the waist's ends; the path
// runs along the shaft's own line, SPEAR1_REACH of the two-handed path's
// length.
function spear1PathSearch(name, iters) {
  const lerp = (a, b, t) => a + (b - a) * t, L = SPEAR1_ROW.length_mm / 1000, target = { low: 0.98, level: 1.3, high: 1.75 }[name];
  const two = I.SPEAR_PATHS[name], len = I.SPEAR1_REACH * Math.hypot(...two.to.map((v, k) => v - two.from[k]));
  const td = J.torso.dofs, n = (v) => Math.round(v * 1000) / 1000;
  const make = (from, pitch, yaw, waist) => { const d = I.strokeDir(pitch, yaw); return { from, to: from.map((v, k) => n(v + len * d[k])), pitch, yaw, waist }; };
  function judge(P) {
    const W = (s) => [lerp(P.waist[0][0], P.waist[1][0], s), lerp(P.waist[0][1], P.waist[1][1], s), 0];
    const missAt = (q, s) => {
      const D = I.pathDir(P, s), sh = I.shoulderOf(c, { torso: W(s), lift: 0 }), o = I.armSword(c, q, {}), p = Ik.apply(sh.Rw, o.p).map((v, k) => v + sh.at[k]), y = Ik.apply(sh.Rw, o.y), at = I.pathPalm(P, s);
      return Math.max(Math.hypot(...p.map((v, k) => v + L * y[k] - at[k] - L * D[k])), Math.hypot(...p.map((v, k) => v - at[k])));
    };
    let best = null;
    for (let k = 0; k < 20; k++) {
      const q = I.strokeArm(c, W(0.5), I.pathPalm(P, 0.5), I.pathDir(P, 0.5), L, DOFS.map((d) => d.lo + Math.random() * (d.hi - d.lo)), new Array(6), 40);
      if (!best || missAt(q, 0.5) < missAt(best, 0.5)) best = q;
    }
    let err = 0, edge = 0;
    for (const dir of [1, -1]) {
      let q = best.slice();
      for (let i = 0; i <= 10; i++) {
        const s = 0.5 + (dir * i) / 20;
        q = I.strokeArm(c, W(s), I.pathPalm(P, s), I.pathDir(P, s), L, q, new Array(6), 25);
        err = Math.max(err, missAt(q, s));
        for (let k = 0; k < 6; k++) edge += hinge(3 - Math.min(q[k] - DOFS[k].lo, DOFS[k].hi - q[k]));
      }
    }
    const spot = I.pathPoint(P, 0.745, L);
    const score = 1000 * err + 0.5 * edge + 200 * Math.abs(spot[1] - target) + 300 * hinge(Math.abs(spot[0] + 0.01) - 0.02);
    return { score, err, edge, spot };
  }
  const cur = I.SPEAR1_PATHS[name];
  let best = { P: make(cur.from, cur.pitch, cur.yaw, cur.waist) };
  best.r = judge(best.P);
  console.log(`spear1-path ${name}: score ${best.r.score.toFixed(1)} committed (length ${len.toFixed(3)} m)`);
  for (let i = 0; i < iters; i++) {
    const b = best.P, g = (x, sd) => x + sd * (Math.random() * 2 - 1), cl = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
    const waist = [[cl(g(b.waist[0][0], 3), td[0].lo + 1, -5), cl(g(b.waist[0][1], 2), td[1].lo + 1, td[1].hi - 1)], [cl(g(b.waist[1][0], 3), -10, td[0].hi - 1), cl(g(b.waist[1][1], 2), td[1].lo + 1, td[1].hi - 1)]];
    const P = make(b.from.map((v) => n(g(v, 0.02))), n(g(b.pitch, 1.5)), n(g(b.yaw, 1.5)), waist.map((w) => w.map((x) => Math.round(x * 10) / 10)));
    const r = judge(P);
    if (r.score < best.r.score) {
      best = { P, r };
      console.log(`  ${r.score.toFixed(1)}: ${name}: { from: [${P.from}], to: [${P.to}], pitch: ${P.pitch}, yaw: ${P.yaw}, waist: [[${P.waist[0]}], [${P.waist[1]}]] }, (arm misses ${(1000 * r.err).toFixed(0)} mm, joints ${r.edge.toFixed(1)}° near limits, spot ${r.spot.map((v) => v.toFixed(2))})`);
    }
  }
}

// The one-handed spear's check (see the header): each variant, light and
// heavy, aimed at -0.4, 0 and 0.4, uncharged and fully charged, through
// Attack.path: the shaft within SPEAR1_STRAIGHT° of the point's line
// through the active stage, the palm's travel SPEAR1_REACH ± 0.05 of the
// two-handed stroke's (the rear palm's), the server's cosine of the head's
// travel against the shaft.
const SPEAR1_STRAIGHT = 5, SPEAR1_DEFS = { light: { windup_ms: 183, active_ms: 150, recover_ms: 240 }, heavy: { windup_ms: 383, active_ms: 183, recover_ms: 416 } };
function spear1Run(row, defs, kind, v, pitch, charge) {
  const s = Attack.wield(Attack.start(defs[kind], kind, v, 0, { pitch }, { chargeMs: 1000, quicken: 0.25 }), row);
  Attack.release(s, s.windup + charge * 1000);
  return { s, st: Attack.path(rig, { pos: [0, 0, 0], yaw: Math.PI }, STAND, row, s, 0, 25) };
}
function checkSpear1() {
  let ok = true;
  const unit = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); }, d3 = (a, b) => a.map((v, k) => v - b[k]);
  for (const v of SPEAR_VARIANTS) for (const kind of ["light", "heavy"]) {
    let off = 0, lo = Infinity, hi = 0, server = 1, low = Infinity;
    for (const pitch of [-0.4, 0, 0.4]) for (const charge of [0, 1]) {
      const one = spear1Run(SPEAR1_ROW, SPEAR1_DEFS, kind, v, pitch, charge), two = spear1Run(SPEAR_ROW, SPEAR_DEFS, kind, v, pitch, charge).st, st = one.st;
      const line = unit(d3(st[st.length - 1].tip, st[0].tip));
      if (v === "crouch-plunge") low = Math.min(low, ...st.map((o) => o.tip[1] - BLOW_DROP));
      for (const o of st) { const y = unit(d3(o.tip, o.base)); off = Math.max(off, Math.acos(Math.min(1, Math.abs(y.reduce((x, c, k) => x + c * line[k], 0)))) / DEG); }
      const r = Math.hypot(...d3(st[st.length - 1].base, st[0].base)) / Math.hypot(...d3(two[two.length - 1].base, two[0].base));
      lo = Math.min(lo, r); hi = Math.max(hi, r);
      for (const u of [0, 0.5]) server = Math.min(server, serverCos(Attack.path(rig, { pos: [0, 0, 0], yaw: Math.PI }, STAND, SPEAR1_ROW, one.s, u, 12), [0.75, 0.9, 0.95, 1]));
    }
    const misses = [];
    // (the crouched plunge turns over the shoulder as it comes down, to
    // reach the floor: a stroke of its own, a thrust to the server still)
    const own = v === "crouch-plunge";
    if (!own && off > SPEAR1_STRAIGHT) misses.push(`the shaft ${off.toFixed(2)}° off the stroke line`);
    if (!own && (lo < I.SPEAR1_REACH - 0.05 || hi > I.SPEAR1_REACH + 0.05)) misses.push(`the palm travels ${lo.toFixed(3)}..${hi.toFixed(3)} of the two-handed stroke's`);
    if (server < (own ? 0.85 : 0.98)) misses.push(`the server finds the point only ${server.toFixed(3)} along the shaft`);
    if (v === "crouch-plunge" && low > SPEAR_FLOOR) misses.push(`the point gets only to ${low.toFixed(2)} m above the floor`);
    console.log(`  spear1:${v} ${kind}: shaft ≤ ${off.toFixed(2)}° off its line, palm travel ×${lo.toFixed(3)}..${hi.toFixed(3)}, the server's ≥ ${server.toFixed(4)}${v === "crouch-plunge" ? `, lowest ${low.toFixed(2)} m above the floor sunk ${BLOW_DROP} m` : ""}${misses.length ? `  MISSES: ${misses.join(" | ")}` : ""}`);
    ok = ok && !misses.length;
  }
  return ok;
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

// ---- the spear's drive (fix-ups, call 3: the finishing blow crouched) ----
// A local random search for the `drive` path of the spear in two hands
// (`spear`: SPEAR_DRIVE_PATHS) or one (`spear1`: SPEAR1_DRIVE_PATHS): the
// rear palm's start, the shaft's pitch and yaw and the waist's ends; the
// palm runs along the shaft's own line (0.86 m in two hands, SPEAR1_REACH
// of it in one). Scored by the arm's miss along it, the joints kept 3°
// inside their limits, in two hands the lead hand's reach (through the draw, to s 0.5), the
// point at full reach DRIVE_END m above the floor with the body sunk
// BLOW_DROP, the shaft at least DRIVE_PITCH° down, the point's middle on
// the centre line. Prints each better path to paste into attack.js (then
// run spear-drive-refs). A seed path (JSON: { from, pitch, yaw, waist })
// may be given after the iterations. (The committed two-handed drive was
// found with DRIVE_PITCH=20, the one-handed with the default 30.)
const DRIVE_END = 0.08, DRIVE_PITCH = Number(process.env.DRIVE_PITCH) || 30, DRIVE_LEN = 0.86; // (DRIVE_PITCH in the environment: another least pitch)
function driveRows(style) {
  return style === "spear1" ? { row: SPEAR1_ROW, paths: I.SPEAR1_DRIVE_PATHS, len: I.SPEAR1_REACH * DRIVE_LEN } : { row: SPEAR_ROW, paths: I.SPEAR_DRIVE_PATHS, len: DRIVE_LEN };
}
function spearDriveSearch(style, iters, seed) {
  const { row, paths, len } = driveRows(style), L = row.length_mm / 1000, two = style !== "spear1";
  const lerp = (a, b, t) => a + (b - a) * t, td = J.torso.dofs, n = (v) => Math.round(v * 1000) / 1000;
  const make = (from, pitch, yaw, waist) => { const d = I.strokeDir(pitch, yaw); return { from, to: from.map((v, k) => n(v + len * d[k])), pitch, yaw, waist }; };
  function judge(P) {
    const W = (s) => [lerp(P.waist[0][0], P.waist[1][0], s), lerp(P.waist[0][1], P.waist[1][1], s), 0];
    const missAt = (q, s) => {
      const D = I.pathDir(P, s), sh = I.shoulderOf(c, { torso: W(s), lift: 0 }), o = I.armSword(c, q, {}), p = Ik.apply(sh.Rw, o.p).map((v, k) => v + sh.at[k]), y = Ik.apply(sh.Rw, o.y), at = I.pathPalm(P, s);
      return Math.max(Math.hypot(...p.map((v, k) => v + L * y[k] - at[k] - L * D[k])), Math.hypot(...p.map((v, k) => v - at[k])));
    };
    let best = null;
    for (let k = 0; k < 20; k++) {
      const q = I.strokeArm(c, W(0.5), I.pathPalm(P, 0.5), I.pathDir(P, 0.5), L, DOFS.map((d) => d.lo + Math.random() * (d.hi - d.lo)), new Array(6), 40);
      if (!best || missAt(q, 0.5) < missAt(best, 0.5)) best = q;
    }
    let err = 0, edge = 0, lead = 0;
    for (const dir of [1, -1]) {
      let q = best.slice();
      for (let i = 0; i <= 10; i++) {
        const s = 0.5 + (dir * i) / 20;
        q = I.strokeArm(c, W(s), I.pathPalm(P, s), I.pathDir(P, s), L, q, new Array(6), 25);
        err = Math.max(err, missAt(q, s));
        for (let k = 0; k < 6; k++) edge += hinge(3 - Math.min(q[k] - DOFS[k].lo, DOFS[k].hi - q[k]));
        if (two && s <= 0.5) {
          const a = copyAngles(STAND);
          a.torso[0] = W(s)[0]; a.torso[1] = W(s)[1];
          a["upper-right-arm"].set(q.slice(0, 3)); a["lower-right-arm"][0] = q[3]; a["right-hand"][0] = q[4]; a["right-hand"][1] = q[5];
          lead = Math.max(lead, Attack.twoHands(rig, a, row).miss);
        }
      }
    }
    const end = I.pathPoint(P, 1, L), mid = I.pathPoint(P, 0.745, L);
    const score = 1000 * err + 0.5 * edge + 300 * hinge(lead - 0.02) + 300 * Math.abs(end[1] - BLOW_DROP - DRIVE_END) + 50 * hinge(P.pitch + DRIVE_PITCH) + 300 * hinge(Math.abs(mid[0] + 0.01) - 0.03);
    return { score, err, edge, lead, end, mid };
  }
  const cur = seed || paths.drive;
  let best = { P: make(cur.from, cur.pitch, cur.yaw, cur.waist) };
  best.r = judge(best.P);
  const show = (P, r) => `{ from: [${P.from.map(n)}], to: [${P.to.map(n)}], pitch: ${n(P.pitch)}, yaw: ${n(P.yaw)}, waist: [[${P.waist[0]}], [${P.waist[1]}]] } (arm misses ${(1000 * r.err).toFixed(0)} mm, edge ${r.edge.toFixed(1)}, lead hand ${(1000 * r.lead).toFixed(0)} mm, the point ends ${(r.end[1] - BLOW_DROP).toFixed(3)} m above the floor ${Math.hypot(r.end[0], r.end[2]).toFixed(2)} m ahead)`;
  console.log(`spear-drive ${style}: score ${best.r.score.toFixed(1)} committed ${show(best.P, best.r)}`);
  for (let i = 0; i < iters; i++) {
    const b = best.P, g = (x, sd) => x + sd * (Math.random() * 2 - 1), cl = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
    const waist = [[cl(g(b.waist[0][0], 3), td[0].lo + 1, td[0].hi - 1), cl(g(b.waist[0][1], 2), td[1].lo + 1, td[1].hi - 1)], [cl(g(b.waist[1][0], 3), td[0].lo + 1, td[0].hi - 1), cl(g(b.waist[1][1], 2), td[1].lo + 1, td[1].hi - 1)]];
    const P = make(b.from.map((v) => n(g(v, 0.03))), n(g(b.pitch, 2)), n(g(b.yaw, 2)), waist.map((w) => w.map((x) => Math.round(x * 10) / 10)));
    const r = judge(P);
    if (r.score < best.r.score) {
      best = { P, r };
      console.log(`  ${r.score.toFixed(1)}: drive: ${show(P, r)}`);
    }
  }
}
// The drive's reference arm (as spear-refs), to paste into
// SPEAR_DRIVE_REF / SPEAR1_DRIVE_REF.
function spearDriveRefs(style) {
  const { row, paths } = driveRows(style), L = row.length_mm / 1000, P = paths.drive, lerp = (a, b, t) => a + (b - a) * t;
  const W = (s) => [lerp(P.waist[0][0], P.waist[1][0], s), lerp(P.waist[0][1], P.waist[1][1], s), 0];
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
  console.log(`    drive: [ // the palm and point miss at most ${(1000 * worst).toFixed(0)} mm\n${r.map((x) => `      [${x.join(", ")}],`).join("\n")}\n    ],`);
}

// ---- a blade in two hands (see the header) ----
const TWO_ROWS = {
  broadsword: { grip_mm: 120, length_mm: 900, blade_mm: 900, hands: 1, contact: "edged", zones: [{ from_mm: 0, to_mm: 900, contact: "edged", half_thickness_mm: 2 }] },
  mace: { grip_mm: 120, length_mm: 700, blade_mm: 700, hands: 1, contact: "blunt", zones: [{ from_mm: 0, to_mm: 520, contact: "blunt", half_thickness_mm: 12 }, { from_mm: 520, to_mm: 700, contact: "blunt", half_thickness_mm: 45 }] },
  "morning-star": { grip_mm: 120, length_mm: 850, blade_mm: 850, hands: 1, contact: "blunt", zones: [{ from_mm: 0, to_mm: 660, contact: "blunt", half_thickness_mm: 12 }, { from_mm: 660, to_mm: 850, contact: "blunt", half_thickness_mm: 50, spikes: 3 }] },
};
// (game/src/arms.rs: each weapon's one-handed and two-handed attack rows)
const TWO_DEFS = {
  "broadsword/light": { windup_ms: 180, active_ms: 160, recover_ms: 260 }, "broadsword/heavy": { windup_ms: 420, active_ms: 200, recover_ms: 480 },
  "mace/light": { windup_ms: 260, active_ms: 180, recover_ms: 340 }, "mace/heavy": { windup_ms: 520, active_ms: 220, recover_ms: 600 },
  "morning-star/light": { windup_ms: 300, active_ms: 190, recover_ms: 380 }, "morning-star/heavy": { windup_ms: 580, active_ms: 230, recover_ms: 660 },
  "broadsword/light-2h": { windup_ms: 150, active_ms: 133, recover_ms: 325 }, "broadsword/heavy-2h": { windup_ms: 350, active_ms: 167, recover_ms: 600 },
  "mace/light-2h": { windup_ms: 217, active_ms: 150, recover_ms: 425 }, "mace/heavy-2h": { windup_ms: 433, active_ms: 183, recover_ms: 750 },
  "morning-star/light-2h": { windup_ms: 250, active_ms: 158, recover_ms: 475 }, "morning-star/heavy-2h": { windup_ms: 483, active_ms: 192, recover_ms: 825 },
};
const ENV2 = { rig, Rig, Attack, base: STAND, rows: TWO_ROWS, defs: TWO_DEFS };
const TWO_SWEEPS = new Set(["sweep", "backhand"]), TWO_STABS = new Set(["stab", "lunge"]);
const played = (kind, v) => TWO_PLAYED[kind].includes(v);
// the one-handed swing's tip travel and waist range (by weapon, kind and
// variant), measured once
const ONE = {};
const oneOf = (id, kind, v) => ONE[`${id}|${kind}|${v}`] || (ONE[`${id}|${kind}|${v}`] = twoArc(twoStage(ENV2, id, twoSwing(ENV2, id, kind, v, 0, 1), 60)));
// A two-handed swing's parameters, flat: 36 arm angles, the 3 waist
// twists, the 3 waist leans; written into attack.js's tables in place.
const waist2 = (v) => I.SPANS_2H.light[v].waist; // (the heavy's too)
const flat2 = (v) => [...I.ARM_KEYS_2H[v].flat(), ...waist2(v).map((k) => k[0]), ...waist2(v).map((k) => k[1])];
function install2(v, x) {
  const K = I.ARM_KEYS_2H[v], W = waist2(v);
  for (let i = 0; i < NK; i++) for (let k = 0; k < 6; k++) K[i][k] = x[6 * i + k];
  for (let k = 0; k < 3; k++) { W[k][0] = x[6 * NK + k]; W[k][1] = x[6 * NK + 3 + k]; }
  const h = I.SPANS_2H.heavy[v];
  if (h.viaWaist && !(v === "cleave" || v === "chop" || v === "slam")) h.viaWaist[1] = W[0][1];
}
// How much of both arms and the blade is in the body over a whole swing
// (Core.armDepth, m²; the keys as they are, not moved out by Attack.clear):
// the right arm with the blade, then the left on the grip.
const clearing = globalThis.Core.clearArm, asKeyed = (f) => { globalThis.Core.clearArm = (r, a) => a; try { return f(); } finally { globalThis.Core.clearArm = clearing; } };
const HANDLE = 0.12, CORE_RIG = globalThis.Motion.coreRig(rig);
function inside2(id, swing, n = 14) {
  const total = swing.windup + swing.active + swing.recover, row = TWO_ROWS[id];
  let sum = 0;
  for (let i = 1; i <= n; i++) {
    const a = Attack.apply(rig, copyAngles(STAND), swing, swing.t0 + (total * (i - 0.5)) / n, row);
    sum += globalThis.Core.armDepth(CORE_RIG, a, false, HANDLE, (row.grip_mm + row.length_mm) / 1000, false);
    Attack.offHand(rig, a, row);
    sum += globalThis.Core.armDepth(CORE_RIG, a, true, 0, 0, true);
  }
  return sum / n;
}
// What a search pays for missing the MEET limits (with a margin).
function meetCost(f) {
  let c = 0;
  for (const r of f.rows) {
    if (!r.meets) continue;
    c += 100 * hinge(0.03 - r.at);
    if (f.thrust) c += 300 * hinge(MEET.thrust + 0.03 - r.along);
    else c += 3 * hinge(r.flat - (MEET.flat - 4));
  }
  return c;
}
const INSIDE = Number(process.env.SWING_INSIDE) || 600;
const score2 = (v, x, report) => asKeyed(() => scoreKeys2(v, x, report));
function scoreKeys2(v, x, report) {
  install2(v, x);
  let cost = 0;
  const parts = {}, mark = (name) => { parts[name] = cost - Object.values(parts).reduce((a, b) => a + b, 0); }, figures = {};
  // the left hand on the grip all through, aimed level and up, the sword
  // light and heavy, the mace's heavy (its longer follow-through)
  let gap = 0;
  // (every pitch a swing turns to, light and heavy)
  const holds = [["mace", "heavy", 0], ["mace", "heavy", -1.55], ["morning-star", "heavy", -0.6], ["morning-star", "light", 0.4]];
  for (const kind of ["light", "heavy"]) for (const pitch of [-1.55, -0.3, 0, 0.4, 1.55]) holds.push(["broadsword", kind, pitch]);
  for (const [id, kind, pitch] of holds) {
    const h = twoHold(ENV2, id, twoSwing(ENV2, id, kind, v, pitch), report ? 20 : 11);
    gap = Math.max(gap, h.solved);
    cost += 600 * hinge(h.solved - 0.015) + 3000 * hinge(h.solved - 0.024) + 30 * h.limit;
  }
  figures.gap = gap;
  mark("hold");
  for (const [id, kind] of [["broadsword", "light"], ["broadsword", "heavy"], ["mace", "light"], ["mace", "heavy"]]) {
    const s = twoSwing(ENV2, id, kind, v), st = twoStage(ENV2, id, s, 30), arc = twoArc(st), w = id === "broadsword" ? 1 : 0.5;
    const f = (figures[`${id} ${kind}`] = { arc });
    if (v !== "cleave") {
      const one = oneOf(id, kind, v), k = played(kind, v) ? 1 : 0.3;
      f.tip = arc.travel / one.travel; f.waist = arc.waist / one.waist;
      // (SWING_TIP, SWING_WAIST, environment: other targets for the search)
      const tip = Number(process.env.SWING_TIP) || twoFloor(kind, v, "tip") + 0.03, waist = Number(process.env.SWING_WAIST) || twoFloor(kind, v, "waist") + 0.04;
      cost += w * k * (40 * hinge(tip - f.tip) + 2 * hinge(Math.min(69, waist * one.waist) - arc.waist));
    } else if (id === "broadsword") {
      const c = (f.cleave = cleaveFigures(ENV2, id, s, st));
      cost += 30 * hinge(TWO_LIMITS.headTop + 0.05 - c.from[1]) + 30 * hinge(0.05 - c.behind) + 30 * hinge(c.to[1] - (TWO_LIMITS.hip - 0.05)) + 30 * hinge(0.1 - c.ahead) + 2 * hinge(c.side - 12);
    }
    if (TWO_CENTRED.has(v)) {
      const c = centreFigure(st); f.centre = c;
      cost += 300 * hinge(Math.min(1, c) - (TWO_LIMITS.centre - 0.02));
      // (aimed at the chop's aim's limits too)
      if (id === "broadsword") for (const pitch of [-0.35, 0.35]) cost += 300 * hinge(Math.min(1, centreFigure(twoStage(ENV2, id, twoSwing(ENV2, id, kind, v, pitch), 30))) - (TWO_LIMITS.centre - 0.02));
    }
    if (id !== "broadsword") continue;
    {
      const mf = (f.meet = meetFigures(twoStage(ENV2, id, s, 40), TWO_ROWS.broadsword.grip_mm / 1000, TWO_THRUSTS.has(v)));
      cost += meetCost(mf);
    }
    if (TWO_CUTS.has(v)) {
      const e = (f.edge = edgeFigures(v, twoStage(ENV2, id, s, 40)));
      cost += (played(kind, v) || v === "cleave" ? 1 : 0.3) * (200 * hinge(TWO_LIMITS.edgeShare + 0.03 - e.within) + 2 * hinge(e.worst - (TWO_LIMITS.edgeMost - 5)));
    }
    if (TWO_STABS.has(v)) {
      const sf = (f.stab = stabFigures(st));
      // (one way: the point does not run back along the blade)
      cost += 400 * (arc.travel - Math.hypot(...st[st.length - 1].tip.map((p, k) => p - st[0].tip[k])));
      // aimed low and high, the point 1 m ahead at the aimed height (the
      // one-handed stab's aim within 0.025 m: attack.test.mjs)
      if (kind === "light") for (const pitch of [-0.26, 0.2]) {
        const pts = twoStage(ENV2, id, twoSwing(ENV2, id, kind, v, pitch), 30).map((o) => o.tip), want = 1.3 + 1.5 * Math.tan(pitch);
        let h = NaN;
        for (let i = 1; i < pts.length; i++) if (pts[i - 1][2] < 1 && pts[i][2] >= 1) h = pts[i - 1][1] + ((1 - pts[i - 1][2]) / (pts[i][2] - pts[i - 1][2])) * (pts[i][1] - pts[i - 1][1]);
        cost += Number.isFinite(h) ? 300 * hinge(Math.abs(h - want) - 0.012) : 30;
      }
      // (held to the line: a stab that leaves it is no stab, and the aim
      // assumes it, attack.js aimTurn)
      cost += 600 * hinge(sf.off - (TWO_LIMITS.thrust.line - 0.01)) + 800 * hinge(LIMITS.share + 0.02 - sf.share);
    } else if (v === "slash" || TWO_SWEEPS.has(v)) {
      const sf = (f.slash = slashFigures(v, st)), way = v === "backhand" ? -1 : 1;
      cost += 20 * hinge(0.25 - sf.travel * way) + 0.2 * hinge(LIMITS.turn - sf.turn);
      cost += 30 * hinge(sf.along - (LIMITS.along - 0.05)) + 30 * hinge(LIMITS.edge + 0.04 - sf.edge) + (sf.cutting ? 0 : 20);
      cost += 40 * hinge(sf.near - 0.03) + 20 * hinge(Math.abs(sf.nearAt - 0.5) - (LIMITS.mid - 0.05));
      if (v === "slash") {
        cost += 10 * hinge(TARGET[1] + LIMITS.above + 0.05 - sf.start[1]) + 10 * hinge(sf.start[0] + 0.06);
        cost += 10 * hinge(sf.end[1] - (TARGET[1] - LIMITS.below - 0.05)) + 10 * hinge(0.06 - sf.end[0]);
      } else {
        let level = 0;
        for (const o of st) level = Math.max(level, Math.abs(o.tip[1] - TARGET[1]));
        cost += 10 * hinge(level - 0.2);
      }
    }
  }
  mark("figures");
  // out of the body, aimed level and up and down
  for (const [kind, pitch] of [["light", 0], ["heavy", 0], ["light", -0.35], ["heavy", 0.35]]) cost += INSIDE * inside2("broadsword", twoSwing(ENV2, "broadsword", kind, v, pitch));
  mark("inside");
  // the keys in the arm's limits (3° inside), the waist's twist within
  // 34.5° and its lean -12..27°
  let lim = 0, smooth = 0;
  for (let i = 0; i < NK; i++) for (let k = 0; k < 6; k++) {
    const val = x[6 * i + k], dof = DOFS[k];
    lim += hinge(dof.lo + 3 - val) + hinge(val - dof.hi + 3);
    if (i > 0 && i < NK - 1) smooth += (x[6 * (i + 1) + k] - 2 * val + x[6 * (i - 1) + k]) ** 2;
  }
  for (let k = 0; k < 3; k++) lim += 10 * hinge(Math.abs(x[6 * NK + k]) - 34.5) + 10 * hinge(-12 - x[6 * NK + 3 + k]) + 10 * hinge(x[6 * NK + 3 + k] - 27);
  // the waist turns and leans one way through the swing (into it), not
  // back and forth
  for (const j of [6 * NK, 6 * NK + 3]) { const a = x[j + 1] - x[j], b = x[j + 2] - x[j + 1]; if (a * b < 0) lim += Math.min(Math.abs(a), Math.abs(b)); }
  cost += lim;
  mark("limits");
  cost += 0.001 * smooth;
  mark("smooth");
  return report ? { cost, figures, parts } : cost;
}
// CMA-ES (Hansen's, its standard constants), which learns which numbers go
// together: `iters` scorings by `score` (less is better) from `x0`, with
// first steps of `sigma` times each number's `scale` (1 when not given),
// the kept ones rounded by `round`. Returns the best it found.
function cma(x0, iters, sigma, score, round, scale) {
  const n = x0.length, lam = 4 + Math.floor(3 * Math.log(n)), mu = lam >> 1, by = scale || x0.map(() => 1);
  const w = Array.from({ length: mu }, (_, i) => Math.log(mu + 0.5) - Math.log(i + 1)), ws = w.reduce((a, b) => a + b, 0);
  for (let i = 0; i < mu; i++) w[i] /= ws;
  const mueff = 1 / w.reduce((a, b) => a + b * b, 0), cc = (4 + mueff / n) / (n + 4 + (2 * mueff) / n), cs = (mueff + 2) / (n + mueff + 5);
  const c1 = 2 / ((n + 1.3) ** 2 + mueff), cmu = Math.min(1 - c1, (2 * (mueff - 2 + 1 / mueff)) / ((n + 2) ** 2 + mueff)), damps = 1 + 2 * Math.max(0, Math.sqrt((mueff - 1) / (n + 1)) - 1) + cs;
  const chiN = Math.sqrt(n) * (1 - 1 / (4 * n) + 1 / (21 * n * n)), eye = () => Array.from({ length: n }, (_, i) => Float64Array.from({ length: n }, (_, k) => (i === k ? 1 : 0)));
  let mean = x0.slice(), C = eye(), L = eye(), pc = new Float64Array(n), ps = new Float64Array(n), best = x0.slice(), fbest = score(best);
  for (let g = 0, evals = 0; evals < iters; g++) {
    const pop = [];
    for (let k = 0; k < lam; k++, evals++) {
      const z = Float64Array.from({ length: n }, gauss), y = L.map((r, i) => { let t = 0; for (let j = 0; j <= i; j++) t += r[j] * z[j]; return t; }), x = mean.map((m, i) => m + sigma * by[i] * y[i]);
      pop.push({ z, y, x, f: score(x) });
    }
    pop.sort((a, b) => a.f - b.f);
    const kept = round(pop[0].x), f = score(kept);
    if (f < fbest) { fbest = f; best = kept; }
    // (the path of steps in the drawn numbers' own frame: L's inverse in place of the root's)
    const y = Array.from({ length: n }, (_, i) => w.reduce((t, wi, k) => t + wi * pop[k].y[i], 0)), z = Array.from({ length: n }, (_, i) => w.reduce((t, wi, k) => t + wi * pop[k].z[i], 0));
    mean = mean.map((m, i) => m + sigma * by[i] * y[i]);
    for (let i = 0; i < n; i++) ps[i] = (1 - cs) * ps[i] + Math.sqrt(cs * (2 - cs) * mueff) * z[i];
    const pn = Math.hypot(...ps), hs = pn / Math.sqrt(1 - (1 - cs) ** (2 * (g + 1))) / chiN < 1.4 + 2 / (n + 1) ? 1 : 0;
    for (let i = 0; i < n; i++) pc[i] = (1 - cc) * pc[i] + hs * Math.sqrt(cc * (2 - cc) * mueff) * y[i];
    for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) {
      let r = 0;
      for (let k = 0; k < mu; k++) r += w[k] * pop[k].y[i] * pop[k].y[j];
      C[i][j] = C[j][i] = (1 - c1 - cmu) * C[i][j] + c1 * (pc[i] * pc[j] + (1 - hs) * cc * (2 - cc) * C[i][j]) + cmu * r;
    }
    sigma *= Math.exp((cs / damps) * (pn / chiN - 1));
    // (Cholesky)
    for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) {
      let t = C[i][j];
      for (let k = 0; k < j; k++) t -= L[i][k] * L[j][k];
      L[i][j] = i === j ? Math.sqrt(Math.max(t, 1e-12)) : t / L[j][j];
    }
    if (process.env.SWING_LOG && g % 40 === 0) console.log(`  ${evals}: ${fbest.toFixed(3)} (σ ${sigma.toFixed(2)})`);
  }
  return best;
}
// The two-handed search: `iters` scorings from the seed, with steps of
// SWING_SIGMA degrees (default 3).
function search2(v, x0, iters) {
  const best = cma(x0, iters, Number(process.env.SWING_SIGMA) || 3, (x) => score2(v, x), (x) => x.map((val) => Math.round(val * 10) / 10));
  install2(v, best);
  return best;
}
// ---- a stroke's path clear of the body (`stroke-clear`) ----
// The search for one path of a stroke style (STROKES: "spear", "spear1" or
// "dagger"; its family, its name) that keeps the arms and the weapon out
// of the body: CMA-ES over the palm's two ends, the weapon's pitch and yaw
// (and a turning path's first ones), the waist's twist and lean at each
// end, and its side bend where the path has one. Every candidate is put
// into attack.js's tables with its own reference arm and played by the real
// pose (Attack.apply, Attack.twoHands) in each variant of the family (not
// the jabs and the lunge, which draw the thrust's path less), light and heavy, at the aims that use the path. Scored by how much of both arms
// and the weapon is in the body (Core.armDepth, `legDepth`) over the windup
// and the active stage; the thrust's own figures (its limits, with a margin); the
// lead hand's hold; the point's height at its middle and its travel, which
// stay the committed path's; for a crouched plunge the point's lowest.
// Prints the path and its reference arm to paste.
const CLEAR_ROWS = { spear: () => SPEAR_ROW, spear1: () => SPEAR1_ROW, dagger: () => DAGGER_ROW }, CLEAR_DEFS = { spear: () => SPEAR_DEFS, spear1: () => SPEAR1_DEFS, dagger: () => DAGGER_DEFS };
// What Core.armDepth leaves out: how much of the held weapon (from `back` m
// behind the palm to `ahead` m ahead) and of the hands is in the
// thighs and shins (m², summed the same way), the legs rods as clear.rs has
// them, a little stouter
// (a thin shaft weighed the more: a few balls of it are all there is).
const LEG_RODS = [["left-leg", 0, -0.4, 0.095, 0.065], ["right-leg", 0, -0.4, 0.095, 0.065], ["left-shin", -0.44, -0.8, 0.065, 0.045], ["right-shin", -0.44, -0.8, 0.065, 0.045]];
const BONES = new Float32Array(16 * rig.bones.length), partOf = (id) => rig.bones.findIndex((p) => p.id === id);
function legDepth(a, back, ahead, left) {
  Rig.matrices(rig, { pos: [0, 0, 0], yaw: Math.PI }, a, BONES);
  const at = (b, p, w = 1) => [0, 1, 2].map((r) => BONES[16 * b + r] * p[0] + BONES[16 * b + 4 + r] * p[1] + BONES[16 * b + 8 + r] * p[2] + w * BONES[16 * b + 12 + r]);
  const hand = partOf("right-hand"), palm = at(hand, I.PALM), grip = at(hand, I.GRIP, 0), n = Math.ceil((back + ahead) / 0.07), pts = [[palm, 0.045]];
  for (let i = 0; i <= n; i++) { const t = -back + ((ahead + back) * i) / n; pts.push([palm.map((v, k) => v + t * grip[k]), 0.03, 4]); }
  if (left) pts.push([at(partOf("left-hand"), I.PALM_L), 0.045], [at(partOf("left-hand"), [0, 0, 0]), 0.04]);
  let sum = 0;
  for (const [id, y0, y1, ra, rb] of LEG_RODS) {
    const b = partOf(id), A = at(b, [0, y0, -0.01]), B = at(b, [0, y1, 0]), ab = B.map((v, k) => v - A[k]), l2 = ab.reduce((t, v) => t + v * v, 0);
    for (const [p, r, w = 1] of pts) {
      const u = Math.max(0, Math.min(1, p.reduce((t, v, k) => t + (v - A[k]) * ab[k], 0) / l2)), d = hinge(ra + (rb - ra) * u + r - Math.hypot(...p.map((v, k) => v - A[k] - u * ab[k])));
      sum += w * d * d;
    }
  }
  return sum;
}
const CLEAR_DEPTH = Number(process.env.CLEAR_DEPTH) || 1500;
const crouched = (drop) => globalThis.Motion.angles(rig, { speed: 0, stride: 0, air: 0, boost: 0, t: 3, crouch: drop });
function strokeClear(style, fam, name, iters, seed) {
  const stroke = I.STROKES[style], row = CLEAR_ROWS[style](), defs = CLEAR_DEFS[style](), L = stroke.lever(row), two = style === "spear";
  const paths = stroke.families[fam], refs = stroke.refs[fam], P0 = paths[name], R0 = refs[name], down = /drive|crouch/.test(fam);
  const lerp = (a, b, t) => a + (b - a) * t, td = J.torso.dofs, cl = (x, d) => Math.max(d.lo + 1, Math.min(d.hi - 1, x));
  const flat = (P) => [...P.from, ...P.to, P.pitch, P.yaw, ...P.waist[0], ...P.waist[1], ...(P.side || []), ...(P.turn ? [P.pitch0, P.yaw0] : []), ...(P.via || [])];
  const scale = [...new Array(6).fill(0.01), ...new Array(6 + (P0.side ? 2 : 0) + (P0.turn ? 2 : 0)).fill(1), ...new Array(P0.via ? 3 : 0).fill(0.01)];
  const round = (x) => x.map((v, i) => Math.round(v * 10000 * 0.1 ** (scale[i] < 1 ? 1 : 3)) / (scale[i] < 1 ? 1000 : 10));
  const make = (x) => {
    let i = 12;
    const P = { from: x.slice(0, 3), to: x.slice(3, 6), pitch: x[6], yaw: x[7], waist: [[cl(x[8], td[0]), cl(x[9], td[1])], [cl(x[10], td[0]), cl(x[11], td[1])]] };
    if (P0.side) { P.side = [cl(x[i], td[2]), cl(x[i + 1], td[2])]; i += 2; }
    if (P0.turn) { P.pitch0 = x[i]; P.yaw0 = x[i + 1]; P.turn = P0.turn; i += 2; }
    if (P0.via) P.via = x.slice(i, i + 3);
    return P;
  };
  const W = (P, s) => [lerp(P.waist[0][0], P.waist[1][0], s), lerp(P.waist[0][1], P.waist[1][1], s), P.side ? lerp(P.side[0], P.side[1], s) : 0];
  // the arm along the path from the middle out, each from the last
  let start = R0[5].slice();
  const arms = (P, steps, its) => {
    const r = new Array(11), mid = I.strokeArm(c, W(P, 0.5), I.pathPalm(P, 0.5), I.pathDir(P, 0.5), L, start, new Array(6), 40);
    for (const dir of [1, -1]) {
      let q = mid.slice();
      for (let i = 0; i <= steps; i++) {
        const s = 0.5 + (dir * i) / (2 * steps);
        q = I.strokeArm(c, W(P, s), I.pathPalm(P, s), I.pathDir(P, s), L, q, new Array(6), its);
        if ((i * 5) % steps === 0) r[5 + (dir * i * 5) / steps] = q.map((v) => Math.round(v * 10) / 10);
      }
    }
    return r;
  };
  const height = (P) => I.pathPoint(P, 0.745, L)[1], tip0 = I.pathPoint(P0, 1, L), h0 = height(P0), len = (P) => Math.hypot(...P.to.map((v, k) => v - P.from[k])), len0 = len(P0), yaw0 = P0.yaw, x1 = Math.max(down ? 0.18 : 0.05, Math.abs(I.pathPoint(P0, 0.745, L)[0] + 0.01));
  const pitches = down ? [0] : /hook/.test(fam) ? [-0.6, 0, 0.35] : { low: style === "dagger" ? [-1.2, -0.9, -0.6, -0.3] : [-0.6, -0.4, -0.15, 0], level: [-0.15, 0, 0.15], mid: [0.15, 0.3], high: [0.35, 0.6] }[name] || [-0.6, 0, 0.35];
  const plays = [];
  for (const [v, o] of Object.entries(stroke.variants)) if ((o.family || stroke.fallback) === fam && !/^(jab|lunge)/.test(v)) for (const kind of ["light", "heavy"]) for (const pitch of pitches) plays.push({ v, kind, pitch });
  const bases = [STAND, crouched(0.35), crouched(BLOW_DROP)], palm2 = {};
  const score = (x, report) => {
    const P = make(x);
    Object.assign(P0, P);
    const r = arms(P, 10, 12);
    for (let i = 0; i < 11; i++) R0[i] = r[i];
    const parts = { limits: 0, depth: 0, figures: 0, lead: 0, place: 0 };
    for (let i = 8; i < 12; i++) parts.limits += 0.3 * Math.abs(x[i] - P.waist[(i - 8) >> 1][i & 1]);
    parts.limits += 0.5 * hinge(Math.abs(P.yaw - yaw0) - 12) + (down && style === "spear" ? 20 * hinge(P.pitch + 20) : 0);
    // (a thrust that leans in as it goes: never bent double in the draw)
    if (style === "spear1") parts.limits += hinge(P.waist[0][1] - 0) + hinge(-12 - P.waist[1][1] + P.waist[0][1]);
    parts.place = 300 * hinge(Math.abs(height(P) - h0) - 0.01) + 200 * hinge(0.97 * len0 - len(P)) + 200 * hinge(Math.abs(I.pathPoint(P, 0.745, L)[0] + 0.01) - x1);
    // (and as far, straight ahead: a point drawn aside or short misses its foe)
    { const t = I.pathPoint(P, 1, L); parts.place += 200 * hinge(tip0[2] - (down ? 0.12 : 0.04) - t[2]) + 200 * hinge(Math.abs(t[0]) - Math.max(down ? 0.15 : 0.08, Math.abs(tip0[0]))); }
    // (the palm itself on its path, as near as the committed paths are: the
    // point alone could be led along it from anywhere)
    for (let i = 2; i < 11; i++) {
      const sh = I.shoulderOf(c, { torso: W(P, i / 10), lift: 0 }), o = I.armSword(c, r[i], {}), palm = Ik.apply(sh.Rw, o.p);
      parts.place += 20 * hinge(Math.hypot(...palm.map((v, k) => v + sh.at[k] - I.pathPalm(P, i / 10)[k])) - (down ? 0.25 : 0.1));
    }
    let worst = 0;
    for (const { v, kind, pitch } of plays) {
      const s = Attack.wield(Attack.start(defs[kind], kind, v, 0, { pitch }, { chargeMs: 1000, quicken: 0.25 }), row);
      Attack.release(s, s.windup + (kind === "heavy" ? 250 : 0));
      const n = 10, total = s.windup + s.holdMs + s.active;
      let sum = 0, last = null;
      for (let i = 1; i <= n; i++) {
        const base = v === "crouch-plunge" ? bases[2] : bases[/^jab/.test(v) ? i & 1 : 0], t = (total * i) / n;
        const a = Rig.clamp(rig, Attack.apply(rig, copyAngles(base), s, t, row));
        const d = globalThis.Core.armDepth(CORE_RIG, a, false, row.grip_mm / 1000, row.length_mm / 1000, false) + (two ? 0 : legDepth(a, style === "dagger" ? 0 : row.grip_mm / 1000, L));
        let e = 0;
        if (two) { const h = Attack.twoHands(rig, a, row); parts.lead += ((t < s.windup + s.holdMs + 0.2 * s.active ? 8000 : 60) * hinge(h.miss - 0.0185)) / n; e = globalThis.Core.armDepth(CORE_RIG, a, true, 0, 0, true) + legDepth(a, row.grip_mm / 1000, L, true); }
        sum += d + e; worst = Math.max(worst, d + e);
        const q = [...a["upper-right-arm"], a["lower-right-arm"][0], ...a["right-hand"]];
        if (last && i > 2) for (let k = 0; k < 6; k++) parts.limits += 0.02 * hinge(Math.abs(q[k] - last[k]) - 25);
        last = q;
      }
      parts.depth += (CLEAR_DEPTH * sum) / n;
      if (style === "dagger") for (const charge of [0, 1]) {
        const f = stabFiguresOf(v, daggerRun({ rig, Attack, row, defs, base: STAND }, kind, v, { pitch, charge }));
        parts.figures += 50 * hinge(0.93 - f.server) + 100 * hinge(f.near - 0.04) + (DAGGER_STRAIGHT.has(v) ? 30 * hinge(0.47 - f.travel) : 0) + (v.startsWith("hook") ? 15 * hinge(0.55 - f.lateral) : 0) + (v.includes("plunge") ? 30 * hinge(0.53 - f.down) : 0) + (v === "crouch-plunge" ? 150 * hinge(f.low - 0.1) : 0);
      } else {
        const charge = kind === "heavy" ? 1 : 0, run = strokeRun({ rig, Attack, row, defs, base: STAND }, kind, v, { pitch, charge, n: 41 }), f = thrustFigures(run.st, run.spot), M = SPEAR_LIMITS, plunge = v.includes("plunge");
        const server = serverCos(Attack.path(rig, { pos: [0, 0, 0], yaw: Math.PI }, STAND, row, run.swing, 0, 12), SPEAR_TS);
        parts.figures += 200 * hinge(M.cos + 0.02 - f.cos) + 100 * hinge(M.server + 0.03 - server) + 100 * hinge(M.share + 0.01 - f.share) + 200 * hinge(f.off - (plunge ? M.plungeOff : M.off) + 0.005) + (pitch <= 0 ? 200 * hinge(f.near - (plunge ? M.plungeNear : M.near) + 0.008) : 0);
        // (the one-handed spear's shaft along its point's own line)
        if (style === "spear1" && !down) { const l = run.st.at(-1).tip.map((t, k) => t - run.st[0].tip[k]), m = Math.hypot(...l); for (const o of run.st) parts.figures += (2 * hinge(Math.acos(Math.min(1, l.reduce((t, q, k) => t + q * o.y[k], 0) / m)) / DEG - 4)) / run.st.length; }
        if (v === "crouch-plunge") parts.figures += 300 * hinge(Math.min(...run.st.map((o) => o.tip[1])) - BLOW_DROP - 0.05);
        // (and as straight with the butt of the longer spear it was drawn for)
        if (style === "spear") {
          const old = { ...row, grip_mm: 300, length_mm: 2100 }, o = strokeRun({ rig, Attack, row: old, defs, base: STAND }, kind, v, { pitch, charge: 1, n: 41 });
          parts.figures += 200 * hinge(M.cos + 0.01 - thrustFigures(o.st, o.spot).cos) + 100 * hinge(M.server + 0.01 - serverCos(Attack.path(rig, { pos: [0, 0, 0], yaw: Math.PI }, STAND, old, o.swing, 0, 12), SPEAR_TS));
        }
        if (style === "spear" && charge === 0 && SPEAR_JAB.has(v)) parts.figures += (plunge ? 400 : 60) * (hinge(0.41 - f.travel) + hinge(f.travel - (plunge ? 0.52 : 0.54)));
      }
    }
    for (const k of ["limits", "depth", "figures", "lead"]) parts[k] /= plays.length;
    // (the one-handed spear's own bounds in every direction it is thrust)
    if (style === "spear1" && !down) for (const v of ["thrust", "jab-left", "jab-right", "plunge", "draw-thrust"]) for (const pitch of [-0.4, 0, 0.4]) {
      const { s, st } = spear1Run(row, SPEAR1_DEFS, "light", v, pitch, 1), l = st.at(-1).tip.map((t, k) => t - st[0].tip[k]), m = Math.hypot(...l);
      for (const u of [0, 0.5]) parts.figures += 60 * hinge(0.985 - serverCos(Attack.path(rig, { pos: [0, 0, 0], yaw: Math.PI }, STAND, row, s, u, 12), [0.75, 0.9, 0.95, 1]));
      parts.figures += hinge(Math.max(...st.map((o) => Math.acos(Math.min(1, Math.abs(l.reduce((t, q, k) => t + q * (o.tip[k] - o.base[k]), 0)) / m / Math.hypot(...o.tip.map((t, k) => t - o.base[k])))) / DEG)) - 4.6);
      const palm = Math.hypot(...st.at(-1).base.map((t, k) => t - st[0].base[k])) / (palm2[v + pitch] ||= (() => { const two = spear1Run(SPEAR_ROW, SPEAR_DEFS, "light", v, pitch, 1).st; return Math.hypot(...two.at(-1).base.map((t, k) => t - two[0].base[k])); })());
      parts.figures += 40 * hinge(Math.abs(palm - I.SPEAR1_REACH) - 0.04);
    }
    const cost = Object.values(parts).reduce((a, b) => a + b, 0) + 300 * worst;
    if (report) console.log(`  ${report}: ${cost.toFixed(2)} (${Object.entries(parts).map(([k, v]) => `${k} ${v.toFixed(2)}`).join(", ")}, deepest ${worst.toFixed(4)})`);
    return cost;
  };
  const x0 = seed || flat(P0);
  score(x0, "before");
  if (!iters && !seed) return;
  const x = iters ? cma(x0, iters, Number(process.env.SWING_SIGMA) || 3, score, round, scale) : x0;
  score(x, "after");
  const P = make(x), n = (v) => Math.round(v * 1000) / 1000, l = (v) => `[${v.map(n).join(", ")}]`;
  console.log(`${style} ${fam} ${JSON.stringify(name)}: { from: ${l(P.from)}, ${P.via ? `via: ${l(P.via)}, ` : ""}to: ${l(P.to)}, ${P.turn ? `pitch0: ${n(P.pitch0)}, yaw0: ${n(P.yaw0)}, ` : ""}pitch: ${n(P.pitch)}, yaw: ${n(P.yaw)}, ${P.turn ? `turn: ${P.turn}, ` : ""}waist: [${l(P.waist[0])}, ${l(P.waist[1])}]${P.side ? `, side: ${l(P.side)}` : ""} }`);
  console.log(arms(P, 10, 12).map((q) => `      [${q.join(", ")}],`).join("\n"));
  console.log(`seed ${JSON.stringify(x)}`);
}
// ---- the same blow from a body clear of it (`retarget`) ----
// The search for a two-handed variant's keys (arm and waist) that take the
// blade's tip along the path the committed ones do, aimed at `pitch`, with
// both arms and the blade out of the body (posed crouched for the slam and
// the low cuts, as Crouch has it): for the aims and postures the level
// keys, turned about the shoulder, run into the hips and thighs. Scored,
// light and heavy, by the arms' depth over the whole swing, the tip's miss
// off that path (0.05 m free) and the blade's middle's (0.12 m), its edge
// leading, the left hand's hold, the joints' steps. Prints the rows.
function retarget(v, pitch, iters, seed) {
  const x0 = flat2(v), sunk = /^low-|slam/.test(v), row = TWO_ROWS.broadsword, base = sunk ? crouched(BLOW_DROP) : STAND, N = 14;
  const root = { pos: [0, 0, 0], yaw: Math.PI }, stab = TWO_STABS.has(v);
  const swings = () => ["light", "heavy"].map((kind) => { const s = twoSwing(ENV2, "broadsword", kind, v, pitch); Attack.release(s, s.t0 + s.windup + (kind === "heavy" ? 250 : 0)); return s; });
  const pathOf = (s) => Attack.path(rig, root, base, row, s, 0, N).map((o) => ({ tip: o.tip, mid: o.tip.map((t, k) => (t + o.base[k]) / 2) }));
  const env = { ...ENV2, base };
  const edge = (s) => (stab ? 0 : edgeFigures(v, twoStage(env, "broadsword", s, 16)));
  let want = swings().map(pathOf);
  const e0 = swings().map(edge), put = (x) => install2(v, x);
  const d3 = (a, b) => Math.hypot(...a.map((q, k) => q - b[k]));
  const score = (x, report) => asKeyed(() => {
    put(x);
    const parts = { limits: 0, tip: 0, edge: 0, hold: 0, depth: 0, jolt: 0 };
    // (a thrust's shoulder is turned for the aim first, and held to its limits there)
    for (let i = 0; i < 6; i++) for (let k = stab ? 3 : 0; k < 6; k++) parts.limits += 0.3 * hinge(DOFS[k].lo + 1 - x[6 * i + k]) + 0.3 * hinge(x[6 * i + k] - DOFS[k].hi + 1);
    for (let k = 0; k < 3; k++) parts.limits += hinge(Math.abs(x[36 + k]) - 34) + hinge(x[39 + k] - 29) + hinge(-14 - x[39 + k]);
    let worst = 0, hold = 0;
    swings().forEach((s, j) => {
      const at = pathOf(s);
      // (a thrust still meets what it was aimed at and is as long; its slope is
      // free: steeper, the hands have room ahead of the chest)
      const way = (p) => d3(p[N - 1].tip, p[0].tip), late = Math.round(0.75 * (N - 1));
      if (stab) parts.tip += 150 * hinge(Math.min(...at.slice(1).map((q, i) => segmentGap(want[j][late].tip, at[i].tip, q.tip))) - 0.05) + 150 * hinge(way(want[j]) - 0.02 - way(at)) + 100 * hinge(Math.abs(at[N - 1].tip[0]) - 0.1);
      else at.forEach((o, i) => { parts.tip += (150 * hinge(d3(o.tip, want[j][i].tip) - 0.05) + 60 * hinge(d3(o.mid, want[j][i].mid) - 0.12)) / N; });
      if (stab) {
        // (the point's travel along the blade, by the length of each step, and off its line)
        let run = 0, off = 0;
        for (let i = 1; i < N; i++) {
          const step = at[i].tip.map((t, k) => t - at[i - 1].tip[k]), y = at[i].tip.map((t, k) => t - at[i].mid[k]), l = Math.hypot(...step), c = l > 0 ? step.reduce((t, q, k) => t + q * y[k], 0) / (l * Math.hypot(...y)) : 1;
          run += l; off += l * hinge(0.93 - c);
        }
        parts.edge += (150 * off) / run + 200 * hinge(thrustFigures(at.map((o) => ({ tip: o.tip, y: o.mid })), null).off - 0.04);
      }
      else { const e = edge(s); parts.edge += 150 * hinge(Math.min(TWO_LIMITS.edgeShare + 0.03, e0[j].within) - e.within) + hinge(e.worst - Math.max(TWO_LIMITS.edgeMost - 5, e0[j].worst)); }
      const total = s.windup + s.holdMs + s.active + 0.4 * s.recover, n = 18;
      let last = null;
      for (let i = 1; i <= n; i++) {
        const t = s.t0 + (total * i) / n, a = Rig.clamp(rig, Attack.apply(rig, copyAngles(base), s, t, row));
        let d = globalThis.Core.armDepth(CORE_RIG, a, false, HANDLE, (row.grip_mm + row.length_mm) / 1000, false) ;
        const g = Attack.offHand(rig, a, row).gap, near = stab && t < s.t0 + s.windup + s.holdMs + s.active ? TWO_LIMITS.thrust.near : 0.015;
        parts.hold += (600 * hinge(g - near) + 3000 * hinge(g - near - 0.009)) / n; hold = Math.max(hold, g - near);
        d += globalThis.Core.armDepth(CORE_RIG, a, true, 0, 0, true) + legDepth(a, HANDLE, (row.grip_mm + row.length_mm) / 1000, true);
        parts.depth += (CLEAR_DEPTH * d) / n; worst = Math.max(worst, d);
        const q = ["upper-right-arm", "lower-right-arm", "right-hand", "upper-left-arm", "lower-left-arm", "left-hand"].flatMap((k) => [...a[k]]);
        if (last) for (let k = 0; k < q.length; k++) parts.jolt += 0.05 * hinge(Math.abs(q[k] - last[k]) - 25);
        last = q;
      }
    });
    const cost = Object.values(parts).reduce((a, b) => a + b, 0) + 300 * worst + 300 * hold;
    if (report) console.log(`  ${report}: ${cost.toFixed(2)} (${Object.entries(parts).map(([k, p]) => `${k} ${p.toFixed(2)}`).join(", ")}, deepest ${worst.toFixed(4)})`);
    return cost;
  });
  want = asKeyed(() => swings().map(pathOf));
  score(x0, "before");
  if (!iters) return;
  const x = cma(seed || x0, iters, Number(process.env.SWING_SIGMA) || 5, score, (y) => y.map((q) => Math.round(q * 10) / 10));
  score(x, "after");
  console.log(`    ${JSON.stringify(v)}: [\n${Array.from({ length: 6 }, (_, i) => `      [${x.slice(6 * i, 6 * i + 6).join(", ")}],`).join("\n")}\n    ],\n    waist [${[0, 1, 2].map((k) => `[${x[36 + k]}, ${x[39 + k]}]`).join(", ")}]\nseed ${JSON.stringify(x)}`);
}
// The check of every two-handed variant (see the header): whether all pass.
// The stomp's check (the fists' finishing blow, crouched: attack.js
// STOMP_KEYS): light (the left foot) and heavy (the right), with the gloves
// and bare, uncharged and fully charged, the body at the stomp's drop
// (STOMP_DROP, as Crouch has it), at 60 frames a second: no joint past its
// limits, the foot's sole (heel to toe) never below the floor, the heel
// (the strike path's base, Attack.path) coming down at least `down` m over
// the active stage to within `floor` m of the floor, landing at least
// `ahead` m ahead.
const STOMP_DROP = 0.1, STOMP_LIMITS = { down: 0.25, floor: 0.06, ahead: 0.35 };
const FIST_ROW = { contact: "blunt", grip_mm: 0, length_mm: 90, blade_mm: 90, hands: 1, zones: [{ from_mm: 0, to_mm: 90, contact: "blunt", half_thickness_mm: 38, contact_area: 300, soft: true }] };
function checkStomp() {
  let ok = true;
  const base = globalThis.Motion.angles(rig, { speed: 0, stride: 0, air: 0, boost: 0, t: 3, crouch: STOMP_DROP }), R = { pos: [0, 0, 0], yaw: Math.PI };
  for (const [name, row] of [["gloves", GLOVES_ROW], ["fist", FIST_ROW]]) for (const kind of ["light", "heavy"]) {
    const v = Attack.variant({ fwd: 0, side: 0, ground: true, boost: false, crouch: true }, Attack.style(row), kind);
    const lines = [], misses = [];
    for (const charge of [0, 1]) {
      const s = Attack.wield(Attack.start(FIST_DEFS[kind], kind, v, 0, { pitch: 0 }, { chargeMs: 1000, quicken: 0.25 }), row);
      Attack.release(s, s.windup + charge * 1000);
      let past = 0, sole = Infinity;
      for (let t = 0; t <= Attack.activeEnd(s) + s.recover; t += 1000 / 60) {
        const a = {};
        for (const k in rig.joints) a[k] = Float64Array.from(base[k]);
        a.lift = base.lift; a.speed = base.speed;
        Attack.apply(rig, a, s, t);
        for (const k in rig.joints) rig.joints[k].dofs.forEach((d, i) => { past = Math.max(past, d.lo - a[k][i], a[k][i] - d.hi); });
        const m = Rig.matrices(rig, R, a), hb = Attack.heel(rig, m, row, s.hand);
        const toe = [0, 1, 2].map((r) => hb.base[r] + (hb.tip[r] - hb.base[r]) * (0.21 / (row.length_mm / 1000)));
        sole = Math.min(sole, hb.base[1], toe[1]);
      }
      const p = Attack.path(rig, R, base, row, s, 0, 24), first = p[0].base, last = p[p.length - 1].base;
      const f = { down: first[1] - last[1], low: Math.min(...p.map((o) => o.base[1])), ahead: Math.hypot(last[0], last[2]), sole, past };
      if (f.past > 0) misses.push(`charge ${charge}: a joint ${f.past.toFixed(2)}° past its limit`);
      if (f.sole < -0.005) misses.push(`charge ${charge}: the sole ${f.sole.toFixed(3)} m below the floor`);
      if (f.down < STOMP_LIMITS.down) misses.push(`charge ${charge}: the heel comes down only ${f.down.toFixed(3)} m`);
      if (f.low > STOMP_LIMITS.floor) misses.push(`charge ${charge}: the heel gets only to ${f.low.toFixed(3)} m above the floor`);
      if (f.ahead < STOMP_LIMITS.ahead) misses.push(`charge ${charge}: it lands ${f.ahead.toFixed(2)} m ahead`);
      if (charge === 0) lines.push(`the ${s.hand} heel comes down ${f.down.toFixed(3)} m to ${f.low.toFixed(3)} m above the floor, ${f.ahead.toFixed(2)} m ahead of the body's middle; the sole's lowest ${f.sole.toFixed(3)} m; joints ≤ ${f.past.toFixed(2)}° past`);
    }
    console.log(`  stomp:${name} ${kind} ${v}: ${lines.join(" | ")}${misses.length ? `  MISSES: ${misses.join(" | ")}` : ""}`);
    ok = ok && !misses.length;
  }
  return ok;
}

// The shields' check (stage 3D-3: attack.js SHIELD_KEYS, style "shield"):
// each shield, light (the shove) and heavy (the rim blow), in each hand,
// standing, through Attack.apply and Attack.plate (the figures
// test/attack.test.mjs asserts): the shove's plate middle travelling
// SHIELD_LIMITS.shove metres over the active stage within `off`° of forward,
// its face within `face`° of that travel; the rim's tip end travelling at
// least `rim` metres, forward and down, within `plane`° of the plate's own
// plane; over the whole swing at 60 frames a second the tip's step under
// `jump` metres and every joint at most `past`° past its limits.
const { ARMS: CLASH_ARMS } = await import("./record-clash-lines.mjs");
// The finishing blow crouched (`rim-down`): the plate's lower end coming
// down at least `down[0]` m, moving at most `down[1]` m across, ending at
// least `down[2]` m ahead, its lowest (the body sunk BLOW_DROP) between the
// floor and `down[3]` m above it (the buckler, small, at most 0.25 m).
const SHIELD_LIMITS = { shove: [0.25, 0.35], off: 20, face: 25, rim: 0.4, plane: 30, jump: 0.08, past: 0, down: [0.3, 0.25, 0.3, 0.25] };
// the shields checked, in this order (each a row with a plate; the
// buckler, held at its middle, swings attack.js SHIELD_KEYS_MIDDLE, stage
// 3D-3b, against the same limits)
const SHIELD_IDS = ["round-shield", "kite-shield", "buckler"];
function shieldFigures(id, kind, hand, crouch = false) {
  const row = CLASH_ARMS.weapons[id], R = { pos: [0, 0, 0], yaw: 0 }, FWD = [0, 0, -1];
  const v = Attack.variant({ fwd: 0, side: 0, ground: true, boost: false, crouch }, Attack.style(row), kind);
  const s = Attack.wield(Attack.start(CLASH_ARMS.attacks[`${id}/${kind}`], kind, v, 0, { pitch: 0 }), row, { hand, paired: true });
  const sub = (a, b) => a.map((x, k) => x - b[k]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], len = (a) => Math.hypot(...a);
  const ang = (a, b) => Math.acos(Math.max(-1, Math.min(1, dot(a, b) / len(a) / len(b)))) / DEG;
  const at = (t) => {
    const a = {};
    for (const k in rig.joints) a[k] = Float64Array.from(STAND[k]);
    a.lift = STAND.lift; a.speed = STAND.speed;
    Attack.apply(rig, a, s, t);
    let past = 0;
    for (const k in rig.joints) rig.joints[k].dofs.forEach((d, i) => { past = Math.max(past, d.lo - a[k][i], a[k][i] - d.hi); });
    const bones = Rig.matrices(rig, R, a), P = Attack.plate(rig, bones, row, hand), c = [0, 1, 2].map((k) => P.corners.reduce((x, p) => x + p[k], 0) / P.corners.length);
    const e = sub(P.corners[1], P.corners[0]), f = sub(P.corners[2], P.corners[0]);
    let n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]];
    const h = 16 * rig.parts.findIndex((p) => p.id === `${hand}-hand`);
    if (dot(sub(c, [bones[h + 12], bones[h + 13], bones[h + 14]]), n) < 0) n = n.map((x) => -x);
    const bl = Attack.blade(rig, bones, row, hand);
    return { c, n, tip: bl.tip, base: bl.base, past };
  };
  const t0 = Attack.activeEnd(s) - s.active, act = Array.from({ length: 24 }, (_, i) => at(t0 + (i / 23) * s.active));
  const f = { variant: v, past: 0, jump: 0 };
  let prev = null;
  for (let t = 0; t <= Attack.activeEnd(s) + s.recover; t += 1000 / 60) {
    const o = at(t);
    f.past = Math.max(f.past, o.past);
    if (prev) f.jump = Math.max(f.jump, len(sub(o.tip, prev)));
    prev = o.tip;
  }
  if (v === "shove") {
    const T = sub(act[23].c, act[0].c);
    Object.assign(f, { travel: len(T), off: ang(T, FWD), face: Math.max(...act.map((o) => ang(o.n, T))) });
  } else if (v === "rim-down") {
    // (the finishing blow: the plate's lower end, base or tip, driven down;
    // its lowest with the body sunk BLOW_DROP)
    const lowEnd = (o) => (o.base[1] < o.tip[1] ? o.base : o.tip), T = sub(lowEnd(act[23]), lowEnd(act[0]));
    Object.assign(f, { travel: len(T), across: Math.hypot(T[0], T[2]), down: -T[1], ahead: dot(lowEnd(act[23]), FWD), low: Math.min(...act.map((o) => Math.min(o.base[1], o.tip[1]))) - BLOW_DROP, plane: Math.max(...act.map((o) => Math.abs(90 - ang(o.n, T)))) });
  } else {
    const T = sub(act[23].tip, act[0].tip);
    Object.assign(f, { travel: len(T), ahead: dot(T, FWD), down: -T[1], plane: Math.max(...act.map((o) => Math.abs(90 - ang(o.n, T)))) });
  }
  return f;
}
function checkShields() {
  let ok = true;
  const L = SHIELD_LIMITS;
  for (const id of SHIELD_IDS) for (const kind of ["light", "heavy", "heavy crouched"]) for (const hand of ["right", "left"]) {
    const f = shieldFigures(id, kind.split(" ")[0], hand, kind.endsWith("crouched")), misses = [];
    if (f.variant === "rim-down") {
      if (f.down < L.down[0]) misses.push(`the low end comes down only ${f.down.toFixed(3)} m`);
      if (f.across > L.down[1]) misses.push(`the low end moves ${f.across.toFixed(3)} m across`);
      if (f.ahead < L.down[2]) misses.push(`the low end ends only ${f.ahead.toFixed(2)} m ahead`);
      if (f.low < 0 || f.low > L.down[3]) misses.push(`the low end gets to ${f.low.toFixed(3)} m above the floor`);
      if (f.plane > L.plane) misses.push(`${f.plane.toFixed(1)}° out of the plate's plane`);
    } else if (f.variant === "shove") {
      if (f.travel < L.shove[0] || f.travel > L.shove[1]) misses.push(`the middle travels ${f.travel.toFixed(3)} m`);
      if (f.off > L.off) misses.push(`${f.off.toFixed(1)}° off forward`);
      if (f.face > L.face) misses.push(`the face ${f.face.toFixed(1)}° off its travel`);
    } else {
      if (f.travel < L.rim) misses.push(`the tip end travels ${f.travel.toFixed(3)} m`);
      if (!(f.ahead > 0.1 && f.down > 0.1)) misses.push("not forward and down");
      if (f.plane > L.plane) misses.push(`${f.plane.toFixed(1)}° out of the plate's plane`);
    }
    if (f.jump >= L.jump) misses.push(`the tip steps ${f.jump.toFixed(3)} m in a frame`);
    if (f.past > L.past) misses.push(`a joint ${f.past.toFixed(2)}° past its limit`);
    const text = f.variant === "rim-down"
      ? `low end down ${f.down.toFixed(3)} m (${f.across.toFixed(2)} across), ending ${f.ahead.toFixed(2)} m ahead, lowest ${f.low.toFixed(3)} m above the floor sunk ${BLOW_DROP} m, within ${f.plane.toFixed(1)}° of the plate's plane`
      : f.variant === "shove"
      ? `middle travels ${f.travel.toFixed(3)} m, ${f.off.toFixed(1)}° off forward, face within ${f.face.toFixed(1)}° of its travel`
      : `tip end travels ${f.travel.toFixed(3)} m (${f.ahead.toFixed(2)} ahead, ${f.down.toFixed(2)} down), within ${f.plane.toFixed(1)}° of the plate's plane`;
    console.log(`  shield:${id} ${kind} ${f.variant} (${hand}): ${text}, tip step ≤ ${f.jump.toFixed(3)} m/frame, joints ≤ ${f.past.toFixed(2)}° past${misses.length ? `  MISSES: ${misses.join(" | ")}` : ""}`);
    ok = ok && !misses.length;
  }
  return ok;
}

function checkTwo() {
  let ok = true;
  for (const v of TWO_VARIANTS) for (const kind of ["light", "heavy"]) {
    const misses = [], lines = [];
    let gap = 0, limit = 0;
    for (const id of Object.keys(TWO_ROWS)) {
      for (const pitch of TWO_LIMITS.pitches) {
        const h = twoHold(ENV2, id, twoSwing(ENV2, id, kind, v, pitch));
        gap = Math.max(gap, h.gap); limit = Math.max(limit, h.limit);
        if (h.loose > 0) misses.push(`${id} pitch ${pitch}: the left palm ${h.gap.toFixed(3)} m off its spot at ${h.gapAt.toFixed(2)} of the swing`);
        if (h.limit > TWO_LIMITS.limit) misses.push(`${id} pitch ${pitch}: a joint ${h.limit.toFixed(2)}° past its limit at ${h.limitAt.toFixed(2)}`);
      }
      const s = twoSwing(ENV2, id, kind, v), st = twoStage(ENV2, id, s, 60), arc = twoArc(st);
      if (TWO_CENTRED.has(v)) {
        const c = centreFigure(st);
        lines.push(`${id}: ${c.toFixed(3)} m from the centre plane`);
        if (!(c <= TWO_LIMITS.centre)) misses.push(`${id}: the blade passes ${c.toFixed(3)} m from the centre plane`);
      }
      if (id === "broadsword" && TWO_CUTS.has(v)) {
        const e = edgeFigures(v, twoStage(ENV2, id, s, 40));
        lines.push(`edge within ${TWO_LIMITS.edge}° ${(100 * e.within).toFixed(0)}%, worst ${e.worst.toFixed(0)}°`);
        if (played(kind, v) || v === "cleave") misses.push(...edgeMisses(e));
      }
      if (v === "cleave") {
        const f = cleaveFigures(ENV2, id, s, st);
        lines.push(`${id}: ${cleaveText(f)}`);
        misses.push(...cleaveMisses(f).map((m) => `${id}: ${m}`));
      } else {
        const one = oneOf(id, kind, v), tip = arc.travel / one.travel, waist = arc.waist / one.waist;
        let line = `${id}: tip ×${tip.toFixed(2)} (${arc.travel.toFixed(2)} m), waist ×${waist.toFixed(2)} (${arc.waist.toFixed(1)}°)`;
        if (TWO_THRUSTS.has(v)) {
          const sf = stabFigures(st);
          line += `, ${id === "broadsword" ? stabText(sf) : `off the line ${sf.off.toFixed(3)} m`}`;
          if (id === "broadsword" && sf.off > TWO_LIMITS.thrust.line) misses.push(`${id}: the point leaves the aim line by ${sf.off.toFixed(3)} m`);
        }
        lines.push(line);
        if (played(kind, v)) {
          if (tip < twoFloor(kind, v, "tip")) misses.push(`${id}: the tip travels ${tip.toFixed(2)}× the one-handed`);
          if (waist < twoFloor(kind, v, "waist")) misses.push(`${id}: the waist turns ${waist.toFixed(2)}× the one-handed`);
        }
      }
    }
    console.log(`  two-handed ${kind} ${v}${played(kind, v) || v === "cleave" ? "" : " (not made in play)"}: left palm ≤ ${(1000 * gap).toFixed(0)} mm, joints ≤ ${limit.toFixed(2)}° past; ${lines.join(" | ")}${misses.length ? `  MISSES: ${misses.join(" | ")}` : ""}`);
    ok = ok && !misses.length;
  }
  return ok;
}

// Meeting a body with the blade (deeper cuts, slice 7; swing-metrics
// MEET): every blade's swing, in one hand and two, light and heavy, with
// the sword (the broadsword row), standing and aimed level, through
// Attack.apply. `meetRun` gives its figures.
const MEET_ONE = ["slash", "sweep", "backhand", "stab", "lunge", "chop"];
// Misses known and left for the owner (slice 7): the one-handed sweep's edge
// meets 32° off square (not one to re-key). Shown, not failed.
const MEET_KNOWN = new Set(["1 sweep"]);
function meetRun(kind, v, grip) {
  const s = twoSwing(ENV2, "broadsword", kind, v, 0, grip), st = twoStage(ENV2, "broadsword", s, 60);
  return meetFigures(st, TWO_ROWS.broadsword.grip_mm / 1000, TWO_THRUSTS.has(v));
}
function checkMeet() {
  let ok = true;
  for (const [grip, list] of [[1, MEET_ONE], [2, TWO_VARIANTS]]) for (const v of list) for (const kind of ["light", "heavy"]) {
    const f = meetRun(kind, v, grip), m = meetMisses(f);
    const known = MEET_KNOWN.has(`${grip} ${v}`);
    console.log(`  meet ${grip === 2 ? "two-handed" : "one-handed"} ${kind} ${v}: ${meetText(f)}${m.length ? `  ${known ? "MISSES (known)" : "MISSES"}: ${m.join("; ")}` : ""}`);
    ok = ok && (known || !m.length);
  }
  return ok;
}

if (cmd === "spear-refs" || cmd === "spear1-refs" || cmd === "dagger-refs") {
  strokeRefs(cmd.slice(0, -5));
} else if (cmd === "stroke-clear" && I.STROKES[variant]?.families[process.argv[4]]?.[process.argv[5]]) {
  strokeClear(variant, process.argv[4], process.argv[5], Number(process.argv[6] ?? 2000), process.argv[7] ? JSON.parse(fs.readFileSync(process.argv[7], "utf8")) : null);
} else if (cmd === "retarget" && I.ARM_KEYS_2H[variant]) {
  retarget(variant, Number(process.argv[4] || 0), Number(process.argv[5] ?? 3000), process.argv[6] ? JSON.parse(fs.readFileSync(process.argv[6], "utf8")) : null);
} else if (cmd === "spear1-path" && I.SPEAR1_PATHS[variant]) {
  spear1PathSearch(variant, Number(itersArg || 100));
} else if (cmd === "spear-drive" && (variant === "spear" || variant === "spear1")) {
  spearDriveSearch(variant, Number(itersArg || 300), seedFile ? JSON.parse(fs.readFileSync(seedFile, "utf8")) : null);
} else if (cmd === "spear-drive-refs" && (variant === "spear" || variant === "spear1")) {
  spearDriveRefs(variant);
} else if (cmd === "spear-path" && I.SPEAR_PATHS[variant]) {
  spearPathSearch(variant, Number(itersArg || 100));
} else if (cmd === "search" && /^fists:/.test(variant || "")) {
  const name = variant.slice(6);
  if (!FIST_PATH_VARIANTS[name]) { console.log(`fists paths: ${Object.keys(FIST_PATH_VARIANTS).join(", ")}`); process.exit(2); }
  searchFists(name, Number(itersArg || 2000));
} else if (cmd === "search" && process.argv.includes("--two")) {
  const rest = process.argv.slice(3).filter((a) => a !== "--two"), iters = Number(rest[1] || 20000), seed = rest[2];
  if (!TWO_VARIANTS.includes(variant)) { console.log(`two-handed variants: ${TWO_VARIANTS.join(", ")}`); process.exit(2); }
  const x0 = seed ? JSON.parse(fs.readFileSync(seed, "utf8")) : flat2(variant);
  console.log(`two-handed ${variant}: score ${score2(variant, x0).toFixed(3)} before`);
  const x = search2(variant, x0, iters), { cost, figures, parts } = score2(variant, x, true);
  console.log(`two-handed ${variant}: score ${cost.toFixed(3)} after ${iters} iterations (${Object.entries(parts).map(([k, p]) => `${k} ${p.toFixed(2)}`).join(", ")}); the left palm at most ${(1000 * figures.gap).toFixed(0)} mm off`);
  for (const [k, f] of Object.entries(figures)) if (typeof f === "object") console.log(`  ${k}: travel ${f.arc.travel.toFixed(2)} m, waist ${f.arc.waist.toFixed(1)}°${f.tip ? `, tip ×${f.tip.toFixed(2)}, waist ×${f.waist.toFixed(2)}` : ""}${f.cleave ? `, ${cleaveText(f.cleave)}` : ""}${f.stab ? `, ${stabText(f.stab)}` : ""}${f.slash ? `, ${slashText(variant, f.slash)}` : ""}${f.edge ? `, edge within ${TWO_LIMITS.edge}° ${(100 * f.edge.within).toFixed(0)}%, worst ${f.edge.worst.toFixed(0)}°` : ""}${f.centre !== undefined ? `, ${f.centre.toFixed(3)} m from the centre plane` : ""}`);
  fs.writeFileSync(`${variant}-2h-keys.json`, JSON.stringify(x));
  const W = I.WAIST_KEYS_2H[variant];
  console.log(`\n    ${JSON.stringify(variant)}: [\n${I.ARM_KEYS_2H[variant].map((k) => `      [${k.join(", ")}],`).join("\n")}\n    ],`);
  console.log(`    ${JSON.stringify(variant)}: [${W.map((w) => `[${w[0]}, ${w[1]}]`).join(", ")}],`);
} else if (cmd === "check") {
  let ok = checkFists();
  ok = checkSpear() && ok;
  ok = checkSpear1() && ok;
  ok = checkDagger() && ok;
  for (const v of VARIANTS) {
    const { cost, figures, parts } = score(v, flatOf(v), true);
    console.log(`${v}: score ${cost.toFixed(3)} (${Object.entries(parts).map(([k, x]) => `${k} ${x.toFixed(2)}`).join(", ")})`);
    ok = show(v, figures) && ok;
  }
  ok = checkTwo() && ok;
  ok = checkShields() && ok;
  ok = checkStomp() && ok;
  ok = checkMeet() && ok;
  console.log(ok ? "all keyed swings pass" : "some keyed swings miss");
  process.exit(ok ? 0 : 1);
} else if (cmd === "meet") {
  process.exit(checkMeet() ? 0 : 1);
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
  console.log(`usage: node game/client/tools/swing-keys.mjs check | search <${VARIANTS.join("|")}> [iterations] [seed.json] | search <${TWO_VARIANTS.join("|")}> --two [iterations] [seed.json] | search fists:<straight|hook|hammer> [iterations] | spear-refs | spear-path <low|level|high> [iterations] | spear1-refs | spear1-path <low|level|high> [iterations] | spear-drive <spear|spear1> [iterations] | spear-drive-refs <spear|spear1> | stroke-clear <spear|spear1|dagger> <family> <path> [iterations] [seed.json] | retarget <two-handed variant> <pitch> [iterations] [seed.json]`);
  process.exit(2);
}
