// The swings' acceptance figures (task 13), shared by the tests
// (test/attack.test.mjs) and the key search (tools/swing-keys.mjs). Node
// only; the page never loads it.
//
// A swing's active stage is given as samples, in order, each in the body
// frame (x the body's left, y up, z its front, metres, from the root on
// the floor): { grip, base, tip, y (blade, unit), edge (unit), shoulder
// (the right shoulder), v (the tip's velocity, any scale) }. Measured
// standing, aimed level: the target is the aimed spot, 1.0 m ahead on the
// aim line, which looking level runs 1.3 m above the floor along the
// body's centre line.

export const TARGET = [0, 1.3, 1.0];

// The figures' limits: a slash's grip travels at least `travel` across (to
// within `centre` of the centre line), its blade turns at least `turn`°,
// where the blade is within `cutting` m of the target the point moves at
// most `along` of its speed along the blade and the edge is at least
// `edge` of the way it moves, the blade passes within `near` m of the
// target within `mid` of the middle of the stage; the diagonal's point
// starts `above` m above the target and right of it and ends `below` m
// under it and left of it. A stab's point stays within `off` m of the aim
// line, at least `share` of its motion along the blade, the grip starting
// at most `side` m out from the shoulder.
export const LIMITS = {
  travel: 0.45, centre: -0.06, turn: 110, cutting: 0.25, along: 0.35, edge: 0.8, near: 0.06, mid: 0.25, above: 0.35, below: 0.3,
  off: 0.05, share: 0.9, side: 0.25,
};

const sub = (a, b) => a.map((v, i) => v - b[i]);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
const angle = (a, b) => (Math.acos(Math.max(-1, Math.min(1, dot(unit(a), unit(b))))) * 180) / Math.PI;
// How far point `p` is from the segment a..b.
export function segmentGap(p, a, b) {
  const ab = sub(b, a), s = Math.max(0, Math.min(1, dot(sub(p, a), ab) / dot(ab, ab)));
  return Math.hypot(...sub(p, a.map((v, k) => v + ab[k] * s)));
}

// A slash's figures: travel (the grip's, + to the left), centre (the
// grip's x where it is nearest the centre line: the end, a backhand's
// start), turn (°), along and edge (worst, near the target), cutting (how
// many samples are near it), near (m) and nearAt (0..1 of the stage), and
// the point's first and last place.
export function slashFigures(variant, st) {
  const first = st[0], last = st[st.length - 1];
  const f = {
    travel: last.grip[0] - first.grip[0], centre: variant === "backhand" ? first.grip[0] : last.grip[0],
    turn: angle(first.y, last.y), along: 0, edge: 1, cutting: 0, near: Infinity, nearAt: 0, start: first.tip, end: last.tip,
  };
  st.forEach((o, i) => {
    const gap = segmentGap(TARGET, o.base, o.tip);
    if (gap < f.near) { f.near = gap; f.nearAt = i / (st.length - 1); }
    if (gap > LIMITS.cutting) return;
    f.cutting++;
    const v = unit(o.v);
    f.along = Math.max(f.along, Math.abs(dot(v, o.y)));
    f.edge = Math.min(f.edge, Math.abs(dot(v, o.edge)));
  });
  return f;
}
// Where a slash's figures miss their limits (each `margin` stricter: 0
// for the tests), as messages; none when it passes.
export function slashMisses(variant, f, margin = 0) {
  const L = LIMITS, out = [], way = variant === "backhand" ? -1 : 1;
  if (f.travel * way < L.travel + margin) out.push(`the grip travels ${f.travel.toFixed(2)} m`);
  if (f.centre < L.centre + margin) out.push(`the grip gets only to ${f.centre.toFixed(2)} m left of the centre line`);
  if (f.turn < L.turn + 100 * margin) out.push(`the blade turns ${f.turn.toFixed(0)}°`);
  if (!f.cutting || f.along > L.along - margin) out.push(`the point moves ${f.along.toFixed(2)} along the blade`);
  if (f.edge < L.edge + margin) out.push(`the edge is ${f.edge.toFixed(2)} of the way it moves`);
  if (f.near > L.near - margin) out.push(`the blade passes ${f.near.toFixed(3)} m from the target`);
  if (Math.abs(f.nearAt - 0.5) > L.mid - margin) out.push(`it passes the target at ${f.nearAt.toFixed(2)} of the stage`);
  if (variant === "slash") {
    if (f.start[1] - TARGET[1] < L.above + margin || f.start[0] > TARGET[0] - margin) out.push(`it starts at ${f.start.map((v) => v.toFixed(2))}`);
    if (TARGET[1] - f.end[1] < L.below + margin || f.end[0] < TARGET[0] + margin) out.push(`it ends at ${f.end.map((v) => v.toFixed(2))}`);
  }
  return out;
}
export const slashText = (variant, f) => `travel ${f.travel.toFixed(2)} m to ${f.centre.toFixed(2)}, turn ${f.turn.toFixed(0)}°, along ${f.along.toFixed(2)}, edge ${f.edge.toFixed(2)} (${f.cutting} samples), nearest ${f.near.toFixed(3)} m at ${f.nearAt.toFixed(2)}`
  + (variant === "slash" ? `, point ${f.start[1].toFixed(2)}/${f.start[0].toFixed(2)} → ${f.end[1].toFixed(2)}/${f.end[0].toFixed(2)} m (height/left)` : "");

