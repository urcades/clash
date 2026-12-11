import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { load } from "./load.mjs";
import { ARMS as TOOL_ARMS } from "../tools/record-clash-lines.mjs"; // (the tools' rows: parts and materials, stage 3D-2)

load(["mat.js", "rig.js", "ik.js", "motion.js", "attack.js", "cut.js", "voxels.js", "weapons.js", "net.js", "pieces.js"]);
const { Rig, Attack, Cut, Voxels, Weapons, Net, Pieces } = window;

const fixture = JSON.parse(fs.readFileSync(new URL("../../tests/fixtures/poses.json", import.meta.url), "utf8"));
const rig = Rig.build(fixture.anatomy, fixture.voxel_mm);
const VOXEL = 20;

// The `arms` frame as the server sends it (game/src/arms.rs seed rows; the
// weapons' extra top-level fields are the first zone's).
const zone = (from_mm, to_mm, contact, half_thickness_mm, contact_area, flags = {}) => ({
  from_mm, to_mm, contact, half_thickness_mm, contact_area, pointed: false, soft: false, spikes: 0, ...flags,
});
const row = (grip_mm, length_mm, hands, zones) => ({
  grip_mm, contact: zones[0].contact, half_thickness_mm: zones[0].half_thickness_mm, contact_area: zones[0].contact_area,
  blade_mm: length_mm, length_mm, hands, zones,
});
const WEAPONS = {
  broadsword: row(120, 900, 1, [zone(0, 900, "edged", 2, 45)]),
  dagger: row(100, 280, 1, [zone(0, 280, "edged", 2, 25, { pointed: true })]),
  gloves: row(0, 110, 2, [zone(0, 110, "blunt", 45, 40, { soft: true })]),
  mace: row(120, 700, 1, [zone(0, 520, "blunt", 12, 10), zone(520, 700, "blunt", 55, 60)]),
  "morning-star": row(120, 850, 1, [zone(0, 660, "blunt", 12, 10), zone(660, 850, "blunt", 60, 55, { spikes: 4 })]),
  spear: row(300, 2100, 2, [zone(0, 1800, "blunt", 15, 20), zone(1800, 2100, "piercing", 6, 4, { pointed: true })]),
};
const attack = (base_momentum, windup_ms, active_ms, recover_ms) => ({ base_momentum, windup_ms, active_ms, recover_ms });
const ATTACKS = {};
for (const id of Object.keys(WEAPONS)) {
  ATTACKS[`${id}/light`] = attack(id === "broadsword" ? 88 : 140, 180, 160, 260);
  ATTACKS[`${id}/heavy`] = attack(id === "broadsword" ? 500 : 620, 420, 200, 480);
}
const ARMS_TEXT = `arms\n${JSON.stringify({ weapons: WEAPONS, attacks: ATTACKS })}`;
const ARMS = Net.decode(ARMS_TEXT);

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

test("decodes_seven_byte_voxel_records", () => {
  // kind 1, body 2, count 2: part 3 x -2 y 5 z 1 tissue 3 state 0 mark 0; part 4 x 1 y 2 z 3 tissue 2 state 1 mark 7
  const snap = Net.decode(new Uint8Array([1, 2, 0, 0, 0, 2, 0, 0, 0, 3, 0xfe, 5, 1, 3, 0, 0, 4, 1, 2, 3, 2, 1, 7]).buffer);
  assert.deepEqual(snap.voxels, [
    { part: 3, x: -2, y: 5, z: 1, tissue: 3, state: 0, mark: 0 },
    { part: 4, x: 1, y: 2, z: 3, tissue: 2, state: 1, mark: 7 },
  ]);
  // a removal is tissue 0, state 255, mark 0
  const ch = Net.decode(new Uint8Array([2, 2, 0, 0, 0, 1, 0, 0, 0, 3, 0xfe, 5, 1, 0, 255, 0]).buffer);
  assert.deepEqual(ch.changes, [{ part: 3, x: -2, y: 5, z: 1, tissue: 0, state: 255, mark: 0, removed: true }]);
  // a frame one byte short of its count is not decoded
  assert.equal(Net.decode(new Uint8Array([1, 2, 0, 0, 0, 1, 0, 0, 0, 3, 0xfe, 5, 1, 3, 0]).buffer), null);
  // the mark stays on the voxel
  const set = Voxels.create();
  for (const v of snap.voxels) Voxels.put(set, v.part, v.x, v.y, v.z, v.tissue, v.state, null, v.mark);
  assert.deepEqual([...set.voxels.values()].map((v) => v.mark), [0, 7]);
  Voxels.put(set, 0, 0, 0, 0, 0, 0);
  assert.equal([...set.voxels.values()][2].mark, 0, "0 when not given");
});

test("decodes_arms_with_zones", () => {
  assert.equal(ARMS.type, "arms");
  assert.deepEqual(Object.keys(ARMS.weapons), ["broadsword", "dagger", "gloves", "mace", "morning-star", "spear"]);
  assert.deepEqual(ARMS.weapons.mace.zones[1], zone(520, 700, "blunt", 55, 60));
  assert.equal(ARMS.weapons.spear.length_mm, 2100);
  assert.equal(ARMS.attacks["mace/heavy"].base_momentum, 620);
});

test("decodes_holds_rack_and_breaks", () => {
  const h = Net.decode("holds\n1 1 1 broadsword\n2 1 2 broadsword\n2 0 9 -\n");
  assert.deepEqual([...h.holds], [["1:1", { item: 1, weapon: "broadsword" }], ["2:1", { item: 2, weapon: "broadsword" }], ["2:0", { item: 9, weapon: null }]]);
  assert.equal(Net.decode("holds\n").holds.size, 0);
  assert.equal(Net.decode("holds\n1 1 broadsword\n1 x 1 mace\n1 1 1 m@ce\n").holds.size, 0, "old and malformed lines are skipped");

  const r = Net.decode("rack\n0 - -\n1 3 mace\n2 4 morning-star\n3 5 spear\n4 6 dagger\n5 7 gloves\n");
  assert.equal(r.type, "rack");
  assert.deepEqual([...r.places], [
    [0, null], [1, { item: 3, weapon: "mace" }], [2, { item: 4, weapon: "morning-star" }],
    [3, { item: 5, weapon: "spear" }], [4, { item: 6, weapon: "dagger" }], [5, { item: 7, weapon: "gloves" }],
  ]);
  assert.equal(Net.decode("rack\n0 x mace\n1 3\n2 - mace\n").places.size, 0, "malformed lines are skipped");

  const b = Net.decode("breaks\n2 5 0 1 -12\n2 7 1 2 3\n");
  assert.deepEqual(b, { type: "breaks", breaks: [{ body: 2, part: 5, segment: 0, level: 1, y: -12 }, { body: 2, part: 7, segment: 1, level: 2, y: 3 }] });
  assert.deepEqual(Net.decode("breaks\n").breaks, [], "a bare frame is valid");
  assert.deepEqual(Net.decode("breaks").breaks, []);
  assert.deepEqual(Net.decode("breaks\n2 5 0 1\n2 5 0 1 x\n").breaks, []);
});

