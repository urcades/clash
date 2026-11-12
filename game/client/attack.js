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
//   chest height);
// - a thrust or lunge drives the point along its line from beside the ribs,
//   the line pitched with the aim (up to THRUST_AIM);
// - a chop brings the blade down through a vertical arc; the aim (up to
//   CHOP_AIM) tilts it, none at its start and all at its end.
// Windup, active stage and follow-through are stretches of the same path;
// heavy swings start further back (through a point the windup passes) and
// follow through further. Getting there from the carried pose, and back to
// it, is off any path: there the arm eases from its solution for one pose
// to its solution for the other (no elbow flips, in the limits throughout). Each frame the hand's frame is the sword's pose
// times the inverse grip, the wrist target falls out of it, and the shoulder
// and elbow are solved by two-bone IK (Ik) with the elbow toward ELBOW_POLE
// (down, out and slightly back); the wrist's two dofs then point the blade
// as near the posed direction as they can, and the edge takes what is left.
// The waist turns with the swing: its twist and lean take over from
// motion's by a weight that rises with the windup's ease, holds at 1
// through the active stage and falls with the recovery's (0 with no swing),
// so twist = motion + (swing − motion) × weight.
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
  const THRUST_TURN = 0; // the share of the chest's turn to the left a thrust's point follows
  // a sweep's plane tilts down and up this far at most (degrees): further
  // down, the arm out to the side cannot keep the blade in it
  const SWEEP_TILT = [19, 45];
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
  // even pace; `via`, when set, is a point further back the windup passes
  // on its way to a0. The waist's [twist, lean] keys run through the active
  // stage (and `viaWaist` through the windup).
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
      "sweep-right": { a: [-0.62, 1.0], via: -0.68, viaWaist: [-35, 0], waist: [[-31, 0], [0, 0], [31, 0]] },
      "sweep-left": { a: [-1.0, 0.62], via: -1.06, viaWaist: [35, 0], waist: [[31, 0], [0, 0], [-31, 0]] },
      // the windup leans back with the blade drawn back past the head, then
      // from over the head through to low in front, leaning in
      chop: { a: [-1.0, 1.2], via: -1.5, viaWaist: [-25, -12], waist: [[-25, -8], [-5, 0], [12, 6], [30, 14]] },
      // the windup draws the blade back past light's start, the point
      // raised and the body leaning back; a longer, leaning finish
      thrust: { a: [-0.95, 1.0], via: -1.1, viaWaist: [-35, -4], waist: [[-3, 0], [5, 0], [26, 6]] },
      lunge: { a: [-0.95, 1.0], via: -1.1, viaWaist: [-35, 8], waist: [[-3, 15], [5, 15], [26, 21]] },
    },
  };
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
  // the right shoulder, the arm's rest vectors and lengths, and its joints.
  function cache(rig) {
    if (rig.attack) return rig.attack;
    const index = (id) => rig.parts.findIndex((p) => p.id === id);
    const hand = index("right-hand"), shoulder = index("upper-right-arm"), elbow = index("lower-right-arm"), torso = index("torso");
    const pivot = (i) => (i >= 0 ? rig.parts[i].pivot : [0, 0, 0]);
    // the torso's origin at rest (body frame, the root on the floor)
    const base = [0, 0, 0];
    for (let p = rig.parts[torso]; p; p = p.parent === null ? null : rig.parts[p.parent]) for (let k = 0; k < 3; k++) base[k] += p.pivot[k];
    const upper = pivot(elbow), fore = pivot(hand);
    return (rig.attack = {
      hand, shoulder, base, shoulderAt: pivot(shoulder).slice(), upper, fore,
      l1: Math.hypot(...upper), l2: Math.hypot(...fore),
      joint: { torso: rig.joints.torso, shoulder: rig.joints[ARM[0]], elbow: rig.joints[ARM[1]], wrist: rig.joints[ARM[2]] },
      trials: [0, 1].map(() => ({ s: new Float64Array(3), e: new Float64Array(1), w: new Float64Array(2), cost: 0 })),
      from: new Float64Array(6),
    });
  }

  // The right shoulder (the upper arm's pivot) in the body frame for the
  // angle set `a`, the torso's rotation, and the waist's twist and lean.
  function shoulderOf(c, a) {
    const Rw = Ik.rotation(c.joint.torso, a.torso), s = Ik.apply(Rw, c.shoulderAt);
    return { Rw, at: [c.base[0] + s[0], c.base[1] + (a.lift || 0) + s[1], c.base[2] + s[2]], waist: [a.torso[0], a.torso[1]] };
  }
  const NO_SHOULDER = { at: [0, 0, 0], waist: [0, 0] }; // for asking a pose only its waist

  // The aim's turn (degrees, + up, about the shoulder's left-right axis)
  // for a swing at σ, with the shoulder `sy` metres above the floor.
  function aimTurn(swing, span, sig, sy) {
    const v = swing.variant, pitch = pitchOf(swing) / DEG;
    if (v === "thrust" || v === "lunge") return 0; // taken in the path
    if (v === "chop") return clamp(pitch, -CHOP_AIM, CHOP_AIM) * clamp01((sig - span.a[0]) / (span.a[1] - span.a[0]));
    // a sweep: its mid-swing tip (SWEEP_REACH ahead of the shoulder) at the
    // aimed height
    const height = clamp(SWEEP_LEVEL + AIM_AHEAD * Math.tan(pitchOf(swing)), SWEEP_LOW, SWEEP_HIGH);
    return clamp(Math.asin(clamp((height - sy) / SWEEP_REACH, -1, 1)) / DEG, -SWEEP_TILT[0], SWEEP_TILT[1]);
  }

  // The swing's sword at σ (level frame, pitched, origin the shoulder) into
  // o: its path in the chest's frame turned with the waist's twist as it is
  // (`waist`: [twist, lean], degrees; a thrust's point only THRUST_TURN of
  // it), then by the aim.
  function swordAt(swing, span, sig, sh, o) {
    const waist = sh.waist;
    TRACKS[swing.variant](sig, o, waist[1], pitchOf(swing) / DEG);
    if (swing.variant === "thrust" || swing.variant === "lunge") {
      // the point turned back against most of the chest's turn to the left
      // (the arm cannot: that would bring it across the body), so it stays
      // on the aim; turned right, it points outward, which the hand cannot
      // turn back, so the swing starts near square
      const back = Ik.axisTurn(1, -(1 - THRUST_TURN) * Math.max(0, waist[0]) * DEG);
      o.y = Ik.apply(back, o.y); o.z = Ik.apply(back, o.z);
    }
    const R = Ik.mul(Ik.axisTurn(0, -aimTurn(swing, span, sig, sh.at[1]) * DEG), Ik.axisTurn(1, waist[0] * DEG));
    o.p = Ik.apply(R, o.p); o.y = Ik.apply(R, o.y); o.z = Ik.apply(R, o.z);
    o.normal = Ik.apply(R, UP);
    return o;
  }
  // `o` moved toward `b` by w (positions straight, directions turned).
  function blendInto(o, b, w) {
    for (let k = 0; k < 3; k++) o.p[k] = lerp(o.p[k], b.p[k], w);
    const y = norm([0, 1, 2].map((k) => lerp(o.y[k], b.y[k], w)));
    o.z = across([0, 1, 2].map((k) => lerp(o.z[k], b.z[k], w)), y);
    o.y = y;
    return o;
  }

  // A move between two sword poses that are not on one path (the carried
  // pose and a swing's start or end): kept as both ends and how far along
  // (`out.between`), for the arm to ease between its solutions for them;
  // `out` itself gets the swords' own blend, roughly where it will be.
  function between(out, a, b, w) {
    out.between = { a, b, w };
    const m = blendInto({ p: a.p.slice(), y: a.y, z: a.z }, b, w);
    out.p = m.p; out.y = m.y; out.z = m.z;
  }

  // The sword (level frame, origin the shoulder) and the waist's twist,
  // lean and weight for a swing at a stage and point in it, the shoulder
  // and waist as `sh` has them ({ at, waist }, from shoulderOf). The windup eases from the carried pose to the
  // active stage's start (through `via` first, if the swing has one); the
  // active stage runs its stretch of the path at an even pace; the recovery
  // eases back from where the active stage left off.
  function poseAt(swing, stage, u, sh) {
    const out = { p: null, y: null, z: null, normal: UP, twist: 0, lean: 0, weight: 0 };
    const span = swing && TRACKS[swing.variant] ? spanOf(swing) : null;
    if (!span || stage === "done") { carry(out); return out; }
    const a0 = span.a[0], a1 = span.a[1], w2 = [0, 0];
    if (stage === "active") {
      swordAt(swing, span, lerp(a0, a1, u), sh, out);
      along(span.waist, u, w2);
      out.weight = 1;
    } else if (stage === "windup") {
      const w = smoothstep(u), from = carry({});
      if (span.via !== undefined) {
        // to the far point over the first 60%, then along the path to a0
        if (w < 0.6) between(out, from, swordAt(swing, span, span.via, sh, {}), w / 0.6);
        else swordAt(swing, span, lerp(span.via, a0, (w - 0.6) / 0.4), sh, out);
        along([span.viaWaist, span.waist[0]], w, w2);
      } else {
        between(out, from, swordAt(swing, span, a0, sh, {}), w);
        w2[0] = span.waist[0][0]; w2[1] = span.waist[0][1];
      }
      out.normal = UP;
      out.weight = w;
    } else {
      const s = stopped(swing), at = s === null ? 1 : s, w = smoothstep(u);
      const end = swordAt(swing, span, lerp(a0, a1, at), sh, {});
      between(out, end, carry({}), w);
      out.normal = UP;
      along(span.waist, at, w2);
      out.weight = 1 - w;
    }
    out.twist = w2[0]; out.lean = w2[1];
    return out;
  }

  // The posed sword in the body frame, for the angle set `a` (the waist as
  // it will be posed) and the swing at `t`: { p (grip centre), y (blade),
  // z (edge), origin (the shoulder), normal (a sweep's plane's; else up) }.
  function posedIn(c, a, swing, t) {
    const sh = shoulderOf(c, a), ph = swing ? phase(swing, t) : { stage: "done", u: 1 };
    const o = poseAt(swing, ph.stage, ph.u, sh);
    o.origin = sh.at;
    o.p = [0, 1, 2].map((k) => sh.at[k] + o.p[k]);
    o.sh = sh;
    if (o.between) for (const e of [o.between.a, o.between.b]) { e.p = [0, 1, 2].map((k) => sh.at[k] + e.p[k]); e.sh = sh; }
    return o;
  }

  // The right arm's joints that put the hand on the sword `o` (body frame):
  // the hand's frame is the sword's times the inverse grip, so the wrist is
  // the grip centre less the palm. The shoulder and elbow come from two-bone
  // IK toward the wrist (solved for this arm's own bones), held to their
  // limits; the wrist's two dofs then
  // point the blade as near as they can. Where the elbow sits on its circle
  // round the shoulder-wrist line (its swivel) is free: this rig's shoulder
  // cannot bring the upper arm across the body, so reaching across is done
  // by swivelling the elbow out and twisting. The swivel is searched (a
  // ring of SWIVEL_RING, then narrowed SWIVEL_REFINE times) for the least
  // wrist miss (after the limits) plus blade residual, with a small pull
  // toward ELBOW_POLE (down, out and slightly back).
  const SWIVEL_RING = 16, SWIVEL_REFINE = 6;
  const MISS_WEIGHT = 20, POLE_WEIGHT = 0.3; // cost per metre of wrist miss, per radian of swivel
  // and for the shoulder's twist (squared, as a share of its range): where a
  // straight arm leaves the swivel free, the least twisted is taken, the
  // same one frame after frame
  const TWIST_WEIGHT = 0.5;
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
  function trial(c, o, Rw, S, W, u, phi, out) {
    const J = c.joint, sh = out.s, el = out.e, wr = out.w;
    // the bent arm in the upper arm's frame: wrist v, and the elbow's
    // offset from the shoulder-wrist line
    el[0] = c.bend;
    const v = c.chain, off = c.offset;
    // the shoulder takes v onto the wrist's direction, the elbow's offset
    // toward the swivelled pole
    const pole = Ik.apply(Ik.axisAngle(u, phi), ELBOW_POLE);
    Ik.dofs(J.shoulder, Ik.mul(Ik.frame(Ik.tapply(Rw, u), Ik.tapply(Rw, pole)), tr(Ik.frame(v, off))), sh);
    for (let k = 0; k < 3; k++) sh[k] = clamp(sh[k], J.shoulder.dofs[k].lo, J.shoulder.dofs[k].hi);
    const Ru = Ik.mul(Rw, Ik.rotation(J.shoulder, sh)), Rf = Ik.mul(Ru, Ik.rotation(J.elbow, el));
    const k = Ik.apply(Ru, c.upper), f = Ik.apply(Rf, c.fore);
    const miss = Math.hypot(S[0] + k[0] + f[0] - W[0], S[1] + k[1] + f[1] - W[1], S[2] + k[2] + f[2] - W[2]);
    Ik.aim(J.wrist, GRIP, Ik.tapply(Rf, o.y), wr);
    const blade = Ik.apply(Ik.mul(Rf, Ik.rotation(J.wrist, wr)), GRIP);
    const res = Math.acos(clamp(blade[0] * o.y[0] + blade[1] * o.y[1] + blade[2] * o.y[2], -1, 1));
    const turn = Math.abs(Math.atan2(Math.sin(phi), Math.cos(phi)));
    const twist = sh[2] / J.shoulder.dofs[2].hi;
    out.cost = MISS_WEIGHT * miss + res + POLE_WEIGHT * turn + TWIST_WEIGHT * twist * twist;
    return out;
  }
  const tr = (m) => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
  function solveArm(c, a, o) {
    const Rw = o.sh.Rw, S = o.sh.at;
    const item = [...Ik.cross(o.y, o.z), ...o.y, ...o.z];
    const Rh = Ik.mul(item, [GRIP_R[0], GRIP_R[3], GRIP_R[6], GRIP_R[1], GRIP_R[4], GRIP_R[7], GRIP_R[2], GRIP_R[5], GRIP_R[8]]);
    const palm = Ik.apply(Rh, PALM), W = [o.p[0] - palm[0], o.p[1] - palm[1], o.p[2] - palm[2]];
    const u = norm([W[0] - S[0], W[1] - S[1], W[2] - S[2]]);
    // the elbow from the reach alone; then the chain it makes
    c.bend = elbowFor(c, Math.hypot(W[0] - S[0], W[1] - S[1], W[2] - S[2]));
    const f = Ik.apply(Ik.rotation(c.joint.elbow, [c.bend]), c.fore);
    c.chain = [c.upper[0] + f[0], c.upper[1] + f[1], c.upper[2] + f[2]];
    const vd = Ik.dot(c.upper, c.chain) / Ik.dot(c.chain, c.chain);
    c.offset = [c.upper[0] - c.chain[0] * vd, c.upper[1] - c.chain[1] * vd, c.upper[2] - c.chain[2] * vd];
    const T = c.trials;
    let best = trial(c, o, Rw, S, W, u, 0, T[0]), bestPhi = 0, other = T[1];
    for (let i = 1; i < SWIVEL_RING; i++) {
      const phi = -Math.PI + (2 * Math.PI * i) / SWIVEL_RING;
      const t = trial(c, o, Rw, S, W, u, phi, other);
      if (t.cost < best.cost) { other = best; best = t; bestPhi = phi; }
    }
    let step = Math.PI / SWIVEL_RING;
    for (let r = 0; r < SWIVEL_REFINE; r++, step /= 2) {
      for (const phi of [bestPhi - step, bestPhi + step]) {
        const t = trial(c, o, Rw, S, W, u, phi, other);
        if (t.cost < best.cost) { other = best; best = t; bestPhi = phi; }
      }
    }
    a[ARM[0]].set(best.s); a[ARM[1]].set(best.e); a[ARM[2]].set(best.w);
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
    const c = cache(rig);
    if (swing && TRACKS[swing.variant]) {
      // the waist first: the sword's frame sits on the shoulder it moves
      const ph = phase(swing, t), o = poseAt(swing, ph.stage, ph.u, NO_SHOULDER), tw = angles.torso;
      tw[0] = tw[0] * (1 - o.weight) + o.twist * o.weight;
      tw[1] = tw[1] * (1 - o.weight) + o.lean * o.weight;
    }
    const o = posedIn(c, angles, swing, t);
    if (!o.between) return solveArm(c, angles, o);
    // between two poses: the arm eased from its solution for one to its
    // solution for the other (in the limits all the way, and no flips)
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
    delete o.sh;
    delete o.between;
    return o;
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
    const a = { lift: baseAngles.lift };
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