// A stab's figures: off (m, the point's furthest from the aim line), share
// (of its motion along the blade), side (the grip's start out from the
// shoulder), and how far ahead the point runs (from, to).
export function stabFigures(st) {
  let off = 0, moved = 0, along = 0;
  st.forEach((o, i) => {
    off = Math.max(off, Math.hypot(o.tip[0] - TARGET[0], o.tip[1] - TARGET[1]));
    if (i) { const step = sub(o.tip, st[i - 1].tip); moved += Math.hypot(...step); along += Math.abs(dot(step, o.y)); }
  });
  return { off, share: along / moved, side: Math.abs(st[0].grip[0] - st[0].shoulder[0]), from: st[0].tip[2], to: st[st.length - 1].tip[2] };
}
export function stabMisses(f, margin = 0) {
  const L = LIMITS, out = [];
  if (f.off > L.off - margin) out.push(`the point leaves the aim line by ${f.off.toFixed(3)} m`);
  if (f.share < L.share + margin) out.push(`${(100 * f.share).toFixed(1)}% of the point's motion is along the blade`);
  if (f.side > L.side - margin) out.push(`the grip starts ${f.side.toFixed(2)} m out from the shoulder`);
  return out;
}
export const stabText = (f) => `off the line ${f.off.toFixed(3)} m, ${(100 * f.share).toFixed(1)}% along the blade, grip ${f.side.toFixed(2)} m out from the shoulder, point ${f.from.toFixed(2)} → ${f.to.toFixed(2)} m ahead`;

// ---- the spear (style "spear") ----
// A thrust is measured through the real pose (Attack.path: Attack.apply on
// the standing rig, the left hand left to Attack.twoHands), its point (the
// shaft's far end) through the active stage, `strokeRun`: per sample
// { base, tip, y (the shaft, unit) }, body frame. Every thrust is a
// straight path, so its own line is the one from its first point to its
// last. The figures (`thrustFigures`, against that line and the aimed
// spot, Attack.spearSpot for the swing's charge): the point within `off`
// m of its line (the plunge `plungeOff`), at least `share` of its motion
// along the shaft and every step at least `cos` along it (the server
// pierces only a point travelling along its shaft, from 0.82), passing
// within `near` m of the spot (the plunge `plungeNear`); and how far it
// travels: an uncharged light or heavy thrust within `jab` (a quick short
// jab), a fully charged one at least `full` (the thrust, lunge,
// draw-thrust: the jabs strafing and the plunge draw back less).
// The finishing blow crouched (`crouch-plunge`) is judged as the plunge.
export const SPEAR_VARIANTS = ["thrust", "lunge", "jab-left", "jab-right", "draw-thrust", "plunge", "crouch-plunge"];
export const SPEAR_LIMITS = { off: 0.04, share: 0.92, cos: 0.9, server: 0.9, near: 0.05, plungeOff: 0.06, plungeNear: 0.15, jab: [0.4, 0.55], full: 0.85 };
export const SPEAR_FULL = new Set(["thrust", "lunge", "draw-thrust"]);
export const SPEAR_JAB = new Set(["thrust", "lunge", "jab-left", "jab-right", "plunge", "crouch-plunge"]);
// `env` = { rig, Attack, row (the spear's), defs ({ light, heavy }) };
// `opts` = { pitch, charge (0..1), base (motion's angles; standing when
// not given), n (samples) }.
export function strokeRun(env, kind, variant, opts = {}) {
  const { rig, Attack, row, defs } = env, pitch = opts.pitch || 0, charge = opts.charge || 0;
  const s = Attack.wield(Attack.start(defs[kind], kind, variant, 0, { pitch }, { chargeMs: 1000, quicken: 0.25 }), row);
  Attack.release(s, s.windup + charge * 1000);
  const root = { pos: [0, 0, 0], yaw: Math.PI }; // body frame = world
  const path = Attack.path(rig, root, opts.base || env.base, row, s, 0, opts.n || 41);
  const st = path.map((o) => { const d = sub(o.tip, o.base), l = Math.hypot(...d); return { base: o.base, tip: o.tip, y: d.map((v) => v / l) }; });
  return { swing: s, st, spot: Attack.spearSpot(row, kind, charge, variant, pitch) };
}
// A thrust's figures, for samples as above, against its own line (from its
// first point to its last) and `spot`: off, share, cos (the least over the
// samples, judged as the server judges a point's travel: from the latest
// earlier sample at least STILL away, else to the first later one, against
// the shaft there; game/src/strike.rs), travel, near (the point's path to
// the spot), and the point's first and last place.
export const STILL = 0.005; // metres: a quarter of a 20 mm voxel
export function thrustFigures(st, spot) {
  const first = st[0].tip, last = st[st.length - 1].tip, d = unit(sub(last, first));
  const offOf = (p) => { const q = sub(p, first), t = dot(q, d); return Math.hypot(...q.map((v, k) => v - d[k] * t)); };
  let off = 0, moved = 0, along = 0, cos = 1, near = Infinity;
  const travelAt = (i) => {
    let s = null;
    for (let j = i - 1; j >= 0; j--) { s = sub(st[i].tip, st[j].tip); if (Math.hypot(...s) >= STILL) return s; }
    for (let j = i + 1; j < st.length; j++) { s = sub(st[j].tip, st[i].tip); if (Math.hypot(...s) >= STILL) return s; }
    return null;
  };
  st.forEach((o, i) => {
    off = Math.max(off, offOf(o.tip));
    const t = travelAt(i);
    if (t) cos = Math.min(cos, Math.abs(dot(t, o.y)) / Math.hypot(...t));
    if (!i) return;
    const step = sub(o.tip, st[i - 1].tip), len = Math.hypot(...step);
    moved += len; along += Math.abs(dot(step, o.y));
    if (spot) near = Math.min(near, segmentGap(spot, st[i - 1].tip, o.tip));
  });
  return { off, share: moved > 0 ? along / moved : 0, cos, travel: Math.hypot(...sub(last, first)), near, from: first, to: last };
}
// Where a thrust's figures miss their limits (`charge` 0..1, `aimed`
// whether the spot is judged), as messages.
export function thrustMisses(variant, f, { charge = null, aimed = true, margin = 0 } = {}) {
  const L = SPEAR_LIMITS, out = [], plunge = variant === "plunge" || variant === "crouch-plunge";
  if (f.off > (plunge ? L.plungeOff : L.off) - margin) out.push(`the point leaves its line by ${f.off.toFixed(3)} m`);
  if (f.share < L.share + margin) out.push(`${(100 * f.share).toFixed(1)}% of the point's motion is along the shaft`);
  if (f.cos < L.cos + margin) out.push(`a step of the point is only ${f.cos.toFixed(3)} along the shaft`);
  if (f.server !== undefined && f.server < L.server + margin) out.push(`the server finds the point only ${f.server.toFixed(3)} along the shaft`);
  if (aimed && f.near > (plunge ? L.plungeNear : L.near) - margin) out.push(`the point passes ${f.near.toFixed(3)} m from the spot`);
  if (charge === 0 && SPEAR_JAB.has(variant) && (f.travel < L.jab[0] || f.travel > L.jab[1])) out.push(`an uncharged thrust's point travels ${f.travel.toFixed(2)} m`);
  if (charge === 1 && SPEAR_FULL.has(variant) && f.travel < L.full) out.push(`a charged thrust's point travels ${f.travel.toFixed(2)} m`);
  return out;
}
export const thrustText = (f) => `travels ${f.travel.toFixed(2)} m, off its line ${f.off.toFixed(3)} m, ${(100 * f.share).toFixed(1)}% along the shaft (each step ≥ ${f.cos.toFixed(3)}${f.server !== undefined ? `, the server's ≥ ${f.server.toFixed(3)}` : ""}), passes ${f.near.toFixed(3)} m from the spot, point ${f.to.map((v) => v.toFixed(2)).join(", ")}`;

