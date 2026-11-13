// Searches the keyed swings' arm keys (attack.js ARM_KEYS, WAIST_KEYS)
// against the acceptance figures in tools/swing-metrics.mjs (the ones the
// client tests check), plus a few preferences the figures do not state.
//
//   node game/client/tools/swing-keys.mjs check
//     Each keyed swing (the sword's slash, sweep, backhand, stab, lunge; the
//     spear's spear:thrust, spear:lunge, spear:jab-left, spear:jab-right,
//     spear:draw-thrust, spear:plunge), light and heavy, measured from the
//     committed keys: its figures, and whether they pass. Exits 1 if any
//     does not.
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
// point runs at least 0.62 m. A spear's thrust (style "spear": the rear
// right hand at the end of the grip, the point the shaft's far end) scores
// its figures (swing-metrics.mjs thrustFigures) against its own aim line,
// the left hand on the shaft as Attack.twoHands solves it (what it misses
// by, and how far it slides back from its own place), and its heavy
// windup drawn back; and as the server judges the 12 samples a strike
// sends (swing-metrics serverCos). SWING_SIGMA (environment) sets the
// search's first step size (default 2): larger explores further from the
// seed. SWING_PITCHED=1 also scores a spear thrust aimed ±0.4 rad through
// Attack.path (slower).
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
  spearLines, SPEAR_LIMITS, SPEAR_VARIANTS, thrustFigures, thrustMisses, thrustText, serverCos,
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
// each style's weapon: the broadsword (grip 120 mm, blade 900 mm) and the
// spear (game/src/arms.rs: grip 300 mm, length 2100 mm)
// the spear's row as game/src/arms.rs seeds it (the one copy here)
const SPEAR_ROW = { grip_mm: 300, length_mm: 2100, blade_mm: 2100, hands: 2, zones: [{ from_mm: 0, to_mm: 1800, contact: "blunt" }, { from_mm: 1800, to_mm: 2100, contact: "piercing", pointed: true }] };
const WEAPON = { blade: { grip: 0.12, tip: 1.02 }, spear: { grip: SPEAR_ROW.grip_mm / 1000, tip: (SPEAR_ROW.grip_mm + SPEAR_ROW.length_mm) / 1000 } };
const DOFS = [...J.shoulder.dofs, ...J.elbow.dofs, ...J.wrist.dofs];
const VARIANTS = ["slash", "sweep", "backhand", "stab", "lunge", ...SPEAR_VARIANTS.map((v) => `spear:${v}`)];
// a variant's style, its own name, and its tables
const styleOf = (v) => (v.startsWith("spear:") ? "spear" : "blade");
const nameOf = (v) => v.replace(/^spear:/, "");
const keysOf = (v) => (styleOf(v) === "spear" ? I.SPEAR_KEYS : I.ARM_KEYS)[nameOf(v)];
const waistOf = (v) => (styleOf(v) === "spear" ? I.SPEAR_WAIST : I.WAIST_KEYS)[nameOf(v)];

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
// The spear's left hand at σ (Attack.twoHands on the rig standing upright,
// the waist and right arm as the keys have them): { slide, miss }.

const SPEAR_LINES = spearLines(Attack.spearSpot(SPEAR_ROW));
const SPEAR_DRAW = I.SPEAR_DRAW; // a heavy spear thrust's windup draws back to here
const UPRIGHT = Rig.zero(rig);
function leftHand(d, sig) {
  I.along(d.keys, (sig + I.ARM_SPAN) / (2 * I.ARM_SPAN), Q);
  I.keysAt({ a: [-1, 1], w: [-1, 1], waist: d.waist }, sig, W);
  const a = UPRIGHT;
  for (const j of ["upper-left-arm", "lower-left-arm", "left-hand", "left-fingers"]) a[j].fill(0); // (each solve from the same start)
  a.torso[0] = W[0]; a.torso[1] = W[1]; a.torso[2] = 0;
  a["upper-right-arm"][0] = Q[0]; a["upper-right-arm"][1] = Q[1]; a["upper-right-arm"][2] = Q[2];
  a["lower-right-arm"][0] = Q[3]; a["right-hand"][0] = Q[4]; a["right-hand"][1] = Q[5];
  return Attack.twoHands(rig, a, SPEAR_ROW);
}
// The server's least cosine for spear variant `v` with keys `x` (flat), a
// `kind` swing aimed at ±0.4 rad through Attack.path from contacts at u 0.25
// and 0.5 (where it is worst): the keys written into attack.js's tables
// for the call and put back after.
const PITCHED = !!process.env.SWING_PITCHED;
const STANDING = Rig.zero(rig), AT = { pos: [0, 0, 0], yaw: 0 };
const DEFS = { light: { windup_ms: 220, active_ms: 180, recover_ms: 300 }, heavy: { windup_ms: 460, active_ms: 220, recover_ms: 520 } };
function pitchedCos(v, x, kind) {
  const name = nameOf(v), keys = I.SPEAR_KEYS[name], waist = I.SPEAR_WAIST[name];
  const was = [keys.map((k) => k.slice()), waist.map((w) => w[0])];
  for (let i = 0; i < NK; i++) for (let k = 0; k < 6; k++) keys[i][k] = x[6 * i + k];
  for (let k = 0; k < 3; k++) waist[k][0] = x[6 * NK + k];
  let min = 1;
  for (const pitch of [0.4, -0.4]) {
    const s = Attack.wield(Attack.start(DEFS[kind], kind, name, 0, { pitch }), SPEAR_ROW);
    for (const u of [0.25, 0.5]) min = Math.min(min, serverCos(Attack.path(rig, AT, STANDING, SPEAR_ROW, s, u, 12)));
  }
  for (let i = 0; i < NK; i++) for (let k = 0; k < 6; k++) keys[i][k] = was[0][i][k];
  for (let k = 0; k < 3; k++) waist[k][0] = was[1][k];
  return min;
}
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
const SPEAR_STAGES = [["light", ...I.SPEAR_STAGES.light], ["heavy", ...I.SPEAR_STAGES.heavy]];

