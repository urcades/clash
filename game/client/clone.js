// The clone: the sword it carries. While the server's `holds` says its
// right hand holds a weapon, its right arm takes the carried pose (Attack's,
// the player's idle guard) and the sword is drawn in that hand; once the
// server releases it (the hand lost, or its grip), the arm is left to
// motion and the sword falls as an item (Pieces.placeItems).
window.Clone = (() => {
  const CLONE = 2, RIGHT = 1;

  // The weapon id hand `hand` of body `body` holds in `holds` (Net's map
  // "body:hand" → weapon id), or null; holds not yet told (null) hold
  // nothing.
  const weapon = (holds, body = CLONE, hand = RIGHT) => (holds && holds.get(`${body}:${hand}`)) || null;

  // The clone's angle set `angles` (from Motion.angles) with its right arm
  // carrying the sword while `holds` says it holds one (Attack.apply with no
  // swing: the carried pose), in place; returns `angles`.
  const arm = (rig, angles, holds, t) => (weapon(holds) ? window.Attack.apply(rig, angles, null, t) : angles);

  return { weapon, arm };
})();