test("each_weapon_has_a_model_as_long_as_its_row", () => {
  for (const [id, w] of Object.entries(ARMS.weapons)) {
    const cells = Weapons.model(w, VOXEL);
    if (id === "gloves") {
      assert.deepEqual(cells, [], "the gloves are the hands: no model");
      continue;
    }
    // (the rows are whole voxels: the last one ends at the length, or the
    // last whole voxel short of it, never past it)
    const n = Math.floor(w.length_mm / VOXEL), g = Math.round(w.grip_mm / VOXEL);
    const ys = cells.map((c) => c.y);
    assert.equal(Math.max(...ys), n - 1, `${id}: its tip is the last row`);
    assert.ok(n * VOXEL <= w.length_mm && (n + 1) * VOXEL > w.length_mm, `${id}: ends within a voxel of its length, not past it`);
    // each zone after the first starts where its row says: below it only
    // the haft's (shaft's) colour, at it the head's
    const cs = Weapons.colours(w), stick = (cs.haft || cs.shaft || cs.blade).join();
    for (const z of w.zones.slice(1)) {
      const from = Math.round(z.from_mm / VOXEL);
      assert.ok(cells.filter((c) => c.y >= 0 && c.y < from).every((c) => c.rgb.join() === stick), `${id}: only the haft below ${z.from_mm} mm`);
      assert.ok(cells.some((c) => c.y === from && c.rgb.join() !== stick), `${id}: the head starts at ${z.from_mm} mm (row ${from})`);
    }
    assert.ok(Math.min(...ys) >= -g - 1 && Math.min(...ys) <= -g, `${id}: its grip runs down to the palm`);
    assert.ok(cells.every((c) => c.part === 0 && Array.isArray(c.rgb)), `${id}: part 0, coloured`);
    const colours = new Set(Object.values(Weapons.colours(w)).map((c) => c.join()));
    assert.ok(cells.every((c) => colours.has(c.rgb.join())), `${id}: in its own colours`);
    // every row from the grip's end to the tip is filled: one piece
    for (let y = -g; y < n; y++) assert.ok(ys.includes(y), `${id}: row ${y}`);
    // laid out as the sword: centred between columns -1 and 0, at z = 0
    const xs = cells.map((c) => c.x + 0.5), zs = cells.map((c) => c.z);
    assert.ok(Math.abs(Math.max(...xs) + Math.min(...xs)) <= 1, `${id}: centred in x`);
    assert.equal(Math.max(...zs) + Math.min(...zs), 0, `${id}: centred in z`);
    // no voxel twice
    assert.equal(new Set(cells.map((c) => `${c.x},${c.y},${c.z}`)).size, cells.length, `${id}: no voxel twice`);
    // drawn as its own body: every voxel on bone 0, in its own colours
    const set = Voxels.create();
    for (const c of cells) Voxels.put(set, c.part, c.x, c.y, c.z, 0, 0, c.rgb);
    const e = Voxels.exposed(set, null, null);
    assert.ok(e.count > 0 && e.caps === 0 && e.bones.every((b) => b === 0), id);
  }
  // the sword is Attack.sword's, unchanged
  assert.deepEqual(Weapons.model(ARMS.weapons.broadsword, VOXEL), Attack.sword(ARMS.weapons.broadsword, VOXEL));
  // a row with no zones (the fallback, older servers) still makes the sword
  const plain = { contact: "edged", grip_mm: 120, blade_mm: 900, half_thickness_mm: 2, contact_area: 45 };
  assert.deepEqual(Weapons.model(plain, VOXEL), Attack.sword(plain, VOXEL));
  // the heads: the mace's flanges reach its head zone's half thickness
  // either side of the centre line, over its head zone only (fix-ups, call
  // 7: their outer faces at it, r voxels out, no longer a voxel past it)
  const mace = Weapons.model(ARMS.weapons.mace, VOXEL), r = Math.round(55 / VOXEL);
  const wide = mace.filter((c) => Math.abs(c.x + 0.5) > 1);
  assert.ok(wide.length > 0 && wide.every((c) => c.y >= 520 / VOXEL), "the flanges are on the head");
  assert.equal(Math.max(...mace.map((c) => Math.abs(c.x + 0.5))), r - 0.5);
  assert.equal(Math.max(...mace.map((c) => Math.abs(c.z))), r - 1);
  const haft = mace.filter((c) => c.y >= 0 && c.y < 520 / VOXEL);
  assert.ok(haft.every((c) => c.z === 0 && (c.x === -1 || c.x === 0)), "a thin haft");
  assert.ok(haft.every((c) => c.rgb.join() === Weapons.colours(ARMS.weapons.mace).haft.join()), "of wood");
  // the morning star's ball has spikes: lone voxels standing off it
  const star = Weapons.model(ARMS.weapons["morning-star"], VOXEL), spike = Weapons.colours(ARMS.weapons["morning-star"]).spikes.join();
  assert.ok(star.filter((c) => c.rgb.join() === spike).length >= 5, "a few spikes");
  // the spear: a dark shaft over its blunt zone, a pale head over the point
  const spear = Weapons.model(ARMS.weapons.spear, VOXEL), sc = Weapons.colours(ARMS.weapons.spear);
  assert.ok(spear.filter((c) => c.y >= 0 && c.y < 1800 / VOXEL).every((c) => c.rgb.join() === sc.shaft.join()));
  const leaf = spear.filter((c) => c.rgb.join() === sc.head.join());
  assert.ok(leaf.length > 0 && leaf.every((c) => c.y > 1800 / VOXEL));
  const widths = new Map();
  for (const c of leaf) widths.set(c.y, (widths.get(c.y) || 0) + 1);
  const top = Math.max(...widths.keys()), bottom = Math.min(...widths.keys()), widest = Math.max(...widths.values());
  assert.ok(widths.get(top) === 1 && widths.get(bottom) < widest, "leaf-shaped: wider in the middle, a point");
  // the dagger: a short blade ending in a point, a guard smaller than the sword's
  const dagger = Weapons.model(ARMS.weapons.dagger, VOXEL);
  const guardOf = (cells) => cells.filter((c) => c.y === -1).length;
  assert.ok(guardOf(dagger) < guardOf(Attack.sword(ARMS.weapons.broadsword, VOXEL)));
  assert.equal(dagger.filter((c) => c.y === 280 / VOXEL - 1).length, 1, "a point");
});

