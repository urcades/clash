// The clever clone's feet (feet.js, stage 3E-1 first slice): the measure
// from both reaches, holding off, circling toward the back, stepping in and
// out, the dials; and clone.mind 0 deciding exactly as the plain mind.
import test from "node:test";
import assert from "node:assert/strict";
import { rig, PLAYER, CLONE } from "../tools/record-strike-lines.mjs";
import { ARMS } from "../tools/record-clash-lines.mjs"; // (the tools' rows: every weapon, the gloves, the shields)
import { load } from "./load.mjs";

load(["rack.js", "wind.js", "mind.js", "bout.js", "feet.js"]);
const { Feet, Mind, Bout, Clone, Move } = window;

const KNOBS = { light: 0.6, heavy: 0.25, charged: 0.15, pauseMin: 400, pauseMax: 900, chargeMs: 800, cloneRest: 200, cloneReady: 700 };
const CLEVER = { ...KNOBS, mind: 1, skill: 5, bold: 0.4 };
const toward = (a, b) => Math.atan2(a[0] - b[0], a[2] - b[2]);
const lcg = (seed) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
function view(self = {}, other = {}, top = {}) {
  const v = {
    fighting: true,
    self: { pos: [0, 0, 0], yaw: 0, posture: 0, alive: true, awake: true, grasp: { left: true, right: true }, armed: true, reach: 1.4, radius: 0.3, swinging: false, readyAt: 0, style: "blade", hand: "right", ...self },
    other: { pos: [0, 0, -1.2], radius: 0.3, alive: true, awake: true, down: false, chest: 1.3, top: 1.8, reach: 1.9, yaw: 0, ...other },
    items: [], ...top,
  };
  if (!("yaw" in self)) v.self.yaw = toward(v.self.pos, v.other.pos);
  return v;
}
const flat = (pos, at) => Math.hypot(pos[0] - at[0], pos[1] - at[2]);

// Mind.decide's decisions for these views, recorded from the code before
// feet.js (three frames each, at 0, 500 and 2000 ms, seed 11).
const CASES = () => [
  view(), view({}, { pos: [0, 0, -5] }), view({ pos: [3, 0, 1] }, { pos: [-1, 0, -2] }), view({ swinging: true }),
  view({ wind: 100, capacity: 1000 }), view({}, { down: true, centre: [0, 0.3, -1.2], head: [0.8, 0.2, -1.2] }), view({ armed: false }, {}, { items: [{ id: 7, pos: [0.3, 0, 0.2], weapon: true }] }),
  view({}, {}, { fighting: false }), view({ reach: 0.61 }, { pos: [0, 0, -0.65] }),
];
const LIGHT = { kind: "light", holdMs: 0, height: 1.3, hand: "right" };
const D = (goal, face, attack, extra = {}) => ({ goal, face, attack, take: null, crouch: false, resting: false, ...extra });
const PLAIN = [
  D([0, -0.010000000000000009], 0, LIGHT), D([0, -3.81], 0, null), D([-0.04800000000000004, -1.286], 0.9272952180016122, null),
  D([0, -0.010000000000000009], 0, null), D([0, 1.32], 0, null, { resting: true }), D([0, -0.248], -0.45, null, { crouch: true }),
  D([0, -0.010000000000000009], 0, null, { take: 7, takeHand: "right" }), D(null, null, null), D([0, -0.050000000000000044], 0, LIGHT),
];

test("clone_mind_0_decides_exactly_as_the_plain_mind", () => {
  for (const knobs of [{ ...KNOBS, mind: 0, skill: 5, bold: 0.4 }, KNOBS, { ...KNOBS, mind: 1 }]) {
    CASES().forEach((v, i) => {
      const rng = lcg(11), m = Mind.create(), f = Feet.create();
      for (const now of [0, 500, 2000]) assert.deepEqual(Feet.decide(f, m, v, knobs, now, rng), PLAIN[i], `case ${i} at ${now}`);
    });
  }
});

