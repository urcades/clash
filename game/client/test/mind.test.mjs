import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

load(["movement.js", "mat.js", "rig.js", "ik.js", "motion.js", "attack.js", "voxels.js", "weapons.js", "rack.js", "input.js", "net.js", "pieces.js", "paint.js", "mortal.js", "wind.js", "mind.js"]);
const { Mind, Rack, Wind } = window;

const KNOBS = { light: 0.6, heavy: 0.25, charged: 0.15, pauseMin: 400, pauseMax: 900, chargeMs: 800 };
// yaw toward a body, Clone.step's convention
const toward = (a, b) => Math.atan2(a[0] - b[0], a[2] - b[2]);
function view(over = {}) {
  const v = {
    fighting: true,
    self: { pos: [0, 0, 0], yaw: 0, posture: 0, alive: true, awake: true, grasp: { left: true, right: true }, armed: true, reach: 1.4, radius: 0.3, swinging: false, readyAt: 0 },
    other: { pos: [0, 0, -1.2], radius: 0.3, alive: true, awake: true, down: false, chest: 1.3, top: 1.8 },
    items: [],
  };
  v.self.yaw = toward(v.self.pos, v.other.pos) + 0; // facing: yaw 0 faces −z
  return { ...v, self: { ...v.self, ...(over.self || {}) }, other: { ...v.other, ...(over.other || {}) }, items: over.items || [], ...(over.top || {}) };
}
const seq = (...xs) => { let i = 0; return () => xs[i++ % xs.length]; };
const lcg = (seed) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const decide = (v, knobs = KNOBS, now = 0, rng = () => 0.5, m = Mind.create()) => Mind.decide(m, v, knobs, now, rng);

test("passive_decides_nothing", () => {
  assert.deepEqual(decide(view({ top: { fighting: false } })), { goal: null, face: null, attack: null, take: null, crouch: false, resting: false });
});

test("it_walks_to_the_stand_off_and_faces_the_player", () => {
  const v = view({ other: { pos: [0, 0, -5] } });
  const r = decide(v);
  assert.ok(Math.abs(r.goal[0]) < 1e-9 && Math.abs(r.goal[1] - (-5 + 0.85 * 1.4)) < 1e-9, `${r.goal}`);
  const v2 = view({ self: { pos: [3, 0, 0] }, other: { pos: [0, 0, 0] } });
  assert.ok(Math.abs(wrapd(decide(v2).face - toward([3, 0, 0], [0, 0, 0]))) < 1e-9);
  assert.equal(r.attack, null);
});
const wrapd = (a) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));

test("it_never_comes_nearer_than_the_two_radii", () => {
  const v = view({ self: { reach: 0.3, radius: 0.4 }, other: { pos: [0, 0, -4], radius: 0.5 } });
  const r = decide(v);
  assert.ok(Math.abs(Math.hypot(r.goal[0], r.goal[1] + 4) - 0.9) < 1e-9, `${r.goal}`);
});

test("in_reach_and_facing_it_attacks", () => {
  const r = decide(view());
  assert.ok(r.attack && r.attack.kind === "light" && r.attack.holdMs === 0);
  assert.equal(r.take, null);
});

test("out_of_reach_or_turned_away_it_does_not", () => {
  assert.equal(decide(view({ other: { pos: [0, 0, -1.6] } })).attack, null);
  assert.equal(decide(view({ self: { yaw: 0.5 } })).attack, null); // 28° off
  assert.ok(decide(view({ self: { yaw: 0.3 } })).attack); // 17° off
  assert.equal(decide(view({ self: { swinging: true } })).attack, null);
});

test("it_waits_out_the_pause", () => {
  const m = Mind.create();
  Mind.swung(m, 1000, KNOBS, () => 0.5);
  assert.equal(m.nextAt, 1000 + 400 + 250);
  assert.equal(decide(view(), KNOBS, 1600, () => 0.5, m).attack, null);
  assert.ok(decide(view(), KNOBS, 1650, () => 0.5, m).attack);
});