test("models_lie_along_the_weapon_in_the_hand", () => {
  // Attack.swordMatrix and Attack.blade put any model's base and tip where
  // the weapon's are, from its grip_mm and length_mm
  const v = VOXEL / 1000, root = { pos: [0.5, 0, 1], yaw: 0.4 };
  const bones = Rig.matrices(rig, root, Rig.zero(rig));
  for (const [id, w] of Object.entries(ARMS.weapons)) {
    const b = Attack.blade(rig, bones, w);
    assert.ok(Math.abs(dist(b.base, b.tip) - w.length_mm / 1000) < 1e-5, `${id}: the blade runs the length`);
    if (Weapons.style(w) === "fists") continue; // (no model: the gloves' segment is the fist's, fists.test.mjs)
    const m = Attack.swordMatrix(rig, bones, w, v);
    const at = (p) => [0, 1, 2].map((r) => m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r]);
    const n = w.length_mm / VOXEL; // (the model's last row is the nearest whole one)
    assert.ok(dist(at([-0.5 * v, -0.5 * v, 0]), b.base) < 1e-5, `${id}: base`);
    assert.ok(dist(at([-0.5 * v, (n - 0.5) * v, 0]), b.tip) < 1e-5, `${id}: tip`);
  }
});

test("zones_and_reach", () => {
  const mace = ARMS.weapons.mace;
  assert.equal(Weapons.zoneAt(mace, 0).half_thickness_mm, 12);
  assert.equal(Weapons.zoneAt(mace, 519).half_thickness_mm, 12);
  assert.equal(Weapons.zoneAt(mace, 520).half_thickness_mm, 55, "the zone that starts there wins");
  assert.equal(Weapons.zoneAt(mace, 700).half_thickness_mm, 55, "the tip");
  assert.equal(Weapons.zoneAt(mace, 701), null);
  assert.equal(Weapons.zoneAt(mace, -1), null);
  // the reach is each zone's own (a profile along the weapon); the
  // sword's, one zone, is the number it was
  const r = (half) => ((VOXEL / 2 + half) * Math.sqrt(3)) / 1000;
  const m = Cut.reach(mace, VOXEL);
  assert.deepEqual(m.zones.map((z) => [z.from, z.to]), [[0, 520 / 700], [520 / 700, 1]]);
  assert.ok(Math.abs(m.zones[0].r - r(12)) < 1e-12 && Math.abs(m.zones[1].r - r(55)) < 1e-12);
  assert.ok(Math.abs(m.max - r(55)) < 1e-12 && Math.abs(m.min - r(12)) < 1e-12);
  assert.ok(Math.abs(Cut.reachAt(mace, 100, VOXEL) - r(12)) < 1e-12 && Math.abs(Cut.reachAt(mace, 520, VOXEL) - r(55)) < 1e-12);
  assert.ok(Math.abs(Cut.reachAt(mace, 700, VOXEL) - r(55)) < 1e-12, "the tip is the head's");
  assert.ok(Math.abs(Weapons.reach(ARMS.weapons.spear, VOXEL).max - r(15)) < 1e-12);
  assert.ok(Math.abs(Cut.reach(ARMS.weapons.broadsword, VOXEL) - r(2)) < 1e-12);
  assert.ok(Math.abs(Cut.reach({ half_thickness_mm: 10 }, VOXEL) - r(10)) < 1e-12, "a row without zones");
});

test("held_reads_holds", () => {
  const holds = (text) => Net.decode(`holds\n${text}`).holds;
  // one-handed: in the right hand
  assert.deepEqual(Weapons.held(holds("1 1 1 broadsword\n2 1 2 broadsword"), 1), { id: 1, weapon: "broadsword", hands: 1, hand: "right" });
  assert.deepEqual(Weapons.held(holds("1 1 1 broadsword\n2 1 2 broadsword"), 2), { id: 2, weapon: "broadsword", hands: 1, hand: "right" });
  assert.deepEqual(Weapons.held(holds("1 1 3 mace"), 1), { id: 3, weapon: "mace", hands: 1, hand: "right" });
  // two-handed, and worn (the gloves): the same item in both hands
  assert.deepEqual(Weapons.held(holds("1 0 5 spear\n1 1 5 spear"), 1), { id: 5, weapon: "spear", hands: 2, hand: "right" });
  assert.deepEqual(Weapons.held(holds("1 0 7 gloves\n1 1 7 gloves"), 1), { id: 7, weapon: "gloves", hands: 2, hand: "right" });
  // nothing: no rows, not told, another body's rows, an unknown weapon
  assert.equal(Weapons.held(holds(""), 1), null);
  assert.equal(Weapons.held(null, 1), null);
  assert.equal(Weapons.held(holds("2 1 2 broadsword"), 1), null);
  assert.equal(Weapons.held(holds("1 1 9 -"), 1), null);
});

