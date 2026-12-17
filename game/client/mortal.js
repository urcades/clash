// The mortal player: what the player's own body's capability bits and the
// server's `death` frame mean for the client. Pure functions.
//
// Caps bits: GRASP_LEFT 0, GRASP_RIGHT 1, STAND_LEFT 2, STAND_RIGHT 3,
// CONSCIOUS 4, ALIVE 5, EYE_LEFT 6, EYE_RIGHT 7.
window.Mortal = (() => {
  const STAND_LEFT = 2, STAND_RIGHT = 3, CONSCIOUS = 4, ALIVE = 5;
  const SWAP_MS = 1000; // a swap's reply is expected within this
  const TEST = -1; // the id under which the clone's test strike waits for its reply
  const has = (caps, bit) => (caps & (1 << bit)) !== 0;
  const NAMES = { broadsword: "sword", "morning-star": "morning star", gloves: "punch", fist: "punch" };
  // A part's place in a bled-out death's words, by part index (the server's
  // anatomy order), without its side.
  const PLACES = ["head", "neck", "chest", "hips", "upper arm", "forearm", "hand", "fingers", "upper arm", "forearm", "hand", "fingers", "leg", "foot", "leg", "foot"];

  // "alive", "unconscious" or "dead"; unknown caps (null) count as alive.
  function state(caps) {
    if (caps === null || caps === undefined) return "alive";
    if (!has(caps, ALIVE)) return "dead";
    return has(caps, CONSCIOUS) ? "alive" : "unconscious";
  }

  const locks = (s) => s === "dead" || s === "unconscious";

  // Whether the lock drops the player's running swing at `stage` (Attack.phase's):
  // one whose strike was not sent (`sent` false: in its windup, held, or not
  // yet met anything) ends unstruck; one whose strike went finishes, so its
  // reply is consumed in order.
  const dropsSwing = (locked, stage, sent) => !!locked && !sent && stage !== "done";

  // Whether the player's running swing is dropped because what it needs is
  // gone (a hand cut off or useless, the weapon let go, without dying):
  // { sent (its strike went), stage (Attack.phase's), held (the player still
  // has something to swing with this kind's attack, the bare fist when
  // nothing is held: Weapons.swingFor), same (that
  // weapon is the swing's), can (its hands can swing it: Attack.canSwing) }.
  // As under the lock, a swing whose strike went finishes.
  const losesSwing = ({ sent, stage, held, same, can }) => !sent && stage !== "done" && !(held && same && can);

  // A refusal of the player's own strike that only says the body could not
  // strike (it let go of its weapon, or cannot grasp it, or its hand was
  // emptied or filled, or is dead or unconscious) while the browser had not
  // heard yet, or that its swing was already stopped by a clash
  // (`clashed`: the other's strike met it first), or that it is knocked
  // open (`opened`: the server ends that on its own clock, so a browser that
  // ends it a frame early is refused): not worth the panel.
  const quietRefusal = (message) => /^(guard: retching$|strike: (clashed$|opened$|flinched$|retching$|not holding |hand \d (does not hold |is not empty)|body \d+ (is dead|is unconscious|cannot grasp)|the .* is held in (one hand|two hands)|aimed at enemy \d+;))/.test(message); // (stage 3E: aimed at a clone since made anew)

  // Whether a body's shown caps going from `before` to `after` is its death:
  // ALIVE known set, then clear. `before` unknown (null: a connect or a reset,
  // not yet told) is no death.
  const died = (before, after) => before !== null && before !== undefined && has(before, ALIVE) && !has(after, ALIVE);

  // `limp`: the part bits that are gone; `stand`: [left, right]; `down`: no
  // leg stands, or the body is not aware.
  function flags(parts, caps) {
    const stand = [has(caps, STAND_LEFT), has(caps, STAND_RIGHT)];
    const dead = !has(caps, ALIVE);
    const aware = has(caps, CONSCIOUS) && !dead;
    return { limp: ~parts & 0xffff, stand, dead, aware, down: (!stand[0] && !stand[1]) || !aware };
  }

  // A body's pose state `s` ({ limp, stand, dead, down }) filled from its
  // `caps` line `entry` ({ parts, caps }) at `now` (ms), as `flags` reads
  // it; `limpAt` (16, ms) gets `now` for each part newly limp. Returns
  // { aware, fell (it is newly down) }.
  function showCaps(s, limpAt, entry, now) {
    const f = flags(entry.parts, entry.caps);
    for (let i = 0; i < 16; i++) if ((f.limp >> i) & 1 && !((s.limp >> i) & 1)) limpAt[i] = now;
    s.limp = f.limp;
    s.stand[0] = f.stand[0];
    s.stand[1] = f.stand[1];
    s.dead = f.dead;
    const fell = f.down && !s.down;
    s.down = f.down;
    return { aware: f.aware, fell };
  }

  // The first-person view's up for a body at `yaw` (Move's) whose root
  // rolls by `roll` (Motion.root: + toward the body's right).
  function up(yaw, roll) {
    if (!roll) return [0, 1, 0];
    const k = Math.sin(roll);
    return [Math.cos(yaw) * k, Math.cos(roll), -Math.sin(yaw) * k];
  }

  // Whether the first-person eye is still going down from its feet, for
  // `posture` (Motion's { from, to, u }) with `was` last frame's answer: a
  // stumble that began from standing, through any change of goal on the way
  // (the legs counted a frame late), until it ends or turns back to standing.
  function eyeDown(was, posture) {
    if (!posture || posture.to === 0 || !(posture.u < 1)) return false;
    return !!was || posture.from === 0;
  }
  // The head bone's share (0..1) of the first-person eye: while going down
  // (`down`, eyeDown's), smoothstep of the stumble's progress `posture.u`,
  // from the standing eye to the head's; otherwise 1.
  function eyeShare(posture, down) {
    if (!down || !posture || !(posture.u < 1)) return 1;
    const u = Math.max(0, posture.u);
    return u * u * (3 - 2 * u);
  }

  // A downed body's head is kept HEAD_MARGIN metres beyond the clone's hull
  // (its blocker radius): main.js eases the body back until it is
  // (headClear), and the clone's mind keeps its stand-off over a downed
  // body outside that same radius (Mind.decide), so the two never push and
  // follow each other across the arena.
  const HEAD_MARGIN = 0.15;
  // How far (metres, 0 or more) a head at `head` ([x, z]) must move along
  // the unit direction `back` ([x, z]) to be `radius` from `centre`
  // ([x, z]): 0 when it already is.
  function headClear(head, centre, back, radius) {
    const rx = head[0] - centre[0], rz = head[1] - centre[1], rr = rx * rx + rz * rz;
    if (rr >= radius * radius) return 0;
    const rb = rx * back[0] + rz * back[1];
    return -rb + Math.sqrt(rb * rb - rr + radius * radius);
  }

  // How a death is worded, from a decoded `death` entry (null: "").
  // (creatures 5, design 11.3) `killer` (optional): who struck it in words
  // (Creature.who: "orc", "woman", "skeleton"): the weapon is then theirs,
  // "Decapitated by the orc's axe"; not told, "a" weapon, as before.
  function cause(death, killer = null) {
    if (!death) return "";
    const id = typeof death.weapon === "string" ? death.weapon : "";
    const name = id === "" ? "weapon" : Object.hasOwn(NAMES, id) ? NAMES[id] : id;
    // ("a sword", or "the orc's sword": the article goes with the name)
    const w = killer ? `${killer}'s ${name}` : name;
    const a = killer ? "the" : "a";
    const piercing = death.contact === "piercing", edged = death.contact === "edged", blunt = death.contact === "blunt";
    if (death.cause === "head") return `Decapitated by ${a} ${w}`;
    if (death.cause === "brain") {
      if (piercing && death.eye) return killer ? `The ${w} thrust through the eye` : `${w[0].toUpperCase()}${w.slice(1)} thrust through the eye`;
      if (piercing) return `Brain pierced by ${a} ${w}`;
      if (edged) return `Brain cut by ${a} ${w}`;
      if (blunt) return `Skull crushed by ${a} ${w}`;
    }
    // (blood, slice 1) the blood ran out: the worst wound, its part and
    // its weapon; cut in half in a strike
    if (death.cause === "bled") {
      const place = PLACES[death.part];
      if (death.weapon === "-" || !id) return place ? `Bled out from a wound to the ${place}` : "Bled out";
      const what = death.inner ? "blow" : "wound";
      return place ? `Bled out from ${a} ${w} ${what} to the ${place}` : `Bled out from ${a} ${w} ${what}`;
    }
    if (death.cause === "halved") return `Cut in half by ${a} ${w}`;
    if (death.cause === "suffocated") {
      // (bodies, slice 4: how, when the server says)
      if (death.how === "drowned") return "Drowned";
      if (death.how === "smoke") return "Choked on smoke";
      if (death.how === "cord") return "Suffocated, the cord in the neck cut";
      if (death.how === "strangled") return "Strangled";
      if (death.how === "lungs") return "Suffocated, the lungs gone";
      return "Suffocated";
    }
    if (death.cause === "heart") {
      if (piercing) return `Heart pierced by ${a} ${w}`;
      if (edged) return `Heart cut by ${a} ${w}`;
      if (blunt) return `Chest crushed by ${a} ${w}`;
    }
    return `Killed by ${a} ${w}`;
  }

  // What the HUD draws over the view; null when alive.
  function screen(st, death, killer = null) {
    if (st === "dead") return { title: "YOU DIED", sub: cause(death, killer), hint: "press Esc", dim: 0.55, murk: false };
    if (st === "unconscious") return { title: "UNCONSCIOUS — press Esc", sub: "", hint: "", dim: 0, murk: true };
    return null;
  }

  // The movement input for a posture: 0 upright (the sample as it is), 1..3
  // crawling, kneeling and so on at `speeds[posture]` m/s, 4 prone: still.
  // (the readout and bodies, slice 2: Down's 5..8 the same way: down,
  // rolling and rising still, crawling at its speed; past 4, only a
  // posture with a speed moves)
  function moveInput(sample, posture, speeds) {
    if (!posture) return sample;
    const out = { ...sample, walk: true, jump: false, boost: null, down: true, cap: speeds?.[posture] ?? 0 };
    if (posture === 4 || !(out.cap > 0)) { out.fwd = 0; out.side = 0; out.cap = 0; }
    return out;
  }

  // A new item of the player's was dropped by a hand, not put down by a swap.
  const fromHand = (swapSentAt, now) => now - swapSentAt > SWAP_MS;

  return { state, locks, dropsSwing, losesSwing, quietRefusal, died, flags, showCaps, up, eyeDown, eyeShare, headClear, HEAD_MARGIN, cause, screen, moveInput, fromHand, SWAP_MS, TEST };
})();
