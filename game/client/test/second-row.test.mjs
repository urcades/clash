// The rack's second row: nine more weapons (game/src/arms.rs, their rows
// copied here as the `arms` frame sends them), each a blade's swing family
// (Attack.style), drawn from its zones (Weapons.model), hung beside the
// first row on each wall (Rack), taken from where the player stands.
import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

load(["movement.js", "mat.js", "rig.js", "ik.js", "motion.js", "attack.js", "cut.js", "voxels.js", "weapons.js", "rack.js", "input.js", "net.js"]);
const { Weapons, Attack, Rack } = window;
const { ARMS } = await import("../tools/record-clash-lines.mjs");

const zone = (from_mm, to_mm, contact, half_thickness_mm, contact_area, flags = {}) => ({
  from_mm, to_mm, contact, half_thickness_mm, contact_area, pointed: false, soft: false, spikes: 0, pierce_pm: 1000, ...flags,
});
const row = (grip_mm, length_mm, hands, speed_pm, zones) => ({
  grip_mm, contact: zones[0].contact, half_thickness_mm: zones[0].half_thickness_mm, contact_area: zones[0].contact_area,
  blade_mm: length_mm, length_mm, hands, speed_pm, zones, parts: [],
});
// (as game/src/arms.rs seeds them; parts left out: the swing family and the model read the zones)
const ROWS = {
  scimitar: row(115, 800, 1, 1000, [zone(0, 800, "edged", 1, 45)]),
  falchion: row(115, 720, 1, 1000, [zone(0, 720, "edged", 1, 50)]),
  machete: row(120, 460, 1, 1000, [zone(0, 460, "edged", 1, 50)]),
  katana: row(120, 700, 1, 1000, [zone(0, 700, "edged", 1, 40, { pointed: true })]),
  rapier: row(110, 1050, 1, 1000, [zone(0, 1050, "edged", 1, 20, { pointed: true, pierce_pm: 450 })]),
  zweihander: row(300, 1300, 2, 1000, [zone(0, 1300, "edged", 2, 45, { pointed: true })]),
  "executioners-sword": row(250, 900, 2, 1000, [zone(0, 900, "edged", 2, 60)]),
  sledgehammer: row(150, 880, 2, 250, [zone(0, 820, "blunt", 15, 1900), zone(820, 880, "blunt", 65, 1700)]),
  axe: row(120, 600, 1, 250, [zone(0, 520, "blunt", 12, 1900), zone(520, 600, "edged", 3, 60)]),
};

// Attack.style as it was before the second row, for the pin below.
const SHORT_MM = 400;
function styleBefore(weapon, grip) {
  if (Attack.plateOf(weapon)) return "shield";
  const zones = weapon && Array.isArray(weapon.zones) && weapon.zones.length ? weapon.zones : weapon ? [weapon] : [];
  const last = zones[zones.length - 1];
  if (zones.some((z) => z.soft)) return "fists";
  if (weapon && weapon.hands === 2 && last && last.pointed) return grip === 1 ? "spear1" : "spear";
  if (weapon && Number(weapon.hands) === 1 && last && last.pointed && last.contact === "piercing") return grip === 2 ? "spear" : "spear1";
  const len = weapon ? Number(weapon.length_mm ?? weapon.blade_mm) : NaN;
  if (zones.length === 1 && last && last.pointed && last.contact === "edged" && len > 0 && len < SHORT_MM) return "dagger";
  return grip === 2 && !(last && last.pointed) ? "blade2" : "blade";
}

test("every_earlier_weapon_keeps_its_swing_family", () => {
  for (const [id, w] of Object.entries(ARMS.weapons)) {
    for (const grip of [undefined, 1, 2]) {
      assert.equal(Attack.style(w, grip), styleBefore(w, grip), `${id} grip ${grip}`);
      for (const paired of [false, true]) assert.ok(Attack.carryOf(w, grip, paired), id);
    }
  }
});

