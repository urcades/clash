// Throwing (ranged, part 2, slice 1; the design is
// docs/superpowers/specs/2026-12-05-throwing-design.md). Pure functions of
// their arguments, for either body (the clone will call them as the player
// does, as Archer uses Bow); main.js keeps the state.
//
// - What is thrown: a held weapon or shield whose row has a shape in the
//   arms frame's `throws` ("point", "tumble", "flat"); the gloves and the
//   fist have none (shapeOf). (Slice 3: the bow is thrown, end over end, a
//   weak blow, its arrows left with the thrower: the server's.)
// - The wind-up: Y held with a hand's attack button; a full one takes
//   throw.windup_ms (sharePm); under throw.least_pm nothing is thrown.
// - The speed (the server's rule, game/src/throw.rs, restated: fullSpeed):
//   ½ (M + SHARE_KG) v² = F × throw.arc_mm, F the arm's push read at a
//   metre (ARM_PUSH_NMM ÷ 1000 N) × the hands on it (two as TWO_HANDS) ×
//   the body's muscle × an arrow in the arm (lodged.arm_pm); × the
//   wind-up's share; plus the thrower's own motion (held to a walk).
// - The flight (start, attitude, blade): its balance point flies under
//   gravity and drag (Bow.fly; the drag shot.drag_pm scaled by the thing's
//   presented area over the arrow's and the arrow's mass over the thing's:
//   dragPerM). Its attitude by its shape, the same for the same throw
//   every time: point first, the point along its flight; end over end,
//   turning forward about its balance point in the upright plane of the
//   throw at its speed ÷ its length (rad/s), from upright, a blade's flat
//   to the flight, a hafted head's edge leading its turn; flat, its face
//   up, spinning about it at its speed ÷ its length.
// - What leads where it meets (variant): a point first thing its point; a
//   tumbling one its point when that leads within POINT_COS of its flight
//   and it is pointed, a hafted head's edge when its edge side leads, else
//   a blunt face (a blade's flat, a hilt, a head); a flat thing its rim.
// - Drawing (matrix): the weapon's model (Weapons.model's layout, as
//   Attack.swordMatrix places it; a shield's as Attack.plateMatrix) at its
//   attitude; the room's transform of it when it lands (pieceAt).
window.Throw = (() => {
  const ARM_PUSH_NMM = 40000, TWO_HANDS = 2, SHARE_KG = 0.146;
  // the arrow the drag knob is stated for: its mass (kg) and its shaft's
  // cross-section (m²: 10 × 10 mm)
  const REF_KG = 0.064, REF_AREA = 1e-4;
  // a thrower's own motion counts up to a walk (m/s; the server's)
  const WALK_MOST = 4;
  // a tumbling point leads within this cosine of its flight
  const POINT_COS = 0.8;
  // draw ids for things in flight or lodged: DRAW .. DRAW + DRAWS − 1
  const DRAW = 960, DRAWS = 24;

  const num = (v, or) => (Number.isFinite(Number(v)) ? Number(v) : or);
  function knobs(values) {
    const v = values || {};
    return {
      arcMm: num(v["throw.arc_mm"], 2000000) / 1000,
      windupMs: Math.max(1, num(v["throw.windup_ms"], 600000) / 1000),
      leastPm: num(v["throw.least_pm"], 250),
      dragPm: num(v["shot.drag_pm"], 1270),
      stickVoxels: num(v["shot.stick_voxels"], 2000) / 1000,
      armPm: num(v["lodged.arm_pm"], 600),
    };
  }

  const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const unit = (a, or = [0, 0, -1]) => { const l = Math.hypot(a[0], a[1], a[2]); return l > 1e-9 ? [a[0] / l, a[1] / l, a[2] / l] : or.slice(); };

  // The shape `weapon` (a row's name) is thrown in, or null: not thrown.
  const shapeOf = (arms, weapon) => (arms && arms.throws && weapon && typeof arms.throws[weapon] === "string" ? arms.throws[weapon] : null);

  // A row's figures for a throw: kg, its balance point from its base (m),
  // its whole extent from its base (lo, hi: m; its butt and its tip), its
  // length (base to tip, m: its zones'), and the area it presents to the
  // air flying as `shape` (m²).
  function figures(row, shape) {
    const parts = (row && Array.isArray(row.parts) ? row.parts : []).filter((p) => p && Number(p.weight_g) > 0);
    const len = Math.max(0.01, num(row && (row.length_mm ?? row.blade_mm), 1000) / 1000);
    let g = 0, first = 0, lo = 0, hi = len;
    for (const p of parts) {
      const w = Number(p.weight_g);
      g += w;
      first += (w * (Number(p.from_mm) + Number(p.to_mm))) / 2000;
      lo = Math.min(lo, Number(p.from_mm) / 1000);
      hi = Math.max(hi, Number(p.to_mm) / 1000);
    }
    const kg = Math.max(0.01, num(row && row.weight_g, g) / 1000 || g / 1000 || 0.5);
    const balance = g > 0 ? first / g : len / 2;
    let area = 0;
    if (shape === "point") for (const p of parts) area = Math.max(area, (Number(p.width_mm) * Number(p.thickness_mm)) / 1e6);
    else if (shape === "flat") area = (hi - lo) * Math.max(0, ...parts.map((p) => Number(p.thickness_mm) / 1000));
    else for (const p of parts) area += ((Number(p.to_mm) - Number(p.from_mm)) * Number(p.width_mm)) / 2e6;
    return { kg, balance, lo, hi, len, area: Math.max(REF_AREA, area) };
  }

  // The speed (m/s) `row` leaves the hand at after a full wind-up with
  // `hands` (1 or 2) on it, the body's muscle `pushPm` (per mille of the
  // default's) and `armPm` (1000, or lodged.arm_pm with an arrow in a
  // throwing arm): the server's integer rule.
  function fullSpeed(k, row, hands, pushPm = 1000, armPm = 1000) {
    const g = Math.max(0, Math.round(num(row && row.weight_g, 0)));
    const m = Math.max(1, g + SHARE_KG * 1000);
    const h = hands >= 2 ? TWO_HANDS : 1;
    const v2 = Math.floor((Math.floor((2 * ARM_PUSH_NMM * h * Math.max(0, pushPm) * Math.min(1000, Math.max(0, armPm))) / 1000) * Math.max(0, Math.round(k.arcMm))) / m);
    return Math.floor(Math.sqrt(v2)) / 1000;
  }
  const sharePm = (k, heldMs) => Math.min(1000, (Math.max(0, heldMs) * 1000) / k.windupMs);
  // The drag a metre (fraction of speed lost a metre) of a thing of
  // figures `fig`: the arrow's by its area and its mass.
  const dragPerM = (k, fig) => (Math.max(0, k.dragPm) / 1e6) * (fig.area / REF_AREA) * (REF_KG / Math.max(0.01, fig.kg));

  // Its velocity as it leaves: along `dir` at `speed` (m/s), plus the
  // thrower's own `body` velocity held to a walk.
  function leaving(dir, speed, body) {
    let b = body || [0, 0, 0];
    const bl = Math.hypot(b[0], b[1], b[2]);
    if (bl > WALK_MOST) b = b.map((x) => (x * WALK_MOST) / bl);
    const d = unit(dir);
    return [0, 1, 2].map((i) => d[i] * speed + b[i]);
  }

  // A thing's flight as it leaves: { s: { p (its balance point, m), v },
  // t (s since the throw), shape, fig, d0, u0, s0 (the throw's way, its
  // up and its right), spin (rad/s), hafted (an edged head on a haft) }.
  function start(row, shape, from, vel) {
    const fig = figures(row, shape);
    const d0 = unit(vel);
    let u0 = sub([0, 1, 0], d0.map((c) => c * d0[1]));
    if (Math.hypot(...u0) < 1e-6) u0 = [0, 0, -1];
    u0 = unit(u0);
    const s0 = unit(cross(d0, u0));
    const speed = Math.hypot(vel[0], vel[1], vel[2]);
    const zones = Array.isArray(row && row.zones) ? row.zones : [];
    const last = zones[zones.length - 1];
    const hafted = zones.length > 1 && !!last && last.contact === "edged";
    const spin = shape === "point" ? 0 : speed / Math.max(0.1, fig.hi - fig.lo);
    return { s: { p: from.slice(), v: vel.slice() }, t: 0, shape, fig, d0, u0, s0, spin, hafted, pointed: !!last && (!!last.pointed || last.contact === "piercing") };
  }

  // Its attitude at `t` s with velocity `v`: { a (base to tip, unit), e
  // (its model's x: a blade's edge, a hafted head's bit; a shield's
  // across) }.
  function attitude(f, t, v) {
    if (f.shape === "point") {
      const a = unit(v || f.s.v, f.d0);
      let e = sub(f.s0, a.map((c) => c * dot(f.s0, a)));
      if (Math.hypot(...e) < 1e-6) e = unit(cross(a, [0, 1, 0]), [1, 0, 0]);
      return { a, e: unit(e) };
    }
    if (f.shape === "flat") {
      const th = f.spin * t;
      const a = add(f.d0.map((c) => c * Math.cos(th)), f.s0, Math.sin(th));
      return { a, e: cross(a, f.u0) };
    }
    const th = Math.PI / 2 - f.spin * t;
    const a = add(f.d0.map((c) => c * Math.cos(th)), f.u0, Math.sin(th));
    const e = f.hafted ? add(f.d0.map((c) => c * Math.sin(th)), f.u0, -Math.cos(th)) : f.s0.slice();
    return { a, e };
  }

  // The thing as a blade (Bout.firstTouch's, the strike line's sample):
  // its base and tip (m: its zones' ends) with its balance point at `p`
  // and attitude `at`.
  function blade(f, p, at) {
    const base = add(p, at.a, -f.fig.balance);
    return { base, tip: add(base, at.a, f.fig.len) };
  }

  // What leads it into what it meets, flying along `v` at attitude `at`:
  // "point", "edge" or "blunt".
  function variant(f, at, v) {
    if (f.shape === "point") return "point";
    if (f.shape === "flat") return "blunt";
    const d = unit(v);
    if (f.pointed && dot(at.a, d) >= POINT_COS) return "point";
    if (f.hafted && dot(at.e, d) > 0) return "edge";
    return "blunt";
  }

  // The matrix (Float32Array(16), column-major) that places `row`'s model
  // (`voxelMetres` a cell) with its blade `b` ({ base, tip }) and model x
  // along `e`: a weapon as Attack.swordMatrix lays it (its base on its
  // centre line, half a cell in), a shield as Attack.plateMatrix (its
  // outline in the plane of a and e, its face along e × a).
  function matrix(row, b, e, voxelMetres, out = new Float32Array(16)) {
    const y = unit(sub(b.tip, b.base), [0, 1, 0]);
    let x = sub(e, y.map((c) => c * dot(e, y)));
    if (Math.hypot(...x) < 1e-6) x = unit(cross(y, [0, 1, 0]), [1, 0, 0]);
    x = unit(x);
    const z = cross(x, y);
    const plate = window.Attack && window.Attack.plateOf ? window.Attack.plateOf(row) : null;
    let o;
    if (plate) {
      const back = ((window.Attack.plateLayers(plate, voxelMetres * 1000) - 1) / 2) * voxelMetres;
      o = add(add(b.base, y, -plate.low / 1000), z, -back);
    } else o = add(add(b.base, y, voxelMetres / 2), x, voxelMetres / 2);
    out.set([x[0], x[1], x[2], 0, y[0], y[1], y[2], 0, z[0], z[1], z[2], 0, o[0], o[1], o[2], 1]);
    return out;
  }

  // A rotation matrix's (column-major, `m`) quaternion [x, y, z, w].
  function quatOf(m) {
    const [m00, m10, m20, m01, m11, m21, m02, m12, m22] = [m[0], m[1], m[2], m[4], m[5], m[6], m[8], m[9], m[10]];
    const tr = m00 + m11 + m22;
    let q;
    if (tr > 0) { const s = Math.sqrt(tr + 1) * 2; q = [(m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, s / 4]; }
    else if (m00 > m11 && m00 > m22) { const s = Math.sqrt(1 + m00 - m11 - m22) * 2; q = [s / 4, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s]; }
    else if (m11 > m22) { const s = Math.sqrt(1 + m11 - m00 - m22) * 2; q = [(m01 + m10) / s, s / 4, (m12 + m21) / s, (m02 - m20) / s]; }
    else { const s = Math.sqrt(1 + m22 - m00 - m11) * 2; q = [(m02 + m20) / s, (m12 + m21) / s, s / 4, (m10 - m01) / s]; }
    const n = Math.hypot(...q) || 1;
    return q.map((c) => c / n);
  }
  // The `land` transform of a model drawn with matrix `m` (its piece's
  // `at`: mm, a quaternion × 10000).
  const pieceAt = (m) => [m[12], m[13], m[14]].map((c) => Math.round(c * 1000)).concat(quatOf(m).map((c) => Math.round(c * 10000)));

  // Where its blade first leaves the room between `a` and `b` (blades):
  // Bow.meets for its base, its tip and its middle, the earliest: { kind,
  // at, u, normal, end ("tip", "base" or "mid") }, or null.
  function meets(a, b) {
    let best = null;
    const mid = (x) => x.base.map((c, i) => (c + x.tip[i]) / 2);
    for (const [end, pa, pb] of [["tip", a.tip, b.tip], ["base", a.base, b.base], ["mid", mid(a), mid(b)]]) {
      const m = window.Bow.meets(pa, pb);
      if (m && (!best || m.u < best.u)) best = { ...m, end };
    }
    return best;
  }
  // Whether a point meeting the room (`m`, meets's, by its tip) along `v`
  // sticks there (the bow's rule, Bow.landing with knobs `k`: earth or
  // wood, deep and steep enough by its speed), and how deep (m); 0: it
  // does not.
  function sticks(f, at, m, v, k) {
    if (!m || m.end !== "tip" || variant(f, at, v) !== "point") return 0;
    const L = window.Bow.landing(m, v, k);
    if (!L.stuck) return 0;
    const sp = Math.hypot(v[0], v[1], v[2]);
    const earth = m.kind === "floor";
    return Math.min(earth ? 0.3 : 0.08, sp * (earth ? 0.004 : 0.0016));
  }

  // Which draw id thing `item` takes (`used`: item → id now), or null when
  // all are taken.
  function drawId(used, item) {
    if (used.has(item)) return used.get(item);
    const taken = new Set(used.values());
    for (let i = 0; i < DRAWS; i++) if (!taken.has(DRAW + i)) { used.set(item, DRAW + i); return DRAW + i; }
    return null;
  }

  return { ARM_PUSH_NMM, TWO_HANDS, SHARE_KG, POINT_COS, DRAW, DRAWS, knobs, shapeOf, figures, fullSpeed, sharePm, dragPerM, leaving, start, attitude, blade, variant, matrix, quatOf, pieceAt, meets, sticks, drawId };
})();
