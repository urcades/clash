// What each hand holds (stage 3D-1, Task 5): Weapons.items, heldIn, pair,
// and Weapons.swingFor asked for one hand. Without a hand, swingFor answers
// as it did before (the recorded values below were taken from the code
// before this change).
import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

load(["mat.js", "rig.js", "ik.js", "motion.js", "attack.js", "weapons.js"]);
const { Weapons } = window;

const zone = (from_mm, to_mm, contact, half_thickness_mm, contact_area, flags = {}) => ({
  from_mm, to_mm, contact, half_thickness_mm, contact_area, pointed: false, soft: false, spikes: 0, ...flags,
});
const row = (grip_mm, length_mm, hands, zones) => ({
  grip_mm, contact: zones[0].contact, half_thickness_mm: zones[0].half_thickness_mm, contact_area: zones[0].contact_area,
  blade_mm: length_mm, length_mm, hands, zones,
});
const atk = (base_momentum, windup_ms, active_ms, recover_ms) => ({ base_momentum, windup_ms, active_ms, recover_ms });
const ARMS = {
  weapons: {
    broadsword: row(120, 900, 1, [zone(0, 900, "edged", 2, 45)]),
    dagger: row(100, 280, 1, [zone(0, 280, "edged", 2, 25, { pointed: true })]),
    mace: row(120, 700, 1, [zone(0, 520, "blunt", 12, 10), zone(520, 700, "blunt", 55, 60)]),
    spear: row(300, 2100, 2, [zone(0, 1800, "blunt", 15, 20), zone(1800, 2100, "piercing", 6, 4, { pointed: true })]),
    "spear-1h": row(1200, 1200, 1, [zone(0, 900, "blunt", 15, 20), zone(900, 1200, "piercing", 6, 4, { pointed: true })]),
    gloves: row(0, 110, 2, [zone(0, 110, "blunt", 42, 300, { soft: true })]),
    fist: row(0, 90, 1, [zone(0, 90, "blunt", 38, 300, { soft: true })]),
  },
  attacks: {
    "broadsword/light": atk(88, 180, 160, 260), "broadsword/heavy": atk(500, 420, 200, 480),
    "broadsword/light-2h": atk(117, 150, 133, 325), "broadsword/heavy-2h": atk(667, 350, 167, 600),
    "dagger/light": atk(50, 120, 110, 180), "dagger/heavy": atk(220, 280, 140, 320),
    "mace/light": atk(140, 260, 180, 340), "mace/heavy": atk(620, 520, 220, 600),
    "spear/light": atk(120, 240, 170, 300), "spear/heavy": atk(450, 460, 210, 520),
    "spear/light-1h": atk(60, 183, 150, 240), "spear/heavy-1h": atk(68, 383, 183, 416),
    "gloves/light": atk(100, 100, 120, 160), "gloves/heavy": atk(230, 220, 140, 260),
    "fist/light": atk(30, 100, 100, 160), "fist/heavy": atk(90, 260, 140, 300),
  },
};

const BODY = 1;
// holds of BODY: [hand (0 left, 1 right), item, weapon]
const holdsOf = (pairs) => new Map(pairs.map(([hand, item, weapon]) => [`${BODY}:${hand}`, { item, weapon }]));
// a swing with its rows named by their keys in ARMS
const named = (s) => s && { ...s, row: Object.keys(ARMS.weapons).find((k) => ARMS.weapons[k] === s.row), def: Object.keys(ARMS.attacks).find((k) => ARMS.attacks[k] === s.def) };
const brief = (items) => items.map((e) => [e.hand, e.item, e.weapon, e.grip]);

