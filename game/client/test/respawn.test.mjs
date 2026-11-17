// Stage 3E: a new clone after a kill. The ask (once per death, after the
// delay, never while the player is locked), the place, the line, the
// arrival note, the corpse lying at rest as a piece, the dead clone's items
// placed by the server, and its paint going with the corpse.
import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

load(["movement.js", "mat.js", "rig.js", "ik.js", "motion.js", "attack.js", "cut.js", "rack.js", "pieces.js", "paint.js", "respawn.js"]);
const { Respawn, Pieces, Paint, Cut } = window;

const at = (s, o) => Respawn.step(s, { cloneDead: true, playerLocked: false, connected: true, delayMs: 3000, ...o });

test("asks once per death, after the delay", () => {
  const s = Respawn.create();
  assert.equal(Respawn.step(s, { cloneDead: false, playerLocked: false, connected: true, now: 0, delayMs: 3000 }), false);
  assert.equal(at(s, { now: 1000 }), false); // (seen dead now)
  assert.equal(at(s, { now: 3999 }), false);
  assert.equal(at(s, { now: 4000 }), true);
  for (const now of [4001, 9000, 60000]) assert.equal(at(s, { now }), false, `${now}`);
  // alive again (arrived), then dead again: a new ask after a new delay
  assert.equal(Respawn.arrived(s, 61000), true);
  assert.equal(s.arrivedAt, 61000);
  assert.equal(Respawn.step(s, { cloneDead: false, playerLocked: false, connected: true, now: 62000, delayMs: 3000 }), false);
  assert.equal(at(s, { now: 70000 }), false);
  assert.equal(at(s, { now: 73000 }), true);
});

test("not while the player is dead or the socket is down; a refusal asks again later", () => {
  const s = Respawn.create();
  assert.equal(at(s, { now: 0 }), false);
  assert.equal(at(s, { now: 5000, playerLocked: true }), false);
  assert.equal(at(s, { now: 6000, connected: false }), false);
  assert.equal(at(s, { now: 7000 }), true);
  Respawn.refused(s, 7100);
  assert.equal(at(s, { now: 9000 }), false);
  assert.equal(at(s, { now: 10100 }), true);
  // a clone alive again that was not asked for (R) is no arrival
  const r = Respawn.create();
  assert.equal(Respawn.arrived(r, 0), false);
  assert.equal(r.arrivedAt, null);
});

test("the new clone stands at home, or on the far side when the player is there", () => {
  assert.deepEqual(Respawn.place([3, 0, -2]), { pos: [0, 0, 4], yaw: 0 });
  assert.deepEqual(Respawn.place(null), { pos: [0, 0, 4], yaw: 0 });
  assert.deepEqual(Respawn.place([0.5, 0, 3]), { pos: [0, 0, -4], yaw: Math.PI });
});

test("the line names the place and the dead clone's pose as a strike would", () => {
  const pose = { pos: [1.5, 0.2, 2.5], yaw: 0.7, pitch: -1.5, roll: 0, angles: { lift: 0.04 } };
  const line = Respawn.line({ pos: [0, 0, -4], yaw: Math.PI }, pose);
  const words = line.split(" ");
  assert.equal(words[0], "spawn");
  assert.deepEqual(words.slice(1, 4), ["0", "-4000", "3142"]);
  assert.deepEqual(words.slice(4), Cut.poseWords(pose).map(String));
  assert.equal(words.length, 4 + 7 + 35);
  assert.deepEqual(words.slice(4, 11), ["1500", "200", "2500", "700", "40", "-1500", "0"]);
});

test("the arrival note names what the new clone carries", () => {
  const holds = new Map([["2:1", { item: 11, weapon: "broadsword" }], ["2:0", { item: 12, weapon: "round-shield" }]]);
  assert.equal(Respawn.note(holds, 2), "new clone: broadsword + round shield");
  const both = new Map([["2:1", { item: 13, weapon: "spear" }], ["2:0", { item: 13, weapon: "spear" }]]);
  assert.equal(Respawn.note(both, 2), "new clone: spear");
  assert.equal(Respawn.note(new Map(), 2), "new clone: nothing");
});

