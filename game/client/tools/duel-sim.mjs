// A headless duel: the fighting clone's whole stack run frame by frame at
// 60 Hz against a scripted player, wired as main.js wires it (Bout.view ->
// Senses.perceive -> Feet.decide (Mind.decide inside, Pace.knobs) ->
// Senses.steer -> Ward.decide -> Pace.decide -> the attack gate), to measure
// how often it attacks, how many of its blows land, and why it holds back.
//
//   node game/client/tools/duel-sim.mjs [seconds] [seeds]   -> a table
//   import { simulate, LOADOUTS, SCENARIOS } from "./duel-sim.mjs"
//
// What is real: every layer of the clone's mind (mind, feet, senses, blade,
// ward, pace) with main.js's default knobs; its walk, turn, dash and run
// (Clone.step, Move's dash; out of its own swing it turns at the player's
// body's limit, Overhead's over_turn, as main.js tells it; the bodies held
// apart by their radii); its swings' rows and timings (Weapons.swingFor
// on the test arms, Wind.tired); its wind (Wind.spend / Wind.step, the
// costs, the rest and the regain, a guard's share); its guard's rise
// (Guard.raiseMs, Wind.raise) and the gate main.js puts on its attacks (no
// order while its guard is wanted: Guard.wants).
// What is modelled: the server and the cut. A blow "lands" when, over its
// active stage, the blade of the game's own swing path (Bout.trialPath: the
// variant and aim the order chose, posed from the clone's root as it is at
// that moment) touches the TRUE player's body (BODY: capsules for the
// torso, head, legs and arms of a 1.8 m body, turned as the player faces); "guarded" when the player's
// raised guard covers that height and side (Blade.guarded). The player is a
// scripted body (no rig, no voxels): its swing shows through Ward.seen as
// main.js's does; its own blows are not resolved. The clone's order starts
// its swing the same frame (main.js: a frame or so later). No noise: the
// clone hears nothing (it sees the player in every scenario but behind it).
// The live weapon (the force model, slice 1), as main.js has it: with no
// swing running (and the clone's guard down), each fighter's carried
// weapon trails its body's turning and its look's pitch (Live.step, its arm turned by it:
// Attack.lagArm, posed on the rig from the true root); when it meets the
// other's capsules with its head faster than Live.MIN_SPEED relative to
// that body, once per pass (Live.may), a live contact is counted, and it
// "hurts" when its momentum (Live.momentum) reaches skin's shear (20
// units; a blunt head skin's impact, 15). The clone is wary of the
// player's weapon (Live.wary: it creeps, Live.CREEP, and does not dash in).
// The player's own clicked blows are still not resolved.
// (items as matter, slice 3b) The player may wear a suit (`suit`, 0..4:
// none, cloth, mail, light plate, heavy plate; the `rackplate` and
// `rackheavy` scenarios wear light and heavy plate): the clone sees its
// pieces (look.suit, Blade.suitPieces, as the server dresses a body), and a
// blow that lands is judged against the piece over the part it met by the
// clone's own reading (Blade.through): one that would not get through is
// `turned` (told to the clone as landed, as the game tells it), not landed.
// (the armour stand, slice 2) The clone's own stand, where the game has it
// (Stand.mannequins: the +x wall about z = +4), full: with the `stand` knob
// on (clone.stand; 0 by default here, so every row is as before;
// DUEL_SIM_STAND=1 runs at 1000) a new clone starts bare and dresses there
// first (Dress, between Pace and Gear, as main.js wires it); its `don` is
// modelled as the server's take (the piece worn 100 ms later, what it wore
// of that kind hung back). What it wears weighs nothing here and turns
// nothing: the player's blows are not resolved.
// (the armour stand, slice 3) With the stand on, it goes back mid-fight
// (Dress: a reason and the time); `standswap`, `standstay` and `standlost`
// give it reasons (your mace; its helmet and cuirass destroyed: gone from
// what it wears, not hung back). The `back:` detail line counts its trips.
// The part met is the capsule's, by height (the torso's top the neck, its
// bottom the hips; an arm's upper half the upper arm; a leg's thigh, shin
// and foot); light plate's whole head counts as its open face. This is the
// clone's rule, not the server's sum.
import { rig, PLAYER, CLONE } from "./record-strike-lines.mjs";
import { ARMS as AUTHORED } from "./record-clash-lines.mjs";
import { derivedArms } from "./force-rows.mjs";
import { ALL_ARMS } from "./swing-physics.mjs";
import { load } from "../test/load.mjs";
import { lying, place as placeLying, bladeToLying, FALLS } from "./lying-body.mjs";

load(["overhead.js", "rack.js", "wind.js", "mind.js", "crouch.js", "mortal.js", "bout.js", "feet.js", "blade.js", "senses.js", "guard.js", "ward.js", "pace.js", "gear.js", "live.js", "stand.js", "dress.js"]);
const { Bout, Feet, Mind, Move, Wind, Pace, Senses, Ward, Guard, Clone, Attack, Weapons, Blade, Crouch, Overhead, Gear, Rack, Live, Motion, Rig, Dress } = globalThis;

// ---- the live weapon (see the header) ----
const CARRIED = new Map(); // (row, grip, hand) -> the carried arm's angles, standing
function carriedAngles(row, grip, hand) {
  const key = `${Object.keys(ARMS.weapons).find((k) => ARMS.weapons[k] === row)}|${grip}|${hand}`;
  if (!CARRIED.has(key)) {
    const a = Motion.angles(rig, { speed: 0, stride: 0, air: 0, boost: 0, t: 3 });
    Attack.carry(rig, a, row, hand, grip);
    if (grip >= 2) Attack.twoHands(rig, a, row, {}, 0);
    CARRIED.set(key, Rig.clamp(rig, a));
  }
  return CARRIED.get(key);
}
// A fighter's live weapon record: { s (Live state), tr (Live.tracker), row, grip, hand, fig }.
const liveRec = () => ({ s: null, tr: Live.tracker(), row: null, fig: null });
// Its blade this frame (world), the weapon trailing `yaw` and the view's
// `pitch` (+ up; Live.aim) as main.js has it; null when `held` ({ row,
// grip, hand }) is not live or `idle` is false.
// (slice 5, as main.js: near a wall or the floor its arm holds it out,
// Live.against / Live.wallOf; a point driven in fast enough sticks,
// Live.sticks, held there until `L.stuck.until`: the clone pulls at once,
// Live.pullMs. `now` (ms) for the stuck weapon's time; `out` counts)
function liveBlade(L, held, pos, yaw, strength, idle, dt, pitch = 0, now = 0, out = null, pushPm = 1000) {
  const fig = idle && held && held.row ? Live.inertia(held.row, ARMS.materials) : null;
  if (!fig) { L.s = null; L.row = null; L.wall = null; L.stuck = null; L.prevTip = null; return null; }
  if (!L.s || L.row !== held.row) { L.s = Live.create(yaw, 0); L.row = held.row; L.wall = null; L.stuck = null; L.prevTip = null; }
  L.fig = fig;
  if (L.stuck && now >= L.stuck.until) L.stuck = null;
  let hit = null;
  if (L.stuck) { L.s.wy = L.s.wp = 0; L.s.ty = yaw; L.s.tp = Live.aim(pitch); }
  else {
    Live.step(L.s, { yaw, pitch: Live.aim(pitch) }, fig, Live.push(held.grip, strength, pushPm), dt, 0.4 + L.s.pitch);
    if (!SIM_NO_WALLS && L.wall) hit = Live.against(L.s, L.wall, pos);
  }
  const hand = held.grip >= 2 ? "right" : held.hand;
  const lag = Live.offset(L.s), a = {}, base = carriedAngles(held.row, held.grip, held.hand);
  for (const k in base) a[k] = base[k] instanceof Float64Array || Array.isArray(base[k]) ? Float64Array.from(base[k]) : base[k];
  Attack.lagArm(rig, a, hand, lag.yaw, lag.pitch);
  const bones = Rig.matrices(rig, { pos: pos.slice(), yaw, pitch: 0, roll: 0, lift: 0 }, a);
  const blade = Attack.blade(rig, bones, held.row, hand);
  if (!SIM_NO_WALLS && !L.stuck) {
    const si = rig.parts.findIndex((p) => p.id === (hand === "left" ? "upper-left-arm" : "upper-right-arm"));
    const sh = [bones[16 * si + 12], bones[16 * si + 13], bones[16 * si + 14]];
    const vel = L.prevTip && dt > 0 ? [0, 1, 2].map((k) => (blade.tip[k] - L.prevTip[k]) / dt) : [0, 0, 0], before = L.vel || vel;
    const was = L.wall;
    L.wall = Live.wallOf(L.s, blade, sh, yaw, pos);
    const inSpeed = L.wall ? Math.max(hit ? hit.speed : 0, before[0] * L.wall.normal[0] + before[1] * L.wall.normal[1] + before[2] * L.wall.normal[2]) : 0;
    if (L.wall && ((hit && hit.speed > 0) || (L.wall.depth > 0 && !(was && was.depth > 0))) && inSpeed >= Live.MIN_SPEED) {
      if (out) out.wallMet++;
      const d = [0, 1, 2].map((k) => blade.tip[k] - blade.base[k]), l = Math.hypot(...d), axis = d.map((x) => x / l);
      if (Live.sticks(held.row, L.wall.end, before, axis, L.wall.normal)) {
        const along = before[0] * axis[0] + before[1] * axis[1] + before[2] * axis[2];
        L.stuck = { until: now + Live.pullMs(along, Live.push(held.grip, strength, pushPm)) };
        if (out) out.stuck++;
      }
    }
    L.vel = vel;
  }
  L.prevTip = blade.tip.slice();
  return blade;
}
// A live contact of `L`'s blade on the body at `pos` facing `yaw` (moved
// `moved` since the last frame): counted into `out` ({ n, hurt, moving }).
function liveContact(L, blade, pos, yaw, now, dt, out, mover) {
  const tr = L.tr;
  if (!blade) { Live.keep(tr, null, null); return; }
  const rel = Live.relative(tr, L.row, blade, pos, dt);
  Live.keep(tr, blade, pos);
  if (!rel) return;
  const hit = bladeToBody(blade.base, blade.tip, [pos[0], pos[2]], [Math.cos(yaw), -Math.sin(yaw)]);
  if (!Live.may(tr, 1, hit.d <= 0, rel.speed, now)) return;
  Live.sent(tr, 1, now);
  const d = [0, 1, 2].map((k) => blade.tip[k] - blade.base[k]), l = Math.hypot(...d), axis = d.map((x) => x / l);
  const zones = L.row.zones || [], blunt = zones.length && zones[zones.length - 1].contact === "blunt";
  out.n++;
  if (Live.momentum(L.fig, L.fig.head, rel.v, axis) >= (blunt ? 15 : 20)) out.hurt++;
  if (mover) out.moving++;
}