test("items_lists_each_held_item_once_left_first", () => {
  assert.deepEqual(brief(Weapons.items(holdsOf([[1, 7, "broadsword"], [0, 6, "dagger"]]), BODY)), [["left", 6, "dagger", 1], ["right", 7, "broadsword", 1]]);
  assert.deepEqual(brief(Weapons.items(holdsOf([[1, 7, "broadsword"]]), BODY)), [["right", 7, "broadsword", 1]]);
  assert.deepEqual(brief(Weapons.items(holdsOf([[0, 7, "broadsword"]]), BODY)), [["left", 7, "broadsword", 1]]);
  assert.deepEqual(Weapons.items(new Map(), BODY), []);
  assert.deepEqual(Weapons.items(null, BODY), []);
  // another body's holds are not this body's
  assert.deepEqual(Weapons.items(holdsOf([[1, 7, "broadsword"]]), 2), []);
  // a hand whose weapon is not known holds nothing
  assert.deepEqual(brief(Weapons.items(new Map([[`${BODY}:0`, { item: 3 }], [`${BODY}:1`, { item: 7, weapon: "broadsword" }]]), BODY)), [["right", 7, "broadsword", 1]]);
  // heldIn: the entry of what that hand holds
  const h = holdsOf([[1, 7, "broadsword"], [0, 6, "dagger"]]);
  assert.deepEqual(Weapons.heldIn(h, BODY, "left"), { hand: "left", item: 6, weapon: "dagger", grip: 1 });
  assert.deepEqual(Weapons.heldIn(h, BODY, "right"), { hand: "right", item: 7, weapon: "broadsword", grip: 1 });
  assert.equal(Weapons.heldIn(holdsOf([[1, 7, "broadsword"]]), BODY, "left"), null);
  // held keeps its meaning: the right's first
  assert.deepEqual(Weapons.held(h, BODY), { id: 7, weapon: "broadsword", hands: 1, hand: "right" });
  // pair: two different items
  assert.equal(Weapons.pair(h, BODY), true);
  assert.equal(Weapons.pair(holdsOf([[1, 7, "broadsword"]]), BODY), false);
  assert.equal(Weapons.pair(holdsOf([[0, 5, "spear"], [1, 5, "spear"]]), BODY), false);
  assert.equal(Weapons.pair(holdsOf([[0, 8, "gloves"], [1, 8, "gloves"]]), BODY), false);
  assert.equal(Weapons.pair(new Map(), BODY), false);
  assert.equal(Weapons.pair(null, BODY), false);
});

test("a_two_handed_weapon_is_one_entry_at_the_right", () => {
  const h = holdsOf([[0, 5, "spear"], [1, 5, "spear"]]);
  assert.deepEqual(brief(Weapons.items(h, BODY)), [["right", 5, "spear", 2]]);
  assert.deepEqual(brief(Weapons.items(h, BODY, ARMS)), [["right", 5, "spear", 2]]);
  // either hand asks for that one entry
  assert.deepEqual(Weapons.heldIn(h, BODY, "left"), { hand: "right", item: 5, weapon: "spear", grip: 2 });
  assert.deepEqual(Weapons.heldIn(h, BODY, "right"), { hand: "right", item: 5, weapon: "spear", grip: 2 });
  // a sword in two hands too
  assert.deepEqual(brief(Weapons.items(holdsOf([[0, 7, "broadsword"], [1, 7, "broadsword"]]), BODY)), [["right", 7, "broadsword", 2]]);
  // the spear in one hand is in that hand, grip 1
  assert.deepEqual(brief(Weapons.items(holdsOf([[0, 5, "spear"]]), BODY)), [["left", 5, "spear", 1]]);
});

test("the_gloves_are_one_entry_per_hand", () => {
  const h = holdsOf([[0, 8, "gloves"], [1, 8, "gloves"]]);
  for (const items of [Weapons.items(h, BODY), Weapons.items(h, BODY, ARMS)]) {
    assert.deepEqual(brief(items), [["left", 8, "gloves", 1], ["right", 8, "gloves", 1]]);
  }
  assert.deepEqual(Weapons.heldIn(h, BODY, "left"), { hand: "left", item: 8, weapon: "gloves", grip: 1 });
  assert.deepEqual(Weapons.heldIn(h, BODY, "right"), { hand: "right", item: 8, weapon: "gloves", grip: 1 });
  // one glove left on (its hand lost): one entry
  assert.deepEqual(brief(Weapons.items(holdsOf([[1, 8, "gloves"]]), BODY)), [["right", 8, "gloves", 1]]);
  // a worn item is known by its soft zone when the rows are given
  const arms = { ...ARMS, weapons: { ...ARMS.weapons, mitts: ARMS.weapons.gloves } };
  assert.deepEqual(brief(Weapons.items(holdsOf([[0, 9, "mitts"], [1, 9, "mitts"]]), BODY, arms)), [["left", 9, "mitts", 1], ["right", 9, "mitts", 1]]);
});

