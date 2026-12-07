// Hazards, slice 2: water in the browser (Water), the player's feet in it
// (Move's water tick) and the clone's (Nav.stepBody's): one rule.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { load } from "./load.mjs";

load(["place.js", "movement.js", "nav.js", "water.js", "bow.js", "net.js"]);
const { Place, Move, Nav, Water, Bow, Net } = window;
const PLAN = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "../../models/place.txt"), "utf8");
const arena = Place.build(Place.parse(PLAN));
const TICK_MS = Move.C.TICK * 1000;
const HULL = 0.4;

const W = () => Water.make(arena);
const keys = (o) => () => ({ yaw: 0, fwd: 0, side: 0, jump: false, boost: null, ...o });
const bedAt = (p) => Place.groundAt(arena, p[0], p[2], p[1] + 0.05);
// the player's env as main.js gives it, with the water's rule
const envOf = (w, o = {}) => ({
  hits: (p, h) => Place.hits(arena, p, h, HULL),
  water: (p) => Water.body(w, p, bedAt(p), 0, { floats: true, ...o }),
});

test("the plan's water: the race 1 m deep and running east, the cistern full, the undercroft's channel dry", () => {
  const w = W();
  const race = Water.at(w, 0, 22.5, 0);
  assert.equal(race.level, -0.3);
  assert.ok(race.flow[0] > 0.8 && race.flow[1] === 0, "east at 0.9 m/s");
  assert.equal(Water.at(w, 6, 5, 0).level, -2.9, "the cistern");
  assert.equal(Water.at(w, 0, 8, 0), null, "the channel, dry");
  assert.equal(Water.at(w, 0, 0, 0), null, "the keep");
  assert.equal(Water.surface(w, [0, -1, 22.5], 0), -0.3);
  assert.equal(Water.under(w, [0, -1, 22.5], 0), true);
  assert.equal(Water.under(w, [0, 0, 22.5], 0), false);
});

test("the water frame moves the levels at the fill rate, as the server does", () => {
  const w = W();
  const race = w.basins.findIndex((b) => b.name === "race"), ch = w.basins.findIndex((b) => b.name === "uc-channel");
  Water.set(w, { shut: true, levels: [{ basin: race, level: -300, toward: -1300 }, { basin: ch, level: -4000, toward: -2900 }] }, 1000);
  assert.equal(Water.level(w, race, 1000), -0.3);
  assert.ok(Math.abs(Water.level(w, race, 11000) - -0.8) < 1e-9, "50 mm/s: half a metre in 10 s");
  assert.equal(Water.level(w, race, 100000), -1.3);
  assert.equal(Water.at(w, 0, 22.5, 100000), null, "the race drained");
  assert.equal(Water.at(w, 0, 8, 100000).level, -2.9, "the channel flooded");
});

test("dry, the rule is nothing: Move and the clone's step are as they were", () => {
  const w = W();
  assert.equal(Water.body(w, [0, 0, 0], 0, 0, { floats: true }), Water.DRY);
  // the same run on the keep's floor with and without the water's env
  const a = Move.make([0, 0, 0]), b = Move.make([0, 0, 0]);
  const dry = { hits: (p, h) => Place.hits(arena, p, h, HULL) };
  for (let t = 0; t < 1500; t += TICK_MS) {
    Move.advance(a, TICK_MS, keys({ fwd: 1, yaw: Math.PI }), dry);
    Move.advance(b, TICK_MS, keys({ fwd: 1, yaw: Math.PI }), envOf(w));
  }
  assert.deepEqual(b.p, a.p);
  assert.equal(Water.stretch(w, [0, 0, 0], 0), 1);
  const held = { def: { windup_ms: 300, active_ms: 200, recover_ms: 400 } };
  assert.equal(Water.slowed(held, 1), held);
});

test("wading the race is slower by depth, and the current carries the body east", () => {
  const w = W();
  // on the race's bed, 1 m under the surface, walking north across it
  const s = Move.make([10, -1.3, 21.6]);
  let maxV = 0;
  for (let t = 0; t < 1500; t += TICK_MS) {
    Move.advance(s, TICK_MS, keys({ fwd: 1, yaw: Math.PI, walk: false }), envOf(w));
    maxV = Math.max(maxV, Math.abs(s.v[2]));
  }
  const wet = Water.body(w, [10, -1.3, 22], -1.3, 0, { floats: true });
  assert.ok(wet.depth > 0.99 && wet.wade < 0.6 && !wet.afloat, JSON.stringify(wet));
  assert.ok(maxV <= Move.C.sv_maxspeed * wet.wade + 1e-6, `${maxV} wading`);
  assert.ok(s.p[0] > 10.3, `carried east: ${s.p[0]}`);
  assert.ok(Math.abs(s.p[1] - -1.3) < 0.01, "on the bed");
});

