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
// The sword leads and the arm follows (after the body lab; but for the
// keyed swings, below). Item space has
// its origin at the grip centre (PALM), +Y along the handle toward the
// blade (GRIP), +Z the edge (EDGE); the grip frame maps it into the hand's
// frame. A swing is a path of sword poses (where the grip centre is, which
// way the blade and edge point) in a LEVEL frame at the right shoulder: it
// moves with the shoulder and turns with the body's heading, but not with
// its lean, and is pitched by the swing's aim. The aim line is the view ray
// lowered by 0.32 m: looking level, SLASH_LEVEL above the floor on the
// body's centre line; the aimed spot is on it, AIM_DIST ahead, its height
// SLASH_LEVEL + AIM_AHEAD × tan(pitch) within SLASH_LOW..SLASH_HIGH.
// - A slash cuts through the aimed spot at mid-swing, edge first, the point
//   moving across it: the hand travels across the body to its centre line
//   while the blade turns through some 120°. The diagonal slash runs from
//   high on the right (the blade up and back over the right shoulder) down
//   across the front to low on the left; the sweep runs level from right to
//   left; the backhand from left to right. Aimed off level, the path turns
//   about the shoulder's left-right axis to keep the spot (down as far as
//   SLASH_TILT[0], up as far as SLASH_TILT[1]). A low aim never moves the
//   body: the arm and the blade reach as low as they reach standing (to
//   reach lower, the fighter crouches).
// - A stab drives the point straight out along the aim line, the grip from
//   beside the right hip, turning as a slash does to keep the aimed spot
//   (up to STAB_AIM either way). A lunge is a stab made leaning in.
// - A chop brings the blade down through a vertical arc; the aim (up to
//   CHOP_AIM) tilts it, none at its start and all at its end.
// The slashes' and stabs' paths are keyed as the arm that carries them
// (ARM_KEYS): a blade held at a right angle out of the fist, on an arm
// with no forearm roll, cuts cleanly only along the ways the arm can take
// it, so for them the arm leads: their sword poses are where those keyed
// joints put the sword, the shoulder's flex turned for the aim.
// A held attack (its button still down) holds the pose at the end of its
// windup until it is let go, its charge rising from 0 to 1 over `chargeMs`
// as it holds (the waist winding on a little and trembling, the more the
// more it is charged); let go, its active stage runs, shorter by `quicken`
// of it at full charge (see start, release, charge, follow). Let go in its
// windup, it is a click's swing, uncharged.
// Windup, active stage and follow-through are stretches of the same path;
// heavy swings draw back first, the waist wound round as far as it goes
// (through a point further back on the path), and follow through further
// along the path before the recovery. Getting there from the carried pose,
// and back to it, is off any path: there the arm eases from its solution
// for one pose to its solution for the other (in the limits throughout).
// Elsewhere (the chop, the carried pose) each frame the hand's frame is the
// sword's pose times the inverse grip, the wrist target falls out of it,
// and the shoulder and elbow are solved by two-bone IK with the elbow's
// swivel about the shoulder-wrist line taken from the swing's plan (made
// per kind, variant and aim, continuous along the swing and in the aim;
// see planOf), so the arm never jumps between frames; the wrist's two
// dofs then point the blade as near the posed direction as they can, and
// the edge takes what is left.
// The waist turns with the swing: its twist and lean take over from
// motion's by a weight that rises with the windup's ease, holds at 1
// through the active stage and falls with the recovery's (0 with no swing),
// so twist = motion + (swing − motion) × weight. The legs and the root's
// lift are always motion's.
window.Attack = (() => {
  const DEG = Math.PI / 180;
  const GRIP = [0, Math.sin(15 * DEG), Math.cos(15 * DEG)];
  // the middle of the palm (metres, hand frame: the sculpted hand's voxels
  // span 100 mm below the wrist), and the knuckles' curl around the grip
  const PALM = [-0.02, -0.045, -0.01];
  const HOLD_CURL = 75;
  // the blade's width in the hand's frame: across GRIP, in the plane the
  // elbow and wrist flex in, so a slash in that plane leads with the edge
  const EDGE = [0, Math.cos(15 * DEG), -Math.sin(15 * DEG)];
  // the grip frame's rotation: item space (X = Y × Z, Y along GRIP, Z along
  // EDGE) into the hand's frame; its origin is PALM
  const GRIP_R = [-1, 0, 0, ...GRIP, ...EDGE];
  const LUNGE_WINDOW = 150; // ms after a boost in which a click lunges
  const ARM = ["upper-right-arm", "lower-right-arm", "right-hand"];
  const FINGERS = "right-fingers";
  const SLASH_LEVEL = 1.3, SLASH_LOW = 0.25, SLASH_HIGH = 2.0, AIM_AHEAD = 1.5, AIM_DIST = 1.0; // metres
  const STAB_AIM = 35, CHOP_AIM = 20; // degrees
  // a slash's path turns down and up this far at most for the aim (degrees)
  const SLASH_TILT = [25, 40];
  // a low cut's path is turned (degrees) from the first looking right down
  // to the second looking ahead: in one hand, in two
  const LOW_TILT = [[-14, -4], [-14, -3]];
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
  // a swing (the active stage -1..1, a heavy windup further back and its
  // follow-through further on), 0 at mid-strike. Each sets `o.p` (grip
  // centre), `o.y` (blade), `o.z` (edge). ----
  const S = (d) => Math.sin(d * DEG), C = (d) => Math.cos(d * DEG);
  // The slashes and stabs, keyed as the right arm that carries the sword:
  // its shoulder (flex, abd, twist), elbow and wrist (flex, dev), degrees,
  // at six evenly spaced σ from -ARM_SPAN to ARM_SPAN, passed through
  // smoothly (as the waist's keys are), with the waist as SPANS keys it.
  // A blade standing out of the fist, on an arm whose forearm cannot roll,
  // moves edge first only in the plane of the forearm and blade, and cuts
  // rather than pokes only where the wrist, elbow and waist turn it more
  // than the shoulder carries it; these keys are a path that does (found
  // by tools/swing-keys.mjs against the acceptance figures the tests
  // check, every joint 3° inside its limits).
  // How to retune: `node game/client/tools/swing-keys.mjs check` prints
  // each keyed swing's acceptance figures; `... search <variant>` searches
  // from the keys here and prints new rows for ARM_KEYS and WAIST_KEYS to
  // paste in (see the tool's header); then run the client tests.
  const ARM_SPAN = 1.4;
  const ARM_KEYS = {
    slash: [
      [96.3, 27.2, 45.7, 10.1, -13.6, -9.2],
      [79.3, 14.1, 33.7, 8.2, -21.1, -11],
      [62.6, 2.1, 22.1, 6.7, -28.3, -12.9],
      [46.3, -7.4, 10.7, 5.4, -35.2, -14.4],
      [30.2, -12.7, -0.5, 4.2, -41.5, -15.9],
      [14.2, -12, -11.7, 3, -47, -17],
    ],
    sweep: [
      [14.4, 88.9, -3.8, 13.4, -47, 11.8],
      [9.1, 78.3, -10.4, 34.6, -47, 6.7],
      [9.3, 66.3, -16.1, 49.9, -47, 3.5],
      [8.7, 50.4, -40, 67.9, -33.4, 8.1],
      [18.5, 27.2, -57, 59.6, -43.4, 13.9],
      [35.6, 3.4, -57, 51.4, -47, 17],
    ],
    backhand: [
      [32.2, -12.3, -57, 45.3, -47, 17],
      [13.5, 23.6, -50.3, 55.1, -42.3, 16.7],
      [6.7, 48.4, -31.6, 63, -27.1, 16.9],
      [7, 62.8, -14.5, 44.8, -43.6, 12],
      [4.9, 75.8, -5.9, 28, -46.7, 6.5],
      [2, 88.7, -1.6, 10.9, -47, 1],
    ],
    stab: [
      [-57, 22.7, -33.5, 10.9, 47, -7.1],
      [-39.9, 9.3, -27.1, 30.8, 16, -9.3],
      [-22.6, -1, -16, 38.2, -7.7, -12],
      [-4.7, -2.3, -4.7, 33.8, -20, -11.9],
      [15.7, 2.9, 4.3, 23.6, -31.2, -8],
      [39.2, -2.6, 13.6, 10.5, -42, 1.5],
    ],
    lunge: [
      [-53.2, 25.7, -41.3, 19.3, 47, -5.6],
      [-34, 11, -31.2, 37.3, 17.4, -8.7],
      [-18.5, 0.4, -17.4, 44.3, -3.3, -11],
      [-1.4, -2.6, -4.6, 39.5, -13.7, -9.5],
      [20.2, 2.9, 5.1, 28.1, -23.5, -8.4],
      [46.1, -0.1, 11.7, 13.1, -34, -2.3],
    ],
  };
  // The sword where the arm's angles `q` (shoulder, elbow, wrist, as the
  // keys have them) put it, in the chest's frame (origin the shoulder),
  // into o.
  function armSword(c, q, o) {
    const J = c.joint, Ru = Ik.rotation(J.shoulder, [q[0], q[1], q[2]]);
    const Rf = Ik.mul(Ru, Ik.rotation(J.elbow, [q[3]])), Rh = Ik.mul(Rf, Ik.rotation(J.wrist, [q[4], q[5]]));
    const k = Ik.apply(Ru, c.upper), f = Ik.apply(Rf, c.fore), palm = Ik.apply(Rh, PALM);
    o.p = [k[0] + f[0] + palm[0], k[1] + f[1] + palm[1], k[2] + f[2] + palm[2]];
    o.y = Ik.apply(Rh, GRIP); o.z = Ik.apply(Rh, EDGE);
    return o;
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
  // A slam: the crouched overhead blow, thrown down at the floor whatever
  // the aim. The arm comes over from above the head to below the shoulder,
  // the blade 55-60° ahead of it, so that it ends well below level: a short
  // weapon's tip gets to the floor, and a longer one meets it sooner on the
  // way (and stops there: the swing is stopped where it meets the floor).
  function slamAt(sig, o) {
    const f = (sig + 1) / 2, arm = 62 - 156 * f, blade = arm + 60 - 5 * clamp(f, 0, 1);
    const r = 0.42 + 0.02 * clamp(f, 0, 1);
    o.p = [-0.1, r * S(arm), r * C(arm)];
    o.y = [0, S(blade), C(blade)];
    o.z = [0, -C(blade), S(blade)];
  }
  const STABS = new Set(["stab", "lunge"]);
  // When no swing runs, by the weapon's carried pose (`carryOf`): "blade",
  // the grip in front of the right hip, the elbow bent, the blade forward
  // and up, the point toward the centre line (a low guard); "short" (a
  // weapon shorter than SHORT_MM: the dagger), the hand higher and further
  // forward, so that the blade is in view at the lower right looking ahead
  // (the spear's guard is its own: SPEAR_GUARD).
  const SIDE_DOWN = 35, SIDE_OUT = 10, SIDE_P = [-0.12, -0.5, -0.13];
  const SHIELD_TURN = 30, SHIELD_P = [-0.14, -0.27, 0.22];
  const CARRIES = {
    blade: { p: [-0.08, -0.44, 0.24], y: [S(7) * C(25), S(25), C(7) * C(25)] },
    short: { p: [-0.04, -0.2, 0.42], y: [S(12) * C(30), S(30), C(12) * C(30)] },
    // a blade in two hands ("blade2"): the hands low in front of the
    // belly, left of the centre line (where the left hand holds the grip
    // below the right, `offHand`, through the waist's whole twist: the guard
    // is level, it does not turn with the chest), the blade forward, up and
    // across to the left, out of the eye line (at least 12° from the
    // first-person view's centre looking ahead)
    blade2: { p: [0.362, -0.254, 0.209], y: [S(27.6) * C(24.8), S(24.8), C(27.6) * C(24.8)] },
    // one of two items carried ("side": a one-handed blade or short weapon
    // while the other hand holds another item, `carryOf` with `paired`):
    // low at its own side, the grip beside the hip, the point forward and
    // down, SIDE_DOWN below level and SIDE_OUT outward (the left hand's is
    // this mirrored, as every left-handed carry is)
    side: { p: SIDE_P, y: [-S(SIDE_OUT) * C(SIDE_DOWN), -S(SIDE_DOWN), C(SIDE_OUT) * C(SIDE_DOWN)] },
    // a shield ("shield", stage 3D-3): the forearm bent forward and level
    // at the bearer's side, the hand out past the elbow, the grip straight
    // up in the fist and the hand's own +y (`z`: the edge, which the
    // plate's across follows) back along the forearm, turned SHIELD_TURN
    // outward (the wrist's bend, with no forearm roll, takes the rest); so
    // the plate stands upright beside the hip, flat to that side, along the
    // forearm (`plate`). The left hand's is this mirrored.
    shield: { p: SHIELD_P, y: [0, 1, 0], z: [-S(SHIELD_TURN), 0, -C(SHIELD_TURN)] },
  };
  // (a carry with its own `z` keeps it, squared to its `y`; else the edge is
  // level, across the blade)
  function carryPose(o, kind) {
    const k = CARRIES[kind] || CARRIES.blade;
    o.p = k.p.slice();
    o.y = k.y.slice();
    o.z = across(k.z || UP, o.y);
    return o;
  }

  // Each swing's stretch of its path: the active stage runs σ a0..a1 at an
  // even pace, the waist's [twist, lean] keys spread over σ w0..w1 (held
  // past them; the active stage's own span if none is given). A heavy swing
  // draws back first, through `via`, a point further back on its path, with
  // the waist wound round to `viaWaist` there; and it follows through
  // `follow` further along its path before the recovery eases back. Light
  // and heavy keep one shape: a heavy active stage is a little longer at
  // both ends.
  const LOW_LEAN = 26; // degrees: how far in a one-handed low cut's waist is bent
  const KEYED = (waist) => ({ light: { a: [-1, 1], w: [-1, 1], waist }, heavy: { a: [-1.1, 1.1], w: [-1, 1], waist } });
  const WAIST_KEYS = {
    slash: [[-14.4, 0], [15.7, 0], [32, 0]],
    sweep: [[-20.7, 0], [-3.4, 0], [32, 0]],
    backhand: [[32, 0], [1.3, 0], [-19.7, 0]],
    stab: [[-5.6, 0], [10.1, 0], [23, 0]],
    lunge: [[-7.3, 15], [10.6, 15], [23.1, 15]],
  };
  const SPANS = { light: {}, heavy: {} };
  for (const v in WAIST_KEYS) {
    const k = KEYED(WAIST_KEYS[v]);
    SPANS.light[v] = k.light; SPANS.heavy[v] = k.heavy;
  }
  // heavy windups: the blade drawn back along the path, the waist wound
  // round the way the swing will turn it; slashes follow through, stabs
  // hold extended
  Object.assign(SPANS.heavy.slash, { via: -1.4, viaWaist: [-35, 0], follow: 0.3 });
  Object.assign(SPANS.heavy.sweep, { via: -1.4, viaWaist: [-35, 0], follow: 0.3 });
  Object.assign(SPANS.heavy.backhand, { via: -1.4, viaWaist: [35, 0], follow: 0.3 });
  Object.assign(SPANS.heavy.stab, { via: -1.4, viaWaist: [-30, WAIST_KEYS.stab[0][1]], follow: 0 });
  Object.assign(SPANS.heavy.lunge, { via: -1.4, viaWaist: [-30, WAIST_KEYS.lunge[0][1]], follow: 0 });
  SPANS.light.chop = { a: [-0.9, 1.0], waist: [[-10, 0], [5, 0], [20, 0]] };
  // the windup leans back with the blade drawn back past the head, then
  // from over the head through to low in front, leaning in
  SPANS.heavy.chop = { a: [-1.0, 1.2], via: -1.5, viaWaist: [-35, -12], follow: 0.3, waist: [[-25, -8], [-5, 0], [12, 6], [30, 14]] };
  // The slam (`slamAt`): drawn up and back, then down with the whole body
  // leaning in after it. The low cuts, crouched: the sweep's and the
  // backhand's arms from a waist bent further in (LOW_TILT turns them down).
  SPANS.light.slam = { a: [-0.9, 1.12], waist: [[-14, -8], [2, 14], [18, 28]] };
  SPANS.heavy.slam = { a: [-1, 1.12], via: -1.35, viaWaist: [-30, -12], waist: [[-20, -10], [2, 14], [22, 28]] };
  for (const [low, high] of [["low-sweep", "sweep"], ["low-backhand", "backhand"]]) {
    ARM_KEYS[low] = ARM_KEYS[high];
    for (const kind of ["light", "heavy"]) {
      const span = SPANS[kind][high];
      SPANS[kind][low] = { ...span, waist: span.waist.map(([t]) => [t, LOW_LEAN]) };
      if (span.viaWaist) SPANS[kind][low].viaWaist = [span.viaWaist[0], LOW_LEAN];
    }
  }
  // The blade held in two hands (style "blade2": the sword, the mace and
  // the morning star with grip 2): keyed as the one-handed swings are (the
  // right arm's joints, six rows at σ -ARM_SPAN..ARM_SPAN, the waist's
  // [twist, lean] at σ -1, 0, 1), the left hand put on the grip below the
  // right each frame by `offHand`, so these keys keep the hands where the
  // left arm reaches them: nearer the body's centre line than one hand
  // swings, the waist turning further into each swing (wider arcs). Every
  // grounded heavy but the lunge is the cleave (`variant`): from over and
  // behind the head straight down through the front to below the hips; in
  // the air the chop. Found by tools/swing-keys.mjs (`search <variant>
  // --two`) against the figures `check` prints for them (swing-metrics
  // TWO_LIMITS): the left palm on its spot, both arms in their limits; the
  // cuts' tips travelling further and the waist turning further than the
  // one-handed swing's of the name; the thrusts (stab, lunge) kept to the
  // aim line, shorter than one hand's (the left hand cannot reach the grip
  // where a one-handed stab draws back to).
  // A blunt head follows through as far as in one hand (`followScale`).
  const ARM_KEYS_2H = {
    slash: [
      [98.1, -29, 38.9, 2.4, -3.1, -14.8],
      [107.8, -29.9, 24.7, 31.1, -25, 2.1],
      [68.5, -26, 15.3, 31.6, -50, -10],
      [66.9, -27, 13.2, 20.5, -42.5, -11.8],
      [50.3, -28.5, 18, 1.1, -49, -12.4],
      [51.6, -26.9, 32, 2.7, -44.9, -9.3],
    ],
    sweep: [
      [87.1, -27.5, 49.8, 14.8, -6.4, -12],
      [68.6, -26.2, 49.3, 9.6, -8.6, -15.7],
      [69.6, -23.7, 29, 7.3, -31.5, -14.1],
      [61.8, -27, 6.7, 6.7, -43.6, -14.5],
      [50.9, -26.7, -10.7, 3.2, -47.1, -16.2],
      [53.6, -27.2, 17.5, 9.1, -33.9, -16.7],
    ],
    backhand: [
      [58.3, -25.4, 18.8, 3.8, -44, -13.5],
      [62.3, -25.4, 18.4, 11.8, -37, -9.8],
      [55.7, -26.2, 1.5, 5, -46.4, -12.1],
      [64, -26.5, 22.2, 9.9, -33.2, -15.3],
      [66.8, -26.2, 51.1, 16.7, -19.5, -16.7],
      [59.9, -26.9, 56.9, 14.2, -9.2, -8.1],
    ],
    stab: [
      [3.5, 3.6, -22.9, 12, 8.7, -15],
      [18, 3, -23.3, 9.9, -1.2, -16.3],
      [37.2, -25.9, -8.2, 2.4, -12.5, -19.4],
      [63.3, -32.4, 16.5, 12.8, -48.3, -10.9],
      [60.6, -43.7, 22.6, 15, -45.1, 1.8],
      [69.6, -15.8, 28.8, 20.9, -57, -19.2],
    ],
    lunge: [
      [3.5, 3.6, -22.9, 12, 8.7, -15],
      [18, 3, -23.3, 9.9, -1.2, -16.3],
      [37.2, -25.9, -8.2, 2.4, -12.5, -19.4],
      [63.3, -32.4, 16.5, 12.8, -48.3, -10.9],
      [60.6, -43.7, 22.6, 15, -45.1, 1.8],
      [69.6, -15.8, 28.8, 20.9, -57, -19.2],
    ],
    cleave: [
      [110.3, -23.6, -23.3, 56.8, -11, 3.9],
      [92.7, -25.2, -16.6, 44.3, -30.7, -4.4],
      [71.3, -26, -17.3, 40.7, -29.1, -1.7],
      [55.4, -27, -11.6, 39, -34.5, 6.2],
      [53, -25.6, 15.6, 15.4, -43.2, -0.3],
      [45.5, -26.4, 28.6, 3.7, -45.8, -13.9],
    ],
    chop: [
      [93.8, -8.4, -51.7, 68.5, 15.3, 13.9],
      [97.5, -26.5, -31.9, 56.6, 1.2, 9],
      [91.3, -25.5, -32.9, 41.3, -46.4, 9.3],
      [70.7, -26.1, -34.6, 31.5, -43.9, 0.4],
      [47.9, -28.6, -37.2, 7.5, -49.2, -10.3],
      [41.6, -27.2, -11.4, 17.1, -44.8, -14.9],
    ],
  };
  const WAIST_KEYS_2H = {
    slash: [[-33.3, -11.9], [-3, 18], [34.2, 26.2]],
    sweep: [[-34.5, -2.3], [14.8, 15.2], [34.5, 26.5]],
    backhand: [[34, 22], [33.7, 21], [-33.8, 1.6]],
    stab: [[-2.4, 13.5], [3, 18.1], [11, 17.5]],
    lunge: [[-2.4, 13.5], [3, 18.1], [11, 17.5]],
    cleave: [[-11.4, 9.3], [-3.4, 11.7], [14.6, 27]],
    chop: [[34.5, -11.5], [-7.9, -7.4], [-34.4, 25.3]],
  };
  const SPANS_2H = { light: {}, heavy: {} };
  for (const v in WAIST_KEYS_2H) {
    const k = KEYED(WAIST_KEYS_2H[v]);
    SPANS_2H.light[v] = k.light; SPANS_2H.heavy[v] = k.heavy;
  }
  // heavy windups as the one-handed ones (the waist wound round as far, its
  // lean the swing's first), the cleave's and chop's leaning back
  for (const v of ["slash", "sweep", "backhand", "stab", "lunge"]) {
    const one = SPANS.heavy[v];
    SPANS_2H.heavy[v] = { ...SPANS_2H.heavy[v], via: one.via, viaWaist: [one.viaWaist[0], WAIST_KEYS_2H[v][0][1]], follow: one.follow };
  }
  SPANS_2H.heavy.cleave = { ...SPANS_2H.heavy.cleave, via: -1.4, viaWaist: [-35, -12], follow: 0.3 };
  SPANS_2H.heavy.chop = { ...SPANS_2H.heavy.chop, via: -1.4, viaWaist: [-35, -12], follow: 0.3 };
  // The slam and the low cuts, from a crouch: keys of their own, which take
  // the blade's tip where the cleave, the sweep and the backhand turned down
  // at the floor and the legs took it, from arms held out clear of the hips
  // and the bent thighs (tools/swing-keys.mjs `retarget`; found from those
  // three's keys).
  Object.assign(ARM_KEYS_2H, {
    slam: [
      [100.1, -24.6, -19.8, 50.9, -9.4, -11.9],
      [89.4, -28.9, -10.6, 31.1, -22.2, 0.3],
      [70.9, -28.4, -4.2, 23.6, -32.7, 5.6],
      [58.8, -28.9, 7.5, 23, -44, 13.5],
      [67.2, -25.2, 28.4, 2.3, -44.5, -1.7],
      [66.5, -24.2, 44.7, 1, -49, -11.7],
    ],
    "low-sweep": [
      [92.7, -28, 39.8, 8, 0.3, -11.8],
      [77, -26.3, 57.9, 11, -10.7, -1.9],
      [67.3, -23.1, 36, 12.4, -35.4, -18],
      [57.8, -26.8, 9.4, 7.1, -48.8, -17.3],
      [53.1, -28.1, -8.1, -0.7, -50.4, -19.1],
      [57.1, -25.5, -13.8, 14.7, -49.5, -14.1],
    ],
    "low-backhand": [
      [65.5, -27.1, 30.3, 2.3, -42.7, -17.5],
      [69.5, -28.8, 29.4, 7, -46.2, -9.2],
      [59.2, -29, 13.6, 0.2, -50.9, 6.4],
      [68.8, -28.6, 30.6, 1.5, -32.7, -16.3],
      [73.8, -27.9, 57.9, 12.7, -17.4, -11.6],
      [61.6, -27.3, 55, 11.6, -8, 2.9],
    ],
  });
  const LOW_WAIST_2H = {
    slam: [[-18.6, -10.3], [-3.7, -12.5], [6.5, 29]],
    "low-sweep": [[-33.6, 1.7], [19.6, 8.9], [30.4, 17.3]],
    "low-backhand": [[32.7, 15.8], [32.5, 13.8], [-33.8, 3]],
  };
  SPANS_2H.light.slam = { a: [-1, 1.1], w: [-1, 1], waist: LOW_WAIST_2H.slam };
  SPANS_2H.heavy.slam = { a: [-1.1, 1.2], w: [-1, 1], waist: LOW_WAIST_2H.slam, via: -1.4, viaWaist: [-30, -12] };
  for (const [low, high] of [["low-sweep", "sweep"], ["low-backhand", "backhand"]]) {
    const waist = LOW_WAIST_2H[low], heavy = SPANS_2H.heavy[high];
    SPANS_2H.light[low] = { ...SPANS_2H.light[high], waist };
    SPANS_2H.heavy[low] = { ...heavy, waist, viaWaist: [heavy.viaWaist[0], waist[0][1]] };
  }
  // Aimed down, the level keys turned at the shoulder run both arms into the
  // chest, the hips and the thighs. Each swing has a second set for the
  // lowest aim, the blade's tip on the same path from a body bent over it
  // (`retarget`, at pitch -0.6), and is posed by the blend of the two as far
  // down as it is aimed (`downOf`); aimed level or up by the first alone.
  const DOWN_KEYS_2H = {
    slash: [
      [96.3, -29, 40.5, 2.1, -8.3, 3.6],
      [96.5, -30.3, 16.2, 46.7, -30.9, -3.2],
      [71.4, -28.7, 23, 36.9, -44.7, -6.5],
      [70.4, -29.3, 22.6, 26.9, -42.3, -18.2],
      [65.6, -27, 27, -2, -50.5, -18],
      [75, -23.6, 45.4, 3.1, -48.6, -3.2],
    ],
    sweep: [
      [90.6, -28.9, 36.5, 16.8, -12.3, 2],
      [82.9, -26.9, 52.9, 7.9, 0, -18.7],
      [85.6, -24.7, 32, 3, -20.6, -16.4],
      [65.9, -28.3, 6, 12, -41.9, -18.8],
      [62.3, -29.5, -6.6, 0.9, -50.2, -19],
      [82.5, -27.1, 28.3, 1.3, -47.5, -13.7],
    ],
    backhand: [
      [71.4, -28.9, 7, 1.2, -36.6, -7.5],
      [71, -28.5, 16.7, 6.1, -36.5, -4.9],
      [66.9, -29.3, -0.7, 1.5, -47.9, -17.8],
      [71.1, -28.7, 20, 12, -34.2, -16.8],
      [75.5, -25.7, 48, 13.4, -11.6, -18.8],
      [78.5, -26.7, 58.5, 15.2, -9.9, -5.2],
    ],
    cleave: [
      [81.7, -23.1, -31.1, 41, 1.6, -7.7],
      [67.2, -27.9, -15.8, 39.5, -24.9, 2.6],
      [58.5, -27.6, -13.3, 32.4, -35.4, -2.2],
      [57, -29.8, -6.1, 28.1, -48.9, 8.3],
      [63.7, -29, 22, 5.2, -48.9, 1.5],
      [64, -28.4, 30.2, 1.5, -20.7, -18.9],
    ],
    chop: [
      [57.2, 13.4, -49.8, 96.1, 14, 9.5],
      [93.5, -23.7, -27.1, 61, 1.9, -10.7],
      [92.9, -29, -33.3, 34.1, -34.8, -2.9],
      [70.7, -27.3, -42, 25.8, -39.4, -8.2],
      [58.5, -29, -37.5, 1.6, -49, -19.4],
      [55.5, -23.9, -19.3, 25.9, -40.9, -18.6],
    ],
  };
  const DOWN_WAIST_2H = {
    slash: [[-33.9, -10.4], [6.8, 22.5], [34, 30]],
    sweep: [[-33.9, 10.6], [17.1, 28.9], [33.5, 29]],
    backhand: [[26.9, 29], [29.3, 28.9], [-34, 14.1]],
    cleave: [[-4.3, -10.2], [-10.3, -9.6], [9.9, 29]],
    chop: [[28.9, -13.5], [-22.7, -9.8], [-30.5, 29.1]],
  };
  // The spear (style "spear": two hands, a pointed head; see `style`):
  // thrusts only. The right hand is the rear hand, a third of the way up
  // the shaft: the weapon's base (`blade`) is its palm, `length_mm` of
  // shaft and head run on ahead of it and `grip_mm` of butt behind it.
  // Every thrust is one straight path (SPEAR_PATHS): the rear palm from
  // full draw (s = 0: back beside and behind the right hip, the waist
  // wound back and leaning back) along a straight line to full extension
  // (s = 1: in front of the belly, the waist turned in and leaning in),
  // the shaft held in one direction all the while (up from the hip toward
  // the point aimed at), so the point runs straight too, within some 20°
  // of the shaft. The windup draws back to the variant's start
  // (SPEAR_VARIANTS `start`, by kind); held, the draw deepens with the
  // charge toward `full` (the rear hand travels further back, the waist
  // winds and leans back), the shaft's axis unmoved; let go, the active
  // stage drives the palm from where the draw had got to on to full
  // extension, so an uncharged click is a short jab and a full charge a
  // long thrust ending in the same place. The arm is solved for each pose
  // by `spearArm` (from the reference arm SPEAR_REF, found along each path
  // by tools/swing-keys.mjs `spear-refs`); aimed off level, the path is
  // the blend of the two either side of the aim (`strokePath`), turned a
  // little about its middle for what is left (`strokeAimOf`); a low aim
  // never moves the body. The lead (left) hand
  // holds the shaft and lets it slide through (`twoHands`).
  // `thrust` standing and moving forward, `lunge` after a dash, `jab-left`
  // and `jab-right` strafing (a shorter draw), `draw-thrust` backing off
  // (drawn back further first), `plunge` in the air (aimed lower, a
  // shorter draw).
  // Three paths, each reachable by this rig's arm from end to end, for a
  // point aimed low (shins), level (the chest) and high (the head): the
  // rear palm `from` (full draw) and `to` (full extension), body frame,
  // standing (m); the shaft `pitch` (degrees up) and `yaw` (degrees in
  // toward the centre line); the waist's [twist, lean] at each end. An aim
  // between them blends the two either side (`strokePath`), then turns the
  // blend about its middle by what is left (`strokeAimOf`). Found by
  // tools/swing-keys.mjs `spear-path`.
  const SPEAR_PATHS = {
    low: { from: [-0.25, 1.094, -0.574], to: [-0.175, 0.839, 0.347], pitch: 2.6, yaw: 8.4, waist: [[-34, 11.3], [-5.8, 29]] },
    level: { from: [-0.221, 0.998, -0.473], to: [-0.138, 0.896, 0.373], pitch: 14, yaw: 5.4, waist: [[-35, -2.6], [-1.7, 28.1]] },
    high: { from: [-0.206, 0.894, -0.35], to: [-0.112, 1.017, 0.46], pitch: 28.4, yaw: 4.4, waist: [[-35, -15.9], [-6.5, 16.7]] },
  };

  // The arm (shoulder flex, abd, twist; elbow; wrist flex, dev, degrees)
  // at evenly spaced s from 0 to 1 along each path, standing: where
  // `spearArm` starts its solve (blended as the paths are).
  const SPEAR_REF = {
    low: [
      [-60, 33.5, -31.5, 7.4, 50, 14.5],
      [-60, 31, -34.9, 26.4, 34, 5.6],
      [-60, 28.5, -30.8, 48.8, 13.3, 9.8],
      [-55.6, 22.3, -28.9, 62.5, -3.7, 18.5],
      [-43.4, 14.3, -29.8, 64.3, -16, 20],
      [-30.1, 6, -29.4, 61.6, -25.7, 20],
      [-20.2, -0.4, -27.7, 63.9, -37.7, 20],
      [-9, -6.5, -24.9, 63.9, -48.6, 19.2],
      [8.4, -12, -20.7, 50.1, -50, 12.9],
      [26.5, -11.6, -21.4, 35.6, -50, -16.4],
      [44.7, -13.4, -17, 19.9, -50, -20],
    ],
    level: [
      [-56.2, 29.7, -34.8, 26.1, 31.2, 2],
      [-57.6, 26.3, -31.5, 46.1, 13.6, 9.7],
      [-54.2, 21.2, -31.5, 57.9, -0.2, 13.4],
      [-48.1, 15.9, -32.5, 65.6, -12.3, 12.2],
      [-39.9, 10.9, -33.6, 70.2, -23, 5.6],
      [-29.9, 6.3, -34.2, 71.8, -31.9, -5.4],
      [-18.3, 1.6, -33.3, 70.2, -38.5, -16.5],
      [-5.9, -4.2, -30.2, 65.8, -43.9, -19.9],
      [7.8, -9.6, -25.2, 58.6, -47.8, -19.8],
      [23.2, -13.4, -19.1, 48.1, -49.2, -19.8],
      [41.1, -15.3, -12, 32.3, -47.2, -19.8],
    ],
    high: [
      [-48, 21.6, -35.2, 33.9, 17.4, 1.8],
      [-47.1, 17.3, -33.7, 49, 2.2, 10.3],
      [-42.8, 11.4, -33.6, 57.7, -10.1, 16.6],
      [-36.3, 5, -33.7, 62.7, -20.7, 19.6],
      [-28.1, -1.7, -33.4, 64.8, -30.1, 20],
      [-18.4, -7.8, -32.3, 64.4, -38.2, 16.3],
      [-6.8, -12.5, -30.7, 61.9, -44.9, 6.8],
      [6.5, -16, -28.2, 56.4, -48.9, -5.5],
      [21.8, -18.8, -24.4, 47, -49.8, -17.3],
      [39.3, -22.1, -17.4, 32.5, -48.2, -19.9],
      [63.3, -24.1, -7.2, 5.8, -40, -19.9],
    ],
  };

  // Each variant: `start` (s the windup draws back to, light and heavy),
  // `full` (s at full charge), `drop` (metres the point is aimed below the
  // aimed spot: the plunge's, a thrust down from the air).
  const SPEAR_VARIANTS = {
    "thrust": { start: { light: 0.49, heavy: 0.4 }, full: 0, drop: 0 },
    "lunge": { start: { light: 0.45, heavy: 0.38 }, full: 0, drop: 0 },
    "jab-left": { yaw: 8, start: { light: 0.52, heavy: 0.45 }, full: 0.2, drop: 0 },
    "jab-right": { yaw: -8, start: { light: 0.52, heavy: 0.45 }, full: 0.2, drop: 0 },
    "draw-thrust": { start: { light: 0.3, heavy: 0.22 }, full: 0, drop: 0 },
    "plunge": { start: { light: 0.49, heavy: 0.47 }, full: 0.3, drop: 0.45 },
    "crouch-plunge": { family: "drive", start: { light: 0.48, heavy: 0.48 }, full: 0.3, drop: 0, aim: 0 },
  };

  // The finishing blow crouched (`crouch-plunge`, SPEAR_VARIANTS family
  // "down"): one path, the rear palm driven from the hip forward and down
  // along a shaft pitched 8° down on the centre line (the wrist will not lay
  // it steeper from so low a rear hand, nor the lead hand hold it), the
  // waist turning and leaning in all the way; posed with the down blow's
  // drop (Crouch.BLOW_DROP) the point reaches 0.21 m above the floor some
  // 1.95 m ahead (tools/swing-keys.mjs check). Found by trial against the arm's miss along it (the palm
  // gives way up to 71 mm, the point within 17 mm) and the lead hand's hold
  // (tools/swing-keys.mjs check, test/spear.test.mjs). Its reference arm as
  // SPEAR_REF's.
  const SPEAR_DOWN_PATHS = { down: { from: [0.03, 0.94, -0.492], to: [0.03, 0.82, 0.36], pitch: -8, yaw: 0, waist: [[-35, 0], [16, 30]] } };
  const SPEAR_DOWN_REF = {
    down: [
      [-52.9, 1.4, -46, 0, 18.2, -12.7],
      [-44.7, -7.9, -42.9, 0, 11.7, -12.7],
      [-35.9, -16.3, -38.1, 0, 5.3, -11.4],
      [-26.2, -23.5, -31.5, 0, -0.9, -8.4],
      [-16, -28.7, -24.4, 1.8, -7.7, -8.1],
      [-8.4, -30, -20.8, 10.1, -16.8, -19.3],
      [4.7, -30, -11.8, 9.8, -22.3, -20],
      [18.1, -30, -2.3, 9.5, -28.2, -20],
      [33.1, -30, 8.6, 6.4, -33, -20],
      [47.3, -25.7, 18, 3, -38.1, -20],
      [60, -18.6, 25.2, 0, -44.3, -20],
    ],
  };
  // In one hand the same (the travel SPEAR1_REACH of it, the palm missing
  // up to 27 mm, the point 1 mm): 0.19 m above the floor some 1.5 m ahead.
  const SPEAR1_DOWN_PATHS = { down: { from: [-0.15, 0.89, -0.289], to: [-0.15, 0.8, 0.35], pitch: -8, yaw: 0, waist: [[-25, 5], [20, 30]] } };
  const SPEAR1_DOWN_REF = {
    down: [
      [-27.6, -2.3, -25.7, 9.8, -4.4, 6.6],
      [-22.6, -7.2, -20.6, 12.7, -10.1, 12.4],
      [-17, -11.1, -16, 15.4, -15.6, 13.9],
      [-10.9, -13.6, -12.3, 18.1, -21.1, 10.2],
      [-4.4, -14.3, -10.2, 19.9, -25.7, -2.3],
      [2.4, -13.3, -9.1, 21.2, -29, -19.9],
      [10.6, -13.7, -3.4, 20.4, -32.9, -19.9],
      [19.8, -12.7, 2.4, 17.7, -35.9, -19.9],
      [29.6, -10.3, 8.1, 13.1, -38.1, -19.9],
      [40, -6.2, 13.2, 6.5, -39.5, -19.9],
      [49.9, -0.7, 17.1, 0, -41.8, -19.9],
    ],
  };

  // (fix-ups, call 3) The finishing blow crouched is now the `drive`: a
  // thrust down into the lying body from near its feet, as the dagger's
  // plunge with the spear's reach (the `down` paths above, the low thrust
  // along the floor at 8°, are kept as they were found but no variant uses
  // them). In two hands the rear palm is driven from the hip forward and
  // down along a shaft pitched 20° down, the waist leaning in all the way:
  // steeper the lead hand lets go, or the rear arm cannot keep the point on
  // its line (a 30° drive needs the rear palm by the head, and misses it by
  // 0.15 m). Posed with the down blow's drop (Crouch.BLOW_DROP) the point
  // goes 0.17 m under the floor 1.8 m ahead: through what lies there. In one
  // hand (below) it is steep, from 41° to 52° as it drives, the point
  // ending 0.09 m under the floor 0.8 m ahead. The variant is not turned by the aim (`aim: 0`): it goes for
  // the floor ahead, and aimed down the one-handed arm runs out of reach at
  // its end. Found by tools/swing-keys.mjs `spear-drive` (the arm's miss
  // along it, the lead hand's hold, the point's end); its reference arm by
  // `spear-drive-refs`.
  const SPEAR_DRIVE_PATHS = { drive: { from: [-0.266, 1.364, -0.759], to: [-0.228, 0.78, 0.101], pitch: -16.7, yaw: 2.7, waist: [[-32.2, 29], [-30.9, 29]] } };
  const SPEAR_DRIVE_REF = {
    drive: [
      [-60, 14.3, 2.1, 3.3, 50, 20],
      [-60, 22.7, -3.5, 3.3, 50, 20],
      [-60, 25.7, -12.6, 3.5, 50, 19.2],
      [-60, 24.4, -18.1, 18.1, 36.8, 14.9],
      [-60, 24.8, -15.9, 46.4, 10, 17],
      [-55.8, 22.6, -17.3, 64.3, -12.2, 20],
      [-41.3, 18, -21.9, 67, -28.7, 20],
      [-27.4, 11.8, -25.5, 67.2, -43.9, 20],
      [-9.9, 2.4, -27.6, 54.2, -50, 20],
      [10.2, -8.3, -26.4, 31.2, -50, 20],
      [31.3, -17.2, -28.1, 6.6, -50, -3.9],
    ],
  };
  // In one hand: held as the dagger's plunge holds the dagger, steeper, the
  // waist bent to that side as it goes down (`side`, degrees at each end).
  const SPEAR1_DRIVE_PATHS = { drive: { from: [-0.155, 1.789, -0.424], to: [-0.2, 1.3, 0.06], pitch0: -40.6, yaw0: 9.6, pitch: -52, yaw: 9.6, turn: 1, waist: [[-25.7, -5.4], [33, 28.9]], side: [0, 14] } };
  const SPEAR1_DRIVE_REF = {
    drive: [ // the palm misses at most 57 mm, the point 13
      [51.6, 146.8, 8.9, 40.8, 47.2, 16.5],
      [62.3, 149.2, 13.2, 55.1, 40.2, 16],
      [73.1, 150, 17.7, 69.3, 34.2, 14.1],
      [83.7, 150, 21.2, 82.4, 30, 9.4],
      [93.6, 150, 23.8, 92.5, 28.4, 2.3],
      [104, 149.7, 24.4, 101.3, 29, -3.7],
      [114.3, 147.9, 24.4, 109.4, 30.8, -7.1],
      [122.8, 142.9, 24.7, 117.4, 32.3, -6.5],
      [126.2, 133.4, 27.2, 126.5, 30.9, -3.2],
      [120.5, 120.8, 35, 136.2, 26.9, 3.1],
      [113.8, 109.6, 42.5, 145, 26, 10],
    ],
  };

  const SPEAR_LENGTH = 1.6; // metres, a row without one
  const SPEAR_AIM_TURN = 2; // degrees: the most a path is turned beyond the highest or lowest
  // s: the deepest draw on the low path (the lead hand cannot reach the
  // shaft drawn further back there); toward it, in proportion
  const SPEAR_LOW_DRAW = 0.34, LOW_FROM = 0.5; // (from halfway toward the low path, in full by 90 %)
  // The spear's guard: the rear palm by the right hip, the shaft forward,
  // 25° up and turned in across the body (so the lead hand holds it 0.5 m
  // up from the rear hand), the waist upright.
  const SPEAR_GUARD = { palm: [-0.2, 0.96, -0.08], pitch: 25, yaw: 20 };
  // The spear in one hand (style "spear1": the `spear-1h` shape row, the
  // same spear held at its middle: the weapon's base is the palm, 1200 mm
  // of shaft behind it and 1200 mm ahead to the point). The same six
  // thrusts (SPEAR_VARIANTS: the same draws, by kind and charge) as
  // strokes of the one arm, the left hand free: each path (SPEAR1_PATHS,
  // low, level and high, for the same aimed heights as the two-handed
  // spear's) runs straight along the shaft's own line, so the point drives
  // straight in along the shaft, and is SPEAR1_REACH of the two-handed
  // path's length (the palm travels that much less: one arm reaches less
  // far than two). The rest as the two-handed spear's: blended for the aim
  // (`strokePath`, `strokeAimOf`), the arm solved
  // for each pose (`strokeArm`, from SPEAR1_REF; tools/swing-keys.mjs
  // `spear1-path` and `spear1-refs`). Aimed low its deepest draw is held
  // back as the two-handed spear's is (SPEAR_LOW_DRAW), though no lead hand
  // needs it, so every stroke stays SPEAR1_REACH of its two-handed twin. In
  // the left hand the right-handed stroke mirrored (as every one-handed
  // weapon: `apply`).
  const SPEAR1_REACH = 0.75, SPEAR1_LENGTH = 1.2; // (the length ahead of the hand of a row without one: metres)
  const SPEAR1_PATHS = {
    low: { from: [-0.45, 0.845, -0.25], to: [-0.25, 0.871, 0.43], pitch: 5.6, yaw: 14, waist: [[-34, -14], [30, 20]] },
    level: { from: [-0.506, 0.845, -0.087], to: [-0.312, 0.993, 0.506], pitch: 16.9, yaw: 18.3, waist: [[-34, -8.1], [31.4, 12.1]] },
    high: { from: [-0.239, 0.841, 0.005], to: [-0.159, 1.179, 0.516], pitch: 33.171, yaw: 8.942, waist: [[-26.2, -13.5], [-2.7, 8]] },
  };
  // The arm along each path, as SPEAR_REF (tools/swing-keys.mjs `spear1-refs`).
  const SPEAR1_REF = {
    "low": [
      [-12.2, 24.7, -43.8, 3.6, -0.1, -3.4],
      [-10.4, 19.4, -37.2, 6.1, -5.8, 2.4],
      [-7.6, 14.4, -30.6, 8.3, -11, 7.7],
      [-4, 10.3, -24.6, 10.3, -15.8, 9.8],
      [0.2, 7.6, -19.6, 12.3, -20.3, 6.5],
      [4.8, 6.5, -16.2, 14.3, -24.4, -3.4],
      [10.4, 7.2, -14.2, 14.5, -26.4, -19.7],
      [16.5, 7.2, -8.3, 14.3, -29.8, -20],
      [22.9, 8.5, -2.5, 13.9, -33.3, -20],
      [29.4, 11.2, 3, 13, -37, -20],
      [36.2, 15.3, 8, 11.3, -40.9, -20],
    ],
    "level": [
      [5.2, 21.2, -46.5, 6.2, -1.9, -7.1],
      [5.4, 19.2, -40.1, 11.3, -8.5, -3.4],
      [6.2, 17.2, -33.5, 15.9, -14.7, 0.2],
      [7.6, 15.6, -27.5, 19.8, -20.4, 1.8],
      [9.7, 15.1, -22.6, 23.2, -25.5, -1.7],
      [12.2, 16.1, -19.3, 26.2, -29.8, -12.4],
      [16.7, 17, -15.7, 24.6, -31.5, -19.8],
      [21.3, 18, -10.4, 23.4, -34.3, -20],
      [25.7, 20.2, -5.3, 22.2, -37.5, -20],
      [30.2, 23.4, -0.5, 20.7, -40.8, -20],
      [34.9, 27.7, 3.6, 18.5, -44.2, -20],
    ],
    "high": [ // the palm and point miss at most 36 mm
      [-2.6, -4.6, -36.6, 6.7, -0.7, -11.8],
      [-1.7, -4.9, -34, 19.9, -12.7, -8.3],
      [0.7, -6.2, -31.4, 29.8, -23.4, -5],
      [4.6, -8, -29.2, 36.6, -32.6, -4.4],
      [10.2, -9.4, -27.8, 41, -40.3, -9],
      [17, -9.8, -27.1, 43.8, -46.8, -18.8],
      [26.4, -12.2, -24, 40.1, -50, -20],
      [38.1, -14.7, -20, 31.2, -50, -20],
      [50.5, -16.3, -15.6, 21.5, -50, -20],
      [64, -17, -10.8, 10.6, -50, -20],
      [77.9, -16.5, -6.8, 0, -50, -20],
    ],
  };
  // The one-handed spear's carried pose: couched under the forearm, the
  // palm forward of the right hip, the point forward and a little up, the
  // shaft behind the hand running back under the forearm and elbow past
  // the hip, clear of the body (turned in a little, so the butt swings
  // out). The wrist cannot lay the shaft along the forearm: it crosses
  // under the wrist some 50° from it, the elbow some 0.2 m above it.
  const SPEAR1_GUARD = { palm: [-0.25, 0.95, 0.24], pitch: 11, yaw: 4 };
  // The dagger (style "dagger": a single pointed edged zone under SHORT_MM:
  // see `style`): every attack a stab, the point driven along the blade,
  // as the spear's thrusts are (a stroke: the right palm along a path, the
  // blade held one way, the arm solved for each pose; the lever from palm
  // to point its grip and length). Families of paths (DAGGER_PATHS):
  // `stab` (low, level, mid and high, blended for the aim as the spear's are:
  // from the hip or ribs straight out to full extension, the waist turning
  // and leaning in), `hook-right` and `hook-left` (the palm comes round in
  // an arc from that side while the blade turns inward, then drives
  // straight along it into the target), `plunge` (a steep downward stab
  // from above the shoulder: the blade cannot be turned point-down in the
  // fist, so it stabs down and forward). Variants (DAGGER_VARIANTS): `stab`
  // standing and moving forward (the player's own motion drives it
  // further), `lunge` after a dash (from the full draw, leaning in),
  // `hook-stab-right` and `hook-stab-left` strafing that way,
  // `draw-stab` backing off (a short quick stab), `plunge` in the air.
  // Light is fast and short, heavy draws back further and drives longer,
  // and holding deepens the draw as the spear's does. Aimed at the height
  // of the aim line DAGGER_AHEAD ahead (the dagger works close). Its
  // carried pose is the short weapon's guard
  // (CARRIES.short).
  const DAGGER_PATHS = {
    stab: {
      low: { from: [-0.68, 1.02, -0.325], to: [-0.207, 0.8, 0.472], pitch: -2.4, yaw: 46.1, waist: [[-33.4, 15.5], [33, 28.6]] },
      level: { from: [-0.465, 0.865, 0.032], to: [-0.065, 1.093, 0.58], pitch: 36.2, yaw: 21, waist: [[-25.9, -7.2], [16, 1.4]] },
      mid: { from: [-0.114, 0.853, -0.193], to: [0.028, 1.215, 0.47], pitch: 47.5, yaw: 10.4, waist: [[-19.5, -6.7], [12.7, -5.1]] },
      high: { from: [-0.126, 0.941, 0.199], to: [-0.014, 1.363, 0.56], pitch: 65.7, yaw: 26, waist: [[-16.8, -1.1], [2.2, 9]] },
    },
    "hook-right": { level: { from: [-0.66, 1.176, 0.104], via: [-0.516, 1.167, 0.325], to: [-0.328, 1.165, 0.384], pitch0: 2.3, yaw0: 7.8, pitch: 12, yaw: 60.9, turn: 0.6, waist: [[-25.8, 10.8], [25, 15]] } },
    "hook-left": { level: { from: [-0.087, 0.781, 0.236], via: [0.05, 0.86, 0.531], to: [0.039, 1.099, 0.614], pitch0: 16.6, yaw0: 27.2, pitch: 43.8, yaw: -2.2, turn: 0.2, waist: [[6, 22.2], [30.3, 20.2]] } },
    plunge: { level: { from: [-0.371, 1.856, 0.256], to: [-0.198, 1.47, 0.722], pitch: -54.3, yaw: 13.8, waist: [[3.8, 2], [30, 20]] } },
    // (the finishing blow, crouched: from beside the right shoulder down and
    // in across the body to a point some 0.4 m ahead of the feet, the waist
    // turning and leaning into it; posed with the down blow's drop,
    // Crouch.BLOW_DROP, and the waist bent to that side (`side`, degrees at
    // each end), the point comes to 0.08 m above the floor, all the rig's
    // limits allow: SHORT_GIVE is the rest)
    "crouch-plunge": { level: { from: [-0.669, 1.077, 0.086], to: [-0.45, 0.78, 0.24], pitch: -48, yaw: 55, waist: [[-10, 13], [25, 30]], side: [0, 14] } },
  };
  // The reference arms along each path (as SPEAR_REF; tools/swing-keys.mjs
  // `dagger-refs`).
  const DAGGER_REF = {
    "stab": {
      "low": [
        [-21.3, 67.2, -54.5, 0, 47.3, -2.6],
        [-19.5, 60.2, -50.4, 14.1, 30.5, -0.3],
        [-20.4, 53.9, -44.4, 27.1, 15.5, 1.8],
        [-18.7, 46.3, -40.2, 35.1, 3.3, 4.4],
        [-14.5, 38.7, -37.6, 39, -6.8, 4.5],
        [-8.6, 32.3, -36.1, 40.5, -15.1, -1.5],
        [-1, 27.3, -35.3, 38.8, -21, -12.8],
        [6.8, 22.8, -32.5, 36.2, -26.6, -19.4],
        [15.2, 18.5, -28, 31.8, -32.2, -19],
        [24.6, 15.9, -23.4, 26, -37.2, -18.8],
        [35.1, 14.9, -19.3, 18.7, -41.9, -18.9],
      ],
      "level": [
        [3.7, 17.7, -33.9, 17.2, 3.1, -7.5],
        [4.2, 14.8, -31.6, 25.4, -6.6, -5.3],
        [5.8, 11.2, -29.3, 31.8, -15.9, -3.2],
        [8.4, 7.5, -27.1, 36.7, -24.6, -2.3],
        [11.8, 4.1, -25.3, 40.7, -33, -4.4],
        [15.8, 1.9, -24.1, 44.9, -41.7, -11.4],
        [24.3, -1.1, -22.5, 39.7, -44.5, -18.5],
        [33, -4.2, -19, 34.4, -48.2, -19.5],
        [43.6, -6.4, -15, 25.5, -49.9, -20],
        [56.1, -7.5, -10.6, 13.4, -50, -20],
        [70, -7.3, -6.5, 0, -50, -20],
      ],
      "mid": [
        [-30.9, -1.8, -59.1, 10.1, 39.1, -2.7],
        [-35.3, 2.7, -54.4, 40.9, 15.9, 1.8],
        [-35.5, 0.7, -50.8, 57.3, -0.7, 4.5],
        [-32.5, -3.6, -47.9, 67.8, -15, 3.9],
        [-26.3, -8.1, -45.1, 74.1, -27.6, -4.4],
        [-16.5, -11.9, -41.4, 75.9, -37.2, -19.9],
        [-5.7, -18.6, -34.6, 73.7, -46.4, -19.7],
        [9.1, -23.6, -25.8, 64.6, -50, -20],
        [26.5, -26.2, -15.6, 50.6, -50, -20],
        [44.6, -26, -5, 34.6, -50, -20],
        [64.1, -22.5, 4.8, 14.1, -48, -20],
      ],
      "high": [
        [6.5, -10.8, -47.9, 33.2, 4.6, -4.2],
        [7.9, -11.2, -45.6, 44.7, -7.4, -1.9],
        [11.1, -13, -43.2, 52.2, -17.7, -1.1],
        [16.1, -15, -40.9, 57.1, -26.8, -3.5],
        [22.9, -16.7, -38.6, 59.6, -34.3, -10.5],
        [31.3, -18.2, -36, 59.4, -40.2, -19.8],
        [40.2, -21.2, -31.5, 57, -45.8, -19.8],
        [50.6, -23.8, -26.3, 52, -49.8, -19.7],
        [63.4, -25.7, -20.4, 42, -50, -20],
        [77, -26.7, -13.9, 30.4, -50, -20],
        [92.7, -26.6, -6.9, 14.6, -47.7, -20],
      ],
    },
    "hook-right": {
      "level": [
        [45, 44.4, -43.3, 31.8, -42.5, 4.4],
        [36.6, 47.2, -36.1, 43.7, -48.3, 3.8],
        [27.5, 51.1, -31.6, 54.3, -46.8, 0],
        [18, 55.4, -27.9, 63.1, -40.9, -4.1],
        [8.2, 58.6, -23.4, 70.1, -33.9, -4.8],
        [-1.1, 59.6, -17.8, 75.5, -29.7, -1],
        [-8.1, 57.8, -11.7, 80.3, -31.5, 2.5],
        [-12.7, 54.5, -6.2, 84.8, -37.2, 4.2],
        [-16, 50.3, -1.8, 88.9, -42.7, 7.5],
        [-18.2, 45.5, 1.6, 92.7, -47.9, 12],
        [-17.3, 39.8, 3.6, 93.4, -50, 20],
      ],
    },
    "hook-left": {
      "level": [
        [30.4, -20.1, -18.9, 0, -15.6, 10.7],
        [36.7, -19.9, -7.9, 0, -3.7, 1.8],
        [39.9, -19.9, 0.4, 3.5, 7.3, -1.2],
        [45, -19.5, 3.8, 6.4, 0.3, -2],
        [49.7, -18.4, 6.4, 9.4, -6.4, -5.2],
        [53.7, -16.3, 7.7, 12.3, -12.4, -12.7],
        [59.6, -13.4, 9.4, 10.9, -15.6, -20],
        [65.3, -10.8, 12.3, 10, -19.7, -20],
        [70.4, -7.7, 14.7, 9.7, -24, -20],
        [75, -4.3, 16.5, 9.9, -28.5, -20],
        [79.2, -0.7, 17.9, 10.9, -33.3, -20],
      ],
    },
    "plunge": {
      "level": [
        [-12.5, 150, -15.8, 15, 7.6, 0.5],
        [-7, 150, -16.9, 31.1, -6.2, 11.3],
        [-4.2, 150, -19.1, 42.1, -17.4, 12.3],
        [-3.7, 150, -21.3, 49.6, -27.2, 7.7],
        [-5.4, 149, -22.2, 53.5, -35.5, 3.9],
        [-8.7, 146.5, -21.6, 54.4, -42.3, 3],
        [-13.6, 144.7, -21.1, 53.1, -47.6, -4.4],
        [-20.2, 143.7, -20.8, 48.6, -50, -18.8],
        [-29.5, 139.7, -15.8, 38.8, -50, -20],
        [-40.8, 135.8, -8.1, 27.4, -49.9, -20],
        [-57.7, 133.3, 4.6, 9.4, -46.1, -20],
      ],
    },
    "crouch-plunge": {
      "level": [ // the palm misses at most 47 mm, the point 17
        [7.2, 56.9, -60, 22.5, -33.2, 18.9],
        [6.9, 55, -60, 21.1, -34.1, 15.3],
        [5.7, 52.6, -57.7, 20.6, -36, 11.2],
        [4.5, 49.8, -54.5, 20.3, -38.7, 7.5],
        [4.2, 46.4, -51.4, 18.8, -40.7, 4.5],
        [5.4, 42.8, -49.4, 16.1, -42.3, 1],
        [7.4, 38.8, -47.5, 12.5, -43.5, -2.6],
        [10.5, 34.8, -46.3, 7.8, -44.4, -6.5],
        [13.9, 31.1, -45, 3.4, -45.8, -10.6],
        [17.3, 28.1, -43.9, 0, -47.9, -15],
        [19.1, 26.9, -42.3, 0, -50, -19.1],
      ],
    },
  };

  const DAGGER_VARIANTS = {
    "stab": { family: "stab", start: { light: 0.2, heavy: 0.1 }, full: 0, drop: 0 },
    "lunge": { family: "stab", start: { light: 0.05, heavy: 0 }, full: 0, drop: 0 },
    "draw-stab": { family: "stab", start: { light: 0.45, heavy: 0.35 }, full: 0.25, drop: 0 },
    "hook-stab-right": { family: "hook-right", start: { light: 0.3, heavy: 0.25 }, full: 0.2, drop: 0, aim: 6 },
    "hook-stab-left": { family: "hook-left", start: { light: 0.1, heavy: 0.05 }, full: 0.05, drop: 0, aim: 6 },
    "plunge": { family: "plunge", start: { light: 0.15, heavy: 0.05 }, full: 0.05, drop: 0, aim: 4 },
    "crouch-plunge": { family: "crouch-plunge", start: { light: 0.15, heavy: 0.05 }, full: 0.05, drop: 0, aim: 4 },
  };

  // How far beyond a dagger's or an ice pick's point (m) its crouched plunge
  // is taken to meet the floor (`floorGive`): what the crouched body's
  // joints leave it short of the ground.
  const SHORT_GIVE = 0.15;
  const floorGive = (swing) => (swing && swing.style === "dagger" && swing.variant === "crouch-plunge" ? SHORT_GIVE : 0);
  const DAGGER_AHEAD = 0.65; // metres: where the dagger's aim line is judged
  // The fists (style "fists": the gloves, both hands, no weapon held): a
  // light attack is the LEFT fist's, a heavy one the RIGHT's. `jab` (light)
  // and `cross` (heavy) standing, `straight` moving forward,
  // `lunging-straight` after a dash, a hook strafing either way (`hook-left`
  // thrown by the left fist, a light one; `hook-right` by the right, a
  // heavy one), `hammer` in the air (a downward hammer fist). Keyed as the
  // stabs are, in the RIGHT arm's joints (six keys from -ARM_SPAN to
  // ARM_SPAN, aimed at the fists' spot, `fistAim`): three paths,
  // `straight`, `hook` (the fist sweeping inward across the body from its
  // own side), `hammer`. The left arm throws the same paths
  // mirrored: the rig's mirror sign ("S", rig.js) makes the same joint
  // values on the left arm the mirror image of the right's, about the
  // body's centre plane, which holds the aimed spot; so a left punch is the
  // right arm's solution for the mirrored punch (its waist twist negated)
  // written into the left arm's joints, and nothing of the arm's solving
  // is duplicated. The other arm keeps the guard (FIST_GUARD, both arms the
  // same values: mirrored), fists curled (FIST_CURL), the waist turned a
  // little (FIST_GUARD_TWIST: the left shoulder forward). Found with an IK
  // design along each path and checked by tools/swing-keys.mjs against the
  // fists' figures in swing-metrics.mjs.
  const FIST_KEYS = {
    "straight": [
      [24.6, 72.4, -56.4, 129, 41.7, -3.3],
      [38.1, 41.5, -48.2, 90.3, 42, -13.1],
      [45, 30.5, -53.5, 80.8, 45.8, -2.3],
      [60.5, 11.9, -53, 51, 45.4, -14.4],
      [69.3, 3.2, -54.9, 27.8, 33.9, 11.1],
      [78.7, -2.1, -49.6, 6.8, 21.2, -3.7],
    ],
    "hook": [
      [7.7, -4.9, 20.5, 106.7, 27.5, 1],
      [33.7, -8.1, 10.9, 87.1, -4.7, 3.3],
      [52.8, -11.9, 7.7, 66.4, -25.3, 7],
      [66.2, -19.6, 8.1, 43.3, -21.5, 8.4],
      [71, -26.7, -2.8, 28.2, -14.5, 8.4],
      [67.8, -27, -57, 25, -7.2, 4],
    ],
    "hammer": [
      [78.9, -18.3, -31.4, 71.7, -14, 3.3],
      [83.8, -15.4, -36.7, 45.8, -16.7, 4.4],
      [81.7, -15.4, -35.6, 34.4, -15.2, 5.6],
      [73.6, -15.3, -30.8, 28.7, -14.2, 6],
      [59.8, -14.9, -23.6, 31.3, -15.1, 5.9],
      [42.3, -14.9, -22.9, 37.4, -16.9, 4.9],
    ],
  };
  // each path's waist [twist, lean] keys, for the RIGHT fist (negated
  // twist for the left)
  // (small: the guarding fist's shoulder moves with the waist, and the
  // guard holds within 0.12 m in the body's frame: swing-metrics FIST_LIMITS)
  const FIST_WAIST = {
    "straight": [[-8, 3], [2, 6], [12, 8]],
    "hook": [[-14, 3], [0, 4], [12, 4]],
    "hammer": [[0, -3], [4, 6], [8, 10]],
  };
  const FIST_GUARD = [30.5, -17.3, -33.7, 119.3, -19.7, 1.5];
  const FIST_GUARD_TWIST = -8, FIST_CURL = 90, LUNGE_LEAN = 3;
  const FIST_VARIANTS = ["jab", "cross", "straight", "lunging-straight", "hook-left", "hook-right", "hammer"];
  // The aimed spot, metres ahead of the body's centre: where the knuckles
  // are at the middle of a straight punch (about the arm's reach, the
  // shoulder brought forward by the waist).
  const FIST_SPOT = 0.62;
  // The hand that throws a `kind` punch, and the path (of FIST_KEYS) a
  // variant thrown with it takes. With both hands grasping (or `grasp`, {
  // left, right }, not given) a light punch is the left fist's and a heavy
  // the right's; with one grasping hand, both kinds are that hand's.
  function fistHand(kind, grasp) {
    if (grasp && !!grasp.left !== !!grasp.right) return grasp.left ? "left" : "right";
    return kind === "heavy" ? "right" : "left";
  }
  // The variant's name for the other side: a swing made in the left hand is
  // its right-handed twin (the same kind, this variant) mirrored about the
  // body's centre plane, so a sweep (right to left) is the twin backhand's
  // mirror. Only names with a side in them change.
  const MIRRORED = { sweep: "backhand", backhand: "sweep", "low-sweep": "low-backhand", "low-backhand": "low-sweep", "hook-stab-right": "hook-stab-left", "hook-stab-left": "hook-stab-right", "jab-right": "jab-left", "jab-left": "jab-right" };
  const mirrorVariant = (variant) => (Object.prototype.hasOwnProperty.call(MIRRORED, variant) ? MIRRORED[variant] : variant);
  function fistPath(kind, variant) {
    if (variant === "hammer") return "hammer";
    if (variant === "hook-left" || variant === "hook-right") return "hook";
    return "straight";
  }
  const FIST_SPANS = { light: {}, heavy: {} };
  for (const kind of ["light", "heavy"]) {
    for (const v of FIST_VARIANTS) {
      const w = FIST_WAIST[fistPath(kind, v)].map(([t, l]) => [t, l + (v === "lunging-straight" ? LUNGE_LEAN : 0)]);
      FIST_SPANS[kind][v] = { ...KEYED(w)[kind] };
    }
  }

  // The shields (style "shield", stage 3D-3: a row with a plate, in either
  // hand): two swings, keyed as the sword's slashes are (the RIGHT arm's
  // shoulder flex, abd, twist, elbow, wrist flex, dev, degrees, at six
  // evenly spaced σ from -ARM_SPAN to ARM_SPAN; the left hand throws them
  // mirrored, `apply`). `shove` (the hand's light): the plate driven
  // straight out, face first, from before the chest; `rim` (its heavy):
  // the plate turned edge-on at the shield arm's side, its tip end swung
  // forward and down. Neither turns the waist (the other hand's weapon
  // stays where it is) nor follows the aim: the shield strikes where the
  // arm puts it (short in reach, blunt by its row). Found by search
  // against test/attack.test.mjs's figures (tools/swing-keys.mjs `check`
  // prints them: the plate's middle and normal for the shove, its tip end
  // for the rim, every joint inside its limits, the tip's step per frame).
  const SHIELD_KEYS = {
    shove: [
      [-20.8, 7.1, -56.8, 118.4, -15.5, -12.3],
      [-9.7, 0.1, -55.5, 99, -9.5, -12.6],
      [8.2, -4.7, -53.4, 74.3, -14, -14.9],
      [30.2, -7.1, -53.6, 43.4, -13.9, -16.3],
      [46.3, -9.4, -53.1, 18.1, 1.6, -17],
      [39, -8.4, -53.3, 4, 22.7, -17],
    ],
    rim: [
      [57.5, 37.7, 5.6, 116.5, -9.7, -15],
      [52.2, 24.6, 10.3, 108.9, -28.5, -17],
      [37.9, 0.8, 10.8, 95.9, -18.4, -8.8],
      [12, -9.4, 9.6, 80.8, -12.9, -6],
      [5.3, -11.8, 9.7, 68.2, -20.8, -10.4],
      [-3.8, -2.9, 20.3, 75, -16, -17],
    ],
    // `rim-down` (its heavy crouched, the finishing blow): the plate edge-on,
    // raised high at the shield arm's side and driven straight down, its
    // lower rim first, to the floor some 0.35 m ahead (the body sunk into it,
    // Crouch.BLOW_DROP: the rim 0.12 m above the floor). Found by a (1+1)-ES
    // from the rim's keys against: the low rim's lowest, its travel down
    // (0.36 m) and how little it moves across (0.2 m), the travel within 25°
    // of the plate's plane, the plate clear of the torso, every joint inside
    // its limits, the tip's step per frame under 0.07 m.
    "rim-down": [
      [1.4, 12.1, 13.6, 145, -14.4, 16.2],
      [1.8, -4, 12.3, 115.4, 1.5, 3.9],
      [-13, -11.1, 10.9, 84.2, 17.4, -8.2],
      [-28, -15.2, 14.7, 51.1, 33.6, -16.2],
      [16, -9.1, 20.4, 17.7, 50, -20],
      [65.2, -2.9, 26.4, 32.7, 48, -19.7],
    ],
  };
  // (the finishing blow) a long plate (the kite: an end more than
  // LONG_PLATE from its hold) drives its point down by its own keys, found
  // by the same search, so its long end stops 0.03 m above the floor (the
  // shields' keys would put it through)
  const LONG_PLATE = 500; // mm
  const SHIELD_KEYS_LONG = {
    "rim-down": [
      [-28.3, 17.4, -3.4, 145, 33.8, 8.7],
      [-17.1, 9.7, 6.5, 128.3, 34.3, 4.5],
      [-6.1, 2, 16.4, 111.5, 34.7, 0.5],
      [5, -5.9, 24.5, 93.2, 35.2, -3.3],
      [16.1, -15.5, 31.9, 74.4, 35.8, -7],
      [27.1, -25, 39.3, 55.2, 36.4, -10.6],
    ],
  };
  // (stage 3D-3b) a plate held at its middle (the buckler: its hold at its
  // outline's middle, `heldAtMiddle`): its own shove and rim, the same
  // swings for a plate whose middle is the palm, found by the same search
  // against the same figures; carried, raised, crouched, walking and paired
  // it keeps the shields' keys
  const SHIELD_KEYS_MIDDLE = {
    shove: [
      [-26.5, 9.7, -44.9, 115.1, -12.1, -11.2],
      [-8.2, -0.2, -50.1, 91.8, -8.1, -13.6],
      [10.7, -6, -51.2, 68.1, -4.4, -16],
      [28.7, -7.3, -51.5, 44.9, 0.2, -17],
      [42.5, -5.8, -51.8, 23.6, 3.5, -16.5],
      [50.1, -1.8, -53.1, 5.3, 5.5, -15.9],
    ],
    rim: [
      [67.1, 37.6, 5.4, 113.3, -12.2, -8.3],
      [48, 20.3, 7.5, 103.4, -13.4, -9.3],
      [31.4, 7, 7.9, 94.6, -14.1, -8.6],
      [16.8, -0.7, 9.5, 86.4, -16.4, -8.3],
      [4.2, -5.2, 11.4, 79.1, -21.4, -11.3],
      [-5.7, -7.2, 15.5, 74.3, -25.4, -16.3],
    ],
    // (the finishing blow, as the shields' `rim-down`: the buckler is small,
    // so its rim gets only to 0.24 m above the floor)
    "rim-down": [
      [35.4, 23.1, 22.4, 144.1, 24.6, -0.6],
      [7, -28.9, 5, 130.9, 5.7, -4.3],
      [-20.7, -27.9, 0.4, 100.7, 16.5, -8.2],
      [-20.1, -15.9, -2.1, 55.8, 29.4, -12],
      [21.6, -11.3, 22.5, 6.4, 49.2, -18.3],
      [65.3, -12.2, 60, 16.5, 50, -9.6],
    ],
  };
  // whether plate `p` (plateOf's) is held at its middle: its row names a
  // hold (a row with none is not, whatever plateOf's [0, 0] stand-in says:
  // it swings the ordinary shield keys), within 1 mm of the mean of its
  // outline's points
  const heldAtMiddle = (p) => {
    if (!p || !p.holdGiven) return false;
    const n = p.outline.length, a = p.outline.reduce((x, q) => x + q[0], 0) / n, l = p.outline.reduce((x, q) => x + q[1], 0) / n;
    return Math.hypot(p.hold[0] - a, p.hold[1] - l) <= 1;
  };
  const SHIELD_VARIANTS = ["shove", "rim", "rim-down"];
  // whether plate `p` (plateOf's) reaches more than LONG_PLATE from its hold
  const plateLong = (p) => !!p && p.outline.some((q) => Math.hypot(q[0] - p.hold[0], q[1] - p.hold[1]) > LONG_PLATE);
  const SHIELD_SPANS = { light: {}, heavy: {} };
  for (const kind of ["light", "heavy"]) for (const v of SHIELD_VARIANTS) SHIELD_SPANS[kind][v] = { a: [-1, 1], w: [-1, 1], waist: [[0, 0], [0, 0], [0, 0]] };

  // Each style's keyed paths, spans and which of its variants are stabs.
  const STYLES = {
    blade: { keys: ARM_KEYS, spans: SPANS, stabs: STABS },
    blade2: { keys: ARM_KEYS_2H, spans: SPANS_2H, stabs: STABS },
    spear: { keys: SPEAR_VARIANTS, spans: { light: {}, heavy: {} }, stabs: { has: (v) => Object.prototype.hasOwnProperty.call(SPEAR_VARIANTS, v) } },
    spear1: { keys: SPEAR_VARIANTS, spans: { light: {}, heavy: {} }, stabs: { has: (v) => Object.prototype.hasOwnProperty.call(SPEAR_VARIANTS, v) } },
    dagger: { keys: DAGGER_VARIANTS, spans: { light: {}, heavy: {} }, stabs: { has: (v) => Object.prototype.hasOwnProperty.call(DAGGER_VARIANTS, v) } },
    fists: { keys: null, spans: FIST_SPANS, stabs: { has: (v) => FIST_VARIANTS.includes(v) } },
    shield: { keys: SHIELD_KEYS, spans: SHIELD_SPANS, stabs: new Set() },
  };
  const styleOf = (swing) => (swing && STYLES[swing.style]) || STYLES.blade;
  const keysOf = (swing) => {
    if (swing.style === "fists") return FIST_VARIANTS.includes(swing.variant) ? FIST_KEYS[fistPath(swing.kind, swing.variant)] : null;
    const k = swing.style === "shield" && swing.plateMiddle ? SHIELD_KEYS_MIDDLE : swing.style === "shield" && swing.plateLong && Object.prototype.hasOwnProperty.call(SHIELD_KEYS_LONG, swing.variant) ? SHIELD_KEYS_LONG : styleOf(swing).keys;
    return Object.prototype.hasOwnProperty.call(k, swing.variant) ? k[swing.variant] : null;
  };
  const isStab = (swing) => styleOf(swing).stabs.has(swing.variant);
  // whether the swing's variant is one there is: a keyed path, or the
  // sword's chop
  const known = (swing) => !!keysOf(swing) || ((swing.variant === "chop" || swing.variant === "slam") && styleOf(swing) === STYLES.blade) || isStomp(swing) || isGround(swing);
  const isStomp = (swing) => !!swing && swing.style === "fists" && swing.variant === "stomp";
  // of a heavy windup, when it is drawn back (`via`); of its recovery, how
  // long it follows through
  const DRAW_AT = 0.55, FOLLOW_FOR = 0.35;
  // A swing's span: SPANS's, with its follow-through scaled by the swing's
  // `followScale` (`wield`: longer for a blunt weapon) when it has one; the
  // SPANS objects themselves never change.
  // How far toward its down keys a two-handed blade's swing is posed: 0
  // aimed level or up, 1 at the lowest height there is to aim at.
  const downOf = (swing) => (swing.style === "blade2" && Object.prototype.hasOwnProperty.call(DOWN_KEYS_2H, swing.variant) ? clamp01((SLASH_LEVEL - aimedHeight(swing)) / (SLASH_LEVEL - SLASH_LOW)) : 0);
  // its span with the waist's keys blended as the arm's are
  function downSpan(swing, span) {
    const k = span ? downOf(swing) : 0;
    if (!(k > 0)) return span;
    const low = DOWN_WAIST_2H[swing.variant], waist = span.waist.map((w, i) => [lerp(w[0], low[i][0], k), lerp(w[1], low[i][1], k)]);
    return { ...span, waist };
  }
  const spanOf = (swing) => {
    const spans = styleOf(swing).spans, kind = swing.kind in spans ? swing.kind : "light";
    const span = downSpan(swing, spans[kind][swing.variant] || null), k = swing.followScale;
    if (!(span && span.follow && Number.isFinite(k) && k !== 1)) return span;
    // made once per span and scale (not per frame)
    let by = SCALED.get(span);
    if (!by) SCALED.set(span, (by = new Map()));
    let out = by.get(k);
    if (!out) by.set(k, (out = { ...span, follow: span.follow * k }));
    return out;
  };
  const SCALED = new Map();

  // A heavy blunt blow carries further: the follow-through of a swing with
  // a weapon whose last zone (its head) is blunt is this much longer.
  const BLUNT_FOLLOW = 1.3;
  // The swing `swing` made to be swung with the weapon row `weapon` (the
  // `arms` row, with its zones; a row without zones: its own contact): its
  // follow-through scaled for a blunt head. In place; returns it. Every
  // one-handed weapon swings the sword's keyed swings and variants, with
  // its own stage times (its attack row, given to `start`) and its own
  // grip and length (`blade`); the carried pose is the same guard.
  // `opts` ({ hand, grasp }, optional): the hand that holds the weapon,
  // "left" or "right" (the right when not given; the two-handed spear is
  // always the right's: it is not mirrored), set as `swing.hand`; for the
  // fists the punching fist is `fistHand(kind, opts.grasp)`. `opts.grip`
  // (1 or 2, the hands on it; absent: as without it): a sword, mace or
  // morning star in two hands swings the two-handed swings (style
  // "blade2": ARM_KEYS_2H, the right hand upper, never mirrored; a blunt
  // head's follow-through as long as in one hand) from the two-handed
  // guard (CARRIES.blade2). The spear in one hand (style "spear1": the
  // `spear-1h` row, or the spear's own row with grip 1; its lever is the
  // row's `length_mm`, so give it the `spear-1h` row) thrusts with the one
  // arm (SPEAR1_PATHS) in either hand, mirrored in the left.
  // `opts.paired` (one of two items held, 3D-1): the swing starts from and
  // ends in the side carry (`carryOf`'s "side") where its weapon has one.
  // `opts.oneArm` (a bare punch with the other hand holding something:
  // Weapons.swingFor's): the punching fist is `opts.hand`'s and the punch
  // poses that arm only (`swing.oneArm`); absent, the fists as before.
  function wield(swing, weapon, opts) {
    if (!swing) return swing;
    const zones = zonesOf(weapon), head = zones[zones.length - 1], grip = opts ? opts.grip : undefined;
    swing.followScale = head && head.contact === "blunt" ? BLUNT_FOLLOW : 1;
    const st = style(weapon, grip);
    swing.style = st === "spear" || st === "spear1" || st === "fists" || st === "dagger" || st === "blade2" || st === "shield" ? st : "blade";
    swing.carry = carryOf(weapon, grip, !!(opts && opts.paired));
    if (swing.style === "spear" || swing.style === "spear1") swing.strokeLever = spearLength(weapon);
    // (a plate held at its middle swings its own keys: SHIELD_KEYS_MIDDLE)
    if (swing.style === "shield") swing.plateMiddle = heldAtMiddle(plateOf(weapon));
    // (and a long one drives its point down by its own: SHIELD_KEYS_LONG)
    if (swing.style === "shield") swing.plateLong = plateLong(plateOf(weapon));
    // (the spear's two-handed row held in one hand: its lever is the
    // two-handed hold's; the one-handed shape row (`rowFor`) is what to give)
    if (swing.style === "spear1" && Number(weapon && weapon.hands) >= 2) {
      if (!warnedSpear1) { warnedSpear1 = true; console.warn("Attack.wield: the spear in one hand was given its two-handed row; use its one-handed shape row (Attack.rowFor)"); }
      swing.strokeLever = SPEAR1_LENGTH;
    }
    if (swing.style === "dagger") { swing.strokeLever = daggerLever(weapon); swing.followScale = 1; }
    swing.hand = swing.style !== "spear" && swing.style !== "blade2" && opts && opts.hand === "left" ? "left" : "right";
    if (swing.style === "fists") {
      // the punching fist's straight: the right's a cross, the left's a jab
      // (a bare punch beside a held item, `opts.oneArm`: the fist of the
      // hand whose button was pressed, `opts.hand`, one arm only: `fists`)
      swing.hand = opts && opts.oneArm ? (opts.hand === "left" ? "left" : "right") : fistHand(swing.kind, opts && opts.grasp);
      if (opts && opts.oneArm) swing.oneArm = true;
      if (swing.variant === "jab" && swing.hand === "right") swing.variant = "cross";
      else if (swing.variant === "cross" && swing.hand === "left") swing.variant = "jab";
      // a hook is the kind's fist's: hook-left the left's, hook-right the right's
      if (swing.variant === "hook-left" || swing.variant === "hook-right") swing.variant = swing.hand === "left" ? "hook-left" : "hook-right";
      // (fix-ups, call 2: the stomp's foot is the kind's, a light the left
      // and a heavy the right, whatever the hands grasp)
      if (swing.variant === "stomp") swing.hand = swing.kind === "heavy" ? "right" : "left";
      swing.aimDist = FIST_SPOT;
      swing.followScale = 1;
    }
    return swing;
  }
  let warnedSpear1 = false;
  // The row to give `wield`, `blade` and the rest for weapon `id` held with
  // `grip` hands, from the arms' `weapons` table: the weapon's shape row for
  // that grip (`<id>-<grip>h`, the spear's `spear-1h`) when it has one, else
  // its own row (as the server's naming rule has it).
  function rowFor(weapons, id, grip) {
    if (!weapons) return null;
    const shape = Number.isFinite(grip) ? weapons[`${id}-${grip}h`] : null;
    return shape || weapons[id] || null;
  }
  const zonesOf = (weapon) => (weapon && Array.isArray(weapon.zones) && weapon.zones.length ? weapon.zones : weapon ? [weapon] : []);
  // The weapon row's family of swings: "shield" (a row with a plate,
  // `plateOf`: stage 3D-3), "spear" (two hands and a pointed
  // last zone), "fists" (a soft zone: the gloves), "dagger" (a single
  // pointed edged zone, the weapon under SHORT_MM long: stabs), else
  // "blade" (the sword's swings: the sword, the mace, the morning star).
  // With `grip` (1 or 2, the hands on it): the spear's shape held in one
  // hand (its `spear-1h` row, or its own row asked with grip 1) is
  // "spear1"; a "blade" in two hands is "blade2". The dagger, gloves and
  // fist ignore the grip; `grip` absent answers as without it (but for
  // the one-handed spear row, always "spear1"; and a blade made for two
  // hands, `hands` 2, answers as in its own grip: "blade2").
  // The second row's weapons are all blades: the two-handed ones (the
  // zweihander, pointed but edged, not a spear; the executioner's sword;
  // the sledgehammer) "blade2", the katana in two hands "blade2" though
  // pointed, the rest "blade" (the rapier's point is edged, the dagger's
  // kind: not "spear1").
  function style(weapon, grip) {
    if (plateOf(weapon)) return "shield";
    const zones = zonesOf(weapon), last = zones[zones.length - 1];
    if (zones.some((z) => z.soft)) return "fists";
    const len = weapon ? Number(weapon.length_mm ?? weapon.blade_mm) : NaN;
    // (weapons, batch 2) a short point, edged or piercing (the ice pick),
    // is the dagger's; a pick head is no spear's point (the pickaxe: a
    // hafted head, "blade2")
    if (isShortPoint(weapon)) return "dagger";
    const spearPoint = !!last && last.pointed && last.contact === "piercing" && !isPick(last);
    if (weapon && weapon.hands === 2 && spearPoint) return grip === 1 ? "spear1" : "spear";
    if (weapon && Number(weapon.hands) === 1 && spearPoint) return grip === 2 ? "spear" : "spear1";
    const g = grip === 1 || grip === 2 ? grip : weapon && Number(weapon.hands) === 2 ? 2 : grip;
    return g === 2 ? "blade2" : "blade";
  }
  // The weapon row's carried pose (see CARRIES): the spear's (in one hand,
  // "spear1": SPEAR1_GUARD), a short weapon's (under SHORT_MM long), else
  // the blade's guard; with `grip` 2 a blade's is the two-handed guard
  // ("blade2"). With `paired` (the other hand holds another item: one of
  // two carried) a "blade" or "short" weapon is carried low at its side
  // ("side"); `paired` false or absent answers as without it. A shield
  // (style "shield") is carried as a shield, paired or not ("shield").
  const SHORT_MM = 400;
  // (weapons, batch 2; the server's schema `Zone::is_pick` and
  // `Weapon::is_short_point`) a pick head: a pointed, piercing zone with a
  // spike, its point across the haft, driven by the swing; a short point:
  // one pointed zone, edged or piercing, under SHORT_MM long (the dagger,
  // the ice pick)
  const isPick = (z) => !!z && !!z.pointed && z.contact === "piercing" && Number(z.spikes) > 0;
  function isShortPoint(weapon) {
    const zones = zonesOf(weapon), z = zones[0], len = weapon ? Number(weapon.length_mm ?? weapon.blade_mm) : NaN;
    return zones.length === 1 && !!z && !!z.pointed && (z.contact === "edged" || z.contact === "piercing") && len > 0 && len < SHORT_MM;
  }
  function carryOf(weapon, grip, paired) {
    const st = style(weapon, grip === 2 || grip === 1 ? grip : undefined);
    if (st === "shield") return "shield";
    if (st === "blade2") return "blade2";
    if (st === "spear" || st === "spear1") return st;
    if (st === "fists") return "fists"; // (no weapon carried: the fists' guard is theirs to define)
    if (paired) return "side";
    const len = weapon ? Number(weapon.length_mm ?? weapon.blade_mm) : NaN;
    return len > 0 && len < SHORT_MM ? "short" : "blade";
  }

  // The swing for a click, from the movement input and state then: `fwd`,
  // `side` (-1..1, + right), `ground`, and `boost`: true or 0 during a boost
  // dash, else the ms since it ended (null, or anything over LUNGE_WINDOW,
  // for none; from movement.js state: `s.boost ? 0 : s.t - s.boostAt -
  // C.BOOST_MS`).
  // Strafing (alone or on a diagonal) sweeps, right to left when moving
  // right, a backhand when moving left; moving forward stabs, backing off
  // chops straight down; standing is the diagonal slash. With `style` "spear" or "spear1" (from `style`: the
  // spear in two hands or in one): in the air the plunge, after a dash the
  // lunge, strafing a jab to that side, backing off the draw-thrust, else
  // (standing, moving forward) the thrust.
  // With `style` "fists": in the air the hammer, after a dash the lunging
  // straight, strafing either way a hook (the kind's fist's), moving forward the
  // straight, else the jab (a heavy one is the cross: `wield`).
  // With `style` "dagger": in the air the plunge, after a dash the lunge,
  // strafing a hook-stab from that side, backing off the draw-stab, else
  // (standing, moving forward) the stab.
  // With `style` "blade2" (a blade in two hands) and `kind` (the attack's,
  // "light" or "heavy"; absent: the blade's answer): the blade's, but a
  // grounded heavy that neither strafes nor lunges is the cleave.
  // With `style` "shield" (a row with a plate): the shove for a light, the
  // rim blow for a heavy, whatever the movement.
  // Crouched on the ground (`move.crouch`), the finishing blow, thrown down
  // at the floor ahead (DOWN_VARIANTS): a blade's `slam`, the dagger's and
  // the spear's `crouch-plunge`, a shield's heavy `rim-down` (its light
  // still the shove); the fists' (the gloves, bare hands) `stomp`, a leg's
  // blow. Strafing crouched, a blade cuts low at the legs from that side
  // (`low-sweep`, `low-backhand`) and a dagger or spear strikes as standing;
  // so does a light one moving forward (the stab, the thrust).
  // (the readout and bodies, slice 2) Down on the ground (`move.down`),
  // every weapon's blow is the ground blow, `ground` (GROUND_KEYS).
  function variant(move, style, kind) {
    if (move.down) return GROUND;
    if (move.crouch && move.ground !== false) {
      if (style === "shield" && kind === "heavy") return "rim-down";
      if (style !== "shield" && style !== "fists") {
        // strafing, a low blow to that side; a light one moving forward, the
        // standing thrust from down there; every other, down at the floor
        const thrusts = style === "dagger" || style === "spear" || style === "spear1";
        const side = Math.abs(move.side) >= 0.5 && Math.abs(move.side) >= Math.abs(move.fwd);
        const thrust = !side && kind !== "heavy" && move.fwd > 0.5;
        if (thrusts && !side && !thrust) return "crouch-plunge";
        if (!thrusts && side) return move.side > 0 ? "low-sweep" : "low-backhand";
        if (!thrusts && !thrust) return "slam";
      }
    }
    if (style === "shield") return kind === "heavy" ? "rim" : "shove";
    if (style === "fists") {
      if (!move.ground) return "hammer";
      if (move.crouch) return "stomp";
      const b = move.boost;
      if (b === true || (typeof b === "number" && b >= 0 && b <= LUNGE_WINDOW)) return "lunging-straight";
      // (either way: the kind's fist hooks inward from its own side, `wield`)
      if (Math.abs(move.side) >= 0.5 && Math.abs(move.side) >= Math.abs(move.fwd)) return "hook-left";
      if (move.fwd > 0.5) return "straight";
      return "jab";
    }
    if (style === "dagger") {
      if (!move.ground) return "plunge";
      const b = move.boost;
      if (b === true || (typeof b === "number" && b >= 0 && b <= LUNGE_WINDOW)) return "lunge";
      if (Math.abs(move.side) >= 0.5 && Math.abs(move.side) >= Math.abs(move.fwd)) return move.side > 0 ? "hook-stab-right" : "hook-stab-left";
      if (move.fwd < -0.5) return "draw-stab";
      return "stab";
    }
    if (style === "spear" || style === "spear1") {
      if (!move.ground) return "plunge";
      const b = move.boost;
      if (b === true || (typeof b === "number" && b >= 0 && b <= LUNGE_WINDOW)) return "lunge";
      if (Math.abs(move.side) >= 0.5 && Math.abs(move.side) >= Math.abs(move.fwd)) return move.side > 0 ? "jab-right" : "jab-left";
      if (move.fwd < -0.5) return "draw-thrust";
      return "thrust";
    }
    if (!move.ground) return "chop";
    const b = move.boost;
    if (b === true || (typeof b === "number" && b >= 0 && b <= LUNGE_WINDOW)) return "lunge";
    // strafing (alone or on a diagonal), a level cut from that side
    if (move.side >= 0.5) return "sweep";
    if (move.side <= -0.5) return "backhand";
    if (style === "blade2" && kind === "heavy") return "cleave";
    if (move.fwd > 0.5) return "stab";
    if (move.fwd < -0.5) return "chop"; // (backing off: straight down)
    return "slash";
  }

  // A swing begun at `t` (ms) with the attack row `def` from `arms`, aimed
  // with `aim` = { pitch } (radians, + up; the camera pitch at the click;
  // missing means level). Nothing is started: the object is all there is,
  // so a swing that has not begun can be made just to ask `path` where it
  // would go. `stoppedAt` (0..1 of the active stage, or null) is set by
  // whoever finds the blade stopped: the active stage then holds there until
  // it would have ended, and the recovery starts from that pose.
  // With `hold` = { chargeMs, quicken } the swing's button is down: it is
  // `held` until `release` (or `follow`) lets it go, and charges as it holds
  // past its windup (`holdMs` how long it held, `charge` 0..1, once let go).
  function start(def, kind, variant, t, aim, hold) {
    const pitch = aim && Number.isFinite(aim.pitch) ? aim.pitch : 0;
    // (the feet's height above the floor, when given: the hammer's aim)
    const carried = aim && Number.isFinite(aim.height) ? { pitch, height: Math.max(0, aim.height) } : { pitch };
    const active = Math.max(1, def.active_ms);
    return {
      kind, variant, t0: t, stoppedAt: null, aim: carried,
      windup: Math.max(1, def.windup_ms), active, recover: Math.max(1, def.recover_ms),
      held: !!hold, holdMs: 0, charge: 0, baseActive: active,
      chargeMs: hold ? Math.max(1, hold.chargeMs) : 1, quicken: hold ? clamp(hold.quicken, 0, 0.9) : 0,
    };
  }

  // Lets a held swing go at `t` (in place; returns it): it held for as long
  // as it was past its windup (none if it was not), its charge is that over
  // `chargeMs` (at most 1), and its active stage is shorter by `quicken` ×
  // the charge. A swing not held is left as it is.
  function release(swing, t) {
    if (!swing.held) return swing;
    swing.held = false;
    swing.holdMs = Math.max(0, t - swing.t0 - swing.windup);
    swing.charge = clamp01(swing.holdMs / swing.chargeMs);
    swing.active = Math.max(1, swing.baseActive * (1 - swing.quicken * swing.charge));
    return swing;
  }

  // The swing's charge (0..1) at `t`: rising over `chargeMs` from the end of
  // its windup while held; once let go, what it was then.
  function charge(swing, t) {
    if (!swing.held) return swing.charge || 0;
    return clamp01((t - swing.t0 - swing.windup) / swing.chargeMs);
  }

  // What becomes of a swing at `t` with its button `input` = { down (still
  // held), cancel (the hold was cancelled: reset, focus or the pointer lock
  // lost, the panel opened), pitch (the camera's) }: a held swing aims with
  // the camera; let go, it is released; cancelled, it ends unstruck (null:
  // the carried pose). A swing not held is the player's and goes on as it is.
  function follow(swing, input, t) {
    if (!swing || !swing.held) return swing;
    if (input.cancel) return null;
    if (!input.down) return release(swing, t);
    if (Number.isFinite(input.pitch)) swing.aim.pitch = input.pitch;
    if (Number.isFinite(input.height)) swing.aim.height = Math.max(0, input.height);
    return swing;
  }

  // The swing as it would be let go at `t`: a released copy of a held swing
  // (the swing itself untouched), else the swing; what the reticle asks
  // `path` about.
  const asReleased = (swing, t) => (swing.held ? release({ ...swing, aim: { ...swing.aim } }, t) : swing);

  // Whether a press made at `t` while `swing` runs is kept for when it ends
  // (an early press): only while it is let go and in its active stage or
  // recovery; any other press while a swing runs is dropped.
  function keeps(swing, t) {
    if (swing.held) return false;
    const stage = phase(swing, t).stage;
    return stage === "active" || stage === "recover";
  }

  // One frame of the player's swing at `t`. `now` = { swing (the running
  // swing, or null), early (a kept early press, or null) }; `input` = {
  // pressed (the press since the last frame, or null), down(press) (whether
  // its button is held), cancel, pitch }; `begin(press)` makes the held
  // swing a press starts now (its variant and aim taken now), or null when
  // none can start. A press is opaque here: the player's is { hand, kind }
  // (3D-1), the clone's order its kind. The press that began a swing is
  // kept on it (`swing.press`) and its button is the one a held swing
  // follows (not `swing.hand`: a weapon in two hands swings in the right
  // whichever button pressed it). In order: a finished swing ends; a cancel
  // drops a held swing (reported as `dropped`) and any early press; an early
  // press let go is dropped; a press starts a swing if none runs, else is
  // kept if `keeps` says so; a swing that ended with its early press still
  // held is followed at once by that press's swing; a held swing then
  // follows its button (`follow`). Returns { swing, early, begun (the swing
  // begun this frame, or null), dropped }.
  // The swing `begin(press)` makes, with the press kept on it.
  function pressed(begin, press) {
    const s = begin(press);
    if (s) s.press = press;
    return s;
  }
  function step(now, input, t, begin) {
    let swing = now.swing, early = now.early, begun = null, dropped = null;
    if (swing && phase(swing, t).stage === "done") swing = null;
    if (input.cancel) {
      early = null;
      if (swing && swing.held) { dropped = swing; swing = null; }
    }
    if (early && !input.down(early)) early = null;
    if (!swing && early) { swing = begun = pressed(begin, early); early = null; }
    if (input.pressed) {
      if (!swing) swing = begun = pressed(begin, input.pressed);
      else if (!early && keeps(swing, t)) early = input.pressed;
    }
    if (swing && swing.held) swing = follow(swing, { down: input.down(swing.press !== undefined ? swing.press : swing.kind), cancel: false, pitch: input.pitch, height: input.height }, t);
    return { swing, early, begun, dropped };
  }

  // When the active stage starts and ends (ms; never while held).
  const activeStart = (swing) => (swing.held ? Infinity : swing.t0 + swing.windup + (swing.holdMs || 0));
  const activeEnd = (swing) => activeStart(swing) + swing.active;

  const stopped = (swing) => (swing.stoppedAt === null || swing.stoppedAt === undefined ? null : clamp01(swing.stoppedAt));

  // Where the swing is at `t`: the stage and how far through it (0..1); a
  // hold's `u` is its charge.
  // The finishing blows (`variant`, crouched): thrown down at the floor
  // ahead, the body sinking into them (Crouch.blowDrop).
  const DOWN_VARIANTS = Object.freeze(["crouch-plunge", "rim-down", "slam", "stomp"]);
  const isDown = (v) => DOWN_VARIANTS.includes(v);

  // A blow gathers speed: how far along its path a swing is, `u` of the way
  // through its active stage. A slash is fastest at mid-strike, where it
  // meets its target; a thrust, and a blow that comes down, gains speed all
  // the way to its end. The rest keep an even pace: a level cut's tip is
  // the fastest there is already, a cleave's keys quicken by themselves, and a hooked stroke, a punch or a shield
  // would bend or jerk with more.
  const RUSH = 0.4; // how much faster than even at the fastest
  const EVEN = new Set(["cleave", "sweep", "backhand", "low-sweep", "low-backhand", "hook-stab-right", "hook-stab-left", "jab-right", "jab-left"]);
  const rush = (swing, u) =>
    swing.style === "shield" || swing.style === "fists" || EVEN.has(swing.variant) ? u
      : swing.variant === "slash" ? u - (RUSH * Math.sin(2 * Math.PI * u)) / (2 * Math.PI)
        : u - RUSH * u * (1 - u);
  // A blow stopped short (by a wall, the floor, a weapon) springs back:
  // RECOIL of the active stage over RECOIL_MS from where it was stopped,
  // and recovers from there. (Stuck, its clock waits, so it does not.)
  const RECOIL = 0.1, RECOIL_MS = 70;
  function sprung(swing, u) {
    const s = stopped(swing);
    return s === null || u <= s ? s : Math.max(0, s - RECOIL * smoothstep(clamp01(((u - s) * swing.active) / RECOIL_MS)));
  }
  // where a recovery starts from (0..1 along the path)
  const endAt = (swing) => { const s = sprung(swing, 1); return s === null ? 1 : rush(swing, s); };

  function phase(swing, t) {
    let e = Math.max(0, t - swing.t0);
    if (e < swing.windup) return { stage: "windup", u: e / swing.windup };
    e -= swing.windup;
    if (swing.held || e < (swing.holdMs || 0)) return { stage: "hold", u: clamp01(e / swing.chargeMs) };
    e -= swing.holdMs || 0;
    if (e < swing.active) {
      const u = e / swing.active, s = stopped(swing);
      return { stage: "active", u: s === null || u <= s ? u : sprung(swing, u) };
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

  // `along`, carried on past the last key (u > 1) along its slope there:
  // the arm's keys end at ARM_SPAN, where the sword's heavy follow-through
  // ends; a blunt weapon's longer one (`wield`) goes a little further.
  function alongPast(k, u, out) {
    along(k, u, out);
    if (!(u > 1)) return out;
    const n = k.length - 1;
    for (let d = 0; d < out.length; d++) out[d] += (u - 1) * n * slope(k, n, d);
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
      hand, leftHand: index("left-hand"), shoulder, base, shoulderAt: pivot(shoulder).slice(), upper, fore,
      l1: Math.hypot(...upper), l2: Math.hypot(...fore),
      joint: { torso: rig.joints.torso, shoulder: rig.joints[ARM[0]], elbow: rig.joints[ARM[1]], wrist: rig.joints[ARM[2]] },
      trials: [{ s: new Float64Array(3), e: new Float64Array(1), w: new Float64Array(2), cost: 0 }],
      from: new Float64Array(6), plans: new Map(), carries: {},
    });
    // where the shoulder is standing upright, for the slashes' aim
    c.restAt = shoulderOf(c, UPRIGHT).at;
    carryFor(c, "blade");
    return c;
  }
  // Each carried pose's swivel and arm (`ref`), found once per rig for the
  // upright body.
  function carryFor(c, kind) {
    if (!CARRIES[kind]) kind = "blade";
    if (c.carries[kind]) return c.carries[kind];
    const o = carryPose({}, kind), sh = shoulderOf(c, UPRIGHT);
    o.p = [0, 1, 2].map((k) => sh.at[k] + o.p[k]); o.sh = sh;
    const r = reach(c, o), phi = bestSwivel(c, r);
    const t = trial(c, r, phi, c.trials[0]);
    return (c.carries[kind] = { phi, ref: [...t.s, ...t.w] });
  }
  const UPRIGHT = { torso: [0, 0, 0], lift: 0 };

  // The right shoulder (the upper arm's pivot) in the body frame for the
  // angle set `a`, the torso's rotation, and the waist's twist and lean.
  function shoulderOf(c, a) {
    const Rw = Ik.rotation(c.joint.torso, a.torso), s = Ik.apply(Rw, c.shoulderAt);
    return { Rw, at: [c.base[0] + s[0], c.base[1] + (a.lift || 0) + s[1], c.base[2] + s[2]], waist: [a.torso[0], a.torso[1]], side: a.torso[2] || 0 };
  }

  // The swing's own waist [twist, lean] at σ along its path (into out): its
  // keys, and before a0 the windup's (from `viaWaist`).
  function waistAt(span, sig, out) {
    const a0 = span.a[0];
    if (sig >= a0 || span.via === undefined) return keysAt(span, sig, out);
    return along([span.viaWaist, keysAt(span, a0, [0, 0])], clamp01((sig - span.via) / (a0 - span.via)), out);
  }
  // The waist's keys at σ (into out), spread over their span.
  function keysAt(span, sig, out) {
    const w = span.w || span.a;
    return along(span.waist, clamp01((sig - w[0]) / (w[1] - w[0])), out);
  }

  // The height a swing is aimed at, metres above the feet (the fists' spot
  // is on the same aim line, nearer: FIST_SPOT ahead).
  const aimedHeight = (swing) => clamp(SLASH_LEVEL + (swing.style === "fists" ? FIST_SPOT : AIM_AHEAD) * Math.tan(pitchOf(swing)), SLASH_LOW, SLASH_HIGH);

  // The aim's turn (degrees, + up, about the shoulder's left-right axis)
  // for a swing at σ. A slash's or stab's path passes the aimed spot
  // looking level from the shoulder standing; it turns by as much as the
  // spot it is aimed at, as seen from that shoulder, is above that one (a
  // slash's down to SLASH_TILT[0] and up to SLASH_TILT[1], a stab's up to
  // STAB_AIM either way).
  function aimTurn(c, swing, span, sig) {
    if (swing.style === "shield") return 0; // (a shield strikes where the arm puts it)
    const v = swing.variant, pitch = pitchOf(swing) / DEG;
    if ((v === "chop" || v === "cleave") && !isStab(swing)) return clamp(pitch, -CHOP_AIM, CHOP_AIM) * clamp01((sig - span.a[0]) / (span.a[1] - span.a[0]));
    // the slam goes to the floor whatever the aim; a low cut to the legs,
    // the aim moving it a little
    if (v === "slam") return swing.style === "blade2" ? -CHOP_AIM * clamp01((sig - span.a[0]) / (span.a[1] - span.a[0])) : 0;
    if (LOW_CUTS.has(v)) { const [lo, hi] = LOW_TILT[swing.style === "blade2" ? 1 : 0]; return lerp(hi, lo, clamp01((8 - pitch) / 45)); }
    if (swing.style === "fists") return clamp(fistAim(c, swing, span).turn, swing.variant === "hammer" ? -HAMMER_DOWN : -STAB_AIM, STAB_AIM);
    if (isStab(swing)) {
      // a stab's line runs as far below the shoulder as the aim line looking
      // level (the shoulder where the stab's waist has it at mid-strike): it
      // passes the spot, however far out, turned so that the spot is that
      // far below it (a punch's spot nearer: FIST_SPOT; its height by the
      // same rule)
      const dist = swing.style === "fists" && swing.aimDist > 0 ? swing.aimDist : AIM_DIST, height = aimedHeight(swing);
      const w = keysAt(span, 0, [0, 0]), at = shoulderOf(c, { torso: [w[0], w[1], 0], lift: 0 }).at;
      const dy = height - at[1], dz = dist - at[2], below = SLASH_LEVEL - at[1];
      return clamp((Math.atan2(dy, dz) - Math.asin(clamp(below / Math.hypot(dy, dz), -1, 1))) / DEG, -STAB_AIM, STAB_AIM);
    }
    const rest = c.restAt, dy = aimedHeight(swing) - rest[1], dz = AIM_DIST - rest[2];
    const level = SLASH_LEVEL - rest[1], spot = Math.atan2(dy, dz);
    const turn = (spot - Math.atan2(level, AIM_DIST - rest[2])) / DEG;
    return clamp(turn, -SLASH_TILT[0], SLASH_TILT[1]);
  }

  // A punch's aim: its keys pass the spot FIST_SPOT ahead at SLASH_LEVEL,
  // from the shoulder where the punch's waist has it at mid-strike; the
  // spot aimed at is where the aim line (SLASH_LEVEL on the body's centre
  // line, at the camera's pitch) meets the knuckles' reach from that
  // shoulder (as far from it as the level spot: within the arm's reach),
  // and the punch is turned about the body's left-right axis at the
  // shoulder by the angle between them. { turn (degrees), spot (body
  // frame, the root on the floor, metres) }.
  // The hammer (thrown in the air) is aimed at the spot's height in the
  // world: the aim line's level is lowered by how high the feet are above
  // the floor (`swing.aim.height`, carried as the pitch is), so from higher
  // up it strikes further down, turned down as far as HAMMER_DOWN (and the
  // shoulder's limits); where the line passes below the knuckles' reach, it
  // turns toward the line's point FIST_SPOT ahead, as far as it can.
  const HAMMER_DOWN = 80;
  const LOW_CUTS = new Set(["low-sweep", "low-backhand"]);
  function fistAim(c, swing, span) {
    const w = keysAt(span, 0, [0, 0]), at = shoulderOf(c, { torso: [w[0], w[1], 0], lift: 0 }).at;
    const h = swing.variant === "hammer" && swing.aim && swing.aim.height > 0 ? swing.aim.height : 0, L = SLASH_LEVEL - h;
    const y0 = SLASH_LEVEL - at[1], z0 = FIST_SPOT - at[2], r2 = y0 * y0 + z0 * z0, k = Math.tan(clamp(pitchOf(swing), -1.2, 1.2));
    // (L + z k − at.y)² + (z − at.z)² = r², the far root
    const A = 1 + k * k, B = 2 * (k * (L - at[1]) - at[2]), C = (L - at[1]) ** 2 + at[2] * at[2] - r2;
    // (out of reach, the line passing below it: turned toward the line's
    // point FIST_SPOT ahead, as low as the turn and the limits allow)
    const disc = B * B - 4 * A * C, z = disc >= 0 ? (-B + Math.sqrt(disc)) / (2 * A) : FIST_SPOT, y = L + z * k;
    const turn = (Math.atan2(y - at[1], z - at[2]) - Math.atan2(y0, z0)) / DEG;
    return { turn, spot: [0, y, z] };
  }

  // The chop's sword at σ (level frame, pitched, origin the shoulder) into
  // o: its path in the chest's frame turned with the waist's twist `twist`
  // (degrees) as it is, then by the aim about the body's left-right axis.
  // All but the twist is the swing's own, so the path is the same whatever
  // the legs do.
  function swordAt(c, swing, span, sig, twist, o) {
    if (swing.variant === "slam") slamAt(sig, o); else chop(sig, o);
    const R = Ik.mul(Ik.axisTurn(0, -aimTurn(c, swing, span, sig) * DEG), Ik.axisTurn(1, twist * DEG));
    o.p = Ik.apply(R, o.p); o.y = Ik.apply(R, o.y); o.z = Ik.apply(R, o.z);
    o.normal = Ik.apply(R, UP);
    return o;
  }
  // A keyed swing's arm at σ (into q, degrees): its keys, the shoulder's
  // flex turned by the aim (it turns the path about the chest's left-right
  // axis at the shoulder, which is the flex's axis), held to its limits.
  // A stab's turn is about the body's left-right axis instead (the chest's
  // is turned with its twist, and would swing the point off the aim line):
  // the shoulder's whole rotation is turned, its three dofs found again.
  const STAB_Q = [0, 0, 0], DOWN_Q = new Array(6);
  function keyedArm(c, swing, span, sig, q) {
    const at = (sig + ARM_SPAN) / (2 * ARM_SPAN), down = downOf(swing);
    alongPast(keysOf(swing), at, q);
    if (down > 0) {
      alongPast(DOWN_KEYS_2H[swing.variant], at, DOWN_Q);
      const { shoulder, elbow, wrist } = c.joint, d = [...shoulder.dofs, ...elbow.dofs, ...wrist.dofs];
      for (let k = 0; k < 6; k++) q[k] = clamp(lerp(q[k], DOWN_Q[k], down), d[k].lo, d[k].hi);
    }
    const J = c.joint.shoulder, turn = aimTurn(c, swing, span, sig);
    if (isStab(swing)) {
      const w = waistAt(span, sig, [0, 0]), Rw = Ik.rotation(c.joint.torso, [w[0], w[1], 0]);
      const R = Ik.mul(Ik.tmul(Rw, Ik.mul(Ik.axisTurn(0, -turn * DEG), Rw)), Ik.rotation(J, [q[0], q[1], q[2]]));
      Ik.dofs(J, R, STAB_Q);
      for (let k = 0; k < 3; k++) q[k] = clamp(STAB_Q[k], J.dofs[k].lo, J.dofs[k].hi);
      return q;
    }
    q[0] = clamp(q[0] + turn, J.dofs[0].lo, J.dofs[0].hi);
    return q;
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
  // The swivel is free, and it matters: it sets how the forearm, and so
  // the edge, is turned (the forearm cannot roll), and how the arm reaches
  // across the body. It is never searched frame by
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
  // stab's and a chop's up to their limits; a slash's aimed height, as
  // the pitch that aims there), radians.
  function planAim(swing) {
    const v = swing.variant, p = pitchOf(swing);
    if (v === "slam") return 0;
    if (isStab(swing) || v === "chop") {
      const most = (v === "chop" ? CHOP_AIM : STAB_AIM) * DEG;
      return clamp(p, -most, most);
    }
    return Math.atan((aimedHeight(swing) - SLASH_LEVEL) / AIM_AHEAD);
  }
  // The swing's plan: { a, b, f }, the grid plans below and above its aim
  // (b null on a grid aim) and how far it is from a to b.
  function planOf(c, swing, span) {
    const x = planAim(swing) / PLAN_STEP, i = Math.floor(x), f = x - i;
    return { a: gridPlan(c, swing, span, i), b: f > 0 ? gridPlan(c, swing, span, i + 1) : null, f };
  }
  // Grid plan i (the aim i × PLAN_STEP) for the swing's kind and variant.
  function gridPlan(c, swing, span, i) {
    const kind = swing.kind in SPANS ? swing.kind : "light", key = `${kind}|${swing.variant}|${i}|${span.follow || 0}`;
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
    const T = c.trials[0], w = [0, 0];
    for (let i = 0; i < PLAN_N; i++) {
      const sig = lo + ((hi - lo) * i) / (PLAN_N - 1);
      waistAt(span, sig, w);
      const sh = shoulderOf(c, { torso: [w[0], w[1], 0], lift: 0 });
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
    return { lo, hi, phi, q };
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
  // The arm's joints (into `a`) for sword pose `o`: a keyed swing's own
  // (`o.arm`), else at its swivel `o.phi`, the shoulder solved from `o.ref`.
  function solveArm(c, a, o) {
    if (o.arm) {
      const q = o.arm;
      a[ARM[0]][0] = q[0]; a[ARM[0]][1] = q[1]; a[ARM[0]][2] = q[2];
      a[ARM[1]][0] = q[3]; a[ARM[2]][0] = q[4]; a[ARM[2]][1] = q[5];
    } else {
      const t = trial(c, reach(c, o), o.phi, c.trials[0], o.ref);
      a[ARM[0]].set(t.s); a[ARM[1]].set(t.e); a[ARM[2]].set(t.w);
    }
    if (a[FINGERS]) a[FINGERS][0] = HOLD_CURL;
    return a;
  }

  // The waist's twist, lean and weight for a swing at a stage and point in
  // it: the windup eases from motion's waist toward the active stage's
  // (through `viaWaist` first, if the swing has one), the active stage runs
  // its keys, the recovery eases back from where it left off.
  function waistOf(span, stage, u, swing, out) {
    const a0 = span.a[0], a1 = span.a[1];
    if (stage === "active") { keysAt(span, lerp(a0, a1, rush(swing, u)), out); out[2] = 1; }
    else if (stage === "windup") {
      if (span.viaWaist) {
        // all the way round to `viaWaist` as the blade is drawn back, then
        // on to the active stage's first key
        along([span.viaWaist, keysAt(span, a0, [0, 0])], smoothstep(clamp01((u - DRAW_AT) / (1 - DRAW_AT))), out);
        out[2] = smoothstep(clamp01(u / DRAW_AT));
      } else {
        keysAt(span, a0, out);
        out[2] = smoothstep(u);
      }
    } else {
      const s = stopped(swing), follow = s === null && span.follow !== undefined;
      keysAt(span, lerp(a0, a1, endAt(swing)), out);
      out[2] = stage === "done" ? 0 : 1 - smoothstep(follow ? clamp01((u - FOLLOW_FOR) / (1 - FOLLOW_FOR)) : u);
    }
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
  function poseAt(c, swing, stage, u, sh, carried) {
    const span = swing && known(swing) ? spanOf(swing) : null, kind = (swing && swing.carry) || carried || "blade";
    const held = () => { const k = carryFor(c, kind), o = carryPose({}, kind); o.normal = UP; o.phi = k.phi; o.ref = k.ref; return place(o, sh); };
    if (!span || stage === "done") return held();
    const a0 = span.a[0], a1 = span.a[1];
    const lean = fitLean(c, swing, span, stage, u);
    const on = keysOf(swing) ? (sig) => keyedAt(c, swing, span, sig, sh, lean) : planned(c, swing, span, sh);
    if (stage === "active") return on(lerp(a0, a1, rush(swing, u)));
    if (stage === "windup") {
      if (span.via === undefined) return between(held(), on(a0), smoothstep(u));
      // drawn back to `via` over the first DRAW_AT (easing in and out), then
      // along the path on to a0
      if (u < DRAW_AT) return between(held(), on(span.via), smoothstep(u / DRAW_AT));
      return on(lerp(span.via, a0, smoothstep((u - DRAW_AT) / (1 - DRAW_AT))));
    }
    const s = stopped(swing);
    if (s !== null || span.follow === undefined) return between(on(lerp(a0, a1, endAt(swing))), held(), smoothstep(u));
    // following through `follow` further along the path, slowing, then
    // easing back
    const end = a1 + span.follow;
    if (u < FOLLOW_FOR) { const f = u / FOLLOW_FOR; return on(a1 + span.follow * (1 - (1 - f) * (1 - f))); }
    return between(on(end), held(), smoothstep((u - FOLLOW_FOR) / (1 - FOLLOW_FOR)));
  }
  // A keyed swing's sword (body frame) at σ, where its arm (`arm`) puts it
  // on shoulder `sh` (its `Rw` the chest's turn); `normal` is the plane of
  // the blade and its edge.
  function keyedAt(c, swing, span, sig, sh, lean = 0) {
    const q = keyedArm(c, swing, span, sig, new Array(6));
    if (lean) unlean(c, q, sh, lean);
    const o = armSword(c, q, {});
    o.p = Ik.apply(sh.Rw, o.p); o.y = Ik.apply(sh.Rw, o.y); o.z = Ik.apply(sh.Rw, o.z);
    o.normal = Ik.cross(o.y, o.z); o.arm = q;
    return place(o, sh);
  }
  // ---- a swing fits its range (deeper cuts, slice 6) ----
  // A swing let go with a foe in front (`fit`; Bout.fit says how far) has
  // its whole arc moved `swing.fit` m along the body's front (+ out, − in),
  // so that the blade's outer part, not the forearm or the hilt, passes
  // through the foe where it will be. The arc moves with the shoulder: the
  // waist leans in or back (`fitLean`, within its limits) and the arm is
  // turned back by as much (`unlean`; the chop's sword is posed level at
  // the shoulder anyway), so the arc is the same arc, moved, its edge and
  // its timing unchanged. The waist goes only so far (its bend's limits,
  // from the swing's own lean): past that the arc moves as far as it can.
  // With no fit nothing moves: every pinned swing is as it was.
  const FIT_STEP = 0.01; // m: fits are kept in these steps
  const FIT_EASE = 0.3; // of the active stage: a fit set after a hold eases in over this much
  // The fit (m) a swing is posed with at `stage`, `u`: a fit set once it
  // had held (`swing.fitEase`) eases in over the first FIT_EASE of the
  // active stage, so the drawn-back pose does not jump when it is let go.
  function fitAt(swing, stage, u) {
    const m = swing && Number.isFinite(swing.fit) ? swing.fit : 0;
    if (!m || !fits(swing)) return 0;
    if (!swing.fitEase) return m;
    if (stage === "windup" || stage === "hold") return 0;
    if (stage === "active") return m * smoothstep(clamp01(u / FIT_EASE));
    return m;
  }
  // The waist's extra lean (degrees, + in) that carries the right shoulder
  // `shift` m forward from where the waist (`twist`, `lean`, `side`) has
  // it, within the bend's limits.
  // (`room`: [most back, most in] the extra lean may be, degrees)
  function leanFor(c, twist, lean, side, shift, room) {
    const z = (b) => shoulderOf(c, { torso: [twist, b, side], lift: 0 }).at[2];
    const z0 = z(lean), lo = lean + Math.min(0, room[0]), hi = lean + Math.max(0, room[1]);
    let a = lo, b = hi;
    const za = z(a) - z0, zb = z(b) - z0;
    // (the shoulder's forward place rises with the bend: the far end when
    // the shift is out of the waist's reach)
    if (shift >= zb) return hi - lean;
    if (shift <= za) return lo - lean;
    for (let i = 0; i < 24; i++) {
      const m = (a + b) / 2;
      if (z(m) - z0 < shift) a = m; else b = m;
    }
    return (a + b) / 2 - lean;
  }
  // The extra lean (degrees) a swing's waist takes at `stage`, `u` for its
  // fit (`fitAt`): one lean for the whole swing, found where its waist is
  // at mid-strike (σ 0), so the arc moves as one and gains no motion of its
  // own; weighted as its waist is (`waistOf`). What the waist's own lean
  // then is in the posed angles, less this, is its lean unfitted.
  const FIT_WAIST = [0, 0, 0], FIT_MID = [0, 0];
  function fitLean(c, swing, span, stage, u) {
    if (!span) return 0;
    const st = stage === "hold" ? "windup" : stage, uu = stage === "hold" ? 1 : u;
    const shift = fitAt(swing, st, uu);
    if (!shift) return 0;
    const w = waistOf(span, st, uu, swing, FIT_WAIST);
    if (!(w[2] > 0)) return 0;
    const mid = keysAt(span, 0, FIT_MID), d = c.joint.torso.dofs[1], leans = span.waist.map((k) => k[1]);
    // (within the bend's limits wherever the swing's own lean is through
    // its active stage; a heavy windup drawn back further is held to them
    // as the pose is)
    return leanFor(c, mid[0], mid[1], 0, shift, [d.lo - Math.min(...leans), d.hi - Math.max(...leans)]) * w[2];
  }
  // The keyed arm `q` (in place) turned back by the waist's extra lean
  // `lean` (degrees) on shoulder `sh`, so that it points in the body's
  // frame as it would without it: the shoulder's rotation found again.
  const UNLEAN_Q = [0, 0, 0];
  function unlean(c, q, sh, lean) {
    const J = c.joint.shoulder, T = c.joint.torso;
    const R0 = Ik.rotation(T, [sh.waist[0], sh.waist[1] - lean, sh.side]);
    const R = Ik.mul(Ik.tmul(sh.Rw, R0), Ik.rotation(J, [q[0], q[1], q[2]]));
    Ik.dofs(J, R, UNLEAN_Q);
    for (let k = 0; k < 3; k++) q[k] = clamp(UNLEAN_Q[k], J.dofs[k].lo, J.dofs[k].hi);
    return q;
  }
  // (slice 6b) How far the waist alone can carry swing `swing`'s arc on
  // `rig`: [most back (≤ 0), most in (≥ 0)] metres, as fitLean leans it
  // (at mid-strike, within the bend's limits); null for a swing not fitted.
  function fitRange(rig, swing) {
    const span = fits(swing) ? spanOf(swing) : null, c = rig ? cache(rig) : null;
    if (!span || !c || !c.joint) return null;
    const mid = keysAt(span, 0, [0, 0]), d = c.joint.torso.dofs[1], leans = span.waist.map((k) => k[1]);
    const z = (b) => shoulderOf(c, { torso: [mid[0], b, 0], lift: 0 }).at[2], z0 = z(mid[1]);
    return [Math.min(0, z(mid[1] + Math.min(0, d.lo - Math.min(...leans))) - z0), Math.max(0, z(mid[1] + Math.max(0, d.hi - Math.max(...leans))) - z0)];
  }
  // Sets swing `swing`'s fit to `m` metres (0: none) once, when it is let
  // go (`held` false); eased in when it had held (`fitAt`). Returns it.
  function fit(swing, m) {
    if (!swing || swing.held || swing.fit !== undefined) return swing;
    swing.fit = Math.round((Number.isFinite(m) ? m : 0) / FIT_STEP) * FIT_STEP;
    if (swing.fit && swing.holdMs > 0) swing.fitEase = true;
    return swing;
  }
  // Whether a swing can be fitted: a blade's cuts (keyed, and the chop), in
  // one hand or two; not its thrusts (the point meets first anyway).
  const fits = (swing) => !!swing && (swing.style === "blade" || swing.style === "blade2") && known(swing) && !isStab(swing) && !isGround(swing) && !isStomp(swing);

  // The chop's sword (body frame) at σ, on shoulder `sh`, with its swivel
  // plan's swivel and arm there: a function of σ.
  function planned(c, swing, span, sh) {
    const plan = planOf(c, swing, span);
    return (sig) => place(swivelAt(plan, sig, swordAt(c, swing, span, sig, sh.waist[0], {})), sh);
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
  // z (edge), origin (the shoulder), normal (the plane a keyed path cuts
  // in; the chop's turned up; else up), phi (the arm's swivel) }.
  function posedIn(c, a, swing, t, carried) {
    const ph = staged(swing ? phase(swing, t) : DONE);
    return poseAt(c, swing, ph.stage, ph.u, shoulderOf(c, a), carried);
  }
  const DONE = { stage: "done", u: 1 };
  // A hold is the end of the windup.
  const WINDUP_END = { stage: "windup", u: 1 };
  const staged = (ph) => (ph.stage === "hold" ? WINDUP_END : ph);

  // The hold's sign of life, [twist, lean] degrees on the waist (into out):
  // held, the waist winds on the way its windup turned it, up to HOLD_WIND
  // at full charge, and its lean trembles, up to HOLD_TREMOR at HOLD_HZ, the
  // more the more it is charged; let go, both ease out over the first
  // RELEASE_EASE of the active stage. Nothing for a swing that did not hold.
  const HOLD_WIND = 1.5, HOLD_TREMOR = 0.3, HOLD_HZ = 7, RELEASE_EASE = 0.3; // degrees, degrees, Hz, of the active stage
  function holdLife(swing, span, ph, t, out) {
    out[0] = out[1] = 0;
    let at = t, fade = 1;
    if (ph.stage === "active" && swing.holdMs > 0) {
      at = activeStart(swing);
      fade = 1 - smoothstep(clamp01(ph.u / RELEASE_EASE));
    } else if (ph.stage !== "hold") return out;
    const since = at - swing.t0 - swing.windup, k = clamp01(since / swing.chargeMs) * fade, w = span.waist;
    out[0] = Math.sign(w[0][0] - w[w.length - 1][0]) * HOLD_WIND * k;
    out[1] = HOLD_TREMOR * k * Math.sin((2 * Math.PI * HOLD_HZ * since) / 1000);
    return out;
  }

  // The swing's pose at `t` on top of the angles `angles` (from
  // Motion.angles, clamped), in place; returns `angles`. It writes the
  // right arm and fingers and the waist's twist and lean, never the legs
  // or the root's `lift` (however low the aim). With `swing` null (or a
  // finished swing) this is the carried pose, so the sword arm never swings
  // like an empty hand, and the waist is left to motion. Every pose is within the joint limits as made, and continuous
  // in `t`; at the active stage (full weight) applying it again to its own
  // result changes nothing, so `path` may start from a posed frame.
  // `hand` ("left" or "right", the right when not given) is the hand that
  // carries `weapon` when there is no swing; a swing's own `swing.hand`
  // rules. In the left hand (not the fists', not the spear's) it is the
  // right-handed twin's pose (`twinOf`) mirrored about the body's centre
  // plane (`leftHanded`): the right arm and fingers keep what they held.
  // `grip` (1 or 2; absent: as without it) is how many hands hold `weapon`
  // when there is no swing: a blade in two is carried in the two-handed
  // guard (CARRIES.blade2, never mirrored; the left arm is `offHand`'s).
  const WAIST = [0, 0, 0], LIFE = [0, 0];
  // `paired` (optional): the other hand holds another item, so a blade or
  // short weapon is carried at its side (`carryOf`); false or absent, as
  // without it.
  function apply(rig, angles, swing, t, weapon, hand, grip, paired) {
    posedArm(rig, angles, swing, t, weapon, hand, grip, paired);
    if (swing && isStroke(swing)) return clearStroke(rig, angles, swing, t, weapon);
    return isGround(swing) ? angles : clear(rig, angles, weapon, swing && swing.style, swing ? firmness(swing, t) : 1);
  }
  // A stroke's arm (the spear's, the dagger's) and what it holds moved out
  // of the body on the way to its path and back from it, where the arm eases
  // from joint to joint past the hip and the thigh. The path itself, drawn
  // and driven, is never touched: it is found clear of the body
  // (tools/swing-keys.mjs `stroke-clear`), and a push would take the point
  // off the line it pierces along.
  const isStroke = (swing) => swing.style === "spear" || swing.style === "spear1" || swing.style === "dagger";
  function clearStroke(rig, angles, swing, t, weapon) {
    const Core = window.Core, arm = swing.hand === "left" && swing.style !== "spear" ? LEFT : ARM, ph = phase(swing, t);
    if (!Core || !Core.clearArm || !weapon || !arm.every((id) => angles[id])) return angles;
    const u = ph.stage === "windup" ? clamp01(ph.u) : ph.stage === "recover" ? clamp01(1 - (ph.u * swing.recover) / FIRM_OUT) : -1;
    if (u < 0) return angles;
    const v = u * u * (3 - 2 * u), m = (x) => (Number(x) || 0) / 1000, dagger = swing.style === "dagger";
    // (the one-handed spear: the arm alone, its butt goes by the ribs)
    const one = swing.style === "spear1", back = dagger || one ? 0 : m(weapon.grip_mm), ahead = one ? 0 : m(weapon.length_mm ?? weapon.blade_mm) + (dagger ? m(weapon.grip_mm) : 0);
    return Core.clearArm(window.Motion.coreRig(rig), angles, arm, arm === LEFT, back, ahead, false, 1 + (FIRM - 1) * v * v * v);
  }
  // How hard a two-handed swing keeps its line against the body's push at
  // `t`: its strokes are keyed clear of the body, so it firms as the swing
  // winds up and eases as the arm comes back to its carry; between, a cut's
  // grip gives a little and a thrust's not at all (the server pierces only
  // along the blade, and the second hand could not follow a grip pushed
  // aside).
  const FIRM = 10000, FIRM_CUT = 60, FIRM_OUT = 160; // times as hard; ms
  function firmness(swing, t) {
    const to = activeEnd(swing) + Math.max(0, swing.recover - FIRM_OUT);
    const u = Math.max(0, Math.min(1, t < to ? (t - swing.t0) / swing.windup : 1 - (t - to) / FIRM_OUT));
    const v = u * u * (3 - 2 * u);
    return 1 + ((STABS.has(swing.variant) ? FIRM : FIRM_CUT) - 1) * v * v * v;
  }
  // The right arm with `weapon` (a row, or none) in both hands moved out of
  // the body it was posed in, by as little as does it
  // (crates/core/src/clear.rs), in place; the other styles are left as
  // posed (`kind`, a swing's style, when there is no row to tell). Returns
  // `angles`.
  const HANDLE = 0.12; // metres: a handle's reach behind the palm
  function clear(rig, angles, weapon, kind, firm = 1) {
    const Core = window.Core;
    if (!Core || !Core.clearArm || (weapon ? style(weapon) : kind) !== "blade2" || !ARM.every((id) => angles[id])) return angles;
    const mm = (v) => (Number(v) || 0) / 1000;
    return Core.clearArm(window.Motion.coreRig(rig), angles, ARM, false, weapon ? HANDLE : 0, weapon ? mm(baseAhead(weapon)) + mm(weapon.length_mm ?? weapon.blade_mm) : 0, false, firm);
  }
  // The same of the left arm, its hand second on a weapon the right holds
  // (`offHand`, after it has put it there).
  const FIRM_SECOND = 2000; // (a hand on the grip stays there)
  const clearSecond = (rig, angles, on) => (window.Core && window.Core.clearArm ? window.Core.clearArm(window.Motion.coreRig(rig), angles, LEFT, true, 0, 0, true, on ? FIRM_SECOND : 1) : angles);
  function posedArm(rig, angles, swing, t, weapon, hand, grip, paired) {
    if (!angles.torso || !angles[ARM[0]] || !angles[ARM[1]] || !angles[ARM[2]]) return angles;
    if (isGround(swing)) return groundBlow(angles, swing, t);
    if ((swing ? swing.hand : hand) === "left" && mirrors(swing, weapon, grip)) return leftHanded(rig, angles, swing, t, weapon, grip, paired);
    return rightHanded(rig, angles, swing, t, weapon, grip, paired);
  }
  // The carried pose of `weapon` held in `hand` with `grip` hands (one of
  // two items carried when `paired`), on `angles` in place: that hand's
  // arm and fingers only (the fists' guard: both, as `apply`), so each
  // held item is posed by one call, in either order. With `paired` false
  // or absent, `apply` with no swing, bit for bit. Returns `angles`.
  function carry(rig, angles, weapon, hand, grip, paired) {
    return apply(rig, angles, null, 0, weapon, hand, grip, !!paired);
  }
  // Whether a left-handed pose is a mirrored one: not the fists' (both
  // arms, `fists`, mirrored there), not the spear's (two hands, the right
  // the rear one), not a blade in two hands (the right hand upper).
  function mirrors(swing, weapon, grip) {
    const st = swing ? swing.style : weapon ? carryOf(weapon, grip) : undefined;
    return st !== "fists" && st !== "spear" && st !== "blade2";
  }
  // The left-handed pose: the right-handed twin's into `angles` with the
  // waist mirrored first (its twist and side bend negated), then the waist
  // mirrored back and the right arm's and fingers' solution moved to the
  // left arm and fingers (the rig's mirrored joint sign makes the same
  // values the mirror image: rig.js), the right's put back as they were.
  const KEEP = new Float64Array(7);
  function leftHanded(rig, angles, swing, t, weapon, grip, paired) {
    if (!angles[LEFT[0]] || !angles[LEFT[1]] || !angles[LEFT[2]]) return angles;
    const tw = angles.torso, r0 = angles[ARM[0]], r1 = angles[ARM[1]], r2 = angles[ARM[2]], rf = angles[FINGERS];
    KEEP[0] = r0[0]; KEEP[1] = r0[1]; KEEP[2] = r0[2]; KEEP[3] = r1[0]; KEEP[4] = r2[0]; KEEP[5] = r2[1];
    if (rf) KEEP[6] = rf[0];
    tw[0] = -tw[0]; tw[2] = -tw[2];
    rightHanded(rig, angles, swing && twinOf(swing), t, weapon, grip, paired);
    tw[0] = -tw[0]; tw[2] = -tw[2];
    putArm(angles, LEFT, [r0[0], r0[1], r0[2], r1[0], r2[0], r2[1]]);
    if (rf && angles[LEFT_FINGERS]) angles[LEFT_FINGERS][0] = rf[0];
    r0[0] = KEEP[0]; r0[1] = KEEP[1]; r0[2] = KEEP[2]; r1[0] = KEEP[3]; r2[0] = KEEP[4]; r2[1] = KEEP[5];
    if (rf) rf[0] = KEEP[6];
    return angles;
  }
  // A left-handed swing's right-handed twin: the same swing (read through,
  // so its release and charge show) with the variant's side swapped
  // (`mirrorVariant`) and the right hand; one per swing, so what a stroke
  // keeps on it (`strokeAim`) is kept.
  const TWINS = new WeakMap();
  function twinOf(swing) {
    let twin = TWINS.get(swing);
    if (!twin) {
      twin = Object.create(swing);
      twin.variant = mirrorVariant(swing.variant);
      twin.hand = "right";
      TWINS.set(swing, twin);
    }
    return twin;
  }
  // The same as a plain object (for what copies the swing it is given: the
  // aim's probes), or the swing itself when it is not a left-handed one.
  const rightTwin = (swing) => (swing && swing.hand === "left" && swing.style !== "fists" && swing.style !== "spear" ? { ...swing, variant: mirrorVariant(swing.variant), hand: "right" } : swing);
  function rightHanded(rig, angles, swing, t, weapon, grip, paired) {
    // the fists: no weapon, both arms (`fists`); the spear, in two hands or
    // one: its own paths and guard (`strokePose`)
    if ((swing && swing.style === "fists") || (!swing && weapon && carryOf(weapon) === "fists")) return fists(rig, angles, swing, t);
    if (swing && (swing.style === "spear" || swing.style === "spear1")) return strokePose(rig, angles, swing, t, weapon, swing.style);
    if (!swing && weapon) {
      const k = carryOf(weapon, grip);
      if (k === "spear" || k === "spear1") return strokePose(rig, angles, null, t, weapon, k);
    }
    // the dagger's stabs (`strokePose`); its carried pose, as a blade's, below
    let carried = weapon ? carryOf(weapon, grip, paired) : undefined;
    if (swing && swing.style === "dagger") {
      if (phase(swing, t).stage !== "done") return strokePose(rig, angles, swing, t, weapon, "dagger", swing.carry === "side" ? "side" : "short");
      carried = swing.carry === "side" ? "side" : carried || swing.carry;
      swing = null; // (over: the carried pose)
    }
    const c = cache(rig);
    if (swing && known(swing) && swing.style !== "shield") {
      // the waist first: the sword's frame sits on the shoulder it moves
      // (a shield's swing leaves the waist to motion: SHIELD_KEYS)
      const span = spanOf(swing), ph = phase(swing, t), st = staged(ph), tw = angles.torso;
      const w = waistOf(span, st.stage, st.u, swing, WAIST);
      tw[0] = tw[0] * (1 - w[2]) + w[0] * w[2];
      tw[1] = tw[1] * (1 - w[2]) + w[1] * w[2];
      // (slice 6: the waist leans in or back for the swing's fit)
      tw[1] += fitLean(c, swing, span, st.stage, st.u);
      const life = holdLife(swing, span, ph, t, LIFE);
      if (life[0] || life[1]) {
        const d = c.joint.torso.dofs;
        tw[0] = clamp(tw[0] + life[0], d[0].lo, d[0].hi);
        tw[1] = clamp(tw[1] + life[1], d[1].lo, d[1].hi);
      }
    }
    const o = posedIn(c, angles, swing, t, carried);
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

  // ---- strokes: the spear's thrusts and the dagger's stabs ----
  // A stroke is a path of the right palm with the weapon held in one
  // direction along it (or turning, then held: the hook), the arm solved
  // for each pose (`strokeArm`); each style's paths, reference arms and
  // variants (STROKES), its lever (palm to point, metres, from the row) and
  // how it aims.
  const strokeDir = (pitch, yaw) => [S(yaw) * C(pitch), S(pitch), C(yaw) * C(pitch)];
  // the spear row's length ahead of the rear hand (metres)
  const spearLength = (weapon) => { const l = Number(weapon && (weapon.length_mm ?? weapon.blade_mm)); return l > 0 ? l / 1000 : SPEAR_LENGTH; };
  const STROKES = {
    spear: { families: { thrust: SPEAR_PATHS, down: SPEAR_DOWN_PATHS, drive: SPEAR_DRIVE_PATHS }, refs: { thrust: SPEAR_REF, down: SPEAR_DOWN_REF, drive: SPEAR_DRIVE_REF }, variants: SPEAR_VARIANTS, fallback: "thrust", lever: spearLength, aim: SPEAR_AIM_TURN, lowDraw: SPEAR_LOW_DRAW },
    spear1: { families: { thrust: SPEAR1_PATHS, down: SPEAR1_DOWN_PATHS, drive: SPEAR1_DRIVE_PATHS }, refs: { thrust: SPEAR1_REF, down: SPEAR1_DOWN_REF, drive: SPEAR1_DRIVE_REF }, variants: SPEAR_VARIANTS, fallback: "thrust", lever: spearLength, aim: SPEAR_AIM_TURN, lowDraw: SPEAR_LOW_DRAW },
    dagger: { families: DAGGER_PATHS, refs: DAGGER_REF, variants: DAGGER_VARIANTS, fallback: "stab", lever: (w) => daggerLever(w), aim: 6, ahead: DAGGER_AHEAD },
  };
  // the dagger row's point ahead of the palm (metres): its grip and length
  function daggerLever(weapon) {
    const l = (Number(weapon && weapon.grip_mm) || 0) + (Number(weapon && (weapon.length_mm ?? weapon.blade_mm)) || 0);
    return l > 0 ? l / 1000 : 0.38;
  }
  const daggerSpot = (weapon, kind, charge, variant = "stab", pitch) => strokeSpot("dagger", weapon, kind, charge, variant, pitch);
  const strokeOf = (swing) => STROKES[swing && swing.style] || STROKES.spear;
  const strokeVariant = (swing) => { const st = strokeOf(swing); return st.variants[swing && swing.variant] || st.variants[st.fallback]; };
  // Where a swing's draw has got to (s) at charge `k`: the variant's
  // start for its kind, deepening toward `full` as it charges (eased).
  // Aimed low the deepest draw is held back (the aim's `floor`, from
  // `strokeAimOf`, once it is known): there the lead hand cannot reach the
  // shaft drawn right back.
  function strokeStart(swing, k) {
    const v = strokeVariant(swing), s0 = v.start[swing && swing.kind === "heavy" ? "heavy" : "light"];
    const floor = swing && swing.strokeAim ? swing.strokeAim.floor : 0;
    return Math.max(floor, s0 + (v.full - s0) * smoothstep(clamp01(k)));
  }
  // where the aim is judged: the point at the middle of an uncharged light
  // stroke of the variant
  const strokeMid = (swing) => (strokeStart({ style: swing && swing.style, kind: "light", variant: swing && swing.variant }, 0) + 1) / 2;
  // A path's palm at s (a straight line from `from` to `to`; through `via`,
  // a quadratic curve), the weapon's direction there (`pitch`, `yaw`; from
  // `pitch0`, `yaw0` at s = 0 turning to them by s = `turn`, the hook's),
  // and its point at s for a weapon `lever` ahead of the palm (body frame,
  // standing).
  function pathPalm(path, s) {
    if (!path.via) return path.from.map((v, k) => v + (path.to[k] - v) * s);
    const a = (1 - s) * (1 - s), b = 2 * (1 - s) * s, c = s * s;
    return path.from.map((v, k) => a * v + b * path.via[k] + c * path.to[k]);
  }
  function pathDir(path, s = 1) {
    if (!(path.turn > 0)) return strokeDir(path.pitch, path.yaw);
    const k = smoothstep(clamp01(s / path.turn));
    return strokeDir(lerp(path.pitch0, path.pitch, k), lerp(path.yaw0, path.yaw, k));
  }
  const pathPoint = (path, s, lever) => { const d = pathDir(path, s); return pathPalm(path, s).map((v, k) => v + lever * d[k]); };
  // The path of a family (`paths`: { low, level, high, ... }, any one or
  // more) for an aimed height `height` (m, of the point at `mid`): the two
  // either side of it by their spot's height, blended, and the reference
  // arms alike.
  function strokePath(paths, refs, height, mid, lever) {
    const list = Object.keys(paths).map((n) => ({ n, p: paths[n], h: pathPoint(paths[n], mid, lever)[1] })).sort((a, b) => a.h - b.h);
    if (list.length === 1) return { ...list[0].p, low: 0, ref: (s, out) => along(refs[list[0].n], s, out) };
    let i = 0;
    while (i < list.length - 2 && height > list[i + 1].h) i++;
    const lo = list[i], hi = list[i + 1], k = clamp01((height - lo.h) / (hi.h - lo.h)), mix = (x, y) => x + (y - x) * k;
    const A = lo.p, B = hi.p;
    const path = {
      from: A.from.map((v, j) => mix(v, B.from[j])), to: A.to.map((v, j) => mix(v, B.to[j])),
      pitch: mix(A.pitch, B.pitch), yaw: mix(A.yaw, B.yaw), waist: A.waist.map((w, j) => [mix(w[0], B.waist[j][0]), mix(w[1], B.waist[j][1])]),
      // (how far toward the "low" path it is, 0..1)
      low: lo.n === "low" ? 1 - k : 0,
    };
    path.ref = (s, out) => {
      const r = along(refs[lo.n], s, out), q = along(refs[hi.n], s, new Array(6));
      for (let j = 0; j < 6; j++) r[j] = mix(r[j], q[j]);
      return r;
    };
    return path;
  }
  // The height a stroke is aimed at: the sword's stab's rule (aimedHeight),
  // or, for a style with `ahead` (the dagger, whose point works close), the
  // aim line's height that far ahead (SLASH_LEVEL on the centre line, at the
  // camera's pitch, as a punch's), in SLASH_LOW..SLASH_HIGH.
  const strokeAimed = (swing, stroke) => (stroke.ahead ? clamp(SLASH_LEVEL + stroke.ahead * Math.tan(clamp(pitchOf(swing), -1.3, 1.3)), SLASH_LOW, SLASH_HIGH) : aimedHeight(swing));
  // The swing's path (its aim: the aimed height, less the variant's drop),
  // and the turn (degrees, + up) about its palm at `mid` that takes the
  // point there to that height at the same distance (beyond the lowest or
  // highest path; up to the style's `aim` either way). The path is solved
  // for the aimed height itself: a low aim never moves the body. Made once
  // per swing and aim (kept on the swing, `strokeAim`):
  // the same for every charge, so the weapon's axis does not move as the
  // draw deepens.
  function strokeAimOf(swing, lever) {
    const stroke = strokeOf(swing), v = strokeVariant(swing);
    const aimed = Math.max(SLASH_LOW, strokeAimed(swing, stroke) - v.drop), mid = strokeMid(swing), key = `${aimed}|${mid}|${lever}|${swing.variant}`;
    if (swing.strokeAim && swing.strokeAim.key === key) return swing.strokeAim;
    const fam = v.family || stroke.fallback;
    const path = strokePath(stroke.families[fam], stroke.refs[fam], aimed, mid, lever), pv = pathPalm(path, mid), spot = pathPoint(path, mid, lever);
    const dy = spot[1] - pv[1], dz = spot[2] - pv[2], r = Math.hypot(dy, dz);
    const want = clamp(aimed - pv[1], -0.95 * r, 0.95 * r), most = v.aim ?? stroke.aim;
    const turn = clamp((Math.atan2(want, Math.sqrt(r * r - want * want)) - Math.atan2(dy, dz)) / DEG, -most, most);
    const aim = { key, path, pv, turn, X: Ik.axisTurn(0, -turn * DEG), yaw: v.yaw || 0, floor: (stroke.lowDraw || 0) * clamp01((path.low - LOW_FROM) / (1 - LOW_FROM - 0.1)) };
    swing.strokeAim = aim;
    return aim;
  }
  // A strafing thrust goes to its side by the waist: the whole stroke (`p`,
  // body frame) turned `yaw` degrees about the spine with it, so both hands
  // keep their hold and the point its straight line.
  const strafed = (aim, p) => (aim.yaw ? Ik.apply(Ik.axisTurn(1, aim.yaw * DEG), p) : p);
  // What the arm is solved for at s: the palm `P` and the weapon's way `D`
  // (body frame, the path turned for the aim) and the waist `w` [twist,
  // lean, side] (the path's, in the limits; `side` as given); `ref` the
  // reference arm there.
  function strokeTarget(c, swing, s, lever, side) {
    const aim = strokeAimOf(swing, lever), path = aim.path, w = path.waist, d = c.joint.torso.dofs;
    const tw = clamp(lerp(w[0][0], w[1][0], s) + aim.yaw, d[0].lo + 1, d[0].hi - 1), ln = clamp(lerp(w[0][1], w[1][1], s), d[1].lo + 1, d[1].hi - 1);
    const pv = aim.pv, P = pathPalm(path, s), p = Ik.apply(aim.X, [P[0] - pv[0], P[1] - pv[1], P[2] - pv[2]]);
    return { P: strafed(aim, [p[0] + pv[0], p[1] + pv[1], p[2] + pv[2]]), D: strafed(aim, Ik.apply(aim.X, pathDir(path, s))), w: [tw, ln, path.side ? clamp(lerp(path.side[0], path.side[1], s), d[2].lo + 1, d[2].hi - 1) : side || 0], ref: path.ref(s, new Array(6)) };
  }
  // A stroke's aimed spot (body frame, standing): where its point is at the
  // middle of the active stage of a `kind` `variant` stroke of style
  // `style` charged `charge` (0..1) and aimed with `pitch`, for the weapon
  // row `weapon`.
  function strokeSpot(style, weapon, kind = "light", charge = 0, variant, pitch = 0) {
    const swing = { style, kind, variant: variant || STROKES[style].fallback, aim: { pitch } }, lever = STROKES[style].lever(weapon), aim = strokeAimOf(swing, lever);
    const s = (strokeStart(swing, charge) + 1) / 2, p = pathPoint(aim.path, s, lever), pv = aim.pv; // (the aim known: its floor)
    const r = Ik.apply(aim.X, [p[0] - pv[0], p[1] - pv[1], p[2] - pv[2]]);
    return strafed(aim, [r[0] + pv[0], r[1] + pv[1], r[2] + pv[2]]);
  }
  const spearSpot = (weapon, kind, charge, variant = "thrust", pitch) => strokeSpot("spear", weapon, kind, charge, variant, pitch);
  // The right arm's joints (into q, degrees: shoulder 3, elbow, wrist 2)
  // that put the rear palm on `P` with the shaft along `D` (body frame),
  // the waist at `w`, for a spear `length` ahead: from `ref` (SPEAR_REF
  // along the path) by damped Gauss-Newton on the point's miss and (less,
  // SPEAR_PALM of it) the palm's: where the wrist cannot quite lay the
  // shaft along `D`, the palm gives way and the point keeps to its line;
  // every step held to the joints'
  // limits; a fixed number of steps from the same start, so the same
  // target always gives the same arm.
  const SPEAR_ITER = 10, SPEAR_STEP = 0.05, SPEAR_PALM = 0.15, STROKE_TURN_LEVER = 1.2; // steps; degrees, the derivative's; the palm's miss against the point's
  const SPEAR_R = new Float64Array(6), SPEAR_J = Array.from({ length: 6 }, () => new Float64Array(6));
  function strokeArm(c, w, P, D, length, ref, q, iters = SPEAR_ITER) {
    const dofs = [...c.joint.shoulder.dofs, ...c.joint.elbow.dofs, ...c.joint.wrist.dofs];
    const sh = shoulderOf(c, { torso: w, lift: 0 }), R = sh.Rw, at = sh.at, o = {};
    // (a short weapon's way weighed as a longer one's: its point is not
    // judged by where it is alone but by its travel along the blade)
    const lever = Math.max(length, STROKE_TURN_LEVER);
    const miss = (x, r) => {
      armSword(c, x, o);
      const p = Ik.apply(R, o.p), y = Ik.apply(R, o.y);
      for (let k = 0; k < 3; k++) { const e = p[k] + at[k] - P[k]; r[k] = SPEAR_PALM * e; r[3 + k] = e + lever * (y[k] - D[k]); }
      return r;
    };
    for (let k = 0; k < 6; k++) q[k] = clamp(ref[k], dofs[k].lo, dofs[k].hi);
    const x = new Array(6);
    for (let it = 0; it < iters; it++) {
      miss(q, SPEAR_R);
      for (let j = 0; j < 6; j++) {
        for (let k = 0; k < 6; k++) x[k] = q[k];
        x[j] += SPEAR_STEP;
        const r = miss(x, SPEAR_J[j]);
        for (let k = 0; k < 6; k++) r[k] = (r[k] - SPEAR_R[k]) / SPEAR_STEP;
      }
      // (JᵀJ + λ diag) Δ = −Jᵀ r
      const M = new Array(36), b = new Array(6);
      for (let i = 0; i < 6; i++) {
        let s = 0;
        for (let k = 0; k < 6; k++) s += SPEAR_J[i][k] * SPEAR_R[k];
        b[i] = -s;
        for (let j = 0; j < 6; j++) { let m = 0; for (let k = 0; k < 6; k++) m += SPEAR_J[i][k] * SPEAR_J[j][k]; M[6 * i + j] = m; }
        M[7 * i] = M[7 * i] * 1.01 + 1e-9;
      }
      const dq = solveN(M, b, 6);
      for (let k = 0; k < 6; k++) q[k] = clamp(q[k] + clamp(dq[k], -20, 20), dofs[k].lo, dofs[k].hi);
    }
    return q;
  }
  // M x = b, n × n (row-major), by Gaussian elimination with pivoting.
  function solveN(M, b, n) {
    const A = M.slice(), x = b.slice();
    for (let i = 0; i < n; i++) {
      let p = i;
      for (let r = i + 1; r < n; r++) if (Math.abs(A[n * r + i]) > Math.abs(A[n * p + i])) p = r;
      if (p !== i) { for (let k = 0; k < n; k++) { const t = A[n * i + k]; A[n * i + k] = A[n * p + k]; A[n * p + k] = t; } const t = x[i]; x[i] = x[p]; x[p] = t; }
      const d = A[n * i + i] || 1e-12;
      for (let r = i + 1; r < n; r++) {
        const f = A[n * r + i] / d;
        if (!f) continue;
        for (let k = i; k < n; k++) A[n * r + k] -= f * A[n * i + k];
        x[r] -= f * x[i];
      }
    }
    for (let i = n - 1; i >= 0; i--) {
      let s = x[i];
      for (let k = i + 1; k < n; k++) s -= A[n * i + k] * x[k];
      x[i] = s / (A[n * i + i] || 1e-12);
    }
    return x;
  }
  // The arm at s for a swing (its aim and variant), the waist given.
  const SQ = new Array(6);
  const strokeQ = (c, lever, target, q = SQ) => strokeArm(c, target.w, target.P, target.D, lever, target.ref, q);
  // The spear's guard arm (per rig, once): the rear palm at SPEAR_GUARD's,
  // the shaft its way, the waist upright.
  function spearGuard(c) {
    if (c.spearGuard) return c.spearGuard;
    const g = SPEAR_GUARD, ref = along(SPEAR_REF.level, 0.45, new Array(6));
    return (c.spearGuard = strokeArm(c, [0, 0, 0], g.palm, strokeDir(g.pitch, g.yaw), SPEAR_LENGTH, ref, new Array(6), 60).slice());
  }
  // The one-handed spear's carried arm (per rig, once): the palm at
  // SPEAR1_GUARD's, the shaft its way, the waist upright.
  function spear1Guard(c) {
    if (c.spear1Guard) return c.spear1Guard;
    const g = SPEAR1_GUARD, ref = along(SPEAR1_REF.level, 0.8, new Array(6));
    return (c.spear1Guard = strokeArm(c, [0, 0, 0], g.palm, strokeDir(g.pitch, g.yaw), SPEAR1_LENGTH, ref, new Array(6), 60).slice());
  }
  // The arm of a carried pose `kind` (CARRIES: the dagger's "short") for
  // the waist as `angles` has it, into q (as `apply` poses it with no swing).
  const CQ = { [ARM[0]]: new Float64Array(3), [ARM[1]]: new Float64Array(1), [ARM[2]]: new Float64Array(2) };
  function carriedQ(c, angles, kind, q) {
    solveArm(c, CQ, posedIn(c, angles, null, 0, kind));
    q[0] = CQ[ARM[0]][0]; q[1] = CQ[ARM[0]][1]; q[2] = CQ[ARM[0]][2]; q[3] = CQ[ARM[1]][0]; q[4] = CQ[ARM[2]][0]; q[5] = CQ[ARM[2]][1];
    return q;
  }
  // A stroke's pose at `t` on top of `angles` (see apply) for the style
  // `kind` ("spear", "spear1" or "dagger"): the guard (the spear's own, in
  // two hands or one; a dagger's its carried pose), or the swing along its path:
  // the windup eases (in the joints) from the guard to its start, the waist
  // from motion's to the path's; held, the draw deepens with the charge;
  // the active stage drives on to full extension at an even pace; the
  // recovery eases back to the guard. The legs and the root's lift are
  // motion's, however low the aim.
  const SG = new Array(6);
  // (`held`: the dagger's carried pose, "short" when not given; "side" one
  // of two items carried)
  function strokePose(rig, angles, swing, t, weapon, kind, held = "short") {
    const c = cache(rig), tw = angles.torso;
    const guard = kind === "spear" ? spearGuard(c) : kind === "spear1" ? spear1Guard(c) : carriedQ(c, angles, held, SG.slice());
    const lever = swing && swing.strokeLever > 0 ? swing.strokeLever : kind === "dagger" ? daggerLever(weapon) : spearLength(weapon);
    const ph = swing && known(swing) ? phase(swing, t) : DONE;
    if (swing && ph !== DONE) strokeAimOf(swing, lever); // (its floor first: strokeStart)
    let s, ease = 0;
    if (ph.stage === "windup") { s = strokeStart(swing, 0); ease = smoothstep(ph.u); }
    else if (ph.stage === "hold") { s = strokeStart(swing, ph.u); ease = 1; }
    else if (ph.stage === "active") { s = lerp(strokeStart(swing, swing.charge || 0), 1, rush(swing, ph.u)); ease = 1; }
    else if (ph.stage === "recover") {
      s = lerp(strokeStart(swing, swing.charge || 0), 1, endAt(swing));
      ease = 1 - smoothstep(ph.u);
    }
    if (s === undefined) {
      putArm(angles, ARM, guard);
    } else {
      const target = strokeTarget(c, swing, s, lever, tw[2]);
      tw[0] = lerp(tw[0], target.w[0], ease);
      tw[1] = lerp(tw[1], target.w[1], ease);
      tw[2] = lerp(tw[2], target.w[2], ease);
      const q = strokeQ(c, lever, target);
      putArm(angles, ARM, ease < 1 ? mixQ(guard, q, ease, SG) : q);
    }
    if (angles[FINGERS]) angles[FINGERS][0] = HOLD_CURL;
    return angles;
  }

  // The fists' pose at `t` on top of `angles` (see apply): the guard, or
  // the swing's punching arm (`swing.hand`) along its keys, eased from the
  // guard through the windup and back to it through the recovery (in the
  // joints: both ends are in the limits, and so is every pose between), the
  // other arm in the guard; the waist turned by the punch's keys by the
  // same weight as a sword swing's, else by FIST_GUARD_TWIST on top of
  // motion's. A left punch is the right arm's mirrored (see FIST_KEYS).
  const FQ = new Array(6), FQ0 = new Array(6);
  function fists(rig, angles, swing, t) {
    if (isStomp(swing)) return stomp(rig, angles, swing, t);
    const c = cache(rig), tw = angles.torso, d = c.joint.torso.dofs;
    const left = !!(swing && swing.hand === "left");
    const base = clamp(tw[0] + FIST_GUARD_TWIST, d[0].lo, d[0].hi);
    guardLean = tw[1]; // (motion's: the guard's lean)
    let q = FIST_GUARD, weight = 0;
    if (swing && known(swing)) {
      const span = spanOf(swing), ph = staged(phase(swing, t)), a0 = span.a[0], a1 = span.a[1];
      const w = waistOf(span, ph.stage, ph.u, swing, WAIST);
      weight = w[2];
      tw[0] = clamp(base * (1 - weight) + (left ? -w[0] : w[0]) * weight, d[0].lo, d[0].hi);
      tw[1] = clamp(tw[1] * (1 - weight) + w[1] * weight, d[1].lo, d[1].hi);
      const at = (sig, out) => keyedArm(c, swing, span, sig, out);
      if (ph.stage === "active") q = at(lerp(a0, a1, rush(swing, ph.u)), FQ);
      else if (ph.stage === "windup") q = mixQ(FIST_GUARD, at(a0, FQ0), smoothstep(ph.u), FQ);
      else if (ph.stage === "recover") {
        q = mixQ(at(lerp(a0, a1, endAt(swing)), FQ0), FIST_GUARD, smoothstep(ph.u), FQ);
      }
    } else tw[0] = base;
    const punch = left ? LEFT : ARM, guard = left ? ARM : LEFT;
    putArm(angles, punch, q);
    if (swing && swing.oneArm) {
      // (one arm: the other hand holds an item, its arm left as it was)
      const f = left ? LEFT_FINGERS : FINGERS;
      if (angles[f]) angles[f][0] = FIST_CURL;
      return angles;
    }
    putArm(angles, guard, weight > 0 ? holdGuard(rig, c, angles, guard, base) : FIST_GUARD);
    if (angles[FINGERS]) angles[FINGERS][0] = FIST_CURL;
    if (angles[LEFT_FINGERS]) angles[LEFT_FINGERS][0] = FIST_CURL;
    return angles;
  }
  // ---- the ground blow (the readout and bodies, slice 2) ----
  // A body down on the ground swings one blow per hand, light only, for
  // every weapon: a short arc of the swinging hand's arm in the lying
  // body's own frame (the waist and legs give nothing; the server takes
  // `ground.blow_pm` of the force). Keyed in the arm's joints ([shoulder
  // flex, abd, twist, elbow, wrist pitch, wrist yaw], degrees; the left
  // arm the same numbers, the rig mirrors them): the windup eases from the
  // carried arm to `raised` (the arm up past the head, the elbow bent), a
  // hold keeps it there, the active stage sweeps on to `struck` (down
  // across the body's front, the elbow straightened) at an even pace, the
  // recovery eases back to the carried arm. A guess, not found by a
  // search: it is not aimed (the swing-keys pins do not cover it).
  const GROUND = "ground";
  const GROUND_KEYS = Object.freeze({ raised: [135, 15, 0, 75, 0, 0], struck: [40, 10, 0, 10, 0, 0] });
  const isGround = (swing) => !!swing && swing.variant === GROUND;
  const GQ0 = new Array(6), GQ1 = new Array(6), GQA = new Array(6);
  function groundBlow(angles, swing, t) {
    const arm = swing.hand === "left" ? LEFT : ARM;
    if (!angles[arm[0]] || !angles[arm[1]] || !angles[arm[2]]) return angles;
    const a0 = angles[arm[0]], a1 = angles[arm[1]], a2 = angles[arm[2]];
    GQA[0] = a0[0]; GQA[1] = a0[1]; GQA[2] = a0[2]; GQA[3] = a1[0]; GQA[4] = a2[0]; GQA[5] = a2[1];
    const { raised, struck } = GROUND_KEYS, ph = phase(swing, t);
    let q;
    if (ph.stage === "windup") q = mixQ(GQA, raised, smoothstep(ph.u), GQ0);
    else if (ph.stage === "hold") q = raised;
    else if (ph.stage === "active") q = mixQ(raised, struck, rush(swing, ph.u), GQ0);
    else if (ph.stage === "recover") {
      q = mixQ(mixQ(raised, struck, endAt(swing), GQ1), GQA, smoothstep(ph.u), GQ0);
    } else return angles;
    putArm(angles, arm, q);
    const f = swing.hand === "left" ? LEFT_FINGERS : FINGERS;
    if (angles[f]) angles[f][0] = swing.style === "fists" ? FIST_CURL : HOLD_CURL;
    return angles;
  }

  // ---- the stomp (the fists' finishing blow, crouched) ----
  // The gloves and bare fists finish a body on the floor with the foot: the
  // body rises out of the crouch onto the standing leg (Crouch.posed: the
  // root at STOMP_DROP, Crouch.STOMP_DROP), lifts the other knee (the
  // swing's own side, `swing.hand`: a light the left foot, a heavy the
  // right, as the punches) and drives the heel straight down onto the floor
  // some 0.44 m ahead of the hip. Keyed in that leg's joints ([hip flex,
  // abd, twist, knee bend, foot pitch, roll], degrees; the left leg the
  // same numbers, the rig mirrors them): the windup eases from motion's
  // leg to `lift` (a light's knee to the hip, the heel 0.30 m up; a heavy's
  // higher, 0.44 m, the hip near its limit), a hold keeps it there, the
  // active stage drives on to `plant` at an even pace in the joints (the
  // heel coming down 0.27 m / 0.41 m and 0.06 m on, the toes up: heel
  // first), the recovery eases back to motion's. The arms stay in the
  // fists' guard. Found by a grid over the joints on the sculpted rig (the
  // heel 0.03 m above the floor at the plant, never below it). It does not
  // follow the aim: it lands where the foot comes down.
  const STOMP_KEYS = {
    lift: { light: [88, 0, 0, 90, 10, 0], heavy: [107, 0, 0, 107, 10, 0] },
    plant: [38, 0, 0, 7, -10, 0],
  };
  const STOMP_STEP = [15, 35]; // degrees: [hip flex, knee bend] added at the middle of the recovery
  const SQ0 = new Array(6), SQ1 = new Array(6), SQL = new Array(6);
  function stomp(rig, angles, swing, t) {
    putArm(angles, ARM, FIST_GUARD);
    putArm(angles, LEFT, FIST_GUARD);
    if (angles[FINGERS]) angles[FINGERS][0] = FIST_CURL;
    if (angles[LEFT_FINGERS]) angles[LEFT_FINGERS][0] = FIST_CURL;
    const side = swing.hand === "left" ? "left" : "right", hip = angles[`${side}-leg`], knee = angles[`${side}-knee`], foot = angles[`${side}-foot`];
    if (!hip || !knee || !foot) return angles;
    // motion's leg, as it is under the swing
    SQL[0] = hip[0]; SQL[1] = hip[1]; SQL[2] = hip[2]; SQL[3] = knee[0]; SQL[4] = foot[0]; SQL[5] = foot[1];
    const lift = STOMP_KEYS.lift[swing.kind === "heavy" ? "heavy" : "light"], plant = STOMP_KEYS.plant, ph = phase(swing, t);
    let q;
    if (ph.stage === "windup") q = mixQ(SQL, lift, smoothstep(ph.u), SQ0);
    else if (ph.stage === "hold") q = lift;
    else if (ph.stage === "active") q = mixQ(lift, plant, rush(swing, ph.u), SQ0);
    else if (ph.stage === "recover") {
      // (the foot taken back up and over: the knee and hip bent a little
      // more on the way, STOMP_STEP at the middle, so it never scrapes
      // through the floor)
      const w = smoothstep(ph.u), up = Math.sin(Math.PI * w);
      q = mixQ(mixQ(lift, plant, endAt(swing), SQ1), SQL, w, SQ0);
      q[0] += STOMP_STEP[0] * up; q[3] += STOMP_STEP[1] * up;
    } else return angles;
    hip[0] = q[0]; hip[1] = q[1]; hip[2] = q[2]; knee[0] = q[3]; foot[0] = q[4]; foot[1] = q[5];
    return angles;
  }
  // The striking heel for bone matrices `bones` (Rig.matrices): `base` the
  // back of the heel on the sole of the `hand` side's foot, `tip` the
  // weapon row's length (the fist's 90 mm, a glove's 110) on along the
  // sole toward the toes; the foot's sole lies the ankle's height below its
  // bone (`footSole`, measured once per rig at rest).
  const HEEL_BACK = 0.04, SOLES = new WeakMap();
  function footSole(rig) {
    if (!SOLES.has(rig)) {
      const R = window.Rig, bones = R.pose(rig, { pos: [0, 0, 0], yaw: 0, speed: 0, stride: 0, air: 0, boost: 0, t: 0, vy: 0 });
      const i = rig.parts.findIndex((p) => p.id === "right-foot");
      SOLES.set(rig, i >= 0 ? bones[16 * i + 13] : 0.09);
    }
    return SOLES.get(rig);
  }
  function heel(rig, bones, weapon, hand) {
    const i = rig.parts.findIndex((p) => p.id === `${hand === "left" ? "left" : "right"}-foot`);
    if (i < 0) return blade(rig, bones, weapon, hand);
    const o = 16 * i, h = footSole(rig), len = (Number(weapon && (weapon.length_mm ?? weapon.blade_mm)) || 90) / 1000;
    const at = (z) => [0, 1, 2].map((r) => bones[o + 12 + r] - bones[o + 4 + r] * h + bones[o + 8 + r] * z);
    return { base: at(-HEEL_BACK), tip: at(-HEEL_BACK + len) };
  }

  // The guarding arm while the waist turns for a punch: its upper arm kept
  // turned as it is in the guard (the waist at `base`, motion's lean), in
  // the body's frame, so the guarding fist moves only as far as its
  // shoulder does (the waist's twist and lean are kept small, FIST_WAIST);
  // the elbow and wrist as in the guard. Into FG, in the limits.
  const FG = new Array(6), FG3 = [0, 0, 0];
  let guardLean = 0;
  function holdGuard(rig, c, angles, arm, base) {
    const J = rig.joints[arm[0]], tw = angles.torso;
    const was = Ik.rotation(c.joint.torso, [base, guardLean, tw[2]]), now = Ik.rotation(c.joint.torso, [tw[0], tw[1], tw[2]]);
    Ik.dofs(J, Ik.mul(Ik.tmul(now, was), Ik.rotation(J, FIST_GUARD.slice(0, 3))), FG3);
    for (let k = 0; k < 3; k++) FG[k] = clamp(FG3[k], J.dofs[k].lo, J.dofs[k].hi);
    for (let k = 3; k < 6; k++) FG[k] = FIST_GUARD[k];
    return FG;
  }
  function mixQ(a, b, w, out) {
    for (let k = 0; k < 6; k++) out[k] = lerp(a[k], b[k], w);
    return out;
  }
  function putArm(angles, arm, q) {
    if (!angles[arm[0]] || !angles[arm[1]] || !angles[arm[2]]) return;
    angles[arm[0]][0] = q[0]; angles[arm[0]][1] = q[1]; angles[arm[0]][2] = q[2];
    angles[arm[1]][0] = q[3]; angles[arm[2]][0] = q[4]; angles[arm[2]][1] = q[5];
  }

  // ---- the guard (stage 3B-2): what is held raised across the blows' way ----
  // One family of guard poses per carried style (`guardFamily`: "blade",
  // "blade2", "spear", "spear1", "short" the dagger's, "fists" the gloves'
  // and bare hands'), each three keys (GUARDS: `low`, `mid`, `high`), as
  // CARRIES has them: `p` the grip centre (the palm; the spear's rear palm)
  // from the right shoulder and `y` the weapon's way (the hand's GRIP), in
  // the body's frame, level (they do not turn or lean with the chest);
  // the edge left free. The look sweeps them: `level` −1..1 from low through
  // middle to high (straight between neighbouring keys), and `side` −1..1
  // shifts the guard to that side: the grip centre `side` × the family's
  // `side.m` (metres) along the body's x, the weapon's way turned `side` ×
  // `side.turn` (degrees) about the vertical (+ toward the body's left, +x:
  // a look turned to a greater yaw than the body's). Each pose is solved by
  // the stroke solver the spear's and the dagger's carried arms are
  // (`strokeArm`), from reference arms on a grid of aims made once per rig
  // from the family's carried arm (`guardKeys`), so it is continuous in the
  // aim and inside the joints' limits; blended in the joints from the pose
  // as carried by the guard's weight (`guard`). Found against the figures
  // test/guard-pose.test.mjs checks (the solid across the blows' way and
  // ahead of the body, the left hand on a two-handed weapon, a weight step
  // under 0.08 m at the tip); where the joints' limits leave no room the
  // pose is the nearest they allow (task-4-report.md has the figures). The
  // shapes:
  // The blades and the one-handed spear stand where the clone's slash comes
  // in (Task 5b: it comes down the left side, from high on the left, its
  // blade lying toward the body): the hand left of the centre line before
  // the belly or chest, the weapon out to the left and up, forward of the
  // left arm, so a slash at the guarded height meets the weapon before the
  // arm, the chest or the head (test/guard-meets.test.mjs, from 0.12 m
  // nearer than the clone's stand-off to 0.12 m further).
  // - "blade" (a sword, mace or morning star in one hand): middle, the hand
  //   before the belly left of centre, the blade up and over to the left
  //   past the left shoulder; high, the hand at the chin, the blade standing
  //   up beside the head on the left; low, the hand low on the left, the
  //   blade out across the left side, rising a little (where a slash at the
  //   legs comes down past the left arm). In the left hand it has its own
  //   keys (`left`, given as the right arm's and mirrored into the left):
  //   the weapon still stands out on the body's left, where the slash comes
  //   in, so it meets that slash first at all three levels (tuned against
  //   the right-handed clone's slash only).
  // - "blade2" (the same in two hands, the right hand upper): the hands left
  //   of the centre line, where the left hand reaches the handle below the
  //   right (`offHand`), the blade as the one-handed one's (low: the right
  //   arm is at its limits there, so the look's side barely moves it, 2-28
  //   mm: test/guard-pose.test.mjs exempts it by name).
  // - "spear" (in two hands, the right hand rear): the right hand out at the
  //   shoulder, the shaft across the body sloping a little down to the left
  //   (where the left hand, `twoHands`, can hold it), from before the belly
  //   to before the chest: higher, the left hand cannot hold it.
  // - "spear1" (in one hand): the shaft across, rising to the left, the
  //   hand by the right hip, from the hips to the chest.
  // - "short" (the dagger): held out in front, the point up and toward the
  //   foe (it covers almost nothing, as a dagger does).
  // The dagger and the one-handed spear in the left hand are the right
  // hand's guard mirrored, on the body's right: the wrong side for the
  // clone's slash.
  // - "fists": a boxing guard, both forearms up, the fists before the chin
  //   (high: before the brow; low: before the chest, about 1.3 m: the
  //   joints take them no lower with the forearms up); the left arm the
  //   right's mirrored.
  const GUARDS = {
    blade: {
      low: { p: [0.271, -0.533, 0.328], y: [0.82, 0.559, 0.126] },
      mid: { p: [0.255, -0.433, 0.272], y: [0.527, 0.816, 0.236] },
      high: { p: [0.179, -0.12, 0.228], y: [0.413, 0.856, 0.312] },
      left: {
        low: { p: [0.15, -0.654, 0.32], y: [0.503, 0.821, 0.271] },
        mid: { p: [0.081, -0.477, 0.322], y: [0.346, 0.923, 0.17] },
        high: { p: [0.377, 0.052, 0.291], y: [-0.381, 0.879, 0.288] },
      },
      side: { m: 0.11, turn: 0 },
    },
    blade2: {
      low: { p: [0.289, -0.448, 0.296], y: [0.894, 0.353, 0.276] },
      mid: { p: [0.246, -0.358, 0.281], y: [0.628, 0.73, 0.27] },
      high: { p: [0.23, -0.289, 0.345], y: [0.155, 0.982, 0.112] },
      side: { m: 0.06, turn: 5 },
    },
    spear: {
      low: { p: [-0.32, -0.072, 0.175], y: [0.905, -0.331, 0.265] },
      mid: { p: [-0.398, -0.067, 0.291], y: [0.916, -0.203, 0.22] },
      high: { p: [-0.408, 0.067, 0.187], y: [0.961, -0.355, 0.309] },
      side: { m: 0.06, turn: 0 },
    },
    spear1: {
      low: { p: [-0.059, -0.504, 0.238], y: [0.939, 0.32, 0.126] },
      mid: { p: [-0.133, -0.31, 0.275], y: [0.894, 0.336, 0.297] },
      high: { p: [-0.153, -0.215, 0.322], y: [0.881, 0.386, 0.274] },
      side: { m: 0.1, turn: 0 },
    },
    short: {
      low: { p: [0.06, -0.45, 0.289], y: [0.132, 0.476, 0.87] },
      mid: { p: [0.06, -0.226, 0.34], y: [0.102, 0.672, 0.734] },
      high: { p: [0.07, -0.06, 0.46], y: [0.047, 0.935, 0.351] },
      side: { m: 0.1, turn: 0 },
    },
    fists: {
      low: { p: [0.099, -0.06, 0.33], y: [-0.372, 0.586, -0.72] },
      mid: { p: [0.11, 0.093, 0.326], y: [-0.505, 0.224, -0.834] },
      high: { p: [0.119, 0.278, 0.275], y: [-0.372, 0.034, -0.928] },
      side: { m: 0.1, turn: 0 },
    },
    // "shield" (stage 3D-3, Task 8: a row with a plate, in either hand):
    // the shield arm comes up across the front, the forearm level before
    // the chest, the elbow out at its own side, the grip upright in the
    // fist, so the plate (`plate`: its face the side `n` points to, ruling
    // S5) stands before the body facing the foe, the other arm left where
    // it was. Its keys are the arm's own angles (shoulder flexion,
    // abduction, twist, elbow, wrist flexion, deviation; degrees; the
    // right arm's, the left arm taking the same numbers, its mirror image
    // as `leftHanded` has it), by look `level`, joined straight in the
    // joints between neighbours (inside the limits all the way, as the
    // limits are each a range): found by search against
    // test/guard-pose.test.mjs's figures (the face within 25° of forward,
    // no plate corner within 0.03 m of the head, torso or thighs). `mid`
    // faces forward with the middle before the chest; `high` covers the
    // head (the round shield's top over 1.75 m), reached through keys at
    // 0.5 to 0.9: the wrist turns over from one side to the other between
    // 0.625 and 0.63, where the face swings out to 25.5° off forward (the
    // arm's limits leave no way to hold it nearer: the shoulder's
    // abduction and twist are at theirs), elsewhere within 14°; `low` the
    // thighs (its low end at 0.58 m: the arm's reach standing, ruling S7;
    // crouching covers lower). A plate ONE_POSITION_MM or more along (the kite) has one
    // raised position, `mid`, whatever the look. No `side`: the look's
    // turn does not move it.
    shield: {
      low: [3.4, -12.5, -60, 10.5, 50, -20],
      mid: [18.2, -21, -60, 94.8, -45.4, -18.5],
      high: [39.7, -30, -60, 145, 50, 20],
      keys: [
        [-1, "low"], [-0.5, [22.7, -22.2, -60, 54.5, 2.3, -19.3]], [0, "mid"],
        [0.5, [19.1, -30, -60, 106, -50, -13.8]], [0.6, [14, -30, -60, 130.7, -39.5, -20]], [0.61, [14, -30, -60, 132.8, -43.4, -19.9]],
        [0.62, [18.3, -30, -59.8, 117.5, -50, -14.7]], [0.625, [14.5, -30, -60, 131.5, -50, -20]], [0.63, [22.9, -30, -60, 145, 50, 18.8]],
        [0.635, [23.8, -30, -60, 145, 50, 20]], [0.64, [24.5, -29, -60, 145, 50, 20]], [0.66, [24.8, -29.3, -60, 145, 50, 20]],
        [0.7, [26, -29.5, -59.8, 143.2, 50, 20]], [0.8, [27.8, -29.3, -59.9, 143.5, 50, 19.8]], [0.9, [28.8, -30, -60, 145, 50, 20]],
        [1, "high"],
      ],
      // the one-position plate (the kite) crouched: its middle key with the
      // shoulder a little further forward, so the point clears the thighs
      // that a crouch brings forward under it (eased in by `kiteCrouch`;
      // found by search against test/guard-pose.test.mjs at a 0.3 m crouch:
      // every corner 0.04 m clear, the face 10° off forward)
      crouched: [21.4, -20.9, -60.1, 95, -42.8, -18.8],
    },
    // "shield" with a shield in each hand (`guard`'s `pair`): the two
    // plates cannot both stand before the middle of the body (each 0.6 m
    // across), so each is raised before its own side, its whole plate on
    // that side of the centre plane, the face forward; low, middle and
    // high as the one shield's (the kite: the middle), joined straight in
    // the joints. Found by search against test/guard-pose.test.mjs's
    // figures (no corner across the centre plane, the face within 25° of
    // forward, no corner within 0.03 m of the head, torso or thighs).
    shieldPair: {
      low: [-5.2, 9.4, -56.4, 23.1, 46.9, -15.9],
      mid: [-34.7, 74.2, -49.4, 126.2, 23.3, -2.7],
      high: [2.1, 75.9, -52, 142, -47, -17],
    },
  };
  const ONE_POSITION_MM = 1000;
  // Walking, the thigh swung forward would meet a low shield: the shield's
  // level is held at least SHIELD_LIFT above the lowest, in proportion as
  // the more forward thigh's flexion passes HIP_FREE degrees, fully at
  // HIP_FREE + HIP_SPAN (standing, nothing changes). And as it rises the
  // shoulder leads (SHIELD_LEAD × the weight, at most 1), so the plate
  // comes up before it comes across the legs.
  // The thigh's swing is the gait's, not a crouch's: a crouch flexes both
  // thighs alike, so what the back thigh flexes past HIP_FREE is taken off
  // the forward one's (a walking stride's back thigh flexes at most some
  // 8°; standing crouched the swing is then at most HIP_FREE: no walking
  // lift). Crouched, the thighs come forward under the low guard: there
  // the floor is only as high as clears them, CROUCH_RISE levels per degree
  // that both thighs flex past CROUCH_FREE (found against
  // test/guard-pose.test.mjs: every crouch to 0.3 m, its plate clear of
  // the thighs and its low end lower than standing's: ruling S7,
  // crouching covers lower).
  const SHIELD_LIFT = 0.35, HIP_FREE = 5, HIP_SPAN = 25, SHIELD_LEAD = 1.6, CROUCH_FREE = 8, CROUCH_RISE = 0.009;
  // The kite (one position) crouched: how far its arm is eased from `mid`
  // to `crouched`, 0..1, as both thighs flex past CROUCH_FREE, fully at
  // CROUCH_FREE + KITE_CROUCH_SPAN degrees (a 0.3 m crouch flexes them some
  // 60°); walking (one thigh) never.
  const KITE_CROUCH_SPAN = 52;
  const kiteCrouch = (angles) => {
    const l = angles["left-leg"] ? angles["left-leg"][0] : 0, r = angles["right-leg"] ? angles["right-leg"][0] : 0;
    return clamp((Math.min(l, r) - CROUCH_FREE) / KITE_CROUCH_SPAN, 0, 1);
  };
  const shieldFloor = (angles) => {
    const l = angles["left-leg"] ? angles["left-leg"][0] : 0, r = angles["right-leg"] ? angles["right-leg"][0] : 0;
    const f = Math.max(l, r) - Math.max(0, Math.min(l, r) - HIP_FREE);
    const walk = -1 + SHIELD_LIFT * clamp((f - HIP_FREE) / HIP_SPAN, 0, 1), crouch = -1 + CROUCH_RISE * Math.max(0, Math.min(l, r) - CROUCH_FREE);
    return Math.max(walk, crouch);
  };
  // The shield's guard arm (q, degrees, as GUARDS.shield keys it) for the
  // look's `level`, into q.
  // With `pair` (a shield in each hand) the pair's keys (GUARDS.shieldPair:
  // low, mid, high, straight between).
  function shieldArm(level, q, pair) {
    if (pair) {
      const g = GUARDS.shieldPair, l = clamp(level, -1, 1), a = g.mid, b = l < 0 ? g.low : g.high, u = Math.abs(l);
      for (let k = 0; k < 6; k++) q[k] = a[k] + (b[k] - a[k]) * u;
      return q;
    }
    const g = GUARDS.shield, ks = g.keys, l = clamp(level, -1, 1), at = (k) => (typeof k[1] === "string" ? g[k[1]] : k[1]);
    let i = 0;
    while (i < ks.length - 2 && l > ks[i + 1][0]) i++;
    const a = at(ks[i]), b = at(ks[i + 1]), u = clamp((l - ks[i][0]) / (ks[i + 1][0] - ks[i][0]), 0, 1);
    for (let k = 0; k < 6; k++) q[k] = a[k] + (b[k] - a[k]) * u;
    return q;
  }
  // The guard family of the weapon row `weapon` held with `grip` hands (see
  // GUARDS): its carried style (`carryOf`); holding nothing (null), the
  // fists'.
  // A shield's is "shield" (a row with a plate). A family with no keys is
  // a fault, thrown, never hidden behind the blade's guard.
  function guardFamily(weapon, grip) {
    const k = weapon ? carryOf(weapon, grip) : "fists";
    if (GUARDS[k]) return k;
    throw new Error(`Attack.guardFamily: no guard keys for the family "${k}"`);
  }
  // The guard's grip centre `P` and weapon way `D` for the aim, body frame,
  // standing (from the right shoulder for the waist `w`, the lift left out:
  // strokeArm's frame), into o. `byLevel`: straight from the middle key to
  // the low one (level < 0) or the high one (level > 0).
  const byLevel = (l, lo, mi, hi) => (l < 0 ? mi + (mi - lo) * l : mi + (hi - mi) * l);
  // With `left` and a family that has `left` keys (a one-handed weapon in
  // the left hand): those keys, mirrored into the right arm's problem (the
  // waist mirrored by the caller, as `apply`'s left hand is solved).
  function guardAt(c, family, level, side, w, o, left) {
    const g = GUARDS[family], keys = left && g.left ? g.left : g, f = keys === g ? 1 : -1;
    const l = clamp(level, -1, 1), s = clamp(side, -1, 1), th = s * g.side.turn * DEG;
    const cs = Math.cos(th), sn = Math.sin(th), at = shoulderOf(c, { torso: w, lift: 0 }).at;
    const y = [0, 0, 0];
    for (let k = 0; k < 3; k++) y[k] = byLevel(l, keys.low.y[k], keys.mid.y[k], keys.high.y[k]) * (k === 0 ? f : 1);
    const d = norm(y);
    o.P = [0, 1, 2].map((k) => at[k] + byLevel(l, keys.low.p[k], keys.mid.p[k], keys.high.p[k]) * (k === 0 ? f : 1));
    o.P[0] += s * g.side.m;
    o.D = [d[0] * cs + d[2] * sn, d[1], d[2] * cs - d[0] * sn];
    return o;
  }
  // Each family's guard arms on a grid of aims (GUARD_LEVELS × GUARD_SIDES),
  // the body upright, made once per rig by the stroke solver (`strokeArm`,
  // as the spear's and the dagger's carried arms are, GUARD_KEY_ITER
  // steps): the middle from the family's carried arm (`carriedArm`), then
  // outward, each from the key it grows from, so the keys keep the carried
  // arm's elbow and turn and neighbouring keys stay close. The weapon's way
  // weighs as a lever of GUARD_LEVER (strokeArm's, a weapon of any length).
  const GUARD_LEVELS = [-1, -0.5, 0, 0.5, 1], GUARD_SIDES = [-1, 0, 1], GUARD_KEY_ITER = 60, GUARD_ITER = 8, GUARD_LEVER = 1.2;
  function guardKeys(c, family, left) {
    const kept = c.guards || (c.guards = {}), name = left && GUARDS[family].left ? `${family}|left` : family;
    if (kept[name]) return kept[name];
    const nl = GUARD_LEVELS.length, ns = GUARD_SIDES.length, q = new Float64Array(6 * nl * ns), upright = [0, 0, 0];
    const ci = (nl - 1) / 2, cj = (ns - 1) / 2, order = [], done = new Uint8Array(nl * ns);
    for (let i = 0; i < nl; i++) for (let j = 0; j < ns; j++) order.push([i, j]);
    order.sort((a, b) => Math.abs(a[0] - ci) + Math.abs(a[1] - cj) - Math.abs(b[0] - ci) - Math.abs(b[1] - cj));
    for (const [i, j] of order) {
      // (from a done neighbour nearer the middle; the middle from the carried arm)
      let from = carriedArm(c, family);
      for (const [ii, jj] of [[i + Math.sign(ci - i), j], [i, j + Math.sign(cj - j)]]) {
        const k = ii * ns + jj;
        if ((ii !== i || jj !== j) && done[k]) { from = Array.from(q.subarray(6 * k, 6 * k + 6)); break; }
      }
      const o = guardAt(c, family, GUARD_LEVELS[i], GUARD_SIDES[j], upright, {}, left);
      q.set(strokeArm(c, upright, o.P, o.D, GUARD_LEVER, from, new Array(6), GUARD_KEY_ITER), 6 * (i * ns + j));
      done[i * ns + j] = 1;
    }
    return (kept[name] = q);
  }
  // The family's carried arm, standing (shoulder, elbow, wrist, degrees).
  function carriedArm(c, family) {
    if (family === "spear") return spearGuard(c);
    if (family === "spear1") return spear1Guard(c);
    if (family === "fists") return FIST_GUARD;
    return carriedQ(c, { torso: [0, 0, 0], lift: 0 }, family, new Array(6));
  }
  // The family's guard arm (shoulder, elbow, wrist: q, degrees) for the aim
  // and the waist `angles` has (the right arm's; mirror the waist first for
  // the left): strokeArm from the keys' arm, blended for the aim.
  const GO = {}, GREF = new Array(6);
  function guardArm(c, angles, family, level, side, q, left) {
    const keys = guardKeys(c, family, left), o = guardAt(c, family, level, side, angles.torso, GO, left);
    const nl = GUARD_LEVELS.length, ns = GUARD_SIDES.length;
    const li = (clamp(level, -1, 1) + 1) * ((nl - 1) / 2), i = Math.min(nl - 2, Math.floor(li)), u = li - i;
    const sj = (clamp(side, -1, 1) + 1) * ((ns - 1) / 2), j = Math.min(ns - 2, Math.floor(sj)), v = sj - j;
    const a = 6 * (i * ns + j), b = a + 6, e = a + 6 * ns, f = e + 6;
    for (let k = 0; k < 6; k++) GREF[k] = (1 - u) * ((1 - v) * keys[a + k] + v * keys[b + k]) + u * ((1 - v) * keys[e + k] + v * keys[f + k]);
    return strokeArm(c, angles.torso, o.P, o.D, GUARD_LEVER, GREF, q, GUARD_ITER);
  }
  // Arm `arm` of `angles` moved from where it is toward `q` by `w`, each
  // joint held to its limits.
  function blendArm(rig, angles, arm, q, w) { blendJoints(rig, angles, arm, q, w, 0); }
  // The same from the arm's joint `from` on (0 the shoulder, 1 the elbow).
  function blendJoints(rig, angles, arm, q, w, from) {
    if (!angles[arm[0]] || !angles[arm[1]] || !angles[arm[2]]) return;
    let n = from === 1 ? 3 : 0;
    for (const id of arm.slice(from)) {
      const a = angles[id], d = rig.joints[id].dofs;
      for (let i = 0; i < a.length; i++, n++) a[i] = clamp(a[i] + (q[n] - a[i]) * w, d[i].lo, d[i].hi);
    }
  }
  // The guard on the pose `angles` (as posed: the carried pose, `apply`'s,
  // or for bare hands the arms as motion has them), in place, toward the
  // guard of `weapon` (a row; null: bare hands) held in `hand` ("left" or
  // "right") with `grip` hands, for `aim` ({ level, side }, −1..1: see
  // GUARDS), by `weight` (0..1: how far it has risen), blended in the
  // joints. Weight 0 (or none) changes nothing, not a bit. It poses the
  // weapon arm only (never the waist, the legs or the lift); both arms for
  // the fists; in the left hand (a one-handed weapon) the right-handed
  // guard mirrored, as `apply` mirrors (the waist mirrored to solve it, the
  // aim's side swapped). The second hand of a two-handed grip is not posed
  // here: `twoHands` / `offHand` follow the weapon afterwards. Returns
  // `angles`.
  // `pair` (optional): a shield in each hand, each raised before its own
  // side (GUARDS.shieldPair; `guards` says when).
  const GQ = new Array(6);
  function guard(rig, angles, weapon, hand, grip, aim, weight, pair) {
    if (!(weight > 0) || !angles.torso) return angles;
    const w = Math.min(1, weight), c = cache(rig), family = guardFamily(weapon, grip), tw = angles.torso;
    const level = aim && Number.isFinite(aim.level) ? aim.level : 0, side = aim && Number.isFinite(aim.side) ? aim.side : 0;
    const mirrored = (s, left) => { tw[0] = -tw[0]; tw[2] = -tw[2]; guardArm(c, angles, family, level, s, GQ, left); tw[0] = -tw[0]; tw[2] = -tw[2]; return GQ; };
    if (family === "fists") {
      blendArm(rig, angles, ARM, guardArm(c, angles, family, level, side, GQ), w);
      blendArm(rig, angles, LEFT, mirrored(-side), w);
      for (const f of [FINGERS, LEFT_FINGERS]) if (angles[f]) angles[f][0] += (FIST_CURL - angles[f][0]) * w;
      return angles;
    }
    if (family === "shield") {
      // (the kite, ONE_POSITION_MM or more along: one position, the middle)
      const pl = plateOf(weapon), arm = hand === "left" ? LEFT : ARM;
      const one = !!pl && pl.high - pl.low >= ONE_POSITION_MM;
      shieldArm(one ? 0 : Math.max(level, shieldFloor(angles)), GQ, !!pair);
      // (crouched, the kite's arm eased toward its crouched key: kiteCrouch)
      if (one && !pair) {
        const u = kiteCrouch(angles), k = GUARDS.shield.crouched;
        for (let i = 0; i < 6; i++) GQ[i] += (k[i] - GQ[i]) * u;
      }
      if (angles[arm[0]]) {
        // (the shoulder ahead of the elbow and wrist)
        const sh = angles[arm[0]], d = rig.joints[arm[0]].dofs, ws = Math.min(1, w * SHIELD_LEAD);
        for (let i = 0; i < 3; i++) sh[i] = clamp(sh[i] + (GQ[i] - sh[i]) * ws, d[i].lo, d[i].hi);
        blendJoints(rig, angles, arm, GQ, w, 1);
      }
      return angles;
    }
    if (hand === "left" && family !== "spear" && family !== "blade2") blendArm(rig, angles, LEFT, mirrored(-side, true), w);
    else blendArm(rig, angles, ARM, guardArm(c, angles, family, level, side, GQ), w);
    return clear(rig, angles, weapon, null, FIRM_CUT);
  }

  // Every guarding item of `list` ([{ hand, row, grip }]: Guard.raised's)
  // raised on `angles` (`guard`, each its own arm), by `weight`, toward
  // `aim`: with a shield in each hand, each before its own side (`pair`:
  // GUARDS.shieldPair), the two plates kept apart. Returns `angles`.
  function guards(rig, angles, list, aim, weight) {
    const items = (list || []).filter((g) => g && g.row);
    const pair = items.length === 2 && items[0].hand !== items[1].hand && items.every((g) => !!plateOf(g.row));
    for (const g of items) guard(rig, angles, g.row, g.hand, g.grip, aim, weight, pair);
    return angles;
  }

  // The live weapon's lag (the force model, slice 1: Live.step): the arm
  // that carries the weapon (`hand`'s; a weapon in two hands the right's,
  // the other hand following it after: offHand, twoHands) turned about its
  // shoulder by `yaw` (radians, about the chest's up, + toward the body's
  // left) and `pitch` (about its left-right axis, + up), in place, then held
  // in its limits. With no lag, not a bit changes. Returns `angles`.
  function lagArm(rig, angles, hand, yaw, pitch) {
    if (!yaw && !pitch) return angles;
    const key = hand === "left" ? "upper-left-arm" : "upper-right-arm", j = rig.joints[key], q = angles[key];
    if (!j || !q) return angles;
    const L = Ik.mul(Ik.axisTurn(1, yaw || 0), Ik.axisTurn(0, -(pitch || 0)));
    Ik.dofs(j, Ik.mul(L, Ik.rotation(j, q)), q);
    return window.Rig.clamp(rig, angles);
  }

  // The sword as posed for the angle set `a` (after `apply`) and the swing
  // at `t`, in the body frame: { p, y, z, origin, normal } (see posedIn).
  // Right-handed only: it reads the right arm's frame and ignores
  // `swing.hand` (a left-handed swing's sword is its right twin's mirrored;
  // use `blade` or `swordMatrix` with the hand for where it really is).
  function posed(rig, a, swing, t) {
    const o = posedIn(cache(rig), a, swing, t);
    return { p: o.p, y: o.y, z: o.z, origin: o.origin, normal: o.normal };
  }

  // How far ahead of the palm (mm, along the grip) the weapon row's base
  // is: a one-handed weapon's grip is in the fist and its base (the
  // guard) `grip_mm` ahead; the spear's base is the rear hand itself, held
  // a third of the way up, its `grip_mm` the butt behind (in one hand,
  // "spear1", the hand at its middle: the same).
  const baseAhead = (weapon) => { const st = style(weapon); return st === "spear" || st === "spear1" ? 0 : Number(weapon.grip_mm) || 0; };
  // The weapon in world metres for bone matrices `bones` (Rig.matrices) and
  // the weapon row: `base` where it leaves the grip (the spear's: the rear
  // palm), `tip` its far end, `length_mm` further on (a row without it:
  // `blade_mm`). The fists' (the
  // gloves: style "fists"): the striking `hand`'s ("left" or "right"; the
  // right when not given) from its wrist, `length_mm` along the hand toward
  // the knuckles. Any other weapon in the left `hand`: in the left hand's
  // frame (GRIP_L, PALM_L): the left hand's bone is the right's mirror
  // image (rig.js's joint sign), so the grip direction is the same numbers
  // and only the palm's offset is mirrored.
  // A shield's (a row with a plate, `plateOf`): its base and tip are the
  // outline's points (0, its low end along) and (0, its high end) as
  // `plate` places them.
  function blade(rig, bones, weapon, hand) {
    const pl = plateOf(weapon);
    if (pl) {
      const f = plateFrame(rig, bones, pl, hand);
      return { base: f.at(0, pl.low), tip: f.at(0, pl.high) };
    }
    if (style(weapon) === "fists") {
      const c = cache(rig), h = 16 * (hand === "left" ? c.leftHand : c.hand), len = (Number(weapon.length_mm ?? weapon.blade_mm) || 0) / 1000;
      const base = [bones[h + 12], bones[h + 13], bones[h + 14]];
      return { base, tip: [0, 1, 2].map((r) => base[r] - bones[h + 4 + r] * len) };
    }
    const left = hand === "left" && style(weapon) !== "spear", c = cache(rig), o = 16 * (left ? c.leftHand : c.hand);
    const axis = (v) => [0, 1, 2].map((r) => bones[o + r] * v[0] + bones[o + 4 + r] * v[1] + bones[o + 8 + r] * v[2]);
    const d = axis(left ? GRIP_L : GRIP), palm = axis(left ? PALM_L : PALM);
    const at = (mm) => [0, 1, 2].map((r) => bones[o + 12 + r] + palm[r] + (d[r] * mm) / 1000);
    const from = baseAhead(weapon);
    return { base: at(from), tip: at(from + (weapon.length_mm ?? weapon.blade_mm)) };
  }

  // (Solid bodies, slice 3: whatever meets first) Which way weapon row
  // `weapon`'s edge faces in the world for bone matrices `bones`, held in
  // `hand` as `blade` holds it: EDGE in the hand's frame (EDGE_L in the
  // left), a unit vector, across the blade; null for a shield or the fists
  // (nothing to turn flat). A strike line's ` x` tail (the server's
  // strike::flat_on).
  function edge(rig, bones, weapon, hand) {
    if (!weapon || plateOf(weapon) || style(weapon) === "fists") return null;
    const left = hand === "left" && style(weapon) !== "spear", c = cache(rig), o = 16 * (left ? c.leftHand : c.hand);
    const e = left ? EDGE_L : EDGE;
    const v = [0, 1, 2].map((r) => bones[o + r] * e[0] + bones[o + 4 + r] * e[1] + bones[o + 8 + r] * e[2]);
    const l = Math.hypot(v[0], v[1], v[2]);
    return l > 0 ? v.map((x) => x / l) : null;
  }

  // The weapon arm's give after a clash (3B-1): angle set `a` (posed:
  // the carried pose or the swing's, before a second hand follows it)
  // changed in place so that weapon row `weapon`'s tip, held by `hand`
  // (the spear in the right hand's frame, as `blade` has it), moves about
  // `amount` (0..1, Bout.giving's) × `metres` (the `clash.give_mm` knob;
  // GIVE_M when not given) along `dir` (unit, world) for
  // the body at `root` ({ yaw, pitch?, roll? }): the arm's shoulder, elbow
  // and wrist turned by the step along the arm's own motion (its Jacobian,
  // transposed) that best moves the tip so, each by at most GIVE_MOST_DEG,
  // then every joint held to its limits (Rig.clamp). With no `amount` (0),
  // no `metres` (0), no weapon or no direction, `a` is not touched.
  // Returns `a`.
  const GIVE_M = 0.3, GIVE_MOST_DEG = 45;
  const GIVE_ARMS = { right: ["upper-right-arm", "lower-right-arm", "right-hand"], left: ["upper-left-arm", "lower-left-arm", "left-hand"] };
  function give(rig, a, weapon, hand, root, dir, amount, metres = GIVE_M) {
    if (!(amount > 0) || !(metres > 0) || !weapon || !dir) return a;
    const { Rig } = window;
    const keys = GIVE_ARMS[hand === "left" && style(weapon) !== "spear" ? "left" : "right"].filter((k) => a[k] && rig.joints[k]);
    Rig.clamp(rig, a);
    const at = { pos: [0, 0, 0], yaw: root.yaw || 0, pitch: root.pitch || 0, roll: root.roll || 0 };
    const tip = () => blade(rig, Rig.matrices(rig, at, a), weapon, hand).tip;
    const t0 = tip(), cols = [];
    for (const k of keys) {
      for (let i = 0; i < a[k].length; i++) {
        const was = a[k][i];
        a[k][i] = was + 1; // (a degree)
        const t = tip();
        a[k][i] = was;
        cols.push({ k, i, d: [t[0] - t0[0], t[1] - t0[1], t[2] - t0[2]] });
      }
    }
    const dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
    const e = dir.map((x) => x * metres * amount), g = cols.map((c) => dot(c.d, e));
    const m = [0, 0, 0];
    cols.forEach((c, n) => { for (let r = 0; r < 3; r++) m[r] += c.d[r] * g[n]; });
    const mm = dot(m, m);
    if (!(mm > 0)) return a;
    const step = dot(e, m) / mm;
    cols.forEach((c, n) => { a[c.k][c.i] += clamp(g[n] * step, -GIVE_MOST_DEG, GIVE_MOST_DEG); });
    return Rig.clamp(rig, a);
  }

  // The blade at `n` evenly spaced points of the active stage, from `fromU`
  // to 1, for the body at `root` with the motion angles `baseAngles` (left
  // untouched), aimed as the swing is. Ignores `stoppedAt`: this is where
  // the swing would go. `swing` may be one made by `start` just to ask; a
  // held one is taken as let go at the end of its windup (to ask where it
  // would go let go now, pass `release` of a copy).
  function path(rig, root, baseAngles, weapon, swing, fromU, n) {
    const out = [], bones = new Float32Array(16 * rig.bones.length);
    const a = { lift: baseAngles.lift, speed: baseAngles.speed };
    const at = { ...swing, stoppedAt: null };
    if (at.held) release(at, at.t0 + at.windup);
    for (let i = 0; i < n; i++) {
      const u = n === 1 ? fromU : fromU + ((1 - fromU) * i) / (n - 1);
      for (const key in rig.joints) a[key] = Float64Array.from(baseAngles[key]);
      posedArm(rig, a, at, activeStart(at) + u * at.active);
      if (!isGround(at)) clear(rig, a, weapon, at.style, firmness(at, activeStart(at) + u * at.active));
      const m = window.Rig.matrices(rig, root, window.Rig.clamp(rig, a), bones);
      out.push(isStomp(at) ? heel(rig, m, weapon, at.hand) : blade(rig, m, weapon, at.hand));
    }
    return out;
  }

  // A punch carries through: a blunt blow spends its momentum over the
  // travel left after it first touches, so a fist that touched late in its
  // stroke would only bruise. The strike's path for the fists (style
  // "fists") goes on CARRY metres past the end of the active stage, in
  // CARRY_STEPS more samples, along `toward` (the punch's final direction:
  // `endTravel`; when not given, the knuckles' travel over the last two
  // samples, or the hand's axis if they barely moved); the drawn punch is
  // unchanged. Other weapons' paths are returned as they are.
  const CARRY = 0.1, CARRY_STEPS = 3;
  function carryThrough(samples, weapon, toward) {
    if (style(weapon) !== "fists" || samples.length < 2) return samples;
    const n = samples.length, last = samples[n - 1];
    let d = toward && Math.hypot(...toward) > 0 ? toward : sub3(last.tip, samples[Math.max(0, n - 3)].tip);
    if (Math.hypot(...d) < 0.005) d = sub3(last.tip, last.base);
    const l = Math.hypot(...d);
    if (!(l > 0)) return samples;
    const out = samples.slice();
    for (let i = 1; i <= CARRY_STEPS; i++) {
      const k = (CARRY * i) / CARRY_STEPS / l;
      out.push({ base: last.base.map((v, j) => v + d[j] * k), tip: last.tip.map((v, j) => v + d[j] * k) });
    }
    return out;
  }
  // The weapon tip's travel over the last END_SPAN of the active stage
  // (world metres, as `path` places it): a punch's final direction.
  const END_SPAN = 0.15;
  function endTravel(rig, root, baseAngles, weapon, swing) {
    const p = path(rig, root, baseAngles, weapon, swing, 1 - END_SPAN, 2);
    return sub3(p[1].tip, p[0].tip);
  }
  const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

  // Whether the swing drives its head straight in, so that a strike begun
  // with the head already in a body starts outside the skin (Cut.fromSkin):
  // every spear thrust (in two hands or one), every punch, every dagger stab, and a pointed
  // blade's stab or lunge.
  function drivesIn(swing, weapon) {
    const st = style(weapon);
    if (st === "spear" || st === "spear1" || st === "fists" || st === "dagger") return true;
    const zones = zonesOf(weapon), last = zones[zones.length - 1];
    return !!(last && last.pointed) && (swing.variant === "stab" || swing.variant === "lunge");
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
  // model (or any weapon's, laid out as it: Weapons.model), at
  // `voxelMetres` per cell, in the right hand for bone matrices `bones`:
  // the blade's centre line runs from `blade`'s base to its tip, its width
  // along EDGE. In the left `hand` (the right when not given): the left
  // hand's frame (GRIP_L, EDGE_L, ACROSS_L, PALM_L: the bone carries the
  // mirror, only the palm's offset is mirrored), the matrix right-handed
  // (determinant +1) so the model is not drawn inside out.
  function swordMatrix(rig, bones, weapon, voxelMetres, out, hand) {
    out = out || new Float32Array(16);
    const left = hand === "left" && style(weapon) !== "spear", c = cache(rig), o = 16 * (left ? c.leftHand : c.hand);
    const axis = (v) => [0, 1, 2].map((r) => bones[o + r] * v[0] + bones[o + 4 + r] * v[1] + bones[o + 8 + r] * v[2]);
    const x = axis(left ? EDGE_L : EDGE), y = axis(left ? GRIP_L : GRIP), z = axis(left ? ACROSS_L : [1, 0, 0]), palm = axis(left ? PALM_L : PALM);
    const lift = baseAhead(weapon) / 1000 + voxelMetres / 2, side = voxelMetres / 2;
    for (let r = 0; r < 3; r++) {
      out[r] = x[r]; out[4 + r] = y[r]; out[8 + r] = z[r];
      out[12 + r] = bones[o + 12 + r] + palm[r] + y[r] * lift + x[r] * side;
    }
    out[3] = 0; out[7] = 0; out[11] = 0; out[15] = 1;
    return out;
  }

  // ---- shields (stage 3D-3) ----
  // A row's plate, checked: { outline ([across, along] mm), half (half
  // thickness, m), halfMm, hold ([across, along] mm, where the palm holds
  // it), face (its face's material), low, high (the outline's least and
  // greatest along, mm) }, or null for a row with no plate, or one whose
  // outline has fewer than three points, no area or is wound clockwise (an
  // ordinary item: the server's rule, wield.rs `has_area`, the one place
  // the browser decides it).
  const PLATES = new WeakMap();
  function plateOf(weapon) {
    const p = weapon && typeof weapon === "object" ? weapon.plate : null;
    if (!p || typeof p !== "object") return null;
    if (PLATES.has(p)) return PLATES.get(p);
    let out = null;
    const outline = Array.isArray(p.outline) ? p.outline : [];
    const ok = outline.length >= 3 && outline.every((q) => Array.isArray(q) && Number.isFinite(q[0]) && Number.isFinite(q[1]));
    if (ok) {
      let twice = 0;
      for (let i = 0; i < outline.length; i++) {
        const a = outline[i], b = outline[(i + 1) % outline.length];
        twice += a[0] * b[1] - b[0] * a[1];
      }
      if (twice > 0) { // (counter-clockwise in (across, along) only)
        const halfMm = Math.max(0, Number(p.half_thickness_mm) || 0), held = Array.isArray(p.hold), hold = held ? [Number(p.hold[0]) || 0, Number(p.hold[1]) || 0] : [0, 0];
        const along = outline.map((q) => q[1]);
        out = { outline: outline.map((q) => [q[0], q[1]]), half: halfMm / 1000, halfMm, hold, holdGiven: held, face: p.face, low: Math.min(...along), high: Math.max(...along) };
      }
    }
    PLATES.set(p, out);
    return out;
  }
  // How many cells deep a plate is drawn at voxels of `voxelMm`: one per
  // voxel of its thickness, at least one.
  const plateLayers = (pl, voxelMm) => Math.max(1, Math.round((2 * pl.halfMm) / voxelMm));
  // A plate's frame in hand `hand` ("left" or "right"; the right when not
  // given) for bone matrices `bones`, world metres: `g` the grip's way
  // (GRIP, as `blade` has it), `e` the hand's +y made square to `g`, `n`
  // the plate's side of the hand (ruling S5: its −x in the right hand, its
  // +x in the left, the left hand's bone being the right's mirror image;
  // the side away from the body when the hand hangs, so a shield carried
  // at the side hangs outside the arm), `palm`; and
  // `at(a, l)`, the outline's point (across `a`, along `l`, mm) at
  // palm + (a − hold[0]) e + (l − hold[1]) g + PLATE_OFF n.
  // PLATE_OFF (ruling S4): the plate's middle plane is PLATE_GAP beyond the
  // hand's surface on that side, which is HAND_BACK from the palm point
  // along `n` (the hand's voxels reach 70 mm from its bone on its −x, the
  // palm point is 20 mm that way: measured on the spawned body at 20 mm
  // voxels). The server's figures (wield.rs) are to be the same two.
  // In the right hand e × g is −n and in the left +n, so the outline is
  // laid out mirrored between the hands: a plate's outline is symmetric
  // about a = 0 (ruling S8; both seeded ones are), as an asymmetric one
  // would be a different shape in each hand.
  const HAND_BACK = 0.05, PLATE_GAP = 0.03, PLATE_OFF = HAND_BACK + PLATE_GAP;
  function plateFrame(rig, bones, pl, hand) {
    const left = hand === "left", c = cache(rig), o = 16 * (left ? c.leftHand : c.hand);
    const axis = (v) => [0, 1, 2].map((r) => bones[o + r] * v[0] + bones[o + 4 + r] * v[1] + bones[o + 8 + r] * v[2]);
    const g = norm(axis(left ? GRIP_L : GRIP)), e = across(axis([0, 1, 0]), g), n = axis(left ? [1, 0, 0] : [-1, 0, 0]), pm = axis(left ? PALM_L : PALM);
    const palm = [0, 1, 2].map((r) => bones[o + 12 + r] + pm[r]);
    const at = (a, l) => [0, 1, 2].map((r) => palm[r] + (e[r] * (a - pl.hold[0]) + g[r] * (l - pl.hold[1])) / 1000 + n[r] * PLATE_OFF);
    return { e, g, n, palm, at };
  }
  // The shield's plate for bone matrices `bones`, held in `hand`, world
  // metres: { corners (the outline's points, in its order, on the plate's
  // middle plane), half (its half thickness) }, or null (no plate:
  // `plateOf`).
  function plate(rig, bones, weapon, hand) {
    const pl = plateOf(weapon);
    if (!pl || !rig || !bones) return null;
    const f = plateFrame(rig, bones, pl, hand);
    return { corners: pl.outline.map((q) => f.at(q[0], q[1])), half: pl.half };
  }
  // The world matrix (Float32Array(16), column-major) that places a
  // shield's model (Weapons.model: cell (x, y, z) at across x, along y
  // voxels from the outline's (0, 0), its layers z = 0.. outward) at
  // `voxelMetres` per cell in `hand`: x the plate's across, y its along,
  // z its normal (`n`, away from the hand), the layers centred on its
  // middle plane. In the right hand the across is turned round (x = −e:
  // there e × g is −n) so the matrix stays right-handed and the model is
  // not drawn inside out: the drawn plate is then the outline mirrored
  // across a = 0, which is the plate itself for an outline symmetric about
  // it (both shields'); in the left it is not turned.
  function plateMatrix(rig, bones, weapon, voxelMetres, out, hand) {
    out = out || new Float32Array(16);
    const pl = plateOf(weapon);
    if (!pl) return swordMatrix(rig, bones, weapon, voxelMetres, out, hand);
    const f = plateFrame(rig, bones, pl, hand), x = hand === "left" ? f.e : f.e.map((v) => -v), o = f.at(0, 0);
    const back = ((plateLayers(pl, voxelMetres * 1000) - 1) / 2) * voxelMetres;
    for (let r = 0; r < 3; r++) {
      out[r] = x[r]; out[4 + r] = f.g[r]; out[8 + r] = f.n[r];
      out[12 + r] = o[r] - f.n[r] * back;
    }
    out[3] = 0; out[7] = 0; out[11] = 0; out[15] = 1;
    return out;
  }
  // The matrix a held item's model is drawn with: a shield's `plateMatrix`,
  // any other weapon's `swordMatrix`.
  const itemMatrix = (rig, bones, weapon, voxelMetres, out, hand) =>
    (plateOf(weapon) ? plateMatrix : swordMatrix)(rig, bones, weapon, voxelMetres, out, hand);

  // ---- stowed items (stage 3D-4) ----
  // Where a stowed row rests, by its data: "back" for a row with a plate
  // (a shield) or one longer in all (grip_mm + length_mm) than
  // STOW_HIP_MM (the spear), "hip" for any other (sword, dagger, mace,
  // morning star), null for a worn one (the gloves: never stowed) or none.
  // A hip item hangs at the left hip (one rule, whichever hand stowed it).
  const STOW_HIP_MM = 1500;
  function stowSpot(weapon) {
    if (!weapon || typeof weapon !== "object") return null;
    if (plateOf(weapon)) return "back";
    if (style(weapon) === "fists") return null;
    const all = (Number(weapon.grip_mm) || 0) + (Number(weapon.length_mm ?? weapon.blade_mm) || 0);
    return all > STOW_HIP_MM ? "back" : "hip";
  }
  // The cells' extent (model cells, as Weapons.model: { x, y, z }), in
  // cells: { lo: [x, y, z], hi: [x, y, z] } of their centres.
  function cellsBox(cells) {
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const c of cells) {
      const v = [c.x, c.y, c.z];
      for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], v[k]); hi[k] = Math.max(hi[k], v[k]); }
    }
    return cells.length ? { lo, hi } : { lo: [0, 0, 0], hi: [0, 0, 0] };
  }
  // Where a stowed item rests (stage 3D-4, slice 3): one rule, the
  // server's too (wield.rs `stow_place`, the same STOW_* figures by the
  // same names), from the pose's torso and hips bones and the row's own
  // figures only, so the solid the server meets is where it is drawn. In
  // the bone's frame, mm (x the body's left, y up, z its front):
  // - at the hip (the hips' frame): the item's line (Attack.blade's base
  //   to tip) starts at STOW_HIP_TOP_MM high, STOW_HIP_FORE_MM forward,
  //   out at the left side, STOW_SIDE_MM + STOW_GAP_MM + STOW_HILT_MM +
  //   its thickest zone's half thickness, and runs down and back,
  //   STOW_HIP_TILT_MRAD from straight down; its width (the model's x)
  //   fore and aft, its flat against the thigh.
  // - on the back (the torso's frame), STOW_GAP_MM behind STOW_BACK_MM:
  //   a plate's middle plane its half thickness further back, its
  //   outline's box centred STOW_BACK_MID_MM high on the spine, its along
  //   up, its face outward; a long item's line STOW_HILT_MM + its thickest
  //   half thickness further back, turned STOW_BACK_TILT_MRAD from upright
  //   (its tip over the right shoulder), the middle of all of it (from
  //   grip_mm behind its base to its tip) STOW_BACK_MID_MM high.
  // The body figures are the spawned body's (measured from its voxels at
  // 20 mm: its torso, hips and legs reach STOW_SIDE_MM out to either
  // side and STOW_BACK_MM behind the torso's origin; the hips' top is
  // STOW_HIP_TOP_MM above theirs).
  const STOW_GAP_MM = 15, STOW_HILT_MM = 30, STOW_SIDE_MM = 170, STOW_HIP_TOP_MM = 110, STOW_HIP_FORE_MM = 50;
  const STOW_HIP_TILT_MRAD = 450, STOW_BACK_MM = -150, STOW_BACK_MID_MM = 210, STOW_BACK_TILT_MRAD = 600;
  // A stowed row's place on the body posed by `bones`, in its bone's frame
  // (mm) and the world (metres): { spot, bone (its part's index), line:
  // { base, tip } world metres, plate ({ corners, half } as Attack.plate's,
  // for a row with one), X, Y, Z (the model's axes, world), origin (where
  // the model's (0, 0, 0) goes, metres, at `voxelMetres` per cell) }, or
  // null for a row never stowed.
  // (inventory, slice 1: `hung` 0 the right hip, mirrored from the
  // stowed hip; 1 the back strap, a long thing crossed over the stowed one
  // and a plate a hand further back)
  function stowPlace(rig, bones, weapon, voxelMetres, hung) {
    const spot = hung === 0 ? "hip" : hung === 1 ? "back" : stowSpot(weapon);
    if (!spot || !rig || !bones) return null;
    const bone = rig.parts.findIndex((p) => p.id === (spot === "hip" ? "hips" : "torso"));
    if (bone < 0) return null;
    const o = 16 * bone, pl = plateOf(weapon);
    const thick = Math.max(0, ...Weapons_zones(weapon).map((z) => Number(z.half_thickness_mm) || 0));
    const len = Number(weapon.length_mm ?? weapon.blade_mm) || 0, grip = Number(weapon.grip_mm) || 0;
    // the model's axes and the line's base, bone frame (mm)
    let Y, Z, base, corners = null, low = 0;
    if (spot === "hip") {
      const t = STOW_HIP_TILT_MRAD / 1000;
      Y = [0, -Math.cos(t), -Math.sin(t)]; Z = [1, 0, 0];
      base = [STOW_SIDE_MM + STOW_GAP_MM + STOW_HILT_MM + thick, STOW_HIP_TOP_MM, STOW_HIP_FORE_MM];
      if (hung === 0) { Z = [-1, 0, 0]; base[0] = -base[0]; }
    } else if (pl) {
      Y = [0, 1, 0]; Z = [0, 0, -1];
      const as = pl.outline.map((q) => q[0]), ca = (Math.min(...as) + Math.max(...as)) / 2, cl = (pl.low + pl.high) / 2;
      const X = cross(Y, Z), mid = [0, STOW_BACK_MID_MM, STOW_BACK_MM - STOW_GAP_MM - pl.halfMm - (hung === 1 ? STRAP_OUT_MM : 0)];
      const at = (a, l) => [0, 1, 2].map((k) => mid[k] + X[k] * (a - ca) + Y[k] * (l - cl));
      corners = pl.outline.map((q) => at(q[0], q[1]));
      base = at(0, pl.low); low = pl.low;
    } else {
      const b = STOW_BACK_TILT_MRAD / 1000;
      Y = [hung === 1 ? Math.sin(b) : -Math.sin(b), Math.cos(b), 0]; Z = [0, 0, -1];
      const half = (len - grip) / 2, mid = [0, STOW_BACK_MID_MM, STOW_BACK_MM - STOW_GAP_MM - STOW_HILT_MM - thick - (hung === 1 ? STRAP_OUT_MM : 0)];
      base = [0, 1, 2].map((k) => mid[k] - Y[k] * half);
    }
    const X = cross(Y, Z);
    const turn = (v) => [0, 1, 2].map((r) => bones[o + r] * v[0] + bones[o + 4 + r] * v[1] + bones[o + 8 + r] * v[2]);
    const world = (p) => turn(p.map((v) => v / 1000)).map((v, r) => v + bones[o + 12 + r]);
    const span = pl ? pl.high - pl.low : len;
    const out = { spot, bone, line: { base: world(base), tip: world(base.map((v, k) => v + Y[k] * span)) }, X: turn(X), Y: turn(Y), Z: turn(Z) };
    const V = voxelMetres || 0;
    if (pl) {
      out.plate = { corners: corners.map(world), half: pl.half };
      // the model: cell (x, y) at the outline's (x, y) voxels, layers outward centred on the middle plane
      const zero = world(base.map((v, k) => v - Y[k] * low)), back = ((plateLayers(pl, V * 1000) - 1) / 2) * V;
      out.origin = zero.map((v, r) => v - out.Z[r] * back);
    } else {
      // the model's line runs at x −½, z 0 from y −½ cell (swordMatrix's)
      out.origin = out.line.base.map((v, r) => v + (out.X[r] + out.Y[r]) * (V / 2));
    }
    return out;
  }
  const Weapons_zones = (weapon) => (window.Weapons && window.Weapons.zones ? window.Weapons.zones(weapon) : weapon.zones || []);
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  // The world matrix (Float32Array(16), column-major) that draws a stowed
  // item's model (Weapons.model) at `voxelMetres` per cell where it rests
  // on the body posed by `bones` (stowPlace), or null when the row is not
  // stowed.
  const STRAP_OUT_MM = 45; // (inventory, slice 1) the back strap, out from what is stowed on the back
  function stowMatrix(rig, bones, weapon, voxelMetres, out, hung) {
    const p = stowPlace(rig, bones, weapon, voxelMetres, hung);
    if (!p) return null;
    out = out || new Float32Array(16);
    for (let r = 0; r < 3; r++) {
      out[r] = p.X[r]; out[4 + r] = p.Y[r]; out[8 + r] = p.Z[r];
      out[12 + r] = p.origin[r];
    }
    out[3] = 0; out[7] = 0; out[11] = 0; out[15] = 1;
    return out;
  }
  // A stowed item as a solid (Bout.solids' shape, world metres): { base,
  // tip, zones, hands 0, plate? }, from stowPlace; null when not stowed.
  // `zones` is Bout's solidZones of the row.
  function stowSolid(rig, bones, weapon, zones) {
    const p = stowPlace(rig, bones, weapon, 0);
    if (!p) return null;
    const s = { base: p.line.base, tip: p.line.tip, zones, hands: 0, stowed: true };
    if (p.plate) s.plate = p.plate;
    return s;
  }

  // ---- the stow and draw move (stage 3D-4, slice 2) ----
  // The arm's keys at the resting place, [shoulder ×3, elbow, wrist ×2]
  // degrees, on the moving hand's own arm (the rig mirrors a left arm's
  // values): to the hip item's grip (at the left hip: the right hand
  // reaches across, the left to its own side), over the shoulder to a
  // plate on the back (one key, mirrored), over the shoulder to a long
  // item on the back (its tip over the right shoulder: each hand its own).
  // Found by search against the spawned body (inside every limit, the palm
  // within STOW_REACH of the item: sheathe-move.test.mjs).
  const STOW_KEYS = {
    hip: { right: [-23.5, -28, -59.9, 54.7, 4.9, -18], left: [-37.3, 55.7, -43.6, 119.8, 8, -8] },
    plate: { right: [169.5, -28, -58, 114, 10, -18], left: [169.5, -28, -58, 114, 10, -18] },
    long: { right: [52.9, 132.8, 28.1, 71.7, -29.6, -7.4], left: [169.8, -28, -58, 93.4, 4.9, -18] },
  };
  const STOW_REACH = 0.15; // metres
  // The key for moving `weapon` (a row) to or from its resting place with
  // `hand` ("left" | "right"), or null for a row never stowed.
  function stowKey(weapon, hand) {
    const spot = stowSpot(weapon);
    if (!spot) return null;
    const keys = STOW_KEYS[spot === "hip" ? "hip" : plateOf(weapon) ? "plate" : "long"];
    return keys[hand === "left" ? "left" : "right"];
  }
  // A move begun at `now`, from `m`: `kind` "stow" | "draw", by `hand`
  // ("left" | "right"; `both` when the item is in two hands, which are then
  // both busy), of the item `item` (its id), weapon `id` and row `weapon`;
  // `entries` the holds entries ([key, value], Net's) it had in hand when a
  // stow began. It lasts `ms` (stow.move_ms, from the tuning frame).
  function stowMove(m, now, ms) {
    return { kind: m.kind, hand: m.hand, weapon: m.weapon, id: m.id, item: m.item, both: !!m.both, entries: m.entries || [], t0: now, ms: Math.max(0, ms || 0) };
  }
  const stowU = (move, now) => (move.ms > 0 ? clamp01((now - move.t0) / move.ms) : 1);
  // Whether `move` is still being made at `now`.
  const stowRunning = (move, now) => !!move && now >= move.t0 && now < move.t0 + move.ms;
  // Whether `hand` ("left" | "right") is busy with `move` at `now`: it
  // neither swings nor guards (the server refuses both).
  const stowBusy = (move, hand, now) => stowRunning(move, now) && (move.both || move.hand === hand);
  // Where the moved item is at `now`: "hand" or "rest" (its resting
  // place). It changes at the middle: a stow's is in the hand for the first
  // half, a draw's at rest; once the move is made, where the server has it.
  function stowItemAt(move, now) {
    const first = stowU(move, now) < 0.5;
    return (move.kind === "stow") === first ? "hand" : "rest";
  }
  // How far the arm is toward the key at `now` (0..1): eased there by the
  // middle, eased back by the end.
  function stowWeight(move, now) {
    if (!stowRunning(move, now)) return 0;
    const u = stowU(move, now);
    return smoothstep(clamp01(u < 0.5 ? 2 * u : 2 - 2 * u));
  }
  // The moving arm's pose at `now` on `angles`, in place: each of its dofs
  // eased from the pose it had toward the key by stowWeight (both ends
  // inside the limits, so every pose between is). Returns `angles`.
  function stowPose(rig, angles, move, now) {
    const w = stowWeight(move, now), key = move && stowKey(move.weapon, move.hand);
    const arm = move && move.hand === "left" ? LEFT : ARM;
    if (!(w > 0) || !key || !angles[arm[0]] || !angles[arm[1]] || !angles[arm[2]]) return angles;
    const q = [angles[arm[0]][0], angles[arm[0]][1], angles[arm[0]][2], angles[arm[1]][0], angles[arm[2]][0], angles[arm[2]][1]];
    putArm(angles, arm, q.map((v, k) => v + (key[k] - v) * w));
    return angles;
  }
  // A press ({ hand, kind }, Input.takeAttack's) as it counts while `move`
  // runs: none on the busy hand (the server would refuse its strike).
  const stowPress = (press, move, now) => (press && stowBusy(move, press.hand, now) ? null : press);
  // Whether F raises nothing while `move` runs: every hand that would guard
  // (`hands`, Guard.hands) is busy, or none holds anything (the fists'
  // guard waits too), as the server refuses the raise.
  const stowGuardBlocked = (move, hands, now) => stowRunning(move, now) && hands.every((h) => stowBusy(move, h, now));
  // The holds and stowed items to show for `body` at `now` while `move` is
  // made (Net's maps, new ones when changed): the moved item in the hand
  // (its `entries`) and not stowed, or stowed (`{ item, weapon }`) and in
  // no hand, by stowItemAt; as given when no move runs.
  function stowShown(move, now, holds, stowed, body) {
    if (!stowRunning(move, now)) return { holds, stowed };
    const h = new Map(holds || []), st = new Map(stowed || []);
    if (stowItemAt(move, now) === "hand") {
      for (const [k, v] of move.entries) h.set(k, v);
      st.delete(body);
    } else {
      for (const [k, v] of h) if (k.startsWith(`${body}:`) && v && v.item === move.item) h.delete(k);
      st.set(body, { item: move.item, weapon: move.id });
    }
    return { holds: h, stowed: st };
  }

  // The gloves' matrices (Float32Array(32): the left hand's bone matrix,
  // then the right's, from bone matrices `bones`), which draw the pair of
  // boxing gloves (Weapons.gloves: the left on part 0, the right on part 1)
  // on the hands: each glove is laid out in its hand's own frame.
  function gloveMatrices(rig, bones, out) {
    out = out || new Float32Array(32);
    const c = cache(rig);
    out.set(bones.subarray(16 * c.leftHand, 16 * c.leftHand + 16), 0);
    out.set(bones.subarray(16 * c.hand, 16 * c.hand + 16), 16);
    return out;
  }

  // ---- the left hand on a two-handed weapon ----
  // The lead hand: the left palm on the shaft ahead of the right (rear)
  // hand. It holds where the shaft passes its own spot (LEAD_SPOT: in the
  // chest's frame, in front of the lower chest, so it turns and leans with
  // the waist), FORWARD_HAND up the shaft in the guard: the place on the
  // shaft nearest that spot, from PLACE_MIN to PLACE_MAX ahead of the rear
  // hand. So as the rear hand draws back the shaft slides back through the
  // lead hand (it holds further up), and as a thrust drives the shaft on
  // it slides through the other way; once the rear hand has come up to
  // within PLACE_MIN of it (near full extension) it lets go. Each frame,
  // after the right arm is posed: the left arm by two-bone IK to that place
  // (Ik.twoBone and Ik.aim, as Motion's limbs are solved), its elbow toward
  // LEFT_POLE (down, out to the left and back, so it stays under the
  // shaft), the wrist turned to lay the hand along the shaft as far as its
  // limits let it, the fingers curled round it; solved twice so the palm,
  // not the wrist, lands on the point. Where that place is out of the left
  // arm's reach, the nearest place up or down the shaft that it reaches
  // (SLIDE_STEP apart, up to SLIDE_MOST away). For any body (the player's,
  // the clone's); the caller does not call it when the left arm is limp,
  // lost or cannot grasp (the spear needs both hands: a body that loses
  // either lets go of it, and until the server's `holds` says so it is
  // drawn in the right hand alone). The strike is the same either way:
  // this is only how it looks.
  const FORWARD_HAND = 0.5; // metres along the shaft, in the guard
  const LEAD_SPOT = [-0.045, 0.1, 0.345]; // metres, the chest's frame (from the torso's origin)
  const PLACE_MIN = 0.15, PLACE_MAX = 1.2, SLIDE_STEP = 0.04, SLIDE_MOST = 0.32, PLACE_LEAP = 0.04, PLACE_RATE = 1.5; // (PLACE_RATE m/s) // metres along the shaft
  const LEFT = ["upper-left-arm", "lower-left-arm", "left-hand"], LEFT_FINGERS = "left-fingers";
  const PALM_L = [-PALM[0], PALM[1], PALM[2]];
  // the grip frame in the left hand: GRIP_L, EDGE_L and ACROSS_L are the
  // same numbers as GRIP, EDGE and the right's third axis ([1, 0, 0]):
  // GRIP and EDGE have no x part, so mirroring them across the hand's x
  // changes nothing. The mirroring comes from the left hand's bone, which
  // the rig's mirrored joint signs make the right's mirror image; only
  // the palm's offset (PALM_L) is mirrored here. Kept as names so the left
  // hand's code reads as the right's.
  const GRIP_L = [-GRIP[0], GRIP[1], GRIP[2]], EDGE_L = [-EDGE[0], EDGE[1], EDGE[2]], ACROSS_L = [1, 0, 0];
  const LEFT_POLE = (() => { const v = [0.55, -0.8, -0.25], l = Math.hypot(...v); return v.map((x) => x / l); })();
  const HOLDS = 0.02; // metres: a palm this near its point holds the shaft
  const STILL_HOLDS = 0.03; // (and where none is, the nearest well up the shaft holds from this far, as the off hand does)
  const HAND_ROOT = { pos: [0, 0, 0], yaw: 0 }, ORIGIN = [0, 0, 0];
  function leftCache(rig) {
    if (rig.leftHand) return rig.leftHand;
    const index = (id) => rig.parts.findIndex((p) => p.id === id);
    const arm = index(LEFT[0]), fore = index(LEFT[1]), hand = index(LEFT[2]);
    if (arm < 0 || fore < 0 || hand < 0) return (rig.leftHand = null);
    const c1 = rig.parts[fore].pivot, c2 = rig.parts[hand].pivot, r = norm([c1[0] + c2[0], c1[1] + c2[1], c1[2] + c2[2]]);
    const rest = [0, 0, -1], rd = Ik.dot(rest, r);
    return (rig.leftHand = {
      arm, parent: rig.parts[arm].parent, torso: index("torso"), c1, c2, l: Math.hypot(...c1) + Math.hypot(...c2),
      restSide: Ik.cross(norm([rest[0] - r[0] * rd, rest[1] - r[1] * rd, rest[2] - r[2] * rd]), r),
      bones: new Float32Array(16 * rig.bones.length), right: cache(rig).hand,
      point: [0, 0, 0], wrist: [0, 0, 0], palm: [0, 0, 0], start: new Float64Array(6), out: new Float64Array(6), // scratch
    });
  }
  const rot3 = (m, b) => { const o = 16 * b; return [m[o], m[o + 1], m[o + 2], m[o + 4], m[o + 5], m[o + 6], m[o + 8], m[o + 9], m[o + 10]]; };
  const pos3 = (m, b) => [m[16 * b + 12], m[16 * b + 13], m[16 * b + 14]];
  // The left arm of angle set `angles` (its right arm posed) set so the left
  // palm holds the shaft, in place. The reach test: the shaft is in reach
  // when the solve puts the palm within HOLDS of some point of it from its
  // own place back to the right hand (the joints held to their limits).
  // Out of reach (a thrust driving the shaft on past it), the hand opens
  // and lets the shaft run through, the arm easing to its own relaxed pose
  // (RELAXED_LEFT) over LET_GO_MS; back in reach (the recovery), it eases
  // back onto the shaft as fast. `state` ({ w, t }: how far it holds, 0..1,
  // and when; kept by the caller per body, from `{}`) and `clock` (ms) carry
  // the easing from frame to frame; without them the hand holds or lets go
  // at once. Returns { on (it holds the shaft now), reach (the shaft is in
  // reach), slide, miss (metres: palm to its point, holding), at (the
  // point, body frame of HAND_ROOT), w } or null when the rig has no left
  // arm or the weapon is not the two-handed spear (the left arm untouched).
  // The left arm of `angles` set (in place, from its pose `L.start`) so
  // that the left palm lands on `T` with the hand laid along `d` (body
  // frame of HAND_ROOT; `Rp`, `S` the arm's parent's rotation and its
  // shoulder there): two-bone IK, the elbow toward `pole` (LEFT_POLE when
  // not given; the parent's frame), the joints held to their limits,
  // solved three times so the palm, not the wrist, lands. Returns what the
  // palm misses `T` by (metres; the palm in L.palm; in L.past how far, in
  // degrees, the last solve wanted a joint past its limits before it held
  // it there).
  function leftOnto(rig, L, angles, Rp, S, T, d, pole = LEFT_POLE) {
    const W = L.wrist, pal = L.palm, st = L.start;
    const a1 = angles[LEFT[0]], a2 = angles[LEFT[1]], a3 = angles[LEFT[2]];
    const J1 = rig.joints[LEFT[0]], J2 = rig.joints[LEFT[1]], J3 = rig.joints[LEFT[2]];
    const hold = (j, v) => j.dofs.forEach((q, i) => { const x = clamp(v[i], q.lo, q.hi); L.past = Math.max(L.past, Math.abs(v[i] - x)); v[i] = x; });
    const l1 = Math.hypot(...L.c1), l2 = Math.hypot(...L.c2);
    a1[0] = st[0]; a1[1] = st[1]; a1[2] = st[2]; a2[0] = st[3]; a3[0] = st[4]; a3[1] = st[5];
    let Rh = Ik.mul(Rp, Ik.mul(Ik.mul(Ik.rotation(J1, a1), Ik.rotation(J2, a2)), Ik.rotation(J3, a3)));
    for (let it = 0; it < 3; it++) {
      L.past = 0;
      const off = Ik.apply(Rh, PALM_L);
      for (let k = 0; k < 3; k++) W[k] = T[k] - off[k] - S[k];
      const Tl = Ik.tapply(Rp, W);
      const ik = Ik.twoBone(ORIGIN, Tl, l1, l2, pole);
      const u = norm(Tl), pd = Ik.dot(pole, u);
      for (let k = 0; k < 3; k++) W[k] = pole[k] - u[k] * pd;
      const hinge = Ik.cross(norm(W), u);
      Ik.aim(J1, L.c1, ik.mid, a1, L.restSide, hinge);
      hold(J1, a1);
      const R1 = Ik.rotation(J1, a1), e = Ik.apply(R1, L.c1);
      for (let k = 0; k < 3; k++) W[k] = Tl[k] - e[k];
      Ik.aim(J2, L.c2, Ik.tapply(R1, W), a2);
      hold(J2, a2);
      const Rf = Ik.mul(Rp, Ik.mul(R1, Ik.rotation(J2, a2)));
      Ik.aim(J3, GRIP, Ik.tapply(Rf, d), a3);
      hold(J3, a3);
      Rh = Ik.mul(Rf, Ik.rotation(J3, a3));
      const ew = Ik.apply(Rp, e), fw = Ik.apply(Rf, L.c2), pw = Ik.apply(Rh, PALM_L);
      for (let k = 0; k < 3; k++) pal[k] = S[k] + ew[k] + fw[k] + pw[k];
    }
    return Math.hypot(pal[0] - T[0], pal[1] - T[1], pal[2] - T[2]);
  }
  function twoHands(rig, angles, weapon, state, clock) {
    if (style(weapon) !== "spear") return null; // (only the spear in two hands has a lead hand)
    const L = leftCache(rig);
    if (!L || !angles[LEFT[0]] || !angles[LEFT[1]] || !angles[LEFT[2]]) return null;
    const m = window.Rig.matrices(rig, HAND_ROOT, angles, L.bones);
    const Rr = rot3(m, L.right), palmR = Ik.apply(Rr, PALM).map((v, k) => v + m[16 * L.right + 12 + k]), d = Ik.apply(Rr, GRIP);
    const Rp = rot3(m, L.parent), S = pos3(m, L.arm);
    const P = L.point, st = L.start;
    const point = (t) => { for (let k = 0; k < 3; k++) P[k] = palmR[k] + d[k] * t; return P; };
    const a1 = angles[LEFT[0]], a2 = angles[LEFT[1]], a3 = angles[LEFT[2]];
    st[0] = a1[0]; st[1] = a1[1]; st[2] = a1[2]; st[3] = a2[0]; st[4] = a3[0]; st[5] = a3[1];
    // the left arm onto the shaft's point `t` along it (from the arm's
    // pose before): what the palm misses it by
    const solve = (t) => leftOnto(rig, L, angles, Rp, S, point(t), d);
    // Where on the shaft: the place nearest the lead spot (see
    // FORWARD_HAND), else the nearest that the arm reaches; none (let go)
    // when the rear hand has come up past PLACE_MIN of the spot.
    const dt = state && Number.isFinite(state.t) && Number.isFinite(clock) ? Math.max(0, clock - state.t) : Infinity;
    const Rt = rot3(m, L.torso), O = pos3(m, L.torso), lead = Ik.apply(Rt, LEAD_SPOT);
    let near = 0;
    for (let k = 0; k < 3; k++) near += (O[k] + lead[k] - palmR[k]) * d[k];
    const own = clamp(near, PLACE_MIN, PLACE_MAX);
    let t = own, best = Infinity, found = false;
    const tryAt = (x) => { const mm = solve(x); if (mm < best) { best = mm; t = x; } return mm <= HOLDS; };
    if (tryAt(own)) found = true;
    for (let k = 1; !found && k * SLIDE_STEP <= SLIDE_MOST + 1e-9; k++) {
      // (toward where it held last first, so it keeps to one side)
      for (const dir of state && Number.isFinite(state.place) && state.place > own ? [1, -1] : [-1, 1]) {
        const x = own + dir * k * SLIDE_STEP;
        if (x < PLACE_MIN - 1e-9 || x > PLACE_MAX + 1e-9 || !tryAt(x)) continue;
        // (then the nearest place to its own that holds, between this one
        // and the step before, so the hand slides rather than jumps)
        let a = own + dir * (k - 1) * SLIDE_STEP, b = x;
        for (let i = 0; i < 5; i++) { const m = (a + b) / 2; if (tryAt(m)) b = m; else a = m; }
        t = b; found = true;
        break;
      }
    }
    // (holding, the hand slides along the shaft at most PLACE_RATE beyond
    // the shaft's own slide through it, where that place still holds)
    if (state && state.on && Number.isFinite(state.place) && Number.isFinite(state.own) && Number.isFinite(dt)) {
      const was = state.place + (own - state.own), most = (PLACE_RATE * dt) / 1000, x = clamp(t, was - most, was + most);
      if (x !== t && solve(x) <= HOLDS) t = x;
    }
    const miss = solve(t); // (the arm left where it holds there)
    // (holding, a place that leaps along the shaft PLACE_LEAP further than
    // the shaft itself slid through the hand since the last frame is lost:
    // it lets go rather than jump)
    const leap = state && state.on && Number.isFinite(state.place) && Number.isFinite(state.own) ? Math.abs(t - state.place - (own - state.own)) : 0;
    const T = point(t).slice(), s = t, reach = miss <= (near > PLACE_MIN + 0.12 ? STILL_HOLDS : HOLDS) && near >= PLACE_MIN && leap <= PLACE_LEAP;
    // Holding, letting go and taking hold again. Without `state` the arm
    // holds where it reaches, else it is relaxed (RELAXED_LEFT) at once.
    // With it, the arm shown moves at most EASE_RATE per joint toward its
    // target, except while it holds and keeps holding (it then follows the
    // shaft): its target is the hold while the shaft is in reach, else,
    // let go, a pose RELAX_SHARE of the way from where it last was to
    // RELAXED_LEFT (the open hand stays about where it held while the shaft
    // runs through it). A fresh state takes hold from the arm's own pose.
    const out = L.out;
    out[0] = a1[0]; out[1] = a1[1]; out[2] = a1[2]; out[3] = a2[0]; out[4] = a3[0]; out[5] = a3[1];
    let on = reach;
    if (!state) {
      if (!reach) for (let n = 0; n < 6; n++) out[n] = RELAXED_FLAT[n];
    } else {
      const shown = state.shown || (state.shown = Float64Array.from(st)), rest = state.rest || (state.rest = new Float64Array(6));
      const e = Number.isFinite(dt) ? dt : 0, most = EASE_RATE * e;
      if (!reach && state.on) for (let n = 0; n < 6; n++) rest[n] = shown[n] + (RELAXED_FLAT[n] - shown[n]) * RELAX_SHARE;
      if (!reach) for (let n = 0; n < 6; n++) out[n] = state.on || state.resting ? rest[n] : RELAXED_FLAT[n];
      state.resting = !reach && (state.on || state.resting);
      on = reach && !!state.on;
      if (!on) {
        // toward the target at EASE_RATE; taken hold once on the hold
        let left = 0;
        for (let n = 0; n < 6; n++) {
          const want = out[n];
          out[n] = shown[n] + clamp(want - shown[n], -most, most);
          left = Math.max(left, Math.abs(want - out[n]));
        }
        on = reach && left < 0.5;
      }
      state.on = on; state.t = clock; state.place = t; state.own = own;
      shown.set(out);
      const curl = state.curl ?? RELAXED_CURL, want = on ? HOLD_CURL : reach ? HOLD_CURL : RELAXED_CURL;
      state.curl = curl + clamp(want - curl, -most, most);
    }
    a1[0] = out[0]; a1[1] = out[1]; a1[2] = out[2]; a2[0] = out[3]; a3[0] = out[4]; a3[1] = out[5];
    for (const [id] of RELAXED_LEFT) { const a = angles[id], j = rig.joints[id]; for (let i = 0; i < a.length; i++) a[i] = clamp(a[i], j.dofs[i].lo, j.dofs[i].hi); }
    if (angles[LEFT_FINGERS]) angles[LEFT_FINGERS][0] = state ? state.curl : on ? HOLD_CURL : RELAXED_CURL;
    return { on, reach, slide: FORWARD_HAND - s, place: s, own, miss, at: T, w: on ? 1 : 0 };
  }
  // The left arm let go of the shaft: forward a little, the elbow bent, the
  // hand open; and how long letting go or taking hold again takes
  const RELAXED_LEFT = [[LEFT[0], [25, 15, 0]], [LEFT[1], [70]], [LEFT[2], [0, 0]]];
  const RELAXED_FLAT = RELAXED_LEFT.flatMap(([, v]) => v);
  // degrees per ms a joint turns letting go or taking hold (a 64° change
  // takes 80 ms); how far toward RELAXED_LEFT a let-go arm goes
  const RELAXED_CURL = 20, EASE_RATE = 0.8, RELAX_SHARE = 0.3;

  // ---- the left hand on a blade held in two hands (style "blade2") ----
  // The sword, the mace and the morning star held in two hands: the right
  // hand where it holds the weapon alone (rear, by the guard), the left
  // directly below it on the handle, toward the pommel: its palm OFF_HAND_DROP
  // back along the grip line from the right palm (about a palm's width; a
  // 120 mm grip is short for two fists, so it may overlap the pommel).
  // Never mirrored: a two-handed grip is always right hand upper, left lower.
  // Each frame, after `apply` has posed the right arm (the keyed swing, or
  // the carried pose): the left arm by two-bone IK onto that spot (as
  // `twoHands` holds the spear's shaft: `leftOnto`, the elbow toward
  // LEFT_POLE, down and out, the hand laid along the grip), eased on and
  // off as `twoHands` is. The keyed two-handed swings (ARM_KEYS_2H) are
  // found so that it reaches all the way through them (within
  // OFF_HAND_HOLDS, inside the left arm's limits: tools/swing-keys.mjs).
  const OFF_HAND_DROP = 0.09; // metres along the grip, from the right palm toward the pommel
  const OFF_HAND_HOLDS = 0.03; // metres: a left palm this near its spot holds the grip
  // Further than that but within this, metres, it follows the grip open,
  // ready to take it (a stab is drawn back beside the hip, where the left
  // arm does not go); past it the arm hangs.
  const OFF_HAND_NEAR = 0.5;
  // The elbow's pole: LEFT_POLE (down, out to the left and back) turned
  // about the shoulder-spot line by the swivel, within ±OFF_SWIVEL_MOST,
  // that lands the palm nearest its spot (the arm's limits leave LEFT_POLE
  // itself short of the spot where the hands are over to the right):
  // tried every OFF_SWIVEL_STEP, then halved twice about the best, each
  // degree away from the swivel it held last (none: 0) weighed as
  // OFF_SWIVEL_COST metres, so the elbow keeps where it was while that
  // reaches. With a state the swivel turns at most OFF_SWIVEL_RATE from the
  // one it held at the last call (12.5° a 60 Hz frame), so the elbow does
  // not snap round; where within that the palm would let go of the grip, at
  // most OFF_SWIVEL_FAST (33° a frame) instead. The tests hold the palm's
  // gap at 60 Hz with it.
  const OFF_SWIVEL_MOST = 60, OFF_SWIVEL_STEP = 10, OFF_SWIVEL_COST = 0.0002, OFF_SWIVEL_RATE = 0.75, OFF_SWIVEL_FAST = 2; // degrees, degrees, metres per degree, degrees per ms (twice)
  // The left palm's spot on the handle for bone matrices `m`: the right
  // palm moved OFF_HAND_DROP back along the grip line (into `out`), and the
  // grip's direction.
  function offSpot(rig, m, out) {
    const r = cache(rig).hand, R = rot3(m, r), palm = Ik.apply(R, PALM), d = Ik.apply(R, GRIP);
    for (let k = 0; k < 3; k++) out[k] = m[16 * r + 12 + k] + palm[k] - d[k] * OFF_HAND_DROP;
    return d;
  }
  // The left arm of angle set `angles` (its right arm posed with a
  // two-handed blade, the weapon row `weapon`) set so the left palm holds
  // the handle below the right hand, in place. `state` ({}: kept by the
  // caller per body) and `clock` (ms) ease it on and off as `twoHands`'s:
  // while the spot is in reach (OFF_HAND_HOLDS) and the hand holds, it
  // follows the grip exactly; out of reach it lets go toward RELAXED_LEFT,
  // and taking hold again (or a fresh state) it eases onto the grip at
  // EASE_RATE. Without `state` it holds where it reaches, else is relaxed
  // at once. Returns { on, reach, gap (metres: palm to its spot, as
  // solved), at (the spot, body frame of HAND_ROOT), w } or null when the
  // rig has no left arm or `weapon` is no blade (the left arm untouched).
  function offHand(rig, angles, weapon, state, clock) {
    if (style(weapon, 2) !== "blade2") return null; // (only a blade has this grip in two hands)
    const L = leftCache(rig);
    if (!L || !angles[LEFT[0]] || !angles[LEFT[1]] || !angles[LEFT[2]]) return null;
    const m = window.Rig.matrices(rig, HAND_ROOT, angles, L.bones), T = L.point;
    const d = offSpot(rig, m, T), Rp = rot3(m, L.parent), S = pos3(m, L.arm), st = L.start;
    const a1 = angles[LEFT[0]], a2 = angles[LEFT[1]], a3 = angles[LEFT[2]];
    st[0] = a1[0]; st[1] = a1[1]; st[2] = a1[2]; st[3] = a2[0]; st[4] = a3[0]; st[5] = a3[1];
    const u = norm(Ik.tapply(Rp, [T[0] - S[0], T[1] - S[1], T[2] - S[2]])), was = state && Number.isFinite(state.swivel) ? state.swivel : 0;
    const dt = state && Number.isFinite(state.t) && Number.isFinite(clock) ? Math.max(0, clock - state.t) : Infinity;
    const poleAt = (phi) => Ik.apply(Ik.axisAngle(u, phi * DEG), LEFT_POLE);
    // the best swivel within `rate` (degrees per ms) of the last
    const within = (rate) => {
      const turn = state && Number.isFinite(state.swivel) ? rate * dt : Infinity;
      const lo = Math.max(-OFF_SWIVEL_MOST, was - turn), hi = Math.min(OFF_SWIVEL_MOST, was + turn);
      let swivel = was, best = Infinity;
      const tryAt = (phi) => {
        if (phi < lo || phi > hi) return;
        const cost = leftOnto(rig, L, angles, Rp, S, T, d, poleAt(phi)) + OFF_SWIVEL_COST * Math.abs(phi - was);
        if (cost < best) { best = cost; swivel = phi; }
      };
      tryAt(was);
      for (let phi = -OFF_SWIVEL_MOST; phi <= OFF_SWIVEL_MOST; phi += OFF_SWIVEL_STEP) tryAt(phi);
      tryAt(lo); tryAt(hi);
      for (let step = OFF_SWIVEL_STEP / 2; step >= OFF_SWIVEL_STEP / 4; step /= 2) { const at = swivel; tryAt(at - step); tryAt(at + step); }
      return swivel;
    };
    let swivel = within(OFF_SWIVEL_RATE), gap = leftOnto(rig, L, angles, Rp, S, T, d, poleAt(swivel));
    // (where that lets go of the grip, the elbow turns faster rather)
    if (gap > OFF_HAND_HOLDS) { swivel = within(OFF_SWIVEL_FAST); gap = leftOnto(rig, L, angles, Rp, S, T, d, poleAt(swivel)); }
    const reach = gap <= OFF_HAND_HOLDS, near = gap <= OFF_HAND_NEAR; // (the arm left where it holds there)
    const out = L.out;
    out[0] = a1[0]; out[1] = a1[1]; out[2] = a1[2]; out[3] = a2[0]; out[4] = a3[0]; out[5] = a3[1];
    let on = reach;
    if (!state) {
      if (!near) for (let n = 0; n < 6; n++) out[n] = RELAXED_FLAT[n];
    } else {
      const shown = state.shown || (state.shown = Float64Array.from(st));
      const most = EASE_RATE * (Number.isFinite(dt) ? dt : 0);
      if (!near) for (let n = 0; n < 6; n++) out[n] = RELAXED_FLAT[n];
      on = reach && !!state.on;
      if (!on) {
        // toward the target at EASE_RATE; taken hold once on it
        let left = 0;
        for (let n = 0; n < 6; n++) {
          const want = out[n];
          out[n] = shown[n] + clamp(want - shown[n], -most, most);
          left = Math.max(left, Math.abs(want - out[n]));
        }
        on = reach && left < 0.5;
      }
      state.on = on; state.t = clock; state.swivel = swivel;
      shown.set(out);
      const curl = state.curl ?? RELAXED_CURL, want = reach ? HOLD_CURL : RELAXED_CURL;
      state.curl = curl + clamp(want - curl, -most, most);
    }
    a1[0] = out[0]; a1[1] = out[1]; a1[2] = out[2]; a2[0] = out[3]; a3[0] = out[4]; a3[1] = out[5];
    for (const [id] of RELAXED_LEFT) { const a = angles[id], j = rig.joints[id]; for (let i = 0; i < a.length; i++) a[i] = clamp(a[i], j.dofs[i].lo, j.dofs[i].hi); }
    clearSecond(rig, angles, on);
    if (angles[LEFT_FINGERS]) angles[LEFT_FINGERS][0] = state ? state.curl : on ? HOLD_CURL : RELAXED_CURL;
    return { on, reach, gap, past: L.past, swivel, at: T.slice(), w: on ? 1 : 0 };
  }
  // How far (metres) the left palm is from its spot on the handle, for bone
  // matrices `bones` (Rig.matrices, any root) and the weapon row `weapon`.
  const GAP_SPOT = [0, 0, 0];
  function offHandGap(rig, bones, weapon) {
    const L = leftCache(rig);
    if (!L) return Infinity;
    offSpot(rig, bones, GAP_SPOT);
    const h = cache(rig).leftHand, R = rot3(bones, h), palm = Ik.apply(R, PALM_L);
    return Math.hypot(bones[16 * h + 12] + palm[0] - GAP_SPOT[0], bones[16 * h + 13] + palm[1] - GAP_SPOT[1], bones[16 * h + 14] + palm[2] - GAP_SPOT[2]);
  }

  // `_internals`: for tools/swing-keys.mjs, which searches ARM_KEYS (not
  // for the game)
  // Whether a `kind` attack can be made with the weapon row `weapon` by a
  // body whose hands grasp as `grasp` says ({ left, right }): the fists
  // punch with any hand that grasps (`fistHand`); a two-handed weapon
  // needs both; any other weapon the hand that holds it, `hand` ("left" or
  // "right": the right when not given).
  // With `grip` (1 or 2): two hands need both, one hand `hand`'s, whatever
  // the row's own `hands`.
  // (fix-ups, call 2) The stomp (`variant` "stomp") is the foot's blow:
  // the hands do not matter (the server judges the legs).
  function canSwing(weapon, kind, grasp, hand, grip, variant) {
    if (variant === "stomp" && style(weapon) === "fists") return true;
    if (style(weapon) === "fists") return !!(grasp.left || grasp.right);
    if (grip === 2 || (grip !== 1 && Number(weapon && weapon.hands) >= 2)) return !!(grasp.left && grasp.right);
    return !!(hand === "left" ? grasp.left : grasp.right);
  }
  // The spot a punch (a fists swing, `wield`) is aimed at (see fistAim).
  const fistSpot = (rig, swing) => fistAim(cache(rig), swing, spanOf(swing)).spot;

  // ---- aiming at a height (the overhead view) ----
  // The pitch (radians) for which the swing `swing` (made by `start` and
  // `wield` with the weapon row `row`) aims at `height` metres above the
  // attacker's feet, by the style's own rule; a height beyond what the
  // style reaches gives the pitch of the nearest limit. The rules inverted:
  //   the blade's slash (sword, mace, morning star): the height at which
  //     the weapon, where `path` puts it standing (the attacker's `rig` at
  //     rest), crosses the vertical line through the aimed spot AIM_DIST
  //     ahead (`slashCrossing`), tabled every MEASURE_STEP of pitch for the
  //     rig, row, style, kind and variant and read between (`measuredTable`); the
  //     rule's own height lands up to 0.12 m higher than that at low aims.
  //     Without a rig (or before motion.js), the rule below;
  //   the other blade swings, but the chop: `aimedHeight`, SLASH_LEVEL +
  //     AIM_AHEAD·tan(pitch) in SLASH_LOW..SLASH_HIGH, in closed form (the
  //     sweep and the backhand pass 0.1–0.26 m beside that line, so it is no
  //     clean measure for them); a stab's or a lunge's held to the pitches
  //     whose turn aimTurn does not clamp (±STAB_AIM; the sword's stab
  //     reaches no lower than about 0.66 m);
  //   the chop: the same aim line, its turn held to ±CHOP_AIM (aimTurn), in
  //     closed form;
  //   spear (in two hands or one) and dagger: the point's height where the aim is judged (the
  //     middle of an uncharged light stroke of the variant: `strokeSpot`,
  //     its path families' and turn's limits included), by bisection;
  //   fists: the spot the punch is turned to pass (`fistAim`, the hammer's
  //     lowered by the feet's height as the swing carries it), within the
  //     turn aimTurn allows it, by bisection; this needs the attacker's
  //     `rig` (its shoulder); without one, the aim line's height FIST_SPOT
  //     ahead (`aimedHeight`), in closed form.
  // Bisection: AIM_STEPS halvings over ±AIM_PITCH. A height that is not a
  // number aims level.
  const AIM_PITCH = 1.2, AIM_STEPS = 40, AIM_FLAT = 1e-6; // radians, halvings, metres
  // A left-handed swing aims as its right-handed twin (the same tables).
  function aimPitch(swing, row, height, rig) {
    if (!Number.isFinite(height) || !swing) return 0;
    swing = rightTwin(swing);
    const st = swing.style || style(row), blade = st === "blade" || st === "blade2";
    if (blade && MEASURED.has(swing.variant) && rig && window.Motion) {
      const t = measuredTable(rig, row, swing);
      return pitchFor((p) => tableAt(t, p), height, -AIM_PITCH, AIM_PITCH);
    }
    if (st === "spear" || st === "spear1" || st === "dagger") {
      const variant = swing.variant || STROKES[st].fallback;
      return pitchFor((p) => strokeSpot(st, row, "light", 0, variant, p)[1], height, -AIM_PITCH, AIM_PITCH);
    }
    if (st === "fists" && rig) {
      const c = cache(rig), span = spanOf(swing), probe = { ...swing, aim: { ...swing.aim } };
      if (!span) return 0;
      const at = (p) => { probe.aim.pitch = p; return fistAim(c, probe, span); };
      // the pitches whose turn is inside the limits (the turn rises with the pitch)
      const down = swing.variant === "hammer" ? -HAMMER_DOWN : -STAB_AIM;
      const lo = pitchFor((p) => at(p).turn, down, -AIM_PITCH, AIM_PITCH), hi = pitchFor((p) => at(p).turn, STAB_AIM, -AIM_PITCH, AIM_PITCH);
      return pitchFor((p) => at(p).spot[1], height, lo, hi);
    }
    const ahead = st === "fists" ? FIST_SPOT : AIM_AHEAD;
    const p = Math.atan((clamp(height, SLASH_LOW, SLASH_HIGH) - SLASH_LEVEL) / ahead);
    if (blade && (swing.variant === "chop" || swing.variant === "cleave")) return clamp(p, -CHOP_AIM * DEG, CHOP_AIM * DEG);
    if (blade && isStab(swing) && rig) {
      const [lo, hi] = stabPitches(rig, swing);
      return clamp(p, lo, hi);
    }
    return p;
  }
  // The blade variants whose real path is inverted (see aimPitch); the
  // samples of the active stage a crossing is found from; the table's step
  // of pitch (radians).
  const MEASURED = new Set(["slash"]), MEASURE_N = 32, MEASURE_STEP = 0.05;
  const MEASURE_ROOT = { pos: [0, 0, 0], yaw: 0 }, MEASURE_STANCE = { speed: 0, stride: 0, air: 0, boost: 0, t: 0 };
  const measured = new WeakMap(); // rig → { base (its standing angles), rows: WeakMap row → Map "style|kind|variant" → table }
  function measuredOf(rig) {
    let m = measured.get(rig);
    if (!m) measured.set(rig, (m = { base: window.Motion.angles(rig, MEASURE_STANCE), rows: new WeakMap() }));
    return m;
  }
  // The height (metres above the feet) at which the weapon of the swing
  // `swing` (row `row`) aimed with `pitch` crosses the vertical line
  // AIM_DIST straight ahead, by the body standing at rest (`path`, the
  // body at the origin facing −z): between the two samples where the
  // weapon's line goes from one side of it to the other, the blade's point
  // nearest it, read linearly; with no such pair, at the sample passing
  // nearest. NaN when the path has no samples.
  function slashCrossing(rig, row, swing, pitch) {
    const m = measuredOf(rig), probe = { ...swing, aim: { ...swing.aim, pitch } };
    const smp = path(rig, MEASURE_ROOT, m.base, row, probe, 0, MEASURE_N);
    let prevSide = NaN, prevH = NaN, best = NaN, bestMiss = Infinity, crossed = NaN, crossMiss = Infinity;
    for (const q of smp) {
      // (body frame: x to the left, z ahead)
      const ax = -q.base[0], az = -q.base[2], bx = -q.tip[0], bz = -q.tip[2];
      const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz, l = Math.sqrt(l2);
      const t = l2 > 0 ? clamp(((0 - ax) * dx + (AIM_DIST - az) * dz) / l2, 0, 1) : 0;
      const h = q.base[1] + t * (q.tip[1] - q.base[1]), miss = Math.hypot(ax + t * dx, az + t * dz - AIM_DIST);
      const side = l > 0 ? (dx * (AIM_DIST - az) - dz * (0 - ax)) / l : 0;
      if (miss < bestMiss) { bestMiss = miss; best = h; }
      if (Number.isFinite(prevSide) && (prevSide <= 0) !== (side <= 0) && prevSide !== side) {
        const k = prevSide / (prevSide - side), at = prevH + k * (h - prevH);
        if (miss < crossMiss) { crossMiss = miss; crossed = at; }
      }
      prevSide = side; prevH = h;
    }
    return Number.isFinite(crossed) ? crossed : best;
  }
  // `slashCrossing` every MEASURE_STEP over ±AIM_PITCH for the swing's
  // rig, row, kind and variant, made once (kept non-decreasing, as the
  // pitch raises the cut): a Float64Array of heights.
  function measuredTable(rig, row, swing) {
    const rows = measuredOf(rig).rows;
    let byKind = rows.get(row);
    if (!byKind) rows.set(row, (byKind = new Map()));
    const key = `${swing.style || "blade"}|${swing.kind}|${swing.variant}`;
    let t = byKind.get(key);
    if (!t) {
      const n = Math.round((2 * AIM_PITCH) / MEASURE_STEP) + 1;
      t = new Float64Array(n);
      for (let i = 0; i < n; i++) {
        const h = slashCrossing(rig, row, swing, -AIM_PITCH + i * MEASURE_STEP);
        t[i] = i > 0 ? Math.max(t[i - 1], Number.isFinite(h) ? h : t[i - 1]) : Number.isFinite(h) ? h : 0;
      }
      byKind.set(key, t);
    }
    return t;
  }
  // The table's height at `pitch`, read linearly between its steps.
  function tableAt(t, pitch) {
    const x = clamp((pitch + AIM_PITCH) / MEASURE_STEP, 0, t.length - 1), i = Math.min(t.length - 2, Math.floor(x));
    return t[i] + (t[i + 1] - t[i]) * (x - i);
  }
  // The pitches a stab (a blade's stab or lunge) is turned by without its
  // turn being clamped (aimTurn, ±STAB_AIM): [lo, hi], radians, kept per
  // rig, style, kind and variant.
  const stabLimits = new WeakMap();
  function stabPitches(rig, swing) {
    let m = stabLimits.get(rig);
    if (!m) stabLimits.set(rig, (m = new Map()));
    const key = `${swing.style || "blade"}|${swing.kind}|${swing.variant}`;
    if (!m.has(key)) {
      const c = cache(rig), span = spanOf(swing), probe = { ...swing, aim: { ...swing.aim } };
      if (!span) return [-AIM_PITCH, AIM_PITCH];
      const turn = (p) => { probe.aim.pitch = p; return aimTurn(c, probe, span, 0); };
      m.set(key, [pitchFor(turn, -STAB_AIM, -AIM_PITCH, AIM_PITCH), pitchFor(turn, STAB_AIM, -AIM_PITCH, AIM_PITCH)]);
    }
    return m.get(key);
  }
  // The pitch in lo..hi at which the rising `f` (of the pitch) reaches
  // `want`: beyond f's range, the end of its flat (the limit's pitch).
  function pitchFor(f, want, lo, hi) {
    const low = f(lo), high = f(hi);
    if (want <= low + AIM_FLAT) { // the last pitch still at the lowest
      for (let i = 0; i < AIM_STEPS; i++) { const m = (lo + hi) / 2; if (f(m) <= low + AIM_FLAT) lo = m; else hi = m; }
      return lo;
    }
    if (want >= high - AIM_FLAT) want = high - AIM_FLAT; // the first pitch at the highest
    for (let i = 0; i < AIM_STEPS; i++) { const m = (lo + hi) / 2; if (f(m) >= want) hi = m; else lo = m; }
    return hi;
  }
  const _internals = {
    cache, armSword, shoulderOf, along, keysAt, ARM_KEYS, WAIST_KEYS, ARM_SPAN, SPANS, PALM, PALM_L, GRIP,
    SPEAR_PATHS, SPEAR_REF, SPEAR_VARIANTS, SPEAR_DRIVE_PATHS, SPEAR_DRIVE_REF, SPEAR1_DRIVE_PATHS, SPEAR1_DRIVE_REF, SPEAR_GUARD, SPEAR1_PATHS, SPEAR1_REF, SPEAR1_GUARD, SPEAR1_REACH, spear1Guard, strokeArm, strokeTarget, strokeStart, pathPalm, pathPoint, pathDir, strokeDir, spearGuard, strokeMid, STROKES, DAGGER_PATHS, DAGGER_REF, DAGGER_VARIANTS, strokeSpot, daggerLever,
    slashCrossing, MEASURED, measuredTable, stabPitches,
    ARM_KEYS_2H, WAIST_KEYS_2H, DOWN_KEYS_2H, DOWN_WAIST_2H, SPANS_2H, CARRIES, keysOf, spanOf, OFF_HAND_HOLDS,
    SHIELD_KEYS, SHIELD_KEYS_MIDDLE, SHIELD_KEYS_LONG, plateLong, heldAtMiddle, SHIELD_VARIANTS, SHIELD_SPANS,
    FIST_KEYS, FIST_WAIST, FIST_GUARD, FIST_GUARD_TWIST, FIST_VARIANTS, fistPath,
    guardAt, guardKeys, guardArm, carriedArm, GUARD_LEVELS, GUARD_SIDES, shieldFloor, kiteCrouch,
  };
  // (Grappling, slice 1) The arm of `hand` ("left" | "right") reaching for
  // `at` (body frame, metres: the frame the rig's root sets, before its
  // yaw), eased in by `weight` (0..1) over the pose in `angles`: the wrist
  // put on the point (as near as the arm reaches), the hand along the reach,
  // the fingers closed on it. The left arm is solved as the right for the
  // mirrored point and waist (the rig mirrors its numbers).
  const REACH_Q = new Array(6), REACH_CURL = 70;
  function reachPose(rig, angles, hand, at, weight = 1) {
    const left = hand === "left", arm = left ? LEFT : ARM;
    if (!(weight > 0) || !at || !angles[arm[0]] || !angles[arm[1]] || !angles[arm[2]]) return angles;
    const c = cache(rig), tw = angles.torso || [0, 0, 0];
    const sh = shoulderOf(c, { torso: left ? [-tw[0], tw[1], -(tw[2] || 0)] : [tw[0], tw[1], tw[2] || 0], lift: angles.lift || 0 });
    const p = left ? [-at[0], at[1], at[2]] : [at[0], at[1], at[2]];
    const d = norm([p[0] - sh.at[0], p[1] - sh.at[1], p[2] - sh.at[2]]);
    const up = Math.abs(d[1]) > 0.95 ? [0, 0, -1] : [0, 1, 0], k = Ik.dot(up, d);
    const z = norm([up[0] - d[0] * k, up[1] - d[1] * k, up[2] - d[2] * k]);
    const o = { p, y: d, z, sh };
    const r = reach(c, o), phi = bestSwivel(c, r), t = trial(c, r, phi, c.trials[0]);
    const was = [angles[arm[0]][0], angles[arm[0]][1], angles[arm[0]][2], angles[arm[1]][0], angles[arm[2]][0], angles[arm[2]][1]];
    const want = [t.s[0], t.s[1], t.s[2], t.e[0], t.w[0], t.w[1]], w = Math.min(1, weight);
    for (let i = 0; i < 6; i++) REACH_Q[i] = was[i] + (want[i] - was[i]) * w;
    putArm(angles, arm, REACH_Q);
    const f = left ? LEFT_FINGERS : FINGERS;
    if (angles[f]) angles[f][0] = angles[f][0] + (REACH_CURL - angles[f][0]) * w;
    return angles;
  }

  return { fit, fits, fitAt, fitRange, floorGive, DOWN_VARIANTS, isDown, isStomp, GROUND, GROUND_KEYS, isGround, heel, STOMP_KEYS, carry, lagArm, CARRIES, guard, guards, GUARDS, guardFamily, CARRY, carryThrough, endTravel, drivesIn, FIST_SPOT, fistHand, mirrorVariant, fistSpot, canSwing, variant, start, wield, style, isPick, isShortPoint, rowFor, carryOf, twoHands, offHand, offHandGap, OFF_HAND_DROP, FORWARD_HAND, spearSpot, daggerSpot, aimPitch, BLUNT_FOLLOW, release, charge, follow, asReleased, step, activeEnd, phase, apply, posed, blade, edge, give, GIVE_M, path, sword, swordMatrix, gloveMatrices, plateOf, plateLayers, plate, plateMatrix, itemMatrix, stowSpot, cellsBox, stowPlace, stowMatrix, stowSolid, STOW_KEYS, STOW_REACH, stowKey, stowMove, stowRunning, stowBusy, stowItemAt, stowWeight, stowPose, stowShown, stowPress, stowGuardBlocked, reachPose, PLATE_OFF, HAND_BACK, PLATE_GAP, _internals };
})();