test("the_second_row_swings_as_blades", () => {
  // one hand: the sword's swings; the katana's second grip, two hands: the two-handed blade's
  for (const id of ["scimitar", "falchion", "machete", "katana", "rapier", "axe"]) {
    assert.equal(Attack.style(ROWS[id]), "blade", id);
    assert.equal(Attack.style(ROWS[id], 1), "blade", id);
    assert.equal(Attack.carryOf(ROWS[id], 1), "blade", id);
  }
  assert.equal(Attack.style(ROWS.katana, 2), "blade2", "the katana in two hands, pointed or not");
  // the great weapons and the sledgehammer: two hands, so the two-handed blade's swings and guard, the
  // zweihander's point no spear's (edged, not piercing)
  for (const id of ["zweihander", "executioners-sword", "sledgehammer"]) {
    for (const grip of [undefined, 2]) assert.equal(Attack.style(ROWS[id], grip), "blade2", `${id} grip ${grip}`);
    assert.equal(Attack.carryOf(ROWS[id], 2), "blade2", id);
    assert.equal(Attack.carryOf(ROWS[id]), "blade2", id);
    assert.equal(Attack.variant({ fwd: 0, side: 0, ground: true, boost: false }, Attack.style(ROWS[id], 2), "heavy"), "cleave", id);
  }
  // a thrust still stabs with the blades' stab (moving forward), not a spear's thrust
  for (const id of ["rapier", "zweihander", "katana"]) {
    const v = Attack.variant({ fwd: 1, side: 0, ground: true, boost: false }, Attack.style(ROWS[id], ROWS[id].hands), "light");
    assert.equal(v, Attack.variant({ fwd: 1, side: 0, ground: true, boost: false }, "blade", "light"), id);
  }
});

test("the_second_row_draws_from_its_zones", () => {
  const shapes = { scimitar: "sword", falchion: "sword", machete: "sword", "executioners-sword": "sword", katana: "dagger", rapier: "dagger", zweihander: "dagger", sledgehammer: "mace", axe: "mace" };
  for (const [id, w] of Object.entries(ROWS)) {
    assert.equal(Weapons.shape(w), shapes[id], id);
    const cells = Weapons.model(w, 20);
    assert.ok(cells.length > 0 && cells.every((c) => Array.isArray(c.rgb)), id);
    // never drawn past its tip
    assert.ok(Math.max(...cells.map((c) => c.y)) <= Math.floor(w.length_mm / 20), id);
  }
  // no earlier weapon changes shape (none had an edged zone after a blunt one)
  const before = { broadsword: "sword", dagger: "dagger", spear: "spear", "spear-1h": "spear", mace: "mace", "morning-star": "star", gloves: "none", fist: "none", "round-shield": "shield", "kite-shield": "shield", buckler: "shield" };
  for (const [id, w] of Object.entries(ARMS.weapons)) assert.equal(Weapons.shape(w), before[id], id);
});

test("the_second_row_hangs_beside_the_first", () => {
  const all = Rack.places();
  // (the bow, ranged slice 1: and the two bows' places, 36 and 37, last)
  // (and the sconces' and the oil pots' places, 38..47, after them: hazards, slice 3)
  // (and the third row's, 48..57: weapons, batch 2) (and the guns', 58 and 59: firearms, slice 1)
  assert.equal(all.length, 80);
  assert.equal(Rack.COUNT, 80);
  for (const [i, want] of [[36, [-3.6, 1.75, -11.92]], [37, [3.6, 1.75, 11.92]]]) for (let k = 0; k < 3; k++) assert.ok(Math.abs(all[i].pos[k] - want[k]) < 1e-9, `${i}`);
  // the first row as before: the player's 0..8, the clone's 9..17
  for (let p = 0; p < 9; p++) {
    assert.deepEqual(all[p].pos, [(p - 4) * 0.6, 1.2, -12 + 0.08]);
    assert.deepEqual(all[9 + p].pos, [-((p) - 4) * 0.6, 1.2, 12 - 0.08]);
  }
  for (let q = 0; q < 18; q++) {
    const a = all[q], b = all[18 + q], player = q < 9;
    assert.equal(b.place, 18 + q);
    assert.ok(Math.abs(b.pos[0] - a.pos[0] - (player ? 5.4 : -5.4)) < 1e-9, `${18 + q}: along its wall past the first row`);
    assert.equal(b.pos[2], a.pos[2]);
    assert.equal(b.pos[1], 1.75);
    assert.equal(b.yaw, a.yaw);
    assert.equal(Rack.rackOf(18 + q), Rack.rackOf(q));
    assert.equal(Rack.bodyOf(q), Rack.FIRST + q);
    assert.equal(Rack.bodyOf(18 + q), 132 + q);
  }
  // the second row's places 0.6 m apart, clear of the first row's last place (2.4 m) by a place's spacing
  assert.ok(Math.abs(all[18].pos[0] - 3.0) < 1e-9 && Math.abs(all[26].pos[0] - 7.8) < 1e-9);
  const ids = new Set([Rack.BAR, Rack.BAR2, Rack.BAR3, Rack.BAR4, Rack.BAR5, Rack.BAR6, ...all.map((p) => Rack.bodyOf(p.place))]);
  assert.equal(ids.size, 86, "every body its own id"); // (the longbows' 198, 199) (firearms, slice 3: the revolvers' and rifles' 194..197) // (weapons, batch 2: the third row's ten and its two bars) // (hazards, slice 3: the fire places' ten) // (the bow, ranged slice 1: the bows' 150 and 151) (firearms, slice 1: the guns' 192 and 193)
  assert.ok(Math.max(...ids) < 1000, "under the pieces' ids");
  // each spawn weapon hangs off the floor and under the 4 m wall's top, each
  // model inside its own place's 0.6 m along the wall
  const spawn = Rack.SPAWN();
  for (let p = 18; p < 36; p++) {
    const w = spawn.get(p).weapon, r = ROWS[w], V = 20, m = V / 1000;
    assert.equal(w, Rack.SECOND[(p - 18) % 9]);
    const M = Rack.matrix(p, r, Attack.style(r), V), cells = Weapons.model(r, V);
    const ys = cells.map((c) => M[13] + M[5] * c.y * m), xs = cells.map((c) => M[12] + M[0] * c.x * m);
    assert.ok(Math.min(...ys) - m / 2 > 0.2, `${w}: off the floor (${Math.min(...ys).toFixed(2)})`);
    assert.ok(Math.max(...ys) + m / 2 < 4, `${w}: under the wall's top`);
    assert.ok(Math.max(...xs.map((x) => Math.abs(x - all[p].pos[0]))) < 0.3, `${w}: within its place`);
  }
  // the second row's bars: the first row's bar moved along, at the second row's height
  const bar = Rack.barMatrix(20, new Float32Array(16), 0, 1), bar2 = Rack.barMatrix(20, new Float32Array(16), 1, 1);
  assert.ok(Math.abs(bar[12] - 5.4) < 1e-6 && Math.abs(bar[13] - 1.73) < 1e-6);
  assert.ok(Math.abs(bar2[12] + 5.4) < 1e-6 && bar2[0] === -1);
  assert.deepEqual([...Rack.barMatrix(20)], [...Rack.barMatrix(20, new Float32Array(16), 0, 0)], "the first row's bar as before");
});

