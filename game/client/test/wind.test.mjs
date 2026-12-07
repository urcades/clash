import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

load(["movement.js", "wind.js"]);
const { Move, Wind } = window;

const FRAME = 1000 / 60;
const knobs = (o = {}) => ({ ...Wind.DEFAULTS, ...o });
const near = (a, b, what, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${what}: ${a} vs ${b}`);
const STILL = Object.freeze({ running: false, air: false, dashing: false, holding: false, swinging: false, guarding: false });
const doing = (o = {}) => ({ ...STILL, ...o });
const SPEEDS = { run: 8, walk: 8 * 0.35, slow: 0.8 };
// steps `w` from `from` for `ms` at 60 frames a second doing `d`; the time
// it reached (each frame's `each(w, now)` first true stops it: that time)
function frames(w, from, ms, d, k = knobs(), each) {
  let now = from;
  while (now < from + ms - 1e-9) {
    now += FRAME;
    Wind.step(w, FRAME, d, now, k);
    if (each && each(w, now)) return now;
  }
  return now;
}

test("costs_are_the_knobs", () => {
  const k = knobs();
  assert.equal(Wind.cost("dash", {}, k), 180);
  assert.equal(Wind.cost("light", {}, k), 70);
  assert.equal(Wind.cost("heavy", { charge: 0 }, k), 140);
  assert.equal(Wind.cost("heavy", {}, k), 140);
  assert.equal(Wind.cost("heavy", { charge: 1 }, k), 240);
  assert.equal(Wind.cost("heavy", { charge: 0.5 }, k), 190);
  assert.equal(Wind.cost("jump", {}, k), 60);
  assert.equal(Wind.cost("block", { taken: 500 }, k), 160);
  // the knobs as the tuning frame has them (stored units)
  const t = knobs();
  assert.equal(Wind.knob(t, "wind.dash", 200), true);
  assert.equal(t.dash, 200);
  assert.equal(Wind.knob(t, "wind.regen_per_s", 120000), true);
  assert.equal(t.regen_per_s, 120);
  assert.equal(Wind.knob(t, "wind.rest_ms", 500000), true);
  assert.equal(t.rest_ms, 500);
  assert.equal(Wind.knob(t, "wind.guard_regen_pm", 250), true);
  assert.equal(t.guard_regen, 0.25);
  assert.equal(Wind.knob(t, "wind.fresh_pm", 600), true);
  assert.equal(t.fresh, 600);
  assert.equal(Wind.knob(t, "wind.windup_pm", 1500), true);
  assert.equal(t.windup, 1.5);
  assert.equal(Wind.knob(t, "wind.show", 1000), true);
  assert.equal(t.show, true);
  assert.equal(Wind.knob(t, "wind.show", 0), true);
  assert.equal(t.show, false);
  assert.equal(Wind.knob(t, "crouch.ms", 1), false);
  assert.equal(Wind.knob(t, "dash.drop_mm", 1), false);
  // every stored default read back gives the module's own
  const stored = {
    "wind.dash": 180, "wind.light": 70, "wind.heavy": 140, "wind.charge": 100, "wind.jump": 60, "wind.hold_per_s": 40000, "wind.run_per_s": 35000,
    "wind.block": 320, "wind.regen_per_s": 160000, "wind.guard_regen_pm": 400, "wind.rest_ms": 1400000, "wind.fresh_pm": 500, "wind.gasp_ms": 1000000,
    "wind.dash_floor_pm": 500, "wind.force_floor_pm": 600, "wind.windup_pm": 1400, "wind.guard_floor_pm": 600, "wind.raise_pm": 1400, "wind.jump_floor_pm": 600,
    "wind.lung_gain": 25, "wind.lungs_floor_pm": 150, "wind.rib_pm": 80, "wind.ribs_floor_pm": 400, "wind.clone_rest": 250, "wind.clone_ready": 700, "wind.show": 0,
    "wind.swim_per_s": 30000, "wind.under_per_s": 70000, "wind.smoke_per_s": 25000, "wind.flame_per_s": 60000,
  };
  const back = {};
  for (const [key, value] of Object.entries(stored)) assert.equal(Wind.knob(back, key, value), true, key);
  assert.deepEqual(back, { ...Wind.DEFAULTS });
});

test("spending_takes_wind_and_delays_recovery_by_the_wait", () => {
  const k = knobs(), w = Wind.create();
  assert.equal(k.rest_ms, 1400, "the wait (1 s until stage 3C Task 9)");
  w.wind = 900;
  Wind.spend(w, 180, 0, k);
  assert.equal(w.wind, 720);
  assert.equal(w.restUntil, 1400);
  frames(w, 0, 1380, STILL, k);
  assert.equal(w.wind, 720, "nothing back within the wait");
  frames(w, 1380, 130, STILL, k);
  assert.ok(w.wind > 720, `back after it: ${w.wind}`);
  // a cost of nothing spends nothing and does not delay recovery
  const z = Wind.create();
  Wind.spend(z, 0, 5000, k);
  assert.equal(z.restUntil, 0);
});

test("standing_refills_from_empty_in_about_six_seconds", () => {
  const k = knobs(), w = Wind.create();
  Wind.spend(w, 1000, 0, k); // all of it (no more than there was: no gasp)
  assert.equal(w.wind, 0);
  assert.equal(Wind.gasping(w, 0), false);
  const full = frames(w, 0, 10000, STILL, k, (q) => q.wind >= 1000);
  const after = (full - k.rest_ms) / 1000;
  assert.ok(after >= 6.0 && after <= 6.5, `full ${after} s after the wait`);
  assert.equal(w.wind, 1000, "never past the capacity");
  // walking or crouched is standing to it; a smaller capacity refills its
  // share of the rate, up to itself
  const half = Wind.create();
  half.capacity = 500;
  half.wind = 0;
  frames(half, 0, 1000, STILL, k);
  near(half.wind, 80, "half the lungs, half the rate", 0.5);
  frames(half, 1000, 10000, STILL, k);
  assert.equal(half.wind, 500);
});

test("no_recovery_while_running_in_the_air_dashing_holding_or_swinging", () => {
  const k = knobs();
  for (const what of ["air", "dashing", "swinging"]) {
    const w = Wind.create();
    w.wind = 500;
    frames(w, 0, 2000, doing({ [what]: true }), k);
    assert.equal(w.wind, 500, what);
  }
  // running in the air: neither trickles nor recovers
  const a = Wind.create();
  a.wind = 500;
  frames(a, 0, 2000, doing({ running: true, air: true }), k);
  assert.equal(a.wind, 500, "running in the air");
  for (const what of ["running", "holding"]) {
    const w = Wind.create();
    w.wind = 500;
    frames(w, 0, 2000, doing({ [what]: true }), k);
    assert.ok(w.wind < 500, `${what}: ${w.wind}`);
  }
  // being opened is none of these: nothing in `doing` says it, so it recovers
  const o = Wind.create();
  o.wind = 500;
  frames(o, 0, 1000, STILL, k);
  assert.ok(o.wind > 500);
});

test("a_guard_up_recovers_at_four_tenths", () => {
  const k = knobs(), g = Wind.create(), s = Wind.create();
  g.wind = s.wind = 0;
  frames(g, 0, 1000, doing({ guarding: true }), k);
  frames(s, 0, 1000, STILL, k);
  near(s.wind, 160, "standing", 0.5);
  near(g.wind, 64, "guarding", 0.5);
});

test("running_trickles_and_ends_in_a_gasp", () => {
  const k = knobs(), w = Wind.create();
  let last = w.wind;
  const at = frames(w, 0, 40000, doing({ running: true }), k, (q, now) => {
    assert.ok(q.wind <= last, "never recovers while running");
    last = q.wind;
    return Wind.gasping(q, now);
  });
  assert.ok(at >= 28000 && at <= 29000, `gasp at ${at} ms`);
  assert.equal(w.wind, 0);
  assert.ok(w.restUntil >= at + k.rest_ms - 1e-6, "the rest is held off");
  // holding a charge trickles too
  const h = Wind.create();
  frames(h, 0, 1000, doing({ holding: true }), k);
  near(h.wind, 960, "a second held", 0.5);
});

test("a_cost_larger_than_the_wind_left_starts_the_gasp_and_still_spends", () => {
  const k = knobs(), w = Wind.create();
  w.wind = 100;
  Wind.spend(w, 180, 5000, k);
  assert.equal(w.wind, 0);
  assert.equal(Wind.gasping(w, 5000), true);
  assert.equal(Wind.gasping(w, 5999), true);
  assert.equal(Wind.gasping(w, 6000), false);
  // exactly what is left: empty, no gasp
  const e = Wind.create();
  e.wind = 180;
  Wind.spend(e, 180, 0, k);
  assert.equal(e.wind, 0);
  assert.equal(Wind.gasping(e, 0), false);
});

test("a_dash_that_empties_the_wind_gasps_when_it_ends", () => {
  const k = knobs(), w = Wind.create();
  w.wind = 100;
  Wind.spend(w, 180, 5000, k, { defer: true });
  assert.equal(w.wind, 0);
  assert.equal(w.gaspDue, true);
  assert.equal(Wind.gasping(w, 5100), false, "not while the dash runs");
  Wind.dashEnded(w, 5200, k);
  assert.equal(w.gaspDue, false);
  assert.equal(Wind.gasping(w, 5200), true);
  assert.equal(Wind.gasping(w, 6199), true);
  assert.equal(Wind.gasping(w, 6200), false);
  // a dash's end with no gasp due does nothing
  const f = Wind.create();
  Wind.dashEnded(f, 100, k);
  assert.equal(Wind.gasping(f, 100), false);
});

test("a_dashs_gasp_lasts_its_time_and_wind_returns_after_the_wait", () => {
  // a dash's gasp starts 200 ms after its spending and lasts gasp_ms; the
  // 1.4 s wait outlasts it by 200 ms, so nothing comes back during it
  // (with the 1 s wait before stage 3C Task 9, its last 200 ms did)
  const k = knobs(), w = Wind.create();
  w.wind = 100;
  Wind.spend(w, 180, 0, k, { defer: true });
  frames(w, 0, 200, doing({ dashing: true }), k);
  Wind.dashEnded(w, 200, k);
  frames(w, 200, 1150 - 200, STILL, k);
  assert.equal(Wind.gasping(w, 1150), true);
  assert.equal(w.wind, 0, "nothing back during the gasp");
  assert.equal(Wind.gasping(w, 1200), false, "over after gasp_ms");
  frames(w, 1150, 1600 - 1150, STILL, k);
  assert.ok(w.wind > 0, `back after the wait: ${w.wind}`);
  // with a shorter wait the wind comes back in the gasp
  const k1 = knobs({ rest_ms: 1000 }), v = Wind.create();
  v.wind = 100;
  Wind.spend(v, 180, 0, k1, { defer: true });
  frames(v, 0, 200, doing({ dashing: true }), k1);
  Wind.dashEnded(v, 200, k1);
  frames(v, 200, 1150 - 200, STILL, k1);
  assert.ok(Wind.gasping(v, 1150) && v.wind > 0, `back during the gasp: ${v.wind}`);
  // with no wait the wind comes back through the whole gasp
  const k0 = knobs({ rest_ms: 0 }), z = Wind.create();
  z.wind = 50;
  Wind.spend(z, 180, 0, k0);
  frames(z, 0, 990, STILL, k0);
  assert.equal(Wind.gasping(z, 990), true);
  near(z.wind, 160 * 0.99, "a gasp's worth", 2);
});

test("strength_is_full_down_to_the_fresh_mark_then_falls_to_zero", () => {
  const k = knobs(), w = Wind.create();
  const at = (wind) => { w.wind = wind; return Wind.strength(w, 0, k); };
  assert.equal(at(1000), 1);
  assert.equal(at(500), 1);
  near(at(250), 0.5, "halfway to the mark");
  near(at(100), 0.2, "a fifth");
  assert.equal(at(0), 0);
  // against a whole body's 1000, not the body's own capacity
  w.capacity = 400;
  near(at(400), 0.8, "a full small store");
  // fresh 0: never weakened; the scales and stretches
  assert.equal(Wind.strength({ ...w, wind: 0 }, 0, knobs({ fresh: 0 })), 1);
  near(Wind.scale(0, 0.6), 0.6, "floor at 0");
  near(Wind.scale(1, 0.6), 1, "whole at 1");
  near(Wind.scale(0.5, 0.5), 0.75, "between");
  near(Wind.stretch(1, 1.4), 1, "no stretch at 1");
  near(Wind.stretch(0, 1.4), 1.4, "most at 0");
  near(Wind.stretch(0.5, 1.4), 1.2, "between");
});

test("strength_is_zero_while_gasping", () => {
  const k = knobs(), w = Wind.create();
  w.wind = 900;
  w.gaspUntil = 1000;
  assert.equal(Wind.strength(w, 500, k), 0);
  assert.equal(Wind.strength(w, 1000, k), 1);
});

test("six_dashes_from_full_end_in_a_gasp", () => {
  const k = knobs(), w = Wind.create(), move = { dashes: 0, hops: 0 };
  let seen = { dashes: 0, hops: 0 }, now = 0;
  for (let i = 1; i <= 6; i++) {
    move.dashes++;
    seen = Wind.paid(w, move, seen, now, k);
    now = frames(w, now, 200, doing({ dashing: true }), k);
    Wind.dashEnded(w, now, k);
    if (i < 6) assert.equal(Wind.gasping(w, now), false, `dash ${i}`);
    else assert.equal(Wind.gasping(w, now), true, "the sixth gasps");
    if (i === 5) near(w.wind, 100, "after five");
    now = frames(w, now, 200, STILL, k);
  }
  assert.equal(w.wind, 0);
});

test("every_hop_is_paid_for", () => {
  // a held Space hops on every landing (autohop): each one paid
  const k = knobs(), w = Wind.create(), s = Move.make([0, 0, 0]);
  const env = { hits: (p) => p[1] < 0, autohop: true };
  let seen = { dashes: 0, hops: 0 };
  for (let t = 0; t < 200; t += FRAME) Move.advance(s, FRAME, () => ({ yaw: 0, fwd: 0, side: 0, jump: false, boost: null }), env);
  for (let t = 0; t < 3000; t += FRAME) {
    Move.advance(s, FRAME, () => ({ yaw: 0, fwd: 0, side: 0, jump: true, boost: null }), env);
    seen = Wind.paid(w, s, seen, t, k);
  }
  assert.ok(s.hops >= 3, `hops ${s.hops}`);
  assert.equal(seen.hops, s.hops);
  assert.equal(w.wind, 1000 - 60 * s.hops);
  // several in one frame are each paid; a dash is paid as one, deferred
  const f = Wind.create();
  let seen2 = Wind.paid(f, { dashes: 0, hops: 3 }, { dashes: 0, hops: 0 }, 0, k);
  assert.equal(f.wind, 820);
  f.wind = 100;
  seen2 = Wind.paid(f, { dashes: 1, hops: 3 }, seen2, 10, k);
  assert.deepEqual(seen2, { dashes: 1, hops: 3 });
  assert.equal(f.wind, 0);
  assert.equal(f.gaspDue, true);
  assert.equal(Wind.gasping(f, 10), false);
  // a body made anew (its counts back to 0) is not paid for
  const g = Wind.create();
  const seen3 = Wind.paid(g, { dashes: 0, hops: 0 }, { dashes: 4, hops: 9 }, 0, k);
  assert.equal(g.wind, 1000);
  assert.deepEqual(seen3, { dashes: 0, hops: 0 });
});

test("a_winded_jump_is_lower_not_refused", () => {
  const k = knobs(), w = Wind.create();
  w.wind = 0;
  const out = Wind.moveInput({ yaw: 0, fwd: 0, side: 0, jump: true, boost: null, walk: true }, w, 10000, k, SPEEDS);
  near(out.jumpScale, 0.6, "jumpScale");
  assert.equal(out.jump, true);
  w.wind = 250;
  near(Wind.moveInput({ jump: true, walk: true }, w, 10000, k, SPEEDS).jumpScale, 0.8, "half strength");
});

test("a_winded_run_sinks_to_a_walk", () => {
  const k = knobs(), w = Wind.create();
  const run = { yaw: 0, fwd: 1, side: 0, jump: false, boost: null, walk: false };
  w.wind = 0;
  near(Wind.moveInput(run, w, 10000, k, SPEEDS).cap, SPEEDS.walk, "t 0: the walk");
  w.wind = 250;
  near(Wind.moveInput(run, w, 10000, k, SPEEDS).cap, SPEEDS.walk + (SPEEDS.run - SPEEDS.walk) * 0.5, "t 0.5");
  w.wind = 1000;
  const whole = Wind.moveInput(run, w, 10000, k, SPEEDS);
  assert.ok(whole.cap === undefined || whole.cap >= SPEEDS.run, `t 1: ${whole.cap}`);
  // a cap already lower stays; walking is not capped
  w.wind = 0;
  assert.equal(Wind.moveInput({ ...run, cap: 1 }, w, 10000, k, SPEEDS).cap, 1);
  assert.equal(Wind.moveInput({ ...run, walk: true }, w, 10000, k, SPEEDS).cap, undefined);
  // and Move runs at no more than the walk
  const s = Move.make([0, 0, 0]);
  const env = { hits: (p) => p[1] < 0, autohop: true };
  for (let t = 0; t < 3000; t += FRAME) Move.advance(s, FRAME, () => Wind.moveInput(run, w, 10000, k, SPEEDS), env);
  near(Math.hypot(s.v[0], s.v[2]), SPEEDS.walk, "speed", 0.05);
});

test("a_winded_dash_is_half_as_far", () => {
  const k = knobs(), env = { hits: (p) => p[1] < 0, autohop: true };
  const dash = (wind) => {
    const w = Wind.create(), s = Move.make([0, 0, 0]);
    w.wind = wind;
    for (let t = 0; t < 200; t += FRAME) Move.advance(s, FRAME, () => ({ yaw: 0, fwd: 0, side: 0, jump: false, boost: null, walk: true }), env);
    let first = true;
    const input = () => {
      const sample = { yaw: 0, fwd: 0, side: 0, jump: false, boost: first ? "KeyW" : null, walk: true };
      first = false;
      return Wind.moveInput(sample, w, 10000, k, SPEEDS);
    };
    const from = s.p[2];
    Move.advance(s, FRAME, input, env);
    while (s.boost) Move.advance(s, FRAME, input, env);
    assert.equal(s.dashes, 1);
    return from - s.p[2];
  };
  const whole = dash(1000), tired = dash(0);
  assert.ok(Math.abs(tired / whole - 0.5) <= 0.025, `${tired} of ${whole}`);
});

test("gasping_walks_slowly_and_cannot_dash_or_jump_and_is_not_down", () => {
  const k = knobs(), w = Wind.create();
  w.wind = 600;
  w.gaspUntil = 1000;
  const out = Wind.moveInput({ yaw: 0, fwd: 1, side: 0, jump: true, boost: "KeyW", walk: false }, w, 500, k, SPEEDS);
  assert.equal(out.walk, true);
  assert.equal(out.jump, false);
  assert.equal(out.boost, null);
  assert.equal(out.cap, SPEEDS.slow);
  assert.ok(!out.down, "never down");
  assert.equal(Wind.moveInput({ fwd: 1, cap: 0.5 }, w, 500, k, SPEEDS).cap, 0.5, "a lower cap stays");
  // (a running dash is not ended by it: Move.step with no `down`)
  const s = Move.make([0, 0, 0]), env = { hits: (p) => p[1] < 0, autohop: true };
  for (let t = 0; t < 200; t += FRAME) Move.advance(s, FRAME, () => ({ yaw: 0, fwd: 0, side: 0, jump: false, boost: null }), env);
  Move.advance(s, FRAME, () => ({ yaw: 0, fwd: 0, side: 0, jump: false, boost: "KeyW" }), env);
  assert.ok(s.boost);
  Move.advance(s, FRAME, () => Wind.moveInput({ yaw: 0, fwd: 0, side: 0, jump: false, boost: null }, w, 500, k, SPEEDS), env);
  assert.ok(s.boost, "the dash runs on");
});

test("full_wind_changes_no_input", () => {
  const k = knobs(), w = Wind.create();
  const samples = [
    { yaw: 0.3, fwd: 1, side: 0, jump: true, boost: "KeyA", walk: false },
    { yaw: 0, fwd: 0, side: 1, jump: false, boost: null, walk: true, cap: 0.8, down: true },
  ];
  for (const sample of samples) assert.deepEqual(Wind.moveInput(sample, w, 0, k, SPEEDS), sample);
  // above the fresh mark is full too
  w.wind = 501;
  assert.deepEqual(Wind.moveInput(samples[0], w, 0, k, SPEEDS), samples[0]);
});

test("a_long_frame_is_clamped", () => {
  const k = knobs(), w = Wind.create();
  w.wind = 0;
  Wind.step(w, 10000, STILL, 10000, k);
  near(w.wind, 40, "a quarter second of recovery");
  const r = Wind.create();
  Wind.step(r, 10000, doing({ running: true }), 10000, k);
  near(r.wind, 1000 - 35 * 0.25, "a quarter second of running");
  const n = Wind.create();
  n.wind = 500;
  Wind.step(n, -5, STILL, 10000, k);
  Wind.step(n, NaN, STILL, 10000, k);
  assert.equal(n.wind, 500, "no time, nothing");
});

test("reset_refills", () => {
  const k = knobs(), w = Wind.create();
  assert.deepEqual(w, { wind: 1000, capacity: 1000, restUntil: 0, gaspUntil: 0, gaspDue: false, breath: { phase: 0, effort: 0, sag: 0, gaspU: 0, heard: 0 } });
  Wind.breath(w, 500, 4000, k);
  w.wind = 100;
  Wind.spend(w, 180, 5000, k, { defer: true });
  w.gaspUntil = 9000;
  Wind.reset(w);
  assert.deepEqual(w, Wind.create());
  assert.equal(Wind.gasping(w, 5000), false);
});

test("a_swing_is_paid_once_when_released", () => {
  const k = knobs(), w = Wind.create();
  const light = { kind: "light", charge: 0 }, heavy = { kind: "heavy", charge: 0 };
  let paid = null, d;
  d = Wind.swung(w, light, "windup", paid, 0, k);
  paid = d.paid;
  assert.equal(w.wind, 1000, "nothing in its windup");
  assert.deepEqual([d.swinging, d.holding], [true, false]);
  d = Wind.swung(w, light, "active", paid, 10, k);
  paid = d.paid;
  assert.equal(w.wind, 930);
  d = Wind.swung(w, light, "recover", paid, 20, k);
  paid = d.paid;
  assert.equal(w.wind, 930, "once");
  assert.equal(d.swinging, true);
  // a held heavy: holding while held, its charge's share when let go
  d = Wind.swung(w, heavy, "hold", paid, 30, k);
  paid = d.paid;
  assert.deepEqual([d.swinging, d.holding], [false, true]);
  assert.equal(w.wind, 930);
  heavy.charge = 0.5;
  d = Wind.swung(w, heavy, "active", paid, 40, k);
  paid = d.paid;
  assert.equal(w.wind, 930 - 190);
  // over, or none: nothing
  d = Wind.swung(w, heavy, "done", paid, 50, k);
  assert.deepEqual([d.swinging, d.holding], [false, false]);
  d = Wind.swung(w, null, "done", d.paid, 60, k);
  assert.equal(w.wind, 740);
  // one first seen over (a long frame) is still paid
  const quick = { kind: "light", charge: 0 };
  Wind.swung(w, quick, "done", null, 70, k);
  assert.equal(w.wind, 670);
});

// --- wind in the fight (3C Task 7) ---

test("no_claim_at_or_above_fresh", () => {
  const k = knobs(), w = Wind.create();
  assert.equal(Wind.claim(w, 0, k), null, "whole");
  w.wind = 500;
  assert.equal(Wind.claim(w, 0, k), null, "at the fresh mark");
  w.wind = 499.6;
  assert.equal(Wind.claim(w, 0, k), 500, "rounded, below the mark");
  w.wind = 312.2;
  assert.equal(Wind.claim(w, 0, k), 312);
  w.wind = 0;
  assert.equal(Wind.claim(w, 0, k), 0);
  // a small store full is still claimed by what it holds (against a whole body's 1000)
  w.capacity = 300;
  w.wind = 300;
  assert.equal(Wind.claim(w, 0, k), 300);
});

test("a_gasping_body_claims_zero", () => {
  const k = knobs(), w = Wind.create();
  w.wind = 900;
  w.gaspUntil = 1000;
  assert.equal(Wind.claim(w, 500, k), 0);
  assert.equal(Wind.claim(w, 1000, k), null, "over");
});

test("capacity_follows_the_lungs_steeply", () => {
  const k = knobs();
  for (const [lungs, want] of [[1000, 1000], [972, 300], [980, 500], [960, 150], [996, 900], [0, 150]]) {
    near(Wind.capacity(lungs, k), want, `lungs ${lungs}`, 1e-9);
  }
  // the knobs, and nonsense held
  near(Wind.capacity(990, knobs({ lung_gain: 10 })), 900, "gain 10");
  near(Wind.capacity(0, knobs({ lungs_floor: 0.3 })), 300, "floor 0.3");
  assert.equal(Wind.capacity(1200, k), 1000);
  assert.equal(Wind.capacity(NaN, k), 1000);
});

test("capacity_falling_takes_the_wind_with_it_and_does_not_gasp", () => {
  const k = knobs(), w = Wind.create();
  w.restUntil = 777;
  Wind.setLungs(w, 972, k);
  near(w.capacity, 300, "capacity");
  near(w.wind, 300, "the wind falls to it");
  assert.equal(w.restUntil, 777, "the wait untouched");
  assert.equal(Wind.gasping(w, 0), false);
  assert.equal(w.gaspDue, false);
  // a wind already under it stays; healed, the capacity comes back and the wind does not jump
  w.wind = 120;
  Wind.setLungs(w, 960, k);
  near(w.wind, 120, "under the new capacity");
  Wind.setLungs(w, 1000, k);
  assert.equal(w.capacity, 1000);
  near(w.wind, 120, "refills by recovery, not at once");
  // recovery stops at the capacity
  Wind.setLungs(w, 972, k);
  frames(w, 1000, 10000, STILL, k);
  near(w.wind, 300, "full is the capacity");
});

test("recovery_is_scaled_by_capacity", () => {
  const k = knobs(), whole = Wind.create(), hurt = Wind.create();
  Wind.setLungs(hurt, 986, k); // capacity 650
  whole.wind = hurt.wind = 0;
  frames(whole, 0, 1000, STILL, k);
  frames(hurt, 0, 1000, STILL, k);
  near(whole.wind, 160, "a whole body: 160 a second", 1);
  near(hurt.wind, 160 * 0.65, "650 of 1000: 104 a second", 1);
});

test("a_tired_windup_is_longer_up_to_1_4", () => {
  const k = knobs(), def = { base_momentum: 500, windup_ms: 420, active_ms: 200, recover_ms: 480 };
  const at = (t) => Wind.windup(def, t, k);
  near(at(0).windup_ms, 420 * 1.4, "empty");
  near(at(0.5).windup_ms, 420 * 1.2, "halfway");
  // only the windup: the rest of the row as it was, and the row itself untouched
  const d = at(0.25);
  assert.notEqual(d, def);
  assert.deepEqual({ ...d, windup_ms: 420 }, def);
  assert.equal(def.windup_ms, 420);
  near(Wind.windup(def, 0, knobs({ windup: 2 })).windup_ms, 840, "the knob");
});

test("a_fresh_windup_is_the_same_row", () => {
  const k = knobs(), def = { base_momentum: 88, windup_ms: 180, active_ms: 160, recover_ms: 260 };
  assert.equal(Wind.windup(def, 1, k), def);
  assert.equal(Wind.windup(def, 0, knobs({ windup: 1 })).windup_ms, 180);
  assert.equal(Wind.windup(null, 0, k), null);
});

// --- the wiring main.js hands to Wind (3C Task 9) ---

test("a_tired_held_carries_the_stretched_windup", () => {
  const held = { weapon: "broadsword", hand: "right", grip: 1, def: { windup_ms: 180, active_ms: 160, recover_ms: 260 } };
  assert.equal(Wind.tired(held, 1, knobs()), held, "fresh: the same held");
  const t = Wind.tired(held, 0, knobs());
  assert.notEqual(t, held);
  near(t.def.windup_ms, 180 * 1.4, "empty: 1.4 times");
  assert.equal(t.weapon, "broadsword");
  assert.equal(held.def.windup_ms, 180, "the row itself untouched");
  near(Wind.tired(held, 0.5, knobs()).def.windup_ms, 180 * 1.2, "halfway");
  assert.equal(Wind.tired(null, 0, knobs()), null);
});

test("a_tired_guard_rises_over_a_stretched_raise", () => {
  near(Wind.raise(120, 1, knobs()), 120, "fresh");
  near(Wind.raise(120, 0, knobs()), 168, "empty: 1.4 times");
  near(Wind.raise(120, 0.5, knobs({ raise: 2 })), 180, "the knob");
});

test("a_stopped_blow_is_paid_by_what_the_guard_took", () => {
  const w = Wind.create();
  Wind.blocked(w, 500, 1000, knobs());
  near(w.wind, 1000 - 320 * 500 / 1000, "a sword heavy stopped whole: 160");
  assert.ok(w.restUntil > 1000, "recovery put off");
  Wind.blocked(w, 0, 1000, knobs());
  near(w.wind, 840, "nothing taken, nothing paid");
  // more than is left: the gasp
  const e = Wind.create();
  e.wind = 10;
  Wind.blocked(e, 500, 2000, knobs());
  assert.equal(e.wind, 0);
  assert.ok(Wind.gasping(e, 2001));
});

test("a_locked_body_is_refilled_to_what_its_lungs_hold", () => {
  const w = Wind.create();
  w.wind = 20;
  w.gaspUntil = 5000;
  Wind.refill(w, 990, knobs());
  near(w.capacity, Wind.capacity(990, knobs()), "the lungs' capacity");
  near(w.wind, w.capacity, "full to it");
  assert.equal(Wind.gasping(w, 1000), false);
  Wind.refill(w, 1000, knobs());
  assert.equal(w.wind, 1000);
});

// ---- the force model, slice 4: a swing's wind follows its weapon ----

test("a_swing_costs_its_kind_times_its_rows_wind", () => {
  const k = knobs();
  const cut = (o) => ({ kind: "light", variant: "slash", style: "blade", charge: 0, ...o });
  // (no figure, or the references' 1000: today's cost)
  assert.equal(Wind.swingCost(cut({}), k), 70);
  assert.equal(Wind.swingCost(cut({ windPm: 1000 }), k), 70);
  assert.equal(Wind.swingCost(cut({ kind: "heavy", windPm: 1000, charge: 1 }), k), 240);
  // derived: × wind_pm
  near(Wind.swingCost(cut({ windPm: 2187 }), k), 70 * 2.187, "sledgehammer light");
  near(Wind.swingCost(cut({ kind: "heavy", style: "blade2", windPm: 2187, charge: 0.5 }), k), (140 + 50) * 2.187, "sledgehammer heavy half charged");
  near(Wind.swingCost(cut({ windPm: 464 }), k), 70 * 0.464, "machete light");
  // a junk figure is today's
  for (const windPm of [null, undefined, "2000", -1, NaN]) assert.equal(Wind.swingCost(cut({ windPm }), k), 70, String(windPm));
});

test("a_thrust_costs_a_share_of_a_cut", () => {
  const k = knobs();
  assert.equal(Wind.THRUST_WIND, 0.4);
  const sw = (style, variant, kind = "heavy", windPm = 1000) => ({ kind, variant, style, windPm, charge: 0 });
  near(Wind.swingCost(sw("blade", "stab"), k), 140 * 0.4, "sword stab");
  near(Wind.swingCost(sw("blade2", "lunge", "light", 2404), k), 70 * 2.404 * 0.4, "zweihander lunge");
  near(Wind.swingCost(sw("spear", "thrust"), k), 140 * 0.4, "spear thrust");
  near(Wind.swingCost(sw("spear1", "jab-left", "light", 707), k), 70 * 0.707 * 0.4, "spear in one hand");
  near(Wind.swingCost(sw("dagger", "hook-stab-left", "light"), k), 70 * 0.4, "dagger");
  // never the fists' or a shield's
  assert.equal(Wind.swingCost(sw("fists", "jab", "light"), k), 70);
  assert.equal(Wind.swingCost(sw("fists", "lunging-straight", "light"), k), 70);
  assert.equal(Wind.swingCost(sw("shield", "shove", "light"), k), 70);
  for (const v of ["slash", "sweep", "backhand", "chop", "cleave"]) assert.equal(Wind.thrust(sw("blade", v)), false, v);
});

test("swung_pays_the_swings_cost", () => {
  const k = knobs(), w = Wind.create();
  const s = { kind: "light", variant: "stab", style: "blade", windPm: 2000, charge: 0 };
  Wind.swung(w, s, "active", null, 0, k);
  near(w.wind, 1000 - 70 * 2 * 0.4, "paid once");
  Wind.swung(w, s, "recover", s, 10, k);
  near(w.wind, 1000 - 70 * 2 * 0.4, "not twice");
});

test("afloat and with the head under water the wind trickles (hazards, slice 2)", () => {
  const k = knobs(), w = Wind.create();
  Wind.step(w, 100, { swimming: true }, 0, k);
  assert.equal(w.wind, 1000 - 3);
  Wind.step(w, 100, { swimming: true, under: true }, 100, k);
  assert.equal(w.wind, 1000 - 3 - 10);
});

// Creatures, slice 2 (open question 1, as guessed: the undead never tire):
// a tireless body spends nothing and trickles nothing, never gasps, and its
// lungs are nothing to its store; off again, it spends as before.
test("a_tireless_body_spends_no_wind", () => {
  const k = knobs();
  const w = Wind.setTireless(Wind.create(), true);
  Wind.spend(w, 5000, 0, k);
  assert.equal(w.wind, w.capacity);
  assert.ok(!Wind.gasping(w, 1));
  Wind.step(w, 200, doing({ running: true, holding: true }), 100, k);
  assert.equal(w.wind, w.capacity);
  Wind.setLungs(w, 300, k);
  assert.equal(w.capacity, Wind.create().capacity);
  Wind.reset(w);
  assert.ok(w.tireless, "it outlasts a reset");
  Wind.setTireless(w, false);
  Wind.spend(w, Wind.cost("jump", {}, k), 0, k);
  assert.ok(w.wind < w.capacity);
});

// Fix-ups, call 5: each broken rib slows the wind's return by `rib`, never
// below `ribs_floor` of it; a reset keeps them (they are the body's); the
// knobs are read from the tuning frame.
test("broken_ribs_slow_the_winds_return", () => {
  const k = knobs();
  const back = (ribs) => {
    const w = Wind.setRibs(Wind.create(), ribs);
    w.wind = 0;
    Wind.step(w, 100, doing(), 10_000, k);
    return w.wind;
  };
  const whole = back(0);
  near(whole, k.regen_per_s * 0.1, "no ribs");
  near(back(2), whole * (1 - 2 * k.rib), "two ribs");
  near(back(12), whole * k.ribs_floor, "the floor");
  assert.equal(Wind.ribsFactor(Wind.create(), k), 1);
  const w = Wind.setRibs(Wind.create(), 3);
  Wind.reset(w);
  assert.equal(w.ribs, 3, "a reset keeps them");
  Wind.setRibs(w, 0);
  assert.equal(Wind.ribsFactor(w, k), 1);
  const read = {};
  assert.ok(Wind.knob(read, "wind.rib_pm", 80) && Wind.knob(read, "wind.ribs_floor_pm", 400));
  near(read.rib, 0.08, "rib");
  near(read.ribs_floor, 0.4, "floor");
});
