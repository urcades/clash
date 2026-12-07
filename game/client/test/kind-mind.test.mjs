// Creatures, slice 5 (design 10.2): the clone's mind by kind. Each layer
// reads its kind's flags (Creature.mind, Bout.view's `self.kind`); a body
// not told (or a man) is today's clone exactly.
import test from "node:test";
import assert from "node:assert/strict";
import { rig } from "../tools/record-strike-lines.mjs";
import { load } from "./load.mjs";
void rig;

load(["creature.js", "rack.js", "wind.js", "mind.js", "bout.js", "feet.js", "stand.js", "dress.js", "mend.js"]);
const { Creature, Feet, Mind, Dress, Mend } = window;

const KNOBS = { light: 0.6, heavy: 0.25, charged: 0.15, pauseMin: 400, pauseMax: 900, chargeMs: 800, cloneRest: 200, cloneReady: 700 };
const CLEVER = { ...KNOBS, mind: 1, skill: 5, bold: 0.4, fear: 0.6, fleeRun: 1 };
const toward = (a, b) => Math.atan2(a[0] - b[0], a[2] - b[2]);
function view(self = {}, other = {}) {
  const v = {
    fighting: true,
    self: { pos: [0, 0, 0], yaw: 0, posture: 0, alive: true, awake: true, grasp: { left: true, right: true }, armed: true, reach: 1.4, radius: 0.3, swinging: false, readyAt: 0, style: "blade", hand: "right", wind: 1000, capacity: 1000, ...self },
    other: { pos: [0, 0, -1.8], radius: 0.3, alive: true, awake: true, down: false, chest: 1.3, top: 1.8, reach: 1.3, yaw: 0, ...other },
    items: [], rack: [],
  };
  v.self.yaw = toward(v.self.pos, v.other.pos);
  return v;
}
const HELPLESS = ["helpless", "flee", "cower", "plead"];
function settle(self, frames = 60) {
  const f = Feet.create(), m = Mind.create();
  let r;
  for (let i = 0; i < frames; i++) r = Feet.decide(f, m, view(self), CLEVER, i * 1000 / 60, () => 0.5);
  return r;
}

test("the_flags_by_kind", () => {
  const m = (k) => Creature.mind(k);
  assert.deepEqual(m(Creature.HUMAN), { kind: 0, fears: true, bandages: true, dresses: true, breathes: true, fire: "save", water: "save" });
  assert.deepEqual(m(Creature.ORC), { ...m(Creature.HUMAN), kind: 1 });
  assert.deepEqual(m(Creature.UNDEAD), { kind: 2, fears: false, bandages: false, dresses: true, breathes: false, fire: "none", water: "none" });
  assert.deepEqual(m(Creature.SKELETON), { kind: 3, fears: false, bandages: false, dresses: false, breathes: false, fire: "none", water: "none" });
  assert.deepEqual(m(Creature.AUTOMATON), { kind: 4, fears: false, bandages: false, dresses: false, breathes: false, fire: "walk", water: "walk" });
  assert.equal(Creature.a(Creature.ORC), "an orc");
  assert.equal(Creature.a(Creature.HUMAN, 1), "a woman");
  assert.equal(Creature.a(Creature.UNDEAD, 1), "an undead woman");
  assert.equal(Creature.who(Creature.AUTOMATON), "automaton");
  assert.equal(Creature.word(Creature.AUTOMATON, 6), "pump");
  assert.equal(Creature.word(Creature.HUMAN, 6), null);
});

test("with_no_hand_that_grasps_a_man_is_helpless_and_an_undead_comes_on", () => {
  const noHands = { armed: false, reach: 0.6, grasp: { left: false, right: false } };
  assert.ok(HELPLESS.includes(settle(noHands).mode));
  assert.ok(HELPLESS.includes(settle({ ...noHands, kind: Creature.mind(Creature.HUMAN) }).mode), "a man told is today's");
  for (const k of [Creature.UNDEAD, Creature.SKELETON, Creature.AUTOMATON]) {
    const r = settle({ ...noHands, kind: Creature.mind(k) });
    assert.ok(!HELPLESS.includes(r.mode) && r.intent !== "helpless", `${Creature.row(k).name}: ${r.mode}`);
  }
});

test("off_its_feet_disarmed_an_undead_does_not_cower_or_plead", () => {
  const down = { posture: 7, armed: false, reach: 0.6, grasp: { left: false, right: false } };
  assert.ok(HELPLESS.includes(settle(down).mode));
  const r = settle({ ...down, kind: Creature.mind(Creature.UNDEAD) });
  assert.ok(!HELPLESS.includes(r.mode), r.mode);
});

test("badly_hurt_a_man_evades_and_a_fearless_kind_does_not", () => {
  // (Feet.hurt: its pain and the blood it has lost)
  const body = { pain: 900, bloodPm: 400 };
  const care = (kind) => {
    const f = Feet.create(), m = Mind.create(), modes = new Set();
    for (let i = 0; i < 240; i++) modes.add(Feet.decide(f, m, view({ body, ...(kind === null ? {} : { kind: Creature.mind(kind) }) }), CLEVER, i * 1000 / 60, () => 0.5).mode);
    return modes;
  };
  assert.ok(care(null).has("evade"), [...care(null)].join(","));
  for (const k of [Creature.UNDEAD, Creature.SKELETON, Creature.AUTOMATON]) assert.ok(!care(k).has("evade"), Creature.row(k).name);
});

test("a_skeleton_or_an_automaton_never_goes_to_the_stand", () => {
  const ctx = { worn: new Array(16).fill(0), hanging: [{ suit: 2, piece: 0 }], you: null, swinging: false, struck: false, refused: false };
  const knobs = { stand: 1 };
  for (const k of [Creature.SKELETON, Creature.AUTOMATON]) {
    const st = Dress.create();
    for (let i = 0; i < 5; i++) {
      const r = Dress.decide(st, view({ kind: Creature.mind(k) }), { mode: "fight" }, ctx, knobs, i * 500);
      assert.equal(r.dressing, false);
      assert.equal(r.line, null);
    }
    assert.equal(st.phase, "done");
  }
});

test("a_kind_that_takes_no_bandage_never_wraps", () => {
  const ctx = { wounds: [{ drain: 99999, artery: true, core: false }], rolls: 3, hands: 2, woozy: 0, wrapMs: 3000, struck: false, force: true, down: false };
  const k = { wrapUl: 20, range: 3, retryMs: 2000 };
  assert.equal(Mend.wants(ctx, k), true);
  assert.equal(Mend.wants({ ...ctx, bandages: false }, k), false);
});
