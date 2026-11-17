// The clever clone's second slice (feet.js, stage 3E): disarmed it goes
// for a weapon, round the player; badly hurt it keeps away; helpless it
// keeps as far off as it can and never strikes.
import test from "node:test";
import assert from "node:assert/strict";
import { rig, PLAYER, CLONE } from "../tools/record-strike-lines.mjs";
import { ARMS } from "../tools/record-clash-lines.mjs";
import { load } from "./load.mjs";

load(["rack.js", "wind.js", "mind.js", "bout.js", "feet.js"]);
const { Feet, Mind, Bout, Clone, Move, Rack } = window;

const KNOBS = { light: 0.6, heavy: 0.25, charged: 0.15, pauseMin: 400, pauseMax: 900, chargeMs: 800, cloneRest: 200, cloneReady: 700 };
const CLEVER = { ...KNOBS, mind: 1, skill: 5, bold: 0.4, fear: 0.6 };
const SWORD = 1.3186, BARE = 0.6; // (reaches near the tools' rows: only their size matters here)
const lcg = (seed) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const toward = (a, b) => Math.atan2(a[0] - b[0], a[2] - b[2]);
function view(self = {}, other = {}, top = {}) {
  const v = {
    fighting: true,
    self: { pos: [0, 0, 0], yaw: 0, posture: 0, alive: true, awake: true, grasp: { left: true, right: true }, armed: true, reach: 1.4, radius: 0.3, swinging: false, readyAt: 0, style: "blade", hand: "right", ...self },
    other: { pos: [0, 0, -1.2], radius: 0.3, alive: true, awake: true, down: false, chest: 1.3, top: 1.8, reach: SWORD, yaw: 0, ...other },
    items: [], rack: [], ...top,
  };
  if (!("yaw" in self)) v.self.yaw = toward(v.self.pos, v.other.pos);
  return v;
}
const ALL = 0xff; // every caps bit: grasps, legs, conscious, alive, eyes
const without = (...bits) => bits.reduce((c, b) => c & ~(1 << b), ALL);
const NAMES = ["head", "neck", "torso", "hips", "upper-left-arm", "lower-left-arm", "left-hand", "left-fingers", "upper-right-arm", "lower-right-arm", "right-hand", "right-fingers", "left-leg", "left-foot", "right-leg", "right-foot"];
const WHOLE = (1 << NAMES.length) - 1;
const body = (extra = {}) => ({ caps: ALL, parts: WHOLE, names: NAMES, breaks: [], wounds: [], lungsPm: 1000, ...extra });

// A seeded bout at 60 Hz with takes: the clone walks to its feet's goals
// (Clone.step at its full walk, 1.6 m/s, or its pace), a take ends it.
function run(seconds, { self = {}, player, face = () => Math.PI, down = () => false, items = [], rack = [], knobs = CLEVER, seed = 3, start = [0, 0, 4], yours = SWORD } = {}) {
  const s = Clone.create(), rng = lcg(seed), f = Feet.create(), dt = 1 / 60, frames = [];
  s.pos = start.slice();
  s.yaw = Math.PI;
  const m = Mind.rested(0, knobs, rng);
  for (let i = 0; i < seconds * 60; i++) {
    const now = i * 1000 * dt, at = player(now, s.pos);
    const v = view({ pos: s.pos.slice(), yaw: s.yaw, ...self }, { pos: at, reach: yours, yaw: face(now, s.pos), down: down(now) }, { items, rack });
    const r = Feet.decide(f, m, v, knobs, now, rng);
    frames.push({ now, r, pos: s.pos.slice(), at: at.slice(), dist: Math.hypot(s.pos[0] - at[0], s.pos[2] - at[2]) });
    if (r.take !== null && r.take !== undefined) break;
    Clone.step(s, dt, at, 0, { goal: r.goal, face: r.face, walk: Number.isFinite(r.pace) ? Math.min(1.6, r.pace) : 1.6 });
  }
  return frames;
}
const DISARMED = { armed: false, reach: BARE, style: null, empty: { left: true, right: true } };
const still = (p) => () => p.slice();

