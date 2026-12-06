// The clone and the bow (archer.js, the bow's slice 4; the bow design's
// section 8): its aim by the arc, its range, draw and loose, the
// change-over, fetching, pulling, and closing on your bow.
import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

load(["movement.js", "rack.js", "wind.js", "bow.js", "lodged.js", "gear.js", "blade.js", "stand.js", "dress.js", "archer.js"]);
const { Archer, Bow, Gear, Dress } = globalThis;

const BK = Bow.knobs({}), C = Bow.dragPerM(BK, Bow.REF_KG), K = Archer.knobs({});
const BOW = { item: 7, weapon: "bow", row: { draw_pm: 1000, speed_mm_s: 50000 } };
const view = (dist = 9, o = {}) => ({ self: { pos: [0, 0, 0], yaw: 0, radius: 0.25, reach: 1.2 }, other: { pos: [0, 0, -dist], radius: 0.25, reach: 1.2, chest: 1.3, look: { guard: null }, hands: { shield: null }, ...o } });
const ctx = (o = {}) => ({
  guard: false, bow: BOW, onBack: false, stowed: "broadsword", changeOver: "stow 2 1", quiver: [11, 12, 13], lying: [], pullable: false, hindered: false,
  muscle: 1000, bowK: BK, dragC: C, pullMs: 1500, wind: 1000, vel: [0, 0, 0], youBow: false, shield: false, youSpeed: 2.2, youReach: 1.2, sees: true,
  swinging: false, wrapping: false, locked: false, struck: false, ...o,
});
const d = { mode: "fight", intent: "in", goal: [0, -8], attack: { kind: "light", height: 1.3 } };
const fly = (from, v, toZ) => { let s = { p: from.slice(), v: v.slice() }; while (s.p[2] > toZ) s = Bow.step(s, 1 / 600, C); return s.p; };

test("its_aim_by_the_arc_puts_the_arrow_through_the_mark", () => {
  for (const [dist, h, speed] of [[5, 1.3, 50], [12, 1.3, 50], [20, 0.55, 50], [10, 1.3, 30]]) {
    const from = [0, 1.52, 0], r = Archer.aim(from, [0, h, -dist], [0, 0], speed, C);
    const p = fly(from, r.dir.map((x) => x * speed), -dist);
    assert.ok(Math.abs(p[1] - h) < 0.02 && Math.abs(p[0]) < 0.01, `${dist} m: ${p}`);
  }
  // a lob: slower, it aims higher
  assert.ok(Archer.aim([0, 1.5, 0], [0, 1.3, -10], [0, 0], 25, C).dir[1] > Archer.aim([0, 1.5, 0], [0, 1.3, -10], [0, 0], 50, C).dir[1]);
});

test("it_leads_a_mover_by_the_flight_and_not_twice", () => {
  const r = Archer.aim([0, 1.5, 0], [0, 1.3, -10], [2, 0], 50, C);
  assert.ok(Math.abs(r.to[0] - 2 * r.t) < 0.01 && r.t > 0.19 && r.t < 0.22, JSON.stringify(r));
  // (what Senses has already led it by is taken off)
  const led = Archer.aim([0, 1.5, 0], [0, 1.3, -10], [2, 0], 50, C, Archer.STRIKE_S);
  assert.ok(Math.abs(led.to[0]) < 0.05, JSON.stringify(led.to));
});

test("its_spread_is_a_human_one", () => {
  let n = 0, sum = 0;
  let seed = 1;
  const rng = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < 2000; i++) { const d0 = Archer.spread([0, 0, -1], 0.025, rng); sum += Math.atan2(d0[0], -d0[2]) ** 2; n++; }
  const sd = Math.sqrt(sum / n);
  assert.ok(sd > 0.022 && sd < 0.028, `${sd}`);
  assert.deepEqual(Archer.spread([0, 0, -1], 0, rng), [0, 0, -1]);
});

test("off_it_is_the_decision_as_it_came_and_a_draw_is_let_down", () => {
  const a = Archer.create();
  Archer.decide(a, view(), d, ctx(), K, 0);
  assert.ok(a.draw);
  const out = Archer.decide(a, view(), d, ctx(), { ...K, on: false }, 100);
  assert.equal(out.decision, d);
  assert.deepEqual(out.lines, ["letdown 2"]);
});

