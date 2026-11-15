// The guard in play: a body's guard raised and lowered (the player holds
// F; the clone, while B is down: its test guard), the `guard <body> <0|1>`
// line that tells the server, how far it has risen (drawn by Attack.guard),
// where the look puts it, the push a stopped blow gives, and the knocked-
// open state a `clash` frame's tail starts. Pure functions over a small
// record per body; main.js sends, draws and moves.
//
//   Guard.create(body) → g;  Guard.reset(g) → g (everything forgotten)
//   Guard.aim({ over, pitch, lookYaw, hover, feet }) → { level, side }
//   Guard.wants(g, { held, swinging, pressed, locked, crumpled }, now) → boolean
//   Guard.holding(g, key, now) → whether the weapon held changed (re-lowered)
//   Guard.step(g, wants, now) → "guard <body> 1|0" | null;  Guard.sent(g)
//   Guard.weight(g, now, raiseMs) → 0..1
//   Guard.hit(g, { pushMm, openMs }, dir, now)
//   Guard.pushStep(g, prev, now, ms) → [dx, dz] (m)
//   Guard.opened(g, now) → boolean;  Guard.openGive(g, now) → { dir, amount } | null
//   Guard.moveInput(sample, { guarding, opened }, slow) → sample
//   Guard.testKey(g, down, now) → boolean
//   Guard.refused(guards, message, now?) → the record put down, or null
//   Guard.struck(g): its body's strike went (the server lowers its guard)
//   Guard.shove(p, prev, [dx, dz], limit): a place moved and held inside ±limit
window.Guard = (() => {
  // Call 12: ± LEVEL_RAD of pitch is full low/high; in the overhead view the
  // hovered part's middle MID ± SPAN m above the feet; ± SIDE_RAD of the
  // look's turn from the body is full left/right.
  const LEVEL_RAD = 0.6, SIDE_RAD = 0.6, MID = 1.1, SPAN = 0.55;
  const RAISE_MS = 120; // guard.raise_ms until the tuning frame says
  const TAP_MS = 400; // call 19: a tap of B guards at least this long
  // ms between two lines of one body: two bodies stay well within the
  // server's 20 lines a second (guard: slow down), at 16 at most
  const GAP_MS = 125;
  // a `guard: slow down` refusal names no body: a record that sent a line
  // within the server's window may be the one refused
  const WINDOW_MS = 1000;
  // ms a refused raise is not tried again (the record held down meanwhile)
  const RETRY_MS = 300;
  // the knocked-open arm: thrown OPEN_M m along the blow (Attack.give),
  // easing out over the last OPEN_EASE_MS
  const OPEN_M = 0.6, OPEN_EASE_MS = 150;

  // A body's guard record. `up` the browser's wish (what is drawn), its
  // rise kept as the linear u0 at t0 moving at 1/raiseMs; `told` what the
  // server was last told (false: down; R and a new connection lower every
  // guard there), `offer` the line offered and not yet sent, `lastAt` when
  // the last line went; `relower` the weapon changed under a raised guard
  // (told down before up again); `holdUntil` a refusal's hold; `holding`
  // the weapon key last seen; `push` { x, z (m), at }; `openAt`,
  // `openUntil`, `openDir`; `testAt`, `testDown` (B).
  const create = (body) => ({
    body, up: false, u0: 0, t0: 0, raiseMs: RAISE_MS, now: 0,
    told: false, offer: null, offerAt: 0, lastAt: -Infinity, relower: false, holdUntil: -Infinity, holding: undefined, again: -Infinity,
    push: null, openAt: -Infinity, openUntil: -Infinity, openDir: null, testAt: -Infinity, testDown: false,
  });
  const reset = (g) => Object.assign(g, create(g.body));

  const clamp1 = (x) => (x < -1 ? -1 : x > 1 ? 1 : x);
  const unit = (v) => { const n = Math.hypot(v[0], v[1], v[2]); return n > 0 ? v.map((x) => x / n) : null; };

  function aim({ over, pitch, lookYaw, hover, feet }) {
    let level = 0;
    if (!over) level = clamp1((Number(pitch) || 0) / LEVEL_RAD);
    else if (hover && hover.centre) level = clamp1((hover.centre[1] - (Number(feet) || 0) - MID) / SPAN);
    return { level, side: clamp1((Number(lookYaw) || 0) / SIDE_RAD) };
  }

  const opened = (g, now) => now < g.openUntil;

  // Call 13: held, and not swinging (windup to the end of recovery), not
  // asking for an attack this frame, not dead or unconscious, not crumpled
  // and not knocked open.
  const wants = (g, { held, swinging, pressed, locked, crumpled }, now) => !!held && !swinging && !pressed && !locked && !crumpled && !opened(g, now);

  // The rise, linear, at `now`.
  function linear(g, now) {
    if (!(g.raiseMs > 0)) return g.up ? 1 : 0;
    const u = g.up ? g.u0 + (now - g.t0) / g.raiseMs : g.u0 - (now - g.t0) / g.raiseMs;
    return u <= 0 ? 0 : u >= 1 ? 1 : u;
  }
  function turn(g, up, now) {
    if (up === g.up) return;
    g.u0 = linear(g, now);
    g.t0 = now;
    g.up = up;
  }

  // How far the guard has risen at `now` over `raiseMs` (guard.raise_ms),
  // eased (smoothstep), continuous through a reversal.
  function weight(g, now, raiseMs) {
    if (Number.isFinite(raiseMs)) g.raiseMs = Math.max(0, raiseMs);
    const u = linear(g, now);
    return u * u * (3 - 2 * u);
  }

  // The weapon held (`key`, any string; null holding nothing) at `now`:
  // a change under a guard the server holds up is told down and up again
  // (the server's since_ms starts afresh: a weapon taken up under a raised
  // guard does not count as risen at once), and drawn rising from nothing.
  function holding(g, key, now) {
    if (g.holding === undefined) { g.holding = key; return false; }
    if (key === g.holding) return false;
    g.holding = key;
    if (g.told || g.offer) g.relower = true;
    g.u0 = 0;
    g.t0 = now;
    return true;
  }

  // This frame's wish `wants` at `now`: the drawn guard turns toward it,
  // and the line the server needs, if any (offered again each frame until
  // `sent`; at most one per GAP_MS).
  function step(g, wants, now) {
    g.now = now;
    turn(g, !!wants && now >= g.holdUntil, now);
    if (g.relower && !g.told) g.relower = false;
    const want = g.relower ? false : g.up;
    // (`again`: its last line may have been refused for the rate: what the
    // server holds is not known, so the wish is said again from then)
    const unsure = g.again > -Infinity;
    if (unsure && now < g.again) { g.offer = null; return null; }
    if (want === g.told && !unsure) { g.offer = null; return null; }
    if (now - g.lastAt < GAP_MS) { g.offer = null; return null; }
    g.offer = want;
    g.offerAt = now;
    return `guard ${g.body} ${want ? 1 : 0}`;
  }
  function sent(g) {
    if (g.offer === null) return;
    g.told = g.offer;
    g.lastAt = g.offerAt;
    g.offer = null;
    g.again = -Infinity;
    if (!g.told) g.relower = false;
  }

  // A blow stopped on this guard (the `clash` frame's tail): pushed
  // `pushMm` along the horizontal of `dir` (main.js passes the way from the
  // attacker to the blocker: Bout.clashed's `away`, so the blocker is
  // pushed back, as the owner asked), from the meeting `now`; with
  // `openMs`, knocked open until then + openMs, its arm thrown along
  // `openDir` (the blow's travel; `dir` when not given) (the server lowered
  // the guard: down here too, without a line).
  function hit(g, { pushMm, openMs }, dir, now, openDir = dir) {
    const h = Math.hypot(dir[0], dir[2]), m = (Number(pushMm) || 0) / 1000;
    g.push = h > 0 && m > 0 ? { x: (dir[0] / h) * m, z: (dir[2] / h) * m, at: now } : null;
    if (Number(openMs) > 0) {
      g.openAt = now;
      g.openUntil = now + Number(openMs);
      g.openDir = unit(openDir);
      turn(g, false, now);
      g.told = false;
      g.offer = null;
      g.relower = false;
    }
  }

  // The push's share between `prev` and `now` (the whole of it over `ms`,
  // quick at first), metres [dx, dz].
  function pushStep(g, prev, now, ms) {
    const p = g.push;
    if (!p) return [0, 0];
    const f = (t) => {
      if (!(ms > 0)) return t >= p.at ? 1 : 0;
      const e = (t - p.at) / ms;
      return e <= 0 ? 0 : e >= 1 ? 1 : 1 - (1 - e) * (1 - e);
    };
    const a = f(prev), b = f(now);
    if (a >= 1) { g.push = null; return [0, 0]; }
    const k = b - a;
    return [p.x * k, p.z * k];
  }

  // The knocked-open weapon arm at `now`: thrown along the blow from the
  // meeting, held, easing out over the last OPEN_EASE_MS; null otherwise.
  function openGive(g, now) {
    if (!g.openDir || now < g.openAt || now >= g.openUntil) return null;
    const left = g.openUntil - now;
    if (left >= OPEN_EASE_MS) return { dir: g.openDir, amount: 1 };
    const e = left / OPEN_EASE_MS;
    return { dir: g.openDir, amount: e * e * (3 - 2 * e) };
  }

  // Guarding, the body walks (no run, no dash); knocked open it also
  // cannot jump and goes at most `slow` (the crouch's pace).
  function moveInput(sample, { guarding, opened: open }, slow) {
    if (open) return { ...sample, walk: true, boost: null, jump: false, down: true, cap: Math.max(0, Number(slow) || 0) };
    if (guarding) return { ...sample, walk: true, boost: null };
    return sample;
  }

  // The clone's test guard: while B is `down`, and for TAP_MS from when it
  // went down.
  function testKey(g, down, now) {
    if (down && !g.testDown) g.testAt = now;
    g.testDown = !!down;
    return !!down || now - g.testAt < TAP_MS;
  }

  // A `guard: body N …` refusal: that body's record is down (the server
  // holds it so), drawn down, and not raised again for RETRY_MS.
  function refused(guards, message, now) {
    // (the rate: every record that spoke within the window says its wish
    // again after RETRY_MS, a lowering as well as a raise)
    if (/^guard: slow down/.test(message || "")) {
      for (const g of guards) {
        const t = Number.isFinite(now) ? now : g.now;
        if (g && t - g.lastAt < WINDOW_MS) g.again = t + RETRY_MS;
      }
      return null;
    }
    const m = /^guard: body (\d+) /.exec(message || "");
    const g = m && guards.find((x) => x && x.body === Number(m[1]));
    if (!g) return null;
    const t = Number.isFinite(now) ? now : g.now;
    turn(g, false, t);
    g.told = false;
    g.offer = null;
    g.relower = false;
    g.holdUntil = t + RETRY_MS;
    return g;
  }

  // Its body's strike was sent: the server lowers an attacker's guard on an
  // accepted strike, so a guard the browser holds up is told up again (the
  // drawn guard is left as it is).
  function struck(g) {
    if (!g.told) return;
    g.told = false;
    g.offer = null;
    g.relower = false;
  }

  // Place `p` (and `prev`, its last tick's, when kept) moved by [dx, dz]
  // metres and held inside ±`limit` on x and z: the limit the body's own
  // moves treat as solid (main.js LIMIT, Clone.LIMIT), so a push never
  // leaves it where it cannot move; one already past it is brought back.
  function shove(p, prev, d, limit) {
    const lim = Number(limit);
    for (const [k, by] of [[0, d ? Number(d[0]) || 0 : 0], [2, d ? Number(d[1]) || 0 : 0]]) {
      const to = Math.max(-lim, Math.min(lim, p[k] + by)), moved = to - p[k];
      if (moved === 0) continue;
      p[k] = to;
      if (prev) prev[k] = Math.max(-lim, Math.min(lim, prev[k] + moved));
    }
    return p;
  }

  return {
    LEVEL_RAD, SIDE_RAD, MID, SPAN, RAISE_MS, TAP_MS, GAP_MS, RETRY_MS, WINDOW_MS, OPEN_M, OPEN_EASE_MS,
    create, reset, aim, wants, holding, step, sent, weight, hit, pushStep, opened, openGive, moveInput, testKey, refused, struck, shove,
  };
})();
