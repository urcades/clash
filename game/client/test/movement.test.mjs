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

test("double_tap_boosts", () => {
  const T = Move.taps();
  assert.equal(Move.tapDown(T, "KeyW", 0), false);
  Move.tapUp(T, "KeyW", 60);
  assert.equal(Move.tapDown(T, "KeyW", 120), true);
  const s = fresh();
  let boost = "KeyW";
  run(s, 300, () => { const b = boost; boost = null; return { yaw: 0, fwd: 0, side: 0, jump: false, boost: b }; });
  const along = -s.p[2];
  assert.ok(along > 8 && along < 10, `along ${along}`);
  assert.ok(Math.abs(s.p[0]) < 1e-9);
});

test("boost_has_cooldown", () => {
  const s = fresh();
  const dash = (at) => { let b = at; return () => { const k = b; b = null; return { yaw: 0, fwd: 0, side: 0, jump: false, boost: k }; }; };
  run(s, 300, dash("KeyW"));
  run(s, 700, keys({}));
  const z = s.p[2];
  run(s, 300, dash("KeyW"));
  const second = Math.abs(s.p[2] - z);
  assert.ok(second < 1, `second boost moved ${second}`);
  run(s, 1700, keys({}));
  const z2 = s.p[2];
  run(s, 300, dash("KeyW"));
  assert.ok(Math.abs(s.p[2] - z2) > 8, `third boost moved ${Math.abs(s.p[2] - z2)}`);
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
