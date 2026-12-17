// The arena, slice 2: falls, in the browser. One tracker for both bodies
// (the player's Move state and the clone's own step): it keeps the
// highest the feet were since the body left the ground, and on landing
// says how far it came down. The page then sends a `fall` line (`line`)
// and the server judges the landing as a blow (game/src/fall.rs): the
// drop held to what the place allows, the legs' give on the feet, the
// body's mass by its speed down met by what touches first. Nothing is
// shown here: the body's state shows what the landing did.
//
//   Fall.create() → state
//   Fall.step(s, y, grounded, pushing) → null, or on landing
//     { top, y, drop, pushed } (metres): `pushing` is whether a push (a
//     blocked blow's, a parry's knock-back, a flinch) moves the body this
//     frame; one that sends it off its ground lands it off its feet
//   Fall.worth(landing, step) → whether it is worth sending (it came down
//     more than a stride's step: a stair walked down is not a fall)
//   Fall.line(body, landing, feet, pose) → the `fall` line
//   (the tower, Ed 2026-12-17: a fall past the deadly height is screamed
//   and flailed through)
//   Fall.dread(s, y, lethalM) → 0..1: how far a body in the air (`s`, its
//     tracker; `y` its feet now, m) is into a fall it will not live
//     through: 0 under `lethalM` (the server's `fall.lethal_mm`) of drop
//     so far, up to 1 over the next DREAD_M
//   Fall.flail(angles, w, t) → angles, in place: the arms windmill and the
//     legs kick, at weight `w` (0..1) over whatever pose they had; `t`
//     seconds. Each arm and leg out of phase with the other.
window.Fall = (() => {
  const create = () => ({ air: false, top: 0, groundY: 0, wasPushing: false, pushed: false });

  function step(s, y, grounded, pushing) {
    if (grounded) {
      if (!s.air) {
        s.groundY = y;
        s.wasPushing = !!pushing;
        return null;
      }
      const out = { top: Math.max(s.top, y), y, drop: Math.max(s.top, y) - y, pushed: s.pushed };
      s.air = false;
      s.groundY = y;
      s.wasPushing = !!pushing;
      s.pushed = false;
      return out;
    }
    if (!s.air) {
      s.air = true;
      s.top = Math.max(s.groundY, y);
      s.pushed = s.wasPushing || !!pushing;
    } else s.top = Math.max(s.top, y);
    return null;
  }

  const worth = (l, stepM) => !!l && l.drop > stepM;

  function line(body, l, feet, pose) {
    return ["fall", body, Math.round(l.top * 1000), feet ? 1 : 0, ...window.Cut.poseWords(pose)].join(" ");
  }

  const DREAD_M = 3; // m of fall past the deadly height to the full flail
  function dread(s, y, lethalM) {
    if (!s || !s.air || !(lethalM > 0)) return 0;
    const drop = Math.max(s.top, y) - y;
    return Math.max(0, Math.min(1, (drop - lethalM) / DREAD_M));
  }
  // degrees: [middle, swing] for each dof, the right side's (the left's
  // the same numbers, mirrored by the rig); and how fast (rad/s)
  const FLAIL = {
    arm: [[95, 75], [75, 45], [0, 30]], elbow: [[45, 35]],
    leg: [[35, 35], [12, 10], [0, 0]], knee: [[50, 45]],
  };
  const FLAIL_HZ = 9;
  function flail(angles, w, t) {
    if (!angles || !(w > 0)) return angles;
    const k = Math.min(1, w);
    const set = (key, rows, phase, rate) => {
      const a = angles[key];
      if (!a) return;
      for (let i = 0; i < rows.length && i < a.length; i++) {
        const goal = rows[i][0] + rows[i][1] * Math.sin(t * FLAIL_HZ * rate + phase + i * 1.3);
        a[i] += (goal - a[i]) * k;
      }
    };
    for (const [side, ph] of [["left", 0], ["right", Math.PI]]) {
      set(`upper-${side}-arm`, FLAIL.arm, ph, 1);
      set(`lower-${side}-arm`, FLAIL.elbow, ph + 0.7, 1.4);
      set(`${side}-leg`, FLAIL.leg, ph + 1.6, 0.8);
      set(`${side}-knee`, FLAIL.knee, ph + 2.2, 1.1);
    }
    return angles;
  }

  return { create, step, worth, line, dread, flail, DREAD_M };
})();
