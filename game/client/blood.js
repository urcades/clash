// Blood in the air: the server's wounds bleed drops here. A drop is a small
// short-lived red cube (half a body voxel), launched from its wound along
// the wound's outward direction, falling, and landing on the floor, a wall
// or a body; each landing is queued for the painter (`takeLandings`).
// Drops exist only in the browser.
//
// A wound's output (`rate`) starts at its class and size and falls with
// its age: on a body to a slow drip that goes on, on a piece to nothing.
// Blood, slice 1: a body's wound that carries its drain bleeds by it
// instead (`drained`), steady while it drains, in pulses from an artery,
// nothing once closed, and nothing from an inner wound.
// Spurts and sprays pulse at 1.2 Hz, in how many drops leave and how fast,
// from full down to PULSE_LOW of it, so a severed neck comes in gushes.
// A fresh spurt or spray (first seen by this browser, not at connect) also
// bursts: for its first BURST_MS (250 ms) its rate is multiplied by BURST
// (3), falling linearly to 1.
// The class sets the speed and spread: a neck (spray) throws drops far, an
// upper arm (spurt) a short stream, a hand (drip) lets them fall. As a
// wound's pressure fades its drops slow toward a drip's speed, so an old
// spray drips rather than flinging single drops a few metres.
//
// A wound's age is the browser's: from when this browser first saw it.
// Wounds in the first `wounds` frame after connecting are old (already at
// their floor); a wound whose `at_ms` changes with a larger size was
// merged with a new cut and starts again. The server's clock is not
// compared with the browser's.
//
// Creatures, slice 2: a wound of a body that oozes (the undead: `oozeOf`,
// Blood.emit's last argument, gives its share of a man's, 0..1) leaves
// that share of the drops, never in pulses and never thrown as a spurt or
// spray (its pump is dead), each drop the darkest shade (DARK_SHADE); its
// landings carry `from`, the body they came from, so the painter can lay
// them dark.
//
// Random choices come from a seeded generator kept in the state, so a run
// is reproducible (`create({ seed })`).
window.Blood = (() => {
  const PEAK = [6, 40, 120]; // drops per second at full size, by class: drip, spurt, spray
  const FULL_SIZE = 12; // voxels: a wound this big or bigger bleeds at its full peak
  const SPEED = [0.4, 3.2, 6.5]; // m/s at launch, by class (× the pulse)
  const SPREAD = [10, 14, 28].map((d) => (d * Math.PI) / 180); // half-angle of the cone, by class
  const PULSE_HZ = 1.2, PULSE_LOW = 0.2;
  const BURST = 3, BURST_MS = 250; // a fresh spurt or spray: its rate × BURST, falling linearly to 1 over BURST_MS
  const JITTER = 0.15; // each drop's speed is ±this share off
  const LIFE = 3; // seconds: a drop that has not landed by then is gone
  const OWN_BODY_S = 0.06; // a drop does not land on the body it came from this soon
  const GRAVITY = 9.81;
  const MAX_DT = 0.1;
  // queued for the painter; past it the oldest go. Worst case between two
  // paints: every live drop (max_drops 3000) lands in one 100 ms frame, plus
  // the frames the painter may skip; 6000 holds two such frames.
  const MAX_LANDINGS = 6000;
  const SHADES = 4;
  const DARK_SHADE = 3; // (creatures, slice 2) the darkest red: an oozing wound's drops
  const OIL_SHADE = 4; // (creatures, slice 4) oil: an automaton's drops, near black (render.js)
  const FIRST_LOOSE = 1000; // body ids from here are pieces
  // the arena, as drops meet it: the place's blocks (Place, the arena,
  // slice 1); paint cells of CELL_MM: the floor's (any top's: one cell for
  // the column) and the field's four walls' (along −CELLS..CELLS−1, up
  // 0..WALL_CELLS−1), as Paint keeps them
  const CELL_MM = 20, CELLS = 1600, WALL_CELLS = 300;
  // drops one wound may leave in one frame: a fresh neck spray at its peak is
  // 120 × rate 3 × burst 3 = 1080 drops/s, 108 in a 100 ms frame (MAX_DT)
  const MAX_PER_FRAME = 128;

  // The knobs, in natural units, at the server's defaults (`blood.*`
  // tuning values are thousandths of these). `min_rate`: drops per second a
  // fresh wound leaves at its peak however small it is.
  // (Bodies, slice 3, read by Paint: Paint.KNOBS) how fast a run goes down
  // a face (ms a cell), how long an underside hangs before it drips, when
  // blood turns tacky and dry (s), and how often water washes a level off.
  const knobs = () => ({ rate: 3, fade_ms: 14000, piece_dry_ms: 4000, drip: 5, max_drops: 3000, min_rate: 10, run_ms: 120, hang_ms: 1500, tacky_s: 60, dry_s: 300, wash_ms: 2000 });

  // A small seeded generator (mulberry32): a function returning [0, 1).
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

  // Drops are kept packed in arrays (the first `count` live): position,
  // velocity (m/s), age (s), the body they came from and a shade.
  function create(opts = {}) {
    return {
      random: generator(opts.seed ?? 1),
      wounds: new Map(), // key → { w (the decoded wound), seenMs (−Infinity: old), acc (drops owed) }
      gone: new Map(), // lineage → seenMs of wounds gone since the last frame (`wounds`)
      connected: false,
      count: 0, capacity: 0, next: 0, // next: the slot replaced next at the cap
      pos: new Float32Array(0), vel: new Float32Array(0), age: new Float32Array(0),
      from: new Int32Array(0), shade: new Uint8Array(0),
      landings: [],
    };
  }

  // The pulse of a spurt or spray at `ageS` seconds: 0.2 to 1.
  const pulse = (ageS) => PULSE_LOW + (1 - PULSE_LOW) * Math.max(0, Math.sin(2 * Math.PI * PULSE_HZ * ageS));

  // How hard a wound still bleeds, 1 when new to 0: on a body it fades
  // with `fade_ms`; on a piece it also runs dry over `piece_dry_ms`.
  function pressure(ageMs, onPiece, k) {
    if (!Number.isFinite(ageMs)) return 0;
    const fade = Math.exp(-Math.max(0, ageMs) / Math.max(1, k.fade_ms));
    return onPiece ? fade * Math.max(0, 1 - ageMs / Math.max(1, k.piece_dry_ms)) : fade;
  }

  // The burst of a fresh spurt or spray at `ageMs`: BURST falling linearly
  // to 1 over BURST_MS; 1 for a drip, an old wound (Infinity) and any wound
  // past BURST_MS. `emit` multiplies the wound's rate by it.
  const burst = (ageMs, cls) => (cls > 0 && Number.isFinite(ageMs) && ageMs < BURST_MS ? 1 + (BURST - 1) * (1 - Math.max(0, ageMs) / BURST_MS) : 1);

  // Blood, slice 1: a body's wound that carries its real drain (`w.drain`,
  // µl/s, from the server) leaves drops by it, not by a fade: DRAIN_BASE
  // and DRAIN_PER_ML a second for each ml/s, up to the spray's peak; an
  // opened artery comes in pulses; a closed wound (drain 0) stops.
  const DRAIN_BASE = 3, DRAIN_PER_ML = 0.6;
  function drained(w, ageMs, k, ooze) {
    if (!(w.drain > 0)) return 0;
    const r = Math.min(PEAK[2], DRAIN_BASE + DRAIN_PER_ML * (w.drain / 1000)) * k.rate;
    // (creatures, slice 2: an oozing wound, its share and no pulse)
    if (ooze !== null && ooze !== undefined) return r * ooze;
    return w.artery && Number.isFinite(ageMs) ? r * pulse(ageMs / 1000) : r;
  }

  // A corpse (a fighter's body laid down as a piece when it comes back) runs
  // out by what its wounds drained, falling to nothing over CORPSE_DRY_MS,
  // with no pulse: a cut-off part's few seconds (`piece_dry_ms`) were spent
  // before it was laid, and it left no pool.
  const CORPSE_DRY_MS = 30000;
  function corpseRate(w, ageMs, k) {
    if (w.inner) return 0;
    return drained({ drain: w.drain, artery: false }, ageMs, k, null) * pressure(ageMs, true, k);
  }

  // Drops per second from wound `w` at `ageMs` (Infinity: an old wound);
  // `ooze` (creatures, slice 2): its body's share of a man's, or null.
  function rate(w, ageMs, onPiece, k, ooze = null) {
    // (an inner wound bleeds under the skin: no drops)
    if (!onPiece && w.inner) return 0;
    if (!onPiece && Number.isFinite(w.drain)) return drained(w, ageMs, k, ooze);
    if (ooze !== null) {
      // (an oozing piece: a drip's fade, its share, never under the drip floor's share)
      const p = pressure(ageMs, onPiece, k);
      const r = Math.max(k.min_rate ?? 0, PEAK[0] * Math.min(1, w.size / FULL_SIZE) * k.rate) * p * ooze;
      return onPiece ? r : Math.max(k.drip * ooze, r);
    }
    const cls = Math.max(0, Math.min(2, w.cls | 0));
    const peak = Math.max(k.min_rate ?? 0, PEAK[cls] * Math.min(1, w.size / FULL_SIZE) * k.rate);
    const p = pressure(ageMs, onPiece, k);
    const r = p === 0 ? 0 : peak * p * (cls > 0 ? pulse(ageMs / 1000) : 1);
    return onPiece ? r : Math.max(k.drip, r);
  }

  // Takes the server's wounds (Net's map: key → wound), seen at `nowMs`
  // (the browser's clock). Wounds gone from the map bleed no more; drops
  // already in the air, and landings not yet painted, are kept.
  //
  // A wound that only moved to another body (stage 3E: the dead clone's,
  // copied to its corpse with the same seq, part, cell and time) keeps the
  // age it had: it does not bleed afresh or burst again. Wounds gone here
  // or by `dropBody` are remembered for the next frame to find them.
  const lineage = (w) => `${w.seq}|${w.part}|${w.cell}|${w.atMs}`;
  function wounds(state, map, nowMs) {
    const first = !state.connected;
    state.connected = true;
    const gone = state.gone;
    state.gone = new Map();
    for (const [key, rec] of state.wounds) {
      if (map.has(key)) continue;
      gone.set(lineage(rec.w), rec.seenMs);
      state.wounds.delete(key);
    }
    for (const [key, w] of map) {
      const had = state.wounds.get(key);
      const seen = gone.get(lineage(w));
      if (!had) state.wounds.set(key, { w, seenMs: first ? -Infinity : seen !== undefined ? seen : nowMs, acc: 0 });
      else {
        if (w.atMs !== had.w.atMs && w.size > had.w.size) had.seenMs = nowMs; // merged with a new cut
        had.w = w;
      }
    }
  }

  // The next `wounds` frame is a connect's: its wounds are old.
  function disconnected(state) {
    state.connected = false;
  }

  // No wounds, no drops in the air and none waiting to be painted (a
  // reset, at once).
  function clear(state) {
    state.wounds.clear();
    state.gone.clear();
    state.count = 0;
    state.next = 0;
    state.landings.length = 0;
  }

  // Body `body`'s wounds, the drops in the air that came from it and its
  // landings not yet painted, gone (it was made anew).
  function dropBody(state, body) {
    for (const [key, rec] of state.wounds) {
      if (rec.w.body !== body) continue;
      state.gone.set(lineage(rec.w), rec.seenMs); // (its corpse may carry it on)
      state.wounds.delete(key);
    }
    for (let i = state.count - 1; i >= 0; i--) if (state.from[i] === body) remove(state, i);
    if (state.next >= state.count) state.next = 0;
    state.landings = state.landings.filter((l) => l.body !== body);
  }

  // How old (ms) wound `key` is at `nowMs`: Infinity if it was there at
  // connect, null if there is no such wound.
  function ageOf(state, key, nowMs) {
    const rec = state.wounds.get(key);
    return rec ? (rec.seenMs === -Infinity ? Infinity : nowMs - rec.seenMs) : null;
  }

  // Room for one more drop: its index. Past the cap a live drop is
  // replaced, the slots taken in turn (a ring: roughly the oldest, as drops
  // that land leave gaps filled from the end).
  function slot(state, cap) {
    if (state.count < cap) {
      if (state.count === state.capacity) grow(state, Math.min(cap, Math.max(64, 2 * state.capacity)));
      return state.count++;
    }
    if (state.next >= state.count) state.next = 0;
    return state.next++;
  }
  function grow(state, n) {
    const copy = (a, k) => { const b = new a.constructor(k * n); b.set(a.subarray(0, k * state.count)); return b; };
    state.pos = copy(state.pos, 3);
    state.vel = copy(state.vel, 3);
    state.age = copy(state.age, 1);
    state.from = copy(state.from, 1);
    state.shade = copy(state.shade, 1);
    state.capacity = n;
  }
  function remove(state, i) {
    const j = --state.count;
    if (i === j) return;
    for (let k = 0; k < 3; k++) { state.pos[3 * i + k] = state.pos[3 * j + k]; state.vel[3 * i + k] = state.vel[3 * j + k]; }
    state.age[i] = state.age[j];
    state.from[i] = state.from[j];
    state.shade[i] = state.shade[j];
  }

  // Emits this frame's drops (`dt` seconds ending at `nowMs`). For each
  // wound, `placeWound(w)` gives where it is now: { p (world, its surface),
  // d (world unit direction out), v (the body's velocity there) }, or null
  // when its body is not drawn (it then bleeds nothing, and owes nothing).
  // `k`: the knobs. Each drop leaves at a random moment within the frame.
  // `oozeOf(body)` (optional; creatures, slice 2): an oozing body's share
  // of a man's drops (0..1), or null for one that bleeds as a man does.
  // `oilOf(body)` (optional; creatures, slice 4): whether its drops are
  // oil (OIL_SHADE), thrown as blood is.
  // `corpseOf(body)` (optional): whether a piece is a corpse (corpseRate).
  function emit(state, dt, nowMs, placeWound, knobs, oozeOf, oilOf, corpseOf) {
    const corpseKnobs = { ...knobs, piece_dry_ms: CORPSE_DRY_MS };
    dt = Math.min(MAX_DT, Math.max(0, dt));
    const cap = Math.max(0, Math.floor(knobs.max_drops));
    const rnd = state.random;
    for (const rec of state.wounds.values()) {
      const w = rec.w, onPiece = w.body >= FIRST_LOOSE;
      const age = rec.seenMs === -Infinity ? Infinity : nowMs - rec.seenMs;
      const ooze = oozeOf ? oozeOf(w.body) : null, oozing = ooze !== null && ooze !== undefined;
      const corpse = onPiece && !oozing && Number.isFinite(w.drain) && !!corpseOf && corpseOf(w.body), k = corpse ? corpseKnobs : knobs;
      rec.acc = Math.min(MAX_PER_FRAME, rec.acc + (corpse ? corpseRate(w, age, k) : oozing ? rate(w, age, onPiece, k, ooze) : rate(w, age, onPiece, k) * burst(age, Math.max(0, Math.min(2, w.cls | 0)))) * dt);
      if (rec.acc < 1) continue;
      const at = placeWound(w);
      if (!at || cap === 0) { rec.acc = 0; continue; }
      // (blood, slice 1: an opened artery throws its drops at least as a spurt)
      // (creatures, slice 2: an oozing wound only ever drips)
      const cls = oozing ? 0 : Math.max(w.artery && !w.inner ? 1 : 0, Math.min(2, w.cls | 0));
      // a frame around d: two unit vectors across it
      const d = at.d, a = Math.abs(d[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
      let e1 = [d[1] * a[2] - d[2] * a[1], d[2] * a[0] - d[0] * a[2], d[0] * a[1] - d[1] * a[0]];
      const l1 = Math.hypot(e1[0], e1[1], e1[2]) || 1;
      e1 = [e1[0] / l1, e1[1] / l1, e1[2] / l1];
      const e2 = [d[1] * e1[2] - d[2] * e1[1], d[2] * e1[0] - d[0] * e1[2], d[0] * e1[1] - d[1] * e1[0]];
      const cosMax = Math.cos(SPREAD[cls]);
      while (rec.acc >= 1) {
        rec.acc -= 1;
        const back = rnd() * dt; // seconds before now that it left
        const ageThen = age - back * 1000;
        const p = !onPiece && Number.isFinite(w.drain) ? (w.drain > 0 ? 1 : 0) : pressure(ageThen, onPiece, k);
        const push = cls > 0 && Number.isFinite(ageThen) ? SPEED[cls] * pulse(ageThen / 1000) : SPEED[cls];
        const speed = (SPEED[0] + (push - SPEED[0]) * p) * (1 + JITTER * (2 * rnd() - 1));
        // a direction in the cone, uniform over its cap
        const c = 1 - rnd() * (1 - cosMax), s = Math.sqrt(Math.max(0, 1 - c * c)), phi = 2 * Math.PI * rnd();
        const cp = Math.cos(phi) * s, sp = Math.sin(phi) * s;
        const i = slot(state, cap), j = 3 * i;
        for (let n = 0; n < 3; n++) {
          const v = (d[n] * c + e1[n] * cp + e2[n] * sp) * speed + at.v[n];
          state.vel[j + n] = v;
          state.pos[j + n] = at.p[n] + v * back;
        }
        state.vel[j + 1] -= GRAVITY * back;
        state.pos[j + 1] = Math.max(0, state.pos[j + 1] - 0.5 * GRAVITY * back * back); // never under the floor
        state.age[i] = back;
        state.from[i] = w.body;
        state.shade[i] = oozing ? (rnd(), DARK_SHADE) : Math.floor(rnd() * SHADES);
        if (oilOf && oilOf(w.body)) state.shade[i] = OIL_SHADE;
      }
    }
  }

  // Moves the drops on by `dt` seconds. `hit(p0, p1, skip)` says what the
  // segment p0 → p1 meets first ({ kind, …, t } or null), ignoring body
  // `skip` (a drop's own body while it is young; −1 for none). Landed and
  // expired drops go; the landings, each with its `point` (world), are
  // queued for the painter and returned. `gravity` m/s² (default 9.81).
  function step(state, dt, hit, gravity = GRAVITY) {
    dt = Math.min(MAX_DT, Math.max(0, dt));
    const out = [];
    const { pos, vel, age } = state;
    const p0 = [0, 0, 0], p1 = [0, 0, 0];
    for (let i = state.count - 1; i >= 0; i--) {
      age[i] += dt;
      if (age[i] > LIFE) { remove(state, i); continue; }
      const j = 3 * i;
      vel[j + 1] -= gravity * dt;
      for (let n = 0; n < 3; n++) { p0[n] = pos[j + n]; p1[n] = p0[n] + vel[j + n] * dt; }
      const h = hit(p0, p1, age[i] < OWN_BODY_S ? state.from[i] : -1);
      if (h) {
        h.from = state.from[i]; // (creatures, slice 2: the body it came from)
        if (!h.point) h.point = [p0[0] + (p1[0] - p0[0]) * h.t, p0[1] + (p1[1] - p0[1]) * h.t, p0[2] + (p1[2] - p0[2]) * h.t];
        out.push(h);
        remove(state, i);
        continue;
      }
      pos[j] = p1[0]; pos[j + 1] = p1[1]; pos[j + 2] = p1[2];
    }
    if (out.length) {
      for (const l of out) state.landings.push(l);
      const over = state.landings.length - MAX_LANDINGS;
      if (over > 0) state.landings.splice(0, over);
    }
    return out;
  }

  // The landings not yet taken, oldest first; each is handed out once.
  function takeLandings(state) {
    const out = state.landings;
    state.landings = [];
    return out;
  }

  // The live drops, for drawing: positions (world, 3 per drop), shades
  // (0..3), ages (s), velocities, and the count. Views into the state.
  function drops(state) {
    const n = state.count;
    return {
      count: n, positions: state.pos.subarray(0, 3 * n), shades: state.shade.subarray(0, n),
      ages: state.age.subarray(0, n), velocities: state.vel.subarray(0, 3 * n),
    };
  }

  const cell = (metres, lo = -CELLS, hi = CELLS - 1) => Math.max(lo, Math.min(hi, Math.floor((metres * 1000) / CELL_MM)));

  // What the segment p0 → p1 meets first of the place (Place.segment, the
  // arena, slice 1): { kind: "floor" | "wall" | "face", surface (0 a top,
  // 1 +x, 2 −x, 3 +z, 4 −z: the field's walls), u, v (20 mm cells: a top's
  // world x and z; a wall's along (z on an x wall, x on a z wall) and up),
  // block (a top's or a face's block), face (a face's: 0..5, +x −x +y −y
  // +z −z, as Place.mesh numbers them), point, t (0..1 along the segment)
  // }, or null. A top is "floor" (the block's own top: bodies, slice 3,
  // paint by face); a field wall's inner face is that wall; (slice 3) the
  // side or underside of any other block is that face ("face"), where it
  // met. A segment that starts inside a block lands there at once (t 0),
  // on the top over it.
  function arenaHit(p0, p1) {
    const P = window.Place, place = P.current(), f = place.field;
    const floorAt = (t, x, z, y, block) => ({ kind: "floor", surface: 0, u: cell(x), v: cell(z), point: [x, y, z], t, ...(block === undefined ? {} : { block }) });
    // (past a field wall: on that wall, at its start held inside)
    const ax = p0[0] > f[3] ? p0[0] - f[3] : f[0] - p0[0], az = p0[2] > f[5] ? p0[2] - f[5] : f[2] - p0[2];
    if (ax > 0 || az > 0) {
      const x = Math.max(f[0], Math.min(f[3], p0[0])), y = Math.max(0, p0[1]), z = Math.max(f[2], Math.min(f[5], p0[2]));
      const wall = ax > 0 && ax >= az ? (p0[0] > 0 ? 1 : 2) : p0[2] > 0 ? 3 : 4;
      return { kind: "wall", surface: wall, u: wall <= 2 ? cell(z) : cell(x), v: cell(y, 0, WALL_CELLS - 1), point: [x, y, z], t: 0 };
    }
    const inside = P.pen(place, p0);
    if (inside) {
      const g = P.topAt(place, p0[0], p0[2], p0[1], Infinity, 2);
      return g ? floorAt(0, p0[0], p0[2], g.top, g.block) : floorAt(0, p0[0], p0[2], p0[1]);
    }
    let m = P.segment(place, p0, p1);
    if (!m) {
      // (a stretch that leaves the field past a wall's very edge, between
      // blocks: that wall, where it crosses)
      let best = null;
      for (const [k, side, at, normal] of [[0, 1, f[3], [-1, 0, 0]], [0, -1, f[0], [1, 0, 0]], [2, 1, f[5], [0, 0, -1]], [2, -1, f[2], [0, 0, 1]]]) {
        const a = side * p0[k], c = side * p1[k], lim = side * at;
        if (!(a < lim && c >= lim)) continue;
        const t = (lim - a) / (c - a);
        if (!best || t < best.t) best = { t, normal, at: [0, 1, 2].map((i) => (i === k ? at : p0[i] + (p1[i] - p0[i]) * t)) };
      }
      if (!best) return null;
      // (only below that wall's top)
      const o = best.at.map((v, i) => v - best.normal[i] * 0.01), top = P.groundAt(place, o[0], o[2]);
      if (top === null || best.at[1] > top + 1e-6) return null;
      m = best;
    }
    const [x, y, z] = m.at, n = m.normal;
    if (n[1] > 0.5) return floorAt(m.t, x, z, y, m.block);
    // the field's walls: an inner face on the field's edge
    const wall = n[0] < -0.5 && x >= f[3] - 1e-6 ? 1 : n[0] > 0.5 && x <= f[0] + 1e-6 ? 2 : n[2] < -0.5 && z >= f[5] - 1e-6 ? 3 : n[2] > 0.5 && z <= f[2] + 1e-6 ? 4 : 0;
    if (wall && y >= 0) return { kind: "wall", surface: wall, u: wall <= 2 ? cell(z) : cell(x), v: cell(y, 0, WALL_CELLS - 1), point: [x, y, z], t: m.t };
    // (bodies, slice 3) a block's side or underside: that face, where it met
    if (m.block !== undefined) {
      const axis = Math.abs(n[0]) > 0.5 ? 0 : Math.abs(n[1]) > 0.5 ? 1 : 2, face = 2 * axis + (n[axis] > 0 ? 0 : 1);
      return { kind: "face", block: m.block, face, point: [x, y, z], t: m.t };
    }
    // (past the field's edge, under the wall's foot: the top under it)
    const fx = x + n[0] * 0.01, fz = z + n[2] * 0.01, g = P.topAt(place, fx, fz, y);
    return g ? floorAt(m.t, fx, fz, g.top, g.block) : floorAt(m.t, fx, fz, y);
  }

  // (Bodies, slice 3) Where the segment p0 → p1 goes into water, by
  // `levelAt(x, z)` (the water's level there, m, or null): { kind:
  // "water", point, t } (t 0 when it starts under), or null.
  function waterHit(p0, p1, levelAt) {
    const l1 = levelAt(p1[0], p1[2]);
    const l0 = p0[0] === p1[0] && p0[2] === p1[2] ? l1 : levelAt(p0[0], p0[2]);
    if (l0 !== null && p0[1] < l0) return { kind: "water", point: p0.slice(), t: 0 };
    if (l1 === null || !(p1[1] < l1)) return null;
    const t = l0 === null || !(p0[1] > p1[1]) ? 1 : Math.max(0, Math.min(1, (p0[1] - l1) / (p0[1] - p1[1])));
    return { kind: "water", point: [p0[0] + (p1[0] - p0[0]) * t, l1, p0[2] + (p1[2] - p0[2]) * t], t };
  }

  // (Bodies, slice 3) A drop leaves world point p of its own (a run off an
  // edge, an underside, a body's lowest wet voxel: Paint.takeDrips),
  // falling from still with a little sideways jitter; at most `cap` drops
  // in the air (the `blood.max_drops` knob). `p[3]` (optional): the body it
  // leaves, which it does not land on while young (OWN_BODY_S).
  function drip(state, p, cap) {
    if (!(cap > 0)) return;
    const rnd = state.random, i = slot(state, Math.floor(cap)), j = 3 * i;
    for (let n = 0; n < 3; n++) state.pos[j + n] = p[n];
    state.vel[j] = (rnd() - 0.5) * 0.05;
    state.vel[j + 1] = -0.05;
    state.vel[j + 2] = (rnd() - 0.5) * 0.05;
    state.age[i] = 0;
    state.from[i] = p[3] ?? -1;
    state.shade[i] = Math.floor(rnd() * SHADES);
  }

  // (firearms, slice 1) An exit wound's spray: `n` drops thrown from world
  // point p along unit `d` at about `speed` m/s, spread in a cone of
  // `spread` (the sideways share of the speed); at most `cap` drops in the
  // air. Drawn and landed as any other drop.
  function spray(state, p, d, n, speed, spread, cap, from = -1) {
    if (!(cap > 0) || !(n > 0)) return;
    const rnd = state.random;
    for (let c = 0; c < n; c++) {
      const i = slot(state, Math.floor(cap)), j = 3 * i, s = speed * (0.4 + 0.6 * rnd());
      for (let k = 0; k < 3; k++) {
        state.pos[j + k] = p[k];
        state.vel[j + k] = d[k] * s + (rnd() - 0.5) * 2 * spread * s;
      }
      state.age[i] = 0;
      state.from[i] = from; // (wall spatter: a body's own drops skip it while young)
      state.shade[i] = Math.floor(rnd() * SHADES);
    }
  }

  // (instant hits, slice 2) How many drops a fresh wound of `size` voxels
  // and class `cls` throws in its first burst (BURST_MS, its rate × the
  // burst falling from BURST to 1: on average (1 + BURST) / 2), with knobs
  // `k` (`rate`): what a blow's splash at contact is a share of.
  function freshDrops(size, cls, k) {
    const c = Math.max(0, Math.min(2, cls | 0));
    return PEAK[c] * Math.min(1, Math.max(0, size) / FULL_SIZE) * (k && Number.isFinite(k.rate) ? k.rate : 1) * (BURST_MS / 1000) * ((1 + BURST) / 2);
  }

  // One-metre columns for a crowded frame. Grow the sphere by the
  // voxel reach and a short drop's maximum travel on either horizontal
  // axis. Its *start* column then contains every body it can meet,
  // in caller order (including tied hits on skin and armour). Longer
  // segments and unusually large bodies keep the ordinary sphere scan.
  const SHORT_STEP = 0.25;
  function bodyColumns(bodies, reach) {
    const columns = new Map();
    for (const b of bodies) {
      if (!b.count) continue;
      const r = b.radius + reach + SHORT_STEP;
      if (!(r >= 0 && r <= 4)) return null;
      const x0 = Math.floor(b.centre[0] - r), x1 = Math.floor(b.centre[0] + r);
      const z0 = Math.floor(b.centre[2] - r), z1 = Math.floor(b.centre[2] + r);
      if (!Number.isSafeInteger(x0) || !Number.isSafeInteger(x1) ||
          !Number.isSafeInteger(z0) || !Number.isSafeInteger(z1)) return null;
      for (let x = x0; x <= x1; x++) {
        let row = columns.get(x);
        if (!row) columns.set(x, row = new Map());
        for (let z = z0; z <= z1; z++) {
          const list = row.get(z);
          if (list) list.push(b);
          else row.set(z, [b]);
        }
      }
    }
    return columns;
  }

  // Bodies as drops meet them, for one frame: `bodies` are { id, centre,
  // radius (their bounding sphere), world (voxel centres placed this
  // frame, flat), count, voxels (the voxel { part, x, y, z } at each
  // index) }; `voxelMetres` the voxel size. A drop meets a voxel when its
  // path comes within 0.75 voxel of the centre. Each body's voxels are put
  // in a coarse grid the first time a drop comes inside its sphere.
  // Returns hit(p0, p1, skip): the earliest of the arena and the bodies
  // (but `skip`): a body landing is { kind: "body", body, part, x, y, z
  // (the voxel's key), point, t }.
  //
  // `cache` (optional, a Map kept by the caller from frame to frame) keeps
  // each body's grid while the body is not placed again: a body given a
  // `stamp` (any value that changes whenever its `world` positions do) and
  // the same `world` array as last frame reuses its grid, so a body at rest
  // (a corpse) is put in its grid once, not every frame a drop comes near.
  // Entries of bodies no longer listed are dropped.
  //
  // (Bodies, slice 3) `levelAt` (optional, (x, z) → the water's level
  // there, m, or null): a drop that goes into water lands in it (`kind:
  // "water"`), when that comes first.
  function hitter(bodies, voxelMetres, cache, levelAt) {
    const reach = 0.75 * voxelMetres, least = 4 * voxelMetres;
    const grids = new Map();
    // Build on demand. Even a crowded arena can have no airborne drops.
    let columns = bodies.length >= 8 ? undefined : null;
    if (cache) {
      const listed = new Set();
      for (const b of bodies) listed.add(b.id);
      for (const id of cache.keys()) if (!listed.has(id)) cache.delete(id);
    }
    function gridOf(b) {
      let g = grids.get(b.id);
      if (g) return g;
      const kept = cache && b.stamp !== undefined ? cache.get(b.id) : null;
      if (kept && kept.world === b.world && kept.stamp === b.stamp && kept.count === b.count) {
        grids.set(b.id, kept.grid);
        return kept.grid;
      }
      const o = [b.centre[0] - b.radius, b.centre[1] - b.radius, b.centre[2] - b.radius];
      // (at most about 128 cells a side: a body placed wide apart, a voxel
      // astray, had a grid of gigabytes)
      const size = Math.max(least, b.radius / 64), n = Math.max(1, Math.ceil((2 * b.radius) / size) + 1);
      const cells = n * n * n, start = new Int32Array(cells + 1), at = new Int32Array(b.count);
      const w = b.world;
      // A prone body's sphere reaches far above its occupied rows.
      let bottom = n, top = -1;
      for (let i = 0; i < b.count; i++) {
        const cx = Math.floor((w[3 * i] - o[0]) / size), cy = Math.floor((w[3 * i + 1] - o[1]) / size), cz = Math.floor((w[3 * i + 2] - o[2]) / size);
        at[i] = cx >= 0 && cy >= 0 && cz >= 0 && cx < n && cy < n && cz < n ? (cx * n + cy) * n + cz : -1;
        if (at[i] >= 0) {
          start[at[i] + 1]++;
          bottom = Math.min(bottom, cy);
          top = Math.max(top, cy);
        }
      }
      for (let c = 0; c < cells; c++) start[c + 1] += start[c];
      const fill = start.slice(0, cells), items = new Int32Array(start[cells]);
      for (let i = 0; i < b.count; i++) if (at[i] >= 0) items[fill[at[i]]++] = i;
      g = { o, n, size, start, items, bottom, top };
      grids.set(b.id, g);
      if (cache && b.stamp !== undefined) cache.set(b.id, { world: b.world, stamp: b.stamp, count: b.count, grid: g });
      return g;
    }
    // the earliest voxel of b the segment comes within reach of, or null
    function bodyHit(b, p0, p1, dx, dy, dz, len2) {
      // the sphere first
      const qx = b.centre[0] - p0[0], qy = b.centre[1] - p0[1], qz = b.centre[2] - p0[2];
      let t = len2 > 0 ? (qx * dx + qy * dy + qz * dz) / len2 : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const ex = qx - t * dx, ey = qy - t * dy, ez = qz - t * dz, r = b.radius + reach;
      if (ex * ex + ey * ey + ez * ez > r * r) return null;
      const g = gridOf(b), size = g.size;
      const y0 = Math.max(g.bottom, Math.floor((Math.min(p0[1], p1[1]) - reach - g.o[1]) / size));
      const y1 = Math.min(g.top, Math.floor((Math.max(p0[1], p1[1]) + reach - g.o[1]) / size));
      if (y0 > y1) return null;
      const w = b.world;
      const lo = (k) => Math.max(0, Math.floor((Math.min(p0[k], p1[k]) - reach - g.o[k]) / size));
      const hi = (k) => Math.min(g.n - 1, Math.floor((Math.max(p0[k], p1[k]) + reach - g.o[k]) / size));
      const x0 = lo(0), x1 = hi(0), z0 = lo(2), z1 = hi(2);
      let best = -1, bestT = Infinity;
      const r2 = reach * reach;
      for (let cx = x0; cx <= x1; cx++) for (let cy = y0; cy <= y1; cy++) for (let cz = z0; cz <= z1; cz++) {
        const c = (cx * g.n + cy) * g.n + cz;
        for (let k = g.start[c]; k < g.start[c + 1]; k++) {
          const i = g.items[k], px = w[3 * i] - p0[0], py = w[3 * i + 1] - p0[1], pz = w[3 * i + 2] - p0[2];
          let s = len2 > 0 ? (px * dx + py * dy + pz * dz) / len2 : 0;
          s = s < 0 ? 0 : s > 1 ? 1 : s;
          const fx = px - s * dx, fy = py - s * dy, fz = pz - s * dz;
          const f2 = fx * fx + fy * fy + fz * fz;
          if (f2 >= r2) continue;
          // where the path enters the voxel's reach
          const enter = Math.max(0, s - (len2 > 0 ? Math.sqrt((r2 - f2) / len2) : 0));
          if (enter < bestT) { bestT = enter; best = i; }
        }
      }
      if (best < 0) return null;
      const v = b.voxels[best];
      const point = [p0[0] + dx * bestT, p0[1] + dy * bestT, p0[2] + dz * bestT];
      return { kind: "body", body: b.id, part: v.part, x: v.x, y: v.y, z: v.z, point, t: bestT };
    }
    return (p0, p1, skip) => {
      let best = arenaHit(p0, p1);
      if (levelAt) {
        const w = waterHit(p0, p1, levelAt);
        if (w && (!best || w.t <= best.t)) best = w;
      }
      let candidates = bodies;
      const dx = p1[0] - p0[0], dz = p1[2] - p0[2];
      if (columns !== null && Math.abs(dx) <= SHORT_STEP && Math.abs(dz) <= SHORT_STEP) {
        if (columns === undefined) columns = bodyColumns(bodies, reach);
        if (columns) {
          candidates = columns.get(Math.floor(p0[0]))?.get(Math.floor(p0[2]));
          if (!candidates) return best;
        }
      }
      const dy = p1[1] - p0[1], len2 = dx * dx + dy * dy + dz * dz;
      for (const b of candidates) {
        if (b.id === skip || (b.of !== undefined && b.of === skip) || !b.count) continue; // (`of`: an armour shell's body)
        const h = bodyHit(b, p0, p1, dx, dy, dz, len2);
        if (h && (!best || h.t < best.t)) best = h;
      }
      return best;
    };
  }

  // Where wound `w` is now, from its body's bone matrices `bones` (as
  // drawn, column-major) and the index `bone` of the bone its cell moves
  // with: { p (world: the cell's centre, half a voxel out along its
  // direction), d (world unit direction) }, or null if that bone has no
  // matrix.
  function woundPoint(w, bones, bone, voxelMetres) {
    if (!(bone >= 0 && 16 * bone + 16 <= bones.length)) return null;
    const o = 16 * bone;
    const turn = (v) => [0, 1, 2].map((r) => bones[o + r] * v[0] + bones[o + 4 + r] * v[1] + bones[o + 8 + r] * v[2]);
    const d = turn(w.out), l = Math.hypot(d[0], d[1], d[2]);
    if (!(l > 0)) return null;
    for (let k = 0; k < 3; k++) d[k] /= l;
    const c = turn(w.cell.map((x) => x * voxelMetres));
    const p = [0, 1, 2].map((k) => c[k] + bones[o + 12 + k] + d[k] * voxelMetres * 0.5);
    return { p, d };
  }

  // The bone a voxel at part-local cell y of `part` moves with (as
  // Cut.boneOf): a split's bone below its plane, else the part's.
  function boneOf(part, y, skin) {
    if (skin) for (const sp of skin.splits) if (part === sp.part && y < sp.below && (sp.above === undefined || y > sp.above)) return sp.bone;
    return part;
  }

  // Where wound `w` is this frame, for Blood.emit: { p, d (as woundPoint),
  // v (the body's velocity there: 0, or for a moving piece's `sim`
  // { asleep, c (centre), v, w (rad/s) } its v + ω × (p − c)) }, from its
  // body's bone matrices as drawn and the skin's splits; null if its bone
  // has no matrix.
  function placeWound(w, bones, skin, voxelMetres, sim) {
    const at = woundPoint(w, bones, boneOf(w.part, w.cell[1], skin), voxelMetres);
    if (!at) return null;
    at.v = [0, 0, 0];
    if (sim && !sim.asleep) {
      const r = [at.p[0] - sim.c[0], at.p[1] - sim.c[1], at.p[2] - sim.c[2]], o = sim.w;
      at.v = [sim.v[0] + o[1] * r[2] - o[2] * r[1], sim.v[1] + o[2] * r[0] - o[0] * r[2], sim.v[2] + o[0] * r[1] - o[1] * r[0]];
    }
    return at;
  }

  return {
    placeWound, knobs, create, rate, burst, constants: { BURST, BURST_MS, PULSE_LOW, SPEED, SPREAD, MAX_PER_FRAME, MAX_LANDINGS }, wounds, disconnected, clear, dropBody, ageOf, emit, step, takeLandings, drops, arenaHit, hitter, woundPoint, boneOf, waterHit, drip, spray, freshDrops,
  };
})();