test("disarmed_with_a_weapon_on_the_floor_behind_it_it_turns_and_takes_it", () => {
  // the player north of it facing it; a sword 3 m south, behind the clone
  const frames = run(10, { self: DISARMED, player: still([0, 0, 2]), face: () => Math.PI, items: [{ id: 41, pos: [0, 0, 7], weapon: true }] });
  const last = frames[frames.length - 1];
  assert.equal(last.r.take, 41, `no take in ${frames.length} frames`);
  assert.equal(last.r.takeHand, "right");
  assert.ok(frames.some((x) => x.r.intent === "rearm"));
  // it went away from the player to it, and never struck on the way
  assert.ok(frames.every((x) => x.r.attack === null));
  assert.ok(Math.hypot(last.pos[0], last.pos[2] - 7) <= Rack.ITEM_REACH);
});

test("a_weapon_beyond_the_player_it_goes_round_never_within_the_danger_distance_and_takes_it", () => {
  const D = SWORD + Feet.DANGER_PAD;
  for (const seed of [1, 2, 3, 4]) {
    // the player between the clone and the weapon, facing the clone
    const frames = run(40, { self: DISARMED, player: still([0, 0, 0]), face: () => Math.PI, items: [{ id: 42, pos: [0.2 * seed - 0.5, 0, -5] }].map((it) => ({ ...it, weapon: true })), seed });
    const last = frames[frames.length - 1];
    assert.equal(last.r.take, 42, `seed ${seed}: no take`);
    for (const x of frames) assert.ok(x.dist >= D - 1e-6, `seed ${seed}: ${x.dist} at ${x.now}`);
    // round the player's back: its path crossed z = 0 on one side, not through
    assert.ok(frames.every((x) => x.r.attack === null && Feet.inside(x.r.goal)));
  }
});

test("the_player_standing_on_the_only_weapon_it_holds_off_then_goes_when_they_are_down_or_turned_away", () => {
  const items = [{ id: 43, pos: [0, 0, 0], weapon: true }];
  // facing it the whole time: it holds off, never steps in, never takes
  const facing = (t, c) => Math.atan2(-c[0], -c[2]);
  const held = run(15, { self: DISARMED, player: still([0, 0, 0]), face: facing, items });
  for (const x of held) assert.ok(x.r.take === null && x.r.intent === "rearm" && x.r.mode === "rearm", `it waits: ${JSON.stringify(x)}`);
  assert.ok(held.slice(300).every((x) => x.dist > Feet.strike(BARE, 0.6) + 0.3), "it holds off");
  // turned away after 5 s: it goes and takes it
  const away = run(15, { self: DISARMED, player: still([0, 0, 0]), face: (t, c) => (t < 5000 ? facing(t, c) : facing(t, c) + Math.PI), items });
  assert.equal(away[away.length - 1].r.take, 43);
  assert.ok(away[away.length - 1].now >= 5000);
  // down after 5 s: the same
  const down = run(15, { self: DISARMED, player: still([0, 0, 0]), face: facing, down: (t) => t >= 5000, items });
  assert.equal(down[down.length - 1].r.take, 43);
});

test("a_two_handed_row_with_one_grasping_hand_is_not_chosen", () => {
  const one = { ...DISARMED, grasp: { left: false, right: true } };
  const items = [{ id: 50, pos: [0, 0, 5], weapon: true, two: true }, { id: 51, pos: [6, 0, 4], weapon: true }];
  assert.deepEqual(Feet.arsenal({ items, rack: [] }, view(one).self).map((k) => k.id), [51]);
  assert.equal(run(20, { self: one, player: still([0, 0, -2]), items }).pop().r.take, 51);
  // with both hands it takes the nearer, two-handed one
  assert.equal(run(20, { self: DISARMED, player: still([0, 0, -2]), items }).pop().r.take, 50);
  // the real rows: the spear has a one-handed grip, so it is not two-only
  const v = Bout.view(Bout.fighter(CLONE, PLAYER), true, { pos: [0, 0, 2], yaw: 0, posture: 0, caps: null, holds: new Map(), arms: ARMS, radius: Move.BODY_RADIUS }, { id: PLAYER, pos: [0, 0, 0], posture: 0, caps: null, radius: 0.3 }, [{ id: 9, pos: [0, 0, 3], row: ARMS.weapons.spear, rowId: "spear" }], rig);
  assert.equal(v.items[0].two, false);
});

const holdsBy = (entries) => new Map(entries.map(([hand, item, weapon]) => [`${CLONE}:${hand === "right" ? 1 : 0}`, { item, weapon }]));
const realView = (entries, rack) => Bout.view(Bout.fighter(CLONE, PLAYER), true, { pos: [0, 0, 2], yaw: 0, posture: 0, caps: null, holds: holdsBy(entries), arms: ARMS, radius: Move.BODY_RADIUS }, { id: PLAYER, pos: [0, 0, 0], posture: 0, caps: null, radius: 0.3 }, [], rig, rack);

