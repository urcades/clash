import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

load(["movement.js"]);
const { Move } = window;
const TICK_MS = Move.C.TICK * 1000;
const DEFAULTS = { ...Move.C };

const floor = { hits: (p) => p[1] < 0, autohop: true };
const walled = { hits: (p) => p[1] < 0 || Math.abs(p[0]) > 12 || Math.abs(p[2]) > 12, autohop: true };
const keys = (o) => () => ({ yaw: 0, fwd: 0, side: 0, jump: false, boost: null, ...o });
const speed = (s) => Math.hypot(s.v[0], s.v[2]);
const fresh = (p = [0, 0, 0]) => { Object.assign(Move.C, DEFAULTS); Move.C.JUMP_SPEED = Math.sqrt(2 * Move.C.sv_gravity * Move.C.JUMP_HEIGHT); return Move.make(p); };
const run = (s, ms, input, env = floor, each) => {
  for (let t = 0; t < ms; t += TICK_MS) { Move.advance(s, TICK_MS, input, env); if (each) each(s); }
};

test("runs_up_to_max_speed", () => {
  const s = fresh();
  run(s, 2000, keys({ fwd: 1 }));
  assert.ok(Math.abs(speed(s) - 8) < 0.05, `speed ${speed(s)}`);
});

test("walks_at_its_share_of_the_run", () => {
  const s = fresh();
  run(s, 2000, keys({ fwd: 1, walk: true }));
  assert.ok(Math.abs(speed(s) - 8 * Move.C.WALK) < 0.05, `speed ${speed(s)}`);
  run(s, 2000, keys({ fwd: 1, walk: false }));
  assert.ok(Math.abs(speed(s) - 8) < 0.05, `speed ${speed(s)}`);
});

test("stops_under_friction", () => {
  const s = fresh();
  run(s, 2000, keys({ fwd: 1 }));
  run(s, 1000, keys({}));
  assert.ok(speed(s) < 0.1, `speed ${speed(s)}`);
});

function jumpOnce(s = fresh()) {
  run(s, 200, keys({}));
  let peak = 0, airMs = 0, left = false;
  run(s, 2000, () => keys({ jump: !left })(), floor, (q) => {
    if (!q.ground) { left = true; airMs += TICK_MS; peak = Math.max(peak, q.p[1]); }
  });
  return { peak, airMs };
}

test("jump_reaches_expected_height", () => {
  const { peak } = jumpOnce();
  assert.ok(peak > 1.15 && peak < 1.25, `peak ${peak}`);
});

test("air_time_matches_gravity", () => {
  const { airMs } = jumpOnce();
  assert.ok(airMs / 1000 > 0.55 && airMs / 1000 < 0.63, `air ${airMs}ms`);
});

test("autohop_keeps_jumping", () => {
  const s = fresh();
  let landings = 0, was = true;
  run(s, 3000, keys({ jump: true }), floor, (q) => { if (q.ground && !was) landings++; was = q.ground; });
  assert.ok(landings >= 4, `landings ${landings}`);
});

// a double tap's dash on the tick `at` (then none)
const dashOnce = (key = "KeyW", o = {}) => { let b = key; return () => { const k = b; b = null; return { yaw: 0, fwd: 0, side: 0, jump: false, boost: k, ...o }; }; };
// ticks until the running dash ends (at most 40), the ms they took
const untilDashEnds = (s, input, env = floor) => {
  let ms = 0;
  do { Move.advance(s, TICK_MS, input, env); ms += TICK_MS; } while (s.boost && ms < 600);
  return ms;
};

