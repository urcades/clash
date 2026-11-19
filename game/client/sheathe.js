// Q with both hands full (stage 3D-4, design section 8): the other hand's
// item is stowed, then, once that move is made, the weapon Q acts on is
// taken in two hands; Q again lets go with one hand, then draws the item
// back into the hand let go. Each step is a line of its own (`stow`,
// `grip`, `draw`), its own transaction on the server; this keeps the step
// still to come and sends it when it may go. Pure: the state is the
// caller's (create()), the frames are passed in. Uses Weapons, Attack and
// Rack.
window.Sheathe = (() => {
  // { remember: the item a Q stowed (so the next Q draws it), or null;
  //   pending: the step still to come, or null: { step: "grip" (ask for
  //   the two-handed grip once `item` is stowed) | "draw" (draw `item` once
  //   `weapon` is in one hand), item, weapon (the item Q acts on), at (not
  //   before, ms) };
  //   sent: the last step sent ({ step, item, weapon }), for a retry }
  const create = () => ({ remember: null, pending: null, sent: null });

  const key = (body, hand) => `${body}:${hand}`;
  const HANDS = { left: 0, right: 1 };
  const at = (holds, body, hand) => (holds && holds.get(key(body, HANDS[hand]))) || null;
  const otherHand = (hand) => (hand === "left" ? "right" : "left");
  // The hand of body `body` that holds nothing, the right first, or null.
  const freeHand = (holds, body) => ["right", "left"].find((h) => !at(holds, body, h)) || null;
  const stowedItem = (stowed, body) => {
    const s = stowed && stowed.get(body);
    return s ? s.item : null;
  };
  // Whether `item` is in both of body `body`'s hands.
  const inTwo = (holds, body, item) => {
    const l = at(holds, body, "left"), r = at(holds, body, "right");
    return !!(l && r && l.item === item && r.item === item);
  };
  const moveOf = (kind, hand, it) => ({ kind, hand, item: it.item, weapon: it.weapon });

  // A plain Q (released alone) with `o` = { arms, holds, stowed (Net's),
  // body (1 when not given), grasp ({ left, right }), moving (a stow or
  // draw still being made: Attack.stowRunning), now }. Returns what
  // to send now: { line, move? ({ kind "stow"|"draw", hand, item, weapon }:
  // a stow or draw begins), grip? ({ grip, item }: a grip asked for) };
  // { wait: true } while a step of the last Q is still to come (nothing
  // sent); or null: Q does what it does today (the grip, or why not).
  function press(s, o) {
    const body = o.body === undefined ? 1 : o.body, { arms, holds, stowed } = o;
    if (s.pending || o.moving) return { wait: true };
    // the way back: the item a Q stowed is still stowed
    if (s.remember !== null && stowedItem(stowed, body) === s.remember) {
      const w = Weapons.gripTarget(arms, holds, body);
      if (w && inTwo(holds, body, w.id)) {
        s.pending = { step: "draw", item: s.remember, weapon: w.id, at: 0 };
        s.sent = { step: "grip1", item: s.remember, weapon: w.id };
        return { line: Weapons.gripLine(1), grip: { grip: 1, item: w.id } };
      }
      const free = freeHand(holds, body);
      if (free) {
        // (the two-handed grip never came: the draw alone)
        const it = stowed.get(body);
        s.remember = null;
        return { line: Rack.sheatheLine(holds, stowed, free, body), move: moveOf("draw", free, it) };
      }
    }
    s.remember = null;
    // both hands full, nothing stowed, the weapon with a two-handed grip in
    // one hand, the other's item one that can be stowed, both hands grasp
    if (!Weapons.pair(holds, body) || stowedItem(stowed, body) !== null) return null;
    const w = Weapons.gripTarget(arms, holds, body);
    if (!w || w.hands !== 1 || !Weapons.grips(arms, w.weapon, body).includes(2)) return null;
    if (!(o.grasp && o.grasp.left && o.grasp.right)) return null;
    const hand = otherHand(w.hand), it = at(holds, body, hand);
    const row = it && arms && arms.weapons && arms.weapons[it.weapon];
    if (!row || Attack.stowSpot(row) === null) return null;
    s.remember = it.item;
    s.pending = { step: "grip", item: it.item, weapon: w.id, at: 0 };
    return { line: Rack.sheatheLine(holds, stowed, hand, body), move: moveOf("stow", hand, it) };
  }

  // Each frame, with `o` = { holds, stowed, body, now, moving (a stow or
  // draw still being made: Attack.stowRunning) }: the step still to come,
  // when it may go, as press's answer; else null. A step whose ground is
  // gone (the item not stowed, the weapon not held as it should be) is
  // dropped.
  function step(s, o) {
    const p = s.pending;
    if (!p || o.moving || o.now < p.at) return null;
    const body = o.body === undefined ? 1 : o.body, { holds, stowed } = o;
    if (p.step === "grip") {
      if (stowedItem(stowed, body) !== p.item) return null; // (the stow not yet seen)
      const w = ["left", "right"].map((h) => at(holds, body, h)).find((e) => e && e.item === p.weapon);
      s.pending = null;
      if (!w || inTwo(holds, body, p.weapon) || !freeHand(holds, body)) return null;
      s.sent = { step: "grip", item: p.item, weapon: p.weapon };
      return { line: Weapons.gripLine(2), grip: { grip: 2, item: p.weapon } };
    }
    // "draw": once the weapon is in one hand and a hand is free
    if (stowedItem(stowed, body) !== p.item) {
      s.pending = null;
      return null;
    }
    if (inTwo(holds, body, p.weapon)) return null; // (the grip not yet seen)
    const free = freeHand(holds, body);
    s.pending = null;
    s.remember = null;
    if (!free) return null;
    s.sent = { step: "draw", item: p.item, weapon: p.weapon };
    return { line: Rack.sheatheLine(holds, stowed, free, body), move: moveOf("draw", free, stowed.get(body)) };
  }

  // A refusal `message` (`stow:`, `grip:`, `draw:`) at `now`: the step
  // still to come is dropped and the state stays as the server has it;
  // a two-handed grip refused only because the stow was still being made
  // (the server's clock runs a little behind the line) is asked again when
  // it says. A refused stow forgets the item.
  function refused(s, message, now) {
    const m = /^grip: body \d+ is still stowing or drawing for (\d+) ms/.exec(message || "");
    if (m && s.sent && s.sent.step === "grip") {
      s.pending = { step: "grip", item: s.sent.item, weapon: s.sent.weapon, at: now + Number(m[1]) };
      return;
    }
    if (!/^(stow|grip|draw):/.test(message || "")) return;
    if (/^stow:/.test(message)) s.remember = null;
    s.pending = null;
  }

  // Q + a hand's button (stow or draw by hand), or R: the last Q's memory
  // and its step still to come are dropped; a plain Q then only changes
  // the grip.
  function forget(s) {
    s.remember = null;
    s.pending = null;
    s.sent = null;
  }

  return { create, press, step, refused, forget };
})();
