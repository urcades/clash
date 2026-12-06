// Walls and floor (the force model, slice 5): an edge that stops, a point
// that sticks, pulling it free, and the arm's hold against a surface.
import { test } from "node:test";
import assert from "node:assert/strict";
import { rig } from "../tools/record-strike-lines.mjs";
import { ALL_ARMS } from "../tools/swing-physics.mjs";
import { load } from "./load.mjs";

load(["weapons.js", "live.js"]);
const { Live, Attack, Rig, Motion } = globalThis;
const p = (name, from_mm, to_mm, width_mm, thickness_mm, material) => ({ name, from_mm, to_mm, width_mm, thickness_mm, material });
const zone = (from_mm, to_mm, contact, extra = {}) => ({ from_mm, to_mm, contact, half_thickness_mm: 2, contact_area: 40, pointed: false, soft: false, spikes: 0, ...extra });
// (live.test.mjs's seed rows)
const ROWS = {
  broadsword: { grip_mm: 120, length_mm: 900, hands: 1, zones: [zone(0, 900, "edged")], parts: [p("blade", 0, 900, 38, 3, "steel")] },
  katana: { grip_mm: 120, length_mm: 700, hands: 1, zones: [zone(0, 700, "edged", { pointed: true })], parts: [p("blade", 0, 700, 33, 4, "steel")] },
  sledgehammer: { grip_mm: 150, length_mm: 880, hands: 2, zones: [zone(0, 820, "blunt"), zone(820, 880, "blunt")], parts: [p("head", 820, 880, 130, 50, "iron")] },
  spear: { grip_mm: 800, length_mm: 1600, hands: 2, zones: [zone(0, 1300, "blunt"), zone(1300, 1600, "piercing", { pointed: true })], parts: [p("head", 1300, 1600, 32, 5, "steel")] },
};
const near = (a, b, d) => assert.ok(Math.abs(a - b) <= d, `${a} not within ${d} of ${b}`);

test("a weapon is out of the arena past a wall or under the floor, and is met where it crosses", () => {
  const inside = { base: [0, 1, 0], tip: [0, 1, 1] };
  assert.ok(Live.outOf(inside).depth < 0);
  const wall = Live.outOf({ base: [11, 1, 0], tip: [12.2, 1, 0] });
  assert.equal(wall.surface, "wall"); assert.equal(wall.end, "tip"); assert.deepEqual(wall.normal, [1, 0, 0]);
  near(wall.depth, 0.21, 1e-9);
  const floor = Live.outOf({ base: [0, 0.5, 0], tip: [0, -0.1, 1] });
  assert.equal(floor.surface, "floor"); assert.deepEqual(floor.normal, [0, -1, 0]);
  // above the walls' top a weapon is over them, not in them
  assert.ok(Live.outOf({ base: [11, 4.5, 0], tip: [12.5, 4.6, 0] }).depth < 0);
  // swept from inside to past the −z wall: met a third of the way
  const b0 = { base: [0, 1, -10.5], tip: [0, 1, -11.49] }, b1 = { base: [0, 1, -10.5], tip: [0, 1, -12.99] };
  near(Live.crossing(b0, b1), 1 / 3, 0.01);
  // a weapon that starts in a wall is not met by it
  assert.equal(Live.crossing(b1, b0), -1);
  assert.equal(Live.crossing(b0, b0), -1);
});

test("a strike's path is cut where it meets a wall: nothing past the stop is sent", () => {
  const s = (z) => ({ base: [0, 1, z + 1], tip: [0, 1, z], thrust: true });
  const path = [s(-10), s(-11), s(-11.5), s(-12.5), s(-13)];
  const c = Live.cutAtWalls(path);
  assert.equal(c.cut, true);
  assert.equal(c.samples.length, 4);
  near(c.samples[3].tip[2], -(12 - Live.SKIN), 1e-4); // (on the wall, not past it)
  assert.equal(c.samples[3].thrust, true); // (its flags kept)
  near(c.kept, 2.49, 0.01);
  for (const q of c.samples) assert.ok(Live.outOf(q).depth <= 1e-4);
  // a path clear of every surface is the same path
  const clear = [s(-1), s(-2), s(-3)];
  assert.equal(Live.cutAtWalls(clear).samples, clear);
  assert.equal(Live.cutAtWalls(clear).cut, false);
});