// ---- the dagger (style "dagger") ----
// A stab is measured through the real pose (Attack.path), its point (the
// blade's tip) through the active stage (`daggerRun`, body frame), against
// the aimed spot (Attack.daggerSpot for the swing's charge). The figures
// (`stabFiguresOf`, limits DAGGER_LIMITS): as the server judges the 12
// samples a strike sends from the last `tail` of the active stage
// (serverCos; the hooks' last `hookTail`) at least `server`; the point
// passing within `near` m of the spot; the straight stabs and the lunge
// travelling at least `travel` m; a hook arriving from its side (the
// point's first travel at least `lateral` sideways, toward the centre);
// the plunge at least `down` downward.
// The finishing blow crouched (`crouch-plunge`) as the plunge, and its
// point's lowest, with the body sunk to the blow's drop (BLOW_DROP, as
// Crouch has it), at most `floor` above the floor.
export const DAGGER_VARIANTS = ["stab", "lunge", "draw-stab", "hook-stab-left", "hook-stab-right", "plunge", "crouch-plunge"];
export const DAGGER_LIMITS = { server: 0.9, tail: 0.6, hookTail: 0.4, near: 0.05, travel: 0.45, lateral: 0.5, down: 0.5, jump: 12, floor: 0.2 };
export const BLOW_DROP = 0.45;
const DOWNS = new Set(["plunge", "crouch-plunge"]);
export const DAGGER_STRAIGHT = new Set(["stab", "lunge"]);
export const DAGGER_TS = [0.25, 0.5, 0.75, 1]; // (fractions of base → tip where the server judges the point: the dagger's one zone)
export function daggerRun(env, kind, variant, opts = {}) {
  const { rig, Attack, row, defs } = env, pitch = opts.pitch || 0, charge = opts.charge || 0;
  const s = Attack.wield(Attack.start(defs[kind], kind, variant, 0, { pitch }, { chargeMs: 1000, quicken: 0.25 }), row);
  Attack.release(s, s.windup + charge * 1000);
  const root = { pos: [0, 0, 0], yaw: Math.PI };
  const path = Attack.path(rig, root, opts.base || env.base, row, s, 0, opts.n || 41);
  const tail = variant.startsWith("hook") ? DAGGER_LIMITS.hookTail : DAGGER_LIMITS.tail;
  const server = serverCos(Attack.path(rig, root, opts.base || env.base, row, s, 1 - tail, 12), DAGGER_TS);
  return { swing: s, st: path.map((o) => ({ base: o.base, tip: o.tip })), spot: Attack.daggerSpot(row, kind, charge, variant, pitch), server };
}
export function stabFiguresOf(variant, run) {
  const st = run.st, first = st[0].tip, last = st[st.length - 1].tip;
  let near = Infinity, reach = 0;
  for (let i = 1; i < st.length; i++) near = Math.min(near, segmentGap(run.spot, st[i - 1].tip, st[i].tip));
  for (const o of st) reach = Math.max(reach, Math.hypot(o.tip[0], o.tip[2]));
  const d0 = unit(sub(st[2].tip, first)), all = unit(sub(last, first));
  // (sideways toward the centre plane: from the hook's own side)
  const lateral = variant === "hook-stab-right" ? d0[0] : variant === "hook-stab-left" ? -d0[0] : Math.abs(d0[0]);
  const low = Math.min(...st.map((o) => o.tip[1])) - (variant === "crouch-plunge" ? BLOW_DROP : 0);
  return { variant, server: run.server, near, travel: Math.hypot(...sub(last, first)), lateral, down: -all[1], reach, from: first, to: last, low };
}
export function stabMissesOf(f, { aimed = true } = {}) {
  const L = DAGGER_LIMITS, out = [];
  if (f.server < L.server) out.push(`the server finds the point only ${f.server.toFixed(3)} along the blade`);
  if (aimed && f.near > L.near) out.push(`the point passes ${f.near.toFixed(3)} m from the spot`);
  if (DAGGER_STRAIGHT.has(f.variant) && f.travel < L.travel) out.push(`the point travels ${f.travel.toFixed(2)} m`);
  if (f.variant.startsWith("hook") && f.lateral < L.lateral) out.push(`the point comes in only ${(100 * f.lateral).toFixed(0)}% from its side`);
  if (DOWNS.has(f.variant) && f.down < L.down) out.push(`the point comes only ${(100 * f.down).toFixed(0)}% down`);
  if (f.variant === "crouch-plunge" && f.low > L.floor) out.push(`the point gets only to ${f.low.toFixed(2)} m above the floor`);
  return out;
}
export const stabTextOf = (f) => `travels ${f.travel.toFixed(2)} m, the server's ≥ ${f.server.toFixed(3)}, passes ${f.near.toFixed(3)} m from the spot, reaches ${f.reach.toFixed(2)} m, from the side ${(100 * f.lateral).toFixed(0)}%, down ${(100 * f.down).toFixed(0)}%, point ${f.to.map((v) => v.toFixed(2)).join(", ")}${f.variant === "crouch-plunge" ? `, lowest ${f.low.toFixed(2)} m above the floor sunk ${BLOW_DROP} m` : ""}`;