test("a_shield_alone_is_disarmed_and_gloves_worn_are_armed", () => {
  const rack = Rack.SPAWN();
  const shield = realView([["left", 8, "round-shield"]], rack);
  assert.equal(shield.self.armed, false);
  // the racks' weapons are its to take (not the gloves, not the shields):
  // the player's and, stage 3E-5, its own (places 9..13), each stood at
  // in front of its own wall
  const kit = Feet.arsenal(shield, shield.self);
  assert.deepEqual(kit.map((k) => k.id).sort((x, y) => x - y), [1, 2, 3, 4, 9, 10, 11, 12, 13]);
  assert.ok(kit.every((k) => (k.id >= 9 ? k.at[1] > 0 : k.at[1] < 0)));
  assert.ok(kit.every((k) => k.from === "rack" && k.hand === "right" && Feet.inside(k.at) && Math.hypot(k.at[0] - k.pos[0], k.at[1] - k.pos[1]) <= Rack.REACH));
  // the shield in its only grasping hand: given up for the weapon
  assert.ok(Feet.arsenal(shield, { ...shield.self, grasp: { left: true, right: false } }).every((k) => k.hand === "left"));
  const gloves = realView([["left", 7, "gloves"], ["right", 7, "gloves"]], rack);
  assert.equal(gloves.self.armed, true);
  const r = Feet.decide(Feet.create(), Mind.create(), { ...gloves, self: { ...gloves.self, pos: [0, 0, 2] } }, CLEVER, 0, () => 0.5);
  assert.notEqual(r.mode, "rearm");
  // the take line at the rack
  assert.equal(Bout.takeLine({ id: CLONE }, 3, null, [], "right", "rack"), "swap 2 rack 3 1");
  assert.equal(Bout.takeLine({ id: CLONE }, 41, null, [], "right"), "swap 2 floor 41 1");
});

test("it_walks_to_the_rack_and_takes_there", () => {
  const rack = [{ place: 3, item: 5, pos: Rack.places()[3].pos, weapon: true, two: false }];
  const frames = run(30, { self: DISARMED, player: still([4, 0, 4]), face: () => 0, rack, start: [0, 0, 0] });
  const last = frames[frames.length - 1];
  assert.equal(last.r.take, 3);
  assert.equal(last.r.takeFrom, "rack");
  assert.equal(last.r.takeItem, 5);
  assert.ok(frames.every((x) => Feet.inside(x.r.goal)));
});

test("no_grasping_hand_it_is_helpless_keeps_away_and_never_strikes", () => {
  const self = { armed: false, reach: BARE, grasp: { left: false, right: false } };
  // the player walks at it at 1.2 m/s for 60 s
  const p = [0, 0, 0];
  const player = (now, clone) => {
    const gx = clone[0] - p[0], gz = clone[2] - p[2], l = Math.hypot(gx, gz), step = Math.min(l, 1.2 / 60);
    if (l > 1e-9) { p[0] += (gx / l) * step; p[2] += (gz / l) * step; }
    return p.slice();
  };
  const frames = run(60, { self, player, items: [{ id: 60, pos: [1, 0, 3], weapon: true }] });
  for (const x of frames) {
    assert.ok(x.r.intent === "helpless" && x.r.attack === null && x.r.take === null, JSON.stringify(x.r));
    assert.ok(Feet.inside(x.r.goal) && Math.abs(x.pos[0]) <= Clone.LIMIT + 1e-9 && Math.abs(x.pos[2]) <= Clone.LIMIT + 1e-9);
    assert.ok(!(Math.abs(x.pos[0]) < 2.5 && x.pos[2] < -12 + 1.0), `at the rack ${x.pos}`);
  }
  // and, standing still, it ends far off along a wall, out of the corners
  const far = run(30, { self, player: still([0, 0, 0]) });
  const end = far[far.length - 1].pos, r = Clone.LIMIT;
  assert.ok(far[far.length - 1].dist > 9, `${end}`);
  assert.ok(!(Math.abs(end[0]) > r - 2 && Math.abs(end[2]) > r - 2), `cornered at ${end}`);
  // disarmed with nothing to take: helpless only past HELPLESS_HURT
  const bare = (b) => Feet.decide(Feet.create(), Mind.create(), view({ ...DISARMED, pos: [0, 0, 3], body: b }, { pos: [0, 0, 0], yaw: Math.PI }), CLEVER, 0, () => 0.5).intent;
  assert.notEqual(bare(body()), "helpless");
  assert.equal(bare(body({ lungsPm: 0, caps: without(6, 7), parts: WHOLE & ~(1 << 2) })), "helpless");
});

