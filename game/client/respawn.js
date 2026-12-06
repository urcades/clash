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
//   Respawn.remade(before, after, live) → whether `death` frames `before`
//     → `after` say the clone was made anew (its death row gone, in play:
//     `live`, not a connect's first frame): every page, whoever asked
//   Respawn.reborn(s, now, playerPos) → where the new clone stands: the
//     place this page asked for, else Respawn.place's (the server's rule)
//   Respawn.enemy(known, pieces, cloneDead) → the enemy this page aims at:
//     the clone's corpses counted (`pieces`: Pieces' records), taken only
//     while the clone is alive here (a page that has not yet seen the dead
//     one's death row go keeps the count it had: `known`)
//   Respawn.tail(line, enemy) → a strike line with its ` e <enemy>` tail:
//     the server refuses one aimed at a clone since made anew
//   Respawn.forgetHeld(waiting, body) → whole-arena frames held for a cut
//     (Bout.holdWhole) lose `body`'s rows: they predate its remake
window.Respawn = (() => {
  // The clone's own start (the place's `clone` anchor: the old room's
  // [0, 0, 4]; the arena's +z edge, slice 1: a new clone walks in from
  // there), facing the player's start, unless the player stands within
  // NEAR metres of it: then the far side, the player's own start (its
  // `player` anchor), facing the other way.
  const at = (name, or) => { const P = window.Place, a = P && P.anchor(P.current(), name); return a ? { pos: a.pos.slice(), yaw: a.yaw } : or; };
  const home = () => at("clone", { pos: [0, 0, 4], yaw: 0 }), far = () => at("player", { pos: [0, 0, -4], yaw: Math.PI });
  const NEAR = 2;

  // (`reset`: this page sent R; its clone stands at home, as Clone.reset)
  const create = () => ({ deadAt: null, asked: false, place: null, arrivedAt: null, reset: false });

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
    s.reset = false;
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
    const h = home(), near = playerPos && Math.hypot(playerPos[0] - h.pos[0], playerPos[2] - h.pos[2]) < NEAR;
    return near ? far() : h;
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

  const CLONE = 2;
  const remade = (before, after, live) => !!live && !!before && before.has(CLONE) && !after.has(CLONE);

  function reborn(s, now, playerPos) {
    const at = s.reset ? home() : s.asked && s.place ? s.place : place(playerPos);
    if (!arrived(s, now)) Object.assign(s, create()); // (another page asked: nothing of ours waits)
    s.place = null;
    return at;
  }

  function forgetHeld(waiting, body) {
    if (waiting.wounds) waiting.wounds = new Map([...waiting.wounds].filter(([, w]) => w.body !== body));
    if (waiting.breaks) waiting.breaks = waiting.breaks.filter((b) => b.body !== body);
  }

  function enemy(known, pieces, cloneDead) {
    if (cloneDead) return known;
    let n = 0;
    for (const rec of pieces.values()) if (rec.kind === 0 && rec.origin === CLONE) n++;
    return n;
  }
  const tail = (line, n) => `${line} e ${n}`;

  return { create, step, refused, arrived, place, line, note, remade, reborn, forgetHeld, enemy, tail, get HOME() { return home().pos; }, get FAR() { return far().pos; }, NEAR };
})();