// The least cosine the server finds between a thrust's point travel and its
// shaft (game/src/strike.rs meetings_in) for the blade samples a strike
// sends (`samples`: { base, tip }, metres, contact to the end of the active
// stage, as Attack.path gives them and main.js sends PATH_SAMPLES of them):
// the server steps between samples in at most half a voxel, judges each
// step's point at fractions `ts` along the weapon by its travel since the
// latest step at least a quarter voxel back (else to the first one ahead),
// within STILL_WINDOW steps, against the weapon's axis there.
export const SERVER_VOXEL = 20, STILL_WINDOW = 16;
export function serverCos(samples, ts = [1800 / 2100, 0.9, 0.95, 1.0]) {
  const mm = (p) => p.map((x) => x * 1000), still = SERVER_VOXEL / 4, nrm = (v) => Math.hypot(...v);
  const blades = [[mm(samples[0].base), mm(samples[0].tip)]];
  for (let k = 0; k + 1 < samples.length; k++) {
    const a0 = mm(samples[k].base), a1 = mm(samples[k + 1].base), b0 = mm(samples[k].tip), b1 = mm(samples[k + 1].tip);
    const travel = Math.max(nrm(sub(a1, a0)), nrm(sub(b1, b0)));
    const n = Math.min(64, Math.max(1, Math.ceil(travel / (SERVER_VOXEL / 2))));
    for (let j = 1; j <= n; j++) { const t = j / n; blades.push([a0.map((v, i) => v + (a1[i] - v) * t), b0.map((v, i) => v + (b1[i] - v) * t)]); }
  }
  let min = 1;
  for (const t of ts) for (let I = 0; I < blades.length; I++) {
    const point = (k) => blades[k][0].map((v, i) => v + (blades[k][1][i] - v) * t);
    const here = point(I);
    let d = [0, 0, 0], found = false;
    for (let f = I - 1; f >= Math.max(0, I - STILL_WINDOW); f--) { d = sub(here, point(f)); if (nrm(d) >= still) { found = true; break; } }
    if (!found) for (let g = I + 1; g < Math.min(blades.length, I + 1 + STILL_WINDOW); g++) { const a = sub(point(g), here); if (nrm(a) >= still) { d = a; found = true; break; } }
    const axis = sub(blades[I][1], blades[I][0]);
    const c = nrm(d) < still ? 0 : Math.abs(dot(d, axis)) / (nrm(d) * nrm(axis));
    if (c < min) min = c;
  }
  return min;
}

