// The bow (ranged, part 1, slice 1; the design is
// docs/superpowers/specs/2026-12-03-ranged-bow-design.md). Pure functions
// of their arguments; main.js keeps the state.
//
// - The things: a bow is a weapon row with a `bows` row in the arms frame
//   (its draw weight, per mille of the default body's muscle, and its
//   full-draw speed, mm/s). Its quiver of QUIVER arrows (real items, ids
//   from FIRST) goes wherever it goes; the `floor` frame's `arrows` block
//   (Net) says where each arrow is: in a quiver, in flight, in the room
//   (stuck or lying: a transform) or lodged in a body (in a part's frame).
// - The draw (the server's rule, game/src/shot.rs, restated): a full draw
//   takes shot.draw_ms × draw weight ÷ muscle, never under
//   shot.draw_min_ms (fullMs); under the draw weight × shot.reach_pm a body
//   never draws fully (capPm); the least that looses is shot.least_pm.
//   Holding it costs wind (holdCost: shot.hold_wind a second at full draw,
//   × draw weight ÷ muscle).
// - The flight: real gravity, and drag of speed² over mass (shot.drag_pm:
//   the speed lost a metre by a REF_KG arrow, in thousandths of a per
//   mille), stepped so that no stretch is longer than STEP_M (fly).
// - The room: the floor is packed earth (a point sticks at the angle it
//   came in, sunk by its speed), the walls stone (it drops at their foot),
//   the racks' wood holds a point (meets, landing, stuckAt).
// - The hit mark (slice 1b): where the arrow would land now (markAt).
window.Bow = (() => {
  const FIRST = 1 << 21, QUIVER = 10;
  const G = 9.81;
  // the arrow the drag knob is stated for (kg): the seed's 64 g arrow
  const REF_KG = 0.064;
  // the longest stretch of flight tested at once (m): finer than any body
  const STEP_M = 0.05;
  // the room (m): its walls' half width (Render.ARENA_HALF), the racks'
  // wood on the ±z walls (Rack's two rows: x within RACK_X, y within RACK_Y)
  const ROOM = 12, RACK_X = [-3.9, 8.1], RACK_Y = [0.9, 2.3];
  // the deepest a point goes into earth and into wood (m), and how deep a
  // metre a second takes it; under STICK_M it falls; under these sines of
  // the angle into a surface it skids and falls
  const EARTH_MOST = 0.3, EARTH_PER = 0.004, WOOD_MOST = 0.08, WOOD_PER = 0.0016, VOXEL_M = 0.02;
  const EARTH_SIN = 0.14, WOOD_SIN = 0.4;
  // the arrow's length from tail to tip as drawn (m): its model's tip row
  const LENGTH_M = 0.73;
  // draw ids for the arrows: DRAW + (arrow − FIRST − 2)
  const DRAW = 940;

  const num = (v, or) => (Number.isFinite(Number(v)) ? Number(v) : or);
  function knobs(values) {
    const v = values || {};
    return {
      drawMs: num(v["shot.draw_ms"], 900000) / 1000,
      drawMinMs: num(v["shot.draw_min_ms"], 500000) / 1000,
      reachPm: num(v["shot.reach_pm"], 700),
      nockMs: num(v["shot.nock_ms"], 600000) / 1000,
      leastPm: num(v["shot.least_pm"], 250),
      stickVoxels: num(v["shot.stick_voxels"], 2000) / 1000,
      dragPm: num(v["shot.drag_pm"], 1270),
      holdWind: num(v["shot.hold_wind"], 40000) / 1000,
      mark: num(v["shot.mark"], 1000) > 0,
    };
  }

  // ---- the draw ----
  const fullMs = (k, drawPm, musclePm) => Math.max(1, Math.max(k.drawMinMs, (k.drawMs * Math.max(0, drawPm)) / Math.max(1, musclePm)));
  function capPm(k, drawPm, musclePm) {
    const need = (Math.max(1, drawPm) * Math.max(1, k.reachPm)) / 1000;
    return musclePm >= need ? 1000 : Math.min(1000, (Math.max(0, musclePm) * 1000) / need);
  }
  const sharePm = (k, drawPm, musclePm, heldMs) => Math.min((Math.max(0, heldMs) * 1000) / fullMs(k, drawPm, musclePm), capPm(k, drawPm, musclePm));
  // The wind a frame of `dt` s of holding a draw at `sharePm` costs.
  const holdCost = (k, drawPm, musclePm, share, dt) => k.holdWind * (share / 1000) * (Math.max(0, drawPm) / Math.max(1, musclePm)) * Math.max(0, dt);

  // The bow body `body` holds in both hands ({ item, weapon, row }: its
  // `bows` row), from Net's `holds` and the arms frame; null.
  function held(holds, arms, body) {
    const l = holds && holds.get(`${body}:0`), r = holds && holds.get(`${body}:1`);
    if (!l || !r || l.item !== r.item || !r.weapon) return null;
    const row = arms && arms.bows && arms.bows[r.weapon];
    return row ? { item: r.item, weapon: r.weapon, row } : null;
  }
  // The bow body `body` carries, in a hand or on its back (Net's `stowed`
  // map body → { item, weapon }), its item id; null.
  // (the change-over: or on its own place on the back, `backs`, Net's)
  function carried(holds, stowed, arms, body, backs) {
    const isBow = (h) => !!h && !!h.weapon && !!(arms && arms.bows && arms.bows[h.weapon]);
    for (const k of [`${body}:1`, `${body}:0`]) if (holds && isBow(holds.get(k))) return holds.get(k).item;
    const b = backs && backs.get(body);
    if (isBow(b)) return b.item;
    const s = stowed && stowed.get(body);
    return isBow(s) ? s.item : null;
  }
  // Whether a press of the sheathe key changes over (the server's rule,
  // game/src/rack.rs stow and draw): the bow is in hand, or on the back
  // (`backs`) with the hand holding a weapon or both hands empty and
  // nothing stowed. The line to send then (`stow`/`draw` by `hand`), or
  // null: the key does what it does without a bow.
  function changeOver(holds, stowed, backs, arms, body, hand) {
    const h = hand === "left" || hand === 0 ? 0 : 1;
    const inHand = holds && holds.get(`${body}:${h}`);
    const who = body === 1 ? "" : `${body} `;
    if (held(holds, arms, body)) return `stow ${who}${holds.get(`${body}:1`) ? 1 : h}`;
    if (!(backs && backs.has(body))) return null;
    if (inHand) return `stow ${who}${h}`;
    const other = holds && holds.get(`${body}:${1 - h}`);
    if (other) return `stow ${who}${1 - h}`;
    if (!(stowed && stowed.has(body))) return `draw ${who}${h}`;
    return null;
  }
  // The arrows in bow `bow`'s quiver, by slot: [{ arrow, slot }].
  function quiver(arrows, bow) {
    const out = [];
    for (const [arrow, a] of arrows || []) if (a.kind === "quiver" && a.bow === bow) out.push({ arrow, slot: a.slot });
    return out.sort((x, y) => x.slot - y.slot);
  }
  // An arrow's mass, kg, from the arms frame's arrow row (its weight_g).
  function massKg(arms) {
    const row = arms && arms.weapons && arms.weapons.arrow;
    const g = row && Number(row.weight_g);
    return g > 0 ? g / 1000 : REF_KG;
  }

  // ---- the flight ----
  // The drag a metre for an arrow of `kg` (fraction of speed lost a metre).
  const dragPerM = (k, kg) => (Math.max(0, k.dragPm) / 1e6) * (REF_KG / Math.max(1e-3, kg));
  // One step of `dt` s of state { p, v } (m, m/s): gravity and drag
  // (dv = −c |v| v dt, c the drag a metre), semi-implicit. A new state.
  function step(s, dt, c) {
    const sp = Math.hypot(s.v[0], s.v[1], s.v[2]);
    const f = 1 / (1 + c * sp * dt);
    const v = [s.v[0] * f, (s.v[1] - G * dt) * f, s.v[2] * f];
    return { p: [s.p[0] + v[0] * dt, s.p[1] + v[1] * dt, s.p[2] + v[2] * dt], v };
  }
  // The flight of state `s` over `dt` s, in steps of at most STEP_M:
  // [{ from, to (states) }].
  function fly(s, dt, c) {
    const sp = Math.max(1, Math.hypot(s.v[0], s.v[1], s.v[2]) + G * dt);
    const n = Math.max(1, Math.ceil((sp * dt) / STEP_M));
    const out = [];
    let cur = s;
    for (let i = 0; i < n; i++) {
      const next = step(cur, dt / n, c);
      out.push({ from: cur, to: next });
      cur = next;
    }
    return out;
  }
  // The arrow as a blade (Bout.firstTouch's): its tail and tip (m) for a
  // tip at `p` flying along `v`.
  function blade(p, v) {
    const l = Math.hypot(v[0], v[1], v[2]) || 1;
    return { base: [p[0] - (v[0] / l) * LENGTH_M, p[1] - (v[1] / l) * LENGTH_M, p[2] - (v[2] / l) * LENGTH_M], tip: p.slice(), thrust: true };
  }
  // Its velocity as it leaves: the look `dir` (unit) at the bow's speed
  // × the share, plus the archer's own `body` velocity (m/s), held to
  // WALK_MOST (the server's).
  const WALK_MOST = 4;
  function leaving(dir, speedMs, share, body) {
    let b = body || [0, 0, 0];
    const bl = Math.hypot(b[0], b[1], b[2]);
    if (bl > WALK_MOST) b = b.map((x) => (x * WALK_MOST) / bl);
    const l = Math.hypot(dir[0], dir[1], dir[2]) || 1;
    return [0, 1, 2].map((i) => (dir[i] / l) * speedMs * share + b[i]);
  }

  // ---- the room ----
  // Where the stretch a → b (tip positions, m) first leaves the room:
  // { kind: "floor" | "wall" | "wood", at (m), u (0..1 along), normal }, or
  // null. The floor is y = 0; the walls |x|, |z| = ROOM; a wall at z = ±ROOM
  // where a rack hangs (RACK_X on the −z wall, its mirror on the +z) is
  // wood.
  function meets(a, b) {
    let best = null;
    const tryPlane = (axis, at, normal) => {
      const da = a[axis] - at, db = b[axis] - at;
      if ((da > 0 && db > 0) || (da < 0 && db < 0) || da === db) return;
      const u = da / (da - db);
      if (!(u >= 0 && u <= 1) || (best && best.u <= u)) return;
      best = { u, at: [0, 1, 2].map((k) => a[k] + (b[k] - a[k]) * u), normal, axis, side: at };
    };
    if (a[1] > 0 && b[1] <= 0) tryPlane(1, 0, [0, 1, 0]);
    if (a[0] < ROOM && b[0] >= ROOM) tryPlane(0, ROOM, [-1, 0, 0]);
    if (a[0] > -ROOM && b[0] <= -ROOM) tryPlane(0, -ROOM, [1, 0, 0]);
    if (a[2] < ROOM && b[2] >= ROOM) tryPlane(2, ROOM, [0, 0, -1]);
    if (a[2] > -ROOM && b[2] <= -ROOM) tryPlane(2, -ROOM, [0, 0, 1]);
    if (!best) return null;
    let kind = best.axis === 1 ? "floor" : "wall";
    if (best.axis === 2) {
      const x = best.side < 0 ? best.at[0] : -best.at[0];
      if (x >= RACK_X[0] && x <= RACK_X[1] && best.at[1] >= RACK_Y[0] && best.at[1] <= RACK_Y[1]) kind = "wood";
    }
    return { kind, at: best.at, u: best.u, normal: best.normal };
  }
  // A quaternion [x, y, z, w] turning +y to unit `d` (the server's
  // shot::quat_to, unscaled).
  function quatTo(d) {
    const l = Math.hypot(d[0], d[1], d[2]);
    if (!(l > 0)) return [0, 0, 0, 1];
    const u = d.map((c) => c / l);
    let q = [u[2], 0, -u[0], 1 + u[1]];
    if (q[3] < 1e-6) q = [1, 0, 0, 0];
    const n = Math.hypot(q[0], q[1], q[2], q[3]);
    return q.map((c) => c / n);
  }
  // `v` turned by quaternion `q`.
  function rotate(q, v) {
    const [x, y, z, w] = q;
    const t = [2 * (y * v[2] - z * v[1]), 2 * (z * v[0] - x * v[2]), 2 * (x * v[1] - y * v[0])];
    return [v[0] + w * t[0] + (y * t[2] - z * t[1]), v[1] + w * t[1] + (z * t[0] - x * t[2]), v[2] + w * t[2] + (x * t[1] - y * t[0])];
  }
  // The `land` transform (mm, quaternion × 10000) of an arrow whose tip is
  // at `tip` (m) pointing along `dir`.
  const transform = (tip, dir) => [...tip.map((c) => Math.round(c * 1000)), ...quatTo(dir).map((c) => Math.round(c * 10000))];
  // Lying flat on the floor at (x, z) along the level part of `dir`.
  function lying(at, dir) {
    let d = [dir[0], 0, dir[2]];
    if (!(Math.abs(d[0]) + Math.abs(d[2]) > 0)) d = [0, 0, 1];
    const x = Math.max(-ROOM + 0.1, Math.min(ROOM - 0.1, at[0])), z = Math.max(-ROOM + 0.1, Math.min(ROOM - 0.1, at[2]));
    return transform([x, 0.006, z], d);
  }
  // Where an arrow meeting the room (`m`, meets's) at velocity `v` comes
  // to rest: `land`'s transform, stuck (sunk by its speed along its flight)
  // or lying (stone drops it at its foot; too shallow or too glancing a
  // point falls), and whether it stuck.
  function landing(m, v, k) {
    const sp = Math.hypot(v[0], v[1], v[2]);
    const d = sp > 0 ? v.map((c) => c / sp) : [0, -1, 0];
    const into = -(d[0] * m.normal[0] + d[1] * m.normal[1] + d[2] * m.normal[2]);
    const least = Math.max(1, k ? k.stickVoxels : 2) * VOXEL_M;
    if (m.kind === "floor" || m.kind === "wood") {
      const earth = m.kind === "floor";
      const sunk = Math.min(earth ? EARTH_MOST : WOOD_MOST, sp * (earth ? EARTH_PER : WOOD_PER));
      if (sunk >= least && into >= (earth ? EARTH_SIN : WOOD_SIN)) return { at: transform(m.at.map((c, i) => c + d[i] * sunk), d), stuck: true };
    }
    // (it falls: at the foot of a wall, a hand's width in; where it met
    // the floor)
    const foot = m.at.map((c, i) => c + m.normal[i] * 0.1);
    return { at: lying(foot, d), stuck: false };
  }

  // ---- drawing ----
  // The matrix (column-major, the model's frame: tail at the origin, +y to
  // the tip) of an arrow whose tip is at `tip` (m) pointing along `dir`,
  // into `out`.
  function matrix(tip, dir, out = new Float32Array(16)) {
    const l = Math.hypot(dir[0], dir[1], dir[2]) || 1, d = dir.map((c) => c / l);
    const q = quatTo(d);
    const xa = rotate(q, [1, 0, 0]), ya = rotate(q, [0, 1, 0]), za = rotate(q, [0, 0, 1]);
    out.set([xa[0], xa[1], xa[2], 0, ya[0], ya[1], ya[2], 0, za[0], za[1], za[2], 0,
      tip[0] - d[0] * LENGTH_M, tip[1] - d[1] * LENGTH_M, tip[2] - d[2] * LENGTH_M, 1]);
    return out;
  }
  // The same from a `land` transform (mm, quaternion × 10000).
  function matrixAt(at, out = new Float32Array(16)) {
    const q = at.slice(3, 7).map((c) => c / 10000), n = Math.hypot(...q) || 1;
    return matrix(at.slice(0, 3).map((c) => c / 1000), rotate(q.map((c) => c / n), [0, 1, 0]), out);
  }
  const drawId = (arrow) => DRAW + (arrow - FIRST - 2);
  const DRAWS = 2 * QUIVER;

  // The arrow lying or stuck nearest `pos` (m, feet) within `reach` (m,
  // level distance), facing or not: { arrow, d }; null.
  function nearest(arrows, pos, reach) {
    let best = null;
    for (const [arrow, a] of arrows || []) {
      if (a.kind !== "stuck") continue;
      const d = Math.hypot(a.at[0] / 1000 - pos[0], a.at[2] / 1000 - pos[2]);
      if (d <= reach && (!best || d < best.d)) best = { arrow, d };
    }
    return best;
  }

  // ---- the hit mark (slice 1b) ----
  // Where an arrow loosed now from `from` (m) along `dir` at `speed` (m/s)
  // would first meet the room, or a body (`hit(a, b)` → u in 0..1 or −1 for
  // the stretch a → b of its tip): the point (m), or null within `most` s.
  function markAt(from, vel, c, hit, most = 3) {
    let s = { p: from.slice(), v: vel.slice() };
    const dt = 1 / 60;
    for (let t = 0; t < most; t += dt) {
      for (const seg of fly(s, dt, c)) {
        const u = hit ? hit(seg.from, seg.to) : -1;
        const m = meets(seg.from.p, seg.to.p);
        if (u >= 0 && (!m || u <= m.u)) return [0, 1, 2].map((k) => seg.from.p[k] + (seg.to.p[k] - seg.from.p[k]) * u);
        if (m) return m.at;
        s = seg.to;
      }
    }
    return null;
  }

  return {
    FIRST, QUIVER, G, REF_KG, STEP_M, ROOM, LENGTH_M, DRAW, DRAWS, WALK_MOST,
    knobs, fullMs, capPm, sharePm, holdCost, held, carried, changeOver, quiver, massKg,
    dragPerM, step, fly, blade, leaving, meets, quatTo, rotate, transform, lying, landing,
    matrix, matrixAt, drawId, nearest, markAt,
  };
})();