test("a point driven in along its length fast enough sticks; an edge, a slow point or one across does not", () => {
  const axis = [0, 0, -1], wall = [0, 0, -1];
  assert.ok(Live.sticks(ROWS.spear, "tip", [0, 0, -5], axis, wall));
  assert.ok(Live.sticks(ROWS.katana, "tip", [0, 0, -4], axis, wall)); // (a pointed blade's thrust)
  assert.ok(!Live.sticks(ROWS.spear, "tip", [0, 0, -2.8], axis, wall)); // (a walk's speed: it just stops)
  assert.ok(!Live.sticks(ROWS.broadsword, "tip", [0, 0, -6], axis, wall)); // (no point)
  assert.ok(!Live.sticks(ROWS.sledgehammer, "tip", [0, 0, -6], axis, wall));
  assert.ok(!Live.sticks(ROWS.spear, "tip", [-6, 0, -1], axis, wall)); // (swept across: an edge's meeting)
  assert.ok(!Live.sticks(ROWS.spear, "base", [0, 0, -6], axis, wall));
  assert.ok(!Live.sticks(ROWS.spear, "tip", [0, 0, -6], axis, [1, 0, 0])); // (glancing a side wall)
});

test("pulling free is short: longer the faster it went in, shorter with two hands or a stronger arm", () => {
  const one = Live.push(1, 1), two = Live.push(2, 1), tired = Live.push(1, 0.6);
  const at = (v, tau) => Live.pullMs(v, tau);
  assert.equal(at(Live.STICK_SPEED, one), 550);
  assert.ok(at(Live.STICK_SPEED, two) < at(Live.STICK_SPEED, one));
  assert.ok(at(Live.STICK_SPEED, tired) > at(Live.STICK_SPEED, one));
  assert.ok(at(8, one) > at(Live.STICK_SPEED, one));
  for (const v of [0, 3.5, 6, 10, 30]) for (const tau of [one, two, tired, Live.push(1, 0)]) {
    const ms = at(v, tau);
    assert.ok(ms >= 300 && ms <= 1200, `${v} ${tau} ${ms}`);
  }
});

// The rig posed as the duel simulator poses it: the arm turned by the
// trailing state's offset (Attack.lagArm), the spear in two hands.
function posed(row, yaw, dy, dp, pos = [1, 0, 2]) {
  const a = Motion.angles(rig, { speed: 0, stride: 0, air: 0, boost: 0, t: 3 });
  Attack.carry(rig, a, row, "right", 2);
  Rig.clamp(rig, a);
  Attack.lagArm(rig, a, "right", dy, dp);
  const b = Rig.matrices(rig, { pos, yaw, pitch: 0, roll: 0, lift: 0 }, a);
  const i = rig.parts.findIndex((p) => p.id === "upper-right-arm");
  return { blade: Attack.blade(rig, b, row, "right"), sh: [b[16 * i + 12], b[16 * i + 13], b[16 * i + 14]] };
}

test("the arm's turn moves a point as turnGrad says (yaw to the left, pitch up), any facing", () => {
  const row = ALL_ARMS.weapons.spear, e = 1e-3;
  for (const yaw of [0, 1, -2.2]) {
    const p = posed(row, yaw, 0.1, 0.1), g = Live.turnGrad(p.blade.tip, p.sh, yaw);
    const ny = posed(row, yaw, 0.1 + e, 0.1).blade.tip.map((x, k) => (x - p.blade.tip[k]) / e);
    const np = posed(row, yaw, 0.1, 0.1 + e).blade.tip.map((x, k) => (x - p.blade.tip[k]) / e);
    for (let k = 0; k < 3; k++) { near(g.dy[k], ny[k], 0.05); near(g.dp[k], np[k], 0.1); }
  }
});

test("a trailing weapon is held out of a wall: no further in, its speed into it lost, a little back", () => {
  const row = ALL_ARMS.weapons.spear, yaw = Math.PI; // (facing +z)
  // stood so the spear's tip is 5 cm from the +z wall
  const free = posed(row, yaw, 0, 0, [0, 0, 0]), pos = [0, 0, 12 - Live.SKIN - free.blade.tip[2] - 0.05];
  const p = posed(row, yaw, 0, 0, pos), s = Live.create(yaw, 0);
  const wall = Live.wallOf(s, p.blade, p.sh, yaw, pos);
  assert.ok(wall && wall.depth < 0 && wall.surface === "wall");
  // the arm has turned it 0.2 rad on toward the wall (along the depth's
  // gradient), turning on at 4 rad/s
  const gl = Math.hypot(wall.g[0], wall.g[1]), u = [wall.g[0] / gl, wall.g[1] / gl];
  s.yaw = Live.wrap(yaw + u[0] * 0.2); s.pitch = u[1] * 0.2; s.wy = u[0] * 4; s.wp = u[1] * 4;
  assert.ok(Live.outOf(posed(row, yaw, u[0] * 0.2, u[1] * 0.2, pos).blade).depth > 0.03); // (unheld, it would be in)
  const h = Live.against(s, wall, pos);
  assert.ok(h && h.speed > 0, JSON.stringify(h));
  // where it is held now, its tip is on the wall, not in it
  const now = posed(row, yaw, Live.wrap(s.yaw - yaw), s.pitch, pos);
  assert.ok(Live.outOf(now.blade).depth < 0.02, `${Live.outOf(now.blade).depth}`);
  // its turning now goes back out, a fifth as fast as it came in
  const back = s.wy * wall.g[0] + s.wp * wall.g[1];
  near(back, -Live.WALL_BOUNCE * h.speed, 1e-6);
  // well clear, nothing is held
  const s2 = Live.create(yaw, 0);
  assert.equal(Live.against(s2, wall, pos), null);
});

