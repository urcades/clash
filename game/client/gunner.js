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
  const NEAR = 3, FAR = 18; // m: the range it keeps
  const FIRE = 35; // m: it fires at you this near, seen (walking in too)
  const SETTLE = 3; // m inside FAR_M it walks in to
  const RUN_PAST = 4; // m past FAR_M it runs
  // (the gun range: in a long place it keeps a gunfight's range instead,
  // and fires from across the lane)
  const LONG = { near: 8, far: 32, fire: 90 };
  const long = () => !!(window.Place && window.Place.current() && window.Place.current().zMore > 0);
  const BURST_AUTO = [3, 6], BURST_SEMI = [2, 3]; // rounds a burst (drawn)
  const PULL_MS = 180; // ms a pull of the trigger adds to a gun that does not fire on
  const PAUSE_MS = [500, 900]; // ms between bursts (drawn)
  const RELOAD_ROOM = 6; // m: nearer than this it backs off before reloading
  const BACK_STEP = 2; // m each goal it backs off toward
  const CORNERED = 0.3; // m: a backing goal this short means it cannot back
  const limit = () => (window.Place ? window.Place.current().half : 12) - 1.5;
  const clampLim = (x) => Math.max(-limit(), Math.min(limit(), x));
  const clampZ = (z) => { const l = limit() + (window.Place && window.Place.current() ? window.Place.current().zMore || 0 : 0); return Math.max(-l, Math.min(l, z)); }; // (the gun range: a long place)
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

  function decide(s, view, d, ctx, knobs, now, rng = Math.random) {
    const lines = [];
    const stopReload = () => { if (s.reload) { lines.push("reload 2 2"); s.reload = null; s.reloadsStopped++; } };
    const off = () => ({ decision: d, guard: ctx ? ctx.guard : false, lines, say: null, fire: null });
    if (!knobs || !knobs.on || !ctx || !ctx.gun || !view || !view.self || !view.other || ctx.locked) { stopReload(); s.burst = 0; return off(); }
    const fight = !d.mode || /^fight/.test(d.mode);
    if (!fight) { stopReload(); return off(); }
    const me = view.self, you = view.other, M = [me.pos[0], me.pos[2]], P = [you.pos[0], you.pos[2]];
    const dx = P[0] - M[0], dz = P[1] - M[1], dist = Math.hypot(dx, dz), ux = dist > 1e-6 ? dx / dist : 0, uz = dist > 1e-6 ? dz / dist : 1;
    const radii = (me.radius || 0) + (you.radius || 0), face = yawTo(M, P);
    const row = ctx.gun.row || {}, loaded = ctx.loaded || [], spare = num(ctx.spare, 0);
    const out = { ...d, attack: null, dash: false, dashIn: false, crouch: false, take: null, intent: "gun", face, pace: null };
    const backGoal = () => { const g = [clampLim(M[0] - ux * BACK_STEP), clampZ(M[1] - uz * BACK_STEP)]; return Math.hypot(g[0] - M[0], g[1] - M[1]) > CORNERED ? g : null; };
    const youReach = num(ctx.youReach, 1);

    // ---- reloading ----
    if (s.reload) {
      if (dist < youReach + radii + 0.5 || ctx.swinging) { stopReload(); }
      else if (now - s.reload.since >= s.reload.ms) {
        lines.push("reload 2 1");
        s.reload = null;
        s.reloads++;
        s.burst = 0;
        s.readyAt = now + drawn(rng, PAUSE_MS) / 2;
        return { decision: { ...out, goal: M.slice(), run: false }, guard: false, lines, say: "reloaded", fire: null };
      } else return { decision: { ...out, goal: M.slice(), run: false }, guard: false, lines, say: "reloading", fire: null };
    }

    // ---- empty ----
    if (!loaded.length) {
      if (!spare) {
        if (ctx.putLine && now - s.putAt > 1500 && !ctx.swinging) { lines.push(ctx.putLine); s.putAt = now; s.puts++; }
        return { decision: { ...out, goal: M.slice(), run: false }, guard: ctx.guard, lines, say: "out of rounds: the gun put down", fire: null };
      }
      const g = dist < RELOAD_ROOM ? backGoal() : null;
      if (g) return { decision: { ...out, goal: g, run: true }, guard: false, lines, say: "empty: backing off to reload", fire: null };
      if (dist < youReach + radii + 0.5) return { decision: { ...out, goal: M.slice(), run: false }, guard: ctx.guard, lines, say: "empty and cornered", fire: null };
      s.reload = { since: now, ms: window.Gun.reloadMs(row, 0, spare, num(ctx.reloadMs, 2000)) };
      lines.push("reload 2 0");
      return { decision: { ...out, goal: M.slice(), run: false }, guard: false, lines, say: "empty: reloading", fire: null };
    }

    // ---- its feet: in to its range, back off inside NEAR_M, else stand ----
    let goal = M.slice(), run = false, say = "keeping its range";
    const FAR_M = long() ? LONG.far : FAR, NEAR_M = long() ? LONG.near : NEAR, FIRE_M = long() ? LONG.fire : FIRE;
    // (far, or not seeing you: the layers below's way in, which finds a way round walls)
    if (dist > FAR_M || ctx.sees === false) { goal = d.goal || goal; run = !!d.run || dist > FAR_M + RUN_PAST; say = ctx.sees === false ? "looking for you" : "in to its range"; }
    else if (dist < NEAR_M) { const g = backGoal(); if (g) { goal = g; say = "too near: backing off, firing"; } }

    // ---- the burst ----
    let fire = null;
    const can = ctx.sees !== false && you.alive !== false && !ctx.swinging && dist <= FIRE_M;
    if (can && now >= s.readyAt) {
      if (s.burst <= 0) { s.burst = Math.round(drawn(rng, window.Gun.auto(row) ? BURST_AUTO : BURST_SEMI)); s.bursts++; }
      const t = window.Archer.target(you), speed = num(row.speed_mm_s, 360000) / 1000;
      const from0 = window.Archer.fromOf(me.pos, [ux, 0, uz]);
      const led = Array.isArray(you.vel) ? window.Archer.STRIKE_S : 0;
      const aimed = window.Archer.aim(from0, t.at, you.vel || [0, 0], speed, num(ctx.dragC, 0), led);
      const dir = kicked(window.Archer.spread(aimed.dir, knobs.aimRad, rng), ctx.recoil);
      fire = { round: loaded[0], from: window.Archer.fromOf(me.pos, dir), dir, legs: t.legs };
      s.shots++;
      s.burst--;
      const cycle = Math.max(60, num(row.cycle_ms, 120)) + (window.Gun.auto(row) ? 0 : PULL_MS);
      s.readyAt = now + (s.burst > 0 ? cycle : Math.max(cycle, drawn(rng, PAUSE_MS)));
      say = t.legs ? "fired at your legs" : "fired";
    } else if (!can) s.burst = 0;
    return { decision: { ...out, goal, run }, guard: false, lines, say, fire };
  }

  return { create, reset, decide, kicked, NEAR_M: NEAR, FAR_M: FAR, SETTLE, RUN_PAST, FIRE_M: FIRE, LONG, BURST_AUTO, BURST_SEMI, PULL_MS, PAUSE_MS, RELOAD_ROOM };
})();
