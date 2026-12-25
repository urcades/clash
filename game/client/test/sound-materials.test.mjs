// The sound project, slices 3 and 4 (SoundEvents): which part and material
// of an item sounds when it strikes or is met, a clash's facts and its
// momentum, steps by the weight on the foot, drops and swaps by what they
// are, falls by cause, and a death's voice by its cause.
import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

load(["sound-events.js"]);
const S = window.SoundEvents;

// rows as the `arms` frame sends them (game/src/arms.rs, trimmed to what is read)
const part = (name, from_mm, to_mm, material) => ({ name, from_mm, to_mm, width_mm: 30, thickness_mm: 5, material });
const zone = (from_mm, to_mm, contact, pointed = false) => ({ from_mm, to_mm, contact, pointed, half_thickness_mm: 5 });
const ROWS = {
  broadsword: { zones: [zone(0, 900, "edged")], parts: [part("pommel", -150, -120, "steel"), part("grip", -120, -10, "wood"), part("guard", -10, 0, "steel"), part("blade", 0, 900, "steel")] },
  dagger: { zones: [zone(0, 280, "edged", true)], parts: [part("grip", -100, -8, "wood"), part("blade", 0, 280, "steel")] },
  spear: { zones: [zone(0, 1300, "blunt"), zone(1300, 1600, "piercing", true)], parts: [part("shaft", -800, 1300, "wood"), part("head", 1300, 1600, "steel")] },
  mace: { zones: [zone(0, 520, "blunt"), zone(520, 700, "blunt")], parts: [part("haft", -160, 520, "wood"), part("head", 520, 700, "iron")] },
  gloves: { zones: [{ ...zone(0, 110, "blunt"), soft: true }], parts: [part("shell", -80, 110, "leather"), part("padding", 0, 110, "padding")] },
  "round-shield": { zones: [zone(0, 600, "blunt")], parts: [part("board", 0, 600, "wood")], plate: { face: "wood" } },
  "kite-shield": { zones: [zone(0, 1100, "blunt")], parts: [part("board", 0, 1100, "wood"), part("face", 0, 1100, "iron")], plate: { face: "iron" } },
  buckler: { zones: [zone(0, 320, "blunt")], parts: [part("board", 0, 320, "wood")], plate: { face: "wood" } },
  fist: { zones: [zone(0, 90, "blunt")] },
};

test("an item strikes with the part under its tip-most zone of that contact", () => {
  const m = (w, c) => { const p = S.strikingPart(ROWS[w], c); return p && [p.part, p.material]; };
  assert.deepEqual(m("broadsword", "edge"), ["blade", "steel"]);
  assert.deepEqual(m("broadsword", "point"), ["blade", "steel"], "no pointed zone: its tip-most");
  assert.deepEqual(m("dagger", "point"), ["blade", "steel"]);
  assert.deepEqual(m("spear", "point"), ["head", "steel"]);
  assert.deepEqual(m("spear", "blunt"), ["shaft", "wood"], "a spear's blunt blow is its wooden shaft");
  assert.deepEqual(m("spear", null), ["head", "steel"], "its main striking part");
  assert.deepEqual(m("mace", "blunt"), ["head", "iron"]);
  assert.deepEqual(m("gloves", "blunt"), ["padding", "padding"], "the padding over the fist: shorter than the shell");
  assert.deepEqual(m("round-shield", "blunt"), ["face", "wood"]);
  assert.deepEqual(m("kite-shield", null), ["face", "iron"]);
  assert.deepEqual(m("buckler", null), ["face", "wood"]);
  assert.equal(S.strikingPart(ROWS.fist, "blunt"), null, "the bare fist has no parts");
  assert.equal(S.strikingPart(null), null);
  assert.equal(S.strikingPart(ROWS.round_shield), null);
  assert.equal(S.strikingPart(ROWS.broadsword, "edge").length, 900, "its part's length");
  assert.equal(S.strikingPart(ROWS["kite-shield"]).shield, true);
});

test("a met item sounds at the part where it was met", () => {
  const m = (w, along) => S.metPart(ROWS[w], along).material;
  assert.equal(m("spear", 0.3), "wood", "on the shaft");
  assert.equal(m("spear", 0.95), "steel", "on the head");
  assert.equal(m("mace", 0.4), "wood", "on the haft");
  assert.equal(m("mace", 0.9), "iron", "on the head");
  assert.equal(m("mace", 520 / 700), "iron", "at the join: the shorter part, the head");
  assert.equal(m("broadsword", 0.5), "steel");
  assert.equal(m("spear", undefined), "steel", "not known: its striking part");
  assert.equal(m("kite-shield", 0), "iron", "a shield: its face wherever");
  assert.equal(m("round-shield", 0.7), "wood");
  assert.equal(m("buckler", null), "wood");
  assert.equal(S.metPart(ROWS.spear, 3).part, "head", "clamped");
  assert.equal(S.partAt(ROWS.spear, -2000), null, "nothing there");
  assert.equal(S.metPart(null, 0.5), null);
});