test("the_strike_names_the_held_weapon", () => {
  const holds = Net.decode("holds\n1 1 3 mace\n2 1 2 broadsword").holds;
  const s = Weapons.swingFor(ARMS, holds, 1, "heavy");
  assert.equal(s.weapon, "mace");
  assert.equal(s.row, ARMS.weapons.mace);
  assert.equal(s.def, ARMS.attacks["mace/heavy"], "its own attack row");
  // a swing made from it (the sword's variants) sends a strike naming it
  const swing = Attack.start(s.def, "heavy", "slash", 0, { pitch: 0 });
  assert.equal(swing.windup, ARMS.attacks["mace/heavy"].windup_ms);
  const bones = Rig.matrices(rig, { pos: [0, 0, 0], yaw: 0 }, Rig.zero(rig));
  const blade = Attack.blade(rig, bones, s.row);
  const line = Cut.request(1, s.weapon, swing.kind, swing.variant, 0, 0, 100, [blade, blade], [{ body: 2, at: [0, 0, 0, 0, 0, 0, 10000] }]);
  assert.match(line, /^strike 1 mace heavy slash /);
  // the clone's swing would name its own
  assert.equal(Weapons.swingFor(ARMS, holds, 2, "light").weapon, "broadsword");
});

test("no_weapon_no_swing", () => {
  const empty = Net.decode("holds\n").holds;
  assert.equal(Weapons.swingFor(ARMS, empty, 1, "light"), null);
  assert.equal(Weapons.swingFor(ARMS, null, 1, "light"), null, "not told yet");
  assert.equal(Weapons.swingFor({ weapons: {}, attacks: {} }, Net.decode("holds\n1 1 1 broadsword").holds, 1, "light"), null, "no rows for it");
  // a press with nothing to swing starts nothing and keeps nothing
  const out = Attack.step({ swing: null, early: null }, {
    pressed: "light", down: () => true, cancel: false, pitch: 0,
  }, 1000, (kind) => {
    const s = Weapons.swingFor(ARMS, empty, 1, kind);
    return s ? Attack.start(s.def, kind, "slash", 1000, { pitch: 0 }) : null;
  });
  assert.equal(out.swing, null);
  assert.equal(out.begun, null);
});

test("an_item_is_drawn_as_its_own_weapon", () => {
  // a floor item's `pieces` line names its weapon; its shape is that
  // weapon's model
  const msg = Net.decode("pieces\n1003 2 1 5000 mace 0 0 0 0 0 0 0 10000 0 0 0 0 0 0 0\n1004 2 2 5000 broadsword 0 0 0 0 0 0 0 10000 0 0 0 0 0 0 0");
  const state = Pieces.create();
  Pieces.sync(state, msg.pieces, 0);
  for (const piece of Pieces.list(state)) {
    assert.equal(piece.kind, Pieces.ITEM);
    const cells = Weapons.model(ARMS.weapons[piece.item], VOXEL);
    const top = Math.max(...cells.map((c) => c.y));
    assert.equal(top, Math.round(ARMS.weapons[piece.item].length_mm / VOXEL) - 1, piece.item);
  }
  assert.deepEqual(Pieces.list(state).map((p) => p.item).sort(), ["broadsword", "mace"]);
});

test("the_stretch_inside_flesh_is_found_along_the_weapon", () => {
  // the sword: its blade voxels (x -1 and 0) in the rows covered
  const sword = ARMS.weapons.broadsword, cells = Weapons.model(sword, VOXEL);
  const s = Weapons.stretch(cells, sword, VOXEL, 0.5, 0.6);
  const ys = [...new Set(s.map((c) => c.y))].sort((a, b) => a - b);
  assert.deepEqual(ys, [22, 23, 24, 25, 26, 27]);
  assert.ok(s.every((c) => c.z === 0 && (c.x === -1 || c.x === 0)));
  // a mace's head, flanges and all, by its axis coordinate, not by x
  const mace = ARMS.weapons.mace, head = Weapons.stretch(Weapons.model(mace, VOXEL), mace, VOXEL, 0.9, 1);
  assert.ok(head.some((c) => Math.abs(c.x + 0.5) > 1) && head.every((c) => c.y >= 31));
  assert.deepEqual(Weapons.stretch(cells, sword, VOXEL, 0.2, 0.1), []);
});

const holdsOf = (entries) => new Map(entries.map(([k, item, weapon]) => [k, { item, weapon }]));
const FIST_ARMS = {
  weapons: { fist: { grip_mm: 0, length_mm: 90, hands: 1, speed_pm: 150, zones: [{ from_mm: 0, to_mm: 90, contact: "blunt", soft: true }] }, mace: { hands: 1 } },
  attacks: { "fist/light": { id: "fl" }, "fist/heavy": { id: "fh" }, "mace/light": { id: "ml" } },
};

test("held_names_the_hand", () => {
  assert.equal(Weapons.held(holdsOf([["1:1", 1, "mace"]]), 1).hand, "right");
  const left = Weapons.held(holdsOf([["1:0", 1, "mace"]]), 1);
  assert.equal(left.hand, "left");
  assert.equal(left.hands, 1);
  const both = Weapons.held(holdsOf([["1:1", 2, "spear"], ["1:0", 2, "spear"]]), 1);
  assert.deepEqual([both.hands, both.hand], [2, "right"]);
});

test("an_empty_hand_swings_the_bare_fist", () => {
  const s = Weapons.swingFor(FIST_ARMS, new Map(), 1, "light");
  assert.equal(s.weapon, "fist");
  assert.equal(s.bare, true);
  assert.equal(s.item, null);
  assert.equal(s.hands, 1);
  assert.equal(s.hand, "right");
  assert.equal(s.def, FIST_ARMS.attacks["fist/light"]);
  assert.equal(Weapons.BARE, "fist");
  const m = Weapons.swingFor(FIST_ARMS, holdsOf([["1:0", 3, "mace"]]), 1, "light");
  assert.deepEqual([m.weapon, m.bare, m.hand, m.item], ["mace", false, "left", 3]);
});

test("no_fist_row_means_no_swing", () => {
  assert.equal(Weapons.swingFor({ weapons: {}, attacks: {} }, new Map(), 1, "light"), null);
  assert.equal(Weapons.swingFor(FIST_ARMS, holdsOf([["1:1", 3, "mace"]]), 1, "heavy"), null);
});

test("gloveHides_names_the_missing_hands_parts", () => {
  assert.deepEqual(Weapons.gloveHides(true, true), []);
  assert.deepEqual(Weapons.gloveHides(false, true), [0]);
  assert.deepEqual(Weapons.gloveHides(true, false), [1]);
  assert.deepEqual(Weapons.gloveHides(false, false), [0, 1]);
});

// -- materials and weight (stage 3D-2, Task 3) ---------------------------------

