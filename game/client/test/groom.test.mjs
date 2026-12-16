// Body cosmetics (groom.js): a look's code round trip, and grown hair kept
// only while it hangs from the head (the one rule damage leans on).
import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

load(["voxels.js", "groom.js"]);
const { Groom, Voxels } = globalThis.window;

// a box of skin for a head (part 0) and a trunk under it (part 2), in the
// generators' cells (the hips' origin at 0, the head's at [0, 31, -1])
const ORIGINS = Array.from({ length: 16 }, () => [0, 0, 0]);
ORIGINS[0] = [0, 31, -1];
ORIGINS[2] = [0, 6, 0];
function body(keep = () => true) {
  const set = Voxels.create();
  for (let x = -4; x <= 4; x++) for (let y = 31; y <= 41; y++) for (let z = -4; z <= 5; z++) if (keep(x, y, z)) Voxels.put(set, 0, x, y - 31, z + 1, 0, 0, null);
  for (let x = -6; x <= 6; x++) for (let y = 6; y <= 29; y++) for (let z = -3; z <= 3; z++) Voxels.put(set, 2, x, y - 6, z, 0, 0, null);
  return set;
}
const cells = (set) => Array.from(set.voxels.values()).map((v) => ({ part: v.part, tissue: v.tissue, x: ORIGINS[v.part][0] + v.x, y: ORIGINS[v.part][1] + v.y, z: ORIGINS[v.part][2] + v.z }));

test("a look's code holds every choice", () => {
  const look = { hair: "side-braid", fringe: "curtain", hairColour: "auburn", skin: "umber", eyes: "blue", beard: "forked", outfit: "powered-vanguard", kit: "full", dye: "woad", trim: "black" };
  assert.deepEqual(Groom.decode(Groom.encode(look)), look);
  assert.equal(Groom.encode(Groom.decode(0)), 0, "0 is today's look");
  assert.ok(Groom.encode(Groom.roll(9, 1)) < 2 ** 20, "a drawn look wears no outfit");
  assert.ok(Groom.encode(look) < 2 ** 40, "under build::LOOK_MAX");
});

test("grown hair stays only while it hangs from the head", () => {
  const tpl = Groom.template({ hair: "ponytail" }, cells(body()), []);
  const whole = Groom.fit(tpl, body(), ORIGINS, []).hair.voxels.size;
  assert.ok(whole > 40, `a ponytail grows (${whole})`);
  assert.equal(Groom.fit(tpl, body(() => false), ORIGINS, []).hair, null, "no head, no hair");
  // the back of the head cut away: the tail tied there goes with it
  const cut = Groom.fit(tpl, body((x, y, z) => z > -2), ORIGINS, []).hair;
  assert.ok(!cut || cut.voxels.size < whole / 2, `the tail falls with the scalp (${cut && cut.voxels.size} of ${whole})`);
});
