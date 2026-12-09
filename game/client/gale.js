// Weather, slice 4: the wind (docs/superpowers/specs/2026-12-08-weather-design.md,
// section 8), the browser's side. Named the gale (`gale.*` knobs) because
// `Wind` and `wind.*` are a body's breath. The wind's strength, the
// bearing it blows toward and its gustiness are the grid's (Grid.windOf:
// the server's `wind` changes, the same for every page); its gusts and its
// slow wander are worked out here from the grid's time (Grid.timeOf: the
// server's step), so every page, and both bodies, feel the same gust at
// the same moment. What it does here: its speed and way at a point
// (sheltered in the lee of what stands upwind, by the sky map, and under
// a roof), the nudge a strong gust gives a body, the share of a noise it
// masks, how far smoke and flames lean, how far falling rain and snow
// have been carried. One rule for both bodies. The drifts are the grid's
// (Grid.driftOf).
//
//   Gale.DEFAULTS, Gale.knob(k, key, value) → whether it was one (`gale.*`
//     read by the browser: speed_mm_s, nudge_mm_s, nudge_pm, mask_pm)
//   Gale.make() → W
//   Gale.frame(W, wind, t, dt, k) → W: `wind` Grid.windOf's, `t` the grid's
//     time (s, or null), `dt` the frame (s). W.share (0..1, eased strength),
//     W.gust (the gust's factor now), W.v ([x, z] m/s: the wind in the open
//     now), W.speed (m/s), W.dir ([x, z] unit), W.carried ([x, z] m: how far
//     the wind has carried what falls, summed)
//   Gale.gustAt(t, gust) → the gust's factor at time t (s): 1 calm, more
//     in a gust, less in a lull
//   Gale.keep(W, map, p) → 0..1: the share of the open wind at p (m) (the
//     lee of a top upwind, a roof over it)
//   Gale.at(W, map, p) → [x, y, z] m/s: the wind at p
//   Gale.nudge(W, map, p, kg, k) → [x, z] m/s: the drift a gust over
//     nudge_mm_s gives a body of `kg` standing at p (its feet), carried as
//     a current is (Move's and Nav's), less for a heavier body
//   Gale.mask(W, keep, k) → the share of a noise's reach the wind takes at
//     an ear that keeps `keep` of it (the clone's ears)
//   Gale.lean(W, keep) → [x, z] m a metre up: how far a plume of smoke
//     leans (Air.setLean), and Gale.flameLean(W) a flame's
window.Gale = (() => {
  const DEFAULTS = Object.freeze({ speed: 14, nudgeAt: 11, nudge: 0.04, mask: 0.45 });
  const KEYS = {
    "gale.speed_mm_s": ["speed", (v) => Math.max(0, v / 1e6)],
    "gale.nudge_mm_s": ["nudgeAt", (v) => Math.max(0, v / 1e6)],
    "gale.nudge_pm": ["nudge", (v) => Math.max(0, Math.min(1, v / 1e6))],
    "gale.mask_pm": ["mask", (v) => Math.max(0, Math.min(1, v / 1e6))],
  };
  function knob(k, key, value) {
    if (!Object.hasOwn(KEYS, key)) return false;
    const v = Number(value);
    if (Number.isFinite(v)) k[KEYS[key][0]] = KEYS[key][1](v);
    return true;
  }
  // (feel, not rules) how fast the felt strength and bearing follow the
  // grid's (s); the gusts' knots (s apart) and their reach (the factor
  // runs from 1 − LULL × gustiness to 1 + RISE × gustiness); the bearing's
  // slow wander (rad, its period in s) and a gust's own swing (rad); the
  // points looked at upwind for shelter (m) and how far a top's lee
  // reaches (× its height over the point); what a roof over a point leaves
  // of the wind; a default body's weight (kg); a plume's rise (m/s) and the
  // most it leans (m a metre); a flame's lean a m/s (m a metre) and most
  const EASE_S = 3, KNOT_S = 1.7, LULL = 0.4, RISE = 0.8, WANDER = 0.3, WANDER_S = 47, SWING = 0.12;
  const LOOKS = [0.4, 0.9, 1.6, 2.6, 4, 6], LEE = 6, ROOF_KEEP = 0.12, ROOF_OVER = 0.3, REF_KG = 76.7;
  const RISE_MS = 1.5, LEAN_MOST = 3, FLAME_LEAN = 0.05, FLAME_MOST = 0.9;

  function make() {
    return { pm: 0, share: 0, gustPm: 0, angle: 0, bearing: 0, gust: 1, v: [0, 0], speed: 0, dir: [1, 0], carried: [0, 0], t: 0 };
  }
  // the grid's mix (grid.js's), for the knots' draws
  function mix(h, v) {
    let x = (h ^ Math.imul(v >>> 0, 0x9e3779b1)) >>> 0;
    x = Math.imul(x ^ (x >>> 15), 0x85ebca6b) >>> 0;
    return (x ^ (x >>> 13)) >>> 0;
  }
  const draw = (n, seed) => mix(seed, n | 0) / 4294967296;
  // a smooth noise through draws at whole knots (0..1)
  function smooth(x, seed) {
    const n = Math.floor(x), f = x - n, s = f * f * (3 - 2 * f);
    return draw(n, seed) * (1 - s) + draw(n + 1, seed) * s;
  }
  function gustAt(t, gust) {
    if (!Number.isFinite(t)) return 1;
    const g = Math.max(0, Math.min(1, gust));
    // mostly mild, now and then a strong one (the draw squared), and a
    // quicker flutter in it
    const big = smooth(t / KNOT_S, 0x6a57), flutter = smooth(t / (KNOT_S * 0.27), 0x1f3b) - 0.5;
    return Math.max(0.2, 1 + g * (-LULL + (LULL + RISE) * big * big + 0.25 * flutter));
  }
  function frame(W, wind, t, dt, k = DEFAULTS) {
    const d = Math.max(0, Math.min(0.25, Number(dt) || 0));
    const w = wind || { pm: 0, dir: 0, gust: 0 };
    W.pm = Math.max(0, Math.min(1000, w.pm | 0));
    W.gustPm = Math.max(0, Math.min(1000, w.gust | 0));
    const want = W.pm / 1000, toward = ((w.dir || 0) * Math.PI) / 180;
    W.share += (want - W.share) * Math.min(1, d / EASE_S);
    if (Math.abs(want - W.share) < 1e-3) W.share = want;
    // (the bearing turns the short way round)
    let turn = toward - W.angle;
    turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    W.angle = W.share > 0.002 ? W.angle + turn * Math.min(1, d / EASE_S) : toward;
    W.t = Number.isFinite(t) ? t : W.t + d;
    W.gust = gustAt(W.t, W.gustPm / 1000);
    W.bearing = W.angle + WANDER * (smooth(W.t / WANDER_S, 0x2c11) * 2 - 1) + SWING * (W.gust - 1);
    W.dir = [Math.cos(W.bearing), Math.sin(W.bearing)];
    W.speed = W.share * k.speed * W.gust;
    W.v = [W.dir[0] * W.speed, W.dir[1] * W.speed];
    W.carried[0] = (W.carried[0] + W.v[0] * d) % 1000;
    W.carried[1] = (W.carried[1] + W.v[1] * d) % 1000;
    return W;
  }
  function keep(W, map, p) {
    if (!map || !(W.speed > 0) || !p) return 1;
    const S = window.Sky;
    if (!S) return 1;
    const own = S.topAt(map, p[0], p[2]);
    let kept = own > p[1] + ROOF_OVER ? ROOF_KEEP : 1, lee = 0;
    for (const d of LOOKS) {
      const top = S.topAt(map, p[0] - W.dir[0] * d, p[2] - W.dir[1] * d), h = top - p[1];
      if (h > 0.05) lee = Math.max(lee, Math.max(0, Math.min(1, 1 - d / (LEE * h))));
    }
    return kept * (1 - 0.9 * lee);
  }
  function at(W, map, p) {
    if (!(W.speed > 0)) return [0, 0, 0];
    const k = keep(W, map, p);
    return [W.v[0] * k, 0, W.v[1] * k];
  }
  function nudge(W, map, p, kg, k = DEFAULTS) {
    if (!(W.speed > k.nudgeAt) || !(k.nudge > 0) || !p) return [0, 0];
    const chest = [p[0], p[1] + 1.2, p[2]], sp = W.speed * keep(W, map, chest);
    if (sp <= k.nudgeAt) return [0, 0];
    const light = Math.max(0.5, Math.min(2.5, REF_KG / Math.max(5, Number(kg) || REF_KG)));
    const v = (sp - k.nudgeAt) * k.nudge * light;
    return [W.dir[0] * v, W.dir[1] * v];
  }
  const mask = (W, kept, k = DEFAULTS) => k.mask * Math.min(1, (W.speed * Math.max(0, Math.min(1, kept))) / Math.max(1, k.speed * 1.2));
  function lean(W, kept = 1) {
    const f = Math.max(0, Math.min(1, kept)) / RISE_MS, l = Math.min(LEAN_MOST, W.speed * f);
    return [W.dir[0] * l, W.dir[1] * l];
  }
  function flameLean(W, kept = 1) {
    const l = Math.min(FLAME_MOST, W.speed * Math.max(0, Math.min(1, kept)) * FLAME_LEAN);
    return [W.dir[0] * l, W.dir[1] * l];
  }

  return { DEFAULTS, knob, make, frame, gustAt, keep, at, nudge, mask, lean, flameLean };
})();
