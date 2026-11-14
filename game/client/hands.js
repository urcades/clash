// The hands, for main.js: which of a body's hands are on it (a glove is
// drawn only on a hand that is), how a bare punch rises from the arms as
// they hang and comes back to them (an unarmed body has no guard), and the
// test key H's blow: which wrist it takes and the blade's path through it.
// Pure; assigns window.Hands.
window.Hands = (() => {
  const UP = [0, 1, 0];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const scale = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
  const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]); return l > 1e-9 ? scale(a, 1 / l) : null; };
  const smoothstep = (u) => { const x = Math.min(1, Math.max(0, u)); return x * x * (3 - 2 * x); };

  // Which hands are on a body: [left, right], each true while any voxel of
  // its part (part index `leftPart`, `rightPart`; −1: the rig has none) is
  // in `voxels` (an iterable of { part }), limp or not.
  function present(voxels, leftPart, rightPart) {
    let left = leftPart < 0, right = rightPart < 0;
    for (const v of voxels) {
      if (v.part === leftPart) left = true;
      else if (v.part === rightPart) right = true;
      if (left && right) break;
    }
    return [left, right];
  }

  // How much of a bare punch's pose (Attack.apply's) is shown over the
  // arms as motion has them, for the swing's phase `ph` (Attack.phase):
  // rising over the windup (smoothstep), all of it while it holds and
  // strikes, falling back over the recovery; none when it is done. So the
  // arm rises from hanging with no pop and comes back to hanging.
  function bareWeight(ph) {
    if (!ph) return 0;
    if (ph.stage === "windup") return smoothstep(ph.u);
    if (ph.stage === "hold" || ph.stage === "active") return 1;
    if (ph.stage === "recover") return 1 - smoothstep(ph.u);
    return 0;
  }
  // The joints a punch moves (Attack's fists: the waist, both arms, both
  // hands' fingers).
  const PUNCH_JOINTS = ["torso", "upper-left-arm", "lower-left-arm", "left-hand", "left-fingers", "upper-right-arm", "lower-right-arm", "right-hand", "right-fingers"];
  // `angles`' PUNCH_JOINTS copied into `into` (an object reused: joint →
  // Float64Array), so they can be eased back to (`ease`). Returns `into`.
  function keep(angles, into) {
    for (const k of PUNCH_JOINTS) {
      const a = angles[k];
      if (!a) { delete into[k]; continue; }
      if (!into[k] || into[k].length !== a.length) into[k] = new Float64Array(a.length);
      into[k].set(a);
    }
    return into;
  }
  // `angles`' PUNCH_JOINTS set, in place, to `kept`'s eased toward their
  // own by `w` (0: kept, 1: their own). Returns `angles`.
  function ease(angles, kept, w) {
    for (const k of PUNCH_JOINTS) {
      const a = angles[k], b = kept[k];
      if (!a || !b) continue;
      for (let i = 0; i < a.length; i++) a[i] = b[i] + (a[i] - b[i]) * w;
    }
    return angles;
  }

  // The hand the test key H takes: the right while it is on the body, else
  // the left; null with neither.
  const target = (right, left) => (right ? "right" : left ? "left" : null);

  // Where H's blow crosses: WRIST_BACK metres short of the wrist pivot,
  // in the forearm, so the whole hand leaves with the cut (none of its
  // part stays on the body, so its glove goes with it); the sweep starts
  // FROM outside it and ends TO past its middle, toward the body's centre
  // line (metres); the wrist sits at AT of the blade's length from its base.
  const WRIST_BACK = 0.02, FROM = -0.3, TO = 0.08, AT = 0.7;
  // The blade samples (n of them, n ≥ 2: { base, tip }, world metres) of a
  // blow through the wrist at `wrist` (the hand bone's pivot) of a forearm
  // from `elbow` (the forearm bone's pivot), for a body whose centre line
  // passes through `centre` (its root), with a blade `length` metres long.
  // It travels level, from outside the wrist toward the centre line and
  // across the forearm; the blade lies across both the forearm and its
  // travel (level for a hanging forearm, upright for one held forward).
  // Null when the forearm has no length.
  function blow(wrist, elbow, centre, length, n) {
    const a = norm(sub(wrist, elbow));
    if (!a) return null;
    // inward and level, across the forearm's level part
    let inward = norm([centre[0] - wrist[0], 0, centre[2] - wrist[2]]) || [1, 0, 0];
    const ah = [a[0], 0, a[2]], ahl = Math.hypot(ah[0], ah[2]);
    let t = inward;
    if (ahl > 1e-6) {
      const u = scale(ah, 1 / ahl);
      t = norm(sub(inward, scale(u, dot(inward, u)))) || norm(cross(UP, u));
      if (dot(t, inward) < 0) t = scale(t, -1);
    }
    const b = norm(cross(t, a));
    if (!b) return null;
    const c = [wrist[0] - a[0] * WRIST_BACK, wrist[1] - a[1] * WRIST_BACK, wrist[2] - a[2] * WRIST_BACK];
    const out = [];
    for (let k = 0; k < n; k++) {
      const s = FROM + ((TO - FROM) * k) / (n - 1), m = [c[0] + t[0] * s, c[1] + t[1] * s, c[2] + t[2] * s];
      out.push({ base: sub(m, scale(b, AT * length)), tip: [m[0] + b[0] * (1 - AT) * length, m[1] + b[1] * (1 - AT) * length, m[2] + b[2] * (1 - AT) * length] });
    }
    return out;
  }

  return { present, bareWeight, PUNCH_JOINTS, keep, ease, target, blow, WRIST_BACK, FROM, TO, AT };
})();