test("double_tap_steps_about_two_and_a_half_metres", () => {
  const T = Move.taps();
  assert.equal(Move.tapDown(T, "KeyW", 0), false);
  Move.tapUp(T, "KeyW", 60);
  assert.equal(Move.tapDown(T, "KeyW", 120), true);
  assert.deepEqual([Move.C.BOOST_SPEED, Move.C.BOOST_MS, Move.C.BOOST_EXIT, Move.C.BOOST_COOLDOWN], [12.5, 200, 6, 0]);
  const s = fresh();
  run(s, 200, keys({}));
  assert.ok(s.ground, "settled on the ground");
  const z0 = s.p[2];
  const ms = untilDashEnds(s, dashOnce("KeyW"));
  const along = z0 - s.p[2];
  assert.ok(along > 2.3 && along < 2.7, `along ${along}`);
  assert.ok(ms <= 210, `ended after ${ms} ms`);
  assert.ok(Math.abs(s.p[0]) < 1e-9);
  console.log(`# the dash: ${along.toFixed(3)} m in ${ms} ms of ticks`);
});

test("a_tap_alone_ends_about_four_metres_away", () => {
  const s = fresh();
  run(s, 200, keys({}));
  const z0 = s.p[2];
  untilDashEnds(s, dashOnce("KeyW"));
  run(s, 2000, keys({}));
  const along = z0 - s.p[2];
  assert.ok(speed(s) < 1e-6, `at rest: ${speed(s)}`);
  assert.ok(along > 3.4 && along < 4.4, `along ${along}`);
  console.log(`# a tap alone comes to rest ${along.toFixed(3)} m away`);
});

test("a_dash_can_follow_a_dash_at_once", () => {
  const s = fresh();
  run(s, 200, keys({}));
  const z0 = s.p[2];
  untilDashEnds(s, dashOnce("KeyW"));
  const z1 = s.p[2];
  // the next tick: a second double tap starts a second dash
  Move.advance(s, TICK_MS, dashOnce("KeyW"), floor);
  assert.ok(s.boost, "a second dash runs");
  untilDashEnds(s, keys({}));
  assert.ok(z0 - z1 > 2.3 && z1 - s.p[2] > 2.3, `first ${z0 - z1}, second ${z1 - s.p[2]}`);
});

test("no_dash_in_the_air", () => {
  const tapped = fresh([0, 3, 0]), plainFall = fresh([0, 3, 0]);
  run(tapped, 5 * TICK_MS, keys({}));
  run(plainFall, 5 * TICK_MS, keys({}));
  assert.equal(tapped.ground, false, "in the air");
  Move.advance(tapped, TICK_MS, dashOnce("KeyW"), floor);
  Move.advance(plainFall, TICK_MS, keys({}), floor);
  assert.equal(tapped.boost, null);
  assert.equal(tapped.dashes, 0);
  run(tapped, 30 * TICK_MS, keys({}));
  run(plainFall, 30 * TICK_MS, keys({}));
  assert.deepEqual(tapped.p, plainFall.p);
  assert.deepEqual(tapped.v, plainFall.v);
  // a tap is dropped, not kept: landed, nothing starts
  assert.ok(tapped.ground);
  assert.equal(tapped.boost, null);
  assert.equal(tapped.dashes, 0);
  // and off a jump's top
  const j = fresh();
  run(j, 200, keys({}));
  Move.advance(j, TICK_MS, keys({ jump: true }), floor);
  run(j, 10 * TICK_MS, keys({}));
  assert.equal(j.ground, false);
  Move.advance(j, TICK_MS, dashOnce("KeyD"), floor);
  assert.equal(j.boost, null);
  assert.equal(j.dashes, 0);
});

test("a_runner_keeps_their_run_after_a_dash", () => {
  const s = fresh();
  run(s, 2000, keys({ fwd: 1 }));
  assert.ok(Math.abs(speed(s) - 8) < 0.05);
  untilDashEnds(s, dashOnce("KeyW", { fwd: 1 }));
  assert.ok(Math.abs(speed(s) - 8) < 0.05, `out at ${speed(s)}`);
  // standing still, out at BOOST_EXIT
  const t = fresh();
  run(t, 200, keys({}));
  untilDashEnds(t, dashOnce("KeyA"));
  assert.ok(Math.abs(speed(t) - 6) < 1e-9, `out at ${speed(t)}`);
});

