// The sky (weather and light, slice L1): the time of day, the sun and the
// moon, the light's colour and strength, the sky's colours, and the place's
// sky map. Pure functions; the renderer draws what `at` gives (Render's
// `frame.light`), and knows nothing of hours.
//
//   Sky.at(hour, weather) → the light at `hour` (0..24, the place's time;
//     6 sunrise, 12 noon, 18 sunset): {
//       hour, phase ("night", "dawn", "day", "dusk"),
//       sun, moon: unit directions toward each (world, y up),
//       key: the direction toward the light that casts shadows (the sun
//         while it is up, else the moon), color: that light's colour times
//         its strength (rgb, 0 when it is below the horizon),
//       sky, ground: the ambient light from above and from below (rgb),
//       zenith, horizon: the sky's colours overhead and at the horizon,
//       sunColor, moonColor: the discs' colours (0: not drawn), stars (0..1),
//       turn: the stars' turn about the pole (radians) }
//     `weather` (optional; the weather slices' hook): { overcast (0..1:
//     the sky greyed, the sun's light spread into the ambient, its disc
//     and the stars hidden), haze ([r, g, b, amount]: the sky and the
//     ambient mixed toward a colour, fog's white), moon (the moon's
//     brightness, × its own: the `sight.moon_pm` knob; 1 as it was. Its
//     light and, by night, the sky's and the ground's ambient and the
//     sky's colours) }.
//   Sky.phase(hour) → the phase's name.
//   Sky.DEFAULT_HOUR: the hour the page starts at (a day, the sun to one
//     side so its shadows show).
//
// The sky map (for the ambient light, and later the grid's open sky): per
// CELL (m) column of the place, the highest top of any block in it (m;
// −Infinity over nothing, stored as LOW). A point below its column's top
// has something over it (a roof, the gallery, an arch); the tops round a
// point say how much of the sky it sees.
//   Sky.map(built) → { x0, z0, cell, w, d, top (Float32Array, w × d, row
//     by z), version }
//   Sky.touch(map, built, box, patches?) → whether a column changed: the columns
//     under box ([x0, z0, x1, z1], m) worked out again (a block broke,
//     fell or opened), version bumped when one did. Appends the affected
//     texture rectangle to patches, if supplied, on each version change.
//   Sky.topAt(map, x, z) → the column's top (m; LOW outside or over nothing).
window.Sky = (() => {
  const DEFAULT_HOUR = 10;
  const TILT = 0.5; // radians the sun's path leans from overhead (noon ~61° up)
  const MOON_TILT = 0.62; // the moon's path, a little further over
  const CELL = 0.25; // m: the sky map's columns
  const MOST = 2048; // the most columns a side (a bigger field's are coarser)
  const LOW = -100; // m: a column with nothing in it
  const GONE = 4; // Place.GONE

  const clamp01 = (x) => Math.max(0, Math.min(1, x));
  const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];

  // Colours, keyed by the sun's height (its direction's y): the light of a
  // clear day, a low sun (golden), twilight and the night.
  const DAY = { zenith: [0.30, 0.50, 0.82], horizon: [0.66, 0.77, 0.88], sky: [0.50, 0.54, 0.60], ground: [0.37, 0.35, 0.32], sun: [1.0, 0.95, 0.86], strength: 0.62 };
  const LOW_SUN = { zenith: [0.34, 0.45, 0.70], horizon: [0.96, 0.66, 0.42], sky: [0.42, 0.40, 0.45], ground: [0.30, 0.24, 0.20], sun: [1.0, 0.62, 0.32], strength: 0.6 };
  const TWILIGHT = { zenith: [0.10, 0.13, 0.30], horizon: [0.42, 0.30, 0.38], sky: [0.16, 0.16, 0.24], ground: [0.08, 0.07, 0.08] };
  // (night: not black. The moon's light and the starlight's ambient keep
  // the place readable until fires light it, L2, and darkness hides, L4)
  const NIGHT = { zenith: [0.012, 0.018, 0.045], horizon: [0.04, 0.06, 0.11], sky: [0.085, 0.10, 0.15], ground: [0.035, 0.038, 0.05] };
  const MOON = { light: [0.55, 0.65, 0.95], strength: 0.24, disc: [0.92, 0.94, 1.0] };
  const OVERCAST = { zenith: [0.52, 0.55, 0.58], horizon: [0.66, 0.68, 0.70] };

  // The direction toward a body on a path leaning `tilt` toward +z, at
  // angle `a` (0 rising in the east, +x; π/2 highest; π setting, −x).
  const onPath = (a, tilt) => [Math.cos(a), Math.sin(a) * Math.cos(tilt), Math.sin(a) * Math.sin(tilt)];

  const wrap = (hour) => ((Number(hour) % 24) + 24) % 24;
  function phase(hour) {
    const h = wrap(hour);
    return h >= 5 && h < 7.5 ? "dawn" : h >= 7.5 && h < 17 ? "day" : h >= 17 && h < 19.5 ? "dusk" : "night";
  }

  function at(hour, weather = {}) {
    const h = wrap(hour);
    const a = (Math.PI * (h - 6)) / 12;
    const sun = onPath(a, TILT), moon = onPath(a + Math.PI, MOON_TILT);
    const e = sun[1];
    // the sky's colours by the sun's height: night → twilight → low sun → day
    const pick = (key) => {
      if (e >= 0.35) return DAY[key];
      if (e >= 0.06) return mix(LOW_SUN[key], DAY[key], smooth(0.06, 0.35, e));
      if (e >= -0.12) return mix(TWILIGHT[key], LOW_SUN[key], smooth(-0.12, 0.06, e));
      return mix(NIGHT[key], TWILIGHT[key], smooth(-0.3, -0.12, e));
    };
    let zenith = pick("zenith"), horizon = pick("horizon"), sky = pick("sky"), ground = pick("ground");
    // (yard light) the moon's brightness: by night the ambient and the
    // sky's colours brighten with it (the moon's light off the clouds and
    // the stone), its own light by all of it
    const moonMul = Number.isFinite(weather.moon) ? Math.max(0, weather.moon) : 1;
    if (moonMul !== 1) {
      const night = 1 - smooth(-0.2, 0.0, e), amb = 1 + (moonMul - 1) * night, tint = 1 + (Math.sqrt(moonMul) - 1) * night;
      sky = scale(sky, amb); ground = scale(ground, amb); zenith = scale(zenith, tint); horizon = scale(horizon, tint);
    }
    // the direct light: the sun while it is up, the moon after it
    const sunUp = smooth(0.0, 0.16, e), moonUp = smooth(0.0, 0.2, moon[1]) * (1 - smooth(-0.1, 0.0, e));
    const sunTone = e >= 0.35 ? DAY.sun : mix(LOW_SUN.sun, DAY.sun, smooth(0.04, 0.35, e));
    const sunStrength = DAY.strength + (LOW_SUN.strength - DAY.strength) * (1 - smooth(0.04, 0.35, e));
    const isSun = e > 0;
    let color = isSun ? scale(sunTone, sunStrength * sunUp) : scale(MOON.light, MOON.strength * moonUp * moonMul);
    const key = isSun ? sun : moon;
    let sunColor = scale(sunTone, smooth(-0.05, 0.02, e) * 3);
    let moonColor = scale(MOON.disc, smooth(-0.05, 0.05, moon[1]) * (1 - 0.8 * sunUp));
    let stars = 1 - smooth(-0.22, -0.04, e);
    // (the weather's hook) overcast: grey sky, the sun spread into the ambient
    const over = clamp01(weather.overcast || 0);
    if (over > 0) {
      const lum = (c) => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];
      const light = Math.max(sunUp, 0.12 * moonUp);
      const grey = (c) => scale(c, (0.35 + 0.65 * light));
      zenith = mix(zenith, grey(OVERCAST.zenith), over * light + over * (1 - light) * 0.5);
      horizon = mix(horizon, grey(OVERCAST.horizon), over * light + over * (1 - light) * 0.5);
      const spread = lum(color) * 0.55 * over;
      sky = add(scale(sky, 1 - 0.25 * over), [spread, spread, spread]);
      color = scale(color, 1 - 0.85 * over);
      sunColor = scale(sunColor, 1 - over);
      moonColor = scale(moonColor, 1 - over);
      stars *= 1 - over;
    }
    // haze: toward a colour (fog)
    const hz = weather.haze;
    if (hz && hz[3] > 0) {
      const t = clamp01(hz[3]), c = [hz[0], hz[1], hz[2]];
      zenith = mix(zenith, c, t);
      horizon = mix(horizon, c, t);
      sky = mix(sky, scale(c, 0.8), t * 0.5);
      color = scale(color, 1 - 0.6 * t);
      sunColor = scale(sunColor, 1 - t);
      moonColor = scale(moonColor, 1 - t);
      stars *= 1 - t;
    }
    return { hour: h, phase: phase(h), sun, moon, key, color, sky, ground, zenith, horizon, sunColor, moonColor, stars, turn: (2 * Math.PI * h) / 24 };
  }

  // ---- the sky map ----
  function fill(map, built, i0, j0, i1, j1) {
    const { x0, z0, cell, w, top } = map;
    for (let j = j0; j <= j1; j++) top.fill(LOW, j * w + i0, j * w + i1 + 1);
    const B = built.blocks, lvl = built.level, off = built.off;
    const draw = (id) => {
      if ((lvl && lvl[id] >= GONE) || (off && off[id])) return;
      const o = 7 * id;
      // (the columns whose centres the block covers)
      const a0 = Math.max(i0, Math.ceil((B[o] / 1000 - x0) / cell - 0.5)), a1 = Math.min(i1, Math.ceil((B[o + 3] / 1000 - x0) / cell - 0.5) - 1);
      if (a0 > a1) return;
      const c0 = Math.max(j0, Math.ceil((B[o + 2] / 1000 - z0) / cell - 0.5)), c1 = Math.min(j1, Math.ceil((B[o + 5] / 1000 - z0) / cell - 0.5) - 1);
      if (c0 > c1) return;
      const y = B[o + 4] / 1000;
      for (let j = c0; j <= c1; j++) for (let i = a0, k = j * w + a0; i <= a1; i++, k++) if (y > top[k]) top[k] = y;
    };
    if (!built.cols || !built.ground || (i0 === 0 && j0 === 0 && i1 === w - 1 && j1 === map.d - 1)) {
      for (let id = 0; id < built.count; id++) draw(id);
      return;
    }
    // Only blocks covering these texel centres can affect the update.
    // The collision index excludes soft parts, which can still shade us.
    const x = x0 + i0 * cell, z = z0 + j0 * cell;
    const endX = x0 + (i1 + 1) * cell, endZ = z0 + (j1 + 1) * cell;
    window.Place.nearGround(built, x, z, endX, endZ, draw);
    window.Place.near(built, x, z, endX, endZ, draw);
    for (const id of map.soft) draw(id);
  }
  function map(built) {
    const f = built.field; // [x0 y0 z0 x1 y1 z1] m
    // (the tower greybox) a field over 512 m keeps the map within 2048
    // columns a side: coarser columns, as many as a small place's
    const cell = Math.max(CELL, Math.max(f[3] - f[0], f[5] - f[2]) / MOST);
    const x0 = f[0], z0 = f[2], w = Math.max(1, Math.ceil((f[3] - f[0]) / cell)), d = Math.max(1, Math.ceil((f[5] - f[2]) / cell));
    const m = { x0, z0, cell, w, d, top: new Float32Array(w * d), version: 1, soft: [] };
    if (built.plan?.soft?.length) {
      const soft = new Set(built.plan.soft);
      for (let id = built.groundCount; id < built.count; id++) if (soft.has(built.blocks[7 * id + 6])) m.soft.push(id);
    }
    fill(m, built, 0, 0, w - 1, d - 1);
    return m;
  }
  function touch(m, built, box, patches) {
    const i0 = Math.max(0, Math.floor((box[0] - m.x0) / m.cell) - 1), i1 = Math.min(m.w - 1, Math.floor((box[2] - m.x0) / m.cell) + 1);
    const j0 = Math.max(0, Math.floor((box[1] - m.z0) / m.cell) - 1), j1 = Math.min(m.d - 1, Math.floor((box[3] - m.z0) / m.cell) + 1);
    if (i0 > i1 || j0 > j1) return false;
    const before = [];
    for (let j = j0; j <= j1; j++) before.push(m.top.slice(j * m.w + i0, j * m.w + i1 + 1));
    fill(m, built, i0, j0, i1, j1);
    const changed = before.some((row, r) => row.some((v, i) => v !== m.top[(j0 + r) * m.w + i0 + i]));
    if (changed) {
      m.version++;
      if (patches) patches.push({ x: i0, y: j0, w: i1 - i0 + 1, h: j1 - j0 + 1 });
    }
    return changed;
  }
  function topAt(m, x, z) {
    const i = Math.floor((x - m.x0) / m.cell), j = Math.floor((z - m.z0) / m.cell);
    return i < 0 || j < 0 || i >= m.w || j >= m.d ? LOW : m.top[j * m.w + i];
  }

  return { DEFAULT_HOUR, CELL, LOW, at, phase, map, touch, topAt };
})();
