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
  const LEVELS = 10; // places one above another in a column, at most (Shellshock's keep: nine)
  const REPATH_MS = 500; // ms: its way found again at most this often
  const STRAY = 1.5; // m off its way before it finds it again at once
  const REFIND_MS = 100; // ms: (bots over both cores) a moved goal's way found again at most this often
  const GOAL_MOVED = 1; // m the goal moves before its way is found again at once
  const ARRIVE = 0.35; // m from a waypoint (level) it counts as there
  const ARRIVE_TIGHT = 0.12; // the same where its way next goes up or down
  const LOOK = 8; // waypoints ahead it heads straight for when it can
  const EDGE = 0.75; // m from a jump's edge it jumps
  const DIRECT = 12; // m: a goal nearer than this on one clear level is walked straight to
  const DIRECT_UP = 2; // m up or down from it such a goal lies at most (not one on another storey)
  const LINE_HULL = 0.2; // m: the hull a straight walk is tried with (Clone.step slides along the rest)
  const SAFE_PAD = 0.2; // m under the legs' give it keeps to
  const EDGE_LOOK = 2, EDGE_STEP = 0.25; // (2026-12-21) m looked ahead for a deadly drop on a straight walk with no way, and the steps
  const LETHAL_M = 15; // m of drop deadly when `fall.lethal_mm` is not given
  // (the map's own numbers, its costs and the straight walk's: crates/core/src/nav.rs)
  const DEFAULTS = Object.freeze({ hull: 0.4, height: 1.8, step: 0.3, jump: 1.1, gravity: 27.5, jumpSpeed: Math.sqrt(2 * 27.5 * 1.2) });

  const P = () => window.Place;
  const opt = (o) => ({ ...DEFAULTS, ...(o || {}) });

  // ---- the map, the way, walking straight: the shared Rust core's ----
  // (Rust core, slice 1: crates/core/src/nav.rs, line for line what was
  // here; Core runs it as WebAssembly. The map lives in the core: `nav.h`.)
  const C = () => window.Core;
  function create(b, opts) {
    const o = opt(opts), h = C().navNew(b, o);
    const nav = { b, o, h, done: false };
    if (C().freed) C().freed.register(nav, ["nav_free", h]);
    return nav;
  }
  // Build what is to be built for about `ms`: first every dirty column's
  // places, then their links (and their neighbours', whose links reach them).
  function grow(nav, ms = Infinity) {
    if (nav.done) return true;
    nav.done = C().navGrow(nav.h, nav.b, ms);
    return nav.done;
  }
  const build = (b, opts) => { const nav = create(b, opts); grow(nav); return nav; };
  // a box (m) to build again: its columns' places, and one column round
  // them their links
  function touch(nav, x0, z0, x1, z1) {
    C().navTouch(nav.h, x0, z0, x1, z1);
    nav.done = false;
  }
  // the node a body at p stands on (−1 none), and where a node is
  const nodeAt = (nav, p) => C().navNodeAt(nav.h, p);
  const nodeXYZ = (nav, node) => C().navNodeXYZ(nav.h, node);
  // every place on the map
  const nodes = (nav) => C().navNodes(nav.h);
  // its digest: two maps alike digest alike
  const digest = (nav) => C().navDigest(nav.h);

  // ---- the way ----
  function find(nav, a, c, maxDrop = Infinity, budget = 20000, danger = null) {
    if (!nav.done) return null;
    return C().navFind(nav.h, a, c, maxDrop, budget, danger);
  }
  function spot(nav, a, maxCost, maxDrop, score, budget = 12000, danger = null) {
    if (!nav.done) return null;
    const r = C().navReachable(nav.h, a, maxCost, maxDrop, budget, danger);
    if (!r) return null;
    let best = null;
    for (let i = 0; i < r.length; i += 4) {
      const x = r[i], y = r[i + 1], z = r[i + 2], g = r[i + 3], sc = score({ x, y, z }, g);
      if (sc > -Infinity && (!best || sc > best.score)) best = { x, y, z, cost: g, score: sc };
    }
    return best;
  }

  // ---- walking straight ----
  function clear(b, a, c, opts, hull = LINE_HULL) {
    const o = opt(opts);
    return C().navClear(b, a, c, o.step, o.height, hull, typeof o.danger === "function" ? o.danger : null, typeof o.footing === "function" ? o.footing : null);
  }

  // ---- the walker's goal this frame ----
  const router = () => ({ way: null, at: 0, goal: null, foundAt: -Infinity, maxDrop: Infinity, direct: true });
  // (weather, slice 8) what a way weighs a metre: the danger and the footing together
  function weigh(o) {
    const d = typeof o.danger === "function" ? o.danger : null, f = typeof o.footing === "function" ? o.footing : null;
    return d && f ? (x, y, z) => d(x, y, z) + f(x, y, z) : d || f;
  }
  // (2026-12-21, Shellshock's wheel) Whether a straight walk from `pos`
  // toward `goal` (x, z) meets, within EDGE_LOOK m, a drop of more than
  // `most` m or nothing under it at all. A wall on the way stops the look.
  // crates/bots pose.rs's deadly_ahead.
  function deadlyAhead(b, pos, goal, step, most) {
    if (!b) return false;
    const dx = goal[0] - pos[0], dz = goal[2] - pos[2], len = Math.hypot(dx, dz);
    if (!(len > 1e-6)) return false;
    let y = pos[1];
    for (let d = EDGE_STEP; d <= Math.min(EDGE_LOOK, len) + 1e-9; d += EDGE_STEP) {
      const x = pos[0] + (dx / len) * d, z = pos[2] + (dz / len) * d;
      if (P().hits(b, [x, y + step, z], 1.2, 0.12)) return false;
      const g = P().groundAt(b, x, z, y, step);
      if (g === null || g === undefined || y - g > most) return true;
      y = g;
    }
    return false;
  }
  function route(r, nav, pos, goal, opts, now) {
    if (!goal) { r.way = null; return { goal: null, jump: false }; }
    const o = opt(opts), b = nav ? nav.b : P().current();
    const g3 = [goal[0], Number.isFinite(goal[1]) ? goal[1] : NaN, goal[2]];
    // (2026-12-21) with no way found it walks straight at its goal: not off
    // a deadly drop (Shellshock's bots walked off the wheel's edge)
    const direct = { goal: deadlyAhead(b, pos, goal, o.step, Number.isFinite(o.lethalM) && o.lethalM > 0 ? o.lethalM : LETHAL_M) ? null : [goal[0], goal[2]], jump: false };
    const far = Math.hypot(goal[0] - pos[0], goal[2] - pos[2]);
    if (far < DIRECT && !(Math.abs(g3[1] - pos[1]) > DIRECT_UP) && clear(b, pos, g3, o)) { r.way = null; r.direct = true; return direct; }
    if (!nav || !nav.done) return direct;
    const maxDrop = Number.isFinite(o.maxDrop) ? o.maxDrop : Infinity;
    const moved = !r.goal || Math.hypot(r.goal[0] - goal[0], r.goal[2] - goal[2]) > GOAL_MOVED;
    // (with no way there is none to stray from: looked for again as it falls
    // due, not every frame)
    let stray = !!r.way;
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
  // (Rust core, slice 2: the step itself is the core's, crates/core/src/
  // walk.rs, line for line what was here, water's `wade` with it. What the
  // feet stand in is asked here first, at `from`, as it was: the water, the
  // snow, the hold (Move.grip of the footing, the wet, the packed snow, the
  // oil), a gust's nudge; and Move's numbers.)
  function stepBody(s, b, from, dt, jump, opts) {
    const o = opt(opts), Pl = P(), M = window.Move;
    const wet = o.water ? o.water(from) : null, inWater = !!(wet && wet.depth > 0);
    const sn = !inWater && !s.air && o.snow ? o.snow(from) : null;
    const hold = inWater ? 1 : !s.air && M && Pl.footing ? M.grip(Pl.footing(b, from, o.hull), o.wet ? o.wet(from) : 0, sn ? sn.packed : 0, o.slick ? o.slick(from) : 0) : 1;
    const nd = !inWater && o.nudge ? o.nudge(from) : null;
    const io = C().walkIO(), p = s.pos;
    io[0] = p[0]; io[1] = p[1]; io[2] = p[2]; io[3] = s.vy; io[4] = s.air ? 1 : 0; io[5] = s.swim ? 1 : 0;
    io[6] = s.slide ? 1 : 0; io[7] = s.slide ? s.slide[0] : 0; io[8] = s.slide ? s.slide[1] : 0;
    io[9] = s.shove ? 1 : 0; io[10] = s.shove ? s.shove[0] : 0; io[11] = s.shove ? s.shove[1] : 0;
    io[12] = from[0]; io[13] = from[1]; io[14] = from[2];
    io[15] = o.hull; io[16] = o.height; io[17] = o.step; io[18] = o.gravity; io[19] = o.jumpSpeed;
    io[20] = inWater ? 1 : 0;
    if (inWater) { io[21] = wet.depth; io[22] = wet.afloat ? 1 : 0; io[23] = wet.wade; io[24] = wet.swim; io[25] = wet.flow[0]; io[26] = wet.flow[1]; io[27] = wet.level; io[28] = wet.floatY; io[29] = wet.sink; }
    io[30] = sn ? 1 : 0; io[31] = sn ? sn.drag : 0; io[32] = hold;
    io[33] = nd ? 1 : 0; io[34] = nd ? nd[0] : 0; io[35] = nd ? nd[1] : 0;
    io[36] = M ? 1 : 0; io[37] = M ? M.C.sv_accelerate : 0; io[38] = M ? M.C.sv_maxspeed : 0; io[39] = M ? M.C.PUSH_DRAG : 0;
    C().walkStep(b, dt, !!jump);
    const r = C().walkIO();
    p[0] = r[0]; p[1] = r[1]; p[2] = r[2];
    s.vy = r[3]; s.air = r[4] !== 0; s.swim = r[5] !== 0;
    s.slide = r[6] ? [r[7], r[8]] : null;
    s.shove = r[9] ? [r[10], r[11]] : null;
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
  function maxDrop({ giveMm, legs, fleeing, below, mine, yours, lethalM }, k = knobs()) {
    const losing = Number.isFinite(mine) && Number.isFinite(yours) && mine < yours - k.losingPm;
    // (2026-12-21) fleeing, never a deadly drop (`fall.lethal_mm`)
    const lethal = Number.isFinite(lethalM) && lethalM > 0 ? lethalM : LETHAL_M;
    return fleeing || (below && losing) ? lethal - SAFE_PAD : safeDrop(giveMm, legs);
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

  return { CELL, LEVELS, DIRECT, REPATH_MS, DEFAULTS, create, grow, build, touch, nodeAt, nodeXYZ, nodes, digest, find, spot, clear, router, route, stepBody, covered, safeDrop, knobs, maxDrop, highGround, nextCover };
})();
