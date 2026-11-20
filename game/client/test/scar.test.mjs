// Stats and builds, slice 4: scar as the browser draws it (Voxels.exposed).
import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

load(["voxels.js"]);
const { Voxels } = window;
const SKIN = 0, MUSCLE = 2, INTACT = 0, CRUSHED = 1;

function colourAt(r, x) {
  for (let i = 0; i < r.count; i++) if (r.positions[3 * i] === x) return Array.from(r.colors.subarray(3 * i, 3 * i + 3));
  return null;
}

test("scar_is_paler_and_pinker_than_skin_and_unshaded", () => {
  const set = Voxels.create();
  Voxels.put(set, 0, 0, 0, 0, SKIN, INTACT, null, 0);
  Voxels.put(set, 0, 3, 0, 0, SKIN, INTACT, null, Voxels.SCAR);
  Voxels.put(set, 0, 6, 0, 0, SKIN, INTACT, null, Voxels.SCAR | 2); // a bruised scar
  Voxels.put(set, 0, 9, 0, 0, MUSCLE, INTACT, null, Voxels.SCAR); // a regrown muscle cell: its own colour
  Voxels.put(set, 0, 12, 0, 0, SKIN, CRUSHED, null, Voxels.SCAR); // crushed: a dent code, not scar
  const plain = Voxels.exposed(set), looked = Voxels.exposed(set, null, null, undefined, { define: 1, gaunt: 1 });
  const skin = colourAt(plain, 0), scar = colourAt(plain, 3);
  assert.deepEqual(scar, Voxels.SCAR_RGB);
  assert.ok(scar[0] + scar[1] + scar[2] > skin[0] + skin[1] + skin[2], "paler");
  assert.ok(scar[2] / scar[1] > skin[2] / skin[1], "pinker");
  // no shading on scar; the skin beside it is shaded
  assert.deepEqual(colourAt(looked, 3), Voxels.SCAR_RGB);
  // the bruise still shows on it
  assert.notDeepEqual(colourAt(plain, 6), Voxels.SCAR_RGB);
  assert.deepEqual(colourAt(plain, 9), Voxels.COLORS[MUSCLE]);
  assert.equal(Voxels.isScar({ tissue: SKIN, state: CRUSHED, mark: Voxels.SCAR }), false);
});

test("the_scar_bit_is_the_servers", async () => {
  const fs = await import("node:fs");
  const rs = fs.readFileSync(new URL("../../src/schema.rs", import.meta.url), "utf8");
  assert.ok(rs.includes("pub const SCAR: u8 = 0x40;"));
  assert.equal(Voxels.SCAR, 0x40);
});
