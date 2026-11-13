// Paint: where a drop lands becomes painted. Body voxels, floor cells and
// wall cells (20 mm) each hold a level, 0 (none) to 3 (solid): a landing
// raises its spot by one, up to 3.
//
// On a body, paint runs (`step`, every RUN_S): a voxel at level ≥ 2 that is
// still wet raises the surface voxel below it (world down, by the body's
// placement this frame) by one, never above its own level nor above what
// its wetness allows, and passes on its wetness less one; one time in three
// it then drops itself by one (never below 2, which would stop it, nor below
// the voxel it fed), so levels never grow downward. A landing makes a voxel wet (WET), so a
// streak runs about WET voxels from where blood keeps landing, thinning to
// level 1 as its wetness runs out; a voxel that has nothing left to feed
// dries. Paint loaded from the server is dry.
//
// On the floor a landing on a full cell (3) passes to its lowest 4-neighbour
// (walking on through full cells, at most POOL_WALK steps), so a pool
// spreads only once full. On a wall, a full cell feeds the cell below it up
// to level 2, one step every WALL_S.
//
// The player's blade (body 100, the browser's own) is painted here too, but
// never sent: it is gone on reload.
//
// New and raised spots wait to be sent: `step` hands out at most one batch
// of MAX_BATCH entries every SEND_S. A voxel removed from a body takes its
// paint with it; one moved to a new piece (removed from one body, added to
// a piece within LOOSE_S) keeps it, as the server re-keys it.
window.Paint = (() => {
  const LEVELS = [0, 0.45, 0.75, 1.0]; // how far toward blood red, by level
  const BLOOD = [107, 8, 10]; // (0.42, 0.03, 0.04) × 255
  const STEP = 85; // texel byte per level (255 / 3)
  const CELLS = 600, WALL_UP = 200, SIDE = 2 * CELLS;
  const RUN_S = 0.08, WALL_S = 0.2, RUN_CAP = 400, MAX_TICKS = 3;
  const WET = 12; // a landing's wetness: about how many voxels its paint may run
  const POOL_WALK = 32;
  const MAX_BATCH = 256, SEND_S = 0.1;
  const LOOSE_S = 3;
  const BLADE = 100; // the browser's own sword: painted, never sent
  // the 26 neighbours
  const AROUND = [];
  for (let z = -1; z <= 1; z++) for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) if (x || y || z) AROUND.push([x, y, z]);

  // part u8 and three i8 cells in one number (as Voxels' key)
  const key = (part, x, y, z) => ((part * 256 + x + 128) * 256 + y + 128) * 256 + z + 128;
  function unkey(k) {
    const z = (k % 256) - 128, y = (Math.floor(k / 256) % 256) - 128, x = (Math.floor(k / 65536) % 256) - 128;
    return { part: Math.floor(k / 16777216), x, y, z };
  }

  function generator(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // The state. Floor texels are (v + 600) × 1200 + u + 600; the four walls
  // are stacked, wall s (1..4) in rows (s − 1) × 200 + up. A texel's byte is
  // its level × 85.
  function create(opts = {}) {
    return {
      random: generator(opts.seed ?? 1),
      clock: 0, runAcc: 0, wallAcc: 0, sinceSend: Infinity, cursor: 0,
      bodies: new Map(), // body → Map(voxel key → level + 4 × wetness)
      active: new Map(), // body → Set(voxel key): level ≥ 2 and wet
      tints: new Map(), // body → Set(voxel key) changed since takeTints
      loose: new Map(), // voxel key → { level, at, from }: paint of a voxel just removed
      added: new Map(), // voxel key → { body, at }: a voxel just added to a piece
      floor: new Uint8Array(SIDE * SIDE), walls: new Uint8Array(SIDE * 4 * WALL_UP),
      dirtyFloor: [], dirtyWalls: [], full: true, // full: the textures need a whole upload
      runners: new Set(), // wall texels at level 3
      outBody: new Map(), outArena: new Map(), // waiting to be sent: key → entry
    };
  }

  const levelOf = (packed) => (packed === undefined ? 0 : packed & 3);
  const wetOf = (packed) => (packed === undefined ? 0 : packed >> 2);

  function bodyLevel(state, body, k) {
    const m = state.bodies.get(body);
    return m ? levelOf(m.get(k)) : 0;
  }

  function mark(map, body, k) {
    let s = map.get(body);
    if (!s) map.set(body, (s = new Set()));
    s.add(k);
  }
  function unmark(map, body, k) {
    const s = map.get(body);
    if (s) s.delete(k);
  }

  // Sets body voxel `k` to `level` and `wet`; `send`: the server should
  // hear of it (a raise).
  function setBody(state, body, k, level, wet, send) {
    let m = state.bodies.get(body);
    if (!m) state.bodies.set(body, (m = new Map()));
    m.set(k, level + 4 * wet);
    mark(state.tints, body, k);
    if (level >= 2 && wet > 0) mark(state.active, body, k);
    else unmark(state.active, body, k);
    if (send && body !== BLADE) {
      const v = unkey(k);
      state.outBody.set(`${body}:${k}`, { body, part: v.part, x: v.x, y: v.y, z: v.z, s: level });
    }
  }

  // Floor (surface 0) or wall texel index, or −1 outside.
  function texel(surface, u, v) {
    if (!(Number.isInteger(u) && Number.isInteger(v)) || u < -CELLS || u >= CELLS) return -1;
    if (surface === 0) return v < -CELLS || v >= CELLS ? -1 : (v + CELLS) * SIDE + u + CELLS;
    if (surface >= 1 && surface <= 4) return v < 0 || v >= WALL_UP ? -1 : ((surface - 1) * WALL_UP + v) * SIDE + u + CELLS;
    return -1;
  }
  function cellOf(surface, i) {
    if (surface === 0) return { u: (i % SIDE) - CELLS, v: Math.floor(i / SIDE) - CELLS };
    const row = Math.floor(i / SIDE);
    return { u: (i % SIDE) - CELLS, v: row % WALL_UP };
  }
  function setTexel(state, surface, i, level, send) {
    const tex = surface === 0 ? state.floor : state.walls;
    tex[i] = level * STEP;
    (surface === 0 ? state.dirtyFloor : state.dirtyWalls).push(i);
    let s = surface;
    if (surface !== 0) {
      s = 1 + Math.floor(Math.floor(i / SIDE) / WALL_UP);
      if (level >= 3) state.runners.add(i);
    }
    if (send) {
      const c = cellOf(s, i);
      state.outArena.set(`${s}:${i}`, { surface: s, u: c.u, v: c.v, s: level });
    }
  }
  const texLevel = (tex, i) => Math.round(tex[i] / STEP);

  // A drop landed (Blood's landing).
  function land(state, l) {
    if (l.kind === "body") {
      let k;
      try { k = key(l.part, l.x, l.y, l.z); } catch { return; }
      const m = state.bodies.get(l.body), had = m ? m.get(k) : undefined;
      setBody(state, l.body, k, Math.min(3, levelOf(had) + 1), WET, levelOf(had) < 3);
      return;
    }
    const surface = l.kind === "floor" ? 0 : l.surface;
    let i = texel(surface, l.u, l.v);
    if (i < 0) return;
    if (surface !== 0) {
      const lv = texLevel(state.walls, i);
      if (lv < 3) setTexel(state, surface, i, lv + 1, true);
      return;
    }
    // the floor: a full cell passes it on to its lowest 4-neighbour
    for (let walk = 0; walk <= POOL_WALK; walk++) {
      const lv = texLevel(state.floor, i);
      if (lv < 3) { setTexel(state, 0, i, lv + 1, true); return; }
      const u = (i % SIDE), v = Math.floor(i / SIDE);
      let best = -1, bestLv = 4, ties = 0;
      for (const [du, dv] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nu = u + du, nv = v + dv;
        if (nu < 0 || nv < 0 || nu >= SIDE || nv >= SIDE) continue;
        const j = nv * SIDE + nu, nl = texLevel(state.floor, j);
        if (nl < bestLv) { best = j; bestLv = nl; ties = 1; }
        else if (nl === bestLv && state.random() * ++ties < 1) best = j;
      }
      if (best < 0) return;
      i = best;
    }
  }

  // The level of floor (surface 0) or wall cell (u, v); 0 outside.
  function arenaLevel(state, surface, u, v) {
    const i = texel(surface, u, v);
    return i < 0 ? 0 : texLevel(surface === 0 ? state.floor : state.walls, i);
  }

  // What running needs of a body, made when its drawn surface changes:
  // `voxels` in its placement order (Cut.rigid's), `instance` per voxel its
  // drawn instance (−1: not on the surface), `origins` the parts' rest
  // origins (Voxels.origins) or null (each part on its own).
  function shape(voxels, instance, origins) {
    const n = voxels.length, index = new Map(), cells = new Map(), keys = new Float64Array(n), at = new Int16Array(3 * n);
    for (let i = 0; i < n; i++) {
      const v = voxels[i], o = origins && origins[v.part] ? origins[v.part] : [0, 0, 0];
      keys[i] = key(v.part, v.x, v.y, v.z);
      index.set(keys[i], i);
      at[3 * i] = v.x + o[0]; at[3 * i + 1] = v.y + o[1]; at[3 * i + 2] = v.z + o[2];
      if (instance[i] >= 0) cells.set(cellKey(at[3 * i], at[3 * i + 1], at[3 * i + 2], origins ? -1 : v.part), i);
    }
    return { n, index, cells, keys, at, instance, perPart: !origins, parts: voxels.map((v) => v.part) };
  }
  const cellKey = (x, y, z, part) => (((part + 1) * 1024 + x + 512) * 1024 + y + 512) * 1024 + z + 512;

  // The surface voxel below voxel i (world down by `world`): among its 26
  // neighbours the lowest, at least `half` lower; −1 if none.
  function below(sh, world, i, half) {
    const y = world[3 * i + 1], part = sh.perPart ? sh.parts[i] : -1;
    let best = -1, bestY = y - half;
    for (const [dx, dy, dz] of AROUND) {
      const j = sh.cells.get(cellKey(sh.at[3 * i] + dx, sh.at[3 * i + 1] + dy, sh.at[3 * i + 2] + dz, part));
      if (j === undefined) continue;
      const wy = world[3 * j + 1];
      if (wy <= bestY) { best = j; bestY = wy; }
    }
    return best;
  }

  // The highest level paint with wetness w may run to.
  const reachOf = (w) => (w >= 9 ? 3 : w >= 4 ? 2 : w >= 1 ? 1 : 0);

  // One running tick over the wet voxels: at most RUN_CAP, taken in turn.
  function run(state, bodies) {
    const list = [];
    for (const [body, set] of state.active) for (const k of set) list.push(body, k);
    const total = list.length / 2;
    if (!total) return;
    const count = Math.min(RUN_CAP, total);
    if (state.cursor >= total) state.cursor = 0;
    for (let c = 0; c < count; c++) {
      const at = (state.cursor + c) % total, body = list[2 * at], k = list[2 * at + 1];
      const view = bodies.get(body), m = state.bodies.get(body);
      if (!view || !view.world || !m) continue; // not placed this frame: waits
      const packed = m.get(k), L = levelOf(packed), wet = wetOf(packed);
      if (L < 2 || wet <= 0) { unmark(state.active, body, k); continue; }
      const sh = view.shape, i = sh.index.get(k);
      if (i === undefined || sh.instance[i] < 0) { unmark(state.active, body, k); continue; }
      const j = below(sh, view.world, i, view.half);
      const kj = j >= 0 ? sh.keys[j] : -1, pj = j >= 0 ? m.get(kj) : undefined, lb = levelOf(pj);
      const target = Math.min(L, reachOf(wet - 1));
      if (j < 0 || lb >= target) { setBody(state, body, k, L, 0, false); continue; } // dry
      setBody(state, body, kj, lb + 1, Math.max(wetOf(pj), wet - 1), true);
      if (state.random() < 1 / 3 && L - 1 >= Math.max(2, lb + 1)) setBody(state, body, k, L - 1, wet, false);
    }
    state.cursor = (state.cursor + count) % total;
  }

  // One wall step: each full wall cell feeds the cell below it, up to 2.
  function wallStep(state) {
    for (const i of state.runners) {
      if (texLevel(state.walls, i) < 3) { state.runners.delete(i); continue; }
      const up = Math.floor(i / SIDE) % WALL_UP;
      if (up === 0) continue;
      const j = i - SIDE, lv = texLevel(state.walls, j);
      if (lv < 2) setTexel(state, 1 + Math.floor(Math.floor(i / SIDE) / WALL_UP), j, lv + 1, true);
    }
  }

  // Moves paint on by `dt` seconds: running on the bodies, wall drips, and
  // the next batch to send. `bodies` is a Map of body id → { world (its
  // voxels placed this frame, flat), shape (from `shape`), half (half a
  // voxel, metres) }. Returns { body: [...], arena: [...] }, the batch to
  // send now (both empty when none is due).
  function step(state, dt, bodies) {
    dt = Math.max(0, Math.min(1, dt));
    state.clock += dt;
    state.sinceSend += dt;
    state.runAcc += dt;
    for (let t = 0; state.runAcc >= RUN_S && t < MAX_TICKS; t++) { state.runAcc -= RUN_S; run(state, bodies); }
    if (state.runAcc >= RUN_S) state.runAcc = 0;
    state.wallAcc += dt;
    if (state.wallAcc >= WALL_S) { state.wallAcc = 0; wallStep(state); }
    for (const [k, l] of state.loose) if (state.clock - l.at > LOOSE_S) state.loose.delete(k);
    for (const [k, a] of state.added) if (state.clock - a.at > LOOSE_S) state.added.delete(k);
    const out = { body: [], arena: [] };
    if (state.sinceSend < SEND_S || (!state.outBody.size && !state.outArena.size)) return out;
    state.sinceSend = 0;
    for (const [k, e] of state.outBody) {
      if (out.body.length >= MAX_BATCH) break;
      out.body.push(e);
      state.outBody.delete(k);
    }
    for (const [k, e] of state.outArena) {
      if (out.body.length + out.arena.length >= MAX_BATCH) break;
      out.arena.push(e);
      state.outArena.delete(k);
    }
    return out;
  }

  // The `paint` line for a batch from `step`, or null for an empty one.
  function line(batch) {
    const m = batch.body.length + batch.arena.length;
    if (!m) return null;
    const words = ["paint", m];
    for (const e of batch.body) words.push("b", e.body, e.part, e.x, e.y, e.z, e.s);
    for (const e of batch.arena) words.push("a", e.surface, e.u, e.v, e.s);
    return words.join(" ");
  }

  // Forgets every spot but the blade's (as for a fresh connection).
  function forgetStored(state) {
    for (const body of state.bodies.keys()) {
      if (body === BLADE) continue;
      for (const k of state.bodies.get(body).keys()) mark(state.tints, body, k);
      state.bodies.delete(body);
      state.active.delete(body);
    }
    state.floor.fill(0);
    state.walls.fill(0);
    state.dirtyFloor.length = state.dirtyWalls.length = 0;
    state.full = true;
    state.runners.clear();
    state.loose.clear();
    state.added.clear();
    state.outBody.clear();
    state.outArena.clear();
  }

  // The server's stored paint (Net's `paint` entries), replacing what was
  // known (the blade's is kept). Loaded paint is dry and is not sent back.
  function load(state, entries) {
    forgetStored(state);
    for (const e of entries) {
      const s = Math.max(0, Math.min(3, e.s | 0));
      if (!s) continue;
      if (e.kind === "body") {
        let k;
        try { k = key(e.part, e.x, e.y, e.z); } catch { continue; }
        setBody(state, e.body, k, s, 0, false);
      } else {
        const i = texel(e.surface, e.u, e.v);
        if (i >= 0) setTexel(state, e.surface, i, s, false);
      }
    }
    state.dirtyFloor.length = state.dirtyWalls.length = 0;
    state.full = true;
  }

  // Forgets all paint, the blade's too (a reset).
  function clear(state) {
    forgetStored(state);
    const blade = state.bodies.get(BLADE);
    if (blade) for (const k of blade.keys()) mark(state.tints, BLADE, k);
    state.bodies.delete(BLADE);
    state.active.delete(BLADE);
  }

  // A voxel left `body`: its paint goes with it, kept a moment in case the
  // voxel reappears on a new piece (or, if it already has, moved there).
  function removed(state, body, part, x, y, z) {
    const m = state.bodies.get(body);
    let k;
    try { k = key(part, x, y, z); } catch { return; }
    const packed = m ? m.get(k) : undefined;
    if (packed === undefined) return;
    m.delete(k);
    unmark(state.active, body, k);
    const a = state.added.get(k);
    if (a && a.body !== body && !bodyLevel(state, a.body, k)) {
      setBody(state, a.body, k, levelOf(packed), 0, false);
      state.added.delete(k);
    } else state.loose.set(k, { level: levelOf(packed), at: state.clock, from: body });
  }

  // A voxel came to `body`: on a piece (FIRST_LOOSE and up), a voxel just
  // removed from another body with the same part and cell brings its paint.
  function added(state, body, part, x, y, z, firstLoose = 1000) {
    if (body < firstLoose) return;
    let k;
    try { k = key(part, x, y, z); } catch { return; }
    const l = state.loose.get(k);
    if (l && l.from !== body) {
      if (!bodyLevel(state, body, k)) setBody(state, body, k, l.level, 0, false);
      state.loose.delete(k);
    } else state.added.set(k, { body, at: state.clock });
  }

  // A whole body is gone (its set dropped): its paint goes.
  function dropBody(state, body) {
    state.bodies.delete(body);
    state.active.delete(body);
    state.tints.delete(body);
  }

  // Paints the blade's voxels `keys` (body 100) at `level`; never sent.
  function paintBlade(state, keys, level = 3) {
    for (const k of keys) if (bodyLevel(state, BLADE, k) < level) setBody(state, BLADE, k, level, 0, false);
  }

  // The voxels whose paint changed since the last call: Map body → Set(key).
  function takeTints(state) {
    const out = state.tints;
    state.tints = new Map();
    return out;
  }

  // Every painted voxel of `body`: Map key → level (packed; use levelOf).
  const bodyPaint = (state, body) => state.bodies.get(body) || new Map();

  // The texels changed since the last call: { full (upload all), floor,
  // walls (texel indices) }.
  function takeTexels(state) {
    const out = { full: state.full, floor: state.dirtyFloor, walls: state.dirtyWalls };
    state.full = false;
    state.dirtyFloor = [];
    state.dirtyWalls = [];
    return out;
  }

  // `rgb` painted at `level` (0..3).
  function tint(rgb, level) {
    const f = LEVELS[Math.max(0, Math.min(3, level | 0))];
    return [0, 1, 2].map((c) => Math.round(rgb[c] + (BLOOD[c] - rgb[c]) * f));
  }

  return {
    create, land, step, line, load, clear, bodyLevel, arenaLevel, tint, shape, removed, added, dropBody, paintBlade,
    takeTints, takeTexels, bodyPaint, key, unkey, levelOf, LEVELS, BLOOD, SIDE, WALL_UP, CELLS, MAX_BATCH, BLADE,
  };
})();
