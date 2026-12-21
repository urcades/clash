// The place (the arena, project 10, slice 1): the plan built here as the
// server builds it (game/src/place.rs pins the same digest), and what
// bodies, weapons and things ask of it.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { load } from "./load.mjs";

load(["place.js", "movement.js", "weapons.js", "live.js", "rack.js", "bow.js"]);
const { Place, Move, Live, Bow, Rack } = window;
const PLAN = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "../../models/place.txt"), "utf8");
const arena = Place.build(Place.parse(PLAN));

test("the plan builds the server's blocks: its count and digest pinned with place.rs", () => {
  assert.equal(arena.count, 76120);
  assert.equal(arena.groundCount, 55516);
  assert.equal(arena.digest, 1141317881, "a plan change is a format bump: pin the new digest here and in place.rs");
  const flat = Place.flat();
  assert.deepEqual([flat.count, flat.digest], [9788, 4144291625]);
});

test("ground cuts clip to the field, include the low edge and exclude the high edge", () => {
  // A centre on each edge, overlapping cuts, a cut beyond the field and
  // a stair. Include odd cell sizes with half-millimetre centres.
  for (const cell of [100, 101]) {
    const text = [
      "plan 1",
      `field -300 -500 -200 ${6 * cell - 300} 1000 ${5 * cell - 200}`,
      "material floor stone flag 100 100 100 0 1800",
      `ground ${cell} -500 4000 0 1 floor floor 4000 0`,
      "box west floor -400 -50 -150 -50 50 50 500 100 500 0 1",
      "box east floor -150 -50 -50 150 50 150 500 100 500 0 2",
      "box outside floor 400 0 0 500 100 100 100 100 100 0 1",
      "stair stairs floor 150 0 150 450 350 px 3 100 0 100 100 100 1",
      "box uncut floor 0 0 -200 200 100 0 100 100 100 0 0",
    ].join("\n");
    const task = Place.later(text);
    while (!task.step(0)) {}
    assert.ifError(task.error);
    const b = task.value;
    let next = 0;
    for (let j = 0; j < 5; j++) for (let i = 0; i < 6; i++) {
      const k = j * 6 + i, x = -300 + (i + 0.5) * cell, z = -200 + (j + 0.5) * cell;
      const cut = b.plan.parts.some(({ cut, box: a }) => cut && x >= a[0] && x < a[3] && z >= a[2] && z < a[5]);
      assert.equal(b.ground.heights[k], cut ? null : 0);
      assert.equal(b.ground.top[k], cut ? -Infinity : 0);
      assert.equal(b.ground.index[k], cut ? -1 : next++);
    }
    assert.equal(b.groundCount, next);
  }
});

test("shifted masonry keeps the original block IDs and partial spans", () => {
  for (const [dx, dz, bx, bz, bond] of [[10, 6, 5, 4, 1], [6, 10, 4, 5, 1], [9, 6, 3, 2, 2], [6, 6, 1, 1, 1]]) {
    const b = Place.build(Place.parse([
      "plan 1",
      "field 0 -500 0 100 1000 100",
      "material floor stone flag 100 100 100 0 1800",
      "ground 100 -500 4000 0 1 floor floor 4000 0",
      `box wall floor 0 0 0 ${dx} 8 ${dz} ${bx} 3 ${bz} ${bond} 0`,
    ].join("\n")));
    const expected = [];
    for (const [row, [y0, y1]] of Place.tile(0, 8, 3, false).entries()) {
      const shift = bond === 1 && row % 2 === 1;
      for (const [depth, [z0, z1]] of Place.tile(0, dz, bz, shift && dz > dx).entries()) {
        for (const [x0, x1] of Place.tile(0, dx, bx, (shift && dx >= dz) || (bond === 2 && depth % 2 === 1))) {
          expected.push(x0, y0, z0, x1, y1, z1, 0);
        }
      }
    }
    assert.deepEqual([...b.blocks.subarray(b.groundCount * 7)], expected);
  }
});