// The seeded weights (plan call 2), as literals: each row's weight and every
// part's grams, in the order of its parts. The same table as the server's
// `the_seeded_weights` (game/src/arms.rs).
const SEEDED_WEIGHTS = {
  broadsword: [1169, [87, 6, 6, 6, 6, 6, 6, 6, 6, 37, 37, 9, 94, 9, 75, 9, 94, 9, 75, 9, 94, 9, 75, 9, 75, 28, 12, 37, 28, 157, 10, 10, 11, 11, 11]],
  dagger: [307, [6, 12, 6, 12, 6, 25, 6, 25, 6, 25, 12, 28, 9, 9, 9, 12, 69, 3, 3, 8, 4, 8, 4]],
  spear: [1528, [12, 25, 6, 37, 18, 9, 169, 9, 18, 9, 18, 9, 50, 12, 5, 10, 26, 21, 26, 21, 26, 21, 21, 15, 26, 26, 21, 26, 21, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 15, 10, 11, 11, 28, 11, 22, 11, 28, 11, 22, 11, 28, 11, 22, 11, 22, 22, 22, 11, 28, 11, 28, 11, 22, 11, 28, 11, 22, 11, 5, 11, 5, 11, 5, 22, 5, 11, 5, 22, 5, 11, 5, 22, 5, 11, 5, 22, 5, 11, 16, 11, 11]],
  "spear-1h": [1528, [12, 25, 6, 37, 18, 9, 169, 9, 18, 9, 18, 9, 50, 12, 5, 10, 26, 21, 26, 21, 26, 21, 21, 15, 26, 26, 21, 26, 21, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 15, 10, 11, 11, 28, 11, 22, 11, 28, 11, 22, 11, 28, 11, 22, 11, 22, 22, 22, 11, 28, 11, 28, 11, 22, 11, 28, 11, 22, 11, 5, 11, 5, 11, 5, 22, 5, 11, 5, 22, 5, 11, 5, 22, 5, 11, 5, 22, 5, 11, 16, 11, 11]],
  mace: [1486, [18, 36, 665, 92, 36, 129, 21, 86, 64, 24, 4, 4, 4, 4, 4, 20, 5, 50, 5, 30, 10, 40, 10, 40, 5, 70, 5, 5]],
  "morning-star": [1618, [18, 61, 110, 160, 221, 61, 24, 15, 46, 107, 92, 107, 92, 46, 30, 18, 18, 18, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 10, 5, 10, 5, 10, 5, 10, 5, 10, 5, 10, 5, 10, 5, 20, 5, 10, 5, 10, 5, 30, 5, 20, 5, 10, 5, 30, 5, 10, 5, 10, 5, 10]],
  gloves: [284, [136, 148]],
  // the shields (stage 3D-3): the server's `the_shields_weigh_what_their_parts_weigh`
  "round-shield": [2891, [2891]],
  "kite-shield": [5593, [3095, 2498]],
  // the buckler (stage 3D-3b): 320 × 243 × 5 mm of wood
  buckler: [272, [272]],
};

test("the_browser_weighs_each_row_as_the_server_does", () => {
  assert.deepEqual(Object.keys(TOOL_ARMS.weapons).sort(), [...Object.keys(SEEDED_WEIGHTS), "fist"].sort());
  for (const [id, [grams, parts]] of Object.entries(SEEDED_WEIGHTS)) {
    assert.equal(Weapons.weight(TOOL_ARMS, id), grams, id);
    assert.deepEqual(TOOL_ARMS.weapons[id].parts.map((p) => Weapons.partGrams(p, TOOL_ARMS.materials)), parts, id);
  }
  assert.equal(Weapons.weight(TOOL_ARMS, "fist"), null, "the bare fist has no parts");
  // whole grams, rounded down per part: the broadsword's pommel is 184.632 g
  assert.equal(Weapons.partGrams({ name: "p", from_mm: -150, to_mm: -120, width_mm: 28, thickness_mm: 28, material: "steel" }, TOOL_ARMS.materials), 184);
});

test("the_frames_weight_agrees_with_the_browsers", () => {
  // the frame as the server sends it: each part's and each weapon's
  // weight_g beside the parts and the materials they are worked out from
  const weapons = {};
  for (const [id, row] of Object.entries(TOOL_ARMS.weapons)) {
    const [grams, parts] = SEEDED_WEIGHTS[id] || [0, []];
    weapons[id] = { ...row, weight_g: grams, parts: (row.parts || []).map((p, i) => ({ ...p, weight_g: parts[i] })) };
  }
  const msg = Net.decode(`arms\n${JSON.stringify({ weapons, attacks: TOOL_ARMS.attacks, materials: TOOL_ARMS.materials })}`);
  for (const [id, row] of Object.entries(msg.weapons)) {
    assert.equal(Weapons.weight(msg, id) ?? 0, row.weight_g, id); // (the fist: no parts, null; the server's 0)
    for (const p of row.parts) assert.equal(Weapons.partGrams(p, msg.materials), p.weight_g, `${id} ${p.name}`);
  }
});

test("a_row_without_parts_has_no_weight", () => {
  const arms = { weapons: { a: { hands: 1 }, b: { hands: 1, parts: [] }, c: { hands: 1, parts: [{ name: "x", from_mm: 0, to_mm: 100, width_mm: 10, thickness_mm: 10, material: "mithril" }] } }, materials: TOOL_ARMS.materials };
  assert.equal(Weapons.weight(arms, "a"), null);
  assert.equal(Weapons.weight(arms, "b"), null);
  assert.equal(Weapons.weight(arms, "c"), null, "a part whose material has no row");
  assert.equal(Weapons.weight(arms, "nothing"), null, "no row");
  assert.equal(Weapons.weight({ weapons: TOOL_ARMS.weapons, materials: {} }, "broadsword"), null, "an older server: no materials");
  assert.equal(Weapons.weight(null, "broadsword"), null);
  assert.equal(Weapons.itemWeight(arms, "a"), null);
});

test("the_gloves_weigh_the_pair", () => {
  assert.equal(Weapons.weight(TOOL_ARMS, "gloves"), 284, "one glove");
  assert.equal(Weapons.itemWeight(TOOL_ARMS, "gloves"), 568, "the pair, worn on both hands");
  for (const id of ["broadsword", "dagger", "spear", "mace", "morning-star"]) assert.equal(Weapons.itemWeight(TOOL_ARMS, id), Weapons.weight(TOOL_ARMS, id), id);
  assert.equal(Weapons.itemWeight(TOOL_ARMS, "fist"), null);
});

