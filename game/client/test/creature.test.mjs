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
