// The clone and the bow (ranged, part 1, slice 4; the bow design's section
// 8, the owner's). A layer over Mend, the last in its mind's stack: main.js
// and the duel simulator wire it alike. Pure but for its own small memory
// `a`; its chance is the `rng` it is given.
//
//   Archer.create() → a;  Archer.reset(a) (a new clone: its mind afresh)
//   Archer.knobs(values) → { on (clone.archer), aimRad (clone.aim_mrad),
//     nearM (clone.bow_near_mm), farM (clone.bow_far_mm), weaveM
//     (clone.weave_mm) }
//   Archer.aim(from, at, vel, speed, c, lead, wind) → { dir, t }: the look (unit)
//     that puts an arrow loosed from `from` (m) at `speed` (m/s), under
//     gravity and Bow's drag `c`, through `at` (m) moved on by `vel` ([x, z]
//     m/s) for its flight's time `t` (s) less `lead` (s already led);
//     (weather, slice 8) with `wind` ([x, y, z] m/s, Gale.at's: ctx.gale)
//     aimed off by the drift that wind gives the flight (Archer.drift)
//   Archer.spread(dir, rad, rng) → `dir` off by a human's spread: yaw and
//     pitch each off by a normal error of `rad`
//   Archer.decide(a, view, d, ctx, knobs, now, rng) → { decision, guard,
//     lines, say, loose, drawing, throwBow }: off, `d` itself, ctx.guard and
//     no lines (a draw it holds let down). `throwBow` (throwing, slice 3):
//     it wants its bow thrown at you now (the Thrower winds up and throws).
//     `lines`: wire lines to send now, in order (`nock 2`, `letdown 2`,
//     `stow 2 <h>` / `draw 2 <h>` (the change-over: ctx.changeOver),
//     `fetch 2 <arrow>`, `pull 2`, `pull-done 2 <x> <z>`, `pull-stop 2`).
//     `loose`: { arrow, share (per mille), from (m), dir (unit), v (m/s) }:
//     the arrow it looses now (the host sends `loose 2 …` and flies it as
//     the player's, by the same code). `drawing`: { since } while it draws.
//     ctx: { guard (the layers below's), bow (Bow.held's: { item, weapon,
//     row } or null), onBack (its bow is on its back), stowed (a weapon id
//     or null), changeOver (Bow.changeOver's line for its right hand, or
//     null), quiver ([arrow ids] in its bow's quiver, first first), lying
//     ([{ arrow, at: [x, y, z] m }]: arrows it may fetch), pullable (an
//     arrow in it a working hand reaches), hindered (an arrow in an arm: no
//     draw), muscle (per mille), bowK (Bow.knobs), dragC (Bow.dragPerM),
//     pullMs (lodged.pull_ms), wind (its wind), vel ([x, y, z] m/s: its own),
//     youBow (the player holds a bow), shield (it holds a shield), youSpeed
//     (m/s: the player's seen pace, at least their walk), youReach (m),
//     sees (its senses see the player now), swinging, wrapping, locked,
//     struck (a blow landed on it since the last frame), throwBow (throwing,
//     slice 3: its bow can be thrown and its stowed weapon drawn after: the
//     Thrower is on, the bow has a shape, what is stowed is a weapon) }
//   Archer.weave(a, now, rng, M, ux, uz, dist, weaveM) → its weaving goal
//     closing on your bow (below); the Thrower's sidestep too
//
// Facing your bow (it holds none): from the fight, while farther than its
// striking distance and CLOSE_PAD, it closes at its fastest (it runs),
// weaving: its goal is AHEAD m on toward you and `weaveM` to one side, the
// side changing every WEAVE_MS (a span drawn from rng), so a lead aimed at
// its line is off. With a shield it raises it while it sees you draw
// (look.drawing): then it walks, as any body guarding does.
// With a bow in both hands (Bow.held): no blow, no guard. It keeps
// `nearM`..`farM` off: farther, it walks in (runs, past RUN_PAST more) to
// SETTLE m inside `farM`;
// nearer than `nearM` it changes over to its stowed weapon (Q, the
// player's change-over: Bow.changeOver), or, with none, backs away (it
// shoots only when it cannot back further). (Throwing, slice 3: with a
// weapon stowed and the bow throwable, ctx.throwBow, it throws the bow at
// you instead and draws that weapon: it stands, facing you, and says
// `throwBow`; the Thrower does the wind-up and the throw by the player's
// code. Its arrows stay with it, carried, and fill the next bow it holds;
// Gear sends it back for a bow (the one it threw lies on the floor). Not
// thrown within BOW_THROW_MS, it changes over as before.) It draws (`nock 2`) once its
// next arrow is nocked (shot.nock_ms after the last), standing, while it
// sees you or remembers you, has arrows and no arrow in an arm; at a full
// draw (Bow.capPm: what its muscle reaches) it looses: aimed by the arc
// (Archer.aim, its drag and gravity) at your chest as it sees it, led by
// your seen pace for the flight, off by the spread `aimRad` (it can miss);
// at your thighs when your chest is behind a raised shield; at the middle
// of your body where it lies when you are down. Out of wind it
// lets the draw down.
// Arrows: with its quiver empty it fetches the nearest lying arrow (it
// walks there, stands FETCH_HOLD_MS, as E is held, and sends `fetch 2`) and
// the next, while you are at least `nearM` off, until its quiver is full
// or none lies; with none to fetch it changes over (or puts the bow on its
// back with nothing stowed: its feet re-arm).
// With its bow on its back and a weapon in hand: when you are at least
// halfway from `nearM` to `farM` off and its quiver has arrows, it changes
// back to the bow (not within CHANGE_MS of its last change).
// Pulling (the player's pull, slice 3: `pull 2`, then `pull-done 2` after
// lodged.pull_ms): with an arrow in it a working hand reaches, and room: you
// cannot come within your reach of it before the pull is done (at your
// seen pace, ROOM_PAD_S to spare). It stands while it pulls; a blow, your
// coming near or its losing the arrow stops it (`pull-stop 2`), and it
// tries again PULL_RETRY_MS later.
window.Archer = (() => {
  const EYE = 1.6; // m: its eye above its feet (main.js's bowFrom, standing)
  const AHEAD = 0.45, BELOW = 0.08; // m: the loose starts in front of the eye along the aim, a little under it (bowFrom's)
  const CHEST = 1.3, LEGS = 0.55; // m: its aim's height, the chest's (when not seen) and the thighs'
  const STRIKE_S = 0.2; // s: what Senses already leads a seen mover by (Senses.STRIKE_MS)
  const CLOSE_PAD = 1.5; // m past its striking distance it stops weaving and fights
  const AHEAD_M = 3; // m on toward you its weaving goal lies
  const WEAVE_MS = [500, 1000]; // ms each side of its weave lasts (drawn)
  const SETTLE = 2; // m inside farM it walks in to
  const RUN_PAST = 3; // m past farM it runs in
  const CHANGE_MS = 2000; // ms between its change-overs (one asked is waited for)
  const FETCH_HOLD_MS = 500; // ms it stands by an arrow before taking it (Rack.HOLD_S)
  const FETCH_REACH = 1.0; // m: it takes an arrow this near (inside Rack.ITEM_REACH)
  const ANSWER_MS = 1500; // ms a fetch not seen answered is given up after
  const ROOM_PAD_S = 0.5; // s to spare for a pull
  const BOW_THROW_MS = 2500; // ms it stands to throw its bow before it changes over instead (throwing, slice 3)
  const PULL_RETRY_MS = 2000; // ms after a pull stopped before it tries again (Mend's clone.wrap_retry_ms)
  // m: it backs off no nearer the walls than this (Mend's) (1.5 m inside the
  // place's field: the old room's 10.5)
  const limit = () => (window.Place ? window.Place.current().half : 12) - 1.5;
  const BACK_STEP = 2; // m: each goal it backs off toward
  const CORNERED = 0.3; // m: a backing goal this short means it cannot back
  const G = 9.81;

  const num = (v, or) => (Number.isFinite(Number(v)) ? Number(v) : or);
  function knobs(values) {
    const v = values || {};
    return {
      on: num(v["clone.archer"], 1000) > 0,
      aimRad: Math.max(0, num(v["clone.aim_mrad"], 25000)) / 1e6,
      nearM: Math.max(0, num(v["clone.bow_near_mm"], 5000000)) / 1e6,
      farM: Math.max(0, num(v["clone.bow_far_mm"], 12000000)) / 1e6,
      weaveM: Math.max(0, num(v["clone.weave_mm"], 1500000)) / 1e6,
    };
  }

  const create = () => ({ draw: null, readyAt: -Infinity, weave: null, changeAt: -Infinity, fetch: null, fetched: new Set(), pull: null, pullAt: -Infinity, bowThrow: null,
    shots: 0, changes: 0, fetches: 0, pulls: 0, pullsStopped: 0, letdowns: 0, bowThrows: 0 });
  const reset = (a) => Object.assign(a, create(), { shots: a.shots, changes: a.changes, fetches: a.fetches, pulls: a.pulls, pullsStopped: a.pullsStopped, letdowns: a.letdowns, bowThrows: a.bowThrows });

  const yawTo = (from, to) => Math.atan2(from[0] - to[0], from[1] - to[1]);
  const clampLim = (x) => Math.max(-limit(), Math.min(limit(), x));

  // The pitch (rad) that carries an arrow from `from` to `to` at `speed`,
  // found by flying it (Bow.step: gravity and drag) and correcting by the
  // height it passes at; and its time of flight there (s).
  function arc(from, to, speed, c) {
    const dx = to[0] - from[0], dz = to[2] - from[2], h = Math.hypot(dx, dz), dy = to[1] - from[1];
    let pitch = Math.atan2(dy, Math.max(1e-6, h)), t = h / Math.max(1, speed);
    if (!(h > 0.05)) return { pitch, t };
    const dt = 1 / 240;
    for (let it = 0; it < 6; it++) {
      let s = { p: [0, 0, 0], v: [Math.cos(pitch) * speed, Math.sin(pitch) * speed, 0] }, n = 0;
      while (s.p[0] < h && n < 2400) {
        const prev = s;
        s = window.Bow.step(s, dt, c);
        n++;
        if (s.p[0] >= h) {
          const u = (h - prev.p[0]) / Math.max(1e-9, s.p[0] - prev.p[0]);
          const y = prev.p[1] + (s.p[1] - prev.p[1]) * u;
          t = (n - 1 + u) * dt;
          const err = dy - y;
          pitch += Math.atan2(err, h);
          break;
        }
      }
      if (n >= 2400) break;
    }
    return { pitch: Math.max(-1.2, Math.min(1.2, pitch)), t };
  }

  function aim(from, at, vel, speed, c, lead = 0, wind = null) {
    let to = at.slice(), r = arc(from, to, speed, c);
    const v = vel || [0, 0];
    for (let i = 0; i < 3; i++) {
      const t = Math.max(0, r.t - lead);
      to = [at[0] + v[0] * t, at[1], at[2] + v[1] * t];
      r = arc(from, to, speed, c);
    }
    const dirOf = (q, rr) => {
      const dx = q[0] - from[0], dz = q[2] - from[2], h = Math.hypot(dx, dz) || 1, cp = Math.cos(rr.pitch);
      return [(dx / h) * cp, Math.sin(rr.pitch), (dz / h) * cp];
    };
    // (weather, slice 8) the wind, led as a mover is: it aims upwind and
    // high or low by the drift the wind would give that flight (Bow.step's
    // air), found twice (the drift of the corrected flight)
    let q = to;
    if (wind && Math.hypot(wind[0], wind[1] || 0, wind[2]) > WIND_LEAD_FROM) {
      for (let i = 0; i < 2; i++) {
        const d = drift(from, dirOf(q, r), speed, c, wind, r.t);
        q = [to[0] - d[0], to[1] - d[1], to[2] - d[2]];
        r = arc(from, q, speed, c);
      }
    }
    return { dir: dirOf(q, r), t: r.t, to };
  }
  // (weather, slice 8) How far wind `wind` ([x, y, z] m/s) carries a flight
  // loosed from `from` along `dir` at `speed` over `t` s, against the same
  // flight in still air: [x, y, z] m.
  const WIND_LEAD_FROM = 0.3; // m/s: a lighter air is not allowed for
  function drift(from, dir, speed, c, wind, t) {
    const dt = 1 / 240, n = Math.min(2400, Math.max(1, Math.round(t / dt)));
    let a = { p: from.slice(), v: dir.map((x) => x * speed) }, b = { p: from.slice(), v: dir.map((x) => x * speed) };
    for (let i = 0; i < n; i++) { a = window.Bow.step(a, dt, c, wind); b = window.Bow.step(b, dt, c); }
    return [a.p[0] - b.p[0], a.p[1] - b.p[1], a.p[2] - b.p[2]];
  }

  // A normal draw (Box-Muller) from `rng`.
  function normal(rng) {
    const u = Math.max(1e-12, rng()), w = rng();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * w);
  }
  function spread(dir, rad, rng) {
    if (!(rad > 0)) return dir.slice();
    const yaw = Math.atan2(dir[0], dir[2]) + normal(rng) * rad;
    const pitch = Math.asin(Math.max(-1, Math.min(1, dir[1]))) + normal(rng) * rad;
    const cp = Math.cos(pitch);
    return [Math.sin(yaw) * cp, Math.sin(pitch), Math.cos(yaw) * cp];
  }
  // Where a loose along `dir` starts, for a body whose feet are at `pos` (main.js's bowFrom).
  const fromOf = (pos, dir) => [pos[0] + dir[0] * AHEAD, pos[1] + EYE - BELOW + dir[1] * AHEAD, pos[2] + dir[2] * AHEAD];

  // Where it aims at the player `you` (as it sees them): the chest, or the
  // thighs behind a raised shield; the world point (m).
  function target(you) {
    const look = you.look || {}, shielded = !!(you.hands && you.hands.shield) && look.guard !== null && look.guard !== undefined;
    // (down: the middle of its body where it lies, as seen)
    if (you.down && Array.isArray(you.centre)) return { at: you.centre.slice(), legs: false };
    const chest = Number.isFinite(you.chest) && you.chest > 0.5 && you.chest < 2.2 ? you.chest : you.pos[1] + CHEST;
    return { at: [you.pos[0], shielded ? you.pos[1] + LEGS : chest, you.pos[2]], legs: shielded };
  }

  // Its weaving goal (memory `a.weave`), from `M` ([x, z]) toward you along
  // `ux, uz` (unit), `dist` m off: AHEAD_M on (at most `dist`) and `weaveM`
  // to one side, the side changing every WEAVE_MS (drawn from `rng`). The
  // Thrower's sidestep from your wind-up is this too (throwing, slice 2).
  function weave(a, now, rng, M, ux, uz, dist, weaveM) {
    if (!a.weave || now >= a.weave.until) a.weave = { sign: a.weave ? -a.weave.sign : rng() < 0.5 ? -1 : 1, until: now + WEAVE_MS[0] + (WEAVE_MS[1] - WEAVE_MS[0]) * rng() };
    const side = a.weave.sign * weaveM, ahead = Math.min(AHEAD_M, dist);
    return [clampLim(M[0] + ux * ahead - uz * side), clampLim(M[1] + uz * ahead + ux * side)];
  }

  // (slice 5h: the decision is the core's, crates/core/src/archer.rs; it
  // is handed only what it reads, its `fetched` set as a list)
  const viewOf = (v) => v && {
    self: v.self && { pos: v.self.pos, radius: v.self.radius, reach: v.self.reach },
    other: v.other && { pos: v.other.pos, radius: v.other.radius, alive: v.other.alive, down: v.other.down, centre: v.other.centre, chest: v.other.chest, vel: v.other.vel, look: v.other.look && { guard: v.other.look.guard, drawing: v.other.look.drawing }, hands: v.other.hands && { shield: v.other.hands.shield } },
  };
  // (the arrows lying only when it would fetch: a bow held, its quiver
  // empty, no draw held; Shellshock leaves dozens about)
  const ctxOf = (c, a) => c && {
    guard: c.guard, locked: c.locked, wrapping: c.wrapping, youReach: c.youReach, youSpeed: c.youSpeed, pullMs: c.pullMs, pullable: c.pullable, struck: c.struck, swinging: c.swinging,
    bow: c.bow && { row: c.bow.row && { draw_pm: c.bow.row.draw_pm, speed_mm_s: c.bow.row.speed_mm_s, span_ms: c.bow.row.span_ms } },
    bowK: c.bowK && { drawMs: c.bowK.drawMs, drawMinMs: c.bowK.drawMinMs, reachPm: c.bowK.reachPm, nockMs: c.bowK.nockMs },
    quiver: c.quiver, changeOver: c.changeOver, stowed: c.stowed, throwBow: c.throwBow, lying: c.bow && !(c.quiver || []).length && !a.draw ? c.lying : undefined, muscle: c.muscle, hindered: c.hindered, wind: c.wind, sees: c.sees, dragC: c.dragC, gale: c.gale, vel: c.vel, onBack: c.onBack, youBow: c.youBow, shield: c.shield,
  };
  // archer_decide's arguments, the decision at 2 (slice 5r)
  const args = (a, view, d, ctx, knobs, now) => [{ ...a, fetched: [...a.fetched] }, viewOf(view), d, ctxOf(ctx, a), knobs, now, limit(), (window.Place && window.Place.current() ? window.Place.current().zMore || 0 : 0)];
  function decide(a, view, d, ctx, knobs, now, rng = Math.random) {
    const [a0, v, dd, c, k, t, lim, zm] = args(a, view, d, ctx, knobs, now);
    return took(a, window.Core.archerDecide(a0, v, dd, c, k, t, rng, lim, zm));
  }
  // its answer kept (its fetched arrows a Set again)
  function took(a, [a2, out]) {
    const fetched = a.fetched;
    Object.assign(a, a2);
    a.fetched = fetched;
    if (a2.fetched.length !== fetched.size || a2.fetched.some((x) => !fetched.has(x))) { fetched.clear(); for (const x of a2.fetched) fetched.add(x); }
    return out;
  }

  return { create, reset, knobs, aim, arc, drift, spread, weave, decide, args, took, fromOf, target, EYE, CHEST, LEGS, CLOSE_PAD, AHEAD_M, WEAVE_MS, SETTLE, CHANGE_MS, FETCH_HOLD_MS, FETCH_REACH, ROOM_PAD_S, STRIKE_S, BOW_THROW_MS };
})();