test("the_mix_follows_the_knobs", () => {
  const rng = lcg(7), count = { light: 0, heavy: 0, charged: 0 };
  const v = view();
  for (let i = 0; i < 1000; i++) {
    const a = decide(v, KNOBS, 0, rng).attack;
    if (a.holdMs > 0) count.charged++;
    else count[a.kind]++;
  }
  assert.ok(Math.abs(count.light - 600) <= 40, JSON.stringify(count));
  assert.ok(Math.abs(count.heavy - 250) <= 40, JSON.stringify(count));
  assert.ok(Math.abs(count.charged - 150) <= 40, JSON.stringify(count));
  const zero = { ...KNOBS, light: 0, heavy: 0, charged: 0 };
  for (let i = 0; i < 20; i++) {
    const a = decide(v, zero, 0, rng).attack;
    assert.ok(a.kind === "light" && a.holdMs === 0);
  }
});

test("a_charge_holds_between_40_and_100_percent", () => {
  const only = { ...KNOBS, light: 0, heavy: 0, charged: 1 };
  assert.ok(Math.abs(decide(view(), only, 0, seq(0.5, 0.9, 0)).attack.holdMs - 320) < 1e-9);
  assert.ok(Math.abs(decide(view(), only, 0, seq(0.5, 0.9, 1)).attack.holdMs - 800) < 1e-9);
  assert.equal(decide(view(), only, 0, seq(0.5, 0.2, 0.5)).attack.kind, "light");
  assert.equal(decide(view(), only, 0, seq(0.5, 0.7, 0.5)).attack.kind, "heavy");
});

test("it_aims_at_the_chest_of_a_standing_player_and_into_a_downed_one", () => {
  assert.ok(Math.abs(decide(view({ self: { pos: [0, 0.1, 0] } })).attack.height - 1.2) < 1e-9);
  // down: half way up its body (its top 0.5 m), not its top
  const down = view({ self: { pos: [0, 0.1, 0] }, other: { down: true, top: 0.5 } });
  assert.ok(Math.abs(decide(down).attack.height - (0.25 - 0.1)) < 1e-9);
});

test("it_stands_over_a_dead_or_unconscious_player", () => {
  for (const o of [{ alive: false }, { awake: false }]) {
    const r = decide(view({ other: { pos: [0, 0, -5], ...o } }));
    assert.ok(r.goal && r.face !== null);
    assert.equal(r.attack, null);
  }
});

test("dead_or_unconscious_it_does_nothing", () => {
  for (const s of [{ alive: false }, { awake: false }]) {
    assert.deepEqual(decide(view({ self: s })), { goal: null, face: null, attack: null, take: null, crouch: false, resting: false });
  }
});

test("with_no_working_hand_it_only_follows", () => {
  const v = view({ self: { grasp: { left: false, right: false }, armed: false }, items: [{ id: 3, pos: [0.2, 0, 0], weapon: true }] });
  const r = decide(v);
  assert.ok(r.goal && r.face !== null);
  assert.equal(r.attack, null);
  assert.equal(r.take, null);
});

test("unarmed_beside_its_weapon_it_takes_it", () => {
  const v = view({ self: { armed: false }, items: [{ id: 9, pos: [1.5, 0, 0], weapon: true }, { id: 4, pos: [Rack.ITEM_REACH - 0.1, 0, 0], weapon: true }, { id: 5, pos: [0.1, 0, 0], weapon: false }] });
  const m = Mind.create();
  const r = decide(v, KNOBS, 100, () => 0.5, m);
  assert.equal(r.take, 4);
  assert.equal(r.attack, null);
  // once per step of `now`
  assert.equal(decide(v, KNOBS, 100, () => 0.5, m).take, null);
  assert.equal(decide(v, KNOBS, 116, () => 0.5, m).take, 4);
});

// --- two hands (3D-1 Task 7) ---

test("the_mind_swings_its_weapon_hand", () => {
  // its order carries the hand it swings: the view's weapon hand
  for (const hand of ["right", "left"]) {
    const r = decide(view({ self: { hand } }));
    assert.ok(r.attack, hand);
    assert.equal(r.attack.hand, hand);
  }
  // not told: the right
  assert.equal(decide(view()).attack.hand, "right");
});

