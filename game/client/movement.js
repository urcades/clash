// Player movement: Source's player physics (the Source SDK 2013
// gamemovement, re-implemented) on a fixed tick, plus a double-tap boost
// dash. Lifted from the "blocks" game's movement.js
// (flowerpanel-gallery/demos/blocks/src/blocks/movement.js) and trimmed: the
// physics and constants below are that file's, unchanged; ducking, wall
// running and jumping, auto-climb, sliding, the Shift air dash, moving
// platforms and water are left out.
//
// Units. Source measures in units, its standing hull 32 × 72 with the eye at
// 64; here the player is 1.8 blocks tall with the eye at 1.62 (a block is a
// metre). A block is 40 units (`UNITS`), and every Source value below is
// written in units and converted once: the hull is 0.8 × 1.8 blocks,
// gravity 27.5 blocks/s², running 8 blocks/s.
//
// What's ported, function by function:
//   CategorizePosition: on the ground if a probe 2 units under the hull
//     meets something and you're not rising faster than 140 u/s.
//   Friction: speed loses max(speed, sv_stopspeed) × sv_friction × dt.
//     (Exported as Move.friction(s, dt) for anything with a velocity
//     `s.v`: the clone's slide after its test dash, stage 3C; the dash's
//     speed, length and exit likewise, Move.dashSpeed / dashLeft /
//     dashOver / dashExit, so the clone's test dash follows the player's.)
//   Accelerate: addspeed = wishspeed − v·wishdir; accelspeed =
//     sv_accelerate × dt × wishspeed, at most addspeed.
//   AirAccelerate: the same, with wishspeed capped at 30 units for
//     addspeed (but not accelspeed): strafing while turning adds up to 30
//     u/s a tick across your velocity, which is all air strafing is.
//   Gravity: half before the move, half after (as Source's Start- and
//     FinishGravity), none on the ground.
//   CheckJumpButton: v.y = sqrt(2 × sv_gravity × jump height), only on
//     the ground; held, it needs a fresh press unless auto-hop is on (the
//     common server setting, and ours). Jumping on the tick you land
//     skips that tick's friction, so a chain of hops keeps its speed.
//   TryPlayerMove: the move swept an axis at a time against the blocks
//     (boxes, axis-aligned, so clipping against a face is zeroing that
//     axis: ClipVelocity with overbounce 1), each contact found by
//     bisection to a hair off the face.
//   StepMove: on the ground, a move that meets something is also tried
//     lifted 18 units and set back down; the one that gets further wins.
//   CheckVelocity: each axis clamped to sv_maxvelocity (3500 u/s).
//
// Layered on: a move key tapped twice is a boost dash that way: a short,
// quick step (two and a half blocks in a fifth of a second), on the ground
// only, the world collided with as any move, then out at 6 blocks a second
// unless you were going faster; another may follow at once. What limits it
// is the body's wind (Wind, stage 3C, applied by the page): each dash costs
// some, a tired dash is slower (`input.boostScale`), and a body out of wind
// gasps and cannot dash at all for a moment. The body ducks through it
// (Crouch.dashDrop, posed by the page).
//
// Everything here is pure: `step(state, input, env)` advances one tick;
// `advance` runs as many ticks as a frame's time holds and says how far
// into the next the frame is, for drawing between ticks. The page (and the
// tests, in node) give it the world as `env.hits(p, height)`: whether a
// hull of that height standing at feet `p` overlaps anything.
window.Move = (() => {
  // Source units in a block: the 72-unit standing hull is 1.8.
  const UNITS = 40;
  const u = (x) => x / UNITS;
  // Source's defaults (HL2DM's speeds), named as their cvars
  const C = {
    TICK: 0.015, // 66.67 ticks a second, as Source servers run
    // Source's default is 800, which at this scale hung players in the air
    // (0.69 s a jump against the old 0.61): 1100 keeps the jump's height
    // with the snappier fall Blocks had before
    sv_gravity: u(1100),
    sv_friction: 4,
    sv_stopspeed: u(100),
    sv_accelerate: 10,
    // 100, as bhop servers run it, for big air-strafe gains (HL2DM's is 10)
    sv_airaccelerate: 100,
    AIR_WISH_CAP: u(30),
    sv_maxspeed: u(320), // HL2DM's sprint, our run
    WALK: 0.35, // walking's share of the run speed (`input.walk`: Shift not held)
    // Source's GAMEMOVEMENT_JUMP_HEIGHT is 45 in HL2DM (CS:S 57): 48 here
    JUMP_HEIGHT: u(48),
    // (the arena, slice 1: a step up taken in stride, 0.3 m, the design's
    // section 4; Source's 18 units was 0.45 m) higher needs a jump
    STEP: 0.3,
    sv_maxvelocity: u(3500),
    // (the tower, Ed 2026-12-17) the air's drag on a falling body: its speed
    // down eases toward this (m/s, a body falling flat) as gravity and the
    // drag meet, never past it (sv_maxvelocity's clamp above is 87.5 m/s)
    TERMINAL: 55,
    // (m/s) under this speed down no drag at all: a jump, a hop or a drop of
    // a storey falls as it always has (the drag rises from here to TERMINAL)
    DRAG_FROM: 20,
    HEIGHT: u(72),
    EYE: 1.62, // Source's 64 units is 1.6; Blocks' eye has always been 1.62
    GROUND_PROBE: u(2),
    NON_GROUND_VY: u(140),
    // the boost dash: a move key tapped twice (the second press within
    // TAP_MS of the first, the first let go within TAP_HOLD, no other move
    // key between), on the ground only (a double tap in the air is
    // dropped): BOOST_SPEED along that key's way for BOOST_MS (2.5 blocks),
    // no gravity and no friction, the world collided with as ever; then the
    // speed down to the most of what you had going in and BOOST_EXIT (a tap
    // alone slides to rest about 4 blocks from where it began; a runner
    // keeps the run). Another may start BOOST_COOLDOWN after the last began
    // (0: as soon as it has ended).
    TAP_MS: 250,
    TAP_HOLD: 220,
    BOOST_SPEED: 12.5, // blocks a second (500 u/s)
    BOOST_MS: 200,
    BOOST_EXIT: 6,
    BOOST_COOLDOWN: 0,
    // (hazards, slice 1) how well feet hold on ice, a share of their hold
    // on anything else: the ground's friction and the stride's push on it
    // (env.footing names what the feet stand on)
    ICE_GRIP: 0.15,
    // (weather, slice 2) how well feet hold on ground wet by the rain, at
    // its wettest (env.wet's share: stone, timber and iron all of it, earth
    // and grass half)
    WET_GRIP: 0.6,
    OIL_GRIP: 0.3, // (weather, slice 7) the hold in oil underfoot (as ICE_GRIP)
    // (weather, slice 3) how well feet hold on packed snow (a trodden
    // path), at its most packed (env.snow's `packed` share)
    SNOW_GRIP: 0.4,
    // (solid bodies, slice 2) how fast a shove (a blow's push, Move.shove)
    // is lost on sure footing, m/s² (× the feet's grip; none in the air):
    // the `push.drag_mm_s2` knob
    PUSH_DRAG: 3,
  };
  C.JUMP_SPEED = Math.sqrt(2 * C.sv_gravity * C.JUMP_HEIGHT);

  // the `C` fields the tuning panel may set
  const TUNABLE = ["sv_gravity", "sv_maxspeed", "sv_accelerate", "sv_airaccelerate", "sv_friction", "sv_stopspeed", "JUMP_HEIGHT", "STEP", "BOOST_SPEED", "BOOST_MS", "BOOST_EXIT", "BOOST_COOLDOWN", "TAP_MS", "ICE_GRIP", "WET_GRIP", "SNOW_GRIP", "OIL_GRIP", "PUSH_DRAG"];
  // Set one of them (any other key is ignored), and the jump's speed with it.
  function applyTuning(key, value) {
    if (!TUNABLE.includes(key)) return;
    C[key] = value;
    C.JUMP_SPEED = Math.sqrt(2 * C.sv_gravity * C.JUMP_HEIGHT);
  }

  // The burden on the feet (the force model, slice 4): what a body carries
  // in its hands slows its steps and its dash, by one smooth rule from the
  // real weights, the same for the player and the clone. `grams` is the
  // weight in both hands (Weapons.carried: a shield counts; bare hands and
  // the gloves are nothing), `refGrams` the reference's, the broadsword
  // alone (Weapons.weight(arms, "broadsword")): carrying exactly that, every
  // figure is 1 and the body moves as before. Otherwise each is
  // (refGrams ÷ grams)^power, held to [least, most]: lighter quicker,
  // heavier slower, never unable to move; carrying nothing, `most`.
  //   step: the walk's and the run's speed (input.speedScale; the clone's
  //     walk and run) — power 0.3, 0.65..1.25
  //   dash: the dash's speed, its time the same (× input.boostScale; the
  //     clone's dash order) — power 0.6, 0.55..1.5
  //   dashCost: what a dash costs in wind, × the `wind.dash` knob (Wind.paid)
  //     — 1 ÷ step
  // With no weight known (a frame with no materials) every figure is 1.
  const BURDEN = Object.freeze({
    step: Object.freeze({ power: 0.3, least: 0.65, most: 1.25 }),
    dash: Object.freeze({ power: 0.6, least: 0.55, most: 1.5 }),
  });
  const UNBURDENED = Object.freeze({ step: 1, dash: 1, dashCost: 1 });
  // Stats and builds, slice 1: `body` (optional; the server's figures
  // frame: { weight (g), speed and muscle (per mille) }) carries its own
  // weight: what it weighs past the default body's (DEFAULT_BODY_G, the
  // server's build::default_weight_g) counts as BODY_BURDEN of it carried
  // (lighter, less: what the hands carry is lightened, never below none),
  // and its pace before the burden is its speed × the legs' drive
  // ((muscle ÷ 1000)^LEG_DRIVE): step and dash × that pace (the dash's
  // wind cost stays the burden's alone). A default body (or none) moves
  // exactly as before.
  const DEFAULT_BODY_G = 76705, BODY_BURDEN = 0.05, LEG_DRIVE = 0.15;
  const isDefaultBody = (b) => !b || ((!(Number(b.weight) > 0) || Number(b.weight) === DEFAULT_BODY_G) && (!(Number(b.speed) > 0) || Number(b.speed) === 1000) && (!(Number(b.muscle) > 0) || Number(b.muscle) === 1000));
  function pace(body) {
    if (isDefaultBody(body)) return 1;
    const speed = Number(body.speed) > 0 ? Number(body.speed) / 1000 : 1, muscle = Number(body.muscle) > 0 ? Number(body.muscle) / 1000 : 1;
    return speed * Math.pow(muscle, LEG_DRIVE);
  }
  function burden(grams, refGrams, body) {
    if (typeof grams !== "number" || !Number.isFinite(grams) || !(Number(refGrams) > 0)) return UNBURDENED;
    const own = isDefaultBody(body) || !(Number(body.weight) > 0) ? 0 : (Number(body.weight) - DEFAULT_BODY_G) * BODY_BURDEN;
    const g = Math.max(0, grams + own), by = (b) => (g <= 0 ? b.most : Math.min(b.most, Math.max(b.least, Math.pow(Number(refGrams) / g, b.power))));
    const step = by(BURDEN.step), k = pace(body);
    return { step: step * k, dash: by(BURDEN.dash) * k, dashCost: 1 / step };
  }
  // The movement input under burden `b` (Move.burden's): its walk and run ×
  // b.step (`speedScale`), its dash × b.dash (on whatever `boostScale` the
  // wind left it). Unburdened, the input itself.
  function burdened(input, b) {
    if (!b || (b.step === 1 && b.dash === 1)) return input;
    return { ...input, speedScale: scale(input.speedScale) * b.step, boostScale: scale(input.boostScale) * b.dash };
  }

  // an optional scale (boostScale, jumpScale): a number at or above 0, else 1
  const scale = (k) => (k === undefined || !(Number(k) >= 0) ? 1 : Number(k));
  // The dash's rule, one for every body (the player's here, the clone's
  // test dash in clone.js): its speed for a `boostScale`; how much of `dt`
  // (s) it still moves with `elapsed` ms of it gone; whether it is over;
  // and the speed it leaves at, from `speed` with `prior` going in.
  const dashSpeed = (boostScale) => C.BOOST_SPEED * scale(boostScale);
  const dashLeft = (elapsed, dt) => Math.min(Math.max(0, dt), Math.max(0, (C.BOOST_MS - elapsed) / 1000));
  const dashOver = (elapsed) => elapsed >= C.BOOST_MS - 1e-6;
  const dashExit = (speed, prior) => Math.min(speed, Math.max(prior, C.BOOST_EXIT));
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const hlen = (v) => Math.hypot(v[0], v[2]);

  function make(p) {
    return { p: p.slice(), v: [0, 0, 0], ground: false, oldJump: false, t: 0, landed: 0, hopped: false, boost: null, boostAt: -1e9, boostReady: -1e9, dashes: 0, hops: 0, swim: false };
  }
  const eye = () => C.EYE;

  // ---- the move, swept an axis at a time ----
  // move `s` by v × dt along `axis`; on contact, back to a hair off the
  // face (bisection) and that axis of the velocity clipped. The face's
  // normal sign, or 0 if it moved freely. (`height`: the hull's, C.HEIGHT
  // unless given: Move.carry's)
  function sweep(s, axis, dist, env, height = C.HEIGHT) {
    if (dist === 0) return 0;
    const base = s.p[axis];
    s.p[axis] = base + dist;
    if (!env.hits(s.p, height)) return 0;
    let lo = 0, hi = 1;
    for (let i = 0; i < 12; i++) {
      const mid = (lo + hi) / 2;
      s.p[axis] = base + dist * mid;
      if (env.hits(s.p, height)) hi = mid;
      else lo = mid;
    }
    s.p[axis] = base + dist * lo;
    if (env.hits(s.p, height)) s.p[axis] = base;
    return dist > 0 ? -1 : 1;
  }
  // TryPlayerMove: y, then x, then z; contact zeroes that axis
  function tryMove(s, dt, env) {
    const hit = [0, 0, 0];
    for (const a of [1, 0, 2]) {
      const n = sweep(s, a, s.v[a] * dt, env);
      if (n) { hit[a] = n; s.v[a] = 0; }
    }
    return hit;
  }
  // StepMove: the plain move, and the move lifted a step and set back
  // down; the further one wins (Source's rule, by horizontal distance)
  // (`lift`, hazards slice 2: how high it may step, C.STEP unless given:
  // a swimmer hauls itself out onto a bank a step over the water)
  function stepMove(s, dt, env, lift = C.STEP) {
    const p0 = s.p.slice(), v0 = s.v.slice();
    tryMove(s, dt, env);
    const down = { p: s.p.slice(), v: s.v.slice() };
    s.p = p0.slice();
    s.v = v0.slice();
    const lifted = s.p.slice();
    lifted[1] += lift;
    // (no room for a whole step, under a door's lintel: as high as there is;
    // before 2026-12-23 it gave up, and a mat 4 mm thick stopped a body there)
    if (env.hits(lifted, C.HEIGHT)) sweep(s, 1, lift, env); else s.p = lifted;
    const rise = s.p[1] - p0[1];
    if (rise < 1e-4) { s.p = down.p; s.v = down.v; return; }
    const vy = s.v[1];
    s.v[1] = 0;
    tryMove(s, dt, env);
    s.v[1] = vy;
    // back down onto what's there
    sweep(s, 1, -rise - C.GROUND_PROBE, env);
    const up = { p: s.p.slice(), v: s.v.slice() };
    const far = (q) => Math.hypot(q.p[0] - p0[0], q.p[2] - p0[2]);
    // a step that leaves you in the air (off an edge) is no step
    const grounded = env.hits([up.p[0], up.p[1] - C.GROUND_PROBE, up.p[2]], C.HEIGHT);
    const pick = grounded && far(up) > far(down) + 1e-6 ? up : down;
    s.p = pick.p;
    s.v = pick.v;
    if (pick === up) s.v[1] = Math.min(s.v[1], 0);
  }

  // ---- Source's pieces ----
  // `stop` (optional): the stop speed, in place of sv_stopspeed
  function friction(s, dt, stop = C.sv_stopspeed) {
    const speed = hlen(s.v);
    if (speed < 0.1 / UNITS) return;
    const control = speed < stop ? stop : speed;
    const drop = control * C.sv_friction * dt;
    const k = Math.max(speed - drop, 0) / speed;
    s.v[0] *= k;
    s.v[2] *= k;
  }
  function accelerate(s, wishdir, wishspeed, accel, dt) {
    const current = dot(s.v, wishdir), add = wishspeed - current;
    if (add <= 0) return;
    const a = Math.min(accel * dt * wishspeed, add);
    for (let i = 0; i < 3; i++) s.v[i] += a * wishdir[i];
  }
  function airAccelerate(s, wishdir, wishspeed, accel, dt) {
    const capped = Math.min(wishspeed, C.AIR_WISH_CAP), current = dot(s.v, wishdir), add = capped - current;
    if (add <= 0) return;
    const a = Math.min(accel * wishspeed * dt, add);
    for (let i = 0; i < 3; i++) s.v[i] += a * wishdir[i];
  }
  function checkVelocity(s) {
    for (let i = 0; i < 3; i++) s.v[i] = Math.max(-C.sv_maxvelocity, Math.min(C.sv_maxvelocity, s.v[i]));
  }
  function categorize(s, env) {
    const was = s.ground;
    if (s.v[1] > C.NON_GROUND_VY) { s.ground = false; return; }
    s.ground = env.hits([s.p[0], s.p[1] - C.GROUND_PROBE, s.p[2]], C.HEIGHT);
    // on it: down onto it (Source sets the origin to the probe's end)
    if (s.ground) { const vy = s.v[1]; sweep(s, 1, -C.GROUND_PROBE, env); s.v[1] = vy; }
    if (s.ground && !was) s.landed = s.v[1];
  }
  // what the keys ask for: a direction (horizontal) and a speed: the run
  // speed, or with `input.walk` the walk's share of it, at most `input.cap`
  // (m/s) when given
  function wish(input) {
    const y = input.yaw, f = [-Math.sin(y), 0, -Math.cos(y)], r = [Math.cos(y), 0, -Math.sin(y)];
    const v = [f[0] * input.fwd + r[0] * input.side, 0, f[2] * input.fwd + r[2] * input.side];
    const len = hlen(v);
    if (len < 1e-6) return { dir: [0, 0, 0], speed: 0 };
    const speed = C.sv_maxspeed * (input.walk ? C.WALK : 1) * Math.min(1, len) * scale(input.speedScale);
    return { dir: [v[0] / len, 0, v[2] / len], speed: input.cap === undefined ? speed : Math.min(speed, input.cap) };
  }

  // (hazards, slice 1) The feet's hold on what they stand on (`name`, a
  // material's name, or null): ICE_GRIP on ice, else 1. One rule for
  // both bodies: the clone's step (Nav.stepBody) takes it too.
  // (weather, slice 2) `wet` (0..1, optional): how wet with rain the
  // ground is there (main.js's wetFoot): the hold falls toward WET_GRIP.
  // (weather, slice 4) env.nudge(p) (optional, Gale.nudge's [x, z] m/s for
  // feet at p): a strong gust carries the body as a current does, swept
  // against the place (dry ground or in the air; Nav.stepBody's the same).
  // (weather, slice 3) `packed` (0..1, optional): the share of the snow
  // under the feet that is packed (Snow.underFoot): the hold falls toward
  // SNOW_GRIP as well.
  // (weather, slice 7) `slick` (0..1, optional): how much of the liquid
  // underfoot is oil (main.js's slickFoot): the hold falls toward OIL_GRIP.
  function grip(name, wet = 0, packed = 0, slick = 0) {
    if (name === "ice") return Math.max(0, Math.min(1, C.ICE_GRIP));
    const w = Math.max(0, Math.min(1, Number(wet) || 0)), k = Math.max(0, Math.min(1, Number(packed) || 0)), o = Math.max(0, Math.min(1, Number(slick) || 0));
    let hold = w > 0 ? 1 - w * (1 - Math.max(0, Math.min(1, C.WET_GRIP))) : 1;
    if (o > 0) hold = Math.min(hold, 1 - o * (1 - Math.max(0, Math.min(1, C.OIL_GRIP))));
    return k > 0 ? hold * (1 - k * (1 - Math.max(0, Math.min(1, C.SNOW_GRIP)))) : hold;
  }

  // ---- (solid bodies, slice 2) a shove ----
  // A blow pushes a body (the server's speed, `shove` frames): `s.shove`
  // ([vx, vz] m/s) carries it on top of its own move, swept against the
  // place as a gust's nudge is (a wall stops that way; an edge does not:
  // it is carried over and falls), lost at PUSH_DRAG × `hold` (its feet's
  // grip) while its feet are down, kept in the air. One rule for every
  // body: Move.step (the player) and Nav.stepBody (the clone, the extras).
  // shove(s, v): `v` added to what carries `s` now.
  function shove(s, v) {
    if (!v || !Number.isFinite(v[0]) || !Number.isFinite(v[1])) return;
    const had = s.shove || [0, 0];
    s.shove = [had[0] + v[0], had[1] + v[1]];
  }
  // shoveStep(s, dt, hold, air) → [dx, dz] (m): how far the shove carries
  // `s` over `dt` (its speed over the tick, slowing evenly), the shove
  // slowed for it; null when none is left.
  function shoveStep(s, dt, hold = 1, air = false) {
    const v = s.shove;
    if (!v) return null;
    const n = Math.hypot(v[0], v[1]);
    if (!(n >= 1e-3)) { s.shove = null; return null; }
    const a = air ? 0 : Math.max(0, C.PUSH_DRAG) * Math.max(0, Math.min(1, hold)), drop = a * dt;
    // (stopping within the tick: the distance to the stop, not the tick's)
    const left = Math.max(0, n - drop), travel = left > 0 ? ((n + left) / 2) * dt : (n * n) / (2 * a);
    s.shove = left > 0 ? [(v[0] / n) * left, (v[1] / n) * left] : null;
    return [(v[0] / n) * travel, (v[1] / n) * travel];
  }

  // ---- one tick ----
  // input: { yaw, fwd, side (−1 to 1), jump, boost ("KeyW", "KeyA", "KeyS"
  // or "KeyD" on the tick a double tap fires, else null), cap (optional, m/s:
  // the most the wish speed can be), down (optional: jump and boost are
  // ignored, and a boost running ends), boostScale (optional, default 1:
  // the dash's speed times it, its time the same), jumpScale (optional,
  // default 1: the jump's height times it) }
  // env: { hits(p, height), autohop, footing(p) (optional: the name of the
  // material under the feet; on ice the friction and the stride's push are
  // × grip), water(p) (optional, hazards slice 2: Water.body's for feet at
  // p; in water the tick is `water`'s, s.swim set while afloat), snow(p)
  // (optional, weather slice 3: Snow.underFoot's { drag, packed }) }
  // `s.dashes` and `s.hops` count the dashes and jumps that start (several
  // ticks run a frame; `s.hopped` is this tick's alone).
  function step(s, input, env) {
    const dt = C.TICK;
    s.t += dt * 1000;
    s.landed = 0;
    s.hopped = false;
    unstick(s, env); // (stuck in walls)
    // (hazards, slice 2) in water: its own tick (water); dry, nothing here
    // is touched
    const wet = env.water ? env.water(s.p) : null;
    if (wet && wet.depth > 0) { s.shove = null; return water(s, input, env, wet, dt); } // (solid bodies, slice 2: water takes a shove)
    s.swim = false;
    // (the yard's ladders) on a ladder: its own tick (climbs)
    if (climbs(s, input, env, dt)) return s;
    // a boost dash asked for (a double tap), on the ground, off its
    // cooldown (a tap in the air is dropped); while one runs, it takes the
    // tick
    if (input.boost && !input.down && !s.boost && s.ground && s.t >= s.boostReady) startBoost(s, input);
    // (one running when the body goes down ends at once, no faster than its cap)
    if (s.boost && input.down) endBoost(s, input.cap);
    if (s.boost) { boosting(s, input, env, dt); return s; }
    const w = wish(input);
    const g = C.sv_gravity;
    // StartGravity
    if (!s.ground) s.v[1] -= g * 0.5 * dt;
    // CheckJumpButton
    const press = input.jump && !input.down && (!s.oldJump || env.autohop !== false);
    if (s.ground && press) {
      // Source's CheckJumpButton finishes this tick's gravity itself
      s.v[1] = C.JUMP_SPEED * Math.sqrt(scale(input.jumpScale)) - g * 0.5 * dt;
      s.ground = false;
      s.hopped = true;
      s.hops++;
    }
    s.oldJump = input.jump;
    // (hazards: on ice the feet hold poorly)
    // (weather, slice 3) in snow: loose snow drags the stride, packed snow slips
    const sn = s.ground && env.snow ? env.snow(s.p) : null;
    if (sn && sn.drag < 1) w.speed *= Math.max(0, sn.drag);
    const hold = s.ground && env.footing ? grip(env.footing(s.p), env.wet ? env.wet(s.p) : 0, sn ? sn.packed : 0, env.slick ? env.slick(s.p) : 0) : 1;
    if (s.ground) {
      s.v[1] = 0;
      // under a cap the stop speed is held to the wish speed, else the
      // friction at the stop speed would out-pull a slow wish
      friction(s, dt * hold, input.cap !== undefined && w.speed > 0 ? Math.min(C.sv_stopspeed, w.speed) : C.sv_stopspeed);
    }
    checkVelocity(s);
    if (s.ground) {
      // WalkMove
      if (w.speed > 0) accelerate(s, w.dir, w.speed, C.sv_accelerate * hold, dt);
      s.v[1] = 0;
      if (hlen(s.v) < 1 / UNITS && w.speed === 0) { s.v[0] = 0; s.v[2] = 0; }
      const dest = [s.p[0] + s.v[0] * dt, s.p[1], s.p[2] + s.v[2] * dt];
      if (!env.hits(dest, C.HEIGHT)) s.p = dest;
      else stepMove(s, dt, env);
    } else {
      // AirMove
      if (w.speed > 0) airAccelerate(s, w.dir, w.speed, C.sv_airaccelerate, dt);
      tryMove(s, dt, env);
    }
    // (weather, slice 4) a strong gust's nudge
    const nd = env.nudge ? env.nudge(s.p) : null;
    if (nd && (nd[0] || nd[1])) { sweep(s, 0, nd[0] * dt, env); sweep(s, 2, nd[1] * dt, env); }
    // (solid bodies, slice 2) a blow's shove, as the nudge: a wall stops it that way
    const sh = shoveStep(s, dt, hold, !s.ground);
    if (sh) {
      if (sweep(s, 0, sh[0], env) && s.shove) s.shove[0] = 0;
      if (sweep(s, 2, sh[1], env) && s.shove) s.shove[1] = 0;
    }
    categorize(s, env);
    // FinishGravity
    if (!s.ground) s.v[1] -= g * 0.5 * dt;
    else s.v[1] = 0;
    // the air's drag on the way down, past DRAG_FROM: rising as the square
    // of the speed over it, to all of gravity's pull at TERMINAL (no faster)
    if (!s.ground && -s.v[1] > C.DRAG_FROM && C.TERMINAL > C.DRAG_FROM) s.v[1] = Math.min(-C.DRAG_FROM, s.v[1] + g * dt * ((-s.v[1] - C.DRAG_FROM) / (C.TERMINAL - C.DRAG_FROM)) ** 2);
    checkVelocity(s);
    return s;
  }

  // ---- (the yard's ladders) climbing ----
  // env.climb(p) (optional: Place.climbAt's for this hull) names the
  // `climb` volume round a ladder the feet at p are in, or null. A body
  // takes hold walking into one (forward held, facing it) or falling past
  // it; then forward climbs (down when looking well down), back climbs down, the side keys edge along it,
  // and no gravity pulls. Jump lets go (pushed off it, not taken again for
  // CLIMB_LET_GO); reaching the ground climbing down lets go too; over its
  // top the climb's speed and the lean the way it faces carry the body onto the
  // ledge. A ladder's rungs are `soft` (walked through), so the hull moves
  // against the place as ever. Whether it took the tick.
  const CLIMB_SPEED = 2.4, CLIMB_SIDE = 1.0, CLIMB_LEAN = 0.6, CLIMB_LET_GO = 350, CLIMB_OFF = 3, CLIMB_HOP = 2.5, CLIMB_CATCH = 0.4, CLIMB_LOOK = 0.45; // m/s, m/s, m/s, ms, m/s, m/s, m, rad
  function climbs(s, input, env, dt) {
    const c = env.climb && !s.boost && !(s.climbOff > s.t) ? env.climb(s.p) : null;
    if (!c) { s.climb = null; return false; }
    const y = input.yaw, f = [-Math.sin(y), -Math.cos(y)];
    let tx = (c.at[0] + c.at[3]) / 2 - s.p[0], tz = (c.at[2] + c.at[5]) / 2 - s.p[2];
    const tl = Math.hypot(tx, tz);
    if (tl > 1e-6) { tx /= tl; tz /= tl; } else { tx = f[0]; tz = f[1]; }
    if (!s.climb) {
      // (walking into it from below; at its head a body walks off the ledge and is caught falling)
      const toward = input.fwd > 0 && f[0] * tx + f[1] * tz > 0 && s.p[1] <= c.at[4] - CLIMB_CATCH;
      // (falling past it, caught only below its head: going over the top is no fall onto it)
      if (!toward && (s.ground || s.v[1] >= 0 || s.p[1] > c.at[4] - CLIMB_CATCH)) return false;
      s.climb = c.name;
      s.v = [0, 0, 0];
    }
    if (input.jump && !s.oldJump) {
      s.climb = null;
      s.climbOff = s.t + CLIMB_LET_GO;
      s.v = [-tx * CLIMB_OFF, CLIMB_HOP, -tz * CLIMB_OFF];
      s.ground = false;
      s.oldJump = input.jump;
      tryMove(s, dt, env);
      return true;
    }
    s.oldJump = input.jump;
    // (forward looking well down climbs down, as Source's ladders: so a body
    // stepped off a ledge onto one goes on down with forward held)
    const down = Number(input.pitch) < -CLIMB_LOOK;
    const up = input.fwd > 0 ? (down ? -1 : 1) : input.fwd < 0 ? -1 : 0, side = Math.max(-1, Math.min(1, input.side || 0));
    const r = [Math.cos(y), -Math.sin(y)], lean = up > 0 ? CLIMB_LEAN : 0;
    s.v = [r[0] * side * CLIMB_SIDE + f[0] * lean, up * CLIMB_SPEED * scale(input.speedScale), r[1] * side * CLIMB_SIDE + f[1] * lean];
    s.ground = false;
    tryMove(s, dt, env);
    // (going up, no ground pulls it back down; still or down, it may stand)
    if (up <= 0) categorize(s, env);
    if (s.ground) { s.v[1] = 0; if (up < 0) s.climb = null; }
    return true;
  }

  // ---- (stuck in walls) ----
  // A body whose hull is already in the place (knocked or thrown into a
  // wall by a ragdoll, a block fallen or built onto it, a door shut on it)
  // could never move again: every sweep starts inside and goes nowhere.
  // Each tick, before it moves, such a body is put at the nearest free spot
  // (env.free(p, height): Place.free's), in place; its velocity into what
  // held it kept, as the next sweep clips it. Whether it was moved.
  // (A body with nowhere free within reach, which the search costs most to
  // find, is tried again only every UNSTICK_RETRY ms.)
  const UNSTICK_RETRY = 500;
  function unstick(s, env) {
    if (!env.free || (s.unstickAt && s.t < s.unstickAt) || !env.hits(s.p, C.HEIGHT)) return false;
    const q = env.free(s.p, C.HEIGHT);
    if (!q) { s.unstickAt = s.t + UNSTICK_RETRY; return false; }
    if (s.prev) for (let k = 0; k < 3; k++) s.prev[k] += q[k] - s.p[k];
    for (let k = 0; k < 3; k++) s.p[k] = q[k];
    s.unstuck = (s.unstuck || 0) + 1;
    return true;
  }
  // carry(p, dx, dz, height, env): feet `p` (moved in place) carried
  // [dx, dz] m against the place, an axis at a time, stopping a hair off
  // what it meets (as a gust's nudge). For a move made outside the tick (a
  // ragdoll's feet): it cannot take a free body into a wall. A body already
  // in something goes as it likes (the next tick puts it out).
  function carry(p, dx, dz, height, env) {
    if (env.hits(p, height)) { p[0] += dx; p[2] += dz; return; }
    const s = { p };
    sweep(s, 0, dx, env, height);
    sweep(s, 2, dz, env, height);
  }

  // ---- (hazards, slice 2) a tick in water ----
  // `wet`: Water.body's for the feet now (env.water). Wading (its feet on
  // the bottom): the walk as on land, its wish × wet.wade, no dash, a jump
  // only below the waist. Afloat: it swims at no more than wet.swim (the
  // walk's and the run's wish held to it), its feet drawn to wet.floatY,
  // no gravity, and it may haul itself out onto a bank a step over the
  // water. Sinking (deep, not afloat, off the bottom): gravity, its fall
  // held to wet.sink. The current (wet.flow) carries it, swept against the
  // place as a move. A dash running when it goes in ends. One rule with
  // Nav.stepBody's (the clone's).
  function water(s, input, env, wet, dt) {
    if (s.boost) endBoost(s, wet.swim);
    s.oldJump = input.jump;
    const w = wish(input), g = C.sv_gravity;
    s.swim = wet.afloat;
    if (wet.afloat) {
      s.ground = false;
      friction(s, dt);
      if (w.speed > 0) accelerate(s, w.dir, Math.min(w.speed, wet.swim), C.sv_accelerate, dt);
      const sp = hlen(s.v);
      if (sp > wet.swim && sp > 0) { s.v[0] *= wet.swim / sp; s.v[2] *= wet.swim / sp; }
      s.v[1] = Math.max(-wet.sink, Math.min(1.5, (wet.floatY - s.p[1]) * 4));
      stepMove(s, dt, env, Math.max(C.STEP, wet.level + C.STEP - s.p[1]));
    } else if (s.ground) {
      s.v[1] = 0;
      friction(s, dt, input.cap !== undefined && w.speed > 0 ? Math.min(C.sv_stopspeed, w.speed) : C.sv_stopspeed);
      const press = input.jump && !input.down && wet.depth < 1;
      if (press) {
        s.v[1] = C.JUMP_SPEED * Math.sqrt(scale(input.jumpScale)) * wet.wade - g * 0.5 * dt;
        s.ground = false;
        s.hopped = true;
        s.hops++;
      } else {
        if (w.speed > 0) accelerate(s, w.dir, w.speed * wet.wade, C.sv_accelerate, dt);
        const sp = hlen(s.v), most = C.sv_maxspeed * wet.wade * scale(input.speedScale);
        if (sp > most && sp > 0) { s.v[0] *= most / sp; s.v[2] *= most / sp; }
        if (hlen(s.v) < 1 / UNITS && w.speed === 0) { s.v[0] = 0; s.v[2] = 0; }
        const dest = [s.p[0] + s.v[0] * dt, s.p[1], s.p[2] + s.v[2] * dt];
        if (!env.hits(dest, C.HEIGHT)) s.p = dest;
        else stepMove(s, dt, env);
        // its feet follow a step down (a stair, the bed's unevenness) as on
        // land: the water slows a fall, not a walk down the ford's steps
        const kept = s.p.slice();
        if (sweep(s, 1, -C.STEP - C.GROUND_PROBE, env) === 0) s.p = kept;
      }
    }
    if (!s.ground && !wet.afloat) {
      // sinking, or a jump or a fall in the water: slowed by it
      s.v[1] = Math.max(-wet.sink, s.v[1] - g * dt);
      if (w.speed > 0) accelerate(s, w.dir, w.speed * wet.wade, C.sv_accelerate * wet.wade, dt);
      tryMove(s, dt, env);
    }
    // the current carries it
    sweep(s, 0, wet.flow[0] * dt, env);
    sweep(s, 2, wet.flow[1] * dt, env);
    categorize(s, env);
    if (s.ground) s.v[1] = 0;
    checkVelocity(s);
    return s;
  }

  // ---- the boost dash ----
  // the way each key says, from the look: { fwd, side } as the keys
  const BOOST_KEYS = { KeyW: [1, 0], KeyS: [-1, 0], KeyA: [0, -1], KeyD: [0, 1] };
  function startBoost(s, input) {
    const k = BOOST_KEYS[input.boost];
    if (!k) return;
    const y = input.yaw;
    let dx = -Math.sin(y) * k[0] + Math.cos(y) * k[1], dz = -Math.cos(y) * k[0] - Math.sin(y) * k[1];
    const n = Math.hypot(dx, dz);
    dx /= n; dz /= n;
    s.boost = { since: s.t, prior: hlen(s.v), elapsed: 0 };
    s.boostAt = s.t;
    s.boostReady = s.t + C.BOOST_COOLDOWN;
    s.dashes++;
    const sp = dashSpeed(input.boostScale);
    s.v = [dx * sp, 0, dz * sp];
  }
  // a tick of it: along at its speed, no gravity, against the world as
  // any move (a wall stops it; on the ground it still steps up); then out
  function boosting(s, input, env, dt) {
    s.oldJump = input.jump;
    s.v[1] = 0;
    const travel = dashLeft(s.boost.elapsed, dt);
    if (s.ground) stepMove(s, travel, env); else tryMove(s, travel, env);
    s.boost.elapsed += travel * 1000;
    s.v[1] = 0;
    categorize(s, env);
    if (s.ground) s.v[1] = 0;
    checkVelocity(s);
    if (dashOver(s.boost.elapsed)) {
      const sp = hlen(s.v), out = dashExit(sp, s.boost.prior);
      if (sp > 1e-6) { s.v[0] *= out / sp; s.v[2] *= out / sp; }
      s.boost = null;
    }
  }
  // A boost cut short: over, its speed held to `cap` (m/s) when given.
  function endBoost(s, cap) {
    s.boost = null;
    const sp = hlen(s.v);
    if (cap !== undefined && sp > cap) { const k = sp > 1e-9 ? cap / sp : 0; s.v[0] *= k; s.v[2] *= k; }
  }
  // Double taps, from key presses as they come (not ticks): `tapDown`
  // says whether this press of a move key is a double tap's second;
  // `tapUp` its letting go. Holding a key (its repeats aren't presses)
  // or alternating keys never is.
  const taps = () => ({ code: null, at: -1e9, up: false });
  function tapDown(T, code, t) {
    if (T.code === code && T.up && t - T.at <= C.TAP_MS) { T.code = null; return true; }
    T.code = code; T.at = t; T.up = false;
    return false;
  }
  function tapUp(T, code, t) {
    if (T.code !== code || T.up) return;
    if (t - T.at > C.TAP_HOLD) T.code = null; else T.up = true;
  }

  // Run the ticks a frame of `frameMs` holds (input read per tick by
  // `input(s)`), carrying the remainder: the ticks run, and how far into
  // the next tick the frame is (0 to 1), to draw between ticks. `s.prev` is
  // the position at the last tick's start.
  function advance(s, frameMs, input, env) {
    s.acc = Math.min((s.acc || 0) + frameMs, 250);
    let n = 0;
    while (s.acc >= C.TICK * 1000) {
      s.prev = s.p.slice();
      step(s, input(s), env);
      s.acc -= C.TICK * 1000;
      n++;
    }
    return { ticks: n, alpha: s.acc / (C.TICK * 1000) };
  }

  // Another body (the clone, to the player) as the world sees it: whether a
  // hull of `height` standing at feet `p` overlaps `other` ({ pos: its feet,
  // top: its height above them }, or null for none). Both are upright
  // cylinders of BODY_RADIUS, so their centres stay 2 × BODY_RADIUS apart;
  // the axis-at-a-time move slides around it. For `env.hits`; nothing above
  // changes.
  const BODY_RADIUS = 0.25;
  function blocks(p, height, other) {
    if (!other) return false;
    const dx = p[0] - other.pos[0], dz = p[2] - other.pos[2], r = 2 * BODY_RADIUS;
    if (dx * dx + dz * dz >= r * r) return false;
    return p[1] < other.pos[1] + other.top && p[1] + height > other.pos[1];
  }

  // (solid bodies, slice 1) Every body solid to every other, both ways, by
  // one rule for all (the player, the clone, the extra fighters, the
  // deathmatch's others). Each is an upright cylinder: feet `p` (moved in
  // place), radius `r`, height `h` (m). Two that overlap are parted along
  // the line between them, each giving by the other's heft over both
  // (`heft`, below: a heavy, well-footed body barely gives, a slight one on
  // ice gives nearly all; equals give alike, so two walking into each other
  // stall). A body this page does not move (`moves` false: another page's)
  // gives nothing; a body whose way back is blocked by the place (`fits(p)`
  // false) gives nothing either, and the other takes it all. `was`: its
  // feet when last parted (or null): a body that has passed the other's
  // middle since is put back on the side it came from (a dash never goes
  // through), and an overlap the bodies already had then (a spawn, a
  // teleport: one moved more than `jump` m in a frame) is eased apart at `ease` m/s,
  // not at once. `heft` may be a function (worked out only when needed).
  const EASE = 1.5, PART_JUMP = 4; // (m: past a frame's longest dash, 250 ms at 12.5 m/s)
  // the least distance from the origin of the segment (x0, z0)–(x1, z1)
  const near = (x0, z0, x1, z1) => {
    const ex = x1 - x0, ez = z1 - z0, l2 = ex * ex + ez * ez;
    const t = l2 > 0 ? Math.max(0, Math.min(1, -(x0 * ex + z0 * ez) / l2)) : 0;
    return Math.hypot(x0 + ex * t, z0 + ez * t);
  };
  function part(list, dt, o = {}) {
    const ease = Number.isFinite(o.ease) ? o.ease : EASE, jump = Number.isFinite(o.jump) ? o.jump : PART_JUMP;
    const S = (b) => { if (typeof b.heft === "function") b.heft = b.heft(); return Math.max(1e-6, Number(b.heft) || 0); };
    const steady = (b) => !!b.was && Math.hypot(b.p[0] - b.was[0], b.p[2] - b.was[2]) < jump;
    let moved = false;
    for (let pass = 0; pass < 4; pass++) {
      let any = false;
      for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
        const a = list[i], b = list[j];
        if (!(a.p[1] < b.p[1] + b.h && a.p[1] + a.h > b.p[1])) continue;
        const R = a.r + b.r, dx = b.p[0] - a.p[0], dz = b.p[2] - a.p[2], d = Math.hypot(dx, dz);
        const known = steady(a) && steady(b);
        const wx = known ? b.was[0] - a.was[0] : 0, wz = known ? b.was[2] - a.was[2] : 0, w = Math.hypot(wx, wz);
        // (crossed: one went through the other's middle since, even clean
        // through in one long frame: back the way it came)
        const crossed = w > 1e-6 && (d < 1e-6 || wx * dx + wz * dz < 0) && near(wx, wz, dx, dz) < R;
        if (!crossed && d >= R - 1e-9) continue;
        let ux, uz;
        if (crossed) { ux = wx / w; uz = wz / w; }
        else if (d > 1e-6) { ux = dx / d; uz = dz / d; }
        else { ux = 1; uz = 0; }
        const depth = R - (dx * ux + dz * uz);
        const before = known ? Math.max(0, R - w) : depth;
        const fix = depth - Math.max(0, before - ease * Math.max(0, dt));
        if (!(fix > 1e-9)) continue;
        const sa = S(a), sb = S(b);
        let ka = a.moves === false ? 0 : sb, kb = b.moves === false ? 0 : sa;
        for (let t = 0; t < 3; t++) {
          const tot = ka + kb;
          if (!(tot > 0)) break;
          const ma = (fix * ka) / tot, mb = (fix * kb) / tot;
          const pa = [a.p[0] - ux * ma, a.p[1], a.p[2] - uz * ma], pb = [b.p[0] + ux * mb, b.p[1], b.p[2] + uz * mb];
          const okA = ka === 0 || !a.fits || a.fits(pa), okB = kb === 0 || !b.fits || b.fits(pb);
          if (okA && okB) {
            a.p[0] = pa[0]; a.p[2] = pa[2]; b.p[0] = pb[0]; b.p[2] = pb[2];
            any = moved = true;
            break;
          }
          if (!okA) ka = 0;
          if (!okB) kb = 0;
        }
      }
      if (!any) break;
    }
    return moved;
  }
  // A body's heft against another's (part's): its mass (kg, the body with
  // all it wears and carries) × its legs' drive (both legs 1, one 0.5, none
  // 0.2; × √(muscle ÷ 1000)) × its footing (Move.grip's hold, 0..1). Guesses.
  function heft(o = {}) {
    const kg = Number(o.kg) > 0 ? Number(o.kg) : DEFAULT_BODY_G / 1000;
    const legs = Number.isFinite(o.legs) ? o.legs : 2, drive = legs >= 2 ? 1 : legs >= 1 ? 0.5 : 0.2;
    const muscle = Number(o.muscle) > 0 ? Number(o.muscle) / 1000 : 1;
    const hold = Number.isFinite(o.footing) ? Math.max(0.05, Math.min(1, o.footing)) : 1;
    return kg * drive * Math.sqrt(muscle) * hold;
  }
  // A body's radius (m) from its build: `radius` (m, the default body's:
  // `body.radius_mm`) × √(its weight ÷ the default body's), held to 0.85..1.2
  // of it (a guess: wider as it is heavier).
  function bodyRadius(weightG, radius = BODY_RADIUS) {
    const k = Number(weightG) > 0 ? Math.sqrt(Number(weightG) / DEFAULT_BODY_G) : 1;
    return radius * Math.max(0.85, Math.min(1.2, k));
  }
  return { unstick, carry, shove, shoveStep, BURDEN, burden, pace, DEFAULT_BODY_G, BODY_BURDEN, LEG_DRIVE, burdened, C, make, step, advance, taps, tapDown, tapUp, eye, applyTuning, blocks, friction, grip, dashSpeed, dashLeft, dashOver, dashExit, BODY_RADIUS, part, heft, bodyRadius };
})();
