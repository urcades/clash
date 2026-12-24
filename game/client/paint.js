// Paint: where a drop lands becomes painted. Body voxels, the faces of the
// place's blocks and the field's four walls are cut in cells (a voxel;
// 20 mm), each holding a level, 0 (none) to 3 (solid): a landing raises its
// spot by one, up to 3.
//
// (Bodies, slice 3: blood in the world) A block's paint is kept by face:
// a cell is (block, face 0..5 (+x −x +y −y +z −z), u, v), u and v in 20 mm
// cells from the face's low corner along the face's own axes (as
// Place.mesh lays a face's uv: on an x face z and y, on a top x and z, on
// a z face x and y). Nothing is shared by a column: blood under the
// gallery stays under it. The earth is its ground columns, painted as any
// top. A block that falls carries its paint (its cells go with its low
// corner); one knocked out loses it (`dropBlock`). The field's four walls
// keep their own cells (surfaces 1..4) as before.
//
// Cells are drawn from an atlas (Render): a face's cells in tiles of 16 ×
// 16 (TILE), a tile given a place in the atlas the first time a drop lands
// in it, and a directory saying, for each face of each block, where its
// tiles' places are listed (`dir`: one entry per face, block × 6 + face,
// then the tile lists). A cell's byte is its level + 4 × its look (0 wet,
// 1 tacky, 2 dry); the walls' too.
//
// On a body, paint runs (`step`, every RUN_S): a voxel at level ≥ 2 that is
// still wet raises the surface voxel below it (world down, by the body's
// placement this frame) by one, never above its own level nor above what
// its wetness allows, and passes on its wetness less one; one time in three
// it then drops itself by one (never below 2, which would stop it, nor below
// the voxel it fed), so levels never grow downward. A landing makes a voxel wet (WET), so a
// streak runs about WET voxels from where blood keeps landing, thinning to
// level 1 as its wetness runs out. (Slice 3) A wet voxel with nothing of
// its body below it drips (DRIP_WET of its wetness a drop: `takeDrips`), so
// a lying body bleeds into a pool under it; one with nothing left dries.
// Paint loaded from the server is dry.
//
// On a top a landing on a full cell (3) passes to its lowest 4-neighbour
// (walking on through full cells, at most POOL_WALK steps), across to the
// next block's top where it meets this one (a lower top first: the
// overflow runs downhill), and off the edge where nothing is (it drips: a
// drop falls from there). A landing on a wet top cell (level 1 or 2)
// soaks in and takes it to solid in one go (so a spray's zone fills in two
// landings, not three), and a pool's edge cell newly wetted by overflow
// wets POOL_FILM bare neighbours too (a thin film), so a pool spreads wider.
// On a side face a landing on a full cell runs down (at most WALL_WALK
// cells) to the first cell with room; a full wet cell runs down one cell
// every `blood.run_ms`, leaving a trail at 2, and at the face's foot goes
// on to the top it meets there or drips. On an underside a wet cell at 2
// or more hangs for `blood.hang_ms`, then drips. On a field wall, a full
// cell feeds the cell below it up to level 2, one step every WALL_S, and
// a landing on a full wall cell runs down (at most WALL_WALK cells) to the
// first cell with room.
//
// Drying (slice 3): a cell's look ages, wet → tacky after `blood.tacky_s`
// → dry after `blood.dry_s`; wet runs, wet and tacky smear and load a
// sole, dry stays. The same ages on bodies (their tint darkens). Ages are
// the page's: the server keeps levels only, and paint loaded is dry.
//
// Washing (slice 3, `wash`): a body voxel or a face cell under water loses
// a level every `blood.wash_ms` (half that in running water); what it lost
// goes to the water (Dye) and the server hears of it (`w` entries).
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
  const BLOOD = [107, 8, 10]; // (0.42, 0.03, 0.04) × 255: wet
  // (slice 3) the looks as blood dries: wet, tacky (darker), dry (brown)
  // (creatures, slice 4) look 3: oil, near black, never drying
  const LOOKS = [BLOOD, [74, 8, 9], [52, 20, 12], [20, 18, 16]];
  const OIL = 3;
  // (the arena, slice 1: the 64 m field and its 6 m walls; the server's paint::ARENA_CELLS, WALL_CELLS)
  const CELLS = 1600, WALL_UP = 300, SIDE = 2 * CELLS;
  const RUN_S = 0.08, WALL_S = 0.2, RUN_CAP = 400, MAX_TICKS = 3;
  const WET = 24; // a landing's wetness: about how many voxels its paint may run
  const DRIP_WET = 4; // (slice 3) the wetness a body voxel spends on a drip
  const POOL_WALK = 64; // steps a blood landing on a full top cell may walk to find room
  const POOL_FILM = 1; // a pool's edge cell newly wetted by overflow also wets this many bare neighbours (level 1)
  const WALL_WALK = 24; // steps down a landing on a full wall cell may run to find room
  const MAX_BATCH = 256, SEND_S = 0.1, MAX_UNSENT = 4096;
  const LOOSE_S = 3;
  const BLADE = 100; // the player's weapon in the hand: painted, never sent
  // (blood on armour) bodies from here are drawn over a body (main.js's
  // armour shell, SHELL + its id): painted on this page only, never sent
  // (the server keeps paint on body voxels alone) and kept through a load
  const OVERLAY = 5000000;
  const sent = (body) => body !== BLADE && !(body >= OVERLAY);
  // (slice 3) faces: cells, tiles, the atlas and the directory (Render's)
  const CELL_MM = 20, TILE = 16, TILE_MM = TILE * CELL_MM;
  const ATLAS = 4096, ATLAS_ROW = ATLAS / TILE, SLOTS = ATLAS_ROW * ATLAS_ROW; // tile places (0 is none)
  const DIR_W = 2048, TILE_DIR = 262144; // the directory's width; its room for tile lists
  const ID_FACE = 2 ** 22; // a face cell's id: (block × 6 + face) × ID_FACE + u × 2048 + v
  const TOP = 2, UNDER = 3; // the faces looking up and down
  const POOL_STEP = 0.06; // m: a top this much lower or less is the pool's next cell; lower, it drips off
  const POOL_DOWN = 0.005; // m: a top lower than this is downhill
  const DRY_TICK = 0.5; // s between looks aged
  const MAX_DRIPS = 256; // drips waiting at most
  // the knobs this reads (`blood.*`, Blood.knobs' units)
  const KNOBS = Object.freeze({ run_ms: 120, hang_ms: 1500, tacky_s: 60, dry_s: 300, wash_ms: 2000 });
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

  // The state. The four walls are stacked, wall s (1..4) in rows (s − 1) ×
  // WALL_UP + up; a texel's byte is its level + 4 × its look. `place`
  // (optional): the built place to paint (Place.current() when not given).
  function create(opts = {}) {
    return {
      random: generator(opts.seed ?? 1), place: opts.place || null,
      clock: 0, runAcc: 0, wallAcc: 0, faceAcc: 0, hangAcc: 0, dryAcc: 0, washAcc: 0, washOdd: false, sinceSend: Infinity, cursor: 0,
      smearTokens: SMEAR_BURST, // cells smears and prints may still change now (refilled by `step`)
      bodies: new Map(), // body → Map(voxel key → level + 4 × wetness + 256 × look)
      born: new Map(), // body → Map(voxel key → clock when last wetted): a body voxel's look ages
      active: new Map(), // body → Set(voxel key): level ≥ 2 and wet
      tints: new Map(), // body → Set(voxel key) changed since takeTints
      // both kept in the order they came (so the old ones go first):
      loose: new Map(), // voxel key → { level, at, from }: paint of a voxel just removed
      added: new Map(), // voxel key → { body, at }: a voxel just added to a piece that paint elsewhere may still follow
      walls: new Uint8Array(SIDE * 4 * WALL_UP),
      dirtyWalls: [], full: true, // full: the textures need a whole upload
      runners: new Set(), // wall texels at level 3
      // (slice 3) faces
      lay: null, dir: null, dirH: 0, dirNext: 0, dirtyDir: [],
      tiles: new Map(), dirtyTiles: new Set(), slotNext: 1, slotFree: [],
      wet: new Map(), // cell id (a face's, or −2 − a wall texel) → clock when last wetted (wet or tacky)
      faceRunners: new Set(), hangers: new Map(), // side cells running; undersides hanging (id → when they drip)
      near: new Map(), // a top cell's neighbour across its edge, found once (id × 4 + way → id, BLOCKED, DRIP)
      drips: [], // world points a drop leaves from (takeDrips)
      basins: [], // [x0, z0, x1, z1] (m): where water may be (setBasins), for washing
      loadedLook: 2, // the look the last load came in
      loadedFaces: [], // the last loaded face entries (laid again if the place changes)
      outBody: new Map(), outArena: new Map(), outWash: new Map(), // waiting to be sent: key → entry
      weapons: new Map(), // weapon id → Map(voxel key → level): a weapon's paint while it is not in the hand
    };
  }

  const levelOf = (packed) => (packed === undefined ? 0 : packed & 3);
  const wetOf = (packed) => (packed === undefined ? 0 : (packed >> 2) & 63);
  const lookOf = (packed) => (packed === undefined ? 2 : packed >> 8);

  function bodyLevel(state, body, k) {
    const m = state.bodies.get(body);
    return m ? levelOf(m.get(k)) : 0;
  }
  // (slice 3) the look of body voxel k: 0 wet, 1 tacky, 2 dry
  function bodyLook(state, body, k) {
    const m = state.bodies.get(body);
    return m && m.has(k) ? lookOf(m.get(k)) : 2;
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
  // hear of it (a raise). `look` (slice 3): 0 wet (now), 1 tacky, 2 dry;
  // when not given, wet if `wet` > 0, else the look it had (dry if none).
  function setBody(state, body, k, level, wet, send, look) {
    let m = state.bodies.get(body);
    if (!m) state.bodies.set(body, (m = new Map()));
    const had = m.get(k);
    if (look === undefined) look = wet > 0 ? 0 : lookOf(had);
    if (!level) look = 2;
    m.set(k, level + 4 * Math.min(63, wet) + 256 * look);
    if (look < 2 && (wet > 0 || lookOf(had) !== look)) {
      let b = state.born.get(body);
      if (!b) state.born.set(body, (b = new Map()));
      if (wet > 0 || !b.has(k)) b.set(k, state.clock - (look === 1 ? knobsOf(state).tacky_s : 0));
    } else if (look === 2) {
      const b = state.born.get(body);
      if (b) b.delete(k);
    }
    mark(state.tints, body, k);
    if (level >= 2 && wet > 0) mark(state.active, body, k);
    else unmark(state.active, body, k);
    if (send && sent(body)) {
      const v = unkey(k);
      enqueue(state, state.outBody, `${body}:${k}`, { body, part: v.part, x: v.x, y: v.y, z: v.z, s: level });
    }
  }

  // Queues `entry` under `id` in `map` (outBody, outArena or outWash), the
  // oldest waiting entries dropped beyond MAX_UNSENT.
  function enqueue(state, map, id, entry) {
    map.delete(id); // (a raised spot is the newest: the oldest go first)
    map.set(id, entry);
    while (state.outBody.size + state.outArena.size + state.outWash.size > MAX_UNSENT) {
      const from = state.outBody.size && (map === state.outBody || !(state.outArena.size + state.outWash.size)) ? state.outBody : state.outArena.size ? state.outArena : state.outWash;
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

  // ---- the field's walls ----
  // Wall texel index of surface s (1..4) cell (u, v), or −1 outside.
  function texel(surface, u, v) {
    if (!(Number.isInteger(u) && Number.isInteger(v)) || u < -CELLS || u >= CELLS) return -1;
    if (surface >= 1 && surface <= 4) return v < 0 || v >= WALL_UP ? -1 : ((surface - 1) * WALL_UP + v) * SIDE + u + CELLS;
    return -1;
  }
  function wallCell(i) {
    const row = Math.floor(i / SIDE);
    return { surface: 1 + Math.floor(row / WALL_UP), u: (i % SIDE) - CELLS, v: row % WALL_UP };
  }
  const wallId = (i) => -2 - i, wallIndex = (id) => -2 - id; // (−1 is no cell)

  // ---- faces (slice 3) ----
  const placeOf = (state) => state.place || window.Place.current();
  // The directory for the place painted now, made afresh (and every face's
  // paint forgotten, then the last loaded laid again) when the place is
  // another.
  function layout(state) {
    const b = placeOf(state);
    if (state.lay === b) return b;
    state.lay = b;
    state.dirH = Math.ceil((6 * b.count + TILE_DIR) / DIR_W);
    state.dir = new Uint32Array(DIR_W * state.dirH);
    state.dirNext = 6 * b.count;
    state.dirtyDir = [];
    state.tiles.clear();
    state.dirtyTiles.clear();
    state.slotNext = 1;
    state.slotFree = [];
    for (const id of state.wet.keys()) if (id >= 0) state.wet.delete(id);
    state.faceRunners.clear();
    state.hangers.clear();
    state.near.clear();
    state.full = true;
    for (const e of state.loadedFaces) {
      const id = faceCell(state, e.block, e.face, e.u, e.v);
      if (id >= 0) setCell(state, id, e.s, false, state.loadedLook);
    }
    return b;
  }
  // A face's shape: its block's corners (mm, now), its axis and side, and
  // its u and v axes, sizes (mm), cells and tiles along each.
  function geom(b, fi) {
    const block = Math.floor(fi / 6), face = fi - 6 * block, k = face >> 1, side = face & 1 ? -1 : 1;
    const o = 7 * block, B = b.blocks, ua = k === 0 ? 2 : 0, va = k === 1 ? 2 : 1;
    const lo = [B[o], B[o + 1], B[o + 2]], hi = [B[o + 3], B[o + 4], B[o + 5]];
    const w = hi[ua] - lo[ua], h = hi[va] - lo[va];
    return {
      block, face, k, side, ua, va, lo, hi, w, h, plane: side > 0 ? hi[k] : lo[k],
      cu: Math.ceil(w / CELL_MM), cv: Math.ceil(h / CELL_MM), nu: Math.ceil(w / TILE_MM), nv: Math.ceil(h / TILE_MM),
    };
  }
  const cellId = (fi, u, v) => fi * ID_FACE + u * 2048 + v;
  function splitId(id) {
    const fi = Math.floor(id / ID_FACE), r = id - fi * ID_FACE;
    return { fi, u: r >> 11, v: r & 2047 };
  }
  // Block `block` face `face` cell (u, v): its id, or −1 (no such block or cell).
  function faceCell(state, block, face, u, v) {
    const b = layout(state);
    if (!(Number.isInteger(block) && block >= 0 && block < b.count && face >= 0 && face < 6)) return -1;
    if (b.level && b.level[block] >= window.Place.GONE) return -1;
    const g = geom(b, block * 6 + face);
    if (!(u >= 0 && v >= 0 && u < g.cu && v < g.cv)) return -1;
    return cellId(block * 6 + face, u, v);
  }
  // The cell of block `block`'s face `face` holding world point p (m), clamped to the face.
  function cellAt(state, block, face, p) {
    const b = layout(state), g = geom(b, block * 6 + face);
    // (to the micrometre first: a world cell's middle on a cell's edge falls the same way every time)
    const at = (a) => Math.floor(Math.round((p[a] * 1000 - g.lo[a]) * 1000) / (1000 * CELL_MM));
    const u = Math.max(0, Math.min(g.cu - 1, at(g.ua)));
    const v = Math.max(0, Math.min(g.cv - 1, at(g.va)));
    return faceCell(state, block, face, u, v);
  }
  // A face cell's middle (world, m), `out` metres out of its face.
  function centreOf(state, id, out = 0) {
    const b = layout(state), { fi, u, v } = splitId(id), g = geom(b, fi), p = [0, 0, 0];
    p[g.k] = g.plane / 1000 + g.side * out;
    p[g.ua] = (g.lo[g.ua] + Math.min(g.w - 1, (u + 0.5) * CELL_MM)) / 1000;
    p[g.va] = (g.lo[g.va] + Math.min(g.h - 1, (v + 0.5) * CELL_MM)) / 1000;
    return p;
  }
  // Face cell id as { block, face, u, v }.
  function faceOf(id) {
    const { fi, u, v } = splitId(id), block = Math.floor(fi / 6);
    return { block, face: fi - 6 * block, u, v };
  }
  const tileKey = (fi, tu, tv) => fi * 16384 + tu * 128 + tv;
  // The tile holding face cell id (made, with a place in the atlas, when
  // `make`), or null (none, or no room left).
  function tileOf(state, id, make) {
    const { fi, u, v } = splitId(id), tu = u >> 4, tv = v >> 4, tk = tileKey(fi, tu, tv);
    let t = state.tiles.get(tk);
    if (t || !make) return t || null;
    const b = layout(state), g = geom(b, fi);
    let base = state.dir[fi];
    if (!base) {
      if (state.dirNext + g.nu * g.nv > state.dir.length) return null; // (the directory is full)
      base = state.dirNext + 1;
      state.dirNext += g.nu * g.nv;
      state.dir[fi] = base;
      state.dirtyDir.push(fi);
    }
    const slot = state.slotFree.length ? state.slotFree.pop() : state.slotNext < SLOTS ? state.slotNext++ : 0;
    if (!slot) return null; // (the atlas is full)
    const at = base - 1 + tu * g.nv + tv;
    state.dir[at] = slot;
    state.dirtyDir.push(at);
    t = { key: tk, fi, tu, tv, slot, cells: new Uint8Array(TILE * TILE), zone: zoneOf(state, b, fi) };
    state.tiles.set(tk, t);
    state.dirtyTiles.add(t);
    return t;
  }
  // Whether face fi's block stands in a basin's footprint (washing looks there only).
  function zoneOf(state, b, fi) {
    const g = geom(b, fi);
    for (const z of state.basins) if (g.hi[0] / 1000 > z[0] && g.lo[0] / 1000 < z[2] && g.hi[2] / 1000 > z[1] && g.lo[2] / 1000 < z[3]) return true;
    return false;
  }
  const inTile = (id) => { const r = id % ID_FACE; return ((r & 2047) & 15) * TILE + ((r >> 11) & 15); };

  // A cell's byte (face id ≥ 0, or a wall's −2 − texel; −1 none): level + 4 × look.
  function byteOf(state, id) {
    if (id < 0) return id === -1 ? 0 : state.walls[wallIndex(id)];
    const t = tileOf(state, id, false);
    return t ? t.cells[inTile(id)] : 0;
  }
  const levelAt = (state, id) => byteOf(state, id) & 3;
  const lookAt = (state, id) => byteOf(state, id) >> 2;
  // Sets cell id to `level`, its look `look` (when not given: the look it
  // had, wet if it had none) wetted at `born` (the clock: now when not
  // given); `send`: queued for the server. False when there was no room.
  function setCell(state, id, level, send, look, born) {
    const was = byteOf(state, id), given = look !== undefined;
    if (!given) look = was & 3 ? was >> 2 : 0;
    const byte = level > 0 ? level | (look << 2) : 0;
    if (id === -1) return false;
    if (id < 0) {
      const i = wallIndex(id);
      state.walls[i] = byte;
      state.dirtyWalls.push(i);
      if (level >= 3) state.runners.add(i);
    } else {
      const t = tileOf(state, id, level > 0);
      if (!t) return false;
      t.cells[inTile(id)] = byte;
      state.dirtyTiles.add(t);
    }
    if (level > 0 && look < 2) {
      if (born !== undefined) state.wet.set(id, born);
      else if ((given && look === 0) || !state.wet.has(id)) state.wet.set(id, state.clock - (look === 1 ? knobsOf(state).tacky_s : 0));
    } else state.wet.delete(id);
    if (send) {
      if (id < 0) {
        const c = wallCell(wallIndex(id));
        enqueue(state, state.outArena, `a${wallIndex(id)}`, { kind: "wall", surface: c.surface, u: c.u, v: c.v, s: level });
      } else {
        const { fi, u, v } = splitId(id), block = Math.floor(fi / 6);
        enqueue(state, state.outArena, `f${id}`, { kind: "face", block, face: fi - 6 * block, u, v, s: level });
      }
    }
    return true;
  }

  // Weapon damage, slice 5: a weapon meeting the place scuffs it: the cell
  // of block `block`'s face `face` at world point `p` (m) raised a level,
  // up to 3, in the scuff look (SCUFF, a pale scrape). Blood or oil there
  // stays; a scuff is drawn on this page only (not sent). False when
  // nothing was scuffed.
  const SCUFF = 4;
  function scuff(state, block, face, p) {
    const b = layout(state);
    if (!(Number.isInteger(block) && block >= 0 && block < b.count && face >= 0 && face < 6)) return false;
    const id = cellAt(state, block, face, p);
    if (id < 0) return false;
    const was = byteOf(state, id), level = was & 3;
    if (level > 0 && was >> 2 !== SCUFF) return false;
    return setCell(state, id, Math.min(3, level + 1), false, SCUFF);
  }

  // The top cell under (x, z) whose top is within `below` under and
  // `above` over y (m), or −1.
  function topCell(state, x, z, y = Infinity, below = Infinity, above = 0.005) {
    const b = layout(state), t = window.Place.topAt(b, x, z, y, below, above);
    return t ? cellAt(state, t.block, TOP, [x, t.top, z]) : -1;
  }
  const BLOCKED = -1, DRIP = -2;
  const WAYS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  // A top cell's neighbour that way (WAYS index): a cell of its own face, or
  // across its edge the top it meets there (within POOL_STEP under it),
  // BLOCKED by something standing there, or DRIP (nothing: it falls).
  function neighbour(state, id, way) {
    const { fi, u, v } = splitId(id), [du, dv] = WAYS[way], b = layout(state), g = geom(b, fi);
    const nu = u + du, nv = v + dv;
    if (nu >= 0 && nv >= 0 && nu < g.cu && nv < g.cv) return cellId(fi, nu, nv);
    const ck = id * 4 + way;
    if (state.near.has(ck)) return state.near.get(ck);
    const p = edgePoint(g, u, v, du, dv), y = g.plane / 1000;
    const t = window.Place.topAt(b, p[0], p[2], y + POOL_DOWN, POOL_STEP + POOL_DOWN, 0);
    let out;
    if (t) out = cellAt(state, t.block, TOP, [p[0], t.top, p[2]]);
    else out = window.Place.pen(b, [p[0], y + 0.01, p[2]]) ? BLOCKED : DRIP;
    if (state.near.size > 200000) state.near.clear();
    state.near.set(ck, out);
    return out;
  }
  // Just past top cell (u, v)'s edge that way (world, m, at the top's height).
  function edgePoint(g, u, v, du, dv) {
    const x = du > 0 ? g.hi[0] + 1 : du < 0 ? g.lo[0] - 1 : g.lo[0] + Math.min(g.w - 1, (u + 0.5) * CELL_MM);
    const z = dv > 0 ? g.hi[2] + 1 : dv < 0 ? g.lo[2] - 1 : g.lo[2] + Math.min(g.h - 1, (v + 0.5) * CELL_MM);
    return [x / 1000, g.plane / 1000, z / 1000];
  }
  // A drop leaves from world point p (Blood takes it: takeDrips).
  function drip(state, p) {
    if (state.drips.length < MAX_DRIPS) state.drips.push(p);
  }

  // (Firearms, slice 2) A round's hole in block `block`'s face `face` at
  // world point `p` (m): its cell solid and near black (the oil look: it
  // never dries nor runs), kept by this page only (not sent: the server
  // keeps the block's chip, not the hole). Returns the cell, or −1.
  // `ring` (cells, 0..2): a crater round it, its cells the fainter the
  // further out (a chipped rim on stone).
  function hole(state, block, face, p, ring = 0) {
    if (block === null || block === undefined || block < 0 || face < 0 || face > 5) return -1;
    let id;
    try { id = cellAt(state, block, face, p); } catch { return -1; }
    if (id < 0) return -1;
    const axis = face >> 1, ua = axis === 0 ? 2 : 0, va = axis === 1 ? 2 : 1, step = CELL_MM / 1000;
    for (let du = -ring; du <= ring; du++) {
      for (let dv = -ring; dv <= ring; dv++) {
        const far = Math.abs(du) + Math.abs(dv);
        if (!far) continue;
        const level = 3 - far;
        if (level < 1) continue;
        const q = p.slice();
        q[ua] += du * step;
        q[va] += dv * step;
        let c;
        try { c = cellAt(state, block, face, q); } catch { continue; }
        if (c >= 0 && c !== id && levelAt(state, c) < level) setCell(state, c, level, false, OIL);
      }
    }
    setCell(state, id, 3, false, OIL);
    return id;
  }
  // ---- bites (Ed, 2026-12-18: bullets that really bite into walls) ----
  // A face cell may be cut into: how deep (BITE_MM a step, up to
  // BITE_THROUGH − 1 steps), or through the block (BITE_THROUGH). Kept in
  // the cell's tile beside its paint (`bites`), drawn by Render as a pit
  // in the face (its bite atlas, the paint's places).
  const BITE_MM = 5, BITE_THROUGH = 255;
  // How deep block `block`'s face `face` is cut at world point p (mm;
  // Infinity: through), 0 where it is whole.
  function biteAt(state, block, face, p) {
    let id;
    try { id = cellAt(state, block, face, p); } catch { return 0; }
    if (id < 0) return 0;
    const t = tileOf(state, id, false);
    const b = t && t.bites ? t.bites[inTile(id)] : 0;
    return b >= BITE_THROUGH ? Infinity : b * BITE_MM;
  }
  // Cuts block `block`'s face `face` round the cell at world point p:
  // `cells` [[du, dv, mm], ...] (Gun.biteShape), each cell cut at least
  // that deep; as deep as the block is (`thickMm` along the face's axis)
  // or more, through. Returns how many cells it cut deeper.
  function bite(state, block, face, p, cells, thickMm) {
    if (block === null || block === undefined || block < 0 || face < 0 || face > 5) return 0;
    let id;
    try { id = cellAt(state, block, face, p); } catch { return 0; }
    if (id < 0) return 0;
    const { u, v } = splitId(id);
    let n = 0;
    for (const [du, dv, mm] of cells) {
      const c = faceCell(state, block, face, u + du, v + dv);
      if (c < 0) continue;
      const want = mm >= thickMm ? BITE_THROUGH : Math.min(BITE_THROUGH - 1, Math.max(1, Math.round(mm / BITE_MM)));
      const t = tileOf(state, c, true);
      if (!t) continue;
      if (!t.bites) t.bites = new Uint8Array(TILE * TILE);
      const k = inTile(c);
      if (t.bites[k] >= want) continue;
      t.bites[k] = want;
      state.dirtyTiles.add(t);
      n++;
    }
    return n;
  }
  // A drop landed (Blood's landing). `look` (creatures, slice 2): the look
  // it lands with, 0 wet (a man's blood), 1 tacky (the undead's dark
  // blood), (slice 4) 3 oil (an automaton's: it never dries), for the
  // cells it wets as it lands and pools.
  let landLook = 0;
  function land(state, l, look = 0) {
    landLook = look === 1 || look === OIL ? look : 0;
    try { landAs(state, l); } finally { landLook = 0; }
  }
  function landAs(state, l) {
    if (l.kind === "body") {
      let k;
      try { k = key(l.part, l.x, l.y, l.z); } catch { return; }
      const m = state.bodies.get(l.body), had = m ? m.get(k) : undefined;
      setBody(state, l.body, k, Math.min(3, levelOf(had) + 1), WET, levelOf(had) < 3, landLook);
      return;
    }
    if (l.kind === "wall") {
      let i = texel(l.surface, l.u, l.v);
      if (i < 0) return;
      let lv = state.walls[i] & 3;
      for (let walk = 0; walk <= WALL_WALK && lv >= 3; walk++) {
        if (i - SIDE < 0 || Math.floor(i / SIDE) % WALL_UP === 0) return; // the bottom row
        i -= SIDE;
        lv = state.walls[i] & 3;
      }
      if (lv < 3) setCell(state, wallId(i), lv + 1, true, landLook);
      return;
    }
    if (l.kind === "floor") {
      // a top: the block met (Blood.arenaHit), else the highest top under the cell
      const id = l.block !== undefined && l.point ? cellAt(state, l.block, TOP, l.point) : topCell(state, (l.u + 0.5) * CELL_MM / 1000, (l.v + 0.5) * CELL_MM / 1000);
      if (id >= 0) pool(state, id);
      return;
    }
    if (l.kind === "face") {
      const id = l.point ? cellAt(state, l.block, l.face, l.point) : faceCell(state, l.block, l.face, l.u, l.v);
      if (id < 0) return;
      if (l.face === TOP) pool(state, id);
      else if (l.face === UNDER) hang(state, id, true);
      else side(state, id);
    }
  }
  // A landing on top cell id: a full cell passes it on to its lowest
  // neighbour (see the header).
  function pool(state, id) {
    for (let walk = 0; walk <= POOL_WALK; walk++) {
      const lv = levelAt(state, id);
      if (lv < 3) {
        setCell(state, id, lv === 0 ? 1 : 3, true, landLook);
        if (lv === 0 && walk > 0) film(state, id);
        return;
      }
      const y = geom(layout(state), splitId(id).fi).plane;
      let best = BLOCKED, bestScore = Infinity, ties = 0;
      for (let w = 0; w < 4; w++) {
        const n = neighbour(state, id, w);
        if (n === BLOCKED) continue;
        let score;
        if (n === DRIP) score = -8;
        else {
          score = levelAt(state, n);
          if (geom(layout(state), splitId(n).fi).plane < y - POOL_DOWN * 1000) score -= 4;
        }
        if (score < bestScore) { best = n; bestScore = score; ties = 1; }
        else if (score === bestScore && state.random() * ++ties < 1) best = n;
      }
      if (best === BLOCKED) return;
      if (best === DRIP) {
        // off the edge: a drop falls from where the way out is
        const outs = [];
        for (let w = 0; w < 4; w++) if (neighbour(state, id, w) === DRIP) outs.push(w);
        const w = outs[Math.floor(state.random() * outs.length)], { u, v, fi } = splitId(id), g = geom(layout(state), fi);
        const p = edgePoint(g, u, v, WAYS[w][0], WAYS[w][1]);
        drip(state, [p[0] + WAYS[w][0] * 0.005, p[1] - 0.005, p[2] + WAYS[w][1] * 0.005]);
        return;
      }
      id = best;
    }
  }
  // Wets up to POOL_FILM bare neighbours of top cell id to level 1.
  function film(state, id) {
    const first = Math.floor(state.random() * 4);
    for (let n = 0, left = POOL_FILM; n < 4 && left > 0; n++) {
      const j = neighbour(state, id, (first + n) % 4);
      if (j < 0) continue;
      if (levelAt(state, j) === 0) { setCell(state, j, 1, true, landLook); left--; }
    }
  }
  // Whether side cell id's place is covered (another block just outside it).
  function covered(state, id) {
    return !!window.Place.pen(layout(state), centreOf(state, id, 0.005));
  }
  // A landing on side cell id: on a full cell it runs down to the first
  // with room, and past the face's foot (or where it is covered) onward.
  function side(state, id) {
    let { fi, u, v } = splitId(id);
    let lv = levelAt(state, id);
    for (let walk = 0; walk <= WALL_WALK && lv >= 3; walk++) {
      if (v === 0 || covered(state, cellId(fi, u, v - 1))) { foot(state, cellId(fi, u, v)); return; }
      v--;
      lv = levelAt(state, cellId(fi, u, v));
    }
    if (lv >= 3) return;
    id = cellId(fi, u, v);
    setCell(state, id, lv + 1, true, landLook);
    if (lv + 1 >= 3) state.faceRunners.add(id);
  }
  // Blood at side cell id's foot goes on: onto the top it meets there, or it drips.
  function foot(state, id) {
    const p = centreOf(state, id, 0.005), b = layout(state), g = geom(b, splitId(id).fi);
    const yFoot = Math.max(g.lo[1] / 1000, p[1] - 0.01);
    const t = window.Place.topAt(b, p[0], p[2], yFoot + 0.02, 0.05, 0);
    if (t) { const j = cellAt(state, t.block, TOP, [p[0], t.top, p[2]]); if (j >= 0) pool(state, j); return; }
    drip(state, [p[0], yFoot - 0.005, p[2]]);
  }
  // A landing on underside cell id (`land`), or a hanging cell's time come:
  // it hangs while wet at 2 or more, then drips.
  function hang(state, id, landed) {
    if (landed) {
      const lv = levelAt(state, id);
      setCell(state, id, Math.min(3, lv + 1), lv < 3, landLook);
    }
    if (levelAt(state, id) >= 2 && lookAt(state, id) === 0 && !state.hangers.has(id)) state.hangers.set(id, state.clock + knobsOf(state).hang_ms / 1000);
  }

  // Forgets the paint of block `block` (knocked out: its faces go).
  function dropBlock(state, block) {
    const b = layout(state);
    if (!(block >= 0 && block < b.count)) return;
    for (let face = 0; face < 6; face++) {
      const fi = block * 6 + face, base = state.dir[fi];
      if (!base) continue;
      const g = geom(b, fi);
      for (let tu = 0; tu < g.nu; tu++) for (let tv = 0; tv < g.nv; tv++) {
        const at = base - 1 + tu * g.nv + tv, slot = state.dir[at];
        if (!slot) continue;
        const t = state.tiles.get(tileKey(fi, tu, tv));
        if (t) {
          t.cells.fill(0);
          if (t.bites) t.bites.fill(0);
          state.dirtyTiles.add(t);
          state.tiles.delete(t.key);
        }
        state.slotFree.push(slot);
        state.dir[at] = 0;
        state.dirtyDir.push(at);
      }
    }
    for (const id of state.wet.keys()) if (id >= 0 && Math.floor(splitId(id).fi / 6) === block) state.wet.delete(id);
  }
  // The place's blocks changed (fell, went, moved): its neighbours are found afresh.
  function placeChanged(state, changes) {
    state.near.clear();
    for (const c of changes || []) if (c.level >= window.Place.GONE) dropBlock(state, c.id);
  }
  // Where water may be (each [x0, z0, x1, z1], m): the blocks there are washed.
  function setBasins(state, boxes) {
    state.basins = (boxes || []).map((z) => z.slice());
    const b = layout(state);
    for (const t of state.tiles.values()) t.zone = zoneOf(state, b, t.fi);
  }

  // ---- smears and prints ----
  // Something moving over painted cells drags their paint along: the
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
  // nothing and costs one read per cell. (Slice 3) Only wet and tacky paint
  // smears, is lifted or loads a sole: dry paint stays. A streak takes the
  // look of the freshest paint it came from.
  //
  // The surfaces (slice 3: any face): 0 the tops, cells on the world's 20
  // mm grid in x and z, each the top found under it near `opts.y` (m; the
  // highest top when not given); 1..4 the field's walls; or { k, side,
  // plane } a side face's plane (axis k 0 or 2, looking side ±1, at plane
  // m), cells on the world's 20 mm grid along that face's u and v.
  //
  // A sole (`sole()`, one per foot) carries blood: a plant (`plant`) on
  // painted floor (at least LOAD_MIN wet or tacky cells under it) smears
  // and loads the sole with PRINT_STEPS steps; a plant on clean floor with
  // a loaded sole leaves a print (`print`): its cells at level 2 for the
  // first two, then 1, the last two only partly (a share load / 3 of the
  // cells, picked by the state's generator), so prints fade out over about
  // six steps. A print only raises cells.
  const SMEAR_THIN = [3, 2, 2, 1, 1, 1]; // the most a streak lays in its j-th cell ahead
  const SMEAR_MAX = 128, SMEAR_RATE = 1500, SMEAR_BURST = 384; // cells: one smear; a second; at once
  const LOAD_MIN = 4, PRINT_STEPS = 6;
  const CARRY_FROM = 3; // a full cell under a smear that the streak had no room for still gives a level (to the sole: lost)
  const CELL_M = 0.02; // a cell's side, metres (Blood's CELL_MM)
  const TOP_BELOW = 0.15, TOP_ABOVE = 0.05; // m: the tops a contact at height y may touch
  const NO_SMEAR = Object.freeze({ changed: 0, painted: 0, laid: 0, lifted: 0 });

  // The cell id (u, v) of `surface` (see above) stands for, or NaN off it;
  // found once a call.
  function resolver(state, surface, opts = {}) {
    const memo = new Map();
    let f;
    if (surface >= 1 && surface <= 4) f = (u, v) => { const i = texel(surface, u, v); return i < 0 ? NaN : wallId(i); };
    else if (surface === 0) {
      const y = opts.y ?? Infinity, below = opts.y === undefined ? Infinity : TOP_BELOW;
      f = (u, v) => { const id = topCell(state, (u + 0.5) * CELL_M, (v + 0.5) * CELL_M, y, below, TOP_ABOVE); return id < 0 ? NaN : id; };
    } else if (surface && (surface.k === 0 || surface.k === 2)) {
      const { k, side: sd, plane } = surface, face = 2 * k + (sd > 0 ? 0 : 1), b = layout(state);
      f = (u, v) => {
        const a = (u + 0.5) * CELL_M, c = (v + 0.5) * CELL_M, block = window.Place.faceAt(b, k, sd, plane, a, c, 0.02);
        if (block < 0) return NaN;
        const p = [0, 0, 0];
        p[k] = plane; p[k === 0 ? 2 : 0] = a; p[1] = c;
        const id = cellAt(state, block, face, p);
        return id < 0 ? NaN : id;
      };
    } else f = () => NaN;
    return (u, v) => {
      const mk = (u + 65536) * 131072 + v + 65536;
      let id = memo.get(mk);
      if (id === undefined) memo.set(mk, (id = f(u, v)));
      return id;
    };
  }
  // Whether cell id has paint that moves (wet or tacky).
  const moving = (state, id) => { const b = byteOf(state, id); return (b & 3) > 0 && b >> 2 < 2; };

  // Drags paint on `surface` (above) from under `cells` along `dir`;
  // `opts.max`: at most this many cells changed (SMEAR_MAX); `opts.y`: the
  // tops' height. Returns { changed (cells), painted (contact cells with
  // wet or tacky paint), laid (levels moved), lifted (levels lifted: laid
  // and carried off), look (the freshest look met) }.
  function smear(state, surface, cells, dir, opts = {}) {
    const n = cells.length >> 1;
    if (!n) return NO_SMEAR;
    const at = resolver(state, surface, opts);
    let painted = 0;
    for (let c = 0; c < n; c++) {
      const i = at(cells[2 * c], cells[2 * c + 1]);
      if (i === i && moving(state, i)) painted++;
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
      const u = cells[2 * c], v = cells[2 * c + 1], i = at(u, v);
      if (i !== i || inside.has(i)) continue;
      inside.add(i);
      const t = (u - cu) * dx + (v - cv) * dy, lane = Math.round((u - cu) * px + (v - cv) * py);
      let l = lanes.get(lane);
      if (!l) lanes.set(lane, (l = { front: -Infinity, sources: [], top: 0, look: 2, born: -Infinity }));
      if (t > l.front) l.front = t;
      if (!moving(state, i)) continue;
      const lv = levelAt(state, i);
      l.sources.push({ i, t });
      if (lv > l.top) l.top = lv;
      const lk = lookAt(state, i), bn = state.wet.has(i) ? state.wet.get(i) : -Infinity;
      if (lk < l.look) l.look = lk;
      if (bn > l.born) l.born = bn;
    }
    const limit = Math.min(opts.max ?? SMEAR_MAX, Math.floor(state.smearTokens));
    let changed = 0, laid = 0, lifted = 0, look = 2;
    for (const lane of Array.from(lanes.keys()).sort((a, b) => a - b)) {
      const l = lanes.get(lane);
      if (!l.sources.length) continue;
      // the streak: what each cell ahead takes
      let budget = l.sources.length;
      const give = [], seen = new Set();
      for (let j = 0; j < SMEAR_THIN.length && budget > 0; j++) {
        const s = l.front + 1 + j;
        const u = Math.round(cu + px * lane + dx * s), v = Math.round(cv + py * lane + dy * s);
        const i = at(u, v);
        if (i !== i) break; // off the surface
        if (inside.has(i) || seen.has(i)) continue;
        seen.add(i);
        const room = Math.min(SMEAR_THIN[j], l.top) - levelAt(state, i);
        if (room <= 0) continue;
        const g = Math.min(room, budget);
        give.push(i, g);
        budget -= g;
      }
      const total = l.sources.length - budget;
      // the rest of the lane's full cells give a level to what touched them
      l.sources.sort((a, b) => b.t - a.t || a.i - b.i);
      let carried = 0;
      for (let k = total; k < l.sources.length; k++) if (levelAt(state, l.sources[k].i) >= CARRY_FROM) carried++;
      if (!(total + carried) || changed + give.length / 2 + total + carried > limit) continue;
      for (let k = 0; k < give.length; k += 2) setCell(state, give[k], levelAt(state, give[k]) + give[k + 1], true, l.look, l.born > -Infinity ? l.born : undefined);
      for (let k = 0; k < l.sources.length; k++) {
        const i = l.sources[k].i, lv = levelAt(state, i);
        if (k < total || lv >= CARRY_FROM) setCell(state, i, lv - 1, true);
      }
      changed += give.length / 2 + total + carried;
      laid += total;
      lifted += total + carried;
      if (l.look < look) look = l.look;
    }
    state.smearTokens -= changed;
    return { changed, painted, laid, lifted, look };
  }
  const smearFloor = (state, cells, dir, opts) => smear(state, 0, cells, dir, opts);
  // A wall's cells: u along it (z on walls 1 and 2, x on 3 and 4), v up.
  const smearWall = (state, surface, cells, dir, opts) => (surface >= 1 && surface <= 4 ? smear(state, surface, cells, dir, opts) : NO_SMEAR);

  // A foot's carried blood (and the look it took up).
  const sole = () => ({ load: 0, look: 0 });

  // Leaves a print of a sole carrying `load` steps on top `cells` (at
  // `opts.y`): see above, in the look `opts.look` (wet when not given).
  // Returns the cells changed.
  function print(state, cells, load, opts = {}) {
    if (!(load > 0)) return 0;
    const level = load >= PRINT_STEPS - 1 ? 2 : 1, cover = Math.min(1, load / 3);
    const limit = Math.min(SMEAR_MAX, Math.floor(state.smearTokens));
    const at = resolver(state, 0, opts);
    let changed = 0;
    for (let c = 0; c + 1 < cells.length && changed < limit; c += 2) {
      if (cover < 1 && state.random() >= cover) continue;
      const i = at(cells[c], cells[c + 1]);
      if (i !== i || levelAt(state, i) >= level) continue;
      setCell(state, i, level, true, opts.look ?? 0);
      changed++;
    }
    state.smearTokens -= changed;
    return changed;
  }

  // A foot planted on top `cells` (at `opts.y`), moving along `dir` (unit,
  // floor u v: world x z): it smears what is under it and loads `s` (its
  // sole) if it stood in blood, else prints from its load. Returns the
  // smear's result and `printed` (cells).
  function plant(state, s, cells, dir, opts = {}) {
    const r = smear(state, 0, cells, dir, opts);
    if (r.painted >= LOAD_MIN) { s.load = PRINT_STEPS; s.look = r.look ?? 0; return { ...r, printed: 0 }; }
    let printed = 0;
    if (s.load > 0) { printed = print(state, cells, s.load, { ...opts, look: s.look }); s.load--; }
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

  // The level of a cell of `surface` (0 the tops near y, the highest when
  // not given; 1..4 the walls; a side face's plane) at (u, v); 0 off it.
  function arenaLevel(state, surface, u, v, y) {
    const i = resolver(state, surface, { y })(u, v);
    return i === i ? levelAt(state, i) : 0;
  }
  // (slice 3) The level of block `block`'s face `face` cell (u, v).
  function faceLevel(state, block, face, u, v) {
    const id = faceCell(state, block, face, u, v);
    return id < 0 ? 0 : levelAt(state, id);
  }
  // (slice 3) Its look: 0 wet, 1 tacky, 2 dry (and 2 where there is none).
  function faceLook(state, block, face, u, v) {
    const id = faceCell(state, block, face, u, v);
    return id < 0 || !levelAt(state, id) ? 2 : lookAt(state, id);
  }
  // (slice 3) A wall cell's look.
  function wallLook(state, surface, u, v) {
    const i = texel(surface, u, v);
    return i < 0 || !(state.walls[i] & 3) ? 2 : state.walls[i] >> 2;
  }
  // (slice 3) The top cell's id under (x, z) near y (m), −1 none; and its level.
  const topLevel = (state, x, z, y) => { const id = topCell(state, x, z, y ?? Infinity, y === undefined ? Infinity : TOP_BELOW, TOP_ABOVE); return id < 0 ? 0 : levelAt(state, id); };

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
  // (Slice 3) A wet voxel with nothing of its body below it drips.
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
      if (j < 0) {
        // nothing below: it drips (a drop leaves its underside), or dries
        if (wet >= DRIP_WET && body !== BLADE) {
          // (with the body it leaves, an armour shell's own: Blood.drip lets
          // it fall clear of it. It leaves within a voxel's reach, so
          // without that it lands where it left, wets it again and never
          // comes to the ground)
          drip(state, [view.world[3 * i], view.world[3 * i + 1] - view.half - 0.002, view.world[3 * i + 2], body >= OVERLAY ? body - OVERLAY : body]);
          setBody(state, body, k, L, wet - DRIP_WET, false, 0);
        } else setBody(state, body, k, L, 0, false);
        continue;
      }
      const kj = sh.keys[j], pj = m.get(kj), lb = levelOf(pj);
      const target = Math.min(L, reachOf(wet - 1));
      if (lb >= target) { setBody(state, body, k, L, 0, false); continue; } // dry
      setBody(state, body, kj, lb + 1, Math.max(wetOf(pj), wet - 1), true, 0);
      if (state.random() < 1 / 3 && L - 1 >= Math.max(2, lb + 1)) setBody(state, body, k, L - 1, wet, false);
    }
    state.cursor = (state.cursor + count) % total;
  }

  // One wall step: each full wall cell feeds the cell below it, up to 2;
  // one at the bottom row, or whose cell below is fed, runs no more.
  function wallStep(state) {
    for (const i of state.runners) {
      if ((state.walls[i] & 3) < 3) { state.runners.delete(i); continue; }
      const up = Math.floor(i / SIDE) % WALL_UP;
      const j = i - SIDE, lv = up === 0 ? 3 : state.walls[j] & 3;
      if (lv >= 2) { state.runners.delete(i); continue; }
      setCell(state, wallId(j), lv + 1, true, state.walls[i] >> 2);
    }
  }

  // (Slice 3) One run step on the side faces: a full wet cell moves down a
  // cell (the one below raised by one; once full it runs on, and this one
  // stays at 2), past the face's foot onward (`foot`).
  function faceStep(state) {
    let n = 0;
    for (const id of Array.from(state.faceRunners)) {
      if (n++ >= RUN_CAP) break;
      if (levelAt(state, id) < 3 || lookAt(state, id) !== 0) { state.faceRunners.delete(id); continue; }
      const { fi, u, v } = splitId(id);
      const down = v > 0 ? cellId(fi, u, v - 1) : -1;
      if (down < 0 || covered(state, down)) {
        foot(state, id);
        setCell(state, id, 2, true);
        state.faceRunners.delete(id);
        continue;
      }
      const lb = levelAt(state, down);
      if (lb < 2) { setCell(state, down, lb + 1, true, 0); continue; }
      setCell(state, down, 3, true, 0);
      state.faceRunners.add(down);
      setCell(state, id, 2, true);
      state.faceRunners.delete(id);
    }
  }
  // (Slice 3) The undersides whose time has come drip, a level each.
  function hangStep(state) {
    for (const [id, due] of Array.from(state.hangers)) {
      if (due > state.clock) continue;
      state.hangers.delete(id);
      const lv = levelAt(state, id);
      if (lv < 2 || lookAt(state, id) !== 0) continue;
      drip(state, centreOf(state, id, 0.006));
      setCell(state, id, lv - 1, false);
      hang(state, id, false);
    }
  }
  // (Slice 3) The looks age: wet, then tacky, then dry (the cells' and the bodies' voxels').
  function dryStep(state) {
    const k = knobsOf(state), now = state.clock;
    const lookFor = (born) => (now - born >= k.dry_s ? 2 : now - born >= k.tacky_s ? 1 : 0);
    for (const [id, born] of state.wet) {
      const b = byteOf(state, id), lv = b & 3;
      if (!lv) { state.wet.delete(id); continue; }
      const look = lookFor(born);
      if (look !== b >> 2) setCell(state, id, lv, false, look, born);
    }
    for (const [body, ages] of state.born) {
      const m = state.bodies.get(body);
      if (!m) { state.born.delete(body); continue; }
      for (const [kk, born] of ages) {
        const packed = m.get(kk);
        if (packed === undefined) { ages.delete(kk); continue; }
        const look = lookFor(born);
        if (look === lookOf(packed)) continue;
        m.set(kk, (packed & 255) + 256 * look);
        mark(state.tints, body, kk);
        if (look === 2) ages.delete(kk);
      }
    }
  }

  // (Slice 3) Washing: every `blood.wash_ms` / 2, the painted body voxels
  // (`bodies`, as `step` takes them) and face cells that stand in water
  // (`under(x, y, z)`: 0 dry, 1 still water, 2 running) lose a level, in
  // running water every time, in still water every other. What is lost is
  // handed back, [x, z, levels] each, for the water's tint (Dye), and the
  // server hears of it (`w` entries). Face cells are looked at only on
  // blocks in a basin's footprint (setBasins).
  function wash(state, dt, under, bodies) {
    const out = [];
    state.washAcc += Math.max(0, Math.min(1, dt));
    const tick = knobsOf(state).wash_ms / 2000;
    if (!(tick > 0) || state.washAcc < tick) return out;
    state.washAcc = 0;
    state.washOdd = !state.washOdd;
    const takes = (w) => w === 2 || (w === 1 && state.washOdd);
    if (under && bodies) for (const [body, m] of state.bodies) {
      if (body === BLADE) continue;
      const view = bodies.get(body);
      if (!view || !view.world || !view.shape) continue;
      for (const [kk, packed] of m) {
        const lv = levelOf(packed), i = view.shape.index.get(kk);
        if (!lv || i === undefined) continue;
        const x = view.world[3 * i], y = view.world[3 * i + 1], z = view.world[3 * i + 2];
        if (!takes(under(x, y, z))) continue;
        setBody(state, body, kk, lv - 1, 0, false, lookOf(packed));
        out.push([x, z, 1]);
        if (!sent(body)) continue;
        const v = unkey(kk);
        enqueue(state, state.outWash, `b${body}:${kk}`, { kind: "body", body, part: v.part, x: v.x, y: v.y, z: v.z, s: lv - 1, at: [Math.round(x * 1000), Math.round(y * 1000), Math.round(z * 1000)] });
      }
    }
    if (under) for (const t of state.tiles.values()) {
      if (!t.zone) continue;
      for (let c = 0; c < TILE * TILE; c++) {
        const lv = t.cells[c] & 3;
        if (!lv) continue;
        const id = cellId(t.fi, t.tu * TILE + (c & 15), t.tv * TILE + (c >> 4)), p = centreOf(state, id, 0.002);
        if (!takes(under(p[0], p[1], p[2]))) continue;
        setCell(state, id, lv - 1, false);
        const { fi, u, v } = splitId(id), block = Math.floor(fi / 6);
        enqueue(state, state.outWash, `f${id}`, { kind: "face", block, face: fi - 6 * block, u, v, s: lv - 1 });
        out.push([p[0], p[2], 1]);
      }
    }
    return out;
  }

  // (Weather, slice 7) A liquid on the grid lay on the top at world point
  // (x, y, z) (m, y its floor): the top's cell there raised to `level`
  // (1..3) in `look` (0 blood, wet; 1 the undead's dark; 3 oil), sent as
  // any landing; a cell already as strong is left. So a pool and the run
  // it made leave their stain (its drying, smears and prints are paint's).
  // False when there was no top or nothing changed.
  function stain(state, x, y, z, level, look = 0) {
    const id = topCell(state, x, z, y + 0.03, 0.06, 0.03);
    if (id < 0) return false;
    const lv = levelAt(state, id);
    if (lv >= level) return false;
    return setCell(state, id, Math.min(3, level), true, look === 1 || look === OIL ? look : 0);
  }

  // (Weather, slice 7) The rain washes the tops open to the sky: every
  // RAIN_WASH_S, each painted top cell of a tile whose middle `open(p)`
  // says is open loses a level, one in `1 / share` of them (share: the
  // rain's strength, 0..1, × `blood.wash_ms`'s pace); the server hears
  // (`w` entries). Returns the cells washed.
  const RAIN_WASH_S = 4;
  function rainWash(state, dt, share, open) {
    if (!(share > 0)) { state.rainAcc = 0; return 0; }
    state.rainAcc = (state.rainAcc || 0) + Math.max(0, Math.min(1, dt));
    if (state.rainAcc < RAIN_WASH_S) return 0;
    state.rainAcc = 0;
    const odds = Math.min(1, share * (RAIN_WASH_S * 1000) / Math.max(1000, knobsOf(state).wash_ms * 20));
    let n = 0;
    for (const t of state.tiles.values()) {
      if (t.fi % 6 !== TOP) continue;
      const mid = centreOf(state, cellId(t.fi, t.tu * TILE + 8, t.tv * TILE + 8), 0.01);
      if (!open(mid)) continue;
      for (let c = 0; c < TILE * TILE; c++) {
        const byte = t.cells[c], lv = byte & 3;
        if (!lv || byte >> 2 >= SCUFF || byte >> 2 === OIL || state.random() >= odds) continue;
        const id = cellId(t.fi, t.tu * TILE + (c & 15), t.tv * TILE + (c >> 4));
        setCell(state, id, lv - 1, false);
        const { fi, u, v } = splitId(id), block = Math.floor(fi / 6);
        enqueue(state, state.outWash, `f${id}`, { kind: "face", block, face: fi - 6 * block, u, v, s: lv - 1 });
        n++;
      }
    }
    return n;
  }

  // (Slice 3) A body lying, crawling or dragged through wet or tacky paint
  // takes some up: its surface voxels within `r` m of `at` (world) placed
  // by `view` ({ world, shape }, as `step` takes them) rise a level, up to
  // 2, in `look`; at most PICKUP_MAX a call. Returns the voxels raised.
  const PICKUP_MAX = 6;
  function pickup(state, body, view, at, r, look = 0) {
    if (!view || !view.world || !view.shape || body === BLADE) return 0;
    const sh = view.shape, w = view.world, m = state.bodies.get(body), r2 = r * r;
    let n = 0;
    for (let i = 0; i < sh.n && n < PICKUP_MAX; i++) {
      if (sh.instance[i] < 0) continue;
      const dx = w[3 * i] - at[0], dy = w[3 * i + 1] - at[1], dz = w[3 * i + 2] - at[2];
      if (dx * dx + dy * dy + dz * dz > r2) continue;
      const k = sh.keys[i], lv = levelOf(m && m.get(k));
      if (lv >= 2) continue;
      setBody(state, body, k, lv + 1, 0, true, look);
      n++;
    }
    return n;
  }

  const knobsOf = (state) => state.k || KNOBS;

  // Moves paint on by `dt` seconds: running on the bodies, wall drips, (slice
  // 3) runs and drips on the faces, the looks aged, and the next batch to
  // send. `bodies` is a Map of body id → { world (its voxels placed this
  // frame, flat), shape (from `shape`), half (half a voxel, metres) };
  // `canSend` false (the socket is closed) takes nothing from the queue;
  // `k` the `blood.*` knobs (Blood.knobs' units; KNOBS when not given).
  // Returns { body: [...], arena: [...], wash: [...] }, the batch to send
  // now (all empty when none is due).
  function step(state, dt, bodies, canSend = true, k) {
    if (k) state.k = k;
    dt = Math.max(0, Math.min(1, dt));
    state.clock += dt;
    state.sinceSend += dt;
    state.smearTokens = Math.min(SMEAR_BURST, state.smearTokens + SMEAR_RATE * dt);
    state.runAcc += dt;
    for (let t = 0; state.runAcc >= RUN_S && t < MAX_TICKS; t++) { state.runAcc -= RUN_S; run(state, bodies); }
    if (state.runAcc >= RUN_S) state.runAcc = 0;
    state.wallAcc += dt;
    if (state.wallAcc >= WALL_S) { state.wallAcc = 0; wallStep(state); }
    const runS = Math.max(0.01, knobsOf(state).run_ms / 1000);
    state.faceAcc += dt;
    for (let t = 0; state.faceAcc >= runS && t < MAX_TICKS; t++) { state.faceAcc -= runS; faceStep(state); }
    if (state.faceAcc >= runS) state.faceAcc = 0;
    if (state.hangers.size) hangStep(state);
    state.dryAcc += dt;
    if (state.dryAcc >= DRY_TICK) { state.dryAcc = 0; dryStep(state); }
    expire(state.loose, state.clock);
    expire(state.added, state.clock);
    const out = { body: [], arena: [], wash: [] };
    if (!canSend || state.sinceSend < SEND_S || (!state.outBody.size && !state.outArena.size && !state.outWash.size)) return out;
    state.sinceSend = 0;
    for (const [kk, e] of state.outBody) {
      if (out.body.length >= MAX_BATCH) break;
      out.body.push(e);
      state.outBody.delete(kk);
    }
    for (const [kk, e] of state.outArena) {
      if (out.body.length + out.arena.length >= MAX_BATCH) break;
      out.arena.push(e);
      state.outArena.delete(kk);
    }
    for (const [kk, e] of state.outWash) {
      if (out.body.length + out.arena.length + out.wash.length >= MAX_BATCH) break;
      out.wash.push(e);
      state.outWash.delete(kk);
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
      const id = e.kind === "face" ? `f${cellId(e.block * 6 + e.face, e.u, e.v)}` : `a${texel(e.surface, e.u, e.v)}`;
      if (!state.outArena.has(id)) enqueue(state, state.outArena, id, e);
    }
    for (const e of batch.wash || []) {
      const id = e.kind === "face" ? `f${cellId(e.block * 6 + e.face, e.u, e.v)}` : `b${e.body}:${key(e.part, e.x, e.y, e.z)}`;
      if (!state.outWash.has(id)) enqueue(state, state.outWash, id, e);
    }
  }

  // The `paint` line for a batch from `step`, or null for an empty one:
  // `b` a body voxel raised, `a` a field wall's cell, (slice 3) `f` a
  // block's face cell, `w b` / `w f` one washed down (a body voxel with its
  // world place, mm).
  // (a creature's part as the wire counts it: Plans)
  const far = (body, part) => (window.Plans ? window.Plans.far(body, part) : part);
  function line(batch) {
    const wash = batch.wash || [];
    const m = batch.body.length + batch.arena.length + wash.length;
    if (!m) return null;
    const words = ["paint", m];
    for (const e of batch.body) words.push("b", e.body, far(e.body, e.part), e.x, e.y, e.z, e.s);
    for (const e of batch.arena) {
      if (e.kind === "face") words.push("f", e.block, e.face, e.u, e.v, e.s);
      else words.push("a", e.surface, e.u, e.v, e.s);
    }
    for (const e of wash) {
      if (e.kind === "face") words.push("w", "f", e.block, e.face, e.u, e.v, e.s);
      else words.push("w", "b", e.body, far(e.body, e.part), e.x, e.y, e.z, e.s, e.at[0], e.at[1], e.at[2]);
    }
    return words.join(" ");
  }

  // Forgets every spot but the blade's (as for a fresh connection); the
  // spots waiting to be sent too, unless `keepQueue`.
  function forgetStored(state, keepQueue) {
    for (const body of state.bodies.keys()) {
      if (!sent(body)) continue; // (the blade's, and an armour shell's: this page's own)
      for (const k of state.bodies.get(body).keys()) mark(state.tints, body, k);
      state.bodies.delete(body);
      state.active.delete(body);
      state.born.delete(body);
    }
    state.walls.fill(0);
    state.dirtyWalls.length = 0;
    state.full = true;
    state.runners.clear();
    state.loose.clear();
    state.added.clear();
    state.wet.clear();
    state.drips.length = 0;
    state.loadedFaces = [];
    state.lay = null; // (the faces: a fresh directory)
    if (keepQueue) return;
    state.outBody.clear();
    state.outArena.clear();
    state.outWash.clear();
  }

  // The server's stored paint (Net's `paint` entries: kind "body", "wall"
  // (surface 1..4) or "face" (block, face, u, v); "floor" (a world cell u,
  // v: the highest top under it) is a test's), replacing what was known
  // (the blade's is kept). Loaded paint is dry (`opts.look`: another look,
  // a test's aid) and is not sent back. Spots still waiting to be sent
  // (painted while the socket was closed) stay queued and are put back on
  // top.
  function load(state, entries, opts = {}) {
    forgetStored(state, true);
    layout(state);
    const look = state.loadedLook = opts.look ?? 2;
    for (const e of entries) {
      const s = Math.max(0, Math.min(3, e.s | 0));
      if (!s) continue;
      if (e.kind === "body") {
        let k;
        try { k = key(e.part, e.x, e.y, e.z); } catch { continue; }
        setBody(state, e.body, k, s, 0, false, look);
      } else if (e.kind === "face") {
        const id = faceCell(state, e.block, e.face, e.u, e.v);
        // (kept though its block is not here yet: a page builds its place in
        // the background and this frame comes first, so the paint is laid
        // when the place is in, `layout`)
        state.loadedFaces.push({ block: e.block, face: e.face, u: e.u, v: e.v, s });
        if (id >= 0) setCell(state, id, s, false, look);
      } else if (e.kind === "floor" || e.surface === 0) {
        const id = topCell(state, (e.u + 0.5) * CELL_M, (e.v + 0.5) * CELL_M);
        if (id >= 0) setCell(state, id, s, false, look);
      } else {
        const i = texel(e.surface, e.u, e.v);
        if (i >= 0) setCell(state, wallId(i), s, false, look);
      }
    }
    for (const e of state.outBody.values()) {
      const k = key(e.part, e.x, e.y, e.z);
      if (bodyLevel(state, e.body, k) < e.s) setBody(state, e.body, k, e.s, 0, false, 2);
    }
    for (const e of state.outArena.values()) {
      const id = e.kind === "face" ? faceCell(state, e.block, e.face, e.u, e.v) : texel(e.surface, e.u, e.v) >= 0 ? wallId(texel(e.surface, e.u, e.v)) : NaN;
      if (id === id && id !== -1 && levelAt(state, id) < e.s) setCell(state, id, e.s, false, 2);
    }
    state.runners.clear();
    state.dirtyWalls.length = 0;
    state.dirtyTiles.clear();
    state.dirtyDir.length = 0;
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
  // (The ladder, slice 6: blood stays on a weapon through a reload.) Every
  // weapon's stains as plain pairs, by item: the kept ones and the blade's
  // now, as item `current`'s (drawn `rows` from its own model); and
  // `keepWeapon` puts pairs back as an item's kept stains, unless it has
  // some already.
  function weaponStains(state, current, rows = 0) {
    const out = {};
    for (const [item, kept] of state.weapons) out[item] = [...kept];
    if (current) {
      const blade = state.bodies.get(BLADE), now = [];
      if (blade) for (const [k, packed] of blade) { const m = shiftKey(k, -rows); if (m !== null && levelOf(packed) > 0) now.push([m, levelOf(packed)]); }
      if (now.length) out[current] = now; else delete out[current];
    }
    return out;
  }
  function keepWeapon(state, item, pairs) {
    if (!item || state.weapons.has(item) || !Array.isArray(pairs)) return;
    const kept = new Map();
    for (const p of pairs) if (Array.isArray(p) && Number.isInteger(p[0]) && p[1] >= 1 && p[1] <= 3) kept.set(p[0], p[1] | 0);
    if (kept.size) state.weapons.set(item, kept);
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
    state.born.delete(body);
  }

  // Every painted voxel of body `from` now belongs to body `to` (stage 3E:
  // the dead clone's paint goes with its corpse, as the server moves it),
  // and its spots waiting to be sent with it.
  function moveBody(state, from, to) {
    const m = state.bodies.get(from);
    if (!m) return;
    for (const [k, packed] of m) {
      if (bodyLevel(state, to, k) < levelOf(packed)) setBody(state, to, k, levelOf(packed), wetOf(packed), false, lookOf(packed));
      rekeyOut(state, from, to, k);
    }
    for (const k of m.keys()) mark(state.tints, from, k);
    state.bodies.delete(from);
    state.active.delete(from);
    state.born.delete(from);
  }

  // Paints the weapon's voxels `keys` (body 100) at `level`; never sent.
  function paintBlade(state, keys, level = 3) {
    for (const k of keys) if (bodyLevel(state, BLADE, k) < level) setBody(state, BLADE, k, level, 0, false, 0);
  }


  // The voxels whose paint changed since the last call: Map body → Set(key).
  function takeTints(state) {
    const out = state.tints;
    state.tints = new Map();
    return out;
  }

  // Every painted voxel of `body`: Map key → level (packed; use levelOf).
  const bodyPaint = (state, body) => state.bodies.get(body) || new Map();

  // What changed for the textures since the last call: { full (upload
  // all: the walls, and every tile and the directory), walls (texel
  // indices), tiles ([{ slot, cells }]: their 16 × 16 bytes, row by v),
  // dir (its changed entries' indices), dirData, dirW, dirH }.
  function takeTexels(state) {
    layout(state);
    const out = {
      full: state.full, walls: state.dirtyWalls, tiles: state.full ? Array.from(state.tiles.values()) : Array.from(state.dirtyTiles),
      dir: state.dirtyDir, dirData: state.dir, dirW: DIR_W, dirH: state.dirH,
    };
    state.full = false;
    state.dirtyWalls = [];
    state.dirtyTiles = new Set();
    state.dirtyDir = [];
    return out;
  }

  // (Slice 3) The places drops leave from since the last call (world, m):
  // runs off edges and undersides, bodies dripping; Blood makes them drops.
  function takeDrips(state) {
    const out = state.drips;
    state.drips = [];
    return out;
  }

  // `rgb` painted at `level` (0..3), (slice 3) in look `look` (0 wet, 1
  // tacky, 2 dry, 3 oil; wet when not given).
  function tint(rgb, level, look = 0) {
    const f = LEVELS[Math.max(0, Math.min(3, level | 0))], to = LOOKS[Math.max(0, Math.min(3, look | 0))];
    return [0, 1, 2].map((c) => Math.round(rgb[c] + (to[c] - rgb[c]) * f));
  }

  return {
    create, land, hole, step, putBack, line, load, clear, clearBlade, swapBlade, weaponStains, keepWeapon, shiftKey, shapeRows, wearWeapon, stainQueue, stainKeep, stainReply, stainRefused, STAIN_STRIKES, bodyLevel, bodyLook, arenaLevel, tint, shape, removed, added, dropBody, moveBody, paintBlade,
    smear, smearFloor, smearWall, sole, plant, print, rect, patch, track, moved,
    SMEAR_THIN, SMEAR_MAX, CARRY_FROM, SMEAR_RATE, SMEAR_BURST, LOAD_MIN, PRINT_STEPS,
    takeTints, takeTexels, takeDrips, bodyPaint, OVERLAY, key, unkey, levelOf, LEVELS, BLOOD, LOOKS, POOL_WALK, POOL_FILM, WALL_WALK, WET, DRIP_WET, SIDE, WALL_UP, CELLS, MAX_BATCH, BLADE,
    // (slice 3) faces, drying and washing
    scuff, SCUFF, // (weapon damage, slice 5)
    bite, biteAt, BITE_MM, BITE_THROUGH, // (bullet bites)
    stain, rainWash, // (weather, slice 7)
    faceLevel, faceLook, wallLook, topLevel, topCell, faceCell, faceOf, centreOf, dropBlock, placeChanged, setBasins, wash, pickup, PICKUP_MAX, KNOBS, TILE, ATLAS, ATLAS_ROW, DIR_W, TILE_DIR,
  };
})();
