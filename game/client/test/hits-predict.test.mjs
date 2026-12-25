// Instant hits, slice 3 (hits.js): the predicted surface cut and its
// correction. The cautious rule (Hits.predictable), the momentum flesh needs
// (the server's tissue rows), and the book: a prediction hides voxels from
// the mesh only, never changes the page's voxel set, and goes back at once
// when the server says otherwise (refused, parried, armour, a voxel not
// taken) or after REVEAL_AFTER_MS with nothing to settle it.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { load } from "./load.mjs";

load(["voxels.js", "weapons.js", "bout.js", "cut.js", "hits.js"]);
const { Hits, Cut, Voxels } = window;
const here = path.dirname(fileURLToPath(import.meta.url));

const SKIN = 0, FAT = 1, MUSCLE = 2, BONE = 3;
const vox = (z, tissue) => ({ part: 3, x: 1, y: 2, z, tissue, state: 0, mark: 0 });
const layerOf = (tissues) => tissues.map((t, i) => ({ index: i, voxel: vox(i, t) }));
const K = { cutCost: 60, floor: 8 };

test("the flesh rows are the server's (game/src/arms.rs MATERIALS)", () => {
  const rs = fs.readFileSync(path.join(here, "../../src/arms.rs"), "utf8");
  const block = rs.slice(rs.indexOf("const MATERIALS"), rs.indexOf("];", rs.indexOf("const MATERIALS")));
  const rows = [...block.matchAll(/\(Tissue::(\w+), material\((\d+), (\d+),/g)].map((m) => [m[1], Number(m[2]), Number(m[3])]);
  const order = ["Skin", "Fat", "Muscle", "Bone", "Nerve", "Brain", "Heart", "Lung", "Gut", "Armor", "EyeLeft", "EyeRight", "Artery", "Stomach", "Intestine", "Liver", "Spleen", "Tendon", "Sense"];
  assert.equal(rows.length, order.length);
  for (const [name, y, f] of rows) {
    const i = order.indexOf(name), row = Hits.FLESH[i];
    if (name === "Bone" || name === "Armor") assert.equal(row, null, name);
    else assert.deepEqual(row, [y, f], name);
  }
});

test("what flesh needs: each voxel's threshold over what the ones before cost", () => {
  // skin (20, cost 2.4), fat (25, 2.7), muscle (35, 3.6)
  const need = Hits.needs(layerOf([SKIN, FAT, MUSCLE, MUSCLE, BONE, SKIN]), K);
  assert.equal(need.length, 4, "up to the bone");
  assert.equal(need[0], 20);
  assert.ok(Math.abs(need[1] - (2.4 + 25)) < 1e-9);
  assert.ok(Math.abs(need[2] - (2.4 + 2.7 + 35)) < 1e-9);
  assert.ok(Math.abs(need[3] - (2.4 + 2.7 + 3.6 + 35)) < 1e-9);
  // the floor counts where it is above the threshold
  assert.equal(Hits.needs(layerOf([SKIN]), { cutCost: 60, floor: 30 })[0], 30);
});

test("the cautious rule: a share of the depth the guess cuts, at least one, none under one", () => {
  const layer = layerOf([SKIN, FAT, MUSCLE, MUSCLE, MUSCLE, MUSCLE]);
  const g = (o) => ({ momentum: 1000, depthPm: 500, ...K, ...o });
  // needs: 20, 27.4, 40.1, 43.7, 47.3, 50.9
  const strong = Hits.predictable(layer, g());
  assert.equal(strong.depth, 6);
  assert.equal(strong.take.length, 3, "half the depth");
  assert.equal(Hits.predictable(layer, g({ depthPm: 1000 })).take.length, 6);
  assert.equal(Hits.predictable(layer, g({ momentum: 42 })).depth, 3);
  assert.equal(Hits.predictable(layer, g({ momentum: 42 })).take.length, 1, "half of three, rounded down");
  assert.equal(Hits.predictable(layer, g({ momentum: 21 })).take.length, 1, "at least one");
  assert.equal(Hits.predictable(layer, g({ momentum: 42, depthPm: 0 })).take.length, 1);
  assert.equal(Hits.predictable(layer, g({ momentum: 19 })).why, "momentum", "none under one voxel");
  assert.equal(Hits.predictable(layer, g({ blunt: true })).why, "blunt");
  assert.equal(Hits.predictable(layer, g({ flat: true })).why, "flat");
  assert.equal(Hits.predictable(layer, g({ solidNear: true })).why, "weapon near");
  assert.equal(Hits.predictable(layer, g({ guarded: true })).why, "guard");
  assert.equal(Hits.predictable([], g()).why, "no flesh");
  // a hard piece over the third voxel: the depth ends before it
  assert.equal(Hits.predictable(layer, g({ covered: (v) => v.z >= 2 })).depth, 2);
  assert.equal(Hits.predictable(layer, g({ covered: (v) => v.z >= 2, depthPm: 1000 })).take.length, 2);
  assert.equal(Hits.predictable(layer, g({ covered: () => true })).why, "armour");
});

test("a point's need: the yield at the zone's pierce_pm, the cost at strike.pierce_cost", () => {
  const P = { ...K, point: true, pierce: 590, pierceCost: 500 };
  const need = Hits.needs(layerOf([SKIN, FAT]), P);
  assert.ok(Math.abs(need[0] - 20 * 0.59) < 1e-9);
  assert.ok(Math.abs(need[1] - ((40 * 60 * 500 / 1000 * 590 / 1000) / 1000 + 25 * 0.59)) < 1e-9);
  // the floor still counts
  assert.equal(Hits.needs(layerOf([SKIN]), { ...P, floor: 30 })[0], 30);
  // a point goes deeper than an edge on the same momentum
  const layer = layerOf([SKIN, FAT, MUSCLE, MUSCLE, MUSCLE, MUSCLE]);
  assert.ok(Hits.predictable(layer, { momentum: 30, depthPm: 1000, ...P }).depth > Hits.predictable(layer, { momentum: 30, depthPm: 1000, ...K }).depth);
});

test("the item materials are the server's (game/src/arms.rs ITEM_MATERIALS)", () => {
  const rs = fs.readFileSync(path.join(here, "../../src/arms.rs"), "utf8");
  const block = rs.slice(rs.indexOf("const ITEM_MATERIALS"), rs.indexOf("];", rs.indexOf("const ITEM_MATERIALS")));
  const rows = [...block.matchAll(/\("([\w-]+)", item_material\(([-\d_, ]+)\)\)/g)].map((m) => [m[1], m[2].split(",").map((x) => Number(x.trim().replace("_", "")))]);
  const MAT = ["steel", "iron", "wood", "leather", "padding", "obsidian", "stone", "mail", "cloth", "ceramic", "aramid", "bronze", "scale", "fur", "straw", "polymer", "glass", "brass", "high-steel", "star-iron", "mithril", "adamantine", "sawatsa"];
  assert.deepEqual(rows.map((r) => r[0]), MAT);
  // item_material(density, shear_y, shear_f, impact_y, impact_f, absorb_pm, keen_pm, shatter_pm, point_pm, spread_pm)
  for (const [i, [, a]] of rows.entries()) assert.deepEqual(Hits.ITEM[i], [a[1], a[2], a[5], a[8]], MAT[i]);
});

test("through soft armour over the entry: passed at its yield and paid for, or the blade turned", () => {
  const CLOTH = 8, PADDING = 4, k = { cutCost: 60, edgePm: 5500, pierce: 1000, pierceCost: 500 };
  // an edge: cloth yields at 25 × 5.5 = 137.5 units, costs 45 × 60 × 5500 / 10^6
  // (deeper cuts, slice 3) short of the yield but at armour.soft_slip_pm
  // (350) of it, 48.125, an edge slips through, keeping
  // armour.soft_keep_pm (400) of what is left; under that it is turned
  assert.deepEqual(Hits.throughSoft([CLOTH], 40, k), { m: 0, turned: true });
  const slip = Hits.throughSoft([CLOTH], 100, k);
  assert.equal(slip.turned, false);
  assert.ok(Math.abs(slip.m - (100 - 14.85) * 0.4) < 1e-9);
  assert.deepEqual(Hits.throughSoft([CLOTH], 100, { ...k, softSlip: 1000 }), { m: 0, turned: true });
  // a layer of one slipped and one passed keeps their mean
  const mixed = Hits.throughSoft([CLOTH, 4], 100, k);
  assert.ok(Math.abs(mixed.m - (100 - (14.85 + 9.24) / 2) * 1400 / 2000) < 1e-9);
  const e = Hits.throughSoft([CLOTH], 200, k);
  assert.equal(e.turned, false);
  assert.ok(Math.abs(e.m - (200 - 14.85)) < 1e-9);
  // a point: cloth yields at 25 × 600 / 1000 = 15, costs 45 × 60 × 500 / 1000 / 1000
  const p = Hits.throughSoft([CLOTH], 100, { ...k, armourPoint: true });
  assert.ok(Math.abs(p.m - (100 - 1.35)) < 1e-9);
  assert.equal(Hits.throughSoft([CLOTH], 14, { ...k, armourPoint: true }).turned, true);
  // the layer pays its voxels' mean cost
  const two = Hits.throughSoft([CLOTH, PADDING], 100, { ...k, armourPoint: true });
  assert.ok(Math.abs(two.m - (100 - (1.35 + 0.84) / 2)) < 1e-9);
  assert.deepEqual(Hits.throughSoft([], 50, k), { m: 50, turned: false });
  // in the rule: turned, none; passed, the depth on what is left
  const layer = layerOf([SKIN, FAT, MUSCLE, MUSCLE]), soft = () => [CLOTH];
  assert.equal(Hits.predictable(layer, { momentum: 40, depthPm: 1000, ...K, ...k, soft }).why, "soft armour");
  // (slice 3) slipped through: less deep than on bare flesh
  const slipped = Hits.predictable(layer, { momentum: 100, depthPm: 1000, ...K, ...k, soft });
  const bare = Hits.predictable(layer, { momentum: 100, depthPm: 1000, ...K, ...k });
  assert.ok(slipped.why === null && slipped.depth >= 1 && slipped.depth < bare.depth, `${slipped.depth} ${bare.depth}`);
  assert.equal(Hits.predictable(layer, { momentum: 160, depthPm: 1000, ...K, ...k, soft }).depth, 4);
  assert.equal(Hits.predictable(layer, { momentum: 160 + 14.85 - 147, depthPm: 1000, ...K, ...k, soft }).why, "soft armour");
  // softOver: the soft cells on the voxel or a face of it
  const v = vox(0, SKIN), cells = new Map([[Voxels.key(3, 1, 2, -1), CLOTH], [Voxels.key(3, 1, 2, -3), PADDING]]);
  assert.deepEqual(Hits.softOver(cells, v), [CLOTH]);
  assert.deepEqual(Hits.softOver(new Map(), v), []);
});

test("only a hard piece right over the entry keeps a prediction off; cloth, padding, leather and near pieces do not", () => {
  const MAT = ["steel", "iron", "wood", "leather", "padding", "obsidian", "stone", "mail", "cloth", "ceramic", "aramid", "bronze", "scale", "fur", "straw", "polymer", "glass", "brass", "high-steel", "star-iron", "mithril", "adamantine", "sawatsa"];
  const rs = fs.readFileSync(path.join(here, "../../src/items.rs"), "utf8");
  assert.ok(rs.replace(/\s+/g, " ").includes(`MATERIALS: [&str; 23] = [ ${MAT.map((m) => `"${m}"`).join(", ")}, ]`), "items.rs MATERIALS order");
  assert.deepEqual([...Hits.HARD].map((i) => MAT[i]).sort(), ["adamantine", "brass", "bronze", "ceramic", "glass", "high-steel", "iron", "mail", "mithril", "obsidian", "sawatsa", "scale", "star-iron", "steel", "stone", "wood"]);
  const v = vox(0, SKIN), at = (dx, dy, dz) => Voxels.key(3, 1 + dx, 2 + dy, dz);
  assert.equal(Hits.hardOver(new Set([at(0, 0, 0)]), v), true); // on its cell
  assert.equal(Hits.hardOver(new Set([at(0, 0, -1)]), v), true); // on a face
  assert.equal(Hits.hardOver(new Set([at(0, -1, 0)]), v), true);
  assert.equal(Hits.hardOver(new Set([at(0, 0, -2)]), v), false); // two cells off: near, not over
  assert.equal(Hits.hardOver(new Set([at(1, 1, 0)]), v), false); // an edge's neighbour, not a face's
  assert.equal(Hits.hardOver(new Set(), v), false);
  assert.equal(Hits.hardOver(null, v), false);
  // with its body known: out from its open faces, up to three cells (over
  // a wound's floor), never through its body to the side
  const floor = vox(2, MUSCLE), body = new Set();
  for (let x = -3; x <= 5; x++) for (let y = -2; y <= 6; y++) for (let z = 0; z <= 6; z++) if (!(x === 1 && y === 2 && z < 2)) body.add(Voxels.key(3, x, y, z));
  const occupied = (k) => body.has(k);
  assert.equal(Hits.hardOver(new Set([at(0, 0, -1)]), floor, occupied), true, "two cells out over the wound");
  assert.equal(Hits.hardOver(new Set([at(0, 0, -2)]), floor, occupied), false, "four cells out");
  assert.equal(Hits.hardOver(new Set([at(3, 0, 2)]), floor, occupied), false, "to the side, through flesh");
  assert.deepEqual(Hits.softOver(new Map([[at(0, 0, 0), 8]]), floor, occupied), [8]);
  // flesh a near piece made "armour" (slice 2's feel) still counts as flesh first
  assert.equal(Hits.fleshFirst({ kind: "flesh", voxel: v }), true);
  assert.equal(Hits.fleshFirst({ kind: "armour", voxel: v }), true);
  assert.equal(Hits.fleshFirst({ kind: "armour", voxel: vox(0, Hits.ARMOR) }), false);
  assert.equal(Hits.fleshFirst({ kind: "bone", voxel: vox(0, BONE) }), false);
  // the rule with a hard piece over the first voxel: none; over the third: two
  const layer = layerOf([SKIN, FAT, MUSCLE, MUSCLE]), g = { momentum: 1000, depthPm: 1000, ...K };
  assert.equal(Hits.predictable(layer, { ...g, covered: (x) => Hits.hardOver(new Set([at(0, 0, -1)]), x) }).why, "armour");
  assert.equal(Hits.predictable(layer, { ...g, covered: (x) => Hits.hardOver(new Set([at(0, 0, 3)]), x) }).take.length, 2);
  assert.equal(Hits.predictable(layer, { ...g, covered: (x) => Hits.hardOver(new Set([at(0, 0, -2)]), x) }).take.length, 4); // a cell between: near only
});

test("a spear's head swung strikes blunt; thrust, it pierces", () => {
  const head = (contact) => ({ contact });
  assert.equal(Hits.strikesBlunt(head("piercing"), "edge"), true);
  assert.equal(Hits.strikesBlunt(head("piercing"), "point"), false);
  assert.equal(Hits.strikesBlunt(head("edged"), "edge"), false);
  assert.equal(Hits.strikesBlunt(head("edged"), "point"), false);
  assert.equal(Hits.strikesBlunt(head("blunt"), "edge"), true);
  assert.equal(Hits.strikesBlunt(null, "edge"), false);
  assert.equal(Hits.strikesBlunt(null, "blunt"), true);
});

test("only what the cutting zones meet: a voxel the haft meets first ends the run", () => {
  const layer = layerOf([SKIN, FAT, MUSCLE, MUSCLE]).map((e, i) => ({ ...e, index: 10 + i }));
  const spear = [{ contact: "blunt" }, { contact: "piercing" }];
  assert.deepEqual(Hits.bladeOnly(layer, spear, (i) => (i === 1 ? [10, 11, 13] : [12])).map((e) => e.index), [10, 11]);
  assert.equal(Hits.bladeOnly(layer, spear, (i) => (i === 1 ? [] : [10, 11, 12, 13])).length, 0);
  // one zone, or no blunt one: the layer as it is
  assert.equal(Hits.bladeOnly(layer, [{ contact: "edged" }], () => []).length, 4);
  assert.equal(Hits.bladeOnly(layer, [{ contact: "edged" }, { contact: "piercing" }], () => []).length, 4);
  assert.equal(Hits.bladeOnly(layer, undefined, () => []).length, 4);
});

test("a weapon or shield within reach of the path, and a blade landing flat", () => {
  const row = { length_mm: 800, zones: [{ from_mm: 0, to_mm: 800, contact: "edged", half_thickness_mm: 2 }] };
  // the blade vertical, swept along +x at z = 0
  const samples = [0, 1, 2, 3, 4].map((i) => ({ base: [i * 0.05, 0, 0], tip: [i * 0.05, 0.8, 0] }));
  const solidAt = (z) => ({ base: [0.1, 0.2, z], tip: [0.1, 0.6, z], zones: [{ from: 0, to: 1, half: 0.01 }], hands: 1 });
  assert.equal(Hits.solidNear(samples, [solidAt(0.05)], row, 0.1), true, "5 cm off the path: near");
  assert.equal(Hits.solidNear(samples, [solidAt(0.3)], row, 0.1), false, "30 cm off: not");
  assert.equal(Hits.solidNear(samples, [solidAt(0.05)], row, 0), false, "with no margin it does not touch");
  assert.equal(Hits.solidNear(samples, [], row, 0.1), false);
  // the edge facing the travel (+x): the edge leads; facing z: the flat
  assert.equal(Hits.flat(samples, row, [1, 0, 0], 45, 0.9, 0.02), false);
  assert.equal(Hits.flat(samples, row, [0, 0, 1], 45, 0.9, 0.02), true);
  assert.equal(Hits.flat(samples, row, null, 45, 0.9, 0.02), false, "no edge said: the edge leads");
  // a thrust (travel along the blade) never lands flat
  const thrust = [0, 1, 2].map((i) => ({ base: [0, i * 0.05, 0], tip: [0, 0.8 + i * 0.05, 0] }));
  assert.equal(Hits.flat(thrust, row, [0, 0, 1], 45, 0.9, 0.02), false);
  // (deeper cuts, slice 5, as strike.rs's flat_is_judged_where_the_blade_meets)
  // judged where the blade meets: sample k, mm along it; edge-first along
  // +x, then turned to move along +z
  const v = (x, z) => ({ base: [x, 0, z], tip: [x, 0.8, z] }), edge = [1, 0, 0];
  const bent = [v(0, 0), v(0.05, 0), v(0.1, 0), v(0.1, 0.05), v(0.1, 0.1)];
  assert.equal(Hits.flat(bent, row, edge, 45, 0.82, 0.025, 0, 400), false);
  assert.equal(Hits.flat(bent, row, edge, 45, 0.82, 0.025, 2, 400), true);
  assert.equal(Hits.flat(bent, row, edge, 45, 0.82, 0.025, 4, 400), true, "at the end: its way there");
  assert.equal(Hits.flat(bent, row, edge, 45, 0.82, 0.025), Hits.flat(bent, row, edge, 45, 0.82, 0.025, 0, 400));
  // the edge carried as the blade turns (+y to -x: it faces +y)
  const lying = (x, y, z) => ({ base: [x, y, z], tip: [x - 0.8, y, z] });
  assert.equal(Hits.flat([v(0, 0), lying(0, 0, 0), lying(0, 0, 0), lying(0, 0.05, 0)], row, edge, 45, 0.82, 0.025, 2, 400), false);
  assert.equal(Hits.flat([v(0, 0), lying(0, 0, 0), lying(0, 0, 0), lying(0, 0, 0.05)], row, edge, 45, 0.82, 0.025, 2, 400), true);
});

// A body's voxel set and a strike's reveal queue, as the page has them; the
// page's two steps for a held change: a predicted one is shown (hidden from
// the mesh), any other applied to the set (and Hits.applied).
function scene() {
  const set = Voxels.create();
  for (let z = 0; z < 6; z++) Voxels.put(set, 3, 1, 2, z, z < 1 ? SKIN : z < 5 ? MUSCLE : BONE, 0);
  const B = Hits.book(), q = Cut.pending();
  const reveal = (changes, now) => {
    const normal = [];
    for (const c of changes) {
      if (c.predicted) Hits.show(B, c, now);
      else normal.push(c);
    }
    for (const c of normal) if (c.removed) Voxels.remove(set, c.part, c.x, c.y, c.z);
    if (normal.length) Hits.applied(B, 2, normal);
  };
  const layer = [0, 1, 2, 3].map((z) => ({ index: z, voxel: set.voxels.get(Voxels.key(3, 1, 2, z)) }));
  const snapshot = () => JSON.stringify([...set.voxels.entries()]);
  const shown = () => [...Hits.view(B, 2, set).voxels.keys()].map((k) => set.voxels.get(k).z);
  return { set, B, q, reveal, layer, snapshot, shown };
}
const removal = (z) => ({ part: 3, x: 1, y: 2, z, removed: true });

test("a prediction hides the surface from the mesh only; the server's frame keeps what it took and shows the rest at once", () => {
  const s = scene(), before = s.snapshot();
  const pr = Hits.predict(s.B, "1:4", 2, s.layer, s.q, 1000);
  Cut.hold(s.q, pr.changes);
  s.reveal(Cut.flush(s.q), 1000); // (the blade passes them all this frame)
  assert.equal(s.snapshot(), before, "the page's voxels are untouched");
  assert.deepEqual(s.shown(), [4, 5], "the mesh leaves out the four predicted");
  assert.equal(Hits.predictSummary(s.B).gone.median, 0, "gone the frame of the contact");
  // the reply: the server removed 2 (z 0 and 1); its frame comes
  assert.deepEqual(Hits.answered(s.B, "1:4", 2, 1030), []);
  const frame = [removal(0), removal(1)];
  assert.deepEqual(Hits.arrived(s.B, 2, frame, 1040), [2], "z 2 and 3 come back");
  assert.deepEqual(s.shown(), [2, 3, 4, 5], "z 0 and 1 still hidden while the server's changes wait to be revealed");
  s.reveal(frame, 1050); // (the server's own reveal)
  assert.deepEqual(s.shown(), [2, 3, 4, 5]);
  assert.equal(s.B.hidden.size, 0, "nothing hidden once the set has it");
  assert.deepEqual([...s.set.voxels.values()].map((v) => v.z), [2, 3, 4, 5], "removed once, by the server's change");
  const sum = Hits.predictSummary(s.B);
  assert.equal(sum.blows, 1);
  assert.equal(sum.kept, 2);
  assert.equal(sum.backVoxels, 2);
  assert.deepEqual(sum.back, { "not removed": 1 });
});

test("put back at once: a refused blow, a parried blow, a blow armour stopped", () => {
  for (const [what, settle] of [
    ["refused", (B) => Hits.refused(B, "1:7")],
    ["parried", (B) => Hits.answered(B, "1:7", 0, 1040)], // (a parry: nothing removed)
    ["armour", (B) => Hits.answered(B, "1:7", 0, 1040)], // (armour the page did not see: nothing removed)
  ]) {
    const s = scene(), before = s.snapshot();
    const pr = Hits.predict(s.B, "1:7", 2, s.layer.slice(0, 2), s.q, 1000);
    Cut.hold(s.q, pr.changes);
    s.reveal(Cut.flush(s.q), 1000); // (the blade passed them)
    assert.deepEqual(s.shown(), [2, 3, 4, 5], what);
    assert.deepEqual(settle(s.B), [2], `${what}: its mesh is built again`);
    assert.deepEqual(s.shown(), [0, 1, 2, 3, 4, 5], `${what}: every voxel back`);
    assert.equal(s.snapshot(), before, `${what}: the set as it was`);
    assert.equal(s.B.list.length, 0);
    // a predicted change still waiting in the queue goes with it
    const s2 = scene(), pr2 = Hits.predict(s2.B, "1:7", 2, s2.layer, s2.q, 1000);
    Cut.hold(s2.q, pr2.changes);
    settle(s2.B);
    assert.equal(s2.q.held.length, 0, `${what}: none left to reveal`);
  }
  // the gate never predicts where a hard piece is over it (covered) or a guard is up
  const s = scene();
  assert.equal(Hits.predictable(s.layer, { momentum: 1000, depthPm: 500, ...K, covered: () => true }).take.length, 0);
});

test("no reply in time: put back; the server's frame after takes what it took", () => {
  const s = scene();
  const pr = Hits.predict(s.B, "2:1", 2, s.layer.slice(0, 3), s.q, 1000);
  Cut.hold(s.q, pr.changes);
  s.reveal(Cut.flush(s.q), 1016);
  assert.deepEqual(Hits.due(s.B, 1399, Cut.REVEAL_AFTER_MS), []);
  assert.deepEqual(Hits.due(s.B, 1400, Cut.REVEAL_AFTER_MS), [2]);
  assert.deepEqual(s.shown(), [0, 1, 2, 3, 4, 5]);
  assert.deepEqual(Hits.predictSummary(s.B).back, { "no reply": 1 });
  // the late frame: applied as any (no prediction left to settle)
  assert.deepEqual(Hits.arrived(s.B, 2, [removal(0)], 1500), []);
  s.reveal([removal(0)], 1500);
  assert.deepEqual(s.shown(), [1, 2, 3, 4, 5]);
});

test("a frame before the reply that removes something settles it; one with no removal waits", () => {
  const s = scene();
  const pr = Hits.predict(s.B, "2:2", 2, s.layer.slice(0, 2), s.q, 1000);
  Cut.hold(s.q, pr.changes);
  s.reveal(Cut.flush(s.q), 1000);
  assert.deepEqual(Hits.arrived(s.B, 2, [{ part: 3, x: 1, y: 2, z: 3, state: 1, tissue: MUSCLE }], 1010), [], "a crush only, before the reply: not yet");
  assert.equal(s.B.list.length, 1);
  assert.deepEqual(Hits.arrived(s.B, 9, [removal(0)], 1010), [], "another body's: not this one");
  Hits.arrived(s.B, 2, [removal(0), removal(1)], 1020);
  assert.equal(s.B.list.length, 0);
  assert.equal(Hits.predictSummary(s.B).backBlows, 0, "all taken: none put back");
});

test("a body made anew forgets its predictions; the view is the set itself when nothing is hidden", () => {
  const s = scene();
  assert.equal(Hits.view(s.B, 2, s.set), s.set);
  const pr = Hits.predict(s.B, "3:1", 2, s.layer, s.q, 1000);
  Cut.hold(s.q, pr.changes);
  s.reveal(Cut.flush(s.q), 1000);
  Hits.forgetBody(s.B, 2);
  assert.equal(s.B.hidden.size, 0);
  assert.equal(Hits.view(s.B, 2, s.set), s.set);
  assert.equal(Hits.predict(s.B, "3:2", 2, [], s.q, 1000), null, "nothing to take: no prediction");
});

test("deeper cuts, slice 2: an edge's layer goes on past bone, which it pays for and never takes", () => {
  // the bone row is the server's (game/src/arms.rs MATERIALS)
  const rs = fs.readFileSync(path.join(here, "../../src/arms.rs"), "utf8");
  const m = rs.match(/\(Tissue::Bone, material\((\d+), (\d+),/);
  assert.deepEqual(Hits.BONE_ROW, [Number(m[1]), Number(m[2])]);
  // surface: bone ends the layer unless the edge goes around it; a shell always ends it
  const rigid = { voxels: [vox(0, SKIN), vox(1, MUSCLE), vox(2, BONE), vox(3, MUSCLE), vox(4, Hits.ARMOR), vox(5, SKIN)] };
  const met = { kind: "flesh", hits: [0, 1, 2, 3, 4, 5], rigid };
  assert.deepEqual(Hits.surface(met, 10).map((e) => e.index), [0, 1]);
  assert.deepEqual(Hits.surface(met, 10, true).map((e) => e.index), [0, 1, 2, 3]);
  assert.deepEqual(Hits.surface(met, 2, true).map((e) => e.index), [0, 1], "only flesh counts toward the cap");
  assert.deepEqual(Hits.surface(met, 3, true).map((e) => e.index), [0, 1, 2, 3]);
  // the cost at a bone voxel: its cut (130 × 60 / 1000) when sheared, × bone_drag_pm when gone around
  assert.ok(Math.abs(Hits.boneCost(200, K) - 7.8) < 1e-9);
  assert.ok(Math.abs(Hits.boneCost(100, K) - 7.8) < 1e-9);
  assert.ok(Math.abs(Hits.boneCost(100, { ...K, boneDrag: 500 }) - 3.9) < 1e-9);
  assert.ok(Math.abs(Hits.boneCost(200, { ...K, boneDrag: 500 }) - 7.8) < 1e-9, "a bone it shears costs its cut");
  // predictable: skin (20, 2.4), muscle (35, 3.6), bone (drag 7.8), muscle (35)
  const layer = Hits.surface(met, 10, true), g = { momentum: 60, depthPm: 1000, ...K };
  const p = Hits.predictable(layer, g);
  assert.equal(p.depth, 3, "the muscle past the bone: 60 - 2.4 - 3.6 - 7.8 = 46.2 ≥ 35");
  assert.deepEqual(p.take.map((e) => e.index), [0, 1, 3], "never the bone");
  assert.equal(Hits.predictable(layer, { ...g, momentum: 48 }).depth, 2, "48 - 13.8 = 34.2 < 35: stops past the bone");
  assert.equal(Hits.predictable(layer, { ...g, point: true }).depth, 2, "a point stops at bone");
  assert.equal(Hits.predictable(layer, { ...g, boneDrag: 0, momentum: 48 }).depth, 3, "no drag: through");
});
