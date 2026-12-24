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
// - The draw seen (slice 1b, design section 13): how far the string is
//   pulled, eased back on a let-down and snapped forward on a loose
//   (showNew, showStep, loosed, meter); the pose that shows it, the same
//   for either body (pose: the bow arm straight along the look, the string
//   hand at the string and back toward the jaw, the arrow on the string,
//   the loose's kick and the next arrow fetched from the quiver over
//   shot.nock_ms); and the thin lines drawn with it (ribbon: the bent
//   string, the arrow in flight never thinner than FLIGHT_PX, the streak
//   behind it along the path it has flown, streak).
window.Bow = (() => {
  const FIRST = 1 << 21, QUIVER = 20; // (inventory, slice 2: a quiver holds 20)
  const G = 9.81;
  // the arrow the drag knob is stated for (kg): the seed's 64 g arrow
  const REF_KG = 0.064;
  // the longest stretch of flight tested at once (m): finer than any body
  const STEP_M = 0.05;
  // the room (m): the old room's walls' half width (what still reads it);
  // the racks' wood on their walls (Rack's two rows: x within RACK_X on
  // the player's rack's wall, mirrored on the clone's; y within RACK_Y)
  const ROOM = 12, RACK_X = [-3.9, 8.1], RACK_Y = [0.9, 2.3];
  // the deepest a point goes into earth and into wood (m), and how deep a
  // metre a second takes it; under STICK_M it falls; under these sines of
  // the angle into a surface it skids and falls
  const EARTH_MOST = 0.3, EARTH_PER = 0.004, WOOD_MOST = 0.08, WOOD_PER = 0.0016, VOXEL_M = 0.02;
  const EARTH_SIN = 0.14, WOOD_SIN = 0.4;
  // the arrow's length from tail to tip as drawn (m): its model's tip row
  const LENGTH_M = 0.73;
  // draw ids for the arrows: DRAW .. DRAW + DRAWS − 1, each arrow drawn
  // given the first free one (main's bowDrawArrows)
  // (inventory, slice 2: 600..719, clear of the throw's 960.. and the
  // pieces' 1000..; DRAW + (arrow − FIRST − 2) ran into both once the
  // quivers held 20 and the racks' loose arrows came)
  const DRAW = 600;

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
      // (slice 1b: the draw seen)
      streakM: num(v["shot.streak_mm"], 400000) / 1e6,
      streakMs: num(v["shot.streak_ms"], 40000) / 1000,
      letdownMs: num(v["shot.letdown_ms"], 400000) / 1000,
      recoilMs: num(v["shot.recoil_ms"], 250000) / 1000,
      trembleMs: num(v["shot.tremble_ms"], 2000000) / 1000,
    };
  }

  // ---- the draw ----
  const fullMs = (k, drawPm, musclePm) => Math.max(1, Math.max(k.drawMinMs, (k.drawMs * Math.max(0, drawPm)) / Math.max(1, musclePm)));
  function capPm(k, drawPm, musclePm) {
    const need = (Math.max(1, drawPm) * Math.max(1, k.reachPm)) / 1000;
    return musclePm >= need ? 1000 : Math.min(1000, (Math.max(0, musclePm) * 1000) / need);
  }
  const sharePm = (k, drawPm, musclePm, heldMs) => Math.min((Math.max(0, heldMs) * 1000) / fullMs(k, drawPm, musclePm), capPm(k, drawPm, musclePm));
  // (ranged part 3, slice 5b) A crossbow is spanned, not drawn: its row's
  // span_ms (the server's shot::SPAN_MS; 0 for a bow) × its draw weight ÷
  // the muscle; all or nothing, and spanned it holds forever at its full speed.
  const spans = (row) => Number(row && row.span_ms) > 0;
  const spanMs = (row, musclePm) => Math.max(1, (Number(row.span_ms) * Math.max(0, Number(row.draw_pm) || 0)) / Math.max(1, musclePm));
  const spanSharePm = (row, musclePm, heldMs) => (heldMs >= spanMs(row, musclePm) ? 1000 : 0);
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
  // (throwing, slice 3) The arrows body `body` carries with no bow (a bow
  // it threw left them with it; the next bow it holds takes them), by
  // slot: [{ arrow, slot }].
  function carriedBy(arrows, body) {
    const out = [];
    for (const [arrow, a] of arrows || []) if (a.kind === "carried" && a.body === body) out.push({ arrow, slot: a.slot });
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
  // (Weather, slice 4) `wind` (optional, [x, y, z] m/s: Gale.at): the drag
  // is the air's on the thing's speed through it, so a missile drifts
  // downwind, a light or draggy one more.
  function step(s, dt, c, wind) {
    const wx = wind ? wind[0] : 0, wz = wind ? wind[2] : 0, rx = s.v[0] - wx, rz = s.v[2] - wz;
    const sp = Math.hypot(rx, s.v[1], rz);
    const f = 1 / (1 + c * sp * dt);
    const v = [wx + rx * f, (s.v[1] - G * dt) * f, wz + rz * f];
    return { p: [s.p[0] + v[0] * dt, s.p[1] + v[1] * dt, s.p[2] + v[2] * dt], v };
  }
  // The flight of state `s` over `dt` s, in steps of at most STEP_M:
  // [{ from, to (states) }]. (Hazards, slice 2) With `wet` (p => whether
  // p is under water: Water.flight), a step that goes in keeps `keep` of
  // its speed (Water's `arrow` knob), and under water the drag is
  // WATER_DRAG times the air's (at least WATER_DRAG_MIN a metre).
  const WATER_DRAG = 60, WATER_DRAG_MIN = 0.5;
  // (Weather, slice 4) `wind` (optional): Gale.at's [x, y, z] m/s, or a
  // function of the point giving it.
  function fly(s, dt, c, wet, keep = 1, wind = null) {
    const sp = Math.max(1, Math.hypot(s.v[0], s.v[1], s.v[2]) + G * dt);
    const n = Math.max(1, Math.ceil((sp * dt) / STEP_M));
    const out = [];
    let cur = s;
    for (let i = 0; i < n; i++) {
      const inside = !!wet && wet(cur.p);
      const w = inside || !wind ? null : typeof wind === "function" ? wind(cur.p) : wind;
      const next = step(cur, dt / n, inside ? Math.max(WATER_DRAG_MIN, c * WATER_DRAG) : c, w);
      if (wet && !inside && wet(next.p)) next.v = next.v.map((x) => x * Math.max(0, Math.min(1, keep)));
      out.push({ from: cur, to: next });
      cur = next;
    }
    return out;
  }
  // (Rust core, slice 4) The flight `fly` gives, each step with `hit`: the
  // first of `bodies` (Bout.placed's, { centre, radius, rigid }) the
  // missile (`len` long, as `blade`) touches in it by `reach`, { u, v },
  // the least u, the first body of equals (Bout.firstTouch, body by body);
  // null for none. Steps after the first that touches have none asked
  // (`hit` undefined): the flight stops there. In the core
  // (crates/core/src/flight.rs) when it has loaded, line for line this.
  function flyTouching(s, dt, c, wet, keep, wind, len, bodies, reach) {
    if (keep === undefined) keep = 1;
    if (len === undefined) len = LENGTH_M;
    const Core = window.Core;
    if (Core && Core.ready && (!wind || typeof wind !== "function") && bodies.every((v) => v.rigid && v.rigid.local)) return Core.fly(s, dt, c, wet, keep, wind, len, bodies, reach);
    const out = fly(s, dt, c, wet, keep, wind);
    for (const seg of out) {
      const a = blade(seg.from.p, seg.from.v, len), b = blade(seg.to.p, seg.to.v, len);
      seg.hit = null;
      for (const v of bodies) {
        const u = window.Bout.firstTouch(a, b, [v], reach, [], null);
        if (u >= 0 && (!seg.hit || u < seg.hit.u)) seg.hit = { u, v };
      }
      if (seg.hit) break;
    }
    return out;
  }
  // The arrow as a blade (Bout.firstTouch's): its tail and tip (m) for a
  // tip at `p` flying along `v`.
  // (firearms, slice 1: a round's own short `len`)
  function blade(p, v, len = LENGTH_M) {
    const l = Math.hypot(v[0], v[1], v[2]) || 1;
    return { base: [p[0] - (v[0] / l) * len, p[1] - (v[1] / l) * len, p[2] - (v[2] / l) * len], tip: p.slice(), thrust: true };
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
  // Where the stretch a → b (tip positions, m) first meets the place
  // (Place.segment: the arena, slice 1): { kind: "floor" | "wall" |
  // "wood", at (m), u (0..1 along), normal (out of what it met) }, or null.
  // Earth is "floor" (a point sinks in), timber "wood", stone "wall"; the
  // racks' wood on their walls (RACK_X along the player's rack's wall,
  // mirrored on the clone's, RACK_Y up) is wood.
  function meets(a, b, place = window.Place.current()) {
    const m = window.Place.segment(place, a, b);
    if (!m) return null;
    const cls = window.Place.classOf(place, m.block);
    let kind = cls === "earth" ? "floor" : cls === "timber" ? "wood" : "wall";
    const wz = window.Rack ? Math.abs(window.Rack.WALL_Z) : ROOM;
    if (Math.abs(m.normal[2]) > 0.5 && Math.abs(Math.abs(m.at[2]) - wz) < 1e-6) {
      const x = m.at[2] < 0 ? m.at[0] : -m.at[0];
      if (x >= RACK_X[0] && x <= RACK_X[1] && m.at[1] >= RACK_Y[0] && m.at[1] <= RACK_Y[1]) kind = "wood";
    }
    return { kind, at: m.at, u: m.t, normal: m.normal, block: m.block };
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
  // Lying flat at (x, z) along the level part of `dir`, on the highest top
  // there at or below `at` (a hand over it: the floor under a bridge it
  // fell past), inside the field.
  function lying(at, dir, place = window.Place.current()) {
    let d = [dir[0], 0, dir[2]];
    if (!(Math.abs(d[0]) + Math.abs(d[2]) > 0)) d = [0, 0, 1];
    const f = place.field;
    const x = Math.max(f[0] + 0.1, Math.min(f[3] - 0.1, at[0])), z = Math.max(f[2] + 0.1, Math.min(f[5] - 0.1, at[2]));
    const g = window.Place.groundAt(place, x, z, at[1], 0.05);
    return transform([x, (g === null ? 0 : g) + 0.006, z], d);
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
  // (slice 2) An arrow in a shield (`at` its tip, mm, `dir` × 1000, in the
  // shield's model frame from its middle plane), placed by the matrix the
  // shield's model is drawn with (`m`, metres) whose middle plane is `back`
  // metres up its z: { p (its tip), d } in the world.
  function inShield(m, at, dir, back) {
    const l = [at[0] / 1000, at[1] / 1000, at[2] / 1000 + back];
    const p = [0, 1, 2].map((r) => m[r] * l[0] + m[4 + r] * l[1] + m[8 + r] * l[2] + m[12 + r]);
    const d = [0, 1, 2].map((r) => (m[r] * dir[0] + m[4 + r] * dir[1] + m[8 + r] * dir[2]) / 1000);
    return { p, d };
  }
  const DRAWS = 120;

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


  // ---- the draw seen (slice 1b) ----
  const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
  const smooth = (u) => { const x = clamp01(u); return x * x * (3 - 2 * x); };
  const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const unit3 = (a, or = [0, 0, -1]) => { const l = Math.hypot(a[0], a[1], a[2]); return l > 1e-9 ? [a[0] / l, a[1] / l, a[2] / l] : or.slice(); };
  const lerp3 = (a, b, u) => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
  // the pose eases on and off over POSE_MS; held at its most past
  // shot.tremble_ms the hands tremble, to TREMBLE_M over TREMBLE_RAMP_MS,
  // at about TREMBLE_HZ
  const POSE_MS = 200, TREMBLE_M = 0.004, TREMBLE_RAMP_MS = 1000, TREMBLE_HZ = 7;
  // the loose: the bow hand kicks KICK_FORWARD on and KICK_DOWN down, at
  // its most KICK_PEAK of the way through shot.recoil_ms, then settles;
  // the string hand opens and drops back (DROP_BACK, DROP_DOWN, DROP_OUT
  // to the body's right); fetching, its path bows ARC_OUT out to the right
  const KICK_FORWARD = 0.03, KICK_DOWN = 0.05, KICK_PEAK = 0.25;
  const DROP_BACK = 0.06, DROP_DOWN = 0.05, DROP_OUT = 0.04, ARC_OUT = 0.12;
  // the string hand's fingers (degrees of curl): hooked on the string,
  // open as it looses, closed on an arrow; the bow hand's round the grip
  const STRING_CURL = 55, OPEN_CURL = 0, ARROW_CURL = 70, BOW_CURL = 80;

  // How a body's draw looks: { pull (0..1: how far the string is drawn
  // back, as shown), drawing, fullAt (ms since it is held at its most, or
  // null), looseAt (ms of the last loose, or null), loosePull (the pull it
  // loosed at), t (the last step's ms), w (0..1: how far the pose is on) }.
  const showNew = () => ({ pull: 0, drawing: false, fullAt: null, looseAt: null, loosePull: 0, t: null, w: 0 });
  // A frame of it at `now` (ms): drawing at `share` of a full draw (0..1;
  // null: not drawing) whose most this body reaches is `cap` (0..1); not
  // drawing, the string eases forward (a let-down: a full draw's takes
  // shot.letdown_ms; out of wind the same). `on`: the pose is wanted (the
  // bow held, the body upright): it eases on and off over POSE_MS. `st`.
  function showStep(st, k, now, share, cap, on) {
    const dt = st.t === null ? 0 : Math.max(0, now - st.t);
    st.t = now;
    if (share !== null && share !== undefined) {
      st.pull = clamp01(share);
      st.drawing = true;
      if (st.pull > 0 && st.pull >= Math.min(1, cap) - 1e-6) { if (st.fullAt === null) st.fullAt = now; } else st.fullAt = null;
    } else {
      st.drawing = false;
      st.fullAt = null;
      st.pull = k.letdownMs > 0 ? Math.max(0, st.pull - dt / k.letdownMs) : 0;
    }
    st.w = on ? Math.min(1, st.w + dt / POSE_MS) : Math.max(0, st.w - dt / POSE_MS);
    return st;
  }
  // A loose at `now`: the string snaps forward at once.
  function loosed(st, now) {
    st.loosePull = st.pull;
    st.pull = 0;
    st.drawing = false;
    st.fullAt = null;
    st.looseAt = now;
  }
  // The draw meter's fill (Hud's charge, 0..1), or null: none shown.
  const meter = (st) => (st && st.pull > 0 ? st.pull : null);
  // Where a body's draw is at `now`: { pull, loosePull, recoil (0..1
  // through the loose's kick, or null), fetch (0..1 through fetching the
  // next arrow, shot.nock_ms, or null), dropShare (the share of the fetch
  // the hand spends dropping back from the string), tremble (0..1) }.
  function phases(st, k, now) {
    const since = st.looseAt === null ? Infinity : now - st.looseAt;
    return {
      pull: st.pull, loosePull: st.loosePull,
      recoil: k.recoilMs > 0 && since < k.recoilMs ? since / k.recoilMs : null,
      fetch: k.nockMs > 0 && since < k.nockMs ? since / k.nockMs : null,
      dropShare: k.nockMs > 0 ? Math.min(0.6, k.recoilMs / k.nockMs) : 0.6,
      tremble: st.fullAt === null ? 0 : clamp01((now - st.fullAt - k.trembleMs) / TREMBLE_RAMP_MS),
    };
  }

  // The draw's line (body frame, metres): the arrow lies along the look `d`
  // (unit) through the anchor `A` (by the jaw); the bow's grip is where
  // along it the bow arm, straight from its shoulder `S`, reaches (`reach`
  // m; the nearest point when it cannot); the string rests `brace` m
  // behind the grip and comes back to the anchor at full draw. { d, up (the
  // stave's way: square to d, as near up as it can be), anchor, grip,
  // brace (the string at rest), length (grip to anchor, m) }.
  // With `cant` (radians) the stave leans its top that far toward the
  // body's left (`side` its right, unit), and stands STAVE_OFF to the left
  // of the arrow, which passes it on its right: the look stays clear.
  function line(A, d, S, reach, brace, cant = 0, side = null) {
    const w = sub(A, S), b = dot3(d, w), disc = b * b - (dot3(w, w) - reach * reach);
    const t = Math.max(brace, disc >= 0 ? -b + Math.sqrt(disc) : -b);
    const grip = add(A, d, t);
    let up = unit3([-d[0] * d[1], 1 - d[1] * d[1], -d[2] * d[1]], [0, 0, 1]);
    const right = side ? unit3(sub(side, d.map((x) => x * dot3(side, d))), [1, 0, 0]) : unit3(cross3(d, up), [1, 0, 0]);
    if (cant) up = unit3(add(up.map((x) => x * Math.cos(cant)), right, -Math.sin(cant)));
    return { d: d.slice(), up, right, anchor: A.slice(), grip, stave: add(grip, right, side ? -STAVE_OFF : 0), brace: add(grip, d, -brace), length: t };
  }
  // The nock on line `ln` drawn back `pull` (0..1) from the string at rest
  // to the anchor.
  const nockAt = (ln, pull) => add(ln.brace, ln.d, -Math.max(0, ln.length - dot3(sub(ln.grip, ln.brace), ln.d)) * clamp01(pull));
  // The bow hand's kick through the loose's recoil `u` (0..1): up to 1 at
  // KICK_PEAK, back to 0 at its end.
  const kick = (u) => (u < KICK_PEAK ? smooth(u / KICK_PEAK) : 1 - smooth((u - KICK_PEAK) / (1 - KICK_PEAK)));
  // Where the hands go (body frame) at phases `ph` on line `ln`, with the
  // next arrow drawn at `quiver` (its nock, over the shoulder), `side` the
  // body's right (unit), `time` (s) for the tremble: { grip (the bow
  // hand's palm), palm (the string hand's), onString (the string runs to
  // the string hand), arrow ("nock": on the string, "hand": in the string
  // hand, null: none), curl (the string hand's fingers, degrees) }.
  function hands(ln, ph, quiver, side, time) {
    const { d, up } = ln;
    let grip = ln.stave || ln.grip, palm, onString = true, arrow = "nock", curl = STRING_CURL;
    let shake = [0, 0, 0];
    if (ph.tremble > 0) {
      const a = TREMBLE_M * ph.tremble, w = 2 * Math.PI * TREMBLE_HZ * time;
      shake = add(add([0, 0, 0], up, a * Math.sin(w)), side, a * 0.6 * Math.sin(1.37 * w + 1.1));
    }
    grip = add(grip, shake);
    if (ph.recoil !== null) { const e = kick(ph.recoil); grip = add(add(grip, d, KICK_FORWARD * e), up, -KICK_DOWN * e); }
    if (ph.fetch === null) palm = add(nockAt(ln, ph.pull), shake, 0.5);
    else {
      const from = nockAt(ln, ph.loosePull), dropped = add(add(add(from, d, -DROP_BACK), up, -DROP_DOWN), side, DROP_OUT);
      const ready = nockAt(ln, 0), r = ph.dropShare, mid = r + (1 - r) / 2, u = ph.fetch;
      const arc = (a, b, s) => add(lerp3(a, b, s), side, ARC_OUT * Math.sin(Math.PI * s));
      onString = false;
      if (u < r) { palm = lerp3(from, dropped, smooth(u / r)); arrow = null; curl = OPEN_CURL; }
      else if (u < mid) { palm = arc(dropped, quiver, smooth((u - r) / (mid - r))); arrow = null; curl = OPEN_CURL; }
      else { palm = arc(quiver, ready, smooth((u - mid) / (1 - mid))); arrow = "hand"; curl = ARROW_CURL; }
    }
    return { grip, palm, onString, arrow, curl };
  }

  // ---- the arms (rig.js, ik.js) ----
  const ARMS = { left: ["upper-left-arm", "lower-left-arm", "left-hand", "left-fingers"], right: ["upper-right-arm", "lower-right-arm", "right-hand", "right-fingers"] };
  // the palm in its hand's frame (attack.js's PALM, and its mirror) and the
  // way a held thing lies across it (attack.js's GRIP)
  const PALM = { right: [-0.02, -0.045, -0.01], left: [0.02, -0.045, -0.01] };
  const GRIP = [0, Math.sin(15 * Math.PI / 180), Math.cos(15 * Math.PI / 180)];
  // the elbows (the torso's frame: +x the body's right, +z its back): the
  // bow arm's down and out, the string arm's out to the side and back
  const POLE = { left: unit3([-0.3, -0.9, 0.3]), right: unit3([0.75, 0.05, 0.65]) };
  // the anchor by the jaw, from the head's origin (its frame turned to the
  // look's yaw: +x right, −z ahead); the bow arm reaches REACH_SHARE of its
  // length (shoulder to palm), nearly straight; the torso turns its bow
  // side toward the look by up to TWIST degrees as the draw comes back
  // (−: the left shoulder forward), the neck and head turning back by as
  // much (within their limits) so the face keeps to the look
  const ANCHOR = [0.06, -0.06, -0.06], REACH_SHARE = 0.97, TWIST = -30;
  // the stave leans CANT degrees, its top to the body's left, and stands
  // STAVE_OFF m to the left of the arrow
  const CANT = 15, STAVE_OFF = 0.03;
  const HAND_ROOT = { pos: [0, 0, 0], yaw: 0 };
  const rot3 = (m, b) => { const o = 16 * b; return [m[o], m[o + 1], m[o + 2], m[o + 4], m[o + 5], m[o + 6], m[o + 8], m[o + 9], m[o + 10]]; };
  const pos3 = (m, b) => [m[16 * b + 12], m[16 * b + 13], m[16 * b + 14]];
  const CACHE = new WeakMap();
  // Rig `rig`'s arms: by side { arm, fore, hand, parent (indices), c1, c2
  // (the forearm's and the hand's pivots), l (shoulder to palm, m),
  // restSide }, and the torso's and the head's indices; null without arms.
  function armsOf(rig) {
    if (CACHE.has(rig)) return CACHE.get(rig);
    const index = (id) => rig.parts.findIndex((p) => p.id === id);
    const out = { torso: index("torso"), neck: index("neck"), head: index("head") };
    for (const side of ["left", "right"]) {
      const [a, f, h] = ARMS[side].map(index);
      if (a < 0 || f < 0 || h < 0) { CACHE.set(rig, null); return null; }
      const c1 = rig.parts[f].pivot, c2 = rig.parts[h].pivot, r = unit3(add(c1, c2));
      const rest = [0, 0, -1], rd = dot3(rest, r);
      out[side] = { arm: a, fore: f, hand: h, parent: rig.parts[a].parent, c1, c2, l: Math.hypot(...c1) + Math.hypot(...c2) + Math.hypot(...PALM[side]), restSide: cross3(unit3(sub(rest, r.map((x) => x * rd))), r) };
    }
    if (out.torso < 0 || out.head < 0) { CACHE.set(rig, null); return null; }
    CACHE.set(rig, out);
    return out;
  }
  // Arm `side` of `angles` set (in place) so its palm lands on `T`, the
  // hand laid along `along` (less: ALONG_W), the elbow drawn a little
  // (ELBOW_W) toward POLE[side] (the parent's frame, +x the body's right,
  // +z its back), all in the frame the arm's parent's rotation `Rp` and
  // shoulder `S` are given in: damped Gauss-Newton over the arm's six dofs
  // (shoulder 3, elbow, wrist 2), each step held to the joints' limits,
  // from the arm's own pose and from START[side], the better kept; a fixed
  // number of steps, so a target always gives the same arm. What the palm
  // misses `T` by (m).
  const ALONG_W = 0.05, ELBOW_W = 0.15, STEPS = 12, DIFF = 0.5;
  const START = { left: [80, 10, 0, 5, 0, 0], right: [80, 60, 0, 120, 0, 0] };
  // (Ranged grips: `opts` { alongW, point, pointW } holds a held thing's
  // way across the palm harder (alongW for ALONG_W), and with `point`
  // (unit, the same frame) the hand's length, wrist to knuckles (its −y),
  // laid along it by pointW: a gun's grip wrapped, its support hand under.)
  const DOWN_HAND = [0, -1, 0];
  function armOnto(rig, A, side, angles, Rp, S, T, along, opts = null) {
    const alongW = opts && opts.alongW > 0 ? opts.alongW : ALONG_W, point = opts && opts.point, pointW = point ? opts.pointW || 0.3 : 0, steps = (opts && opts.steps) || STEPS;
    const Ik = window.Ik, L = A[side], ids = ARMS[side];
    const J = ids.slice(0, 3).map((id) => rig.joints[id]);
    const dofs = [...J[0].dofs, ...J[1].dofs, ...J[2].dofs];
    // (guns: `opts.pole` in place of POLE[side]; `opts.wrist`: `T` is the wrist's place, not the palm's)
    const pole = (opts && opts.pole) || POLE[side], wrist = !!(opts && opts.wrist), l1 = Math.hypot(...L.c1), palm = PALM[side];
    const fk = (q) => {
      const R1 = Ik.mul(Rp, Ik.rotation(J[0], q.slice(0, 3))), e = add(S, Ik.apply(R1, L.c1));
      const Rf = Ik.mul(R1, Ik.rotation(J[1], [q[3]])), wr = add(e, Ik.apply(Rf, L.c2));
      const Rh = Ik.mul(Rf, Ik.rotation(J[2], [q[4], q[5]]));
      return { e, p: wrist ? wr : add(wr, Ik.apply(Rh, palm)), y: Ik.apply(Rh, GRIP), f: point ? Ik.apply(Rh, DOWN_HAND) : null };
    };
    const want = add(S, Ik.apply(Rp, pole), l1);
    const res = (q) => {
      const f = fk(q), r = [];
      for (let k = 0; k < 3; k++) r.push(f.p[k] - T[k]);
      for (let k = 0; k < 3; k++) r.push(alongW * (f.y[k] - along[k]));
      if (point) for (let k = 0; k < 3; k++) r.push(pointW * (f.f[k] - point[k]));
      for (let k = 0; k < 3; k++) r.push(ELBOW_W * (f.e[k] - want[k]));
      return r;
    };
    const hold = (q) => q.map((v, k) => Math.min(dofs[k].hi, Math.max(dofs[k].lo, v)));
    const cost = (r) => r.reduce((a, v) => a + v * v, 0);
    const solve = (q0) => {
      let q = hold(q0), r = res(q);
      for (let it = 0; it < steps; it++) {
        const Jc = [];
        for (let j = 0; j < 6; j++) { const x = q.slice(); x[j] += DIFF; const rj = res(x); Jc.push(rj.map((v, k) => (v - r[k]) / DIFF)); }
        const M = new Array(36), b = new Array(6);
        for (let i = 0; i < 6; i++) {
          b[i] = -Jc[i].reduce((a, v, k) => a + v * r[k], 0);
          for (let j = 0; j < 6; j++) M[6 * i + j] = Jc[i].reduce((a, v, k) => a + v * Jc[j][k], 0);
          M[7 * i] = M[7 * i] * 1.05 + 1e-7;
        }
        const dq = solveN(M, b);
        const next = hold(q.map((v, k) => v + Math.max(-25, Math.min(25, dq[k]))));
        const rn = res(next);
        if (cost(rn) > cost(r)) break;
        q = next;
        r = rn;
      }
      return { q, c: cost(r) };
    };
    const own = [...angles[ids[0]], ...angles[ids[1]], ...angles[ids[2]]];
    // (guns: `opts.start`, one start always: the arm then never jumps between two ways to the same place)
    let best;
    if (opts && opts.start) best = solve(opts.start);
    else {
      const a = solve(own), b = solve(START[side]);
      best = a.c <= b.c ? a : b;
      if (opts && opts.starts) for (const q0 of opts.starts) { const c = solve(q0); if (c.c < best.c) best = c; }
    }
    const q = best.q;
    for (let k = 0; k < 3; k++) angles[ids[0]][k] = q[k];
    angles[ids[1]][0] = q[3];
    angles[ids[2]][0] = q[4];
    angles[ids[2]][1] = q[5];
    return Math.hypot(...sub(fk(q).p, T));
  }
  // M x = b, 6 × 6 (row-major), by Gaussian elimination with pivoting.
  function solveN(M, b) {
    const n = 6, A = M.slice(), x = b.slice();
    for (let i = 0; i < n; i++) {
      let p = i;
      for (let r = i + 1; r < n; r++) if (Math.abs(A[n * r + i]) > Math.abs(A[n * p + i])) p = r;
      if (p !== i) { for (let k = 0; k < n; k++) { const t = A[n * i + k]; A[n * i + k] = A[n * p + k]; A[n * p + k] = t; } const t = x[i]; x[i] = x[p]; x[p] = t; }
      const d = A[n * i + i] || 1e-12;
      for (let r = i + 1; r < n; r++) { const f = A[n * r + i] / d; for (let k = i; k < n; k++) A[n * r + k] -= f * A[n * i + k]; x[r] -= f * x[i]; }
    }
    for (let i = n - 1; i >= 0; i--) { let s = x[i]; for (let k = i + 1; k < n; k++) s -= A[n * i + k] * x[k]; x[i] = s / (A[n * i + i] || 1e-12); }
    return x;
  }
  // Where the next arrow is drawn from: the nock of quiver slot `slot` over
  // the shoulder, by the torso's matrix (index `torso`) of `bones`, and the
  // way the arrows hang (down, tilted). The quiver's arrows are drawn so.
  const QUIVER_TILT = [0.3, -0.954, 0];
  function quiverAt(bones, torso, slot) {
    const o = 16 * torso, turn = (v) => [0, 1, 2].map((r) => bones[o + r] * v[0] + bones[o + 4 + r] * v[1] + bones[o + 8 + r] * v[2]);
    const tail = [-0.07 - 0.014 * (slot % 5), 0.43, -0.2 - 0.016 * Math.floor(slot / 5)];
    return { tail: add(turn(tail), [bones[o + 12], bones[o + 13], bones[o + 14]]), dir: turn(QUIVER_TILT) };
  }
  const SAVED = ["torso", "neck", "head", ...ARMS.left, ...ARMS.right];
  // The bow pose on angle set `angles` (rig `rig`), in place, `w` (0..1) of
  // the way from the pose it had: at phases `ph` (phases'), the look `d`
  // (unit, the body's frame: −z its front, +x its right), `time` (s), the
  // string `brace` m behind the grip. The torso turns its bow side toward
  // the look as the draw comes back (the head turning back), the bow arm
  // straight along it, the string hand where `hands` puts it, each by
  // armOnto, the fingers curled. Returns { ...hands', ln (line's), miss
  // (the two palms' misses, m) }, all in the body's frame, or null (no
  // arms: the angles untouched).
  function pose(rig, angles, ph, d, time, brace, w = 1) {
    const A = armsOf(rig);
    if (!A || !window.Ik || !window.Rig) return null;
    const was = {};
    for (const id of SAVED) if (angles[id]) was[id] = Array.from(angles[id]);
    const limit = (id, i, v) => { const q = rig.joints[id].dofs[i]; return Math.min(q.hi, Math.max(q.lo, v)); };
    const twist = TWIST * Math.max(ph.pull, ph.fetch === null ? 0 : ph.loosePull * (1 - smooth(ph.fetch)));
    if (angles.torso) {
      const t0 = angles.torso[0];
      angles.torso[0] = limit("torso", 0, t0 + twist);
      let back = -(angles.torso[0] - t0);
      for (const id of ["neck", "head"]) {
        if (!angles[id]) continue;
        const v0 = angles[id][0];
        angles[id][0] = limit(id, 0, v0 + back);
        back -= angles[id][0] - v0;
      }
    }
    const m = window.Rig.matrices(rig, HAND_ROOT, angles);
    const H = pos3(m, A.head), yaw = Math.atan2(-d[0], -d[2]), c = Math.cos(yaw), s = Math.sin(yaw);
    const anchor = add(H, [ANCHOR[0] * c + ANCHOR[2] * s, ANCHOR[1], -ANCHOR[0] * s + ANCHOR[2] * c]);
    const side = [c, 0, -s];
    const ln = line(anchor, d, pos3(m, A.left.arm), REACH_SHARE * A.left.l, brace, (CANT * Math.PI) / 180, side);
    const q = quiverAt(m, A.torso, 0);
    const h = hands(ln, ph, add(q.tail, [0, 0.05, 0]), side, time);
    const miss = {};
    for (const [sd, T] of [["left", h.grip], ["right", h.palm]]) {
      const L = A[sd];
      if (!angles[ARMS[sd][0]] || !angles[ARMS[sd][1]] || !angles[ARMS[sd][2]]) continue;
      miss[sd] = armOnto(rig, A, sd, angles, rot3(m, L.parent), pos3(m, L.arm), T, ln.up);
    }
    if (angles["left-fingers"]) angles["left-fingers"][0] = BOW_CURL;
    if (angles["right-fingers"]) angles["right-fingers"][0] = h.curl;
    if (w < 1) for (const id in was) { const a = angles[id]; for (let i = 0; i < a.length; i++) a[i] = was[id][i] + (a[i] - was[id][i]) * Math.max(0, w); }
    return { ...h, ln, miss };
  }
  // The palm of hand `side` ("left" / "right") by matrices `bones` (world).
  function palmAt(rig, bones, side) {
    const A = armsOf(rig);
    if (!A) return null;
    const o = 16 * A[side].hand, p = PALM[side];
    return [0, 1, 2].map((r) => bones[o + 12 + r] + bones[o + r] * p[0] + bones[o + 4 + r] * p[1] + bones[o + 8 + r] * p[2]);
  }
  // `v` (the body's frame) turned to the world by the body's `yaw`.
  const toWorld = (v, yaw) => { const c = Math.cos(yaw), s = Math.sin(yaw); return [v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c]; };
  // ...and back.
  const toBody = (v, yaw) => toWorld(v, -yaw);

  // ---- the bow drawn in the pose ----
  // A bow model's cells ([{ x, y, z }]) split: its string (the column of
  // the least x: { x, lo, hi } rows), the rest (`keep`, drawn as voxels
  // while the string is drawn bent), and the middle of the handle's rows
  // (`grip` rows below row 0: [x, y, z], in cells).
  function bowParts(cells, gripRows) {
    let x = Infinity;
    for (const c of cells) x = Math.min(x, c.x);
    let lo = Infinity, hi = -Infinity;
    const keep = [], hand = [0, 0, 0];
    let n = 0;
    for (const c of cells) {
      if (c.x === x) { lo = Math.min(lo, c.y); hi = Math.max(hi, c.y); continue; }
      keep.push(c);
      if (c.y < 0 && c.y >= -gripRows) { hand[0] += c.x; hand[1] += c.y; hand[2] += c.z; n++; }
    }
    const grip = n ? hand.map((v) => v / n) : [0, -gripRows / 2, 0];
    return { string: Number.isFinite(lo) ? { x, lo, hi } : null, keep, grip };
  }
  // The matrix (column-major) a bow model is drawn with in the pose: its
  // handle's middle (`grip`, in cells of `metres`) at `at`, its x along `d`
  // (the string behind, toward the archer), its y along `up`.
  function bowMatrix(at, d, up, grip, metres, out = new Float32Array(16)) {
    const X = unit3(d), Y = unit3(sub(up, X.map((v) => v * dot3(up, X))), [0, 1, 0]), Z = cross3(X, Y);
    const T = [0, 1, 2].map((r) => at[r] - (grip[0] * X[r] + grip[1] * Y[r] + grip[2] * Z[r]) * metres);
    out.set([X[0], X[1], X[2], 0, Y[0], Y[1], Y[2], 0, Z[0], Z[1], Z[2], 0, T[0], T[1], T[2], 1]);
    return out;
  }
  // Model cell `c` ([x, y, z]) by matrix `m` at `metres` a cell (world).
  const cellAt = (m, c, metres) => [0, 1, 2].map((r) => m[12 + r] + (m[r] * c[0] + m[4 + r] * c[1] + m[8 + r] * c[2]) * metres);

  // ---- thin lines (Render's ribbons) ----
  const RIBBON_FLOATS = 14;
  // the arrow in flight drawn no thinner than FLIGHT_PX (CSS px), its shaft
  // FLIGHT_M thick, its last FLETCH_M (the fletching) in FLETCH_RGB; the
  // string STRING_M thick, never under STRING_PX; the streak STREAK_M
  // wide, never under FLIGHT_PX, at STREAK_ALPHA where it leaves the arrow
  const FLIGHT_PX = 1.5, FLIGHT_M = 0.01, FLETCH_M = 0.12, STRING_M = 0.005, STRING_PX = 1, STREAK_M = 0.006, STREAK_ALPHA = 0.7;
  const FLETCH_RGB = [250, 246, 232], SHAFT_RGB = [150, 104, 60], STRING_RGB = [206, 200, 182], STREAK_RGB = [255, 250, 236];
  // Six vertices of the segment a → b (Render's layout, RIBBON_FLOATS a
  // vertex) into `out` (a Float32Array) from vertex `n`: `m` metres wide,
  // never under `px` device pixels, colour `ca` at a and `cb` at b ([r, g,
  // b, a], 0..1). The next vertex (n again when `out` is full).
  function ribbon(out, n, a, b, m, px, ca, cb = ca) {
    if ((n + 6) * RIBBON_FLOATS > out.length) return n;
    for (const [end, sideOf] of [[0, -1], [1, -1], [1, 1], [0, -1], [1, 1], [0, 1]]) {
      const o = n * RIBBON_FLOATS, c = end ? cb : ca;
      out[o] = a[0]; out[o + 1] = a[1]; out[o + 2] = a[2];
      out[o + 3] = b[0]; out[o + 4] = b[1]; out[o + 5] = b[2];
      out[o + 6] = end; out[o + 7] = sideOf; out[o + 8] = m; out[o + 9] = px;
      out[o + 10] = c[0]; out[o + 11] = c[1]; out[o + 12] = c[2]; out[o + 13] = c[3];
      n++;
    }
    return n;
  }
  const rgba = (rgb, a = 1) => [rgb[0] / 255, rgb[1] / 255, rgb[2] / 255, a];
  // A flight's trail: its tail's places as flown, newest last ([[x, y, z]]),
  // `p` added, kept to a little over `most` m of path.
  function trailPush(trail, p, most) {
    trail.push(p.slice());
    let s = 0;
    for (let i = trail.length - 1; i > 0; i--) {
      s += Math.hypot(...sub(trail[i], trail[i - 1]));
      if (s > most) { trail.splice(0, i - 1); break; }
    }
    return trail;
  }
  // The streak behind an arrow: from its tail now (`from`) back along
  // `trail` (the places it really flew, newest last) for `len` m, never
  // ahead of it: [{ a, b, ua, ub }], ua and ub how far back each end is
  // (0 at the arrow, 1 at `len`).
  function streak(from, trail, len) {
    const out = [];
    if (!(len > 0) || !trail.length) return out;
    let prev = from, s = 0;
    for (let i = trail.length - 1; i >= 0 && s < len; i--) {
      const p = trail[i], l = Math.hypot(...sub(p, prev));
      if (l < 1e-6) continue;
      if (s + l >= len) { out.push({ a: prev, b: lerp3(prev, p, (len - s) / l), ua: s / len, ub: 1 }); break; }
      out.push({ a: prev, b: p, ua: s / len, ub: (s + l) / len });
      s += l;
      prev = p;
    }
    return out;
  }
  // The streak's alpha `u` of the way back along it, `fade` (0..1) of the
  // way through its fading once the arrow has stopped.
  const streakAlpha = (u, fade = 0) => STREAK_ALPHA * (1 - clamp01(u)) * (1 - clamp01(fade));

  return {
    FIRST, QUIVER, G, REF_KG, STEP_M, ROOM, LENGTH_M, DRAW, DRAWS, WALK_MOST,
    knobs, fullMs, capPm, sharePm, spans, spanMs, spanSharePm, holdCost, held, carried, changeOver, quiver, carriedBy, massKg,
    dragPerM, step, fly, flyTouching, blade, leaving, meets, quatTo, rotate, transform, lying, landing,
    matrix, matrixAt, inShield, nearest, markAt,
    showNew, showStep, loosed, meter, phases, line, nockAt, kick, hands, armsOf, armOnto, quiverAt, pose, palmAt, toWorld, toBody,
    bowParts, bowMatrix, cellAt, ribbon, rgba, trailPush, streak, streakAlpha, RIBBON_FLOATS,
    FLIGHT_PX, FLIGHT_M, FLETCH_M, STRING_M, STRING_PX, STREAK_M, FLETCH_RGB, SHAFT_RGB, STRING_RGB, STREAK_RGB, QUIVER_TILT, STAVE_OFF,
  };
})();