const entry = (over = {}) => ({
  kind: 1, origin: 2, bornMs: 1000, item: null, rested: 0,
  at: [0, 0, 0, 0, 0, 0, 10000], vel: [0, 0, 0, 0, 0, 0], frozen: [], ...over,
});

test("a corpse new in play lies at rest where it fell, never moved by a step", () => {
  const state = Pieces.create();
  Pieces.sync(state, new Map(), 0); // (connected)
  Pieces.sync(state, new Map([[1005, entry({ kind: Pieces.BODY, rested: 1 })]]), 10);
  const rec = state.pieces.get(1005);
  assert.equal(rec.loaded, true);
  Pieces.setShape(rec, [0, 0.1, 0, 0.5, 0.1, 0, 1, 0.1, 0], 0.01);
  Pieces.step(state, 0.016, { gravity: 27.5, now: 20 });
  assert.equal(rec.sim.asleep, true);
  assert.deepEqual(rec.at, [0, 0, 0, 0, 0, 0, 1]);
  assert.deepEqual(Pieces.reports(state), []);
});

test("an item the server laid beside a corpse falls from there at once", () => {
  const state = Pieces.create();
  Pieces.sync(state, new Map(), 0);
  Pieces.sync(state, new Map([[1006, entry({ kind: Pieces.ITEM, item: "broadsword", at: [1500, 600, 2500, 0, 0, 5736, 8192] })]]), 10);
  const rec = state.pieces.get(1006);
  assert.equal(rec.placed, true);
  assert.equal(rec.go, true);
  assert.deepEqual(rec.at.slice(0, 3), [1.5, 0.6, 2.5]);
  // one a strike dropped (at the origin) still waits to be placed
  Pieces.sync(state, new Map([[1006, entry({ kind: 2, at: [1500, 600, 2500, 0, 0, 5736, 8192] })], [1007, entry({ kind: 2 })]]), 20);
  assert.equal(state.pieces.get(1007).placed, false);
});

test("the dead clone's paint goes with its corpse", () => {
  const p = Paint.create();
  Paint.load(p, [{ kind: "body", body: 2, part: 2, x: 1, y: 2, z: 3, s: 3 }, { kind: "body", body: 1, part: 2, x: 1, y: 2, z: 3, s: 1 }]);
  const k = Paint.key(2, 1, 2, 3);
  Paint.moveBody(p, 2, 1005);
  assert.equal(Paint.bodyLevel(p, 2, k), 0);
  assert.equal(Paint.bodyLevel(p, 1005, k), 3);
  assert.equal(Paint.bodyLevel(p, 1, k), 1, "the player's own stays");
});

// Two pages on one stream of `death` frames: the one that asked for the
// spawn and one that did not (an old tab). Each keeps its own Respawn
// state and its own Blood (the dead clone bleeding from two wounds); a
// page's reset is what main.js's death handler does: Respawn.remade, then
// Respawn.reborn for the place, Blood.dropBody and Respawn.forgetHeld.
function page(asks) {
  const s = Respawn.create(), blood = window.Blood.create({ seed: 1 });
  const dead = new Map([[2, { cause: "x" }]]), wound = (seq) => ({ body: 2, seq, part: 1, cell: [0, seq, 0], out: [0, 0, 1000], size: 12, cls: 2, atMs: 100 * seq });
  window.Blood.wounds(blood, new Map(), 0);
  window.Blood.wounds(blood, new Map([["2:1", wound(1)], ["2:2", wound(2)]]), 1000);
  const waiting = { wounds: new Map([["2:1", wound(1)], ["1:1", { ...wound(1), body: 1 }]]), breaks: [{ body: 2, part: 3 }, { body: 1, part: 4 }] };
  const p = { s, blood, waiting, deaths: dead, live: true, reborn: null };
  at(s, { now: 0 });
  if (asks) {
    at(s, { now: 3000 });
    s.place = Respawn.place([0, 0, -4]);
  }
  return p;
}
function deathFrame(p, deaths, now, playerPos) {
  if (Respawn.remade(p.deaths, deaths, p.live)) {
    p.reborn = Respawn.reborn(p.s, now, playerPos);
    window.Blood.dropBody(p.blood, 2);
    Respawn.forgetHeld(p.waiting, 2);
  }
  p.deaths = deaths;
  p.live = true;
}
const fresh = (p) => ({
  place: p.reborn, asked: p.s.asked, wounds: [...p.blood.wounds.keys()],
  held: [...p.waiting.wounds.keys()], breaks: p.waiting.breaks.map((b) => b.body),
});