test("it_rearms_when_it_holds_no_weapon_naming_the_empty_hand", () => {
  const items = [{ id: 4, pos: [0.3, 0, 0], weapon: true }];
  // both hands empty: the right, as the server's own choice would be
  const both = decide(view({ self: { armed: false }, items }));
  assert.equal(both.take, 4);
  assert.equal(both.takeHand, "right");
  // the right cannot grasp: the left
  const left = decide(view({ self: { armed: false, grasp: { left: true, right: false } }, items }));
  assert.equal(left.take, 4);
  assert.equal(left.takeHand, "left");
  // no take, no hand named
  assert.equal("takeHand" in decide(view({ self: { armed: false } })), false);
});

test("it_does_not_rearm_while_it_holds_a_weapon", () => {
  // armed is "a weapon in either hand": a weapon in the left alone is armed
  const items = [{ id: 4, pos: [0.3, 0, 0], weapon: true }];
  for (const hand of ["right", "left"]) {
    const r = decide(view({ self: { armed: true, hand }, items }));
    assert.equal(r.take, null, hand);
    assert.equal("takeHand" in r, false);
  }
});

test("a_short_reach_still_attacks", () => {
  load(["clone.js"]);
  const c = window.Clone.create();
  window.Clone.restore(c, null);
  const m = Mind.create(), rng = lcg(3);
  let attacks = 0;
  for (let i = 0; i < 600; i++) {
    const v = view({ self: { pos: [c.pos[0], 0, c.pos[2]], yaw: c.yaw, reach: 0.5, radius: 0.3, armed: false }, other: { pos: [0, 0, 1], radius: 0.3 } });
    const r = Mind.decide(m, v, KNOBS, i * 16, rng);
    if (i > 300 && r.attack) attacks++;
    window.Clone.step(c, 1 / 60, null, 0, { goal: r.goal, face: r.face, walk: 1.6 });
  }
  assert.ok(attacks > 0, `settled at ${c.pos}`);
});

test("unarmed_with_nothing_near_it_punches", () => {
  const v = view({ self: { armed: false, reach: 0.7 }, other: { pos: [0, 0, -0.6] }, items: [{ id: 9, pos: [3, 0, 0], weapon: true }] });
  const r = decide(v);
  assert.equal(r.take, null);
  assert.ok(r.attack);
});

test("it_does_not_take_while_swinging", () => {
  const v = view({ self: { armed: false, swinging: true }, items: [{ id: 4, pos: [0.3, 0, 0], weapon: true }] });
  const r = decide(v);
  assert.equal(r.take, null);
  assert.equal(r.attack, null);
});

test("decide_does_not_change_the_view", () => {
  const v = view({ self: { armed: false }, items: [{ id: 4, pos: [0.3, 0, 0], weapon: true }] });
  const before = JSON.stringify(v);
  decide(v);
  assert.equal(JSON.stringify(v), before);
});

test("a_new_mind_waits_a_pause_before_it_attacks", () => {
  // after R (or a load) the clone does not strike the moment it starts
  const m = Mind.rested(5000, KNOBS, () => 0.5);
  assert.equal(m.nextAt, 5000 + 400 + 250);
  assert.equal(decide(view(), KNOBS, 5100, () => 0.5, m).attack, null);
  assert.ok(decide(view(), KNOBS, 5650, () => 0.5, m).attack);
  // it walks meanwhile
  assert.ok(decide(view({ other: { pos: [0, 0, -5] } }), KNOBS, 5100, () => 0.5, m).goal);
});