// ---- the two reaches, from what each body holds ----
const holdsBy = (entries) => new Map(entries.map(([body, hand, item, weapon]) => [`${body}:${hand === "right" ? 1 : 0}`, { item, weapon }]));
// every loadout a body can hold: each weapon alone, the spear and the
// gloves in both hands, a weapon with a shield or a second weapon, a
// shield alone, nothing
const LOADOUTS = {
  nothing: [],
  broadsword: [["right", "broadsword"]], dagger: [["right", "dagger"]], mace: [["right", "mace"]], "morning-star": [["right", "morning-star"]],
  "spear (two hands)": [["right", "spear"], ["left", "spear"]], "spear (one hand)": [["right", "spear"]],
  gloves: [["right", "gloves"], ["left", "gloves"]],
  "broadsword + round shield": [["right", "broadsword"], ["left", "round-shield"]], "dagger + kite": [["right", "dagger"], ["left", "kite-shield"]],
  "mace + dagger": [["right", "mace"], ["left", "dagger"]], "round shield alone": [["left", "round-shield"]], "buckler alone": [["left", "buckler"]],
};
function both(mine, theirs) {
  let item = 10;
  const entries = [];
  for (const [body, list] of [[CLONE, mine], [PLAYER, theirs]]) {
    const ids = new Map();
    for (const [hand, weapon] of list) {
      if (!ids.has(weapon)) ids.set(weapon, item++);
      entries.push([body, hand, ids.get(weapon), weapon]);
    }
  }
  const me = { pos: [0, 0, 2], yaw: 0, posture: 0, caps: null, holds: holdsBy(entries), arms: ARMS, radius: Move.BODY_RADIUS };
  const you = { id: PLAYER, pos: [0, 0, 0], yaw: Math.PI, posture: 0, caps: null, radius: Move.BODY_RADIUS, chest: 1.3, top: 1.8 };
  return Bout.view(Bout.fighter(CLONE, PLAYER), true, me, you, [], rig);
}
const REACH = {};
for (const [name, list] of Object.entries(LOADOUTS)) REACH[name] = both(list, []).self.reach;

test("each_body_knows_both_reaches_for_every_loadout", () => {
  for (const [name, list] of Object.entries(LOADOUTS)) {
    const v = both(list, list);
    assert.ok(v.self.reach > 0, `${name}: its own ${v.self.reach}`);
    // the player's reach by the same rule and measure as its own
    assert.equal(v.other.reach, v.self.reach, name);
    // and its own does not depend on what the player holds
    assert.equal(both(list, LOADOUTS["spear (two hands)"]).self.reach, v.self.reach, name);
  }
  assert.ok(REACH["spear (two hands)"] > REACH.broadsword && REACH.broadsword > REACH.dagger && REACH.dagger > REACH.nothing, JSON.stringify(REACH));
  // the weapon hand's: a sword with a shield reaches as the sword alone
  assert.equal(REACH["broadsword + round shield"], REACH.broadsword);
  // not told who the player is: no reach of theirs
  const v = both([], []);
  const you = { pos: [0, 0, 0], posture: 0, caps: null, radius: Move.BODY_RADIUS };
  assert.equal(Bout.view(Bout.fighter(CLONE, PLAYER), true, { pos: [0, 0, 2], yaw: 0, posture: 0, caps: null, holds: new Map(), arms: ARMS, radius: 0.3 }, you, [], rig).other.reach, null);
  assert.equal(v.other.yaw, Math.PI);
});

test("the_measure_follows_both_reaches", () => {
  const radii = 2 * Move.BODY_RADIUS;
  for (const [name, r] of Object.entries(REACH)) {
    const s = Feet.strike(r, radii);
    assert.ok(Math.abs(s - Math.max(0.7 * r, radii)) < 1e-12, name);
    // the hold: just outside the player's reach, never inside its own strike
    for (const [them, y] of Object.entries(REACH)) {
      const h = Feet.hold(y, s, CLEVER);
      assert.ok(h >= y + 0.2 - 1e-12 && h >= s - 1e-12, `${name} against ${them}: ${h}`);
    }
  }
});

