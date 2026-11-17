// The helpless clone's body (stage 3E, the third slice): how its arms,
// head and waist show the feet's helpless modes (Feet.decide's `mode`):
// "cower" (curled down, whatever arms it has raised over its head, the
// face turned away and down, flinching as the player comes on) and "plead"
// (open hands raised toward the player, palms out, forearms up, the head
// tilted up, trembling a little). "flee" and every other mode: nothing.
// Pure but for its small record; behaviour only: no guard, no game rule.
//
//   Cower.create(seed) → c { cower, plead (0..1 progress), flinch (0..1), phase }
//   Cower.step(c, mode, flinch, frameMs): each pose eased toward its mode
//     over RISE_MS (the two never weigh more than 1 together), the flinch
//     up in FLINCH_RISE_MS and down in FLINCH_FALL_MS
//   Cower.weights(c) → { cower, plead } (smoothstep of each progress, as
//     the guard's rise is eased)
//   Cower.pose(rig, angles, c, { works, held, lying, t }) → angles, in
//     place: each arm that works (`works` [left, right]) and holds nothing
//     (`held` [left, right]) blended toward its key; an arm that does not
//     work, or holds an item (a shield stays carried, low), is left as it
//     was; the waist, neck and head toward the mode's lean. `lying` (the
//     body on the floor, dragging or crumpled): not a bit changes (the
//     injury posture's own). Weights 0: not a bit changes.
//
// The arm keys are the right arm's angles (shoulder flexion, abduction,
// twist, elbow, wrist flexion, deviation; degrees, as Attack's shield keys);
// the left arm takes the same numbers, its mirror image. Found by search
// against test/cower.test.mjs's figures (every joint inside its limits at
// every blend and through every ease; no forearm, hand or finger voxel of
// the spawned body within 0.03 m of the head or torso boxes).
window.Cower = (() => {
  // cowering: the upper arm raised past the ear, the forearm bent over the
  // top of the head, the hand above the crown (0.2 m over the head)
  const COWER = [165, -9, -27, 75, 45, 0];
  // the flinch: the same tightened (elbow closed, the arm tucked nearer)
  const FLINCH = [160, -9, -27, 100, 45, 0];
  // pleading: the forearm up, the open hand at the side of the head, its
  // palm toward the player (the arm turned out to its limit's edge)
  const PLEAD = [25, 51, 57, 136, 45, 0];
  // the waist, neck and head (degrees: bend forward +, pitch up +, head
  // yaw toward the body's left +) each mode leans to
  const LEAN = {
    cower: { bend: 18, neck: -10, head: -22, turn: 18 },
    flinch: { bend: 24, neck: -14, head: -28, turn: 22 },
    plead: { bend: 8, neck: 8, head: 15, turn: 0 },
  };
  // ms each pose takes to rise or fall (a frightened guard's: the guard
  // rises in guard.raise_ms 120; this is slower, a body curling up)
  const RISE_MS = 250;
  // ms the flinch takes to tighten, and to let go
  const FLINCH_RISE_MS = 80, FLINCH_FALL_MS = 400;
  // pleading's tremble: degrees at the shoulder and head, and its rate (Hz)
  const TREMBLE_DEG = 1.5, TREMBLE_HZ = 6;
  const OPEN_CURL = 5; // degrees: the fingers of an open hand
  const ARMS = [["upper-left-arm", "lower-left-arm", "left-hand"], ["upper-right-arm", "lower-right-arm", "right-hand"]];
  const FINGERS = ["left-fingers", "right-fingers"];

  const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
  const smooth = (u) => u * u * (3 - 2 * u);

  function create(seed = 0) {
    // (the tremble's phase and the side the face turns, from the seed)
    const s = Math.abs(Math.sin((Number(seed) || 0) * 12.9898 + 78.233)) * 43758.5453;
    const r = s - Math.floor(s);
    return { cower: 0, plead: 0, flinch: 0, phase: r * 2 * Math.PI, side: r < 0.5 ? 1 : -1 };
  }

  function step(c, mode, flinch, frameMs) {
    const dt = Math.max(0, Number(frameMs) || 0), k = dt / RISE_MS;
    const want = { cower: mode === "cower" ? 1 : 0, plead: mode === "plead" ? 1 : 0 };
    // (the falling one first, so the two together never pass 1)
    for (const key of ["cower", "plead"]) if (c[key] > want[key]) c[key] = Math.max(want[key], c[key] - k);
    for (const key of ["cower", "plead"]) {
      const other = key === "cower" ? c.plead : c.cower;
      if (c[key] < want[key]) c[key] = Math.min(want[key], c[key] + k, 1 - other);
    }
    const f = mode === "cower" ? clamp(Number(flinch) || 0, 0, 1) : 0;
    c.flinch = f > c.flinch ? Math.min(f, c.flinch + dt / FLINCH_RISE_MS) : Math.max(f, c.flinch - dt / FLINCH_FALL_MS);
    return c;
  }

  const weights = (c) => ({ cower: smooth(clamp(c.cower, 0, 1)), plead: smooth(clamp(c.plead, 0, 1)) });

  // The target arm (degrees, 6) for weights `w` and flinch `fl`, with a
  // tremble `tr` (degrees) on the shoulder, and the total weight.
  function target(w, fl, tr, q) {
    const total = Math.min(1, w.cower + w.plead);
    if (!(total > 0)) return 0;
    for (let i = 0; i < 6; i++) {
      const cw = COWER[i] + (FLINCH[i] - COWER[i]) * fl;
      q[i] = (w.cower * cw + w.plead * PLEAD[i]) / (w.cower + w.plead);
    }
    q[0] += tr;
    return total;
  }
  const Q = new Array(6);

  function pose(rig, angles, c, { works = [true, true], held = [false, false], lying = false, t = 0 } = {}) {
    if (lying || !c) return angles;
    const w = weights(c), fl = clamp(c.flinch, 0, 1), total = Math.min(1, w.cower + w.plead);
    if (!(total > 0)) return angles;
    const tremble = TREMBLE_DEG * w.plead * Math.sin(2 * Math.PI * TREMBLE_HZ * t + c.phase);
    const put = (id, i, v, by) => {
      const a = angles[id];
      if (!a || !rig.joints[id]) return;
      const d = rig.joints[id].dofs[i];
      a[i] = clamp(a[i] + (v - a[i]) * by, d.lo, d.hi);
    };
    for (let n = 0; n < 2; n++) {
      if (!works[n] || held[n]) continue;
      // (each arm its own tremble: the left a little behind the right)
      const by = target(w, fl, n === 0 ? tremble * 0.8 : tremble, Q), arm = ARMS[n];
      put(arm[0], 0, Q[0], by); put(arm[0], 1, Q[1], by); put(arm[0], 2, Q[2], by);
      put(arm[1], 0, Q[3], by); put(arm[2], 0, Q[4], by); put(arm[2], 1, Q[5], by);
      // (pleading, the hand open)
      if (w.plead > 0) put(FINGERS[n], 0, OPEN_CURL, w.plead);
    }
    // the waist, neck and head: the mode's lean (the cower's turned to its side)
    const lean = (key) => {
      const cw = LEAN.cower[key] + (LEAN.flinch[key] - LEAN.cower[key]) * fl;
      return (w.cower * cw + w.plead * LEAN.plead[key]) / (w.cower + w.plead);
    };
    put("torso", 1, lean("bend"), total);
    put("neck", 1, lean("neck"), total);
    put("head", 1, lean("head") + tremble * 0.5, total);
    put("head", 0, lean("turn") * c.side, total);
    return angles;
  }

  return { create, step, weights, pose, COWER, FLINCH, PLEAD, LEAN, RISE_MS, FLINCH_RISE_MS, FLINCH_FALL_MS, TREMBLE_DEG, TREMBLE_HZ, OPEN_CURL };
})();