test("the starts are at opposite edges of the field, about 55 m apart, on the ground", () => {
  const you = Place.anchor(arena, "player"), it = Place.anchor(arena, "clone");
  assert.ok(Math.abs(Math.hypot(you.pos[0] - it.pos[0], you.pos[2] - it.pos[2]) - 55) < 1);
  for (const a of [you, it]) assert.ok(Math.abs(a.pos[1]) <= 0.15);
  assert.equal(you.yaw, Math.PI);
  assert.equal(it.yaw, 0);
  assert.equal(Place.anchor(Place.flat(), "player").pos[2], -4);
});

test("the heights: the keep's floor, the platform, the upper floor, the gallery, the bridge, the hollow", () => {
  const top = (x, z, y = 50) => Place.groundAt(arena, x, z, y);
  assert.equal(top(0, 0), 0);
  assert.equal(top(0, 6), 1);
  assert.equal(top(7, 0), 3);
  assert.equal(top(-8.4, 3), 3);
  assert.equal(top(-1, 2.2), 3);
  assert.equal(top(-1, 2.2, 2), 0, "under the bridge, the floor");
  assert.ok(top(11, 0) <= -1, "the hollow under the upper floor's face");
  assert.ok(top(7, 0) - top(11, 0) >= 4 - 1e-9, "a 4 m drop");
});

test("bodies: walls stop a hull, a stair is a step at a time, a ledge waist high wants a jump", () => {
  const H = Move.C.HEIGHT, r = 0.4;
  assert.equal(Place.hits(arena, [0, 0, 0], H, r), false);
  assert.equal(Place.hits(arena, [0, 0, -9.3], H, r), true, "the keep's south wall");
  assert.equal(Place.hits(arena, [0, 0, -31.8], H, r), true, "the field's wall");
  // the stone stair: each step 0.2 m, inside Move's stride
  for (let x = 0.65; x < 5; x += 0.3) {
    const here = Place.groundAt(arena, x, -5.75, 5), before = Place.groundAt(arena, x - 0.3, -5.75, 5) ?? 0;
    assert.ok(here - before <= Move.C.STEP + 1e-9, `step at ${x}`);
  }
  // the platform's edge: 1 m, more than a step, less than a jump
  assert.ok(1 > Move.C.STEP && 1 < Move.C.JUMP_HEIGHT);
  // the upper floor, 3 m: past a jump
  assert.ok(3 > Move.C.JUMP_HEIGHT);
});

test("a body walks up the stone stair and off the upper floor's edge, by Move's own physics", () => {
  const env = { hits: (p, h) => Place.hits(arena, p, h, 0.4) };
  const s = Move.make([0, 0, -5.75]);
  const input = () => ({ yaw: -Math.PI / 2, fwd: 1, side: 0, jump: false, boost: null, walk: true });
  for (let i = 0; i < 600 && s.p[0] < 7; i++) Move.step(s, input(), env);
  assert.ok(s.p[0] >= 7 && Math.abs(s.p[1] - 3) < 1e-6, `up on the upper floor: ${s.p}`);
  // on along it, off its outer face into the hollow
  for (let i = 0; i < 600 && s.p[0] < 10.6; i++) Move.step(s, input(), env);
  for (let i = 0; i < 300 && !(s.ground && s.p[1] < 0); i++) Move.step(s, { ...input(), fwd: 0 }, env);
  assert.ok(s.p[0] >= 10.6 && s.p[1] <= -0.9 && s.ground, `down in the hollow: ${s.p}`);
});

test("a line meets the first block; a point in the place says how deep and which way", () => {
  const m = Place.segment(arena, [0, 1, 0], [0, 1, -12]);
  assert.ok(m && Math.abs(m.at[2] + 9.4) < 1e-9 && m.normal[2] === 1, "the keep's south wall's inner face");
  assert.equal(Place.classOf(arena, m.block), "stone");
  const g = Place.segment(arena, [20, 2, 20], [20, -2, 20]);
  assert.equal(Place.classOf(arena, g.block), "earth");
  const o = Place.outPoint(arena, [0, -0.02, 0]);
  assert.ok(Math.abs(o.depth - 0.03) < 1e-9 && o.surface === "floor");
  const pe = Place.pen(arena, [0, -0.02, 0]);
  assert.deepEqual(pe.normal, [0, 1, 0]);
});