// The goal's distance from the player the clone holds at, standing at
// `dist` from a player holding a weapon of reach `yours`.
function holdOf(yours, dist = 2, knobs = CLEVER, mine = REACH.broadsword) {
  const v = view({ pos: [0, 0, dist], reach: mine }, { pos: [0, 0, 0], reach: yours, yaw: Math.PI });
  const r = Feet.decide(Feet.create(), Mind.create(), v, knobs, 0, () => 0.5);
  return flat(r.goal, [0, 0, 0]);
}

test("it_holds_a_spear_farther_off_than_a_sword_and_a_sword_than_a_dagger", () => {
  const spear = holdOf(REACH["spear (two hands)"]), sword = holdOf(REACH.broadsword), dagger = holdOf(REACH.dagger);
  assert.ok(spear > sword && sword > dagger, `${spear} ${sword} ${dagger}`);
  assert.ok(Math.abs(sword - (REACH.broadsword + 0.2)) < 1e-9, `${sword}`);
});

test("it_gives_ground_when_the_player_steps_in_and_follows_when_they_back_off", () => {
  const h = Feet.hold(REACH.broadsword, Feet.strike(REACH.broadsword, 0.6), CLEVER);
  const at = (dist) => {
    const v = view({ pos: [0, 0, dist], reach: REACH.broadsword }, { pos: [0, 0, 0], reach: REACH.broadsword, yaw: Math.PI });
    return Feet.decide(Feet.create(), Mind.create(), v, CLEVER, 0, () => 0.5);
  };
  // stepped in past the band (but outside its strike): back to the ring, at its full walk
  const near = at(h - 0.3);
  assert.ok(flat(near.goal, [0, 0, 0]) > h - 0.3 + 0.2 && near.pace === null && near.intent === "hold", JSON.stringify(near));
  // backed off: it follows, unhurried; far off it closes at its walk
  const off = at(h + 1);
  assert.ok(flat(off.goal, [0, 0, 0]) < h + 1 && off.pace === Feet.FOLLOW_PACE);
  assert.equal(at(h + 5).pace, null);
  // at its ring it circles, slowly
  const ring = at(h);
  assert.equal(ring.pace, Feet.CIRCLE_PACE);
  assert.ok(Math.abs(flat(ring.goal, [0, 0, 0]) - h) < 1e-9 && Math.abs(ring.goal[0]) > 0.3, JSON.stringify(ring.goal));
  // facing the player throughout, never striking from the ring
  for (const r of [near, off, ring]) assert.ok(Math.abs(r.face) < 1e-9 && r.attack === null);
});

test("it_circles_toward_the_players_back", () => {
  // the clone east of the player; the player faces north (−z, yaw 0):
  // its back is south, so the clone's goal goes round toward +z
  for (const seed of [1, 2, 3]) {
    const v = view({ pos: [1.6, 0, 0], reach: REACH.broadsword }, { pos: [0, 0, 0], reach: REACH.broadsword, yaw: 0 });
    const r = Feet.decide(Feet.create(), Mind.create(), v, CLEVER, 0, () => 0.1);
    assert.ok(r.goal[1] > 0.3, `${seed}: ${r.goal}`);
  }
  // facing south (yaw π) instead: round toward −z
  const v = view({ pos: [1.6, 0, 0], reach: REACH.broadsword }, { pos: [0, 0, 0], reach: REACH.broadsword, yaw: Math.PI });
  assert.ok(Feet.decide(Feet.create(), Mind.create(), v, CLEVER, 0, () => 0.1).goal[1] < -0.3);
  // over many seeded choices, toward the back about BACK_PREF of the time
  const rng = lcg(5);
  let back = 0;
  for (let i = 0; i < 1000; i++) if (Feet.decide(Feet.create(), Mind.create(), view({ pos: [1.6, 0, 0] }, { pos: [0, 0, 0], yaw: 0 }), CLEVER, 0, rng).goal[1] > 0) back++;
  assert.ok(Math.abs(back - 750) < 50, `${back}`);
});

