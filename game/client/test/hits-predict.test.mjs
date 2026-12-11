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
  const order = ["Skin", "Fat", "Muscle", "Bone", "Nerve", "Brain", "Heart", "Lung", "Gut", "Armor", "EyeLeft", "EyeRight", "Artery", "Stomach", "Intestine", "Liver", "Spleen"];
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

test("the cautious rule: what may be taken, and why not", () => {
  const layer = layerOf([SKIN, FAT, MUSCLE, MUSCLE, MUSCLE, MUSCLE]);
  const g = (o) => ({ momentum: 1000, min: 2, ...K, ...o });
  assert.equal(Hits.predictable(layer, g()).take.length, 6, "a strong blow: the whole layer");
  // light sword (88 units) at twice: 44 >= 2 × need[n] while n <= ...
  const light = Hits.predictable(layer, g({ momentum: 88 }));
  const need = Hits.needs(layer, K);
  assert.equal(light.take.length, need.filter((n) => 88 >= 2 * n).length);
  assert.ok(light.take.length < 6 && light.take.length > 0);
  assert.equal(Hits.predictable(layer, g({ momentum: 30 })).why, "momentum");
  assert.equal(Hits.predictable(layer, g({ blunt: true })).why, "blunt");
  assert.equal(Hits.predictable(layer, g({ flat: true })).why, "flat");
  assert.equal(Hits.predictable(layer, g({ solidNear: true })).why, "weapon near");
  assert.equal(Hits.predictable(layer, g({ guarded: true })).why, "guard");
  assert.equal(Hits.predictable([], g()).why, "no flesh");
  // armour near the third voxel: the two before it only; near the first: none
  assert.equal(Hits.predictable(layer, g({ covered: (v) => v.z >= 2 })).take.length, 2);
  assert.equal(Hits.predictable(layer, g({ covered: () => true })).why, "armour");
});

test("only a hard piece right over the entry keeps a prediction off; cloth, padding, leather and near pieces do not", () => {
  const MAT = ["steel", "iron", "wood", "leather", "padding", "obsidian", "stone", "mail", "cloth"];
  const rs = fs.readFileSync(path.join(here, "../../src/items.rs"), "utf8");
  assert.ok(rs.includes(`MATERIALS: [&str; 9] = [${MAT.map((m) => `"${m}"`).join(", ")}]`), "items.rs MATERIALS order");
  assert.deepEqual([...Hits.HARD].map((i) => MAT[i]).sort(), ["iron", "mail", "obsidian", "steel", "stone", "wood"]);
  const v = vox(0, SKIN), at = (dx, dy, dz) => Voxels.key(3, 1 + dx, 2 + dy, dz);
  assert.equal(Hits.hardOver(new Set([at(0, 0, 0)]), v), true); // on its cell
  assert.equal(Hits.hardOver(new Set([at(0, 0, -1)]), v), true); // on a face
  assert.equal(Hits.hardOver(new Set([at(0, -1, 0)]), v), true);
  assert.equal(Hits.hardOver(new Set([at(0, 0, -2)]), v), false); // two cells off: near, not over
  assert.equal(Hits.hardOver(new Set([at(1, 1, 0)]), v), false); // an edge's neighbour, not a face's
  assert.equal(Hits.hardOver(new Set(), v), false);
  assert.equal(Hits.hardOver(null, v), false);
  // flesh a near piece made "armour" (slice 2's feel) still counts as flesh first
  assert.equal(Hits.fleshFirst({ kind: "flesh", voxel: v }), true);
  assert.equal(Hits.fleshFirst({ kind: "armour", voxel: v }), true);
  assert.equal(Hits.fleshFirst({ kind: "armour", voxel: vox(0, Hits.ARMOR) }), false);
  assert.equal(Hits.fleshFirst({ kind: "bone", voxel: vox(0, BONE) }), false);
  // the rule with a hard piece over the first voxel: none; over the third: two
  const layer = layerOf([SKIN, FAT, MUSCLE, MUSCLE]), g = { momentum: 1000, min: 2, ...K };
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
  assert.equal(Hits.predictable(s.layer, { momentum: 1000, min: 2, ...K, covered: () => true }).take.length, 0);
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