test("with_a_bow_it_nocks_draws_fully_and_looses_at_your_chest", () => {
  const a = Archer.create(), rng = () => 0.5;
  const first = Archer.decide(a, view(9), d, ctx(), K, 0, rng);
  assert.deepEqual(first.lines, ["nock 2"]);
  assert.equal(first.decision.attack, null);
  assert.equal(first.guard, false);
  assert.deepEqual(first.decision.goal, [0, 0]); // (it stands to draw)
  assert.equal(Archer.decide(a, view(9), d, ctx(), K, 500, rng).loose, null);
  const out = Archer.decide(a, view(9), d, ctx(), K, 900, rng);
  assert.ok(out.loose, "loosed at the full draw (900 ms by the default body's muscle)");
  assert.equal(out.loose.arrow, 11);
  assert.equal(out.loose.share, 1000);
  // (rng 0.5 → no spread: Box-Muller's cos(π) at u = 0.5 is −1.18 σ, so compare with the spread off)
  const exact = Archer.decide(Object.assign(Archer.create(), { draw: { since: 0, arrow: 11 } }), view(9), d, ctx(), { ...K, aimRad: 0 }, 900, rng).loose;
  const p = fly(exact.from, exact.v, -9);
  assert.ok(Math.abs(p[1] - 1.3) < 0.03 && Math.abs(p[0]) < 0.01, `${p}`);
  // the next arrow only after shot.nock_ms
  assert.deepEqual(Archer.decide(a, view(9), d, ctx({ quiver: [12, 13] }), K, 1000, rng).lines, []);
  assert.deepEqual(Archer.decide(a, view(9), d, ctx({ quiver: [12, 13] }), K, 1500, rng).lines, ["nock 2"]);
});

test("a_weak_body_looses_at_what_its_muscle_reaches", () => {
  const a = Archer.create();
  Archer.decide(a, view(9), d, ctx({ muscle: 560 }), K, 0);
  const out = Archer.decide(a, view(9), d, ctx({ muscle: 560 }), K, 3000);
  assert.equal(out.loose.share, 800);
});

test("your_chest_behind_a_raised_shield_it_shoots_your_legs", () => {
  const you = { look: { guard: 0 }, hands: { shield: "left" } };
  assert.equal(Archer.target(view(9, you).other).legs, true);
  assert.equal(Archer.target(view(9, you).other).at[1], Archer.LEGS);
  assert.equal(Archer.target(view(9).other).legs, false);
  // (a shield carried low is no cover)
  assert.equal(Archer.target(view(9, { hands: { shield: "left" } }).other).legs, false);
  const a = Object.assign(Archer.create(), { draw: { since: 0, arrow: 11 } });
  const out = Archer.decide(a, view(9, you), d, ctx(), { ...K, aimRad: 0 }, 900);
  assert.ok(out.loose.legs);
  const p = fly(out.loose.from, out.loose.v, -9);
  assert.ok(Math.abs(p[1] - Archer.LEGS) < 0.03, `${p}`);
});

test("it_keeps_its_range_in_from_far_and_back_off_near", () => {
  const b = Archer.create();
  const fromFar = Archer.decide(b, view(16), d, ctx(), K, 0);
  assert.ok(fromFar.decision.goal[1] < -5, "walks in");
  assert.equal(fromFar.lines.length, 0, "no draw out of range");
  // nearer than nearM with nothing stowed: it backs off, no draw
  const c = Archer.create(), near = Archer.decide(c, view(3), d, ctx({ stowed: null, changeOver: "stow 2 1" }), K, 0);
  assert.ok(near.decision.goal[1] > 1, `backs: ${near.decision.goal}`);
  assert.equal(near.decision.run, true);
  assert.deepEqual(near.lines, []);
});

test("inside_5_m_it_changes_over_to_its_stowed_weapon_once", () => {
  const a = Archer.create();
  Archer.decide(a, view(9), d, ctx(), K, 0); // (drawing)
  const out = Archer.decide(a, view(4), d, ctx(), K, 400);
  assert.deepEqual(out.lines, ["letdown 2", "stow 2 1"]);
  // (waited for: no second line within CHANGE_MS)
  assert.deepEqual(Archer.decide(a, view(4), d, ctx(), K, 600).lines, []);
});

