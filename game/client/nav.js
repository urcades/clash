// The arena, slice 3: the clone on the place. A map of where a body can
// stand and how places join (walk, step, jump up, drop), built from the
// place's blocks by the body's own rules (Move's hull, height, step and
// jump: the player's), the way to a goal over it, and the clone's step on
// the place (its feet on the heights, its jumps and falls). Pure; the page
// and the duel simulator use it alike.
//
//   Nav.create(b, opts) → nav: the map of built place b, empty; opts { hull,
//     height, step, jump } (m; Move's). Nav.grow(nav, ms) builds it for
//     about `ms` of the clock and says whether it is done (the page grows it
//     a few ms a frame, so the frame never stalls); Nav.build(b, opts): all
//     at once. Nav.touch(nav, x0, z0, x1, z1): a part of it to build again
//     (a block changed: slices 4-5); its columns there are redone by grow.
//   Nav.find(nav, from, to, maxDrop, budget) → the way from `from` to `to`
//     ([x, y, z] m) as waypoints [{ x, y, z, kind }] (kind: "walk", "jump",
//     "drop"; the first is where it stands), never down more than maxDrop
//     m at once; at most `budget` places looked at (the nearest it got to,
//     else). null when it stands nowhere on the map.
//   Nav.clear(b, from, to, opts) → whether a body walks straight from `from`
//     to `to` on one level (no wall, no step up or down past a step)
//   Nav.route(r, nav, pos, goal, opts, now) → { goal [x, z], jump }: the
//     goal a walker heads for this frame to get to `goal` ([x, y, z]):
//     `goal` itself when it walks straight there (always on a flat floor:
//     no map is asked), else the next waypoint of its way (kept in r =
//     Nav.router(), found again at most every REPATH_MS, or at once when the
//     goal moves or it strays), `jump` when the next step is a jump and it
//     is at the edge. opts { maxDrop, budget, ...the body's }.
//   Nav.stepBody(s, b, from, dt, jump, opts) → the walker's feet `s.pos`
//     after its horizontal step from `from`: held out of what stops it (lifted
//     a step on the ground, none in the air, sliding along one axis at a
//     time), on the highest top under its hull, a jump started when asked on
//     the ground (Move's speed for its height), falling under gravity off an
//     edge; s.vy (m/s, up) and s.air kept. (Hazards, slice 1) On ice its
//     feet hold as Move's do (Move.grip): its velocity (s.slide, m/s, x and
//     z) changes toward its step's by at most Move's push (sv_accelerate ×
//     sv_maxspeed) × the grip a second, so it slides; off ice its step is
//     as asked. (Hazards, slice 2) With opts.water (p → Water.body's for
//     feet at p) in water it goes by Move's water rule (`wade`): wading
//     slower by depth, afloat at the swim's speed with its feet at the
//     float's place (s.swim), sinking slowly, the current carrying it.
//   Nav.spot(nav, from, maxCost, maxDrop, score) → the best place
//     reachable within maxCost (m of way) by score(node, cost) (higher is
//     better; -Infinity: not this one), as { x, y, z, cost, score }, or null.
//   Nav.covered(b, eye, at) → whether the place hides a body standing at
//     `at` from an eye at `eye` (its chest, its head both hidden).
//   Nav.safeDrop(giveMm, legs) → the most a body drops unhurt (m): the
//     legs' give (the `fall.give_mm` knob, fall.rs) by its standing legs
//     (0..2) of 2, less SAFE_PAD.
//   (Hazards, slice 5) Danger: find, spot, clear and route take a
//     `danger(x, y, z)` (opts.danger for route and clear): what standing
//     at a place costs, in m of way for each metre walked there (Hazard's:
//     spikes, ice, deep water, fire, smoke, under hung weights, moving
//     parts). A way pays it (len × danger at the place it steps onto): a
//     cost, not a wall, so a hazard is still crossed when the way round is
//     dearer. A straight walk is not clear where it steps into more danger
//     than it starts in, so the way is asked for. None: as before.
//   (Weather, slice 8) Footing: route and clear take `opts.footing(x, y,
//     z)` too, m of way a metre (deep snow, a puddle, slippery ground,
//     burning oil: the clone's WeatherMind.cost). The way pays it as
//     danger; a straight walk is not clear only onto footing FOOT_TOL worse
//     than where it starts (snow lies unevenly everywhere). None: as before.
window.Nav = (() => {
  const CELL = 0.5; // m: the map's grid
  const LEVELS = 6; // places one above another in a column, at most (hazards: the tower's five floors)
  const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
  const JUMP_COST = 1.5; // m of way a jump up counts as, more than its length
  const DROP_COST = 0.5; // m of way a drop counts as, and as much again per metre down
  const REPATH_MS = 500; // ms: its way found again at most this often
  const STRAY = 1.5; // m off its way before it finds it again at once
  const REFIND_MS = 100; // ms: (bots over both cores) a moved goal's way found again at most this often
  const GOAL_MOVED = 1; // m the goal moves before its way is found again at once
  const ARRIVE = 0.35; // m from a waypoint (level) it counts as there
  const ARRIVE_TIGHT = 0.12; // the same where its way next goes up or down
  const LOOK = 8; // waypoints ahead it heads straight for when it can
  const EDGE = 0.75; // m from a jump's edge it jumps
  const DIRECT = 12; // m: a goal nearer than this on one clear level is walked straight to
  const FOOT_TOL = 0.75; // (weather, slice 8) m of way a metre: footing this much worse than where it starts is not walked straight onto
  const LINE_STEP = 0.1; // m between the points a straight walk is tried at
  const LINE_HULL = 0.2; // m: the hull a straight walk is tried with (Clone.step slides along the rest)
  const SAFE_PAD = 0.2;
  const COVER = 0.3; // of the square under a place's middle its top must cover
  const SUPPORT = 0.25; // m each side of a place's middle a top must be under to stand it // m under the legs' give it keeps to
  const DEFAULTS = Object.freeze({ hull: 0.4, height: 1.8, step: 0.3, jump: 1.1, gravity: 27.5, jumpSpeed: Math.sqrt(2 * 27.5 * 1.2) });

  const P = () => window.Place;
  const opt = (o) => ({ ...DEFAULTS, ...(o || {}) });
  const now0 = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

  // ---- the map ----
  function create(b, opts) {
    const o = opt(opts), f = b.field;
    const x0 = f[0], z0 = f[2], w = Math.floor((f[3] - f[0]) / CELL), d = Math.floor((f[5] - f[2]) / CELL), n = w * d;
    const y = new Float32Array(n * LEVELS).fill(NaN);
    return { b, o, x0, z0, w, d, y, count: new Uint8Array(n), links: new Uint8Array(n * LEVELS * 8), dirty: new Uint8Array(n).fill(2), todo: n, cursor: 0, phase: 1, done: false, stamp: 0 };
  }
  const cx = (nav, i) => nav.x0 + (i + 0.5) * CELL;
  const cz = (nav, j) => nav.z0 + (j + 0.5) * CELL;
  // whether a body's hull at feet p fits, lifted `up` (a step on the ground)
  const fits = (b, x, y, z, o, up, r = o.hull) => !P().hits(b, [x, y + up, z], o.height - up, r);

  // the tops of the blocks under a hull at (x, z) (r each side), each
  // once, highest first; with `below`, none over it
  // (a top counts only where its blocks cover COVER of the square: a rail
  // or a post's top is no place to stand)
  function topsUnder(b, x, z, r, below = Infinity) {
    const area = new Map(), B = b.blocks, x0 = x - r, x1 = x + r, z0 = z - r, z1 = z + r;
    const test = (id) => {
      const bx0 = B[7 * id] / 1000, bx1 = B[7 * id + 3] / 1000, bz0 = B[7 * id + 2] / 1000, bz1 = B[7 * id + 5] / 1000;
      if (x1 > bx0 && x0 < bx1 && z1 > bz0 && z0 < bz1) {
        const t = B[7 * id + 4];
        if (t / 1000 <= below + 1e-6) area.set(t, (area.get(t) || 0) + (Math.min(x1, bx1) - Math.max(x0, bx0)) * (Math.min(z1, bz1) - Math.max(z0, bz0)));
      }
    };
    P().nearGround(b, x0, z0, x1, z1, test);
    P().near(b, x0, z0, x1, z1, test);
    const need = COVER * 4 * r * r;
    return [...area].filter(([, a]) => a >= need - 1e-9).map(([t]) => t / 1000).sort((a, c) => c - a);
  }
  // where a body at (x, z) stands at or under `below`: the highest top
  // under the middle of its hull (SUPPORT each side: well on it, not on its
  // edge) that leaves its hull clear lifted a step (the clone's own rule);
  // null for none
  function standAt(b, x, z, below, o) {
    for (const t of topsUnder(b, x, z, SUPPORT, below)) if (fits(b, x, t, z, o, o.step)) return t;
    return null;
  }

  // the highest top under a hull at (x, z) at or under `below`, as
  // stepBody finds it (its middle and its corners); null for none
  function groundUnder(b, x, z, below, hull) {
    let g = null;
    for (const [dx, dz] of [[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const t = P().groundAt(b, x + dx * (hull - 0.01), z + dz * (hull - 0.01), below);
      if (t !== null && (g === null || t > g)) g = t;
    }
    return g;
  }

  // the places a body stands in column k: as standAt, every level
  function surfaces(nav, k) {
    const b = nav.b, o = nav.o, i = k % nav.w, j = (k / nav.w) | 0, x = cx(nav, i), z = cz(nav, j);
    const tops = topsUnder(b, x, z, SUPPORT);
    let n = 0;
    for (let q = 0; q < tops.length && n < LEVELS; q++) {
      if (!fits(b, x, tops[q], z, o, o.step)) continue;
      nav.y[k * LEVELS + n++] = tops[q];
    }
    for (let q = n; q < LEVELS; q++) nav.y[k * LEVELS + q] = NaN;
    nav.count[k] = n;
  }

  // how node (k, l) joins column k2 in its direction: the level it reaches
  // (+1; 0 none): a walk (a step up or down), else a jump up, else a drop
  function link(nav, k, l, k2, dx, dz) {
    const b = nav.b, o = nav.o, y = nav.y[k * LEVELS + l];
    const i = k % nav.w, j = (k / nav.w) | 0, mx = cx(nav, i) + (dx * CELL) / 2, mz = cz(nav, j) + (dz * CELL) / 2;
    let walk = -1, jump = -1, drop = -1;
    for (let q = 0; q < nav.count[k2]; q++) {
      const y2 = nav.y[k2 * LEVELS + q], dh = y2 - y;
      // (a walk: a step up or down at most, there and at the middle, where
      // it stands on what is under its hull)
      if (Math.abs(dh) <= 2 * o.step + 1e-6) {
        if (walk >= 0) continue;
        // (walked as stepBody walks it, an eighth of the way at a time: its
        // hull fitting lifted a step, then on the highest top under it no
        // more than a step up; it must end where the next place is)
        // (from where its body stands there: on the highest top under its
        // hull, which may be a tread above the place's own)
        let prev = groundUnder(b, cx(nav, i), cz(nav, j), y + o.step, o.hull) ?? y, ok = true;
        for (let t = 1; t <= 8 && ok; t++) {
          const x = cx(nav, i) + (dx * CELL * t) / 8, z = cz(nav, j) + (dz * CELL * t) / 8;
          if (!fits(b, x, prev, z, o, o.step)) { ok = false; break; }
          const g = groundUnder(b, x, z, prev + o.step, o.hull);
          if (g === null) { ok = false; break; }
          if (g < prev - o.step - 1e-6) { ok = false; break; } // (a drop on the way)
          prev = g;
        }
        if (ok && Math.abs(prev - y2) <= o.step + 1e-6) { walk = q; continue; }
      }
      if (Math.abs(dh) <= o.step + 1e-6) continue;
      else if (dh > 0 && dh <= o.jump) { if (jump < 0 && fits(b, mx, y2, mz, o, 0) && fits(b, cx(nav, i), y, cz(nav, j), o, 0, o.hull * 0.9) && !P().hits(b, [cx(nav, i), y, cz(nav, j)], o.height + dh, o.hull * 0.9)) jump = q; }
      else if (dh < 0 && drop < 0 && fits(b, mx, y, mz, o, 0)) drop = q;
    }
    // (the level + 1, and the kind: 0 a walk, 1 a jump, 2 a drop, × 8)
    return walk >= 0 ? walk + 1 : jump >= 0 ? (jump + 1) | 8 : drop >= 0 ? (drop + 1) | 16 : 0;
  }

  // a column's links, all its levels, all ways
  function links(nav, k) {
    const i = k % nav.w, j = (k / nav.w) | 0;
    for (let l = 0; l < LEVELS; l++) {
      for (let d = 0; d < 8; d++) {
        const i2 = i + DIRS[d][0], j2 = j + DIRS[d][1];
        let v = 0;
        if (l < nav.count[k] && i2 >= 0 && j2 >= 0 && i2 < nav.w && j2 < nav.d) v = link(nav, k, l, j2 * nav.w + i2, DIRS[d][0], DIRS[d][1]);
        nav.links[(k * LEVELS + l) * 8 + d] = v;
      }
    }
  }

  // Build what is to be built for about `ms`: first every dirty column's
  // places, then their links (and their neighbours', whose links reach them).
  function grow(nav, ms = Infinity) {
    if (nav.done) return true;
    const t0 = now0(), n = nav.w * nav.d;
    let steps = 0;
    while (nav.phase <= 2) {
      for (; nav.cursor < n; nav.cursor++) {
        const k = nav.cursor;
        if (nav.phase === 1 && nav.dirty[k] === 2) { surfaces(nav, k); nav.dirty[k] = 1; }
        else if (nav.phase === 2 && nav.dirty[k] === 1) { links(nav, k); nav.dirty[k] = 0; }
        else continue;
        if ((++steps & 31) === 0 && now0() - t0 > ms) { nav.cursor++; return false; }
      }
      nav.phase++;
      nav.cursor = 0;
    }
    nav.done = true;
    return true;
  }
  const build = (b, opts) => { const nav = create(b, opts); grow(nav); return nav; };

  // a box (m) to build again: its columns' places, and one column round
  // them their links
  function touch(nav, x0, z0, x1, z1) {
    const i0 = Math.max(0, Math.floor((x0 - nav.x0) / CELL) - 1), i1 = Math.min(nav.w - 1, Math.floor((x1 - nav.x0) / CELL) + 1);
    const j0 = Math.max(0, Math.floor((z0 - nav.z0) / CELL) - 1), j1 = Math.min(nav.d - 1, Math.floor((z1 - nav.z0) / CELL) + 1);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const k = j * nav.w + i, inner = i > i0 && i < i1 && j > j0 && j < j1;
      nav.dirty[k] = inner ? 2 : Math.max(nav.dirty[k], 1);
    }
    nav.done = false;
    nav.phase = 1;
    nav.cursor = 0;
  }

  // ---- places on it ----
  const colOf = (nav, x, z) => {
    const i = Math.floor((x - nav.x0) / CELL), j = Math.floor((z - nav.z0) / CELL);
    return i >= 0 && j >= 0 && i < nav.w && j < nav.d ? j * nav.w + i : -1;
  };
  // the node a body at p stands on: its column's level at or under its feet
  // (a step's slack), else the nearest level; else in a column round it.
  // (hazards) While what was found is more than a step under its feet, a
  // ring farther out is looked in too (a cellar's level under its feet
  // loses to the floor's beside it)
  function nodeAt(nav, p) {
    let best = -1, bd = Infinity;
    const i0 = Math.floor((p[0] - nav.x0) / CELL), j0 = Math.floor((p[2] - nav.z0) / CELL);
    // (hazards, slice 5: a node well over its feet is off too, as one well
    // under: a body on a thing no node stands on, ice over water, takes the
    // nearest node at its height over the floor above it)
    const off = () => nav.y[best] < p[1] - nav.o.step - 0.05 || nav.y[best] > p[1] + nav.o.step + 0.05;
    for (let r = 0; r <= 3 && (best < 0 || off()); r++) {
      for (let j = j0 - r; j <= j0 + r; j++) for (let i = i0 - r; i <= i0 + r; i++) {
        if (Math.max(Math.abs(i - i0), Math.abs(j - j0)) !== r || i < 0 || j < 0 || i >= nav.w || j >= nav.d) continue;
        const k = j * nav.w + i;
        for (let l = 0; l < nav.count[k]; l++) {
          const y = nav.y[k * LEVELS + l], above = y <= p[1] + nav.o.step + 0.05;
          const dist = Math.hypot(cx(nav, i) - p[0], cz(nav, j) - p[2]) + (above ? p[1] - y : 10 + y - p[1]) * 0.5;
          if (dist < bd) { bd = dist; best = k * LEVELS + l; }
        }
      }
    }
    return best;
  }
  const nodeXYZ = (nav, node) => {
    const k = (node / LEVELS) | 0;
    return [cx(nav, k % nav.w), nav.y[node], cz(nav, (k / nav.w) | 0)];
  };
  // where node's link d goes (a node), or -1
  const step = (nav, node, d) => {
    const v = nav.links[node * 8 + d];
    if (!v) return -1;
    const k = (node / LEVELS) | 0, i = (k % nav.w) + DIRS[d][0], j = ((k / nav.w) | 0) + DIRS[d][1];
    return (j * nav.w + i) * LEVELS + (v & 7) - 1;
  };
  const KINDS = ["walk", "jump", "drop"];
  const linkKind = (nav, node, d) => nav.links[node * 8 + d] >> 3;

  // ---- the way ----
  let heap = null, gs = null, from = null, seen = null, shut = null, via = null, STAMP = 0;
  function scratch(n) {
    if (!gs || gs.length < n) {
      gs = new Float32Array(n); from = new Int32Array(n); seen = new Uint32Array(n); shut = new Uint32Array(n); via = new Uint8Array(n); dcache = new Float32Array(n); dstamp = new Uint32Array(n);
      heap = { f: new Float32Array(n * 2), v: new Int32Array(n * 2), n: 0 };
    }
  }
  function push(f, v) {
    let i = heap.n++;
    if (i >= heap.v.length) { const F = new Float32Array(heap.v.length * 2), V = new Int32Array(heap.v.length * 2); F.set(heap.f); V.set(heap.v); heap.f = F; heap.v = V; }
    while (i > 0) { const p = (i - 1) >> 1; if (heap.f[p] <= f) break; heap.f[i] = heap.f[p]; heap.v[i] = heap.v[p]; i = p; }
    heap.f[i] = f; heap.v[i] = v;
  }
  function pop() {
    const top = heap.v[0], f = heap.f[--heap.n], v = heap.v[heap.n];
    let i = 0;
    for (;;) {
      let c = 2 * i + 1;
      if (c >= heap.n) break;
      if (c + 1 < heap.n && heap.f[c + 1] < heap.f[c]) c++;
      if (heap.f[c] >= f) break;
      heap.f[i] = heap.f[c]; heap.v[i] = heap.v[c]; i = c;
    }
    heap.f[i] = f; heap.v[i] = v;
    return top;
  }
  // the cost of node a's link d to b, or Infinity past maxDrop; (hazards,
  // slice 5) and the danger at b, its length's worth (DANGER: the search's,
  // each node's worked out once a search: dcache)
  let DANGER = null, dcache = null, dstamp = null;
  function dangerAt(nav, v, stamp) {
    if (dstamp[v] === stamp) return dcache[v];
    const k = (v / LEVELS) | 0, d = DANGER(cx(nav, k % nav.w), nav.y[v], cz(nav, (k / nav.w) | 0));
    dstamp[v] = stamp;
    dcache[v] = d > 0 ? d : 0;
    return dcache[v];
  }
  function cost(nav, a, b, d, maxDrop, stamp) {
    const dh = nav.y[b] - nav.y[a], len = d < 4 ? CELL : CELL * Math.SQRT2, kind = linkKind(nav, a, d);
    const risk = DANGER ? len * dangerAt(nav, b, stamp) : 0;
    if (kind === 1) return len + JUMP_COST + risk;
    if (kind === 2) return -dh > maxDrop ? Infinity : len + DROP_COST * (1 - dh) + risk;
    return len + risk;
  }

  // Dijkstra/A* from node s; `goal` a node (A*) or -1 (all within maxCost);
  // calls visit(node, g) for each node settled
  function search(nav, s, goal, maxDrop, budget, maxCost, visit) {
    scratch(nav.y.length);
    const stamp = ++STAMP;
    const G = goal >= 0 ? nodeXYZ(nav, goal) : null;
    const h = (v) => { if (!G) return 0; const p = nodeXYZ(nav, v); return Math.hypot(p[0] - G[0], p[2] - G[2]); };
    heap.n = 0;
    gs[s] = 0; from[s] = -1; seen[s] = stamp; push(h(s), s);
    let looked = 0, best = s, bh = h(s);
    while (heap.n > 0 && looked < budget) {
      const v = pop();
      if (shut[v] === stamp) continue;
      shut[v] = stamp;
      looked++;
      if (visit) visit(v, gs[v]);
      const hv = h(v);
      if (hv < bh) { bh = hv; best = v; }
      if (v === goal) return goal;
      for (let d = 0; d < 8; d++) {
        const u = step(nav, v, d);
        if (u < 0 || shut[u] === stamp) continue;
        const g = gs[v] + cost(nav, v, u, d, maxDrop, stamp);
        if (!(g <= maxCost)) continue;
        if (seen[u] !== stamp || g < gs[u]) { seen[u] = stamp; gs[u] = g; from[u] = v; via[u] = linkKind(nav, v, d); push(g + h(u), u); }
      }
    }
    return best;
  }

  function find(nav, a, c, maxDrop = Infinity, budget = 20000, danger = null) {
    if (!nav.done) return null;
    const s = nodeAt(nav, a), g = nodeAt(nav, c);
    if (s < 0 || g < 0) return null;
    DANGER = danger;
    const end = search(nav, s, g, maxDrop, budget, Infinity, null);
    DANGER = null;
    const out = [];
    for (let v = end; v >= 0; v = from[v]) out.push(v);
    out.reverse();
    return out.map((v, i) => { const p = nodeXYZ(nav, v); return { x: p[0], y: p[1], z: p[2], kind: i === 0 ? "walk" : KINDS[via[v]], node: v }; });
  }

  function spot(nav, a, maxCost, maxDrop, score, budget = 12000, danger = null) {
    if (!nav.done) return null;
    const s = nodeAt(nav, a);
    if (s < 0) return null;
    let best = null;
    DANGER = danger;
    search(nav, s, -1, maxDrop, budget, maxCost, (v, g) => {
      const p = nodeXYZ(nav, v), sc = score({ x: p[0], y: p[1], z: p[2] }, g);
      if (sc > -Infinity && (!best || sc > best.score)) best = { x: p[0], y: p[1], z: p[2], cost: g, score: sc };
    });
    DANGER = null;
    return best;
  }

  // ---- walking straight ----
  function clear(b, a, c, opts, hull = LINE_HULL) {
    const o = opt(opts), Pl = P();
    const dx = c[0] - a[0], dz = c[2] - a[2], len = Math.hypot(dx, dz), n = Math.max(1, Math.ceil(len / LINE_STEP));
    // (hazards, slice 5: no further into danger than where it starts)
    const risk = typeof o.danger === "function" ? o.danger : null, r0 = risk ? risk(a[0], a[1], a[2]) + 1e-6 : 0;
    // (weather, slice 8: nor onto footing much worse than where it starts, FOOT_TOL)
    const foot = typeof o.footing === "function" ? o.footing : null, f0 = foot ? foot(a[0], a[1], a[2]) + FOOT_TOL : 0;
    let y = a[1];
    for (let q = 1; q <= n; q++) {
      const x = a[0] + (dx * q) / n, z = a[2] + (dz * q) / n;
      const g = Pl.groundAt(b, x, z, y, o.step);
      if (g === null || g < y - o.step - 1e-6) return false;
      if (Pl.hits(b, [x, g + o.step, z], o.height - o.step, hull)) return false;
      if (risk && risk(x, g, z) > r0) return false;
      if (foot && foot(x, g, z) > f0) return false;
      y = g;
    }
    return Math.abs(y - (Number.isFinite(c[1]) ? c[1] : y)) <= o.step + 0.05 || !Number.isFinite(c[1]);
  }

  // ---- the walker's goal this frame ----
  const router = () => ({ way: null, at: 0, goal: null, foundAt: -Infinity, maxDrop: Infinity, direct: true });
  // (weather, slice 8) what a way weighs a metre: the danger and the footing together
  function weigh(o) {
    const d = typeof o.danger === "function" ? o.danger : null, f = typeof o.footing === "function" ? o.footing : null;
    return d && f ? (x, y, z) => d(x, y, z) + f(x, y, z) : d || f;
  }
  function route(r, nav, pos, goal, opts, now) {
    if (!goal) { r.way = null; return { goal: null, jump: false }; }
    const o = opt(opts), b = nav ? nav.b : P().current();
    const g3 = [goal[0], Number.isFinite(goal[1]) ? goal[1] : NaN, goal[2]];
    const direct = { goal: [goal[0], goal[2]], jump: false };
    const far = Math.hypot(goal[0] - pos[0], goal[2] - pos[2]);
    if (far < DIRECT && clear(b, pos, g3, o)) { r.way = null; r.direct = true; return direct; }
    if (!nav || !nav.done) return direct;
    const maxDrop = Number.isFinite(o.maxDrop) ? o.maxDrop : Infinity;
    const moved = !r.goal || Math.hypot(r.goal[0] - goal[0], r.goal[2] - goal[2]) > GOAL_MOVED;
    let stray = true;
    if (r.way) for (let i = Math.max(0, r.at - 1); i < Math.min(r.way.length, r.at + 3); i++) if (Math.hypot(r.way[i].x - pos[0], r.way[i].z - pos[2]) < STRAY) stray = false;
    // (bots over both cores: a goal that moves, or no way found, looked for
    // again at most each REFIND_MS, the bots' thinking, not every frame)
    const due = now - r.foundAt >= REFIND_MS;
    if (((!r.way || moved) && due) || stray || maxDrop !== r.maxDrop || now - r.foundAt >= REPATH_MS) {
      const to = Number.isFinite(g3[1]) ? g3 : [goal[0], pos[1], goal[2]];
      r.way = find(nav, pos, to, maxDrop, o.budget || 20000, weigh(o));
      r.at = 1; r.goal = to; r.foundAt = now; r.maxDrop = maxDrop; r.direct = false;
      if (!r.way || r.way.length < 2) { r.way = null; return direct; }
    }
    if (!r.way) return direct; // (none found lately, not yet due again)
    const w = r.way;
    // on to the waypoint ahead nearest it (on its level), past what it has reached
    let near = r.at, nd = Infinity;
    for (let q = r.at; q < Math.min(w.length, r.at + LOOK); q++) {
      if (q > r.at && (w[q].kind !== "walk" || Math.abs(w[q].y - w[q - 1].y) > 0.1)) break; // (never past a jump, a drop or a step up it has not made)
      const dq = Math.hypot(w[q].x - pos[0], w[q].z - pos[2]);
      if (dq < nd && Math.abs(w[q].y - pos[1]) <= o.step + 0.1) { nd = dq; near = q; }
    }
    r.at = Math.max(r.at, Math.min(near, w.length - 1));
    // (closely, where the way next goes up or down: a stair's foot, a ledge)
    const arrive = (q) => (q + 1 < w.length && (Math.abs(w[q + 1].y - w[q].y) > 0.1 || w[q + 1].kind !== "walk") ? ARRIVE_TIGHT : ARRIVE);
    while (r.at < w.length - 1 && Math.hypot(w[r.at].x - pos[0], w[r.at].z - pos[2]) < arrive(r.at) && Math.abs(w[r.at].y - pos[1]) <= o.step + 0.1) r.at++;
    // the next jump: at its edge, it jumps
    const next = w[r.at];
    if (next.kind === "jump") {
      const edge = Math.hypot(next.x - pos[0], next.z - pos[2]);
      return { goal: [next.x, next.z], jump: edge < EDGE && pos[1] < next.y - o.step, routed: true };
    }
    // the farthest waypoint ahead it walks straight to, on its level
    let k = r.at;
    for (let q = r.at + 1; q < Math.min(w.length, r.at + LOOK); q++) {
      if (w[q].kind !== "walk") break;
      if (!clear(b, pos, [w[q].x, w[q].y, w[q].z], o, o.hull)) break;
      k = q;
    }
    // the last waypoint is the goal itself (where on its cell it is)
    const last = k === w.length - 1;
    return { goal: last ? [goal[0], goal[2]] : [w[k].x, w[k].z], jump: false, routed: true };
  }

  // ---- the walker's feet ----
  function stepBody(s, b, from, dt, jump, opts) {
    const o = opt(opts), Pl = P(), p = s.pos, H = o.height;
    // (hazards, slice 2) in water: Water.body's rule, as Move's
    const wet = o.water ? o.water(from) : null;
    if (wet && wet.depth > 0) { s.shove = null; return wade(s, b, from, dt, jump, o, wet); } // (solid bodies, slice 2: water takes a shove)
    s.swim = false;
    const up = s.air ? 0 : o.step;
    // (hazards) on ice the step is held to what the feet's hold can change
    const M = window.Move;
    // (weather, slice 3) in snow, as Move's: loose snow shortens the step, packed snow slips
    const sn = !s.air && o.snow ? o.snow(from) : null;
    if (sn && sn.drag < 1) { p[0] = from[0] + (p[0] - from[0]) * Math.max(0, sn.drag); p[2] = from[2] + (p[2] - from[2]) * Math.max(0, sn.drag); }
    const hold = !s.air && M && Pl.footing ? M.grip(Pl.footing(b, from, o.hull), o.wet ? o.wet(from) : 0, sn ? sn.packed : 0, o.slick ? o.slick(from) : 0) : 1; // (weather, slice 2: and wet ground; slice 7: and oil)
    if (hold < 1 && dt > 0) {
      const want = [(p[0] - from[0]) / dt, (p[2] - from[2]) / dt], v = s.slide || want;
      const most = M.C.sv_accelerate * M.C.sv_maxspeed * hold * dt;
      const dv = [want[0] - v[0], want[1] - v[1]], n = Math.hypot(dv[0], dv[1]);
      const k = n > most ? most / n : 1;
      p[0] = from[0] + (v[0] + dv[0] * k) * dt;
      p[2] = from[2] + (v[1] + dv[1] * k) * dt;
    }
    // (weather, slice 4) a strong gust's nudge (Gale.nudge, o.nudge(from)), as Move's
    const nd = o.nudge ? o.nudge(from) : null;
    if (nd && dt > 0) { p[0] += nd[0] * dt; p[2] += nd[1] * dt; }
    // (solid bodies, slice 2) a blow's shove (Move.shoveStep, as Move's):
    // carried with the step, held by the place as the step is
    const sh = M && dt > 0 ? M.shoveStep(s, dt, hold, !!s.air) : null;
    if (sh) { p[0] += sh[0]; p[2] += sh[1]; }
    const fitsAt = (x, z, y) => !Pl.hits(b, [x, y + up, z], H - up, o.hull);
    if (!fitsAt(from[0], from[2], from[1])) {
      // (already in something, a stance kept from before: it walks out as it likes)
    } else if (!fitsAt(p[0], p[2], from[1])) {
      if (fitsAt(p[0], from[2], from[1])) p[2] = from[2];
      else if (fitsAt(from[0], p[2], from[1])) p[0] = from[0];
      else { p[0] = from[0]; p[2] = from[2]; }
    }
    // the highest top under its hull, no higher than `reach` above its feet
    const groundUnder = (y, reach) => {
      let g = null;
      for (const [dx, dz] of [[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const t = Pl.groundAt(b, p[0] + dx * (o.hull - 0.01), p[2] + dz * (o.hull - 0.01), y + reach);
        if (t !== null && (g === null || t > g)) g = t;
      }
      return g;
    };
    // (a wall that stopped the step stops the shove that way)
    if (sh && s.shove) { if (p[0] === from[0]) s.shove[0] = 0; if (p[2] === from[2]) s.shove[1] = 0; }
    // (its slide is its own step's: the shove is not carried twice)
    if (dt > 0) s.slide = [(p[0] - from[0] - (sh ? sh[0] : 0)) / dt, (p[2] - from[2] - (sh ? sh[1] : 0)) / dt];
    if (jump && !s.air) { s.air = true; s.vy = o.jumpSpeed; }
    if (!s.air) {
      let ground = groundUnder(from[1], o.step);
      if (ground === null) ground = from[1];
      if (ground >= from[1] - 1e-6) { p[1] = ground; s.vy = 0; return p; }
      s.air = true; s.vy = 0;
    }
    s.vy -= o.gravity * dt;
    let y = from[1] + s.vy * dt;
    // its head meets something rising: it stops rising
    if (s.vy > 0 && Pl.hits(b, [p[0], y, p[2]], H, o.hull)) { s.vy = 0; y = from[1]; }
    const ground = groundUnder(Math.max(from[1], y), 0);
    if (s.vy <= 0 && ground !== null && y <= ground + 1e-6) { y = ground; s.vy = 0; s.air = false; }
    p[1] = y;
    return p;
  }

  // (hazards, slice 2) The walker's feet in water (`wet`: Water.body's
  // for its feet at `from`), by Move's water rule: wading, its step × the
  // wade, no jump past the waist; afloat, its step held to the swim's
  // speed, its feet drawn to the float's place, no gravity, hauled out
  // onto a bank a step over the water; sinking, its fall held to the
  // sink; the current carrying it. s.swim while afloat (s.air false: a
  // fall into the water lands there, for Fall).
  function wade(s, b, from, dt, jump, o, wet) {
    const Pl = P(), p = s.pos, H = o.height;
    const dx = p[0] - from[0], dz = p[2] - from[2], sp = dt > 0 ? Math.hypot(dx, dz) / dt : 0;
    const k = wet.afloat ? (sp > wet.swim ? wet.swim / sp : 1) : wet.wade;
    p[0] = from[0] + dx * k + wet.flow[0] * dt;
    p[2] = from[2] + dz * k + wet.flow[1] * dt;
    s.slide = null;
    const up = wet.afloat ? Math.max(o.step, wet.level + o.step - from[1]) : s.air ? 0 : o.step;
    const fitsAt = (x, z, y) => !Pl.hits(b, [x, y + up, z], H - up, o.hull);
    if (fitsAt(from[0], from[2], from[1]) && !fitsAt(p[0], p[2], from[1])) {
      if (fitsAt(p[0], from[2], from[1])) p[2] = from[2];
      else if (fitsAt(from[0], p[2], from[1])) p[0] = from[0];
      else { p[0] = from[0]; p[2] = from[2]; }
    }
    let g = null;
    for (const [ex, ez] of [[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const t = Pl.groundAt(b, p[0] + ex * (o.hull - 0.01), p[2] + ez * (o.hull - 0.01), from[1] + up);
      if (t !== null && (g === null || t > g)) g = t;
    }
    if (wet.afloat) {
      const vy = Math.max(-wet.sink, Math.min(1.5, (wet.floatY - from[1]) * 4));
      let y = from[1] + vy * dt;
      s.air = false;
      s.vy = 0;
      if (g !== null && g >= y - 1e-6) { y = g; s.swim = false; } else s.swim = true;
      p[1] = y;
      return p;
    }
    s.swim = false;
    if (jump && !s.air && wet.depth < 1) { s.air = true; s.vy = o.jumpSpeed * wet.wade; }
    if (!s.air) {
      const ground = g === null ? from[1] : g;
      // (a step down, as Move's wading feet: they follow it)
      const low = g !== null && g < from[1] - 1e-6 && from[1] - g <= o.step + 1e-6;
      if (low || (ground >= from[1] - 1e-6 && ground <= from[1] + o.step + 1e-6)) { p[1] = ground; s.vy = 0; return p; }
      s.air = true;
      s.vy = 0;
    }
    s.vy = Math.max(-wet.sink, s.vy - o.gravity * dt);
    let y = from[1] + s.vy * dt;
    if (s.vy > 0 && Pl.hits(b, [p[0], y, p[2]], H, o.hull)) { s.vy = 0; y = from[1]; }
    let under = null;
    for (const [ex, ez] of [[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const t = Pl.groundAt(b, p[0] + ex * (o.hull - 0.01), p[2] + ez * (o.hull - 0.01), Math.max(from[1], y));
      if (t !== null && (under === null || t > under)) under = t;
    }
    if (s.vy <= 0 && under !== null && y <= under + 1e-6) { y = under; s.vy = 0; s.air = false; }
    p[1] = y;
    return p;
  }

  // ---- seen and hidden ----
  function covered(b, eye, at) {
    for (const h of [1.3, 1.65]) {
      const c = [at[0], at[1] + h, at[2]];
      if (!P().segment(b, eye, c)) return false;
    }
    return true;
  }
  // ---- the clone's choices on the place (its knobs: knobs()) ----
  // clone.nav (on), clone.high_mm (how far above you a place is high
  // ground), clone.losing_pm (how much less blood than you it has when it
  // counts itself losing), clone.cover_ms (how long it keeps behind cover
  // from your bow before it moves on to the next)
  const knobs = (values) => {
    const v = (k, d) => (values && Number.isFinite(values[k]) ? values[k] / 1000 : d);
    return { on: v("clone.nav", 1) > 0, highM: v("clone.high_mm", 1500) / 1000, losingPm: v("clone.losing_pm", 150), coverMs: v("clone.cover_ms", 1500) };
  };
  // How far it lets itself drop (m): what its legs take unhurt (safeDrop),
  // unless it flees or you are below it and it is losing (by its blood
  // against yours: `losingPm` less): then any drop.
  function maxDrop({ giveMm, legs, fleeing, below, mine, yours }, k = knobs()) {
    const losing = Number.isFinite(mine) && Number.isFinite(yours) && mine < yours - k.losingPm;
    return fleeing || (below && losing) ? Infinity : safeDrop(giveMm, legs);
  }
  // With a bow: the high ground. The place within `maxCost` m of way that
  // is at least highM above you, sees you (your chest from its eye), and
  // is between `near` and `far` from you; the higher, the nearer by its
  // way and the nearer the middle of its range, the better. null for none.
  function highGround(nav, me, you, { near = 5, far = 18, maxCost = 35, maxDrop: md = Infinity } = {}, k = knobs()) {
    const mid = (near + far) / 2, eyeYou = [you[0], you[1] + 1.4, you[2]];
    return spot(nav, me, maxCost, md, (n, g) => {
      const d = Math.hypot(n.x - you[0], n.z - you[2]), up = n.y - you[1];
      if (up < k.highM || d < near || d > far) return -Infinity;
      if (P().segment(nav.b, [n.x, n.y + 1.5, n.z], eyeYou)) return -Infinity;
      return up - 0.15 * g - 0.1 * Math.abs(d - mid);
    });
  }
  // Against your bow: the next cover. A place within `maxCost` m of way
  // that your eye does not see, at least `gain` m nearer you than it is;
  // the nearer you and the shorter its way, the better. null for none.
  function nextCover(nav, me, you, { maxCost = 10, gain = 1.5, maxDrop: md = Infinity } = {}) {
    const eye = [you[0], you[1] + 1.6, you[2]], dNow = Math.hypot(me[0] - you[0], me[2] - you[2]);
    return spot(nav, me, maxCost, md, (n, g) => {
      const d = Math.hypot(n.x - you[0], n.z - you[2]);
      if (d > dNow - gain || d < 2) return -Infinity;
      if (!covered(nav.b, eye, [n.x, n.y, n.z])) return -Infinity;
      return -d - 0.3 * g;
    });
  }
  const safeDrop = (giveMm, legs) => Math.max(0, ((Number.isFinite(giveMm) ? giveMm : 2400) / 1000) * (Math.max(0, Math.min(2, legs)) / 2) - SAFE_PAD);

  return { CELL, LEVELS, DIRECT, REPATH_MS, DEFAULTS, create, grow, build, touch, nodeAt, nodeXYZ, find, spot, clear, router, route, stepBody, covered, safeDrop, knobs, maxDrop, highGround, nextCover };
})();