test("two_items_of_one_kind_are_two_entries", () => {
  const h = holdsOf([[0, 3, "mace"], [1, 4, "mace"]]);
  assert.deepEqual(brief(Weapons.items(h, BODY)), [["left", 3, "mace", 1], ["right", 4, "mace", 1]]);
  assert.equal(Weapons.pair(h, BODY), true);
  assert.equal(Weapons.heldIn(h, BODY, "left").item, 3);
  assert.equal(Weapons.heldIn(h, BODY, "right").item, 4);
  assert.equal(Weapons.swingFor(ARMS, h, BODY, "light", "left").item, 3);
  assert.equal(Weapons.swingFor(ARMS, h, BODY, "light", "right").item, 4);
  assert.equal(Weapons.swingFor(ARMS, h, BODY, "light", "left").hand, "left");
});

test("swing_for_a_hand_swings_that_hands_item", () => {
  const h = holdsOf([[1, 7, "broadsword"], [0, 6, "dagger"]]);
  assert.deepEqual(named(Weapons.swingFor(ARMS, h, BODY, "heavy", "left")),
    { weapon: "dagger", row: "dagger", def: "dagger/heavy", item: 6, hands: 1, hand: "left", bare: false, grip: 1, attack: "heavy" });
  assert.deepEqual(named(Weapons.swingFor(ARMS, h, BODY, "light", "right")),
    { weapon: "broadsword", row: "broadsword", def: "broadsword/light", item: 7, hands: 1, hand: "right", bare: false, grip: 1, attack: "light" });
  // a weapon in two hands: either button swings it, two-handed
  const two = holdsOf([[0, 5, "spear"], [1, 5, "spear"]]);
  for (const hand of ["left", "right"]) {
    assert.deepEqual(named(Weapons.swingFor(ARMS, two, BODY, "light", hand)),
      { weapon: "spear", row: "spear", def: "spear/light", item: 5, hands: 2, hand: "right", bare: false, grip: 2, attack: "light" });
  }
  // the spear in one hand beside a sword: its one-handed rows
  assert.deepEqual(named(Weapons.swingFor(ARMS, holdsOf([[0, 5, "spear"], [1, 7, "broadsword"]]), BODY, "light", "left")),
    { weapon: "spear", row: "spear-1h", def: "spear/light-1h", item: 5, hands: 1, hand: "left", bare: false, grip: 1, attack: "light-1h" });
  // the gloves: each button its own glove
  const gl = holdsOf([[0, 8, "gloves"], [1, 8, "gloves"]]);
  for (const hand of ["left", "right"]) {
    assert.deepEqual(named(Weapons.swingFor(ARMS, gl, BODY, "light", hand)),
      { weapon: "gloves", row: "gloves", def: "gloves/light", item: 8, hands: 1, hand, bare: false, grip: 1, attack: "light" });
  }
  // a row the arms lack: no swing
  assert.equal(Weapons.swingFor({ weapons: {}, attacks: {} }, h, BODY, "light", "left"), null);
  assert.equal(Weapons.swingFor(null, h, BODY, "light", "left"), null);
});

test("an_empty_hand_beside_a_sword_gets_a_bare_swing", () => {
  const h = holdsOf([[1, 7, "broadsword"]]);
  assert.deepEqual(named(Weapons.swingFor(ARMS, h, BODY, "light", "left")),
    { weapon: "fist", row: "fist", def: "fist/light", item: null, hands: 1, hand: "left", bare: true, oneArm: true, grip: 1, attack: "light" });
  assert.deepEqual(named(Weapons.swingFor(ARMS, holdsOf([[0, 7, "broadsword"]]), BODY, "heavy", "right")),
    { weapon: "fist", row: "fist", def: "fist/heavy", item: null, hands: 1, hand: "right", bare: true, oneArm: true, grip: 1, attack: "heavy" });
  // both hands empty: today's punch, in the hand asked for, not one arm
  for (const hand of ["left", "right"]) {
    const s = named(Weapons.swingFor(ARMS, new Map(), BODY, "light", hand));
    assert.deepEqual(s, { weapon: "fist", row: "fist", def: "fist/light", item: null, hands: 1, hand, bare: true, grip: 1, attack: "light" });
  }
  // no fist row: no swing
  const noFist = { weapons: { broadsword: ARMS.weapons.broadsword }, attacks: { "broadsword/light": ARMS.attacks["broadsword/light"] } };
  assert.equal(Weapons.swingFor(noFist, h, BODY, "light", "left"), null);
  // not told what is held yet: no swing
  assert.equal(Weapons.swingFor(ARMS, null, BODY, "light", "left"), null);
});