// ---- the fists (style "fists": the gloves) ----
// A punch is measured through the real pose (Attack.apply on the standing
// rig, Rig.matrices), every FIST_STEP ms from its start to the end of its
// recovery, by `fistRun`: per sample { t, stage, knuckles (the striking
// fist's knuckles: the wrist plus the zone's length along the hand),
// wrist, elbow, guard (the other fist's knuckles),
// q (every joint angle of both arms and the waist, degrees, in order) },
// body frame. The figures (`fistFigures`, limits FIST_LIMITS): the
// knuckles pass within `near` m of the aimed spot (FIST_SPOT ahead on the
// aim line); a straight punch (jab, cross, straight, lunging-straight)
// moves at least `along` of its knuckles' motion through the active stage
// along the forearm and travels at least `travel` m; a hook's knuckles
// turn their direction of travel at least `turn`° through the active stage
// and arrive at the spot at least `lateral` sideways; a hammer arrives at
// least `down` downward; a hook arrives sweeping inward (from the
// punching fist's own side toward the centre plane: `inward`); the other
// fist stays within `guard` m of its guard (in the body's frame); no joint
// turns more than `jump`° in FIST_STEP ms; no joint at a limit.
export const FIST_LIMITS = { near: 0.05, along: 0.9, travel: 0.35, turn: 70, lateral: 0.6, down: 0.6, guard: 0.12, jump: 12 };
export const FIST_STEP = 5;
export const FIST_STRAIGHTS = new Set(["jab", "cross", "straight", "lunging-straight"]);
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit3 = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };
// `env` = { rig, Rig, Attack, gloves (the row), defs ({ light, heavy }
// attack rows) }; `opts` = { pitch, charge (0..1: held so long past the
// windup) }.
export function fistRun(env, kind, variant, opts = {}) {
  const { rig, Rig, Attack, gloves, defs } = env, pitch = opts.pitch || 0;
  const s = Attack.wield(Attack.start(defs[kind], kind, variant, 0, { pitch, height: opts.height || 0 }, { chargeMs: 1000, quicken: 0.25 }), gloves);
  Attack.release(s, s.windup + (opts.charge || 0) * 1000);
  const ix = (id) => rig.parts.findIndex((p) => p.id === id);
  const left = s.hand === "left", hand = ix(left ? "left-hand" : "right-hand"), fore = ix(left ? "lower-left-arm" : "lower-right-arm");
  const other = ix(left ? "right-hand" : "left-hand");
  const len = gloves.length_mm / 1000, keys = ["torso", "upper-left-arm", "lower-left-arm", "left-hand", "upper-right-arm", "lower-right-arm", "right-hand"];
  const end = s.windup + s.holdMs + s.active + s.recover, bones = new Float32Array(16 * rig.bones.length), out = [];
  const root = { pos: [0, 0, 0], yaw: Math.PI };
  let walkState = null;
  for (let t = 0; t <= end; t += FIST_STEP) {
    const a = Rig.zero(rig);
    // (walking, `opts.walk` m/s: motion's gait under the punch, the body
    // frame moving with it)
    if (opts.walk && env.Motion) {
      const st = walkState || (walkState = { pos: [0, 0, 0], yaw: Math.PI, speed: opts.walk, stride: 0, air: 0, boost: 0, t: 0, vy: 0, look: { yaw: 0, pitch: 0 }, travel: [0, 1], feet: env.Motion.feet() });
      st.t = t / 1000; st.stride = (opts.walk * t) / 1000;
      env.Motion.step(rig, st, FIST_STEP / 1000);
      env.Motion.angles(rig, st, a);
      Rig.clamp(rig, a);
    }
    Attack.apply(rig, a, s, t);
    const q = keys.flatMap((k) => Array.from(a[k]));
    Rig.matrices(rig, root, Rig.clamp(rig, a), bones);
    const o = (i) => [bones[16 * i + 12], bones[16 * i + 13], bones[16 * i + 14]];
    const fist = (i) => o(i).map((v, r) => v - bones[16 * i + 4 + r] * len);
    out.push({ t, stage: Attack.phase(s, t).stage, knuckles: fist(hand), wrist: o(hand), elbow: o(fore), guard: fist(other), q, left });
  }
  return { swing: s, samples: out };
}
// The figures of a run (from fistRun) aimed at `spot` (body frame), with
// `limits` (the rig's: [{ lo, hi }] per q entry, as fistRun orders them).
export function fistFigures(variant, run, spot, limits, guardAt) {
  const all = run.samples, act = all.filter((x) => x.stage === "active");
  let near = Infinity, nearAt = 0, travel = 0, along = 0, jump = 0, guard = 0, atLimit = 0;
  for (let i = 1; i < act.length; i++) {
    const a = act[i - 1].knuckles, b = act[i].knuckles, ab = sub(b, a), l2 = dot3(ab, ab);
    const t = l2 > 0 ? Math.max(0, Math.min(1, dot3(sub(spot, a), ab) / l2)) : 0;
    const dd = Math.hypot(...sub(spot, a.map((v, k) => v + ab[k] * t)));
    if (dd < near) { near = dd; nearAt = i; }
    const step = Math.sqrt(l2), f = unit3(sub(act[i].wrist, act[i].elbow));
    travel += step;
    along += Math.abs(dot3(ab, f));
  }
  const dir = (i) => unit3(sub(act[Math.min(act.length - 1, i + 1)].knuckles, act[Math.max(0, i - 1)].knuckles));
  const d0 = dir(1), d1 = dir(act.length - 2), dn = dir(Math.max(1, nearAt));
  const turn = (Math.acos(Math.max(-1, Math.min(1, dot3(d0, d1)))) * 180) / Math.PI;
  for (let i = 1; i < all.length; i++) for (let k = 0; k < all[i].q.length; k++) jump = Math.max(jump, Math.abs(all[i].q[k] - all[i - 1].q[k]));
  for (const x of all) {
    guard = Math.max(guard, Math.hypot(...sub(x.guard, guardAt)));
    x.q.forEach((v, k) => { if (limits[k] && (v <= limits[k].lo + 1e-9 || v >= limits[k].hi - 1e-9)) atLimit++; });
  }
  return {
    // (inward: the fist travelling from its own side, +x the body's left,
    // toward and across the centre plane)
    variant, near, travel, along: travel > 0 ? along / travel : 0, turn, lateral: Math.abs(dn[0]), inward: (all[0].left ? -dn[0] : dn[0]) > 0, down: -dn[1], jump, guard, atLimit,
    from: act[0].knuckles, to: act[act.length - 1].knuckles,
  };
}
export function fistMisses(f, L = FIST_LIMITS, margin = 0) {
  const out = [];
  if (f.near > L.near - margin) out.push(`passes ${f.near.toFixed(3)} m from the spot`);
  if (FIST_STRAIGHTS.has(f.variant)) {
    if (f.along < L.along + margin) out.push(`${(100 * f.along).toFixed(1)}% along the forearm`);
    if (f.travel < L.travel + margin) out.push(`travels ${f.travel.toFixed(2)} m`);
  } else if (f.variant === "hammer") {
    if (f.down < L.down + margin) out.push(`arrives ${(100 * f.down).toFixed(0)}% downward`);
  } else {
    if (f.turn < L.turn + margin) out.push(`turns ${f.turn.toFixed(0)}°`);
    if (f.lateral < L.lateral + margin) out.push(`arrives ${(100 * f.lateral).toFixed(0)}% sideways`);
    if (!f.inward) out.push("sweeps outward");
  }
  if (f.guard > L.guard - margin) out.push(`the other fist ${f.guard.toFixed(3)} m off its guard`);
  if (f.jump > L.jump - margin) out.push(`a joint turns ${f.jump.toFixed(1)}° in ${FIST_STEP} ms`);
  if (f.atLimit) out.push(`${f.atLimit} joint samples at a limit`);
  return out;
}
export const fistText = (f) => `passes ${f.near.toFixed(3)} m from the spot, travels ${f.travel.toFixed(2)} m, ${(100 * f.along).toFixed(1)}% along the forearm, turns ${f.turn.toFixed(0)}°, arrives ${(100 * f.lateral).toFixed(0)}% sideways / ${(100 * f.down).toFixed(0)}% down, other fist ≤ ${f.guard.toFixed(3)} m, largest joint step ${f.jump.toFixed(1)}°/${FIST_STEP} ms`;