// ---- the crouch (stage 3B-2): only to strike a downed player ----
test("the_mind_asks_for_a_crouch_over_a_downed_player", () => {
  // within its attack distance (the reach, or the stand-off and a little)
  const down = view({ other: { down: true, top: 0.6 } });
  assert.equal(decide(down).crouch, true);
  // swinging it stays down; waiting out its pause between blows it stands,
  // and goes down again as the pause ends (about to strike)
  assert.equal(decide(view({ self: { swinging: true }, other: { down: true } })).crouch, true, "while it swings");
  const m = Mind.create();
  Mind.swung(m, 1000, KNOBS, () => 0.5);
  assert.equal(decide(down, KNOBS, 1100, () => 0.5, m).crouch, false, "between its blows");
  assert.equal(decide(view({ self: { swinging: true }, other: { down: true } }), KNOBS, 1100, () => 0.5, m).crouch, true, "a swing still running in the pause");
  const over = decide(down, KNOBS, m.nextAt, () => 0.5, m);
  assert.equal(over.crouch, true, "the pause over");
  assert.ok(over.attack, "and it attacks that frame");
  // turned away (not yet facing), the pause over: about to, down already
  assert.equal(decide(view({ self: { yaw: 0.5 }, other: { down: true } })).crouch, true, "turning to strike");
  // a short reach: the stand-off and ATTACK_SLACK
  const short = view({ self: { reach: 0.3, radius: 0.4 }, other: { pos: [0, 0, -0.84], radius: 0.4, down: true } });
  assert.equal(decide(short).crouch, true, "inside the stand-off and its slack");
  assert.equal(decide(view({ self: { reach: 0.3, radius: 0.4 }, other: { pos: [0, 0, -0.86], radius: 0.4, down: true } })).crouch, false, "past it");
  // out of its attack distance: it walks up standing
  assert.equal(decide(view({ other: { pos: [0, 0, -1.5], down: true } })).crouch, false, "out of reach");
  // dead or unconscious on the floor: nothing to strike
  for (const o of [{ alive: false }, { awake: false }]) assert.equal(decide(view({ other: { down: true, ...o } })).crouch, false, JSON.stringify(o));
  // no hand of its own that grasps: nothing to strike with
  assert.equal(decide(view({ self: { grasp: { left: false, right: false } }, other: { down: true } })).crouch, false, "no grasp");
});

test("no_crouch_against_a_standing_player", () => {
  for (const pos of [[0, 0, -1.2], [0, 0, -0.5], [0, 0, -5]]) {
    const r = decide(view({ other: { pos } }));
    assert.equal(r.crouch, false, `${pos}`);
  }
  assert.ok(decide(view()).attack, "it still attacks a standing player, standing");
});

test("no_crouch_when_passive", () => {
  assert.equal(decide(view({ top: { fighting: false }, other: { down: true } })).crouch, false, "passive");
  for (const s of [{ alive: false }, { awake: false }]) assert.equal(decide(view({ self: s, other: { down: true } })).crouch, false, `itself ${JSON.stringify(s)}`);
});

