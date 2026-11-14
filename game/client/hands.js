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

  // How many voxels of each hand's part (part index `leftPart`,
  // `rightPart`; −1: the rig has none) are in `voxels` (an iterable of
  // { part }): [left, right].
  function counts(voxels, leftPart, rightPart) {
    let left = 0, right = 0;
    for (const v of voxels) {
      if (v.part === leftPart) left++;
      else if (v.part === rightPart) right++;
    }
    return [left, right];
  }
  // Whether a hand is on its body, limp or not: at least half of its part's
  // voxels (`count` of `full`, the whole hand's) remain. So a sliver left on
  // a stump is no hand (its glove goes). A part the rig lacks (`full` 0)
  // counts as there: there is nothing to hide.
  const there = (count, full) => !(full > 0) || 2 * count >= full;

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
  // hands' fingers), and each arm's own ([left, right]).
  const ARM_JOINTS = ["left", "right"].map((s) => [`upper-${s}-arm`, `lower-${s}-arm`, `${s}-hand`, `${s}-fingers`]);
  const PUNCH_JOINTS = ["torso", ...ARM_JOINTS[0], ...ARM_JOINTS[1]];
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
  // The fists' guard is not posed on an arm that does not work: arm n (0
  // left, 1 right) of `angles` put back, in place, to `kept`'s for each n
  // whose `works[n]` is false. Returns `angles`.
  function hang(angles, kept, works) {
    for (let n = 0; n < 2; n++) {
      if (works[n]) continue;
      for (const k of ARM_JOINTS[n]) if (angles[k] && kept[k]) angles[k].set(kept[k]);
    }
    return angles;
  }

  // Whether a running swing may go on, by the hands that grasp now (`grasp`,
  // { left, right }): a punch (`style` "fists", gloved or bare) only while
  // its own fist (`hand`) grasps, though another fist could start one; any
  // other swing as Attack.canSwing said (`can`).
  const goesOn = (style, hand, grasp, can) => (style === "fists" ? !!(grasp && grasp[hand === "left" ? "left" : "right"]) : !!can);

  // The hand the test key H takes: the right while it is on the body, else
  // the left; null with neither.
  const target = (right, left) => (right ? "right" : left ? "left" : null);

  // Where H's blow crosses: WRIST_BACK metres short of the wrist pivot,
  // in the forearm, so the whole hand leaves with the cut (none of its
  // part stays on the body, so its glove goes with it); the sweep starts
  // FROM outside it and ends TO past its middle, toward the body's centre
  // line (metres); the wrist sits at AT of the blade's length from its
  // base, near the guard, so the rest of the blade reaches away.
  const WRIST_BACK = 0.02, FROM = -0.3, TO = 0.08, AT = 0.15;
  // The blade samples (n of them, n ≥ 2: { base, tip }, world metres) of a
  // blow through the wrist at `wrist` (the hand bone's pivot) of a forearm
  // from `elbow` (the forearm bone's pivot), for a body whose centre line
  // passes through `centre` (its root), with a blade `length` metres long.
  // It travels level, from outside the wrist toward the centre line and
  // across the forearm; the blade lies across both the forearm and its
  // travel (level for a hanging forearm, upright for one held forward),
  // its tip end pointing away from the body (outward from the centre line
  // as far as it leans either way; upward when it stands nearly upright),
  // so no other part is in the blade's way. (Pointed the other way, with a
  // forearm held at an angle, a walking body or the spear's carry, the long
  // end ran into the torso and the hand stayed on.)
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
    let b = norm(cross(t, a));
    if (!b) return null;
    const c = [wrist[0] - a[0] * WRIST_BACK, wrist[1] - a[1] * WRIST_BACK, wrist[2] - a[2] * WRIST_BACK];
    const out0 = [c[0] - centre[0], 0, c[2] - centre[2]], level = Math.hypot(b[0], b[2]);
    if (level < 0.3 ? b[1] < 0 : dot(b, out0) < 0) b = scale(b, -1);
    const out = [];
    for (let k = 0; k < n; k++) {
      const s = FROM + ((TO - FROM) * k) / (n - 1), m = [c[0] + t[0] * s, c[1] + t[1] * s, c[2] + t[2] * s];
      out.push({ base: sub(m, scale(b, AT * length)), tip: [m[0] + b[0] * (1 - AT) * length, m[1] + b[1] * (1 - AT) * length, m[2] + b[2] * (1 - AT) * length] });
    }
    return out;
  }

  return { counts, there, bareWeight, ARM_JOINTS, PUNCH_JOINTS, keep, ease, hang, goesOn, target, blow, WRIST_BACK, FROM, TO, AT };
})();
