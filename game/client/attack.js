// Sword attacks: which swing a click makes, the swing's timeline, the right
// arm's pose through it, and where the blade is. Pure functions of their
// arguments; the caller keeps the swing object and the clock (ms).
//
// The rig's conventions hold (rig.js): metres, degrees, +x the body's left,
// +z its front. The sword is in the right hand (bone 10): it starts
// `grip_mm` from the hand bone's origin along GRIP, a fixed direction in the
// hand's frame, and runs `blade_mm` further. With the arm hanging at rest,
// GRIP points forward and 15° up, so the blade stands out of the fist at a
// right angle to the forearm, as a sword is held.
//
// A pose is eight numbers: waist twist and lean, added to the angles motion
// made; shoulder flex, abduction, twist; elbow bend; wrist flex, deviation,
// which replace them. Each swing's active stage runs through key poses
// found by placing the blade (where the tip should be and which way the
// blade should point) and solving for the joints, so the arm stays in range
// all the way. Shoulder abduction near 90° turns the elbow and wrist flexion
// into horizontal hinges, which is what keeps a sweep level.
window.Attack = (() => {
  const DEG = Math.PI / 180;
  const GRIP = [0, Math.sin(15 * DEG), Math.cos(15 * DEG)];
  const LUNGE_WINDOW = 150; // ms after a boost in which a click lunges
  const LUNGE_LEAN = 15; // degrees of extra waist bend in a lunge
  const ARM = ["upper-right-arm", "lower-right-arm", "right-hand"];
  // pose layout: [twist, lean, flex, abd, twist, bend, flex, dev]
  const WAIST_TWIST = 0, WAIST_LEAN = 1;

  // When no swing runs: the hand in front of the right hip, the blade
  // forward and up, the point toward the centre line (a low guard).
  const CARRY = [0, 0, 22, 0, -3, 12, -24, -3];
  // Active-stage key poses per variant, first to last.
  const KEYS = {
    // forehand, right to left at chest height
    "sweep-right": [
      [-35, 0, 0, 90, 0, 0, -50, 0],
      [35, 0, 0, 90, 0, 60, 0, 0],
    ],
    // backhand, from across the chest out to the right
    "sweep-left": [
      [35, 0, 0, 90, 0, 115, -50, 0],
      [-35, 0, 0, 90, 0, 0, -50, 0],
    ],
    // drawn back beside the ribs, then driven out along the facing toward
    // the centre line, the point level all the way
    thrust: [
      [-17, 0, -60, 22, 9, 3, 50, 7],
      [-2, 0, -3, 21, -6, 19, -10, 0],
      [35, 0, 38, 35, 4, 0, -50, -9],
    ],
    // a thrust made leaning in (LUNGE_LEAN, added below): the arm lifts to
    // keep the point near chest height despite the lean
    lunge: [
      [-26, 0, -40, 23, -7, 2, 47, 9],
      [11, 0, -4, 15, 10, 18, -2, -1],
      [35, 0, 49, 37, 2, 0, -50, -19],
    ],
    // from above the head, down through the front to below the waist
    chop: [
      [-10, 0, 146, 0, -12, 0, -50, -20],
      [5, 0, 106, 0, -7, 0, -50, -20],
      [20, 0, 15, 4, 8, 0, -50, -20],
    ],
  };

  const smoothstep = (u) => u * u * (3 - 2 * u);
  const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);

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

  // A swing begun at `t` (ms) with the attack row `def` from `arms`.
  // `stoppedAt` (0..1 of the active stage, or null) is set by whoever finds
  // the blade stopped: the active stage then holds there until it would have
  // ended, and the recovery starts from that pose.
  function start(def, kind, variant, t) {
    return {
      kind, variant, t0: t, stoppedAt: null,
      windup: Math.max(1, def.windup_ms), active: Math.max(1, def.active_ms), recover: Math.max(1, def.recover_ms),
    };
  }

  // Where the swing is at `t`: the stage and how far through it (0..1).
  function phase(swing, t) {
    let e = Math.max(0, t - swing.t0);
    if (e < swing.windup) return { stage: "windup", u: e / swing.windup };
    e -= swing.windup;
    if (e < swing.active) {
      const u = e / swing.active;
      return { stage: "active", u: swing.stoppedAt === null ? u : Math.min(u, clamp01(swing.stoppedAt)) };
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

  // The pose for a swing at a stage and point in it. The windup eases from
  // the carried pose to the first key; the active stage runs through the
  // keys at an even pace (the fast part); the recovery eases back from
  // where the active stage left off.
  function poseAt(swing, stage, u, out) {
    const k = KEYS[swing.variant];
    if (!k || stage === "done") {
      for (let d = 0; d < 8; d++) out[d] = CARRY[d];
    } else if (stage === "windup") {
      const w = smoothstep(u), first = k[0];
      for (let d = 0; d < 8; d++) out[d] = CARRY[d] + (first[d] - CARRY[d]) * w;
    } else if (stage === "active") {
      along(k, u, out);
    } else {
      const from = along(k, swing.stoppedAt === null ? 1 : clamp01(swing.stoppedAt), new Array(8));
      const w = smoothstep(u);
      for (let d = 0; d < 8; d++) out[d] = from[d] + (CARRY[d] - from[d]) * w;
    }
    // a lunge leans in through the windup, holds, and straightens in the recovery
    if (swing.variant === "lunge") {
      out[WAIST_LEAN] += LUNGE_LEAN * (stage === "windup" ? smoothstep(u) : stage === "active" ? 1 : 1 - smoothstep(u));
    }
    return out;
  }

  // Writes pose `p` onto the angle set `a`: the arm's joints replaced, the
  // waist's twist and lean added.
  function write(a, p) {
    a.torso[0] += p[WAIST_TWIST];
    a.torso[1] += p[WAIST_LEAN];
    const s = a[ARM[0]], e = a[ARM[1]], w = a[ARM[2]];
    s[0] = p[2]; s[1] = p[3]; s[2] = p[4];
    e[0] = p[5];
    w[0] = p[6]; w[1] = p[7];
    return a;
  }

  // The swing's pose at `t` on top of the angles `angles` (from
  // Motion.angles), in place; returns `angles`. With `swing` null (or a
  // finished swing) this is the carried pose, so the sword arm never swings
  // like an empty hand. Clamp after.
  function apply(rig, angles, swing, t) {
    if (!angles.torso || !angles[ARM[0]] || !angles[ARM[1]] || !angles[ARM[2]]) return angles;
    if (!swing) return write(angles, CARRY);
    const { stage, u } = phase(swing, t);
    return write(angles, poseAt(swing, stage, u, new Array(8)));
  }

  // The blade in world metres for bone matrices `bones` (Rig.matrices) and
  // the weapon row: `base` where the blade leaves the grip, `tip` its point.
  function blade(rig, bones, weapon) {
    const o = 16 * rig.parts.findIndex((p) => p.id === "right-hand");
    const d = [0, 1, 2].map((r) => bones[o + r] * GRIP[0] + bones[o + 4 + r] * GRIP[1] + bones[o + 8 + r] * GRIP[2]);
    const at = (mm) => [0, 1, 2].map((r) => bones[o + 12 + r] + (d[r] * mm) / 1000);
    return { base: at(weapon.grip_mm), tip: at(weapon.grip_mm + weapon.blade_mm) };
  }

  // The blade at `n` evenly spaced points of the active stage, from `fromU`
  // to 1, for the body at `root` with the motion angles `baseAngles` (left
  // untouched). Ignores `stoppedAt`: this is where the swing would go.
  function path(rig, root, baseAngles, weapon, swing, fromU, n) {
    const out = [], p = new Array(8), bones = new Float32Array(16 * rig.bones.length);
    const a = { lift: baseAngles.lift };
    for (let i = 0; i < n; i++) {
      const u = n === 1 ? fromU : fromU + ((1 - fromU) * i) / (n - 1);
      for (const key in rig.joints) a[key] = Float64Array.from(baseAngles[key]);
      write(a, poseAt(swing, "active", u, p));
      out.push(blade(rig, window.Rig.matrices(rig, root, window.Rig.clamp(rig, a), bones), weapon));
    }
    return out;
  }

  return { variant, start, phase, apply, blade, path };
})();