test("an item's facts and a clash's description carry both items' materials", () => {
  const sword = S.itemFacts("broadsword", S.strikingPart(ROWS.broadsword), 1170);
  assert.deepEqual(sword, { weapon: "broadsword", material: "steel", part: "blade", length: 900, weight: 1170, shield: false });
  const kite = S.itemFacts("kite-shield", S.metPart(ROWS["kite-shield"], 0), null);
  const d = S.describe("clash", [0, 1, 0], 0, 0, { by: 2, weapon: "broadsword", outcome: "guarded", items: [sword, kite], momentum: 400, kept: 0.2, beaten: true, bite: false });
  assert.deepEqual(d.materials, ["steel", "iron"]);
  assert.equal(d.items[1].shield, true);
  assert.equal(d.momentum, 400);
  assert.equal(d.kept, 0.2);
  assert.equal(d.beaten, true);
  const parried = S.describe("clash", [0, 1, 0], 0, 0, { outcome: "parried", beaten: true });
  assert.equal(parried.beaten, false, "a parry is never a beaten guard");
  assert.equal(parried.items, null, "not known: none");
  assert.equal(S.describe("clash", [0, 1, 0], 0, 0, { items: [{ material: "cheese" }, null] }).items[0].material, null, "an unknown material is none");
});

test("a clash frame's facts: outcome, a beaten guard, through, kept, bite", () => {
  assert.deepEqual(S.clashOf({ outcome: "S", leftPm: 0 }), { outcome: "met", taken: null, beaten: false, through: false, kept: 0, bite: false });
  const held = S.clashOf({ outcome: "S", leftPm: 0, guard: { pushMm: 30, openMs: 0, taken: 250 } });
  assert.equal(held.outcome, "guarded");
  assert.equal(held.beaten, false);
  assert.equal(held.taken, 250);
  assert.equal(S.clashOf({ outcome: "S", leftPm: 0, guard: { pushMm: 80, openMs: 300, taken: 600 } }).beaten, true, "knocked open");
  const through = S.clashOf({ outcome: "T", leftPm: 450, guard: { pushMm: 80, openMs: 0, taken: 300 } });
  assert.equal(through.beaten, true, "gone through the guard");
  assert.equal(through.through, true);
  assert.equal(through.kept, 0.45);
  const parry = S.clashOf({ outcome: "S", leftPm: 0, guard: { pushMm: 0, openMs: 400, taken: 200 }, parry: { backMm: 100, openMs: 500 } });
  assert.equal(parry.outcome, "parried");
  assert.equal(parry.beaten, false);
  assert.equal(S.clashOf({ outcome: "S", leftPm: 0, guard: { pushMm: 0, openMs: 0, taken: 90 }, bite: 120 }).bite, true);
  assert.equal(S.clashOf(null).outcome, "met");
});

test("a clash's momentum: what the guard took, else the strike's reply's", () => {
  assert.equal(S.clashMomentum(250, 900), 250);
  assert.equal(S.clashMomentum(null, 900), 900);
  assert.equal(S.clashMomentum(0, 410), 410, "nothing taken: the strike's");
  assert.equal(S.clashMomentum(null, null), null);
  assert.equal(S.clashMomentum(undefined, 0), null);
});

test("a blow carries its striking part's material and the weapon's weight", () => {
  const d = S.describe("blow", [0, 1, 0], 0, 0, { contact: "blunt", material: "iron", weight: 1487 });
  assert.equal(d.material, "iron");
  assert.equal(d.weight, 1487);
  const bare = S.describe("blow", [0, 1, 0], 0, 0, { material: "straw" });
  assert.equal(bare.material, null);
  assert.equal(S.describe("blow", [0, 1, 0], 0, 0, { material: "mithril" }).material, "steel");
  assert.equal(S.describe("blow", [0, 1, 0], 0, 0, { material: "sawatsa" }).material, "sawatsa");
  assert.equal(bare.weight, null);
});

