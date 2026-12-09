// Weather, slice 3: snow (docs/superpowers/specs/2026-12-08-weather-design.md,
// section 7), the browser's side. The snowfall's strength and the snow that
// lies are the grid's (Grid.snowOf, Grid.fallenOf, Grid.snowAt: the
// server's `snow` changes and its integer rules, the same for every page).
// This keeps what the page makes of it: the strength as drawn (eased), what
// the snow under feet does to a step, and the lines that deform it (feet,
// a body lying in it, a blow into it), sent to the server, which applies
// them to the grid for every page. One rule for both bodies.
//
//   Snow.DEFAULTS, Snow.knob(k, key, value) → whether it was one (`snow.*`
//     read by the browser: sight_m, mask_pm, shin_mm, slow_pm)
//   Snow.make() → S
//   Snow.frame(S, pm, dt) → S: the strength (per mille) now; `S.share` eases
//   Snow.sigma(S, k) → the falling snow's σ (1/m, Air.setFalling): at full
//     strength the air is seen through to about `sight_m`
//   Snow.overcast(S) → 0..1: the sky's cloud (Sky.at's weather.overcast)
//   Snow.underFoot(at, k) → { drag, packed } for Move's and Nav's step
//     (`at`: Grid.snowAt's, or null): its loose snow slows the stride (to
//     1 − slow_pm at shin depth and over), packed snow holds the feet less
//     (Move.grip's `packed`: its share of the depth)
//   Snow.mask(S, at, k) → the share of a noise's reach the snow takes (the
//     clone's ears): the snowfall's hush and the snow lying at the ear
//   Snow.foot(S, id, n, p, dir) → a `snowpress` line for foot n of body id
//     landing at p (m), the stride's way `dir` ([x, z]), or null
//   Snow.lying(S, id, from, to, now) → a `snowpress` line for a body lying
//     from `from` (its feet) to `to` (its head), each m, when it has moved
//     since its last print (a furrow as it is dragged), or null
//   Snow.blow(S, id, at, dir, speed, blunt, now) → a `snowdig` line for a
//     weapon meeting the snow at `at` (m) going `dir` ([x, z]) at `speed`
//     m/s, or null (a bite every BLOW_GAP_MS a body)
//   Snow.facts(at) → { snow, packed } for a footfall's sound (m, 0..1)
window.Snow = (() => {
  const DEFAULTS = Object.freeze({ sight_m: 25, mask: 0.4, shin: 0.4, slow: 0.45 });
  const KEYS = {
    "snow.sight_m": ["sight_m", (v) => Math.max(1, v / 1000)],
    "snow.mask_pm": ["mask", (v) => Math.max(0, Math.min(1, v / 1e6))],
    "snow.shin_mm": ["shin", (v) => Math.max(0.01, v / 1e6)],
    "snow.slow_pm": ["slow", (v) => Math.max(0, Math.min(0.95, v / 1e6))],
  };
  function knob(k, key, value) {
    if (!Object.hasOwn(KEYS, key)) return false;
    const v = Number(value);
    if (Number.isFinite(v)) k[KEYS[key][0]] = KEYS[key][1](v);
    return true;
  }
  // (rendering and feel, not rules) how fast the drawn strength follows
  // the grid's (s); a foot's print (half its length and width, mm); a lying
  // body's (half its width, mm; m past its ends), and how far it moves
  // before it prints again (m); the snow a blow bites (its radius, mm, by
  // a blade or a blunt head) and the least speed that bites (m/s); the
  // least time between one body's bites (ms); the snow lying at the ear
  // that hushes all it can (m)
  const EASE_S = 4, FOOT_HL = 140, FOOT_HW = 60, BODY_HW = 220, BODY_PAST = 0.15, BODY_MOVE = 0.12;
  const BITE_BLADE = 70, BITE_BLUNT = 120, BITE_SPEED = 1.5, BLOW_GAP_MS = 120, HUSH_DEPTH = 0.2;

  function make() {
    return { pm: 0, share: 0, prints: new Map(), bites: new Map() };
  }
  function frame(S, pm, dt) {
    const t = Math.max(0, Math.min(0.25, Number(dt) || 0));
    S.pm = Math.max(0, Math.min(1000, Number(pm) || 0));
    const want = S.pm / 1000;
    S.share += (want - S.share) * Math.min(1, t / EASE_S);
    if (Math.abs(want - S.share) < 1e-3) S.share = want;
    return S;
  }
  const sigma = (S, k = DEFAULTS) => (S.share > 0 ? (S.share * 3) / k.sight_m : 0);
  const overcast = (S) => (S.share > 0 ? Math.min(1, 0.55 + 0.5 * Math.sqrt(S.share)) * Math.min(1, S.share * 8) : 0);
  function underFoot(at, k = DEFAULTS) {
    if (!at || !(at.depth > 0)) return { drag: 1, packed: 0 };
    return { drag: 1 - k.slow * Math.min(1, at.loose / k.shin), packed: Math.min(1, at.packed / at.depth) };
  }
  function mask(S, at, k = DEFAULTS) {
    const lying = at ? Math.min(1, at.depth / HUSH_DEPTH) : 0;
    return k.mask * Math.min(1, 0.6 * S.share + 0.6 * lying);
  }
  const mm = (v) => Math.round(v * 1000);
  const unit = (d) => {
    const n = Math.hypot(d[0], d[1]);
    return n > 1e-6 ? [Math.round((d[0] / n) * 1000), Math.round((d[1] / n) * 1000)] : [1000, 0];
  };
  function foot(S, id, n, p, dir) {
    if (!p) return null;
    S.prints.set(`${id}:${n}`, p.slice());
    const u = unit(dir || [1, 0]);
    return `snowpress ${mm(p[0])} ${mm(p[1])} ${mm(p[2])} ${u[0]} ${u[1]} ${FOOT_HL} ${FOOT_HW}`;
  }
  function lying(S, id, from, to, now) {
    if (!from || !to) return null;
    const key = `${id}:body`, was = S.prints.get(key);
    const mid = [(from[0] + to[0]) / 2, Math.min(from[1], to[1]), (from[2] + to[2]) / 2];
    if (was && Math.hypot(mid[0] - was[0], mid[2] - was[2]) < BODY_MOVE && now - was[3] < 4000) return null;
    S.prints.set(key, [mid[0], mid[1], mid[2], now]);
    const len = Math.hypot(to[0] - from[0], to[2] - from[2]), u = unit([to[0] - from[0], to[2] - from[2]]);
    const hl = Math.max(200, Math.min(1200, mm(len / 2 + BODY_PAST)));
    return `snowpress ${mm(mid[0])} ${mm(mid[1])} ${mm(mid[2])} ${u[0]} ${u[1]} ${hl} ${BODY_HW}`;
  }
  function blow(S, id, at, dir, speed, blunt, now) {
    if (!at || !(speed >= BITE_SPEED)) return null;
    if (now - (S.bites.get(id) ?? -Infinity) < BLOW_GAP_MS) return null;
    S.bites.set(id, now);
    const u = unit(dir || [1, 0]), pm = Math.max(100, Math.min(1000, Math.round((speed / 8) * 1000)));
    return `snowdig ${mm(at[0])} ${mm(at[1])} ${mm(at[2])} ${blunt ? BITE_BLUNT : BITE_BLADE} ${u[0]} ${u[1]} ${pm}`;
  }
  const facts = (at) => (at && at.depth > 0 ? { snow: at.depth, packed: Math.min(1, at.packed / at.depth) } : { snow: 0, packed: 0 });

  return { DEFAULTS, knob, make, frame, sigma, overcast, underFoot, mask, foot, lying, blow, facts };
})();