test("kilograms_to_two_places", () => {
  assert.equal(Weapons.kg(1486), "1.49 kg");
  assert.equal(Weapons.kg(1169), "1.17 kg");
  assert.equal(Weapons.kg(307), "0.31 kg");
  assert.equal(Weapons.kg(1528), "1.53 kg");
  assert.equal(Weapons.kg(1618), "1.62 kg");
  assert.equal(Weapons.kg(568), "0.57 kg");
  assert.equal(Weapons.kg(1005), "1.01 kg", "half up, not a float's whim");
  assert.equal(Weapons.kg(1000), "1.00 kg");
  assert.equal(Weapons.kg(4), "0.00 kg");
});

test("the_tools_rows_carry_parts_and_no_weight", () => {
  assert.deepEqual(TOOL_ARMS.materials, {
    steel: { density: 7850, shear_y: 400, shear_f: 600, impact_y: 300, impact_f: 500, absorb_pm: 50 },
    iron: { density: 7700, shear_y: 320, shear_f: 480, impact_y: 240, impact_f: 420, absorb_pm: 60 },
    wood: { density: 700, shear_y: 60, shear_f: 95, impact_y: 30, impact_f: 85, absorb_pm: 300 }, // (impact 30: items as matter, slice 2a)
    leather: { density: 900, shear_y: 30, shear_f: 55, impact_y: 25, impact_f: 75, absorb_pm: 400 },
    padding: { density: 250, shear_y: 12, shear_f: 28, impact_y: 30, impact_f: 95, absorb_pm: 700 },
  });
  assert.deepEqual(TOOL_ARMS.weapons.dagger.parts, [
    { name: "steel-2mm--1", from_mm: -20, to_mm: 0, width_mm: 20, thickness_mm: 2, material: "steel" },
    { name: "steel-2mm-0", from_mm: 0, to_mm: 20, width_mm: 40, thickness_mm: 2, material: "steel" },
    { name: "steel-2mm-1", from_mm: 20, to_mm: 40, width_mm: 20, thickness_mm: 2, material: "steel" },
    { name: "steel-2mm-2", from_mm: 40, to_mm: 60, width_mm: 40, thickness_mm: 2, material: "steel" },
    { name: "steel-2mm-3", from_mm: 60, to_mm: 80, width_mm: 20, thickness_mm: 2, material: "steel" },
    { name: "steel-2mm-4", from_mm: 80, to_mm: 120, width_mm: 40, thickness_mm: 2, material: "steel" },
    { name: "steel-2mm-6", from_mm: 120, to_mm: 140, width_mm: 20, thickness_mm: 2, material: "steel" },
    { name: "steel-2mm-7", from_mm: 140, to_mm: 180, width_mm: 40, thickness_mm: 2, material: "steel" },
    { name: "steel-2mm-9", from_mm: 180, to_mm: 200, width_mm: 20, thickness_mm: 2, material: "steel" },
    { name: "steel-2mm-10", from_mm: 200, to_mm: 240, width_mm: 40, thickness_mm: 2, material: "steel" },
    { name: "steel-2mm-12", from_mm: 240, to_mm: 280, width_mm: 20, thickness_mm: 2, material: "steel" },
    { name: "steel-3mm--1", from_mm: -20, to_mm: 0, width_mm: 60, thickness_mm: 3, material: "steel" },
    { name: "steel-3mm-1", from_mm: 20, to_mm: 40, width_mm: 20, thickness_mm: 3, material: "steel" },
    { name: "steel-3mm-3", from_mm: 60, to_mm: 80, width_mm: 20, thickness_mm: 3, material: "steel" },
    { name: "steel-3mm-6", from_mm: 120, to_mm: 140, width_mm: 20, thickness_mm: 3, material: "steel" },
    { name: "steel-4mm-9", from_mm: 180, to_mm: 200, width_mm: 20, thickness_mm: 4, material: "steel" },
    { name: "steel-11mm--6", from_mm: -120, to_mm: -100, width_mm: 40, thickness_mm: 11, material: "steel" },
    { name: "wood-14mm--4", from_mm: -80, to_mm: -60, width_mm: 20, thickness_mm: 14, material: "wood" },
    { name: "wood-14mm--2", from_mm: -40, to_mm: -20, width_mm: 20, thickness_mm: 14, material: "wood" },
    { name: "wood-15mm--5", from_mm: -100, to_mm: -80, width_mm: 40, thickness_mm: 15, material: "wood" },
    { name: "wood-15mm--4", from_mm: -80, to_mm: -60, width_mm: 20, thickness_mm: 15, material: "wood" },
    { name: "wood-15mm--3", from_mm: -60, to_mm: -40, width_mm: 40, thickness_mm: 15, material: "wood" },
    { name: "wood-15mm--2", from_mm: -40, to_mm: -20, width_mm: 20, thickness_mm: 15, material: "wood" },
  ]);
  assert.deepEqual(TOOL_ARMS.weapons.fist.parts, []);
  // no weight typed anywhere: not on a row, not on a part, not on a material
  const typed = (o) => Object.keys(o).filter((k) => /weight|_g$|grams|mass/.test(k));
  for (const [id, row] of Object.entries(TOOL_ARMS.weapons)) {
    assert.ok(Array.isArray(row.parts), id);
    assert.deepEqual(typed(row), [], id);
    for (const p of row.parts) {
      assert.deepEqual(Object.keys(p).sort(), ["from_mm", "material", "name", "thickness_mm", "to_mm", "width_mm"], `${id} ${p.name}`);
      assert.ok(TOOL_ARMS.materials[p.material], `${id} ${p.name}: a seeded material`);
    }
  }
  for (const m of Object.values(TOOL_ARMS.materials)) assert.deepEqual(typed(m), []);
  assert.deepEqual(typed(TOOL_ARMS), []);
});

// -- shields (stage 3D-3, Task 7) ---------------------------------------------