test("how_hurt_reads_each_fact", () => {
  const H = (b) => Feet.hurt(body(b)).hurt;
  assert.deepEqual(Feet.hurt(null), { hurt: 0, side: null });
  assert.equal(H({}), 0);
  assert.equal(H({ caps: null }), 0);
  assert.equal(H({ caps: without(0) }), 200); // a hand that cannot grasp
  assert.equal(Feet.hurt(body({ caps: without(0) })).side, "left");
  assert.equal(H({ caps: without(1, 0) }), 400);
  assert.equal(H({ caps: without(7) }), 120); // an eye lost
  assert.equal(Feet.hurt(body({ caps: without(7) })).side, "right");
  assert.equal(H({ caps: without(2) }), 250); // a leg that cannot stand
  assert.equal(H({ breaks: [{ part: 14, segment: 1, level: 2 }] }), 150); // a leg broken
  assert.equal(H({ breaks: [{ part: 13, segment: 0, level: 1 }] }), 60); // cracked
  assert.equal(H({ breaks: [{ part: 4, segment: 0, level: 2 }] }), 0); // (an arm's break: its grasp says it)
  assert.equal(H({ parts: WHOLE & ~(1 << 2) }), 100); // the torso disabled
  assert.equal(H({ wounds: [{ size: 12, cls: 1, severed: false, ageMs: 0 }] }), 120); // a fresh wound
  assert.equal(H({ wounds: [{ size: 6, cls: 1, severed: false, ageMs: 0 }] }), 60);
  assert.equal(H({ wounds: [{ size: 12, cls: 1, severed: false, ageMs: 14000 }] }), Math.round(120 / Math.E)); // older bleeds less
  assert.equal(H({ wounds: [{ size: 12, cls: 1, severed: false, ageMs: Infinity }] }), 0);
  assert.equal(H({ wounds: [{ size: 12, cls: 2, severed: true, ageMs: 0 }] }), 240);
  assert.equal(H({ wounds: Array(9).fill({ size: 12, cls: 1, severed: false, ageMs: 0 }) }), 300); // at most
  assert.equal(H({ lungsPm: 600 }), 100); // lungs lost
  assert.equal(H({ caps: without(0, 1, 2, 3, 6, 7), lungsPm: 0 }), 1000); // at most 1000
});

const holdOf = (b, knobs = CLEVER) => {
  const v = view({ pos: [0, 0, 3], reach: 1.4, body: b }, { pos: [0, 0, 0], yaw: Math.PI });
  const r = Feet.decide(Feet.create(), Mind.create(), v, knobs, 0, () => 0.5);
  return Math.hypot(r.goal[0], r.goal[1]);
};
const HALF = body({ caps: without(6), lungsPm: 0 }); // 120 + 250 = 370
const MOST = body({ caps: without(0, 6, 7), lungsPm: 0, parts: WHOLE & ~(1 << 2) & ~(1 << 3) }); // 200 + 240 + 250 + 200 = 890

