// The guard in play: a body's guard raised and lowered (the player holds
// F; the clone, while B is down: its test guard), the `guard <body> <0|1|2>`
// line that tells the server (2: raised by a fresh press, stage 3B-3), how
// far it has risen (drawn by Attack.guard), where the look puts it, the push
// a stopped blow gives, the knocked-open state a `clash` frame's guard tail
// starts and the parried state its parry tail starts. Pure functions over a
// small record per body; main.js sends, draws and moves.
//
//   Guard.create(body) → g;  Guard.reset(g) → g (everything forgotten but whether the key is down)
//   Guard.aim({ over, pitch, lookYaw, hover, feet }) → { level, side }
//   Guard.wants(g, { held, swinging, pressed, locked, crumpled }, now) → boolean
//   Guard.holding(g, key, now) → whether the weapon held changed (re-lowered)
//   Guard.key(g, down, now) → down (the guard's key this frame: F; B)
//   Guard.step(g, wants, now) → "guard <body> 2|1|0" | null;  Guard.sent(g)
//   Guard.weight(g, now, raiseMs) → 0..1
//   Guard.hit(g, { pushMm, openMs }, dir, now)
//   Guard.parried(g, { backMm, openMs }, away, now, wide, backMs)
//   Guard.wide(forward, hand) → unit [x, 0, z]
//   Guard.pushStep(g, prev, now, ms) → [dx, dz] (m)
//   Guard.opened(g, now) → boolean;  Guard.openGive(g, now) → { dir, amount, metres } | null
//   Guard.moveInput(sample, { guarding, opened, walkPm }, slow) → sample
//   Guard.raiseMs(baseMs, weightG, raiseG) → ms;  Guard.walkPm(weightG, walkG) → per mille
//   Guard.testKey(g, down, now) → boolean
//   Guard.refused(guards, message, now?) → the record put down, or null
//   Guard.struck(g): its body's strike went with a guarding item (the server lowers its guard)
//   Guard.lowers(hands, hand, worn) → whether a swing or press of `hand` is a guarding item's
//   Guard.shove(p, prev, [dx, dz], limit): a place moved and held inside ±limit
//   Guard.hands(arms, holds, body) → ["left" | "right", …] (every guarding item's hand)
//   Guard.hand(arms, holds, body) → "left" | "right" | null (the first of them)
//   Guard.heldWeight(arms, entry, knobs) → the server's guard::weight of a held item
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
  // a parried arm is thrown PARRIED_M m wide (call 9)
  const PARRIED_M = 0.8;
  // a raise is a press (`guard <body> 2`) when it is the first raise sent
  // for the latest key-down and goes no more than PRESS_MS after it (the
  // line pacing, GAP_MS, may hold it back; never past this)
  const PRESS_MS = 250;
  // Guard.wide: out to the weapon hand's side, WIDE_BACK of forward back
  const WIDE_BACK = 0.4;

  // A body's guard record. `up` the browser's wish (what is drawn), its
  // rise kept as the linear u0 at t0 moving at 1/raiseMs; `told` what the
  // server was last told (false: down; R and a new connection lower every
  // guard there), `offer` the line offered and not yet sent, `lastAt` when
  // the last line went; `relower` the weapon changed under a raised guard
  // (told down before up again); `holdUntil` a refusal's hold; `holding`
  // the weapon key last seen; `push` { x, z (m), at }; `openAt`,
  // `openUntil`, `openDir`, `openM` (the arm's reach: OPEN_M knocked open,
  // PARRIED_M parried); `testAt`, `testDown` (B); the guard's key (Guard.key):
  // `keyDown` as last seen, `keyAt` when it last went down, `keyUp` when it
  // was last let go, `spent` the latest key-down has had its raise (or lost
  // it), `offerPress` the line offered is a press. `push.ms`, when given,
  // is the push's own time (a parry's knock-back).
  const create = (body) => ({
    body, up: false, u0: 0, t0: 0, raiseMs: RAISE_MS, now: 0,
    told: false, offer: null, offerAt: 0, lastAt: -Infinity, relower: false, holdUntil: -Infinity, holding: undefined, again: -Infinity,
    push: null, openAt: -Infinity, openUntil: -Infinity, openDir: null, openM: OPEN_M, testAt: -Infinity, testDown: false,
    keyDown: false, keyAt: -Infinity, keyUp: -Infinity, spent: true, offerPress: false,
  });
  // Everything forgotten but whether the key is down now: F held through R
  // or a new connection is not a fresh press.
  const reset = (g) => { const down = g.keyDown; return Object.assign(g, create(g.body), { keyDown: down }); };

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
    if (g.told || g.offer) { g.relower = true; spend(g); }
    g.u0 = 0;
    g.t0 = now;
    return true;
  }

  // The guard's key (F for the player, B for the clone) `down` at `now`,
  // told every frame before Guard.wants: a key-down starts a press (its
  // first raise, within PRESS_MS, is `guard <body> 2`). Returns `down`.
  function key(g, down, now) {
    const d = !!down;
    if (d && !g.keyDown) { g.keyAt = now; g.spent = false; }
    if (!d && g.keyDown) g.keyUp = now;
    g.keyDown = d;
    return d;
  }
  // The latest key-down can no longer be a press.
  const spend = (g) => { g.spent = true; };

  // This frame's wish `wants` at `now`: the drawn guard turns toward it,
  // and the line the server needs, if any (offered again each frame until
  // `sent`; at most one per GAP_MS). A raise is `2` when it is a press:
  // the latest key-down's first, within PRESS_MS of it, and none of the
  // raises the game makes by itself (a rate resend, a re-raise after a
  // weapon change, a refusal or the body's own strike: those spend it).
  function step(g, wants, now) {
    g.now = now;
    turn(g, !!wants && now >= g.holdUntil, now);
    if (g.relower && !g.told) g.relower = false;
    const want = g.relower ? false : g.up;
    // (`again`: its last line may have been refused for the rate: what the
    // server holds is not known, so the wish is said again from then)
    const unsure = g.again > -Infinity;
    if (unsure) spend(g);
    if (unsure && now < g.again) { g.offer = null; return null; }
    if (want === g.told && !unsure) { g.offer = null; return null; }
    if (now - g.lastAt < GAP_MS) { g.offer = null; return null; }
    g.offer = want;
    g.offerAt = now;
    g.offerPress = want && !g.spent && now - g.keyAt <= PRESS_MS;
    return `guard ${g.body} ${want ? (g.offerPress ? 2 : 1) : 0}`;
  }
  function sent(g) {
    if (g.offer === null) return;
    g.told = g.offer;
    g.lastAt = g.offerAt;
    if (g.offer) spend(g);
    g.offer = null;
    g.offerPress = false;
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
      g.openM = OPEN_M;
      putDown(g, now);
    }
  }
  // The guard down without a line (the server holds it down) and the
  // latest key-down spent.
  function putDown(g, now) {
    turn(g, false, now);
    g.told = false;
    g.offer = null;
    g.relower = false;
    spend(g);
  }

  // The fighter of `g` was parried at `now` (the meeting; the frame may
  // come a little before it): knocked back `backMm` along the horizontal of
  // `away` (Bout.clashed's parry.away: from the parrier to it) over its own
  // `backMs` (parry.back_ms), and opened until `now + openMs` (or a later
  // end it already had), its weapon arm thrown along `wide` (Guard.wide)
  // PARRIED_M m; its guard down without a line, its key-down spent.
  function parried(g, { backMm, openMs }, away, now, wide, backMs) {
    const h = away ? Math.hypot(away[0], away[2]) : 0, m = (Number(backMm) || 0) / 1000;
    g.push = h > 0 && m > 0 ? { x: (away[0] / h) * m, z: (away[2] / h) * m, at: now, ms: Math.max(0, Number(backMs) || 0) } : null;
    if (Number(openMs) > 0) {
      if (!(g.openUntil > now)) g.openAt = now; // (still open: its arm stays out from then)
      g.openUntil = Math.max(g.openUntil, now + Number(openMs));
      g.openDir = wide ? unit(wide) : null;
      g.openM = PARRIED_M;
    }
    putDown(g, now);
  }

  // Out to the weapon `hand`'s side ("left", else right) of a body facing
  // `forward` (horizontal) and a little back, level, unit; null when there
  // is no horizontal facing (none known, zero or straight up).
  function wide(forward, hand) {
    if (!forward) return null;
    const fl = Math.hypot(forward[0], forward[2]);
    if (!(fl > 0)) return null;
    const fx = forward[0] / fl, fz = forward[2] / fl;
    // the body's right is [−fz, 0, fx] (facing −z, right is +x)
    const s = hand === "left" ? -1 : 1, x = -fz * s - WIDE_BACK * fx, z = fx * s - WIDE_BACK * fz, n = Math.hypot(x, z);
    return [x / n, 0, z / n];
  }

  // The push's share between `prev` and `now` (the whole of it over its own
  // time when it has one, else `ms`; quick at first), metres [dx, dz].
  function pushStep(g, prev, now, ms) {
    const p = g.push;
    if (!p) return [0, 0];
    if (Number.isFinite(p.ms)) ms = p.ms;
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

  // The opened weapon arm at `now`: thrown along the blow (knocked open)
  // or wide (parried) from the meeting, `metres` out (OPEN_M, PARRIED_M),
  // held, easing out over the last OPEN_EASE_MS; null otherwise.
  function openGive(g, now) {
    if (!g.openDir || now < g.openAt || now >= g.openUntil) return null;
    const left = g.openUntil - now;
    if (left >= OPEN_EASE_MS) return { dir: g.openDir, amount: 1, metres: g.openM };
    const e = left / OPEN_EASE_MS;
    return { dir: g.openDir, amount: e * e * (3 - 2 * e), metres: g.openM };
  }

  // Guarding, the body walks (no run, no dash), with `walkPm` under 1000
  // (Guard.walkPm: a heavy guard raised, stage 3D-3) at most that share of
  // the walking pace (Move's run speed × its walk share: `cap`, as the
  // opened case sets it; a lower cap already asked for stands); knocked
  // open it also cannot jump and goes at most `slow` (the crouch's pace).
  function moveInput(sample, { guarding, opened: open, walkPm }, slow) {
    if (open) return { ...sample, walk: true, boost: null, jump: false, down: true, cap: Math.max(0, Number(slow) || 0) };
    if (guarding && Number(walkPm) < 1000) {
      const C = window.Move.C, cap = (C.sv_maxspeed * C.WALK * Math.max(0, Number(walkPm))) / 1000;
      return { ...sample, walk: true, boost: null, cap: sample.cap === undefined ? cap : Math.min(sample.cap, cap) };
    }
    if (guarding) return { ...sample, walk: true, boost: null };
    return sample;
  }
  // How long a guard takes to rise (stage 3D-3): `baseMs` (guard.raise_ms)
  // for a guarding item of `weightG` grams at or under `raiseG`
  // (guard.raise_g; 0: off), heavier in proportion. No weight known: `baseMs`.
  function raiseMs(baseMs, weightG, raiseG) {
    const w = Number(weightG), r = Number(raiseG);
    return !(r > 0) || !(w > r) ? baseMs : (baseMs * w) / r;
  }
  // The share (per mille) of the walking pace a raised guard of `weightG`
  // grams leaves (stage 3D-3): 1000 at or under `walkG` (guard.walk_g;
  // 0: off), else walkG ÷ weight, whole (the kite: 804).
  function walkPm(weightG, walkG) {
    const w = Number(weightG), k = Number(walkG);
    return !(k > 0) || !(w > k) ? 1000 : Math.floor((1000 * k) / w);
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
    putDown(g, t);
    g.holdUntil = t + RETRY_MS;
    return g;
  }

  // Its body's strike was sent with a guarding item (stage 3D-3: the
  // caller asks Guard.lowers; a strike of the other hand leaves the guard
  // as it is): the server lowers an attacker's guard on such a strike, so
  // a guard the browser holds up is told up again (the drawn guard is left
  // as it is); that raise is not a press.
  function struck(g) {
    spend(g);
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
    // (the gun range: a long place is held farther along z, by its zMore)
    const zMore = typeof window !== "undefined" && window.Place && window.Place.current && window.Place.current() ? window.Place.current().zMore || 0 : 0;
    for (const [k, by] of [[0, d ? Number(d[0]) || 0 : 0], [2, d ? Number(d[1]) || 0 : 0]]) {
      const lim = Number(limit) + (k === 2 ? zMore : 0);
      const to = Math.max(-lim, Math.min(lim, p[k] + by)), moved = to - p[k];
      if (moved === 0) continue;
      p[k] = to;
      if (prev) prev[k] = Math.max(-lim, Math.min(lim, prev[k] + moved));
    }
    return p;
  }

  // What a held item (`entry`, Weapons.items's { weapon, grip }) weighs,
  // in whole grams (stage 3D-2, call 9): Weapons.weight of its held shape
  // row (the grip's shape row `<id>-<grip>h` when `arms` has one, else its
  // own row; one glove for the gloves), worked out from the `arms` frame's
  // parts and materials as the server's arms::weight_g works it out. Null
  // when it cannot be (no row, no parts, a material with no row).
  function heldWeight(arms, entry) {
    const w = arms && arms.weapons;
    if (!w || !entry) return null;
    const id = w[`${entry.weapon}-${entry.grip}h`] ? `${entry.weapon}-${entry.grip}h` : entry.weapon;
    return window.Weapons.weight(arms, id);
  }
  // Whether a swing (or a press) of `hand` is the guarding item's, so the
  // guard is lowered for it (stage 3D-3, as the server lowers it): `hands`
  // Guard.hands's; with none guarding, or the gloves `worn` (one item on
  // both hands), or no hand known, any swing is, as before.
  // `two` (optional): the guarding item is held in two hands, which the
  // server counts as both (strike.rs stop_hand_of_strike: 2), so a swing of
  // either hand is its.
  const lowers = (hands, hand, worn, two) => !hands || !hands.length || !!worn || !!two || (hand !== "left" && hand !== "right") || hands.includes(hand);
  // `lowers` for body `body` as `holds` has it (`arms`: the rows): its
  // guarding hands (`hands`), and whether a guarding item is in two hands.
  function swingLowers(arms, holds, body, hand, worn) {
    const hs = hands(arms, holds, body);
    const two = window.Weapons.items(holds, body, arms).some((e) => e.grip >= 2 && hs.includes(e.hand));
    return lowers(hs, hand, worn, two);
  }
  // The heaviest guarding item of body `body` in grams (`heldWeight`, over
  // the hands `hands` gives), or null: none known. What the rise and the
  // walk follow (raiseMs, walkPm).
  function grams(arms, holds, body) {
    const hs = hands(arms, holds, body);
    let most = null;
    for (const e of window.Weapons.items(holds, body, arms)) {
      if (!hs.includes(e.hand)) continue;
      const g = heldWeight(arms, e);
      if (g !== null && (most === null || g > most)) most = g;
    }
    return most;
  }
  // The guarding items to raise, drawn (stage 3D-3): each of `hands` but
  // `skip` (a hand already posed: the first guard's, or the swinging one's),
  // as `of(hand)` gives it ({ row, grip }; those without a row left out):
  // [{ hand, row, grip }].
  function raised(hands, of, skip) {
    const out = [];
    for (const h of hands || []) {
      if (h === skip) continue;
      const c = of(h);
      if (c && c.row) out.push({ hand: h, row: c.row, grip: c.grip });
    }
    return out;
  }
  // How a body's guard is drawn this frame (stage 3D-3): "none" (not
  // risen, or crumpled), "each" (no swing, two items held: every guarding
  // hand's item on its own arm), "one" (no swing, one item or bare: the
  // one guard), "beside" (a swing of a hand that does not lower it runs:
  // the guarding arms raised on top of the swing's pose), or "none" (a
  // swing that lowers it).
  function drawn({ weight, crumpled, swinging, pair, lowered }) {
    if (!(weight > 0) || crumpled) return "none";
    if (!swinging) return pair ? "each" : "one";
    return lowered ? "none" : "beside";
  }
  // The weight knobs the browser reads (stage 3D-3), as the server's tuning
  // frame sends them: `weights()` before that frame, { raiseG: null, walkG:
  // null } (none: the weight slows neither the rise nor the walk, raiseMs
  // and walkPm; the seeded figures live on the server alone, so a browser
  // that has not heard them does not guess them); `knob(w, key, value)`
  // takes `guard.raise_g` and `guard.walk_g` (grams, at least 0) into `w`
  // and answers whether it was one of them.
  const weights = () => ({ raiseG: null, walkG: null });
  function knob(w, key, value) {
    if (key === "guard.raise_g") w.raiseG = Math.max(0, value);
    else if (key === "guard.walk_g") w.walkG = Math.max(0, value);
    else return false;
    return true;
  }
  // A body's guard as Clone.finish takes it (`s.guard`, stage 3D-3), or
  // null when it has not risen (`weight` 0): its `aim` (aim's), `weight`;
  // the guarding item's hand, row and grip (`at`: { hand, row, grip }, or
  // {} when none is named); every further guarding item (`also`, raised's:
  // left out when empty); and `beside` when a swing runs (`swinging`) of a
  // hand that does not lower it (`lowered` false), its guarding arms
  // raised on top of the swing (drawn's "beside", whatever its rise).
  function posed({ aim, weight, at, also, swinging, pair, lowered }) {
    if (!(weight > 0)) return null;
    const beside = drawn({ weight: 1, crumpled: false, swinging, pair, lowered }) === "beside";
    return { aim, weight, ...(at || {}), ...(also && also.length ? { also } : {}), ...(beside ? { beside } : {}) };
  }
  // A message said once (console.error): a figure that cannot be made.
  const said = new Set();
  function loudOnce(message) {
    if (said.has(message)) return;
    said.add(message);
    console.error(message);
  }
  // The hand whose item guards (3D-1 planning call 3; by weight from
  // 3D-2, call 9, as the server's guard derives it): of body `body`'s held
  // items (Weapons.items over `holds`), the heaviest in grams
  // (`heldWeight`); the right hand's on a tie; the gloves (worn on both
  // hands) count as one item: the right. An item in both hands answers
  // "right". Null when it holds nothing. No knob is in it.
  function heaviestHand(arms, holds, body) {
    const items = window.Weapons.items(holds, body, arms);
    let best = null, most = -Infinity;
    for (const e of items) {
      const v = heldWeight(arms, e);
      // (inventory, slice 2: a quiver held has no weapon row: the lightest, quietly)
      if (v === null && e.weapon !== "quiver" && e.weapon !== "pack") loudOnce(`Guard.hand: no parts or materials to weigh "${e.weapon}"; it is taken as the lightest`);
      const w = v === null ? -1 : v;
      if (w > most || (w === most && e.hand === "right")) { best = e.hand; most = w; }
    }
    return best;
  }
  // Every guarding item's hand (stage 3D-3): the hands of every held item
  // whose row has a plate (Attack.plateOf: a shield guards whatever it
  // weighs), left first; with none, the one hand the heaviest item is in
  // (3D-2's rule, above); holding nothing, none.
  function hands(arms, holds, body) {
    const items = window.Weapons.items(holds, body, arms), w = arms && arms.weapons;
    const plated = ["left", "right"].filter((h) => items.some((e) => e.hand === h && w && window.Attack.plateOf(w[e.weapon])));
    if (plated.length) return plated;
    const one = heaviestHand(arms, holds, body);
    return one ? [one] : [];
  }
  // The one hand a guard is said to be in (a clash's ring, a lone
  // record's): the first of `hands`, or null.
  function hand(arms, holds, body) {
    const h = hands(arms, holds, body);
    return h.length ? h[0] : null;
  }

  return {
    hand, hands, lowers, swingLowers, grams, raised, drawn, posed, weights, knob, raiseMs, walkPm, heldWeight,
    LEVEL_RAD, SIDE_RAD, MID, SPAN, RAISE_MS, TAP_MS, GAP_MS, RETRY_MS, WINDOW_MS, OPEN_M, OPEN_EASE_MS, PARRIED_M, PRESS_MS,
    create, reset, aim, wants, key, holding, step, sent, weight, hit, parried, wide, pushStep, opened, openGive, moveInput, testKey, refused, struck, shove,
  };
})();