// (throwing, slice 3) With its stowed weapon free to draw (ctx.throwBow),
// inside its near range it throws the bow at you instead of changing over:
// it stands, facing you, a draw it held let down; given BOW_THROW_MS and
// still holding it, it changes over as before.
test("inside_5_m_with_its_weapon_free_to_draw_it_throws_its_bow_instead", () => {
  const a = Archer.create();
  Archer.decide(a, view(9), d, ctx({ throwBow: true }), K, 0); // (drawing)
  const out = Archer.decide(a, view(4), d, ctx({ throwBow: true }), K, 400);
  assert.equal(out.throwBow, true);
  assert.deepEqual(out.lines, ["letdown 2"]);
  assert.deepEqual(out.decision.goal, [0, 0]);
  assert.equal(a.bowThrows, 1);
  assert.equal(Archer.decide(a, view(4), d, ctx({ throwBow: true }), K, 400 + Archer.BOW_THROW_MS - 10).throwBow, true);
  // (not thrown in that while: the change-over)
  const late = Archer.decide(a, view(4), d, ctx({ throwBow: true }), K, 400 + Archer.BOW_THROW_MS);
  assert.equal(late.throwBow, undefined);
  assert.deepEqual(late.lines, ["stow 2 1"]);
  // (farther than near: no throw)
  assert.equal(Archer.decide(Archer.create(), view(7), d, ctx({ throwBow: true }), K, 0).throwBow, undefined);
});

// (throwing, slice 3) Gear goes back for a bow lying on the floor (the one
// it threw) as for the rack's: scored by bowScore, its weapon stowed first,
// taken from the floor.
test("you_keeping_away_it_goes_back_for_its_bow_on_the_floor", () => {
  const had = globalThis.Weapons;
  globalThis.Weapons = { ...(had || {}), style: (r) => (r && r.style) || "blade" };
  const g = Gear.create();
  const sword = { item: 2, weapon: "broadsword", row: { style: "blade" } };
  const floorBow = { place: "floor:400", floor: 400, item: 9, weapon: "bow", row: { style: "blade" }, pos: [0, 0, 3], bow: true };
  const c = (o = {}) => ({ guard: false, mine: { right: sword, left: null }, grip: 1, stowed: null, rack: [floorBow], blade: () => null, reach: () => 1.2, grips: () => [1],
    speed: 6, youSpeed: 2.2, you: "broadsword", swinging: false, pending: false, regearMs: 20000, bowNear: 5, bowFar: 12, ...o });
  const v = (dist, at = [0, 0, 0]) => ({ self: { pos: at, yaw: 0, radius: 0.25, reach: 1.2 }, other: { pos: [0, 0, -dist], radius: 0.25, reach: 1.2, look: { guard: null }, hands: { shield: null } } });
  const kn = { gear: 1000 };
  Gear.decide(g, v(10), { mode: "fight" }, c(), kn, 0);
  const go = Gear.decide(g, v(10), { mode: "fight" }, c(), kn, Gear.FAR_MS + 10);
  assert.match(go.say, /you keep away: to the bow on the floor/);
  assert.deepEqual(go.decision.goal, [0, 3]);
  // (near it, its sword stowed first, then taken from the floor)
  const stow = Gear.decide(g, v(12, [0, 0, 2.5]), { mode: "fight" }, c(), kn, Gear.FAR_MS + 100);
  assert.equal(stow.line, "stow 2 1");
  const take = Gear.decide(g, v(12, [0, 0, 2.9]), { mode: "fight" }, c({ mine: { right: null, left: null }, stowed: "broadsword" }), kn, Gear.FAR_MS + 700);
  assert.deepEqual([take.decision.take, take.decision.takeFrom, take.decision.takeItem], [400, "floor", 9]);
  globalThis.Weapons = had;
});

test("with_the_bow_on_its_back_and_you_far_it_changes_back", () => {
  const a = Archer.create();
  const c = ctx({ bow: null, onBack: true, changeOver: "stow 2 1" });
  assert.deepEqual(Archer.decide(a, view(10), d, c, K, 0).lines, ["stow 2 1"]);
  assert.deepEqual(Archer.decide(Archer.create(), view(6), d, c, K, 0).lines, []); // (not yet far)
  assert.deepEqual(Archer.decide(Archer.create(), view(10), d, { ...c, quiver: [] }, K, 0).lines, []); // (no arrows)
});

