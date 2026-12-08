// Items as matter, slice 1: the model file the server loads
// (game/models/items.txt, written once by tools/export-models.mjs) is each
// weapon's model exactly as the browser drew it (Weapons.model: cells,
// colours and order), so a whole item drawn from the server's voxels looks
// as before; the one-handed spear's shape row is the spear's own model
// moved along it; and Net decodes the item frames.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { load } from "./load.mjs";

load(["movement.js", "mat.js", "rig.js", "ik.js", "motion.js", "attack.js", "cut.js", "voxels.js", "weapons.js", "net.js", "paint.js"]);
const { Weapons, Net, Paint } = window;
const { ARMS } = await import("../tools/record-clash-lines.mjs");

const here = path.dirname(fileURLToPath(import.meta.url));
const FILE = fs.readFileSync(path.join(here, "../../models/items.txt"), "utf8");
const VOXEL = 20;

// The file's models: weapon → { centre0, cells: [{ x, y, z, material, purpose, zone, part, rgb }] }.
function read(text) {
  const out = new Map();
  let cur = null;
  for (const line of text.split("\n")) {
    const w = line.trim().split(/\s+/);
    if (!line.trim() || line.startsWith("#") || w[0] === "voxel_mm") continue;
    if (w[0] === "model") {
      cur = { count: Number(w[2]), centre0: Number(w[3]), cells: [] };
      out.set(w[1], cur);
      continue;
    }
    const rgb = [0, 2, 4].map((i) => parseInt(w[7].slice(i, i + 2), 16));
    cur.cells.push({ x: +w[0], y: +w[1], z: +w[2], material: w[3], purpose: w[4], zone: w[5], part: +w[6], rgb });
  }
  return out;
}
const MODELS = read(FILE);

// The second row's rows as game/src/arms.rs seeds them (what the model
// reads: grip, length and zones), as second-row.test.mjs has them.
const zone = (from_mm, to_mm, contact, half_thickness_mm, contact_area, flags = {}) => ({
  from_mm, to_mm, contact, half_thickness_mm, contact_area, pointed: false, soft: false, spikes: 0, pierce_pm: 1000, ...flags,
});
const row = (grip_mm, length_mm, hands, speed_pm, zones) => ({
  grip_mm, contact: zones[0].contact, half_thickness_mm: zones[0].half_thickness_mm, contact_area: zones[0].contact_area,
  blade_mm: length_mm, length_mm, hands, speed_pm, zones, parts: [],
});
const SECOND = {
  scimitar: row(115, 800, 1, 1000, [zone(0, 800, "edged", 1, 45)]),
  falchion: row(115, 720, 1, 1000, [zone(0, 720, "edged", 1, 50)]),
  machete: row(120, 460, 1, 1000, [zone(0, 460, "edged", 1, 50)]),
  katana: row(120, 700, 1, 1000, [zone(0, 700, "edged", 1, 40, { pointed: true })]),
  rapier: row(110, 1050, 1, 1000, [zone(0, 1050, "edged", 1, 20, { pointed: true, pierce_pm: 450 })]),
  zweihander: row(300, 1300, 2, 1000, [zone(0, 1300, "edged", 2, 45, { pointed: true })]),
  "executioners-sword": row(250, 900, 2, 1000, [zone(0, 900, "edged", 2, 60)]),
  sledgehammer: row(150, 880, 2, 250, [zone(0, 820, "blunt", 15, 1900), zone(820, 880, "blunt", 65, 1700)]),
  axe: row(120, 600, 1, 250, [zone(0, 520, "blunt", 12, 1900), zone(520, 600, "edged", 3, 60)]),
  // (slice 2b: the ` menu's obsidian blade)
  obsidian: row(120, 720, 1, 1000, [zone(0, 720, "edged", 2, 45)]),
  // (the bow, ranged slice 1: the bow and its arrows)
  bow: row(60, 750, 2, 250, [zone(0, 750, "blunt", 12, 1900)]),
  arrow: row(0, 750, 1, 0, [zone(0, 700, "blunt", 4, 100), zone(700, 750, "piercing", 2, 200, { pointed: true, pierce_pm: 250 })]),
  // (weapons, batch 2: the third row's five)
  epee: row(110, 900, 1, 1000, [zone(0, 900, "edged", 1, 15, { pointed: true, pierce_pm: 400 })]),
  "ice-pick": row(100, 200, 1, 200, [zone(0, 200, "piercing", 3, 10, { pointed: true, pierce_pm: 250 })]),
  pickaxe: row(150, 900, 2, 250, [zone(0, 840, "blunt", 15, 1900), zone(840, 900, "piercing", 60, 200, { pointed: true, spikes: 1, pierce_pm: 300 })]),
  glaive: row(400, 1650, 2, 250, [zone(0, 1200, "blunt", 15, 1900), zone(1200, 1650, "edged", 2, 50, { pointed: true })]),
  "colossal-sword": row(450, 1700, 2, 1000, [zone(0, 1700, "edged", 4, 90)]),
  // (firearms, slice 1: the pistol; its round has no model: too small to draw)
  pistol: row(40, 150, 1, 300, [zone(0, 150, "blunt", 10, 600)]),
  // (firearms, slice 3: the revolver and the rifle; their rounds have none)
  revolver: row(50, 190, 1, 300, [zone(0, 190, "blunt", 10, 700)]),
  rifle: row(200, 600, 2, 300, [zone(0, 600, "blunt", 12, 900)]),
  // (ranged part 3, slice 5: the longbow)
  longbow: row(60, 950, 2, 230, [zone(0, 950, "blunt", 14, 2400)]),
  crossbow: row(260, 540, 2, 400, [zone(0, 540, "blunt", 16, 3500)]),
  "throwing-knife": row(70, 150, 1, 1000, [zone(0, 150, "edged", 2, 25)]),
  javelin: row(800, 1200, 1, 300, [zone(0, 1120, "blunt", 8, 2000), zone(1120, 1200, "piercing", 4, 1900)]),
};
const ROWS = { ...Object.fromEntries(Object.entries(ARMS.weapons).filter(([id]) => id !== "fist" && id !== "spear-1h")), ...SECOND };

