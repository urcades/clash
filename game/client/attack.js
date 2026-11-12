// Sword attacks: which swing a click makes, the swing's timeline, the right
// arm's pose through it, where the blade is, and the sword's voxel model.
// Pure functions of their arguments; the caller keeps the swing object and
// the clock (ms).
//
// The rig's conventions hold (rig.js): metres, degrees, +x the body's left,
// +z its front. The sword is in the right hand (bone 10): its grip runs
// through the palm (PALM, in the hand's frame) along GRIP, a fixed direction
// in the hand's frame; the blade starts `grip_mm` from the palm and runs
// `blade_mm` further. With the arm hanging at rest, GRIP points forward and
// 15° up, so the blade stands out of the fist at a right angle to the
// forearm, as a sword is held; the fingers curl around the grip (HOLD_CURL).
//
// A pose is eight numbers: waist twist and lean; shoulder flex, abduction,
// twist; elbow bend; wrist flex, deviation. The arm's six replace what
// motion made. The waist's two are the swing's own while it runs: they
// take over from motion's by a weight that rises with the windup's ease,
// holds at 1 through the active stage and falls with the recovery's (0 with
// no swing), so twist = motion + (swing − motion) × weight. Both ends are in
// range, so the blend is too, and nothing relies on Rig.clamp.
//
// Each swing's active stage runs through key poses found by placing the
// blade (where the tip should be and which way it should point) and solving
// for the joints within their limits, with 2° to spare (a scratch solver on
// the fixture rig; see the task 7 and task 8 reports). A swing aims with the
// camera pitch taken at the click (`aim.pitch`, radians, + up):
// - sweeps hold the shoulder at 90° abduction, which makes the elbow and
//   wrist horizontal hinges, so the blade moves in a plane; shoulder flexion
//   (outermost, about the body's x axis through the shoulder) then rolls the
//   arm about itself and tilts that plane. The tilt puts the mid-swing tip
//   on the line from the shoulder to the aim point: AIM_AHEAD in front, at
//   SWEEP_LEVEL + AIM_AHEAD × tan(pitch), within SWEEP_LOW..SWEEP_HIGH. That
//   is the view ray from the eye lowered by 0.32 m, so a level look sweeps at
//   chest height (1.3 m) rather than through the eyes' height.
// - thrusts and lunges have key tables solved at five pitches (THRUST_AIM
//   either way): the tip travels along the view direction pitched so; a
//   pitch between two tables blends their angles.
// - a chop keeps its shape; the pitch (CHOP_AIM either way) is added to the
//   shoulder's flexion, nothing at the first key and all of it at the last,
//   so looking down ends it lower and closer, looking up higher.
// Heavy swings start drawn further back (more waist twist) and follow
// through further than light ones.
window.Attack = (() => {
  const DEG = Math.PI / 180;
  const GRIP = [0, Math.sin(15 * DEG), Math.cos(15 * DEG)];
  // the middle of the palm (metres, hand frame: the sculpted hand's voxels
  // span 100 mm below the wrist), and the knuckles' curl around the grip
  const PALM = [-0.02, -0.045, -0.01];
  const HOLD_CURL = 75;
  // the blade's width in the hand's frame: across GRIP, in the plane the
  // elbow and wrist flex in, so a sweep leads with the edge
  const EDGE = [0, Math.cos(15 * DEG), -Math.sin(15 * DEG)];
  const LUNGE_WINDOW = 150; // ms after a boost in which a click lunges
  const ARM = ["upper-right-arm", "lower-right-arm", "right-hand"];
  const FINGERS = "right-fingers";
  // pose layout: [twist, lean, flex, abd, twist, bend, flex, dev]
  const WAIST_TWIST = 0, WAIST_LEAN = 1, FLEX = 2;
  const SWEEP_LEVEL = 1.3, SWEEP_LOW = 0.25, SWEEP_HIGH = 2.0, AIM_AHEAD = 1.5; // metres
  const THRUST_AIM = 35, CHOP_AIM = 20; // degrees
  const THRUST_PITCHES = [-35, -17.5, 0, 17.5, 35];
  // The sword the poses were solved for (the broadsword's grip and blade):
  // the sweeps' tilt is worked out for its tip, whatever is carried.
  const SWEEP_SWORD = { grip_mm: 120, blade_mm: 900 };

  // When no swing runs: the hand in front of the right hip, the blade
  // forward and up, the point toward the centre line (a low guard).
  const CARRY = [0, 0, 22, 0, -3, 12, -24, -3];
  // The sweeps' middle key: the blade across the front.
  const ACROSS = [0, 0, 0, 90, 0, 35, -5, 0];
  // Active-stage keys per kind and variant, first to last. A sweep's flexion
  // here is 0 and gets the tilt; the middle key of a sweep is its mid-swing.
  const KEYS = {
    light: {
      // forehand, from out on the right across the front to the left
      "sweep-right": [[-22, 0, 0, 90, 0, 10, -48, 0], ACROSS, [22, 0, 0, 90, 0, 50, 15, 0]],
      // backhand, from across the chest out to the right
      "sweep-left": [[20, 0, 0, 90, 0, 95, -30, 0], ACROSS, [-22, 0, 0, 90, 0, 10, -48, 0]],
      // from above the head, down through the front to below the waist
      chop: [[-10, 0, 146, 0, -12, 0, -48, -18], [5, 0, 106, 0, -7, 0, -48, -18], [20, 0, 15, 4, 8, 0, -48, -18]],
      // drawn back beside the ribs, then driven out along the aim toward the
      // centre line, the point leading
      thrust: [
        [[-15, 0, -58, 32.9, 0.7, 2, 37.1, 18], [0, 0, -20.6, 20.8, -12.9, 16.6, -21.5, 1.9], [25, 0, 6.6, 17.8, -5.9, 2, -48, -18]], // -35°
        [[-15, 0, -58, 27.3, 2.1, 2, 44.9, 18], [0, 0, -8.9, 19.1, -11.8, 19.5, -20, 1.2], [25, 0, 23.7, 21.4, -5.5, 2, -48, -18]], // -17.5°
        [[-15, 0, -58, 25.3, 3.5, 3.9, 50, 13.2], [0, 0, 0.7, 18.8, -10, 22.3, -16, 0.5], [25, 0, 41.3, 24.5, -4.8, 2, -48, -12.8]], // 0°
        [[-15, 0, -58, 20.7, 2.9, 14.1, 50, 14.6], [0, 0, 9.4, 16.5, -7.9, 30.7, -17.2, -0.6], [25, 0, 60.6, 23.7, -6.4, 2, -48, -17.5]], // 17.5°
        [[-15, 0, -54.7, 16.1, 1, 22.6, 50, 16.1], [0, 0, 17.3, 14.3, -5.7, 39.9, -18.2, -1.7], [25, 0, 80.4, 22.2, -8.8, 2, -48, -18]], // 35°
      ],
      // a thrust made leaning 15° in: the arm lifts to keep the point on the
      // aim despite the lean
      lunge: [
        [[-15, 15, -58, 25.9, 0.7, 2, 44.5, 18], [0, 15, -19.7, 18.2, -8.9, 21.7, -14.9, 1], [25, 15, 19.8, 19.8, -7.1, 2, -48, -18]], // -35°
        [[-15, 15, -58, 24, 2.3, 4.3, 50, 18], [0, 15, -7.8, 18.5, -8.2, 25.2, -12.8, 0.5], [25, 15, 37.6, 23.2, -5.9, 2, -48, -18]], // -17.5°
        [[-15, 15, -58, 23.8, 4.8, 14.2, 50, 13.8], [0, 15, 3, 19.2, -6.7, 27.9, -9.1, -0.1], [25, 15, 55.8, 26.7, -4.9, 2, -48, -10.8]], // 0°
        [[-15, 15, -56.4, 20, 2.9, 24.8, 50, 16.5], [0, 15, 11.3, 17.4, -4.6, 37.9, -10.6, -1.3], [25, 15, 76.4, 26.7, -7.1, 2, -48, -13.8]], // 17.5°
        [[-15, 15, -47.6, 16.6, 0.5, 31.2, 50, 18], [0, 15, 19.6, 16.1, -2.2, 49.1, -13.4, -2.6], [25, 15, 97.5, 25.2, -10.6, 2, -48, -16.3]], // 35°
      ],
    },
    heavy: {
      "sweep-right": [[-33, 0, 0, 90, 0, 5, -48, 0], ACROSS, [33, 0, 0, 90, 0, 55, 15, 0]],
      "sweep-left": [[33, 0, 0, 90, 0, 115, -40, 0], ACROSS, [-33, 0, 0, 90, 0, 5, -48, 0]],
      // the windup leans back with the blade drawn back past the head (the
      // first key, passed on the way), then from over the head through to
      // low in front, leaning in
      chop: [
        [-25, -12, 150, 0, -12, 0, -48, -18],
        [-25, -8, 135, 0, -12, 0, -48, -18], [-5, 0, 110, 0, -9, 0, -48, -18], [12, 6, 55, 2, 0, 0, -48, -18], [30, 14, 0, 4, 8, 0, -48, -18],
      ],
      // a thrust whose windup draws the blade back past light's start, the
      // point raised and the body leaning back (the first key of each row,
      // passed on the way to the second), then through to a longer, leaning
      // finish
      thrust: [
        [[-32, -10, -58, 8.7, 22.3, 13.8, 50, 18], [-15, 0, -58, 32.9, 0.7, 2, 37.1, 18], [0, 0, -20.6, 20.8, -12.9, 16.6, -21.5, 1.9], [30, 6, 9.5, 20.6, -2.6, 2, -48, -18]], // -35°
        [[-32, -10, -58, 10, 23.9, 19.4, 50, 14.4], [-15, 0, -58, 27.3, 2.1, 2, 44.9, 18], [0, 0, -8.9, 19.1, -11.8, 19.5, -20, 1.2], [30, 6, 26.8, 25.3, -1.6, 2, -48, -18]], // -17.5°
        [[-32, -10, -44.8, 9.1, 22.3, 21.3, 50, 8], [-15, 0, -58, 25.3, 3.5, 3.9, 50, 13.2], [0, 0, 0.7, 18.8, -10, 22.3, -16, 0.5], [30, 6, 45, 29.5, -1.8, 2, -48, -14]], // 0°
        [[-32, -10, -33.9, 2.8, 22.5, 26.2, 50, 9.9], [-15, 0, -58, 20.7, 2.9, 14.1, 50, 14.6], [0, 0, 9.4, 16.5, -7.9, 30.7, -17.2, -0.6], [30, 6, 65.6, 29.8, -4.6, 2, -48, -18]], // 17.5°
        [[-32, -10, -17.4, 2, 21.8, 23.7, 50, 5.3], [-15, 0, -54.7, 16.1, 1, 22.6, 50, 16.1], [0, 0, 17.3, 14.3, -5.7, 39.9, -18.2, -1.7], [30, 6, 87.1, 28.4, -8.5, 2, -48, -18]], // 35°
      ],
      lunge: [
        [[-32, 5, -51.1, 6.2, 28.3, 21.2, 50, 17.7], [-15, 15, -58, 25.9, 0.7, 2, 44.5, 18], [0, 15, -19.7, 18.2, -8.9, 21.7, -14.9, 1], [30, 21, 22.5, 23.9, -4.8, 2, -48, -18]], // -35°
        [[-32, 5, -45.8, 8.4, 30.1, 24.3, 50, 13.7], [-15, 15, -58, 24, 2.3, 4.3, 50, 18], [0, 15, -7.8, 18.5, -8.2, 25.2, -12.8, 0.5], [30, 21, 40.4, 29, -3.7, 2, -48, -18]], // -17.5°
        [[-32, 5, -32.4, 7.2, 26.6, 26.7, 50, 6.6], [-15, 15, -58, 23.8, 4.8, 14.2, 50, 13.8], [0, 15, 3, 19.2, -6.7, 27.9, -9.1, -0.1], [30, 21, 59.4, 32.7, -2.3, 2, -48, -12]], // 0°
        [[-32, 5, -19, 2, 30, 30.1, 50, 6.6], [-15, 15, -56.4, 20, 2.9, 24.8, 50, 16.5], [0, 15, 11.3, 17.4, -4.6, 37.9, -10.6, -1.3], [30, 21, 81.6, 33.6, -6.1, 2, -48, -15.3]], // 17.5°
        [[-32, 5, -1.9, 2, 32.2, 28.7, 48, 1.7], [-15, 15, -47.6, 16.6, 0.5, 31.2, 50, 18], [0, 15, 19.6, 16.1, -2.2, 49.1, -13.4, -2.6], [30, 21, 104.4, 31.9, -11.3, 2, -48, -18]], // 35°
      ],
    },
  };
  const AIMED = new Set(["thrust", "lunge"]);
  // Swings whose first key is a point the windup passes through on its way
  // to the strike's start, not a key of the active stage.
  const WINDUP_VIA = new Set(["heavy/thrust", "heavy/lunge", "heavy/chop"]);
  const FLEX_RANGE = 58; // the sweeps' tilt stays this far inside the shoulder's flexion limits

  const smoothstep = (u) => u * u * (3 - 2 * u);
  const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
  const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
  const pitchOf = (swing) => (swing.aim && Number.isFinite(swing.aim.pitch) ? swing.aim.pitch : 0);

  // The swing for a click, from the movement input and state then: `fwd`,
  // `side` (-1..1, + right), `ground`, and `boost`: true or 0 during a boost
  // dash, else the ms since it ended (null, or anything over LUNGE_WINDOW,
  // for none; from movement.js state: `s.boost ? 0 : s.t - s.boostAt -
  // C.BOOST_MS`).
  function variant(move) {
    if (!move.ground) return "chop";
    const b = move.boost;
    if (b === true || (typeof b === "number" && b >= 0 && b <= LUNGE_WINDOW)) return "lunge";
    if (move.fwd > 0.5 && Math.abs(move.side) < 0.5) return "thrust";
    return move.side < 0 ? "sweep-left" : "sweep-right";
  }

  // A swing begun at `t` (ms) with the attack row `def` from `arms`, aimed
  // with `aim` = { pitch } (radians, + up; the camera pitch at the click;
  // missing means level). Nothing is started: the object is all there is,
  // so a swing that has not begun can be made just to ask `path` where it
  // would go. `stoppedAt` (0..1 of the active stage, or null) is set by
  // whoever finds the blade stopped: the active stage then holds there until
  // it would have ended, and the recovery starts from that pose.
  function start(def, kind, variant, t, aim) {
    const pitch = aim && Number.isFinite(aim.pitch) ? aim.pitch : 0;
    return {
      kind, variant, t0: t, stoppedAt: null, aim: { pitch },
      windup: Math.max(1, def.windup_ms), active: Math.max(1, def.active_ms), recover: Math.max(1, def.recover_ms),
    };
  }

  const stopped = (swing) => (swing.stoppedAt === null || swing.stoppedAt === undefined ? null : clamp01(swing.stoppedAt));

  // Where the swing is at `t`: the stage and how far through it (0..1).
  function phase(swing, t) {
    let e = Math.max(0, t - swing.t0);
    if (e < swing.windup) return { stage: "windup", u: e / swing.windup };
    e -= swing.windup;
    if (e < swing.active) {
      const u = e / swing.active, s = stopped(swing);
      return { stage: "active", u: s === null ? u : Math.min(u, s) };
    }
    e -= swing.active;
    if (e < swing.recover) return { stage: "recover", u: e / swing.recover };
    return { stage: "done", u: 1 };
  }

  // The pose `u` (0..1) of the way through the keys `k`: a cubic through
  // them with each dof's slope shared across a key (so the arm passes it
  // without a kink) and flat where that dof turns back, so it never
  // overshoots a key (and keys in range give poses in range).
  function slope(k, i, d) {
    const n = k.length - 1;
    const before = i > 0 ? k[i][d] - k[i - 1][d] : null, after = i < n ? k[i + 1][d] - k[i][d] : null;
    if (before === null) return after;
    if (after === null) return before;
    return before * after <= 0 ? 0 : (2 * before * after) / (before + after);
  }
  function along(k, u, out) {
    const n = k.length - 1, x = clamp01(u) * n;
    const i = Math.min(n - 1, Math.floor(x)), f = x - i, f2 = f * f, f3 = f2 * f;
    for (let d = 0; d < out.length; d++) {
      out[d] = (2 * f3 - 3 * f2 + 1) * k[i][d] + (f3 - 2 * f2 + f) * slope(k, i, d)
        + (-2 * f3 + 3 * f2) * k[i + 1][d] + (f3 - f2) * slope(k, i + 1, d);
    }
    return out;
  }

  // What this module keeps per rig: the right hand's and shoulder's bone
  // indices, and each sweep's untilted mid-swing geometry.
  function cache(rig) {
    if (rig.attack) return rig.attack;
    const index = (id) => rig.parts.findIndex((p) => p.id === id);
    return (rig.attack = { hand: index("right-hand"), shoulder: index("upper-right-arm"), tilt: {} });
  }

  // A sweep's mid-swing tip, untilted, relative to the shoulder's pivot in
  // the body's forward-up plane: the shoulder's height, the tip's distance
  // from it in that plane and its elevation angle (degrees). Flexion turns
  // that angle one for one about the shoulder.
  function sweepGeometry(rig, kind, variant) {
    const c = cache(rig), name = `${kind}/${variant}`;
    if (c.tilt[name]) return c.tilt[name];
    const k = KEYS[kind][variant];
    const a = write(window.Rig.zero(rig), along(k, 0.5, new Array(8)), 1);
    // at yaw 0 the body's front is world -z
    const m = window.Rig.matrices(rig, { pos: [0, 0, 0], yaw: 0 }, a);
    const tip = blade(rig, m, SWEEP_SWORD).tip, s = 16 * c.shoulder;
    const tipY = tip[1], tipF = -tip[2], sy = m[s + 13], sf = -m[s + 14];
    return (c.tilt[name] = { sy, radius: Math.hypot(tipY - sy, tipF - sf), elevation: Math.atan2(tipY - sy, tipF - sf) / DEG });
  }

  // The keys a swing runs through, for its kind, variant and aim:
  // `{ via, keys }`, `via` a pose the windup passes through (or null).
  function keysFor(rig, swing) {
    const kind = swing.kind in KEYS ? swing.kind : "light", k = KEYS[kind][swing.variant];
    if (!k) return null;
    const pitch = pitchOf(swing) / DEG;
    let keys = k;
    if (AIMED.has(swing.variant)) {
      const p = clamp(pitch, -THRUST_AIM, THRUST_AIM);
      const step = THRUST_PITCHES[1] - THRUST_PITCHES[0];
      const x = (p - THRUST_PITCHES[0]) / step, i = Math.min(THRUST_PITCHES.length - 2, Math.floor(x)), f = x - i;
      keys = k[i].map((key, j) => key.map((v, d) => v + (k[i + 1][j][d] - v) * f));
    }
    const via = WINDUP_VIA.has(`${kind}/${swing.variant}`) ? keys[0] : null;
    if (via) keys = keys.slice(1);
    if (swing.variant === "chop") {
      const shift = clamp(pitch, -CHOP_AIM, CHOP_AIM), n = keys.length - 1;
      keys = keys.map((key, j) => key.map((v, d) => (d === FLEX ? v + (shift * j) / n : v)));
    } else if (!AIMED.has(swing.variant)) {
      // a sweep: tilt its plane so the mid-swing tip is at the aimed height,
      // as far as the shoulder allows
      const g = sweepGeometry(rig, kind, swing.variant);
      const height = clamp(SWEEP_LEVEL + AIM_AHEAD * Math.tan(pitchOf(swing)), SWEEP_LOW, SWEEP_HIGH);
      const want = Math.asin(clamp((height - g.sy) / g.radius, -1, 1)) / DEG;
      const tilt = clamp(want - g.elevation, -FLEX_RANGE, FLEX_RANGE);
      keys = keys.map((key) => key.map((v, d) => (d === FLEX ? v + tilt : v)));
    }
    return { via, keys };
  }

  // The swing's keys, made once per swing and rig.
  const resolved = new WeakMap();
  function keysOf(rig, swing) {
    const r = resolved.get(swing);
    if (r && r.rig === rig && r.kind === swing.kind && r.variant === swing.variant && r.pitch === pitchOf(swing)) return r.made;
    const made = keysFor(rig, swing);
    resolved.set(swing, { rig, kind: swing.kind, variant: swing.variant, pitch: pitchOf(swing), made });
    return made;
  }

  // The pose for a swing at a stage and point in it, into `out`, and the
  // weight the waist's part takes over motion's. The windup eases from the
  // carried pose (through `via`, if the swing has one) to the first key; the
  // active stage runs through the keys at an even pace (the fast part); the
  // recovery eases back from where the active stage left off. The waist's
  // part is the swing's own throughout (the carried pose has none, so the
  // windup starts from the next pose's); the weight carries the ease.
  function poseAt(rig, swing, stage, u, out) {
    const made = keysOf(rig, swing);
    if (!made || stage === "done") {
      for (let d = 0; d < 8; d++) out[d] = CARRY[d];
      return 0;
    }
    const k = made.keys;
    if (stage === "active") {
      along(k, u, out);
      return 1;
    }
    const w = smoothstep(u);
    if (stage === "windup") {
      const route = made.via ? [CARRY, made.via, k[0]] : [CARRY, k[0]];
      const start = route[1].slice(0, 2).concat(CARRY.slice(2));
      along([start, ...route.slice(1)], w, out);
      return w;
    }
    const s = stopped(swing), from = along(k, s === null ? 1 : s, new Array(8));
    for (let d = 2; d < 8; d++) out[d] = from[d] + (CARRY[d] - from[d]) * w;
    out[WAIST_TWIST] = from[WAIST_TWIST];
    out[WAIST_LEAN] = from[WAIST_LEAN];
    return 1 - w;
  }

  // Writes pose `p` onto the angle set `a`: the arm's joints replaced, the
  // fingers closed on the grip, the waist's twist and lean moved toward the
  // pose's by `weight`.
  function write(a, p, weight) {
    const t = a.torso;
    t[0] = t[0] * (1 - weight) + p[WAIST_TWIST] * weight;
    t[1] = t[1] * (1 - weight) + p[WAIST_LEAN] * weight;
    const s = a[ARM[0]], e = a[ARM[1]], w = a[ARM[2]];
    s[0] = p[2]; s[1] = p[3]; s[2] = p[4];
    e[0] = p[5];
    w[0] = p[6]; w[1] = p[7];
    if (a[FINGERS]) a[FINGERS][0] = HOLD_CURL;
    return a;
  }

  // The swing's pose at `t` on top of the angles `angles` (from
  // Motion.angles, clamped), in place; returns `angles`. With `swing` null
  // (or a finished swing) this is the carried pose, so the sword arm never
  // swings like an empty hand, and the waist is left to motion. Every pose
  // is within the joint limits as made.
  function apply(rig, angles, swing, t) {
    if (!angles.torso || !angles[ARM[0]] || !angles[ARM[1]] || !angles[ARM[2]]) return angles;
    if (!swing) return write(angles, CARRY, 0);
    const { stage, u } = phase(swing, t);
    const p = new Array(8);
    return write(angles, p, poseAt(rig, swing, stage, u, p));
  }

  // The blade in world metres for bone matrices `bones` (Rig.matrices) and
  // the weapon row: `base` where the blade leaves the grip, `tip` its point.
  function blade(rig, bones, weapon) {
    const o = 16 * cache(rig).hand;
    const axis = (v) => [0, 1, 2].map((r) => bones[o + r] * v[0] + bones[o + 4 + r] * v[1] + bones[o + 8 + r] * v[2]);
    const d = axis(GRIP), palm = axis(PALM);
    const at = (mm) => [0, 1, 2].map((r) => bones[o + 12 + r] + palm[r] + (d[r] * mm) / 1000);
    return { base: at(weapon.grip_mm), tip: at(weapon.grip_mm + weapon.blade_mm) };
  }

  // The blade at `n` evenly spaced points of the active stage, from `fromU`
  // to 1, for the body at `root` with the motion angles `baseAngles` (left
  // untouched), aimed as the swing is. Ignores `stoppedAt`: this is where
  // the swing would go. `swing` may be one made by `start` just to ask.
  function path(rig, root, baseAngles, weapon, swing, fromU, n) {
    const out = [], p = new Array(8), bones = new Float32Array(16 * rig.bones.length);
    const a = { lift: baseAngles.lift };
    for (let i = 0; i < n; i++) {
      const u = n === 1 ? fromU : fromU + ((1 - fromU) * i) / (n - 1);
      for (const key in rig.joints) a[key] = Float64Array.from(baseAngles[key]);
      write(a, p, poseAt(rig, swing, "active", u, p));
      out.push(blade(rig, window.Rig.matrices(rig, root, window.Rig.clamp(rig, a), bones), weapon));
    }
    return out;
  }

  // The sword's voxels, in a frame where the blade runs up +y from y = 0
  // (cells `blade_mm / voxelMm` long, two wide in x = -1..0, one thick at
  // z = 0, the last two rows one wide so it ends in a point), a crossguard
  // 6 wide and 3 deep under it, the grip down to the palm (`grip_mm`), and
  // a pommel past it. Each is `{ part: 0, x, y, z, rgb }`.
  const STEEL = [188, 194, 204], GUARD = [120, 96, 60], HILT = [70, 52, 40];
  function sword(weapon, voxelMm) {
    const out = [], put = (x, y, z, rgb) => out.push({ part: 0, x, y, z, rgb });
    const n = Math.max(3, Math.round(weapon.blade_mm / voxelMm)), g = Math.max(2, Math.round(weapon.grip_mm / voxelMm));
    for (let y = 0; y < n; y++) {
      if (y < n - 2) put(-1, y, 0, STEEL);
      put(0, y, 0, STEEL);
    }
    for (let x = -3; x <= 2; x++) for (let z = -1; z <= 1; z++) put(x, -1, z, GUARD);
    for (let y = -g; y <= -2; y++) for (const x of [-1, 0]) put(x, y, 0, HILT);
    for (const x of [-1, 0]) for (let z = -1; z <= 1; z++) put(x, -g - 1, z, GUARD);
    return out;
  }

  // The world matrix (Float32Array(16), column-major) that places `sword`'s
  // model, at `voxelMetres` per cell, in the right hand for bone matrices
  // `bones`: the blade's centre line runs from `blade`'s base to its tip,
  // its width along EDGE.
  function swordMatrix(rig, bones, weapon, voxelMetres, out) {
    out = out || new Float32Array(16);
    const o = 16 * cache(rig).hand;
    const axis = (v) => [0, 1, 2].map((r) => bones[o + r] * v[0] + bones[o + 4 + r] * v[1] + bones[o + 8 + r] * v[2]);
    const x = axis(EDGE), y = axis(GRIP), z = axis([1, 0, 0]), palm = axis(PALM);
    const lift = weapon.grip_mm / 1000 + voxelMetres / 2, side = voxelMetres / 2;
    for (let r = 0; r < 3; r++) {
      out[r] = x[r]; out[4 + r] = y[r]; out[8 + r] = z[r];
      out[12 + r] = bones[o + 12 + r] + palm[r] + y[r] * lift + x[r] * side;
    }
    out[3] = 0; out[7] = 0; out[11] = 0; out[15] = 1;
    return out;
  }

  return { variant, start, phase, apply, blade, path, sword, swordMatrix };
})();
