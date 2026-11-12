// Procedural motion: joint angles for a pose state, as an angle set (see
// rig.js: degrees, one array per joint key, plus `lift`, a root offset in
// metres, and `speed`, the walk's speed in m/s the legs are posed for, for
// what is posed on top: Attack's crouch). A pure function of the state:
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
// clocks; without it a limp part is fully limp), dead }.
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
  // whether it stands, where (`e`: its place in metres walked,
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
    return { ready: false, D: 0, G: 0, v: 0, w: 0, r: 0, lift: 0, feet: [{}, {}] };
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
      k.v = v; k.w = weightOf(v); k.r = runOf(v); steady(k, v, D); k.ready = true;
      k.lift = L.gaits ? place(L, k, D) : 0;
      return k;
    }
    k.v += (v - k.v) * (1 - Math.exp(-dt / SPEED_LAG));
    k.w = toward(k.w, weightOf(k.v), WEIGHT_RATE * dt);
    k.r = toward(k.r, runOf(k.v), RUN_RATE * dt);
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
    k.v = v; k.w = weightOf(v); k.r = runOf(v); steady(k, v, Number(s.stride) || 0);
    return k;
  }
  const footPhase = (G, n) => { const x = G + 0.5 * n; return x - Math.floor(x); };
  function steady(k, v, D) {
    // (as near standing still as the walk's weight is: at a stop, the feet
    // under the hips)
    const w = weightOf(v), b = duty(v), S = w * stance(v), land = w * landing(v);
    k.D = D; k.G = D / cycle(v);
    k.feet.forEach((f, n) => {
      const p = footPhase(k.G, n);
      f.dx = narrowing(v); f.b = b;
      if (p < b) { f.stance = true; f.e = D + land - (S * p) / b; }
      else { f.stance = false; f.glo = k.G - (p - b); f.len = 1 - b; f.zlo = land - S; f.dxlo = f.dx; }
    });
  }
  // Moves walker k on by d metres and dt seconds at speed v: the feet's
  // lift-offs and landings in the order they come, each at the distance
  // walked then.
  function advance(L, k, v, d, dt) {
    const b = duty(v), land = landing(v), g = numbers(L.gp, v, k.r), w = k.w;
    const swinging = !k.feet[0].stance || !k.feet[1].stance;
    let dG = d / cycle(v);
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
            const p = footPhase(G0 + at * dG, n);
            x = p >= f.b ? at : at + (f.b - p) / dG;
          }
          // about to over-reach (walking, only with the other foot down)
          if (d > 0 && (v >= WALK_RUN[0] || k.feet[1 - n].stance)) x = Math.min(x, overReach(L, g, k, n, w, v, G0, dG, D0, d, at));
        } else x = Math.max(at, (f.glo + f.len - G0) / dG);
        if (x < next) { next = x; who = n; }
      });
      if (who < 0) break;
      at = next;
      const f = k.feet[who], G = G0 + at * dG, D = D0 + at * d;
      if (f.stance) {
        const p = footPhase(G, who);
        f.stance = false; f.zlo = f.e - D; f.dxlo = f.dx; f.glo = G; f.len = 1 - Math.min(f.b, p);
      } else {
        f.stance = true; f.e = D + land; f.dx = narrowing(v); f.b = b;
      }
    }
    k.G = G0 + dG;
  }
  // How far through the frame (at..1; 1 for not in it) standing foot n of
  // walker k first has the hips come down more than REACH_SPARE below
  // their bob for its leg to reach it.
  function overReach(L, g, k, n, w, v, G0, dG, D0, d, at) {
    const f = L.probe;
    const over = (x) => {
      const G = G0 + x * dG;
      footAt(g, k, G, n, v, D0 + x * d, f);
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
  function footAt(g, k, G, n, v, D, out) {
    const f = k.feet[n];
    // where the foot is in its own cycle, for its pitch: its phase while it
    // stands (up to its stance's end), then on through its swing from where
    // it lifted (so a foot lifted early pitches on without a jump)
    let tau;
    if (f.stance) {
      out.z = f.e - D; out.dx = f.dx; out.lift = 0; out.sw = 0;
      tau = Math.min(footPhase(G, n), f.b);
    } else {
      // from where it lifted to where it will land, moving back at the
      // ground's speed at both ends (a Hermite whose end slopes match it).
      // Walking, also unaccelerated there (quintic), so the foot leaves and
      // meets the floor going up and down rather than skimming along it;
      // running, a cubic, which swings less far past the hips either way
      // (the heel tuck lifts the foot clear anyway)
      const s = clamp01((G - f.glo) / f.len), s2 = s * s, s3 = s2 * s, s4 = s3 * s, s5 = s4 * s, m = -cycle(v) * f.len;
      const h5 = 10 * s3 - 15 * s4 + 6 * s5, h3 = 3 * s2 - 2 * s3, z1 = landing(v);
      const quintic = (1 - h5) * f.zlo + h5 * z1 + (s - 6 * s3 + 8 * s4 - 3 * s5 + (-4 * s3 + 7 * s4 - 3 * s5)) * m;
      const cubic = (1 - h3) * f.zlo + h3 * z1 + (s - 2 * s2 + s3 + (s3 - s2)) * m;
      out.z = lerp(quintic, cubic, g.r);
      out.dx = lerp(f.dxlo, narrowing(v), h3);
      // a walk's low arc; a run's heel tucking up behind, highest early
      // (at s 0.36), so the foot clears the floor as it swings back
      const arc = Math.sin(Math.PI * s), tuck = Math.sin(Math.PI * (s + 0.6 * s * (1 - s)));
      out.lift = lerp(g.hw * arc * arc, g.hr * tuck * tuck, g.r);
      out.sw = Math.max(s, 1e-9);
      tau = 1 - f.len * (1 - s);
    }
    // the pitch keys placed at the phases of the duty factor the foot
    // landed with, so the spline runs smoothly through lift-off
    out.th = lerp(cyc(atPhase(PITCH_WALK, f.b, g.keys[0]), tau), cyc(atPhase(PITCH_RUN, f.b, g.keys[1]), tau), g.r);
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
    f.x = geo.ankle[0] - geo.out * f.dx;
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
      footAt(g, k, k.G, n, v, D, f);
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
    for (const f of L.feet) home = Math.max(home, Math.abs(f.z), f.dx, f.lift);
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
    const vv = Math.min(1, v / 2), lead = ARM_LEAD * r;
    SIDES.forEach((side, n) => {
      const ph = TAU * ((u + 0.5 * n + lead) % 1);
      put(a, N[side].arm, FLEX, lerp(-(10 + 8 * vv) * Math.cos(ph), -5 - (34 + 8 * sprint) * Math.cos(ph), r));
      put(a, N[side].arm, ABD, lerp(5, 8, r));
      put(a, N[side].forearm, 0, lerp(20 - 12 * Math.cos(ph - 0.06 * TAU), 88 - 14 * Math.cos(ph - 0.06 * TAU), r));
      put(a, N[side].fingers, 0, lerp(25, 45, r));
    });
    // the chest turns against the pelvis's turn toward the leading leg (the
    // right shoulder comes forward with the left foot), bends over the
    // standing leg, and leans with speed
    put(a, "torso", TWIST, lerp(5, 8, r) * vv * Math.cos(TAU * (u + lead)));
    put(a, "torso", SIDE, -lerp(2.5, 1.5, r) * Math.cos(TAU * (u - g.beta / 2)));
    put(a, "torso", BEND, lerp(3, 9, r) + 4 * sprint);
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
    const foot = () => ({ z: 0, dx: 0, lift: 0, sw: 0, th: 0, x: 0, zf: 0, free: 0, A: [0, 0, 0] });
    const feet = [foot(), foot()];
    const head = rig.parts.findIndex((p) => p.id === "head");
    return (rig.motion = {
      walk: Rig.zero(rig), air: Rig.zero(rig), legs: legs(rig), steps, slack, down,
      geo, joint, legKeys, feet, caps: [0, 0], gp: { keys: [[], []] }, head, gaits: !!(geo.left && geo.right),
      temp: walker(), probe: foot(),
    });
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
    const wDown = s.down ? smoothstep(0, DOWN_S, Number(s.downFor) || 0) : 0;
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
    // looking: yaw shared by the waist (30%) and neck (20%), pitch by the
    // waist and neck (20% each); the head then turns to face the look
    const look = s.look || NO_LOOK;
    const ly = look.yaw * RAD, lp = look.pitch * RAD;
    add(a, "neck", YAW, 0.2 * ly); add(a, "torso", TWIST, 0.3 * ly);
    add(a, "neck", PITCH, 0.2 * lp); add(a, "torso", BEND, -0.2 * lp);
    const limp = s.limp | 0, dead = !!s.dead;
    const limpOf = (part) => ((limp >> part) & 1 ? (s.limpFor ? smoothstep(0, LIMP_S, Number(s.limpFor[part]) || 0) : 1) : 0);
    slacken(L, a, limp, dead, wDown, limpOf);
    Rig.clamp(rig, a);
    // a head going limp leaves the look as it goes slack
    const headLimp = L.head >= 0 ? limpOf(L.head) : 0;
    if (a.head && !dead && headLimp < 1) {
      face(L, a, ly, lp);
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
  // a crouching swing (Attack).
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

  return { angles, feet: walker, step, demo, eyeBob, cycle, gait: gaitOnly, crouch };
})();
