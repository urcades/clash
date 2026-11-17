import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";
import { ARMS } from "../tools/record-clash-lines.mjs";

// Stage 3D-4: Q with both hands full stows the other hand's item, then
// takes the weapon in two hands; Q again lets go with one hand, then draws
// the item back into it (Sheathe).

load(["movement.js", "mat.js", "rig.js", "ik.js", "motion.js", "attack.js", "voxels.js", "weapons.js", "rack.js", "input.js", "net.js", "pieces.js", "paint.js", "sheathe.js"]);
const { Net, Sheathe } = window;

const frame = (text) => Net.decode(`holds\n${text}`);
const BOTH = { left: true, right: true };
// sword (item 1) right, mace (3) left
const FULL = frame("1 0 3 mace\n1 1 1 broadsword\n");
const STOWED = frame("1 1 1 broadsword\n1 stowed 3 mace\n");
const TWO = frame("1 0 1 broadsword\n1 1 1 broadsword\n1 stowed 3 mace\n");
const of = (f, extra) => ({ arms: ARMS, holds: f.holds, stowed: f.stowed, grasp: BOTH, now: 0, moving: false, ...extra });

test("q_with_both_hands_full_stows_the_other_item_then_takes_two_hands", () => {
  const s = Sheathe.create();
  assert.deepEqual(Sheathe.press(s, of(FULL)), { line: "stow 0", move: { kind: "stow", hand: "left", item: 3, weapon: "mace" } });
  // nothing more while the move is made, or before the stow is seen
  assert.equal(Sheathe.step(s, of(FULL, { moving: true })), null);
  assert.equal(Sheathe.step(s, of(FULL)), null, "the stow not yet in a frame");
  assert.deepEqual(Sheathe.press(s, of(FULL)), { wait: true }, "a second Q waits");
  assert.equal(Sheathe.step(s, of(STOWED, { moving: true })), null);
  assert.deepEqual(Sheathe.step(s, of(STOWED, { now: 600 })), { line: "grip 2", grip: { grip: 2, item: 1 } });
  assert.equal(Sheathe.step(s, of(STOWED, { now: 700 })), null, "sent once");
  // Q again: one hand, then the draw into the hand let go
  assert.deepEqual(Sheathe.press(s, of(TWO, { now: 1000 })), { line: "grip 1", grip: { grip: 1, item: 1 } });
  assert.equal(Sheathe.step(s, of(TWO, { now: 1010 })), null, "the grip not yet in a frame");
  assert.deepEqual(Sheathe.step(s, of(STOWED, { now: 1050 })), { line: "draw 0", move: { kind: "draw", hand: "left", item: 3, weapon: "mace" } });
  assert.equal(Sheathe.step(s, of(FULL, { now: 1100 })), null);
  // back where it began: Q stows again
  assert.equal(Sheathe.press(s, of(FULL, { now: 2000 })).line, "stow 0");
});

test("the_weapon_q_acts_on_is_sections_4s_and_the_other_item_is_stowed", () => {
  // shield right, sword left: the sword (left) has two grips, the shield goes
  const f = frame("1 0 1 broadsword\n1 1 8 round-shield\n");
  assert.deepEqual(Sheathe.press(Sheathe.create(), of(f)).move, { kind: "stow", hand: "right", item: 8, weapon: "round-shield" });
  // the spear in one hand with a dagger: the dagger goes to the hip
  const g = frame("1 0 6 dagger\n1 1 5 spear\n");
  assert.equal(Sheathe.press(Sheathe.create(), of(g)).line, "stow 0");
  // and back: the item comes into the hand the grip lets go (the left
  // unless the right cannot hold: the server keeps the weapon in the right)
  const s = Sheathe.create();
  Sheathe.press(s, of(f));
  const stowed = frame("1 0 1 broadsword\n1 stowed 8 round-shield\n");
  assert.equal(Sheathe.step(s, of(stowed, { now: 600 })).line, "grip 2");
  const two = frame("1 0 1 broadsword\n1 1 1 broadsword\n1 stowed 8 round-shield\n");
  assert.equal(Sheathe.press(s, of(two, { now: 900 })).line, "grip 1");
  const one = frame("1 1 1 broadsword\n1 stowed 8 round-shield\n");
  assert.equal(Sheathe.step(s, of(one, { now: 950 })).line, "draw 0");
});

