// Hazards, slice 2: water, in the browser. The levels are the server's
// (game/src/water.rs): each basin of the plan has one level over its
// footprint, sent in the `water` frame as where it is and where it is
// going; the page moves it on at `water.fill_mm_s` as the server does. The
// current is the plan's `flow` lines, where it is wet. And the rules for a
// body in water, one for both bodies (Move takes them for the player
// through `env.water`, Nav.stepBody for the clone through `opts.water`;
// the duel simulator's clone the same): wading slows it by depth, deep
// water floats it (by its density, the server's `float` frame, and its
// wind) or lets it sink and walk the bottom, the current pushes it. And
// swings slowed by the water over the shoulders, things in flight slowed
// entering it. Pure; `Water.use(W)` / `Water.current()` is the page's.
//
//   Water.DEFAULTS: the `water.*` knobs in the units used here (m, m/s,
//     shares); Water.knob(knobs, key, value) → whether it was one
//   Water.make(b) → W: built place b's basins and flows (b.plan), at their
//     plan levels (the sluice open)
//   Water.set(W, msg, now): the `water` frame's levels (msg.levels:
//     [{ basin, level, toward }] mm; msg.shut), from `now` (ms)
//   Water.level(W, i, now, k) → basin i's level (m) at `now`
//   Water.at(W, x, z, now, k, y) → { basin, level, bottom, flow: [vx, vz]
//     (m/s) } where a wet basin is, else null; (weather, slice 1) else the
//     grid's water (W.grid: Grid.waterAt, on the highest floor under y),
//     basin −1
//   Water.surface(W, p, now, k) → the level over p (m), or null
//   Water.under(W, p, now, k) → whether point p is under water
//   Water.body(W, p, bed, now, o, k) → how a body with feet at p, the
//     place's top under it at `bed` (m), stands in the water: { depth (of
//     water over its feet), wade (its step's share), afloat (it floats
//     there), floatY (its feet afloat), level, flow ([vx, vz] m/s, the push
//     on it), swim (its speed afloat, m/s), sink (m/s, the most it falls:
//     Infinity until the water is over its chest), under (its head
//     under) } — DRY where there is none. o: { floats (its density under
//     water's, its wind not gone, not down), head (m above its feet) }
//   Water.stretch(W, feet, now, k) → a swing's times × this (1 dry): the
//     water over its shoulders; Water.slowed(held, f) → the held swing
//     (Weapons.swingFor's) with its windup, active and recover × f
//   Water.flight(W, now, k) → (p) => under water, for Bow.fly's `wet`
//   Water.floats(densityKgM3) → whether a body that dense floats
//   Water.surfaces(W, now, k, out) → { data, count }: the wet basins'
//     surfaces for Render's frame.water
window.Water = (() => {
  // the knobs' start values (the server's tuning.rs), in m, m/s and shares
  const DEFAULTS = Object.freeze({
    fill: 0.05, wade: 0.4, bottom: 0.25, swim: 0.18, sink: 0.8, float: 1.35, push: 0.4, drag: 2, arrow: 0.15,
  });
  const KEYS = {
    "water.fill_mm_s": ["fill", 1e6], "water.wade_pm": ["wade", 1e6], "water.bottom_pm": ["bottom", 1e6],
    "water.swim_pm": ["swim", 1e6], "water.sink_mm_s": ["sink", 1e6], "water.float_mm": ["float", 1e6],
    "water.push_pm": ["push", 1e6], "water.drag_pm": ["drag", 1e6], "water.arrow_pm": ["arrow", 1e6],
  };
  function knob(knobs, key, value) {
    if (!Object.hasOwn(KEYS, key)) return false;
    const [name, per] = KEYS[key], v = Number(value) / per;
    if (Number.isFinite(v)) knobs[name] = Math.max(0, v);
    return true;
  }
  // the body's heights the rules go by (m above its feet): its chest (the
  // most it wades), its waist and its shoulders (a swing's drag between)
  const CHEST = 1.3, WAIST = 0.9, SHOULDER = 1.45;
  const RUN = 8; // m/s: Move's run (sv_maxspeed), what the swim's share is of
  const KG_M3 = 1000; // water
  const CELL = 1; // m: the index's grid
  const DRY = Object.freeze({ depth: 0, wade: 1, afloat: false, floatY: 0, level: null, flow: Object.freeze([0, 0]), swim: 0, sink: 0, under: false });

  function make(b) {
    const plan = (b && b.plan) || { basins: [], flows: [] }, f = b && b.field ? b.field : [-12, 0, -12, 12, 0, 12];
    const basins = (plan.basins || []).map((w) => ({
      name: w.name, at: w.at.map((v) => v / 1000), bottom: w.bottom / 1000, plan: w.level / 1000, shut: w.shut / 1000, brim: w.brim / 1000,
      from: w.level / 1000, toward: w.level / 1000, since: 0,
    }));
    const flows = (plan.flows || []).map((w) => {
      const n = Math.hypot(w.dir[0], w.dir[1]) || 1;
      return { at: w.at.map((v) => v / 1000), v: [(w.dir[0] / n) * (w.speed / 1000), (w.dir[1] / n) * (w.speed / 1000)] };
    });
    // a 1 m index over the field: the basin and the flow at each cell's
    // middle (−1 none), so a body asks in a step
    const x0 = Math.floor(f[0]), z0 = Math.floor(f[2]), w = Math.ceil(f[3]) - x0, d = Math.ceil(f[5]) - z0;
    const cand = new Int16Array(w * d).fill(-1);
    basins.forEach((bs, i) => {
      for (let j = Math.max(0, Math.floor(bs.at[1] - z0)); j < Math.min(d, Math.ceil(bs.at[3] - z0)); j++)
        for (let k = Math.max(0, Math.floor(bs.at[0] - x0)); k < Math.min(w, Math.ceil(bs.at[2] - x0)); k++) cand[j * w + k] = i;
    });
    return { basins, flows, x0, z0, w, d, cand, shut: false };
  }

  function set(W, msg, now) {
    if (!W || !msg) return W;
    W.shut = !!msg.shut;
    for (const r of msg.levels || []) {
      const bs = W.basins[r.basin];
      if (!bs) continue;
      bs.from = r.level / 1000;
      bs.toward = r.toward / 1000;
      bs.since = now;
    }
    return W;
  }

  function level(W, i, now, k = DEFAULTS) {
    const bs = W.basins[i];
    if (!bs) return null;
    if (bs.from === bs.toward) return bs.from;
    const moved = Math.max(0, k.fill) * Math.max(0, now - bs.since) / 1000;
    return bs.toward > bs.from ? Math.min(bs.from + moved, bs.toward) : Math.max(bs.from - moved, bs.toward);
  }

  // the basin whose footprint holds (x, z) (−1 none): the index's cell,
  // then its own box (cells at a basin's edge are checked exactly; a cell
  // the index gave another basin, by its neighbours')
  function basinAt(W, x, z) {
    const k = Math.floor(x - W.x0), j = Math.floor(z - W.z0);
    if (k < 0 || j < 0 || k >= W.w || j >= W.d) return -1;
    const inside = (i) => { const a = W.basins[i].at; return x >= a[0] && x < a[2] && z >= a[1] && z < a[3]; };
    for (let dj = -1; dj <= 1; dj++)
      for (let dk = -1; dk <= 1; dk++) {
        const jj = j + dj, kk = k + dk;
        if (jj < 0 || kk < 0 || jj >= W.d || kk >= W.w) continue;
        const i = W.cand[jj * W.w + kk];
        if (i >= 0 && inside(i)) return i;
      }
    return -1;
  }

  function flowAt(W, x, z) {
    for (const f of W.flows) if (x >= f.at[0] && x < f.at[2] && z >= f.at[1] && z < f.at[3]) return f.v;
    return DRY.flow;
  }

  // (weather, slice 1) where no basin is wet, the grid's water (W.grid,
  // Grid's): the stack on the highest floor under y (m; none given: the
  // column's highest), basin −1, no current
  function at(W, x, z, now, k = DEFAULTS, y) {
    if (!W) return null;
    const i = basinAt(W, x, z);
    if (i >= 0) {
      const bs = W.basins[i], lv = level(W, i, now, k);
      if (lv > bs.bottom + 1e-6) return { basin: i, level: lv, bottom: bs.bottom, flow: flowAt(W, x, z) };
    }
    const g = W.grid && window.Grid ? window.Grid.waterAt(W.grid, x, y === undefined ? 1e3 : y, z) : null;
    return g ? { basin: -1, level: g.top, bottom: g.floor, flow: DRY.flow } : null;
  }
  const surface = (W, p, now, k) => { const a = at(W, p[0], p[2], now, k, p[1]); return a ? a.level : null; };
  const under = (W, p, now, k) => { const a = at(W, p[0], p[2], now, k, p[1]); return !!a && p[1] < a.level; };

  function body(W, p, bed, now, o = {}, k = DEFAULTS) {
    const a = at(W, p[0], p[2], now, k, p[1]);
    if (!a) return DRY;
    const depth = a.level - p[1];
    if (!(depth > 0)) return DRY;
    const deep = Number.isFinite(bed) ? a.level - bed : depth;
    const afloat = !!o.floats && deep >= k.float;
    const chest = Math.min(1, depth / CHEST);
    const wade = depth > CHEST ? k.bottom : 1 - (1 - k.wade) * chest;
    const push = afloat ? 1 : k.push * chest;
    const head = Number.isFinite(o.head) ? o.head : 1.62;
    return {
      depth, wade, afloat, floatY: a.level - k.float, level: a.level,
      // (a fall is slowed to the sink once the water is over its chest;
      // shallower, it falls as on land, onto the bed or the ford's steps)
      flow: [a.flow[0] * push, a.flow[1] * push], swim: RUN * k.swim, sink: depth >= CHEST ? k.sink : Infinity, under: p[1] + head < a.level,
    };
  }

  function stretch(W, feet, now, k = DEFAULTS) {
    const lv = surface(W, feet, now, k);
    if (lv === null) return 1;
    const share = Math.min(1, Math.max(0, (lv - (feet[1] + WAIST)) / (SHOULDER - WAIST)));
    return share > 0 ? 1 + (Math.max(1, k.drag) - 1) * share : 1;
  }
  function slowed(held, f) {
    if (!held || !held.def || !(f > 1)) return held;
    const d = held.def, t = (v) => (Number(v) || 0) * f;
    return { ...held, def: { ...d, windup_ms: t(d.windup_ms), active_ms: t(d.active_ms), recover_ms: t(d.recover_ms) } };
  }
  const flight = (W, now, k = DEFAULTS) => (W ? (p) => under(W, p, now, k) : null);
  const floats = (d) => !(Number(d) >= KG_M3);

  // the surfaces to draw (Render's frame.water): a quad (two triangles,
  // 6 floats a vertex: x, y, z, the current's vx, vz at its middle, the
  // face: 0, up) for each wet basin at its level, into `out` (grown when
  // short) → { data, count (vertices) }
  function surfaces(W, now, k = DEFAULTS, out = null) {
    const n = W ? W.basins.length : 0;
    let data = out && out.length >= n * 36 ? out : new Float32Array(Math.max(36, n * 36));
    let count = 0;
    for (let i = 0; i < n; i++) {
      const bs = W.basins[i], lv = level(W, i, now, k);
      if (!(lv > bs.bottom + 1e-6)) continue;
      const [x0, z0, x1, z1] = bs.at, f = flowAt(W, (x0 + x1) / 2, (z0 + z1) / 2);
      for (const [x, z] of [[x0, z0], [x1, z0], [x1, z1], [x0, z0], [x1, z1], [x0, z1]]) {
        data.set([x, lv, z, f[0], f[1], 0], count * 6);
        count++;
      }
    }
    return { data, count };
  }

  let now0 = null;
  const use = (W) => { now0 = W; };
  const current = () => now0;

  return { DEFAULTS, knob, CHEST, WAIST, SHOULDER, DRY, make, set, level, at, surface, under, body, stretch, slowed, flight, floats, surfaces, use, current };
})();