// ---- a blade in two hands (style "blade2": attack.js ARM_KEYS_2H) ----
// A two-handed swing is measured through the real pose (Attack.apply on
// the standing rig, then Attack.offHand for the left arm, Rig.matrices),
// body frame (the root at the origin turned so that x is the body's left
// and z its front), against the same weapon's one-handed swing of the
// same name and kind (Attack.wield without the grip). It passes when, at
// each of `instants` evenly spaced instants over the whole swing (windup,
// active stage, recovery; aimed at pitch 0 and 0.4), the left palm is
// within `gap` m of its spot on the grip (Attack.offHandGap) and both arms
// and the waist are inside their limits (`limit`°, clamping changes
// nothing). The swings `TWO_PLAYED` (what Attack.variant makes in two
// hands) are held to figures against the same weapon's one-handed swing of
// the name (`twoFloor`): the tip's travel (its path's length over the
// active stage) and the waist's twist range over it.
// - A cut (slash, sweep, backhand, chop) arcs wider, the body turning into
//   it: the tip travels at least `tip` (1.25×) and the waist turns at least
//   `waist` (1.3×) as far; but the backhand and the heavy chop at least
//   `waistMost` (1.25×): the one-handed ones turn 54.2° and 55°, and 1.3×
//   either is more than the waist's whole range (−35..35°, rig.js).
// - A thrust (stab, lunge: TWO_THRUSTS) is not an arc and has its own
//   figures (`thrust`): its point stays within `line` m of the aim line
//   through the active stage (stabFigures' `off`, judged with the sword as
//   the one-handed stab's figures are: a shorter weapon's point is nearer
//   the hands on the same pitched blade, the one-handed mace's 0.12 m off
//   it and the two-handed's 0.09 m), travels at least `tip`
//   (0.75×) and the waist turns at least `waist` (0.5×) the one-handed
//   thrust's. The one-handed stab starts with the hilt beside and behind
//   the right hip, where the left hand cannot reach the grip (0.29 m
//   short), so a two-handed thrust starts with the hilt in front of the
//   body and travels less, and with both hands on the centre line the
//   waist cannot turn it far without swinging the point off the line.
// A two-handed cut (slash, sweep, backhand, chop, cleave: TWO_CUTS) leads
// with its edge (`edgeFigures`, judged with the sword): through the active
// stage (its middle 80%: the ends are where the cut turns in and out) the
// blade's edge axis is within `edge` (25°) of the travel across the blade
// of its point two thirds of the way to the tip (as the review measured
// the one-handed swings) in at
// least `edgeShare` (90%) of the samples and never more than `edgeMost`
// (45°) off; one edge leads all through (the edge leading in most
// samples), but either edge may lead on the sweep and backhand. The cleave
// and the chop come down the middle (`centreFigure`): where the blade is
// between `centreBand` heights (1.3–1.7 m) and depths (0.8–1.0 m ahead),
// its nearest point is within `centre` (0.10 m) of the body's centre plane.
// The cleave (`cleaveFigures`): its tip starts
// at least `headTop` m up (the head's top standing) and behind the
// shoulders, ends below `hip` m (the legs' pivots) in front of them, every
// step of it within `side`° of the body's forward-vertical plane.
// A two-handed thrust is drawn back beside the hip, where the left arm does
// not reach round the chest: its left hand follows the grip open, within
// `thrust.near` m, and holds it from `thrust.holds` of the active stage on.
export const TWO_LIMITS = {
  gap: 0.03, limit: 1e-6, tip: 1.25, waist: 1.3, waistMost: 1.25, thrust: { line: 0.04, tip: 0.7, waist: 0.4, holds: 1, near: 0.45 },
  headTop: 1.82, hip: 0.91, side: 15, instants: 24,
  edge: 25, edgeShare: 0.9, edgeMost: 45, centre: 0.1, centreBand: { y: [1.3, 1.7], z: [0.8, 1.0] },
  // the pitches a swing can be aimed with (first person: the camera's,
  // input.js ±1.55; overhead: Attack.aimPitch's ±1.2): every swing turns
  // no further past these (its aim's turn is held), so these cover them
  pitches: [-1.55, -0.6, -0.3, 0, 0.4, 1.55],
};
export const TWO_CUTS = new Set(["slash", "sweep", "backhand", "chop", "cleave"]);
export const TWO_CENTRED = new Set(["chop", "cleave"]);
// The edge's figures over a stage (twoStage's samples): `within` the share
// of samples within TWO_LIMITS.edge, `worst` the most off (°).
export function edgeFigures(variant, st) {
  const either = variant === "sweep" || variant === "backhand", cs = [], n = st.length - 1;
  const at = (o) => o.base.map((x, k) => x + ((o.tip[k] - x) * 2) / 3);
  for (let i = Math.max(1, Math.ceil(0.1 * n)); i <= Math.min(n - 1, Math.floor(0.9 * n)); i++) {
    const o = st[i], d = at(st[i + 1]).map((x, k) => x - at(st[i - 1])[k]);
    const along = d[0] * o.y[0] + d[1] * o.y[1] + d[2] * o.y[2], w = d.map((x, k) => x - o.y[k] * along), l = Math.hypot(...w);
    if (l < 1e-9) continue;
    cs.push((w[0] * o.edge[0] + w[1] * o.edge[1] + w[2] * o.edge[2]) / l);
  }
  const lead = Math.sign(cs.reduce((a, c) => a + c, 0)) || 1;
  const off = cs.map((c) => (Math.acos(Math.max(-1, Math.min(1, either ? Math.abs(c) : c * lead))) * 180) / Math.PI);
  return { within: off.filter((a) => a <= TWO_LIMITS.edge).length / Math.max(1, off.length), worst: Math.max(0, ...off) };
}
export const edgeMisses = (f) => [
  ...(f.within < TWO_LIMITS.edgeShare ? [`the edge leads within ${TWO_LIMITS.edge}° in ${(100 * f.within).toFixed(0)}% of the stage`] : []),
  ...(f.worst > TWO_LIMITS.edgeMost ? [`the edge is ${f.worst.toFixed(0)}° off its travel`] : []),
];
// How near the centre plane (m) the blade comes in TWO_LIMITS.centreBand
// over a stage (Infinity: it never passes through the band).
export function centreFigure(st) {
  const B = TWO_LIMITS.centreBand;
  let near = Infinity;
  for (const o of st) for (let i = 0; i <= 60; i++) {
    const p = o.base.map((x, k) => x + ((o.tip[k] - x) * i) / 60);
    if (p[1] >= B.y[0] && p[1] <= B.y[1] && p[2] >= B.z[0] && p[2] <= B.z[1]) near = Math.min(near, Math.abs(p[0]));
  }
  return near;
}
export const TWO_VARIANTS = ["slash", "sweep", "backhand", "stab", "lunge", "cleave", "chop"];
export const TWO_PLAYED = { light: ["slash", "sweep", "backhand", "stab", "lunge", "chop"], heavy: ["lunge", "chop"] };
export const TWO_THRUSTS = new Set(["stab", "lunge"]);
// The figure (`name`: "tip" or "waist") a two-handed swing is held to.
export function twoFloor(kind, variant, name) {
  if (TWO_THRUSTS.has(variant)) return TWO_LIMITS.thrust[name];
  if (name === "waist" && (variant === "backhand" || (kind === "heavy" && variant === "chop"))) return TWO_LIMITS.waistMost;
  return TWO_LIMITS[name];
}
export const TWO_BODY = { pos: [0, 0, 0], yaw: Math.PI };
export const TWO_ARMS = ["torso", "upper-right-arm", "lower-right-arm", "right-hand", "upper-left-arm", "lower-left-arm", "left-hand"];
// `env` = { rig, Rig, Attack, base (motion's standing angles), rows (id →
// the weapon row), defs ("id/kind" and "id/kind-2h" → attack rows) }.
export function twoSwing(env, id, kind, variant, pitch = 0, grip = 2) {
  const def = env.defs[`${id}/${kind}${grip === 2 ? "-2h" : ""}`];
  return env.Attack.wield(env.Attack.start(def, kind, variant, 1000, { pitch }), env.rows[id], { grip });
}
const anglesOf = (env) => { const a = {}; for (const k in env.rig.joints) a[k] = Float64Array.from(env.base[k]); return a; };
// The pose at `t` (the left hand on the grip when the swing is two-handed,
// unless `left` is false: what only asks after the weapon)
// and its bone matrices, body frame.
export function twoPose(env, id, swing, t, left = true) {
  const a = env.Attack.apply(env.rig, anglesOf(env), swing, t, env.rows[id]);
  const hold = left && swing.style === "blade2" ? env.Attack.offHand(env.rig, a, env.rows[id]) : null;
  return { a, hold, bones: env.Rig.matrices(env.rig, TWO_BODY, a) };
}
// How far (m) the left palm may be off its spot at `t` of a two-handed swing.
export function twoGapMost(swing, t) {
  const taken = swing.t0 + swing.windup + TWO_LIMITS.thrust.holds * swing.active;
  return TWO_THRUSTS.has(swing.variant) && t < taken ? TWO_LIMITS.thrust.near : TWO_LIMITS.gap;
}
// The worst left palm's gap and joint excess over the instants: `gap` as
// posed (Attack.offHandGap: a hand that cannot reach lets go, so far off),
// `solved` as Attack.offHand solved it (how near it came: what a search
// follows); `loose` how far past what twoGapMost allows.
export function twoHold(env, id, swing, n = TWO_LIMITS.instants) {
  const total = swing.windup + swing.active + swing.recover, out = { gap: 0, gapAt: 0, solved: 0, limit: 0, limitAt: 0, loose: 0 };
  for (let i = 0; i < n; i++) {
    const t = swing.t0 + (total * i) / (n - 1), { a, hold, bones } = twoPose(env, id, swing, t);
    const gap = env.Attack.offHandGap(env.rig, bones, env.rows[id]);
    if (hold) out.solved = Math.max(out.solved, hold.gap);
    out.loose = Math.max(out.loose, gap - twoGapMost(swing, t));
    if (gap > out.gap) { out.gap = gap; out.gapAt = i / (n - 1); }
    for (const j of TWO_ARMS) env.rig.joints[j].dofs.forEach((d, k) => {
      const x = Math.max(0, d.lo - a[j][k], a[j][k] - d.hi);
      if (x > out.limit) { out.limit = x; out.limitAt = i / (n - 1); }
    });
  }
  return out;
}
// The active stage at n + 1 instants, body frame: per sample { grip, base,
// tip, y, edge, shoulder, v (the tip's travel to the next sample; the
// last's from the one before) } and the waist's twist (as swing-metrics'
// slash and stab figures read them).
export function twoStage(env, id, swing, n = 40) {
  const row = env.rows[id], ix = env.rig.parts.findIndex((p) => p.id === "upper-right-arm"), out = [];
  const L = (row.grip_mm || 0) / 1000;
  for (let i = 0; i <= n; i++) {
    const t = swing.t0 + swing.windup + Math.min(swing.active * i / n, swing.active - 1e-3);
    const { a, bones } = twoPose(env, id, swing, t, false), b = env.Attack.blade(env.rig, bones, row), m = env.Attack.swordMatrix(env.rig, bones, row, 0.02);
    const d = sub(b.tip, b.base), l = Math.hypot(...d), y = d.map((v) => v / l);
    out.push({ base: b.base, tip: b.tip, y, edge: [m[0], m[1], m[2]], grip: b.base.map((v, k) => v - y[k] * L), shoulder: [bones[16 * ix + 12], bones[16 * ix + 13], bones[16 * ix + 14]], twist: a.torso[0] });
  }
  out.forEach((o, i) => { o.v = i + 1 < out.length ? sub(out[i + 1].tip, o.tip) : sub(o.tip, out[i - 1].tip); });
  return out;
}
// The tip's travel (m) and the waist's twist range (°) over a stage.
export function twoArc(st) {
  let travel = 0, lo = Infinity, hi = -Infinity;
  st.forEach((o, i) => { if (i) travel += Math.hypot(...sub(o.tip, st[i - 1].tip)); lo = Math.min(lo, o.twist); hi = Math.max(hi, o.twist); });
  return { travel, waist: hi - lo };
}
// The cleave's figures over a stage (and the shoulders' depth at its
// first and last instants: `env` and the swing to pose them).
export function cleaveFigures(env, id, swing, st) {
  const sh = ["upper-left-arm", "upper-right-arm"].map((p) => env.rig.parts.findIndex((q) => q.id === p));
  const depth = (t) => { const { bones } = twoPose(env, id, swing, t, false); return (bones[16 * sh[0] + 14] + bones[16 * sh[1] + 14]) / 2; };
  let side = 0;
  for (let i = 1; i < st.length; i++) { const d = sub(st[i].tip, st[i - 1].tip), l = Math.hypot(...d); if (l > 1e-9) side = Math.max(side, Math.abs(d[0]) / l); }
  const first = st[0].tip, last = st[st.length - 1].tip;
  return {
    from: first, to: last, behind: depth(swing.t0 + swing.windup) - first[2], ahead: last[2] - depth(swing.t0 + swing.windup + swing.active - 1e-3),
    side: (Math.asin(Math.min(1, side)) * 180) / Math.PI,
  };
}
export function cleaveMisses(f, L = TWO_LIMITS) {
  const out = [];
  if (f.from[1] < L.headTop) out.push(`the tip starts ${f.from[1].toFixed(2)} m up`);
  if (!(f.behind > 0)) out.push(`the tip starts ${(-f.behind).toFixed(2)} m ahead of the shoulders`);
  if (f.to[1] >= L.hip) out.push(`the tip ends ${f.to[1].toFixed(2)} m up`);
  if (!(f.ahead > 0)) out.push(`the tip ends ${(-f.ahead).toFixed(2)} m behind the shoulders`);
  if (f.side > L.side) out.push(`a step of the tip ${f.side.toFixed(1)}° off the forward-vertical plane`);
  return out;
}
export const cleaveText = (f) => `tip ${f.from[1].toFixed(2)} m up, ${f.behind.toFixed(2)} m behind the shoulders → ${f.to[1].toFixed(2)} m up, ${f.ahead.toFixed(2)} m ahead of them, at most ${f.side.toFixed(1)}° aside`;

