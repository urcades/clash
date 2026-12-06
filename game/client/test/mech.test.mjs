// Hazards, slice 4: the mechanisms in the browser (Mech): the `mech` frame
// read, poses moved on by the server's rule, the place made so for both
// bodies (a lowered portcullis in the way, an open door not, a body in a
// doorway keeping it open and caught), the lift carrying a body, the
// pressure plate, the turning gears catching a body, a part's matrix, and
// what E offers.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { load } from "./load.mjs";

load(["place.js", "net.js", "mech.js", "mat.js"]);
const { Place, Net, Mech, Mat } = window;
const PLAN = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "../../models/place.txt"), "utf8");
const fresh = () => Place.build(Place.parse(PLAN));
const idx = (b, name) => b.plan.mechs.findIndex((m) => m.name === name);
const use = (b, name) => b.plan.uses.findIndex((u) => u.thing === name);
const body = (id, p) => ({ id, p, hull: 0.4, height: 1.8, stuck: null });
const T = 100000;
const frame = (rows) => Net.decode(`mech\n${rows.map((r) => r.join(" ")).join("\n")}\n`);

test("the mech frame: a row a mechanism; a bad line is passed over", () => {
  const msg = Net.decode("mech\n0 421 700 0 -1 0\n5 -100 -400 0 2500 0\n17 600 785 -300 -1 2\n3 1 2 3\n4 0 0 0 0 9\n");
  assert.equal(msg.type, "mech");
  assert.deepEqual(msg.rows, [
    { mech: 0, from: 421, rate: 700, start: 0, stop: -1, mode: 0 },
    { mech: 5, from: -100, rate: -400, start: 0, stop: 2500, mode: 0 },
    { mech: 17, from: 600, rate: 785, start: -300, stop: -1, mode: 2 },
  ]);
});

test("poses move on as the server's: the wheel and its gears, a lever's window, a fall, a swing", () => {
  const b = fresh(), m = Mech.make(b);
  const w = idx(b, "mill-wheel"), g = idx(b, "mill-gear"), pin = idx(b, "mill-pinion"), gate = idx(b, "sluice-gate");
  // (no frame yet: the wheel turns at mech.wheel_mrad_s)
  assert.ok(Math.abs(Mech.pose(m, w, 2000) - Mech.pose(m, w, 1000) - 700) < 1e-6);
  Mech.set(m, frame([[w, 421, 700, 0, 3000, 0], [gate, 0, -400, 0, -1, 0]]), T);
  assert.equal(Mech.pose(m, w, T), 421);
  assert.ok(Math.abs(Mech.pose(m, w, T + 1000) - 1121) < 1e-6);
  assert.ok(Math.abs(Mech.pose(m, w, T + 9000) - (421 + 2100)) < 1e-6, "stops at its stop");
  assert.ok(Math.abs(Mech.pose(m, g, T + 1000) - 1121) < 1e-6);
  assert.ok(Math.abs(Mech.pose(m, pin, T + 1000) + 1121 * 2.4) < 1e-6, "the pinion the other way, faster");
  assert.ok(Mech.moving(m, pin, T + 1000) && !Mech.moving(m, pin, T + 4000));
  assert.equal(Mech.pose(m, gate, T + 10000), -2300, "a slide stops at its end");
  assert.ok(!Mech.moving(m, gate, T + 10000));
  // a fall: ½gt², to its lo
  const pc = idx(b, "portcullis");
  Mech.set(m, frame([[pc, 0, 0, 0, -1, 1]]), T);
  assert.ok(Math.abs(Mech.pose(m, pc, T + 200) + 0.5 * 9810 * 0.04) < 1e-6);
  assert.equal(Mech.pose(m, pc, T + 2000), -2200);
  // a swing: out at a quarter, dying away
  const ch = idx(b, "chandelier");
  Mech.set(m, frame([[ch, 250, 0, 0, -1, 2]]), T);
  const len = b.plan.mechs[ch].pivot[1] - m.middle[ch][1], quarter = (Math.PI / 2) * Math.sqrt(len / 9810) * 1000;
  const a = Mech.pose(m, ch, T + quarter);
  assert.ok(a > 200 && a <= 250, `${a}`);
  assert.ok(Mech.moving(m, ch, T + quarter) && !Mech.moving(m, ch, T + 60000));
});

test("a lowered portcullis is in the way; raised, it is not", () => {
  const b = fresh(), m = Mech.make(b), pc = idx(b, "portcullis");
  Place.use(b);
  const under = [-7.0, 0, -14.3];
  assert.ok(!Place.hits(b, under, 1.8, 0.4), "raised: walk under it");
  Mech.set(m, frame([[pc, 0, -300, 0, -1, 0]]), T);
  Mech.step(m, T + 10000, []);
  assert.ok(Place.hits(b, under, 1.8, 0.4), "down: in the way");
  Mech.set(m, frame([[pc, -2200, 300, 0, -1, 0]]), T + 10000);
  const r = Mech.step(m, T + 20000, []);
  assert.ok(!Place.hits(b, under, 1.8, 0.4), "up again");
  assert.ok(r.changed.includes(pc));
});