// A seeded bout at 60 Hz: the clone (Clone.step to its feet's goals, its
// swings lasting SWING_MS, the plain mind's pause after) against a player
// at `player(t)` (or a function of the clone's place), facing `face(t)`.
const SWING_MS = 600;
function run(seconds, { player, face = () => 0, knobs = CLEVER, seed = 3, mine = REACH.broadsword, yours = REACH.broadsword, start = [0, 0, 4] } = {}) {
  const s = Clone.create(), rng = lcg(seed), f = Feet.create();
  s.pos = start.slice();
  let m = Mind.rested(0, knobs, rng), swingEnd = null;
  const frames = [];
  const dt = 1 / 60;
  for (let i = 0; i < seconds * 60; i++) {
    const now = i * 1000 * dt, at = player(now, s.pos);
    if (swingEnd !== null && now >= swingEnd) { Mind.swung(m, swingEnd, knobs, rng); swingEnd = null; }
    const v = view({ pos: s.pos.slice(), yaw: s.yaw, reach: mine, swinging: swingEnd !== null }, { pos: at, reach: yours, yaw: face(now) });
    const r = Feet.decide(f, m, v, knobs, now, rng);
    if (r.attack && swingEnd === null) swingEnd = now + SWING_MS;
    const walk = Number.isFinite(r.pace) ? Math.min(1.6, r.pace) : 1.6;
    Clone.step(s, dt, at, 0, { goal: r.goal, face: r.face, walk });
    frames.push({ now, r, pos: s.pos.slice(), at: at.slice(), dist: Math.hypot(s.pos[0] - at[0], s.pos[2] - at[2]) });
  }
  return frames;
}

test("it_steps_in_strikes_and_steps_out", () => {
  const frames = run(30, { player: () => [0, 0, 0] });
  const strike = Feet.strike(REACH.broadsword, 0.6), hold = Feet.hold(REACH.broadsword, strike, CLEVER);
  const blows = frames.filter((x) => x.r.attack);
  assert.ok(blows.length >= 5, `${blows.length} blows in 30 s`);
  // each blow from about its striking distance, not from its ring
  for (const b of blows) assert.ok(b.dist <= strike + Feet.STRIKE_SLACK + 1e-9, `${b.dist}`);
  // and between blows it goes back out to its ring
  let i = frames.indexOf(blows[0]), out = false;
  for (; i < frames.length && frames[i] !== blows[1]; i++) if (frames[i].dist >= hold - 0.15) out = true;
  assert.ok(out, "out to the ring between blows");
  // the phases run hold → in → out → hold
  const seq = frames.map((x) => x.r.intent).filter((p, k, a) => k === 0 || p !== a[k - 1]);
  assert.deepEqual(seq.slice(0, 4), ["hold", "in", "out", "hold"]);
  // it never stands in range: most of the time it is outside its strike
  const inside = frames.filter((x) => x.dist < strike + 0.2).length / frames.length;
  assert.ok(inside < 0.3, `${inside}`);
});

