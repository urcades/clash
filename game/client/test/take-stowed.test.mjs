import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

// Stage 3D-4, the last part (design section 8's call): a take with
// something stowed behaves as with nothing stowed, and nothing offers the
// stowed item back from the rack view.

load(["movement.js", "mat.js", "rig.js", "ik.js", "motion.js", "attack.js", "voxels.js", "weapons.js", "rack.js", "input.js", "net.js", "pieces.js", "clone.js"]);
const { Rack, Net, Clone } = window;

// The player (1) at the rack, facing the wall (yaw 0 faces −z), in front
// of place 1 (the mace).
const AT_RACK = [Rack.places()[1].pos[0], 0, -11];

// The player stowed its sword (item 1, rack place 0's own): the server's
// `rack` frame has place 0 empty, its `holds` frame a stowed line.
function frames(heldLines) {
  const rack = Rack.SPAWN();
  const msg = Net.decode(`holds\n${heldLines}1 stowed 1 broadsword\n2 1 2 broadsword\n`);
  return { rack, holds: msg.holds, stowed: msg.stowed };
}

test("the_rack_hint_and_pick_ignore_the_stowed_item", () => {
  for (const held of ["", "1 1 3 mace\n", "1 0 6 dagger\n1 1 3 mace\n"]) {
    const { rack, holds, stowed } = frames(held);
    assert.equal(stowed.get(1).item, 1);
    // facing place 1: the mace is offered whatever is stowed
    const t = Rack.nearest(AT_RACK, 0, rack, []);
    assert.equal(t && t.kind, "rack", held);
    assert.notEqual(t.item, 1, "the stowed sword is never the target");
    // facing place 0 (the sword's home, empty while it is stowed): nothing there
    const at0 = [Rack.places()[0].pos[0], 0, -11];
    const t0 = Rack.nearest(at0, 0, rack, []);
    assert.ok(!t0 || t0.item !== 1, "nothing offers the stowed sword");
    // the rack draws nothing for it; the held items are not drawn there either
    assert.ok(!Rack.shown(rack, holds).some((p) => p.place === 0));
  }
});

test("e_and_a_click_with_something_stowed_are_as_without", () => {
  const both = { left: true, right: true };
  for (const held of ["", "1 1 3 mace\n", "1 0 6 dagger\n1 1 3 mace\n"]) {
    const { holds } = frames(held);
    const holdsIn = (hand) => holds.has(`1:${hand === "left" ? 0 : 1}`);
    const holding = [...holds.keys()].some((k) => k.startsWith("1:"));
    const base = { grasp: both, locked: false, allowed: true, holdsIn, holding };
    // a take in reach: the same choice as with nothing stowed
    for (const take of [null, "left", "right"]) {
      assert.deepEqual(Rack.frameChoice({ ...base, take, ask: true, target: {} }), { take, put: null, allowed: true, mayPut: false }, `${held} ${take}`);
    }
    // nothing in reach: a put-down only of a hand that holds; never the stowed item
    for (const take of ["left", "right"]) {
      const c = Rack.frameChoice({ ...base, take, ask: false, target: null });
      assert.equal(c.put, holding && holdsIn(take) ? take : null, `${held} ${take}`);
    }
  }
  // both hands empty, only the stowed sword: nothing to put down
  const { holds } = frames("");
  assert.equal([...holds.keys()].filter((k) => k.startsWith("1:")).length, 0);
});

test("a_take_waits_while_a_stow_or_draw_is_made", () => {
  const both = { left: true, right: true };
  const base = { grasp: both, locked: false, allowed: true, holdsIn: (h) => h === "right", holding: true };
  assert.deepEqual(Rack.frameChoice({ ...base, take: "left", ask: true, target: {}, moving: true }), { take: "left", put: null, allowed: false, mayPut: false });
  assert.deepEqual(Rack.frameChoice({ ...base, take: null, ask: true, target: {}, moving: true }), { take: null, put: null, allowed: false, mayPut: false });
  assert.deepEqual(Rack.frameChoice({ ...base, take: "right", ask: false, target: null, moving: true }), { take: "right", put: null, allowed: false, mayPut: true });
  // E alone held through the move: the hold starts over while it is made, then fires
  const hold = Rack.holdState();
  for (let i = 0; i < 10; i++) assert.equal(Rack.hold(hold, true, 0.1, false, "rack:1"), false);
  // (then a full half second, counted from the move's end)
  for (let i = 0; i < 4; i++) assert.equal(Rack.hold(hold, true, 0.1, true, "rack:1"), false);
  assert.equal(Rack.hold(hold, true, 0.1, true, "rack:1"), true);
  // the server's refusal at the move's very end is a harmless race: not shown
  assert.equal(Rack.errorKind("swap: body 1 is still stowing or drawing for 12 ms"), "hidden");
  assert.equal(Rack.errorKind("put: body 1 is still stowing or drawing for 12 ms"), "hidden");
  assert.equal(Rack.errorKind("swap: hand 1 cannot grasp the spear"), "swap");
});

test("the_clones_loadout_ignores_a_stowed_item", () => {
  // the clone with its round shield stowed (by the wire) and nothing in its left
  const msg = Net.decode("holds\n1 1 1 broadsword\n2 1 2 broadsword\n2 stowed 8 round-shield\n");
  const rack = new Map([...Rack.SPAWN()].filter(([p]) => p < Rack.PER)); // (the player's rack alone: stage 3E-5's copies would stand in)
  const s = Clone.loadoutStep(msg.holds, rack);
  // the left is empty (the "nothing" loadout): the next, the round shield, is not on the rack, so the kite
  assert.equal(s.line, "swap 2 rack 7 0");
  assert.equal(s.item, 9);
  // the player's kite stowed: the clone's N skips it as not on the rack
  const r2 = new Map([...Rack.SPAWN()].filter(([p]) => p < Rack.PER));
  r2.set(7, null);
  const msg2 = Net.decode("holds\n1 1 1 broadsword\n1 stowed 9 kite-shield\n2 0 8 round-shield\n2 1 2 broadsword\n");
  const s2 = Clone.loadoutStep(msg2.holds, r2);
  assert.equal(s2.line, "swap 2 rack 8 0");
  assert.match(s2.note, /no kite shield on the rack/);
});