test("boost_scale_shortens_the_dash_not_its_time", () => {
  const full = fresh(), half = fresh();
  run(full, 200, keys({}));
  run(half, 200, keys({}));
  const msFull = untilDashEnds(full, dashOnce("KeyW"));
  Move.advance(half, TICK_MS, dashOnce("KeyW", { boostScale: 0.5 }), floor);
  const rec = half.boost;
  const msHalf = TICK_MS + untilDashEnds(half, keys({ boostScale: 0.5 }));
  const df = -full.p[2], dh = -half.p[2];
  assert.ok(Math.abs(dh / df - 0.5) <= 0.025, `half ${dh} of ${df}`);
  assert.equal(msHalf, msFull, "the dash's time");
  assert.ok(Math.abs(rec.elapsed - 200) < 1e-6, `ended at ${rec.elapsed} ms`);
});

test("jump_scale_lowers_the_jump", () => {
  const peak = (scale) => {
    const s = fresh();
    run(s, 200, keys({}));
    let top = 0, left = false;
    run(s, 2000, () => ({ ...keys({ jump: !left })(), jumpScale: scale }), floor, (q) => { if (!q.ground) { left = true; top = Math.max(top, q.p[1]); } });
    return top;
  };
  const whole = peak(undefined), low = peak(0.6);
  assert.ok(Math.abs(low / whole - 0.6) <= 0.6 * 0.03, `apex ${low} of ${whole}`);
});

test("dashes_and_hops_are_counted_when_they_start", () => {
  const s = fresh();
  assert.equal(s.dashes, 0);
  assert.equal(s.hops, 0);
  run(s, 200, keys({}));
  // several ticks in a frame: the counters still see each start
  Move.advance(s, 3 * TICK_MS, dashOnce("KeyW"), floor);
  assert.equal(s.dashes, 1);
  // a tap while one runs starts nothing
  Move.advance(s, TICK_MS, dashOnce("KeyW"), floor);
  assert.equal(s.dashes, 1);
  untilDashEnds(s, keys({}));
  Move.advance(s, TICK_MS, dashOnce("KeyS"), floor);
  assert.equal(s.dashes, 2);
  untilDashEnds(s, keys({}));
  // a held jump hops on every landing (autohop): each counted
  let landings = 0, was = s.ground;
  run(s, 3000, keys({ jump: true }), floor, (q) => { if (q.ground && !was) landings++; was = q.ground; });
  assert.ok(s.hops >= 4 && Math.abs(s.hops - landings) <= 1, `hops ${s.hops}, landings ${landings}`);
  // down: neither
  const d = fresh();
  run(d, 200, keys({}));
  run(d, 300, keys({ jump: true, boost: "KeyW", down: true }));
  assert.deepEqual([d.dashes, d.hops], [0, 0]);
});

test("no_scales_is_todays_step", () => {
  // literal values from the file at c5b4cb3 (before the dash changed), with
  // its constants put back: settle, run aslant, a dash on the ground, then
  // hops; with no scales and with both at 1
  const OLD = { BOOST_SPEED: 40, BOOST_MS: 225, BOOST_EXIT: 13, BOOST_COOLDOWN: 2600 };
  for (const scales of [{}, { boostScale: 1, jumpScale: 1 }]) {
    const s = fresh();
    Object.assign(Move.C, OLD);
    let n = 0;
    const input = (extra) => () => { n++; return { yaw: 0.3, fwd: 1, side: 0.5, jump: false, boost: null, ...scales, ...extra(n) }; };
    const ticks = (k, f) => { for (let i = 0; i < k; i++) Move.advance(s, TICK_MS, f, floor); };
    ticks(20, input(() => ({ fwd: 0, side: 0 })));
    ticks(20, input(() => ({})));
    ticks(1, input(() => ({ boost: "KeyD" })));
    ticks(30, input(() => ({})));
    ticks(60, input(() => ({ jump: true })));
    assert.deepEqual(s.p, [15.935326897677825, 1.1947366149536183, -12.687180618957003], JSON.stringify(scales));
    assert.deepEqual(s.v, [5.566121537350739, -0.5384615953640343, -7.18922880143335], JSON.stringify(scales));
  }
  Object.assign(Move.C, DEFAULTS);
});