test("a stuck weapon is held where it stuck as its holder moves within reach", () => {
  const row = ALL_ARMS.weapons.spear, yaw = Math.PI, pos = [0, 0, 10];
  const p0 = posed(row, yaw, 0, 0, pos), want = p0.blade.tip.slice();
  // the holder steps 20 cm to its side: turned back, the tip comes back to it
  const pos1 = [0.2, 0, 10];
  let dy = 0, dp = 0, p = posed(row, yaw, dy, dp, pos1);
  const far0 = Math.hypot(...p.blade.tip.map((x, k) => x - want[k]));
  for (let i = 0; i < 4; i++) { const t = Live.holdAt(p.blade.tip, want, p.sh, yaw); dy += t.yaw; dp += t.pitch; p = posed(row, yaw, dy, dp, pos1); }
  const far = Math.hypot(...p.blade.tip.map((x, k) => x - want[k]));
  assert.ok(far0 > 0.15 && far < 0.08, `${far0} -> ${far}`); // (two turns hold a point but not its depth along the weapon)
});

test("the pull begins on a click, a look away or a step past reach, and frees it after its time", () => {
  const st = () => ({ at: [0, 1, -12], sh: [0, 1.4, -10.5], yaw: 0, pullAt: null, pullMs: 500 });
  assert.ok(!Live.pulls(st(), { lookYaw: 0.5, sh: [0.1, 1.4, -10.5] }));
  assert.ok(Live.pulls(st(), { click: true }));
  assert.ok(Live.pulls(st(), { lookYaw: 1.2 }));
  assert.ok(Live.pulls(st(), { sh: [0, 1.4, -10.1] }));
  const s = st();
  s.pullAt = 1000;
  assert.ok(!Live.pulls(s, { click: true })); // (already pulling)
  assert.ok(!Live.freed(s, 1499));
  assert.ok(Live.freed(s, 1500));
});

test("the clone steps off a wall that stopped its swing", () => {
  assert.deepEqual(Live.shyGoal([11, 0], [1, 0, 0]), [10.2, 0]);
  assert.deepEqual(Live.shyGoal([0, -11.2], [0, 0, -1]).map((x) => +x.toFixed(6)), [0, -10.4]);
  assert.equal(Live.shyGoal(null, [1, 0, 0]), null);
});

test("(the arena, slice 4) by the block's matter: a point sticks in what bites and not in stone; an edge's cut bites into timber and lodges", () => {
  const axis = [0, 0, -1], wall = [0, 0, -1];
  const timber = { edge: 90, blow: 140, point: 120, wearPm: 250, most: 4, bite: 5 }, cobble = { ...timber, bite: 0 };
  assert.ok(Live.sticks(ROWS.spear, "tip", [0, 0, -5], axis, wall, timber));
  assert.ok(!Live.sticks(ROWS.spear, "tip", [0, 0, -5], axis, wall, cobble), "stone: it stops");
  assert.ok(Live.sticks(ROWS.spear, "tip", [0, 0, -5], axis, wall, null), "no matter row: as before");
  // a sword cut across into a post: across its axis, fast enough
  const across = [1, 0, 0];
  assert.ok(Live.bites(ROWS.broadsword, [0, 0, -8], across, wall, timber));
  assert.ok(!Live.bites(ROWS.broadsword, [0, 0, -4], across, wall, timber), "too slow");
  assert.ok(!Live.bites(ROWS.broadsword, [0, 0, -8], across, wall, cobble), "stone does not bite");
  assert.ok(!Live.bites(ROWS.broadsword, [0, 0, -8], across, wall, null), "the old room: never");
  assert.ok(!Live.bites(ROWS.sledgehammer, [0, 0, -8], across, wall, timber), "no edge");
  assert.ok(!Live.bites(ROWS.broadsword, [0, 0, -8], [0, 0, -1], wall, timber), "a thrust: sticks, if pointed");
});