test("the cistern floats a body that floats, its head out, at the swim's pace; a heavy one sinks to the bed, its head under", () => {
  const w = W();
  const p0 = [6.4, -2.9, 5.8];
  const s = Move.make(p0);
  for (let t = 0; t < 3000; t += TICK_MS) Move.advance(s, TICK_MS, keys({}), envOf(w));
  assert.ok(s.swim, "afloat");
  // swimming east along the open water, no faster than the swim
  for (let t = 0; t < 500; t += TICK_MS) Move.advance(s, TICK_MS, keys({ fwd: 1, yaw: -Math.PI / 2 }), envOf(w));
  assert.ok(s.swim && Math.hypot(s.v[0], s.v[2]) > 1, "swimming");
  assert.ok(Math.abs(s.p[1] - (-2.9 - Water.DEFAULTS.float)) < 0.05, `its feet hang under the surface: ${s.p[1]}`);
  assert.ok(Math.hypot(s.v[0], s.v[2]) <= 8 * Water.DEFAULTS.swim + 1e-6);
  const head = Water.body(w, s.p, bedAt(s.p), 0, { floats: true });
  assert.equal(head.under, false, "its head out");
  const h = Move.make(p0);
  for (let t = 0; t < 4000; t += TICK_MS) Move.advance(h, TICK_MS, keys({}), envOf(w, { floats: false }));
  assert.ok(!h.swim && h.ground, "on the bottom");
  assert.ok(Math.abs(h.p[1] - -5.3) < 0.01, `the bed: ${h.p[1]}`);
  assert.equal(Water.body(w, h.p, -5.3, 0, { floats: false }).under, true, "its head under");
});

test("a swimmer hauls itself out onto the undercroft's floor a step over the water", () => {
  const w = W();
  // afloat by the cistern's west wall (its top the floor, −2.8), swimming west
  const s = Move.make([4.9, -2.9 - Water.DEFAULTS.float, 5.6]);
  let out = false;
  for (let t = 0; t < 4000 && !out; t += TICK_MS) {
    Move.advance(s, TICK_MS, keys({ fwd: 1, yaw: Math.PI / 2 }), envOf(w));
    out = s.ground && Math.abs(s.p[1] - -2.8) < 0.01;
  }
  assert.ok(out, `out on the floor: ${s.p}`);
});

test("the clone's step takes the same rule: slower wading, carried east, afloat in the cistern, out onto the floor", () => {
  const w = W();
  const o = (floats = true) => ({ hull: HULL, height: Move.C.HEIGHT, step: Move.C.STEP, jump: 1.1, gravity: Move.C.sv_gravity, jumpSpeed: Move.C.JUMP_SPEED, water: (p) => Water.body(w, p, bedAt(p), 0, { floats }) });
  // wading north at a walk of 2 m/s
  const s = { pos: [10, -1.3, 21.6], vy: 0, air: false };
  const dt = 1 / 60;
  for (let i = 0; i < 60; i++) {
    const from = s.pos.slice();
    s.pos[2] += 2 * dt;
    Nav.stepBody(s, arena, from, dt, false, o());
  }
  const wade = Water.body(w, [10, -1.3, 22], -1.3, 0, { floats: true }).wade;
  assert.ok(Math.abs(s.pos[2] - (21.6 + 2 * wade)) < 0.05, `${s.pos[2]}`);
  assert.ok(Math.abs(s.pos[0] - (10 + 0.9 * Water.DEFAULTS.push * Math.min(1, 1 / Water.CHEST))) < 0.05, `carried: ${s.pos[0]}`);
  // afloat in the cistern
  const c = { pos: [6.4, -2.9, 5.8], vy: 0, air: false };
  for (let i = 0; i < 120; i++) { const from = c.pos.slice(); Nav.stepBody(c, arena, from, dt, false, o()); }
  assert.ok(c.swim && Math.abs(c.pos[1] - (-2.9 - Water.DEFAULTS.float)) < 0.05, `${c.pos}`);
  // heavy: down to the bed, slowly
  const h = { pos: [6.4, -2.9, 5.8], vy: 0, air: false };
  // (it falls as on land until the water is over its chest, then sinks)
  let vmax = 0;
  for (let i = 0; i < 60; i++) {
    const from = h.pos.slice();
    Nav.stepBody(h, arena, from, dt, false, o(false));
    if (from[1] < -2.9 - Water.CHEST - 0.3) vmax = Math.max(vmax, (from[1] - h.pos[1]) / dt);
  }
  assert.ok(vmax > 0 && vmax <= Water.DEFAULTS.sink + 1e-6, `sinks no faster than the sink: ${vmax}`);
  for (let i = 0; i < 400; i++) { const from = h.pos.slice(); Nav.stepBody(h, arena, from, dt, false, o(false)); }
  assert.ok(Math.abs(h.pos[1] - -5.3) < 0.01 && !h.air, `${h.pos}`);
  // swimming west out of the cistern onto the floor
  const x = { pos: [4.9, -2.9 - Water.DEFAULTS.float, 5.6], vy: 0, air: false, swim: true };
  let out = false;
  for (let i = 0; i < 240 && !out; i++) {
    const from = x.pos.slice();
    x.pos[0] -= 2 * dt;
    Nav.stepBody(x, arena, from, dt, false, o());
    out = !x.swim && Math.abs(x.pos[1] - -2.8) < 0.01;
  }
  assert.ok(out, `${x.pos}`);
});

