// Firearms (ranged, part 3, slice 1; gun.js): the gun held, its rounds
// loaded and spare, the round's mass and drag, the speed it leaves at, the
// recoil (kick by the body's muscle, two hands steadier, settling back),
// and the pose (the gun arm straight along the look, either body the same).
import test from "node:test";
import assert from "node:assert/strict";
import { rig } from "../tools/record-strike-lines.mjs";
import { load } from "./load.mjs";

load(["bow.js", "grips.js", "gun.js", "net.js"]);
const { Gun, Bow, Rig } = window;
const near = (a, b, eps) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const ROOT = { pos: [0, 0, 0], yaw: 0 };
const PISTOL = { round: "round", speed_mm_s: 360000, mag: 15, spare: 30, cycle_ms: 120, kick_mrad: 60 };
const ARMS = { guns: { pistol: PISTOL }, weapons: { pistol: { weight_g: 900 }, round: { weight_g: 9 }, bow: {} } };

test("the_knob_and_its_default", () => {
  assert.equal(Gun.knobs({}).reloadMs, 2000);
  assert.equal(Gun.knobs({ "gun.reload_ms": 1500000 }).reloadMs, 1500);
});

test("the_gun_held_is_found_in_either_hand_the_right_first", () => {
  const holds = new Map([["1:0", { item: 5, weapon: "pistol" }], ["2:1", { item: 6, weapon: "bow" }]]);
  const g = Gun.held(holds, ARMS, 1);
  assert.deepEqual([g.item, g.weapon, g.hand], [5, "pistol", 0]);
  assert.equal(g.row, PISTOL);
  assert.equal(Gun.held(holds, ARMS, 2), null, "a bow is no gun");
  holds.set("1:1", { item: 7, weapon: "pistol" });
  assert.equal(Gun.held(holds, ARMS, 1).item, 7);
  assert.equal(Gun.held(holds, null, 1), null);
});

test("rounds_under_the_magazine_are_loaded_the_rest_spare_in_slot_order", () => {
  const arrows = new Map([
    [12, { kind: "quiver", bow: 9, slot: 16 }],
    [10, { kind: "quiver", bow: 9, slot: 1 }],
    [11, { kind: "quiver", bow: 9, slot: 0 }],
    [13, { kind: "quiver", bow: 8, slot: 0 }],
    [14, { kind: "stuck", at: [0, 0, 0] }],
  ]);
  const r = Gun.rounds(arrows, 9, 15);
  assert.deepEqual(r.loaded.map((q) => q.round), [11, 10]);
  assert.deepEqual(r.spare.map((q) => q.round), [12]);
  assert.equal(Gun.canReload(r, 15), true);
  assert.equal(Gun.canReload({ loaded: new Array(15), spare: [1] }, 15), false, "full");
  assert.equal(Gun.canReload({ loaded: [], spare: [] }, 15), false, "nothing spare");
});

test("a_round_is_light_and_keeps_its_speed_better_than_an_arrow_for_its_mass", () => {
  near(Gun.roundKg(ARMS, "round"), 0.009, 1e-12);
  near(Gun.roundKg({ weapons: {} }, "round"), 0.008, 1e-12);
  const k = Bow.knobs({});
  near(Gun.dragPerM(k, 0.009), Bow.dragPerM(k, 0.009) * Gun.ROUND_DRAG, 1e-12);
  assert.ok(Gun.ROUND_DRAG < 1);
});

test("the_round_leaves_at_the_guns_speed_plus_the_shooters_held_to_a_run", () => {
  assert.deepEqual(Gun.leaving([0, 0, -1], 360, [0, 0, 0]), [0, 0, -360]);
  assert.deepEqual(Gun.leaving([0, 0, -1], 360, [2, 0, 0]), [2, 0, -360]);
  const v = Gun.leaving([0, 0, -1], 360, [20, 0, 0]);
  near(v[0], 8, 1e-9);
});

test("the_kick_throws_the_look_up_and_aside_by_turns_and_settles_back", () => {
  const st = Gun.recoilNew();
  const a = Gun.shot(st, PISTOL, 1000, 1, 0), b = Gun.shot(st, PISTOL, 1000, 1, 120);
  near(a.up, 0.06, 1e-12);
  assert.ok(a.aside * b.aside < 0, "aside by turns");
  near(st.up, 0.12, 1e-12);
  let back = 0;
  for (let t = 0; t < 2000; t += 16) back += Gun.settle(st, 1000, 1, 16).up;
  near(back, -0.12, 1e-6);
  near(st.up, 0, 1e-6);
});

test("a_stronger_body_and_two_hands_kick_less_and_settle_sooner", () => {
  const weak = Gun.shot(Gun.recoilNew(), PISTOL, 700, 1, 0).up, strong = Gun.shot(Gun.recoilNew(), PISTOL, 1400, 1, 0).up;
  const two = Gun.shot(Gun.recoilNew(), PISTOL, 1000, 2, 0).up, one = Gun.shot(Gun.recoilNew(), PISTOL, 1000, 1, 0).up;
  assert.ok(strong < weak && two < one);
  assert.ok(Gun.settleMs(1400, 1) < Gun.settleMs(700, 1));
  assert.ok(Gun.settleMs(1000, 2) < Gun.settleMs(1000, 1));
});

