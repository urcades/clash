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
//   Grid.placeChanged(G): the floors again (a block changed)
//   Grid.waterAt(G, x, y, z) → { top, floor } (m) of the stack under feet
//     at (x, y, z) (m), or null where no liquid is
//   Grid.mesh(G) → { data, count }: the water drawn (Render's frame.water
//     layout: 6 floats a vertex), remade for the chunks that moved
//   Grid.stored(G), Grid.hash(G): what it holds, its sum
window.Grid = (() => {
  const VOXEL_MM = 20, CHUNK = 100, CELLS = CHUNK * CHUNK, PER_MM = 100, STEP_MS = 50, HASH_EVERY = 40;
  const WATER = 0, FEET_MM = 100;
  const LAG = 3; // steps the page keeps behind the server's clock (a change is made at the server's next step)
  const LEVEL = 250; // hundredths of a mm: a level within a voxel, as drawn (an eighth)
  const FILM_DRAWN = 0.8; // mm: the least water drawn over its floor
  const DEFAULTS = Object.freeze({ flow_pm: 250, keep_pm: 900, film: 200, soak_grass: 200, soak_earth: 100, pour: 50 });
  const KEYS = {
    "water.flow_pm": ["flow_pm", (v) => Math.floor(v / 1000)], "water.keep_pm": ["keep_pm", (v) => Math.floor(v / 1000)],
    "water.film_um": ["film", (v) => Math.floor(Math.floor(v / 1000) * PER_MM / 1000)],
    "water.soak_grass_mm_min": ["soak_grass", (v) => Math.floor(v / 1000) * PER_MM], "water.soak_earth_mm_min": ["soak_earth", (v) => Math.floor(v / 1000) * PER_MM],
    "water.pour_l": ["pour", (v) => Math.floor(v / 1000)],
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
  const key = (col, floor) => col * 131072 + (Math.max(-65536, Math.min(65535, floor)) + 65536);
  const keyCol = (k) => Math.floor(k / 131072);
  const keyFloor = (k) => (k % 131072) - 65536;
  function mix(h, v) {
    let x = (h ^ Math.imul(v >>> 0, 0x9e3779b1)) >>> 0;
    x = Math.imul(x ^ (x >>> 15), 0x85ebca6b) >>> 0;
    return (x ^ (x >>> 13)) >>> 0;
  }
  const solid = (c) => (c.packed + c.ice) * VOXEL_MM * PER_MM + c.loose;
  const topOf = (floor, c) => floor * PER_MM + (c ? solid(c) + c.water : 0);
  const cellOf = (col, floor, mat) => ({
    col, floor, mat, packed: 0, loose: 0, ice: 0, water: 0, kind: WATER, tint: 0, flow: [0, 0, 0, 0],
    nf: [0, 0, 0, 0], nt: [0, 0, 0, 0], nck: [0, 0, 0, 0], ns: 0, nsk: false, nd: -1, ck: 0, // (the step's scratch)
  });

  function make(b) {
    const f = b.plan.field, fx0 = f[0], fz0 = f[2], w = ceilDiv(f[3] - f[0], VOXEL_MM), d = ceilDiv(f[5] - f[2], VOXEL_MM);
    return {
      b, fx0, fz0, w, d, cw: ceilDiv(w, CHUNK), chunks: new Map(), active: new Set(), step: 0, epoch: 0, pending: [], spans: new Map(),
      grates: (b.plan.grates || []).map((g) => g.at), poured: 0, drained: 0, soaked: 0,
      // the page's: the server's clock, the sums to check, the chunks to draw again, their meshes
      grateChunks: new Map(), basinChunks: new Map(), server: null, sums: new Map(), want: false, loaded: false, redraw: new Set(), meshes: new Map(), drawn: null,
    };
  }
  const inField = (G, i, k) => i >= 0 && k >= 0 && i < G.w && k < G.d;
  const chunkOf = (G, i, k) => Math.floor(k / CHUNK) * G.cw + Math.floor(i / CHUNK);
  const colOf = (i, k) => (((k % CHUNK) + CHUNK) % CHUNK) * CHUNK + (((i % CHUNK) + CHUNK) % CHUNK);
  const ik = (G, ck, col) => [(ck % G.cw) * CHUNK + (col % CHUNK), Math.floor(ck / G.cw) * CHUNK + Math.floor(col / CHUNK)];
  const column = (G, x, z) => [Math.floor((x - G.fx0) / VOXEL_MM), Math.floor((z - G.fz0) / VOXEL_MM)];

  // ---- the floors: each column's spans (bottom, top, material) ----
  function buildSpans(G, cx, cz) {
    const b = G.b, B = b.blocks, i0 = cx * CHUNK, k0 = cz * CHUNK;
    const x0 = G.fx0 + i0 * VOXEL_MM, z0 = G.fz0 + k0 * VOXEL_MM, x1 = x0 + CHUNK * VOXEL_MM, z1 = z0 + CHUNK * VOXEL_MM;
    const ids = [];
    window.Place.nearGround(b, x0 / 1000, z0 / 1000, x1 / 1000, z1 / 1000, (id) => { ids.push(id); });
    window.Place.near(b, x0 / 1000, z0 / 1000, x1 / 1000, z1 / 1000, (id) => { ids.push(id); });
    const per = new Array(CELLS);
    const half = VOXEL_MM / 2;
    for (const id of ids) {
      if (b.mechOf && b.mechOf[id] >= 0) continue;
      if (b.level[id] >= window.Place.GONE) continue;
      const o = 7 * id, m = B[o + 6];
      const a0 = Math.max(i0, ceilDiv(B[o] - G.fx0 - half, VOXEL_MM)), a1 = Math.min(i0 + CHUNK - 1, ceilDiv(B[o + 3] - G.fx0 - half, VOXEL_MM) - 1);
      const c0 = Math.max(k0, ceilDiv(B[o + 2] - G.fz0 - half, VOXEL_MM)), c1 = Math.min(k0 + CHUNK - 1, ceilDiv(B[o + 5] - G.fz0 - half, VOXEL_MM) - 1);
      for (let k = c0; k <= c1; k++) for (let i = a0; i <= a1; i++) {
        const c = (k - k0) * CHUNK + (i - i0);
        (per[c] || (per[c] = [])).push(B[o + 1], B[o + 4], m);
      }
    }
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
  let SP = null, SA = 0, SE = 0;
  function colSpans(G, i, k) {
    const cx = Math.floor(i / CHUNK), cz = Math.floor(k / CHUNK), ck = (cz + 512) * 4096 + (cx + 512);
    let sp = G.spans.get(ck);
    if (!sp) G.spans.set(ck, (sp = buildSpans(G, cx, cz)));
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
  function placeChanged(G) {
    G.spans.clear();
    G.grateChunks.clear();
    G.basinChunks.clear();
    for (const ck of G.chunks.keys()) { G.active.add(ck); G.redraw.add(ck); }
  }
  function inGrate(G, i, k) {
    const x = G.fx0 + i * VOXEL_MM + VOXEL_MM / 2, z = G.fz0 + k * VOXEL_MM + VOXEL_MM / 2;
    for (const g of G.grates) if (x >= g[0] && x < g[2] && z >= g[1] && z < g[3]) return true;
    return false;
  }
  function held(G, levels, i, k) {
    const x = G.fx0 + i * VOXEL_MM + VOXEL_MM / 2, z = G.fz0 + k * VOXEL_MM + VOXEL_MM / 2, bs = G.b.plan.basins || [];
    for (let n = 0; n < bs.length; n++) {
      const a = bs[n].at;
      if (x >= a[0] && x < a[2] && z >= a[1] && z < a[3]) {
        const l = levels && Number.isFinite(levels[n]) ? levels[n] : bs[n].level;
        return l > bs[n].bottom ? l : null;
      }
    }
    return null;
  }
  const cellAt = (G, ck, k) => { const c = G.chunks.get(ck); return c ? c.get(k) || null : null; };
  const stored = (G) => { let n = 0; for (const c of G.chunks.values()) for (const x of c.values()) n += x.water; return n; };

  function add(G, i, k, y, units) {
    if (units <= 0 || !inField(G, i, k)) return;
    colSpans(G, i, k);
    if (!floorBelow(y)) return;
    const f = [FT, FM];
    const ck = chunkOf(G, i, k), col = colOf(i, k), kk = key(col, f[0]);
    let chunk = G.chunks.get(ck);
    if (!chunk) G.chunks.set(ck, (chunk = new Map()));
    let c = chunk.get(kk);
    if (!c) chunk.set(kk, (c = cellOf(col, f[0], f[1] & 255)));
    c.water = Math.min(4294967295, c.water + units);
    G.poured += units;
    G.active.add(ck);
    G.redraw.add(ck);
  }
  function apply(G, ch) {
    if (ch.kind === "pour") {
      const [ci, ck] = column(G, ch.at[0], ch.at[2]), each = idiv(ch.units, 81);
      for (let dk = -4; dk <= 4; dk++) for (let di = -4; di <= 4; di++) {
        const extra = di === 0 && dk === 0 ? ch.units - each * 81 : 0;
        add(G, ci + di, ck + dk, ch.at[1] + FEET_MM, each + extra);
      }
    }
  }
  function soakAt(rate, s) {
    if (rate <= 0) return 0;
    const per = (n) => Math.floor((rate * n * STEP_MS) / 60000);
    return per(s) - per(Math.max(0, s - 1));
  }

  const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const GONE = -1, NONE = -2;
  // (the step's scratch on each stack: its new outflows nf, their targets
  // nt (a stack's key, GONE or NONE) and chunks nck, its soak ns, what a
  // grate takes nd (−1 none), whether it is still soaking nsk)
  const OUTS = [];
  function step(G, levels, k = DEFAULTS) {
    const s = G.step + 1;
    if (G.pending.length) {
      const due = G.pending.filter((p) => p.step <= s);
      G.pending = G.pending.filter((p) => p.step > s);
      for (const p of due) apply(G, p);
    }
    G.step = s;
    if (G.chunks.size === 0) { G.active.clear(); return; }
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
    const mats = G.b.plan.materials, soakOf = mats.map((m) => (m.pattern === "grass" ? k.soak_grass : m.pattern === "earth" ? k.soak_earth : 0));
    const keep = k.keep_pm, gain = k.flow_pm, film = k.film;
    // pass 1: each stack's outflows, from the tops as they were
    const outs = OUTS;
    outs.length = 0;
    const basinBoxes = (G.b.plan.basins || []).map((w) => w.at);
    for (const ck of todo) {
      const nearGrate = chunkMeets(G, G.grateChunks, ck, G.grates), nearBasin = chunkMeets(G, G.basinChunks, ck, basinBoxes);
      const ci0 = (ck % G.cw) * CHUNK, ck0 = Math.floor(ck / G.cw) * CHUNK;
      for (const c of G.chunks.get(ck).values()) {
        const cf = c.flow;
        if (c.water === 0 && cf[0] === 0 && cf[1] === 0 && cf[2] === 0 && cf[3] === 0) continue;
        const i = ci0 + (c.col % CHUNK), kz = ck0 + Math.floor(c.col / CHUNK);
        const nf = c.nf, nt = c.nt, nck = c.nck;
        nf[0] = nf[1] = nf[2] = nf[3] = 0;
        nt[0] = nt[1] = nt[2] = nt[3] = NONE;
        c.ns = 0; c.nsk = false; c.nd = -1; c.ck = ck;
        outs.push(c);
        if (nearGrate && inGrate(G, i, kz)) { c.nd = c.water; continue; }
        const water = c.water, top = topOf(c.floor, c);
        if (water >= film) {
          const topMm = ceilDiv(top, PER_MM);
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
                  to = ((nk % CHUNK) * CHUNK + (ni % CHUNK)) * 131072 + (Math.max(-65536, Math.min(65535, f0)) + 65536);
                  const ch = G.chunks.get(toCk), n = ch ? ch.get(to) : undefined;
                  topN = n ? f0 * PER_MM + (n.packed + n.ice) * VOXEL_MM * PER_MM + n.loose + n.water : f0 * PER_MM;
                }
              }
            }
            const diff = Math.min(top - topN, 2147483647);
            const f = Math.floor((cf[d] * keep) / 1000) + Math.floor((diff * gain) / 1000);
            nf[d] = f < 0 ? 0 : f > 2147483647 ? 2147483647 : f;
            nt[d] = to;
            nck[d] = toCk;
          }
          const sum = nf[0] + nf[1] + nf[2] + nf[3];
          if (sum > water) for (let d = 0; d < 4; d++) nf[d] = idiv(nf[d] * water, sum);
        }
        const out = nf[0] + nf[1] + nf[2] + nf[3];
        const rate = soakOf[c.mat] || 0;
        if (rate > 0) {
          c.ns = Math.max(0, Math.min(soakAt(rate, s), water - out));
          c.nsk = water - out - c.ns > 0;
        }
      }
    }
    // pass 2: the water moves
    const moved = new Set();
    for (let q = 0; q < outs.length; q++) {
      const c = outs[q], bw = c.water, bf = c.flow, nf = c.nf;
      const drain = c.nd >= 0;
      if (drain) {
        G.drained += c.nd;
        c.water -= c.nd;
        nf[0] = nf[1] = nf[2] = nf[3] = 0;
      } else {
        c.water = c.water - (nf[0] + nf[1] + nf[2] + nf[3]) - c.ns;
        G.soaked += c.ns;
      }
      if (bw !== c.water || bf[0] !== nf[0] || bf[1] !== nf[1] || bf[2] !== nf[2] || bf[3] !== nf[3] || c.ns > 0 || c.nsk || nf[0] || nf[1] || nf[2] || nf[3]) moved.add(c.ck);
      c.flow = nf;
      c.nf = bf;
      if (drain) continue;
      for (let d = 0; d < 4; d++) {
        const f = nf[d];
        if (f === 0) continue;
        const to = c.nt[d];
        if (to === NONE) continue;
        if (to === GONE) { G.drained += f; continue; }
        const nck = c.nck[d];
        let chunk = G.chunks.get(nck);
        if (!chunk) G.chunks.set(nck, (chunk = new Map()));
        let n = chunk.get(to);
        if (!n) {
          const col = keyCol(to), f0 = keyFloor(to);
          colSpans(G, (nck % G.cw) * CHUNK + (col % CHUNK), Math.floor(nck / G.cw) * CHUNK + Math.floor(col / CHUNK));
          chunk.set(to, (n = cellOf(col, f0, floorBelow(f0) ? FM & 255 : 255)));
        }
        n.water = Math.min(4294967295, n.water + f);
        moved.add(nck);
      }
    }
    outs.length = 0;
    for (const ck of moved) {
      const chunk = G.chunks.get(ck);
      if (chunk) {
        for (const [kk, c] of chunk) if (!(c.water > 0 || c.flow[0] || c.flow[1] || c.flow[2] || c.flow[3] || c.packed > 0 || c.loose > 0 || c.ice > 0)) chunk.delete(kk);
        if (chunk.size === 0) G.chunks.delete(ck);
      }
      G.redraw.add(ck);
    }
    G.active = moved;
  }

  function hash(G) {
    let sum = 0;
    for (const [ck, chunk] of G.chunks) for (const c of chunk.values()) {
      let h = 0x811c9dc5;
      for (const v of [ck, c.col, c.floor >>> 0, c.mat, c.packed, c.loose, c.ice, c.water, c.kind, c.tint, c.flow[0], c.flow[1], c.flow[2], c.flow[3]]) h = mix(h, v);
      sum = (sum + h) >>> 0;
    }
    return sum;
  }

  // ---- the wire ----
  // the `grid` frame: `at <epoch> <step>`, a `c` line a stack, the changes to come
  function load(G, msg) {
    G.chunks.clear();
    G.active.clear();
    G.pending = [];
    G.sums.clear();
    G.epoch = msg.epoch;
    G.step = msg.step;
    for (const c of msg.cells) {
      let chunk = G.chunks.get(c.ck);
      if (!chunk) G.chunks.set(c.ck, (chunk = new Map()));
      chunk.set(key(c.col, c.floor), Object.assign(cellOf(c.col, c.floor, c.mat), { packed: c.packed, loose: c.loose, ice: c.ice, water: c.water, kind: c.kind, tint: c.tint, flow: c.flow.slice() }));
      G.active.add(c.ck);
    }
    for (const ch of msg.changes) G.pending.push(ch);
    G.redraw = new Set(G.meshes.keys());
    for (const ck of G.chunks.keys()) G.redraw.add(ck);
    G.loaded = true;
    G.want = false;
    return G;
  }
  function change(G, ch) {
    if (!G.loaded) return true;
    if (ch.step <= G.step) { G.want = true; return false; }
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
    const target = G.server.step + Math.floor((now - G.server.at) / STEP_MS) - LAG;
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
    const f0 = FT, c = cellAt(G, ck, key(colOf(i, k), f0));
    if (!c || !(c.water > 0)) return null;
    return { top: topOf(f0, c) / PER_MM / 1000, floor: f0 / 1000 };
  }

  // ---- drawing: per chunk, the tops merged into runs and rows, a side
  // where the next column's water stands lower; 6 floats a vertex: x, y,
  // z, the flow's vx, vz, the face (0 up, 1 +x, 2 −x, 3 +z, 4 −z) ----
  function drawnTop(c) { return c.floor + Math.max(FILM_DRAWN, (solid(c) + Math.ceil(c.water / LEVEL) * LEVEL) / PER_MM); }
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
      const t = drawnTop(c), f = c.flow, vx = Math.max(-1.5, Math.min(1.5, (0.4 * (f[0] - f[1])) / Math.max(1, c.water))), vz = Math.max(-1.5, Math.min(1.5, (0.4 * (f[2] - f[3])) / Math.max(1, c.water)));
      const kk = `${t}`;
      let list = byTop.get(kk);
      if (!list) byTop.set(kk, (list = { t, cells: [] }));
      list.cells.push([c.col % CHUNK, Math.floor(c.col / CHUNK), vx, vz]);
    }
    for (const { t, cells } of byTop.values()) {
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
        quad([[x0, t, z0], [x0, t, z1], [x1, t, z1], [x1, t, z0]], q.vx, q.vz, 0);
      }
    }
    // the sides: where the next column's water (or floor) stands lower
    for (const c of chunk.values()) {
      if (!(c.water > 0)) continue;
      const [i, k] = [ci0 + (c.col % CHUNK), ck0 + Math.floor(c.col / CHUNK)], t = drawnTop(c);
      for (let d = 0; d < 4; d++) {
        const ni = i + DIRS[d][0], nk = k + DIRS[d][1];
        colSpans(G, ni, nk);
        let low = c.floor;
        if (floorBelow(Math.ceil(t))) {
          const nf = FT;
          if (solidAt(Math.max(c.floor, nf) + 1)) continue;
          const n = inField(G, ni, nk) ? cellAt(G, chunkOf(G, ni, nk), key(colOf(ni, nk), nf)) : null;
          const nt = n && n.water > 0 ? drawnTop(n) : nf;
          if (nt >= t) continue;
          low = Math.max(c.floor, nt);
        }
        const x0 = G.fx0 + i * VOXEL_MM, z0 = G.fz0 + k * VOXEL_MM, x1 = x0 + VOXEL_MM, z1 = z0 + VOXEL_MM;
        if (d === 0) quad([[x1, low, z0], [x1, t, z0], [x1, t, z1], [x1, low, z1]], 0, 0, 1);
        else if (d === 1) quad([[x0, low, z1], [x0, t, z1], [x0, t, z0], [x0, low, z0]], 0, 0, 2);
        else if (d === 2) quad([[x0, low, z1], [x1, low, z1], [x1, t, z1], [x0, t, z1]], 0, 0, 3);
        else quad([[x1, low, z0], [x0, low, z0], [x0, t, z0], [x1, t, z0]], 0, 0, 4);
      }
    }
    return Float32Array.from(v);
  }
  function mesh(G) {
    if (G.redraw.size) {
      for (const ck of G.redraw) {
        const m = meshChunk(G, ck);
        if (m && m.length) G.meshes.set(ck, m); else G.meshes.delete(ck);
      }
      G.redraw.clear();
      let n = 0;
      for (const m of G.meshes.values()) n += m.length;
      const data = new Float32Array(n);
      let at = 0;
      for (const m of G.meshes.values()) { data.set(m, at); at += m.length; }
      G.drawn = { data, count: n / 6 };
    }
    return G.drawn || { data: new Float32Array(0), count: 0 };
  }

  let now0 = null;
  const use = (G) => { now0 = G; };
  const current = () => now0;

  return {
    VOXEL_MM, CHUNK, PER_MM, STEP_MS, HASH_EVERY, LAG, DEFAULTS, knob, make, load, change, clock, check, wanted, run, step, placeChanged,
    waterAt, mesh, stored, hash, idiv, use, current,
  };
})();
