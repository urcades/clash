// Sight: which of a body's eyes see, and the murk that ruins the blind side
// of the player's view. Pure functions; the shaders' murk is generated here
// from the same steps `murkAt` evaluates, so the two cannot drift apart.
//
// An eye does not see when its body lacks that eye's capability bit (lost:
// EYE_LEFT 6, EYE_RIGHT 7 of the server's `caps`), when the body is not
// CONSCIOUS (4) or not ALIVE (5), or while it is swollen shut: the server's
// `eyes` frame gives, per body with a row, the milliseconds left on each
// eye's shut (0: open), stored here as a deadline on the caller's clock
// (`nowMs`, performance.now()); over the last `clear_ms` of a shut its
// blindness falls linearly from 1 to 0 (it fades back in). Caps not known
// yet (null) count as seeing.
//
// Knobs are the server's `sight.*` values as main.js stores them (each
// divided by 1000): `*_ms` in SECONDS, `murk_keep` and `outline` as shares,
// `blend_deg` in degrees, `ring_speed` in m/s. DEFAULTS are the seeds so.
//
// The blind side: the vertical plane through the head along the way it
// faces, its normal toward the body's LEFT ([nx, ny, nz, d]: n·p + d > 0 is
// the left). With s the signed distance to it over the horizontal distance
// from the head (the sine of the bearing off the facing, left positive), a
// point's murk is mix(right, left, smoothstep(−sin blend, sin blend, s)).
// The colour drawn there: mix(c, MURK × (1 + keep × (4 lum − 1)), amount),
// a dark, colourless grey keeping a little of the shading; the identity at
// amount 0.
window.Sight = (() => {
  const CONSCIOUS = 4, ALIVE = 5, EYE_BITS = [6, 7];
  const MURK = [0.10, 0.105, 0.115];
  const DEG = Math.PI / 180;
  const DEFAULTS = Object.freeze({
    shut_1_ms: 3, shut_2_ms: 5.5, shut_3_ms: 8, clear_ms: 1, murk_keep: 0.12, blend_deg: 6, ring_speed: 12, outline_ms: 1, outline: 0.7,
    seen_pm: 0.05, dazzle_pm: 0.3, moon_pm: 1, // (weather and light, slice L4: the one sight measure)
  });
  const create = () => ({ shut: new Map() }); // body → { until: [leftMs, rightMs] } (0: open)

  // The `eyes` frame (a Map body → [leftMs, rightMs] left on each shut, as
  // Net decodes it) at `nowMs`: it lists every body with a row, so it
  // replaces what was known. The rows of the bodies in `hold` (a Set;
  // optional) are not applied yet: those bodies keep what they had, and
  // their new rows (null: none) are returned, body → row, for `release`
  // (the clone's wait for its blow to be shown, as its caps do). Their
  // deadlines are counted from now all the same.
  function onEyes(state, lines, nowMs, hold = null) {
    const row = (ms) => ({ until: ms.map((left) => (left > 0 ? nowMs + left : 0)) });
    const held = new Map(), kept = new Map();
    if (hold) for (const body of hold) {
      held.set(body, lines.has(body) ? row(lines.get(body)) : null);
      if (state.shut.has(body)) kept.set(body, state.shut.get(body));
    }
    state.shut.clear();
    for (const [body, ms] of lines) if (!held.has(body)) state.shut.set(body, row(ms));
    for (const [body, r] of kept) state.shut.set(body, r);
    return held;
  }

  // Applies the rows `onEyes` held back (`held`; null: none).
  function release(state, held) {
    if (!held) return;
    for (const [body, r] of held) {
      if (r) state.shut.set(body, r);
      else state.shut.delete(body);
    }
  }

  // A reset: no eye is shut (the server's frame confirms it).
  function clear(state) {
    state.shut.clear();
  }

  const has = (caps, bit) => caps === null || caps === undefined || ((caps >> bit) & 1) === 1;
  const untilOf = (state, body, eye) => {
    const row = state.shut.get(body);
    return row ? row.until[eye] : 0;
  };

  // How blind body's eye (0 left, 1 right) is at nowMs: 0..1.
  function blind(state, body, caps, eye, nowMs, knobs = DEFAULTS) {
    if (!has(caps, EYE_BITS[eye]) || !has(caps, CONSCIOUS) || !has(caps, ALIVE)) return 1;
    const left = (untilOf(state, body, eye) - nowMs) / 1000; // seconds
    if (!(left > 0)) return 0;
    const clearS = knobs.clear_ms;
    return clearS > 0 && left < clearS ? left / clearS : 1;
  }

  // What is wrong with body's eye: "lost" (it lacks the bit; that wins),
  // "shut" (before its deadline) or "fine".
  function status(state, body, caps, eye, nowMs) {
    if (!has(caps, EYE_BITS[eye])) return "lost";
    return untilOf(state, body, eye) > nowMs ? "shut" : "fine";
  }

  // The plane through `pivot`, vertical, whose normal is the horizontal
  // `left` (normalised; null when it is too close to vertical).
  function planeOf(left, pivot) {
    const h = Math.hypot(left[0], left[2]);
    if (!(h > 1e-6)) return null;
    const nx = left[0] / h, nz = left[2] / h;
    return [nx, 0, nz, -(nx * pivot[0] + nz * pivot[2])];
  }

  // The blind side's plane from a head bone's matrix (column-major, at
  // offset `at`: columns left, up, front, pivot): its left flattened, or,
  // were that vertical, the left of its front flattened (up × front).
  function plane(m, at = 0) {
    const pivot = [m[at + 12], m[at + 13], m[at + 14]];
    return planeOf([m[at], m[at + 1], m[at + 2]], pivot) || planeOf([m[at + 10], 0, -m[at + 8]], pivot) || [1, 0, 0, -pivot[0]];
  }

  // First person: the plane through the eye along the camera's yaw (facing
  // [−sin yaw, 0, −cos yaw], its left [−cos yaw, 0, sin yaw]); the camera's
  // forward and up lie in it, so its edge is the screen's centre line.
  function viewPlane(eye, yaw) {
    return planeOf([-Math.cos(yaw), 0, Math.sin(yaw)], eye);
  }

  // The murk's steps, GLSL and JavaScript alike (`p` the world point; the
  // uniforms read as objects with x, y, z, w here).
  const STEPS = [
    ["sd", "uBlindPlane.x * p.x + uBlindPlane.y * p.y + uBlindPlane.z * p.z + uBlindPlane.w"],
    ["dx", "p.x - uBlindHead.x"],
    ["dz", "p.z - uBlindHead.z"],
    ["s", "sd / max(sqrt(dx * dx + dz * dz), 1e-4)"],
    ["w", "smoothstep(-uBlindBlend, uBlindBlend, s)"],
    ["a", "mix(uBlind.y, uBlind.x, w)"],
  ];
  const FROM_SIDE = 4; // `amount` starts at "w", given s

  // The fragment shaders' part: the uniforms, `murkAmount(p)`,
  // `murkSeen(p)` (1 − the amount; exactly 1 where it is 0) and
  // `murked(c, p)` (c itself where it is 0).
  const GLSL = `uniform highp vec4 uBlindPlane; // the blind side's plane: n·p + d > 0 is the left
uniform highp vec2 uBlind; // how blind: left, right (0, 0: the murk adds nothing)
uniform highp vec3 uBlindHead; // the head (or the first-person eye)
uniform highp float uBlindBlend; // the soft edge: the sine of its half-width
uniform highp vec4 uMurk; // the murk's colour, and the share of the shading it keeps
highp float murkAmount(highp vec3 p) {
${STEPS.map(([n, e]) => `  highp float ${n} = ${e};`).join("\n")}
  return a;
}
highp float murkSeen(highp vec3 p) { // what is left to see: 1 exactly where there is no murk
  highp float a = murkAmount(p);
  return a > 0.0 ? 1.0 - a : 1.0;
}
vec3 murked(vec3 c, highp vec3 p) {
  highp float a = murkAmount(p);
  if (!(a > 0.0)) return c;
  float lum = dot(c, vec3(0.299, 0.587, 0.114));
  return mix(c, uMurk.rgb * (1.0 + uMurk.a * (lum * 4.0 - 1.0)), a);
}
`;

  const lib = {
    smoothstep: (e0, e1, x) => {
      const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
      return t * t * (3 - 2 * t);
    },
    mix: (x, y, t) => x * (1 - t) + y * t,
    max: Math.max,
    sqrt: Math.sqrt,
  };
  const body = (steps) => `const { smoothstep, mix, max, sqrt } = lib;\n${steps.map(([n, e]) => `const ${n} = ${e};`).join("\n")}\nreturn a;`;
  const evalAll = new Function("lib", "uBlindPlane", "uBlind", "uBlindHead", "uBlindBlend", "p", body(STEPS));
  const evalSide = new Function("lib", "uBlind", "uBlindBlend", "s", body(STEPS.slice(FROM_SIDE)));

  // The sine of the soft edge's half-width, never 0 (smoothstep needs two edges).
  const blendSine = (deg) => Math.max(1e-4, Math.sin(Math.max(0, deg) * DEG));

  // The murk at bearing sine `side` (left positive) for those blindnesses
  // and a soft edge `blendDeg` degrees: the shaders' arithmetic.
  function amount(side, blindLeft, blindRight, blendDeg) {
    return evalSide(lib, { x: blindLeft, y: blindRight }, blendSine(blendDeg), side);
  }

  // What the renderer is given for body's view (`frame.blind`) with `side`
  // its blind side's plane (`plane` or `viewPlane`) and `head` where the
  // edge pivots: { plane, head, left, right, blend (sine), keep }, or null
  // while both eyes see (then nothing is murked).
  function frame(state, body, caps, nowMs, knobs, side, head) {
    const left = blind(state, body, caps, 0, nowMs, knobs), right = blind(state, body, caps, 1, nowMs, knobs);
    if (!(left > 0 || right > 0)) return null;
    return { plane: side, head, left, right, blend: blendSine(knobs.blend_deg), keep: knobs.murk_keep };
  }

  // The murk at world point p for `frame`'s blind (null: 0).
  function murkAt(b, p) {
    if (!b) return 0;
    const [x, y, z, w] = b.plane;
    return evalAll(lib, { x, y, z, w }, { x: b.left, y: b.right }, { x: b.head[0], y: b.head[1], z: b.head[2] }, b.blend, { x: p[0], y: p[1], z: p[2] });
  }

  // The colour rgb (0..1) murked by `a` with `keep` (the shaders' `murked`).
  function murkColor(rgb, a, keep) {
    if (!(a > 0)) return rgb.slice();
    const lum = 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2], k = 1 + keep * (lum * 4 - 1);
    return rgb.map((c, i) => c * (1 - a) + MURK[i] * k * a);
  }

  // ---- (weather and light, slice L4) darkness and sight: the one measure ----
  // What an eye sees of a thing is the light on it against the air between
  // and the eye's own state, one share (0..1):
  //   clear (the eye: 1 − its blindness, Sight.blind, the better eye's)
  //   × through (the air: Air.through, fog, falling rain and snow, smoke)
  //   × exp(−σ_dark × d): darkness hides as fog does, its σ growing as the
  //     light on the thing falls under FULL: DARK_SIGMA × (FULL / L − 1)
  //     (none at or over FULL). FULL is LIGHT_FULL for an eye used to the
  //     night, less by day (`adapted`: a clear day hides nothing by darkness).
  // A thing is seen when the share is at least `seen_pm` (5 %: as Air's
  // farSeen, 3 / σ). The light on a thing (`lightOn`): the sun or the moon
  // (Sky.at's key light, 0 in its shadow), the sky's ambient (less under a
  // roof), the flames near it by distance (as the renderer's fall-off).
  // Moonlight and starlight count × `moon_pm`; a viewer carrying a light
  // (a lit torch, or aflame) sees what is lit less: × (1 − `dazzle_pm`).
  // Ranges with the defaults (open sky, the moon up): moonlit about 15 m,
  // in the moon's shadow about 6 m, under a roof at night about 2.5 m;
  // a torch-lit body is seen as by day.
  const LIGHT_FULL = 0.5; // the light on a thing (luminance) at which darkness hides nothing (a clear day's is about 0.75)
  const DARK_SIGMA = 0.086; // 1/m: darkness's σ at half LIGHT_FULL
  const LIGHT_LEAST = 0.005; // the light no darkness is darker than (σ stays finite)
  const SKY_SHARE = 0.5; // the ambient's share a body takes (its faces turned every way: half the sky's, half the ground's)
  const KEY_SHARE = 0.5; // the sun's or the moon's share a body takes (half its faces turned to it)
  const ROOF_SHARE = 0.5; // the ambient left under a roof (light come in from round about)
  const FLAME_FALL = 0.25; // 1/m²: as the renderer's (Render's FLAME_FALL): 1 / (1 + d² × this), to nothing at the reach
  // (fix 5, 2026-12-09) firelight stands out against the night: a flame's
  // light counts this many times in the measure (the renderer's darkness
  // reads the same), so a torch-lit wall is not lost from across the ring
  const FLAME_SEEN = 2;
  const lum = (c) => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];

  // The light on world point p (luminance): `light` Sky.at's (null: a plain
  // day), `flames` FireLight.gather's, `keyLit` (0..1: not in the key
  // light's shadow), `roofed` (0..1: something over it), knobs (moon_pm).
  function lightOn(light, flames, p, keyLit = 1, roofed = 0, knobs = DEFAULTS) {
    let L = 0;
    if (!light) L = 1;
    else {
      const sunY = light.sun ? light.sun[1] : 1;
      const moon = Number.isFinite(knobs.moon_pm) ? Math.max(0, knobs.moon_pm) : 1;
      const night = Math.max(0, Math.min(1, -sunY / 0.12)); // (the ambient: starlight once the sun is well down)
      const amb = (SKY_SHARE * lum(light.sky) + (1 - SKY_SHARE) * lum(light.ground)) * (1 - (1 - ROOF_SHARE) * roofed);
      L += amb * (1 + (moon - 1) * night);
      L += KEY_SHARE * lum(light.color) * Math.max(0, Math.min(1, keyLit)) * (sunY > 0 ? 1 : moon);
    }
    for (const f of flames || []) {
      const d2 = (p[0] - f.p[0]) ** 2 + (p[1] - f.p[1]) ** 2 + (p[2] - f.p[2]) ** 2, r2 = f.reach * f.reach;
      if (!(d2 < r2)) continue;
      const x = 1 - d2 / r2;
      L += FLAME_SEEN * lum(f.color) * x * x / (1 + d2 * FLAME_FALL);
    }
    return L;
  }
  // The light at which darkness hides nothing, for the eye adapted to the
  // open sky's light (`light` Sky.at's; null: a plain day): LIGHT_FULL at
  // night and twilight, less by day, so that by day a shadow or a roof
  // hides nothing (the eye is used to the day), at night they do.
  const NIGHT_WORLD = 0.35; // the open sky's light (ambient + the sun or the moon, luminance) at or under which the eye is wholly night-adapted
  function adapted(light) {
    if (!light) return LIGHT_FULL * NIGHT_WORLD;
    const world = lum(light.sky) + lum(light.color);
    return LIGHT_FULL * Math.min(1, NIGHT_WORLD / Math.max(world, 1e-3));
  }
  // darkness's σ (1/m) for a thing in light L, seen by an eye dazzled or
  // not, adapted to `full` (adapted's; LIGHT_FULL when not given)
  function darkSigma(L, dazzled, knobs = DEFAULTS, full = LIGHT_FULL) {
    const l = Math.max(LIGHT_LEAST, L * (dazzled ? 1 - Math.max(0, Math.min(1, knobs.dazzle_pm || 0)) : 1));
    return l >= full ? 0 : DARK_SIGMA * (full / l - 1);
  }
  // The share of a thing seen: { clear (0..1, the eye), through (0..1, the
  // air), light (on the thing), d (m), dazzled, full (adapted's) }.
  function seen(o, knobs = DEFAULTS) {
    const clear = o.clear === undefined ? 1 : Math.max(0, Math.min(1, o.clear));
    const through = o.through === undefined ? 1 : o.through;
    return clear * through * Math.exp(-darkSigma(o.light === undefined ? 1 : o.light, !!o.dazzled, knobs, o.full === undefined ? LIGHT_FULL : o.full) * Math.max(0, o.d || 0));
  }
  // whether a share is enough to see by
  const sees = (share, knobs = DEFAULTS) => share >= (Number.isFinite(knobs.seen_pm) ? knobs.seen_pm : DEFAULTS.seen_pm);
  // the eye's part of the measure: the better eye's clarity (eyes { left, right }: Sight.blind's)
  const clearOf = (eyes) => (eyes ? 1 - Math.min(eyes.left, eyes.right) : 1);

  return { DEFAULTS, MURK, STEPS, GLSL, create, onEyes, release, clear, blind, status, plane, viewPlane, amount, frame, murkAt, murkColor, lightOn, adapted, darkSigma, seen, sees, clearOf, LIGHT_FULL, DARK_SIGMA, FLAME_FALL, FLAME_SEEN };
})();