test("every page resets the new clone from the frames, whoever asked for it", () => {
  load(["blood.js"]);
  const asker = page(true), other = page(false);
  for (const p of [asker, other]) deathFrame(p, new Map(), 5000, [0, 0, -4]);
  assert.deepEqual(fresh(asker), fresh(other));
  assert.deepEqual(fresh(asker), { place: { pos: [0, 0, 4], yaw: 0 }, asked: false, wounds: [], held: ["1:1"], breaks: [1] });
  assert.equal(asker.s.arrivedAt, 5000); // (the note: the asker's only)
  // a later frame with the clone still alive changes nothing
  for (const p of [asker, other]) { p.reborn = null; deathFrame(p, new Map(), 6000, [0, 0, -4]); }
  assert.deepEqual(fresh(asker), fresh(other));
  assert.equal(asker.reborn, null);
});

test("R: the page that sent it and one that did not reset alike; a connect's first frame resets nothing", () => {
  load(["blood.js"]);
  const sender = page(false), other = page(false);
  Object.assign(sender.s, Respawn.create(), { reset: true }); // (resetHere)
  // (the player stands near the clone's home: R's clone is at home all the same)
  for (const p of [sender, other]) deathFrame(p, new Map(), 5000, [0, 0, 3]);
  assert.deepEqual(sender.reborn, { pos: [0, 0, 4], yaw: 0 });
  assert.deepEqual(fresh(sender).wounds, []);
  assert.deepEqual(fresh(other).wounds, []);
  assert.equal(sender.s.reset, false);
  // a connect's first death frame (not live): the clone alive in it is not a remake
  const fresh2 = page(false);
  fresh2.live = false;
  deathFrame(fresh2, new Map(), 5000, [0, 0, -4]);
  assert.equal(fresh2.reborn, null);
  assert.equal(fresh2.blood.wounds.size, 2);
});

// Stage 3E: which enemy a page's strikes are aimed at. A page counts the
// clone's corpses only while the clone is alive in its own frames, so one
// that has the new corpse's record but not yet the death row's going still
// aims at the dead one (and its strike is refused, not landed on the new
// clone); every strike line carries the count as its last tail.
test("a page aims at the enemy it has seen made, and says so on each strike", () => {
  const corpse = (id) => [id, { kind: Pieces.BODY, origin: 2 }];
  const piece = (id) => [id, { kind: 1, origin: 2 }];
  let e = Respawn.enemy(0, new Map([piece(1001)]), false);
  assert.equal(e, 0);
  // the first corpse's record, the death row not yet gone: still 0
  const one = new Map([piece(1001), corpse(1002)]);
  e = Respawn.enemy(e, one, true);
  assert.equal(e, 0);
  assert.equal(Respawn.tail("strike 1 broadsword heavy cut 0 0 1", e), "strike 1 broadsword heavy cut 0 0 1 e 0");
  // its death row gone: 1; three spawns count 1, 2, 3
  e = Respawn.enemy(e, one, false);
  assert.equal(e, 1);
  e = Respawn.enemy(e, new Map([...one, corpse(1003), corpse(1004)]), false);
  assert.equal(e, 3);
  // R: no corpse left
  assert.equal(Respawn.enemy(e, new Map(), false), 0);
  // the refusal is quiet (a race the player cannot help)
  load(["mortal.js"]);
  assert.equal(window.Mortal.quietRefusal("strike: aimed at enemy 2; enemy 3 stands now"), true);
});