test("the_model_file_is_every_items_drawn_model", () => {
  assert.deepEqual([...MODELS.keys()].sort(), Object.keys(ROWS).sort());
  for (const [id, r] of Object.entries(ROWS)) {
    // (-0 and 0 are one cell: the file writes 0)
    const drawn = Weapons.model(r, VOXEL, id).map((c) => ({ ...c, x: c.x + 0, y: c.y + 0, z: c.z + 0 })), m = MODELS.get(id);
    assert.equal(m.cells.length, m.count, id);
    assert.deepEqual(m.cells.map((c) => ({ part: 0, x: c.x, y: c.y, z: c.z, rgb: c.rgb })), drawn, id);
  }
  // the gloves are drawn on the hands: no voxels
  assert.equal(MODELS.get("gloves").cells.length, 0);
});

test("the_one_handed_spear_is_the_spears_model_moved_along_it", () => {
  const own = MODELS.get("spear").cells.map((c) => ({ part: 0, x: c.x, y: c.y, z: c.z, rgb: c.rgb }));
  const drawn = Weapons.model(ARMS.weapons["spear-1h"], VOXEL).map((c) => ({ ...c, x: c.x + 0, y: c.y + 0, z: c.z + 0 })), rows = Paint.shapeRows(drawn, own);
  assert.equal(rows, -(ARMS.weapons["spear-1h"].grip_mm - ARMS.weapons.spear.grip_mm) / VOXEL);
  assert.deepEqual(own.map((c) => ({ ...c, y: c.y + rows })), drawn);
});

test("each_voxel_has_a_material_purpose_and_zone", () => {
  for (const [id, m] of MODELS) {
    for (const c of m.cells) {
      assert.ok(["steel", "iron", "wood", "leather", "padding", "obsidian"].includes(c.material), `${id} ${c.material}`);
      assert.ok(["plain", "edge", "point", "face"].includes(c.purpose), `${id} ${c.purpose}`);
      assert.ok(c.zone === "-" || Number.isInteger(+c.zone), `${id} ${c.zone}`);
    }
  }
  // a sword's edges are its blade's outer columns; a dagger ends in a point
  assert.equal(MODELS.get("broadsword").cells.filter((c) => c.purpose === "edge").length, 88);
  assert.equal(MODELS.get("dagger").cells.filter((c) => c.purpose === "point").length, 1);
});

