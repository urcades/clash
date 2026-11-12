// Procedural motion: joint angles for a pose state, as an angle set (see
// rig.js: degrees, one array per joint key, plus `lift`, a root offset in
// metres). Every result is a smooth function of the state; nothing keeps
// time except `t` and `stride`.
//
// State: { pos, yaw, speed (m/s, horizontal), stride (metres walked on the
// ground), air (0 grounded .. 1 airborne; the caller ramps it; a boolean
// counts as 0 or 1), boost (0..1, likewise), and optionally look: { yaw,
// pitch } (radians, where the character looks relative to its facing),
// travel: [x, z] (unit horizontal velocity direction in the body frame, +x
// left, +z front), t (seconds, for idle), vy (vertical speed, m/s), and
// what the body has lost (from the server's `caps`): limp (a mask of the
// parts that do not work, bit i for part i), stand: [left, right] (whether
// each leg can stand; missing means both), down (true when it cannot stand
// on either leg, is unconscious or dead), downFor (seconds since it went
// down; the caller keeps that clock), dead }.
//
// A limp part's own joint (the one to its parent) goes to its slack pose
// and takes no gait, look or pose; the legs are left to `stand` and `down`.
// One leg that cannot stand limps: its stride is halved and stiff, and the
// body leans over it. Down sinks to the knees over DOWN_S (hips and knees
// flexed, waist bent forward, arms hanging), the knees on the floor; a dead
// body's head and arms are limp as well.
window.Motion = (() => {
  const RAD = 180 / Math.PI;
  const STRIDE_LENGTH = 0.9; // metres per step; a gait cycle is two
  const FULL_SPEED = 8; // m/s at which the gait reaches its full swing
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
  // At a sprint both legs are bent through most of the cycle; past this the
  // hips stop sinking (metres) and the feet leave the floor, as in a run.
  const SINK_MAX = 0.06;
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

  // Walking and running, by speed and stride. The hip swings about a centre
  // pushed forward as the swing grows, so the back of the swing stays inside
  // the hip's 20° extension; the knee folds while its leg swings through and
  // stays slightly bent under load.
  function walk(rig, s, a) {
    reset(rig, a);
    const run = clamp01(s.speed / FULL_SPEED);
    const phase = (s.stride * Math.PI) / STRIDE_LENGTH;
    const swing = 15 + 25 * run, centre = Math.max(0, swing - 18);
    const kneePeak = 30 + 35 * run, kneeLoad = 10;
    const armSwing = 10 + 25 * run;
    SIDES.forEach((side, n) => {
      const ph = phase + n * Math.PI;
      put(a, N[side].leg, FLEX, centre + swing * Math.sin(ph));
      // forward swing while cos(ph) > 0; the fold peaks as the thigh comes
      // through (folding earlier, behind the body, would push the toe into
      // the floor once the ankle runs out of range)
      const through = Math.max(0, Math.cos(ph - 0.7));
      put(a, N[side].knee, 0, kneeLoad + (kneePeak - kneeLoad) * through * through);
      put(a, N[side].arm, FLEX, -armSwing * Math.sin(ph));
      put(a, N[side].arm, ABD, 4 + 3 * run);
      put(a, N[side].forearm, 0, 15 + 55 * run);
      put(a, N[side].fingers, 0, 20);
    });
    const twist = (3 + 5 * run) * Math.sin(phase); // the shoulders turn with the arms
    const lean = 12 * run;
    put(a, "torso", TWIST, twist);
    put(a, "torso", BEND, lean);
    // the head keeps the gaze level and ahead
    put(a, "head", PITCH, lean);
    put(a, "head", YAW, -twist);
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

  // How far the hips sink (metres) for a leg at hip flexion h and knee bend
  // k (degrees), its thigh and shin hanging straight at rest.
  function sink(leg, h, k) {
    if (!leg) return 0;
    return leg.thigh + leg.shin - leg.thigh * Math.cos(h / RAD) - leg.shin * Math.cos((h - k) / RAD);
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
    return (rig.motion = { walk: Rig.zero(rig), air: Rig.zero(rig), legs: legs(rig), steps, slack, down });
  }

  // Joint angles for state `s`, clamped, into `out` (or a new angle set).
  function angles(rig, s, out) {
    const Rig = window.Rig;
    const a = out || Rig.zero(rig);
    const L = cache(rig);
    const wWalk = smoothstep(WALK_FROM, WALK_FULL, s.speed || 0);
    const wAir = amount(s.air), wBoost = amount(s.boost);
    idle(rig, s, a);
    if (wWalk > 0) walk(rig, s, L.walk);
    if (wAir > 0) air(rig, s, L.air);
    for (const key in rig.joints) {
      const v = a[key], w = L.walk[key], f = L.air[key];
      for (let k = 0; k < v.length; k++) {
        if (wWalk > 0) v[k] = lerp(v[k], w[k], wWalk);
        if (wAir > 0) v[k] = lerp(v[k], f[k], wAir);
      }
    }
    boost(a, s.travel || AHEAD, wBoost);
    const stand = s.stand || [true, true];
    for (let n = 0; n < 2; n++) {
      if (stand[n] !== false || stand[1 - n] === false) continue; // both lame is `down`
      const side = N[SIDES[n]];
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
    // the ankles hold the feet level against the shins (half that in the
    // air); going down, the feet stretch back late, once the knees are near
    // the floor, so the toes stay out of it
    for (const side of SIDES) {
      let level = (at(a, N[side].knee, 0) - at(a, N[side].leg, FLEX)) * (1 - 0.5 * wAir);
      const ankle = rig.joints[N[side].foot];
      if (wDown > 0 && ankle) {
        const d = ankle.dofs[ANKLE_PITCH];
        level = lerp(Math.min(d.hi, Math.max(d.lo, level)), DOWN_FOOT, wDown * wDown * wDown);
      }
      put(a, N[side].foot, ANKLE_PITCH, level);
    }
    // looking: yaw split head 50%, neck 20%, waist 30%; pitch 60/20/20
    const look = s.look || NO_LOOK;
    const ly = look.yaw * RAD, lp = look.pitch * RAD;
    add(a, "head", YAW, 0.5 * ly); add(a, "neck", YAW, 0.2 * ly); add(a, "torso", TWIST, 0.3 * ly);
    add(a, "head", PITCH, 0.6 * lp); add(a, "neck", PITCH, 0.2 * lp); add(a, "torso", BEND, -0.2 * lp);
    slacken(L, a, s.limp | 0, !!s.dead, wDown);
    Rig.clamp(rig, a);
    // on the ground the hips sink with the straighter leg, so it stays
    // planted, up to SINK_MAX
    const drop = Math.min(SINK_MAX,
      sink(L.legs.left, at(a, N.left.leg, FLEX), at(a, N.left.knee, 0)),
      sink(L.legs.right, at(a, N.right.leg, FLEX), at(a, N.right.knee, 0)));
    a.lift = drop > 0 && wAir < 1 ? -(1 - wAir) * drop : 0;
    if (wDown > 0) {
      // on whatever reaches the floor (soles, then knees), taken over
      // early in the fall; never lower than the floor allows
      const floor = support(L, a);
      a.lift = Math.max(floor, lerp(a.lift, floor, Math.min(1, 4 * wDown)));
    }
    return a;
  }

  // Limp joints (the parts in `limp`, and a dead body's head and arms) to
  // their slack pose, in place; the waist first, so a limp shoulder can
  // follow its bend while down.
  function slacken(L, a, limp, dead, wDown) {
    if (!limp && !dead) return;
    for (const j of L.slack) {
      const slack = SLACK[j.type];
      if (!((limp >> j.part) & 1 || (dead && DEAD_LIMP.has(j.type)))) continue;
      const v = a[j.key];
      for (let k = 0; k < v.length; k++) v[k] = slack[k];
      if (j.type === "waist") v[BEND] = lerp(slack[BEND], L.down.torso[BEND], wDown);
      if (j.type === "shoulder") v[FLEX] += at(a, "torso", BEND) * wDown;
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
    const ground = 1 - amount(s.air);
    const w = smoothstep(WALK_FROM, WALK_FULL, s.speed || 0) * clamp01((s.speed || 0) / FULL_SPEED) * ground;
    if (w <= 0) return 0;
    const phase = ((s.stride || 0) * Math.PI) / STRIDE_LENGTH;
    return -EYE_BOB * w * (0.5 - 0.5 * Math.cos(2 * phase));
  }

  return { angles, demo, eyeBob };
})();
