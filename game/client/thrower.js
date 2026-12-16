// The clone and throwing (ranged, part 2, slice 2; the throwing design's
// section 5, the owner's "1:1"). A layer over Archer, the last in its
// mind's stack: main.js and the duel simulator wire it alike. Pure but for
// its own small memory `t`; its chance is the `rng` it is given. It throws
// through the player's own wind-up and throw (main.js's throwWindUp and
// throwLaunch: the `windup 2 <hand>` and `throw 2 …` lines, the flight by
// Throw's code); its aim is the Archer's.
//
//   Thrower.create() → t;  Thrower.reset(t) (a new clone: its mind afresh)
//   Thrower.knobs(values) → { on (clone.throw), nearM (clone.throw_near_mm),
//     farM (clone.throw_far_mm), waitMs (clone.throw_wait_ms) }
//   Thrower.pick(ctx) → what it would throw: { hand (0 left, 1 right),
//     item, weapon, row, shape, hands }, or null (nothing worth throwing)
//   Thrower.reaches(from, at, speed, c) → whether a thing thrown from
//     `from` at `speed` (m/s), drag `c`, reaches `at` (m) by the arc
//   Thrower.decide(t, view, d, ctx, knobs, aimK, now, rng) → { decision,
//     guard, windup, letDown, throw, line, say }: off, `d` itself, ctx.guard.
//     `windup`: the hand (0, 1) to wind up now (the host's throwWindUp), or
//     null. `letDown`: its wind-up let down now (throwLetDown). `throw`:
//     { from (m), dir (unit) }: thrown now (throwLaunch, its own velocity
//     added there). `line`: a wire line to send now (`draw 2 <h>`), or null.
//     aimK: Archer.knobs (its `aimRad`, `weaveM`).
//     ctx: { guard (the layers below's), bow (it holds a bow), winding (its
//     wind-up as the host has it: { hand, item, since } or null), mine: {
//     right, left } (each { item, weapon, row, shape (Throw.shapeOf), hands
//     (1, or 2: the one item in both), bow (slice 3: it is a bow) } or
//     null), bowThrow (slice 3: the Archer wants its bow thrown now:
//     Archer.decide's throwBow), stowed ({ weapon, shape }
//     or null), throwK (Throw.knobs), muscle (per mille), armPm (1000, or
//     lodged.arm_pm with an arrow in a throwing arm), wind (its wind), sees,
//     swinging, wrapping, locked, struck (a blow landed on it since the last
//     frame), pulling (the Archer pulls an arrow out of it), shield (it holds
//     a shield), incoming (a thing you threw is in flight) }
//
// What it throws (Thrower.pick): what flies point first (its spear, a
// dagger; Throw's `point` shape) in either hand, else its weapon (end over
// end) when another weapon is stowed (sheathed). Never a shield, the
// gloves or the fist (they are not thrown, or not worth it). A bow only
// when the Archer says (slice 3, ctx.bowThrow: you came inside its near
// range and its stowed weapon is free to draw): then it winds the bow up
// at once, standing, and throws it at a full wind-up, or at what it has
// (at least throw.least_pm) when you come within its striking distance +
// Archer.CLOSE_PAD; then it draws its stowed weapon, as after any throw.
// When: from the fight (not resting), seeing you, you up, its wind not
// spent, no swing running, nothing in its hands' way (a bow: Archer has
// it; a pull: the Archer's), you between `nearM` and `farM` off for
// `waitMs` on end without its closing on you by CLOSED_M (you are keeping
// away: it has tried to close and could not; closer, it looks again),
// and what it holds reaches you by the arc. Never nearer than nearM: it
// never throws its only weapon at close range.
// The wind-up: it stands and faces you (as when it draws) for a full one
// (throw.windup_ms; Throw.sharePm), then throws: aimed by the Archer's arc
// (Archer.aim) for the thing's own speed (Throw.fullSpeed: its mass, the
// hands on it, its muscle, an arrow in the arm) and drag (Throw.dragPerM),
// at your chest as it sees you (your thighs behind a raised shield:
// Archer.target), led by your seen pace, off by the spread aimK.aimRad. It
// can miss. A blow, a swing, its wind spent, your coming within its
// striking distance + Archer.CLOSE_PAD, losing sight of you, leaving the
// fight, or your getting out of its reach (where its lead puts you) lets it
// down.
// After a throw: with a weapon stowed it draws it into the hand that threw
// (`draw 2 <h>`, Gear's line), then fights (it closes); with none, it is
// left as it is: unarmed, its feet re-arm by their ordinary rule (Feet's
// arsenal: the cheapest weapon to reach, on the floor or the rack, which is
// what it threw when that lies on its side of you; picked up by the
// ordinary floor take). A thrown point lodged in it is pulled as an arrow
// is (the Archer's pull: Lodged sees it as an arrow).
// Facing your wind-up: while it sees you wind up a throw, or a thing you
// threw is in flight, from the fight and farther than its striking distance
// + Archer.CLOSE_PAD, it sidesteps as it closes on your bow (Archer.weave:
// AHEAD_M on toward you, aimK.weaveM to a side that changes every
// Archer.WEAVE_MS), running; with a shield it raises it, and walks.
window.Thrower = (() => {
  const DRAW_RETRY_MS = 1000; // ms between asking to draw (a draw not seen answered is asked again)
  const DRAW_GIVE_MS = 5000; // ms after the throw it gives up drawing
  const REACH_ERR = 0.3; // m: a throw whose arc passes farther than this from the mark does not reach
  const CLOSED_M = 1; // m it must have closed on you over waitMs for you not to be keeping away

  const num = (v, or) => (Number.isFinite(Number(v)) ? Number(v) : or);
  function knobs(values) {
    const v = values || {};
    return {
      on: num(v["clone.throw"], 1000) > 0,
      nearM: Math.max(0, num(v["clone.throw_near_mm"], 4000000)) / 1e6,
      farM: Math.max(0, num(v["clone.throw_far_mm"], 10000000)) / 1e6,
      waitMs: Math.max(0, num(v["clone.throw_wait_ms"], 1500000)) / 1000,
    };
  }

  const create = () => ({ inBand: null, weave: null, threw: null, throws: 0, letdowns: 0, draws: 0, dodgeMs: 0, lastAt: null });
  const reset = (t) => Object.assign(t, create(), { throws: t.throws, letdowns: t.letdowns, draws: t.draws, dodgeMs: t.dodgeMs });

  const yawTo = (from, to) => Math.atan2(from[0] - to[0], from[1] - to[1]);
  const weaponShape = (shape) => shape === "point" || shape === "tumble";

  function pick(ctx) {
    const mine = (ctx && ctx.mine) || {};
    const R = mine.right, L = mine.left;
    let held = [];
    if (R && L && R.item === L.item) held.push({ hand: 1, ...R, hands: 2 });
    else {
      if (R) held.push({ hand: 1, ...R, hands: R.hands || 1 });
      if (L) held.push({ hand: 0, ...L, hands: L.hands || 1 });
    }
    // (slice 3: a bow only when the Archer throws it, ctx.bowThrow, or it
    // is already winding it up)
    const bow = held.find((h) => h.bow && h.shape && !!ctx && (ctx.bowThrow || (ctx.winding && ctx.winding.item === h.item)));
    if (bow) return bow;
    held = held.filter((h) => !h.bow);
    const point = held.find((h) => h.shape === "point");
    if (point) return point;
    const stowed = ctx && ctx.stowed && weaponShape(ctx.stowed.shape);
    if (!stowed) return null;
    return held.find((h) => h.shape === "tumble") || null;
  }

  // Whether a thing thrown from `from` at `speed` with drag `c` passes
  // within REACH_ERR of `at` by the pitch the Archer's arc finds.
  function reaches(from, at, speed, c) {
    const dx = at[0] - from[0], dz = at[2] - from[2], h = Math.hypot(dx, dz);
    if (!(h > 0.05)) return true;
    const r = window.Archer.arc(from, at, speed, c);
    let s = { p: [0, 0, 0], v: [Math.cos(r.pitch) * speed, Math.sin(r.pitch) * speed, 0] }, n = 0;
    const dt = 1 / 240;
    while (n < 2400) {
      const prev = s;
      s = window.Bow.step(s, dt, c);
      n++;
      if (s.p[0] >= h) {
        const u = (h - prev.p[0]) / Math.max(1e-9, s.p[0] - prev.p[0]);
        const y = prev.p[1] + (s.p[1] - prev.p[1]) * u;
        return Math.abs(at[1] - from[1] - y) <= REACH_ERR;
      }
      if (s.v[0] <= 0 || s.p[1] < -20) return false;
    }
    return false;
  }

  // (slice 5j: the decision is the core's, crates/core/src/thrower.rs; it
  // is handed only what it reads, and asks a thing's speed and drag)
  const viewOf = (v) => v && {
    self: v.self && { pos: v.self.pos, radius: v.self.radius, reach: v.self.reach },
    other: v.other && { pos: v.other.pos, radius: v.other.radius, alive: v.other.alive, down: v.other.down, centre: v.other.centre, chest: v.other.chest, vel: v.other.vel, look: v.other.look && { guard: v.other.look.guard, winding: v.other.look.winding }, hands: v.other.hands && { shield: v.other.hands.shield } },
  };
  const heldOf = (h) => h && { item: h.item, weapon: h.weapon, shape: h.shape, hands: h.hands, bow: h.bow };
  const ctxOf = (c) => c && {
    guard: c.guard, bow: c.bow, bowThrow: c.bowThrow, winding: c.winding && { hand: c.winding.hand, item: c.winding.item, since: c.winding.since },
    mine: c.mine && { right: heldOf(c.mine.right), left: heldOf(c.mine.left) }, stowed: c.stowed && { weapon: c.stowed.weapon, shape: c.stowed.shape },
    throwK: c.throwK && { windupMs: c.throwK.windupMs, leastPm: c.throwK.leastPm }, wind: c.wind, sees: c.sees, swinging: c.swinging, wrapping: c.wrapping, locked: c.locked, struck: c.struck, pulling: c.pulling, shield: c.shield, incoming: c.incoming, gale: c.gale,
  };
  const limit = () => (window.Place ? window.Place.current().half : 12) - 1.5; // (the Archer's)
  // thrower_decide's arguments, the decision at 2, and its flight's
  // questions (slice 5r)
  function args(t, view, d, ctx, knobs, aimK, now) {
    const flight = (hand, hands, which) => {
      const k = ctx.throwK, w = hand === 1 ? ctx.mine.right : ctx.mine.left;
      return which === 0 ? window.Throw.fullSpeed(k, w.row, hands, num(ctx.muscle, 1000), num(ctx.armPm, 1000)) : window.Throw.dragPerM(k, window.Throw.figures(w.row, w.shape));
    };
    return { args: [t, viewOf(view), d, ctxOf(ctx), knobs, aimK, now, limit(), (window.Place && window.Place.current() ? window.Place.current().zMore || 0 : 0)], flight };
  }
  function took(t, [t2, out]) {
    Object.assign(t, t2);
    return out;
  }
  function decide(t, view, d, ctx, knobs, aimK, now, rng = Math.random) {
    const { args: [t0, v, dd, c, k, ak, tt, lim, zm], flight } = args(t, view, d, ctx, knobs, aimK, now);
    return took(t, window.Core.throwerDecide(t0, v, dd, c, k, ak, tt, rng, lim, zm, flight));
  }

  return { create, reset, knobs, pick, reaches, decide, args, took, DRAW_RETRY_MS, DRAW_GIVE_MS, REACH_ERR, CLOSED_M };
})();
