// Procedural motion: joint angles for a pose state, as an angle set (see
// rig.js: degrees, one array per joint key, plus `lift`, a root offset in
// metres, and `speed`, the walk's speed in m/s the legs are posed for, for
// what is posed on top). A pure function of the state:
// `angles` reads its arguments and writes only its output (the rig's
// scratch aside). Where a foot is planted stays where it is however the
// speed changes, so the walk's feet are a record the caller keeps on the
// state (`feet`: Motion.feet(), one per body), moved on by Motion.step
// once a frame before posing; `angles` only reads it, and without one
// poses the steady walk at the state's speed. Nothing keeps time except
// `t`, `stride` and that record.
//
// State: { pos, yaw, speed (m/s, horizontal), stride (metres walked on the
// ground), air (0 grounded .. 1 airborne; the caller ramps it; a boolean
// counts as 0 or 1), boost (0..1, likewise), and optionally feet (the
// walker record, above), look: { yaw, pitch } (radians, where the
// character looks relative to its facing),
// travel: [x, z] (unit horizontal velocity direction in the body frame, +x
// left, +z front), t (seconds, for idle), vy (vertical speed, m/s), and
// what the body has lost (from the server's `caps`): limp (a mask of the
// parts that do not work, bit i for part i), stand: [left, right] (whether
// each leg can stand; missing means both), down (true when it cannot stand
// on either leg, is unconscious or dead), downFor (seconds since it went
// down; the caller keeps that clock), limpFor (optional: per part, seconds
// since it went limp, indexed like `limp`'s bits; the caller keeps those
// clocks; without it a limp part is fully limp), dead }, and for a body
// that may kneel, sit, drag itself or crumple (the clone) its posture
// record (`posture`, Motion.posture; see "postures" below) with lame,
// hands, hull and fall; and crouch (optional, metres: Crouch's drop; a
// standing body's root is lowered by it through `crouch`, the feet kept;
// going down or in a posture it is ignored, and 0 or absent changes
// nothing); and breath (optional: Wind.breath's { phase, depth, sag, gasp },
// how the body breathes, see "the breath" below; absent or all 0 changes
// nothing); and shiver (optional, weather slice 6: 0..1, a cold body's
// hunch and tremble, see "the shiver"; absent or 0 changes nothing).
//
// A limp part's own joint (the one to its parent) goes to its slack pose
// over LIMP_S (eased by its `limpFor`) and then takes no gait, look or
// pose; the legs are left to `stand` and `down`.
// One leg that cannot stand limps: its stride is halved and stiff, and the
// body leans over it. Down sinks to the knees over DOWN_S (hips and knees
// flexed, waist bent forward, arms hanging), the knees on the floor; a dead
// body's head and arms are limp as well.
//
// The walk and run are driven by the feet (after the body lab's gait): per
// foot a ground target planted where it lands while it stands, and brought
// forward along a Hermite curve whose end slopes match the ground's speed
// (so it neither slides nor jerks at lift-off and landing), a lift, and a
// pitch (heel strike, flat, heel-off, toe-off) through a periodic
// Catmull-Rom spline. The ankle target comes from a foot rolling on its
// heel while the toes are up and on its toe tip while they are down, so no
// part of the sole goes under the floor. The hips are lowered (the root's
// `lift`) by a bob, two per stride, and then as far as it takes for neither
// leg to over-reach its ankle target; each leg is then solved by two-bone
// IK (Ik) with the knee toward the front, into the hip's, knee's and
// ankle's dofs. The rig's root cannot roll or yaw apart from its movement,
// so the pelvis turning toward the leading leg is shown as the chest
// turning the other way (waist twist), and its sway over the standing leg
// as the waist bending over it; the head is solved last to face the look.
window.Motion = (() => {
  const RAD = 180 / Math.PI;
  const FULL_SPEED = 8; // m/s: a full run (the eye bob's full depth)
  const WALK_FROM = 0.2, WALK_FULL = 1.0; // idle → walk blend, m/s
  const BREATH_PERIOD = 4, BREATH = 1.2; // seconds, degrees
  const DEMO_SWEEP = 2; // seconds per dof in the range-of-motion demo
  // First-person eye: a dip once per step while moving on the ground, at
  // most this deep (metres). The eye takes nothing else from the pose (no
  // lean, twist or hip sink), so the view stays steady.
  const EYE_BOB = 0.02;

  const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
  const smoothstep = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
  const amount = (x) => (x === true ? 1 : clamp01(Number(x) || 0));
  const lerp = (a, b, t) => a + (b - a) * t;

  // Dof indices, in each joint type's order (rig.js TYPES).
  const TWIST = 0, BEND = 1, SIDE = 2; // waist
  const YAW = 0, PITCH = 1; // neck, head
  const FLEX = 0, ABD = 1; // shoulder, hip (wrist: FLEX)
  const ANKLE_PITCH = 0;
  const SIDES = ["left", "right"];
  // joint keys by side, built once (posing allocates nothing)
  const N = {};
  for (const side of SIDES) {
    N[side] = {
      leg: `${side}-leg`, knee: `${side}-knee`, foot: `${side}-foot`, shin: `${side}-shin`,
      arm: `upper-${side}-arm`, forearm: `lower-${side}-arm`, hand: `${side}-hand`, fingers: `${side}-fingers`,
    };
  }
  const NO_LOOK = { yaw: 0, pitch: 0 }, AHEAD = [0, 1];
  // A limp joint, by joint type: hanging under its own weight. The waist
  // slumps forward; with `down`, its bend follows the kneeling pose and a
  // limp shoulder turns with the waist so the arm still hangs plumb.
  const SLACK = {
    waist: [0, 15, 0], neck: [0, -10, 0], head: [0, -25, 0],
    shoulder: [0, 0, 0], elbow: [5], wrist: [0, 0], knuckles: [15],
  };
  const DEAD_LIMP = new Set(["neck", "head", "shoulder", "elbow", "wrist", "knuckles"]);
  // One lame leg: its hip swings half as far about LAME_FLEX, its knee
  // bends from LAME_KNEE at 0.4 of the gait's; the waist leans LAME_LEAN
  // over it (degrees).
  const LAME_FLEX = 6, LAME_KNEE = 15, LAME_LEAN = 6;
  // Down: the kneeling pose, reached over DOWN_S seconds; the knees rest
  // KNEE_PAD (metres) above the floor.
  const DOWN_S = 0.4, KNEE_PAD = 0.05;
  const DOWN_FOOT = -35; // ankle pitch, the foot stretched back along the floor
  const HEEL = -0.07, TOE = 0.17; // metres in front of the ankle, on the sole
  const DOWN_SIDE = { leg: [15, 4, 0], knee: [130], arm: [30, 8, 0], forearm: [25], hand: [0, 0], fingers: [20] };
  const LIMP_S = 0.2; // seconds a part takes to go limp

  // Writes `v` to dof k of joint `key`, when this rig has that joint.
  const put = (a, key, k, v) => { if (a[key]) a[key][k] = v; };
  const add = (a, key, k, v) => { if (a[key]) a[key][k] += v; };
  const at = (a, key, k) => (a[key] ? a[key][k] : 0);

  function reset(rig, a) {
    for (const key in rig.joints) a[key].fill(0);
    a.lift = 0;
    return a;
  }

  // Standing: breathing (the waist and shoulders rise and fall), arms
  // hanging slightly bent, hands relaxed.
  function idle(rig, s, a) {
    reset(rig, a);
    const breath = Math.sin((2 * Math.PI * (s.t || 0)) / BREATH_PERIOD);
    put(a, "torso", BEND, -BREATH * breath);
    for (const side of SIDES) {
      put(a, N[side].arm, ABD, 4 + BREATH * breath);
      put(a, N[side].forearm, 0, 8);
      put(a, N[side].fingers, 0, 10);
    }
  }

  // ---- the breath (stage 3C Task 5: wind seen on the body) ----
  // `b` is Wind.breath's: the cycle's `phase` (0 breathed out, 0.5 in), its
  // `depth` (0..1), the shoulders' `sag` and the gasp's bend `gasp` (0..1).
  // Breathing in, the chest rises (the waist bends back up to BREATH_PITCH
  // at full depth, forward as much breathing out) and the arms lift a
  // little from the shoulders (BREATH_ABD); the rig has no joint that
  // raises a shoulder, so breathing out the whole body sinks on its knees
  // by up to HEAVE (the root lowered through the crouch's leg solve, the
  // feet kept), from nothing at the fresh body's depth (HEAVE_FROM) to all
  // of it at full depth, none while dashing or in the air. Sagging, the
  // spine bows forward up to SAG_BOW and the arms hang closer by SAG_ABD. A
  // gasp bends the waist forward up to GASP_BEND, as far as its limit
  // allows (WAIST_SPARE short of it, with room left for the breath), and
  // the head looks down by GASP_HEAD more than its look. Degrees and
  // metres.
  const BREATH_PITCH = 2.5, BREATH_ABD = 3, HEAVE = 0.025, HEAVE_FROM = 0.05;
  const SAG_BOW = 6, SAG_ABD = 4, GASP_BEND = 35, GASP_HEAD = 25, WAIST_SPARE = 0.5;
  const breathing = (b) => !!b && (b.depth > 0 || b.sag > 0 || b.gasp > 0);
  const inhaled = (b) => 0.5 - 0.5 * Math.cos(TAU * (Number(b.phase) || 0)); // 0 breathed out .. 1 in
  // the waist and arms, in place (the joints' limits kept: `hi` the waist's
  // bend limit)
  function breathe(a, b, hi) {
    const depth = clamp01(b.depth), sag = clamp01(b.sag), gasp = clamp01(b.gasp), w = inhaled(b);
    if (a.torso) {
      const cur = a.torso[BEND], swing = BREATH_PITCH * depth;
      const forward = Math.min(SAG_BOW * sag + GASP_BEND * gasp, Math.max(0, hi - WAIST_SPARE - swing - cur));
      a.torso[BEND] = cur + forward - swing * (2 * w - 1);
    }
    for (const side of SIDES) add(a, N[side].arm, ABD, BREATH_ABD * depth * w - SAG_ABD * sag);
  }
  // how far the breath lowers the root now (metres, ≥ 0), by what else the
  // body is doing (`free`: 1 standing on the ground, 0 dashing or in the air)
  const heaveOf = (b, free) => HEAVE * clamp01((clamp01(b.depth) - HEAVE_FROM) / (1 - HEAVE_FROM)) * (1 - inhaled(b)) * free;
  // The first-person eye's share (metres, ≤ 0): it sinks breathing out by
  // up to EYE_BREATH at full depth, beside the footfall bob (`eyeBob`).
  const EYE_BREATH = 0.015;
  const eyeBreath = (b) => (breathing(b) ? -EYE_BREATH * clamp01(b.depth) * (1 - inhaled(b)) : 0);

  // ---- the shiver (weather, slice 6) ----
  // A cold body hunches (the spine forward SHIVER_HUNCH, the arms drawn in
  // SHIVER_HUG) and trembles: a quick shake (SHIVER_HZ, two beats) of the
  // waist and the shoulders and the neck, SHIVER_DEG at a full shiver.
  // Degrees.
  const SHIVER_HUNCH = 5, SHIVER_HUG = 6, SHIVER_DEG = 1.6, SHIVER_HZ = 10.5;
  function shiverIn(a, x, t) {
    const q = (k) => Math.sin(TAU * SHIVER_HZ * k * t + k * 1.7) * 0.6 + Math.sin(TAU * SHIVER_HZ * 1.43 * k * t) * 0.4;
    add(a, "torso", BEND, SHIVER_HUNCH * x + SHIVER_DEG * x * q(1));
    add(a, "torso", SIDE, SHIVER_DEG * 0.6 * x * q(1.13));
    add(a, "neck", PITCH, SHIVER_DEG * 0.8 * x * q(0.91));
    for (const side of SIDES) add(a, N[side].arm, ABD, -SHIVER_HUG * x + SHIVER_DEG * x * q(side === SIDES[0] ? 1.07 : 0.97));
  }

  // ---- the gait ----
  const TAU = 2 * Math.PI;
  const WALK_RUN = [2.5, 4.5]; // m/s: the walk turns into a run between these
  const STANCE_MAX = 0.75; // metres a standing foot travels under the hips walking, at most
  // Foot pitch (degrees, toes up +) over one foot's cycle, against a warped
  // phase q: its stance is q 0..0.5, its swing 0.5..1, so one table serves
  // any duty factor (the lab's keys, moved onto that): heel strike, flat,
  // heel-off, toe-off, swing.
  const PITCH_WALK = [[0, 16], [0.07, 0], [0.18, 0], [0.3, -4], [0.4, -24], [0.5, -56], [0.66, -30], [0.85, 2], [1, 16]];
  const PITCH_RUN = [[0, 4], [0.1, 0], [0.22, -8], [0.36, -22], [0.5, -50], [0.61, -62], [0.73, -45], [0.88, -5], [1, 4]];
  const ROLL_BLEND = 6; // degrees of pitch over which the sole's pivot passes heel ↔ toe tip
  const ROLL_LIFT = 400; // and more by this per metre the foot is off the floor
  const KNEE_POLE = 0.12; // the knee's pole: forward, and this much outward
  // metres over which the hips' cap passes from one leg to the other, and
  // the share of that left standing
  const CAP_SMOOTH = 0.03, CAP_FADE = 0.2;
  const STANCE_SHORT = 0.01; // a standing leg is kept this much short of straight
  const REACH_EASE = 0.006; // metres: a target beyond reach eases in over this
  const SWING_HOLD = 0.45; // of a swing after lift-off and before landing in which its leg (partly) caps the hips
  const SWING_FREE = 0.25; // metres a mid-swing leg's cap is raised by (so it does not bind)
  const SWING_EASE = 0.06; // metres: and over up to this more as a swinging leg's cap is raised
  const FREE_FOOT = [0.02, 0.05]; // metres of lift over which a foot's pitch stops moving its ankle
  const ARM_LEAD = 0.28; // of a cycle the arms and chest run ahead of the feet at a run
  const ANKLE_SPARE = 3; // degrees: the foot's pitch gives way before the ankle's limits

  // Periodic Catmull-Rom spline through keys [[u, value]] (u 0..1, the last
  // key equal to the first), at u.
  function cyc(keys, u) {
    const n = keys.length - 1;
    let i = 0;
    while (i < n - 1 && u > keys[i + 1][0]) i++;
    const p0 = keys[i], p1 = keys[i + 1];
    const pm = i > 0 ? keys[i - 1] : [keys[n - 1][0] - 1, keys[n - 1][1]];
    const pn = i < n - 1 ? keys[i + 2] : [keys[1][0] + 1, keys[1][1]];
    const dt = p1[0] - p0[0], s = (u - p0[0]) / dt, s2 = s * s, s3 = s2 * s;
    const m0 = (p1[1] - pm[1]) / (p1[0] - pm[0]), m1 = (pn[1] - p0[1]) / (pn[0] - p0[0]);
    return (2 * s3 - 3 * s2 + 1) * p0[1] + (s3 - 2 * s2 + s) * dt * m0 + (-2 * s3 + 3 * s2) * p1[1] + (s3 - s2) * dt * m1;
  }

  const runOf = (v) => smoothstep(WALK_RUN[0], WALK_RUN[1], v);
  // The fraction of a cycle each foot stands (walk 0.6, run 0.32, sprint
  // 0.24), and how far it travels under the hips meanwhile (metres): the
  // steps shorten with the speed, down to short shuffling ones.
  const duty = (v) => lerp(0.6, 0.32, runOf(v)) - 0.08 * smoothstep(5, 8, v);
  const stance = (v) => Math.min(lerp(STANCE_MAX, 0.65, runOf(v)), 0.3 + 0.2 * v, 0.12 + 0.38 * v);
  const landing = (v) => lerp(0.42, 0.28, runOf(v)) * stance(v); // where a foot lands, ahead of its rest place
  const narrowing = (v) => smoothstep(WALK_FROM, WALK_FULL, v) * lerp(0.025, 0.04, runOf(v)); // steps toward the midline (metres)
  // Metres walked per gait cycle (two steps) at speed v: a standing foot
  // moves back by exactly the ground covered, so it stays planted.
  function cycle(v) {
    v = Math.max(0, Number(v) || 0);
    return stance(v) / duty(v);
  }

  // ---- steps by direction (fix-ups 4.7) ----
  // The feet step along the travel (`s.travel`, the body frame: +x left,
  // +z front; the walker's `dir`, following it at no more than TURN_RATE):
  // back, a step back (a little shorter, BACK_STRIDE, landing on the toes
  // and leaving on the heel, PITCH_BACK); sideways, a shuffle: shorter,
  // quicker steps (a cycle of SIDE_CYCLE at most), the feet flat and set
  // wider apart, so they never come nearer than FOOT_GAP (the trailing foot
  // closing in, never crossing); running sideways, a gallop; between, a
  // blend. A standing foot is carried by the travel itself (`tr`, the
  // walker's Q: the ground's travel off straight ahead), so it holds however
  // fast the travel turns. Straight ahead, the walk is as it was.
  const SIDE_CYCLE = 0.5; // metres: the longest gait cycle walking straight sideways
  const BACK_STRIDE = 0.8; // of the steps' length walking straight back
  const FOOT_GAP = 0.12; // metres the ankles stay apart at least (across), stepping across
  const TURN_RATE = 10; // a second: how fast the steps' direction (a unit vector) follows the travel's
  // A standing foot lifts early when the body steps away from where it
  // was set down: walking, about to over-reach even with the other foot up
  // (below OVER_AHEAD of straight ahead); carried in toward the midline
  // further than its step's own (and IN_SPARE), or IN_MOST from its rest
  // place; or carried within CROSS_GAP across of the other foot, swinging
  const OVER_AHEAD = 0.95;
  const IN_SPARE = 0.02, IN_MOST = 0.1, CROSS_GAP = 0.09; // metres
  // running across, a gallop: the trailing foot lands GALLOP_PHASE of a
  // cycle before the leading one, so they never meet in the air, and the
  // steps may be longer (GALLOP_CYCLE)
  const GALLOP_PHASE = 0.2, GALLOP_CYCLE = 1.0; // of a cycle; metres
  const SPAN_GALLOP = 0.4; // of its cycle the feet come nearer than their rest galloping (half walking)
  const SIDE_ARMS = 0.7; // of the arms' swing (and the chest's turn) gone sideways
  // the foot's pitch stepping back (as PITCH_WALK): the walk's run
  // backward, gentler: toe strike, flat, heel-off last, swing
  const PITCH_BACK = [[0, -8], [0.1, -4], [0.2, -1], [0.32, 0], [0.43, 0], [0.5, 8], [0.65, 2], [0.84, -6], [1, -8]];
  // The steps' length at speed v along dir ([x, z], unit), of the walk's
  // straight ahead (1 there).
  function scaleOf(v, dir) {
    const tx = dir[0], back = Math.max(0, -dir[1]), side = lerp(SIDE_CYCLE, GALLOP_CYCLE, gallopOf(v));
    return lerp(1, Math.min(1, side / cycle(v)), Math.abs(tx)) * lerp(1, BACK_STRIDE, back * back);
  }
  const gallopOf = runOf;
  // How far each foot lands outward of its rest place (metres) for walker
  // k at speed v: enough that, stepping across, the feet keep FOOT_GAP
  // between them (they come nearest, half a cycle closer than their rest,
  // as one lifts and the other lands); none straight ahead or back.
  function wideOf(L, v, k) {
    const tx = Math.abs(k.dir[0]);
    if (!(tx > 0) || !L.gaits) return 0;
    const base = L.geo.left.ankle[0] - L.geo.right.ankle[0] - 2 * narrowing(v);
    return Math.max(0, tx * cycle(v) * k.c * lerp(0.5, SPAN_GALLOP, gallopOf(v)) + FOOT_GAP - base) / 2;
  }
  // Walker k's direction of travel toward state s's (at once when dt is
  // null; else at TURN_RATE, straight across: turning about, the steps
  // shorten through stepping in place rather than swinging round through a
  // sideways step), and its steps' length and skew. Dashing, the legs keep
  // to straight ahead (the dash's own pose leans and swings them along its
  // way).
  function aim(k, s, dt) {
    const tr = s.travel || AHEAD, wb = amount(s.boost);
    let tx = Number(tr[0]) || 0, tz = Number(tr[1]) || 0;
    const len = Math.hypot(tx, tz);
    if (len > 0) { tx /= len; tz /= len; } else { tx = 0; tz = 1; }
    tx *= 1 - wb; tz = tz * (1 - wb) + wb;
    k.tr[0] = tx; k.tr[1] = tz;
    if (dt === null) { k.dir[0] = tx; k.dir[1] = tz; }
    else {
      const ex = tx - k.dir[0], ez = tz - k.dir[1], e = Math.hypot(ex, ez), most = TURN_RATE * dt;
      if (e > most) { k.dir[0] += (ex * most) / e; k.dir[1] += (ez * most) / e; }
      else if (e > 0) { k.dir[0] = tx; k.dir[1] = tz; }
    }
    k.c = scaleOf(k.v, k.dir);
    k.skew = (GALLOP_PHASE - 0.5) * gallopOf(k.v) * k.dir[0] * Math.abs(k.dir[0]);
  }

  // ---- where the feet are: the walker ----
  // The feet are planted where they land and stay there however the speed
  // changes until they lift, so a standing foot never slides: for that the
  // walk keeps a record (Motion.feet(), one per body, the caller's, on the
  // state as `s.feet`, moved on by Motion.step once a frame): the gait's
  // phase G (cycles; the left foot lands at whole numbers, the right half a
  // cycle later), the speed the gait is shaped for (`v`: the state's,
  // followed over SPEED_LAG, so a step in the speed is no step in the
  // swinging feet), the walk's weight (`w`) and how much it runs (`r`),
  // following the speed's at no more than WEIGHT_RATE and RUN_RATE (so the
  // legs change their gait no faster than they move in it), the root's
  // `lift` (following what the legs allow at no more than LIFT_RATE: should
  // a leg ever pull the hips down, they come down, never pop), and per foot
  // whether it stands (`lands`: how many times it has landed), where (`e`: its place in metres walked,
  // so it is at e − stride ahead of its rest place; `dx`: how far toward the
  // midline), or, swinging, where it lifted (zlo, dxlo), at which phase
  // (glo) and for how long (len, cycles). The phase moves by each frame's
  // distance over the cycle length at the speed then. A foot lifts at the
  // end of its stance, or sooner once its leg is about to over-reach: when
  // the hips would have to come down more than REACH_SPARE below their bob
  // for it to reach (walking, only with the other foot down; early in its
  // swing it then holds them no lower than that); it lands where the speed
  // then puts it. Below SETTLE m/s nothing lifts, and a foot still
  // in the air finishes its step at SETTLE_RATE (whatever the distance), so
  // the body comes to rest with both feet planted wherever they are. A
  // record's first step, or one after a jump in the stride, starts it from
  // the steady walk at its speed (its steps shortened by the walk's weight,
  // so a body standing still starts with the feet under the hips); a state
  // without a record (or with one never stepped) is posed in that steady
  // walk.
  const SETTLE = 0.1, SETTLE_RATE = 0.4; // m/s, cycles a second
  const SPEED_LAG = 0.015, WEIGHT_RATE = 4, RUN_RATE = 4; // seconds; a second
  const LIFT_RATE = 1.75; // m/s
  const REACH_SPARE = 0.02; // metres
  const HOME = 0.02; // metres from its rest place within which a foot is home
  const weightOf = (v) => smoothstep(WALK_FROM, WALK_FULL, v);
  const toward = (x, to, most) => x + Math.max(-most, Math.min(most, to - x));
  // A new walker record, for Motion.step to start.
  function walker() {
    return { ready: false, D: 0, G: 0, v: 0, w: 0, r: 0, lift: 0, feet: [{}, {}], dir: [0, 1], tr: [0, 1], c: 1, skew: 0, Q: [0, 0], wide: 0 };
  }
  // Moves the walker on `s.feet` to state s (its stride and speed), dt
  // seconds after the last step; the caller calls it once a frame per body,
  // before posing. Returns the record.
  function step(rig, s, dt) {
    const k = s && s.feet;
    if (!k) return k;
    const L = cache(rig), v = Math.max(0, Number(s.speed) || 0), D = Number(s.stride) || 0, d = D - k.D;
    dt = Math.max(0, Number(dt) || 0);
    if (!k.ready || !(d >= 0 && d < 2)) {
      k.v = v; k.w = weightOf(v); k.r = runOf(v); aim(k, s, null); steady(L, k, v, D); k.ready = true;
      k.lift = L.gaits ? place(L, k, D) : 0;
      return k;
    }
    k.v += (v - k.v) * (1 - Math.exp(-dt / SPEED_LAG));
    k.w = toward(k.w, weightOf(k.v), WEIGHT_RATE * dt);
    k.r = toward(k.r, runOf(k.v), RUN_RATE * dt);
    aim(k, s, dt);
    if (L.gaits) k.wide = wideOf(L, k.v, k);
    if (L.gaits) advance(L, k, k.v, d, dt);
    k.D = D;
    if (L.gaits) k.lift = toward(k.lift, place(L, k, D), LIFT_RATE * dt);
    return k;
  }
  // The walker state s is posed with: its record, once stepped; else the
  // steady walk at its speed, made in the rig's scratch record.
  function walkerOf(L, s) {
    if (s.feet && s.feet.ready) return s.feet;
    const k = L.temp, v = Math.max(0, s.speed || 0);
    k.v = v; k.w = weightOf(v); k.r = runOf(v); aim(k, s, null); steady(L, k, v, Number(s.stride) || 0);
    return k;
  }
  // (foot n of walker k: the right foot half a cycle after the left, less
  // or more by the walker's `skew`, galloping sideways)
  const footPhase = (G, n, k) => { const x = G + (n ? 0.5 + (k ? k.skew : 0) : 0); return x - Math.floor(x); };
  // Standing foot n's phase in its own cycle at G: footPhase, less a cycle
  // just after it lands (`gl`) should the skew have moved since it lifted
  // (so its phase wraps to just under 1), not straight at its stance's end.
  const WRAP = 0.25;
  function stancePhase(k, n, G) {
    const p = footPhase(G, n, k), f = k.feet[n];
    return p > 1 - WRAP && p >= f.b && G - f.gl < f.b / 2 ? p - 1 : p;
  }
  function steady(L, k, v, D) {
    // (as near standing still as the walk's weight is: at a stop, the feet
    // under the hips; along the walker's direction)
    const w = weightOf(v), b = duty(v), S = w * stance(v) * k.c, land = w * landing(v) * k.c, tx = k.dir[0], tz = k.dir[1];
    k.D = D; k.G = D / (cycle(v) * k.c); k.Q[0] = 0; k.Q[1] = 0;
    k.wide = L.gaits ? wideOf(L, v, k) : 0;
    k.feet.forEach((f, n) => {
      const p = footPhase(k.G, n, k);
      f.dx = narrowing(v) - k.wide; f.b = b;
      if (p < b) { f.stance = true; f.e = D + land * tz - ((S * p) / b) * tz; f.ex = (land - (S * p) / b) * tx; f.gl = k.G - p; }
      else { f.stance = false; f.glo = k.G - (p - b); f.len = 1 - b; f.zlo = (land - S) * tz; f.xlo = (land - S) * tx; f.dxlo = f.dx; }
    });
  }
  // Moves walker k on by d metres and dt seconds at speed v: the feet's
  // lift-offs and landings in the order they come, each at the distance
  // walked then.
  function advance(L, k, v, d, dt) {
    const b = duty(v), land = landing(v) * k.c, g = numbers(L.gp, v, k.r), w = k.w;
    const swinging = !k.feet[0].stance || !k.feet[1].stance;
    // (the ground's travel off straight ahead this frame, `Q`'s: along the
    // travel itself (`tr`), however fast it turns, so the planted feet
    // hold; a foot lifting takes the walker's direction, which follows it,
    // to land along)
    const Q0 = k.Q, dQx = d * k.tr[0], dQz = d * (k.tr[1] - 1), Q = L.q;
    let dG = d / (cycle(v) * k.c);
    if (v < SETTLE && swinging) dG = Math.max(dG, SETTLE_RATE * dt);
    if (!(dG > 0)) return;
    const G0 = k.G, D0 = k.D;
    let at = 0; // how far through the frame (0..1)
    for (let guard = 0; guard < 8; guard++) {
      let next = 1, who = -1;
      k.feet.forEach((f, n) => {
        let x = 1;
        if (f.stance) {
          if (v >= SETTLE) {
            const p = stancePhase(k, n, G0 + at * dG);
            x = p >= f.b ? at : at + (f.b - p) / dG;
          }
          // about to over-reach (walking, only with the other foot down)
          // (and stepping other than near straight ahead, even with it up)
          if (d > 0 && (v >= WALK_RUN[0] || k.feet[1 - n].stance || k.dir[1] < OVER_AHEAD)) x = Math.min(x, overReach(L, g, k, n, w, v, G0, dG, D0, d, at, dQx, dQz));
          // about to meet the other foot in the air (stepping across): lifts, whatever that does
          if (dQx !== 0) x = Math.min(x, crossing(L, g, k, n, v, G0, dG, D0, d, at, dQx, dQz), inward(L, k, n, v, dQx, at));
        } else x = Math.max(at, (f.glo + f.len - G0) / dG);
        if (x < next) { next = x; who = n; }
      });
      if (who < 0) break;
      at = next;
      const f = k.feet[who], G = G0 + at * dG, D = D0 + at * d;
      Q[0] = Q0[0] + at * dQx; Q[1] = Q0[1] + at * dQz;
      if (f.stance) {
        const p = stancePhase(k, who, G);
        f.stance = false; f.zlo = f.e - D - Q[1]; f.xlo = f.ex - Q[0]; f.dxlo = f.dx; f.glo = G; f.len = 1 - Math.min(f.b, Math.max(0, p));
      } else {
        f.stance = true; f.e = D + land * k.dir[1] + Q[1]; f.ex = land * k.dir[0] + Q[0]; f.dx = narrowing(v) - k.wide; f.b = b; f.gl = G;
        f.lands = (f.lands || 0) + 1; // (counted: a frame may hold a whole step, for paint's footfalls)
      }
    }
    k.G = G0 + dG;
    Q0[0] += dQx; Q0[1] += dQz;
  }
  // How far through the frame (at..1; 1 for not in it) standing foot n of
  // walker k at speed v, the ground moving dQx across this frame, is first
  // carried further toward the midline than a step across at the walker's
  // direction carries it (and IN_SPARE more), or than IN_MOST from its rest
  // place (as far in as a leg reaches under the body): a foot set down
  // stepping one way that the body then steps away from lifts.
  function inward(L, k, n, v, dQx, at) {
    const f = k.feet[n], geo = L.geo[SIDES[n]], rate = geo.out * dQx;
    if (!(rate > 0)) return 1;
    const most = Math.min(IN_MOST, f.dx + Math.abs(k.dir[0]) * (stance(v) - landing(v)) * k.c + IN_SPARE);
    const x = (most - f.dx + geo.out * (f.ex - k.Q[0])) / rate;
    return x <= at ? at : x < 1 ? x : 1;
  }
  // How far through the frame (at..1; 1 for not in it) standing foot n of
  // walker k, the other foot swinging, first has that foot come nearer
  // than CROSS_GAP across (or past it), drawing nearer: the ground carried
  // it in under the body (a foot set down stepping ahead, the body then
  // stepping across).
  function crossing(L, g, k, n, v, G0, dG, D0, d, at, dQx, dQz) {
    const m = 1 - n;
    if (k.feet[m].stance) return 1;
    const fa = L.probe, fb = L.probe2, Q = L.qp, gn = L.geo[SIDES[n]], gm = L.geo[SIDES[m]];
    const apart = (x) => {
      const G = G0 + x * dG, D = D0 + x * d;
      Q[0] = k.Q[0] + x * dQx; Q[1] = k.Q[1] + x * dQz;
      footAt(g, k, G, n, v, D, Q, fa);
      footAt(g, k, G, m, v, D, Q, fb);
      return gn.out * (gn.ankle[0] - gn.out * fa.dx + fa.sx - (gm.ankle[0] - gm.out * fb.dx + fb.sx));
    };
    const a0 = apart(at), a1 = apart(1);
    if (!(a1 < CROSS_GAP && a1 < a0)) return 1;
    if (a0 < CROSS_GAP) return at;
    let lo = at, hi = 1;
    for (let i = 0; i < 14; i++) { const mid = (lo + hi) / 2; if (apart(mid) < CROSS_GAP) hi = mid; else lo = mid; }
    return hi;
  }
  // How far through the frame (at..1; 1 for not in it) standing foot n of
  // walker k first has the hips come down more than REACH_SPARE below
  // their bob for its leg to reach it.
  function overReach(L, g, k, n, w, v, G0, dG, D0, d, at, dQx, dQz) {
    const f = L.probe, Q = L.qp;
    const over = (x) => {
      const G = G0 + x * dG;
      Q[0] = k.Q[0] + x * dQx; Q[1] = k.Q[1] + x * dQz;
      footAt(g, k, G, n, v, D0 + x * d, Q, f);
      return wantOf(g, G, w) - capOf(L, g, n, f, w) > REACH_SPARE;
    };
    if (!over(1)) return 1;
    if (over(at)) return at;
    let lo = at, hi = 1;
    for (let i = 0; i < 14; i++) { const mid = (lo + hi) / 2; if (over(mid)) hi = mid; else lo = mid; }
    return hi;
  }

  // The gait's numbers at speed v, into g: the duty factor, how much it
  // runs, the swing's lift (walking, lower in short steps) and the heel's
  // tuck (running), metres.
  function numbers(g, v, r) {
    g.sprint = smoothstep(5, 8, v); g.beta = duty(v); g.r = r;
    g.hw = Math.min(0.06, 0.02 + 0.05 * v); g.hr = 0.3 + 0.04 * g.sprint;
    return g;
  }
  // The pelvis's own height (the root's lift, metres) at phase G and walk
  // weight w: two bobs a stride, lowest in double support walking and
  // highest in flight running.
  function wantOf(g, G, w) {
    const c = (g.beta + 0.5) / 2;
    const amp = lerp(-0.008, 0.02, g.r), base = lerp(0.016, 0.025, g.r) + 0.005 * g.sprint;
    return w * (-base + amp * Math.cos(2 * TAU * (footPhase(G, 0) - c)));
  }

  // Foot n of walker k at phase G, speed v and stride D, with the gait's
  // numbers `g`: `z` its ground position (metres ahead of its rest place),
  // `dx` how far toward the midline, `lift`, its swing so far (`sw`, 0
  // standing), and `th` its pitch, into `out`.
  function footAt(g, k, G, n, v, D, Q, out) {
    const f = k.feet[n], tz = k.dir[1], gx = k.tr[0], gz = k.tr[1];
    // where the foot is in its own cycle, for its pitch: its phase while it
    // stands (up to its stance's end), then on through its swing from where
    // it lifted (so a foot lifted early pitches on without a jump)
    let tau;
    if (f.stance) {
      out.z = f.e - D - Q[1]; out.sx = f.ex - Q[0]; out.dx = f.dx; out.lift = 0; out.sw = 0;
      tau = Math.max(0, Math.min(stancePhase(k, n, G), f.b));
    } else {
      // from where it lifted to where it will land, moving back at the
      // ground's speed at both ends (a Hermite whose end slopes match it).
      // Walking, also unaccelerated there (quintic), so the foot leaves and
      // meets the floor going up and down rather than skimming along it;
      // running, a cubic, which swings less far past the hips either way
      // (the heel tuck lifts the foot clear anyway)
      // (to land along the walker's direction, meeting the
      // ground moving along the travel: the same curve in z and across)
      const s = clamp01((G - f.glo) / f.len), s2 = s * s, s3 = s2 * s, s4 = s3 * s, s5 = s4 * s, m = -cycle(v) * k.c * f.len;
      const h5 = 10 * s3 - 15 * s4 + 6 * s5, h3 = 3 * s2 - 2 * s3, z1 = landing(v) * k.c;
      const q5 = s - 6 * s3 + 8 * s4 - 3 * s5 + (-4 * s3 + 7 * s4 - 3 * s5), q3 = s - 2 * s2 + s3 + (s3 - s2);
      const quintic = (1 - h5) * f.zlo + h5 * (z1 * k.dir[1]) + q5 * (m * gz);
      const cubic = (1 - h3) * f.zlo + h3 * (z1 * k.dir[1]) + q3 * (m * gz);
      out.z = lerp(quintic, cubic, g.r);
      out.sx = lerp((1 - h5) * f.xlo + h5 * (z1 * k.dir[0]) + q5 * (m * gx), (1 - h3) * f.xlo + h3 * (z1 * k.dir[0]) + q3 * (m * gx), g.r);
      out.dx = lerp(f.dxlo, narrowing(v) - k.wide, h3);
      // a walk's low arc; a run's heel tucking up behind, highest early
      // (at s 0.36), so the foot clears the floor as it swings back
      const arc = Math.sin(Math.PI * s), tuck = Math.sin(Math.PI * (s + 0.6 * s * (1 - s)));
      out.lift = lerp(g.hw * arc * arc, g.hr * tuck * tuck, g.r);
      out.sw = Math.max(s, 1e-9);
      tau = 1 - f.len * (1 - s);
    }
    // the pitch keys placed at the phases of the duty factor the foot
    // landed with, so the spline runs smoothly through lift-off
    // (stepping back, its own keys; across, flat)
    const th = lerp(cyc(atPhase(PITCH_WALK, f.b, g.keys[0]), tau), cyc(atPhase(PITCH_RUN, f.b, g.keys[1]), tau), g.r);
    out.th = tz >= 0 ? th * tz : cyc(atPhase(PITCH_BACK, f.b, g.keys[2]), tau) * -tz;
  }
  // Keys [[q, v]] on the warped phase (stance 0..0.5, swing 0.5..1) moved
  // to the cycle's phase for duty factor b, into `out`.
  function atPhase(keys, b, out) {
    for (let i = 0; i < keys.length; i++) {
      const q = keys[i][0];
      if (!out[i]) out[i] = [0, 0];
      out[i][0] = q <= 0.5 ? 2 * b * q : b + (q - 0.5) * 2 * (1 - b);
      out[i][1] = keys[i][1];
    }
    out.length = keys.length;
    return out;
  }

  // Where the ankle goes (body frame, into `out`) for a foot flat at ground
  // position zf (the ankle's z when flat), x across, raised by `lift`,
  // pitched thDeg: it rolls on the heel while the toes are up and on the
  // toe tip while they are down (its pivot passing between them over
  // ±ROLL_BLEND on the floor, more gently higher up), so neither goes
  // more than a few millimetres under `lift`.
  function ankleAt(x, zf, lift, thDeg, sole, out) {
    const th = thDeg / RAD, c = Math.cos(th), sn = Math.sin(th);
    const blend = ROLL_BLEND + ROLL_LIFT * Math.max(0, lift);
    const pz = lerp(HEEL, TOE, smoothstep(blend, -blend, thDeg));
    out[0] = x;
    out[1] = sole * c - pz * sn + lift;
    out[2] = zf + pz - sole * sn - pz * c;
    return out;
  }

  // The smaller of a and b, rounded off over k where they cross (never
  // more than either).
  function smin(a, b, k) {
    const h = clamp01(0.5 + (0.5 * (b - a)) / k);
    return b + (a - b) * h - k * h * (1 - h);
  }

  // A value held softly inside lo..hi: unchanged up to `k` from either
  // end, then easing toward it (smooth, never past it).
  function soft(x, lo, hi, k) {
    if (x > hi - k) return hi - k * Math.exp(-(x - hi + k) / k);
    if (x < lo + k) return lo + k * Math.exp((x - lo - k) / k);
    return x;
  }

  // One leg by two-bone IK: the hip at its place raised by `lift`, the
  // ankle to `A`, the knee toward the front; then the foot pitched thDeg in
  // the body frame (level across). Writes the hip, knee and ankle dofs
  // (the hip's and ankle's unclamped). Returns the ankle pitch it wanted.
  function solveLeg(L, side, A, thDeg, lift, a, free) {
    const g = L.geo[side], n = N[side];
    const H = [g.hip[0], g.hip[1] + lift, g.hip[2]];
    const pole = [g.out * KNEE_POLE, 0, 1];
    // a target out of reach is brought in toward the hip, easing (no kink
    // as the knee straightens); the cap keeps a standing leg short of that
    // (more gently for a foot in mid-swing, free of the cap)
    const hi = (g.l1 + g.l2) * Ik.REACH, dist = Math.hypot(A[0] - H[0], A[1] - H[1], A[2] - H[2]);
    const ease = REACH_EASE + SWING_EASE * (1 - Math.exp((-3 * (free || 0)) / SWING_EASE));
    if (dist > hi - ease) {
      const k = soft(dist, 0, hi, ease) / dist;
      for (let i = 0; i < 3; i++) A[i] = H[i] + (A[i] - H[i]) * k;
    }
    const ik = Ik.twoBone(H, A, g.l1, g.l2, pole);
    const u = Ik.norm([A[0] - H[0], A[1] - H[1], A[2] - H[2]]);
    const pd = Ik.dot(pole, u), hinge = Ik.cross(Ik.norm([pole[0] - u[0] * pd, pole[1] - u[1] * pd, pole[2] - u[2] * pd]), u);
    const thigh = [ik.mid[0] - H[0], ik.mid[1] - H[1], ik.mid[2] - H[2]];
    Ik.aim(L.joint[n.leg], g.knee, thigh, a[n.leg], [1, 0, 0], hinge);
    const Rt = Ik.rotation(L.joint[n.leg], a[n.leg]);
    const k = Ik.apply(Rt, g.knee), K = [H[0] + k[0], H[1] + k[1], H[2] + k[2]];
    Ik.aim(L.joint[n.knee], g.shin, Ik.tapply(Rt, [A[0] - K[0], A[1] - K[1], A[2] - K[2]]), a[n.knee]);
    const Rs = Ik.mul(Rt, Ik.rotation(L.joint[n.knee], a[n.knee]));
    const f = Ik.dofs(L.joint[n.foot], Ik.tmul(Rs, Ik.axisTurn(0, -thDeg / RAD)), a[n.foot]);
    // the roll levels the sole across; what the ankle cannot take is left
    const roll = L.joint[n.foot].dofs[1];
    if (roll) f[1] = soft(f[1], roll.lo, roll.hi, ANKLE_SPARE);
    return a[n.foot][ANKLE_PITCH];
  }

  // Foot n's ankle target (into f: x, th scaled by the walk weight w, zf,
  // A) for where footAt put it, and how high the hips may be for its leg to
  // reach it (the root's lift, metres): running, a swinging leg holds the
  // hips down only near the floor (just after lift-off and before landing);
  // between, if it cannot reach (its foot swings past the hips at the
  // ground's speed), the foot falls short in the air (`free`).
  function capOf(L, g, n, f, w) {
    const geo = L.geo[SIDES[n]];
    f.x = geo.ankle[0] - geo.out * f.dx + f.sx;
    f.th *= w;
    f.zf = geo.ankle[2] + f.z;
    ankleAt(f.x, f.zf, f.lift, f.th, geo.ankle[1], f.A);
    const reach = (geo.l1 + geo.l2) * Ik.REACH * (1 - STANCE_SHORT * w);
    const dx = f.A[0] - geo.hip[0], dz = f.A[2] - geo.hip[2], sw = f.sw;
    f.free = sw === 0 ? 0 : g.r * SWING_FREE * smoothstep(0, SWING_HOLD, sw) * smoothstep(1, 1 - SWING_HOLD, sw);
    return f.A[1] + Math.sqrt(Math.max(0, reach * reach - dx * dx - dz * dz)) - geo.hip[1] + f.free;
  }
  // Both feet of walker k at stride D into L.feet, and the root's lift
  // their legs allow: the pelvis's bob, then no lower than either leg can
  // reach (the legs' caps taken together first, so neither side comes
  // first).
  function place(L, k, D) {
    const v = k.v, w = k.w, g = numbers(L.gp, v, k.r), caps = L.caps, want = wantOf(g, k.G, w);
    for (let n = 0; n < 2; n++) {
      const f = L.feet[n], foot = k.feet[n];
      footAt(g, k, k.G, n, v, D, k.Q, f);
      caps[n] = capOf(L, g, n, f, w);
      // a foot lifted before its stance's end (its leg about to over-reach)
      // holds the hips no lower than that early in its swing
      if (!foot.stance && foot.len > 1 - foot.b + 1e-9) caps[n] = Math.max(caps[n], want - REACH_SPARE - SWING_FREE * smoothstep(1 - SWING_HOLD, 1, f.sw));
    }
    // (rounded off less as the walk fades: standing, the hips sit on the
    // lower leg's cap, the knees near straight)
    const k2 = CAP_SMOOTH * (CAP_FADE + (1 - CAP_FADE) * w);
    return smin(want, smin(caps[0], caps[1], k2), k2);
  }

  // The walk and run at state s into `a`, with walker k (walkerOf): legs by
  // IK to the walker's feet and the root's `lift` (the record's, or for the
  // steady walk what the legs allow; the feet's pitch, the hips' bob and
  // the steps' narrowing faded in by the walk's weight, so at weight 0 the
  // body stands on its feet where they are); the arms and trunk at their
  // full gait (the caller blends them with idle by the weight). The hip and
  // ankle dofs are unclamped.
  function gait(rig, s, k, a) {
    reset(rig, a);
    const L = cache(rig), v = k.v, w = k.w, r = k.r, sprint = smoothstep(5, 8, v);
    const allowed = place(L, k, Number(s.stride) || 0), lift = k === s.feet ? k.lift : allowed;
    const u = footPhase(k.G, 0), g = L.gp;
    // standing still with the feet under the hips, the legs ease into
    // straight ones (as the walk's weight fades and the feet come home)
    let home = 0;
    for (const f of L.feet) home = Math.max(home, Math.abs(f.z), Math.abs(f.sx), Math.abs(f.dx), f.lift);
    const straight = Math.max(smoothstep(0, 0.3, w), smoothstep(0, HOME, home));
    a.lift = lift * straight;
    SIDES.forEach((side, n) => {
      const f = L.feet[n], ankle = rig.joints[N[side].foot].dofs[ANKLE_PITCH];
      // a foot pitched past what the ankle allows gives way: near the floor
      // it is re-aimed with a pitch the ankle can take, so it still rolls on
      // heel or toe; well off the floor (from FREE_FOOT up) it just turns at
      // the ankle
      const near = 1 - smoothstep(FREE_FOOT[0], FREE_FOOT[1], f.lift);
      for (let pass = 0; pass < 4; pass++) {
        const p = solveLeg(L, side, f.A, f.th, lift, a, f.free);
        const held = soft(p, ankle.lo + 1, ankle.hi - 1, ANKLE_SPARE);
        if (pass === 3 || near === 0) { a[N[side].foot][ANKLE_PITCH] = p + (held - p) * (1 - near); break; }
        f.th += (held - p) * near;
        ankleAt(f.x, f.zf, f.lift, f.th, L.geo[side].ankle[1], f.A);
      }
      for (const key of [N[side].leg, N[side].knee, N[side].foot]) for (let d = 0; d < a[key].length; d++) a[key][d] *= straight;
    });
    // arms: hanging, swinging against the thighs (whose swing peaks near
    // landing walking, mid-swing running: ARM_LEAD), the elbows bending more
    // on the forward swing (a little behind it); fingers in a loose curl
    // (less stepping across, SIDE_ARMS; the lean forward less across and
    // a little back stepping back)
    const vv = Math.min(1, v / 2), lead = ARM_LEAD * r, tz = k.dir[1], sw = 1 - SIDE_ARMS * (1 - Math.abs(tz));
    const lean = tz >= 0 ? 1 - 0.7 * (1 - tz) : 0.3 + 0.5 * tz;
    SIDES.forEach((side, n) => {
      const ph = TAU * ((u + 0.5 * n + lead) % 1), c = sw * Math.cos(ph);
      put(a, N[side].arm, FLEX, lerp(-(10 + 8 * vv) * c, -5 - (34 + 8 * sprint) * c, r));
      put(a, N[side].arm, ABD, lerp(5, 8, r));
      put(a, N[side].forearm, 0, lerp(20 - 12 * Math.cos(ph - 0.06 * TAU), 88 - 14 * Math.cos(ph - 0.06 * TAU), r));
      put(a, N[side].fingers, 0, lerp(25, 45, r));
    });
    // the chest turns against the pelvis's turn toward the leading leg (the
    // right shoulder comes forward with the left foot), bends over the
    // standing leg, and leans with speed
    put(a, "torso", TWIST, lerp(5, 8, r) * vv * (sw * Math.cos(TAU * (u + lead))));
    put(a, "torso", SIDE, -lerp(2.5, 1.5, r) * Math.cos(TAU * (u - g.beta / 2)));
    put(a, "torso", BEND, (lerp(3, 9, r) + 4 * sprint) * lean);
    return a;
  }

  // Airborne: legs tucked, arms out and bent; rising (vy > 0) tucks a
  // little more, falling reaches the arms a little higher.
  function air(rig, s, a) {
    reset(rig, a);
    const k = Math.max(-1, Math.min(1, (s.vy || 0) / 7));
    for (const side of SIDES) {
      put(a, N[side].leg, FLEX, 25 + 5 * k);
      put(a, N[side].knee, 0, 50 + 8 * k);
      put(a, N[side].arm, FLEX, 20 + 8 * k);
      put(a, N[side].arm, ABD, 30 - 8 * k);
      put(a, N[side].forearm, 0, 45);
      put(a, N[side].fingers, 0, 20);
    }
    put(a, "torso", BEND, 6);
  }

  // Dash: lean up to 25° toward the travel direction (bend forward or back,
  // side bend sideways), the right leg trailing straight behind (or reaching
  // ahead when dashing backward), the leg away from a sideways dash trailing
  // out; blended in by `b`.
  function boost(a, travel, b) {
    if (b <= 0) return;
    const tx = travel[0], tz = travel[1];
    const ahead = Math.max(0, tz), behind = Math.max(0, -tz);
    put(a, "torso", BEND, lerp(at(a, "torso", BEND), 25 * tz, b));
    put(a, "torso", SIDE, lerp(at(a, "torso", SIDE), -25 * tx, b));
    put(a, "head", PITCH, lerp(at(a, "head", PITCH), 20 * tz, b));
    put(a, "right-leg", FLEX, lerp(at(a, "right-leg", FLEX), -18 * ahead + 40 * behind, b));
    put(a, "right-knee", 0, lerp(at(a, "right-knee", 0), 5, b));
    put(a, "left-leg", FLEX, lerp(at(a, "left-leg", FLEX), 35 * Math.abs(tz), b));
    put(a, "left-knee", 0, lerp(at(a, "left-knee", 0), 45 * Math.abs(tz), b));
    add(a, "left-leg", ABD, 25 * Math.max(0, -tx) * b);
    add(a, "right-leg", ABD, 25 * Math.max(0, tx) * b);
    for (const side of SIDES) {
      put(a, N[side].arm, FLEX, lerp(at(a, N[side].arm, FLEX), -30 * tz, b));
      put(a, N[side].arm, ABD, lerp(at(a, N[side].arm, ABD), 20, b));
      put(a, N[side].forearm, 0, lerp(at(a, N[side].forearm, 0), 30, b));
    }
  }

  // Per side, the vertical lengths (metres) of the thigh (hip to knee) and
  // the shin (knee to ankle) at rest, and the ankle's height above the
  // floor; null without a knee.
  function legs(rig) {
    const out = {};
    for (const side of SIDES) {
      const shin = rig.bones.find((b) => b.id === N[side].shin);
      const foot = rig.parts.find((p) => p.id === N[side].foot);
      let ankle = 0;
      for (let p = foot; p; p = p.parent === null ? null : rig.parts[p.parent]) ankle += p.pivot[1];
      out[side] = shin && foot ? { thigh: -shin.knee[1], shin: shin.knee[1] - foot.pivot[1], ankle } : null;
    }
    return out;
  }

  // The root's offset (metres, ≤ 0) that puts the lowest of the heels,
  // toes and knees on the floor, for the legs' angles in `a` (in the body's
  // forward-up plane; a knee reaches KNEE_PAD below its centre).
  function support(L, a) {
    let deepest = null, rest = 0;
    for (const side of SIDES) {
      const leg = L.legs[side];
      if (!leg) continue;
      const h = at(a, N[side].leg, FLEX) / RAD, k = at(a, N[side].knee, 0) / RAD;
      const foot = h - k + at(a, N[side].foot, ANKLE_PITCH) / RAD; // + raises the toes
      const knee = leg.thigh * Math.cos(h), ankle = knee + leg.shin * Math.cos(h - k);
      const sole = (z) => ankle + leg.ankle * Math.cos(foot) - z * Math.sin(foot);
      const depth = Math.max(sole(HEEL), sole(TOE), knee + KNEE_PAD);
      if (deepest === null || depth > deepest) {
        deepest = depth;
        rest = leg.thigh + leg.shin + leg.ankle;
      }
    }
    return deepest === null ? 0 : Math.min(0, deepest - rest);
  }

  // Scratch angle sets and per-rig constants, made once per rig.
  function cache(rig) {
    if (rig.motion) return rig.motion;
    const Rig = window.Rig, steps = [];
    for (const key in rig.joints) {
      if (key.includes("right")) continue;
      const twin = key.replace("left", "right");
      // legs take turns (left, then right) so one always stands; the arms
      // and the trunk sweep together
      const legs = /-(leg|knee|foot)$/.test(key) && twin !== key;
      rig.joints[key].dofs.forEach((_, k) => {
        if (legs) steps.push({ keys: [key], k }, { keys: [twin], k });
        else steps.push({ keys: twin === key ? [key] : [key, twin], k });
      });
    }
    // the parts' own joints that can go slack ({ part, key, type }, the
    // waist first), and the kneeling pose by joint key
    const slack = [];
    rig.parts.forEach((p, part) => {
      const j = rig.joints[p.id];
      if (j && SLACK[j.type]) slack[j.type === "waist" ? "unshift" : "push"]({ part, key: p.id, type: j.type });
    });
    const down = { torso: [0, 30, 0] };
    for (const side of SIDES) for (const part in DOWN_SIDE) down[N[side][part]] = DOWN_SIDE[part];
    // each leg's rest geometry in the body frame (the root on the floor):
    // the hip, the knee's offset from it, the shin (knee to ankle), their
    // lengths, the ankle's rest place, and which way is outward (+x left)
    const geo = {}, joint = {};
    const sum = (p) => { const o = [0, 0, 0]; for (; p; p = p.parent === null ? null : rig.parts[p.parent]) for (let k = 0; k < 3; k++) o[k] += p.pivot[k]; return o; };
    for (const side of SIDES) {
      const shin = rig.bones.find((b) => b.id === N[side].shin), foot = rig.parts.find((p) => p.id === N[side].foot);
      const leg = rig.parts.find((p) => p.id === N[side].leg);
      if (!shin || !foot || !leg) continue;
      const hip = sum(leg), knee = shin.knee.slice(), ankle = sum(foot);
      const shinV = foot.pivot.map((v, k) => v - knee[k]);
      geo[side] = { hip, knee, shin: shinV, l1: Math.hypot(...knee), l2: Math.hypot(...shinV), ankle, out: side === "left" ? 1 : -1 };
    }
    for (const key in rig.joints) joint[key] = rig.joints[key];
    const legKeys = new Set();
    for (const side of SIDES) for (const k of ["leg", "knee", "foot"]) legKeys.add(N[side][k]);
    const foot = () => ({ z: 0, sx: 0, dx: 0, lift: 0, sw: 0, th: 0, x: 0, zf: 0, free: 0, A: [0, 0, 0] });
    const feet = [foot(), foot()];
    const head = rig.parts.findIndex((p) => p.id === "head");
    return (rig.motion = {
      walk: Rig.zero(rig), air: Rig.zero(rig), legs: legs(rig), steps, slack, down,
      geo, joint, legKeys, feet, caps: [0, 0], gp: { keys: [[], [], []] }, head, gaits: !!(geo.left && geo.right),
      temp: walker(), probe: foot(), probe2: foot(), q: [0, 0], qp: [0, 0],
    });
  }

  // ---- postures (the clone's): kneeling, sitting, dragging, crumpled ----
  // A body that cannot stand takes one of four postures (Clone.posture: 1
  // kneeling, 2 sitting, 3 dragging, 4 crumpled; 0 is standing, the rest of
  // this file). Each is an explicit pose with a tilted root (`pitch`,
  // `roll`, radians, on the angle set beside `lift`), its supports put on
  // the floor by the same two-bone IK the walk uses, and the root lowered
  // until the lowest of them touches: what touches is read from the body's
  // own voxels (`s.hull`, Motion.hull: a few extreme points per bone, so a
  // stump rests on its own end). The root turns about the hips, not the
  // feet (`shift`, metres in the body frame, keeps the hips over `pos`;
  // Motion.root gives the root to draw and to send).
  //   kneeling (side `s.lame` lost below the knee, or unable to stand): that
  //     knee on the floor, the shin back along it, the other foot planted
  //     ahead, the root rolled a little toward the lost side;
  //   sitting (side `s.lame` lost above the knee): pitched forward, on the
  //     other knee and the working hands (`s.hands`), the stump forward;
  //   dragging (neither leg stands): lying forward, the hands reaching ahead;
  //   crumpled: slack, lying forward, on the back or on a side (`fall`, from
  //     the last blow), still.
  // Moving (by `s.stride`, along `s.travel`), the supports step in turn as
  // the walk's feet do: each planted where it lands while the body passes
  // over it, then brought ahead along a smooth curve, a stride a step.
  // Changing posture (`Motion.posture`, once a frame) blends from the pose
  // last drawn over STUMBLE_S, eased; going down on a side the root tips
  // toward it on the way (up to STUMBLE_ROLL), then rights itself.
  const STUMBLE_S = 1.0, STUMBLE_ROLL = 12;
  const STRIDES = [0, 0.18, 0.12, 0.25]; // metres a support moves per step, by posture
  const SWING_UP = { knee: 0.04, foot: 0.06, hand: 0.06 }; // metres a stepping support lifts
  const SHIN_RISE = 15; // degrees: a shin on the floor behind its knee rises this much toward the foot
  const SETTLE_LIFT_S = 0.07; // seconds: a lying body's height follows a lost part (about 0.2 s to settle)
  const GO_RATE = 3; // per second: the steps' lift fades in and out as the body starts and stops
  const FALLS = { forward: 0, back: 1, left: 2, right: 3 };
  const HULL_DIRS = [];
  // every direction of whole steps up to 2 each way (98), so a flat cut
  // face turned any way still has a point near its lowest corner
  const gcd = (p, q) => (q ? gcd(q, p % q) : Math.abs(p));
  for (let x = -2; x <= 2; x++) for (let y = -2; y <= 2; y++) for (let z = -2; z <= 2; z++) if ((x || y || z) && gcd(gcd(x, y), z) === 1) HULL_DIRS.push([x, y, z]);

  // A few points per bone that stand for its voxels' extent (the extreme
  // voxel along each of 98 directions, by its lower corner), from a body
  // as Cut.rigid gives it ({ count, bone, local }); `half` is half a voxel
  // (metres). { bone: Uint16Array, local: Float32Array (3 per point) }.
  // (Deathmatch fix-ups: a body with no voxels left, a fighter's own body
  // once its corpse has taken them, has no hull: null, and what rests on it
  // is the joints', as before any voxels came; an empty hull's lowest point
  // was at infinity, and its lift and every pose sent with it not a number.)
  function hull(rig, body, half) {
    const nb = rig.bones.length, best = [];
    for (let b = 0; b < nb; b++) best.push(HULL_DIRS.map(() => ({ d: -Infinity, i: -1 })));
    for (let i = 0; i < body.count; i++) {
      const b = body.bone[i], x = body.local[3 * i], y = body.local[3 * i + 1], z = body.local[3 * i + 2];
      if (b >= nb) continue;
      const row = best[b];
      for (let k = 0; k < HULL_DIRS.length; k++) {
        const u = HULL_DIRS[k], d = u[0] * x + u[1] * y + u[2] * z;
        if (d > row[k].d) { row[k].d = d; row[k].i = i; }
      }
    }
    const bone = [], local = [];
    best.forEach((row, b) => {
      const seen = new Set();
      row.forEach((r, k) => {
        // (one point per voxel corner: a voxel extreme several ways may give the same corner)
        const u = HULL_DIRS[k], corner = r.i * 27 + (Math.sign(u[0]) + 1) * 9 + (Math.sign(u[1]) + 1) * 3 + (Math.sign(u[2]) + 1);
        if (r.i < 0 || seen.has(corner)) return;
        seen.add(corner);
        bone.push(b);
        for (let c = 0; c < 3; c++) local.push(body.local[3 * r.i + c] + Math.sign(u[c]) * (half || 0));
      });
    });
    if (!bone.length) return null;
    return { bone: Uint16Array.from(bone), local: Float32Array.from(local) };
  }
  // Without the body's voxels: the joints' places, a crude stand-in.
  function jointHull(rig) {
    const bone = [], local = [];
    rig.bones.forEach((b, i) => {
      bone.push(i); local.push(0, 0, 0);
      if (b.knee) { bone.push(i); local.push(b.knee[0], b.knee[1] - KNEE_PAD, b.knee[2]); }
      else if (b.parent !== null) { bone.push(b.parent); local.push(...rig.parts[i].pivot); }
    });
    return { bone: Uint16Array.from(bone), local: Float32Array.from(local) };
  }

  // The posture record on `s` (made at `target`, already there), moved on
  // by dt seconds toward `target` (0..4). A change starts a blend from
  // `last` (the angle set last drawn, with its root's tilt), or, without
  // one, from the pose it was in. Going to crumpled takes `s.fall` (a
  // FALLS name or index, from the last blow; Motion.fallOf) as its way down.
  // (the readout and bodies, slice 2) `span` (s, optional): how long a
  // change begun now blends (a rise's time); STUMBLE_S without one.
  function posture(rig, s, target, dt, last, span) {
    target = target | 0;
    let p = s.posture;
    if (!p) p = settle(s, target);
    if (target !== p.to) {
      p.snap = last ? copyPose(rig, last, p.snap) : null;
      p.from = p.to; p.to = target; p.u = 0;
      p.span = Number(span) > 0 ? Number(span) : STUMBLE_S;
      if (target === 4) p.fall = fallIndex(s.fall);
    }
    dt = Math.max(0, Number(dt) || 0);
    p.u = Math.min(1, p.u + dt / (p.span || STUMBLE_S));
    p.dt = dt;
    p.go = toward(p.go, (Number(s.speed) || 0) > 0.02 ? 1 : 0, GO_RATE * dt);
    return p;
  }
  // The posture record on `s` set to `target`, the blend finished (a
  // reload, a reset): no stumble. `fall` for a crumpled body.
  function settle(s, target, fall) {
    const p = s.posture || (s.posture = { from: 0, to: 0, u: 1, snap: null, fall: 0, go: 0 });
    p.from = p.to = target | 0; p.u = 1; p.snap = null; p.go = 0; p.span = STUMBLE_S;
    if (fall !== undefined) p.fall = fallIndex(fall);
    return p;
  }
  // (the readout and bodies, slice 2) A limp body's ragdoll came to rest:
  // the lying posture (4) the way it lies (`fall`), blended over STUMBLE_S
  // from `last` (the angle set last drawn: the ragdoll's), so the body
  // eases from where it fell into its own lying pose.
  function lay(rig, s, fall, last) {
    const p = s.posture || settle(s, 4, fall);
    p.snap = last ? copyPose(rig, last, p.snap) : null;
    p.from = 4; p.to = 4; p.u = last ? 0 : 1; p.span = STUMBLE_S;
    p.fall = fallIndex(fall);
    return p;
  }
  const fallIndex = (f) => (typeof f === "string" ? FALLS[f] || 0 : (f | 0) & 3);
  // Which way a body struck by flinch `f` (Cut.flinch: bend + tips the
  // chest to the front, side + to the body's right) falls: "forward",
  // "back", "left" or "right" (onto that side); forward without one.
  function fallOf(f) {
    if (!f || !(Math.abs(f.bend) + Math.abs(f.side) > 0)) return "forward";
    if (Math.abs(f.bend) >= Math.abs(f.side)) return f.bend >= 0 ? "forward" : "back";
    return f.side > 0 ? "right" : "left";
  }
  // The lying pose a stored tilt (radians) was in.
  function fallOfTilt(pitch, roll) {
    if (Math.abs(roll) > Math.abs(pitch)) return roll > 0 ? "right" : "left";
    return pitch >= 0 ? "forward" : "back";
  }
  function copyPose(rig, a, out) {
    out = out || window.Rig.zero(rig);
    for (const key in rig.joints) if (a[key]) out[key].set(a[key]);
    out.lift = a.lift || 0; out.pitch = a.pitch || 0; out.roll = a.roll || 0;
    return out;
  }

  // The root to draw (and to send with a strike) for state s posed as `a`:
  // { pos (world, shifted so the hips stay over s.pos), yaw, pitch, roll,
  // lift }. Standing, that is s's own place, untilted.
  function root(s, a, out) {
    out = out || { pos: [0, 0, 0], yaw: 0, pitch: 0, roll: 0, lift: 0 };
    const pitch = (a && a.pitch) || 0, roll = (a && a.roll) || 0, yaw = Number(s.yaw) || 0;
    const sh = shiftOf(pitch, roll), sy = Math.sin(yaw), cy = Math.cos(yaw);
    // body +x (left) is world [−cos yaw, 0, sin yaw]; +z (front) [−sin yaw, 0, −cos yaw]
    out.pos[0] = s.pos[0] - cy * sh[0] - sy * sh[1];
    out.pos[1] = s.pos[1];
    out.pos[2] = s.pos[2] + sy * sh[0] - cy * sh[1];
    out.yaw = yaw; out.pitch = pitch; out.roll = roll; out.lift = (a && a.lift) || 0;
    return out;
  }
  // The body-frame shift [x, z] that keeps the hips over the body's place
  // under tilt (pitch, roll): minus where the tilt moves them.
  const HIP_H = 0.95;
  function shiftOf(pitch, roll) {
    // Rx(pitch) Rz(roll) (0, h, 0): Rz gives (−h sin r, h cos r, 0)
    const x = -HIP_H * Math.sin(roll), y = HIP_H * Math.cos(roll);
    return [-x, -(Math.sin(pitch) * y)];
  }

  // Per rig: bone indices and geometry the postures need.
  function postureCache(rig, L) {
    if (L.post) return L.post;
    const bi = (id) => rig.bones.findIndex((b) => b.id === id);
    const pi = (id) => rig.parts.findIndex((p) => p.id === id);
    const side = {};
    for (const s of SIDES) {
      const n = N[s];
      const ua = rig.parts[pi(n.arm)], la = rig.parts[pi(n.forearm)], hd = rig.parts[pi(n.hand)];
      side[s] = {
        leg: bi(n.leg), shin: bi(n.shin), foot: bi(n.foot), arm: bi(n.arm), forearm: bi(n.forearm), hand: bi(n.hand), fingers: bi(n.fingers),
        c1: la ? la.pivot.slice() : null, c2: hd ? hd.pivot.slice() : null, armParent: ua ? ua.parent : -1,
        fpiv: (rig.parts[pi(n.fingers)] || { pivot: [0, 0, 0] }).pivot.slice(),
      };
    }
    const legBones = (s) => [side[s].leg, side[s].shin, side[s].foot];
    const armBones = (s) => [side[s].arm, side[s].forearm, side[s].hand, side[s].fingers];
    const arms = new Set([...armBones("left"), ...armBones("right")]), trunk = new Set();
    for (let b = 0; b < rig.bones.length; b++) if (!arms.has(b)) trunk.add(b);
    return (L.post = {
      side, legBones, armBones, legSet: { left: new Set(legBones("left")), right: new Set(legBones("right")) }, trunk,
      hips: pi("hips"), gm: new Float32Array(16 * rig.bones.length),
      target: window.Rig.zero(rig), from: window.Rig.zero(rig), joints: jointHull(rig),
      ROOT: { pos: [0, 0, 0], yaw: -Math.PI, pitch: 0, roll: 0 },
    });
  }

  // Bone matrices with the root at the origin, unturned (the ground frame:
  // +x the body's left, +z its front, y up), tilted, at a's lift.
  function groundBones(rig, P, a, pitch, roll) {
    P.ROOT.pitch = pitch; P.ROOT.roll = roll;
    return window.Rig.matrices(rig, P.ROOT, a, P.gm);
  }
  // The lowest point (y) of hull h under ground bones gm, over the bones in
  // `only` (a Set; all when null); the point itself into `at` if given.
  function lowest(h, gm, only, at) {
    let lo = Infinity;
    for (let i = 0; i < h.bone.length; i++) {
      const b = h.bone[i];
      if (only && !only.has(b)) continue;
      const o = 16 * b, x = h.local[3 * i], y = h.local[3 * i + 1], z = h.local[3 * i + 2];
      const wy = gm[o + 1] * x + gm[o + 5] * y + gm[o + 9] * z + gm[o + 13];
      if (wy < lo) {
        lo = wy;
        if (at) { at[0] = gm[o] * x + gm[o + 4] * y + gm[o + 8] * z + gm[o + 12]; at[1] = wy; at[2] = gm[o + 2] * x + gm[o + 6] * y + gm[o + 10] * z + gm[o + 14]; }
      }
    }
    return lo;
  }
  const rot3 = (gm, b) => { const o = 16 * b; return [gm[o], gm[o + 1], gm[o + 2], gm[o + 4], gm[o + 5], gm[o + 6], gm[o + 8], gm[o + 9], gm[o + 10]]; };
  const pos3 = (gm, b) => [gm[16 * b + 12], gm[16 * b + 13], gm[16 * b + 14]];
  const sub = (p, q) => [p[0] - q[0], p[1] - q[1], p[2] - q[2]];

  // Two bones by IK in ground bones gm: joint j1 (3 dofs, on a bone whose
  // parent bone is `parent`, its pivot at P1, ground) with the middle
  // joint's offset c1 (j1's frame), joint j2 (1 dof) with the end's offset
  // c2 (j2's frame, from the middle joint); the end to T (ground), the
  // middle joint toward poleG (ground; poleRest: the same at rest).
  function limb(L, gm, parent, k1, k2, c1, c2, P1, T, poleG, poleRest, a) {
    const Rp = rot3(gm, parent), Tl = Ik.tapply(Rp, sub(T, P1)), pole = Ik.tapply(Rp, poleG);
    const ik = Ik.twoBone([0, 0, 0], Tl, Math.hypot(...c1), Math.hypot(...c2), pole);
    const u = Ik.norm(Tl), pd = Ik.dot(pole, u);
    const hinge = Ik.cross(Ik.norm([pole[0] - u[0] * pd, pole[1] - u[1] * pd, pole[2] - u[2] * pd]), u);
    const r = Ik.norm([c1[0] + c2[0], c1[1] + c2[1], c1[2] + c2[2]]), rd = Ik.dot(poleRest, r);
    const restSide = Ik.cross(Ik.norm([poleRest[0] - r[0] * rd, poleRest[1] - r[1] * rd, poleRest[2] - r[2] * rd]), r);
    Ik.aim(L.joint[k1], c1, ik.mid, a[k1], restSide, hinge);
    L.joint[k1].dofs.forEach((d, i) => { a[k1][i] = Math.min(d.hi, Math.max(d.lo, a[k1][i])); }); // (the end follows what the limits allow)
    const R1 = Ik.rotation(L.joint[k1], a[k1]), m = Ik.apply(R1, c1);
    Ik.aim(L.joint[k2], c2, Ik.tapply(R1, sub(Tl, m)), a[k2]);
    return Ik.mul(Ik.mul(Rp, R1), Ik.rotation(L.joint[k2], a[k2]));
  }
  // One bone (the thigh) of `side` aimed along dG (ground), its knee hinge
  // kept across.
  function aimThigh(L, gm, P, side, dG, a) {
    const Rp = rot3(gm, P.hips), n = N[side];
    Ik.aim(L.joint[n.leg], L.geo[side].knee, Ik.tapply(Rp, dG), a[n.leg], [1, 0, 0], Ik.tapply(Rp, [1, 0, 0]));
  }

  // Where support i of n is, along the travel (metres from its home), and
  // how high it is lifted (0..1), at distance walked D with a stride per
  // step: planted it moves back exactly as the body moves on, then swings
  // ahead; one at a time.
  function stepOf(i, n, D, stride, out) {
    const swing = Math.min(0.4, 0.8 / n), b = 1 - swing, S = b * stride;
    const x = D / stride + i / n, p = x - Math.floor(x);
    if (p < b) { out.o = S / 2 - (S * p) / b; out.up = 0; }
    else {
      const q = (p - b) / swing, h = q * q * (3 - 2 * q);
      out.o = -S / 2 + S * h; out.up = Math.sin(Math.PI * q);
    }
    return out;
  }

  // The pose of posture `which` (1..4) for state s, into `a` (with lift,
  // pitch and roll): unclamped by design, inside the limits as made.
  const STEP = { o: 0, up: 0 };
  // posturePose, kept on the posture record per slot and given again while
  // nothing it depends on has changed (a body at rest costs nothing)
  function posturePose(rig, L, s, which, fall, a, slot) {
    const rec = s.posture, tr = s.travel || AHEAD, hands = s.hands || [true, true];
    const key = [which, fall | 0, s.lame | 0, !!hands[0], !!hands[1], Number(s.stride) || 0, rec ? rec.go : 0, tr[0], tr[1]];
    const memo = rec && (rec.memo || (rec.memo = {}));
    const m = memo && memo[slot];
    if (m && m.hull === s.hull && m.key.every((v, i) => v === key[i])) return copyPose(rig, m.pose, a);
    buildPose(rig, L, s, which, fall, a);
    if (memo) memo[slot] = { key, hull: s.hull, pose: copyPose(rig, a, m && m.pose) };
    return a;
  }
  function buildPose(rig, L, s, which, fall, a) {
    const P = postureCache(rig, L), h = s.hull || P.joints, rec = s.posture;
    const handMemo = rec ? rec.hands || (rec.hands = {}) : {};
    reset(rig, a);
    a.lift = 0;
    const m = (s.lame | 0) === 1 ? 1 : 0, M = SIDES[m], G = SIDES[1 - m], sm = m === 0 ? 1 : -1;
    const hands = s.hands || [true, true];
    const go = rec ? rec.go : 0, D = Number(s.stride) || 0, tr = s.travel || AHEAD;
    const trLen = Math.hypot(tr[0], tr[1]) || 1, tx = tr[0] / trLen, tz = tr[1] / trLen;
    let pitch = 0, roll = 0;
    // supports that step, in turn: { kind, home: [x, z] relative to the hips' ground place }
    const steps = [];
    const at = (i, n) => { stepOf(i, n, D, STRIDES[which] || 0.2, STEP); return { dx: tx * STEP.o, dz: tz * STEP.o, up: STEP.up * go }; };
    const hangArm = (side, flex) => { put(a, N[side].arm, FLEX, flex); put(a, N[side].arm, ABD, 8); put(a, N[side].forearm, 0, 15); put(a, N[side].fingers, 0, 20); };
    if (which === 4) {
      // slack, lying: forward, on the back, or on a side
      const f = fall | 0;
      put(a, "torso", BEND, 12); put(a, "neck", PITCH, -10);
      for (const side of SIDES) {
        put(a, N[side].leg, FLEX, 10); put(a, N[side].knee, 0, 15); put(a, N[side].foot, ANKLE_PITCH, -25);
        put(a, N[side].arm, ABD, 15); put(a, N[side].forearm, 0, 20); put(a, N[side].fingers, 0, 25);
      }
      if (f === 0) { pitch = 88; put(a, "head", YAW, 40); }
      else if (f === 1) { pitch = -86; put(a, "torso", BEND, -5); put(a, "head", YAW, -35); }
      else {
        const k = f === 3 ? 1 : -1; // onto the right side: the left (+x) comes up, roll +
        roll = 72 * k; pitch = 50; // (rolled most of the way over: lower than square on the shoulder)
        put(a, "torso", BEND, 20);
        for (const side of SIDES) { put(a, N[side].leg, FLEX, 0); put(a, N[side].knee, 0, 27); }
        // the arm underneath up past the head, the one on top bent across
        const under = N[f === 3 ? "right" : "left"], over = N[f === 3 ? "left" : "right"];
        put(a, under.arm, FLEX, 165); put(a, under.arm, ABD, -30); put(a, under.forearm, 0, 22);
        put(a, over.arm, FLEX, 32); put(a, over.arm, ABD, 0); put(a, over.forearm, 0, 105);
        put(a, "torso", SIDE, 8 * k);
      }
      pitch /= RAD; roll /= RAD;
      groundBones(rig, P, a, pitch, roll);
      a.lift = -lowest(h, P.gm, null);
      a.pitch = pitch; a.roll = roll;
      return a;
    }
    if (which === 1) {
      // kneeling: the lost side's knee down, the other foot planted ahead
      pitch = 4 / RAD; roll = (-sm * 8) / RAD;
      put(a, "torso", BEND, 4);
      put(a, "torso", SIDE, -sm * 4); // the chest a little back over the knee
      for (const side of SIDES) hangArm(side, 10);
      const kn = at(0, 2), ft = at(1, 2);
      groundBones(rig, P, a, pitch, roll);
      const hipG = pos3(P.gm, P.side[G].leg);
      // the knee under the hip, a little ahead; the shin back along the floor
      const l1 = L.geo[M].l1, kdx = kn.dx, kdz = 0.06 + kn.dz;
      aimThigh(L, P.gm, P, M, [kdx, -Math.sqrt(Math.max(0.01, l1 * l1 - kdx * kdx - kdz * kdz)), kdz], a);
      put(a, N[M].knee, 0, Math.min(138, at2(a, N[M].leg, FLEX) - pitch * RAD + 90 + SHIN_RISE)); put(a, N[M].foot, ANKLE_PITCH, DOWN_FOOT);
      groundBones(rig, P, a, pitch, roll);
      a.lift = -lowest(h, P.gm, P.legSet[M]) + SWING_UP.knee * kn.up;
      groundBones(rig, P, a, pitch, roll);
      // the planted foot: flat, its ankle a thigh's length ahead of the hip
      const g = L.geo[G], T = [hipG[0] - g.out * 0.04 + ft.dx, g.ankle[1] + SWING_UP.foot * ft.up, hipG[2] + 0.4 + ft.dz];
      footTo(L, P, G, T, a);
    } else if (which === 2) {
      // sitting: pitched forward over the remaining knee, the hands down
      pitch = 52 / RAD; roll = (-sm * 5) / RAD;
      put(a, "torso", BEND, 20);
      put(a, N[M].leg, FLEX, 100); put(a, N[M].knee, 0, 30); // the stump forward, clear of the floor
      const n = 1 + (hands[0] ? 1 : 0) + (hands[1] ? 1 : 0);
      const kn = at(0, n);
      groundBones(rig, P, a, pitch, roll);
      const l1 = L.geo[G].l1, kdz = 0.2 + kn.dz, kdx = kn.dx;
      aimThigh(L, P.gm, P, G, [kdx, -Math.sqrt(Math.max(0.01, l1 * l1 - kdx * kdx - kdz * kdz)), kdz], a);
      // the shin kept at one slope behind (rising SHIN_RISE), however the thigh swings
      put(a, N[G].knee, 0, Math.min(138, at2(a, N[G].leg, FLEX) - pitch * RAD + 90 + SHIN_RISE)); put(a, N[G].foot, ANKLE_PITCH, DOWN_FOOT);
      groundBones(rig, P, a, pitch, roll);
      a.lift = -lowest(h, P.gm, P.legSet[G]) + SWING_UP.knee * kn.up;
      let i = 1;
      SIDES.forEach((side, k) => {
        if (!hands[k]) { hangArm(side, 30); put(a, N[side].forearm, 0, 110); return; } // folded, clear of the floor
        const st = at(i++, n);
        handTo(rig, L, P, h, side, pitch, roll, [0.05, 0.03], st, a, [side === "left" ? 0.5 : -0.5, 0, -1], [0, -1, 0], handMemo);
      });
    } else {
      // dragging: lying forward, the hands reaching ahead
      pitch = 84 / RAD;
      for (const side of SIDES) { put(a, N[side].leg, FLEX, 0); put(a, N[side].knee, 0, 10); put(a, N[side].foot, ANKLE_PITCH, DOWN_FOOT); }
      put(a, "torso", BEND, -10);
      const n = (hands[0] ? 1 : 0) + (hands[1] ? 1 : 0);
      groundBones(rig, P, a, pitch, roll);
      a.lift = -lowest(h, P.gm, P.trunk);
      let i = 0;
      SIDES.forEach((side, k) => {
        if (!hands[k]) { hangArm(side, 0); return; }
        const st = at(i++, Math.max(1, n));
        handTo(rig, L, P, h, side, pitch, roll, [0.1, 0.36], st, a, [side === "left" ? 1 : -1, 1, 0], [0, -1, 1], handMemo);
      });
    }
    a.pitch = pitch; a.roll = roll;
    return a;
  }
  const at2 = (a, key, k) => (a[key] ? a[key][k] : 0);
  // The foot of `side` flat on the floor, its ankle at T (ground, at the
  // angle set's lift).
  function footTo(L, P, side, T, a) {
    const n = N[side], g = L.geo[side];
    const gm = P.gm;
    const Rf = limb(L, gm, P.hips, n.leg, n.knee, g.knee, g.shin, pos3(gm, P.side[side].leg), T, [0, 0, 1], [0, 0, 1], a);
    Ik.dofs(L.joint[n.foot], Ik.tmul(Rf, [1, 0, 0, 0, 1, 0, 0, 0, 1]), a[n.foot]);
  }
  // The hand of `side` on the floor: the wrist placed `off` [out, ahead]
  // (metres) from the shoulder's ground place, plus the step `st`; lowered
  // until the hand's lowest point is on the floor (or `up` above it), the
  // hand pointing along handDir (ground) as far as the wrist allows.
  function handTo(rig, L, P, h, side, pitch, roll, off, st, a, poleG, handDir, memo) {
    const ps = P.side[side];
    if (!ps.c1 || ps.armParent < 0) return;
    const n = N[side], out = side === "left" ? 1 : -1;
    put(a, n.fingers, 0, 30);
    // the wrist placed so the hand's lowest point is at `up` over the
    // support's place: its height by the secant method from last frame's
    // (halving if that fails: the hand turns as the elbow straightens, so
    // its lowest point does not follow the wrist one for one), then the
    // wrist moved across by what that point missed by. The arm's parent
    // does not move with the arm, so its frame is taken once and the hand
    // is followed by its own two bones, not the whole rig.
    const up = SWING_UP.hand * st.up;
    const gm = groundBones(rig, P, a, pitch, roll);
    const Rp = rot3(gm, ps.armParent), S = pos3(gm, ps.arm);
    const wx = S[0] + out * off[0] + st.dx, wz = S[2] + off[1] + st.dz;
    const byBone = hullByBone(h, rig), hp = byBone[ps.hand] || NONE, fp = byBone[ps.fingers] || NONE;
    const Rk = Ik.rotation(L.joint[n.fingers], a[n.fingers]), fpiv = ps.fpiv;
    const m = memo[side] || (memo[side] = { y: 0.12, cx: 0, cz: 0, ok: false });
    const T = [wx + m.cx, m.y, wz + m.cz], at = HAND_AT;
    const place = (y) => {
      T[1] = y;
      const Rf = limb(L, gm, ps.armParent, n.arm, n.forearm, ps.c1, ps.c2, S, T, poleG, [0, 0, -1], a);
      Ik.aim(L.joint[n.hand], [0, -1, 0], Ik.tapply(Rf, handDir), a[n.hand]);
      // the wrist, the hand's and the fingers' frames, and their lowest point
      const R1 = Ik.mul(Rp, Ik.rotation(L.joint[n.arm], a[n.arm])), e = Ik.apply(R1, ps.c1), w = Ik.apply(Rf, ps.c2);
      const W = [S[0] + e[0] + w[0], S[1] + e[1] + w[1], S[2] + e[2] + w[2]];
      const Rh = Ik.mul(Rf, Ik.rotation(L.joint[n.hand], a[n.hand])), f = Ik.apply(Rh, fpiv), Rfi = Ik.mul(Rh, Rk);
      let lo = Infinity;
      lo = lowestOf(h, hp, Rh, W[0], W[1], W[2], lo, at);
      lo = lowestOf(h, fp, Rfi, W[0] + f[0], W[1] + f[1], W[2] + f[2], lo, at);
      return lo - up;
    };
    const solve = () => {
      // secant from where it was, then halving if that does not settle
      let y0 = T[1], f0 = place(y0);
      if (Math.abs(f0) < HAND_TOL) return;
      let y1 = y0 - f0, f1 = place(y1);
      for (let i = 0; i < 6 && Math.abs(f1) >= HAND_TOL; i++) {
        const d = f1 - f0;
        if (!(Math.abs(d) > 1e-9)) break;
        const y2 = y1 - (f1 * (y1 - y0)) / d;
        y0 = y1; f0 = f1; y1 = Math.max(-0.1, Math.min(0.4, y2)); f1 = place(y1);
      }
      if (Math.abs(f1) < HAND_TOL) return;
      let lo = -0.1, hi = 0.4;
      for (let i = 0; i < 14; i++) { const mid = (lo + hi) / 2; if (place(mid) > 0) hi = mid; else lo = mid; }
      place(hi);
    };
    for (let pass = 0; pass < 4; pass++) {
      solve();
      const ex = wx - at[0], ez = wz - at[2];
      if (Math.hypot(ex, ez) < 0.001) break;
      T[0] += ex; T[2] += ez;
      if (pass === 3) solve();
    }
    m.y = T[1]; m.cx = T[0] - wx; m.cz = T[2] - wz;
  }
  const HAND_TOL = 0.0005, HAND_AT = [0, 0, 0], NONE = [];
  // The hull's point indices by bone (made once per hull).
  function hullByBone(h, rig) {
    if (h.byBone) return h.byBone;
    const out = rig.bones.map(() => []);
    for (let i = 0; i < h.bone.length; i++) if (out[h.bone[i]]) out[h.bone[i]].push(i);
    return (h.byBone = out);
  }
  // The lowest of hull points `idx` in a frame R (3×3) at (x, y, z), below
  // `lo`; the point into `at`.
  function lowestOf(h, idx, R, x, y, z, lo, at) {
    for (let j = 0; j < idx.length; j++) {
      const i = idx[j], px = h.local[3 * i], py = h.local[3 * i + 1], pz = h.local[3 * i + 2];
      const wy = y + R[1] * px + R[4] * py + R[7] * pz;
      if (wy < lo) { lo = wy; at[0] = x + R[0] * px + R[3] * py + R[6] * pz; at[1] = wy; at[2] = z + R[2] * px + R[5] * py + R[8] * pz; }
    }
    return lo;
  }

  // The posture layer on `a` (the standing pose for s, as made): the pose
  // of the posture blended from where it was, the look faced, the root
  // kept off the floor.
  function postured(rig, L, s, a) {
    const P = postureCache(rig, L), p = s.posture, h = s.hull || P.joints;
    const e = smoothstep(0, 1, p.u);
    const tgt = p.to === 0 ? null : posturePose(rig, L, s, p.to, p.fall, P.target, "to");
    let from = p.snap;
    if (!from) from = p.from === 0 ? copyPose(rig, a, P.from) : posturePose(rig, L, s, p.from, p.fall, P.from, "from");
    const T = tgt || a;
    const tp = (tgt && tgt.pitch) || 0, troll = (tgt && tgt.roll) || 0;
    p.pitch = tp; p.roll = troll; // the tilt it is settling into (what the stance keeps)
    for (const key in rig.joints) {
      const v = a[key], f = from[key], t = T[key];
      for (let k = 0; k < v.length; k++) v[k] = lerp(f[k], t[k], e);
    }
    a.lift = lerp(from.lift || 0, T.lift || 0, e);
    a.pitch = lerp(from.pitch || 0, tp, e);
    a.roll = lerp(from.roll || 0, troll, e);
    // the stumble: going down onto a side, the root tips toward it and back
    if (p.u < 1 && (p.to === 1 || p.to === 2)) a.roll += ((s.lame | 0) === 1 ? 1 : -1) * (STUMBLE_ROLL / RAD) * Math.sin(Math.PI * p.u);
    // the look, for a body that is awake
    if (p.to !== 4 && a.head && !s.dead) {
      const look = s.look || NO_LOOK;
      face(L, a, look.yaw * RAD, look.pitch * RAD);
      const hd = L.joint.head.dofs;
      for (let k = 0; k < a.head.length; k++) {
        const want = Math.min(hd[k].hi, Math.max(hd[k].lo, a.head[k]));
        a.head[k] = lerp(from.head[k], want, e);
      }
    }
    // lying still, a body that loses a part settles to its new height over
    // a moment, not at once
    if (p.to === 4 && p.u >= 1 && p.shownLift !== undefined) a.lift = p.shownLift + (a.lift - p.shownLift) * Math.min(1, (p.dt || 0) / SETTLE_LIFT_S);
    floorIt(rig, P, h, a);
    p.shownLift = p.to === 4 && p.u >= 1 ? a.lift : undefined;
    return a;
  }
  // The root raised just enough that nothing of the body is under the floor.
  function floorIt(rig, P, h, a) {
    groundBones(rig, P, a, a.pitch || 0, a.roll || 0);
    a.lift = Math.max(a.lift, a.lift - lowest(h, P.gm, null));
    return a;
  }
  // The same for an angle set changed after Motion.angles (a carried
  // sword, a flinch) of a body in a posture; standing, it is left alone.
  function floor(rig, s, a) {
    const p = s.posture;
    if (!p || (p.to === 0 && p.u >= 1)) return a;
    const L = cache(rig), P = postureCache(rig, L);
    return floorIt(rig, P, s.hull || P.joints, a);
  }

  // Joint angles for state `s`, clamped, into `out` (or a new angle set).
  function angles(rig, s, out) {
    const Rig = window.Rig;
    const a = out || Rig.zero(rig);
    const L = cache(rig);
    const k = L.gaits ? walkerOf(L, s) : null, wWalk = k ? k.w : 0;
    const wAir = amount(s.air), wBoost = amount(s.boost);
    idle(rig, s, a);
    // the legs stand on the walker's feet at any speed (where they were
    // planted, once the body stops); the rest walks by the walk's weight
    if (k) gait(rig, s, k, L.walk);
    if (wAir > 0) air(rig, s, L.air);
    for (const key in rig.joints) {
      const v = a[key], w = L.walk[key], f = L.air[key], leg = L.legKeys.has(key);
      for (let k = 0; k < v.length; k++) {
        if (L.gaits) v[k] = leg ? w[k] : lerp(v[k], w[k], wWalk);
        if (wAir > 0) v[k] = lerp(v[k], f[k], wAir);
      }
    }
    boost(a, s.travel || AHEAD, wBoost);
    const stand = s.stand || [true, true], lame = [false, false];
    for (let n = 0; n < 2; n++) {
      if (stand[n] !== false || stand[1 - n] === false) continue; // both lame is `down`
      const side = N[SIDES[n]];
      lame[n] = true;
      put(a, side.leg, FLEX, LAME_FLEX + 0.5 * at(a, side.leg, FLEX));
      put(a, side.knee, 0, LAME_KNEE + 0.4 * at(a, side.knee, 0));
      add(a, "torso", SIDE, n === 0 ? -LAME_LEAN : LAME_LEAN);
    }
    // (a body in a posture other than standing is posed by its posture, not by `down`)
    const posing = !!(s.posture && (s.posture.to !== 0 || s.posture.u < 1));
    const wDown = s.down && !posing ? smoothstep(0, DOWN_S, Number(s.downFor) || 0) : 0;
    if (wDown > 0) {
      for (const key in L.down) {
        const v = a[key], d = L.down[key];
        if (v) for (let k = 0; k < v.length; k++) v[k] = lerp(v[k], d[k], wDown);
      }
    }
    // the gait's ankles stand; otherwise (in the air, dashing, going down,
    // a lame leg) the ankles hold the feet level against the shins (half
    // that in the air); going down, the feet stretch back late, once the
    // knees are near the floor, so the toes stay out of it
    const toLevel = Math.max(wAir, wBoost, wDown);
    SIDES.forEach((side, n) => {
      const ankle = rig.joints[N[side].foot];
      if (!ankle) return;
      const level = (at(a, N[side].knee, 0) - at(a, N[side].leg, FLEX)) * (1 - 0.5 * wAir);
      const w = lame[n] ? 1 : toLevel, v = a[N[side].foot];
      v[ANKLE_PITCH] = lerp(v[ANKLE_PITCH], level, w);
      for (let k = 1; k < v.length; k++) v[k] *= 1 - w;
      if (wDown > 0) {
        const d = ankle.dofs[ANKLE_PITCH];
        v[ANKLE_PITCH] = lerp(Math.min(d.hi, Math.max(d.lo, v[ANKLE_PITCH])), DOWN_FOOT, wDown * wDown * wDown);
      }
    });
    // looking: yaw shared by the waist (`look.waist`, 30% unset) and neck
    // (20%), pitch by the waist and neck (20% each); the head then turns to
    // face the look
    const look = s.look || NO_LOOK;
    const ly = look.yaw * RAD, lp = look.pitch * RAD, waist = Number.isFinite(look.waist) ? look.waist : 0.3;
    add(a, "neck", YAW, 0.2 * ly); add(a, "torso", TWIST, waist * ly);
    add(a, "neck", PITCH, 0.2 * lp); add(a, "torso", BEND, -0.2 * lp);
    // the breath (`s.breath`: Wind.breath's), on the gait and the look and
    // before the crouch; a limp part keeps its slack (below)
    const breath = breathing(s.breath) ? s.breath : null;
    if (breath) breathe(a, breath, L.joint.torso ? L.joint.torso.dofs[BEND].hi : 0);
    // (weather, slice 6) a cold body shivers (`s.shiver`, 0..1: Cold's)
    if (s.shiver > 0 && !s.dead) shiverIn(a, clamp01(s.shiver), Number(s.t) || 0);
    const limp = s.limp | 0, dead = !!s.dead;
    const limpOf = (part) => ((limp >> part) & 1 ? (s.limpFor ? smoothstep(0, LIMP_S, Number(s.limpFor[part]) || 0) : 1) : 0);
    slacken(L, a, limp, dead, wDown, limpOf);
    Rig.clamp(rig, a);
    // a head going limp leaves the look as it goes slack
    const headLimp = L.head >= 0 ? limpOf(L.head) : 0;
    if (a.head && !dead && headLimp < 1) {
      face(L, a, ly, breath ? lp - GASP_HEAD * clamp01(breath.gasp) : lp);
      if (headLimp > 0) for (let k = 0; k < a.head.length; k++) a.head[k] = lerp(a.head[k], SLACK.head[k], headLimp);
    }
    Rig.clamp(rig, a);
    a.lift = L.gaits && wAir < 1 ? (1 - wAir) * L.walk.lift : 0;
    a.speed = k ? k.v : 0;
    if (wDown > 0) {
      // on whatever reaches the floor (soles, then knees), taken over
      // early in the fall; never lower than the floor allows
      const floor = support(L, a);
      a.lift = Math.max(floor, lerp(a.lift, floor, Math.min(1, 4 * wDown)));
    }
    // the crouch (`s.crouch`, metres: Crouch): a standing body's root
    // lowered by it, the legs solved again with the feet kept (`crouch`);
    // a body going down or in a posture ignores it
    // (and the breath's heave: breathing out, the body sinks a little on
    // its knees, as the crouch lowers it)
    const drop = (Number(s.crouch) || 0) + (breath ? heaveOf(breath, (1 - wAir) * (1 - wBoost)) : 0);
    if (drop > 0 && !posing && !(wDown > 0)) crouch(rig, a, a.lift - drop);
    if (posing) postured(rig, L, s, a);
    else if (a.pitch || a.roll) a.pitch = a.roll = 0;
    return a;
  }

  // The head's dofs (into `a`) that face it along the look (yaw ly, pitch
  // lp, degrees, from the body's front) on top of the waist and neck as
  // they are, upright (its roll takes out the trunk's side bend): whatever
  // the gait, a dash or the lean turned below it.
  function face(L, a, ly, lp) {
    lp = Math.max(-85, Math.min(85, lp));
    let parent = [1, 0, 0, 0, 1, 0, 0, 0, 1];
    if (a.torso) parent = Ik.rotation(L.joint.torso, a.torso);
    if (a.neck) parent = Ik.mul(parent, Ik.rotation(L.joint.neck, a.neck));
    const want = Ik.mul(Ik.axisTurn(1, ly / RAD), Ik.axisTurn(0, -lp / RAD));
    Ik.dofs(L.joint.head, Ik.tmul(parent, want), a.head);
  }

  // Limp joints (the parts in `limp`, and a dead body's head and arms) to
  // their slack pose, in place, each by its weight (`limpOf(part)`, 0..1; a
  // dead body's at once); the waist first, so a limp shoulder can follow its
  // bend while down.
  const slackTarget = [0, 0, 0];
  function slacken(L, a, limp, dead, wDown, limpOf) {
    if (!limp && !dead) return;
    for (const j of L.slack) {
      const slack = SLACK[j.type];
      const w = dead && DEAD_LIMP.has(j.type) ? 1 : limpOf(j.part);
      if (!(w > 0)) continue;
      const v = a[j.key], t = slackTarget;
      for (let k = 0; k < v.length; k++) t[k] = slack[k];
      if (j.type === "waist") t[BEND] = lerp(slack[BEND], L.down.torso[BEND], wDown);
      if (j.type === "shoulder") t[FLEX] += at(a, "torso", BEND) * wDown;
      for (let k = 0; k < v.length; k++) v[k] = lerp(v[k], t[k], w);
    }
  }

  // Range of motion, for judging the joints: each dof in turn (arms both
  // sides together, legs one side at a time) swept rest → upper limit → rest → lower limit → rest over
  // DEMO_SWEEP seconds, everything else straight; repeats.
  function demo(rig, t, out) {
    const a = reset(rig, out || window.Rig.zero(rig));
    const steps = cache(rig).steps;
    const n = Math.floor(t / DEMO_SWEEP);
    const { keys, k } = steps[((n % steps.length) + steps.length) % steps.length];
    const v = Math.sin((2 * Math.PI * (t - n * DEMO_SWEEP)) / DEMO_SWEEP);
    for (const j of keys) {
      if (!a[j]) continue;
      const d = rig.joints[j].dofs[k];
      a[j][k] = v >= 0 ? v * d.hi : -v * d.lo;
    }
    return window.Rig.clamp(rig, a);
  }

  // Vertical offset of the first-person eye (metres, ≤ 0): a dip of up to
  // EYE_BOB at each footfall, scaled by the walk blend and by speed, none in
  // the air. Smooth in every input.
  function eyeBob(s) {
    const k = s.feet && s.feet.ready ? s.feet : null;
    const ground = 1 - amount(s.air), v = k ? k.v : Math.max(0, s.speed || 0);
    const w = (k ? k.w : weightOf(v)) * clamp01(v / FULL_SPEED) * ground;
    if (w <= 0) return 0;
    // in step with the hips' bob: lowest in double support walking, at
    // mid-stance running
    const G = k ? k.G : (Number(s.stride) || 0) / cycle(v);
    const r = k ? k.r : runOf(v), c = (duty(v) + 0.5) / 2, shape = lerp(-0.008, 0.02, r) / 0.02;
    return -EYE_BOB * w * (0.5 - 0.5 * shape * Math.cos(2 * TAU * (footPhase(G, 0) - c)));
  }

  // The walk/run layer alone for state s, as `angles` blends it in (the
  // legs at the walk's weight), unclamped: for judging the gait.
  function gaitOnly(rig, s, out) {
    return gait(rig, s, walkerOf(cache(rig), s), out || window.Rig.zero(rig));
  }

  // The angle set `a` (in the limits, as `angles` makes it) with its root
  // lowered to `lift` (metres; never raised), in place: each leg solved
  // again by IK so its foot stays where `a` has it, the toe tip held and
  // the heel rising as far as the ankle cannot bend further (so a deep
  // crouch goes onto the balls of the feet), every leg dof held in its
  // limits (or, with `unclamped`, not: for judging whether that binds). For
  // the crouch (`angles`, `s.crouch`).
  function crouch(rig, a, lift, unclamped) {
    const L = cache(rig);
    if (!L.gaits || !(lift < (a.lift || 0))) return a;
    const toeOf = (g, n, lift, out) => {
      const Rt = Ik.rotation(L.joint[n.leg], a[n.leg]), Rs = Ik.mul(Rt, Ik.rotation(L.joint[n.knee], a[n.knee]));
      const Rf = Ik.mul(Rs, Ik.rotation(L.joint[n.foot], a[n.foot]));
      const k = Ik.apply(Rt, g.knee), sh = Ik.apply(Rs, g.shin), to = Ik.apply(Rf, [0, -g.ankle[1], TOE]);
      for (let i = 0; i < 3; i++) out.A[i] = g.hip[i] + (i === 1 ? lift : 0) + k[i] + sh[i];
      for (let i = 0; i < 3; i++) out.toe[i] = out.A[i] + to[i];
      const fwd = Ik.apply(Rf, [0, 0, 1]);
      out.th = Math.atan2(fwd[1], Math.hypot(fwd[0], fwd[2])) * RAD;
      return out;
    };
    for (const side of SIDES) {
      const g = L.geo[side], n = N[side], ankle = L.joint[n.foot].dofs[ANKLE_PITCH];
      // where the foot is now: its ankle, pitch (toes up +) and toe tip
      const was = toeOf(g, n, a.lift || 0, { A: [0, 0, 0], toe: [0, 0, 0] }), now = { A: [0, 0, 0], toe: [0, 0, 0] };
      const sole = [0, -g.ankle[1], TOE], corr = [0, 0, 0];
      let th = was.th;
      for (let pass = 0; pass < 6; pass++) {
        // the ankle where a foot at pitch th puts its toe tip back where it
        // was, less what the last pass missed by (the shin's turn swings
        // the foot about the ankle)
        const off = Ik.apply(Ik.axisTurn(0, -th / RAD), sole);
        const p = solveLeg(L, side, [0, 1, 2].map((i) => was.toe[i] - off[i] + corr[i]), th, lift, a);
        toeOf(g, n, lift, now);
        const over = p - (ankle.hi - 1), e = [0, 1, 2].map((i) => was.toe[i] - now.toe[i]);
        if (over <= 0 && Math.hypot(e[0], e[1], e[2]) < 1e-4) break;
        // the heel up as far as the ankle cannot bend
        if (over > 0) th -= over;
        for (let i = 0; i < 3; i++) corr[i] += e[i];
      }
      if (!unclamped) for (const key of [n.leg, n.knee, n.foot]) L.joint[key].dofs.forEach((d, i) => { a[key][i] = Math.min(d.hi, Math.max(d.lo, a[key][i])); });
    }
    a.lift = lift;
    return a;
  }

  return {
    angles, feet: walker, step, demo, eyeBob, eyeBreath, cycle, gait: gaitOnly, crouch,
    posture, settle, lay, root, hull, floor, fallOf, fallOfTilt, STUMBLE_S, STRIDES,
  };
})();