test("out_of_arrows_it_fetches_one_lying_away_from_you", () => {
  const a = Archer.create();
  const lying = [{ arrow: 40, at: [0, 0, 3] }, { arrow: 41, at: [0, 0, -8.5] }]; // (41 lies at your feet: not that one)
  const go = Archer.decide(a, view(9), d, ctx({ quiver: [], lying }), K, 0);
  assert.deepEqual(go.decision.goal, [0, 3]);
  assert.equal(go.decision.intent, "fetch");
  const there = view(9);
  there.self.pos = [0, 0, 2.5];
  assert.deepEqual(Archer.decide(a, there, d, ctx({ quiver: [], lying }), K, 1000).lines, []);
  assert.deepEqual(Archer.decide(a, there, d, ctx({ quiver: [], lying }), K, 1000 + Archer.FETCH_HOLD_MS).lines, ["fetch 2 40"]);
  // none to fetch: the change-over
  assert.deepEqual(Archer.decide(Archer.create(), view(9), d, ctx({ quiver: [], lying: [lying[1]] }), K, 0).lines, ["stow 2 1"]);
});

test("it_pulls_an_arrow_out_of_itself_when_it_has_room", () => {
  const a = Archer.create();
  const c = ctx({ bow: null, pullable: true });
  const start = Archer.decide(a, view(9), d, c, K, 0);
  assert.deepEqual(start.lines, ["pull 2"]);
  assert.equal(start.decision.attack, null);
  assert.deepEqual(Archer.decide(a, view(9), d, c, K, 1000).lines, []);
  assert.deepEqual(Archer.decide(a, view(9), d, c, K, 1500).lines, ["pull-done 2 0 0"]);
  assert.equal(a.pulls, 1);
  // no room: you are near
  assert.deepEqual(Archer.decide(Archer.create(), view(3), d, c, K, 0).lines, []);
  // a blow stops it
  const b = Archer.create();
  Archer.decide(b, view(9), d, c, K, 0);
  assert.deepEqual(Archer.decide(b, view(9), d, { ...c, struck: true }, K, 300).lines, ["pull-stop 2"]);
});

test("facing_your_bow_it_closes_running_and_weaving_behind_its_shield_when_you_draw", () => {
  const a = Archer.create(), c = ctx({ bow: null, youBow: true });
  let rng = 0;
  const r = () => (rng = (rng + 0.37) % 1);
  const sides = new Set();
  for (let t = 0; t < 4000; t += 100) {
    const out = Archer.decide(a, view(10), d, c, K, t, r);
    assert.equal(out.decision.run, true);
    assert.ok(out.decision.goal[1] < -2.9, "on toward you");
    sides.add(Math.sign(out.decision.goal[0]));
  }
  assert.deepEqual([...sides].sort(), [-1, 1], "it weaves to both sides");
  const drawn = Archer.decide(a, view(10, { look: { drawing: true } }), d, { ...c, shield: true }, K, 5000, r);
  assert.equal(drawn.guard, true);
  assert.equal(drawn.decision.run, false);
  // near, the melee layers have it
  const near = Archer.decide(a, view(2), d, c, K, 6000, r);
  assert.equal(near.decision, d);
});

test("the_bow_is_scored_by_distance_pace_and_shield_and_never_near", () => {
  const v = (dist, shield = null) => ({ self: { pos: [0, 0, 0] }, other: { pos: [0, 0, -dist], hands: { shield } } });
  const c = { youSpeed: 2.2, bowNear: 5, bowFar: 12 };
  assert.equal(Gear.bowScore(v(4), c), 0);
  assert.ok(Math.abs(Gear.bowScore(v(10), c) - Gear.BOW_W) < 1e-9, "far, slow, unshielded: at its best");
  assert.ok(Gear.bowScore(v(10, "left"), c) < Gear.bowScore(v(10), c));
  assert.ok(Gear.bowScore(v(10), { ...c, youSpeed: 6.4 }) < Gear.bowScore(v(10), c));
  assert.ok(Gear.bowScore(v(6), c) < Gear.bowScore(v(10), c));
});

test("against_your_bow_it_dresses_plate_on_its_chest_and_legs", () => {
  const all = Dress.arrows();
  assert.deepEqual(all, [0, 0, 3, 3, 0, 0, 0, 3, 3, 0]);
  // without light plate on its stand: heavy, else mail
  assert.deepEqual(Dress.arrows((k, s) => s !== 3), [0, 0, 4, 4, 0, 0, 0, 4, 4, 0]);
  assert.deepEqual(Dress.arrows((k, s) => s === 2), [0, 0, 2, 2, 0, 0, 0, 2, 2, 0]);
  assert.deepEqual(Dress.pick({ youBow: true }), all);
});

test("you_down_it_aims_at_your_body_where_it_lies", () => {
  const t = Archer.target(view(9, { down: true, centre: [0.2, 0.15, -9] }).other);
  assert.deepEqual(t.at, [0.2, 0.15, -9]);
});