test("it_never_leaves_the_arena_nor_walks_into_the_rack_chased_into_every_corner", () => {
  // the player herds it toward each corner and the rack in turn, 15 s each,
  // walking at 2.8 m/s to stand 0.9 m on the far side of it from the target
  const targets = [[12, 12], [-12, 12], [-12, -12], [12, -12], [0, -12]];
  const p = [0, 0, 0];
  const player = (now, clone) => {
    const t = targets[Math.floor(now / 15000) % targets.length];
    const ux = clone[0] - t[0], uz = clone[2] - t[1], l = Math.hypot(ux, uz) || 1;
    const want = [clone[0] + (ux / l) * 0.9, clone[2] + (uz / l) * 0.9];
    const gx = want[0] - p[0], gz = want[1] - p[2], gl = Math.hypot(gx, gz), step = Math.min(gl, 2.8 / 60);
    if (gl > 1e-9) { p[0] += (gx / gl) * step; p[2] += (gz / gl) * step; }
    p[0] = Math.max(-11.6, Math.min(11.6, p[0])); p[2] = Math.max(-11.6, Math.min(11.6, p[2]));
    return p.slice();
  };
  const frames = run(75, { player, seed: 9 });
  // (it is herded right up to each: within 2.1 m of both walls of every corner)
  for (const [cx, cz] of targets.slice(0, 4)) assert.ok(frames.some((x) => Math.abs(x.pos[0] - cx) < 2.1 && Math.abs(x.pos[2] - cz) < 2.1), `never near ${cx},${cz}`);
  for (const x of frames) {
    assert.ok(Math.abs(x.pos[0]) <= Clone.LIMIT + 1e-9 && Math.abs(x.pos[2]) <= Clone.LIMIT + 1e-9, `${x.pos}`);
    assert.ok(Feet.inside(x.r.goal), `goal ${x.r.goal} at ${x.now}`);
    // never within the rack's keep (its places' span, near its wall)
    assert.ok(!(Math.abs(x.pos[0]) < 2.5 && x.pos[2] < -12 + 1.0), `at the rack ${x.pos}`);
  }
});

test("the_dials_move_the_figures_their_way", () => {
  const at = (skill, bold) => Feet.dials({ skill, bold });
  // bolder and more skilled: holds nearer, steps in sooner
  assert.ok(at(5, 1).margin < at(5, 0.4).margin && at(5, 0.4).margin < at(5, 0).margin);
  assert.ok(at(10, 0.4).margin < at(5, 0.4).margin && at(5, 0.4).margin < at(0, 0.4).margin);
  assert.ok(at(5, 1).dwell < at(5, 0).dwell && at(10, 0.4).dwell < at(0, 0.4).dwell);
  // bolder lets the player further in before giving ground; skilled, less far
  assert.ok(at(5, 1).band > at(5, 0.4).band && at(5, 0).band === 0);
  assert.ok(at(10, 0.4).band < at(0, 0.4).band);
  // the defaults: the design's 0.2 m past the player's reach
  assert.ok(Math.abs(at(5, 0.4).margin - 0.2) < 1e-12);
  // in play: a bold clone holds nearer and steps in more often
  assert.ok(holdOf(REACH.broadsword, 2, { ...CLEVER, bold: 1 }) < holdOf(REACH.broadsword, 2, { ...CLEVER, bold: 0 }));
  const steps = (bold) => run(40, { player: () => [0, 0, 0], knobs: { ...CLEVER, bold } }).filter((x, k, a) => x.r.intent === "in" && (k === 0 || a[k - 1].r.intent !== "in")).length;
  assert.ok(steps(1) > steps(0), `${steps(1)} ${steps(0)}`);
});

test("a_fixed_seed_gives_the_same_bout", () => {
  const a = run(10, { player: (now) => [Math.sin(now / 1000), 0, 0], face: (now) => now / 2000 });
  const b = run(10, { player: (now) => [Math.sin(now / 1000), 0, 0], face: (now) => now / 2000 });
  assert.deepEqual(a, b);
});

test("downed_resting_passive_or_taking_it_is_the_plain_mind", () => {
  // the cases the feet leave alone (a downed foe, its rest, passive, a
  // take): the plain mind's decision, untouched
  for (const i of [4, 5, 6, 7]) {
    const rng = lcg(11), m = Mind.create(), f = Feet.create();
    assert.deepEqual(Feet.decide(f, m, CASES()[i], CLEVER, 0, rng), PLAIN[i], `case ${i}`);
  }
});
