// Sword attacks: which swing a click makes, the swing's timeline, the right
// arm's pose through it, where the blade is, and the sword's voxel model.
// Pure functions of their arguments (`apply` writes only the angle set it
// is given; nothing writes the swing; what is kept per rig, the swivel
// plans, are functions of their keys); the caller keeps the swing object
// and the clock (ms).
//
// The rig's conventions hold (rig.js): metres, degrees, +x the body's left,
// +z its front. The sword is in the right hand (bone 10): its grip runs
// through the palm (PALM, in the hand's frame) along GRIP, a fixed direction
// in the hand's frame; the blade starts `grip_mm` from the palm and runs
// `blade_mm` further. With the arm hanging at rest, GRIP points forward and
// 15° up, so the blade stands out of the fist at a right angle to the
// forearm, as a sword is held; the fingers curl around the grip (HOLD_CURL).
//
// The sword leads and the arm follows (after the body lab). Item space has
// its origin at the grip centre (PALM), +Y along the handle toward the
// blade (GRIP), +Z the edge (EDGE); the grip frame maps it into the hand's
// frame. A swing is a path of sword poses (where the grip centre is, which
// way the blade and edge point) authored in a LEVEL frame at the right
// shoulder: it moves with the shoulder and turns with the body's heading,
// but not with its lean, and is pitched by the swing's aim:
// - a sweep's blade turns in a plane about an axis near the body's centre
//   line, tilted so the mid-swing tip is at the aimed height: AIM_AHEAD in
//   front, at SWEEP_LEVEL + AIM_AHEAD × tan(pitch), within SWEEP_LOW..
//   SWEEP_HIGH (the view ray lowered by 0.32 m, so a level look sweeps at
//   chest height); aimed low, the body crouches into it (the root lowered,
//   hips and knees bent over the feet where they stand, the waist leaning
//   in: CROUCH_*; at a run only a shallow dip), so the blade reaches down to
//   the shins;
// - a thrust or lunge drives the point along its line from beside the ribs,
//   the line pitched with the aim (up to THRUST_AIM);
// - a chop brings the blade down through a vertical arc; the aim (up to
//   CHOP_AIM) tilts it, none at its start and all at its end.
// Windup, active stage and follow-through are stretches of the same path;
// heavy swings draw back first, the waist wound round as far as it goes
// (through a point further back on the path, or to a drawn-back pose of
// their own), and follow through further along the path before the
// recovery. Getting there from the carried pose, and back to it, is off
// any path: there the arm eases from its solution for one pose to its
// solution for the other (in the limits throughout). Each frame the
// hand's frame is the sword's pose times the inverse grip, the wrist target
// falls out of it, and the shoulder and elbow are solved by two-bone IK
// with the elbow's swivel about the shoulder-wrist line taken from the
// swing's plan (made per kind, variant and aim, continuous along the
// swing and in the aim; see planOf), so the arm never jumps between
// frames; the wrist's two dofs then point the blade as near the posed
// direction as they can, and the edge takes what is left.
// The waist turns with the swing: its twist and lean take over from
// motion's by a weight that rises with the windup's ease, holds at 1
// through the active stage and falls with the recovery's (0 with no swing),
// so twist = motion + (swing − motion) × weight; a low sweep's crouch comes
// and goes by the same weight.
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
  // the grip frame's rotation: item space (X = Y × Z, Y along GRIP, Z along
  // EDGE) into the hand's frame; its origin is PALM
  const GRIP_R = [-1, 0, 0, ...GRIP, ...EDGE];
  const LUNGE_WINDOW = 150; // ms after a boost in which a click lunges
  const ARM = ["upper-right-arm", "lower-right-arm", "right-hand"];
  const FINGERS = "right-fingers";
  const SWEEP_LEVEL = 1.3, SWEEP_LOW = 0.25, SWEEP_HIGH = 2.0, AIM_AHEAD = 1.5; // metres
  const THRUST_AIM = 35, CHOP_AIM = 20; // degrees
  // a sweep's plane tilts down and up this far at most (degrees): further
  // down, the arm out to the side cannot keep the blade in it
  const SWEEP_TILT = [19, 45];
  // Aimed low, a sweep crouches: from an aimed height of CROUCH_FROM down to
  // CROUCH_FULL the body lowers (the root's `lift`) by up to CROUCH_DROP,
  // the knees and hips bending with the feet kept where they are, and the
  // waist leans in by up to CROUCH_LEAN, which lets the plane tilt down
  // that much further than the arm alone could.
  const CROUCH_FROM = 1.0, CROUCH_FULL = 0.35, CROUCH_DROP = 0.3, CROUCH_LEAN = 25; // metres, degrees
  // Moving, the legs are busy: the crouch's drop is full walking (up to
  // CROUCH_RUN[0] m/s), fading to a shallow dip, CROUCH_DIP of it, at a run
  // (from CROUCH_RUN[1]), so the running legs stay inside their limits.
  const CROUCH_RUN = [2.5, 4.5], CROUCH_DIP = 0.3;
  // How far ahead of the shoulder a sweep's tip passes at mid-swing with
  // the broadsword (grip and blade), whatever is carried: the tilt that
  // puts it at the aimed height is worked out for it.
  const SWEEP_REACH = 1.1;
  // the elbow's pole, body frame: down, out (the body's right) and back
  const ELBOW_POLE = (() => { const v = [-0.55, -0.8, -0.25], l = Math.hypot(...v); return v.map((x) => x / l); })();

  const smoothstep = (u) => u * u * (3 - 2 * u);
  const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
  const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
  const lerp = (a, b, t) => a + (b - a) * t;
  const pitchOf = (swing) => (swing && swing.aim && Number.isFinite(swing.aim.pitch) ? swing.aim.pitch : 0);
  const norm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
  const UP = [0, 1, 0];
  // `v` made perpendicular to unit `y`, unit
  const across = (v, y) => { const d = v[0] * y[0] + v[1] * y[1] + v[2] * y[2]; return norm([v[0] - y[0] * d, v[1] - y[1] * d, v[2] - y[2] * d]); };

  // ---- the sword's paths, in the chest's frame at the right shoulder (+x
  // left, +y up, +z front, origin the shoulder), unpitched; σ runs through
  // a swing (the active stage, a heavy windup further back), 0 near
  // mid-strike. Each sets `o.p` (grip centre), `o.y` (blade), `o.z` (edge).
  // They are shaped for this arm: the right shoulder cannot bring the upper
  // arm across the body (its abduction starts at 0), and a two-dof wrist
  // holds the blade in the forearm's bending plane, 55-155° from the
  // forearm. ----
  const S = (d) => Math.sin(d * DEG), C = (d) => Math.cos(d * DEG);
  // A sweep: the upper arm out to the right at shoulder height, the
  // forearm turning in the horizontal plane from almost straight (bearing
  // fb, degrees, + left) and the blade ahead of it at bearing bb. f 0 is
  // out on the right, 1 across to the left. Both ways the sword is held the
  // same (it is double-edged: a backhand leads with the other edge), so
  // the hand, and with it the wrist, is where the forehand has it.
  function sweep(f, o) {
    const fb = Math.max(-86, -82 + 50 * f), bb = -30 + 80 * f;
    o.p = [-0.25 + 0.27 * S(fb), 0, -0.02 + 0.27 * C(fb)];
    o.y = [S(bb), 0, C(bb)];
    o.z = [C(bb), 0, -S(bb)];
  }
  // A thrust: the arm near straight, swinging from back and down beside
  // the ribs to forward and down, the wrist holding the point level (a
  // little up), so the point is driven forward along the front. The hinge folds one way and the
  // shoulder twists ±60°, so the elbow cannot ride high with the forearm
  // hanging: a level point needs the forearm well below level. The aim
  // (`pitch`, degrees) is taken in the path: the point pitched with it and
  // the arm ending higher or lower, the draw shortened looking up so the
  // wrist can still hold the point; `lean` (the swing's own waist lean,
  // + forward) keeps the drawn-back arm inside the shoulder's extension.
  // Past σ −1 (a heavy windup) the arm holds there: the waist draws it.
  function thrust(sig, o, lean, pitch) {
    const f = clamp((sig + 1) / 2, 0, 1), p = clamp(pitch, -THRUST_AIM, THRUST_AIM);
    const back = Math.max(-46, -50 - lean, p - 52), arm = back + (40 + p - back) * f, up = 8 + p;
    o.p = [-0.12, -0.51 * C(arm), 0.51 * S(arm)];
    o.y = [0, S(up), C(up)];
    o.z = across(UP, o.y);
  }
  // A chop: the arm near straight on an arc from up in front to down in
  // front, the blade 58-72° ahead of it, from up and back to level.
  function chop(sig, o) {
    const f = (sig + 1) / 2, arm = 45 - 120 * f, blade = arm + Math.max(58, 58 + 14 * f);
    const r = 0.42 + 0.02 * clamp(f, 0, 1); // less far overhead, where leaning in takes reach
    o.p = [-0.12, r * S(arm), r * C(arm)];
    o.y = [0, S(blade), C(blade)];
    o.z = [0, -C(blade), S(blade)];
  }
  const TRACKS = {
    "sweep-right": (sig, o) => sweep((sig + 1) / 2, o), // forehand: from the right across to the left
    "sweep-left": (sig, o) => sweep((1 - sig) / 2, o), // backhand: from across the chest out to the right
    thrust, lunge: thrust, chop: (sig, o) => chop(sig, o),
  };
  // When no swing runs: the grip in front of the right hip, the elbow
  // bent, the blade forward and up, the point toward the centre line (a
  // low guard).
  function carry(o) {
    o.p = [-0.08, -0.44, 0.24];
    o.y = [S(7) * C(25), S(25), C(7) * C(25)];
    o.z = across(UP, o.y);
    return o;
  }

  // Each swing's stretch of its path: the active stage runs σ a0..a1 at an
  // even pace. A heavy swing draws back first: through `via`, a point
  // further back on its path, or to `draw`, a sword pose of its own (the
  // grip `p` from the shoulder and the blade `y`, in the chest's frame),
  // with the waist wound round to `viaWaist` there; and it follows through
  // `follow` further along its path before the recovery eases back. The
  // waist's [twist, lean] keys run through the active stage.
  const SPANS = {
    light: {
      "sweep-right": { a: [-0.55, 0.9], waist: [[-28, 0], [0, 0], [28, 0]] },
      "sweep-left": { a: [-0.9, 0.55], waist: [[28, 0], [0, 0], [-28, 0]] },
      chop: { a: [-0.9, 1.0], waist: [[-10, 0], [5, 0], [20, 0]] },
      thrust: { a: [-0.9, 0.9], waist: [[-5, 0], [5, 0], [25, 0]] },
      // a thrust made leaning 15° in
      lunge: { a: [-0.9, 0.9], waist: [[-5, 15], [5, 15], [25, 15]] },
    },
    heavy: {
      // drawn back level over the right shoulder, the hand before it
      "sweep-right": { a: [-0.62, 1.0], draw: { p: [0.11, -0.28, 0.16], y: [-0.33, 0.9, -0.29] }, viaWaist: [-35, 0], follow: 0.25, waist: [[-31, 0], [0, 0], [31, 0]] },
      // drawn back across, up over the left shoulder
      "sweep-left": { a: [-1.0, 0.62], draw: { p: [-0.3, -0.01, 0.28], y: [0.66, 0.21, -0.72] }, viaWaist: [35, 0], follow: 0.25, waist: [[31, 0], [0, 0], [-31, 0]] },
      // the windup leans back with the blade drawn back past the head, then
      // from over the head through to low in front, leaning in
      chop: { a: [-1.0, 1.2], via: -1.5, viaWaist: [-35, -12], follow: 0.3, waist: [[-25, -8], [-5, 0], [12, 6], [30, 14]] },
      // the windup draws the blade back past light's start, the point
      // raised and the body leaning back; a longer, leaning finish
      thrust: { a: [-0.95, 1.0], via: -1.1, viaWaist: [-35, -4], follow: 0, waist: [[-3, 0], [5, 0], [26, 6]] },
      lunge: { a: [-0.95, 1.0], via: -1.1, viaWaist: [-35, 8], follow: 0, waist: [[-3, 15], [5, 15], [26, 21]] },
    },
  };
  // of a heavy windup, when it is drawn back (`via` or `draw`); of its
  // recovery, how long it follows through
  const DRAW_AT = 0.55, FOLLOW_FOR = 0.35;
  const spanOf = (swing) => {
    const kind = swing.kind in SPANS ? swing.kind : "light";
    return SPANS[kind][swing.variant] || null;
  };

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

  // The waist's keys `u` (0..1) of the way through `k`: a cubic through them
  // with each channel's slope shared across a key (so the waist passes it
  // without a kink) and flat where that channel turns back, so it never
  // overshoots a key (and keys in range give values in range).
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

  // What this module keeps per rig: bone indices, the chain from the root to
  // the right shoulder, the arm's rest vectors and lengths, its joints, and
  // the last swivel plans made (see planOf).
  function cache(rig) {
    if (rig.attack) return rig.attack;
    const index = (id) => rig.parts.findIndex((p) => p.id === id);
    const hand = index("right-hand"), shoulder = index("upper-right-arm"), elbow = index("lower-right-arm"), torso = index("torso");
    const pivot = (i) => (i >= 0 ? rig.parts[i].pivot : [0, 0, 0]);
    // the torso's origin at rest (body frame, the root on the floor)
    const base = [0, 0, 0];
    for (let p = rig.parts[torso]; p; p = p.parent === null ? null : rig.parts[p.parent]) for (let k = 0; k < 3; k++) base[k] += p.pivot[k];
    const upper = pivot(elbow), fore = pivot(hand);
    const c = (rig.attack = {
      hand, shoulder, base, shoulderAt: pivot(shoulder).slice(), upper, fore,
      l1: Math.hypot(...upper), l2: Math.hypot(...fore),
      joint: { torso: rig.joints.torso, shoulder: rig.joints[ARM[0]], elbow: rig.joints[ARM[1]], wrist: rig.joints[ARM[2]] },
      trials: [{ s: new Float64Array(3), e: new Float64Array(1), w: new Float64Array(2), cost: 0 }],
      from: new Float64Array(6), plans: new Map(), carryPhi: 0, carryRef: null,
    });
    // the shoulder's height standing upright, for the sweeps' tilt
    c.restY = shoulderOf(c, UPRIGHT).at[1];
    // the carried pose's swivel, found once for the upright body
    const o = carry({}), sh = shoulderOf(c, UPRIGHT);
    o.p = [0, 1, 2].map((k) => sh.at[k] + o.p[k]); o.sh = sh;
    const r = reach(c, o);
    c.carryPhi = bestSwivel(c, r);
    const t = trial(c, r, c.carryPhi, c.trials[0]);
    c.carryRef = [...t.s, ...t.w];
    return c;
  }
  const UPRIGHT = { torso: [0, 0, 0], lift: 0 };
  // The shoulder's height for a swing's crouch, the body otherwise upright.
  function crouchedY(c, swing) {
    const k = crouchOf(swing);
    return k === NO_CROUCH ? c.restY : shoulderOf(c, { torso: [0, k.lean, 0], lift: -k.drop }).at[1];
  }

  // The right shoulder (the upper arm's pivot) in the body frame for the
  // angle set `a`, the torso's rotation, and the waist's twist and lean.
  function shoulderOf(c, a) {
    const Rw = Ik.rotation(c.joint.torso, a.torso), s = Ik.apply(Rw, c.shoulderAt);
    return { Rw, at: [c.base[0] + s[0], c.base[1] + (a.lift || 0) + s[1], c.base[2] + s[2]], waist: [a.torso[0], a.torso[1]] };
  }

  // The swing's own waist [twist, lean] at σ along its path (into out): the
  // active stage's keys, and before a0 the windup's (from `viaWaist`).
  function waistAt(span, sig, out) {
    const a0 = span.a[0], a1 = span.a[1];
    if (sig >= a0 || span.via === undefined) return along(span.waist, clamp01((sig - a0) / (a1 - a0)), out);
    return along([span.viaWaist, span.waist[0]], clamp01((sig - span.via) / (a0 - span.via)), out);
  }

  // A swing's crouch: { lean (degrees), drop (metres) } at its full weight
  // (none but for a sweep aimed low).
  const NO_CROUCH = { lean: 0, drop: 0 };
  function crouchOf(swing) {
    if (swing.variant !== "sweep-left" && swing.variant !== "sweep-right") return NO_CROUCH;
    const height = clamp(SWEEP_LEVEL + AIM_AHEAD * Math.tan(pitchOf(swing)), SWEEP_LOW, SWEEP_HIGH);
    const k = smoothstep(clamp01((CROUCH_FROM - height) / (CROUCH_FROM - CROUCH_FULL)));
    return k > 0 ? { lean: CROUCH_LEAN * k, drop: CROUCH_DROP * k } : NO_CROUCH;
  }

  // The aim's turn (degrees, + up, about the shoulder's left-right axis)
  // for a swing at σ, the shoulder `sy` metres above the floor.
  function aimTurn(swing, span, sig, sy) {
    const v = swing.variant, pitch = pitchOf(swing) / DEG;
    if (v === "thrust" || v === "lunge") return 0; // taken in the path
    if (v === "chop") return clamp(pitch, -CHOP_AIM, CHOP_AIM) * clamp01((sig - span.a[0]) / (span.a[1] - span.a[0]));
    // a sweep: its mid-swing tip (SWEEP_REACH ahead of the shoulder) at the
    // aimed height
    const height = clamp(SWEEP_LEVEL + AIM_AHEAD * Math.tan(pitchOf(swing)), SWEEP_LOW, SWEEP_HIGH);
    return clamp(Math.asin(clamp((height - sy) / SWEEP_REACH, -1, 1)) / DEG, -SWEEP_TILT[0] - crouchOf(swing).lean, SWEEP_TILT[1]);
  }

  // The swing's sword at σ (level frame, pitched, origin the shoulder) into
  // o: its path in the chest's frame (shaped by the swing's own lean there)
  // turned with the waist's twist `twist` (degrees) as it is, then by the
  // aim. All but the twist is the swing's own, so the path is the same
  // whatever the legs do.
  const W2 = [0, 0];
  function swordAt(c, swing, span, sig, twist, o) {
    TRACKS[swing.variant](sig, o, waistAt(span, sig, W2)[1], pitchOf(swing) / DEG);
    if (swing.variant === "thrust" || swing.variant === "lunge") {
      // the point turned back against the chest's turn to the left (the
      // arm cannot follow it: that would bring it across the body), so it
      // stays on the aim; turned right, it points outward, which the hand
      // cannot turn back, so the swing starts near square
      const back = Ik.axisTurn(1, -Math.max(0, twist) * DEG);
      o.y = Ik.apply(back, o.y); o.z = Ik.apply(back, o.z);
    }
    // a crouch's share of a low sweep's tilt is the chest's lean, turned
    // with it (so the arm meets the plane as it would at that much less
    // tilt); the rest about the body's left-right axis
    const lean = crouchOf(swing).lean, tilt = aimTurn(swing, span, sig, crouchedY(c, swing)) + lean;
    let R = Ik.mul(Ik.axisTurn(0, -tilt * DEG), Ik.axisTurn(1, twist * DEG));
    if (lean > 0) R = Ik.mul(R, Ik.axisTurn(0, lean * DEG));
    o.p = Ik.apply(R, o.p); o.y = Ik.apply(R, o.y); o.z = Ik.apply(R, o.z);
    o.normal = Ik.apply(R, UP);
    return o;
  }

  // ---- the arm ----
  // The right arm's joints that put the hand on a sword pose `o` (body
  // frame, with `o.sh` its shoulder): the hand's frame is the sword's times
  // the inverse grip, so the wrist is the grip centre less the palm. The
  // elbow's bend comes from the reach (solved for this arm's own bones),
  // the shoulder from where the elbow sits on its circle round the
  // shoulder-wrist line (its swivel, an angle about that line from
  // ELBOW_POLE), in its limits; the wrist's two dofs then point the blade
  // as near as they can.
  //
  // The swivel is free, and it matters: this rig's shoulder cannot bring
  // the upper arm across the body, so reaching across is done by
  // swivelling the elbow out and twisting. It is never searched frame by
  // frame (two nearly as good swivels would trade places and the arm would
  // jump): the carried pose has one swivel, found once per rig, and each
  // swing a swivel plan along its path (planOf), made for its kind, variant
  // and aim and followed continuously.
  //
  // A swivel's cost: the wrist's miss (after the limits) and the blade's
  // residual, with a small pull toward ELBOW_POLE and against twisting the
  // shoulder (squared, as a share of its range: where a straight arm leaves
  // the swivel free, the least twisted is taken).
  const MISS_WEIGHT = 20, POLE_WEIGHT = 0.3, TWIST_WEIGHT = 0.5; // per metre, per radian
  // The elbow bend (degrees, in its limits) that puts the wrist `d` from
  // the shoulder, for this rig's rest arm (its bones are not in line, and
  // the elbow's hinge is not square to the upper arm): the wrist is at
  // U + Re(F) in the upper arm's frame, so d² = |U|² + |F|² + 2 U·Re(F),
  // which is P + Q cos a + R sin a for the turn a about x.
  function elbowFor(c, d) {
    const U = c.upper, F = c.fore, j = c.joint.elbow.dofs[0];
    const P = U[0] * F[0], Q = U[1] * F[1] + U[2] * F[2], R = U[2] * F[1] - U[1] * F[2];
    const K = (d * d - Ik.dot(U, U) - Ik.dot(F, F)) / 2 - P, rho = Math.hypot(Q, R);
    const base = Math.atan2(R, Q), spread = Math.acos(clamp(K / rho, -1, 1));
    let best = j.lo, bestE = Infinity;
    for (const a of [base + spread, base - spread]) {
      let e = Math.atan2(Math.sin(a), Math.cos(a)) / (j.sign * DEG);
      const off = Math.max(0, j.lo - e, e - j.hi);
      e = clamp(e, j.lo, j.hi);
      if (off < bestE) { best = e; bestE = off; }
    }
    return best;
  }
  const tr = (m) => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
  const GRIP_RT = tr(GRIP_R);
  // What every swivel of the arm for sword pose `o` shares: the wrist
  // target W, the shoulder S, the chest's rotation, the shoulder-wrist
  // direction in the chest's frame, and the bent arm (in `c`: its bend, the
  // shoulder-wrist vector and the elbow's offset from it, in the upper
  // arm's frame).
  function reach(c, o) {
    const Rw = o.sh.Rw, S = o.sh.at;
    const Rh = Ik.mul([...Ik.cross(o.y, o.z), ...o.y, ...o.z], GRIP_RT);
    const palm = Ik.apply(Rh, PALM), W = [o.p[0] - palm[0], o.p[1] - palm[1], o.p[2] - palm[2]];
    const d = [W[0] - S[0], W[1] - S[1], W[2] - S[2]];
    c.bend = elbowFor(c, Math.hypot(d[0], d[1], d[2]));
    const f = Ik.apply(Ik.rotation(c.joint.elbow, [c.bend]), c.fore);
    c.chain = [c.upper[0] + f[0], c.upper[1] + f[1], c.upper[2] + f[2]];
    const vd = Ik.dot(c.upper, c.chain) / Ik.dot(c.chain, c.chain);
    c.offset = [c.upper[0] - c.chain[0] * vd, c.upper[1] - c.chain[1] * vd, c.upper[2] - c.chain[2] * vd];
    c.chainT = tr(Ik.frame(c.chain, c.offset));
    return { Rw, S, W, uc: Ik.tapply(Rw, norm(d)), blade: Ik.tapply(Rw, o.y), pole: Ik.tapply(Rw, ELBOW_POLE) };
  }
  // The arm at swivel phi (radians) for what `reach` found, into `out`
  // (shoulder s, elbow e, wrist w, and its cost).
  // With `ref` (the shoulder's three dofs, then the wrist's two), the
  // shoulder and wrist are solved from there (see shoulderTo, wristTo),
  // else exactly (the shoulder then held to its limits).
  function trial(c, r, phi, out, ref, iters) {
    const J = c.joint, sh = out.s, wr = out.w;
    out.e[0] = c.bend;
    // the shoulder takes the bent arm onto the wrist's direction, the
    // elbow's offset toward the swivelled pole (chest frame)
    const pole = Ik.apply(Ik.axisAngle(r.uc, phi), r.pole), Rt = Ik.mul(Ik.frame(r.uc, pole), c.chainT);
    if (ref) shoulderTo(J.shoulder, Rt, ref, sh, iters || SHOULDER_ITER);
    else {
      Ik.dofs(J.shoulder, Rt, sh);
      for (let k = 0; k < 3; k++) sh[k] = clamp(sh[k], J.shoulder.dofs[k].lo, J.shoulder.dofs[k].hi);
    }
    const Ru = Ik.rotation(J.shoulder, sh), Rf = Ik.mul(Ru, Ik.rotation(J.elbow, out.e));
    const k = Ik.apply(Ik.mul(r.Rw, Ru), c.upper), f = Ik.apply(Ik.mul(r.Rw, Rf), c.fore), S = r.S, W = r.W;
    const miss = Math.hypot(S[0] + k[0] + f[0] - W[0], S[1] + k[1] + f[1] - W[1], S[2] + k[2] + f[2] - W[2]);
    if (ref) wristTo(J.wrist, Ik.tapply(Rf, r.blade), ref, wr, iters || SHOULDER_ITER);
    else Ik.aim(J.wrist, GRIP, Ik.tapply(Rf, r.blade), wr);
    const blade = Ik.apply(Ik.mul(Rf, Ik.rotation(J.wrist, wr)), GRIP);
    const res = Math.acos(clamp(Ik.dot(blade, r.blade), -1, 1));
    const turn = Math.abs(Math.atan2(Math.sin(phi), Math.cos(phi)));
    const twist = sh[2] / J.shoulder.dofs[2].hi;
    out.cost = MISS_WEIGHT * miss + res + POLE_WEIGHT * turn + TWIST_WEIGHT * twist * twist;
    return out;
  }
  // The shoulder's dofs (degrees, into q) that turn it nearest the rotation
  // Rt (chest frame), found from `ref` by damped least squares (each step
  // held to the limits). Where the shoulder is all but singular (the upper
  // arm straight out to the side, where its flexion and twist both roll
  // it), an exact split of the turn between them leaps about with the
  // slightest change of Rt; damped, the split stays near `ref`, which the
  // swing's plan carries along its path, so the arm follows continuously.
  const SHOULDER_ITER = 4, SHOULDER_DAMP = 0.06; // steps, radians
  const AX = { x: 0, y: 1, z: 2 }, UNIT = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  function shoulderTo(j, Rt, ref, q, iters) {
    const d = j.dofs;
    for (let k = 0; k < 3; k++) q[k] = clamp(ref[k], d[k].lo, d[k].hi);
    for (let it = 0; it < iters; it++) {
      const R1 = Ik.axisTurn(AX[d[0].axis], d[0].sign * q[0] * DEG), R2 = Ik.axisTurn(AX[d[1].axis], d[1].sign * q[1] * DEG);
      const R3 = Ik.axisTurn(AX[d[2].axis], d[2].sign * q[2] * DEG), R23 = Ik.mul(R2, R3);
      const E = Ik.tmul(Ik.mul(R1, R23), Rt);
      // the turn left (local frame), and each dof's axis there
      const ca = clamp((E[0] + E[4] + E[8] - 1) / 2, -1, 1), ang = Math.acos(ca), sn = Math.sin(ang);
      const k = sn > 1e-6 ? ang / (2 * sn) : 0.5;
      const e = [(E[5] - E[7]) * k, (E[6] - E[2]) * k, (E[1] - E[3]) * k];
      const A = [Ik.tapply(R23, UNIT[AX[d[0].axis]]), Ik.tapply(R3, UNIT[AX[d[1].axis]]), UNIT[AX[d[2].axis]].slice()];
      for (let m = 0; m < 3; m++) for (let n = 0; n < 3; n++) A[m][n] *= d[m].sign;
      // (AᵀA + λ²) Δ = Aᵀ e
      const M = [0, 0, 0, 0, 0, 0, 0, 0, 0], b = [0, 0, 0];
      for (let m = 0; m < 3; m++) {
        b[m] = Ik.dot(A[m], e);
        for (let n = 0; n < 3; n++) M[3 * m + n] = Ik.dot(A[m], A[n]) + (m === n ? SHOULDER_DAMP * SHOULDER_DAMP : 0);
      }
      const x = solve3(M, b);
      for (let m = 0; m < 3; m++) q[m] = clamp(q[m] + x[m] / DEG, d[m].lo, d[m].hi);
    }
    return q;
  }
  // The wrist's dofs (degrees, into w) that point GRIP nearest `want` (the
  // forearm's frame), found from `ref` (its wrist dofs at ref[3], ref[4])
  // by damped least squares in the limits: where the blade is out of the
  // wrist's reach either way about equally, an exact choice would flip
  // from one limit to the other; damped, it stays near `ref`.
  function wristTo(j, want, ref, w, iters) {
    const d = j.dofs;
    for (let k = 0; k < 2; k++) w[k] = clamp(ref[3 + k], d[k].lo, d[k].hi);
    for (let it = 0; it < iters; it++) {
      const R1 = Ik.axisTurn(AX[d[0].axis], d[0].sign * w[0] * DEG), R2 = Ik.axisTurn(AX[d[1].axis], d[1].sign * w[1] * DEG);
      const b = Ik.apply(Ik.mul(R1, R2), GRIP), e = [want[0] - b[0], want[1] - b[1], want[2] - b[2]];
      // how each dof moves the blade: its axis (the forearm's frame) × b
      const a0 = UNIT[AX[d[0].axis]], a1 = Ik.apply(R1, UNIT[AX[d[1].axis]]), s0 = d[0].sign, s1 = d[1].sign;
      const A = [Ik.cross([a0[0] * s0, a0[1] * s0, a0[2] * s0], b), Ik.cross([a1[0] * s1, a1[1] * s1, a1[2] * s1], b)];
      const m00 = Ik.dot(A[0], A[0]) + WRIST_DAMP * WRIST_DAMP, m01 = Ik.dot(A[0], A[1]), m11 = Ik.dot(A[1], A[1]) + WRIST_DAMP * WRIST_DAMP;
      const b0 = Ik.dot(A[0], e), b1 = Ik.dot(A[1], e), det = m00 * m11 - m01 * m01;
      w[0] = clamp(w[0] + (m11 * b0 - m01 * b1) / det / DEG, d[0].lo, d[0].hi);
      w[1] = clamp(w[1] + (m00 * b1 - m01 * b0) / det / DEG, d[1].lo, d[1].hi);
    }
    return w;
  }
  const WRIST_DAMP = 0.1;
  // M x = b for a 3×3 M (row-major), by Cramer's rule.
  function solve3(M, b) {
    const det = (a) => a[0] * (a[4] * a[8] - a[5] * a[7]) - a[1] * (a[3] * a[8] - a[5] * a[6]) + a[2] * (a[3] * a[7] - a[4] * a[6]);
    const D = det(M), out = [0, 0, 0];
    for (let c = 0; c < 3; c++) {
      const m = M.slice();
      for (let r = 0; r < 3; r++) m[3 * r + c] = b[r];
      out[c] = det(m) / D;
    }
    return out;
  }
  // The least costly swivel for `r` (a ring, then narrowed): only for
  // finding the carried pose's swivel once.
  function bestSwivel(c, r) {
    const T = c.trials[0];
    let best = Infinity, bestPhi = 0;
    for (let i = 0; i < 24; i++) {
      const phi = -Math.PI + (2 * Math.PI * i) / 24;
      if (trial(c, r, phi, T).cost < best) { best = T.cost; bestPhi = phi; }
    }
    for (let step = Math.PI / 24; step > 0.002; step /= 2) {
      for (const phi of [bestPhi - step, bestPhi + step]) if (trial(c, r, phi, T).cost < best) { best = T.cost; bestPhi = phi; }
    }
    return bestPhi;
  }

  // A swivel plan: the swivel at PLAN_N points of σ through the stretch of
  // a swing's path the arm follows (from the windup's far point, if any, to
  // the active stage's end and its follow-through), chosen together so
  // that neighbours stay close: each point's cost over a ring of PLAN_RING
  // swivels, plus PLAN_SMOOTH per radian² of change from the point before,
  // the cheapest run through all of them (dynamic programming), each then
  // narrowed within its ring step. Made for the swing's own waist at each
  // point and the body upright, so it depends on the swing's kind, variant
  // and aim alone. Plans are made on a grid of aims, every PLAN_STEP of the
  // aim as far as the swing takes it (planAim), and a swing follows the
  // blend of the two either side of its aim (planOf), so it is continuous
  // in the aim; each rig keeps the last PLAN_KEEP grid plans made.
  const PLAN_N = 24, PLAN_RING = 16, PLAN_SMOOTH = 0.6, PLAN_STEP = 0.1, PLAN_KEEP = 128;
  // The aim plans are made for: the pitch as far as the swing takes it (a
  // thrust's and a chop's up to their limits; a sweep's aimed height, as
  // the pitch that aims there), radians.
  function planAim(swing) {
    const v = swing.variant, p = pitchOf(swing);
    if (v === "thrust" || v === "lunge" || v === "chop") {
      const most = (v === "chop" ? CHOP_AIM : THRUST_AIM) * DEG;
      return clamp(p, -most, most);
    }
    const height = clamp(SWEEP_LEVEL + AIM_AHEAD * Math.tan(p), SWEEP_LOW, SWEEP_HIGH);
    return Math.atan((height - SWEEP_LEVEL) / AIM_AHEAD);
  }
  // The swing's plan: { a, b, f }, the grid plans below and above its aim
  // (b null on a grid aim) and how far it is from a to b.
  function planOf(c, swing, span) {
    const x = planAim(swing) / PLAN_STEP, i = Math.floor(x), f = x - i;
    return { a: gridPlan(c, swing, span, i), b: f > 0 ? gridPlan(c, swing, span, i + 1) : null, f };
  }
  // Grid plan i (the aim i × PLAN_STEP) for the swing's kind and variant.
  function gridPlan(c, swing, span, i) {
    const kind = swing.kind in SPANS ? swing.kind : "light", key = `${kind}|${swing.variant}|${i}`;
    let plan = c.plans.get(key);
    if (plan) c.plans.delete(key); // (to the back: the least lately used go first)
    else plan = makePlan(c, { kind, variant: swing.variant, aim: { pitch: i * PLAN_STEP } }, span);
    c.plans.set(key, plan);
    if (c.plans.size > PLAN_KEEP) c.plans.delete(c.plans.keys().next().value);
    return plan;
  }
  function makePlan(c, swing, span) {
    const lo = span.via === undefined ? span.a[0] : Math.min(span.via, span.a[0]), hi = span.a[1] + (span.follow || 0);
    const ring = Array.from({ length: PLAN_RING }, (_, j) => -Math.PI + (2 * Math.PI * j) / PLAN_RING);
    const reaches = [], cost = [], total = [], from = [];
    const T = c.trials[0], w = [0, 0], low = crouchOf(swing);
    for (let i = 0; i < PLAN_N; i++) {
      const sig = lo + ((hi - lo) * i) / (PLAN_N - 1);
      waistAt(span, sig, w);
      const sh = shoulderOf(c, { torso: [w[0], w[1] + low.lean, 0], lift: -low.drop });
      const o = swordAt(c, swing, span, sig, w[0], {});
      o.p = [0, 1, 2].map((k) => sh.at[k] + o.p[k]); o.sh = sh;
      const r = reach(c, o);
      r.bend = c.bend; r.chainT = c.chainT;
      reaches.push(r);
      cost.push(ring.map((phi) => trial(c, r, phi, T).cost));
      total.push(new Float64Array(PLAN_RING)); from.push(new Int32Array(PLAN_RING));
      for (let j = 0; j < PLAN_RING; j++) {
        if (i === 0) { total[i][j] = cost[i][j]; continue; }
        let best = Infinity;
        for (let k = 0; k < PLAN_RING; k++) {
          const d = Math.abs(ring[j] - ring[k]), turn = Math.min(d, 2 * Math.PI - d);
          const t = total[i - 1][k] + PLAN_SMOOTH * turn * turn;
          if (t < best) { best = t; from[i][j] = k; }
        }
        total[i][j] = best + cost[i][j];
      }
    }
    let j = 0;
    for (let k = 1; k < PLAN_RING; k++) if (total[PLAN_N - 1][k] < total[PLAN_N - 1][j]) j = k;
    const pick = new Int32Array(PLAN_N);
    for (let i = PLAN_N - 1; i >= 0; i--) { pick[i] = j; j = from[i][j]; }
    // each narrowed within half a ring step of its pick, then unwrapped so
    // neighbours differ by less than half a turn
    const phi = new Float64Array(PLAN_N), q = new Float64Array(5 * PLAN_N);
    for (let i = 0; i < PLAN_N; i++) {
      const r = reaches[i];
      c.bend = r.bend; c.chainT = r.chainT;
      let p = ring[pick[i]], best = cost[i][pick[i]];
      for (let s = Math.PI / PLAN_RING / 2; s > 0.01; s /= 2) {
        for (const q of [p - s, p + s]) if (trial(c, r, q, T).cost < best) { best = T.cost; p = q; }
      }
      if (i > 0) p -= 2 * Math.PI * Math.round((p - phi[i - 1]) / (2 * Math.PI));
      phi[i] = p;
      // the arm there, the reference it is solved from: the wrist as near
      // as it gets at this point alone; the shoulder followed on from the
      // point before (the first solved exactly)
      trial(c, r, p, T, null);
      const wrist = [T.w[0], T.w[1]];
      if (i > 0) trial(c, r, p, T, [q[5 * i - 5], q[5 * i - 4], q[5 * i - 3], ...wrist], 8);
      q.set(T.s, 5 * i); q.set(wrist, 5 * i + 3);
    }
    // a drawn-back pose's own swivel and arm, for the waist wound round
    let draw = null;
    if (span.draw) {
      const sh = shoulderOf(c, { torso: [span.viaWaist[0], span.viaWaist[1] + low.lean, 0], lift: -low.drop });
      const o = place(drawAt(span, span.viaWaist[0], {}), sh), r = reach(c, o), p = bestSwivel(c, r), t = trial(c, r, p, T);
      draw = { phi: p, ref: [...t.s, ...t.w] };
    }
    return { lo, hi, phi, q, draw };
  }
  // The plan's swivel and arm at σ (linear between its points, and between
  // the grid plans a and b by f), into o. Grid plans' swivels are each
  // unwrapped along σ; b's is taken by whole turns to where a's starts.
  function swivelAt(plan, sig, o) {
    const { a, b, f } = plan;
    const x = clamp01((sig - a.lo) / (a.hi - a.lo)) * (PLAN_N - 1), i = Math.min(PLAN_N - 2, Math.floor(x)), t = x - i;
    o.phi = lerp(a.phi[i], a.phi[i + 1], t);
    o.ref = [0, 1, 2, 3, 4].map((k) => lerp(a.q[5 * i + k], a.q[5 * i + 5 + k], t));
    if (b) {
      const turn = 2 * Math.PI * Math.round((b.phi[0] - a.phi[0]) / (2 * Math.PI));
      o.phi = lerp(o.phi, lerp(b.phi[i], b.phi[i + 1], t) - turn, f);
      for (let k = 0; k < 5; k++) o.ref[k] = lerp(o.ref[k], lerp(b.q[5 * i + k], b.q[5 * i + 5 + k], t), f);
    }
    return o;
  }
  // The plan's drawn-back swivel and arm (blended as swivelAt does), into o.
  function drawSwivel(plan, o) {
    const { a, b, f } = plan;
    o.phi = a.draw.phi; o.ref = a.draw.ref.slice();
    if (b) {
      const turn = 2 * Math.PI * Math.round((b.draw.phi - a.draw.phi) / (2 * Math.PI));
      o.phi = lerp(o.phi, b.draw.phi - turn, f);
      for (let k = 0; k < 5; k++) o.ref[k] = lerp(o.ref[k], b.draw.ref[k], f);
    }
    return o;
  }

  // The arm's joints (into `a`) for sword pose `o` at its swivel `o.phi`,
  // the shoulder solved from `o.ref`.
  function solveArm(c, a, o) {
    const t = trial(c, reach(c, o), o.phi, c.trials[0], o.ref);
    a[ARM[0]].set(t.s); a[ARM[1]].set(t.e); a[ARM[2]].set(t.w);
    if (a[FINGERS]) a[FINGERS][0] = HOLD_CURL;
    return a;
  }

  // The waist's twist, lean and weight for a swing at a stage and point in
  // it: the windup eases from motion's waist toward the active stage's
  // (through `viaWaist` first, if the swing has one), the active stage runs
  // its keys, the recovery eases back from where it left off.
  function waistOf(span, stage, u, swing, out) {
    if (stage === "active") { along(span.waist, u, out); out[2] = 1; }
    else if (stage === "windup") {
      if (span.viaWaist) {
        // all the way round to `viaWaist` as the blade is drawn back, then
        // on to the active stage's first key
        along([span.viaWaist, span.waist[0]], smoothstep(clamp01((u - DRAW_AT) / (1 - DRAW_AT))), out);
        out[2] = smoothstep(clamp01(u / DRAW_AT));
      } else {
        out[0] = span.waist[0][0]; out[1] = span.waist[0][1];
        out[2] = smoothstep(u);
      }
    } else {
      const s = stopped(swing), follow = s === null && span.follow !== undefined;
      along(span.waist, s === null ? 1 : s, out);
      out[2] = stage === "done" ? 0 : 1 - smoothstep(follow ? clamp01((u - FOLLOW_FOR) / (1 - FOLLOW_FOR)) : u);
    }
    out[1] += crouchOf(swing).lean;
    return out;
  }

  // The sword (body frame) for a swing at a stage and point in it, the
  // shoulder and waist as `sh` has them ({ at, Rw, waist }, from
  // shoulderOf), with its swivel `phi`: the windup eases from the carried
  // pose to the active stage's start (through `via` first, if the swing
  // has one), the active stage runs its stretch of the path at an even
  // pace, the recovery eases back from where it left off. An ease between
  // two poses not on one path (the carried pose and a swing's start or
  // end) is kept as both ends and how far along (`between`), for the arm to
  // ease from its solution for one to its solution for the other; the
  // pose itself is then the swords' own blend, roughly where it will be.
  function poseAt(c, swing, stage, u, sh) {
    const span = swing && TRACKS[swing.variant] ? spanOf(swing) : null;
    const held = () => { const o = carry({}); o.normal = UP; o.phi = c.carryPhi; o.ref = c.carryRef; return place(o, sh); };
    if (!span || stage === "done") return held();
    const plan = planOf(c, swing, span), a0 = span.a[0], a1 = span.a[1];
    const on = (sig) => place(swivelAt(plan, sig, swordAt(c, swing, span, sig, sh.waist[0], {})), sh);
    if (stage === "active") return on(lerp(a0, a1, u));
    if (stage === "windup") {
      if (span.via === undefined && !span.draw) return between(held(), on(a0), smoothstep(u));
      // drawn back over the first DRAW_AT (easing in and out), then on to
      // a0: along the path from `via`, or from the `draw` pose
      const drawn = () => (span.via !== undefined ? on(span.via) : drawn0());
      const drawn0 = () => drawSwivel(plan, place(drawAt(span, sh.waist[0], {}), sh));
      if (u < DRAW_AT) return between(held(), drawn(), smoothstep(u / DRAW_AT));
      const e = smoothstep((u - DRAW_AT) / (1 - DRAW_AT));
      return span.via !== undefined ? on(lerp(span.via, a0, e)) : between(drawn0(), on(a0), e);
    }
    const s = stopped(swing);
    if (s !== null || span.follow === undefined) return between(on(lerp(a0, a1, s === null ? 1 : s)), held(), smoothstep(u));
    // following through `follow` further along the path, slowing, then
    // easing back
    const end = a1 + span.follow;
    if (u < FOLLOW_FOR) { const f = u / FOLLOW_FOR; return on(a1 + span.follow * (1 - (1 - f) * (1 - f))); }
    return between(on(end), held(), smoothstep((u - FOLLOW_FOR) / (1 - FOLLOW_FOR)));
  }
  // A heavy swing's drawn-back pose (origin the shoulder), turned with the
  // waist's twist `twist` (degrees), into o.
  function drawAt(span, twist, o) {
    const R = Ik.axisTurn(1, twist * DEG);
    o.p = Ik.apply(R, span.draw.p); o.y = Ik.apply(R, norm(span.draw.y)); o.z = across(UP, o.y); o.normal = UP;
    return o;
  }
  // `o` (origin the shoulder) moved to the body frame, on shoulder `sh`.
  function place(o, sh) {
    o.p = [0, 1, 2].map((k) => sh.at[k] + o.p[k]);
    o.origin = sh.at; o.sh = sh;
    return o;
  }
  function between(a, b, w) {
    const o = { p: a.p.map((v, k) => lerp(v, b.p[k], w)), origin: a.origin, sh: a.sh, normal: UP, between: { a, b, w } };
    o.y = norm([0, 1, 2].map((k) => lerp(a.y[k], b.y[k], w)));
    o.z = across([0, 1, 2].map((k) => lerp(a.z[k], b.z[k], w)), o.y);
    return o;
  }

  // The posed sword in the body frame, for the angle set `a` (the waist as
  // it will be posed) and the swing at `t`: { p (grip centre), y (blade),
  // z (edge), origin (the shoulder), normal (a sweep's plane's; else up),
  // phi (the arm's swivel) }.
  function posedIn(c, a, swing, t) {
    const ph = swing ? phase(swing, t) : DONE;
    return poseAt(c, swing, ph.stage, ph.u, shoulderOf(c, a));
  }
  const DONE = { stage: "done", u: 1 };

  // The swing's pose at `t` on top of the angles `angles` (from
  // Motion.angles, clamped), in place; returns `angles`. It writes the
  // right arm and fingers and the waist's twist and lean, and for a sweep
  // aimed low (crouching) also the legs and the root's `lift`. With `swing`
  // null (or a finished swing) this is the carried pose, so the sword arm
  // never swings like an empty hand, and the waist and legs are left to
  // motion. Every pose is within the joint limits as made, and continuous
  // in `t`; at the active stage (full weight) applying it again to its own
  // result changes nothing, so `path` may start from a posed frame.
  const WAIST = [0, 0, 0];
  function apply(rig, angles, swing, t) {
    if (!angles.torso || !angles[ARM[0]] || !angles[ARM[1]] || !angles[ARM[2]]) return angles;
    const c = cache(rig);
    if (swing && TRACKS[swing.variant]) {
      // the waist first: the sword's frame sits on the shoulder it moves
      const ph = phase(swing, t), w = waistOf(spanOf(swing), ph.stage, ph.u, swing, WAIST), tw = angles.torso;
      tw[0] = tw[0] * (1 - w[2]) + w[0] * w[2];
      tw[1] = tw[1] * (1 - w[2]) + w[1] * w[2];
      // a low sweep crouches by the same weight: the root down to its
      // crouch (never up), the legs bent over the feet where they are
      const low = crouchOf(swing), lift = angles.lift || 0;
      const run = smoothstep(clamp01(((angles.speed || 0) - CROUCH_RUN[0]) / (CROUCH_RUN[1] - CROUCH_RUN[0])));
      const drop = low.drop * lerp(1, CROUCH_DIP, run);
      if (drop > 0 && w[2] > 0) window.Motion.crouch(rig, angles, lift + (Math.min(lift, -drop) - lift) * w[2]);
    }
    const o = posedIn(c, angles, swing, t);
    if (!o.between) return solveArm(c, angles, o);
    // between two poses: the arm eased from its solution for one to its
    // solution for the other (in the limits all the way)
    const { a, b, w } = o.between, from = c.from;
    solveArm(c, angles, a);
    for (let k = 0; k < 3; k++) from[k] = angles[ARM[0]][k];
    from[3] = angles[ARM[1]][0]; from[4] = angles[ARM[2]][0]; from[5] = angles[ARM[2]][1];
    solveArm(c, angles, b);
    const sh = angles[ARM[0]], el = angles[ARM[1]], wr = angles[ARM[2]];
    for (let k = 0; k < 3; k++) sh[k] = lerp(from[k], sh[k], w);
    el[0] = lerp(from[3], el[0], w); wr[0] = lerp(from[4], wr[0], w); wr[1] = lerp(from[5], wr[1], w);
    return angles;
  }

  // The sword as posed for the angle set `a` (after `apply`) and the swing
  // at `t`, in the body frame: { p, y, z, origin, normal } (see posedIn).
  function posed(rig, a, swing, t) {
    const o = posedIn(cache(rig), a, swing, t);
    return { p: o.p, y: o.y, z: o.z, origin: o.origin, normal: o.normal };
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
    const out = [], bones = new Float32Array(16 * rig.bones.length);
    const a = { lift: baseAngles.lift, speed: baseAngles.speed };
    const at = { ...swing, stoppedAt: null };
    for (let i = 0; i < n; i++) {
      const u = n === 1 ? fromU : fromU + ((1 - fromU) * i) / (n - 1);
      for (const key in rig.joints) a[key] = Float64Array.from(baseAngles[key]);
      apply(rig, a, at, at.t0 + at.windup + u * at.active);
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

  return { variant, start, phase, apply, posed, blade, path, sword, swordMatrix };
})();
