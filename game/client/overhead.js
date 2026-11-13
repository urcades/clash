// The overhead view: a fixed camera south of the player looking north and
// down at the arena, WASD in screen directions, the body turning toward the
// cursor. Pure functions only; main.js keeps the state.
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
//   over_pick_px    picking slack (Task 4)
//   over_waist      the share of the look yaw the waist takes (Motion)
window.Overhead = (() => {
  const DEG = Math.PI / 180;
  const DEFAULTS = { over_pitch_deg: 50, over_fov_deg: 30, over_dist: 22, over_follow: 8, over_lean: 1, over_turn: 540, over_pick_px: 12, over_waist: 0.5 };
  const FOCUS_Y = 1.0; // the look-at point's height (m)
  const FEET_SLACK = 0.2; // a cursor nearer the feet than this has no direction (m)
  const DROP = 0.38; // a component under this share of the larger is no key (snapAxes)
  const TIE = 0.15; // magnitudes this close keep the last pick (snapAxes)
  const knob = (knobs, key) => (knobs && Number.isFinite(knobs[key]) ? knobs[key] : DEFAULTS[key]);
  const wrap = (a) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI)); // to [−π, π]
  const finite = (p) => !!p && Number.isFinite(p[0]) && Number.isFinite(p[1]) && Number.isFinite(p[2]);

  // The eased look-at point: the feet at FOCUS_Y, leaning toward
  // `cursorFloor` (or not, null) by at most over_lean horizontally, eased
  // from `prev` (null, or not finite: the target at once).
  function focus(prev, feet, cursorFloor, knobs, dt) {
    let lx = 0, lz = 0;
    if (finite(cursorFloor)) {
      lx = cursorFloor[0] - feet[0];
      lz = cursorFloor[2] - feet[2];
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

  // Whether the wall `wall` ({ axis: "x" | "z", at }) lies between `eye`
  // and `focus` along its axis.
  function hides(wall, eye, focus) {
    const k = wall.axis === "x" ? 0 : 2;
    return (eye[k] - wall.at) * (focus[k] - wall.at) < 0;
  }

  return { DEFAULTS, focus, eye, ray, unleanedFloor, floorPoint, cursorYaw, turn, axes, snapAxes, hides };
})();
