// The clone and the gun (gunner.js, firearms slice 4; the design's section
// 7): its range, its bursts aimed at your chest and thrown off by its own
// recoil, its reload (backing off first), the empty gun put down; and
// Gear choosing its guns from the rack.
import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

load(["movement.js", "rack.js", "wind.js", "bow.js", "gun.js", "lodged.js", "gear.js", "blade.js", "archer.js", "gunner.js"]);
const { Gunner, Gun, Gear, Archer } = globalThis;

const K = Archer.knobs({});
const PISTOL = { round: "round", speed_mm_s: 360000, mag: 15, spare: 30, cycle_ms: 120, kick_mrad: 60, auto: false, round_ms: 0 };
const RIFLE = { round: "rifle-round", speed_mm_s: 850000, mag: 30, spare: 60, cycle_ms: 83, kick_mrad: 50, auto: true, round_ms: 0 };
const view = (dist = 9, o = {}) => ({ self: { pos: [0, 0, 0], yaw: 0, radius: 0.25, reach: 1.2 }, other: { pos: [0, 0, -dist], radius: 0.25, reach: 1.2, chest: 1.3, look: { guard: null }, hands: { shield: null }, ...o } });
const ctx = (o = {}) => ({
  guard: false, gun: { item: 70, weapon: "pistol", hand: 1, row: PISTOL }, hands: 1, loaded: [101, 102, 103, 104], spare: 30, reloadMs: 2000,
  recoil: Gun.recoilNew(), vel: [0, 0, 0], dragC: 0, sees: true, swinging: false, locked: false, youReach: 1.2, putLine: "put 2 right feet", ...o,
});
const d = { mode: "fight", intent: "in", goal: [0, -8], attack: { kind: "light", height: 1.3 } };
const still = () => 0.5;

test("off_or_without_a_gun_it_is_the_decision_as_it_came", () => {
  assert.equal(Gunner.decide(Gunner.create(), view(), d, ctx(), { ...K, on: false }, 0).decision, d);
  assert.equal(Gunner.decide(Gunner.create(), view(), d, ctx({ gun: null }), K, 0).decision, d);
  assert.equal(Gunner.decide(Gunner.create(), view(), d, null, K, 0).decision, d);
});

test("it_fires_at_your_chest_and_no_blow_of_its_own", () => {
  const s = Gunner.create();
  const out = Gunner.decide(s, view(9), d, ctx(), { ...K, aimRad: 0 }, 0, still);
  assert.equal(out.decision.attack, null);
  assert.equal(out.fire.round, 101);
  // along the line to your chest: it leaves at its eye, 9 m off, the chest 1.3 m up
  const f = out.fire, t = (-9 - f.from[2]) / f.dir[2], y = f.from[1] + f.dir[1] * t;
  assert.ok(Math.abs(y - 1.3) < 0.02 && Math.abs(f.from[0] + f.dir[0] * t) < 0.01, JSON.stringify(f));
});

test("its_shot_is_thrown_off_by_its_own_recoil", () => {
  const r = Gun.recoilNew();
  Gun.shot(r, PISTOL, 1000, 1, 0);
  const calm = Gunner.decide(Gunner.create(), view(9), d, ctx(), { ...K, aimRad: 0 }, 0, still).fire.dir;
  const kicked = Gunner.decide(Gunner.create(), view(9), d, ctx({ recoil: r }), { ...K, aimRad: 0 }, 0, still).fire.dir;
  assert.ok(kicked[1] > calm[1] + 0.05, `${kicked} over ${calm}`);
});

test("a_pistol_fires_in_short_bursts_a_rifle_in_longer_ones", () => {
  const burst = (row, hi) => {
    const s = Gunner.create(), shots = [];
    for (let t = 0; t < 1500; t += 10) {
      const o = Gunner.decide(s, view(9), d, ctx({ gun: { item: 70, weapon: "x", hand: 1, row }, loaded: [1, 2, 3, 4, 5, 6, 7, 8, 9] }), K, t, () => hi);
      if (o.fire) shots.push(t);
    }
    // the first burst: shots before the first gap of a pause
    let n = 1;
    while (n < shots.length && shots[n] - shots[n - 1] < Gunner.PAUSE_MS[0]) n++;
    return { n, gap: shots[1] - shots[0] };
  };
  const p = burst(PISTOL, 0.99), r = burst(RIFLE, 0.99);
  assert.equal(p.n, Gunner.BURST_SEMI[1]);
  assert.equal(r.n, Gunner.BURST_AUTO[1]);
  // (a pistol's pull is slower than a rifle's cycle)
  assert.ok(p.gap >= PISTOL.cycle_ms + Gunner.PULL_MS && r.gap < p.gap, `${p.gap} ${r.gap}`);
});

test("it_keeps_its_range_in_far_back_near_and_fires_as_it_backs", () => {
  const far = Gunner.decide(Gunner.create(), view(30), { ...d, goal: [0, -20] }, ctx(), K, 0, still);
  assert.ok(far.decision.goal[1] < -10 && far.decision.run, JSON.stringify(far.decision.goal));
  const near = Gunner.decide(Gunner.create(), view(2), d, ctx(), K, 0, still);
  assert.ok(near.decision.goal[1] > 1, JSON.stringify(near.decision.goal));
  assert.ok(near.fire, "it fires as it backs");
  const mid = Gunner.decide(Gunner.create(), view(9), d, ctx(), K, 0, still);
  assert.deepEqual(mid.decision.goal, [0, 0]);
});