test("q_does_as_today_when_it_cannot_two_hand", () => {
  const none = (f, extra) => assert.equal(Sheathe.press(Sheathe.create(), of(f, extra)), null, JSON.stringify([...f.holds]));
  none(frame("1 1 1 broadsword\n")); // one hand full
  none(frame("1 0 1 broadsword\n1 1 1 broadsword\n")); // one weapon in two
  none(frame("1 0 3 mace\n1 1 1 broadsword\n1 stowed 6 dagger\n")); // something stowed already
  none(frame("1 0 8 round-shield\n1 1 6 dagger\n")); // neither has a two-handed grip
  none(FULL, { grasp: { left: false, right: true } }); // a hand cannot grasp
  // the other hand's item one that is never stowed (a worn row, as the gloves)
  none(frame("1 0 9 wrap\n1 1 1 broadsword\n"), { arms: { ...ARMS, weapons: { ...ARMS.weapons, wrap: ARMS.weapons.gloves } } });
  none(frame("")); // nothing held
  // a move being made: nothing (the server would refuse)
  assert.deepEqual(Sheathe.press(Sheathe.create(), of(FULL, { moving: true })), { wait: true });
});

test("an_item_stowed_by_q_and_a_click_is_not_drawn_by_a_plain_q", () => {
  const s = Sheathe.create();
  Sheathe.press(s, of(FULL));
  Sheathe.forget(s); // Q + click (or R)
  assert.equal(Sheathe.press(s, of(STOWED)), null, "Q only changes grip");
  assert.equal(Sheathe.press(s, of(TWO)), null);
  // a fresh page (the memory lost): the same
  assert.equal(Sheathe.press(Sheathe.create(), of(TWO)), null);
  // the stowed item drawn and stowed again by hand: not the Q's
  const t = Sheathe.create();
  Sheathe.press(t, of(FULL));
  Sheathe.step(t, of(STOWED, { now: 600 }));
  assert.equal(Sheathe.press(t, of(frame("1 0 1 broadsword\n1 1 1 broadsword\n1 stowed 6 dagger\n"))), null, "another item stowed");
  assert.equal(t.remember, null);
});

test("each_refusal_leaves_a_sane_state", () => {
  // the stow refused: nothing pending, nothing remembered, Q as today after
  let s = Sheathe.create();
  Sheathe.press(s, of(FULL));
  Sheathe.refused(s, "stow: body 1 is still recovering for 20 ms", 10);
  assert.deepEqual([s.pending, s.remember], [null, null]);
  assert.equal(Sheathe.step(s, of(STOWED, { now: 600 })), null);
  // the grip asked while the server still has the stow being made: asked
  // again when it says
  s = Sheathe.create();
  Sheathe.press(s, of(FULL));
  assert.equal(Sheathe.step(s, of(STOWED, { now: 500 })).line, "grip 2");
  Sheathe.refused(s, "grip: body 1 is still stowing or drawing for 30 ms", 520);
  assert.equal(Sheathe.step(s, of(STOWED, { now: 540 })), null);
  assert.equal(Sheathe.step(s, of(STOWED, { now: 550 })).line, "grip 2");
  // the grip refused otherwise: stowed, one-handed, and Q draws it back
  Sheathe.refused(s, "grip: both hands must grasp to hold the broadsword in two", 560);
  assert.equal(s.pending, null);
  assert.deepEqual(Sheathe.press(s, of(STOWED, { now: 900 })), { line: "draw 0", move: { kind: "draw", hand: "left", item: 3, weapon: "mace" } });
  assert.equal(s.remember, null);
  // the one-handed grip refused: still two-handed, still remembered
  s = Sheathe.create();
  Sheathe.press(s, of(FULL));
  Sheathe.step(s, of(STOWED, { now: 600 }));
  assert.equal(Sheathe.press(s, of(TWO, { now: 900 })).line, "grip 1");
  Sheathe.refused(s, "grip: body 1 is dead", 910);
  assert.equal(s.pending, null);
  assert.equal(s.remember, 3);
  // the draw refused: the item stays stowed, the weapon in one hand, and
  // Q draws it (a free hand)
  assert.equal(Sheathe.press(s, of(TWO, { now: 1000 })).line, "grip 1");
  assert.equal(Sheathe.step(s, of(STOWED, { now: 1010 })).line, "draw 0");
  Sheathe.refused(s, "draw: body 1 is still recovering for 5 ms", 1020);
  assert.equal(s.pending, null);
  // (forgotten once the draw was sent: a plain Q is the grip again)
  assert.equal(Sheathe.press(s, of(STOWED, { now: 1100 })), null);
  // another line's refusal changes nothing
  s = Sheathe.create();
  Sheathe.press(s, of(FULL));
  Sheathe.refused(s, "swap: slow down", 5);
  assert.equal(s.pending.step, "grip");
  // R
  Sheathe.forget(s);
  assert.deepEqual([s.pending, s.remember], [null, null]);
});