// A meeting of the two live weapons (the force model, slice 3), as main.js
// and the server have it: between last frame's blades and this frame's
// (four steps), when the two come within TOUCH_M of each other, once per
// approach (Live.may on its own key), the one whose weapon closes faster
// there is the blow. The server's sum is modelled (clash::resolve with a
// carried weapon's hold: 11 thousandths a gram, ×1.3 in two hands, halved
// toward its tip; the blow the weight presented there × its speed, both
// in the clash's unit, g·mm/s ÷ 100): a blow that loses is stopped there,
// and its body contact this approach is not counted (the blade never gets
// there); either way both weapons take the exchange's impulse
// (Live.exchange, Live.knock) on their trailing states. Counted into
// `out` ({ n, stopped, through }). (Stats and builds, 1b: a record's
// `armPm`, its body's √ push per mille, scales its hold.)
const TOUCH_M = 0.035;
// (DUEL_SIM_NO_MEETINGS=1: as before slice 3, the weapons pass through each other)
const SIM_UNBURDENED = typeof process !== "undefined" && process.env && process.env.DUEL_SIM_UNBURDENED === "1";
const SIM_NO_MEETINGS = typeof process !== "undefined" && process.env && process.env.DUEL_SIM_NO_MEETINGS === "1";
// (DUEL_SIM_NO_WALLS=1: as before slice 5, the weapons pass through the walls and the floor)
const SIM_NO_WALLS = typeof process !== "undefined" && process.env && process.env.DUEL_SIM_NO_WALLS === "1";
function liveMeeting(A, aBlade, aPrev, B, bBlade, bPrev, now, dt, tr, out) {
  if (!aBlade || !bBlade || !aPrev || !bPrev || !A.s || !B.s) { Live.may(tr, "w", false, 0, now); return; }
  const lerp = (p, q, u) => [0, 1, 2].map((k) => p[k] + (q[k] - p[k]) * u);
  let hit = null;
  for (let i = 1; i <= 4 && !hit; i++) {
    const u = i / 4, a0 = lerp(aPrev.base, aBlade.base, u), a1 = lerp(aPrev.tip, aBlade.tip, u), b0 = lerp(bPrev.base, bBlade.base, u), b1 = lerp(bPrev.tip, bBlade.tip, u);
    const c = Live.closest(a0, a1, b0, b1);
    if (c.d <= TOUCH_M) hit = c;
  }
  if (!Live.may(tr, "w", !!hit, Infinity, now)) return;
  Live.sent(tr, "w", now);
  const vel = (blade, prev, t) => [0, 1, 2].map((k) => (lerp(blade.base, blade.tip, t)[k] - lerp(prev.base, prev.tip, t)[k]) / dt);
  const va = vel(aBlade, aPrev, hit.ta), vb = vel(bBlade, bPrev, hit.tb);
  // (the faster closing one strikes)
  const [S, sB, sP, sv, ts, D, dB, dv, td] = Math.hypot(...va) >= Math.hypot(...vb) ? [A, aBlade, aPrev, va, hit.ta, B, bBlade, vb, hit.tb] : [B, bBlade, bPrev, vb, hit.tb, A, aBlade, va, hit.ta];
  const rel = [0, 1, 2].map((k) => sv[k] - dv[k]), rl = Math.hypot(...rel);
  if (!(rl > 0)) return;
  const dir = rel.map((x) => x / rl);
  const lenOf = (L) => Number(L.row.length_mm ?? L.row.blade_mm) || 0;
  const rOf = (L, t) => (t * lenOf(L) - Live.handMm(L.row)) / 1000;
  const axisOf = (b) => { const d = [0, 1, 2].map((k) => b.tip[k] - b.base[k]), l = Math.hypot(...d) || 1; return d.map((x) => x / l); };
  const rs = rOf(S, ts), rd = rOf(D, td), ms = Live.presented(S.fig, rs), md = Live.presented(D.fig, rd);
  const u = sv[0] * dir[0] + sv[1] * dir[1] + sv[2] * dir[2], w = dv[0] * dir[0] + dv[1] * dir[1] + dv[2] * dir[2];
  // the server's sum (see above)
  const blow = ms * 1000 * Math.max(0, u) * 1000 / 100;
  const hold0 = Math.max(0, D.fig.mass * 1000 * 11 * (D.grip >= 2 ? 1.3 : 1) * (1 - 0.5 * td) - md * 1000 * w * 1000 / 100);
  const hold = D.armPm ? (hold0 * D.armPm) / 1000 : hold0;
  const stopped = Math.abs(blow - hold) <= 0.25 * Math.max(blow, hold) || blow < hold;
  out.n++;
  if (stopped) { out.stopped++; Live.sent(S.tr, 1, now); } else out.through++;
  const ex = Live.exchange({ m: ms, u }, { m: md, w });
  Live.knock(D.s, D.fig, rd, dir, ex.J, axisOf(dB));
  Live.knock(S.s, S.fig, rs, dir, -ex.J, axisOf(sB));
}

export const KNOBS = Object.freeze({
  light: 0.6, heavy: 0.25, charged: 0.15, pauseMin: 600, pauseMax: 1200, chargeMs: 900, walk: 1.6,
  cloneRest: Wind.DEFAULTS.clone_rest, cloneReady: Wind.DEFAULTS.clone_ready,
  mind: 1, skill: 5, bold: 0.4, fear: 0.6, fleeRun: 1, senses: 1, react: 1, eyeOut: (100 * Math.PI) / 180, eyeIn: (60 * Math.PI) / 180,
  memoryMs: 3000, hear: 1, blade: 1, read: 1, guard: 1, parry: 1, pace: 1, gear: 1, regearMs: 20000,
  armour: 1, unfitPm: 200, // (items as matter, slice 3b: clone.armour, clone.unfit_pm)
  // (the armour stand, slice 2: clone.stand; off here unless DUEL_SIM_STAND=1)
  stand: typeof process !== "undefined" && process.env && process.env.DUEL_SIM_STAND === "1" ? 1 : 0,
});
// The arms as the server serves them (the force model's slice 2: every
// clicked row derived from the weapon's matter, force-rows.mjs), from the
// recorders' authored copy; DUEL_SIM_AUTHORED=1 runs on the authored rows
// (as before slice 2), for a before/after.
// (slice 4: with every seeded weapon's row, swing-physics' copy, the
// recorders' eleven unchanged, so the katana, machete, zweihander and
// sledgehammer can be carried)
const EVERY = { ...AUTHORED, weapons: { ...ALL_ARMS.weapons, ...AUTHORED.weapons }, attacks: { ...ALL_ARMS.attacks, ...AUTHORED.attacks } };
const ARMS = process.env.DUEL_SIM_AUTHORED === "1" ? EVERY : derivedArms(EVERY);
const SHOVE_OPEN_MS = 600;
const RUN = 6.0, RAISE_MS = 120, RAISE_G = 2900, PARRY_WINDOW = 240, PARRY_REST = 300, CROUCH = { drop: 0.3, ms: 150 };

export const LOADOUTS = {
  sword: [["right", "broadsword"]],
  "sword+round": [["right", "broadsword"], ["left", "round-shield"]],
  "sword+buckler": [["right", "broadsword"], ["left", "buckler"]],
  dagger: [["right", "dagger"]],
  spear: [["right", "spear"], ["left", "spear"]],
  mace: [["right", "mace"]],
  gloves: [["right", "gloves"], ["left", "gloves"]],
  // (slice 4: the lightest and heaviest blades and the hammer)
  machete: [["right", "machete"]],
  katana: [["right", "katana"]],
  zweihander: [["right", "zweihander"], ["left", "zweihander"]],
  sledgehammer: [["right", "sledgehammer"], ["left", "sledgehammer"]],
};