test("drawn in chunks: faces inside a part, or a part's foot, are not drawn", () => {
  const meshes = Place.mesh(arena);
  const faces = meshes.reduce((a, c) => a + c.faces, 0);
  assert.ok(meshes.length > 50 && faces < 120000, `${meshes.length} chunks, ${faces} faces`);
  for (const c of meshes) assert.equal(c.index.length, 6 * c.faces);
});

// Walks `s` toward (x, z) by Move's physics (holding `jump` when asked);
// whether it got within 0.3 m.
function walk(s, x, z, { jump = false, ticks = 2000 } = {}) {
  const env = { hits: (p, h) => Place.hits(arena, p, h, 0.4) };
  for (let i = 0; i < ticks; i++) {
    const dx = x - s.p[0], dz = z - s.p[2];
    if (Math.hypot(dx, dz) < 0.3) return true;
    Move.step(s, { yaw: Math.atan2(-dx, -dz), fwd: 1, side: 0, jump, boost: null, walk: true }, env);
  }
  return false;
}

test("the ways in and up: the breaches walked, the ramp walked, the platform jumped onto, the upper floor not", () => {
  const start = Place.anchor(arena, "player").pos;
  let s = Move.make(start);
  // (hazards) the gatehouse's ditch lies across the straight way: by the causeway
  assert.ok(walk(s, -7, -24) && walk(s, -7, -12) && walk(s, -7, -7), "in by the causeway, the gatehouse and the south breach");
  assert.ok(walk(s, 8, 3.7) && walk(s, 12, 3.7) && walk(s, 8, 3.7), "out and in by the east breach");
  assert.ok(walk(s, 7, 8.5) && walk(s, 7, 12) && walk(s, 7, 8), "out and in by the north breach");
  // the ramp onto the platform
  s = Move.make([-7.5, 0, 6.3]);
  assert.ok(walk(s, -2, 6.3) && Math.abs(s.p[1] - 1) < 1e-3, `up the ramp: ${s.p}`);
  // the platform's south edge: not walked up, jumped up
  s = Move.make([1, 0, 4.2]);
  assert.equal(walk(s, 1, 6.2, { ticks: 400 }), false);
  assert.ok(walk(s, 1, 6.2, { jump: true }));
  const env = { hits: (p, h) => Place.hits(arena, p, h, 0.4) };
  for (let i = 0; i < 200 && !s.ground; i++) Move.step(s, { yaw: 0, fwd: 0, side: 0, jump: false, boost: null }, env);
  assert.ok(s.ground && Math.abs(s.p[1] - 1) < 1e-3, `jumped up: ${s.p}`);
  // the upper floor's west face (3 m): not even jumping
  s = Move.make([4, 0, 0]);
  assert.equal(walk(s, 6, 0, { jump: true, ticks: 600 }), false);
});

test("in the place, a weapon is stopped by a post, an arrow sticks in timber and earth and falls off stone", () => {
  Place.use(arena);
  try {
    // a blade swept through a gallery post (x −7.6..−7.4, z −1.5..−1.3), both its ends clear of it
    const b0 = { base: [-7.0, 1.2, -1.6], tip: [-7.0, 1.2, -0.6] }, b1 = { base: [-8.0, 1.2, -1.6], tip: [-8.0, 1.2, -0.6] };
    const g = Live.crossing(b0, b1);
    assert.ok(g > 0 && g < 1, `met at ${g}`);
    assert.ok(Live.outOf(Live.blend(b0, b1, Math.min(1, g + 1e-3))).depth > 0);
    // the racks follow the place: the keep's south wall
    assert.equal(Rack.WALL_Z, -9.4);
    // an arrow down onto the gallery's deck: wood; onto the field: earth; into the keep's wall: stone
    assert.equal(Bow.meets([-8.4, 4, 3], [-8.4, 2, 3]).kind, "wood");
    assert.equal(Bow.meets([20, 2, 20], [20, -1, 20]).kind, "floor");
    assert.equal(Bow.meets([-5, 1, -8], [-5, 1, -10]).kind, "wall");
    // one lying falls on the top under it: the floor under the bridge, not the bridge
    const lie = Bow.lying([-1, 1, 2.2], [1, 0, 0]);
    assert.equal(lie[1], 6);
  } finally {
    Place.use(null);
  }
  assert.equal(Rack.WALL_Z, -12, "the old room again");
});