test("a step's weight: landing, dash, crouch, a limp's good foot heavier; the limping foot drags", () => {
  const step = (f) => S.describe("step", [0, 0, 0], 1, 0, f);
  assert.equal(step({}).weight, 1);
  assert.ok(step({ landing: true }).weight > step({ dashing: true }).weight);
  assert.ok(step({ dashing: true }).weight > step({ crouched: true }).weight);
  assert.ok(step({ crouched: true }).weight > 1);
  const good = step({ foot: "right", limp: "left" }), bad = step({ foot: "left", limp: "left" });
  assert.ok(good.weight > 1);
  assert.ok(bad.weight < 1);
  assert.equal(bad.drag, true);
  assert.equal(good.drag, false);
  assert.equal(step({ limp: "left" }).drag, false, "which foot not known: no drag");
  assert.equal(step({ foot: "middle", limp: "up" }).foot, null);
  assert.equal(step({ weight: 3 }).weight, 3, "the call site's word stands");
  assert.equal(S.stepWeight({ landing: true, dashing: true }), 2.52);
});

test("a drop and a swap carry what they are: material, weight, a shield, the part", () => {
  const sword = S.describe("drop", [0, 0, 0], 0, 0, { pieceKind: 2, item: "broadsword", material: "steel", weight: 1170 });
  assert.deepEqual([sword.what, sword.material, sword.weight, sword.shield], ["item", "steel", 1170, false]);
  const hand = S.describe("drop", [0, 0, 0], 0, 0, { pieceKind: 1, weight: 420, part: "left-hand" });
  assert.deepEqual([hand.what, hand.weight, hand.part, hand.material], ["part", 420, "left-hand", null]);
  assert.equal(S.describe("drop", [0, 0, 0], 0, 0, { pieceKind: 2, material: "wood", shield: true }).shield, true);
  const draw = S.describe("swap", [0, 0, 0], 1, 0, { action: "draw", item: "mace", material: "iron", weight: 1487 });
  assert.deepEqual([draw.action, draw.item, draw.material, draw.weight, draw.shield], ["draw", "mace", "iron", 1487, false]);
  assert.equal(S.describe("swap", [0, 0, 0], 1, 0, { action: "take" }).material, null);
});

test("flesh weighs as water, by its voxels", () => {
  assert.equal(S.fleshGrams(1000, 10), 1050);
  assert.equal(S.fleshGrams(8, 25), 131);
  assert.equal(S.fleshGrams(0, 25), null);
  assert.equal(S.fleshGrams(10, null), null);
});

test("a fall's cause from the caps: dead, unconscious, legless", () => {
  const caps = (...bits) => bits.reduce((c, b) => c | (1 << b), 0);
  assert.equal(S.fallCause(caps(0, 1, 2, 3, 4)), "dead", "no ALIVE");
  assert.equal(S.fallCause(caps(2, 3, 5)), "unconscious");
  assert.equal(S.fallCause(caps(4, 5)), "legless");
  assert.equal(S.fallCause(caps(2, 4, 5)), null, "a leg stands, awake: not down");
  assert.equal(S.fallCause(null), null);
  assert.equal(S.describe("fall", [0, 0, 0], 1, 0, { cause: "dead" }).cause, "dead");
  assert.equal(S.describe("fall", [0, 0, 0], 1, 0, { cause: "tripped" }).cause, null);
  assert.deepEqual(S.FALLS, ["dead", "unconscious", "legless"]);
});

test("a death's voice by its cause: a cut-off cry, silence, or a failing breath", () => {
  assert.deepEqual(S.deathOf({ cause: "head" }), { gesture: "death", style: "cut", intensity: 0.7, cause: "head" });
  assert.equal(S.deathOf({ cause: "head" }, false), null, "not awake: no cry");
  assert.equal(S.deathOf({ cause: "brain" }), null, "the brain killed: silence");
  assert.equal(S.deathOf({ cause: "heart" }).style, "rattle");
  assert.ok(S.deathOf({ cause: "heart" }, false).intensity < S.deathOf({ cause: "heart" }).intensity, "fainter when not awake");
  const unknown = S.deathOf(null);
  assert.equal(unknown.style, "rattle");
  assert.equal(unknown.cause, null);
  const d = S.describe("voice", [0, 1.6, 0], 2, 0, { body: 2, speaker: "clone", ...S.deathOf({ cause: "heart" }) });
  assert.deepEqual([d.gesture, d.style, d.cause], ["death", "rattle", "heart"]);
  assert.equal(S.describe("voice", [0, 1.6, 0], 2, 0, { gesture: "death", style: "sing" }).style, null);
});

test("an effort is light for a light swing neither held nor charged", () => {
  assert.equal(S.effortOf({ heavy: false, held: false, charge: 0 }).light, true);
  assert.equal(S.effortOf({ heavy: true, charge: 0 }).light, false);
  assert.equal(S.effortOf({ held: true, charge: 0.05 }).light, false);
  assert.equal(S.effortOf({ charge: 0.5 }).light, false, "charged");
  assert.equal(S.effortOf(null).light, true);
  assert.equal(S.describe("voice", [0, 1.6, 0], 1, 0, { gesture: "effort", light: 1 }).light, true);
});