// (stats and builds, 1c) loadouts only a strong body may hold: a great
// weapon in one hand, alone or with a shield (Weapons.grips unlocks it for
// the clone's muscle). Not in the default table.
export const STRONG_LOADOUTS = {
  "zweihander-1h": [["right", "zweihander"]],
  "zweihander+round": [["right", "zweihander"], ["left", "round-shield"]],
  "executioner-1h": [["right", "executioners-sword"]],
  "executioner+round": [["right", "executioners-sword"], ["left", "round-shield"]],
};

const wrap = (a) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
const yawFacing = (from, to) => Math.atan2(from[0] - to[0], from[2] - to[2]); // (from faces to)
const lcg = (seed) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);

function holdsOf(mine, player = "broadsword") {
  // (one weapon named in both hands is one item held two-handed; the gloves are two)
  const m = new Map(), ids = new Map();
  let n = 10;
  for (const [hand, w] of mine) {
    const item = w === "gloves" ? n++ : ids.has(w) ? ids.get(w) : (ids.set(w, n), n++);
    m.set(`${CLONE}:${hand === "right" ? 1 : 0}`, { item, weapon: w });
  }
  m.set(`${PLAYER}:1`, { item: 90, weapon: player });
  return m;
}

// The player's scripts: each frame, where it stands and faces, its swing, its guard.
const TURN_RATE = 3; // rad/s a scripted player turns
const ORBIT_IN = 1; // m/s: the most a circling player steps in or out to keep its 2 m
function turnTo(P, want, dt) { P.yaw = wrap(P.yaw + Math.max(-TURN_RATE * dt, Math.min(TURN_RATE * dt, wrap(want - P.yaw)))); }
// away from the clone at `speed`, back turned, sliding along the walls
function away(P, C, dt, speed0) {
  const speed = speed0 * SIM_PLAYER_PACE;
  turnTo(P, yawFacing(P.pos, C.pos) + Math.PI, dt);
  const f = [-Math.sin(P.yaw), -Math.cos(P.yaw)], lim = 10;
  P.pos[0] = Math.max(-lim, Math.min(lim, P.pos[0] + f[0] * speed * dt));
  P.pos[2] = Math.max(-lim, Math.min(lim, P.pos[2] + f[1] * speed * dt));
}
// sideways at `v`, facing the clone, turning back every 3 s
function strafe(P, C, t, dt, v0) {
  const v = v0 * SIM_PLAYER_PACE;
  turnTo(P, yawFacing(P.pos, C.pos), dt);
  const k = Math.floor(t / 3000) % 2 ? -1 : 1, R = [Math.cos(P.yaw), -Math.sin(P.yaw)], lim = 10;
  P.pos[0] = Math.max(-lim, Math.min(lim, P.pos[0] + k * R[0] * v * dt));
  P.pos[2] = Math.max(-lim, Math.min(lim, P.pos[2] + k * R[1] * v * dt));
}
// to `to` ([x, z]) at the walk, facing it, then facing the clone (slice 3)
function toward(P, C, to, dt) {
  const dx = to[0] - P.pos[0], dz = to[1] - P.pos[2], d = Math.hypot(dx, dz), v = Move.C.sv_maxspeed * Move.C.WALK * SIM_PLAYER_PACE;
  if (d < 0.1) return turnTo(P, yawFacing(P.pos, C.pos), dt);
  turnTo(P, yawFacing(P.pos, [to[0], 0, to[1]]), dt);
  const k = Math.min(d, v * dt) / d;
  P.pos[0] += dx * k; P.pos[2] += dz * k;
}
export const SCENARIOS = {
  still: (P, C, t, dt) => turnTo(P, yawFacing(P.pos, C.pos), dt),
  away: (P, C, t, dt) => turnTo(P, yawFacing(P.pos, C.pos) + Math.PI, dt),
  walkaway: (P, C, t, dt) => away(P, C, dt, 1.0),
  // (strafing at the player's walk, Move's sv_maxspeed × WALK, facing the clone, turning back every 3 s)
  across: (P, C, t, dt) => strafe(P, C, t, dt, Move.C.sv_maxspeed * Move.C.WALK),
  // (the same at half the walk)
  acrossSlow: (P, C, t, dt) => strafe(P, C, t, dt, Move.C.sv_maxspeed * Move.C.WALK / 2),
  // (orbiting the clone at its walk, facing it, steering back toward 2 m
  // from it at most ORBIT_IN m/s: a body walking round it, not glued to it)
  circling: (P, C, t, dt) => {
    const dx = P.pos[0] - C.pos[0], dz = P.pos[2] - C.pos[2], d = Math.hypot(dx, dz) || 1, ux = dx / d, uz = dz / d;
    const v = Move.C.sv_maxspeed * Move.C.WALK * SIM_PLAYER_PACE, radial = Math.max(-ORBIT_IN, Math.min(ORBIT_IN, (2 - d) / Math.max(dt, 1e-3)));
    const tang = Math.sqrt(Math.max(0, v * v - radial * radial)), lim = 10;
    P.pos[0] = Math.max(-lim, Math.min(lim, P.pos[0] + (ux * radial - uz * tang) * dt));
    P.pos[2] = Math.max(-lim, Math.min(lim, P.pos[2] + (uz * radial + ux * tang) * dt));
    turnTo(P, yawFacing(P.pos, C.pos), dt);
  },
  // (running, sv_maxspeed, back turned)
  runaway: (P, C, t, dt) => away(P, C, dt, Move.C.sv_maxspeed),
  guard: (P, C, t, dt) => { turnTo(P, yawFacing(P.pos, C.pos), dt); P.guard = t < P.openUntil ? null : 0; },
  // (stage 3E-5, gear: the fight by the rack, the player between the
  // clone and the open floor; `rackguard` holds a middle guard the whole
  // time; `rackswap` takes up a spear at 5 s; `downed` lies the first 8 s)
  // (slice 5: by the walls; the player stands, turning to face the clone,
  // with its back to the −z wall (`wallback`), along the +x wall with the
  // clone coming along it (`wallside`: its blows sweep across the wall), or
  // the clone starts with its own back to the +z wall (`pinned`), or the
  // player stands in the +x −z corner (`corner`); PLACES)
  wallback: (P, C, t, dt) => turnTo(P, yawFacing(P.pos, C.pos), dt),
  wallside: (P, C, t, dt) => turnTo(P, yawFacing(P.pos, C.pos), dt),
  pinned: (P, C, t, dt) => turnTo(P, yawFacing(P.pos, C.pos), dt),
  corner: (P, C, t, dt) => turnTo(P, yawFacing(P.pos, C.pos), dt),
  rackguard: (P, C, t, dt) => { turnTo(P, yawFacing(P.pos, C.pos), dt); P.guard = t < P.openUntil ? null : 0; },
  rackswap: (P, C, t, dt) => { turnTo(P, yawFacing(P.pos, C.pos), dt); if (t >= 5000) P.weapon = "spear"; },
  // (items as matter, slice 3b: by the racks, the player still and facing
  // the clone, in light plate and in heavy plate: SUITED)
  rackplate: (P, C, t, dt) => turnTo(P, yawFacing(P.pos, C.pos), dt),
  rackheavy: (P, C, t, dt) => turnTo(P, yawFacing(P.pos, C.pos), dt),
  // (the armour stand, slice 3: the clone goes back mid-fight. `standswap`:
  // at 15 s the player takes up a mace and walks to the −x wall by its own
  // stand (to (−9, −4)), then faces the clone; `standstay`: the mace at
  // 15 s, the player staying where it is; `standlost`: at 15 s the clone's
  // helmet and cuirass are destroyed, the player staying with its broadsword)
  standswap: (P, C, t, dt) => { if (t >= 15000) { P.weapon = "mace"; toward(P, C, [-9, -4], dt); } else turnTo(P, yawFacing(P.pos, C.pos), dt); },
  standstay: (P, C, t, dt) => { if (t >= 15000) P.weapon = "mace"; turnTo(P, yawFacing(P.pos, C.pos), dt); },
  standlost: (P, C, t, dt) => { if (t >= 15000 && !P.lost) { P.lost = true; C.lose = [0, 2]; } turnTo(P, yawFacing(P.pos, C.pos), dt); },
  downed: (P, C, t, dt) => { P.down = t < 8000; if (!P.down) turnTo(P, yawFacing(P.pos, C.pos), dt); },
  swing: (P, C, t, dt) => {
    turnTo(P, yawFacing(P.pos, C.pos), dt);
    if (!P.swing || t - P.swing.t0 >= 2000) {
      const v = Attack.variant({ fwd: 0, side: 0, ground: true, boost: false }, "blade", "light");
      P.swing = { t0: t, holdMs: 0, windup: 180, active: 160, recover: 260, baseActive: 160, held: false, aim: { height: 1.3 }, kind: "light", variant: v, hand: "right" };
    }
  },
};

// (slice 3b) the suit each scenario's player wears (none elsewhere)
const SUITED = { rackplate: 3, rackheavy: 4 };
// The part (Blade.PARTS' names) of the capsule `part` met at height `y` (m).
function partMet(part, y) {
  if (part === "head") return "head";
  if (part === "torso") return y >= 1.45 ? "neck" : y < 1.0 ? "hips" : "chest";
  const side = part.startsWith("left") ? "left" : "right";
  if (part.endsWith("arm")) return y > 1.2 ? `${side}-arm` : `${side}-forearm`;
  return y > 0.55 ? `${side}-leg` : y > 0.12 ? `${side}-knee` : `${side}-foot`;
}