test("a_second_row_place_is_taken_from_in_front_of_it", () => {
  const rack = Rack.SPAWN(), all = Rack.places();
  for (const p of [18, 23, 25, 26, 27, 32, 35]) {
    const at = all[p].pos, mine = p < 27;
    // standing 0.6 m out, facing the wall
    const t = Rack.nearest([at[0], 0, at[2] + (mine ? 0.6 : -0.6)], mine ? 0 : Math.PI, rack, []);
    assert.equal(t.kind, "rack");
    assert.equal(t.place, p);
    assert.equal(t.item, rack.get(p).item);
    assert.equal(t.weapon, rack.get(p).weapon);
    assert.ok(Rack.nearRack([at[0], 0, at[2] + (mine ? 1 : -1)]));
    assert.equal(Rack.line(t), `swap rack ${p}`);
  }
  // the two-handed ones need both hands, the katana's second grip is offered to one
  const att = { "katana/light-2h": {} };
  assert.equal(Rack.offer({ kind: "rack", place: 23, weapon: "zweihander" }, ROWS, { left: true, right: false }, att).take, false);
  assert.equal(Rack.offer({ kind: "rack", place: 21, weapon: "katana" }, ROWS, { left: true, right: false }, att).take, true);
});

// (the looks) Each second-row weapon is drawn as its own model when asked by
// id: never past the tip, its grip below the base, and no two alike; asked
// without an id, a row draws as before.
test("each second-row weapon has a look of its own", () => {
  const ids = ["scimitar", "falchion", "machete", "katana", "rapier", "zweihander", "executioners-sword", "sledgehammer", "axe"];
  const row = (length_mm, grip_mm) => ({ grip_mm, length_mm, hands: 1, zones: [{ from_mm: 0, to_mm: length_mm, contact: "edged", pointed: false, soft: false, spikes: 0 }] });
  const seen = new Set();
  for (const id of ids) {
    const w = row(800, 120), cells = window.Weapons.model(w, 20, id);
    assert.ok(cells.length > 40, id);
    assert.ok(cells.every((c) => c.part === 0 && Number.isInteger(c.x) && Number.isInteger(c.y) && Number.isInteger(c.z) && c.rgb.length === 3), id);
    assert.ok(Math.max(...cells.map((c) => c.y)) <= 39, `${id}: past the tip`);
    assert.ok(Math.min(...cells.map((c) => c.y)) <= -6, `${id}: no grip`);
    assert.equal(new Set(cells.map((c) => `${c.x},${c.y},${c.z}`)).size, cells.length, `${id}: a cell twice`);
    const key = cells.map((c) => `${c.x},${c.y},${c.z}`).sort().join(";");
    assert.ok(!seen.has(key), `${id}: the same as another`);
    seen.add(key);
  }
  const w = row(800, 120);
  assert.deepEqual(window.Weapons.model(w, 20, "broadsword"), window.Weapons.model(w, 20));
});