test("the_hand_kicks_fast_and_falls_back_slowly", () => {
  const st = Gun.recoilNew();
  assert.equal(Gun.kickAt(st, 0, 1000, 1), 0, "no shot yet");
  Gun.shot(st, PISTOL, 1000, 1, 1000);
  const T = Gun.settleMs(1000, 1);
  assert.ok(Gun.kickAt(st, 1000 + 0.12 * T, 1000, 1) > 0.99);
  assert.ok(Gun.kickAt(st, 1000 + 0.5 * T, 1000, 1) > 0 && Gun.kickAt(st, 1000 + 0.5 * T, 1000, 1) < 1);
  assert.equal(Gun.kickAt(st, 1000 + T, 1000, 1), 0);
});

test("the_pose_holds_the_gun_ahead_and_out_straight_when_aimed_for_either_side", () => {
  for (const side of ["right", "left"]) {
    // (gun stances: held with the elbow bent, the arm out straight to aim)
    for (const [pitch, aim, least] of [[0, 0, 0.3], [0.3, 0, 0.3], [-0.3, 0, 0.3], [0, 1, 0.45], [0.3, 1, 0.4], [-0.3, 1, 0.4]]) {
      const a = Rig.zero(rig), d = [0, Math.sin(pitch), -Math.cos(pitch)];
      const r = Gun.pose(rig, a, d, side, 0, 1, "one", "pistol", 0.02, aim);
      assert.ok(r, side);
      assert.ok(r.miss < 0.08, `${side} ${pitch}: missed by ${r.miss}`);
      const m = Rig.matrices(rig, ROOT, a), palm = Bow.palmAt(rig, m, side);
      // (out ahead of the body: the look is along −z)
      const ahead = -palm[2];
      assert.ok(ahead > least, `${side} ${pitch} ${aim}: ${ahead}`);
      for (const id of Object.keys(rig.joints)) rig.joints[id].dofs.forEach((q, i) => assert.ok(a[id][i] >= q.lo - 1e-9 && a[id][i] <= q.hi + 1e-9, `${id} ${i}`));
    }
  }
});

test("a_long_gun_is_held_long_and_a_pistol_in_both_hands_wrapped", () => {
  assert.deepEqual(["rifle", "gatling", "crossbow", "pistol", "charge-pistol"].map((w) => Gun.kindOf(w, 2)), ["long", "long", "long", "pair", "pair"]);
  assert.equal(Gun.kindOf("charge-pistol", 1), "one");
});

test("the_pose_eases_in_and_the_kick_lifts_the_hand", () => {
  const d = [0, 0, -1];
  const none = Rig.zero(rig), half = Rig.zero(rig), full = Rig.zero(rig), kicked = Rig.zero(rig);
  Gun.pose(rig, half, d, "right", 0, 0.5);
  Gun.pose(rig, full, d, "right", 0, 1);
  Gun.pose(rig, kicked, d, "right", 1, 1);
  const at = (a) => Bow.palmAt(rig, Rig.matrices(rig, ROOT, a), "right");
  const p0 = at(none), p5 = at(half), p1 = at(full), pk = at(kicked);
  assert.ok(dist(p0, p5) > 0.02 && dist(p5, p1) > 0.02, "between");
  assert.ok(pk[1] > p1[1], "the kick lifts it");
});

test("the_arms_frame_keeps_the_guns_rows", () => {
  // (the deployed build fired nothing: the browser dropped the `guns` block,
  // so no gun was ever held and a click swung the pistol as a club)
  const msg = window.Net.decode(`arms\n${JSON.stringify({ weapons: {}, attacks: {}, materials: {}, guns: { pistol: PISTOL } })}`);
  assert.deepEqual(msg.guns, { pistol: PISTOL });
});