// ---- the arena, slices 4-5: what a fight changes ----
// A fresh build (apply changes it), and the blocks matching `f(x0, y0, z0,
// x1, y1, z1, material)` (mm).
const fresh = () => Place.build(Place.parse(PLAN));
const blocksWhere = (b, f) => {
  const out = [];
  for (let id = b.groundCount; id < b.count; id++) if (f(...b.blocks.slice(7 * id, 7 * id + 7))) out.push(id);
  return out;
};
const named = (b, name) => b.plan.materials.findIndex((m) => m.name === name);

test("the plan's matter rows: what bites and what goes; the old room has none", () => {
  const timber = Place.matterOf(arena, blocksWhere(arena, (x0, y0, z0, x1, y1, z1, m) => m === named(arena, "timber"))[0]);
  assert.deepEqual(timber, { edge: 90, blow: 140, point: 120, wearPm: 250, most: 4, bite: 5 });
  const cobble = Place.matterOf(arena, blocksWhere(arena, (x0, y0, z0, x1, y1, z1, m) => m === named(arena, "cobble"))[0]);
  assert.equal(cobble.bite, 0);
  assert.equal(Place.matterOf(Place.flat(), Place.flat().groundCount), null);
});

test("a cobble knocked out is passed through and its neighbours' faces show; only its chunks are drawn again", () => {
  const b = fresh();
  const seg = Place.segment(b, [0.05, 1.5, -8], [0.05, 1.5, -11]);
  assert.equal(Place.classOf(b, seg.block), "stone");
  const before = Place.mesh(b, { keys: new Set([Place.chunkKey(b, seg.block)]) });
  const changed = Place.apply(b, [[seg.block, Place.GONE, 0]]);
  assert.equal(changed.length, 1);
  const again = Place.segment(b, [0.05, 1.5, -8], [0.05, 1.5, -11]);
  assert.ok(again.block !== seg.block && again.t > seg.t, "the next cobble behind it");
  const { keys } = Place.redraw(b, changed);
  assert.ok(keys.has(Place.chunkKey(b, seg.block)) && keys.size <= 4, [...keys].join(" "));
  const after = Place.mesh(b, { keys });
  const faces = (m) => m.reduce((a, c) => a + c.faces, 0);
  assert.ok(faces(after.filter((c) => c.key === before[0].key)) > faces(before), "the hole's sides drawn");
  // (`blocks~`) only what changed since: the hole stays; `0 0` puts it back
  assert.equal(Place.apply(b, [], true).length, 0);
  assert.equal(b.level[seg.block], Place.GONE);
  assert.equal(Place.apply(b, [[seg.block, 0, 0]], true).length, 1);
  assert.equal(b.changedIds.size, 0);
  Place.apply(b, [[seg.block, Place.GONE, 0]]);
  // put back: as the plan built it
  Place.apply(b, []);
  assert.equal(Place.segment(b, [0.05, 1.5, -8], [0.05, 1.5, -11]).block, seg.block);
});

test("the bridge's middle fallen: it lies on the floor, a body on it lands on it, and R puts it back", () => {
  const b = fresh();
  const deck = named(b, "plank"), timber = named(b, "timber");
  const piece = blocksWhere(b, (x0, y0, z0, x1, y1, z1, m) => z0 >= 1600 && z1 <= 2800 && y0 >= 2700 && ((m === deck && x0 >= -2150 && x1 <= 1150) || (m === timber && x0 >= -1900 && x1 <= 1100)));
  assert.equal(piece.length, 13 + 12);
  const changed = Place.apply(b, piece.map((id) => [id, 0, 2700]));
  assert.equal(changed.length, 25);
  assert.equal(Place.groundAt(b, -0.4, 2.2), 0.3, "the deck now 0.3 m up");
  // a body standing where the bridge was falls onto it
  const s = Move.make([-0.4, 3, 2.2]);
  const env = { hits: (p, h) => Place.hits(b, p, h, 0.4) };
  for (let i = 0; i < 400 && !(s.ground && s.p[1] < 1); i++) Move.step(s, { yaw: 0, fwd: 0, side: 0, jump: false, boost: null }, env);
  assert.ok(s.ground && Math.abs(s.p[1] - 0.3) < 1e-3, `${s.p}`);
  // the fallen blocks show every face; R puts them back
  const only = Place.mesh(b, { only: new Set(piece) });
  assert.equal(only.length, 1);
  assert.equal(only[0].faces, 25 * 6);
  Place.apply(b, []);
  assert.equal(Place.groundAt(b, -0.4, 2.2), 3);
});

