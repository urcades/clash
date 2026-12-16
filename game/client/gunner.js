// The clone and the gun (ranged, part 3, slice 4; the design's section 7,
// the owner's). A layer over Archer: main.js wires it after the Archer and
// before the Thrower. Pure but for its own small memory `s`; its chance is
// the `rng` it is given. It fires, recoils, reloads and is drawn by the
// player's own code (Gun.shot, Gun.settle, Gun.reloadMs, the `fire` and
// `reload` lines): only the choosing is its own.
//
//   Gunner.create() → s;  Gunner.reset(s) (a new clone: its mind afresh)
//   Gunner.decide(s, view, d, ctx, knobs, now, rng) → { decision, guard,
//     lines, say, fire }: off (no ctx, knobs.on false, not fighting), `d`
//     itself, ctx.guard, and a reload it had going let go (`reload 2 2`).
//     `lines`: wire lines to send now (`reload 2 0|1|2`, the put line).
//     `fire`: { round, from (m), dir (unit) }: the round it fires now (the
//     host sends `fire 2 …`, flies it as the player's, and kicks the
//     clone's own recoil by Gun.shot).
//     knobs: Archer.knobs's (on: clone.archer; aimRad: clone.aim_mrad).
//     ctx: { guard (the layers below's), gun (Gun.held's: { item, weapon,
//     hand, row } or null), hands (1|2 on it), loaded ([round ids] loaded,
//     not flying, first first), spare (how many spare), reloadMs (gun.reload_ms),
//     recoil (its own: Gun.recoilNew's), vel ([x, y, z] m/s: its own),
//     dragC (the round's drag a metre), sees (its senses see the player
//     now), swinging, locked, youReach (m), putLine (the line that puts
//     the gun down at its feet) }
//
// With a gun in hand it keeps NEAR_M..FAR_M off: farther, or not seeing
// you, it comes in by the layers below's way (round walls; runs past
// RUN_PAST more); nearer than NEAR_M it
// backs off, firing as it goes (no change-over: a round up close goes
// through plate). It fires in bursts: BURST rounds (drawn) at the gun's
// cycle (a gun that does not fire on, its cycle plus PULL_MS a pull), then
// PAUSE_MS (drawn) for its recoil to settle. Each round is aimed at your
// chest (Archer.target: your thighs behind a raised shield, the middle of
// you when you are down), led for the flight (Archer.aim), off by the
// spread `aimRad` and by its recoil not yet settled (it fires where the
// gun points). It fires only while it sees you (or remembers you), you
// live, and it is not swinging.
// Empty: with spare rounds it reloads (`reload 2 0`, then `reload 2 1`
// after Gun.reloadMs), standing; with you nearer than RELOAD_ROOM it backs
// off first (cornered, it reloads where it is). You coming within your
// reach of it lets the reload go (`reload 2 2`: a revolver keeps the
// rounds already in). With no rounds at all it puts the gun down at its
// feet (its feet re-arm: Gear takes it to the rack).
window.Gunner = (() => {
  const NEAR_M = 3, FAR_M = 18; // m: the range it keeps
  const FIRE_M = 35; // m: it fires at you this near, seen (walking in too)
  const SETTLE = 3; // m inside FAR_M it walks in to
  const RUN_PAST = 4; // m past FAR_M it runs
  const BURST_AUTO = [3, 6], BURST_SEMI = [2, 3]; // rounds a burst (drawn)
  const PULL_MS = 180; // ms a pull of the trigger adds to a gun that does not fire on
  const PAUSE_MS = [500, 900]; // ms between bursts (drawn)
  const RELOAD_ROOM = 6; // m: nearer than this it backs off before reloading
  const BACK_STEP = 2; // m each goal it backs off toward
  const CORNERED = 0.3; // m: a backing goal this short means it cannot back
  const limit = () => (window.Place ? window.Place.current().half : 12) - 1.5;
  const clampLim = (x) => Math.max(-limit(), Math.min(limit(), x));
  const yawTo = (from, to) => Math.atan2(from[0] - to[0], from[1] - to[1]);
  const num = (v, or) => (Number.isFinite(Number(v)) ? Number(v) : or);
  const drawn = (rng, [lo, hi]) => lo + (hi - lo) * rng();

  const create = () => ({ burst: 0, readyAt: -Infinity, reload: null, shots: 0, bursts: 0, reloads: 0, reloadsStopped: 0, puts: 0, putAt: -Infinity });
  const reset = (s) => Object.assign(s, create(), { shots: s.shots, bursts: s.bursts, reloads: s.reloads, reloadsStopped: s.reloadsStopped, puts: s.puts });

  // The look `dir` (unit) turned by the recoil `r` ({ up, aside } rad):
  // the gun points where the kick left it.
  function kicked(dir, r) {
    if (!r || !(Math.abs(r.up) > 1e-9 || Math.abs(r.aside) > 1e-9)) return dir.slice();
    const yaw = Math.atan2(dir[0], dir[2]) + r.aside;
    const pitch = Math.max(-1.5, Math.min(1.5, Math.asin(Math.max(-1, Math.min(1, dir[1]))) + r.up));
    const cp = Math.cos(pitch);
    return [Math.sin(yaw) * cp, Math.sin(pitch), Math.cos(yaw) * cp];
  }

  // (slice 5i: the decision is the core's, crates/core/src/gunner.rs; it
  // is handed only what it reads)
  const viewOf = (v) => v && {
    self: v.self && { pos: v.self.pos, radius: v.self.radius },
    other: v.other && { pos: v.other.pos, radius: v.other.radius, alive: v.other.alive, down: v.other.down, centre: v.other.centre, chest: v.other.chest, vel: v.other.vel, look: v.other.look && { guard: v.other.look.guard }, hands: v.other.hands && { shield: v.other.hands.shield } },
  };
  const rowOf = (r) => r && { auto: r.auto, round_ms: r.round_ms, pellets: r.pellets, mag: r.mag, speed_mm_s: r.speed_mm_s, cycle_ms: r.cycle_ms };
  const ctxOf = (c) => c && {
    guard: c.guard, gun: c.gun && { row: rowOf(c.gun.row) }, loaded: c.loaded, spare: c.spare, reloadMs: c.reloadMs, recoil: c.recoil && { up: c.recoil.up, aside: c.recoil.aside },
    dragC: c.dragC, sees: c.sees, swinging: c.swinging, locked: c.locked, youReach: c.youReach, putLine: c.putLine,
  };
  // gunner_decide's arguments, the decision at 2 (slice 5r)
  const args = (s, view, d, ctx, knobs, now) => [s, viewOf(view), d, ctxOf(ctx), knobs, now, limit(), (window.Place && window.Place.current() ? window.Place.current().zMore || 0 : 0)];
  function took(s, [s2, out]) {
    Object.assign(s, s2);
    return out;
  }
  function decide(s, view, d, ctx, knobs, now, rng = Math.random) {
    const [s0, v, dd, c, k, t, lim, zm] = args(s, view, d, ctx, knobs, now);
    return took(s, window.Core.gunnerDecide(s0, v, dd, c, k, t, rng, lim, zm));
  }

  return { create, reset, decide, args, took, kicked, NEAR_M, FAR_M, SETTLE, RUN_PAST, FIRE_M, BURST_AUTO, BURST_SEMI, PULL_MS, PAUSE_MS, RELOAD_ROOM };
})();