// (slice 2) rounds and the place: through a plank, into stone, off it
test("a_pistol_round_goes_through_a_plank_stops_in_stone_and_glances_off_it", () => {
  const k = Gun.knobs({}), kg = 0.008, v = [0, 0, 360];
  // a 50 mm plank met square on its −z face at z = 1
  const lo = [-1, 0, 1], hi = [1, 2, 1.05];
  const through = Gun.meetBlock([0, 1, 1], v, kg, lo, hi, [0, 0, -1], "timber", 600, k);
  assert.equal(through.kind, "through");
  assert.equal(through.face, 5);
  assert.equal(through.exitFace, 4);
  near(through.exit[2], 1.05, 1e-9);
  near(Math.hypot(...through.v), 360 * Math.sqrt(1 - (0.05 * 3600) / (0.5 * kg * 360 * 360)), 1e-6);
  // a timber post 300 mm deep keeps it: 518 J bores about 144 mm
  const post = Gun.meetBlock([0, 1, 1], v, kg, lo, [1, 2, 1.3], [0, 0, -1], "timber", 600, k);
  assert.equal(post.kind, "stop");
  near(post.bored, 518.4 / 3600, 1e-6);
  // cobble: about 11 mm, stopped
  const cobble = Gun.meetBlock([0, 1, 1], v, kg, lo, [1, 2, 1.3], [0, 0, -1], "stone", 2400, k);
  assert.equal(cobble.kind, "stop");
  near(cobble.bored, 518.4 / 48000, 1e-6);
  // glancing (75° off square) off stone: mirrored, keeping 0.6 of its speed
  const a = (75 * Math.PI) / 180, g = [360 * Math.sin(a), 0, 360 * Math.cos(a)];
  const r = Gun.meetBlock([0, 1, 1], g, kg, lo, hi, [0, 0, -1], "stone", 2400, k);
  assert.equal(r.kind, "ricochet");
  near(r.v[0], g[0] * 0.6, 1e-9);
  near(r.v[2], -g[2] * 0.6, 1e-9);
  // the same angle into timber or earth does not glance
  assert.notEqual(Gun.meetBlock([0, 1, 1], g, kg, lo, hi, [0, 0, -1], "timber", 600, k).kind, "ricochet");
  assert.notEqual(Gun.meetBlock([0, 1, 1], g, kg, lo, hi, [0, 0, -1], "earth", 1600, k).kind, "ricochet");
});

test("debris_flies_settles_on_its_floor_and_is_gone_after_its_life", () => {
  const st = Gun.debrisNew();
  Gun.throwDebris(st, "stone", [0, 1, 0], [0, 0, -1], 30, 5, 0.5, 0);
  Gun.throwDebris(st, "spark", [0, 1, 0], [1, 0, 0], 10, 9, 0.3);
  assert.equal(st.count, 40);
  assert.deepEqual([...new Set(st.shades.subarray(0, 40))].sort(), [Gun.SHADE.stone, Gun.SHADE.spark]);
  for (let i = 0; i < 20; i++) Gun.debrisStep(st, 0.02);
  for (let i = 0; i < st.count; i++) if (st.shades[i] === Gun.SHADE.stone) assert.ok(st.pos[3 * i + 1] >= 0);
  for (let i = 0; i < 200; i++) Gun.debrisStep(st, 0.02);
  assert.equal(st.count, 0, "all gone after 4 s");
  // the blood's drops and the debris drawn together
  Gun.throwDebris(st, "timber", [0, 1, 0], [0, 1, 0], 3, 1, 0.1);
  const drops = { count: 2, positions: new Float32Array([1, 2, 3, 4, 5, 6]), shades: new Uint8Array([0, 2]) };
  const out = Gun.withDebris(drops, st, {});
  assert.equal(out.count, 5);
  assert.deepEqual([...out.shades.subarray(0, 5)], [0, 2, 6, 6, 6]);
  assert.deepEqual([...out.positions.subarray(0, 3)], [1, 2, 3]);
});

test("a_full_debris_store_reuses_its_oldest", () => {
  const st = Gun.debrisNew();
  Gun.throwDebris(st, "earth", [0, 0, 0], [0, 1, 0], Gun.DEBRIS_MAX + 50, 1, 0.1);
  assert.equal(st.count, Gun.DEBRIS_MAX);
});

// (slice 3) the rifle fires on while held; the revolver reloads a round at a time
test("the_rifle_is_automatic_and_the_revolver_reloads_by_the_round", () => {
  assert.equal(Gun.auto({ auto: true }), true);
  assert.equal(Gun.auto(PISTOL), false);
  const REVOLVER = { mag: 6, round_ms: 500 };
  assert.equal(Gun.reloadMs(REVOLVER, 0, 18, 2000), 3000);
  assert.equal(Gun.reloadMs(REVOLVER, 4, 18, 2000), 1000);
  assert.equal(Gun.reloadMs(REVOLVER, 0, 2, 2000), 1000, "only the spares there are");
  assert.equal(Gun.reloadMs(PISTOL, 0, 30, 2000), 2000);
});

test("a_bot_uses_two_guns_by_turns_and_reloads_both", () => {
  const guns = [{ item: 1 }, { item: 2 }], two = Gun.twoNew(), n = { 1: [2, 6], 2: [2, 6] }, have = (g) => n[g.item], fired = [];
  while (n[1][0] || n[2][0]) { const g = Gun.pick(guns, two, have); n[g.item][0]--; two.last = g.item; fired.push(g.item); }
  assert.deepEqual(fired, [1, 2, 1, 2]);
  const filled = [];
  for (let i = 0; i < 2; i++) { const g = Gun.pick(guns, two, have); Gun.picked(two, 0, g.item); assert.equal(Gun.pick(guns, two, have), g); Gun.picked(two, 1, g.item); n[g.item] = [6, 0]; filled.push(g.item); }
  assert.deepEqual(filled, [1, 2]);
  Gun.pick(guns, two, have); // (both full: it goes back to firing)
  n[1] = [0, 6]; // (one empty alone: it fights on with the other)
  assert.equal(Gun.pick(guns, two, have).item, 2);
});