// Where a scenario starts the two (slice 5's by the walls): { P, C } [x, z];
// any other: the player at the middle and the clone `start` m along +z.
const PLACES = {
  wallback: (start) => ({ P: [0, -11.2], C: [0, -11.2 + start] }),
  wallside: (start) => ({ P: [11.5, 0], C: [11.0, start] }),
  corner: (start) => ({ P: [11.4, -11.4], C: [11.4 - start * 0.7, -11.4 + start * 0.7] }),
  pinned: (start) => ({ P: [0, 11.0 - start], C: [0, 11.0] }),
};

// The player's body as capsules (a 1.8 m body, Blade.PARTS' heights): each
// [lateral m to its right, height m] at both ends, and a radius; its sword
// arm hangs forward of the hip as the carried guard does.
export const BODY = [
  { part: "torso", a: [0, 0.9], b: [0, 1.45], r: 0.17 },
  { part: "head", a: [0, 1.58], b: [0, 1.72], r: 0.11 },
  { part: "left-leg", a: [-0.1, 0.08], b: [-0.1, 0.85], r: 0.08 },
  { part: "right-leg", a: [0.1, 0.08], b: [0.1, 0.85], r: 0.08 },
  { part: "left-arm", a: [-0.2, 1.42], b: [-0.28, 1.0], r: 0.06 },
  { part: "right-arm", a: [0.2, 1.42], b: [0.28, 1.0], r: 0.06 },
];
// How near the blade p0-p1 (the clone's frame) comes to a body part's
// surface, the body standing at `at` (clone frame [x, z]) with its right
// `R` (clone frame [x, z]): { d (m; <= 0 touches), part, y }
export function bladeToBody(p0, p1, at, R) {
  let best = { d: Infinity, part: null, y: 0 };
  for (const c of BODY) {
    const A = [at[0] + R[0] * c.a[0], c.a[1], at[1] + R[1] * c.a[0]], B = [at[0] + R[0] * c.b[0], c.b[1], at[1] + R[1] * c.b[0]];
    const d = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], dd = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
    for (let i = 0; i <= 12; i++) {
      const t = i / 12, p = [p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t, p0[2] + (p1[2] - p0[2]) * t];
      const q = [p[0] - A[0], p[1] - A[1], p[2] - A[2]], u = dd > 0 ? Math.max(0, Math.min(1, (q[0] * d[0] + q[1] * d[1] + q[2] * d[2]) / dd)) : 0;
      const h = Math.hypot(q[0] - u * d[0], q[1] - u * d[1], q[2] - u * d[2]) - c.r;
      if (h < best.d) best = { d: h, part: c.part, y: p[1], side: c.a[0] };
    }
  }
  return best;
}