// The two shields' outlines as the server seeds them (game/src/arms.rs
// ROUND_OUTLINE, KITE_OUTLINE): [across, along] mm.
const ROUND_OUTLINE = [[300, 0], [277, 114], [212, 212], [114, 277], [0, 300], [-114, 277], [-212, 212], [-277, 114], [-300, 0], [-277, -114], [-212, -212], [-114, -277], [0, -300], [114, -277], [212, -212], [277, -114]];
const KITE_OUTLINE = [[0, -700], [220, -250], [300, 150], [240, 400], [-240, 400], [-300, 150], [-220, -250]];
// the buckler's (stage 3D-3b, arms.rs BUCKLER_OUTLINE): a 16-sided figure
// inside a 160 mm circle, held at its middle
const BUCKLER_OUTLINE = [[160, 0], [147, 61], [113, 113], [61, 147], [0, 160], [-61, 147], [-113, 113], [-147, 61], [-160, 0], [-147, -61], [-113, -113], [-61, -147], [0, -160], [61, -147], [113, -113], [147, -61]];
const SHIELD_IDS = ["round-shield", "kite-shield", "buckler"];
// Whether point [a, l] is inside (or on) convex counter-clockwise `outline`.
const insideOutline = (outline, [a, l]) => outline.every((p, i) => {
  const q = outline[(i + 1) % outline.length];
  return (q[0] - p[0]) * (l - p[1]) - (q[1] - p[1]) * (a - p[0]) >= -1e-9;
});

test("a_row_with_a_plate_is_a_shield", () => {
  for (const id of SHIELD_IDS) {
    assert.equal(Weapons.shape(TOOL_ARMS.weapons[id]), "shield", id);
    assert.equal(Weapons.style(TOOL_ARMS.weapons[id]), "shield", id);
  }
  // a broken plate (fewer than three points, or no area) is no plate: an
  // ordinary item, no error
  const round = TOOL_ARMS.weapons["round-shield"];
  for (const outline of [[[0, 0], [10, 0]], [[0, 0], [10, 0], [20, 0]], []]) {
    const broken = { ...round, plate: { ...round.plate, outline } };
    assert.equal(Weapons.shape(broken), "bar", JSON.stringify(outline));
    assert.notEqual(Weapons.style(broken), "shield");
    assert.ok(Weapons.model(broken, VOXEL).length > 0);
  }
});

test("a_row_without_a_plate_is_as_before", () => {
  // each row's shape and its model's size at 20 mm, as before shields (9f7ade9)
  const before = {
    broadsword: ["sword", 122], dagger: ["dagger", 40], spear: ["spear", 254], "spear-1h": ["spear", 254],
    // (fix-ups, call 7: the heads drawn to about their weight; 220 and 253 before)
    mace: ["mace", 130], "morning-star": ["star", 173], gloves: ["none", 0], fist: ["none", 0],
  };
  for (const [id, [shape, cells]] of Object.entries(before)) {
    const w = TOOL_ARMS.weapons[id];
    assert.equal(Weapons.shape(w), shape, id);
    assert.equal(Weapons.model(w, VOXEL).length, cells, id);
    assert.equal(w.plate, undefined, id);
  }
});

test("the_shields_model_stays_inside_its_outline", () => {
  const V = 25;
  for (const id of SHIELD_IDS) {
    const w = TOOL_ARMS.weapons[id], outline = w.plate.outline, cells = Weapons.model(w, V);
    assert.ok(cells.length > 0, id);
    for (const c of cells) assert.ok(insideOutline(outline, [c.x * V, c.y * V]), `${id}: cell ${c.x},${c.y} inside the outline`);
    // it fills it: every grid point inside the outline has its cells
    let inside = 0;
    for (let x = -20; x <= 20; x++) for (let y = -40; y <= 40; y++) if (insideOutline(outline, [x * V, y * V])) inside++;
    // one cell deep per voxel of thickness, at least one
    const depth = Math.max(1, Math.round((2 * w.plate.half_thickness_mm) / V));
    assert.equal(cells.length, inside * depth, id);
    assert.equal(new Set(cells.map((c) => c.z)).size, depth, id);
    // the face's material's colour on the outer layer
    const outer = Math.max(...cells.map((c) => c.z));
    const faceRgb = w.plate.face === "iron" ? Weapons.colours(TOOL_ARMS.weapons.mace).head : Weapons.colours(TOOL_ARMS.weapons.mace).haft;
    for (const c of cells) if (c.z === outer) assert.deepEqual(c.rgb, faceRgb, id);
    // no two cells in one place
    assert.equal(new Set(cells.map((c) => `${c.x},${c.y},${c.z}`)).size, cells.length, id);
  }
  // the outlines are the server's
  assert.deepEqual(TOOL_ARMS.weapons["round-shield"].plate.outline, ROUND_OUTLINE);
  assert.deepEqual(TOOL_ARMS.weapons["kite-shield"].plate.outline, KITE_OUTLINE);
  assert.deepEqual(TOOL_ARMS.weapons.buckler.plate.outline, BUCKLER_OUTLINE);
  // a thick plate: wood behind the face
  const thick = { ...TOOL_ARMS.weapons["kite-shield"], plate: { ...TOOL_ARMS.weapons["kite-shield"].plate, half_thickness_mm: 25 } };
  const cells = Weapons.model(thick, V), zs = [...new Set(cells.map((c) => c.z))].sort((a, b) => a - b);
  assert.equal(zs.length, 2);
  assert.ok(cells.filter((c) => c.z === zs[1]).every((c) => c.rgb.join() === Weapons.colours(TOOL_ARMS.weapons.mace).head.join()), "iron outside");
  assert.ok(cells.filter((c) => c.z === zs[0]).every((c) => c.rgb.join() === Weapons.colours(TOOL_ARMS.weapons.mace).haft.join()), "wood behind");
});

test("the_browser_weighs_the_shields_as_the_server_does", () => {
  assert.equal(Weapons.weight(TOOL_ARMS, "round-shield"), 2891);
  assert.equal(Weapons.weight(TOOL_ARMS, "kite-shield"), 5593);
  assert.deepEqual(TOOL_ARMS.weapons["kite-shield"].parts.map((p) => Weapons.partGrams(p, TOOL_ARMS.materials)), [3095, 2498]);
  assert.equal(Weapons.kg(5593), "5.59 kg");
  assert.equal(Weapons.kg(2891), "2.89 kg");
  assert.equal(Weapons.weight(TOOL_ARMS, "buckler"), 272);
  assert.deepEqual(TOOL_ARMS.weapons.buckler.parts.map((p) => Weapons.partGrams(p, TOOL_ARMS.materials)), [272]);
  assert.equal(Weapons.kg(272), "0.27 kg");
});

