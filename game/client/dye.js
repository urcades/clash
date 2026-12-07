// Readout and bodies, slice 3: blood in the water. A tint per half-metre
// cell over the water: a drop that falls in, a wound bleeding under the
// surface (its drops land in the water at once), and what water washes
// off a body or a block (Paint.wash) add their blood to the cell where
// they are. Running water carries it: each step moves it along the plan's
// flow boxes at their speed (an upwind step), it spreads a little, and
// what is carried past a basin's edge with no water beyond (the race's
// culvert, the field's edge) is gone. Still water only spreads it slowly.
// All of it fades over `water.clear_s`. A cell that goes dry loses its
// blood (it drained). The page's alone (a look, as wet paint is): a
// reload clears it.
//
// Drawn by Render's water: the texture (`bytes`, one byte a cell over the
// field) mixes the water's colour toward blood by 1 − e^(−blood / (depth ×
// `water.dye_drops`)): a half-metre cell a metre deep is two-thirds red
// with `water.dye_drops` drops in it.
//
//   Dye.DEFAULTS: the knobs in the units used here (clear: s; drops: drops
//     a metre of depth); Dye.knob(knobs, key, value) → whether it was one
//   Dye.make(b, W) → D: over built place b's field, the cells in W's
//     basins (Water.make)
//   Dye.add(D, x, z, drops): blood into the water at (x, z) (m)
//   Dye.step(D, W, now, dt, wk, k): the water's levels and currents read
//     every MASK_S (wk: Water's knobs), then carried, spread and faded
//   Dye.at(D, x, z) → 0..1: how red the water is there (the eye under it)
//   Dye.texture(D) → { bytes, w, d, x0, z0, cell, dirty } (dirty cleared)
window.Dye = (() => {
  const CELL = 0.5; // m
  const DEFAULTS = Object.freeze({ clear: 180, drops: 400 });
  const KEYS = { "water.clear_s": ["clear", 1000], "water.dye_drops": ["drops", 1000] };
  function knob(knobs, key, value) {
    if (!Object.hasOwn(KEYS, key)) return false;
    const [name, per] = KEYS[key], v = Number(value) / per;
    if (Number.isFinite(v)) knobs[name] = Math.max(0, v);
    return true;
  }
  const MASK_S = 0.5; // s between the levels read again
  const SPREAD = 0.04; // m²/s: how fast blood spreads in the water, still or running
  const SHALLOW = 0.2; // m: the least depth the tint is reckoned over
  const FAINT = 1e-3; // drops: less is none

  function make(b, W) {
    const f = b && b.field ? b.field : [-12, 0, -12, 12, 0, 12];
    const x0 = f[0], z0 = f[2], w = Math.max(1, Math.ceil((f[3] - f[0]) / CELL)), d = Math.max(1, Math.ceil((f[5] - f[2]) / CELL));
    // the cells inside some basin's footprint: the only ones ever wet
    const cand = [], inBasin = new Uint8Array(w * d);
    for (const bs of (W && W.basins) || []) {
      for (let j = Math.max(0, Math.floor((bs.at[1] - z0) / CELL)); j < Math.min(d, Math.ceil((bs.at[3] - z0) / CELL)); j++)
        for (let i = Math.max(0, Math.floor((bs.at[0] - x0) / CELL)); i < Math.min(w, Math.ceil((bs.at[2] - x0) / CELL)); i++) {
          const c = j * w + i;
          if (!inBasin[c]) { inBasin[c] = 1; cand.push(c); }
        }
    }
    const n = w * d;
    return {
      x0, z0, w, d, cell: CELL, cand: Int32Array.from(cand), inBasin,
      amount: new Float32Array(n), next: new Float32Array(n), depth: new Float32Array(n), vx: new Float32Array(n), vz: new Float32Array(n),
      wet: new Uint8Array(n), wetList: [], bytes: new Uint8Array(n), dirty: true, maskAt: -Infinity, any: false,
    };
  }

  const index = (D, x, z) => {
    const i = Math.floor((x - D.x0) / CELL), j = Math.floor((z - D.z0) / CELL);
    return i < 0 || j < 0 || i >= D.w || j >= D.d ? -1 : j * D.w + i;
  };
  function add(D, x, z, drops) {
    if (!D || !(drops > 0)) return;
    const c = index(D, x, z);
    if (c < 0) return;
    D.amount[c] += drops;
    D.any = true;
  }

  // the water at each candidate cell's middle: wet, its depth and current
  function mask(D, W, now, wk) {
    D.wetList.length = 0;
    for (const c of D.cand) {
      const i = c % D.w, j = (c - i) / D.w;
      const a = W ? window.Water.at(W, D.x0 + (i + 0.5) * CELL, D.z0 + (j + 0.5) * CELL, now, wk) : null;
      if (!a) {
        if (D.wet[c] || D.amount[c]) { D.amount[c] = 0; D.bytes[c] = 0; D.dirty = true; }
        D.wet[c] = 0;
        continue;
      }
      D.wet[c] = 1;
      D.depth[c] = Math.max(SHALLOW, a.level - a.bottom);
      D.vx[c] = a.flow[0];
      D.vz[c] = a.flow[1];
      D.wetList.push(c);
    }
  }

  function step(D, W, now, dt, wk, k = DEFAULTS) {
    if (!D) return;
    dt = Math.max(0, Math.min(0.1, dt));
    if (now - D.maskAt >= MASK_S * 1000) { D.maskAt = now; mask(D, W, now, wk); }
    if (!D.any || !(dt > 0)) return;
    const { amount: a, next, wet, w } = D, list = D.wetList;
    for (const c of list) next[c] = a[c];
    const spread = Math.min(0.2, (SPREAD * dt) / (CELL * CELL));
    // a neighbour cell: wet water (it takes), out of every basin (gone), or a bank (stays)
    const to = (c, di, dj) => {
      const i = (c % w) + di, j = Math.floor(c / w) + dj;
      if (i < 0 || j < 0 || i >= w || j >= D.d) return -2; // past the field: gone
      const n = j * w + i;
      return wet[n] ? n : D.inBasin[n] ? -1 : -2;
    };
    for (const c of list) {
      const m = a[c];
      if (!(m > FAINT)) continue;
      // carried
      for (const [v, di, dj] of [[D.vx[c], 1, 0], [D.vz[c], 0, 1]]) {
        if (!v) continue;
        const share = Math.min(0.5, (Math.abs(v) * dt) / CELL), n = to(c, v > 0 ? di : -di, v > 0 ? dj : -dj);
        if (n === -1) continue;
        next[c] -= m * share;
        if (n >= 0) next[n] += m * share;
      }
      // spread to the wet neighbours
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const n = to(c, di, dj);
        if (n < 0) continue;
        next[c] -= m * spread;
        next[n] += m * spread;
      }
    }
    const fade = k.clear > 0 ? Math.exp(-dt / k.clear) : 0;
    let any = false;
    for (const c of list) {
      let m = next[c] * fade;
      if (!(m > FAINT)) m = 0;
      a[c] = m;
      if (m) any = true;
      const byte = Math.round(255 * (1 - Math.exp(-m / (Math.max(1, k.drops) * D.depth[c]))));
      if (byte !== D.bytes[c]) { D.bytes[c] = byte; D.dirty = true; }
    }
    D.any = any;
  }

  function at(D, x, z) {
    if (!D) return 0;
    const c = index(D, x, z);
    return c < 0 ? 0 : D.bytes[c] / 255;
  }

  function texture(D) {
    const out = { bytes: D.bytes, w: D.w, d: D.d, x0: D.x0, z0: D.z0, cell: CELL, dirty: D.dirty };
    D.dirty = false;
    return out;
  }

  // Every cell's blood, summed (drops): for the tests and the measure.
  const total = (D) => D.amount.reduce((s, v) => s + v, 0);

  return { DEFAULTS, knob, CELL, make, add, step, at, texture, total };
})();