test("a falling portcullis catches the body under it; the plate is stepped on once", () => {
  const b = fresh(), m = Mech.make(b), pc = idx(b, "portcullis");
  Mech.set(m, frame([[pc, 0, 0, 0, -1, 1]]), T);
  const you = body(1, [-7.0, 0, -14.3]);
  const r = Mech.step(m, T + 450, [you]);
  assert.equal(r.caught.length, 1, JSON.stringify(r.caught));
  assert.equal(r.caught[0].mech, pc);
  assert.equal(r.caught[0].what, 0);
  assert.equal(Mech.step(m, T + 500, [you]).caught.length, 0, "not again within a step");
  // the plate
  const me = body(2, [-7.0, 0, -12.3]);
  assert.deepEqual(Mech.step(m, T + 600, [me]).plates, [{ body: 2, pos: [-7000, 0, -12300] }]);
  assert.deepEqual(Mech.step(m, T + 700, [me]).plates, [], "once");
  me.p[2] = -10.5;
  Mech.step(m, T + 800, [me]);
  me.p[2] = -12.3;
  assert.equal(Mech.step(m, T + 900, [me]).plates.length, 1, "again once off and on");
});

test("a door: open, out of the way; shut, in it; shutting on a body, kept open and the body caught", () => {
  const b = fresh(), m = Mech.make(b), d = idx(b, "door-mill");
  const doorway = [-20.3, 0, 14.15];
  assert.ok(!Place.hits(b, doorway, 1.8, 0.4), "open at the start");
  Mech.set(m, frame([[d, 1571, -2500, 0, -1, 0]]), T);
  let r = Mech.step(m, T + 2000, []);
  assert.ok(Place.hits(b, doorway, 1.8, 0.4), "shut");
  assert.ok(r.touched.length > 0, "the clone's map told");
  Mech.set(m, frame([[d, 0, 2500, 0, -1, 0]]), T + 2000);
  Mech.step(m, T + 4000, []);
  assert.ok(!Place.hits(b, doorway, 1.8, 0.4), "open again");
  // shutting with a body in the doorway
  Mech.set(m, frame([[d, 1571, -2500, 0, -1, 0]]), T + 4000);
  const you = body(1, doorway.slice());
  let caught = 0;
  for (let t = T + 4000; t <= T + 4700; t += 16) {
    r = Mech.step(m, t, [you]);
    caught += r.caught.filter((c) => c.mech === d).length;
  }
  assert.ok(!Place.hits(b, doorway, 1.8, 0.4), "kept out of the way of the body in it");
  assert.ok(caught >= 1, "the body caught by it");
});

test("the lift carries a body standing on it; the turning gears catch a body against them", () => {
  const b = fresh(), m = Mech.make(b), lift = idx(b, "mill-lift"), w = idx(b, "mill-wheel");
  const you = body(1, [-17.4, 0.1, 17.6]);
  Mech.set(m, frame([[lift, 0, 500, 0, -1, 0], [w, 0, 700, 0, -1, 0]]), T);
  Mech.step(m, T, [you]);
  for (let t = T; t <= T + 2000; t += 16) Mech.step(m, t, [you]);
  assert.ok(Math.abs(you.p[1] - 1.1) < 0.02, `carried up a metre: ${you.p[1]}`);
  const me = body(2, [-20.0, 0, 19.15]);
  const r = Mech.step(m, T + 2100, [me]);
  assert.ok(r.caught.some((c) => c.mech === idx(b, "mill-gear") || c.mech === w), JSON.stringify(r.caught));
});

test("a part's matrix: a slide lifted, a hinge turned about its pivot as the server turns a block", () => {
  const b = fresh(), m = Mech.make(b), pc = idx(b, "portcullis"), d = idx(b, "door-mill");
  Mech.set(m, frame([[pc, -1000, 0, 0, -1, 0], [d, 1000, 0, 0, -1, 0]]), T);
  const s = Mech.model(m, pc, T);
  assert.ok(Math.abs(s[13] + 1) < 1e-6);
  const h = Mech.model(m, d, T), pv = b.plan.mechs[d].pivot.map((v) => v / 1000);
  const at = Mat.transformPoint(h, pv);
  for (let a = 0; a < 3; a++) assert.ok(Math.abs(at[a] - pv[a]) < 1e-5, "the pivot stays");
  const id = b.mechBlocks[d][0], posed = Mech.posed(m, d, id, 1000);
  const B = b.blocks, o = 7 * id, mid = [(B[o] + B[o + 3]) / 2000, (B[o + 1] + B[o + 4]) / 2000, (B[o + 2] + B[o + 5]) / 2000];
  const moved = Mat.transformPoint(h, mid);
  for (let a = 0; a < 3; a++) assert.ok(Math.abs(moved[a] * 1000 - posed.mid[a]) < 0.01, `axis ${a}: ${moved[a] * 1000} vs ${posed.mid[a]}`);
});

test("E offers the nearest thing in reach, and nothing far", () => {
  const b = fresh(), m = Mech.make(b);
  const o = Mech.offer(m, [-25.55, 0, 19.6], T);
  assert.equal(o.use, use(b, "sluice-lever"));
  assert.match(o.text, /sluice/);
  assert.equal(Mech.offer(m, [0, 0, 0], T), null);
  const door = Mech.offer(m, [-20.3, 0, 13.6], T);
  assert.equal(door.use, use(b, "door-mill"));
  assert.match(door.text, /shut the door/);
});