test("a_shield_is_not_a_worn_pair", () => {
  for (const id of SHIELD_IDS) {
    assert.equal(Weapons.wornPair(TOOL_ARMS, id), false, id);
    assert.equal(Weapons.itemWeight(TOOL_ARMS, id), Weapons.weight(TOOL_ARMS, id), id);
    assert.deepEqual(Weapons.grips(TOOL_ARMS, id), [1], `${id}: one hand`);
  }
  // in one hand beside a sword: two items, each its own entry
  const holds = new Map([["2:0", { item: 8, weapon: "round-shield" }], ["2:1", { item: 2, weapon: "broadsword" }]]);
  assert.deepEqual(Weapons.items(holds, 2, TOOL_ARMS), [{ hand: "left", item: 8, weapon: "round-shield", grip: 1 }, { hand: "right", item: 2, weapon: "broadsword", grip: 1 }]);
  assert.equal(Weapons.pair(holds, 2), true);
});

test("the_tools_rows_carry_plates_and_no_weight", () => {
  const round = TOOL_ARMS.weapons["round-shield"], kite = TOOL_ARMS.weapons["kite-shield"];
  assert.deepEqual(round.plate, { outline: ROUND_OUTLINE, half_thickness_mm: 7, hold: [-110, 0], face: "wood" });
  assert.deepEqual(kite.plate, { outline: KITE_OUTLINE, half_thickness_mm: 5, hold: [-110, 0], face: "iron" });
  // (the parry windows: the_tools_rows_carry_the_parry_windows)
  for (const [w, len, speed, half] of [[round, 600, 150, 7], [kite, 1100, 100, 5]]) {
    assert.equal(w.grip_mm, 0);
    assert.equal(w.length_mm, len);
    assert.equal(w.hands, 1);
    assert.equal(w.speed_pm, speed);
    assert.deepEqual(w.zones, [{ from_mm: 0, to_mm: len, contact: "blunt", half_thickness_mm: half, contact_area: 1900, pointed: false, soft: false, spikes: 0, pierce_pm: 1000 }]);
  }
  assert.deepEqual(round.parts, [{ name: "board", from_mm: 0, to_mm: 600, width_mm: 459, thickness_mm: 15, material: "wood" }]);
  assert.deepEqual(kite.parts, [
    { name: "board", from_mm: 0, to_mm: 1100, width_mm: 402, thickness_mm: 10, material: "wood" },
    { name: "face", from_mm: 0, to_mm: 1100, width_mm: 295, thickness_mm: 1, material: "iron" },
  ]);
  const a = (base_momentum, windup_ms, active_ms, recover_ms) => ({ base_momentum, windup_ms, active_ms, recover_ms });
  assert.deepEqual(TOOL_ARMS.attacks["round-shield/light"], a(110, 160, 140, 300));
  assert.deepEqual(TOOL_ARMS.attacks["round-shield/heavy"], a(200, 300, 160, 420));
  assert.deepEqual(TOOL_ARMS.attacks["kite-shield/light"], a(150, 220, 160, 380));
  assert.deepEqual(TOOL_ARMS.attacks["kite-shield/heavy"], a(240, 380, 180, 520));
  // no weight typed on them either
  for (const w of [round, kite]) {
    assert.deepEqual(Object.keys(w).filter((k) => /weight|_g$|grams|mass/.test(k)), []);
    assert.deepEqual(Object.keys(w.plate).filter((k) => /weight|_g$|grams|mass/.test(k)), []);
  }
});

// -- the buckler (stage 3D-3b, Task 2) -----------------------------------------

test("the_tools_rows_carry_the_buckler", () => {
  const b = TOOL_ARMS.weapons.buckler;
  // held at its middle: the palm at the plate's centre
  assert.deepEqual(b.plate, { outline: BUCKLER_OUTLINE, half_thickness_mm: 2, hold: [0, 0], face: "wood" });
  assert.equal(b.grip_mm, 0);
  assert.equal(b.length_mm, 320);
  assert.equal(b.hands, 1);
  assert.equal(b.speed_pm, 150);
  assert.deepEqual(b.zones, [{ from_mm: 0, to_mm: 320, contact: "blunt", half_thickness_mm: 2, contact_area: 1900, pointed: false, soft: false, spikes: 0, pierce_pm: 1000 }]);
  assert.deepEqual(b.parts, [{ name: "board", from_mm: 0, to_mm: 320, width_mm: 243, thickness_mm: 5, material: "wood" }]);
  const a = (base_momentum, windup_ms, active_ms, recover_ms) => ({ base_momentum, windup_ms, active_ms, recover_ms });
  assert.deepEqual(TOOL_ARMS.attacks["buckler/light"], a(90, 130, 120, 240));
  assert.deepEqual(TOOL_ARMS.attacks["buckler/heavy"], a(160, 240, 140, 340));
  assert.deepEqual(Object.keys(b).filter((k) => /weight|_g$|grams|mass/.test(k)), []);
  assert.deepEqual(Object.keys(b.plate).filter((k) => /weight|_g$|grams|mass/.test(k)), []);
  // the other shields are held where they were
  assert.deepEqual(TOOL_ARMS.weapons["round-shield"].plate.hold, [-110, 0]);
  assert.deepEqual(TOOL_ARMS.weapons["kite-shield"].plate.hold, [-110, 0]);
});

test("the_tools_rows_carry_the_parry_windows", () => {
  // stage 3D-3b: the buckler parries for 400 ms; the round shield's window
  // is gone (0, the knob's); the kite never had one
  assert.equal(TOOL_ARMS.weapons.buckler.parry_ms, 400);
  assert.equal(TOOL_ARMS.weapons["round-shield"].parry_ms, 0);
  assert.equal(TOOL_ARMS.weapons["kite-shield"].parry_ms, 0);
  // the rows without a plate carry none
  for (const [id, row] of Object.entries(TOOL_ARMS.weapons)) if (!row.plate) assert.equal(row.parry_ms, undefined, id);
});