test("the_clone_aims_into_a_downed_body_not_over_it", () => {
  assert.equal(Mind.DOWN_AIM, 0.5);
  assert.equal(Mind.DOWN_STAND_OFF, 0.8);
  assert.equal(Mind.DOWN_TURN, 0.45);
  // DOWN_AIM: half way up the downed body (feet to top), or its chest when lower
  const sitting = { down: true, top: 0.86, chest: 0.7 };
  assert.ok(Math.abs(decide(view({ other: sitting })).attack.height - 0.43) < 1e-9, "half of its top");
  assert.ok(Math.abs(decide(view({ other: { ...sitting, chest: 0.3 } })).attack.height - 0.3) < 1e-9, "its chest, lower");
  assert.ok(Math.abs(decide(view({ other: { ...sitting, pos: [0, 0.2, -1.2], top: 1.06 } })).attack.height - 0.63) < 1e-9, "from its feet");
  assert.ok(Math.abs(decide(view({ other: { down: false, chest: 1.3, top: 1.8 } })).attack.height - 1.3) < 1e-9, "standing: the chest, as before");
  // DOWN_STAND_OFF: nearer, and by the middle of its placed body, not its feet
  const centre = [0.4, 0.2, -2.5];
  const near = decide(view({ other: { pos: [0, 0, -3], down: true, top: 0.4, centre } }));
  const off = Math.hypot(near.goal[0] - centre[0], near.goal[1] - centre[2]);
  assert.ok(Math.abs(off - 0.8 * 0.85 * 1.4) < 1e-9, `downed: ${off} from its middle`);
  const up = decide(view({ other: { pos: [0, 0, -3], centre } }));
  assert.ok(Math.abs(Math.hypot(up.goal[0], up.goal[1] + 3) - 0.85 * 1.4) < 1e-9, "standing: from its feet, as before");
  // never nearer than the two radii
  const tight = decide(view({ self: { reach: 0.5 }, other: { pos: [0, 0, -3], down: true, centre } }));
  assert.ok(Math.abs(Math.hypot(tight.goal[0] - centre[0], tight.goal[1] - centre[2]) - 0.6) < 1e-9);
  // DOWN_TURN: a slash faces toward its hand's side (right: −, left: +); a thrust, a punch, or standing: straight
  const straight = Math.atan2(0 - centre[0], 0 - centre[2]);
  const faceOf = (self, other = { down: true, centre }) => decide(view({ self, other: { pos: [0, 0, -3], ...other } })).face;
  assert.ok(Math.abs(faceOf({ style: "blade", hand: "right" }) - (straight - Mind.DOWN_TURN)) < 1e-9, "right-handed slash");
  assert.ok(Math.abs(faceOf({ style: "blade2", hand: "right" }) - (straight - Mind.DOWN_TURN)) < 1e-9, "two-handed slash");
  assert.ok(Math.abs(faceOf({ style: "blade", hand: "left" }) - (straight + Mind.DOWN_TURN)) < 1e-9, "left-handed slash");
  for (const style of ["spear", "spear1", "dagger", "fists", null]) assert.ok(Math.abs(faceOf({ style, hand: "right" }) - straight) < 1e-9, `${style}: straight at it`);
  assert.ok(Math.abs(faceOf({ style: "blade", hand: "right" }, { centre }) - Math.atan2(0, 3)) < 1e-9, "standing: at its feet, unturned");
  // dead or unconscious on the floor: it stands over it as before (by its feet)
  const over = decide(view({ self: { style: "blade" }, other: { pos: [0, 0, -3], down: true, awake: false, centre } }));
  assert.ok(Math.abs(Math.hypot(over.goal[0], over.goal[1] + 3) - 0.85 * 1.4) < 1e-9);
  // facing the turned way, within reach of the middle, it strikes, crouched
  const turned = view({ self: { style: "blade", hand: "right" }, other: { pos: [0, 0, -1.4], down: true, top: 0.86, centre: [0, 0.3, -1.0] } });
  turned.self.yaw = decide(turned).face;
  const r = decide(turned);
  assert.ok(r.attack && r.crouch, "attacks and crouches");
});

// ---- 3C: the clone tires and rests (call 13, R5, R6) ----
const REST = { ...KNOBS, cloneRest: 250, cloneReady: 700 };
const winded = (wind, capacity = 1000, over = {}) => view({ ...over, self: { wind, capacity, ...(over.self || {}) } });
const distTo = (g, p) => Math.hypot(g[0] - p[0], g[1] - p[2]);

test("the_clone_rests_when_its_wind_is_low", () => {
  const m = Mind.create();
  assert.equal(m.resting, false);
  const fresh = decide(winded(260), REST, 0, () => 0.5, m);
  assert.equal(fresh.resting, false);
  assert.equal(m.resting, false);
  assert.ok(fresh.attack, "not low: it fights");
  const low = decide(winded(249), REST, 0, () => 0.5, m);
  assert.equal(low.resting, true);
  assert.equal(m.resting, true);
  // no wind in the view (an older caller): it never rests
  const none = Mind.create();
  assert.equal(decide(view(), REST, 0, () => 0.5, none).resting, false);
  assert.equal(none.resting, false);
});

