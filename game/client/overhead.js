// The overhead view: a fixed camera south of the player looking north and
// down at the arena, WASD in screen directions, the body turning toward the
// cursor. No state is kept here (main.js keeps it); beginSwing and heldAim
// set the aim on the swing they are given, and pick projects with Hud.
//
// Points are [x, y, z] world metres. Angles follow the rig: forward for yaw
// y is [−sin y, 0, −cos y], positive yaw turns to the body's left. Screen up
// is world −z (yaw 0) and never changes.
//
// The knobs are the `cam.over_*` tuning values (main.js's `cam`, in natural
// units: degrees, metres, 1/s, degrees/s, CSS px, a share); DEFAULTS stand
// until the server sends them:
//   over_pitch_deg  how far below level the camera looks
//   over_fov_deg    its vertical field of view
//   over_dist       metres from the look-at point back to the eye
//   over_follow     the look-at point's ease rate toward its target, 1/s
//   over_lean       at most this many metres toward the cursor
//   over_turn       the body's turn limit, degrees/s
//   over_pick_px    picking slack, CSS px each way around a part's screen box
//   over_waist      the share of the look yaw the waist takes (Motion)
window.Overhead = (() => {
  const DEG = Math.PI / 180;
  const DEFAULTS = { over_pitch_deg: 50, over_fov_deg: 30, over_dist: 22, over_follow: 8, over_lean: 1, over_turn: 540, over_pick_px: 12, over_waist: 0.5 };
  const FOCUS_Y = 1.0; // the look-at point's height (m)
  const FEET_SLACK = 0.2; // a cursor nearer the feet than this has no direction (m)
  const DROP = 0.38; // a component under this share of the larger is no key (snapAxes)
  const TIE = 0.15; // magnitudes this close keep the last pick (snapAxes)
  // The lean's share of the cursor's offset from the feet: the camera leans
  // this much of the way toward the cursor (within over_lean), so the scene
  // slides only this share of the cursor's motion and re-aiming at a part
  // converges (a full 1 m lean wants the cursor about 6.7 m away).
  const LEAN_SHARE = 0.15;
  const knob = (knobs, key) => (knobs && Number.isFinite(knobs[key]) ? knobs[key] : DEFAULTS[key]);
  const wrap = (a) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI)); // to [−π, π]
  const finite = (p) => !!p && Number.isFinite(p[0]) && Number.isFinite(p[1]) && Number.isFinite(p[2]);

  // The eased look-at point: the feet at FOCUS_Y, leaning toward
  // `cursorFloor` (or not, null) by LEAN_SHARE of its horizontal offset
  // from the feet, at most over_lean, eased from `prev` (null, or not
  // finite: the target at once).
  function focus(prev, feet, cursorFloor, knobs, dt) {
    let lx = 0, lz = 0;
    if (finite(cursorFloor)) {
      lx = LEAN_SHARE * (cursorFloor[0] - feet[0]);
      lz = LEAN_SHARE * (cursorFloor[2] - feet[2]);
      const d = Math.hypot(lx, lz), max = knob(knobs, "over_lean");
      if (d > max) { lx *= max / d; lz *= max / d; }
    }
    const target = [feet[0] + lx, FOCUS_Y, feet[2] + lz];
    if (!finite(prev)) return target;
    const k = 1 - Math.exp(-knob(knobs, "over_follow") * Math.max(0, dt));
    return [prev[0] + (target[0] - prev[0]) * k, prev[1] + (target[1] - prev[1]) * k, prev[2] + (target[2] - prev[2]) * k];
  }

  // The camera's eye for the look-at point `focus`: south of it and above.
  function eye(focus, knobs) {
    const pitch = knob(knobs, "over_pitch_deg") * DEG, dist = knob(knobs, "over_dist");
    return [focus[0], focus[1] + dist * Math.sin(pitch), focus[2] + dist * Math.cos(pitch)];
  }

  // The world ray under `cursor` ({ x, y, known }, CSS px from the view's
  // top-left corner) for a view `width` × `height` px whose view-projection
  // inverse is `invViewProj` (column-major): { from (on the near plane),
  // dir (unit) }, or null (no cursor known, no camera, or degenerate).
  function ray(cursor, invViewProj, width, height) {
    if (!cursor || !cursor.known || !invViewProj) return null;
    const x = (2 * cursor.x) / width - 1, y = 1 - (2 * cursor.y) / height, m = invViewProj;
    const unproject = (z) => {
      const w = m[3] * x + m[7] * y + m[11] * z + m[15];
      return [(m[0] * x + m[4] * y + m[8] * z + m[12]) / w, (m[1] * x + m[5] * y + m[9] * z + m[13]) / w, (m[2] * x + m[6] * y + m[10] * z + m[14]) / w];
    };
    const from = unproject(-1), to = unproject(1);
    const d = [to[0] - from[0], to[1] - from[1], to[2] - from[2]], len = Math.hypot(d[0], d[1], d[2]);
    if (!finite(from) || !(len > 0) || !Number.isFinite(len)) return null;
    return { from, dir: [d[0] / len, d[1] / len, d[2] / len] };
  }

  // Where the cursor (as `ray` takes it) points on the floor through the
  // camera as it would be with no lean: looking at the feet `feet` at
  // FOCUS_Y, for a view `width` × `height` px (the drawn projection's field
  // of view and aspect). This is what the lean goes by: a still cursor gives
  // a still point however far the camera has leaned, so the lean does not
  // chase itself. Null when the cursor is not known or its ray does not
  // come down to the floor ahead.
  function unleanedFloor(cursor, feet, knobs, width, height) {
    if (!cursor || !cursor.known || !finite(feet) || !(width > 0) || !(height > 0)) return null;
    const pitch = knob(knobs, "over_pitch_deg") * DEG, t = Math.tan((knob(knobs, "over_fov_deg") * DEG) / 2);
    const x = ((2 * cursor.x) / width - 1) * t * (width / height), y = (1 - (2 * cursor.y) / height) * t;
    const s = Math.sin(pitch), c = Math.cos(pitch), from = eye([feet[0], FOCUS_Y, feet[2]], knobs);
    // forward [0, −s, −c], right [1, 0, 0], up [0, c, −s]
    const dir = [x, -s + y * c, -c - y * s];
    if (!(dir[1] < 0)) return null;
    const k = -from[1] / dir[1];
    const p = [from[0] + dir[0] * k, 0, from[2] + dir[2] * k];
    return finite(p) ? p : null;
  }

  // Where `ray` meets the floor (y = 0), or null (no ray, or it does not
  // come down to the floor ahead).
  function floorPoint(ray) {
    if (!ray || !(ray.dir[1] < 0)) return null;
    const t = -ray.from[1] / ray.dir[1];
    if (!(t >= 0)) return null;
    return [ray.from[0] + ray.dir[0] * t, 0, ray.from[2] + ray.dir[2] * t];
  }

  // The yaw facing `point` from `feet`; `keep` when there is no point or it
  // is within FEET_SLACK of the feet (no direction to face).
  function cursorYaw(feet, point, keep) {
    if (!finite(point)) return keep;
    const dx = point[0] - feet[0], dz = point[2] - feet[2];
    if (!(Math.hypot(dx, dz) >= FEET_SLACK)) return keep;
    return Math.atan2(-dx, -dz);
  }

  // `yaw` turned toward `target` the short way, by at most over_turn
  // degrees a second over `dt`, in [−π, π]; unchanged for a non-finite target.
  function turn(yaw, target, knobs, dt) {
    if (!Number.isFinite(target)) return yaw;
    const d = wrap(target - yaw), step = knob(knobs, "over_turn") * DEG * Math.max(0, dt);
    return wrap(yaw + Math.max(-step, Math.min(step, d)));
  }

  // The screen-relative keys (`fwdKeys`: W − S, up the screen; `sideKeys`:
  // D − A, screen right) as a unit world direction [side, 0, −fwd], read in
  // the body's frame at `bodyYaw`: { fwd (along its forward), side (to its
  // right) }, each in [−1, 1]; zero for no keys.
  function axes(fwdKeys, sideKeys, bodyYaw) {
    const len = Math.hypot(fwdKeys, sideKeys);
    if (!(len > 0)) return { fwd: 0, side: 0 };
    const wx = sideKeys / len, wz = -fwdKeys / len, s = Math.sin(bodyYaw), c = Math.cos(bodyYaw);
    return { fwd: -s * wx - c * wz, side: c * wx - s * wz };
  }

  // `axes` as keys ({ fwd, side }, each −1, 0 or 1): the larger component
  // always, the smaller too unless under DROP of it; when the two are within
  // TIE of each other the last pick `last` holds (a last pick of no keys
  // does not count, nor one whose keys' signs differ from the present
  // axes'). No input: no keys.
  function snapAxes(axes, last) {
    const a = Math.abs(axes.fwd), b = Math.abs(axes.side), big = Math.max(a, b);
    if (!(big > 1e-9)) return { fwd: 0, side: 0 };
    // (a last pick going another way than the keys now is no pick to hold)
    const agrees = (l, v) => l === 0 || Math.sign(v) === l;
    if (last && (last.fwd || last.side) && Math.abs(a - b) < TIE && agrees(last.fwd, axes.fwd) && agrees(last.side, axes.side)) return { fwd: last.fwd, side: last.side };
    return { fwd: a < DROP * big ? 0 : Math.sign(axes.fwd), side: b < DROP * big ? 0 : Math.sign(axes.side) };
  }

  // ---- picking a part (the swing aims at the part under the cursor) ----
  const LOOSE = 1000; // bodies from this id up are loose pieces: each one target
  const CHEST = 1.3; // metres above the feet: what a swing aims at with nothing hovered
  const TIE_PX = 0.5; // projected centres this close to the cursor are a tie
  const HOLD_PX = 4; // the part hovered last stays unless another's centre is drawn this much nearer
  // The directions whose extreme voxels bound a part on screen (x, y, z
  // and up-and-north, screen up from the camera south of it looking down),
  // each both ways: 8 points at most.
  const EXTREMES = [[1, 0, 0], [0, 1, 0], [0, 0, 1], [0, 1, -1]];

  // The targets among the placed bodies `bodies` (each { id, rigid: { count,
  // world } as Cut.place left it, voxels: in rigid's order, each with its
  // `part` }): for each part with voxels { body, part, centre (the mean of
  // its voxels' world positions), points (its extreme voxels, up to 8) };
  // a loose piece (id LOOSE and up) is one entry, part −1. Made afresh from
  // the voxels there are now: a part cut away is not there, a stump is the
  // part it belongs to. Voxels placed at infinity (no bone) are left out.
  function parts(bodies) {
    const out = [];
    for (const v of bodies || []) {
      const r = v && v.rigid, w = r && r.world;
      if (!w || !(r.count > 0)) continue;
      const loose = v.id >= LOOSE, by = new Map(), E = EXTREMES.length;
      for (let i = 0; i < r.count; i++) {
        const x = w[3 * i], y = w[3 * i + 1], z = w[3 * i + 2];
        if (!(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z))) continue;
        const part = loose ? -1 : v.voxels && v.voxels[i] ? v.voxels[i].part : -1;
        let g = by.get(part);
        // (per direction: the least and greatest reach and their voxels)
        if (!g) by.set(part, (g = { n: 0, sx: 0, sy: 0, sz: 0, d: new Float64Array(2 * E).fill(Infinity).fill(-Infinity, E), at: new Int32Array(2 * E).fill(i) }));
        g.n++; g.sx += x; g.sy += y; g.sz += z;
        for (let k = 0; k < E; k++) {
          const e = EXTREMES[k], d = e[0] * x + e[1] * y + e[2] * z;
          if (d < g.d[k]) { g.d[k] = d; g.at[k] = i; }
          if (d > g.d[E + k]) { g.d[E + k] = d; g.at[E + k] = i; }
        }
      }
      for (const [part, g] of by) {
        const seen = new Set(), points = [];
        for (const i of g.at) if (!seen.has(i) && points.length < 8) { seen.add(i); points.push([w[3 * i], w[3 * i + 1], w[3 * i + 2]]); }
        out.push({ body: v.id, part, centre: [g.sx / g.n, g.sy / g.n, g.sz / g.n], points });
      }
    }
    return out;
  }

  // The target of `parts` under `cursor` ({ x, y, known }, CSS px from the
  // view's top-left corner) for the view-projection `viewProj` of a view
  // `width` × `height` CSS px: one whose points' screen box, grown by
  // `slackPx` each way, holds the cursor; of several, the one whose centre
  // is drawn nearest the cursor, a tie (within TIE_PX) to the one nearer
  // the camera. Null when none, or no cursor is known. Points are projected
  // as the HUD projects them (Hud.project, CSS px).
  // `held` (optional: the last pick, { body, part }, or null): while it is
  // still one of those whose box holds the cursor it stays picked, unless
  // another's centre is drawn nearer the cursor by more than HOLD_PX (small
  // parts drawn on top of each other do not flicker). A held part with no
  // voxels left is not among `parts`, so it is dropped.
  function pick(cursor, parts, viewProj, width, height, slackPx, held) {
    if (!cursor || !cursor.known || !viewProj || !Number.isFinite(cursor.x) || !Number.isFinite(cursor.y)) return null;
    const project = window.Hud.project, slack = Math.max(0, Number(slackPx) || 0), m = viewProj;
    let best = null, bestD = Infinity, bestW = Infinity, kept = null, keptD = Infinity;
    for (const t of parts || []) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const p of t.points) {
        const q = project(p, viewProj, width, height);
        if (!q) continue;
        if (q.x < x0) x0 = q.x; if (q.x > x1) x1 = q.x;
        if (q.y < y0) y0 = q.y; if (q.y > y1) y1 = q.y;
      }
      if (!(x0 <= x1) || cursor.x < x0 - slack || cursor.x > x1 + slack || cursor.y < y0 - slack || cursor.y > y1 + slack) continue;
      const c = project(t.centre, viewProj, width, height);
      if (!c) continue;
      const d = Math.hypot(c.x - cursor.x, c.y - cursor.y), cw = m[3] * t.centre[0] + m[7] * t.centre[1] + m[11] * t.centre[2] + m[15];
      if (held && t.body === held.body && t.part === held.part) { kept = t; keptD = d; }
      if (d < bestD - TIE_PX || (d <= bestD + TIE_PX && cw < bestW)) { best = t; bestD = d; bestW = cw; }
    }
    return kept && !(bestD < keptD - HOLD_PX) ? kept : best;
  }

  // The pitch a swing is aimed with. In first and third person the
  // camera's (`state.pitch`); in overhead (`state.over`) the pitch that
  // aims the swing `swing` (with the weapon row `row`, by the attacker's
  // `rig`: Attack.aimPitch) at the hovered part's middle (`state.hover`,
  // its `centre` world) above the feet (`state.feet`, their world height),
  // or at CHEST height with nothing hovered. A crouched attacker
  // (`state.drop`, metres; absent or 0: standing) aims as a standing one
  // that much lower: it asks for the height plus the drop (call 18). The
  // sum is written here rather than by `Crouch.aimHeight` (which it must
  // match) only because test/overhead-aim.test.mjs loads this file without
  // crouch.js; at play time every file has loaded before this runs.
  function swingPitch(state, swing, row, rig) {
    if (!state.over) return state.pitch;
    const h = state.hover && finite(state.hover.centre) ? state.hover.centre[1] - state.feet : CHEST;
    const drop = Number(state.drop) || 0;
    return window.Attack.aimPitch(swing, row, drop > 0 ? h + drop : h, rig);
  }

  // The swing a click begins (main.js's makeSwing): the attack row's
  // `held` ({ def, row, weapon }, Weapons.swingFor) of `kind` and
  // `variant` begun at `now` (with `hold`: the button down, Attack.start),
  // started level with the feet's height (`state.feet`), wielded, marked
  // with the view it began in (`aimedOver`), then aimed by `swingPitch`
  // in the view `state` (when that is a number). It is swung in the hand
  // `held.hand` ("left" or "right"; the right when absent), the fists'
  // punching fist chosen by `grasp` ({ left, right }, optional: which hands
  // grasp; Attack.fistHand), in the grip `held.grip` (1 or 2, the hands
  // on it; absent: the row's own, as before), which it keeps as
  // `swing.grip`; `swing.attack` is the attack's wire name (`held.attack`,
  // e.g. "heavy-2h"; absent: `kind`). `held.oneArm` (Weapons.swingFor's
  // with a hand: a bare punch beside a held item) and `held.paired` (the
  // caller's: the body holds two items, Weapons.pair) go to Attack.wield.
  function beginSwing(held, kind, variant, now, hold, state, rig, grasp) {
    const opts = { hand: held.hand === "left" ? "left" : "right", grasp, grip: held.grip };
    // (3D-1: a bare punch beside a held item is that hand's, one arm; one
    // of two items swings from and back to its side carry)
    if (held.oneArm) opts.oneArm = true;
    if (held.paired) opts.paired = true;
    const s = window.Attack.wield(window.Attack.start(held.def, kind, variant, now, { pitch: 0, height: state.feet }, hold), held.row, opts);
    s.weapon = held.weapon;
    s.row = held.row;
    s.grip = held.grip;
    s.attack = held.attack || kind;
    // (the force model, slice 4: what a swing of its row costs in wind
    // against its reference's, the server's force::wind_pm; Wind.swingCost)
    if (held.def && typeof held.def.wind_pm === "number") s.windPm = held.def.wind_pm;
    // (its aim follows the view it began in only: Review Focus 3)
    s.aimedOver = !!state.over;
    const pitch = swingPitch(state, s, s.row, rig);
    if (Number.isFinite(pitch)) s.aim.pitch = pitch;
    return s;
  }

  // This frame's aim for the swing `swing` (or null) in the view `state`
  // (main.js's stepSwing), its button for it down or not (`down`): in
  // overhead a held swing whose button is down is aimed again by
  // `swingPitch` (as Attack.follow aims it by the camera elsewhere), unless
  // it keeps its aim (`keepsAim`), with the attacker's crouch as
  // `swingPitch` reads it (`state.drop`). Returns what Attack.step takes of it:
  // { height (the feet's), pitch (the camera's in first and third person;
  // undefined, leaving the swing's aim alone, in overhead or when it keeps
  // its aim) }.
  function heldAim(swing, state, down, rig) {
    const keep = keepsAim(swing, state.over);
    if (state.over && !keep && swing && swing.held && down) swing.aim.pitch = swingPitch(state, swing, swing.row, rig);
    return { height: state.feet, pitch: state.over || keep ? undefined : state.pitch };
  }

  // Whether the held swing `swing` keeps the aim it has rather than follow
  // the present view's (`over`: overhead or not): it began in the other
  // one (its `aimedOver`, set when it was made), so a change of view while
  // it is held leaves its aim where it was. A swing let go keeps its aim
  // anyway; no swing keeps nothing.
  const keepsAim = (swing, over) => !!swing && !!swing.held && !!swing.aimedOver !== !!over;

  // How the hovered part is tinted on its body (Render: a body's `tint`):
  // a warm lift toward white-yellow when the swing a click would make now
  // meets that body (`met`: a Set of the body ids the aim preview met this
  // frame) and is not too close (`close`: only a shaft would meet), else
  // a cool blue-grey (it cannot reach): a different colour, not a fainter
  // one, so it shows on pale skin at a few pixels wide.
  // { body, part (−1: the whole body, a loose piece), color, amount }, or
  // null with nothing hovered.
  const TINT_REACH = { color: [1, 0.95, 0.62], amount: 0.7 };
  const TINT_SHORT = { color: [0.42, 0.56, 0.86], amount: 0.5 };
  function hoverTint(hover, met, close) {
    if (!hover) return null;
    const look = !close && met && met.has(hover.body) ? TINT_REACH : TINT_SHORT;
    return { body: hover.body, part: hover.part, color: look.color, amount: look.amount };
  }

  // Whether the wall `wall` ({ axis: "x" | "z", at }) lies between `eye`
  // and `focus` along its axis.
  function hides(wall, eye, focus) {
    const k = wall.axis === "x" ? 0 : 2;
    return (eye[k] - wall.at) * (focus[k] - wall.at) < 0;
  }

  return { DEFAULTS, LEAN_SHARE, HOLD_PX, focus, eye, ray, unleanedFloor, floorPoint, cursorYaw, turn, axes, snapAxes, hides, parts, pick, swingPitch, keepsAim, beginSwing, heldAim, hoverTint, CHEST };
})();