// ---- meeting a body with the blade (deeper cuts, slice 7) ----
// Every blade's swing, measured standing and aimed level (its active
// stage's samples: { grip, base, tip, y, edge }, body frame), against a
// body standing `MEET.from`..`MEET.to` m ahead on the centre line (its
// trunk a column MEET.radius m round, MEET.low..MEET.high m up). Where the
// swing first comes within the column, what meets it is the weapon with
// the hand and forearm behind it (the grip and MEET.forearm m more, as the
// page's meeting judges it, meet.forearm_mm): `meetFigures` gives, for
// each distance, where along the weapon it meets (m from its base; −
// behind it: the hilt or the forearm), and the blade's middle's travel
// there (to the next sample): for a cut the angle (°) between the edge
// and that travel across the blade (the server's flat test; a cut 45° off
// lands flat), for a thrust the share of it along the blade (the server's
// THRUST_COS, 0.82: less, and the point does not pierce). The limits
// (`meetMisses`): from 0.7 to 1.1 m the blade meets before the forearm or
// the hilt; a cut's edge is within MEET.flat (30°) of square; a thrust's
// middle moves at least MEET.thrust along its axis.
export const MEET = { from: 0.7, to: 1.1, step: 0.1, radius: 0.15, low: 0.85, high: 1.6, forearm: 0.26, flat: 30, thrust: 0.82 };
const closest = (p, a, b) => { const ab = sub(b, a), l2 = dot(ab, ab), s = l2 > 0 ? Math.max(0, Math.min(1, dot(sub(p, a), ab) / l2)) : 0; return s; };
// Where segment a..b comes nearest the vertical line x = 0, z = d, in the
// band y low..high: { gap (m), s (0..1 along) }, by sampling.
function columnGap(a, b, d) {
  let best = { gap: Infinity, s: 0 };
  for (let i = 0; i <= 40; i++) {
    const s = i / 40, p = a.map((v, k) => v + (b[k] - v) * s);
    if (p[1] < MEET.low || p[1] > MEET.high) continue;
    const g = Math.hypot(p[0], p[2] - d);
    if (g < best.gap) best = { gap: g, s };
  }
  return best;
}
export function meetFigures(st, gripM, thrust) {
  const out = [];
  for (let d = MEET.from; d <= MEET.to + 1e-9; d += MEET.step) {
    const r = { d: Math.round(d * 100) / 100, meets: false };
    for (let i = 0; i < st.length; i++) {
      const o = st[i], back = o.base.map((v, k) => v - o.y[k] * (gripM + MEET.forearm));
      const g = columnGap(back, o.tip, d);
      if (g.gap > MEET.radius) continue;
      const L = Math.hypot(...sub(o.tip, o.base));
      r.meets = true; r.at = -(gripM + MEET.forearm) + g.s * (gripM + MEET.forearm + L); r.u = i / (st.length - 1);
      const nx = st[Math.min(st.length - 1, i + 1)], pv = st[Math.max(0, i - (i + 1 < st.length ? 0 : 1))];
      const mid = (q) => q.base.map((v, k) => v + (q.tip[k] - v) / 2);
      const dd = i + 1 < st.length ? sub(mid(nx), mid(o)) : sub(mid(o), mid(st[i - 1]));
      const l = Math.hypot(...dd), along = Math.abs(dot(dd, o.y)) / (l || 1);
      r.along = along;
      const w = dd.map((v, k) => v - o.y[k] * dot(dd, o.y)), wl = Math.hypot(...w);
      r.flat = wl > 1e-9 ? (Math.acos(Math.min(1, Math.abs(dot(w, o.edge)) / wl)) * 180) / Math.PI : 90;
      break;
    }
    out.push(r);
  }
  return { thrust, rows: out };
}
export function meetMisses(f) {
  const out = [];
  for (const r of f.rows) {
    if (!r.meets) continue;
    if (r.at < 0) out.push(`at ${r.d} m the ${r.at < -MEET.forearm / 2 ? "forearm" : "hilt"} meets first (${r.at.toFixed(2)} m)`);
    else if (f.thrust && r.along < MEET.thrust) out.push(`at ${r.d} m the middle moves ${r.along.toFixed(2)} along the blade`);
    else if (!f.thrust && r.flat > MEET.flat) out.push(`at ${r.d} m the edge is ${r.flat.toFixed(0)}° off square`);
  }
  return out;
}
export const meetText = (f) => f.rows.map((r) => (r.meets ? `${r.d}: ${r.at.toFixed(2)} m ${f.thrust ? `along ${r.along.toFixed(2)}` : `${r.flat.toFixed(0)}°`}` : `${r.d}: —`)).join(", ");