test("net_decodes_an_items_voxels_and_the_floor", () => {
  const b = new ArrayBuffer(9 + 15), v = new DataView(b);
  v.setUint8(0, 5); v.setUint32(1, 7, true); v.setUint32(5, 1, true);
  v.setInt16(9, -1, true); v.setInt16(11, -300, true); v.setInt16(13, 2, true);
  [2, 1, 255, 0, 4, 10, 20, 30, 9].forEach((x, i) => v.setUint8(15 + i, x));
  assert.deepEqual(Net.decode(b), {
    type: "itemVoxels", item: 7,
    voxels: [{ x: -1, y: -300, z: 2, material: 2, purpose: 1, zone: 255, state: 0, mark: 4, rgb: [10, 20, 30], part: 9 }],
  });
  // short: nothing
  assert.equal(Net.decode(b.slice(0, 20)), null);
  // gone: no voxels
  const gone = new ArrayBuffer(9), g = new DataView(gone);
  g.setUint8(0, 5); g.setUint32(1, 9, true);
  assert.deepEqual(Net.decode(gone), { type: "itemVoxels", item: 9, voxels: [] });
  assert.deepEqual(Net.decode("floor\n1000 3\n1002 40\n"), { type: "floor", items: new Map([[1000, 3], [1002, 40]]), armour: new Map(), stand: new Map(), arrows: new Map(), shed: new Map() }); // (bodies, slice 5: and the loose armour pieces)
  assert.deepEqual(Net.decode("floor\n"), { type: "floor", items: new Map(), armour: new Map(), stand: new Map(), arrows: new Map(), shed: new Map() }); // (bodies, slice 5: and the loose armour pieces)
  // (slice 3a-1: the armour worn, after the floor's lines)
  assert.deepEqual(Net.decode("floor\n1000 3\narmour\n1 50 2\n1 51 0\n2 60 3\n").armour,
    new Map([[1, [{ item: 50, piece: 2 }, { item: 51, piece: 0 }]], [2, [{ item: 60, piece: 3 }]]]));
  // (slice 3b: and the suit each piece is from)
  assert.deepEqual(Net.decode("floor\narmour\n1 50 2 4\n2 60 3 1\n").armour,
    new Map([[1, [{ item: 50, piece: 2, suit: 4 }]], [2, [{ item: 60, piece: 3, suit: 1 }]]]));
  // (the armour stand, 6d: what hangs on each stand, after the armour; its
  // four numbers are not read as armour)
  const both = Net.decode("floor\narmour\n1 50 2 4\nstand\n1 1048576 1 0\n2 1048630 4 15\n");
  assert.deepEqual(both.armour, new Map([[1, [{ item: 50, piece: 2, suit: 4 }]]]));
  assert.deepEqual(both.stand, new Map([[1, [{ item: 1048576, suit: 1, piece: 0 }]], [2, [{ item: 1048630, suit: 4, piece: 15 }]]]));
});

test("a_worn_voxel_is_drawn_darker", () => {
  const rgb = [188, 194, 204];
  assert.deepEqual(Weapons.wornRgb(rgb, 0, 0), rgb);
  const one = Weapons.wornRgb(rgb, 0, 1), three = Weapons.wornRgb(rgb, 0, 3), pushed = Weapons.wornRgb(rgb, 1, 0);
  assert.ok(one[0] < rgb[0] && three[0] < one[0] && pushed[0] < rgb[0]);
});

// Items as matter, slice 3a-2: worn armour's burden, by its stuff's grams a
// voxel, at armour.burden_pm.
test("worn_armour_burdens_the_feet_by_its_stuff", () => {
  const tuning = { "armour.plate_g": 4600, "armour.mail_g": 5000, "armour.cloth_g": 1250, "armour.burden_pm": 250 };
  assert.equal(Weapons.armourBurden([], tuning), 0);
  const cells = [{ material: 0 }, { material: 0 }, { material: 7 }, { material: 8 }];
  assert.equal(Weapons.armourBurden(cells, tuning), ((4.6 * 2 + 5 + 1.25) * 250) / 1000);
  assert.equal(Weapons.armourBurden(cells, { ...tuning, "armour.burden_pm": 0 }), 0);
});
