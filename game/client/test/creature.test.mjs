// Creatures, slice 1b: the page's kind rows (creature.js) and a body drawn
// in its kind's colours (Voxels.exposed's look.palette and look.scar).
import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

load(["mat.js", "rig.js", "voxels.js", "creature.js"]);
const { Voxels, Creature } = window;

const SKIN = 0, MUSCLE = 2;

// The colour of the drawn instance at cell (x, 0, 0) of part 0.
function rgbAt(r, x) {
  for (let i = 0; i < r.count; i++) {
    const p = r.positions;
    if (r.parts[i] === 0 && p[3 * i] === x && p[3 * i + 1] === 0 && p[3 * i + 2] === 0) return Array.from(r.colors.subarray(3 * i, 3 * i + 3));
  }
  return null;
}

test("a_human_is_drawn_as_before_and_an_orc_green", () => {
  assert.equal(Creature.palette(Creature.HUMAN, Voxels.COLORS), null, "a human: COLORS itself");
  assert.equal(Creature.scar(Creature.HUMAN), null);
  assert.equal(Creature.row(9).kind, Creature.HUMAN, "an unknown kind: the human's row");
  const p = Creature.palette(Creature.ORC, Voxels.COLORS);
  assert.equal(p.length, Voxels.COLORS.length);
  assert.deepEqual(p[SKIN], [112, 140, 78]);
  assert.deepEqual(p[MUSCLE], Voxels.COLORS[MUSCLE], "only its skin and eyes are its own");
  assert.notDeepEqual(Voxels.COLORS[SKIN], p[SKIN], "COLORS untouched");
  const set = () => {
    const s = Voxels.create();
    Voxels.put(s, 0, 0, 0, 0, SKIN, 0, null, 0);
    Voxels.put(s, 0, 3, 0, 0, MUSCLE, 0, null, 0);
    Voxels.put(s, 0, 6, 0, 0, SKIN, 0, null, Voxels.SCAR);
    return s;
  };
  const man = Voxels.exposed(set()), same = Voxels.exposed(set(), null, null, undefined, null);
  assert.deepEqual(Array.from(man.colors), Array.from(same.colors));
  const orc = Voxels.exposed(set(), null, null, undefined, { palette: p, scar: Creature.scar(Creature.ORC) });
  const green = rgbAt(orc, 0), pink = rgbAt(man, 0);
  assert.ok(green[1] > green[0] && green[1] > green[2], `${green}`);
  assert.ok(pink[0] > pink[1], `${pink}`);
  assert.deepEqual(rgbAt(orc, 3), rgbAt(man, 3), "its muscle a man's");
  const scar = rgbAt(orc, 6);
  assert.ok(scar[1] > scar[0], `its scar paler green: ${scar}`);
  assert.deepEqual(rgbAt(man, 6), rgbAt(Voxels.exposed(set()), 6));
});

test("an_orc_is_named_and_its_skin_is_a_hide", () => {
  assert.equal(Creature.row(Creature.ORC).a, "an orc");
  assert.ok(Creature.row(Creature.ORC).hide);
  assert.ok(!Creature.row(Creature.HUMAN).hide);
});

// Creatures, slice 2 (design 6.2): the undead's grey-green skin, dull
// brown-red flesh (its arteries as its flesh) and milky eyes; no sore red
// by its cuts; it does not tire and lands its blood dark; its wounds ooze
// at the knob's share, none once its blood is gone.
test("an_undead_is_grey_green_dull_and_never_sore", () => {
  const U = Creature.UNDEAD;
  const p = Creature.palette(U, Voxels.COLORS);
  assert.deepEqual(p[SKIN], [150, 158, 132]);
  assert.deepEqual(p[MUSCLE], [110, 52, 48]);
  assert.deepEqual(p[12], [110, 52, 48], "its arteries as its flesh");
  assert.deepEqual(p[10], [196, 196, 182]);
  const r = Creature.row(U);
  assert.equal(r.a, "an undead");
  assert.ok(!r.sore && !r.tires && r.dark && !r.fears && !r.bandages);
  for (const k of [Creature.HUMAN, Creature.ORC]) {
    const h = Creature.row(k);
    assert.ok(h.sore && h.tires && !h.dark && h.fears && h.bandages && h.ooze === null);
    assert.equal(Creature.oozeOf(k, {}, 500), null);
  }
  assert.equal(Creature.oozeOf(U, { "undead.ooze_pm": 300000 }, 800), 0.3);
  assert.equal(Creature.oozeOf(U, { "undead.ooze_pm": 500000 }, 800), 0.5);
  assert.equal(Creature.oozeOf(U, { "undead.ooze_pm": 300000 }, 0), 0, "dry: no more drops");
  assert.deepEqual(Creature.KINDS.map(([k]) => k), [0, 1, 2, 3, 4]);
  // a cut skin: skin voxels beside an open muscle voxel (the cut face)
  const set = () => {
    const s = Voxels.create();
    for (let x = 0; x < 4; x++) Voxels.put(s, 0, x, 0, 0, x < 3 ? SKIN : MUSCLE, 0, null, 0);
    return s;
  };
  const origins = Voxels.origins([{ id: "root", parent: null, pivot: [0, 0, 0] }], 20);
  const plain = { palette: p, scar: Creature.scar(U) };
  const sore = Voxels.exposed(set(), origins, null, undefined, plain);
  const dead = Voxels.exposed(set(), origins, null, undefined, { ...plain, sore: false });
  const near = (r) => rgbAt(r, 2);
  assert.ok(near(sore)[0] - near(sore)[1] > near(dead)[0] - near(dead)[1], `sore ${near(sore)} dead ${near(dead)}`);
});