test("hurt_moves_the_feet_their_way_and_the_knob_at_0_or_a_scratch_moves_nothing", () => {
  assert.equal(Feet.hurt(HALF).hurt, 370);
  assert.equal(Feet.hurt(MOST).hurt, 890);
  const none = holdOf(null);
  assert.ok(holdOf(HALF) > none + 0.2 && holdOf(MOST) > holdOf(HALF), `${none} ${holdOf(HALF)} ${holdOf(MOST)}`);
  const f0 = Feet.figures(0), fh = Feet.figures(Feet.care(500, CLEVER)), fm = Feet.figures(Feet.care(1000, CLEVER));
  assert.deepEqual(f0, { margin: 0, band: 1, dwell: 1, openOnly: false });
  assert.ok(fh.margin < fm.margin && fh.band > fm.band && fh.dwell < fm.dwell && fm.openOnly);
  // a bold clone is less moved
  assert.ok(Feet.care(800, { ...CLEVER, bold: 1 }) < Feet.care(800, CLEVER) && Feet.care(800, CLEVER) < Feet.care(800, { ...CLEVER, bold: 0 }));
  // below the floor, or the knob at 0 (or not told): nothing changes, over a whole bout
  const bout = (b, knobs) => {
    const s = Clone.create(), rng = lcg(7), f = Feet.create(), m = Mind.rested(0, knobs, rng), out = [];
    s.pos = [0, 0, 4];
    for (let i = 0; i < 600; i++) {
      const now = (i * 1000) / 60, r = Feet.decide(f, m, view({ pos: s.pos.slice(), yaw: s.yaw, body: b }, { pos: [Math.sin(now / 900), 0, 0], yaw: now / 1500 }), knobs, now, rng);
      Clone.step(s, 1 / 60, [0, 0, 0], 0, { goal: r.goal, face: r.face, walk: Number.isFinite(r.pace) ? Math.min(1.6, r.pace) : 1.6 });
      out.push([r.goal, r.face, r.attack, r.pace, r.intent]);
    }
    return out;
  };
  const plain = bout(null, CLEVER);
  assert.equal(Feet.hurt(body({ caps: without(6) })).hurt, 120);
  assert.deepEqual(bout(body({ caps: without(6) }), CLEVER), plain, "a scratch");
  assert.deepEqual(bout(MOST, { ...CLEVER, fear: 0 }), plain, "fear 0");
  const { fear, ...untold } = CLEVER;
  assert.deepEqual(bout(MOST, untold), plain, "not told");
  assert.notDeepEqual(bout(MOST, CLEVER), plain);
});

test("badly_hurt_it_steps_in_less_and_only_when_the_player_is_open", () => {
  const steps = (b, face) => run(40, { player: still([0, 0, 0]), face, self: { reach: 1.4, body: b } }).filter((x, k, a) => x.r.intent === "in" && (k === 0 || a[k - 1].r.intent !== "in")).length;
  const whole = steps(null, () => Math.PI);
  assert.ok(whole >= 5, `${whole}`);
  assert.ok(Feet.care(Feet.hurt(MOST).hurt, CLEVER) >= Feet.OPEN_CARE);
  assert.equal(steps(MOST, () => Math.PI), 0, "never while the player faces it");
  const open = steps(MOST, () => 0);
  assert.ok(open > 0 && open < steps(null, () => 0), `${open}`);
});

test("it_keeps_its_hurt_side_away", () => {
  for (const [b, sign] of [[body({ caps: without(0, 6), lungsPm: 200 }), 1], [body({ caps: without(1, 7), lungsPm: 200 }), -1]]) {
    const v = view({ pos: [0, 0, 3], reach: 1.4, body: b }, { pos: [0, 0, 0], yaw: Math.PI });
    const r = Feet.decide(Feet.create(), Mind.create(), v, CLEVER, 0, () => 0.5);
    // its right side (cos face, −sin face) toward the player for a left hurt
    const right = [Math.cos(r.face), -Math.sin(r.face)], to = [0, -1];
    assert.ok(sign * (right[0] * to[0] + right[1] * to[1]) > 0.1, `${r.face}`);
    assert.ok(Math.abs(r.face - toward([0, 0, 3], [0, 0, 0])) <= Mind.FACING, "still within its blow's facing");
    assert.equal(r.intent, "evade");
  }
});

test("hurt_it_prefers_open_floor_to_a_corner", () => {
  // near the +x +z corner, the player inside: it circles out of the corner
  const v = view({ pos: [10, 0, 10.5], reach: 1.4, body: MOST }, { pos: [9, 0, 9], yaw: Math.PI / 4 });
  const r = Feet.decide(Feet.create(), Mind.create(), v, CLEVER, 0, () => 0.1);
  const open = (p) => -Math.abs(p[0]) - Math.abs(p[1]);
  const other = Feet.decide(Feet.create(), Mind.create(), v, { ...CLEVER, fear: 0 }, 0, () => 0.1);
  assert.ok(open(r.goal) >= open(other.goal) - 1e-9, `${r.goal} ${other.goal}`);
});

test("a_fixed_seed_gives_the_same_rearm_and_flight", () => {
  const go = () => run(20, { self: DISARMED, player: (t) => [Math.sin(t / 1000), 0, 0], face: (t) => t / 2000, items: [{ id: 70, pos: [0, 0, -6], weapon: true }] });
  assert.deepEqual(go(), go());
  const fl = () => run(20, { self: { armed: false, grasp: { left: false, right: false } }, player: (t) => [Math.sin(t / 1000), 0, 0] });
  assert.deepEqual(fl(), fl());
});