test("not_seeing_you_or_you_dead_it_holds_its_fire", () => {
  assert.equal(Gunner.decide(Gunner.create(), view(9), d, ctx({ sees: false }), K, 0, still).fire, null);
  assert.equal(Gunner.decide(Gunner.create(), view(9, { alive: false }), d, ctx(), K, 0, still).fire, null);
});

test("empty_it_backs_off_from_you_then_reloads_by_the_players_time", () => {
  const s = Gunner.create();
  const back = Gunner.decide(s, view(4), d, ctx({ loaded: [] }), K, 0, still);
  assert.ok(back.decision.goal[1] > 1 && back.decision.run && back.lines.length === 0, JSON.stringify(back));
  const start = Gunner.decide(s, view(8), d, ctx({ loaded: [] }), K, 100, still);
  assert.deepEqual(start.lines, ["reload 2 0"]);
  assert.equal(Gunner.decide(s, view(8), d, ctx({ loaded: [] }), K, 2000, still).lines.length, 0);
  assert.deepEqual(Gunner.decide(s, view(8), d, ctx({ loaded: [] }), K, 2100, still).lines, ["reload 2 1"]);
  // a revolver: Gun.reloadMs, a round at a time
  const rev = { ...PISTOL, mag: 6, round_ms: 500 }, s2 = Gunner.create();
  Gunner.decide(s2, view(8), d, ctx({ loaded: [], spare: 18, gun: { item: 70, weapon: "revolver", hand: 1, row: rev } }), K, 0, still);
  assert.equal(s2.reload.ms, 3000);
});

test("you_coming_within_reach_lets_its_reload_go", () => {
  const s = Gunner.create();
  Gunner.decide(s, view(8), d, ctx({ loaded: [] }), K, 0, still);
  assert.deepEqual(Gunner.decide(s, view(1.5), d, ctx({ loaded: [] }), K, 500, still).lines, ["reload 2 2"]);
  // (and leaving the fight lets it go too)
  const s2 = Gunner.create();
  Gunner.decide(s2, view(8), d, ctx({ loaded: [] }), K, 0, still);
  assert.deepEqual(Gunner.decide(s2, view(8), { mode: "evade" }, ctx({ loaded: [] }), K, 100, still).lines, ["reload 2 2"]);
});

test("with_no_rounds_at_all_it_puts_the_gun_down", () => {
  const out = Gunner.decide(Gunner.create(), view(8), d, ctx({ loaded: [], spare: 0 }), K, 0, still);
  assert.deepEqual(out.lines, ["put 2 right feet"]);
});

test("gear_takes_its_gun_from_the_rack_when_you_keep_away", () => {
  const had = globalThis.Weapons;
  globalThis.Weapons = { ...(had || {}), style: (r) => (r && r.style) || "blade" };
  const g = Gear.create();
  const sword = { item: 2, weapon: "broadsword", row: { style: "blade" } };
  const rifle = { place: 63, item: 8388751, weapon: "rifle", row: { style: "blade" }, pos: [3, 1, 6], gun: true };
  const c = (o = {}) => ({ guard: false, mine: { right: sword, left: null }, grip: 1, stowed: null, rack: [rifle], blade: () => null, reach: () => 1.2, grips: () => [2],
    speed: 6, youSpeed: 2.2, you: "broadsword", swinging: false, pending: false, regearMs: 20000, bowNear: 5, bowFar: 12, ...o });
  const v = (dist, at = [0, 0, 0]) => ({ self: { pos: at, yaw: 0, radius: 0.25, reach: 1.2 }, other: { pos: [0, 0, -dist], radius: 0.25, reach: 1.2, look: { guard: null }, hands: { shield: null } } });
  const kn = { gear: 1000 };
  Gear.decide(g, v(10), { mode: "fight" }, c(), kn, 0);
  const go = Gear.decide(g, v(10), { mode: "fight" }, c(), kn, Gear.FAR_MS + 10);
  assert.match(go.say || "", /you keep away: to the rack for the rifle/);
  // (its sword stowed first, as for the bow)
  assert.equal(g.trip.stow, "stow 2 1");
  // a gun scores above the bow at the same distance, and nothing near
  const vv = (dist) => ({ self: { pos: [0, 0, 0] }, other: { pos: [0, 0, -dist], hands: { shield: null } } });
  const cc = { youSpeed: 2.2, bowNear: 5, bowFar: 12 };
  assert.ok(Gear.gunScore(vv(10), cc) > Gear.bowScore(vv(10), cc));
  assert.equal(Gear.gunScore(vv(Gunner.NEAR_M - 0.5), cc), 0);
  // (a rifle needs the other hand free)
  const g2 = Gear.create();
  Gear.decide(g2, v(10), { mode: "fight" }, c({ mine: { right: sword, left: { item: 3, weapon: "dagger", row: { style: "blade" } } } }), kn, 0);
  const no = Gear.decide(g2, v(10), { mode: "fight" }, c({ mine: { right: sword, left: { item: 3, weapon: "dagger", row: { style: "blade" } } } }), kn, Gear.FAR_MS + 10);
  assert.doesNotMatch(no.say || "", /rifle/);
  globalThis.Weapons = had;
});