// (stats and builds, slice 1) `build`: the clone's figures ({ frame,
// muscle, fat, endurance, speed, weight }, the server's figures frame;
// none: the default body), as main.js has them: its arm's push (Live.push),
// its swings' timing (Weapons.setSwing), its wind (Wind.setEndurance) and
// its feet (Move.burden). BUILDS: the six named bodies (build.rs NAMED,
// weights from build::build_weight_g).
export const BUILDS = {
  default: null,
  slight: { frame: 850, muscle: 600, fat: 500, endurance: 1300, speed: 1120, weight: 59793 },
  emaciated: { frame: 1000, muscle: 300, fat: 50, endurance: 700, speed: 1150, weight: 63320 },
  muscled: { frame: 1000, muscle: 2000, fat: 500, endurance: 1150, speed: 1060, weight: 79102 },
  herculean: { frame: 1200, muscle: 11000, fat: 500, endurance: 800, speed: 950, weight: 148808 },
  pudgy: { frame: 1200, muscle: 1000, fat: 2000, endurance: 750, speed: 880, weight: 108345 },
};
let SIM_MUSCLE = 1000;
// (stats and builds 2) the player's build (`playerBuild`, BUILDS' shape):
// its scripted walk and run × its pace (Move.pace: speed × the legs'
// drive), its live weapon's push and its hold in a meeting by its muscle.
// None: the default body, exactly as before.
let SIM_PLAYER_PACE = 1, SIM_PLAYER_MUSCLE = 1000;
export function simulate({ loadout = "sword", scenario = "still", seed = 1, seconds = 40, knobs = {}, start = 3.5, trace = false, nearPlayers = false, racks = 2, fall = FALLS[(seed - 1) % FALLS.length], build = null, playerBuild = null, suit = SUITED[scenario] || 0 } = {}) {
  const K = { ...KNOBS, ...knobs };
  SIM_PLAYER_PACE = playerBuild ? Move.pace(playerBuild) : 1;
  SIM_PLAYER_MUSCLE = playerBuild ? playerBuild.muscle : 1000;
  SIM_MUSCLE = build ? build.muscle : 1000;
  Weapons.setMuscle(CLONE, SIM_MUSCLE);
  Weapons.setSwing(CLONE, build ? Math.floor(Math.sqrt(build.muscle * 1000)) : 1000);
  const rng = lcg(seed * 7919 + 13);
  const holds = holdsOf(LOADOUTS[loadout] || STRONG_LOADOUTS[loadout]);
  // (stage 3E-5: the racks as a fresh arena has them, the player's against
  // the −z wall, the clone's on the +z; the rackside scenarios fight in the
  // arena's own layout, the player at the middle, the clone between them
  // and its own rack, or with `nearPlayers` (the slice-8 layout) in front of the player's)
  const rackside = scenario === "rackguard" || scenario === "rackswap" || scenario === "rackplate" || scenario === "rackheavy";
  const suits = suit > 0 ? Blade.suitPieces(suit) : null; // (slice 3b: the player's pieces)
  const rack = new Map([...Rack.SPAWN()].filter(([p]) => racks > 1 || p < Rack.PER).map(([p, v]) => [p, v && { ...v, item: v.item + 200 }]));
  const places = new Map(Rack.places().map((p) => [p.place, p.pos]));
  const rackList = () => [...rack].filter(([, v]) => v).map(([place, v]) => ({ place, item: v.item, weapon: v.weapon, row: ARMS.weapons[v.weapon] || null, pos: places.get(place) }));
  let stowed = null; const acts = []; // (the server modelled: a line's effect, due at `at`)
  const kit = Gear.create(); // (its gear's memory: `gear` below is Ward's)
  // (the armour stand, slice 2: its stand full, itself bare; Dress's memory)
  const dress = Dress.create(), cWorn = new Array(16).fill(0), cHanging = [];
  for (const s of [1, 2, 3, 4]) for (let p = 0; p < 16; p++) if (Blade.stuffOf(s, p) !== "none") cHanging.push({ suit: s, piece: p });
  const dst = { lines: 0, firstTake: null, backAt: [] };
  const gst = { lines: [], takes: 0, blowsDown: 0, landedDown: 0, partsDown: {}, shoveMet: 0, shoveMissed: 0 };
  const worn = loadout === "gloves";
  const dt = 1 / 60, frameMs = 1000 / 60;
  const P = { pos: [0, 0, rackside && nearPlayers ? 2 : 0], yaw: 0, swing: null, guard: null, weapon: "broadsword", openUntil: -Infinity, down: false };
  const C = Clone.create();
  C.pos = rackside && nearPlayers ? [0, 0, 2 - start] : [0, 0, start];
  C.yaw = rackside && nearPlayers ? Math.PI : 0; // facing the player (−z; near the player's rack +z)
  if (PLACES[scenario]) {
    const pl = PLACES[scenario](start);
    P.pos = [pl.P[0], 0, pl.P[1]]; C.pos = [pl.C[0], 0, pl.C[1]];
    C.yaw = yawFacing(C.pos, P.pos);
  }
  P.yaw = yawFacing(P.pos, C.pos);
  const fc = Bout.fighter(CLONE, PLAYER);
  const wind = Wind.setEndurance(Wind.create(), build ? build.endurance : 1000);
  let mind = Mind.rested(0, K, rng);
  const feet = Feet.create(), senses = Senses.create(), ward = Ward.create(), pace = Pace.create();
  const guard = { up: false, upAt: -Infinity, downAt: -Infinity, risen: 0 };
  let mindSwing = null, primed = false, dashOrder = null, paid = 0;
  const wst = { sum: 0, min: Infinity, gasps: 0, gasping: false, gaspMs: 0 }; // (slice 4: how winded it gets)
  const st = { frames: 0, blows: 0, landed: 0, guarded: 0, missed: 0, turned: 0, firstBlowAt: null, firstLandAt: null, firstInReachAt: null, modes: {}, guardMs: 0, says: {}, why: {}, couldMs: 0, gaps: [], dist: [], misses: [], log: [] };
  const add = (o, k, v) => { o[k] = (o[k] || 0) + v; };
  const self = (now) => ({ pos: C.pos, yaw: C.yaw, posture: 0, caps: null, holds, arms: ARMS, radius: Move.BODY_RADIUS, wind: wind.wind, capacity: wind.capacity, body: null });
  const pswing = (now) => (P.swing && now - P.swing.t0 < P.swing.windup + P.swing.active + P.swing.recover ? P.swing : null);
  let lastBlowAt = null;
  // (stats and builds, 1b: the clone's arm holds a met weapon by √ of its
  // push, as the server's defence; the player's is the default's)
  const pLive = Object.assign(liveRec(), playerBuild ? { armPm: Math.floor(Math.sqrt(playerBuild.muscle * 1000)) } : {}), cLive = Object.assign(liveRec(), build ? { armPm: Math.floor(Math.sqrt(build.muscle * 1000)) } : {}), live = { onClone: { n: 0, hurt: 0, moving: 0 }, onPlayer: { n: 0, hurt: 0, moving: 0 }, waryS: 0, met: { n: 0, stopped: 0, through: 0 } };
  const meetTr = Live.tracker();
  // (slice 5: the walls and the floor: its swings stopped there, its points
  // stuck, its care by a wall after a stop that met no one: Live.shyGoal)
  const walls = { swingStops: 0, swingStuck: 0, shy: 0, wallMet: 0, stuck: 0, stuckMs: 0 };
  let shy = null;
  let pPrev = null, cPrev = null;
  let pBlade = null, cMovedAt = C.pos.slice();
  for (let fr = 0; fr < seconds * 60; fr++) {
    const now = fr * frameMs;
    SCENARIOS[scenario](P, C, now, dt);
    const ps = pswing(now);
    if (holds.get(`${PLAYER}:1`).weapon !== P.weapon) holds.set(`${PLAYER}:1`, { item: 91, weapon: P.weapon });
    for (let i = acts.length - 1; i >= 0; i--) if (now >= acts[i].at) { acts[i].run(); acts.splice(i, 1); }
    // (a lying player: its own body settled crumpled, read as main.js reads
    // it: the middle of its voxels, its head bone, its top and chest; see
    // lying-body.mjs. Standing: a 1.8 m body's.)
    const lie = P.down ? placeLying(lying(fall), P.pos, P.yaw) : null;
    const you = {
      ...(lie || { chest: 1.3, top: 1.8, centre: [P.pos[0], 0.95, P.pos[2]], head: [P.pos[0], 1.65, P.pos[2]] }),
      pos: P.pos.slice(), posture: P.down ? Clone.CRUMPLED : 0, caps: null, id: PLAYER, yaw: P.yaw, swinging: !!ps, swing: Ward.seen(ps, now), radius: Move.BODY_RADIUS,
      look: { guard: P.down ? null : P.guard, opened: now < P.openUntil, recovering: !!ps && Attack.phase(ps, now).stage === "recover", wounds: [], limp: null, eyeGone: null, breath: "easy", ...(suits ? { suit: suits } : {}) },
    };
    const truth = Bout.view(fc, true, self(now), you, [], rig, rackside ? rack : null);
    if (!primed) { Senses.prime(senses, truth.other, now); Ward.reset(ward); Pace.reset(pace); primed = true; }
    const seen = Senses.perceive(senses, truth, { left: 0, right: 0 }, K, now, rng);
    const fed = Feet.decide(feet, mind, seen, Pace.knobs(K), now, rng);
    const steered = Senses.steer(senses, fed, seen, mind, now);
    const hs = Guard.hands(ARMS, holds, CLONE), rows = Weapons.items(holds, CLONE, ARMS).filter((e) => hs.includes(e.hand)).map((e) => ARMS.weapons[e.weapon]);
    const hand = seen.self.hand, light = Weapons.swingFor(ARMS, holds, CLONE, "light", hand) || Weapons.swingFor(ARMS, holds, CLONE, "light");
    const strength = Wind.strength(wind, now, Wind.DEFAULTS);
    const gear = {
      guards: hs.length > 0, shield: rows.some((r) => Weapons.style(r) === "shield"), lowers: Guard.swingLowers(ARMS, holds, CLONE, hand, worn),
      riseMs: Wind.raise(Guard.raiseMs(RAISE_MS, Guard.grams(ARMS, holds, CLONE), RAISE_G), strength, Wind.DEFAULTS),
      windowMs: rows.reduce((m, r) => Math.max(m, Number(r.parry_ms) > 0 ? Number(r.parry_ms) : PARRY_WINDOW), 0) || PARRY_WINDOW, restMs: PARRY_REST,
      up: guard.up, downAt: guard.up ? -Infinity : guard.downAt,
      own: light && light.def ? { windup: Number(light.def.windup_ms) || 0, active: Number(light.def.active_ms) || 0 } : null,
    };
    const warded = Ward.decide(ward, seen, steered, senses.belief, gear, K, now, rng);
    // (slice 4: its pace plans on its blows' real costs and its burdened dash, as main.js)
    const planSwing = (a) => {
      const h = a && (Weapons.swingFor(ARMS, holds, CLONE, a.kind, a.hand === "left" ? "left" : "right") || Weapons.swingFor(ARMS, holds, CLONE, a.kind));
      if (!h) return null;
      const mv = a.move || { fwd: 0, side: 0 }, style = Attack.style(h.row, h.grip);
      return { style, variant: Attack.variant({ fwd: mv.fwd || 0, side: mv.side || 0, ground: true, boost: false, crouch: false }, style, a.kind), windPm: h.def && h.def.wind_pm };
    };
    const burdenNow = SIM_UNBURDENED ? Move.burden(null) : Move.burden(Weapons.carried(ARMS, holds, CLONE), Weapons.weight(ARMS, "broadsword"), build);
    const paced = Pace.decide(pace, seen, warded.decision, senses.belief, { guard: warded.guard, ward, wind: Wind.DEFAULTS, gasping: Wind.gasping(wind, now), ready: now >= mind.nextAt, crouchDrop: CROUCH.drop, crouchMs: CROUCH.ms, chargeMs: K.chargeMs, swing: planSwing, burden: burdenNow }, K, now, rng);
    // (stage 3E-5: its gear, over Pace; the lines it sends modelled below)
    const hd = (n) => { const e = holds.get(`${CLONE}:${n}`); return e ? { ...e, row: ARMS.weapons[e.weapon] || null } : null; };
    const R = hd(1), L = hd(0), wHand = R && R.row && !["shield", "fists"].includes(Weapons.style(R.row)) ? R : L;
    const youSeen = Math.hypot(senses.vel[0], senses.vel[1]);
    const gctx = {
      guard: paced.guard, mine: { right: R, left: L }, grip: R && L && R.item === L.item ? 2 : 1, stowed,
      rack: rackside ? rackList() : [],
      blade: (w, h, g) => { const row = ARMS.weapons[w]; return row ? { row, style: Attack.style(row, g), grip: g, hand: h, rig } : null; },
      reach: (w, h, g) => { const row = ARMS.weapons[w]; return row ? Bout.reach(row, Attack.style(row, g), rig, g, h) : 0; },
      grips: (w) => Weapons.grips(ARMS, w, CLONE), speed: (SIM_UNBURDENED ? 1 : Move.burden(Weapons.carried(ARMS, holds, CLONE), Weapons.weight(ARMS, "broadsword"), build).step) * (Wind.gasping(wind, now) ? K.walk : RUN), youSpeed: Math.max(Move.C.sv_maxspeed * Move.C.WALK, youSeen || 0),
      you: P.weapon, swinging: !!fc.swing, pending: acts.length > 0, regearMs: K.regearMs,
    };
    // (the armour stand, slice 2: a new clone dresses at its stand first, Dress, as main.js)
    const prow = ARMS.weapons[P.weapon] || null;
    // (slice 3: a piece of its own destroyed by the scenario (C.lose: kinds): gone, not back on the stand)
    if (C.lose) { for (const k of C.lose) for (const p of Dress.KINDS[k]) cWorn[p] = 0; C.lose = null; }
    const dressed = Dress.decide(dress, seen, paced.decision, { worn: cWorn, hanging: cHanging, you: prow, youStyle: prow ? Attack.style(prow, Number(prow.hands) === 2 ? 2 : 1) : null, youMuscle: SIM_PLAYER_MUSCLE, swinging: !!fc.swing, struck: false, refused: false, speed: gctx.speed, youSpeed: gctx.youSpeed, wounds: 0, regearing: !!(kit.trip || kit.two) }, K, now);
    if (dress.phase === "back" && dress.from === now) dst.backAt.push(now / 1000); // (slice 3: when each trip back began)
    if (dressed.line) {
      dst.lines++;
      if (dst.firstTake === null) dst.firstTake = now / 1000;
      const [, , su, pi] = dressed.line.split(" ").map(Number), kind = Dress.KINDS.find((k) => k.includes(pi));
      acts.push({ at: now + 100, run: () => {
        for (const p of kind) {
          const i = cHanging.findIndex((h) => h.suit === su && h.piece === p);
          if (i < 0) continue;
          cHanging.splice(i, 1);
          if (cWorn[p]) cHanging.push({ suit: cWorn[p], piece: p });
          cWorn[p] = su;
        }
      } });
    }
    const geared = dressed.dressing ? { decision: dressed.decision, guard: false, line: null, say: dressed.say } : Gear.decide(kit, seen, paced.decision, gctx, K, now);
    if (kit.judged && !gst.judged) gst.judged = { ...kit.judged, at: now / 1000 };
    if (geared.decision.take !== undefined && geared.decision.take !== null && !gst.took) gst.took = { place: geared.decision.take, at: now / 1000 };
    let d = geared.decision;
    // (slice 5, as main.js: by a wall that stopped its last swing before it
    // met anyone it orders no blow and steps off it a while; stuck, none)
    if (shy && now >= shy.until) shy = null;
    if (shy || (cLive.stuck && now < cLive.stuck.until)) d = { ...d, attack: null, goal: shy ? Live.shyGoal(d.goal, shy.normal) : d.goal };
    if (cLive.stuck && now < cLive.stuck.until) walls.stuckMs += frameMs;
    if (geared.line) {
      gst.lines.push(geared.line);
      const [verb, , n] = geared.line.split(" "), key = `${CLONE}:${n === "1" || n === "2" ? (verb === "grip" ? 0 : n) : n}`;
      if (verb === "stow") acts.push({ at: now + 500, run: () => { stowed = holds.get(`${CLONE}:${n}`); holds.delete(`${CLONE}:${n}`); } });
      else if (verb === "draw") acts.push({ at: now + 500, run: () => { if (stowed) holds.set(`${CLONE}:${n}`, stowed); stowed = null; } });
      else if (verb === "grip" && n === "2") acts.push({ at: now + 100, run: () => { const w = holds.get(`${CLONE}:1`); if (w && !holds.get(`${CLONE}:0`)) holds.set(`${CLONE}:0`, w); } });
      else if (verb === "grip" && n === "1") acts.push({ at: now + 100, run: () => { const w = holds.get(`${CLONE}:1`), l = holds.get(`${CLONE}:0`); if (w && l && w.item === l.item) holds.delete(`${CLONE}:0`); } });
      void key;
    }
    if (d.take !== null && d.take !== undefined && d.takeFrom === "rack" && !acts.length) {
      const place = d.take, n = d.takeHand === "left" ? 0 : 1;
      gst.takes++;
      acts.push({ at: now + 300, run: () => { const v = rack.get(place); if (!v) return; const old = holds.get(`${CLONE}:${n}`); holds.set(`${CLONE}:${n}`, v); rack.set(place, old || null); } });
    }
    // the guard and the attack gate (main.js: Guard.key / Guard.wants)
    const mindGuard = !!geared.guard && !(cLive.stuck && now < cLive.stuck.until);
    const lowersNow = (!!fc.swing && Guard.swingLowers(ARMS, holds, CLONE, fc.swing.hand, worn));
    const wants = mindGuard && !lowersNow;
    if (wants && !guard.up) { guard.up = true; guard.upAt = now; }
    else if (!wants && guard.up) { guard.up = false; guard.downAt = now; }
    if (guard.up) st.guardMs += frameMs;
    // (main.js's gate: no order while its guard is wanted, unless the blow's hand does not lower it)
    const gated = (a) => wants && Guard.swingLowers(ARMS, holds, CLONE, a.hand === "left" ? "left" : "right", worn);
    // the frame's record
    const trueDist = Math.hypot(C.pos[0] - P.pos[0], C.pos[2] - P.pos[2]);
    const reach = truth.self.reach, strikeAt = Feet.strike(reach, 0.5);
    add(st.modes, d.mode || "plain", frameMs);
    const sayAll = [warded.say, paced.say, d.say].filter(Boolean).join(" | ");
    for (const s of [warded.say, paced.say]) if (s) add(st.says, s.replace(/\(.*?\)|\d+/g, "").trim(), frameMs);
    if (!fc.swing) st.dist.push(trueDist);
    // why it did not strike, on frames it could have: no swing running and the true player within its own reach
    const could = !fc.swing && trueDist <= reach;
    if (could && st.firstInReachAt === null) st.firstInReachAt = now;
    let why = null;
    if (could) {
      st.couldMs += frameMs;
      if (!fed.attack) why = `feet:${fed.intent}${now < mind.nextAt ? "/pause" : ""}${fed.intent === "hold" && feet.until !== null && now < feet.until ? "/dwell" : ""}`;
      else if (!steered.attack) why = `senses:${senses.belief && senses.belief.kind}`;
      else if (!warded.decision.attack) why = `ward:${warded.say || "guard"}`;
      else if (!d.attack) why = `pace:${paced.say || "?"}`;
      else if (gated(d.attack)) why = "gate:guard wanted";
      if (why) add(st.why, why.replace(/\(.*?\)|\d+/g, ""), frameMs);
    }
    // the attack, as main.js gives it
    if (d.attack && !gated(d.attack) && !fc.swing) {
      const a = d.attack, held = Weapons.swingFor(ARMS, holds, CLONE, a.kind, a.hand === "left" ? "left" : "right") || Weapons.swingFor(ARMS, holds, CLONE, a.kind);
      if (held) {
        const def = Wind.tired(held, strength, Wind.DEFAULTS).def;
        const mv = a.move || { fwd: 0, side: 0 };
        const style = Attack.style(held.row, held.grip);
        // (crouched as main.js crouches it: its mind's crouch, or an order
        // over a downed player, Crouch.cloneWants)
        const crouched = Crouch.cloneWants(d, { order: a }, P.down);
        const variant = Attack.variant({ fwd: mv.fwd || 0, side: mv.side || 0, ground: true, boost: false, crouch: crouched }, style, a.kind);
        const blade = { row: held.row, style, grip: held.grip || 1, hand: held.hand === "left" ? "left" : "right", rig };
        // (crouched: it asks its aim plus the drop, from a root the drop lower: Crouch.aimHeight)
        // (a finishing blow sinks it further: Crouch.dropFor)
        const drop = crouched ? Crouch.dropFor(variant, CROUCH.drop) : 0, height = Crouch.aimHeight(a.height ?? 1.3, drop);
        fc.swing = { t0: now, kind: a.kind, variant, style, windPm: held.def.wind_pm, hand: blade.hand, holdMs: a.holdMs || 0, windup: def.windup_ms, active: def.active_ms, recover: def.recover_ms, blade, height, drop, best: { d: Infinity }, target: a.target || null, paid: false, down: P.down };
        st.blows++;
        if (P.down) gst.blowsDown++;
        if (st.firstBlowAt === null) st.firstBlowAt = now;
        if (lastBlowAt !== null) st.gaps.push(now - lastBlowAt);
        lastBlowAt = now;
        if (trace) st.log.push(`${(now / 1000).toFixed(2)} blow ${a.kind} ${variant} ${a.target || ""} bearErr=${wrap(yawFacing(C.pos, P.pos) - C.yaw).toFixed(2)} d=${trueDist.toFixed(2)} reach=${reach.toFixed(2)} ${sayAll}`);
      }
    }
    // the swing runs: the blade over its active stage against the true body
    if (fc.swing) {
      const s = fc.swing, a0 = s.t0 + s.windup + s.holdMs, e = now - a0;
      if (s.holdMs > 0 && now < a0) Wind.step(wind, 0, {}, now, Wind.DEFAULTS); // (held)
      if (!s.paid && now >= a0) { Wind.spend(wind, Wind.swingCost({ ...s, charge: Math.min(1, s.holdMs / K.chargeMs) }, Wind.DEFAULTS), now, Wind.DEFAULTS); s.paid = true; }
      if (e >= 0 && e <= s.active) {
        const path = Bout.trialPath(s.blade, s.kind, s.variant, s.height);
        if (path && path.length) {
          const i = Math.min(path.length - 1, Math.round((e / s.active) * (path.length - 1)));
          const rx = P.pos[0] - C.pos[0], rz = P.pos[2] - C.pos[2], y = C.yaw;
          const fwd = -(rx * Math.sin(y) + rz * Math.cos(y)), right = rx * Math.cos(y) - rz * Math.sin(y);
          const down = (q) => [q[0], q[1] - s.drop, q[2]];
          // the player's right, in the clone's frame (a body at yaw y has its right at (cos y, −sin y))
          const wr = [Math.cos(P.yaw), -Math.sin(P.yaw)], Rl = [wr[0] * Math.cos(y) - wr[1] * Math.sin(y), wr[0] * Math.sin(y) + wr[1] * Math.cos(y)];
          // (lying: the blade, put in the world, against the lying body's voxels)
          const world = (q) => [C.pos[0] + q[0] * Math.cos(y) + q[2] * Math.sin(y), q[1], C.pos[2] - q[0] * Math.sin(y) + q[2] * Math.cos(y)];
          // (slice 5: a wall or the floor met on the way stops it there:
          // nothing after counts; a point driven in fast enough sticks, held
          // until its pull is done, the clone pulling at once)
          const wb = { base: world(down(path[i].base)), tip: world(down(path[i].tip)) };
          const g = !SIM_NO_WALLS && !s.wall && s.prevWB ? Live.crossing(s.prevWB, wb) : -1;
          if (g >= 0) {
            const o = Live.outOf(Live.blend(s.prevWB, wb, Math.min(1, g + 1e-3)));
            s.wall = { normal: o.normal };
            walls.swingStops++;
            const ax = [0, 1, 2].map((k) => wb.tip[k] - wb.base[k]), al = Math.hypot(...ax), axis = ax.map((x) => x / al);
            const v = [0, 1, 2].map((k) => (wb[o.end][k] - s.prevWB[o.end][k]) / dt);
            if (Live.sticks(s.blade.row, o.end, v, axis, o.normal)) {
              const pull = Live.pullMs(v[0] * axis[0] + v[1] * axis[1] + v[2] * axis[2], Live.push(s.blade.grip, strength, SIM_MUSCLE));
              s.recover += pull; walls.swingStuck++; walls.stuckMs += pull;
            }
          }
          s.prevWB = wb;
          const hit = s.wall ? { d: Infinity } : P.down ? bladeToLying(lying(fall), P.pos, P.yaw, wb.base, wb.tip) : bladeToBody(down(path[i].base), down(path[i].tip), [right, -fwd], Rl);
          if (hit.d < s.best.d) s.best = hit;
        }
      }
      if (now >= a0 + s.active + s.recover) {
        // judged: landed, guarded or missed
        const b = s.best;
        if (b.d <= 0) {
          const f = b.y / 1.8;
          const sGuard = P.guard === null ? null : P.guard < -0.33 ? "low" : P.guard > 0.33 ? "high" : "mid";
          const g = Blade.guarded({ guard: sGuard, shield: null }, f, b.side);
          // (a shield's shove on the guard: modelled as the server's guard
          // load at its most, the guard knocked open SHOVE_OPEN_MS)
          if (g && s.blade.style === "shield") P.openUntil = now + SHOVE_OPEN_MS;
          Gear.blow(kit, g ? "guarded" : "landed");
          if (s.blade.style === "shield") gst.shoveMet++;
          // (slice 3b: on a piece the blow does not get through: turned)
          const turned = !g && !!suits && !s.down && !Blade.through(s.blade.row, s.variant, suits, partMet(b.part, b.y));
          if (turned) st.turned++;
          else if (g) st.guarded++; else { st.landed++; if (s.down) { gst.landedDown++; gst.partsDown[b.part] = (gst.partsDown[b.part] || 0) + 1; } if (st.firstLandAt === null) st.firstLandAt = now; }
        } else { st.missed++; st.misses.push(b.d); Gear.blow(kit, "missed"); if (s.blade.style === "shield") gst.shoveMissed++; }
        if (trace) st.log.push(`${(now / 1000).toFixed(2)}   [bearErr ${wrap(yawFacing(C.pos, P.pos) - C.yaw).toFixed(2)} d ${trueDist.toFixed(2)}] -> ${b.d <= 0 ? `on the ${b.part}` : `miss by ${b.d.toFixed(2)}, nearest the ${b.part}`} at y ${Number.isFinite(b.y) ? b.y.toFixed(2) : "-"}`);
        if (s.wall && !(b.d <= 0)) { shy = { until: now + Live.SHY_MS, normal: s.wall.normal }; walls.shy++; }
        mindSwing = fc.swing;
        fc.swing = null;
      }
    }
    if (mindSwing && fc.swing !== mindSwing) { Mind.swung(mind, Math.min(now, mindSwing.t0 + mindSwing.windup + mindSwing.holdMs + mindSwing.active + mindSwing.recover), K, rng); }
    mindSwing = fc.swing;
    // the dash and the walk (Clone.step), paying the dash and the run
    // (wary of the player's live weapon: it creeps and does not dash in, Live.wary)
    const wary = Live.wary(C.pos, pBlade, Live.BODY_REACH, d.goal ? [d.goal[0], 0, d.goal[1]] : null);
    if (wary) live.waryS += dt;
    // (slice 4: what it carries burdens its feet, as main.js: Move.burden;
    // DUEL_SIM_UNBURDENED=1 leaves it out, for a before/after)
    const bd = SIM_UNBURDENED ? Move.burden(null) : Move.burden(Weapons.carried(ARMS, holds, CLONE), Weapons.weight(ARMS, "broadsword"), build);
    const walkK = K.walk * bd.step, runK = RUN * bd.step;
    const dashAsk = d.dash && !guard.up && !Wind.gasping(wind, now) && wind.wind > 0 && !(wary && d.dashIn);
    if (dashAsk && !C.dash) { Wind.spend(wind, Wind.cost("dash", { scale: bd.dashCost }, Wind.DEFAULTS), now, Wind.DEFAULTS, { defer: true }); }
    const runs = !!d.run && !Wind.gasping(wind, now) && runK > walkK;
    const walk0 = runs ? walkK + (runK - walkK) * strength : Number.isFinite(d.pace) ? Math.min(walkK, d.pace) : walkK;
    const walk = wary ? Math.min(walk0, Live.CREEP) : walk0;
    const moved = Clone.step(C, dt, senses.belief ? seen.other.pos : P.pos, 0, { goal: d.goal, face: d.face, walk, turn: fc.swing ? undefined : Overhead.DEFAULTS.over_turn * Math.PI / 180 }, undefined,
      dashAsk ? { dash: true, boostScale: (Number.isFinite(d.dashScale) ? d.dashScale : 1) * bd.dash, down: false, toward: !!d.dashIn } : undefined);
    // (the bodies do not pass through each other: the clone is held off the
    // player's body, Move.BODY_RADIUS each, as the game's blockers hold it)
    {
      const ox = C.pos[0] - P.pos[0], oz = C.pos[2] - P.pos[2], od = Math.hypot(ox, oz), least = 2 * Move.BODY_RADIUS;
      if (od < least) {
        const ux = od > 1e-6 ? ox / od : Math.sin(C.yaw), uz = od > 1e-6 ? oz / od : Math.cos(C.yaw);
        C.pos[0] = P.pos[0] + ux * least;
        C.pos[2] = P.pos[2] + uz * least;
        if (C.dash) C.dash = null;
      }
    }
    if (!C.dash) Wind.dashEnded(wind, now, Wind.DEFAULTS);
    // the live weapons this frame (see the header): the player's (one
    // item, no swing running) on the clone, the clone's (no swing, guard
    // down) on the player
    {
      const prow = ARMS.weapons[P.weapon] || null;
      const pheld = prow && !P.down ? { row: prow, grip: Number(prow.hands) === 2 ? 2 : 1, hand: "right" } : null;
      pBlade = liveBlade(pLive, pheld, P.pos, P.yaw, 1, !ps, dt, 0, now, null, SIM_PLAYER_MUSCLE);
      if (pheld) pLive.grip = pheld.grip;
      const ch = Weapons.swingFor(ARMS, holds, CLONE, "light");
      const cheld = ch && !ch.bare && ch.row ? { row: ch.row, grip: ch.grip || 1, hand: ch.hand === "left" ? "left" : "right" } : null;
      // (its weapon follows its look's pitch, main.js's lookAt from its head
      // to the player's: both heads 1.65 m up here, the scripted player
      // neither crouching nor leaping, so level)
      const cBlade = liveBlade(cLive, cheld, C.pos, C.yaw, strength, !fc.swing && !guard.up, dt, 0, now, walls, SIM_MUSCLE);
      if (cheld) cLive.grip = cheld.grip;
      // (slice 3: the two live weapons meeting, before either's body contact)
      if (!SIM_NO_MEETINGS) liveMeeting(pLive, pBlade, pPrev, cLive, cBlade, cPrev, now, dt, meetTr, live.met);
      pPrev = pBlade; cPrev = cBlade;
      const cMoving = Math.hypot(C.pos[0] - cMovedAt[0], C.pos[2] - cMovedAt[2]) > 0.002;
      cMovedAt = C.pos.slice();
      liveContact(pLive, pBlade, C.pos, C.yaw, now, dt, live.onClone, cMoving);
      liveContact(cLive, cBlade, P.pos, P.yaw, now, dt, live.onPlayer, false);
    }
    const ran = runs && moved.speed > walkK + 0.05;
    if (!fc.swing || fc.swing.paid) Wind.step(wind, frameMs, { running: ran, air: false, dashing: !!C.dash, holding: !!fc.swing && !fc.swing.paid && fc.swing.holdMs > 0, swinging: !!fc.swing, guarding: guard.up }, now, Wind.DEFAULTS);
    st.frames++;
    { const g = Wind.gasping(wind, now); wst.sum += wind.wind; wst.min = Math.min(wst.min, wind.wind); if (g && !wst.gasping) wst.gasps++; if (g) wst.gaspMs += frameMs; wst.gasping = g; }
    if (trace && trace.from !== undefined && now >= trace.from && now <= trace.to && fr % 3 === 0) st.log.push(`  ${(now / 1000).toFixed(2)} C=${C.pos[0].toFixed(2)},${C.pos[2].toFixed(2)} P=${P.pos[0].toFixed(2)},${P.pos[2].toFixed(2)} seenP=${seen.other.pos[0].toFixed(2)},${seen.other.pos[2].toFixed(2)} goal=${d.goal ? d.goal.map((x) => x.toFixed(2)).join(",") : "-"} pace=${d.pace} run=${!!d.run} intent=${d.intent} att=${!!fed.attack} next=${(mind.nextAt / 1000).toFixed(2)}`);
    if (trace && fr % 30 === 0) st.log.push(`${(now / 1000).toFixed(2)} d=${trueDist.toFixed(2)} seen=${Math.hypot(C.pos[0] - seen.other.pos[0], C.pos[2] - seen.other.pos[2]).toFixed(2)}${feet.blow ? ` stand=${feet.blow.stand.toFixed(2)} faceErr=${wrap(feet.blow.face - C.yaw).toFixed(2)}` : ""} wind=${Math.round(wind.wind)} mode=${d.mode} intent=${d.intent} guard=${guard.up ? 1 : 0} ${sayAll}`);
  }
  const min = seconds / 60;
  const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN);
  return {
    loadout, scenario, seed, seconds,
    blowsPerMin: st.blows / min, landShare: st.blows ? st.landed / Math.max(1, st.landed + st.missed + st.guarded + st.turned) : 0,
    landed: st.landed, missed: st.missed, guarded: st.guarded, turned: st.turned, suit, blows: st.blows,
    firstBlowS: st.firstBlowAt === null ? null : st.firstBlowAt / 1000, firstLandS: st.firstLandAt === null ? null : st.firstLandAt / 1000,
    inReachS: st.firstInReachAt === null ? null : st.firstInReachAt / 1000,
    meanGapS: mean(st.gaps) / 1000, guardShare: st.guardMs / (seconds * 1000), holdDist: mean(st.dist),
    reach: Bout.view(fc, true, self(0), { pos: P.pos, posture: 0, caps: null, id: PLAYER, radius: Move.BODY_RADIUS }, [], rig, null).self.reach,
    wind: { mean: wst.sum / Math.max(1, st.frames), min: wst.min, gasps: wst.gasps, gaspS: wst.gaspMs / 1000 },
    modes: st.modes, why: st.why, says: st.says, couldS: st.couldMs / 1000, missBy: mean(st.misses), log: st.log, live, walls,
    dress: Dress.on(K) ? { took: dress.took, lines: dst.lines, firstTake: dst.firstTake, ended: dress.ended === null ? null : dress.ended / 1000, why: dress.why, broke: dress.broke, worn: Dress.KINDS.map((k) => cWorn[k[k.length - 1]]).join(""), back: { trips: dress.back.trips, took: dress.back.took, broke: dress.back.broke, why: dress.back.why.slice(), at: dst.backAt.slice() } } : null,
    gear: { trips: kit.trips, tripsPerMin: kit.trips / min, takes: gst.takes, shoves: kit.shoves, stows: gst.lines.filter((l) => l.startsWith("stow")).length, grips2: gst.lines.filter((l) => l === "grip 2 2").length, draws: gst.lines.filter((l) => l.startsWith("draw")).length, blowsDown: gst.blowsDown, landedDown: gst.landedDown, partsDown: gst.partsDown, shoveMet: gst.shoveMet, shoveMissed: gst.shoveMissed, holds: [...holds].filter(([k]) => k.startsWith(`${CLONE}:`)).map(([k, v]) => `${k}=${v.weapon}`).join(" "), stowed: stowed && stowed.weapon, lines: gst.lines, judged: gst.judged || null, took: gst.took || null },
  };
}