test("stuck in walls: a body put into the keep's wall is put out and walks again", () => {
  const H = Move.C.HEIGHT, r = 0.4;
  const env = { hits: (p, h) => Place.hits(arena, p, h, r), free: (p, h) => Place.free(arena, p, h, r), autohop: true };
  const s = Move.make([0, 0, -9.3]);
  assert.equal(env.hits(s.p, H), true, "starts in the wall");
  const out = Place.free(arena, s.p, H, r);
  assert.ok(out && !env.hits(out, H) && Math.hypot(out[0] - s.p[0], out[2] - s.p[2]) < 1.5, `near and free: ${out}`);
  const was = s.p.slice();
  for (let i = 0; i < 60; i++) Move.step(s, { yaw: 0, fwd: -1, side: 0, jump: false, boost: null }, env);
  assert.equal(env.hits(s.p, H), false);
  assert.ok(Math.hypot(s.p[0] - was[0], s.p[2] - was[2]) > 1, `moves: ${s.p}`);
});

// (the yard's weeds, 2026-12-17) a `soft` material's blocks are built and
// drawn but not in the way: the server's place.rs pins the same
test("soft blocks are built and drawn but bodies stand through them", () => {
  const text = "plan 0\nfield -4000 -1500 -4000 4000 4000 4000\nmaterial floor earth earth 87 92 102 0 1600\nmaterial weed earth grass 108 116 62 22 600\nmaterial stone stone ashlar 150 146 132 10 2300\nsoft weed\nground 250 -1500 4000 0 1 floor floor 4000 0\nbox weed-1 weed 1000 0 1000 1020 200 1020 20 200 20 0 0\nbox stone-1 stone -1020 0 -1020 -1000 200 -1000 20 200 20 0 0\nanchor player 0 0 -2000 0\nanchor clone 0 0 2000 0\nanchor rack 0 0 -3000 0\nanchor stand -3000 0 0 0\n";
  const b = Place.build(Place.parse(text));
  assert.equal(b.count, b.groundCount + 2);
  assert.equal(Place.groundAt(b, 1.01, 1.01), 0, "the weed");
  assert.equal(Place.groundAt(b, -1.01, -1.01), 0.2, "the stone");
  let drawn = 0;
  for (const c of Place.mesh(b).values()) drawn += c.faces;
  assert.ok(drawn > 0);
});

// (level loading, 2026-12-18) a face wholly covered by a touching block of
// another part is not drawn, and shows again when that block is gone
test("faces hidden by a neighbour part are not drawn, and show when it goes", () => {
  const text = "plan 0\nfield -4000 -1500 -4000 4000 4000 4000\nmaterial floor earth earth 87 92 102 0 1600\nmaterial stone stone ashlar 150 146 132 10 2300\nground 250 -1500 4000 0 1 floor floor 4000 0\nbox a stone 0 0 0 500 500 500 500 500 500 0 0\nbox b stone 500 0 0 1000 500 500 500 500 500 0 0\nanchor player 0 0 -2000 0\nanchor clone 0 0 2000 0\nanchor rack 0 0 -3000 0\nanchor stand -3000 0 0 0\n";
  const b = Place.build(Place.parse(text));
  const a = b.groundCount, nb = b.groundCount + 1;
  const facesOf = (id) => { let n = 0; for (const c of Place.mesh(b)) for (let q = 0; q < c.faces; q++) if (c.block[4 * q] === id) n++; return n; };
  assert.equal(facesOf(a), 4, "a: not its foot, not the face against b");
  const changed = Place.apply(b, [[nb, Place.GONE, 0]]);
  const { keys } = Place.redraw(b, changed);
  let n = 0;
  for (const c of Place.mesh(b, { keys })) for (let q = 0; q < c.faces; q++) if (c.block[4 * q] === a) n++;
  assert.equal(n, 5, "a's face against b shows once b is gone");
});