test("a swing with the water over the shoulders is slower, by the drag; at the waist not at all", () => {
  const w = W();
  assert.equal(Water.stretch(w, [6.4, -2.9 - 0.9, 5.8], 0), 1, "the water at its waist");
  assert.ok(Math.abs(Water.stretch(w, [6.4, -2.9 - 1.45, 5.8], 0) - Water.DEFAULTS.drag) < 1e-9, "over its shoulders");
  const held = { def: { windup_ms: 300, active_ms: 200, recover_ms: 400, base_momentum: 50 } };
  const s = Water.slowed(held, 2);
  assert.deepEqual([s.def.windup_ms, s.def.active_ms, s.def.recover_ms, s.def.base_momentum], [600, 400, 800, 50]);
});

test("an arrow into the water keeps little of its speed and slows fast in it", () => {
  const w = W();
  const wet = Water.flight(w, 0);
  // straight down into the race at 50 m/s
  let s = { p: [0, 0.2, 22.5], v: [0, -50, 0] };
  const segs = Bow.fly(s, 0.02, Bow.dragPerM({ dragPm: 1000 }, 0.03), wet, Water.DEFAULTS.arrow);
  const after = segs[segs.length - 1].to;
  assert.ok(Math.abs(after.v[1]) < 50 * Water.DEFAULTS.arrow, `${after.v[1]}`);
  // dry, Bow.fly as before
  s = { p: [0, 2, 0], v: [30, 0, 0] };
  assert.deepEqual(Bow.fly(s, 0.02, 0.001, wet, 0.15), Bow.fly(s, 0.02, 0.001));
});

test("the default body floats; a body as dense as water does not", () => {
  assert.equal(Water.floats(981), true);
  assert.equal(Water.floats(1000), false);
  assert.equal(Water.floats(1412), false);
  assert.equal(Water.floats(undefined), true, "until the server says, it floats");
});

test("the water and float frames decode", () => {
  assert.deepEqual(Net.decode("water\nsluice 1\n0 -300 -1300\n3 -4000 -2900\n"), { type: "water", shut: true, levels: [{ basin: 0, level: -300, toward: -1300 }, { basin: 3, level: -4000, toward: -2900 }] });
  assert.equal(Net.decode("water\nsluice x\n"), null);
  const f = Net.decode("float\n1 981\n2 1412\n");
  assert.equal(f.type, "float");
  assert.deepEqual([...f.floats], [[1, 981], [2, 1412]]);
});

test("down the ford's steps into the race, both bodies' feet follow the steps: no longer in the air than dry", () => {
  const w = W();
  const o = (water) => ({ hull: HULL, height: Move.C.HEIGHT, step: Move.C.STEP, jump: 1.1, gravity: Move.C.sv_gravity, jumpSpeed: Move.C.JUMP_SPEED, ...(water ? { water: (p) => Water.body(w, p, bedAt(p), 0, { floats: true }) } : {}) });
  const walk = (water) => {
    const c = { pos: [0, 0, 20.4], vy: 0, air: false };
    let air = 0, low = 0;
    for (let i = 0; i < 180; i++) {
      const from = c.pos.slice();
      c.pos[2] += 2 / 60;
      Nav.stepBody(c, arena, from, 1 / 60, false, o(water));
      if (c.air) air++;
      low = Math.min(low, c.pos[1]);
    }
    return { air, low };
  };
  const dry = walk(false), wet = walk(true);
  assert.ok(wet.air <= dry.air, `${wet.air} ticks in the air wet, ${dry.air} dry`);
  assert.ok(wet.low < -1, `down in the race: ${wet.low}`);
  const move = (env) => {
    const s = Move.make([0, 0, 20.4]);
    let off = 0;
    for (let t = 0; t < 3000; t += TICK_MS) {
      Move.advance(s, TICK_MS, keys({ fwd: 1, yaw: Math.PI, walk: true }), env);
      if (!s.ground) off++;
    }
    return off;
  };
  const offDry = move({ hits: (p, h) => Place.hits(arena, p, h, HULL) }), offWet = move(envOf(w));
  assert.ok(offWet <= offDry + 2, `the player's off its feet ${offWet} ticks wet, ${offDry} dry`);
});
