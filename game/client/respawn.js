// Stage 3E: a new enemy a moment after the last one dies. The server acts
// only on what it is sent, so the browser asks: once it has seen the clone
// dead for `spawn.delay_ms` (the tuning frame's, in ms here), and the
// player is not dead or unconscious, it sends one `spawn` line, and not
// again for that death (a refusal arms it again, to ask after another
// delay). The server takes the dead body for a corpse that stays where it
// fell, puts what it still had on the floor beside it, and stands the
// clone up whole at the place the line names, with fresh items.
//
//   Respawn.create() → state { deadAt, asked, place, arrivedAt }
//   Respawn.step(s, { cloneDead, playerLocked, connected, now, delayMs })
//     → true when the line should be sent now (and marks it asked)
//   Respawn.refused(s, now): the server said no: ask again after a delay
//   Respawn.arrived(s, now) → whether a clone alive again is the one asked
//     for (then forgotten; `arrivedAt` set for the HUD's note)
//   Respawn.place(playerPos) → { pos [x, 0, z] metres, yaw radians }
//   Respawn.line(place, corpsePose) → `spawn <x mm> <z mm> <yaw mrad> <pose>`
//   Respawn.note(holds, body) → the arrival note naming what it carries
window.Respawn = (() => {
  // The clone's own start (Clone.HOME), facing the player's start (yaw
  // 0), unless the player stands within NEAR metres of it: then the far
  // side, the player's own start, facing the other way.
  const HOME = [0, 0, 4], FAR = [0, 0, -4], NEAR = 2;

  const create = () => ({ deadAt: null, asked: false, place: null, arrivedAt: null });

  function step(s, { cloneDead, playerLocked, connected, now, delayMs }) {
    if (!cloneDead) {
      s.deadAt = null;
      s.asked = false;
      return false;
    }
    if (s.deadAt === null) s.deadAt = now;
    if (s.asked || playerLocked || !connected) return false;
    if (now - s.deadAt < delayMs) return false;
    s.asked = true;
    return true;
  }

  function refused(s, now) {
    s.asked = false;
    s.deadAt = now;
    s.place = null;
  }

  function arrived(s, now) {
    if (!s.asked) return false;
    s.asked = false;
    s.deadAt = null;
    s.arrivedAt = now;
    return true;
  }

  function place(playerPos) {
    const near = playerPos && Math.hypot(playerPos[0] - HOME[0], playerPos[2] - HOME[2]) < NEAR;
    return near ? { pos: FAR.slice(), yaw: Math.PI } : { pos: HOME.slice(), yaw: 0 };
  }

  function line(at, corpse) {
    const mm = (v) => Math.round(v * 1000);
    return ["spawn", mm(at.pos[0]), mm(at.pos[2]), mm(at.yaw), ...window.Cut.poseWords(corpse)].join(" ");
  }

  // "new clone: <right> + <left>" from Net's holds map (`body:hand` →
  // { item, weapon }), an item in both hands named once; "nothing" when
  // it holds nothing.
  function note(holds, body) {
    const R = window.Rack, right = holds && holds.get(`${body}:1`), left = holds && holds.get(`${body}:0`);
    const names = [];
    if (right && right.weapon) names.push(R.name(right.weapon));
    if (left && left.weapon && !(right && right.item === left.item)) names.push(R.name(left.weapon));
    return `new clone: ${names.length ? names.join(" + ") : "nothing"}`;
  }

  return { create, step, refused, arrived, place, line, note, HOME, FAR, NEAR };
})();
