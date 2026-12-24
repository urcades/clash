// Loose bodies the server cut free (pieces) or dropped (items), kept as one
// record per id: `{ id, kind, origin, bornMs, item, rested, live, at, vel,
// frozen }`. `at` is metres x y z then a unit quaternion x y z w; `vel` is
// m/s then rad/s; `frozen` is the source body's pose ints (see Net) from the
// moment of the cut. A piece's voxels keep the part indices and cells they
// had on the body, so it is drawn with the bones of its frozen pose, each
// moved by the piece's own transform.
//
// Convention: a point's world position on a piece is R(quat) · p_frozen + pos,
// where p_frozen is that point's WORLD position under the frozen pose. So `at`
// is a rigid transform of the world applied after the frozen pose, and the
// identity for a fresh piece. An item (kind 2: no voxels, drawn as its own
// weapon, `item` naming it) has its own: world = R(quat) · p + pos with p in
// that weapon's model frame; it starts where the clone's weapon was
// (placeItems).
//
// Motion: the browser moves each piece as one rigid body (`step`). Its shape
// (`setShape`: the voxel centres under the frozen pose) gives the centre of
// mass c0, a single moment of inertia and the extreme corners (along every
// direction of DIRS) that touch the place (Place.pen). The body's centre c and rotation R are simulated;
// the transform drawn and reported is quat = R, pos = c − R·c0, which starts
// at the stored `at`. A piece in the first `pieces` frame after connecting
// was already there: at rest if the server says it rested, else falling from
// where it is. A piece that appears later was freed by a strike: it waits
// where it was cut until `release` (the cut that made it is revealed), then
// leaves with the server's starting velocity. A piece that falls asleep
// queues one `rest` line for the server (`reports`), and again each time it
// is woken and settles. Each step notes the ways a moving piece was pushed
// (`sim.touch`, a bit per WAYS index) and where (`sim.touchAt`), so its
// sliding can smear paint; `step` returns the pieces that first touched the
// floor (`sim.landed` set), for the noise of their landing.
window.Pieces = (() => {
  // pieces: id → record; connected: the first frame after connecting has
  // come; early: ids released before their record came (id → the frames
  // they may still wait); queue: `rest` reports not yet taken ({ id, n (the
  // piece's voxel count then), line }).
  const create = () => ({ pieces: new Map(), connected: false, early: new Map(), queue: [], falls: [] });
  const EARLY_FRAMES = 5; // an early release waits this many `pieces` frames for its record
  const ITEM = 2; // a `pieces` line's kind for an item
  const BODY = 0; // a `pieces` line's kind for a corpse (stage 3E: a dead clone)
  const PARKED_MM = -999000; // (loot) at or below: a carried part, drawn nowhere
  // the server's transform for an item no browser has placed: at the origin, unturned
  const zeroAt = (at) => at[0] === 0 && at[1] === 0 && at[2] === 0 && at[3] === 0 && at[4] === 0 && at[5] === 0;

  const LOST_UNDER = 50; // m: a rigid piece this far under the field's lowest stops being moved
  const RELEASE_AFTER_MS = 3000; // a struck piece no cut released by then goes anyway

  // Makes `state` match `decoded` (Net's `pieces` map, raw integers); `now`
  // is the browser clock in ms. A piece already moving here keeps its own
  // place (the server's copy is what this browser told it). Returns the ids
  // that were dropped.
  function sync(state, decoded, now) {
    const gone = [];
    for (const id of state.pieces.keys()) if (!decoded.has(id)) gone.push(id);
    for (const id of gone) state.pieces.delete(id);
    for (const [id, left] of state.early) {
      if (decoded.has(id)) continue;
      if (left <= 1) state.early.delete(id);
      else state.early.set(id, left - 1);
    }
    for (const [id, d] of decoded) {
      let rec = state.pieces.get(id);
      if (!rec) {
        // (a corpse, kind 0, stage 3E: lies at rest where the body fell, as
        // one found at rest on connecting does)
        rec = { id, sim: null, shape: null, seenAt: now, loaded: !state.connected || d.kind === BODY, go: !state.connected || state.early.has(id) };
        state.early.delete(id);
        // an item: a new one is in the clone's hand until released; one
        // loaded that never reported a rest has nowhere yet (placeItems)
        // (stage 3E: one new that the server placed, a dead body's laid
        // beside its corpse, falls from there at once)
        rec.placed = d.kind !== ITEM || (rec.loaded && (!!d.rested || !zeroAt(d.at)));
        if (d.kind === ITEM && !rec.loaded && !zeroAt(d.at)) rec.placed = rec.go = true;
      }
      if (rec.frozen !== d.frozen && String(rec.frozen) !== String(d.frozen)) rec.bones = null;
      // (loot: a severed part someone carries waits far below the world,
      // gear::PARKED_Y; taken up or set down again, this browser's own sim
      // of it gives way to the server's place)
      const parked = d.kind !== ITEM && d.kind !== BODY && d.at[1] <= PARKED_MM;
      if (!!rec.parked !== parked) { rec.sim = null; rec.placedHere = false; }
      rec.parked = parked;
      Object.assign(rec, { kind: d.kind, origin: d.origin, bornMs: d.bornMs, item: d.item, live: true, frozen: d.frozen });
      if (!rec.sim) {
        const q = d.at.slice(3, 7), len = Math.hypot(...q) || 1;
        rec.rested = !!d.rested;
        // (an item this browser has placed keeps that place: the server's is older)
        if (!rec.placedHere) rec.at = [d.at[0] / 1000, d.at[1] / 1000, d.at[2] / 1000, q[0] / len, q[1] / len, q[2] / len, q[3] / len];
        rec.vel = [d.vel[0] / 1000, d.vel[1] / 1000, d.vel[2] / 1000, d.vel[3] / 1000, d.vel[4] / 1000, d.vel[5] / 1000];
      }
      state.pieces.set(id, rec);
    }
    state.connected = true;
    return gone;
  }

  // The socket closed: the next frame is a connect's, whose new pieces were
  // already there.
  const disconnected = (state) => { state.connected = false; };

  // Lets piece `id` move (its cut has been revealed); a piece whose record
  // has not come yet moves as soon as it does.
  function release(state, id) {
    const rec = state.pieces.get(id);
    if (rec) rec.go = true;
    else state.early.set(id, EARLY_FRAMES);
  }

  // Forgets every piece, any waiting release and any unsent report (a
  // reset: the server removes them all). Returns the ids dropped.
  function reset(state) {
    const ids = Array.from(state.pieces.keys());
    state.pieces.clear();
    state.early.clear();
    state.queue.length = 0;
    state.falls.length = 0;
    return ids;
  }

  const FIRST_LOOSE = 1000; // ids below are the player, the clone and the like
  const GRACE_MS = 2000; // a piece's voxels may arrive before its `pieces` line

  // Ids of the voxel sets to free: loose-body ids (>= 1000) that are not in
  // `state` and whose set (`madeAt`, ms) is at least GRACE_MS old. `sets` is
  // a Map of id to set.
  function unlisted(state, sets, now) {
    const out = [];
    for (const [id, set] of sets) {
      if (id < FIRST_LOOSE || state.pieces.has(id)) continue;
      if (now - (set.madeAt || 0) >= GRACE_MS) out.push(id);
    }
    return out;
  }

  const list = (state) => Array.from(state.pieces.values());

  // The piece's rigid transform (translation times rotation, column-major)
  // into `out`.
  function transform(piece, out) {
    const [x, y, z, qx, qy, qz, qw] = piece.at;
    out = out || new Float32Array(16);
    out[0] = 1 - 2 * (qy * qy + qz * qz); out[1] = 2 * (qx * qy + qz * qw); out[2] = 2 * (qx * qz - qy * qw); out[3] = 0;
    out[4] = 2 * (qx * qy - qz * qw); out[5] = 1 - 2 * (qx * qx + qz * qz); out[6] = 2 * (qy * qz + qx * qw); out[7] = 0;
    out[8] = 2 * (qx * qz + qy * qw); out[9] = 2 * (qy * qz - qx * qw); out[10] = 1 - 2 * (qx * qx + qy * qy); out[11] = 0;
    out[12] = x; out[13] = y; out[14] = z; out[15] = 1;
    return out;
  }

  // The body angle set (degrees, lift in metres) and root of a frozen pose:
  // pos mm x3, yaw mrad, lift mm, pitch mrad, roll mrad, then the joints'
  // centidegrees in Cut.JOINT_ORDER (42 ints). A pose shorter than that is
  // one from before root tilt: no pitch or roll, the angles from the sixth
  // int (40 ints).
  const TILTED = 7 + 35;
  // (a creature from a file, `rig.plan`: its root, its kind, then its
  // parts' three turns each, in the plan's order)
  const jointsOf = (rig) => (rig.plan ? { at: 8, order: rig.parts.map((p) => [p.id, 3]) } : { at: 7, order: window.Cut.JOINT_ORDER });
  const intsOf = (rig) => (rig.plan ? 8 + 3 * rig.parts.length : 42);
  function pose(rig, frozen) {
    const a = window.Rig.zero(rig), own = jointsOf(rig);
    const tilted = frozen.length >= TILTED;
    const root = {
      pos: [frozen[0] / 1000, frozen[1] / 1000, frozen[2] / 1000], yaw: frozen[3] / 1000,
      pitch: tilted ? frozen[5] / 1000 : 0, roll: tilted ? frozen[6] / 1000 : 0,
    };
    a.lift = frozen[4] / 1000;
    let at = tilted ? own.at : 5;
    for (const [key, count] of own.order) {
      const v = a[key];
      for (let d = 0; d < count; d++, at++) if (v && d < v.length) v[d] = (frozen[at] || 0) / 100;
    }
    return { root, angles: a };
  }

  // Bone matrices (Float32Array of 16 per bone) for drawing `piece`: the
  // frozen pose's, each premultiplied by the piece's transform. A pose that
  // is too short to hold the root is the zero pose. The frozen pose's own
  // matrices are made once and kept until the next sync.
  function bones(rig, piece, out) {
    const n = rig.bones.length, base = frozenBones(rig, piece);
    out = out || new Float32Array(16 * n);
    // (bodies, slice 1: a ragdoll is drawn where its bones are)
    // (its other bones hold no voxels of it: left as they were)
    if (piece.rag && piece.sim) return window.Ragdoll.bones(piece.rag, null, out);
    const t = transform(piece);
    for (let i = 0; i < n; i++) out.set(window.Mat.multiply(t, base.subarray(16 * i, 16 * i + 16)), 16 * i);
    return out;
  }


  // ---- motion ----
  const RESTITUTION = 0.25, FRICTION = 0.6;
  const WALL_KEEP = 0.4; // m: a piece keeps this far off the field's walls (the old room's 11.6 m)
  const BOUNCE_MIN = 0.3; // m/s: slower contacts do not bounce (a resting piece would buzz)
  const SPIN_DAMP = 4; // per second, spin lost while touching
  const SETTLE_SPEED = 0.3, SETTLE_SPIN = 3, SETTLE_DAMP = 12; // m/s, rad/s: below both, touching damps faster
  const SLEEP_SPEED = 0.05, SLEEP_SPIN = 0.3, SLEEP_S = 0.4;
  const SUBSTEP = 1 / 240, MAX_SUBSTEPS = 24;
  const KNEE = 0.5, NUDGE_REACH = 0.35, NUDGE_SHARE = 0.5, NUDGE_MIN_SPEED = 0.1;
  // the directions whose farthest voxel corner is a contact point: every
  // direction of whole steps up to 4 each way, so a long thin blade's edges
  // and a round head's underside touch too, not only their ends
  const DIRS = [];
  const gcd = (a, b) => (b ? gcd(b, a % b) : Math.abs(a));
  for (let x = -4; x <= 4; x++) for (let y = -4; y <= 4; y++) for (let z = -4; z <= 4; z++) {
    if ((x || y || z) && gcd(gcd(x, y), z) === 1) DIRS.push([x, y, z]);
  }
  // each direction's corner signs, worked out once (setShape allocates nothing per voxel)
  const SIGNS = Float64Array.from(DIRS.flatMap((d) => d.map(Math.sign)));
  // The ways a piece is pushed out of the place (the arena, slice 1: out of
  // whatever block a corner is in, by its shallowest way, Place.pen), in
  // the order the old room's planes were met: up off a top (0, "the
  // floor"), then off a face looking −x, +x, −z, +z (1..4: the field's
  // walls as Paint numbers them, and any block's side), then down off an
  // underside (5). The old room's planes were the floor and its four walls.
  const WAYS = [[0, 1, 0], [-1, 0, 0], [1, 0, 0], [0, 0, -1], [0, 0, 1], [0, -1, 0]];
  const wayOf = (n) => (n[1] > 0.5 ? 0 : n[0] < -0.5 ? 1 : n[0] > 0.5 ? 2 : n[2] < -0.5 ? 3 : n[2] > 0.5 ? 4 : 5);

  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  // `v` turned by the unit quaternion `q` (x y z w)
  function rotate(q, v) {
    const [x, y, z, w] = q;
    const t = [2 * (y * v[2] - z * v[1]), 2 * (z * v[0] - x * v[2]), 2 * (x * v[1] - y * v[0])];
    return [v[0] + w * t[0] + y * t[2] - z * t[1], v[1] + w * t[1] + z * t[0] - x * t[2], v[2] + w * t[2] + x * t[1] - y * t[0]];
  }
  const normalise = (q) => { const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1; return [q[0] / l, q[1] / l, q[2] / l, q[3] / l]; };

  // Sets `piece`'s shape from its voxel centres under the frozen pose
  // (`points`, flat world metres) and the half voxel size `half`. A piece
  // already moving keeps the transform it is drawn with, and is woken if it
  // lost or gained voxels. No points: no shape, and it does not move.
  function setShape(piece, points, half) {
    const n = Math.floor(points.length / 3);
    if (!n) { piece.shape = null; return; }
    const c0 = [0, 0, 0];
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) c0[k] += points[3 * i + k] / n;
    let r2 = 0;
    const dirs = DIRS, sg = SIGNS, nd = dirs.length;
    const bestD = new Float64Array(nd).fill(-Infinity), bestP = new Float64Array(3 * nd);
    for (let i = 0; i < n; i++) {
      const rx = points[3 * i] - c0[0], ry = points[3 * i + 1] - c0[1], rz = points[3 * i + 2] - c0[2];
      r2 += (rx * rx + ry * ry + rz * rz) / n;
      for (let j = 0; j < nd; j++) {
        // the voxel's corner that way, and how far it lies along it
        const dir = dirs[j], px = rx + sg[3 * j] * half, py = ry + sg[3 * j + 1] * half, pz = rz + sg[3 * j + 2] * half;
        const d = px * dir[0] + py * dir[1] + pz * dir[2];
        if (d > bestD[j]) { bestD[j] = d; bestP[3 * j] = px; bestP[3 * j + 1] = py; bestP[3 * j + 2] = pz; }
      }
    }
    const pts = [];
    for (let j = 0; j < nd; j++) {
      const p = [bestP[3 * j], bestP[3 * j + 1], bestP[3 * j + 2]];
      if (!pts.some((q) => q[0] === p[0] && q[1] === p[1] && q[2] === p[2])) pts.push(p);
    }
    const old = piece.shape && piece.sim ? { pos: piece.at.slice(0, 3), q: piece.sim.q, n: piece.shape.n } : null;
    // a solid's moment about its centre, taken as the same about every axis
    piece.shape = { n, c0, pts, points, half, inertia: Math.max(1e-5, (2 / 3) * r2 + (half * half * 2) / 3) };
    if (old) {
      const rc = rotate(old.q, c0);
      piece.sim.c = [old.pos[0] + rc[0], old.pos[1] + rc[1], old.pos[2] + rc[2]];
      if (old.n !== n) wake(piece); // what is left may lie differently
      draw(piece);
    }
  }

  // Starts `piece` moving from its `at`, at velocity `vel` (6: m/s, rad/s),
  // or asleep.
  function start(piece, vel, asleep) {
    const q = normalise(piece.at.slice(3, 7)), rc = rotate(q, piece.shape.c0);
    piece.sim = {
      c: [piece.at[0] + rc[0], piece.at[1] + rc[1], piece.at[2] + rc[2]], q,
      v: asleep ? [0, 0, 0] : vel.slice(0, 3), w: asleep ? [0, 0, 0] : vel.slice(3, 6), asleep, still: 0,
      landed: asleep, // (one found at rest has long since come down)
    };
    piece.sim.anchor = { c: piece.sim.c.slice(), q };
  }

  function wake(piece) {
    piece.sim.asleep = false;
    piece.sim.still = 0;
    piece.sim.anchor = { c: piece.sim.c.slice(), q: piece.sim.q };
    piece.rested = false;
  }

  // The drawn transform, from the simulated centre and rotation.
  function draw(piece) {
    const { c, q } = piece.sim, rc = rotate(q, piece.shape.c0);
    piece.at = [c[0] - rc[0], c[1] - rc[1], c[2] - rc[2], q[0], q[1], q[2], q[3]];
  }

  // One push `j` (world, momentum per unit mass) at `r` from the centre.
  function push(sim, inertia, r, j) {
    const t = cross(r, j);
    for (let k = 0; k < 3; k++) { sim.v[k] += j[k]; sim.w[k] += t[k] / inertia; }
  }

  // Contact at `r` (from the centre) on a plane of normal `n`: the contact
  // velocity's inward part reflected (restitution, unless slow), and its
  // sliding part held back by friction.
  function contact(sim, inertia, r, n) {
    const vc = (s) => { const wr = cross(s.w, r); return [s.v[0] + wr[0], s.v[1] + wr[1], s.v[2] + wr[2]]; };
    let u = vc(sim);
    const vn = dot(u, n);
    if (vn >= 0) return;
    const rn = cross(r, n), e = -vn > BOUNCE_MIN ? RESTITUTION : 0;
    const jn = (-(1 + e) * vn) / (1 + dot(rn, rn) / inertia);
    push(sim, inertia, r, [n[0] * jn, n[1] * jn, n[2] * jn]);
    u = vc(sim);
    const un = dot(u, n), vt = [u[0] - un * n[0], u[1] - un * n[1], u[2] - un * n[2]], slide = Math.hypot(...vt);
    if (slide < 1e-9) return;
    const t = [vt[0] / slide, vt[1] / slide, vt[2] / slide], rt = cross(r, t);
    const jt = Math.min(slide / (1 + dot(rt, rt) / inertia), FRICTION * jn);
    push(sim, inertia, r, [-t[0] * jt, -t[1] * jt, -t[2] * jt]);
  }

  // One substep of `h` seconds for a moving piece; whether it touched.
  function substep(piece, h, g) {
    const sim = piece.sim, { pts, inertia } = piece.shape;
    sim.v[1] -= g * h;
    for (let k = 0; k < 3; k++) sim.c[k] += sim.v[k] * h;
    const w = sim.w, q = sim.q;
    sim.q = normalise([
      q[0] + 0.5 * h * (w[0] * q[3] + w[1] * q[2] - w[2] * q[1]),
      q[1] + 0.5 * h * (w[1] * q[3] + w[2] * q[0] - w[0] * q[2]),
      q[2] + 0.5 * h * (w[2] * q[3] + w[0] * q[1] - w[1] * q[0]),
      q[3] - 0.5 * h * (w[0] * q[0] + w[1] * q[1] + w[2] * q[2]),
    ]);
    const rs = pts.map((p) => rotate(sim.q, p));
    let touched = false;
    // each corner in the place: how deep, and which way out
    const place = window.Place.current(), depth = new Float64Array(rs.length), way = new Int8Array(rs.length).fill(-1);
    const f = place.field, lim = [f[3] - WALL_KEEP, f[0] + WALL_KEEP, f[5] - WALL_KEEP, f[2] + WALL_KEEP];
    rs.forEach((r, i) => {
      const p = [sim.c[0] + r[0], sim.c[1] + r[1], sim.c[2] + r[2]];
      const e = window.Place.pen(place, p);
      if (e) { depth[i] = e.depth; way[i] = wayOf(e.normal); }
      // (the field's walls, WALL_KEEP nearer: as the old room's were)
      for (const [plane, d] of [[1, p[0] - lim[0]], [2, lim[1] - p[0]], [3, p[2] - lim[2]], [4, lim[3] - p[2]]]) {
        if (d > depth[i]) { depth[i] = d; way[i] = plane; }
      }
    });
    WAYS.forEach((n, plane) => {
      // the deepest corner that way is pushed out
      let deepest = 0, at = -1;
      for (let i = 0; i < rs.length; i++) if (way[i] === plane && depth[i] > deepest) { deepest = depth[i]; at = i; }
      if (at < 0) return;
      touched = true;
      // where it touches (the deepest corner, on the surface), for paint to smear
      const r = rs[at];
      sim.touch |= 1 << plane;
      sim.touchAt[plane] = [sim.c[0] + r[0] + n[0] * deepest, sim.c[1] + r[1] + n[1] * deepest, sim.c[2] + r[2] + n[2] * deepest];
      for (let k = 0; k < 3; k++) sim.c[k] += n[k] * deepest;
      for (let pass = 0; pass < 6; pass++) rs.forEach((r, i) => { if (way[i] === plane && depth[i] > 0) contact(sim, inertia, r, n); });
    });
    if (touched) {
      // touching, spin dies away; nearly still, it settles quickly
      const settling = Math.hypot(...sim.v) < SETTLE_SPEED && Math.hypot(...sim.w) < SETTLE_SPIN;
      const k = Math.max(0, 1 - (settling ? SETTLE_DAMP : SPIN_DAMP) * h);
      for (let i = 0; i < 3; i++) sim.w[i] *= k;
      if (settling) for (let i = 0; i < 3; i++) sim.v[i] *= k;
    }
    return touched;
  }

  // Moves every piece on by `dt` seconds. `env`: { gravity (m/s²), now
  // (ms) }. A piece without a shape (its voxels have not come) stays put.
  // Returns the pieces that touched the floor for the first time this step,
  // `{ id, kind, at }` (where, metres), for the noise they make.
  function step(state, dt, env) {
    const g = env.gravity, landed = [];
    const waiting = awakeAtMost(state, env);
    for (const piece of state.pieces.values()) {
      if (!piece.shape || piece.placed === false) continue;
      if (piece.rag) { stepRag(state, piece, dt, env, landed, waiting?.has(piece)); continue; }
      if (!piece.sim) {
        if (piece.loaded) start(piece, [0, 0, 0, 0, 0, 0], piece.rested);
        else if (piece.go || env.now - piece.seenAt >= RELEASE_AFTER_MS) start(piece, piece.vel, false);
        else continue;
      }
      const sim = piece.sim;
      sim.touch = 0; // the ways it was pushed this step (bit = WAYS index: 0 up off a top, 1..4 off a face as Paint numbers the walls, 5 down), where in `touchAt`
      if (!sim.touchAt) sim.touchAt = [];
      if (sim.asleep) continue;
      const n = Math.min(MAX_SUBSTEPS, Math.max(1, Math.ceil(dt / SUBSTEP))), h = dt / n;
      for (let i = 0; i < n; i++) substep(piece, h, g);
      // out of the world: nothing is under it to stop it, so it moves no more
      // (not reported: the server keeps the last place it had)
      if (sim.c[1] < window.Place.current().field[1] - LOST_UNDER) {
        sim.asleep = true;
        sim.v = [0, 0, 0];
        sim.w = [0, 0, 0];
        draw(piece);
        continue;
      }
      if (sim.touch & 1 && !sim.landed) {
        sim.landed = true;
        landed.push({ id: piece.id, kind: piece.kind, at: sim.touchAt[0].slice() });
      }
      // asleep once it has kept within SLEEP_SPEED and SLEEP_SPIN of where
      // it was for SLEEP_S (on average: a contact's buzz does not count)
      const a = sim.anchor;
      const moved = Math.hypot(sim.c[0] - a.c[0], sim.c[1] - a.c[1], sim.c[2] - a.c[2]);
      const turned = 2 * Math.acos(Math.min(1, Math.abs(dot(a.q, sim.q) + a.q[3] * sim.q[3])));
      if (moved < SLEEP_SPEED * SLEEP_S && turned < SLEEP_SPIN * SLEEP_S) sim.still += dt;
      else { sim.anchor = { c: sim.c.slice(), q: sim.q }; sim.still = 0; }
      if (sim.still >= SLEEP_S - 1e-9) {
        sim.asleep = true;
        sim.v = [0, 0, 0];
        sim.w = [0, 0, 0];
        outOfFloor(piece);
      }
      draw(piece);
      if (sim.asleep) {
        piece.rested = true;
        state.queue.push({ id: piece.id, n: piece.shape.n, line: restLine(piece) });
      }
    }
    return landed;
  }

  // ---- (bodies, slice 1) ragdolls ----
  // A piece or a corpse whose voxels are on more than one bone moves as a
  // ragdoll (Ragdoll): `setBody` makes it from its voxels (Cut.rigid's
  // body) where it is drawn now; one of a single bone, or an item, keeps
  // the rigid shape (`setShape`), as before. It starts as a rigid piece
  // does (one found at rest asleep, one a strike freed when released, with
  // the server's velocity). Moving, it is drawn by its own bones; asleep,
  // its `at` and `frozen` are read back from them (Ragdoll.pieceAt) and
  // its rest is reported with its folded pose (`rest <id> <at 7> 42 <pose
  // ints>`). A bone meeting the place faster than `rag.blow_speed` queues
  // a landing (`fall <id> <top mm> 0 <pose> <at 7>`, at most one per
  // `rag.land_ms`), `top` the lowest point now plus how far its mass
  // centre fell since the last. `env`: { gravity, now, place?, water?:
  // (x, z) → { level, flow } | null, rag?: Ragdoll's knobs }.
  // `o`: { density (kg/m³), voxelM (m) }. Returns whether it is a ragdoll.
  function setBody(rig, piece, body, half, o = {}) {
    if (!window.Ragdoll || piece.kind === ITEM || !body || !body.count) return false;
    const drawn = bones(rig, piece);
    const rd = window.Ragdoll.make(rig, body, half, drawn, { density: o.density, voxelM: o.voxelM, frozen: piece.frozen });
    const was = piece.rag;
    if (!rd) {
      if (was) {
        // one bone left: a rigid piece from where the ragdoll's lies
        if (piece.sim) {
          const pa = window.Ragdoll.pieceAt(was, piece.frozen || []);
          piece.at = pa.at;
          piece.frozen = pa.frozen;
          piece.bones = null;
          piece.loaded = true;
          piece.rested = false;
        }
        piece.rag = null;
        piece.sim = null;
      }
      return false;
    }
    piece.rag = rd;
    piece.shape = { n: body.count, rag: true, half };
    if (was && piece.sim) {
      // what is left may lie differently: it moves again from where it is
      rd.top = window.Ragdoll.centre(rd)[1];
      window.Ragdoll.wake(rd);
      piece.rested = false;
      piece.sim.asleep = false;
    } else if (was === undefined || was === null) piece.sim = null;
    return true;
  }
  const facade = (rd) => ({ asleep: rd.asleep, landed: rd.landed, touch: 0, touchAt: rd.touchAt, c: window.Ragdoll.centre(rd), v: [0, 0, 0], w: [0, 0, 0] });
  // Gravity can keep a joint buzzing faster than the sleep threshold
  // even with the body flat on the floor. As for a rigid piece, measure
  // drift over the sleep interval. Weight by mass and inertia like the
  // ragdoll solver so a twitching finger cannot keep a corpse awake.
  const SLEEP_COS = Math.cos(SLEEP_SPIN * SLEEP_S / 2);
  function lyingStill(rd, c, dt) {
    if (!(rd.touch & 1) || c[1] - rd.touchAt[0][1] > KNEE) {
      rd.quiet = 0;
      return false;
    }
    const a = rd.anchor || (rd.anchor = new Float64Array(4 * rd.bodies.length));
    if (rd.quiet) {
      let turn = 0, inertia = 0;
      for (let i = 0; i < rd.bodies.length; i++) {
        const { q, I } = rd.bodies[i], j = i * 4;
        turn += I * Math.abs(q[0] * a[j] + q[1] * a[j + 1] + q[2] * a[j + 2] + q[3] * a[j + 3]);
        inertia += I;
      }
      const drift = Math.hypot(c[0] - rd.atRest[0], c[1] - rd.atRest[1], c[2] - rd.atRest[2]);
      if (drift < SLEEP_SPEED * SLEEP_S && turn > inertia * SLEEP_COS) {
        rd.quiet += dt;
        return rd.quiet >= SLEEP_S - 1e-9;
      }
    }
    rd.atRest = c;
    for (let i = 0; i < rd.bodies.length; i++) a.set(rd.bodies[i].q, i * 4);
    rd.quiet = dt;
    return false;
  }
  function stepRag(state, piece, dt, env, landed, waiting) {
    const R = window.Ragdoll, rd = piece.rag, k = env.rag || R.DEFAULTS;
    if (!piece.sim) {
      if (piece.loaded) {
        if (piece.rested) { R.sleep(rd); rd.landed = true; } else R.wake(rd);
      } else if (piece.go || env.now - piece.seenAt >= RELEASE_AFTER_MS) R.start(rd, piece.vel);
      else return;
      piece.sim = facade(rd);
    }
    const sim = piece.sim;
    sim.touch = 0;
    if (rd.asleep) { sim.asleep = true; return; }
    if (waiting) return;
    if (!rd.wokeAt) rd.wokeAt = env.now || 1;
    const place = env.place || window.Place.current();
    const out = R.step(rd, dt, { gravity: env.gravity, place, water: env.water || null }, k);
    const c = R.centre(rd);
    sim.c = c;
    sim.touch = rd.touch;
    sim.touchAt = rd.touchAt;
    sim.asleep = rd.asleep;
    if (out.first) {
      sim.landed = true;
      landed.push({ id: piece.id, kind: piece.kind, at: (rd.touchAt[0] || c).slice() });
    }
    if (out.blow && !(env.now - rd.lastLand < k.landMs)) {
      rd.lastLand = env.now;
      const low = R.lowest(rd), top = low + Math.max(0, rd.top - c[1]);
      const pa = R.pieceAt(rd, piece.frozen || []);
      if (!piece.rag.rig.plan) state.falls.push(fallLine(piece.id, top, pa.frozen, pa.at)); // (a creature's shell takes no harm by its own fall)
      rd.top = c[1];
    }
    if (piece.kind === BODY && !rd.asleep && lyingStill(rd, c, dt)) R.sleep(rd);
    if (rd.asleep) restRag(state, piece, place);
  }
  // A ragdoll put to sleep: lifted out of the floor, read back, reported.
  function restRag(state, piece, place) {
    const R = window.Ragdoll, rd = piece.rag;
    const d = R.sunk(rd, place || window.Place.current());
    if (d > 0) R.lift(rd, d);
    const pa = R.pieceAt(rd, piece.frozen || []);
    piece.at = pa.at;
    piece.frozen = pa.frozen;
    piece.bones = null;
    piece.rested = true;
    rd.wokeAt = 0;
    rd.quiet = 0;
    rd.top = R.centre(rd)[1];
    if (piece.sim) { piece.sim.asleep = true; piece.sim.c = R.centre(rd); }
    state.queue.push({ id: piece.id, n: piece.shape.n, line: restLine(piece) + ` ${pa.frozen.length} ` + pa.frozen.map((v) => Math.round(v) || 0).join(" ") });
  }
  // Keep the awake budget even when several bodies arrive in one frame.
  // A fall waiting for a slot must never report its standing pose as a rest.
  function awakeAtMost(state, env) {
    const R = window.Ragdoll;
    if (!R) return;
    const most = Math.max(0, Math.round((env.rag || R.DEFAULTS).awakeMax));
    const awake = [];
    for (const p of state.pieces.values()) {
      if (!p.rag || !p.shape || p.placed === false) continue;
      // Include the bodies stepRag will start on this very frame.
      const ready = p.loaded ? !p.rested : p.go || env.now - p.seenAt >= RELEASE_AFTER_MS;
      if (p.sim ? !p.rag.asleep : ready) awake.push(p);
    }
    if (awake.length <= most) return;
    if (most && awake.some((p) => p.kind === BODY)) {
      // Share simulation steps with loose limbs. Neither a body in water
      // nor an unending stream of debris can keep a new corpse upright.
      const waiting = new Set(awake);
      let i = (state.nextFall || 0) % awake.length;
      for (let n = 0; n < most; n++) {
        waiting.delete(awake[i]);
        i = (i + 1) % awake.length;
      }
      state.nextFall = i;
      return waiting;
    }
    // With just loose parts, keep the existing oldest-first sleep policy.
    const started = awake.filter((p) => p.sim);
    started.sort((a, b) => (a.rag.wokeAt || 0) - (b.rag.wokeAt || 0));
    for (const piece of started.slice(0, Math.max(0, started.length - most))) {
      R.sleep(piece.rag);
      restRag(state, piece, env.place);
    }
  }
  // `fall <id> <top mm> 0 <42 pose ints> <at 7>`: a piece's landing
  function fallLine(id, top, frozen, at) {
    const int = (v) => Math.round(v) || 0, q = normalise(at.slice(3, 7)), s = q[3] < 0 ? -1 : 1;
    return ["fall", id, int(top * 1000), 0, ...frozen.slice(0, 42).map(int), int(at[0] * 1000), int(at[1] * 1000), int(at[2] * 1000), ...q.map((v) => int(s * v * 10000))].join(" ");
  }
  // (bodies, slice 1) A blow's push `j` (kg·m/s, world) at `p` (world) on
  // piece `id`: a ragdoll's nearest bone takes it; a rigid piece as one
  // body of `kgPerVoxel` a voxel. Wakes it.
  function blow(state, id, p, j, kgPerVoxel) {
    const piece = state.pieces.get(id);
    if (!piece || !piece.sim || !piece.shape) return;
    if (piece.rag) {
      window.Ragdoll.impulse(piece.rag, p, j);
      piece.rag.quiet = 0;
      piece.rested = false;
      piece.sim.asleep = false;
      return;
    }
    const m = Math.max(1e-3, piece.shape.n * (kgPerVoxel || 0.0156));
    wake(piece);
    push(piece.sim, piece.shape.inertia, [p[0] - piece.sim.c[0], p[1] - piece.sim.c[1], p[2] - piece.sim.c[2]], [j[0] / m, j[1] / m, j[2] / m]);
  }
  // A ragdoll piece as a strike's target now: its `at` and folded pose
  // ({ at, folded }), or its `at` alone for a rigid one.
  function target(piece) {
    if (!piece.rag || !piece.sim || piece.rag.asleep) return piece.rag ? { at: piece.at, folded: piece.frozen && piece.frozen.length >= 42 ? piece.frozen : null } : { at: piece.at };
    const pa = window.Ragdoll.pieceAt(piece.rag, piece.frozen || []);
    return { at: pa.at, folded: pa.frozen };
  }

  // A piece falling asleep with a voxel corner under the floor (its contact
  // corners are a sample: a round one can rest between them) is lifted out.
  function outOfFloor(piece) {
    const sh = piece.shape, sim = piece.sim, p = sh.points;
    if (!p) return;
    const [x, y, z, w] = sim.q, r0 = 2 * (x * y + w * z), r1 = 1 - 2 * (x * x + z * z), r2 = 2 * (y * z - w * x);
    const reach = sh.half * (Math.abs(r0) + Math.abs(r1) + Math.abs(r2));
    let lo = Infinity;
    for (let i = 0; i < p.length; i += 3) lo = Math.min(lo, r0 * (p[i] - sh.c0[0]) + r1 * (p[i + 1] - sh.c0[1]) + r2 * (p[i + 2] - sh.c0[2]));
    lo += sim.c[1] - reach;
    // (the place's top under it: the arena, slice 1)
    const g = window.Place.groundAt(window.Place.current(), sim.c[0], sim.c[2], lo, 0.05);
    if (g !== null && lo < g) sim.c[1] += g - lo;
  }

  // `piece`'s transform set to the rigid matrix `m` (column-major 4×4; its
  // rotation orthonormal).
  function setAt(piece, m) {
    const tr = m[0] + m[5] + m[10];
    let q;
    if (tr > 0) {
      const s = 2 * Math.sqrt(tr + 1);
      q = [(m[6] - m[9]) / s, (m[8] - m[2]) / s, (m[1] - m[4]) / s, s / 4];
    } else if (m[0] > m[5] && m[0] > m[10]) {
      const s = 2 * Math.sqrt(1 + m[0] - m[5] - m[10]);
      q = [s / 4, (m[4] + m[1]) / s, (m[8] + m[2]) / s, (m[6] - m[9]) / s];
    } else if (m[5] > m[10]) {
      const s = 2 * Math.sqrt(1 + m[5] - m[0] - m[10]);
      q = [(m[4] + m[1]) / s, s / 4, (m[9] + m[6]) / s, (m[8] - m[2]) / s];
    } else {
      const s = 2 * Math.sqrt(1 + m[10] - m[0] - m[5]);
      q = [(m[8] + m[2]) / s, (m[9] + m[6]) / s, s / 4, (m[1] - m[4]) / s];
    }
    piece.at = [m[12], m[13], m[14], ...normalise(q)];
  }

  // Items (kind 2) not yet moving. An item's transform maps its weapon's
  // own model frame (metres; Weapons.model's cells as Attack.itemMatrix
  // draws them) into the world. A new one (a strike just dropped it) stays
  // where `swordAt` puts it, the clone's sword's world matrix now, until it
  // is released; one loaded that never reported a rest falls from
  // DROP_HEIGHT above `dropAt` (the clone's stored place), once that is
  // known (not null). A new one with no sword to follow drops the same way.
  // One the player put down (origin PLAYER: a swap gave up a weapon with no
  // home place) falls at once from FEET_HEIGHT above `feetAt` (world, where
  // the player stands; given, else as above). One the player's hand let go
  // (origin PLAYER, `fromHand` set by the caller: the hand or its grip was
  // lost) falls at once from `handAt`, the player's weapon's world matrix
  // as last drawn (given, else from the feet).
  // `waits(origin)` says whether a running cut strikes the body an item
  // came from (Bout.holding): such an item waits for that cut's reveal at
  // its body's hand (the player's: `handAt`, else its feet; any other's:
  // `swordAt`, else `dropAt`), as the clone's always did; one whose body no
  // cut strikes is placed at once and falls (the clone's from `swordAt`,
  // else `dropAt`). Omitted, only the player's are not waited for (as
  // before a second fighter).
  const DROP_HEIGHT = 1, FEET_HEIGHT = 0.5, PLAYER = 1;
  const DROP_TURN = [0, 0, Math.sin((35 * Math.PI) / 180), Math.cos((35 * Math.PI) / 180)]; // 70° off upright
  // Of a body's hands' last records (`records`: { item, weapon, at (a
  // world matrix; null: not known), heldAt (ms) }), the one dropped item
  // `piece` (its weapon `item`) starts from (3D-1): the latest record of
  // that weapon (of two of one kind, one whose item is not held now,
  // `heldNow`: the item ids the body still holds), else the latest of any;
  // null when none is known. With `claimed` (a Set kept for one frame) a
  // record another piece took this frame is passed over while another
  // will do, and the one chosen is added to it: two of one kind dropped
  // together start at two different hands.
  function dropRecord(records, piece, heldNow, claimed) {
    const known = records.filter((r) => r && r.at), free = claimed ? known.filter((r) => !claimed.has(r)) : known;
    const latest = (list) => list.slice().sort((a, b) => b.heldAt - a.heldAt)[0] || null;
    const ofKind = (list) => {
      const match = list.filter((r) => r.weapon === piece.item), gone = match.filter((r) => !heldNow || !heldNow.has(r.item));
      return latest(match.length > 1 && gone.length ? gone : match);
    };
    const r = ofKind(free) || ofKind(known) || latest(free) || latest(known);
    if (r && claimed) claimed.add(r);
    return r;
  }

  function placeItems(state, swordAt, dropAt, feetAt, handAt, waits = (origin) => origin !== PLAYER) {
    const above = (p, h) => [p[0], p[1] + h, p[2], ...DROP_TURN];
    // (each may be asked per item, `(piece) => matrix | null`: a body that
    // held two lets each fall from its own hand, 3D-1)
    const swordOf = typeof swordAt === "function" ? swordAt : () => swordAt, handOf = typeof handAt === "function" ? handAt : () => handAt;
    // (dropped gear lies where it fell: where a body with no hand to drop
    // from lets go, asked per item, its own body's place)
    const dropOf = typeof dropAt === "function" ? dropAt : () => dropAt;
    for (const piece of state.pieces.values()) {
      if (piece.kind !== ITEM || piece.sim) continue;
      const swordAt = swordOf(piece), handAt = handOf(piece), dropAt = dropOf(piece);
      const mine = piece.origin === PLAYER, held = !!waits(piece.origin);
      // where a waiting item follows its own body's hand until released
      // (also once no cut strikes that body any more: the reveal or the
      // late reply lets it go), or falls from when none; a player's item
      // not placed and with no feet to fall at follows the clone's sword
      // (as before); one already let go (`go`) stays where it was put
      const own = mine ? handAt : swordAt;
      const follow = mine && !held && !piece.placed ? swordAt : mine && piece.go ? null : own;
      const fall = mine && held ? feetAt : dropAt;
      // (weapon damage, slice 3: what broke off a weapon starts where it
      // broke, its body's hand, and falls at once)
      const broke = piece.item === "debris" && !piece.placed && !piece.loaded ? (mine ? handAt : swordAt) : null;
      if (broke) {
        setAt(piece, broke);
        piece.placed = piece.placedHere = true;
        piece.go = true;
      } else if (mine && !held && !piece.placed && piece.fromHand && handAt) {
        setAt(piece, handAt);
        piece.placed = piece.placedHere = true;
        piece.go = true; // (nothing to wait for: the player's own changes are shown at once)
      } else if (mine && !held && !piece.placed && feetAt) {
        piece.at = above(feetAt, FEET_HEIGHT);
        piece.placed = piece.placedHere = true;
        piece.go = true; // nothing to wait for: no cut put it down
      } else if (!mine && !held && !piece.placed && !piece.loaded && (swordAt || dropAt)) {
        // another body's, let go outside any cut that strikes it: at once
        if (swordAt) setAt(piece, swordAt);
        else piece.at = above(dropAt, DROP_HEIGHT);
        piece.placed = piece.placedHere = true;
        piece.go = true;
      } else if (!piece.loaded && follow) {
        setAt(piece, follow);
        piece.placed = piece.placedHere = true;
      } else if (!piece.placed && fall) {
        piece.at = above(fall, mine && held ? FEET_HEIGHT : DROP_HEIGHT);
        piece.placed = piece.placedHere = true;
      }
    }
  }

  // The player walking: feet at `feet` (world), moving at `vel` (m/s). A
  // piece asleep below the knee within reach of the feet is pushed along
  // with half the player's ground speed, and woken.
  // (Bodies, slice 1) A ragdoll is pushed out of the walker's hull (radius
  // `o.radius`, `o.height` tall) and given `o.share` of its speed;
  // returns the kg pushed (the walker is slowed by it).
  function nudge(state, feet, vel, o = {}) {
    const speed = Math.hypot(vel[0], vel[2]);
    if (speed < NUDGE_MIN_SPEED) return 0;
    let kg = 0;
    for (const piece of state.pieces.values()) {
      if (piece.rag) {
        if (!piece.sim) continue;
        const k = window.Ragdoll.push(piece.rag, feet, o.radius || 0.3, o.height || 1.8, vel, o.share === undefined ? NUDGE_SHARE : o.share);
        if (k > 0) { kg += k; piece.rag.quiet = 0; piece.rested = false; piece.sim.asleep = false; }
        continue;
      }
      const sim = piece.sim;
      if (!sim || !sim.asleep || sim.c[1] > KNEE) continue;
      if (Math.hypot(sim.c[0] - feet[0], sim.c[2] - feet[2]) > NUDGE_REACH) continue;
      wake(piece);
      sim.v = [vel[0] * NUDGE_SHARE, 0, vel[2] * NUDGE_SHARE];
    }
    return kg;
  }

  // The `rest` line for `piece` where it is drawn: `rest <id> <x> <y> <z>
  // <qx> <qy> <qz> <qw>`, mm and the unit quaternion × 10000 with w ≥ 0.
  function restLine(piece) {
    const [x, y, z] = piece.at, q = normalise(piece.at.slice(3, 7)), s = q[3] < 0 ? -1 : 1;
    const int = (v) => Math.round(v) || 0;
    return ["rest", piece.id, int(x * 1000), int(y * 1000), int(z * 1000), ...q.map((v) => int(s * v * 10000))].join(" ");
  }

  // The `rest` lines queued since the last call (each sent once), but for
  // pieces gone since or whose voxels changed since (they will rest again).
  function reports(state) {
    const out = [];
    for (const r of state.queue) {
      const piece = state.pieces.get(r.id);
      if (piece && piece.shape && piece.shape.n === r.n && piece.rested) out.push(r.line);
    }
    state.queue.length = 0;
    // (bodies, slice 1: and the ragdolls' landings)
    for (const line of state.falls) out.push(line);
    state.falls.length = 0;
    return out;
  }

  // The frozen pose's own bone matrices for `piece` (kept on it).
  function frozenBones(rig, piece) {
    if (!piece.bones || piece.bones.length !== 16 * rig.bones.length) {
      const f = piece.frozen && piece.frozen.length >= 5 ? piece.frozen : [0, 0, 0, 0, 0];
      const { root, angles } = pose(rig, f);
      piece.bones = window.Rig.matrices(rig, root, window.Rig.clamp(rig, angles));
    }
    return piece.bones;
  }

  // (Deathmatch, slice 6: many corpses made cheap) Whether `piece` (a
  // corpse, a part, an item lying) is frozen at `now` (ms): asleep `ms` or
  // longer (0: never). Frozen, it is drawn as it lay when it froze (a
  // corpse's bones kept), its shadow kept with the place's, not drawn out
  // of the view, and nothing is worked out for it a frame; anything that
  // wakes it (a blow, a walker's push, new voxels, a fall, a hand taking
  // it) thaws it, and it freezes again once it has slept `ms` more.
  function settled(piece, now, ms) {
    const asleep = !!piece.sim && piece.sim.asleep && piece.placed !== false;
    if (!asleep || !(ms > 0)) { piece.sleptAt = null; return false; }
    if (piece.sleptAt === null || piece.sleptAt === undefined) piece.sleptAt = now;
    return now - piece.sleptAt >= ms;
  }

  return {
    create, sync, disconnected, release, reset, unlisted, FIRST_LOOSE, list, transform, pose, bones, frozenBones,
    setShape, step, nudge, restLine, reports, setAt, placeItems, dropRecord, ITEM, BODY, setBody, blow, target, settled, jointsOf, intsOf,
  };
})();