test("walls_stop_the_player", () => {
  const s = fresh();
  run(s, 5000, keys({ fwd: 1, side: 1, yaw: 0.7 }), walled);
  assert.ok(Math.abs(s.p[0]) <= 12 && Math.abs(s.p[2]) <= 12, `at ${s.p}`);
  const t = fresh();
  run(t, 5000, keys({ fwd: 1 }), walled);
  assert.ok(Math.abs(t.p[2]) <= 12 && Math.abs(t.p[2]) > 11, `at ${t.p}`);
});

test("the_clone_blocks_the_player", () => {
  const clone = { pos: [0, 0, 4], top: 1.8 };
  const env = { hits: (p, h) => walled.hits(p) || Move.blocks(p, h, clone), autohop: true };
  // yaw π faces +z, straight at it
  const s = fresh([0, 0, 0]);
  let closest = Infinity;
  run(s, 3000, keys({ fwd: 1, yaw: Math.PI }), env, (t) => { closest = Math.min(closest, Math.hypot(t.p[0], t.p[2] - 4)); });
  assert.ok(Math.abs(s.p[2] - 3.5) < 0.01 && Math.abs(s.p[0]) < 1e-9, `stopped at ${s.p}`);
  assert.ok(closest >= 0.5 - 1e-6, `came within ${closest}`);
  // at an angle (a little to its side), it slides past
  const a = fresh([-0.3, 0, 0]);
  run(a, 3000, keys({ fwd: 1, yaw: Math.PI - 0.15 }), env, (t) => { closest = Math.min(closest, Math.hypot(t.p[0], t.p[2] - 4)); });
  assert.ok(a.p[2] > 5, `got past: ${a.p}`);
  assert.ok(closest >= 0.5 - 1e-6, `came within ${closest}`);
  // jumping well over its top is not blocked; no body, no block
  assert.equal(Move.blocks([0, 1.9, 4], 1.8, clone), false);
  assert.equal(Move.blocks([0, 0, 4], 1.8, null), false);
});

test("long_frame_does_not_tunnel", () => {
  const s = fresh();
  run(s, 3000, keys({ fwd: 1 }), walled);
  Move.advance(s, 5000, keys({ fwd: 1 }), walled);
  assert.ok(Math.abs(s.p[2]) <= 12 && Math.abs(s.p[0]) <= 12, `at ${s.p}`);
});

test("apply_tuning_changes_feel", () => {
  fresh();
  Move.applyTuning("JUMP_HEIGHT", 2.4);
  Move.applyTuning("not_a_key", 5);
  assert.equal(Move.C.not_a_key, undefined);
  const { peak } = jumpOnce(Move.make([0, 0, 0]));
  assert.ok(peak > 2.3 && peak < 2.5, `peak ${peak}`);
});

test("a cap limits ground speed", () => {
  const s = fresh();
  run(s, 300 * TICK_MS, keys({ fwd: 1, cap: 0.45 }));
  assert.ok(speed(s) > 0.40 && speed(s) <= 0.45 + 1e-9, `speed ${speed(s)}`);
});

test("down ignores jump and boost", () => {
  const s = fresh();
  run(s, 50 * TICK_MS, keys({ jump: true, boost: "KeyW", down: true, fwd: 1 }), floor, (t) => {
    assert.ok(t.ground, "stays on the ground");
    assert.ok(!t.boost, "no boost");
  });
});

