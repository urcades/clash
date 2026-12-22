import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";
const { Gun, Place, Paint } = load(["gun.js", "paint.js"]);

test("immediate fragment sparks respect cover and range without predicting blood", () => {
  const plan = Place.FLAT_TEXT.replace("anchor player", "box cover wall 1000 0 -6000 1100 6000 6000 100 6000 12000 0 0\nanchor player");
  const b = Place.build(Place.parse(plan)), at = [0, 1.5, 0], st = Gun.debrisNew();
  const bodies = [2, -7, -3].map(x => ({ rigid: { count: 1, world: [x, 1.5, 0] } }));
  const middle = v => v.rigid.world;
  Gun.fragsSeen(st, b, at, 0, bodies, middle);
  assert.equal(st.count, 4 * 6, "only the exposed body at three metres");
  for (let i = 0; i < st.count; i++) {
    assert.equal(st.shades[i], Gun.SHADE.spark);
    assert.equal(st.pos[3 * i], -3);
    assert.ok(st.vel[3 * i] > 0, "sparks fly back toward the blast");
  }
  Gun.debrisStep(st, 0.016, () => assert.fail("sparks cannot spatter blood"));
  const cover = Place.segment(b, at, bodies[0].rigid.world).block;
  Place.apply(b, [[cover, Place.GONE, 0]]);
  Gun.fragsSeen(st, b, at, 0, [bodies[0]], middle);
  assert.equal(st.count, (4 + 5) * 6, "nearer body sparks more once the wall is gone");
  Gun.throwDebris(st, "gut", at, at, 3 * Gun.DEBRIS_MAX / 4 - st.count - 1, 4, 1);
  Gun.fragsSeen(st, b, at, 0, bodies, middle);
  assert.equal(st.count, 3 * Gun.DEBRIS_MAX / 4, "sparks cannot consume the injury reserve");
  const flood = () => Gun.throwDebris(st, "gut", at, at, 2 * Gun.DEBRIS_MAX, 4, 1);
  flood();
  Gun.debrisStep(st, 10); // expire the gibs, compact the pool
  flood();
  const draw = Gun.withDebris(null, st, {});
  assert.equal(draw.shades.filter(s => s === Gun.SHADE.spark).length, 55);
  flood();
  assert.ok(!Gun.withDebris(null, st, draw).shades.includes(Gun.SHADE.spark), "recyclable after first draw");
});

test("a hand grenade chain leaves room for injury effects without overwriting live debris", () => {
  const st = Gun.debrisNew(), p = [0, 1, 0];
  Gun.burstDebris(st, p, 0, true);
  assert.equal(st.count, 450);
  const flying = Gun.debrisNew();
  Gun.burstDebris(flying, p, 0, true);
  Gun.debrisStep(flying, 0.016, () => assert.fail("casing chips must never trigger a bloody wall splat"));
  const first = st.pos.slice(0, 3 * st.count);
  const counts = [st.count];
  for (let i = 1; i < 4; i++) {
    Gun.burstDebris(st, [i, 1, 0], 0, true);
    counts.push(st.count);
  }
  assert.ok(counts.every((n, i) => !i || n > counts[i - 1]), "all four bursts are visible");
  for (let i = 0; i < 20; i++) Gun.burstDebris(st, p, 0, true);
  assert.ok(st.count <= 3 * Gun.DEBRIS_MAX / 4);
  assert.deepEqual(st.pos.slice(0, first.length), first);
  Gun.throwDebris(st, "gut", p, [0, 1, 0], Gun.DEBRIS_MAX - st.count, 4, 1);
  Gun.burstDebris(st, p, 0, true);
  assert.equal(st.next, 0, "a full pool keeps the earlier effects");
});

test("the grenade launcher keeps its original cloud", () => {
  const st = Gun.debrisNew();
  Gun.burstDebris(st, [0, 1, 0], 0, false);
  assert.equal(st.count, 150);
  const shades = st.shades.slice(0, st.count);
  for (const [kind, count] of [["spark", 70], ["stone", 50], ["earth", 30]]) {
    assert.equal(shades.filter(s => s === Gun.SHADE[kind]).length, count);
  }
});

test("fragment marks use the first surface, stay local, and leave with their block", () => {
  const plan = Place.FLAT_TEXT.replace("anchor player", [
    "box cover wall 1000 0 -6000 1100 6000 6000 100 6000 12000 0 0",
    "box rear wall 2000 0 -6000 2100 6000 6000 100 6000 12000 0 0",
    "anchor player",
  ].join("\n"));
  const b = Place.build(Place.parse(plan)), p = [0, 1.5, 0];
  const cover = Place.segment(b, p, [4, 1.5, 0]).block;
  const rear = Place.segment(b, [1.2, 1.5, 0], [4, 1.5, 0]).block;
  const state = Paint.create({ place: b });
  const holes = at => {
    const ids = [];
    Gun.fragmentMarks(b, at, (block, face, pos) => ids.push(Paint.hole(state, block, face, pos)));
    return ids;
  };
  const first = holes(p);
  assert.ok(first.length && first.every(id => id >= 0));
  assert.deepEqual(holes([0.0003, 1.5, -0.0002]), first, "same transmitted millimetres");
  assert.deepEqual(holes([1.05, 1.5, 0]), [], "no leakage from inside cover");
  const walls = first.map(Paint.faceOf).filter(c => c.block >= b.groundCount);
  assert.ok(walls.length && walls.every(c => c.block === cover && c.face === 1));
  assert.equal(state.outArena.size, 0);
  assert.equal(b.changedIds?.size ?? 0, 0);
  const { face, u, v } = walls[0];
  assert.equal(Paint.faceLevel(state, cover, face, u, v), 3);
  Paint.placeChanged(state, Place.apply(b, [[cover, Place.GONE, 0]]));
  assert.equal(Paint.faceLevel(state, cover, face, u, v), 0);
  assert.ok(holes(p).map(Paint.faceOf).some(c => c.block === rear));
});