export function table(seconds = 40, seeds = [1, 2, 3], scenarios = Object.keys(SCENARIOS), loadouts = Object.keys(LOADOUTS), knobs = {}, build = null, playerBuild = null) {
  const rows = [];
  for (const sc of scenarios) for (const lo of loadouts) {
    const rs = seeds.map((seed) => simulate({ loadout: lo, scenario: sc, seed, seconds, knobs, build, playerBuild }));
    const avg = (f) => rs.reduce((x, r) => x + (f(r) ?? NaN), 0) / rs.length;
    const firsts = rs.map((r) => r.firstLandS).filter((x) => x !== null);
    rows.push({
      scenario: sc, loadout: lo, bpm: avg((r) => r.blowsPerMin), land: rs.reduce((x, r) => x + r.landed, 0) / Math.max(1, rs.reduce((x, r) => x + r.landed + r.missed + r.guarded + r.turned, 0)),
      suit: rs[0].suit, turned: rs.reduce((x, r) => x + r.turned, 0), landed: rs.reduce((x, r) => x + r.landed, 0),
      dress: rs[0].dress ? { ended: Math.max(...rs.map((r) => r.dress.ended ?? Infinity)), took: rs.reduce((x, r) => x + r.dress.took, 0), broke: rs.filter((r) => r.dress.broke).length, worn: [...new Set(rs.map((r) => r.dress.worn))].join(","),
        back: { trips: rs.reduce((x, r) => x + r.dress.back.trips, 0), took: rs.reduce((x, r) => x + r.dress.back.took, 0), broke: rs.reduce((x, r) => x + r.dress.back.broke, 0), seeds: rs.filter((r) => r.dress.back.trips).length, first: rs.map((r) => r.dress.back.at[0]).filter((x) => x !== undefined) } } : null,
      trips: rs.reduce((x, r) => x + r.gear.trips, 0), held: rs.map((r) => r.gear.holds.replace(/\d+:\d=/g, "")),
      guarded: rs.reduce((x, r) => x + r.guarded, 0), firstLand: firsts.length ? Math.max(...firsts) : null, firstBlow: Math.max(...rs.map((r) => r.firstBlowS ?? Infinity)),
      wind: avg((r) => r.wind.mean), windMin: Math.min(...rs.map((r) => r.wind.min)), gasps: rs.reduce((x, r) => x + r.wind.gasps, 0),
      gap: avg((r) => r.meanGapS), guard: avg((r) => r.guardShare), dist: avg((r) => r.holdDist), reach: rs[0].reach,
      why: rs.reduce((o, r) => { for (const [k, v] of Object.entries(r.why)) o[k] = (o[k] || 0) + v / 1000 / rs.length; return o; }, {}),
      modes: rs.reduce((o, r) => { for (const [k, v] of Object.entries(r.modes)) o[k] = (o[k] || 0) + v / 1000 / rs.length; return o; }, {}),
      live: rs.reduce((o, r) => { for (const w of ["onClone", "onPlayer"]) for (const k of ["n", "hurt", "moving"]) o[w][k] += r.live[w][k]; for (const k of ["n", "stopped", "through"]) o.met[k] += r.live.met[k]; o.waryS += r.live.waryS / rs.length; return o; }, { onClone: { n: 0, hurt: 0, moving: 0 }, onPlayer: { n: 0, hurt: 0, moving: 0 }, waryS: 0, met: { n: 0, stopped: 0, through: 0 } }),
    });
  }
  return rows;
}