test("no cap moves as before", () => {
  // literal values from the file at commit cdcb0df, before the cap existed
  const a = fresh();
  run(a, 100 * TICK_MS, keys({ fwd: 1, side: 0.5, yaw: 0.3 }));
  assert.deepEqual(a.p, [1.8814712107560443, 0, -11.394273061081911]);
  assert.deepEqual(a.v, [1.3033452630908173, 0, -7.893116692737966]);
  const b = fresh();
  run(b, 100 * TICK_MS, keys({ fwd: 1, side: 0.5, yaw: 0.3, cap: undefined, down: false }));
  assert.deepEqual(b.p, a.p);
  assert.deepEqual(b.v, a.v);
});

test("caps 0.3 and 0.2 settle at the cap", () => {
  for (const cap of [0.3, 0.2]) {
    const s = fresh();
    run(s, 300 * TICK_MS, keys({ fwd: 1, cap }));
    assert.ok(speed(s) > cap - 0.01 && speed(s) <= cap + 1e-9, `cap ${cap}: ${speed(s)}`);
  }
});

test("releasing the keys under a cap stops within 5 ticks", () => {
  const s = fresh();
  run(s, 300 * TICK_MS, keys({ fwd: 1, cap: 0.45 }));
  run(s, 5 * TICK_MS, keys({ fwd: 0, cap: 0.45 }));
  assert.equal(speed(s), 0);
});

test("cap 0 never moves and never gives NaN", () => {
  const s = fresh();
  run(s, 100 * TICK_MS, keys({ fwd: 1, side: 1, cap: 0 }), floor, (t) => {
    assert.ok(t.p.every(Number.isFinite) && t.v.every(Number.isFinite));
  });
  assert.deepEqual(s.p, [0, 0, 0]);
  assert.equal(speed(s), 0);
});

test("down in the air still falls and lands", () => {
  const s = fresh([0, 3, 0]);
  run(s, 200 * TICK_MS, keys({ down: true, jump: true }));
  assert.ok(s.ground && s.p[1] <= 0.05, `landed at ${s.p[1]}`);
});

test("a dash running when the body goes down ends at once, at the cap", () => {
  const s = fresh();
  run(s, 200, keys({}));
  Move.advance(s, TICK_MS, keys({ boost: "KeyW" }), floor);
  assert.ok(s.boost, "dashing");
  Move.advance(s, TICK_MS, keys({ fwd: 1, down: true, walk: true, cap: 0.45 }), floor);
  assert.equal(s.boost, null);
  assert.ok(speed(s) <= 0.45 + 1e-9, `speed ${speed(s)}`);
});

