// Weather, slice 5: the fog (docs/superpowers/specs/2026-12-08-weather-design.md,
// section 8), the browser's side. The fog's density is the grid's
// (Grid.fogOf: the server's `fog` changes, the same for every page); how it
// lies is worked out here from the grid's time (Grid.timeOf) and its wind
// (Grid.windOf), so every page, and both bodies, see the same banks in the
// same places: thickest over the place's low ground (hollows, the stream's
// bed) and thinning upward, a few banks drifting through with the wind
// (and slowly in a calm), all of it thinned by a strong wind. The air
// (Air.setFogShape) is the one measure: the renderer's light in the air
// and fading, and Air.through (sight, both bodies) read the same field.
// Pure.
//
//   Fog.DEFAULTS, Fog.knob(k, key, value) → whether it was one (`fog.*`
//     read by the browser: tall_mm, aloft_pm, bank_pm, drift_pm, thin_pm,
//     damp_pm)
//   Fog.make() → F
//   Fog.place(F, b) → F: the place's extent (its plan's field) and its low
//     ground (where the fog lies thickest: the lower third of its ground)
//   Fog.frame(F, pm, t, wind, dt, k, full) → F: `pm` Grid.fogOf's, `t` the
//     grid's time (s, or null: the page's own), `wind` Grid.windOf's, `full`
//     a full wind's speed (m/s, Gale's). F.share (0..1, eased density),
//     F.thin (what the wind leaves of it), F.banks ([{ x, y, z, rx, ry, w }]:
//     m, w 0..1 its strength now), F.wisp ([x, z] m: how far the drift has
//     carried the fog's grain)
//   Fog.shape(F, k) → the shape for Air.setFogShape (null while none)
//   Fog.amount(F) → the density for Air.setFog (0..1)
//   Fog.damp(F, k) → 0..1: how damp it leaves open ground (Rain.frame's
//     `damp`: the wet ground's grip and sheen)
//   Fog.setDrift(F, on) → F: the test aid: the banks drift (true) or hold
//     where they are (false)
window.Fog = (() => {
  const DEFAULTS = Object.freeze({ tall: 3, aloft: 0.25, bank: 2.5, drift: 0.35, thin: 0.7, damp: 0.4 });
  const KEYS = {
    "fog.tall_mm": ["tall", (v) => Math.max(0.2, v / 1e6)],
    "fog.aloft_pm": ["aloft", (v) => Math.max(0, Math.min(1, v / 1e6))],
    "fog.bank_pm": ["bank", (v) => Math.max(0, v / 1e6)],
    "fog.drift_pm": ["drift", (v) => Math.max(0, v / 1e6)],
    "fog.thin_pm": ["thin", (v) => Math.max(0, Math.min(1, v / 1e6))],
    "fog.damp_pm": ["damp", (v) => Math.max(0, Math.min(1, v / 1e6))],
  };
  function knob(k, key, value) {
    if (!Object.hasOwn(KEYS, key)) return false;
    const v = Number(value);
    if (Number.isFinite(v)) k[KEYS[key][0]] = KEYS[key][1](v);
    return true;
  }
  // (feel, not rules) how fast the density follows the grid's (s); the
  // banks at once; their drift in a calm (m/s, along the wind's bearing);
  // how many of the place's widths a bank crosses in its life, and the
  // shortest and longest life (s); a bank's radius (m: least and the more
  // a bank may have) and its height (m, above its middle: it lies low);
  // the share of the density outside the banks (they add to it)
  const EASE_S = 4, BANKS = 5, CALM_DRIFT = 0.35, CROSS = 1.4, LIFE = [60, 240];
  const WIDE = [5, 7], TALL = [1.4, 2.2], BASE = 0.8;

  const make = () => ({ pm: 0, share: 0, thin: 1, own: 0, held: null, drift: true, box: [-20, -20, 20, 20], y0: 0, banks: [], wisp: [0, 0] });
  // the place's extent and its low ground: the lower third of its ground,
  // looked at on a 12 × 12 lattice
  function place(F, b) {
    const f = b && b.plan && b.plan.field;
    if (!f) return F;
    F.box = [f[0] / 1000, f[2] / 1000, f[3] / 1000, f[5] / 1000];
    const hs = [];
    const P = window.Place;
    if (P && P.groundAt) for (let i = 0; i < 12; i++) for (let j = 0; j < 12; j++) {
      const x = F.box[0] + ((i + 0.5) / 12) * (F.box[2] - F.box[0]), z = F.box[1] + ((j + 0.5) / 12) * (F.box[3] - F.box[1]);
      const g = P.groundAt(b, x, z);
      if (Number.isFinite(g)) hs.push(g);
    }
    hs.sort((a, c) => a - c);
    F.y0 = hs.length ? hs[Math.floor(hs.length / 3)] : 0;
    return F;
  }
  const setDrift = (F, on) => { F.drift = !!on; return F; };
  // a small integer hash → 0..1
  function hash01(a, b, c) {
    let h = Math.imul(a ^ 0x9e3779b1, 0x85ebca6b) ^ Math.imul(b + 0x632be5ab, 0xc2b2ae35) ^ Math.imul(c + 0x27d4eb2f, 0x165667b1);
    h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
    h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
    return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
  }
  function frame(F, pm, t, wind, dt, k = DEFAULTS, full = 14) {
    const d = Math.max(0, Math.min(0.25, Number(dt) || 0));
    F.pm = Math.max(0, Math.min(1000, Number(pm) || 0));
    const want = F.pm / 1000;
    F.share += (want - F.share) * Math.min(1, d / EASE_S);
    if (Math.abs(want - F.share) < 1e-3) F.share = want;
    const w = wind || { pm: 0, dir: 0 }, strength = Math.max(0, Math.min(1, (w.pm || 0) / 1000));
    F.thin = 1 - k.thin * strength;
    // the time the banks are laid by: the grid's (the page's own before
    // it comes); held where they are while the test aid holds them
    F.own += d;
    let tt = Number.isFinite(t) ? t : F.own;
    if (!F.drift) { if (F.held === null) F.held = tt; tt = F.held; } else F.held = null;
    const a = ((w.dir || 0) * Math.PI) / 180, way = [Math.cos(a), Math.sin(a)];
    const speed = CALM_DRIFT + strength * full * k.drift, vel = [way[0] * speed, way[1] * speed];
    const [x0, z0, x1, z1] = F.box, span = Math.max(x1 - x0, z1 - z0, 1);
    const life = Math.max(LIFE[0], Math.min(LIFE[1], (span * CROSS) / speed));
    F.banks = [];
    if (F.share > 0) for (let i = 0; i < BANKS; i++) {
      const ph = tt / life + i / BANKS, c = Math.floor(ph), age = ph - c;
      const u = hash01(i, c, 1), v = hash01(i, c, 2), s = hash01(i, c, 3);
      const mid = [x0 + u * (x1 - x0), z0 + v * (z1 - z0)], go = (age - 0.5) * life;
      const ry = TALL[0] + TALL[1] * s;
      F.banks.push({ x: mid[0] + vel[0] * go, y: F.y0 - 0.2 * ry, z: mid[1] + vel[1] * go, rx: WIDE[0] + WIDE[1] * s, ry, w: Math.pow(Math.sin(Math.PI * age), 0.8) });
    }
    F.wisp = [vel[0] * (tt % 3600), vel[1] * (tt % 3600)];
    return F;
  }
  const amount = (F) => F.share;
  function shape(F, k = DEFAULTS) {
    if (!(F.share > 0)) return null;
    return { y0: F.y0, tall: k.tall, aloft: k.aloft, base: BASE, bank: k.bank, scale: F.thin, banks: F.banks, wisp: F.wisp };
  }
  const damp = (F, k = DEFAULTS) => Math.max(0, Math.min(1, F.share * F.thin * k.damp));

  return { DEFAULTS, knob, make, place, frame, amount, shape, damp, setDrift, BANKS };
})();