test("a_hand_that_cannot_act_gets_no_swing", () => {
  const h = holdsOf([[1, 7, "broadsword"], [0, 6, "dagger"]]);
  assert.equal(Weapons.swingFor(ARMS, h, BODY, "light", "left", { left: false, right: true }), null);
  assert.equal(Weapons.swingFor(ARMS, h, BODY, "light", "right", { left: false, right: true }).item, 7);
  assert.equal(Weapons.swingFor(ARMS, h, BODY, "heavy", "right", { left: true, right: false }), null);
  // an empty hand that cannot make a fist punches nothing
  assert.equal(Weapons.swingFor(ARMS, holdsOf([[1, 7, "broadsword"]]), BODY, "light", "left", { left: false, right: true }), null);
  assert.equal(Weapons.swingFor(ARMS, new Map(), BODY, "light", "right", { left: true, right: false }), null);
  // able given in full: as without it
  assert.deepEqual(Weapons.swingFor(ARMS, h, BODY, "light", "left", { left: true, right: true }), Weapons.swingFor(ARMS, h, BODY, "light", "left"));
});

// Weapons.swingFor(ARMS, holds, 1, kind) as the code before this change
// answered it (rows named by their keys in ARMS).
const BEFORE = {
  "sword right|light":{"weapon":"broadsword","row":"broadsword","def":"broadsword/light","item":7,"hands":1,"hand":"right","bare":false,"grip":1,"attack":"light"},
  "sword right|heavy":{"weapon":"broadsword","row":"broadsword","def":"broadsword/heavy","item":7,"hands":1,"hand":"right","bare":false,"grip":1,"attack":"heavy"},
  "sword left|light":{"weapon":"broadsword","row":"broadsword","def":"broadsword/light","item":7,"hands":1,"hand":"left","bare":false,"grip":1,"attack":"light"},
  "sword left|heavy":{"weapon":"broadsword","row":"broadsword","def":"broadsword/heavy","item":7,"hands":1,"hand":"left","bare":false,"grip":1,"attack":"heavy"},
  "spear in two|light":{"weapon":"spear","row":"spear","def":"spear/light","item":5,"hands":2,"hand":"right","bare":false,"grip":2,"attack":"light"},
  "spear in two|heavy":{"weapon":"spear","row":"spear","def":"spear/heavy","item":5,"hands":2,"hand":"right","bare":false,"grip":2,"attack":"heavy"},
  "spear in one|light":{"weapon":"spear","row":"spear-1h","def":"spear/light-1h","item":5,"hands":1,"hand":"right","bare":false,"grip":1,"attack":"light-1h"},
  "spear in one|heavy":{"weapon":"spear","row":"spear-1h","def":"spear/heavy-1h","item":5,"hands":1,"hand":"right","bare":false,"grip":1,"attack":"heavy-1h"},
  "gloves|light":{"weapon":"gloves","row":"gloves","def":"gloves/light","item":8,"hands":2,"hand":"right","bare":false,"grip":2,"attack":"light"},
  "gloves|heavy":{"weapon":"gloves","row":"gloves","def":"gloves/heavy","item":8,"hands":2,"hand":"right","bare":false,"grip":2,"attack":"heavy"},
  "bare|light":{"weapon":"fist","row":"fist","def":"fist/light","item":null,"hands":1,"hand":"right","bare":true,"grip":1,"attack":"light"},
  "bare|heavy":{"weapon":"fist","row":"fist","def":"fist/heavy","item":null,"hands":1,"hand":"right","bare":true,"grip":1,"attack":"heavy"},
};
const CASES = { "sword right": [[1, 7, "broadsword"]], "sword left": [[0, 7, "broadsword"]], "spear in two": [[0, 5, "spear"], [1, 5, "spear"]], "spear in one": [[1, 5, "spear"]], gloves: [[0, 8, "gloves"], [1, 8, "gloves"]], bare: [] };

