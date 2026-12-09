// Weather, slice 4: what the wind blows (docs/superpowers/specs/2026-12-08-weather-design.md,
// section 8): leaves over grass and earth, straw and grit elsewhere, each a
// bit of a few 20 mm voxels, lying on the ground round the eye, lifted by a
// gust over its weight's share, carried by the wind (Gale.at: so they settle
// where the wind is weak, in the lee of walls, and fetch up against them),
// skittering along the ground in a lesser wind, buried by snow lying over
// them. The page's alone (nothing is sent or stored; no two pages need
// agree on a leaf), drawn in one instanced draw (Render's frame.debris).
//
//   Debris.make(n) → D: n bits (placed round the first eye)
//   Debris.frame(D, W, map, eye, dt, now, ways) → D: each bit a frame on;
//     W Gale's, map the sky map, `ways` { ground(x, z, y) → the top under
//     (x, y + a little, z) (m) or null, pattern(x, y, z) → the floor's
//     material pattern there ("grass", "earth", ...) or "", snow(x, y, z)
//     → the snow lying there (m) }. D.flying: bits in the air now;
//     D.moving: bits moving (in the air or skittering)
//   Debris.instances(D, extra) → { data (Float32Array, FLOATS each: x, y,
//     z, yaw, pitch, roll, kind, shade), count }; `extra` (weather, slice
//     6): more bits, { p, kind, shade } (kind 3: a puff of breath or steam,
//     its shade its size)
window.Debris = (() => {
  const FLOATS = 8;
  // the kinds (feel, not rules): the wind (m/s) that lifts a bit lying, the
  // wind it skitters in (a share of that), how quickly it takes the air's
  // speed (1/s), how fast it falls in still air (m/s), how hard it tumbles
  const KINDS = [
    { name: "leaf", lift: 3.5, skid: 0.55, drag: 3.2, fall: 0.9, spin: 7 },
    { name: "straw", lift: 4.5, skid: 0.6, drag: 2.2, fall: 1.6, spin: 9 },
    { name: "grit", lift: 7.5, skid: 0.5, drag: 1.1, fall: 4.5, spin: 14 },
  ];
  // the box round the eye the bits keep to (half its side, m); how often
  // a lying bit looks at the wind and the snow (s); the most a frame steps
  // (s); how high a bit hops when it lifts (m/s); a wall a bit meets (m
  // over it)
  const BOX = 11, LOOK_S = 0.25, SNOW_S = 2, MOST_DT = 0.05, HOP = 1.6, WALL = 0.06;

  function make(n = 700) {
    const bits = [];
    for (let i = 0; i < n; i++) bits.push({ p: [0, 0, 0], v: [0, 0, 0], kind: 0, shade: Math.random(), yaw: Math.random() * 6.28, pitch: 0, roll: 0, spin: [0, 0, 0], fly: false, skid: false, off: true, hidden: false, look: Math.random() * LOOK_S, keep: 1, snowAt: Math.random() * SNOW_S });
    return { bits, placed: false, flying: 0, moving: 0, data: new Float32Array(n * FLOATS), count: 0, rand: 1 };
  }
  // a bit laid on the ground at (x, z), its kind by what lies there
  function lay(D, b, x, z, eye, ways) {
    const g = ways.ground(x, z, eye[1] + 4);
    if (g === null || !Number.isFinite(g)) { b.off = true; return; }
    const pat = ways.pattern(x, g, z);
    b.kind = pat === "grass" || pat === "earth" ? 0 : Math.random() < 0.6 ? 1 : 2;
    const snow = ways.snow ? ways.snow(x, g, z) : 0;
    b.p = [x, g + 0.004, z];
    b.v = [0, 0, 0];
    b.fly = false; b.skid = false; b.off = false;
    b.hidden = snow > 0.03;
    b.pitch = (Math.random() - 0.5) * 0.3; b.roll = (Math.random() - 0.5) * 0.3; b.yaw = Math.random() * 6.28;
  }
  function frame(D, W, map, eye, dt, now, ways) {
    if (!eye || !ways) return D;
    const t = Math.max(0, Math.min(MOST_DT, Number(dt) || 0));
    if (!D.placed) {
      D.placed = true;
      for (const b of D.bits) lay(D, b, eye[0] + (Math.random() * 2 - 1) * BOX, eye[2] + (Math.random() * 2 - 1) * BOX, eye, ways);
    }
    const G = window.Gale, windy = W && W.speed > 0.3;
    let flying = 0, moving = 0;
    for (const b of D.bits) {
      // (out of the box: laid again on the far side, the way the wind comes from)
      const dx = b.p[0] - eye[0], dz = b.p[2] - eye[2];
      if (b.off || Math.abs(dx) > BOX || Math.abs(dz) > BOX) {
        const x = Math.abs(dx) > BOX ? eye[0] - Math.sign(dx) * (BOX - 0.5) : b.off ? eye[0] + (Math.random() * 2 - 1) * BOX : b.p[0];
        const z = Math.abs(dz) > BOX ? eye[2] - Math.sign(dz) * (BOX - 0.5) : b.off ? eye[2] + (Math.random() * 2 - 1) * BOX : b.p[2];
        lay(D, b, x, z, eye, ways);
        if (b.off) continue;
      }
      const K = KINDS[b.kind];
      if (!b.fly) {
        // (now and then: the snow over it, the wind on it)
        b.snowAt -= t;
        if (b.snowAt <= 0 && ways.snow) {
          b.snowAt = SNOW_S;
          const g = ways.ground(b.p[0], b.p[2], b.p[1] + 0.05);
          b.hidden = g !== null && g + ways.snow(b.p[0], g, b.p[2]) > b.p[1] + 0.015;
        }
        if (!windy || b.hidden) { b.skid = false; continue; }
        b.look -= t;
        if (b.look <= 0) { b.look = LOOK_S; b.keep = G.keep(W, map, [b.p[0], b.p[1] + 0.1, b.p[2]]); }
        const ws = W.speed * b.keep;
        if (ws > K.lift && Math.random() < t * 1.5 * Math.min(1, (ws - K.lift) / K.lift)) {
          b.fly = true;
          b.v = [W.dir[0] * ws * 0.3, HOP * (0.5 + Math.random()), W.dir[1] * ws * 0.3];
          b.spin = [(Math.random() - 0.5) * K.spin, (Math.random() - 0.5) * K.spin, (Math.random() - 0.5) * K.spin];
        } else if (ws > K.lift * K.skid) {
          // skittering along the ground, stopped by what stands in its way
          const s = (ws - K.lift * K.skid) * 0.25 * (0.6 + 0.8 * b.shade), nx = b.p[0] + W.dir[0] * s * t, nz = b.p[2] + W.dir[1] * s * t;
          const g = ways.ground(nx, nz, b.p[1] + WALL);
          if (g !== null && g >= b.p[1] - 0.3) { b.p[0] = nx; b.p[2] = nz; b.p[1] = g + 0.004; b.yaw += s * t * 3; b.skid = true; moving++; } else b.skid = false;
          continue;
        } else { b.skid = false; continue; }
      }
      // in the air: it takes the wind's speed by its drag, falls at its own
      // pace, tumbles; it lands on what is under it or fetches up against a wall
      const w = windy ? G.at(W, map, b.p) : [0, 0, 0], flutter = Math.sin(now * 0.004 * (1 + b.shade) + b.shade * 40);
      b.v[0] += (w[0] - b.v[0]) * K.drag * t + flutter * 0.6 * t * (b.kind === 0 ? 1 : 0.3);
      b.v[2] += (w[2] - b.v[2]) * K.drag * t - flutter * 0.4 * t * (b.kind === 0 ? 1 : 0.3);
      const lift = windy ? 0.35 * Math.hypot(w[0], w[2]) * (Math.max(0, W.gust - 1.1)) : 0;
      b.v[1] += (-K.fall + lift - b.v[1]) * Math.min(1, K.drag * 1.3 * t) - (b.v[1] > 0 ? 6 * t : 0);
      const nx = b.p[0] + b.v[0] * t, ny = b.p[1] + b.v[1] * t, nz = b.p[2] + b.v[2] * t;
      const g = ways.ground(nx, nz, b.p[1] + WALL);
      if (g === null && ny < eye[1] - 30) { b.off = true; continue; }
      const wall = ways.ground(nx, nz, ny + 3);
      if (wall !== null && wall > b.p[1] + WALL) { b.v[0] *= -0.2; b.v[2] *= -0.2; }
      else { b.p[0] = nx; b.p[2] = nz; }
      b.p[1] = ny;
      b.yaw += b.spin[0] * t; b.pitch += b.spin[1] * t; b.roll += b.spin[2] * t;
      const under = ways.ground(b.p[0], b.p[2], b.p[1] + WALL);
      if (under !== null && b.p[1] <= under + 0.004) {
        const snow = ways.snow ? ways.snow(b.p[0], under, b.p[2]) : 0;
        b.p[1] = under + snow + 0.004;
        b.fly = false; b.v = [0, 0, 0];
        b.pitch = (Math.random() - 0.5) * 0.3; b.roll = (Math.random() - 0.5) * 0.3;
        b.look = 0; b.hidden = false;
      } else { flying++; moving++; }
    }
    D.flying = flying;
    D.moving = moving;
    return D;
  }
  // (weather, slice 6) `extra` (optional): more bits drawn with them, each
  // { p, kind, shade, yaw?, pitch?, roll? } (Cold's breath and steam: kind
  // 3, its shade its size; fix 6: its pitch its opacity, drawn as mist)
  function instances(D, extra) {
    let n = 0;
    const want = (D.bits.length + (extra ? extra.length : 0)) * FLOATS;
    if (D.data.length < want) D.data = new Float32Array(want);
    const a = D.data;
    for (const b of D.bits) {
      if (b.off || b.hidden) continue;
      const o = n * FLOATS;
      a[o] = b.p[0]; a[o + 1] = b.p[1]; a[o + 2] = b.p[2]; a[o + 3] = b.yaw;
      a[o + 4] = b.pitch; a[o + 5] = b.roll; a[o + 6] = b.kind; a[o + 7] = b.shade;
      n++;
    }
    if (extra) for (const b of extra) {
      const o = n * FLOATS;
      a[o] = b.p[0]; a[o + 1] = b.p[1]; a[o + 2] = b.p[2]; a[o + 3] = b.yaw || 0;
      a[o + 4] = b.pitch || 0; a[o + 5] = b.roll || 0; a[o + 6] = b.kind; a[o + 7] = b.shade;
      n++;
    }
    D.count = n;
    return { data: a, count: n, puffs: extra ? extra.length : 0 };
  }

  return { FLOATS, KINDS, BOX, make, frame, instances };
})();