// ---- the force model, slice 4: the burden on the feet ----
{
  const { load: _l } = await import("./load.mjs");
  _l(["weapons.js"]);
}
const SWORD_G = 1169;
const nearB = (a, b, what, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${what}: ${a} vs ${b}`);

test("the_broadsword_alone_moves_as_before", () => {
  const b = Move.burden(SWORD_G, SWORD_G);
  assert.deepEqual([b.step, b.dash, b.dashCost], [1, 1, 1]);
  // unknown weights: unburdened
  for (const g of [null, undefined, NaN, "1169"]) assert.deepEqual(Move.burden(g, SWORD_G), { step: 1, dash: 1, dashCost: 1 }, String(g));
  assert.deepEqual(Move.burden(500, null), { step: 1, dash: 1, dashCost: 1 });
  // and the input under it is the input itself
  const input = { yaw: 0, fwd: 1, side: 0, jump: false, walk: false, boost: null };
  assert.equal(Move.burdened(input, Move.burden(SWORD_G, SWORD_G)), input);
});

test("lighter_is_quicker_heavier_slower_by_the_rule_and_bounded", () => {
  const rule = (g, p, lo, hi) => (g <= 0 ? hi : Math.min(hi, Math.max(lo, Math.pow(SWORD_G / g, p))));
  // machete 547, katana 908, spear 1528, zweihander 2864, sledgehammer 3573, sword + round shield 4060
  for (const g of [0, 272, 547, 908, 1169, 1528, 2864, 3573, 4060, 6762, 50000]) {
    const b = Move.burden(g, SWORD_G);
    nearB(b.step, rule(g, 0.3, 0.65, 1.25), `step ${g}`);
    nearB(b.dash, rule(g, 0.6, 0.55, 1.5), `dash ${g}`);
    nearB(b.dashCost, 1 / b.step, `dash cost ${g}`);
    assert.ok(b.step >= 0.65 && b.step <= 1.25 && b.dash >= 0.55 && b.dash <= 1.5, `${g} bounded`);
  }
  const k = Move.burden(908, SWORD_G), m = Move.burden(547, SWORD_G), z = Move.burden(2864, SWORD_G), h = Move.burden(3573, SWORD_G);
  assert.ok(m.step > k.step && k.step > 1.07 && k.dash > 1.15, "the katana and machete fleet");
  assert.ok(h.step < z.step && z.step < 0.8 && h.dash < 0.6, "the zweihander and sledgehammer heavy-footed");
  assert.ok(h.dashCost > 1.3 && m.dashCost <= 0.8, "the dash's cost follows");
  // carrying nothing: the quickest
  assert.deepEqual([Move.burden(0, SWORD_G).step, Move.burden(0, SWORD_G).dash], [1.25, 1.5]);
});

test("the_burden_moves_the_body", () => {
  const runFor = (b, input, ms) => {
    const s = fresh();
    for (let t = 0; t < ms; t += 15) Move.step(s, Move.burdened(input, b), floor);
    return Math.hypot(s.v[0], s.v[2]);
  };
  const run = { yaw: 0, fwd: 1, side: 0, jump: false, walk: false, boost: null };
  const walk = { ...run, walk: true };
  const ref = Move.burden(SWORD_G, SWORD_G), light = Move.burden(547, SWORD_G), heavy = Move.burden(3573, SWORD_G);
  nearB(runFor(ref, run, 3000), Move.C.sv_maxspeed, "run as before", 1e-6);
  nearB(runFor(light, run, 3000), Move.C.sv_maxspeed * light.step, "machete run", 1e-6);
  nearB(runFor(heavy, walk, 3000), Move.C.sv_maxspeed * Move.C.WALK * heavy.step, "hammer walk", 1e-6);
  // the dash: its speed × the burden's dash, on a tired scale
  const dashed = Move.burdened({ ...run, boostScale: 0.8 }, light);
  nearB(Move.dashSpeed(dashed.boostScale), Move.C.BOOST_SPEED * 0.8 * light.dash, "tired machete dash");
});

test("carried_sums_both_hands_a_shield_at_its_share_bare_hands_and_gloves_nothing", () => {
  const W = window.Weapons;
  const part = (to, w, t) => ({ name: "p", from_mm: 0, to_mm: to, width_mm: w, thickness_mm: t, material: "steel" });
  const arms = {
    materials: { steel: { density: 8000 } },
    weapons: {
      sword: { hands: 1, zones: [{ contact: "edged" }], parts: [part(1000, 30, 5)] }, // 1200 g
      shield: { hands: 1, zones: [{ contact: "blunt" }], plate: {}, parts: [part(500, 500, 1)] }, // 2000 g
      pole: { hands: 2, zones: [{ contact: "piercing", pointed: true }], parts: [part(2000, 25, 5)] }, // 2000 g
      gloves: { hands: 2, zones: [{ contact: "blunt", soft: true }], parts: [part(100, 100, 3)] },
    },
  };
  const holds = (...hs) => new Map(hs.map(([n, item, weapon]) => [`7:${n}`, { item, weapon }]));
  assert.equal(W.carried(arms, holds(), 7), 0);
  assert.equal(W.carried(arms, holds([1, 1, "sword"]), 7), 1200);
  // (follow-up: a shield counts at SHIELD_BURDEN_PM of its weight: 2000 → 500)
  assert.equal(W.SHIELD_BURDEN_PM, 250);
  assert.equal(W.carried(arms, holds([1, 1, "sword"], [0, 2, "shield"]), 7), 1700);
  assert.equal(W.carried(arms, holds([0, 2, "shield"]), 7), 500);
  assert.equal(W.carried(arms, holds([1, 3, "pole"], [0, 3, "pole"]), 7), 2000);
  assert.equal(W.carried(arms, holds([1, 4, "gloves"], [0, 5, "gloves"]), 7), 0);
  assert.equal(W.carried({ ...arms, materials: {} }, holds([1, 1, "sword"]), 7), null);
});

// Follow-up: the seeded shields at a quarter of their weight, with the
// seeded broadsword; the resulting burden and speeds.
test("a_shield_burdens_the_feet_at_a_quarter", async () => {
  const { ALL_ARMS } = await import("../tools/swing-physics.mjs");
  const W = window.Weapons, ref = W.weight(ALL_ARMS, "broadsword");
  assert.equal(ref, 1169);
  const kit = (...ws) => new Map(ws.map(([n, item, weapon]) => [`7:${n}`, { item, weapon }]));
  const cases = [
    // [kit, grams, step, dash]
    [kit([1, 1, "broadsword"], [0, 2, "round-shield"]), 1169 + 2891 / 4],
    [kit([1, 1, "broadsword"], [0, 2, "kite-shield"]), 1169 + 5593 / 4],
    [kit([1, 1, "broadsword"], [0, 2, "buckler"]), 1169 + 272 / 4],
    [kit([0, 2, "round-shield"]), 2891 / 4],
    [kit([0, 2, "kite-shield"]), 5593 / 4],
  ];
  const got = [];
  for (const [holds, grams] of cases) {
    const g = W.carried(ALL_ARMS, holds, 7);
    nearB(g, grams, "grams");
    const b = Move.burden(g, ref);
    nearB(b.step, Math.min(1.25, Math.max(0.65, Math.pow(ref / g, 0.3))), "step");
    nearB(b.dash, Math.min(1.5, Math.max(0.55, Math.pow(ref / g, 0.6))), "dash");
    got.push([g, b.step, b.dash].map((x) => Math.round(x * 1000) / 1000));
  }
  // sword + round shield: 1891.75 g, walk/run × 0.866, dash × 0.749
  assert.deepEqual(got[0], [1891.75, 0.866, 0.749]);
  // sword + kite: 2567.25 g, × 0.790 / 0.624; sword + buckler: 1237 g, × 0.983 / 0.967
  assert.deepEqual(got[1], [2567.25, 0.79, 0.624]);
  assert.deepEqual(got[2], [1237, 0.983, 0.967]);
  // a round shield alone is lighter than the sword: quicker than it
  assert.ok(got[3][1] > 1 && got[3][2] > 1);
  const walk = Move.C.sv_maxspeed * Move.C.WALK;
  nearB(walk * got[0][1], 2.8 * 0.866, "round: walk", 1e-3);
});

// (hazards, slice 1) ice: the feet hold by ICE_GRIP, friction and push
test("on_ice_a_run_slides_far_and_turns_slowly", () => {
  const ice = { ...floor, footing: () => "ice" };
  const stopAt = (env) => {
    const s = fresh();
    run(s, 3000, keys({ fwd: 1 }), env);
    const z0 = s.p[2];
    run(s, 4000, keys({}), env);
    return Math.abs(s.p[2] - z0);
  };
  const dry = stopAt(floor), wet = stopAt(ice);
  assert.ok(wet > 4 * dry, `ice ${wet} floor ${dry}`);
  // full speed ahead, then a turn to the right: on ice the run carries on
  const turn = (env) => {
    const s = fresh();
    run(s, 3000, keys({ fwd: 1 }), env);
    run(s, 300, keys({ side: 1 }), env);
    return Math.abs(s.v[2]) / speed(s);
  };
  assert.ok(turn(ice) > 0.6 && turn(floor) < 0.3, `ice ${turn(ice)} floor ${turn(floor)}`);
  assert.equal(Move.grip("ice"), Move.C.ICE_GRIP);
  assert.equal(Move.grip("flag"), 1);
  assert.equal(Move.grip(null), 1);
});

test("on_ice_a_dash_slides_on_after_it", () => {
  const ice = { ...floor, footing: () => "ice" };
  const after = (env) => {
    const s = fresh();
    run(s, 100, keys({}), env);
    run(s, Move.C.TICK * 1000, keys({ boost: "KeyW" }), env);
    run(s, 3000, keys({}), env);
    return Math.hypot(s.p[0], s.p[2]);
  };
  assert.ok(after(ice) > 2 * after(floor), `ice ${after(ice)} floor ${after(floor)}`);
});

// (solid bodies, slice 1) two bodies never end overlapped, and the one with
// more heft (mass, legs, footing) walks the other back; equals stall
test("two_bodies_never_end_overlapped_and_the_heavier_drive_wins", () => {
  const R = Move.BODY_RADIUS, dt = 1 / 60;
  const body = (x, kg) => ({ p: [x, 0, 0], was: null, r: R, h: 1.8, heft: Move.heft({ kg }) });
  // walking into each other at `v` m/s for 3 s: where each ends
  const meet = (kgA, kgB, v = 3, steps = 180) => {
    const a = body(-1, kgA), b = body(1, kgB);
    for (let n = 0; n < steps; n++) {
      a.was = a.p.slice(); b.was = b.p.slice();
      a.p[0] += v * dt; b.p[0] -= v * dt;
      Move.part([a, b], dt);
      assert.ok(b.p[0] - a.p[0] >= 2 * R - 1e-9, `overlapped at ${n}: ${a.p[0]} ${b.p[0]}`);
    }
    return [a.p[0], b.p[0]];
  };
  const [ea, eb] = meet(77, 77);
  assert.ok(Math.abs(ea + eb) < 1e-9 && Math.abs(ea + R) < 1e-9, `equals stall chest to chest: ${ea} ${eb}`);
  const [ha, hb] = meet(110, 65); // plate against a slight body
  assert.ok(ha > -R + 0.5 && hb > R + 0.5, `the heavy walks the light back: ${ha} ${hb}`);
  // a dash: 0.4 m a frame straight through never comes out the far side
  const a = body(-0.6, 77), b = body(0, 77);
  b.heft = 1e6; // (a wall of a body)
  for (let n = 0; n < 10; n++) { a.was = a.p.slice(); b.was = b.p.slice(); a.p[0] += 0.4; Move.part([a, b], dt); }
  assert.ok(b.p[0] - a.p[0] >= 2 * R - 1e-9, `dashed through: ${a.p[0]} ${b.p[0]}`);
  // one long frame's dash clean through, out the far side: put back
  const c = body(-0.6, 77), e = body(0, 77);
  c.was = c.p.slice(); e.was = e.p.slice(); c.p[0] = 0.7;
  Move.part([c, e], 0.25);
  assert.ok(e.p[0] - c.p[0] >= 2 * R - 1e-9, `dashed clean through: ${c.p[0]} ${e.p[0]}`);
  // a spawn on top: eased apart over a few frames, not at once
  const s = body(0, 77), t = body(0.1, 77);
  Move.part([s, t], dt);
  const first = t.p[0] - s.p[0];
  assert.ok(first < 2 * R - 1e-3, `at once: ${first}`);
  for (let n = 0; n < 60; n++) { s.was = s.p.slice(); t.was = t.p.slice(); Move.part([s, t], dt); }
  assert.ok(t.p[0] - s.p[0] >= 2 * R - 1e-9, `still overlapped: ${t.p[0] - s.p[0]}`);
  // a body this page does not move gives nothing; one against a wall neither
  const own = body(0, 77), other = { ...body(0.3, 77), moves: false };
  own.was = [-0.3, 0, 0]; other.was = [0.3, 0, 0];
  Move.part([own, other], dt);
  assert.ok(other.p[0] === 0.3 && own.p[0] <= 0.3 - 2 * R + 1e-9, `${own.p[0]} ${other.p[0]}`);
});