test("a_resting_clone_backs_off_to_1_8_reach_and_does_not_attack", () => {
  const m = Mind.create();
  const v = winded(100); // in reach, facing, its pause over
  const r = decide(v, REST, 0, () => 0.5, m);
  assert.equal(r.attack, null);
  assert.equal(r.crouch, false);
  assert.equal(r.take, null);
  assert.equal(r.resting, true);
  assert.equal(Mind.REST_OFF, 1.8);
  // on the line from the player through the clone, 1.8 × reach from the player
  assert.ok(Math.abs(distTo(r.goal, v.other.pos) - 1.8 * 1.4) < 1e-9, `${r.goal}`);
  assert.ok(Math.abs(r.goal[0]) < 1e-9 && r.goal[1] > 0, `behind the clone (${r.goal})`);
  // facing the player
  assert.ok(Math.abs(wrapd(r.face - toward(v.self.pos, v.other.pos))) < 1e-9);
  // never nearer than the stand-off it would use anyway (a short reach: the two radii)
  const short = decide(winded(100, 1000, { self: { reach: 0.2 } }), REST, 0, () => 0.5, Mind.create());
  assert.ok(Math.abs(distTo(short.goal, v.other.pos) - 0.6) < 1e-9, `${short.goal}`);
});

test("it_comes_back_when_most_of_its_wind_is_back", () => {
  const m = Mind.create();
  decide(winded(200), REST, 0, () => 0.5, m);
  for (const w of [260, 500, 699]) {
    const r = decide(winded(w), REST, 0, () => 0.5, m);
    assert.equal(r.resting, true, `still resting at ${w}`);
    assert.equal(r.attack, null);
  }
  const back = decide(winded(700), REST, 0, () => 0.5, m);
  assert.equal(back.resting, false);
  assert.equal(m.resting, false);
  assert.ok(back.attack, "back in: it attacks again");
  assert.ok(Math.abs(distTo(back.goal, [0, 0, -1.2]) - 0.85 * 1.4) < 1e-9, "at its stand-off again");
  // and it does not rest again until it is low
  assert.equal(decide(winded(400), REST, 0, () => 0.5, m).resting, false);
});

test("a_clone_with_small_lungs_comes_back_at_its_capacity", () => {
  const m = Mind.create();
  decide(winded(200, 600), REST, 0, () => 0.5, m);
  assert.equal(decide(winded(549, 600), REST, 0, () => 0.5, m).resting, true);
  assert.equal(decide(winded(550, 600), REST, 0, () => 0.5, m).resting, false, "capacity − 50");
  // lungs at the floor (capacity 150): it comes back at 100 and rests below it
  // (never resting for ever, never flickering)
  const f = Mind.create();
  assert.equal(decide(winded(120, 150), REST, 0, () => 0.5, f).resting, false);
  assert.equal(decide(winded(90, 150), REST, 0, () => 0.5, f).resting, true);
  assert.equal(decide(winded(99, 150), REST, 0, () => 0.5, f).resting, true);
  assert.equal(decide(winded(100, 150), REST, 0, () => 0.5, f).resting, false);
  assert.equal(decide(winded(100, 150), REST, 0, () => 0.5, f).resting, false);
});

test("a_followed_resting_clone_keeps_backing_and_does_not_attack", () => {
  const m = Mind.create();
  // the player walks in on a resting clone: each goal is 1.8 × reach from
  // the player and further from it than the clone is (it backs away)
  for (const z of [-2, -1.5, -1, -0.6, -0.4]) {
    const v = winded(150, 1000, { other: { pos: [0, 0, z] } });
    const r = decide(v, REST, 0, () => 0.5, m);
    assert.equal(r.attack, null, `player at ${z}`);
    assert.equal(r.resting, true);
    assert.ok(Math.abs(distTo(r.goal, v.other.pos) - 2.52) < 1e-9);
    assert.ok(distTo(r.goal, v.other.pos) > Math.hypot(v.self.pos[0] - v.other.pos[0], v.self.pos[2] - v.other.pos[2]), "further away than it is");
  }
});