const f2 = (x) => (x === null || !Number.isFinite(x) ? "  -  " : x.toFixed(2));
export function print(rows, detail = false) {
  const out = ["scenario  loadout        blows/min land%  guarded firstLand(s,worst) firstBlow(s) gap(s) guard%  dist  reach wind(mean,min) gasps"];
  for (const r of rows) {
    out.push(`${r.scenario.padEnd(9)} ${r.loadout.padEnd(14)} ${r.bpm.toFixed(1).padStart(8)} ${(100 * r.land).toFixed(0).padStart(5)} ${String(r.guarded).padStart(7)} ${f2(r.firstLand).padStart(18)} ${f2(r.firstBlow).padStart(12)} ${f2(r.gap).padStart(6)} ${(100 * r.guard).toFixed(0).padStart(6)} ${f2(r.dist)} ${f2(r.reach)} ${r.wind.toFixed(0).padStart(5)} ${r.windMin.toFixed(0).padStart(4)} ${String(r.gasps).padStart(4)}`);
    if (detail) {
      const top = (o) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, v]) => `${k} ${v.toFixed(1)}s`).join("; ");
      out.push(`    why not: ${top(r.why)}`);
      out.push(`    modes:   ${top(r.modes)}`);
      // (slice 3b: against a suit, what was turned and what it ended holding)
      if (r.suit) {
        const ended = Object.entries(r.held.reduce((o, h) => ((o[h] = (o[h] || 0) + 1), o), {})).map(([h, n]) => `${h} ×${n}`).join(", ");
        out.push(`    armour:  suit ${r.suit}; landed ${r.landed}, turned ${r.turned}; rack trips ${r.trips}; ended holding ${ended}`);
      }
      // (the armour stand, slice 2: when it was dressed (the worst seed),
      // the takes, what it wore by kind head to feet (0 none .. 4 heavy
      // plate), the seeds it broke off in)
      if (r.dress) out.push(`    stand:   dressed by ${f2(r.dress.ended)}s; took ${r.dress.took}; wore ${r.dress.worn}; broke off ${r.dress.broke}; landed ${r.landed}, turned ${r.turned}`);
      // (slice 3: its trips back mid-fight: how many, in how many seeds, the
      // takes, broken off, and when the first began (earliest, latest))
      if (r.dress) { const b = r.dress.back; out.push(`    back:    ${b.trips} trips in ${b.seeds} seeds; took ${b.took}; broke off ${b.broke}${b.first.length ? `; first at ${f2(Math.min(...b.first))}..${f2(Math.max(...b.first))}s` : ""}`); }
    }
  }
  return out.join("\n");
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const seconds = Number(process.argv[2]) || 40, seeds = Array.from({ length: Number(process.argv[3]) || 3 }, (_, i) => i + 1);
  const only = process.argv[4] ? process.argv[4].split(",") : undefined;
  // (a fifth word: the clone's named body, BUILDS; a sixth: loadouts)
  // (and a seventh: the player's named body)
  const build = process.argv[5] ? BUILDS[process.argv[5]] : null, loadouts = process.argv[6] ? process.argv[6].split(",") : undefined;
  const playerBuild = process.argv[7] ? BUILDS[process.argv[7]] : null;
  console.log(print(table(seconds, seeds, only, loadouts, {}, build, playerBuild), true));
}
