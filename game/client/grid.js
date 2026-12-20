// Weather, slice 1: the grid and its voxel water, in the browser. The
// server keeps it (game/src/grid.rs: its header says the rules); this is
// the same integer rules, line for line, stepped here a few steps behind
// the server's clock, so falling and flowing need not cross the wire. What
// a hand changes (a pour) comes as a change at the step it was made; every
// HASH_EVERY steps the server's sum comes, and a grid that differs asks for
// the whole again (`grid-sync`). Pure but for the page's `use`/`current`.
//
//   Grid.DEFAULTS, Grid.knob(knobs, key, value) → whether it was one
//   Grid.make(b) → G: an empty grid over built place b's field
//   Grid.load(G, msg): the `grid` frame (everything) taken
//   Grid.change(G, msg): a `gridc` change (at its step); false: too late
//   Grid.clock(G, step, now): the server's step at `now` (ms, the page's)
//   Grid.check(G, step, sum): the server's sum at a step; Grid.wanted(G)
//     → whether the page should ask for the whole grid again (and forgets
//     it asked)
//   Grid.run(G, now, levels, k, most) → steps taken: on toward the
//     server's step less LAG (at most `most`); levels: each basin's level
//     (mm) now, or null
//   Grid.step(G, levels, k): one step (the rules)
//   Grid.placeChanged(G, changes): the floors again (a block changed)
//   Grid.waterAt(G, x, y, z) → { top, floor } (m) of the stack under feet
//     at (x, y, z) (m), or null where no liquid is
//   Grid.mesh(G) → { data, count }: the water drawn (Render's frame.water
//     layout: 6 floats a vertex), remade for the chunks that moved
//   Grid.stored(G), Grid.hash(G): what it holds, its sum
//   Grid.remote(b, url) → R (slice 1b): the same grid stepped and drawn in
//     a worker (grid-worker.js); load, change, clock, check, wanted, run,
//     placeChanged, waterAt, mesh and stored take it as they take G
//   Grid.readOf(G, ck), Grid.placeOf(b): the worker's read copy of a
//     chunk, and what it is sent of the place
//   (slice 2) Grid.rainOf(G): the rain's strength (per mille), from the
//     `rain` changes and the frame; it gathers into the hollows (grid.rs's
//     hollows_of), and water seeps from any floor (`seep`)
//   (slice 3) the snow (grid.rs's, line for line): Grid.snowOf(G) → the
//     snowfall's strength (per mille); Grid.fallenOf(G) → the snow fallen
//     on open ground (hundredths of a mm at a full share); Grid.snowAt(G,
//     x, y, z, most) → { depth, packed, loose, floor } (m) of the snow under
//     feet at (x, y, z) m, or null; Grid.snowMesh(G, most, eye) → the snow
//     drawn, by region ({ key, data, index, count }: SNOW_FLOATS a vertex,
//     Render.setSnow's layout), for the chunks that changed
//   (slice 4) the wind and the drifts (grid.rs's, line for line):
//     Grid.windOf(G) → { pm, dir, gust } (strength and gustiness per mille,
//     the bearing it blows toward, degrees: 0 toward +x, 90 toward +z);
//     Grid.driftOf(G) → { drifted, oct }: the snow drifted (hundredths of a
//     mm at a lee share of 1000) and the octant it drifts toward; the snow
//     lying (snowAt, the mesh) takes each column's lee share of it
//   (slice 5) Grid.fogOf(G) → the fog's density (per mille): how it lies
//     (banks, low ground, the wind thinning it) is Fog's (fog.js), from
//     Grid.timeOf
window.Grid = (() => {
  const VOXEL_MM = 20, CHUNK = 100, CELLS = CHUNK * CHUNK, PER_MM = 100, STEP_MS = 50, HASH_EVERY = 40;
  const WATER = 0, FEET_MM = 100;
  // (slice 7) the liquids' kinds (grid.rs's): a stack's `dye` is how much of
  // its water is its kind's liquid; where two meet the higher names the mix
  const BLOOD = 1, OOZE = 2, VOMIT = 3, OIL = 4, FIRE_EVERY = 2, AFLAME = 255, FIRE_STEP_MM = 100;
  const LAG = 3; // steps the page keeps behind the server's clock (a change is made at the server's next step)
  const BEHIND_MOST = 60, BEHIND_EASE = 20; // (after the performance pass) the most steps kept further behind after a late change; steps between each one eased (`change`)
  const LEVEL = 250; // hundredths of a mm: a level within a voxel, as drawn (an eighth)
  const FILM_DRAWN = 0.8; // mm: the least water drawn over its floor
  const SETTLE = 20; // steps between a chunk's soaking and drying (a second), staggered by its key
  const DEFAULTS = Object.freeze({ flow_pm: 250, keep_pm: 900, film: 800, dry: 600, still: 20, soak_grass: 200, soak_earth: 100, pour: 50, seep: 50, hollow_ml_min: 3000, hollow_chunks: 6, puddle_ml: 1000, pool_ml: 60000, snow_fall: 20, snow_most: 50000, drift_fall: 40, drift_least: 300,
    blood_film: 1000, blood_dry: 200, blood_flow_pm: 500, oil_film: 300, oil_dry: 100, wash: 600, oil_burn: 1200, oil_least: 50 }); // (slice 7: the liquids by kind)
  const HOLLOW_TRIES = 12;
  const FEED_S = 10, FEED_SKEW = 21; // (slice 2) seconds between a hollow's feeds; steps between one hollow's and the next's
  const RAIN_EVERY = Number(globalThis.RAIN_EVERY || 30); // (slice 2) seconds between a hollow's feeds // (slice 2) candidate columns tried for each square's hollow
  const KEYS = {
    "water.flow_pm": ["flow_pm", (v) => Math.floor(v / 1000)], "water.keep_pm": ["keep_pm", (v) => Math.floor(v / 1000)],
    "water.film_um": ["film", (v) => Math.floor(Math.floor(v / 1000) * PER_MM / 1000)],
    "water.dry_um": ["dry", (v) => Math.floor(Math.floor(v / 1000) * PER_MM / 1000)],
    "water.still_um": ["still", (v) => Math.floor(Math.floor(v / 1000) * PER_MM / 1000)],
    "water.soak_grass_mm_min": ["soak_grass", (v) => Math.floor(v / 1000) * PER_MM], "water.soak_earth_mm_min": ["soak_earth", (v) => Math.floor(v / 1000) * PER_MM],
    "water.pour_l": ["pour", (v) => Math.floor(v / 1000)],
    // (slice 2: rain)
    "water.seep_mm_min": ["seep", (v) => Math.floor((v * PER_MM) / 1000)],
    "rain.hollow_l_min": ["hollow_ml_min", (v) => Math.floor(v)],
    "rain.puddle_l": ["puddle_ml", (v) => Math.floor(v)],
    "rain.pool_l": ["pool_ml", (v) => Math.floor(v)], // (fix 9)
    "rain.hollow_m": ["hollow_chunks", (v) => Math.max(1, Math.min(64, Math.floor(Math.floor(v / 1000) / 2)))],
    // (slice 3: snow)
    "snow.fall_mm_min": ["snow_fall", (v) => Math.floor(v / 1000)],
    "snow.most_mm": ["snow_most", (v) => Math.floor(v / 1000) * PER_MM],
    // (slice 4: the wind's drifts)
    "gale.drift_mm_min": ["drift_fall", (v) => Math.floor(v / 1000)],
    "gale.drift_pm": ["drift_least", (v) => Math.max(0, Math.min(999, Math.floor(v / 1000)))],
    // (slice 7: the liquids)
    "liquid.blood_film_um": ["blood_film", (v) => Math.floor(Math.floor(v / 1000) * PER_MM / 1000)],
    "liquid.blood_dry_um": ["blood_dry", (v) => Math.floor(Math.floor(v / 1000) * PER_MM / 1000)],
    "liquid.blood_flow_pm": ["blood_flow_pm", (v) => Math.max(0, Math.min(1000, Math.floor(v / 1000)))],
    "liquid.oil_film_um": ["oil_film", (v) => Math.floor(Math.floor(v / 1000) * PER_MM / 1000)],
    "liquid.oil_dry_um": ["oil_dry", (v) => Math.floor(Math.floor(v / 1000) * PER_MM / 1000)],
    "liquid.wash_mm_min": ["wash", (v) => Math.floor((v * PER_MM) / 1000)],
    "liquid.oil_burn_mm_min": ["oil_burn", (v) => Math.floor((v * PER_MM) / 1000)],
    "liquid.oil_least_um": ["oil_least", (v) => Math.floor(Math.floor(v / 1000) * PER_MM / 1000)],
  };
  function knob(knobs, key, value) {
    if (!Object.hasOwn(KEYS, key)) return false;
    const v = Number(value);
    if (Number.isFinite(v)) knobs[KEYS[key][0]] = KEYS[key][1](v);
    return true;
  }

  // exact integer division (floor), for numbers under 2^53
  function idiv(a, b) {
    let q = Math.floor(a / b);
    while (q * b > a) q--;
    while ((q + 1) * b <= a) q++;
    return q;
  }
  const ceilDiv = (a, b) => -idiv(-a, b);
  // (a stack's key in the step's scratch: its floor and column in a small
  // integer; floors from −32.768 m to +74 m)
  const FLOOR_OFF = 32768, FLOOR_MAX = Math.floor(2 ** 30 / CELLS) - FLOOR_OFF - 1;
  const keyCol = (k) => k % CELLS;
  const keyFloor = (k) => Math.floor(k / CELLS) - FLOOR_OFF;
  function mix(h, v) {
    let x = (h ^ Math.imul(v >>> 0, 0x9e3779b1)) >>> 0;
    x = Math.imul(x ^ (x >>> 15), 0x85ebca6b) >>> 0;
    return (x ^ (x >>> 13)) >>> 0;
  }
  const solid = (c) => (c.packed + c.ice) * VOXEL_MM * PER_MM + c.loose;
  const topOf = (floor, c) => floor * PER_MM + (c ? solid(c) + c.water : 0);
  // (slice 7) by the liquid's kind and share (grid.rs's by_share, film_of,
  // dry_of, gain_of)
  const byShare = (base, of, c) => (c.dye === 0 || c.water === 0 ? base : base + idiv((of - base) * c.dye, c.water));
  const filmOf = (c, k) => byShare(k.film, c.kind === OIL ? k.oil_film : k.blood_film, c);
  const dryOf = (c, k) => byShare(k.dry, c.kind === OIL ? k.oil_dry : k.blood_dry, c);
  const gainOf = (c, k) => (c.kind === OIL ? k.flow_pm : byShare(k.flow_pm, idiv(k.flow_pm * k.blood_flow_pm, 1000), c));
  // A chunk's stacks: a list (to go through) and each column's (to find,
  // a column's stacks chained by `next`, one a floor).
  class Chunk {
    constructor() { this.byCol = new Array(CELLS).fill(null); this.list = []; }
    get size() { return this.list.length; }
    values() { return this.list; }
    find(col, floor) { let c = this.byCol[col]; while (c !== null && c.floor !== floor) c = c.next; return c; }
    add(c) { c.next = this.byCol[c.col]; this.byCol[c.col] = c; c.at = this.list.length; this.list.push(c); return c; }
    remove(c) {
      let p = this.byCol[c.col];
      if (p === c) this.byCol[c.col] = c.next;
      else { while (p.next !== c) p = p.next; p.next = c.next; }
      const last = this.list.pop();
      if (last !== c) { this.list[c.at] = last; last.at = c.at; }
    }
  }
  const cellOf = (col, floor, mat) => ({
    col, floor, mat, packed: 0, loose: 0, ice: 0, water: 0, kind: WATER, tint: 0, flow: [0, 0, 0, 0], fell: 0, dye: 0, stain: 0, bled: 0,
    nf: [0, 0, 0, 0], nt: [0, 0, 0, 0], nck: [0, 0, 0, 0], nd: -1, ck: 0, next: null, at: 0, // (the step's scratch)
    ny: [0, 0, 0, 0], ok: 0, // (slice 7: the dye carried each way, and its kind)
  });

  function make(b) {
    const f = b.plan.field, fx0 = f[0], fz0 = f[2], w = ceilDiv(f[3] - f[0], VOXEL_MM), d = ceilDiv(f[5] - f[2], VOXEL_MM);
    return {
      b, fx0, fz0, w, d, cw: ceilDiv(w, CHUNK), chunks: new Map(), active: new Set(), step: 0, epoch: 0, pending: [], spans: new Map(),
      grates: (b.plan.grates || []).map((g) => g.at), poured: 0, drained: 0, soaked: 0, dried: 0,
      // (the stacks asleep: each column's last step its water, or a
      // neighbour's, changed, per chunk; everything woken once)
      marks: new Map(), marksCk: -1, marksLast: null, wakeAll: true, knobsAt: "", basinOf: new Map(),
      // the page's: the server's clock, the sums to check, the chunks to draw again, their meshes
      grateChunks: new Map(), basinChunks: new Map(), server: null, sums: new Map(), want: false, loaded: false, redraw: new Set(), meshes: new Map(), drawn: null,
      // (slice 2) the rain's strength (per mille) and the hollows it gathers into
      rain: 0, hollows: null, hollowsN: 0,
      // (slice 3) the snowfall's strength, the snow fallen and its
      // remainder; each chunk's tops and shares (kept); the chunks whose
      // snow is drawn again, and their meshes (the worker's)
      snow: 0, fallen: 0, fallRem: 0, tops: new Map(), shares: new Map(), snowDirty: new Set(), snowMeshes: new Map(), snowRegions: new Set(), snowAll: false,
      // (slice 4) the wind, the snow drifted and its octant, each chunk's
      // lee shares (kept until the octant turns), and what the snow was
      // last drawn with (whether lee shares were drawn, and their octant)
      wind: 0, windDir: 0, gust: 0, drifted: 0, driftRem: 0, driftOct: 0, lees: new Map(), leeDrawn: "",
      fog: 0, // (slice 5) the fog's density (per mille)
      burning: new Set(), // (slice 7) the chunks with oil aflame
    };
  }
  const inField = (G, i, k) => i >= 0 && k >= 0 && i < G.w && k < G.d;
  const chunkOf = (G, i, k) => Math.floor(k / CHUNK) * G.cw + Math.floor(i / CHUNK);
  const colOf = (i, k) => (((k % CHUNK) + CHUNK) % CHUNK) * CHUNK + (((i % CHUNK) + CHUNK) % CHUNK);
  const ik = (G, ck, col) => [(ck % G.cw) * CHUNK + (col % CHUNK), Math.floor(ck / G.cw) * CHUNK + Math.floor(col / CHUNK)];
  const column = (G, x, z) => [Math.floor((x - G.fx0) / VOXEL_MM), Math.floor((z - G.fz0) / VOXEL_MM)];

  // ---- the floors: each column's spans (bottom, top, material) ----
  // Snow and water must see exactly the same blocks and cell centres.
  // Visit one clipped rectangle per block, including the ground below it.
  function floorRects(G, cx, cz, visit) {
    const b = G.b, B = b.blocks, i0 = cx * CHUNK, k0 = cz * CHUNK;
    const x0 = G.fx0 + i0 * VOXEL_MM, z0 = G.fz0 + k0 * VOXEL_MM, x1 = x0 + CHUNK * VOXEL_MM, z1 = z0 + CHUNK * VOXEL_MM;
    const ids = [];
    window.Place.nearGround(b, x0 / 1000, z0 / 1000, x1 / 1000, z1 / 1000, (id) => { ids.push(id); });
    window.Place.near(b, x0 / 1000, z0 / 1000, x1 / 1000, z1 / 1000, (id) => { ids.push(id); });
    const half = VOXEL_MM / 2;
    for (const id of ids) {
      if (b.mechOf && b.mechOf[id] >= 0) continue;
      if (b.level[id] >= window.Place.GONE) continue;
      const o = 7 * id, m = B[o + 6];
      const a0 = Math.max(i0, ceilDiv(B[o] - G.fx0 - half, VOXEL_MM)), a1 = Math.min(i0 + CHUNK - 1, ceilDiv(B[o + 3] - G.fx0 - half, VOXEL_MM) - 1);
      const c0 = Math.max(k0, ceilDiv(B[o + 2] - G.fz0 - half, VOXEL_MM)), c1 = Math.min(k0 + CHUNK - 1, ceilDiv(B[o + 5] - G.fz0 - half, VOXEL_MM) - 1);
      if (a0 <= a1 && c0 <= c1) visit(a0 - i0, a1 - i0, c0 - k0, c1 - k0, B[o + 1], B[o + 4], m);
    }
  }
  function buildSpans(G, cx, cz) {
    const per = new Array(CELLS);
    floorRects(G, cx, cz, (x0, x1, z0, z1, bottom, top, mat) => {
      for (let z = z0; z <= z1; z++) for (let c = z * CHUNK + x0; c <= z * CHUNK + x1; c++) {
        (per[c] || (per[c] = [])).push(bottom, top, mat);
      }
    });
    const start = new Int32Array(CELLS + 1);
    let n = 0;
    for (let c = 0; c < CELLS; c++) { start[c] = n; n += per[c] ? per[c].length : 0; }
    start[CELLS] = n;
    const s = new Int32Array(n);
    for (let c = 0; c < CELLS; c++) if (per[c]) s.set(per[c], start[c]);
    return { start, s };
  }
  // (a column's spans are left in SP, SA, SE: the chunk's array and the
  // column's start and end in it, so the step makes no garbage)
  let SP = null, SA = 0, SE = 0, lastSpans = null, lastSpansCk = -1, lastSpansG = null;
  function colSpans(G, i, k) {
    const cx = Math.floor(i / CHUNK), cz = Math.floor(k / CHUNK), ck = (cz + 512) * 4096 + (cx + 512);
    let sp = lastSpansG === G && lastSpansCk === ck ? lastSpans : G.spans.get(ck);
    if (!sp) G.spans.set(ck, (sp = buildSpans(G, cx, cz)));
    lastSpans = sp; lastSpansCk = ck; lastSpansG = G;
    const c = (k - cz * CHUNK) * CHUNK + (i - cx * CHUNK);
    SP = sp.s; SA = sp.start[c]; SE = sp.start[c + 1];
  }
  // the highest top at or under y (ties: the lower material) of the
  // column colSpans left: FT, FM (FT null: none)
  let FT = null, FM = 0;
  function floorBelow(y) {
    const s = SP;
    FT = null; FM = 0;
    for (let q = SA; q < SE; q += 3) if (s[q + 1] <= y && (FT === null || s[q + 1] > FT || (s[q + 1] === FT && s[q + 2] < FM))) { FT = s[q + 1]; FM = s[q + 2]; }
    return FT !== null;
  }
  // whether a block in the column reaches under h
  function solidBelow(h) {
    const s = SP;
    for (let q = SA; q < SE; q += 3) if (s[q] < h) return true;
    return false;
  }
  function solidAt(h) {
    const s = SP;
    for (let q = SA; q < SE; q += 3) if (s[q] < h && s[q + 1] > h) return true;
    return false;
  }
  // whether chunk ck's box (and a column round it) meets any of `boxes`
  // ([x0, z0, x1, z1] mm), kept per chunk
  function chunkMeets(G, cache, ck, boxes) {
    let v = cache.get(ck);
    if (v === undefined) {
      const x0 = G.fx0 + (ck % G.cw) * CHUNK * VOXEL_MM - VOXEL_MM, z0 = G.fz0 + Math.floor(ck / G.cw) * CHUNK * VOXEL_MM - VOXEL_MM;
      const x1 = x0 + (CHUNK + 2) * VOXEL_MM, z1 = z0 + (CHUNK + 2) * VOXEL_MM;
      v = boxes.some((a) => a[0] < x1 && a[2] > x0 && a[1] < z1 && a[3] > z0);
      cache.set(ck, v);
    }
    return v;
  }
  // Below GONE a change of wear alone leaves every floor in place.
  // Keep the usual liquid wake-up, even if no geometry needs updating.
  function wakeLiquids(G) {
    for (const ck of G.chunks.keys()) G.active.add(ck);
    G.wakeAll = true;
  }
  function placeChanged(G, changes) {
    if (changes && changes.every(c => c.was.drop === c.drop && c.was.level < window.Place.GONE && c.level < window.Place.GONE)) {
      if (G.remote) post(G, { t: "wake" });
      else wakeLiquids(G);
      return;
    }
    if (G.remote) return R_.placeChanged(G);
    G.spans.clear();
    G.hollows = null;
    G.tops.clear(); // (slice 3)
    G.shares.clear();
    G.lees.clear(); // (slice 4)
    lastTopsG = null; lastShG = null; lastLeeG = null;
    G.snowAll = true;
    lastSpansG = null;
    G.grateChunks.clear();
    G.basinChunks.clear();
    for (const ck of G.chunks.keys()) { G.active.add(ck); G.redraw.add(ck); }
    G.wakeAll = true;
  }
  // column (i, k) and its four neighbours woken at step s (their water may
  // move next step)
  function marksOf(G, ck) {
    if (G.marksCk === ck && G.marksLast) return G.marksLast;
    let m = G.marks.get(ck);
    if (!m) G.marks.set(ck, (m = new Float64Array(CELLS).fill(-1)));
    G.marksCk = ck; G.marksLast = m;
    return m;
  }
  function wake(G, i, k, s) {
    const a = i % CHUNK, c = k % CHUNK;
    if (a > 0 && c > 0 && a < CHUNK - 1 && c < CHUNK - 1 && i < G.w - 1 && k < G.d - 1) {
      const m = marksOf(G, chunkOf(G, i, k)), q = c * CHUNK + a;
      m[q] = m[q - 1] = m[q + 1] = m[q - CHUNK] = m[q + CHUNK] = s;
      return;
    }
    for (let q = 0; q < 5; q++) {
      const ni = i + (q === 1 ? 1 : q === 2 ? -1 : 0), nk = k + (q === 3 ? 1 : q === 4 ? -1 : 0);
      if (!inField(G, ni, nk)) continue;
      marksOf(G, chunkOf(G, ni, nk))[colOf(ni, nk)] = s;
    }
  }
  function inGrate(G, i, k) {
    const x = G.fx0 + i * VOXEL_MM + VOXEL_MM / 2, z = G.fz0 + k * VOXEL_MM + VOXEL_MM / 2;
    for (const g of G.grates) if (x >= g[0] && x < g[2] && z >= g[1] && z < g[3]) return true;
    return false;
  }
  function held(G, levels, i, k) {
    const bs = G.b.plan.basins || [], ck = chunkOf(G, i, k);
    // (which basin each column of a chunk lies in, if any: kept)
    let idx = G.basinOf.get(ck);
    if (!idx) {
      idx = new Int16Array(CELLS).fill(-1);
      const i0 = (ck % G.cw) * CHUNK, k0 = Math.floor(ck / G.cw) * CHUNK;
      for (let c = 0; c < CELLS; c++) {
        const x = G.fx0 + (i0 + (c % CHUNK)) * VOXEL_MM + VOXEL_MM / 2, z = G.fz0 + (k0 + Math.floor(c / CHUNK)) * VOXEL_MM + VOXEL_MM / 2;
        for (let n = 0; n < bs.length; n++) {
          const a = bs[n].at;
          if (x >= a[0] && x < a[2] && z >= a[1] && z < a[3]) { idx[c] = n; break; }
        }
      }
      G.basinOf.set(ck, idx);
    }
    const n = idx[colOf(i, k)];
    if (n < 0) return null;
    const l = levels && Number.isFinite(levels[n]) ? levels[n] : bs[n].level;
    return l > bs[n].bottom ? l : null;
  }
  const cellAt = (G, ck, col, floor) => { const c = G.chunks.get(ck); return c ? c.find(col, floor) : null; };
  const stored = (G) => { let n = 0; for (const c of G.chunks.values()) for (const x of c.values()) n += x.water; return n; };

  function add(G, i, k, y, units, kind = WATER) {
    if (units <= 0 || !inField(G, i, k)) return;
    colSpans(G, i, k);
    if (!floorBelow(y)) return;
    const f = [FT, FM];
    const ck = chunkOf(G, i, k), col = colOf(i, k);
    let chunk = G.chunks.get(ck);
    if (!chunk) G.chunks.set(ck, (chunk = new Chunk()));
    const c = chunk.find(col, f[0]) || chunk.add(cellOf(col, f[0], f[1] & 255));
    c.water = Math.min(4294967295, c.water + units);
    if (kind !== WATER) {
      c.kind = c.dye === 0 ? kind : Math.max(c.kind, kind);
      c.dye = Math.min(Math.min(4294967295, c.dye + units), c.water);
    }
    G.poured += units;
    wake(G, i, k, G.step + 1);
    G.active.add(ck);
    G.redraw.add(ck);
  }
  function apply(G, ch, k = DEFAULTS) {
    if (ch.kind === "pour") {
      const [ci, ck] = column(G, ch.at[0], ch.at[2]), each = idiv(ch.units, 81);
      for (let dk = -4; dk <= 4; dk++) for (let di = -4; di <= 4; di++) {
        const extra = di === 0 && dk === 0 ? ch.units - each * 81 : 0;
        add(G, ci + di, ck + dk, ch.at[1] + FEET_MM, each + extra);
      }
    }
    // (slice 7) a liquid spilt; a flame lighting oil
    if (ch.kind === "spill") {
      const [ci, ck] = column(G, ch.at[0], ch.at[2]), each = idiv(ch.units, 9);
      for (let dk = -1; dk <= 1; dk++) for (let di = -1; di <= 1; di++) {
        const extra = di === 0 && dk === 0 ? ch.units - each * 9 : 0;
        add(G, ci + di, ck + dk, ch.at[1] + FEET_MM, each + extra, Math.min(OIL, ch.liquid));
      }
      // (fix-ups: blood on snow) and where snow lies, it is stained
      if (ch.liquid !== WATER) stain(G, ci, ck, ch.at[1], Math.min(OIL, ch.liquid), Math.max(1, Math.min(6, idiv(ch.units, SPILL_STAIN))), k.snow_most, true);
    }
    if (ch.kind === "stain") for (const s of ch.spots) { const [ci, ck] = column(G, s[0], s[2]); stain(G, ci, ck, s[1], Math.max(1, Math.min(OIL, ch.liquid)), Math.max(1, Math.min(15, s[3])), k.snow_most, false); }
    if (ch.kind === "ignite") ignite(G, ch.at, ch.r, k);
    if (ch.kind === "rain") G.rain = Math.max(0, Math.min(1000, ch.pm | 0));
    // (slice 3) the snow's changes
    if (ch.kind === "snow") G.snow = Math.max(0, Math.min(1000, ch.pm | 0));
    if (ch.kind === "fill") fill(G, ch.units);
    if (ch.kind === "press") press(G, ch.at, ch.dir, ch.hl, ch.hw, ch.keep, k.snow_most);
    if (ch.kind === "dig") dig(G, ch.at, ch.r, ch.dir, ch.bite, k.snow_most);
    if (ch.kind === "melt") melt(G, ch.at, ch.r, ch.units, ch.water, k.snow_most);
    // (slice 4) the wind
    if (ch.kind === "wind") { G.wind = Math.max(0, Math.min(1000, ch.pm | 0)); G.windDir = (((ch.dir | 0) % 360) + 360) % 360; G.gust = Math.max(0, Math.min(1000, ch.gust | 0)); }
    if (ch.kind === "fog") G.fog = Math.max(0, Math.min(1000, ch.pm | 0)); // (slice 5)
  }

  // ---- (slice 7) oil aflame (grid.rs's ignite, light, burn, flames) ----
  function ignite(G, at, r, k) {
    const r2 = r * r;
    for (const [i, kz, rx, rz] of columnsRound(G, at[0], at[2], Math.max(0, r))) {
      if (rx * rx + rz * rz >= r2) continue;
      colSpans(G, i, kz);
      if (!floorBelow(at[1] + PRESS_MM)) continue;
      const f = FT;
      if (Math.abs(f - at[1]) > PRESS_MM) continue;
      light(G, chunkOf(G, i, kz), colOf(i, kz), f, k);
    }
  }
  function light(G, ck, col, floor, k) {
    const c = cellAt(G, ck, col, floor);
    if (c && c.kind === OIL && c.dye >= k.oil_least && c.tint === 0) {
      c.tint = AFLAME;
      G.burning.add(ck);
      G.redraw.add(ck);
      G.active.add(ck);
    }
  }
  function burn(G, s, k) {
    if (G.burning.size === 0 || s % FIRE_EVERY !== 0) return;
    const per = Math.max(1, Math.trunc((k.oil_burn * FIRE_EVERY * STEP_MS) / 60000));
    const beside = [], woke = [];
    for (const ck of [...G.burning]) {
      const chunk = G.chunks.get(ck);
      if (!chunk) { G.burning.delete(ck); continue; }
      const ci0 = (ck % G.cw) * CHUNK, ck0 = Math.floor(ck / G.cw) * CHUNK;
      let any = false;
      for (const c of chunk.list) {
        if (c.tint === 0) continue;
        if (c.kind !== OIL || c.dye < k.oil_least) { c.tint = 0; continue; }
        const b = Math.min(per, c.dye);
        c.dye -= b; c.water -= b; G.dried += b;
        const i = ci0 + (c.col % CHUNK), kz = ck0 + Math.floor(c.col / CHUNK);
        woke.push(i, kz);
        if (c.dye < k.oil_least) { c.tint = 0; continue; }
        any = true;
        beside.push(i, kz, c.floor);
      }
      G.redraw.add(ck);
      G.active.add(ck);
      if (!any) G.burning.delete(ck);
    }
    for (let q = 0; q < woke.length; q += 2) wake(G, woke[q], woke[q + 1], s);
    const lit = [];
    for (let q = 0; q < beside.length; q += 3) {
      const i = beside[q], kz = beside[q + 1], f = beside[q + 2];
      for (let d = 0; d < 4; d++) {
        const ni = i + DIRS[d][0], nk = kz + DIRS[d][1];
        if (!inField(G, ni, nk)) continue;
        colSpans(G, ni, nk);
        if (!floorBelow(f + FIRE_STEP_MM)) continue;
        if (FT < f - FIRE_STEP_MM) continue;
        lit.push(chunkOf(G, ni, nk), colOf(ni, nk), FT);
      }
    }
    for (let q = 0; q < lit.length; q += 3) light(G, lit[q], lit[q + 1], lit[q + 2], k);
  }
  // the oil aflame as boxes (mm: x0 y0 z0 x1 y1 z1), one a 200 mm square
  // holding burning stacks (grid.rs's flames, the same order)
  function flames(G) {
    const cells = new Map();
    for (const ck of G.burning) {
      const chunk = G.chunks.get(ck);
      if (!chunk) continue;
      for (const c of chunk.list) {
        if (c.tint === 0) continue;
        const [i, kz] = ik(G, ck, c.col), key = Math.floor(kz / 10) * 100000 + Math.floor(i / 10);
        const was = cells.get(key);
        if (was === undefined || c.floor > was) cells.set(key, c.floor);
      }
    }
    return [...cells].sort((a, b) => a[0] - b[0]).slice(0, 64).map(([key, f]) => {
      const gk = Math.floor(key / 100000), gi = key - gk * 100000, x0 = G.fx0 + gi * 10 * VOXEL_MM, z0 = G.fz0 + gk * 10 * VOXEL_MM;
      return [x0, f, z0, x0 + 10 * VOXEL_MM, f + VOXEL_MM, z0 + 10 * VOXEL_MM];
    });
  }

  // ---- (slice 3) the snow (grid.rs's rules, line for line) ----
  const VOX = VOXEL_MM * PER_MM, SHELTER = 5, WALL_MM = 300, SHELTER_PM = 150, NOISE = 150, PRESS_MM = 400, MELT_MM = 1000, FALL_PER = 1200000;
  const NO_TOP = -2147483648;
  const spansKey = (cx, cz) => (cz + 512) * 4096 + (cx + 512);
  // chunk (cx, cz)'s tops: each column's highest top (mm, NO_TOP none) and its material
  let lastTopsG = null, lastTopsK = 0, lastTops = null, lastShG = null, lastShK = 0, lastSh = null;
  function topsFor(G, cx, cz) {
    const key = spansKey(cx, cz);
    if (lastTopsG === G && lastTopsK === key) return lastTops;
    let t = G.tops.get(key);
    if (!t) {
      // A snow query needs only the exposed top. Avoid allocating the
      // full stack of water spans, even when a roof covers many storeys.
      // As in floorBelow, break ties before narrowing the material ID.
      const top = new Int32Array(CELLS).fill(NO_TOP);
      const mat = G.b.plan.materials.length > 256 ? new Uint32Array(CELLS) : new Uint8Array(CELLS);
      floorRects(G, cx, cz, (x0, x1, z0, z1, bottom, y, m) => {
        for (let z = z0; z <= z1; z++) for (let c = z * CHUNK + x0; c <= z * CHUNK + x1; c++) {
          if (y > top[c] || (y === top[c] && m < mat[c])) { top[c] = y; mat[c] = m; }
        }
      });
      t = { top, mat: mat instanceof Uint8Array ? mat : new Uint8Array(mat) };
      G.tops.set(key, t);
    }
    lastTopsG = G; lastTopsK = key; lastTops = t;
    return t;
  }
  // column (i, k)'s highest top: TT (mm, NO_TOP none or out of the field) and TM its material
  let TT = NO_TOP, TM = 0;
  function topAt(G, i, k) {
    if (!inField(G, i, k)) { TT = NO_TOP; return false; }
    const t = topsFor(G, Math.floor(i / CHUNK), Math.floor(k / CHUNK)), c = colOf(i, k);
    TT = t.top[c]; TM = t.mat[c];
    return TT !== NO_TOP;
  }
  // the fallen snow's lie over a lattice of NOISE columns (per mille of the share)
  function lie(i, k) {
    const li = Math.floor(i / NOISE), lk = Math.floor(k / NOISE), fx = i - li * NOISE, fz = k - lk * NOISE, l = NOISE;
    const v = (a, b) => mix(mix(0x5a0f11ce, a), b) % 1000;
    const n = Math.floor(((v(li, lk) * (l - fx) + v(li + 1, lk) * fx) * (l - fz) + (v(li, lk + 1) * (l - fx) + v(li + 1, lk + 1) * fx) * fz) / (l * l));
    return n >= 720 ? 120 : n >= 620 ? 60 : n < 180 ? -60 : 0;
  }
  // column (i, k)'s share of the fallen snow (per mille), kept per chunk
  function shareAt(G, i, k) {
    if (!inField(G, i, k)) return 0;
    const key = spansKey(Math.floor(i / CHUNK), Math.floor(k / CHUNK)), c = colOf(i, k);
    let sh = lastShG === G && lastShK === key ? lastSh : G.shares.get(key);
    if (!sh) G.shares.set(key, (sh = new Uint16Array(CELLS).fill(65535)));
    lastShG = G; lastShK = key; lastSh = sh;
    if (sh[c] !== 65535) return sh[c];
    return (sh[c] = shareOf(G, i, k));
  }
  function shareOf(G, i, k) {
    if (!topAt(G, i, k)) return 0;
    const t = TT, mats = G.b.plan.materials;
    if ((mats[TM] && mats[TM].pattern === "water") || inGrate(G, i, k)) return 0;
    const x = G.fx0 + i * VOXEL_MM + VOXEL_MM / 2, z = G.fz0 + k * VOXEL_MM + VOXEL_MM / 2;
    if ((G.b.plan.basins || []).some((bs) => x >= bs.at[0] && x < bs.at[2] && z >= bs.at[1] && z < bs.at[3])) return 0;
    let near = 0;
    // (a neighbour in the same chunk read straight from its tops)
    const cx = Math.floor(i / CHUNK), cz = Math.floor(k / CHUNK), own = topsFor(G, cx, cz).top, a = i - cx * CHUNK, c = k - cz * CHUNK;
    out: for (let d = 1; d <= SHELTER; d++) {
      for (let q = 0; q < 4; q++) {
        const na = a + DIRS[q][0] * d, nc = c + DIRS[q][1] * d;
        const nt = na >= 0 && nc >= 0 && na < CHUNK && nc < CHUNK && inField(G, i + DIRS[q][0] * d, k + DIRS[q][1] * d) ? own[nc * CHUNK + na] : topAt(G, i + DIRS[q][0] * d, k + DIRS[q][1] * d) ? TT : NO_TOP;
        if (nt !== NO_TOP && nt >= t + WALL_MM) { near = d; break out; }
      }
    }
    const shelter = near > 0 ? (SHELTER + 1 - near) * SHELTER_PM : 0;
    return Math.max(0, Math.min(1200, 1000 + lie(i, k) - shelter));
  }
  // the snow on a column of share s and lee share lee whose stack on its top is c (hundredths of a mm)
  function snowOfCell(G, c, s, lee, most) {
    if (c && c.fell > 0) {
      const p = c.packed * VOX, grown = Math.floor((Math.max(0, G.fallen - (c.fell - 1)) * s) / 1000);
      return p + Math.min(c.loose + grown, Math.max(0, most - p));
    }
    const drift = s > 0 ? Math.floor((G.drifted * lee) / 1000) : 0;
    return Math.max(0, Math.min(Math.floor((G.fallen * s) / 1000) + drift, most));
  }
  // ---- (slice 4) the drifts (grid.rs's lee_at, lee_of, drift) ----
  const LEE_COLS = 75, LEE_STEP = 4, LEE_PM = 1500, OPEN_PM = 150, ERODE = 4, NO_LEE = -32768;
  const OCTANTS = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
  const octant = (dir) => Math.floor(((((dir | 0) % 360) + 360) % 360 + 22) / 45) % 8;
  let lastLeeG = null, lastLeeK = 0, lastLee = null;
  // column (i, k)'s lee share (per mille) for the octant drifted toward:
  // 0 while nothing has drifted (`always`: worked out anyway, to draw)
  function leeAt(G, i, k, always = false) {
    if ((!always && G.drifted === 0) || !inField(G, i, k)) return 0;
    const key = spansKey(Math.floor(i / CHUNK), Math.floor(k / CHUNK)), c = colOf(i, k);
    let l = lastLeeG === G && lastLeeK === key ? lastLee : G.lees.get(key);
    if (!l) G.lees.set(key, (l = new Int16Array(CELLS).fill(NO_LEE)));
    lastLeeG = G; lastLeeK = key; lastLee = l;
    if (l[c] !== NO_LEE) return l[c];
    const v = leeOf(G, i, k);
    l[c] = v;
    return v;
  }
  // chunk (cx, cz)'s highest top (mm; NO_TOP none or out of the field), kept
  // with its tops (which stand until the place changes)
  function mostOf(G, cx, cz) {
    if (cx < 0 || cz < 0 || cx * CHUNK >= G.w || cz * CHUNK >= G.d) return NO_TOP;
    const t = topsFor(G, cx, cz);
    if (t.most === undefined) { let m = NO_TOP; for (let c = 0; c < CELLS; c++) if (t.top[c] > m) m = t.top[c]; t.most = m; }
    return t.most;
  }
  function leeOf(G, i, k) {
    if (!topAt(G, i, k)) return 0;
    const t = TT, [dx, dz] = OCTANTS[G.driftOct % 8];
    // (the same answer, sooner: nothing upwind within reach, the chunks it
    // could lie in, stands a wall above this top; LEE_COLS < CHUNK)
    const cx = Math.floor(i / CHUNK), cz = Math.floor(k / CHUNK);
    let most = Math.max(mostOf(G, cx, cz), mostOf(G, cx - dx, cz), mostOf(G, cx, cz - dz), mostOf(G, cx - dx, cz - dz));
    if (most < t + WALL_MM) return -OPEN_PM;
    for (let d = 1; d <= LEE_COLS; d += LEE_STEP) {
      if (topAt(G, i - dx * d, k - dz * d) && TT >= t + WALL_MM) return Math.trunc((LEE_PM * (LEE_COLS + 1 - d)) / LEE_COLS);
    }
    return -OPEN_PM;
  }
  function drift(G, k) {
    if (G.fallen === 0 || k.drift_fall <= 0 || G.wind <= k.drift_least) return;
    const eff = Math.trunc(((G.wind - k.drift_least) * 1000) / Math.max(1, 1000 - k.drift_least));
    const oct = octant(G.windDir);
    if (oct !== G.driftOct && G.drifted === 0) { G.driftOct = oct; G.driftRem = 0; G.lees.clear(); lastLeeG = null; }
    if (oct !== G.driftOct) {
      const rem = G.driftRem + ERODE * 1000 * k.drift_fall * PER_MM;
      G.drifted = Math.max(0, G.drifted - Math.floor(rem / FALL_PER));
      G.driftRem = rem % FALL_PER;
    } else {
      const rem = G.driftRem + eff * k.drift_fall * PER_MM, was = G.drifted;
      G.drifted = Math.min(G.drifted + Math.floor(rem / FALL_PER), Math.max(G.fallen, was));
      G.driftRem = rem % FALL_PER;
    }
  }
  // column (i, k)'s snow now: SH_T its top, SH_S its snow, SH_P its packed voxels; false over nothing
  let SH_T = 0, SH_S = 0, SH_P = 0, SH_M = 0;
  function snowHere(G, i, k, most) {
    if (!topAt(G, i, k)) return false;
    const t = TT, m = TM, s = shareAt(G, i, k), lee = leeAt(G, i, k), c = cellAt(G, chunkOf(G, i, k), colOf(i, k), t);
    SH_T = t; SH_M = m; SH_S = snowOfCell(G, c, s, lee, most); SH_P = c && c.fell > 0 ? c.packed : 0;
    return true;
  }
  function stamp(G, i, k, top, mat, packed, loose) {
    const ck = chunkOf(G, i, k), col = colOf(i, k);
    let chunk = G.chunks.get(ck);
    if (!chunk) G.chunks.set(ck, (chunk = new Chunk()));
    const c = chunk.find(col, top) || chunk.add(cellOf(col, top, mat));
    c.packed = packed;
    c.loose = Math.min(4294967295, Math.max(0, loose));
    c.fell = Math.min(4294967295, G.fallen + 1);
    G.redraw.add(ck);
    snowTouched(G, ck);
  }
  // (the chunk's snow drawn again, and the ones whose edges meet it)
  function snowTouched(G, ck) {
    G.snowDirty.add(ck);
    if (ck % G.cw > 0) G.snowDirty.add(ck - 1);
    if (ck >= G.cw) G.snowDirty.add(ck - G.cw);
  }
  // the columns whose middles lie in the box round (x, z), k then i: [i, k, dx, dz] each
  function columnsRound(G, x, z, r) {
    const [i0, k0] = column(G, x - r, z - r), [i1, k1] = column(G, x + r, z + r), out = [];
    for (let k = Math.max(0, k0); k <= Math.min(G.d - 1, k1); k++) for (let i = Math.max(0, i0); i <= Math.min(G.w - 1, i1); i++) {
      out.push([i, k, G.fx0 + i * VOXEL_MM + VOXEL_MM / 2 - x, G.fz0 + k * VOXEL_MM + VOXEL_MM / 2 - z]);
    }
    return out;
  }
  function fill(G, units) {
    G.fallen = Math.max(0, units | 0);
    G.fallRem = 0;
    G.drifted = 0; G.driftRem = 0; // (slice 4)
    G.snowOn = false; // (what is drawn is worked out again)
    for (const [ck, chunk] of [...G.chunks]) {
      let changed = false;
      for (let q = chunk.list.length - 1; q >= 0; q--) {
        const c = chunk.list[q];
        if (c.fell > 0 || c.packed > 0 || c.loose > 0 || c.stain > 0) { c.packed = 0; c.loose = 0; c.fell = 0; c.stain = 0; c.bled = 0; changed = true; }
        if (!(c.water > 0 || c.flow[0] || c.flow[1] || c.flow[2] || c.flow[3] || c.ice > 0)) chunk.remove(c);
      }
      if (changed) G.redraw.add(ck);
      if (chunk.size === 0) { G.chunks.delete(ck); G.marks.delete(ck); G.marksLast = null; G.redraw.add(ck); }
    }
    G.snowAll = true;
  }
  function press(G, at, dir, hl, hw, keep, most) {
    for (const [i, k, rx, rz] of columnsRound(G, at[0], at[2], hl + hw)) {
      const u = Math.trunc((rx * dir[0] + rz * dir[1]) / 1000), v = Math.trunc((rz * dir[0] - rx * dir[1]) / 1000);
      if (Math.abs(u) > hl || Math.abs(v) > hw) continue;
      if (!snowHere(G, i, k, most)) continue;
      const t = SH_T, snow = SH_S, p = SH_P, m = SH_M;
      if (snow <= 0 || Math.abs(t - at[1]) > PRESS_MM) continue;
      const packed = p * VOX + Math.floor(((snow - p * VOX) * keep) / 1000);
      const np = Math.max(p, Math.min(Math.floor((packed + VOX / 2) / VOX), Math.floor(snow / VOX)));
      stamp(G, i, k, t, m, Math.min(65535, np), Math.max(0, packed - np * VOX));
    }
  }
  function take(G, at, r, units, reach, most) {
    const r2 = r * r, out = [];
    if (r <= 0 || units <= 0) return out;
    for (const [i, k, rx, rz] of columnsRound(G, at[0], at[2], r)) {
      const d2 = rx * rx + rz * rz;
      if (d2 >= r2) continue;
      if (!snowHere(G, i, k, most)) continue;
      const t = SH_T, snow = SH_S, p = SH_P, m = SH_M;
      if (snow <= 0 || Math.abs(t - at[1]) > reach) continue;
      const lost = Math.min(Math.floor((units * (r2 - d2)) / r2), snow);
      if (lost <= 0) continue;
      const left = snow - lost, np = Math.min(p, Math.floor(left / VOX));
      stamp(G, i, k, t, m, np, left - np * VOX);
      out.push([i, k, t, lost]);
    }
    return out;
  }
  function dig(G, at, r, dir, bite, most) {
    let thrown = 0;
    for (const t of take(G, at, r, bite, PRESS_MM, most)) thrown += t[3];
    if (thrown <= 0) return;
    const tx = at[0] + Math.trunc((dir[0] * r * 3) / 2000), tz = at[2] + Math.trunc((dir[1] * r * 3) / 2000), h = Math.max(Math.trunc(r / 2), VOXEL_MM);
    const lands = [];
    for (const [i, k, rx, rz] of columnsRound(G, tx, tz, h)) {
      if (rx * rx + rz * rz >= h * h) continue;
      if (topAt(G, i, k) && Math.abs(TT - at[1]) <= PRESS_MM && shareAt(G, i, k) > 0) lands.push([i, k]);
    }
    if (!lands.length) return;
    const count = lands.length, each = Math.floor(thrown / count);
    for (let n = 0; n < count; n++) {
      const [i, k] = lands[n], add = n === 0 ? thrown - each * (count - 1) : each;
      if (!snowHere(G, i, k, most)) continue;
      stamp(G, i, k, SH_T, SH_M, SH_P, SH_S - SH_P * VOX + add);
    }
  }
  // (fix-ups: blood on snow, grid.rs's stain) column (i, k)'s snow stained
  // by n of a liquid of `kind` landed at height y (mm), the four round it
  // by a quarter of what it gained
  const STAIN_OVER_MM = 800, SPILL_STAIN = 250, STAIN_BURIED = 1500;
  function stain(G, i, k, y, kind, n, most, spill) {
    let m = n;
    const round = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]];
    for (let q = 0; q < 5; q++) {
      const [di, dk] = round[q];
      if (!snowHere(G, i + di, k + dk, most)) { if (q === 0) return; continue; }
      const t = SH_T, snow = SH_S, mat = SH_M;
      if (snow < VOX / 2 || t > y + FEET_MM || (!spill && y - t > STAIN_OVER_MM) || (spill && Math.abs(t - y) > PRESS_MM)) { if (q === 0) return; continue; }
      const ck = chunkOf(G, i + di, k + dk), col = colOf(i + di, k + dk), bled = Math.min(4294967295, G.fallen + 1);
      let chunk = G.chunks.get(ck);
      if (!chunk) G.chunks.set(ck, (chunk = new Chunk()));
      const c = chunk.find(col, t) || chunk.add(cellOf(col, t, mat));
      const buried = c.stain > 0 && bled - c.bled > STAIN_BURIED;
      const wk = buried ? 0 : c.stain >> 4, wn = buried ? 0 : c.stain & 15;
      const nn = Math.min(15, wn + m);
      c.stain = (Math.max(wk, kind) << 4) | nn;
      c.bled = bled;
      G.redraw.add(ck);
      snowTouched(G, ck);
      // (the four round take a quarter of what the middle gained: it soaks out)
      if (q === 0) { m = (nn >> 2) - (wn >> 2); if (m === 0) return; }
    }
  }
  function melt(G, at, r, units, water, most) {
    for (const [i, k, t, lost] of take(G, at, r, units, MELT_MM, most)) add(G, i, k, t, Math.floor((lost * water) / 1000));
  }
  // (slice 2) the highest top over column (i, k)'s middle, straight from
  // the place's blocks (no chunk's spans made): [top, material] or null
  function columnTop(G, i, k) {
    const b = G.b, B = b.blocks, half = VOXEL_MM / 2;
    const x = G.fx0 + i * VOXEL_MM + half, z = G.fz0 + k * VOXEL_MM + half;
    const ids = new Set();
    window.Place.nearGround(b, (x - 1) / 1000, (z - 1) / 1000, (x + 1) / 1000, (z + 1) / 1000, (id) => { ids.add(id); });
    window.Place.near(b, (x - 1) / 1000, (z - 1) / 1000, (x + 1) / 1000, (z + 1) / 1000, (id) => { ids.add(id); });
    let best = null;
    for (const id of ids) {
      if (b.mechOf && b.mechOf[id] >= 0) continue;
      if (b.level[id] >= window.Place.GONE) continue;
      const o = 7 * id, m = B[o + 6];
      const a0 = ceilDiv(B[o] - G.fx0 - half, VOXEL_MM), a1 = ceilDiv(B[o + 3] - G.fx0 - half, VOXEL_MM) - 1;
      const c0 = ceilDiv(B[o + 2] - G.fz0 - half, VOXEL_MM), c1 = ceilDiv(B[o + 5] - G.fz0 - half, VOXEL_MM) - 1;
      if (i < a0 || i > a1 || k < c0 || k > c1) continue;
      if (best === null || B[o + 4] > best[0] || (B[o + 4] === best[0] && m < best[1])) best = [B[o + 4], m];
    }
    return best;
  }
  // (slice 2) the hollows (grid.rs's hollows_of, the same picks): the
  // field cut into squares of n chunks a side; in each, of HOLLOW_TRIES
  // columns picked by mix, the one whose highest top is lowest
  function hollowsOf(G, n) {
    const side = n * CHUNK, rw = ceilDiv(G.w, side), rd = ceilDiv(G.d, side), out = [];
    const bs = G.b.plan.basins || [], mats = G.b.plan.materials;
    for (let rz = 0; rz < rd; rz++) for (let rx = 0; rx < rw; rx++) {
      let best = null;
      for (let t = 0; t < HOLLOW_TRIES; t++) {
        const h = mix(mix(mix(0x005eed0d, rx), rz), t);
        const i = rx * side + (h % side), k = rz * side + (mix(h, 0x9e37) % side);
        if (!inField(G, i, k) || inGrate(G, i, k)) continue;
        const x = G.fx0 + i * VOXEL_MM + VOXEL_MM / 2, z = G.fz0 + k * VOXEL_MM + VOXEL_MM / 2;
        if (bs.some((w) => x >= w.at[0] && x < w.at[2] && z >= w.at[1] && z < w.at[3])) continue;
        const ct = columnTop(G, i, k);
        if (!ct) continue;
        if (mats[ct[1]] && mats[ct[1]].pattern === "water") continue;
        if (best === null || ct[0] < best.top) best = { i, k, top: ct[0] };
      }
      if (best) out.push(caught(G, best));
    }
    return out;
  }
  // (fix 9, 2026-12-09) A hollow in a `catch`'s footprint (the plan's: a
  // stepped floor) gives its rain at the catch's point instead, its
  // lowest, as part of one pool (rain.pool_l, not a puddle's
  // rain.puddle_l); grid.rs's `caught`.
  function caught(G, h) {
    const x = G.fx0 + h.i * VOXEL_MM + VOXEL_MM / 2, z = G.fz0 + h.k * VOXEL_MM + VOXEL_MM / 2;
    const c = (G.b.plan.catches || []).find((c) => x >= c.at[0] && x < c.at[2] && z >= c.at[1] && z < c.at[3]);
    if (!c) return h;
    const i = Math.floor((c.to[0] - G.fx0) / VOXEL_MM), k = Math.floor((c.to[1] - G.fz0) / VOXEL_MM);
    const ct = inField(G, i, k) ? columnTop(G, i, k) : null;
    return ct ? { i, k, top: ct[0], pool: true } : h;
  }
  // (slice 2) the rain this step: each hollow, every FEED_S seconds (at
  // the steps where its number × FEED_SKEW and the step sum to a multiple
  // of SETTLE × FEED_S), while the water held in its chunk and the eight
  // round it is under its puddle (rain.puddle_l × the strength's share),
  // takes FEED_S seconds of rain.hollow_l_min × the share (at most what
  // the puddle lacks) on its column. A puddle filled rests (and sleeps);
  // what seeps away is made up now and then.
  function rainOn(G, s, k) {
    if (!(G.rain > 0) || !(k.hollow_ml_min > 0) || !(k.puddle_ml > 0)) return;
    if (!G.hollows || G.hollowsN !== k.hollow_chunks) { G.hollows = hollowsOf(G, k.hollow_chunks); G.hollowsN = k.hollow_chunks; }
    const units = idiv(G.rain * k.hollow_ml_min * 250 * FEED_S, 60000), puddle = idiv(G.rain * k.puddle_ml * 250, 1000), pool = idiv(G.rain * k.pool_ml * 250, 1000);
    if (units <= 0) return;
    for (let n = 0; n < G.hollows.length; n++) {
      if ((s + n * FEED_SKEW) % (SETTLE * FEED_S) !== 0) continue;
      const h = G.hollows[n], cx = Math.floor(h.i / CHUNK), cz = Math.floor(h.k / CHUNK);
      // (what its own chunk and the eight round it hold)
      let held = 0;
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        if (cx + dx < 0 || cx + dx >= G.cw || cz + dz < 0) continue;
        const chunk = G.chunks.get((cz + dz) * G.cw + cx + dx);
        if (chunk) for (const c of chunk.list) held += c.water;
      }
      const full = h.pool ? pool : puddle; // (fix 9: a catch's pool)
      if (held >= full) continue;
      add(G, h.i, h.k, h.top, Math.min(units, full - held));
    }
  }
  // A chunk's settling, once a second (at the steps where its key and the
  // step sum to a multiple of SETTLE): what soaks into its floors (a
  // minute's `rate` spread over the seconds), then each film thinner than
  // `dry` gone (dried). A chunk that changed is stepped again; one whose
  // stacks no longer move sleeps between.
  function settle(G, s, k, soakOf) {
    const per = (rate, n) => idiv(rate * n * SETTLE * STEP_MS, 60000);
    const wash = Math.trunc((k.wash * G.rain) / 1000);
    for (const [ck, chunk] of G.chunks) {
      if ((s + ck) % SETTLE !== 0) continue;
      const n = (s + ck) / SETTLE;
      let changed = false;
      const ci0 = (ck % G.cw) * CHUNK, ck0 = Math.floor(ck / G.cw) * CHUNK;
      // (slice 7) the rain on the stained stacks open to the sky
      const washed = Math.max(0, per(wash, n) - per(wash, n - 1));
      let open = null;
      if (washed > 0) for (const c of chunk.list) {
        if (!(c.dye > 0)) continue;
        colSpans(G, ci0 + (c.col % CHUNK), ck0 + Math.floor(c.col / CHUNK));
        let up = true;
        for (let q = SA; q < SE; q += 3) if (SP[q + 1] > c.floor) { up = false; break; }
        if (up) (open || (open = new Set())).add(c);
      }
      for (let q = chunk.list.length - 1; q >= 0; q--) {
        const c = chunk.list[q];
        if (!(c.water > 0)) continue;
        const was = c.water;
        if (open && open.has(c)) {
          c.water = Math.min(4294967295, c.water + washed);
          G.poured += washed;
          wake(G, ci0 + (c.col % CHUNK), ck0 + Math.floor(c.col / CHUNK), s);
          changed = true;
        }
        const wet = c.water, rate = soakOf[c.mat] || 0;
        if (rate > 0) {
          const a = Math.min(c.water, idiv(rate * n * SETTLE * STEP_MS, 60000) - idiv(rate * (n - 1) * SETTLE * STEP_MS, 60000));
          if (a > 0) { c.water -= a; G.soaked += a; changed = true; }
        }
        // (slice 2) what seeps away on any floor
        if (k.seep > 0) {
          const a = Math.min(c.water, idiv(k.seep * n * SETTLE * STEP_MS, 60000) - idiv(k.seep * (n - 1) * SETTLE * STEP_MS, 60000));
          if (a > 0) { c.water -= a; G.dried += a; changed = true; }
        }
        // (slice 7) what soaked and seeped took its share of the dye
        if (c.dye > 0 && c.water < wet) c.dye = idiv(c.dye * c.water, wet);
        if (c.water > 0 && c.water < dryOf(c, k)) { G.dried += c.water; c.water = 0; c.dye = 0; changed = true; }
        if (c.dye === 0 && c.kind !== WATER) { c.kind = WATER; changed = true; }
        // (slice 2: a stack only thinned does not wake its neighbours (its
        // top fell no more than theirs did); one dried away does)
        if (c.water !== was && c.water === 0) wake(G, ci0 + (c.col % CHUNK), ck0 + Math.floor(c.col / CHUNK), s);
        if (!(c.water > 0 || c.flow[0] || c.flow[1] || c.flow[2] || c.flow[3] || c.packed > 0 || c.loose > 0 || c.ice > 0 || c.fell > 0 || c.stain > 0)) chunk.remove(c);
      }
      if (changed) {
        G.active.add(ck);
        G.redraw.add(ck);
        if (chunk.size === 0) G.chunks.delete(ck);
      }
    }
  }

  const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const GONE = -1, NONE = -2;
  // (the step's scratch on each stack: its new outflows nf, their targets
  // nt (a stack's key, GONE or NONE) and chunks nck, what a grate takes nd
  // (−1 none))
  const OUTS = [], EMPTIES = [];
  const NO_MARKS = new Float64Array(CELLS).fill(-1);
  function step(G, levels, k = DEFAULTS) {
    const s = G.step + 1;
    if (G.pending.length) {
      const due = G.pending.filter((p) => p.step <= s);
      G.pending = G.pending.filter((p) => p.step > s);
      for (const p of due) apply(G, p, k);
    }
    rainOn(G, s, k); // (slice 2)
    // (slice 3) the snow falls (grid.rs's step)
    if (G.snow > 0 && k.snow_fall > 0) {
      const rem = G.fallRem + G.snow * k.snow_fall * PER_MM;
      G.fallen = Math.min(G.fallen + Math.floor(rem / FALL_PER), Math.max(k.snow_most * 2, G.fallen));
      G.fallRem = rem % FALL_PER;
    }
    drift(G, k); // (slice 4) the wind drifts the snow lying
    G.step = s;
    if (G.chunks.size === 0) { G.active.clear(); return; }
    const mats = G.b.plan.materials, soakOf = mats.map((m) => (m.pattern === "grass" ? k.soak_grass : m.pattern === "earth" ? k.soak_earth : 0));
    settle(G, s, k, soakOf);
    const kAt = `${k.flow_pm} ${k.keep_pm} ${k.film} ${k.still} ${k.dry} ${k.blood_film} ${k.blood_dry} ${k.blood_flow_pm} ${k.oil_film} ${k.oil_dry} ${k.wash} ${k.oil_burn} ${k.oil_least}`;
    if (kAt !== G.knobsAt) { G.knobsAt = kAt; G.wakeAll = true; }
    const all = G.wakeAll;
    G.wakeAll = false;
    const todo = new Set();
    for (const ck of G.active) {
      const cx = ck % G.cw, cz = Math.floor(ck / G.cw);
      for (let q = 0; q < 5; q++) {
        const nx = cx + (q === 1 ? 1 : q === 2 ? -1 : 0), nz = cz + (q === 3 ? 1 : q === 4 ? -1 : 0);
        if (nx < 0 || nz < 0 || nx >= G.cw) continue;
        const n = nz * G.cw + nx;
        if (G.chunks.has(n)) todo.add(n);
      }
    }
    const keep = k.keep_pm, gain0 = k.flow_pm, film0 = k.film, still = k.still;
    // pass 1: each stack's outflows, from the tops as they were
    const outs = OUTS;
    outs.length = 0;
    const basinBoxes = (G.b.plan.basins || []).map((w) => w.at);
    for (const ck of todo) {
      const nearGrate = chunkMeets(G, G.grateChunks, ck, G.grates), nearBasin = chunkMeets(G, G.basinChunks, ck, basinBoxes);
      const ci0 = (ck % G.cw) * CHUNK, ck0 = Math.floor(ck / G.cw) * CHUNK;
      // (a stack at rest whose water and whose neighbours' did not change
      // last step would find no outflow again: asleep, passed over)
      const marks = all || nearBasin ? null : G.marks.get(ck) || NO_MARKS;
      for (const c of G.chunks.get(ck).values()) {
        const cf = c.flow;
        if (cf[0] === 0 && cf[1] === 0 && cf[2] === 0 && cf[3] === 0 && (c.water === 0 || (marks && marks[c.col] < s - 1))) continue;
        const i = ci0 + (c.col % CHUNK), kz = ck0 + Math.floor(c.col / CHUNK);
        const nf = c.nf, nt = c.nt, nck = c.nck;
        nf[0] = nf[1] = nf[2] = nf[3] = 0;
        nt[0] = nt[1] = nt[2] = nt[3] = NONE;
        c.nd = -1; c.ck = ck;
        const ny = c.ny;
        ny[0] = ny[1] = ny[2] = ny[3] = 0;
        c.ok = c.kind;
        if (nearGrate && inGrate(G, i, kz)) { c.nd = c.water; ny[0] = c.dye; outs.push(c); continue; }
        const water = c.water;
        // (a film too thin to run, at rest: nothing to do; slice 7: the film
        // and the push by the liquid's kind and share)
        const film = c.dye > 0 ? filmOf(c, k) : film0, gain = c.dye > 0 ? gainOf(c, k) : gain0;
        if (water < film && cf[0] === 0 && cf[1] === 0 && cf[2] === 0 && cf[3] === 0) continue;
        outs.push(c);
        const top = topOf(c.floor, c);
        if (water >= film) {
          const topMm = ceilDiv(top, PER_MM), rest = cf[0] === 0 && cf[1] === 0 && cf[2] === 0 && cf[3] === 0;
          for (let d = 0; d < 4; d++) {
            const ni = i + (d === 0 ? 1 : d === 1 ? -1 : 0), nk = kz + (d === 2 ? 1 : d === 3 ? -1 : 0);
            colSpans(G, ni, nk);
            let to, topN, toCk = 0;
            if (!floorBelow(topMm)) {
              // (a step up past its top: stopped; nothing under it at all: gone)
              if (solidBelow(topMm)) continue;
              to = GONE; topN = -1e15;
            } else {
              const f0 = FT;
              if (solidAt(Math.max(c.floor, f0) + 1)) continue;
              if (!inField(G, ni, nk)) { to = GONE; topN = f0 * PER_MM; }
              else {
                const l = nearBasin ? held(G, levels, ni, nk) : null;
                if (l !== null && f0 < l) { to = GONE; topN = l * PER_MM; }
                else {
                  toCk = Math.floor(nk / CHUNK) * G.cw + Math.floor(ni / CHUNK);
                  to = (Math.max(-FLOOR_OFF, Math.min(FLOOR_MAX, f0)) + FLOOR_OFF) * CELLS + (nk % CHUNK) * CHUNK + (ni % CHUNK);
                  const ch = G.chunks.get(toCk), n = ch ? ch.find((nk % CHUNK) * CHUNK + (ni % CHUNK), f0) : null;
                  topN = n ? f0 * PER_MM + (n.packed + n.ice) * VOXEL_MM * PER_MM + n.loose + n.water : f0 * PER_MM;
                }
              }
            }
            // (tops within `still` of each other do not push: a pool at rest sleeps)
            const diff = Math.min(top - topN - (rest ? still : 0), 2147483647);
            const f = Math.floor((cf[d] * keep) / 1000) + Math.floor((diff * gain) / 1000);
            nf[d] = f < 0 ? 0 : f > 2147483647 ? 2147483647 : f;
            nt[d] = to;
            nck[d] = toCk;
          }
          const sum = nf[0] + nf[1] + nf[2] + nf[3];
          if (sum > water) for (let d = 0; d < 4; d++) nf[d] = idiv(nf[d] * water, sum);
          // (slice 7) the dye goes with the water by its share (grid.rs's)
          const dye = c.dye;
          if (dye > 0) {
            const out = nf[0] + nf[1] + nf[2] + nf[3], gone = dye - idiv(dye * (water - out), water);
            let given = 0;
            for (let d = 0; d < 4; d++) { const x = idiv(nf[d] * dye, water); ny[d] = x; given += x; }
            let over = gone - given;
            for (let d = 0; d < 4; d++) { const give = Math.max(0, Math.min(nf[d] - ny[d], over)); ny[d] += give; over -= give; }
          }
        }
      }
    }
    G.computed = outs.length;
    // pass 2: the water moves
    const moved = new Set(), empties = EMPTIES;
    for (let q = 0; q < outs.length; q++) {
      const c = outs[q], bw = c.water, bf = c.flow, nf = c.nf;
      const drain = c.nd >= 0;
      const ny = c.ny;
      if (drain) {
        G.drained += c.nd;
        c.water -= c.nd;
        c.dye = Math.max(0, c.dye - ny[0]);
        nf[0] = nf[1] = nf[2] = nf[3] = 0;
      } else {
        c.water = c.water - (nf[0] + nf[1] + nf[2] + nf[3]);
        c.dye = c.dye - (ny[0] + ny[1] + ny[2] + ny[3]);
      }
      if (bw !== c.water) wake(G, (c.ck % G.cw) * CHUNK + (c.col % CHUNK), Math.floor(c.ck / G.cw) * CHUNK + Math.floor(c.col / CHUNK), s);
      if (bw !== c.water || bf[0] !== nf[0] || bf[1] !== nf[1] || bf[2] !== nf[2] || bf[3] !== nf[3] || nf[0] || nf[1] || nf[2] || nf[3]) moved.add(c.ck);
      c.flow = nf;
      c.nf = bf;
      if (c.water === 0 && nf[0] === 0 && nf[1] === 0 && nf[2] === 0 && nf[3] === 0) empties.push(c);
      if (drain) continue;
      for (let d = 0; d < 4; d++) {
        const f = nf[d];
        if (f === 0) continue;
        const to = c.nt[d];
        if (to === NONE) continue;
        if (to === GONE) { G.drained += f; continue; }
        const nck = c.nck[d];
        let chunk = G.chunks.get(nck);
        if (!chunk) G.chunks.set(nck, (chunk = new Chunk()));
        const col = keyCol(to), f0 = keyFloor(to);
        let n = chunk.find(col, f0);
        if (!n) {
          colSpans(G, (nck % G.cw) * CHUNK + (col % CHUNK), Math.floor(nck / G.cw) * CHUNK + Math.floor(col / CHUNK));
          n = chunk.add(cellOf(col, f0, floorBelow(f0) ? FM & 255 : 255));
        }
        n.water = Math.min(4294967295, n.water + f);
        // (slice 7) the dye with it; the mix named by the higher kind
        if (ny[d] > 0) { n.dye = Math.min(4294967295, n.dye + ny[d]); if (c.ok > n.kind) n.kind = c.ok; }
        wake(G, (nck % G.cw) * CHUNK + (n.col % CHUNK), Math.floor(nck / G.cw) * CHUNK + Math.floor(n.col / CHUNK), s);
        moved.add(nck);
      }
    }
    // (slice 7) a stack whose dye all ran off is water again
    for (let q = 0; q < outs.length; q++) { const c = outs[q]; if (c.ok !== WATER && c.dye === 0) c.kind = WATER; }
    outs.length = 0;
    // the empty stacks go (each was stepped, so its chunk moved)
    for (let q = 0; q < empties.length; q++) {
      const c = empties[q];
      if (c.water > 0 || c.packed > 0 || c.loose > 0 || c.ice > 0 || c.fell > 0 || c.stain > 0) continue;
      const chunk = G.chunks.get(c.ck);
      chunk.remove(c);
      if (chunk.size === 0) { G.chunks.delete(c.ck); G.marks.delete(c.ck); G.marksLast = null; }
    }
    empties.length = 0;
    for (const ck of moved) G.redraw.add(ck);
    G.active = moved;
    burn(G, s, k); // (slice 7) the oil aflame
  }

  function hash(G) {
    let sum = 0;
    for (const [ck, chunk] of G.chunks) for (const c of chunk.values()) {
      let h = mix(0x811c9dc5, ck);
      h = mix(mix(mix(mix(mix(mix(mix(h, c.col), c.floor >>> 0), c.mat), c.packed), c.loose), c.ice), c.water);
      h = mix(mix(mix(mix(mix(mix(mix(h, c.kind), c.tint), c.flow[0]), c.flow[1]), c.flow[2]), c.flow[3]), c.fell);
      if (c.dye > 0) h = mix(h, c.dye); // (slice 7)
      if (c.stain > 0) h = mix(mix(h, c.stain), c.bled); // (fix-ups: the stain on its snow)
      sum = (sum + h) >>> 0;
    }
    // (slice 3) and the snow fallen
    sum = (sum + mix(mix(mix(0x5e0f, G.fallen), G.fallRem), G.snow)) >>> 0;
    // (slice 4) and the wind and the drift
    sum = (sum + mix(mix(mix(mix(mix(mix(0x3a1d, G.wind), G.windDir), G.gust), G.drifted), G.driftRem), G.driftOct)) >>> 0;
    // (slice 5) and the fog, while there is any
    return G.fog > 0 ? (sum + mix(0xf06, G.fog)) >>> 0 : sum;
  }

  // ---- the wire ----
  // the `grid` frame: `at <epoch> <step>`, a `c` line a stack, the changes to come
  function load(G, msg) {
    G.chunks.clear();
    G.burning.clear();
    G.active.clear();
    G.pending = [];
    G.sums.clear();
    G.epoch = msg.epoch;
    G.step = msg.step;
    G.rain = Math.max(0, Math.min(1000, msg.rain | 0));
    G.snow = Math.max(0, Math.min(1000, msg.snow | 0)); // (slice 3)
    G.fallen = Math.max(0, msg.fallen || 0);
    G.fallRem = Math.max(0, msg.fallRem || 0);
    // (slice 4)
    G.wind = Math.max(0, Math.min(1000, msg.wind | 0)); G.windDir = (msg.windDir | 0) % 360; G.gust = Math.max(0, Math.min(1000, msg.gust | 0));
    G.drifted = Math.max(0, msg.drifted || 0); G.driftRem = Math.max(0, msg.driftRem || 0);
    G.fog = Math.max(0, Math.min(1000, msg.fog | 0)); // (slice 5)
    if ((msg.driftOct | 0) % 8 !== G.driftOct) { G.driftOct = (msg.driftOct | 0) % 8; G.lees.clear(); lastLeeG = null; }
    G.snowAll = true;
    for (const c of msg.cells) {
      let chunk = G.chunks.get(c.ck);
      if (!chunk) G.chunks.set(c.ck, (chunk = new Chunk()));
      chunk.add(Object.assign(cellOf(c.col, c.floor, c.mat), { packed: c.packed, loose: c.loose, ice: c.ice, water: c.water, kind: c.kind, tint: c.tint, flow: c.flow.slice(), fell: c.fell || 0, dye: c.dye || 0, stain: c.stain || 0, bled: c.bled || 0 }));
      G.active.add(c.ck);
      if (c.tint > 0) G.burning.add(c.ck); // (slice 7)
    }
    for (const ch of msg.changes) G.pending.push(ch);
    G.marks.clear();
    G.marksLast = null;
    G.wakeAll = true;
    G.redraw = new Set(G.meshes.keys());
    for (const ck of G.chunks.keys()) G.redraw.add(ck);
    G.loaded = true;
    G.want = false;
    return G;
  }
  // (after the performance pass) a change that comes too late (the server
  // fell behind its clock, or the page did not pass the change on in
  // time) still asks for the whole grid; and the page keeps that many more
  // steps behind from then (`behind`, at most BEHIND_MOST), one step less
  // each BEHIND_EASE steps with none late. Before, a server or page that
  // stayed slow had every next change late too: the whole grid (megabytes)
  // asked for every second or two, for minutes. A page whose changes all
  // come in time keeps LAG behind, as before.
  function change(G, ch) {
    if (!G.loaded) return true;
    if (ch.step <= G.step) { G.want = true; G.behind = Math.min(BEHIND_MOST, Math.max(G.behind || 0, G.step - ch.step + 1)); G.eased = G.step; return false; }
    G.pending.push(ch);
    return true;
  }
  function clock(G, s, now) { G.server = { step: s, at: now }; }
  function check(G, s, sum) {
    if (!G.loaded) return;
    if (s <= G.step) return; // (passed already: not checked)
    G.sums.set(s, sum >>> 0);
    if (G.sums.size > 16) G.sums.delete(G.sums.keys().next().value);
  }
  function wanted(G) { const w = G.want; G.want = false; return w; }

  function run(G, now, levels, k = DEFAULTS, most = 8) {
    if (!G.loaded || !G.server) return 0;
    if (G.behind > 0 && G.step - G.eased >= BEHIND_EASE) { G.behind--; G.eased = G.step; }
    const target = G.server.step + Math.floor((now - G.server.at) / STEP_MS) - LAG - (G.behind || 0);
    // (far behind, or ahead: start again from the server's)
    if (target - G.step > 200 || G.step - target > 200) { G.want = true; return 0; }
    let n = 0;
    while (G.step < target && n < most) {
      step(G, levels, k);
      n++;
      const want = G.sums.get(G.step);
      if (want !== undefined) {
        G.sums.delete(G.step);
        if (hash(G) !== want) G.want = true;
      }
    }
    return n;
  }

  function waterAt(G, x, y, z) {
    if (!G || G.chunks.size === 0) return null;
    const [i, k] = column(G, Math.round(x * 1000), Math.round(z * 1000));
    if (!inField(G, i, k)) return null;
    const ck = chunkOf(G, i, k);
    if (!G.chunks.has(ck)) return null;
    colSpans(G, i, k);
    if (!floorBelow(Math.round(y * 1000) + FEET_MM)) return null;
    const f0 = FT, c = cellAt(G, ck, colOf(i, k), f0);
    if (!c || !(c.water > 0)) return null;
    return { top: topOf(f0, c) / PER_MM / 1000, floor: f0 / 1000, kind: c.dye > 0 ? c.kind : WATER, share: c.dye > 0 ? Math.min(1, c.dye / c.water) : 0 }; // (slice 7: and its liquid)
  }

  // ---- drawing: per chunk, the tops merged into runs and rows, a side
  // where the next column's water stands lower; 6 floats a vertex: x, y,
  // z, the flow's vx, vz, the face (0 up, 1 +x, 2 −x, 3 +z, 4 −z) ----
  const FLOW_STEP = 0.25; // the flow's speed drawn, in steps of this
  const flowDrawn = (v) => Math.round(Math.max(-1.5, Math.min(1.5, v)) / FLOW_STEP) * FLOW_STEP;
  function drawnTop(c) { return c.floor + Math.max(FILM_DRAWN, (solid(c) + Math.ceil(c.water / LEVEL) * LEVEL) / PER_MM); }
  // (slice 7) what a stack's liquid is drawn as, in its face's number (face
  // + 8 × this): its kind × 16 + its dye's share in fifteenths (0: water)
  const stainOf = (c) => (c.dye > 0 && c.kind !== WATER ? c.kind * 16 + Math.max(1, Math.round((15 * c.dye) / c.water)) : 0);
  function meshChunk(G, ck) {
    const chunk = G.chunks.get(ck);
    if (!chunk) return null;
    const v = [];
    const quad = (pts, vx, vz, face) => { for (const q of [0, 1, 2, 0, 2, 3]) v.push(pts[q][0] / 1000, pts[q][1] / 1000, pts[q][2] / 1000, vx, vz, face); };
    const [ci0, ck0] = ik(G, ck, 0);
    // the tops: runs along x of one height, joined across rows
    const byTop = new Map();
    for (const c of chunk.values()) {
      if (!(c.water > 0)) continue;
      // (the flow's speed drawn in steps of FLOW_STEP, so neighbours' tops
      // merge into runs)
      const t = drawnTop(c), f = c.flow, vx = flowDrawn((0.4 * (f[0] - f[1])) / Math.max(1, c.water)), vz = flowDrawn((0.4 * (f[2] - f[3])) / Math.max(1, c.water));
      const code = stainOf(c), kk = `${t} ${code}`;
      let list = byTop.get(kk);
      if (!list) byTop.set(kk, (list = { t, code, cells: [] }));
      list.cells.push([c.col % CHUNK, Math.floor(c.col / CHUNK), vx, vz]);
    }
    for (const { t, code, cells } of byTop.values()) {
      cells.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
      const runs = [];
      for (const [i, k, vx, vz] of cells) {
        const r = runs.length ? runs[runs.length - 1] : null;
        if (r && r.k === k && r.i1 === i && r.vx === vx && r.vz === vz) r.i1 = i + 1;
        else runs.push({ k, i0: i, i1: i + 1, vx, vz });
      }
      // join a run with the one just under it, the same span
      const open = new Map(), done = [];
      for (const r of runs) {
        const was = open.get(`${r.i0},${r.i1}`);
        if (was && was.k1 === r.k && was.vx === r.vx && was.vz === r.vz) { was.k1 = r.k + 1; continue; }
        const q = { i0: r.i0, i1: r.i1, k0: r.k, k1: r.k + 1, vx: r.vx, vz: r.vz };
        open.set(`${r.i0},${r.i1}`, q);
        done.push(q);
      }
      for (const q of done) {
        const x0 = G.fx0 + (ci0 + q.i0) * VOXEL_MM, x1 = G.fx0 + (ci0 + q.i1) * VOXEL_MM, z0 = G.fz0 + (ck0 + q.k0) * VOXEL_MM, z1 = G.fz0 + (ck0 + q.k1) * VOXEL_MM;
        quad([[x0, t, z0], [x0, t, z1], [x1, t, z1], [x1, t, z0]], q.vx, q.vz, 8 * code);
      }
    }
    // the sides: where the next column's water (or floor) stands lower
    for (const c of chunk.values()) {
      if (!(c.water > 0)) continue;
      const [i, k] = [ci0 + (c.col % CHUNK), ck0 + Math.floor(c.col / CHUNK)], t = drawnTop(c), sc = 8 * stainOf(c);
      for (let d = 0; d < 4; d++) {
        const ni = i + DIRS[d][0], nk = k + DIRS[d][1];
        colSpans(G, ni, nk);
        let low = c.floor;
        if (floorBelow(Math.ceil(t))) {
          const nf = FT;
          if (solidAt(Math.max(c.floor, nf) + 1)) continue;
          const n = inField(G, ni, nk) ? cellAt(G, chunkOf(G, ni, nk), colOf(ni, nk), nf) : null;
          const nt = n && n.water > 0 ? drawnTop(n) : nf;
          if (nt >= t) continue;
          low = Math.max(c.floor, nt);
        }
        const x0 = G.fx0 + i * VOXEL_MM, z0 = G.fz0 + k * VOXEL_MM, x1 = x0 + VOXEL_MM, z1 = z0 + VOXEL_MM;
        if (d === 0) quad([[x1, low, z0], [x1, t, z0], [x1, t, z1], [x1, low, z1]], 0, 0, 1 + sc);
        else if (d === 1) quad([[x0, low, z1], [x0, t, z1], [x0, t, z0], [x0, low, z0]], 0, 0, 2 + sc);
        else if (d === 2) quad([[x0, low, z1], [x1, low, z1], [x1, t, z1], [x0, t, z1]], 0, 0, 3 + sc);
        else quad([[x1, low, z0], [x0, low, z0], [x0, t, z0], [x1, t, z0]], 0, 0, 4 + sc);
      }
    }
    return Float32Array.from(v);
  }
  function mesh(G, most = Infinity, pending = G.redraw) {
    if (G.remote) return G.drawn || { data: new Float32Array(0), count: 0 };
    if (pending.size) {
      // (at most `most` chunks made again a call: the rest the next)
      let n = 0;
      for (const ck of pending) {
        if (n++ >= most) break;
        const m = meshChunk(G, ck);
        if (m && m.length) G.meshes.set(ck, m); else G.meshes.delete(ck);
        pending.delete(ck);
      }
      n = 0;
      for (const m of G.meshes.values()) n += m.length;
      const data = new Float32Array(n);
      let at = 0;
      for (const m of G.meshes.values()) { data.set(m, at); at += m.length; }
      G.drawn = { data, count: n / 6 };
    }
    return G.drawn || { data: new Float32Array(0), count: 0 };
  }

  // ---- (slice 3) the snow drawn: per chunk, its tops merged into
  // rectangles and its edges into runs, as quads (4 vertices each, drawn
  // by a shared index list); how high each corner stands is worked out in
  // the shader from the snow fallen (Render.setSnow), so the snow's growth
  // needs no new mesh: only a press, a blow or a fire's melt does. A vertex
  // is SNOW_BYTES: its corner's column (u16 i, k), its column's top and
  // the floor its edge stands on (i16 mm), its share (u16), its stack's
  // loose snow (u16, hundredths of a mm), packed voxels (u16), its face
  // (u16: 0 a top, 1 a side across x, 2 across z), and the snow fallen when its stack was made (f32; −1: the fallen
  // snow's own, no stack). A top's floor is −32768 (it stands on its snow
  // alone); a side's corners 1 and 2 are the near column's, 0 and 3 the
  // far one's, so the quad faces whichever is lower. Regions of SNOW_REGION chunks a side are sent whole.
  // (Slice 4) then its column's lee share (i16, per mille) and the octant
  // it was worked out for (i16; −1 none): the shader adds the snow
  // drifted by it. ----
  const SNOW_BYTES = 28, SNOW_REGION = 4, SNOW_MESH_MS = 8, SIDE_HANG = 50;
  let SV = new ArrayBuffer(SNOW_BYTES * 65536), SV16 = new Uint16Array(SV), SVI16 = new Int16Array(SV), SV32 = new Float32Array(SV), SVN = 0;
  // (fix-ups: blood on snow) B: the snow fallen when its stain last landed (−1 none)
  function snowVertex(i, k, F, clamp, s, L, P, S, face, lee = 0, oct = -1, B = -1) {
    if ((SVN + 1) * SNOW_BYTES > SV.byteLength) {
      const old = new Uint8Array(SV, 0, SVN * SNOW_BYTES);
      SV = new ArrayBuffer(SV.byteLength * 2); SV16 = new Uint16Array(SV); SVI16 = new Int16Array(SV); SV32 = new Float32Array(SV);
      new Uint8Array(SV).set(old);
    }
    const o = SVN * 14;
    SV16[o] = i; SV16[o + 1] = k;
    SVI16[o + 2] = Math.max(-32768, Math.min(32767, F)); SVI16[o + 3] = Math.max(-32768, Math.min(32767, clamp));
    SV16[o + 4] = s; SV16[o + 5] = Math.min(65535, L); SV16[o + 6] = Math.min(65535, P); SV16[o + 7] = face;
    SV32[SVN * 7 + 4] = S;
    SVI16[o + 10] = lee; SVI16[o + 11] = oct;
    SV32[SVN * 7 + 6] = B;
    SVN++;
  }
  const E = CHUNK + 1, EC = E * E; // (a chunk's columns and the row and column past its +x and +z edges)
  const PT = new Uint8Array(EC); // (slice 7) each column's stain (kind × 16 + amount)
  const PB = new Float64Array(EC); // (fix-ups) the snow fallen when its stain landed
  const PLE = new Int16Array(EC), PF = new Int32Array(EC), PS = new Uint16Array(EC), PP = new Uint16Array(EC), PL = new Uint32Array(EC), PSS = new Float64Array(EC), PK = new Float64Array(EC), PH = new Uint8Array(EC);
  function snowChunkMesh(G, ck) {
    const ci0 = (ck % G.cw) * CHUNK, ck0 = Math.floor(ck / G.cw) * CHUNK, ids = new Map();
    const lees = G.leeDrawn !== "", oct = lees ? G.driftOct : -1; // (slice 4)
    let any = false;
    for (let a = 0; a < E; a++) for (let b = 0; b < E; b++) {
      const q = a * E + b, i = ci0 + b, k = ck0 + a;
      PP[q] = 0; PL[q] = 0; PSS[q] = -1; PH[q] = 0; PS[q] = 0; PLE[q] = 0; PT[q] = 0; PB[q] = -1;
      if (!topAt(G, i, k)) { PF[q] = NO_TOP; PK[q] = -1; continue; }
      const t = TT; // (shareAt may read other columns' tops)
      PF[q] = t;
      const s = shareAt(G, i, k), c = cellAt(G, chunkOf(G, i, k), colOf(i, k), t);
      PS[q] = s;
      // (slice 7) a liquid on the column stains its snow: its kind and how
      // much (sixteenths, by the dye's depth: 4 mm and more the most)
      PT[q] = c && c.dye > 0 && c.kind !== WATER ? c.kind * 16 + Math.min(15, 1 + Math.floor(c.dye / 27)) : 0;
      // (fix-ups: blood on snow) what landed on it wins, by the snow fallen since
      if (c && c.stain > 0) { PT[q] = c.stain; PB[q] = c.bled - 1; }
      if (c && c.fell > 0) {
        PP[q] = c.packed; PL[q] = c.loose; PSS[q] = c.fell - 1; PH[q] = 1;
        const key = `${t},${s},${c.packed},${c.loose},${c.fell},${PT[q]},${PB[q]}`;
        let id = ids.get(key);
        if (id === undefined) ids.set(key, (id = 1e12 + ids.size));
        PK[q] = id;
      } else {
        const lee = lees && s > 0 ? leeAt(G, i, k, true) : 0;
        PLE[q] = lee;
        PK[q] = ((t * 2048 + s) * 4096 + lee + 2048) * 128 + PT[q];
        if (PB[q] >= 0) { const key = `b${t},${s},${lee},${PT[q]},${PB[q]}`; let id = ids.get(key); if (id === undefined) ids.set(key, (id = 1e12 + ids.size)); PK[q] = id; }
        PH[q] = s > 0 ? 1 : 0;
      }
      if (PH[q] && a < CHUNK && b < CHUNK) any = true;
    }
    if (!any) return null;
    SVN = 0;
    let face = 0;
    const vtx = (q, i, k, clamp) => snowVertex(i, k, PF[q], clamp, PS[q], PL[q], PP[q], PSS[q], face + 4 * PT[q], PLE[q], oct, PB[q]);
    // (an edge's far side over nothing stands as the near side's floor, with no snow)
    const side = (qa, qb, ia, ka, ib, kb, ic, kc, id, kd) => {
      // (it hangs a little under the higher floor, to cover the ground's own step when the snow below it is thin)
      const fa = PF[qa] === NO_TOP ? PF[qb] : PF[qa], fb = PF[qb] === NO_TOP ? PF[qa] : PF[qb], clamp = Math.max(fa, fb) - SIDE_HANG;
      const vb = (i, k) => (PF[qb] === NO_TOP ? snowVertex(i, k, fb, clamp, 0, 0, 0, -1, face) : vtx(qb, i, k, clamp));
      const va = (i, k) => (PF[qa] === NO_TOP ? snowVertex(i, k, fa, clamp, 0, 0, 0, -1, face) : vtx(qa, i, k, clamp));
      vb(ia, ka); va(ib, kb); va(ic, kc); vb(id, kd);
    };
    // the tops: runs along x of one kind, joined with the run of the same
    // span and kind in the row before
    let open = new Map();
    const rects = [];
    for (let a = 0; a < CHUNK; a++) {
      const next = new Map();
      let b = 0;
      while (b < CHUNK) {
        const q = a * E + b;
        if (!PH[q]) { b++; continue; }
        let e = b + 1;
        while (e < CHUNK && PH[a * E + e] && PK[a * E + e] === PK[q]) e++;
        const key = `${b},${e},${PK[q]}`, was = open.get(key);
        if (was) { was.a1 = a + 1; next.set(key, was); } else { const r = { q, b0: b, b1: e, a0: a, a1: a + 1 }; rects.push(r); next.set(key, r); }
        b = e;
      }
      open = next;
    }
    for (const r of rects) {
      const F = -32768; // (a top stands on nothing but its snow)
      vtx(r.q, ci0 + r.b0, ck0 + r.a0, F); vtx(r.q, ci0 + r.b0, ck0 + r.a1, F); vtx(r.q, ci0 + r.b1, ck0 + r.a1, F); vtx(r.q, ci0 + r.b1, ck0 + r.a0, F);
    }
    // the edges toward +x (between columns b and b + 1), joined along z
    face = 1;
    for (let b = 0; b < CHUNK; b++) {
      let a = 0;
      while (a < CHUNK) {
        const qa = a * E + b, qb = qa + 1;
        if ((!PH[qa] && !PH[qb]) || PK[qa] === PK[qb]) { a++; continue; }
        let e = a + 1;
        while (e < CHUNK && PK[e * E + b] === PK[qa] && PK[e * E + b + 1] === PK[qb]) e++;
        const x = ci0 + b + 1;
        side(qa, qb, x, ck0 + a, x, ck0 + a, x, ck0 + e, x, ck0 + e);
        a = e;
      }
    }
    // the edges toward +z (between rows a and a + 1), joined along x
    face = 2;
    for (let a = 0; a < CHUNK; a++) {
      let b = 0;
      while (b < CHUNK) {
        const qa = a * E + b, qb = qa + E;
        if ((!PH[qa] && !PH[qb]) || PK[qa] === PK[qb]) { b++; continue; }
        let e = b + 1;
        while (e < CHUNK && PK[a * E + e] === PK[qa] && PK[(a + 1) * E + e] === PK[qb]) e++;
        const z = ck0 + a + 1;
        side(qa, qb, ci0 + e, z, ci0 + e, z, ci0 + b, z, ci0 + b, z);
        b = e;
      }
    }
    return new Uint8Array(SV.slice(0, SVN * SNOW_BYTES));
  }
  // whether anything of the snow is to be drawn: snow fallen or falling,
  // or a stack of its own somewhere
  function snowy(G) {
    if (G.fallen > 0 || G.snow > 0) return true;
    for (const c of G.chunks.values()) for (const x of c.list) if (x.fell > 0) return true;
    return false;
  }
  // The snow drawn again for the chunks that changed (nearest the eye
  // first, about SNOW_MESH_MS of work a call), and each region whose
  // chunks are all drawn sent whole: [{ key (its first chunk), x0, z0
  // (its corner, field columns), data (Uint8Array, SNOW_BYTES a vertex) or
  // null (none) }]
  // (the Tower's town) A field of more than SNOW_ALL_CHUNKS chunks (the
  // Tower's 1.28 km: 409,600) is drawn only within SNOW_NEAR_M of the eye
  // (about 5 ms a chunk there: the nearest 16 m in a couple of seconds),
  // nearest first, and a region past SNOW_NEAR_M + SNOW_DROP_M is dropped:
  // sorting every chunk a call took the whole budget, so none was ever
  // drawn. A chunk is drawn again when it changed (snowDirty) or the snow
  // was all marked anew (G.snowGen, its own in snowMade).
  const SNOW_ALL_CHUNKS = 16384, SNOW_NEAR_M = 64, SNOW_DROP_M = 16;
  let snowRing = null; // chunk offsets within SNOW_NEAR_M, nearest first
  function snowNear() {
    if (snowRing) return snowRing;
    const r = Math.ceil((SNOW_NEAR_M * 1000) / (CHUNK * VOXEL_MM)), ring = [];
    for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) if (dx * dx + dz * dz <= r * r) ring.push([dx, dz, dx * dx + dz * dz]);
    ring.sort((a, b) => a[2] - b[2]);
    return (snowRing = ring);
  }
  function snowMesh(G, eye) {
    const out = [];
    if (!G.snowOn) {
      if (!snowy(G)) {
        if (G.snowMeshes.size) { for (const key of G.snowRegionsSent || []) out.push({ key, data: null }); G.snowMeshes.clear(); G.snowRegionsSent = new Set(); }
        G.snowDirty.clear();
        G.snowAll = false;
        return out;
      }
      G.snowOn = true;
      G.snowAll = true;
    }
    const cd = ceilDiv(G.d, CHUNK), all = G.cw * cd <= SNOW_ALL_CHUNKS;
    // (slice 4) under a wind the lee shares are drawn, for the octant the snow drifts toward
    const lee = G.wind > 0 || G.drifted > 0 ? `on ${G.driftOct}` : "";
    if (lee !== G.leeDrawn) { G.leeDrawn = lee; G.snowAll = true; }
    if (!G.snowMade) { G.snowMade = new Map(); G.snowGen = 0; }
    if (G.snowAll) {
      G.snowAll = false;
      if (all) for (let ck = 0; ck < G.cw * cd; ck++) G.snowDirty.add(ck);
      else G.snowGen++;
    }
    const stale = (ck) => G.snowDirty.has(ck) || (!all && G.snowMade.get(ck) !== G.snowGen);
    const ex = eye ? Math.floor((eye[0] * 1000 - G.fx0) / VOXEL_MM / CHUNK) : 0, ez = eye ? Math.floor((eye[2] * 1000 - G.fz0) / VOXEL_MM / CHUNK) : 0;
    const remesh = (ck) => {
      G.snowDirty.delete(ck);
      const m = snowChunkMesh(G, ck);
      if (m && m.length) G.snowMeshes.set(ck, m); else G.snowMeshes.delete(ck);
      if (!all) G.snowMade.set(ck, G.snowGen);
      G.snowRegions.add(regionOf(G, ck));
    };
    const t0 = performance.now();
    if (all && G.snowDirty.size) {
      // Sorting a large arena could exhaust the budget before the first
      // chunk. Compare squared distances and always make some progress.
      const distance2 = ck => ((ck % G.cw) - ex) ** 2 + (Math.floor(ck / G.cw) - ez) ** 2;
      const todo = [...G.snowDirty].sort((p, q) => distance2(p) - distance2(q));
      for (const ck of todo) {
        if (ck !== todo[0] && performance.now() - t0 > SNOW_MESH_MS) break;
        if (ck < 0 || ck >= G.cw * cd) { G.snowDirty.delete(ck); continue; }
        remesh(ck);
      }
    } else if (!all) {
      // the chunks near the eye, nearest first; each region they fill is
      // sent once all its chunks are drawn
      let spent = false;
      for (const [dx, dz] of snowNear()) {
        if (spent) break;
        const cx = ex + dx, cz = ez + dz;
        if (cx < 0 || cz < 0 || cx >= G.cw || cz >= cd) continue;
        const rx = cx - (cx % SNOW_REGION), rz = cz - (cz % SNOW_REGION);
        for (let a = 0; a < SNOW_REGION; a++) for (let c = 0; c < SNOW_REGION; c++) {
          const x = rx + c, z = rz + a;
          if (x >= G.cw || z >= cd) continue;
          const ck = z * G.cw + x;
          if (!stale(ck)) continue;
          if (performance.now() - t0 > SNOW_MESH_MS) { spent = true; break; }
          remesh(ck);
        }
      }
      // the regions left far behind dropped (drawn again when near)
      const far = ((SNOW_NEAR_M + SNOW_DROP_M) * 1000) / (CHUNK * VOXEL_MM) + SNOW_REGION;
      for (const key of [...(G.snowRegionsSent || [])]) {
        const rx = key % G.cw, rz = Math.floor(key / G.cw);
        if (Math.hypot(rx + SNOW_REGION / 2 - ex, rz + SNOW_REGION / 2 - ez) <= far) continue;
        G.snowRegionsSent.delete(key);
        G.snowRegions.delete(key);
        out.push({ key, data: null });
        for (let a = 0; a < SNOW_REGION; a++) for (let c = 0; c < SNOW_REGION; c++) { const ck = (rz + a) * G.cw + rx + c; G.snowMeshes.delete(ck); G.snowMade.delete(ck); }
      }
    }
    if (!G.snowRegionsSent) G.snowRegionsSent = new Set();
    for (const key of [...G.snowRegions]) {
      const rx = key % G.cw, rz = Math.floor(key / G.cw), parts = [];
      let waits = false, n = 0;
      for (let dz = 0; dz < SNOW_REGION; dz++) for (let dx = 0; dx < SNOW_REGION; dx++) {
        if (rx + dx >= G.cw || rz + dz >= cd) continue;
        const ck = (rz + dz) * G.cw + rx + dx;
        if (stale(ck)) waits = true;
        const m = G.snowMeshes.get(ck);
        if (m) { parts.push(m); n += m.length; }
      }
      if (waits) continue;
      G.snowRegions.delete(key);
      if (n === 0) { if (G.snowRegionsSent.delete(key)) out.push({ key, data: null }); continue; }
      const data = new Uint8Array(n);
      let at = 0;
      for (const m of parts) { data.set(m, at); at += m.length; }
      G.snowRegionsSent.add(key);
      out.push({ key, data });
    }
    return out;
  }
  const regionOf = (G, ck) => Math.floor(Math.floor(ck / G.cw) / SNOW_REGION) * SNOW_REGION * G.cw + Math.floor((ck % G.cw) / SNOW_REGION) * SNOW_REGION;

  // The snow under feet at (x, y, z) m (the top of its column within FEET_MM
  // over the feet): { depth, packed, loose, floor } (m), or null where none.
  // On a remote grid, from its read copy of the stacks of their own.
  function snowAt(G, x, y, z, most = DEFAULTS.snow_most) {
    if (!G || !(G.fallen > 0) && !(G.remote ? G.snowRead.size : G.chunks.size)) return null;
    const [i, k] = column(G, Math.round(x * 1000), Math.round(z * 1000));
    if (!topAt(G, i, k) || TT > Math.round(y * 1000) + FEET_MM) return null;
    const t = TT, s = shareAt(G, i, k), ck = chunkOf(G, i, k), col = colOf(i, k);
    let c = null;
    if (G.remote) {
      const pack = G.snowRead.get(ck);
      if (pack) {
        // (fix-ups: looked up by column, the pack's index made once: a spray's drops look up many)
        if (!pack.byCol) { pack.byCol = new Map(); for (let q = pack.length - 5; q >= 0; q -= 5) { pack.byCol.set(pack[q] * 1e7 + pack[q + 1], q); } }
        const q = pack.byCol.get(col * 1e7 + t);
        if (q !== undefined) c = { packed: pack[q + 2], loose: pack[q + 3], fell: pack[q + 4] };
      }
    } else c = cellAt(G, ck, col, t);
    const d = snowOfCell(G, c, s, leeAt(G, i, k), most);
    if (!(d > 0)) return null;
    const packed = c && c.fell > 0 ? Math.min(d, c.packed * VOX) : 0;
    return { depth: d / PER_MM / 1000, packed: packed / PER_MM / 1000, loose: (d - packed) / PER_MM / 1000, floor: t / 1000 };
  }

  // ---- slice 1b: the page's grid stepped in a worker ----
  // Grid.remote(b, url) → R (null where no worker can be made): a grid
  // whose stepping, sums and drawing are done by a worker (grid-worker.js,
  // served with place.js and this file as `/grid-worker.js`), so the
  // page's frame pays nothing for them. The same calls take it (load,
  // change, clock, check, wanted, run, placeChanged, waterAt, mesh,
  // stored); the page keeps a read copy, sent by the worker for each chunk
  // that changed: its wet stacks' heights (waterAt) and the water drawn.
  // R.failed: the worker broke (the page makes a grid of its own again).
  const NO_FLOOR = -2147483648;
  // what the worker is sent of a built place (what the floors are made from)
  const placeOf = (b) => ({ plan: b.plan, blocks: b.blocks, count: b.count, level: b.level, off: b.off, mechOf: b.mechOf, cols: b.cols, ground: b.ground, mark: new Int32Array(b.count), stamp: 0 });
  function remote(b, url) {
    if (typeof Worker !== "function" || !url) return null;
    let worker;
    try { worker = new Worker(url); } catch { return null; }
    const R = Object.assign(make(b), { remote: true, worker, read: new Map(), snowRead: new Map(), sentAt: -Infinity, storedN: 0, cost: 0, stacks: 0, mainMs: 0, failed: false, snowParts: [], stains: [], flamesNow: [] });
    worker.onmessage = (e) => took(R, e.data);
    worker.onerror = (e) => { R.failed = true; if (e && e.preventDefault) e.preventDefault(); };
    try { worker.postMessage({ t: "make", b: placeOf(b) }); } catch { worker.terminate(); return null; }
    return R;
  }
  function took(R, m) {
    const t0 = performance.now();
    if (m.t === "error") { R.failed = true; return; }
    if (m.t !== "ran") return;
    R.step = m.step;
    if (m.want) R.want = true;
    for (const [ck, pack] of m.read) {
      if (pack) R.read.set(ck, pack); else R.read.delete(ck);
      if (pack && pack.stain.length) for (const v of pack.stain) R.stains.push(v); // (slice 7)
      if (pack && pack.snow.length) R.snowRead.set(ck, pack.snow); else R.snowRead.delete(ck); // (slice 3)
    }
    // (slice 3) the snow fallen and falling, and its regions drawn again
    if (Number.isFinite(m.fallen)) { R.fallen = m.fallen; R.snow = m.snow; }
    // (slice 4) the snow drifted, and its octant (the lee shares again when it turns)
    if (Number.isFinite(m.drifted)) {
      R.drifted = m.drifted;
      if (m.driftOct !== R.driftOct) { R.driftOct = m.driftOct; R.lees.clear(); lastLeeG = null; }
    }
    if (m.snowParts) for (const part of m.snowParts) R.snowParts.push(part);
    if (m.drawn) R.drawn = { data: m.drawn, count: m.count };
    if (m.flames) R.flamesNow = m.flames; // (slice 7) the oil aflame
    if (m.stored >= 0) R.storedN = m.stored;
    R.cost = R.cost * 0.9 + m.cost * 0.1;
    R.stacks = m.stacks;
    R.mainMs = R.mainMs * 0.9 + (performance.now() - t0) * 0.1;
  }
  // (each message carries the page's time it was posted, `at`: the worker
  // steps no further than a little past it, grid-worker.js's HEARD_MS)
  const post = (R, m) => { if (!R.failed) try { m.at = performance.now(); R.worker.postMessage(m); } catch { R.failed = true; } };
  // (the worker's side) chunk ck's read copy: each column's wet stack's
  // floor (mm, NO_FLOOR none) and height over it (snow, ice and water;
  // hundredths of a mm); a column's other wet stacks in `extra` (col,
  // floor, height); null: no chunk
  // (slice 7) and each column's liquid (`kd`: its kind × 1024 + its dye's
  // share per mille, of the stack in `floor`), and the stains newly due
  // (`stain`: x, y, z mm, level 1..3, kind: a column a liquid of a kind
  // lay on, by the dye's depth, each told once at each level; the
  // painter lays them, Paint.stain); a chunk newly stained has its snow
  // drawn again
  const STAIN_SHARE = 250, STAIN_UNITS = [0, 60, 150, 400];
  function readOf(G, ck) {
    const chunk = G.chunks.get(ck);
    if (!chunk) return null;
    const floor = new Int32Array(CELLS).fill(NO_FLOOR), h = new Float64Array(CELLS), extra = [], kd = new Uint16Array(CELLS);
    const snow = []; // (slice 3) the stacks' own snow: col, floor, packed, loose, fell
    const stain = [];
    if (!G.stained) G.stained = new Map();
    const ci0 = (ck % G.cw) * CHUNK, ck0 = Math.floor(ck / G.cw) * CHUNK;
    for (const c of chunk.values()) {
      if (c.fell > 0) snow.push(c.col, c.floor, c.packed, c.loose, c.fell);
      if (!(c.water > 0)) continue;
      if (floor[c.col] === NO_FLOOR) { floor[c.col] = c.floor; h[c.col] = solid(c) + c.water; if (c.dye > 0) kd[c.col] = c.kind * 1024 + Math.min(1000, Math.floor((1000 * c.dye) / c.water)); } else extra.push(c.col, c.floor, solid(c) + c.water);
      if (c.dye > 0 && c.kind !== WATER && c.dye * 1000 >= STAIN_SHARE * c.water) {
        const level = c.dye >= STAIN_UNITS[3] ? 3 : c.dye >= STAIN_UNITS[2] ? 2 : c.dye >= STAIN_UNITS[1] ? 1 : 0;
        const key = (ck * CELLS + c.col) * 8 + c.kind, was = G.stained.get(key) || 0;
        if (level > was) {
          G.stained.set(key, level);
          stain.push(G.fx0 + (ci0 + (c.col % CHUNK)) * VOXEL_MM + VOXEL_MM / 2, c.floor, G.fz0 + (ck0 + Math.floor(c.col / CHUNK)) * VOXEL_MM + VOXEL_MM / 2, level, c.kind);
        }
      }
    }
    if (stain.length) {
      if (G.fallen > 0) G.snowDirty.add(ck);
      if (G.stained.size > 400000) G.stained.clear();
    }
    return { floor, h, extra: Float64Array.from(extra), snow: Float64Array.from(snow), kd, stain };
  }
  const R_ = {
    load(R, msg) { R.read.clear(); R.snowRead.clear(); R.loaded = true; R.want = false; R.step = msg.step; R.rain = Math.max(0, Math.min(1000, msg.rain | 0)); R.snow = Math.max(0, Math.min(1000, msg.snow | 0)); R.fallen = msg.fallen || 0;
      // (slice 4) the wind (the drift comes from the worker)
      R.wind = Math.max(0, Math.min(1000, msg.wind | 0)); R.windDir = (msg.windDir | 0) % 360; R.gust = Math.max(0, Math.min(1000, msg.gust | 0));
      R.fog = Math.max(0, Math.min(1000, msg.fog | 0)); // (slice 5)
      post(R, { t: "load", msg }); return R; },
    change(R, ch) {
      if (ch && ch.kind === "rain") R.rain = Math.max(0, Math.min(1000, ch.pm | 0));
      if (ch && ch.kind === "snow") R.snow = Math.max(0, Math.min(1000, ch.pm | 0)); // (slice 3)
      if (ch && ch.kind === "wind") { R.wind = Math.max(0, Math.min(1000, ch.pm | 0)); R.windDir = (((ch.dir | 0) % 360) + 360) % 360; R.gust = Math.max(0, Math.min(1000, ch.gust | 0)); } // (slice 4: a few steps early)
      if (ch && ch.kind === "fog") R.fog = Math.max(0, Math.min(1000, ch.pm | 0)); // (slice 5)
      if (R.loaded) post(R, { t: "change", ch });
      return true;
    },
    clock(R, s, now) { R.server = { step: s, at: now }; post(R, { t: "clock", s, now }); }, // (slice 4: the page's own clock, for the wind's gusts)
    check(R, s, sum) { if (R.loaded) post(R, { t: "check", s, sum }); },
    run(R, now, levels, k = DEFAULTS, most = 8, eye = null) {
      // (the worker steps on its own clock; it is sent the page's now, the
      // levels, the knobs and (slice 3) the eye a few times a second)
      if (!R.loaded || now - R.sentAt < 100) return 0;
      R.sentAt = now;
      post(R, { t: "run", now, levels, k, most, eye });
      return 0;
    },
    placeChanged(R) {
      R.spans.clear();
      R.tops.clear(); // (slice 3)
      R.shares.clear();
      R.lees.clear(); // (slice 4)
      lastTopsG = null; lastShG = null; lastLeeG = null;
      lastSpansG = null;
      post(R, { t: "place", blocks: R.b.blocks, level: R.b.level, off: R.b.off });
    },
    waterAt(R, x, y, z) {
      if (R.read.size === 0) return null;
      const [i, k] = column(R, Math.round(x * 1000), Math.round(z * 1000));
      if (!inField(R, i, k)) return null;
      const pack = R.read.get(chunkOf(R, i, k));
      if (!pack) return null;
      colSpans(R, i, k);
      if (!floorBelow(Math.round(y * 1000) + FEET_MM)) return null;
      const f0 = FT, col = colOf(i, k);
      let h = null, kd = 0;
      if (pack.floor[col] === f0) { h = pack.h[col]; kd = pack.kd ? pack.kd[col] : 0; }
      else for (let q = 0; q < pack.extra.length; q += 3) if (pack.extra[q] === col && pack.extra[q + 1] === f0) { h = pack.extra[q + 2]; break; }
      return h === null ? null : { top: (f0 * PER_MM + h) / PER_MM / 1000, floor: f0 / 1000, kind: kd >> 10, share: (kd & 1023) / 1000 }; // (slice 7: and its liquid)
    },
    stored(R) { return R.storedN; },
  };
  // a call taken by a remote grid's own, where it has one
  const either = (name, local) => (G, ...a) => (G && G.remote ? R_[name](G, ...a) : local(G, ...a));

  // (slice 2) the rain's strength now, per mille (a remote grid's as its
  // changes come: a few steps early)
  const rainOf = (G) => (G ? G.rain || 0 : 0);
  // (slice 3) the snowfall's strength (per mille), the snow fallen
  // (hundredths of a mm at a full share), and the snow's regions drawn again
  // since last asked (a remote grid's from its worker; a page's own, made
  // here: at most a few chunks a call)
  const snowOf = (G) => (G ? G.snow || 0 : 0);
  const fallenOf = (G) => (G ? G.fallen || 0 : 0);
  // (slice 4) the wind, the snow drifted, and the grid's time (s: the
  // server's step and the page's time since, for the gusts; null before
  // the server's clock comes)
  const windOf = (G) => (G ? { pm: G.wind || 0, dir: G.windDir || 0, gust: G.gust || 0 } : { pm: 0, dir: 0, gust: 0 });
  const driftOf = (G) => (G ? { drifted: G.drifted || 0, oct: G.driftOct || 0 } : { drifted: 0, oct: 0 });
  const fogOf = (G) => (G ? G.fog || 0 : 0); // (slice 5)
  const timeOf = (G, now) => (G && G.server ? (G.server.step + (now - G.server.at) / STEP_MS) * (STEP_MS / 1000) : null);
  function snowParts(G, eye) {
    if (!G) return [];
    if (G.remote) { const p = G.snowParts; G.snowParts = []; return p; }
    return snowMesh(G, eye);
  }
  // (slice 7) the stains newly due since last asked (flat: x, y, z mm,
  // level, kind; a remote grid's from its worker, a page's own from its
  // chunks drawn again), and the oil aflame (Grid's flames: boxes, mm)
  function takeStains(G) {
    if (!G) return [];
    if (G.remote) { const s = G.stains; G.stains = []; return s; }
    const out = [];
    for (const ck of G.redraw) { const p = readOf(G, ck); if (p) for (const v of p.stain) out.push(v); }
    return out;
  }
  const flamesOf = (G) => (!G ? [] : G.remote ? G.flamesNow : flames(G));
  let now0 = null;
  const use = (G) => { now0 = G; };
  const current = () => now0;

  return {
    VOXEL_MM, CHUNK, PER_MM, STEP_MS, HASH_EVERY, LAG, DEFAULTS, knob, make, step, wanted, mesh, hash, idiv, use, current,
    load: either("load", load), change: either("change", change), clock: either("clock", clock), check: either("check", check),
    run: either("run", run), placeChanged, wakeLiquids, waterAt: either("waterAt", waterAt), stored: either("stored", stored),
    remote, readOf, placeOf, rainOf,
    snowOf, fallenOf, snowAt, snowMesh, snowParts, SNOW_BYTES, SNOW_REGION, PRESS_MM, // (slice 3)
    windOf, driftOf, timeOf, octant, OCTANTS, // (slice 4)
    fogOf, // (slice 5)
    takeStains, flamesOf, flames, BLOOD, OOZE, VOMIT, OIL, // (slice 7)
  };
})();