test("swing_for_without_a_hand_is_as_before", () => {
  let n = 0;
  for (const [name, pairs] of Object.entries(CASES)) for (const kind of ["light", "heavy"]) {
    const key = `${name}|${kind}`;
    assert.deepEqual(named(Weapons.swingFor(ARMS, holdsOf(pairs), BODY, kind)), BEFORE[key], key);
    // a hand left undefined is the same question
    assert.deepEqual(named(Weapons.swingFor(ARMS, holdsOf(pairs), BODY, kind, undefined)), BEFORE[key], key);
    n++;
  }
  assert.equal(n, Object.keys(BEFORE).length);
});

// (Task 8 fix h) the selection main.js made inline, as module functions
test("a_press_is_the_swing_of_that_hands_item", () => {
  const all = { left: true, right: true };
  const pair = holdsOf([[1, 7, "broadsword"], [0, 6, "dagger"]]);
  const l = Weapons.pressed(ARMS, pair, BODY, "light", "left", all);
  assert.equal(l.held.weapon, "dagger");
  assert.equal(l.held.paired, true);
  assert.equal(l.grasp, all);
  assert.equal(Weapons.pressed(ARMS, pair, BODY, "heavy", "right", all).held.weapon, "broadsword");
  // one item: as swingFor answers, not paired
  const one = holdsOf([[1, 7, "broadsword"]]);
  assert.deepEqual(Weapons.pressed(ARMS, one, BODY, "light", "right", all).held, Weapons.swingFor(ARMS, one, BODY, "light", "right", all));
  assert.equal(Weapons.pressed(ARMS, one, BODY, "light", "left", all).held.bare, true);
  // no hand: swingFor without one
  assert.deepEqual(Weapons.pressed(ARMS, one, BODY, "light", undefined, all).held, Weapons.swingFor(ARMS, one, BODY, "light"));
  // a hand that cannot: null
  assert.equal(Weapons.pressed(ARMS, pair, BODY, "light", "left", { left: false, right: true }), null);
  // the gloves: their own swing, the grasp narrowed to the pressed hand
  const gloves = holdsOf([[0, 8, "gloves"], [1, 8, "gloves"]]);
  const g = Weapons.pressed(ARMS, gloves, BODY, "heavy", "left", all);
  assert.deepEqual(g.held, Weapons.swingFor(ARMS, gloves, BODY, "heavy"));
  assert.deepEqual(g.grasp, { left: true, right: false });
  assert.deepEqual(Weapons.pressed(ARMS, gloves, BODY, "heavy", "right", { left: true, right: false }).grasp, { left: false, right: false });
  assert.equal(Weapons.pressed(ARMS, gloves, BODY, "light", undefined, all).grasp, all);
});

test("q_acts_on_the_right_hands_item_with_two_grips_else_the_lefts", () => {
  const pick = (pairs, pending) => {
    const h = Weapons.gripTarget(ARMS, holdsOf(pairs), BODY, pending);
    return h && [h.hand, h.weapon];
  };
  assert.deepEqual(pick([[1, 7, "broadsword"], [0, 6, "dagger"]]), ["right", "broadsword"]);
  assert.deepEqual(pick([[1, 6, "dagger"], [0, 7, "broadsword"]]), ["left", "broadsword"]);
  assert.deepEqual(pick([[1, 6, "dagger"], [0, 3, "mace"]]), ["right", "dagger"]); // (neither has two: Weapons.held's)
  assert.deepEqual(pick([[1, 7, "broadsword"]]), ["right", "broadsword"]);
  assert.equal(pick([]), null);
  // a grip asked for: the hand that holds its item
  assert.deepEqual(pick([[1, 7, "broadsword"], [0, 6, "dagger"]], { item: 6 }), ["left", "dagger"]);
});