// The score (0 is as good as it gets) and, with `report`, the figures.
function score(v, x, report) {
  const d = decode(v, x), spear = styleOf(v) === "spear", stab = spear || v === "stab" || v === "lunge", figures = {};
  let cost = 0;
  const parts = {}, mark = (name) => { parts[name] = cost - Object.values(parts).reduce((a, b) => a + b, 0); };
  for (const [kind, lo, hi] of spear ? SPEAR_STAGES : STAGES) {
    const st = stage(d, lo, hi, stab ? 80 : 120);
    if (spear) {
      const L = SPEAR_LIMITS, plunge = nameOf(v) === "plunge", f = (figures[kind] = thrustFigures(st, SPEAR_LINES[nameOf(v)]));
      cost += 300 * hinge(f.off - ((plunge ? L.plungeOff : L.off) - 0.008)) + 80 * hinge(L.share + 0.015 - f.share) + 300 * hinge(L.cos + 0.03 - f.cos);
      // and as the server judges the samples a strike sends (12, from a
      // contact at u to the stage's end)
      f.server = 1;
      for (const u of [0, 0.25, 0.5, 0.75]) {
        const smp = [];
        for (let i = 0; i < 12; i++) { const o = poseAt(d, lo + (hi - lo) * (u + ((1 - u) * i) / 11)); smp.push({ base: o.base, tip: o.tip }); }
        f.server = Math.min(f.server, serverCos(smp));
      }
      cost += 300 * hinge(L.cos + 0.04 - f.server);
      // (with SWING_PITCHED, also through Attack.path aimed high and low,
      // the candidate's keys put in attack.js's own tables)
      if (PITCHED) {
        f.pitched = pitchedCos(v, x, kind);
        cost += 300 * hinge(L.cos + 0.02 - f.pitched);
      }
      cost += 80 * hinge(L.travel + 0.05 - f.travel) + 2 * hinge(0.65 - f.travel) + 40 * hinge(f.near - ((plunge ? L.plungeNear : L.near) - 0.02));
    } else if (stab) {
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
  // the spear's left hand: on the shaft, as Attack.twoHands puts it (its
  // own place ahead of the right hand, or slid back toward it), through
  // the windup and the hold (to σ -1, the light stage's start): what it misses the shaft by,
  // and a little for each centimetre it slides; in the active stage, a
  // little for each sample where it has had to let go
  if (spear) {
    for (let i = 0; i <= 26; i++) {
      const sig = SPEAR_DRAW + i * 0.1, h = leftHand(d, sig);
      if (sig <= SPEAR_STAGES[0][1] + 1e-9) cost += 200 * hinge(h.miss - 0.012) + 2 * h.slide;
      else cost += 0.3 * (h.reach ? 0 : 1);
    }
  }
  mark("left hand");
  // heavy: drawn back further along the path (and slashes follow through)
  const tip = (sig) => poseAt(d, sig).tip, mid = tip(0);
  const draw = dist(tip(spear ? SPEAR_DRAW : -1.4), mid) - dist(tip(-1), mid);
  cost += 10 * hinge((spear ? 0.1 : stab ? 0.22 : 0.32) - draw);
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
    for (const P of [o.grip, o.elbow, ...(spear ? [0.15, 0.4, 0.7, 1.0, 1.5, 2.0] : [0.15, 0.4, 0.7, 1.0]).map((t) => o.grip.map((v, k) => v + o.y[k] * t))]) {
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

const missesOf = (v, f) => (styleOf(v) === "spear" ? thrustMisses(nameOf(v), f) : v === "stab" || v === "lunge" ? stabMisses(f) : slashMisses(v, f));
const textOf = (v, f) => (styleOf(v) === "spear" ? thrustText(f) : v === "stab" || v === "lunge" ? stabText(f) : slashText(v, f));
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

if (cmd === "search" && /^fists:/.test(variant || "")) {
  const name = variant.slice(6);
  if (!FIST_PATH_VARIANTS[name]) { console.log(`fists paths: ${Object.keys(FIST_PATH_VARIANTS).join(", ")}`); process.exit(2); }
  searchFists(name, Number(itersArg || 2000));
} else if (cmd === "check") {
  let ok = checkFists();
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
  console.log(`usage: node game/client/tools/swing-keys.mjs check | search <${VARIANTS.join("|")}> [iterations] [seed.json] | search fists:<straight|hook|hammer> [iterations]`);
  process.exit(2);
}
