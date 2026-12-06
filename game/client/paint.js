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
// spreads only once full. A landing on a wet floor cell (level 1 or 2)
// soaks in and takes it to solid in one go (so a spray's zone fills in two
// landings, not three), and a pool's edge cell newly wetted by overflow
// wets POOL_FILM bare neighbours too (a thin film), so a pool spreads wider.
// On a wall, a full cell feeds the cell below it up to level 2, one step
// every WALL_S, and a landing on a full wall cell runs down (at most
// WALL_WALK cells) to the first cell with room.
//
// The player's blade (body 100, the browser's own) is painted here too, but
// never sent: it is gone on reload.
//
// New and raised spots wait to be sent: `step` hands out at most one batch
// of MAX_BATCH entries every SEND_S, none while it cannot be sent (they wait,
// at most MAX_UNSENT, the oldest dropped first; a batch that could not go
// is put back, `putBack`). A voxel removed from a body takes its paint with
// it; one moved to a new piece (removed from one body, added to a piece
// within LOOSE_S) keeps it, as the server re-keys it, and so does a spot of
// it still waiting to be sent.
window.Paint = (() => {
  const LEVELS = [0, 0.45, 0.75, 1.0]; // how far toward blood red, by level
  const BLOOD = [107, 8, 10]; // (0.42, 0.03, 0.04) × 255
  const STEP = 85; // texel byte per level (255 / 3)
  // (the arena, slice 1: the 64 m field and its 6 m walls; the server's paint::ARENA_CELLS, WALL_CELLS)
  const CELLS = 1600, WALL_UP = 300, SIDE = 2 * CELLS;
  const RUN_S = 0.08, WALL_S = 0.2, RUN_CAP = 400, MAX_TICKS = 3;
  const WET = 24; // a landing's wetness: about how many voxels its paint may run
  const POOL_WALK = 64; // steps a blood landing on a full floor cell may walk to find room
  const POOL_FILM = 1; // a pool's edge cell newly wetted by overflow also wets this many bare neighbours (level 1)
  const WALL_WALK = 24; // steps down a landing on a full wall cell may run to find room
  const MAX_BATCH = 256, SEND_S = 0.1, MAX_UNSENT = 4096;
  const LOOSE_S = 3;
  const BLADE = 100; // the player's weapon in the hand: painted, never sent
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

  // The state. Floor texels are (v + CELLS) × SIDE + u + CELLS; the four
  // walls are stacked, wall s (1..4) in rows (s − 1) × WALL_UP + up. (The
  // floor is every top a drop meets, one cell for the column.) A texel's byte is
  // its level × 85.
  function create(opts = {}) {
    return {
      random: generator(opts.seed ?? 1),
      clock: 0, runAcc: 0, wallAcc: 0, sinceSend: Infinity, cursor: 0,
      smearTokens: SMEAR_BURST, // cells smears and prints may still change now (refilled by `step`)
      bodies: new Map(), // body → Map(voxel key → level + 4 × wetness)
      active: new Map(), // body → Set(voxel key): level ≥ 2 and wet
      tints: new Map(), // body → Set(voxel key) changed since takeTints
      // both kept in the order they came (so the old ones go first):
      loose: new Map(), // voxel key → { level, at, from }: paint of a voxel just removed
      added: new Map(), // voxel key → { body, at }: a voxel just added to a piece that paint elsewhere may still follow
      floor: new Uint8Array(SIDE * SIDE), walls: new Uint8Array(SIDE * 4 * WALL_UP),
      dirtyFloor: [], dirtyWalls: [], full: true, // full: the textures need a whole upload
      runners: new Set(), // wall texels at level 3
      outBody: new Map(), outArena: new Map(), // waiting to be sent: key → entry
      weapons: new Map(), // weapon id → Map(voxel key → level): a weapon's paint while it is not in the hand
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
      enqueue(state, state.outBody, `${body}:${k}`, { body, part: v.part, x: v.x, y: v.y, z: v.z, s: level });
    }
  }

  // Queues `entry` under `id` in `map` (outBody or outArena), the oldest
  // waiting entries dropped beyond MAX_UNSENT.
  function enqueue(state, map, id, entry) {
    map.delete(id); // (a raised spot is the newest: the oldest go first)
    map.set(id, entry);
    while (state.outBody.size + state.outArena.size > MAX_UNSENT) {
      const from = state.outBody.size && (map === state.outBody || !state.outArena.size) ? state.outBody : state.outArena;
      from.delete(from.keys().next().value);
    }
  }

  // A waiting spot of voxel `k` on body `from` now belongs to body `to` (its
  // voxel moved to a new piece), as the server will have it.
  function rekeyOut(state, from, to, k) {
    const id = `${from}:${k}`, e = state.outBody.get(id);
    if (!e) return;
    state.outBody.delete(id);
    const had = state.outBody.get(`${to}:${k}`);
    enqueue(state, state.outBody, `${to}:${k}`, { ...e, body: to, s: Math.max(e.s, had ? had.s : 0) });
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
      enqueue(state, state.outArena, `${s}:${i}`, { surface: s, u: c.u, v: c.v, s: level });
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
      let lv = texLevel(state.walls, i);
      for (let walk = 0; walk <= WALL_WALK && lv >= 3; walk++) {
        if (i - SIDE < 0 || Math.floor(i / SIDE) % WALL_UP === 0) return; // the bottom row
        i -= SIDE;
        lv = texLevel(state.walls, i);
      }
      if (lv < 3) setTexel(state, surface, i, lv + 1, true);
      return;
    }
    // the floor: a full cell passes it on to its lowest 4-neighbour
    for (let walk = 0; walk <= POOL_WALK; walk++) {
      const lv = texLevel(state.floor, i);
      if (lv < 3) {
        setTexel(state, 0, i, lv === 0 ? 1 : 3, true);
        if (lv === 0 && walk > 0) film(state, i);
        return;
      }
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

  // Wets up to POOL_FILM bare 4-neighbours of floor texel `i` to level 1.
  function film(state, i) {
    const u = i % SIDE, v = Math.floor(i / SIDE), first = Math.floor(state.random() * 4);
    for (let n = 0, left = POOL_FILM; n < 4 && left > 0; n++) {
      const [du, dv] = [[1, 0], [-1, 0], [0, 1], [0, -1]][(first + n) % 4];
      const nu = u + du, nv = v + dv;
      if (nu < 0 || nv < 0 || nu >= SIDE || nv >= SIDE) continue;
      const j = nv * SIDE + nu;
      if (texLevel(state.floor, j) === 0) { setTexel(state, 0, j, 1, true); left--; }
    }
  }

  // ---- smears and prints ----
  // Something moving over painted floor or wall drags its paint along: the
  // contact's cells (`cells`, flat u, v pairs: a sole, a piece's patch)
  // are cut into lanes along `dir` (a unit vector in the surface's u, v);
  // each lane's paint is laid down in a streak just past the contact's
  // leading edge, at most SMEAR_THIN[j] in the j-th cell ahead (and no more
  // than the lane's richest cell), thinning as it goes, and the same amount
  // is lifted from the lane's painted cells, one level from each at most,
  // the ones nearest the leading edge first. The lane's other full cells
  // (level CARRY_FROM) give a level too, to what touched them: it leaves
  // with the sole, so a step in a pool leaves its print there. So paint is
  // moved or taken away, never made: the total of the levels never grows
  // in this browser (the server keeps the higher of a cell's old and new
  // level, so after a reload lowered cells are back and stored blood has
  // grown by the streaks and prints)
  // (a streak that runs into full cells or off the surface lays down less
  // and lifts as much less, but for the full cells), and a solid pool
  // under one step comes down by a level at most. Every change
  // goes the way a landing's does (drawn, queued, sent). A smear changes at
  // most SMEAR_MAX cells, and smears and prints together at most
  // SMEAR_RATE cells a second (SMEAR_BURST at once): a lane that would go
  // over is left as it is. A contact with no paint under it changes
  // nothing and costs one read per cell.
  //
  // A sole (`sole()`, one per foot) carries blood: a plant (`plant`) on
  // painted floor (at least LOAD_MIN cells under it) smears and loads the
  // sole with PRINT_STEPS steps; a plant on clean floor with a loaded sole
  // leaves a print (`print`): its cells at level 2 for the first two, then
  // 1, the last two only partly (a share load / 3 of the cells, picked by
  // the state's generator), so prints fade out over about six steps. A
  // print only raises cells.
  const SMEAR_THIN = [3, 2, 2, 1, 1, 1]; // the most a streak lays in its j-th cell ahead
  const SMEAR_MAX = 128, SMEAR_RATE = 1500, SMEAR_BURST = 384; // cells: one smear; a second; at once
  const LOAD_MIN = 4, PRINT_STEPS = 6;
  const CARRY_FROM = 3; // a full cell under a smear that the streak had no room for still gives a level (to the sole: lost)
  const CELL_M = 0.02; // a cell's side, metres (Blood's CELL_MM)
  const NO_SMEAR = Object.freeze({ changed: 0, painted: 0, laid: 0, lifted: 0 });

  // Drags paint on `surface` (0 floor, 1..4 walls) from under `cells` along
  // `dir`; `opts.max`: at most this many cells changed (SMEAR_MAX).
  // Returns { changed (cells), painted (contact cells with paint), laid
  // (levels moved), lifted (levels lifted: laid and carried off) }.
  function smear(state, surface, cells, dir, opts = {}) {
    const n = cells.length >> 1;
    if (!n) return NO_SMEAR;
    const tex = surface === 0 ? state.floor : state.walls;
    let painted = 0;
    for (let c = 0; c < n; c++) {
      const i = texel(surface, cells[2 * c], cells[2 * c + 1]);
      if (i >= 0 && tex[i]) painted++;
    }
    if (!painted) return NO_SMEAR;
    const len = Math.hypot(dir[0], dir[1]);
    if (!(len > 1e-6)) return { changed: 0, painted, laid: 0, lifted: 0 };
    const dx = dir[0] / len, dy = dir[1] / len, px = -dy, py = dx;
    let cu = 0, cv = 0;
    for (let c = 0; c < n; c++) { cu += cells[2 * c] / n; cv += cells[2 * c + 1] / n; }
    // the lanes: the contact's leading edge in each, and its painted cells
    const inside = new Set(), lanes = new Map();
    for (let c = 0; c < n; c++) {
      const u = cells[2 * c], v = cells[2 * c + 1], i = texel(surface, u, v);
      if (i < 0 || inside.has(i)) continue;
      inside.add(i);
      const t = (u - cu) * dx + (v - cv) * dy, lane = Math.round((u - cu) * px + (v - cv) * py);
      let l = lanes.get(lane);
      if (!l) lanes.set(lane, (l = { front: -Infinity, sources: [], top: 0 }));
      if (t > l.front) l.front = t;
      const lv = texLevel(tex, i);
      if (lv > 0) { l.sources.push({ i, t }); if (lv > l.top) l.top = lv; }
    }
    const limit = Math.min(opts.max ?? SMEAR_MAX, Math.floor(state.smearTokens));
    let changed = 0, laid = 0, lifted = 0;
    for (const lane of Array.from(lanes.keys()).sort((a, b) => a - b)) {
      const l = lanes.get(lane);
      if (!l.sources.length) continue;
      // the streak: what each cell ahead takes
      let budget = l.sources.length;
      const give = [], seen = new Set();
      for (let j = 0; j < SMEAR_THIN.length && budget > 0; j++) {
        const s = l.front + 1 + j;
        const u = Math.round(cu + px * lane + dx * s), v = Math.round(cv + py * lane + dy * s);
        const i = texel(surface, u, v);
        if (i < 0) break; // off the surface
        if (inside.has(i) || seen.has(i)) continue;
        seen.add(i);
        const room = Math.min(SMEAR_THIN[j], l.top) - texLevel(tex, i);
        if (room <= 0) continue;
        const g = Math.min(room, budget);
        give.push(i, g);
        budget -= g;
      }
      const total = l.sources.length - budget;
      // the rest of the lane's full cells give a level to what touched them
      l.sources.sort((a, b) => b.t - a.t || a.i - b.i);
      let carried = 0;
      for (let k = total; k < l.sources.length; k++) if (texLevel(tex, l.sources[k].i) >= CARRY_FROM) carried++;
      if (!(total + carried) || changed + give.length / 2 + total + carried > limit) continue;
      for (let k = 0; k < give.length; k += 2) setTexel(state, surface, give[k], texLevel(tex, give[k]) + give[k + 1], true);
      for (let k = 0; k < l.sources.length; k++) {
        const i = l.sources[k].i, lv = texLevel(tex, i);
        if (k < total || lv >= CARRY_FROM) setTexel(state, surface, i, lv - 1, true);
      }
      changed += give.length / 2 + total + carried;
      laid += total;
      lifted += total + carried;
    }
    state.smearTokens -= changed;
    return { changed, painted, laid, lifted };
  }
  const smearFloor = (state, cells, dir, opts) => smear(state, 0, cells, dir, opts);
  // A wall's cells: u along it (z on walls 1 and 2, x on 3 and 4), v up.
  const smearWall = (state, surface, cells, dir, opts) => (surface >= 1 && surface <= 4 ? smear(state, surface, cells, dir, opts) : NO_SMEAR);

  // A foot's carried blood.
  const sole = () => ({ load: 0 });

  // Leaves a print of a sole carrying `load` steps on floor `cells`: see
  // above. Returns the cells changed.
  function print(state, cells, load) {
    if (!(load > 0)) return 0;
    const level = load >= PRINT_STEPS - 1 ? 2 : 1, cover = Math.min(1, load / 3);
    const limit = Math.min(SMEAR_MAX, Math.floor(state.smearTokens));
    let changed = 0;
    for (let c = 0; c + 1 < cells.length && changed < limit; c += 2) {
      if (cover < 1 && state.random() >= cover) continue;
      const i = texel(0, cells[c], cells[c + 1]);
      if (i < 0 || texLevel(state.floor, i) >= level) continue;
      setTexel(state, 0, i, level, true);
      changed++;
    }
    state.smearTokens -= changed;
    return changed;
  }

  // A foot planted on floor `cells`, moving along `dir` (unit, floor u v:
  // world x z): it smears what is under it and loads `s` (its sole) if it
  // stood in blood, else prints from its load. Returns the smear's result
  // and `printed` (cells).
  function plant(state, s, cells, dir, opts) {
    const r = smear(state, 0, cells, dir, opts);
    if (r.painted >= LOAD_MIN) { s.load = PRINT_STEPS; return { ...r, printed: 0 }; }
    let printed = 0;
    if (s.load > 0) { printed = print(state, cells, s.load); s.load--; }
    return { ...r, printed };
  }

  // The cells (flat u, v) of a w × l metre rectangle on a surface centred
  // at (x, y) metres (floor: world x, z; a wall: along, up), its length
  // along the unit (fx, fy).
  function rect(x, y, fx, fy, w, l) {
    const out = [], seen = new Set(), nl = Math.max(1, Math.round(l / CELL_M)), nw = Math.max(1, Math.round(w / CELL_M));
    for (let a = 0; a < nl; a++) {
      const al = (a + 0.5) * CELL_M - l / 2;
      for (let b = 0; b < nw; b++) {
        const bw = (b + 0.5) * CELL_M - w / 2;
        const u = Math.floor((x + fx * al - fy * bw) / CELL_M), v = Math.floor((y + fy * al + fx * bw) / CELL_M);
        const id = (u + 4096) * 8192 + v + 4096;
        if (seen.has(id)) continue;
        seen.add(id);
        out.push(u, v);
      }
    }
    return out;
  }
  // The cells of a disc of radius r metres centred at (x, y).
  function patch(x, y, r) {
    const out = [], u0 = Math.floor((x - r) / CELL_M), u1 = Math.floor((x + r) / CELL_M);
    const v0 = Math.floor((y - r) / CELL_M), v1 = Math.floor((y + r) / CELL_M);
    for (let u = u0; u <= u1; u++) for (let v = v0; v <= v1; v++) {
      if (Math.hypot((u + 0.5) * CELL_M - x, (v + 0.5) * CELL_M - y) <= r + CELL_M / 2) out.push(u, v);
    }
    return out;
  }

  // A contact followed while it slides: `track()` makes one; `moved(t, a,
  // b, touching, step)` takes the contact's place (a, b metres on its
  // surface) and returns the unit direction it moved since it last did, once
  // it has moved `step` metres while touching (else null); losing contact
  // forgets the place.
  const track = () => ({ at: null });
  function moved(t, a, b, touching, step = 2 * CELL_M) {
    if (!touching) { t.at = null; return null; }
    if (!t.at) { t.at = [a, b]; return null; }
    const da = a - t.at[0], db = b - t.at[1], d = Math.hypot(da, db);
    if (d < step) return null;
    t.at = [a, b];
    return [da / d, db / d];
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
  // neighbours at least `half` lower, those within LEVEL_TIE voxel of the
  // lowest; of them the one horizontally nearest (straight below first), a
  // tie broken by `random`; −1 if none.
  const LEVEL_TIE = 0.1, NEAR_TIE = 0.05; // voxels
  const found = new Int32Array(26);
  function below(sh, world, i, half, random) {
    const y = world[3 * i + 1], part = sh.perPart ? sh.parts[i] : -1;
    let n = 0, low = Infinity;
    for (const [dx, dy, dz] of AROUND) {
      const j = sh.cells.get(cellKey(sh.at[3 * i] + dx, sh.at[3 * i + 1] + dy, sh.at[3 * i + 2] + dz, part));
      if (j === undefined) continue;
      const wy = world[3 * j + 1];
      if (wy > y - half) continue;
      found[n++] = j;
      if (wy < low) low = wy;
    }
    if (!n) return -1;
    const voxel = 2 * half, x = world[3 * i], z = world[3 * i + 2];
    let best = -1, bestH = Infinity, ties = 0;
    for (let c = 0; c < n; c++) {
      const j = found[c];
      if (world[3 * j + 1] > low + LEVEL_TIE * voxel) continue;
      const h = Math.hypot(world[3 * j] - x, world[3 * j + 2] - z);
      if (h < bestH - NEAR_TIE * voxel) { best = j; bestH = h; ties = 1; }
      else if (h <= bestH + NEAR_TIE * voxel && random() * ++ties < 1) best = j;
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
      const j = below(sh, view.world, i, view.half, state.random);
      const kj = j >= 0 ? sh.keys[j] : -1, pj = j >= 0 ? m.get(kj) : undefined, lb = levelOf(pj);
      const target = Math.min(L, reachOf(wet - 1));
      if (j < 0 || lb >= target) { setBody(state, body, k, L, 0, false); continue; } // dry
      setBody(state, body, kj, lb + 1, Math.max(wetOf(pj), wet - 1), true);
      if (state.random() < 1 / 3 && L - 1 >= Math.max(2, lb + 1)) setBody(state, body, k, L - 1, wet, false);
    }
    state.cursor = (state.cursor + count) % total;
  }

  // One wall step: each full wall cell feeds the cell below it, up to 2;
  // one at the bottom row, or whose cell below is fed, runs no more.
  function wallStep(state) {
    for (const i of state.runners) {
      if (texLevel(state.walls, i) < 3) { state.runners.delete(i); continue; }
      const up = Math.floor(i / SIDE) % WALL_UP;
      const j = i - SIDE, lv = up === 0 ? 3 : texLevel(state.walls, j);
      if (lv >= 2) { state.runners.delete(i); continue; }
      setTexel(state, 1 + Math.floor(Math.floor(i / SIDE) / WALL_UP), j, lv + 1, true);
    }
  }

  // Moves paint on by `dt` seconds: running on the bodies, wall drips, and
  // the next batch to send. `bodies` is a Map of body id → { world (its
  // voxels placed this frame, flat), shape (from `shape`), half (half a
  // voxel, metres) }; `canSend` false (the socket is closed) takes nothing
  // from the queue. Returns { body: [...], arena: [...] }, the batch to send
  // now (both empty when none is due).
  function step(state, dt, bodies, canSend = true) {
    dt = Math.max(0, Math.min(1, dt));
    state.clock += dt;
    state.sinceSend += dt;
    state.smearTokens = Math.min(SMEAR_BURST, state.smearTokens + SMEAR_RATE * dt);
    state.runAcc += dt;
    for (let t = 0; state.runAcc >= RUN_S && t < MAX_TICKS; t++) { state.runAcc -= RUN_S; run(state, bodies); }
    if (state.runAcc >= RUN_S) state.runAcc = 0;
    state.wallAcc += dt;
    if (state.wallAcc >= WALL_S) { state.wallAcc = 0; wallStep(state); }
    expire(state.loose, state.clock);
    expire(state.added, state.clock);
    const out = { body: [], arena: [] };
    if (!canSend || state.sinceSend < SEND_S || (!state.outBody.size && !state.outArena.size)) return out;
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

  // Drops the entries of `map` older than LOOSE_S at `clock`: they are in
  // the order they came, so it stops at the first young one.
  function expire(map, clock) {
    for (const [k, e] of map) {
      if (clock - e.at <= LOOSE_S) return;
      map.delete(k);
    }
  }

  // A batch from `step` that could not be sent waits again (a newer spot of
  // the same voxel or cell wins).
  function putBack(state, batch) {
    for (const e of batch.body) {
      const id = `${e.body}:${key(e.part, e.x, e.y, e.z)}`;
      if (!state.outBody.has(id)) enqueue(state, state.outBody, id, e);
    }
    for (const e of batch.arena) {
      const id = `${e.surface}:${texel(e.surface, e.u, e.v)}`;
      if (!state.outArena.has(id)) enqueue(state, state.outArena, id, e);
    }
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

  // Forgets every spot but the blade's (as for a fresh connection); the
  // spots waiting to be sent too, unless `keepQueue`.
  function forgetStored(state, keepQueue) {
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
    if (keepQueue) return;
    state.outBody.clear();
    state.outArena.clear();
  }

  // The server's stored paint (Net's `paint` entries), replacing what was
  // known (the blade's is kept). Loaded paint is dry and is not sent back.
  // Spots still waiting to be sent (painted while the socket was closed)
  // stay queued and are put back on top.
  function load(state, entries) {
    forgetStored(state, true);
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
    for (const e of state.outBody.values()) {
      const k = key(e.part, e.x, e.y, e.z);
      if (bodyLevel(state, e.body, k) < e.s) setBody(state, e.body, k, e.s, 0, false);
    }
    for (const e of state.outArena.values()) {
      const i = texel(e.surface, e.u, e.v);
      if (i >= 0 && texLevel(e.surface === 0 ? state.floor : state.walls, i) < e.s) setTexel(state, e.surface, i, e.s, false);
    }
    state.dirtyFloor.length = state.dirtyWalls.length = 0;
    state.full = true;
  }

  // Forgets all paint, the blade's and every weapon's too (a reset).
  function clear(state) {
    forgetStored(state);
    clearBlade(state);
    state.weapons.clear();
  }

  // Another weapon in the hand: the paint on body 100 is kept as weapon
  // `from`'s (its id; none kept when null), and weapon `to`'s kept paint
  // (if any) is put on body 100 instead. A weapon keeps its stains while
  // the page lives, per weapon type (browser only; lost on reload), in its
  // own model's cells (the item's, as the rack and the floor draw it).
  // `fromRows` and `toRows` (0 when not given) say how many rows the model
  // drawn in the hand sits from the weapon's own along the blade (a grip's
  // shape row, the one-handed spear's: `shapeRows`), so the same stains
  // follow the weapon across its grips: blood on the point stays on the
  // point.
  function swapBlade(state, from, to, fromRows = 0, toRows = 0) {
    if (from) {
      const blade = state.bodies.get(BLADE), kept = new Map();
      if (blade) for (const [k, packed] of blade) { const m = shiftKey(k, -fromRows); if (m !== null) kept.set(m, levelOf(packed)); }
      if (kept.size) state.weapons.set(from, kept);
      else state.weapons.delete(from);
    }
    clearBlade(state);
    const back = to && state.weapons.get(to);
    if (back) for (const [k, level] of back) { const m = shiftKey(k, toRows); if (m !== null) setBody(state, BLADE, m, level, 0, false); }
  }
  // Voxel key `k` moved `rows` along y (null when that leaves the key's range).
  function shiftKey(k, rows) {
    if (!rows) return k;
    const v = unkey(k), y = v.y + rows;
    return y < -128 || y > 127 ? null : key(v.part, v.x, y, v.z);
  }
  // How many rows a weapon's model drawn with a grip's shape row (`drawn`,
  // Weapons.model's cells) sits from its own model (`own`) along the blade:
  // the two butts (their lowest rows) meet. 0 when either has no cells.
  function shapeRows(drawn, own) {
    if (!drawn || !own || !drawn.length || !own.length) return 0;
    const low = (cells) => cells.reduce((a, v) => Math.min(a, v.y), Infinity);
    return low(drawn) - low(own);
  }

  // A weapon's stains wait for their strike's reply: a queue (Map strike id
  // → { keys (a Set of the held weapon's voxel keys in contact), removed
  // (the reply's count; undefined until it comes) }) of the last
  // STAIN_STRIKES strikes. `stainKeep` adds a contact frame's keys and
  // returns those to paint now (its reply has come and removed something);
  // `stainReply` takes the reply and returns the keys to paint (none, and
  // the strike forgotten, when it removed nothing); `stainRefused` forgets a
  // refused strike. A late reply still paints (its cut may be over).
  const STAIN_STRIKES = 8;
  const stainQueue = () => new Map();
  function stainKeep(q, id, keys) {
    let e = q.get(id);
    if (!e) {
      q.set(id, (e = { keys: new Set(), removed: undefined }));
      while (q.size > STAIN_STRIKES) q.delete(q.keys().next().value);
    }
    if (e.removed === 0) return [];
    for (const k of keys) e.keys.add(k);
    return e.removed > 0 ? takeKeys(e) : [];
  }
  function stainReply(q, id, removed) {
    const e = q.get(id);
    // removed nothing: kept as answered (removed 0), so a late contact frame
    // neither paints nor starts a new entry
    if (!(removed > 0)) {
      if (e) { e.keys.clear(); e.removed = 0; return []; }
    }
    if (!e) {
      q.set(id, { keys: new Set(), removed: removed > 0 ? removed : 0 });
      while (q.size > STAIN_STRIKES) q.delete(q.keys().next().value);
      return [];
    }
    e.removed = removed;
    return takeKeys(e);
  }
  const stainRefused = (q, id) => { q.delete(id); };
  function takeKeys(e) {
    const out = Array.from(e.keys);
    e.keys.clear();
    return out;
  }

  // Puts weapon `weapon`'s kept paint on body `body` (a weapon drawn on the
  // rack or the floor), replacing what it had; never sent.
  function wearWeapon(state, body, weapon) {
    const old = state.bodies.get(body);
    if (old) for (const k of old.keys()) mark(state.tints, body, k);
    state.bodies.delete(body);
    state.active.delete(body);
    const kept = weapon && state.weapons.get(weapon);
    if (kept) for (const [k, level] of kept) setBody(state, body, k, level, 0, false);
  }

  // Forgets the paint on the player's weapon (body 100): a reset, or
  // another weapon in the hand.
  function clearBlade(state) {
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
      rekeyOut(state, body, a.body, k);
      state.added.delete(k);
    } else {
      state.loose.delete(k); // to the end: the newest
      state.loose.set(k, { level: levelOf(packed), at: state.clock, from: body });
    }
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
      rekeyOut(state, l.from, body, k);
      state.loose.delete(k);
      return;
    }
    // kept only while paint could still follow: some other body has some there
    let painted = false;
    for (const [b, m] of state.bodies) if (b !== body && b !== BLADE && m.has(k)) { painted = true; break; }
    if (!painted) return;
    state.added.delete(k);
    state.added.set(k, { body, at: state.clock });
  }

  // A whole body is gone (its set dropped): its paint goes; with `unsent`,
  // its spots still waiting to be sent too (a body made anew in play, not
  // one sent again on a reconnect).
  function dropBody(state, body, unsent) {
    if (unsent) for (const [id, e] of state.outBody) if (e.body === body) state.outBody.delete(id);
    state.bodies.delete(body);
    state.active.delete(body);
    state.tints.delete(body);
  }

  // Every painted voxel of body `from` now belongs to body `to` (stage 3E:
  // the dead clone's paint goes with its corpse, as the server moves it),
  // and its spots waiting to be sent with it.
  function moveBody(state, from, to) {
    const m = state.bodies.get(from);
    if (!m) return;
    for (const [k, packed] of m) {
      if (bodyLevel(state, to, k) < levelOf(packed)) setBody(state, to, k, levelOf(packed), wetOf(packed), false);
      rekeyOut(state, from, to, k);
    }
    for (const k of m.keys()) mark(state.tints, from, k);
    state.bodies.delete(from);
    state.active.delete(from);
  }

  // Paints the weapon's voxels `keys` (body 100) at `level`; never sent.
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
    create, land, step, putBack, line, load, clear, clearBlade, swapBlade, shiftKey, shapeRows, wearWeapon, stainQueue, stainKeep, stainReply, stainRefused, STAIN_STRIKES, bodyLevel, arenaLevel, tint, shape, removed, added, dropBody, moveBody, paintBlade,
    smear, smearFloor, smearWall, sole, plant, print, rect, patch, track, moved,
    SMEAR_THIN, SMEAR_MAX, CARRY_FROM, SMEAR_RATE, SMEAR_BURST, LOAD_MIN, PRINT_STEPS,
    takeTints, takeTexels, bodyPaint, key, unkey, levelOf, LEVELS, BLOOD, POOL_WALK, POOL_FILM, WALL_WALK, WET, SIDE, WALL_UP, CELLS, MAX_BATCH, BLADE,
  };
})();
