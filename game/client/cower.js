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

  // (create, step and pose are the shared core's: crates/core/src/cower.rs)
  function create(seed = 0) {
    return window.Core.cowerCreate(Number(seed) || 0);
  }

  function step(c, mode, flinch, frameMs) {
    return window.Core.cowerStep(c, mode, Number(flinch) || 0, Number(frameMs) || 0);
  }

  const weights = (c) => ({ cower: smooth(clamp(c.cower, 0, 1)), plead: smooth(clamp(c.plead, 0, 1)) });

  // the joints cower_pose reads and writes, in its order
  const IDS = [...ARMS[0], ...ARMS[1], ...FINGERS, "torso", "neck", "head"];

  function pose(rig, angles, c, { works = [true, true], held = [false, false], lying = false, t = 0 } = {}) {
    if (lying || !c) return angles;
    return window.Core.cowerPose(window.Motion.coreRig(rig).h, IDS, angles, c, works, held, t);
  }

  return { create, step, weights, pose, COWER, FLINCH, PLEAD, LEAN, RISE_MS, FLINCH_RISE_MS, FLINCH_FALL_MS, TREMBLE_DEG, TREMBLE_HZ, OPEN_CURL };
})();
