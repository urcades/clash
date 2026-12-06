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

  return { create, step, worth, line };
})();