test("a_resting_clone_over_a_downed_player_keeps_clear_of_its_head", () => {
  // a short reach (1.8 × 0.5 = 0.9 from its middle) and the head lying
  // toward the clone: the goal still keeps the head push clear
  const centre = [0, 0.3, -2], head = [0, 0.2, -1.2];
  const v = winded(100, 1000, { self: { reach: 0.5 }, other: { pos: [0, 0, -2.6], down: true, top: 0.5, centre, head } });
  const r = decide(v, REST, 0, () => 0.5, Mind.create());
  assert.equal(r.resting, true);
  const clear = Math.hypot(r.goal[0] - head[0], r.goal[1] - head[2]);
  assert.ok(clear >= v.self.radius + window.Mortal.HEAD_MARGIN + Mind.HEAD_SLACK - 1e-9, `${clear} from the head`);
  assert.ok(Math.hypot(r.goal[0] - centre[0], r.goal[1] - centre[2]) >= 0.9 - 1e-9);
  assert.equal(r.crouch, false);
  assert.equal(r.attack, null);
});

test("a_passive_clone_never_rests", () => {
  const m = Mind.create();
  const r = decide(winded(0, 1000, { top: { fighting: false } }), REST, 0, () => 0.5, m);
  assert.deepEqual(r, { goal: null, face: null, attack: null, take: null, crouch: false, resting: false });
  assert.equal(m.resting, false);
  // fighting again at a middling wind: not resting (passive set nothing)
  assert.equal(decide(winded(400), REST, 0, () => 0.5, m).resting, false);
});

test("an_order_in_hand_is_finished_before_resting", () => {
  const m = Mind.create();
  // above the rest mark, in reach and facing: it gives an order (the swing it will throw)
  const order = decide(winded(300), REST, 0, () => 0.5, m);
  assert.ok(order.attack, "an order given");
  assert.equal(order.resting, false);
  // the order taken and its swing running (Bout.view's `swinging`: a swing
  // runs or an order waits), its cost paid, the wind now under the mark: it
  // carries the order out where it stands, facing its foe, and does not back off
  const busy = decide(winded(100, 1000, { self: { swinging: true } }), REST, 0, () => 0.5, m);
  assert.equal(busy.resting, false);
  assert.equal(m.resting, false);
  assert.ok(Math.abs(distTo(busy.goal, [0, 0, -1.2]) - 0.85 * 1.4) < 1e-9, "it stays at its stand-off while it swings");
  assert.ok(Math.abs(busy.face - order.face) < 1e-9, "still facing its foe");
  // the swing over: it rests, and gives no new order
  const after = decide(winded(100), REST, 0, () => 0.5, m);
  assert.equal(after.resting, true);
  assert.equal(after.attack, null);
});

test("the_foes_death_ends_the_rest", () => {
  const m = Mind.create();
  assert.equal(decide(winded(100), REST, 0, () => 0.5, m).resting, true);
  // the player dies (or is knocked out) while the clone rests: the rest is over
  for (const other of [{ alive: false }, { awake: false }]) {
    m.resting = true;
    const d = decide(winded(100, 1000, { other }), REST, 0, () => 0.5, m);
    assert.equal(d.resting, false, JSON.stringify(other));
    assert.equal(m.resting, false, JSON.stringify(other));
    assert.equal(d.attack, null);
    assert.ok(Math.abs(distTo(d.goal, [0, 0, -1.2]) - 0.85 * 1.4) < 1e-9, "back at its stand-off, not backing away");
  }
});

test("a_tired_clones_hold_uses_the_stretched_windup", () => {
  const def = { windup_ms: 300, active_ms: 150, recover_ms: 400 };
  // fresh: the row's own windup and the charge
  assert.equal(Mind.chargeHold(Wind.windup(def, 1, Wind.DEFAULTS), 450), 300 + 450);
  // empty (strength 0): the windup 1.4 times as long, so the charge is not cut short
  assert.ok(Math.abs(Mind.chargeHold(Wind.windup(def, 0, Wind.DEFAULTS), 450) - (300 * 1.4 + 450)) < 1e-9);
  // halfway
  assert.ok(Math.abs(Mind.chargeHold(Wind.windup(def, 0.5, Wind.DEFAULTS), 450) - (300 * 1.2 + 450)) < 1e-9);
  // no charge: no hold
  assert.equal(Mind.chargeHold(Wind.windup(def, 0, Wind.DEFAULTS), 0), 0);
  assert.equal(Mind.chargeHold(null, 300), 0);
});
