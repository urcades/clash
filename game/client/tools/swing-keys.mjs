// Searches the keyed swings' arm keys (attack.js ARM_KEYS, WAIST_KEYS)
// against the acceptance figures in tools/swing-metrics.mjs (the ones the
// client tests check), plus a few preferences the figures do not state.
//
//   node game/client/tools/swing-keys.mjs check
//     Each keyed swing (slash, sweep, backhand, stab, lunge), light and
//     heavy, measured from the committed keys: its figures, and whether
//     they pass. Exits 1 if any does not.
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
// point runs at least 0.62 m.
import fs from "node:fs";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { LIMITS, TARGET, segmentGap, slashFigures, slashMisses, slashText, stabFigures, stabMisses, stabText } from "./swing-metrics.mjs";

const client = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
globalThis.window = globalThis;
for (const f of ["mat.js", "rig.js", "ik.js", "motion.js", "attack.js"]) vm.runInThisContext(fs.readFileSync(path.join(client, f), "utf8"), { filename: f });
const { Rig, Ik, Attack } = globalThis;
const fixture = JSON.parse(fs.readFileSync(path.join(client, "../tests/fixtures/poses.json"), "utf8"));
const rig = Rig.build(fixture.anatomy, fixture.voxel_mm);
const I = Attack._internals, c = I.cache(rig), J = c.joint;
const DEG = Math.PI / 180, NK = 6, GRIP_M = 0.12, TIP_M = 1.02; // the broadsword: grip 120 mm, blade 900 mm
const DOFS = [...J.shoulder.dofs, ...J.elbow.dofs, ...J.wrist.dofs];
const VARIANTS = ["slash", "sweep", "backhand", "stab", "lunge"];
const sub = (a, b) => a.map((v, i) => v - b[i]), dist = (a, b) => Math.hypot(...sub(a, b));
const hinge = (x) => (x > 0 ? x : 0);

// A swing's parameters, flat: 36 arm angles, then the 3 waist twists.
const flatOf = (v) => [...I.ARM_KEYS[v].flat(), ...I.WAIST_KEYS[v].map((k) => k[0])];
function decode(v, x) {
  const keys = [], lean = I.WAIST_KEYS[v].map((k) => k[1]);
  for (let i = 0; i < NK; i++) keys.push(x.slice(6 * i, 6 * i + 6));
  return { keys, waist: [0, 1, 2].map((k) => [x[6 * NK + k], lean[k]]) };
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
    base: grip.map((v, k) => v + y[k] * GRIP_M), tip: grip.map((v, k) => v + y[k] * TIP_M),
    elbow: B(Ik.apply(Ik.rotation(J.shoulder, Q.slice(0, 3)), c.upper)).map((v, k) => v + sh.at[k]),
  };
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

// The score (0 is as good as it gets) and, with `report`, the figures.
function score(v, x, report) {
  const d = decode(v, x), stab = v === "stab" || v === "lunge", figures = {};
  let cost = 0;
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
  // heavy: drawn back further along the path (and slashes follow through)
  const tip = (sig) => poseAt(d, sig).tip, mid = tip(0);
  const draw = dist(tip(-1.4), mid) - dist(tip(-1), mid);
  cost += 10 * hinge((stab ? 0.22 : 0.32) - draw);
  if (!stab) {
    const e1 = tip(1.1), way = sub(e1, tip(1.05)), wl = Math.hypot(...way);
    cost += 10 * hinge(0.2 - Ik.dot(sub(tip(1.4), e1), way) / wl);
  }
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
  // limits, smoothness
  let lim = 0, smooth = 0;
  for (let i = 0; i < NK; i++) for (let k = 0; k < 6; k++) {
    const val = x[6 * i + k], dof = DOFS[k];
    lim += hinge(dof.lo + 3 - val) + hinge(val - dof.hi + 3);
    if (i > 0 && i < NK - 1) smooth += (x[6 * (i + 1) + k] - 2 * val + x[6 * (i - 1) + k]) ** 2;
  }
  for (let k = 0; k < 3; k++) lim += hinge(Math.abs(x[6 * NK + k]) - 32);
  cost += lim + 0.001 * smooth;
  return report ? { cost, figures } : cost;
}

function gauss() { let u = 0; while (!u) u = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * Math.random()); }
// (1+1)-ES: each step moves about a third of the parameters.
function search(v, x0, iters) {
  let x = x0.slice(), fx = score(v, x), sigma = 2;
  for (let it = 0; it < iters; it++) {
    const y = x.map((val) => (Math.random() < 0.3 ? val + sigma * gauss() : val));
    const fy = score(v, y);
    if (fy <= fx) { x = y; fx = fy; sigma = Math.min(20, sigma * 1.1); } else sigma = Math.max(0.05, sigma * 0.985);
  }
  return x.map((val) => Math.round(val * 10) / 10);
}

const show = (v, figures) => {
  for (const kind in figures) {
    const f = figures[kind], stab = v === "stab" || v === "lunge";
    const misses = stab ? stabMisses(f) : slashMisses(v, f);
    console.log(`  ${kind} ${v}: ${stab ? stabText(f) : slashText(v, f)}${misses.length ? `  MISSES: ${misses.join("; ")}` : ""}`);
  }
  return Object.values(figures).every((f) => ((v === "stab" || v === "lunge") ? stabMisses(f) : slashMisses(v, f)).length === 0);
};

const [cmd, variant, itersArg, seedFile] = process.argv.slice(2);
if (cmd === "check") {
  let ok = true;
  for (const v of VARIANTS) {
    const { cost, figures } = score(v, flatOf(v), true);
    console.log(`${v}: score ${cost.toFixed(3)}`);
    ok = show(v, figures) && ok;
  }
  console.log(ok ? "all keyed swings pass" : "some keyed swings miss");
  process.exit(ok ? 0 : 1);
} else if (cmd === "search" && VARIANTS.includes(variant)) {
  const x0 = seedFile ? JSON.parse(fs.readFileSync(seedFile, "utf8")) : flatOf(variant);
  console.log(`${variant}: score ${score(variant, x0).toFixed(3)} before`);
  const x = search(variant, x0, Number(itersArg || 40000)), { cost, figures } = score(variant, x, true);
  console.log(`${variant}: score ${cost.toFixed(3)} after`);
  show(variant, figures);
  fs.writeFileSync(`${variant}-keys.json`, JSON.stringify(x));
  const d = decode(variant, x);
  console.log(`\n    ${variant}: [\n${d.keys.map((k) => `      [${k.join(", ")}],`).join("\n")}\n    ],`);
  console.log(`    ${variant}: [${d.waist.map((w) => `[${w[0]}, ${w[1]}]`).join(", ")}],`);
} else {
  console.log("usage: node game/client/tools/swing-keys.mjs check | search <slash|sweep|backhand|stab|lunge> [iterations] [seed.json]");
  process.exit(2);
}