// Creatures, slice 3 (design 7.2): the skeleton drawn in old bone, its
// joints' caps as its bone; its core and its eyes a pale blue-white that
// glows (Voxels.GLOW: drawn unlit by the voxel shader) while intact; no
// fluid, so no drops; it never tires, fears or bandages. Other kinds glow
// nothing.
test("a_skeleton_is_bone_with_a_glowing_core_and_eyes", () => {
  const S = Creature.SKELETON, BONE = 3, BRAIN = 5;
  const p = Creature.palette(S, Voxels.COLORS);
  assert.deepEqual(p[BRAIN], [150, 220, 255]);
  assert.deepEqual(p[10], [150, 220, 255]);
  assert.deepEqual(p[11], [150, 220, 255]);
  assert.deepEqual(p[SKIN], p[BONE], "its caps are its bone");
  const r = Creature.row(S);
  assert.equal(r.a, "a skeleton");
  assert.ok(!r.fluid && !r.sore && !r.tires && !r.fears && !r.bandages && !r.dark);
  assert.equal(Creature.oozeOf(S, {}, undefined), 0, "no fluid: no drops");
  assert.deepEqual(Creature.glow(S), [BRAIN, 10, 11]);
  for (const k of [Creature.HUMAN, Creature.ORC, Creature.UNDEAD]) assert.equal(Creature.glow(k), null);
  // a bone, a core voxel and a crushed core voxel
  const set = () => {
    const s = Voxels.create();
    Voxels.put(s, 0, 0, 0, 0, BONE, 0, null, 0);
    Voxels.put(s, 0, 3, 0, 0, BRAIN, 0, null, 0);
    Voxels.put(s, 0, 6, 0, 0, BRAIN, 1, null, 0);
    return s;
  };
  const look = { palette: p, glow: Creature.glow(S) };
  const r2 = Voxels.exposed(set(), null, null, undefined, look);
  const aoAt = (x) => {
    for (let i = 0; i < r2.count; i++) if (r2.positions[3 * i] === x && r2.positions[3 * i + 1] === 0 && r2.positions[3 * i + 2] === 0) return r2.ao[i];
    return null;
  };
  assert.equal(aoAt(3), Voxels.GLOW, "the core glows");
  assert.ok(aoAt(0) > Voxels.GLOW && aoAt(6) > Voxels.GLOW, "bone and a crushed core do not");
  assert.deepEqual(rgbAt(r2, 3), [150, 220, 255]);
  const plain = Voxels.exposed(set(), null, null, undefined, { palette: p });
  assert.deepEqual(Array.from(plain.colors), Array.from(r2.colors), "the glow changes only the light");
});

// Creatures, slice 4 (design 8.2, 8.3): the automaton drawn as an iron
// frame (creatures 6: gunmetal) with brass works, its core and lenses lit; its drops oil; it slows
// below its oil's line, in step with what is left; it never tires, fears
// or bandages.
test("an_automaton_is_iron_and_brass_and_slows_as_its_oil_runs_out", () => {
  const A = Creature.AUTOMATON, BONE = 3, BRAIN = 5, NERVE = 4, GUT = 8;
  const p = Creature.palette(A, Voxels.COLORS);
  assert.deepEqual(p[BONE], [112, 114, 124]);
  assert.deepEqual(p[MUSCLE], [160, 128, 70]);
  assert.deepEqual(p[BRAIN], [230, 170, 70]);
  assert.deepEqual(p[NERVE], [120, 96, 56]);
  assert.deepEqual(p[GUT], [150, 120, 64]);
  assert.deepEqual(p[SKIN], p[BONE], "its caps are its frame");
  const r = Creature.row(A);
  assert.equal(r.a, "an automaton");
  assert.ok(r.oil && r.fluid && !r.tires && !r.fears && !r.bandages && !r.sore && !r.dark);
  assert.equal(Creature.oozeOf(A, {}, 800), null, "it leaks as a man bleeds");
  assert.deepEqual(Creature.glow(A), [BRAIN, 10, 11]);
  const t = { "auto.slow_pm": 500000 };
  assert.equal(Creature.slowOf(A, t, 900), 0);
  assert.equal(Creature.slowOf(A, t, 500), 0);
  assert.equal(Creature.slowOf(A, t, 250), 0.5);
  assert.equal(Creature.slowOf(A, t, 0), 1);
  for (const k of [Creature.HUMAN, Creature.ORC, Creature.UNDEAD, Creature.SKELETON]) {
    assert.equal(Creature.slowOf(k, t, 100), 0);
    assert.ok(!Creature.row(k).oil);
  }
});
