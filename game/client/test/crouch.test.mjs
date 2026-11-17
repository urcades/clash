import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

load(["crouch.js"]);
const { Crouch } = window;

const knobs = () => ({ ...Crouch.DEFAULTS });
const near = (a, b, what, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${what}: ${a} vs ${b}`);

test("crouch_eases_down_and_up_over_its_time", () => {
  const k = knobs(), c = Crouch.create();
  assert.deepEqual(Crouch.DEFAULTS, { drop: 0.3, speed: 0.8, ms: 150 });
  assert.equal(c.drop, 0);
  // 60 frames a second: down over 150 ms, eased (slow at both ends), never past the drop
  const down = [];
  for (let i = 0; i < 12; i++) down.push(Crouch.step(c, true, 1000 / 60, k));
  for (let i = 1; i < down.length; i++) assert.ok(down[i] >= down[i - 1], `down is monotonic at ${i}`);
  near(down[8], 0.3, "down after 150 ms");
  assert.ok(down[0] > 0 && down[0] < 0.3 * 0.1, `eased in: ${down[0]}`);
  near(Crouch.step(c, true, 1000 / 60, k), 0.3, "held there");
  // halfway (75 ms): half the drop (smoothstep's middle)
  const h = Crouch.create();
  near(Crouch.step(h, true, 75, k), 0.15, "halfway");
  // let go: up over the same time, and back to exactly 0
  const up = [];
  for (let i = 0; i < 12; i++) up.push(Crouch.step(c, false, 1000 / 60, k));
  for (let i = 1; i < up.length; i++) assert.ok(up[i] <= up[i - 1], `up is monotonic at ${i}`);
  assert.equal(up[8], 0, "up after 150 ms");
  // a reversal halfway goes back from where it is, no jump
  const r = Crouch.create();
  Crouch.step(r, true, 75, k);
  near(Crouch.step(r, false, 0, k), 0.15, "no jump at the reversal");
  near(Crouch.step(r, false, 75, k), 0, "and up from there in the time left");
  // 0 ms: at once; the knobs from the tuning frame
  const z = { ...k, ms: 0 };
  assert.equal(Crouch.step(Crouch.create(), true, 1, z), 0.3);
  const t = knobs();
  assert.equal(Crouch.knob(t, "crouch.drop_mm", 250), true);
  assert.equal(Crouch.knob(t, "crouch.speed_mm_s", 600000), true);
  assert.equal(Crouch.knob(t, "crouch.ms", 200000), true);
  assert.equal(Crouch.knob(t, "clash.give_mm", 300), false);
  assert.deepEqual(t, { drop: 0.25, speed: 0.6, ms: 200 });
});

test("a_crouched_body_walks_slowly_and_cannot_run_dash_or_jump", () => {
  const k = knobs();
  const sample = { yaw: 1, fwd: 1, side: 0.5, jump: true, boost: "KeyW", walk: false };
  const out = Crouch.moveInput(sample, true, k);
  assert.deepEqual(out, { yaw: 1, fwd: 1, side: 0.5, jump: false, boost: null, walk: true, down: true, cap: 0.8 });
  assert.equal(sample.jump, true, "the sample itself is left alone");
  // not crouching: the sample itself
  assert.equal(Crouch.moveInput(sample, false, k), sample);
});

test("no_crouch_in_the_air_in_an_injury_posture_locked_or_opened", () => {
  const ok = { held: true, ground: true, standing: true, locked: false, opened: false };
  assert.equal(Crouch.wants(ok), true);
  assert.equal(Crouch.wants({ ...ok, held: false }), false, "not held");
  assert.equal(Crouch.wants({ ...ok, ground: false }), false, "in the air");
  assert.equal(Crouch.wants({ ...ok, standing: false }), false, "kneeling, sitting, dragging or crumpled");
  assert.equal(Crouch.wants({ ...ok, locked: true }), false, "dead or unconscious");
  assert.equal(Crouch.wants({ ...ok, opened: true }), false, "knocked open");
  // jumping while crouched lets the crouch go: it eases up
  const c = Crouch.create(), k = knobs();
  for (let i = 0; i < 10; i++) Crouch.step(c, Crouch.wants(ok), 1000 / 60, k);
  for (let i = 0; i < 10; i++) Crouch.step(c, Crouch.wants({ ...ok, ground: false }), 1000 / 60, k);
  assert.equal(c.drop, 0);
});

test("the_clone_crouches_only_to_strike_a_downed_player", () => {
  const idle = { order: null, swing: null };
  assert.equal(Crouch.cloneWants({ crouch: true }, idle, true), true, "its mind asks");
  assert.equal(Crouch.cloneWants({ crouch: false }, idle, true), false, "down, but nothing to strike");
  assert.equal(Crouch.cloneWants({ crouch: false }, { order: { kind: "light" }, swing: null }, true), true, "an order over a downed player");
  assert.equal(Crouch.cloneWants({ crouch: false }, { order: null, swing: {} }, true), true, "a swing over a downed player");
  assert.equal(Crouch.cloneWants({ crouch: false }, { order: { kind: "light" }, swing: {} }, false), false, "never against a standing player");
  assert.equal(Crouch.cloneWants(null, idle, false), false);
});

test("a_crouched_attacker_aims_drop_higher", () => {
  assert.equal(Crouch.aimHeight(0.5, 0.3), 0.8);
  assert.equal(Crouch.aimHeight(1.3, 0), 1.3, "standing: the height itself");
  assert.equal(Crouch.aimHeight(1.3, undefined), 1.3);
});

// ---- the dash's drop (3C Task 3) ----

test("the_dash_drop_eases_in_and_out", () => {
  const D = 0.35, T = 200;
  assert.equal(Crouch.DASH_DROP, 0.35, "dash.drop_mm's start value");
  assert.equal(Crouch.dashDrop(0, T, D), 0, "none at the start");
  assert.equal(Crouch.dashDrop(T, T, D), 0, "none at the end");
  for (const t of [-5, -1e-9, T + 1e-9, T + 50, NaN]) assert.equal(Crouch.dashDrop(t, T, D), 0, `outside: ${t}`);
  // the middle half: all of it
  for (let t = 50; t <= 150; t += 10) near(Crouch.dashDrop(t, T, D), D, `middle at ${t}`);
  // a quarter's middle: half of it (smoothstep), eased (slow at both ends)
  near(Crouch.dashDrop(25, T, D), D / 2, "in, halfway");
  near(Crouch.dashDrop(175, T, D), D / 2, "out, halfway");
  assert.ok(Crouch.dashDrop(2, T, D) < D * 0.01, "slow in");
  assert.ok(Crouch.dashDrop(198, T, D) < D * 0.01, "slow out");
  let last = 0;
  for (let t = 0; t <= 50; t += 1) { const d = Crouch.dashDrop(t, T, D); assert.ok(d >= last - 1e-12, `in is monotonic at ${t}`); last = d; }
  for (let t = 150; t <= 200; t += 1) { const d = Crouch.dashDrop(t, T, D); assert.ok(d <= last + 1e-12, `out is monotonic at ${t}`); last = d; }
  // symmetric; scales with the depth and the time; nothing with no time or depth
  for (let t = 0; t <= 50; t += 5) near(Crouch.dashDrop(t, T, D), Crouch.dashDrop(T - t, T, D), `symmetric at ${t}`, 1e-12);
  near(Crouch.dashDrop(50, 400, 0.2), Crouch.dashDrop(25, 200, 0.2), "by its time");
  assert.equal(Crouch.dashDrop(100, 0, D), 0);
  assert.equal(Crouch.dashDrop(100, T, 0), 0);
});

test("crouch_and_dash_drops_do_not_add", () => {
  assert.equal(Crouch.lower(0.3, 0.35), 0.35);
  assert.equal(Crouch.lower(0.3, 0.1), 0.3);
  assert.equal(Crouch.lower(0, 0.2), 0.2);
  assert.equal(Crouch.lower(0.15, 0), 0.15);
  assert.equal(Crouch.lower(0, 0), 0);
  assert.equal(Crouch.lower(undefined, 0.2), 0.2, "no record yet");
});

test("a_sideways_dash_drops_only_as_far_as_the_trailing_leg_reaches", () => {
  // straight ahead or back the whole drop; sideways the leg swung out
  // reaches less (motion.test.mjs a_dash_pose_stays_inside_the_joint_limits)
  assert.equal(Crouch.dashDepth(0.35, [0, 1]), 0.35);
  assert.equal(Crouch.dashDepth(0.35, [0, -1]), 0.35);
  near(Crouch.dashDepth(0.35, [1, 0]), 0.24, "left");
  near(Crouch.dashDepth(0.35, [-1, 0]), 0.24, "right");
  assert.ok(Crouch.dashDepth(0.35, [Math.SQRT1_2, Math.SQRT1_2]) < 0.35);
  assert.equal(Crouch.dashDepth(0.2, [1, 0]), 0.2, "a shallower knob stands");
  assert.equal(Crouch.dashDepth(0.35, null), 0.35);
});

// --- the dash's drop, frame by frame (3C Task 5: out of main.js) ---

test("the_dash_frame_reads_the_drop_where_the_drawn_place_is", () => {
  // a dash running: the drop at the drawn place's time, a tick behind the
  // last tick's end by (1 − alpha), as deep as the way allows
  const tick = 1000 / 125, T = 200;
  const at = (elapsed, alpha, travel) => Crouch.dashFrame(0, { boost: { elapsed }, alpha, tickMs: tick, totalMs: T, depth: 0.35, travel, frameMs: 16 });
  near(at(100, 1, [0, 1]), Crouch.dashDrop(100, T, 0.35), "alpha 1: the tick's end");
  near(at(30, 0.25, [0, 1]), Crouch.dashDrop(30 - 0.75 * tick, T, 0.35), "a tick back, a quarter of the way");
  near(at(100, 1, [1, 0]), 0.24, "sideways: the leg's reach");
  near(at(100, 1, [0, -1]), 0.35, "back: the whole knob");
  assert.equal(at(2, 0, [0, 1]), 0, "never before the dash's start");
});

test("a_dash_cut_short_rises_at_its_own_depths_pace", () => {
  // knocked open mid-dash (no boost now): the drop left rises over a
  // quarter of the dash at the pace of its own way's depth, so a sideways
  // duck (0.24 m) takes as long to clear as a forward one (0.35 m)
  const T = 200, frame = 1000 / 60;
  const rise = (from, travel) => {
    let d = from, ms = 0;
    while (d > 0) {
      d = Crouch.dashFrame(d, { boost: null, alpha: 0, tickMs: 8, totalMs: T, depth: 0.35, travel, frameMs: frame });
      ms += frame;
      assert.ok(ms < 1000, "it rises");
    }
    return ms;
  };
  const ahead = rise(0.35, [0, 1]), side = rise(0.24, [1, 0]);
  assert.ok(Math.abs(ahead - side) <= frame + 1e-9, `${ahead} vs ${side} ms`);
  assert.ok(ahead >= T / 4 && ahead <= T / 4 + frame + 1e-9, `${ahead} ms`);
  // one frame's fall sideways is 0.24 m's share, not 0.35's
  near(0.24 - Crouch.dashFrame(0.24, { boost: null, totalMs: T, depth: 0.35, travel: [1, 0], frameMs: 10 }), 0.24 * 10 / 50, "sideways rate");
  // nothing left, nothing to do
  assert.equal(Crouch.dashFrame(0, { boost: null, totalMs: T, depth: 0.35, travel: [0, 1], frameMs: 16 }), 0);
});

// ---- the finishing blow: crouched, the body sinks into a downward blow ----
test("a_finishing_blow_sinks_the_body_over_its_windup_and_rises_over_its_recovery", () => {
  assert.equal(Crouch.BLOW_DROP, 0.45);
  const s = { variant: "crouch-plunge", t0: 1000, windup: 100, holdMs: 0, active: 100, recover: 200 };
  assert.equal(Crouch.blowDrop(s, 1000), 0, "at its start");
  near(Crouch.blowDrop(s, 1050), 0.225, "halfway through the windup");
  assert.equal(Crouch.blowDrop(s, 1100), 0.45, "down by the active stage");
  assert.equal(Crouch.blowDrop(s, 1199), 0.45, "held through it");
  near(Crouch.blowDrop(s, 1300), 0.225, "halfway up through the recovery");
  assert.equal(Crouch.blowDrop(s, 1400), 0, "up after it");
  // a held (charging) one stays down; any other swing sinks nothing
  assert.equal(Crouch.blowDrop({ ...s, held: true }, 5000), 0.45);
  assert.equal(Crouch.blowDrop({ ...s, variant: "plunge" }, 1150), 0);
  assert.equal(Crouch.blowDrop(null, 1150), 0);
  for (const v of ["crouch-plunge", "rim-down"]) assert.equal(Crouch.dropFor(v, 0.3), 0.45, v);
  assert.equal(Crouch.dropFor("stomp", 0.3), 0.1);
  assert.equal(Crouch.dropFor("slash", 0.3), 0.3);
  // posed: the larger of the crouch and the sink; a stomp rises from the crouch to 0.1 and back
  near(Crouch.posed(0.3, s, 1050), 0.3, "the crouch, while the sink is shallower");
  assert.equal(Crouch.posed(0.3, s, 1150), 0.45);
  const st = { ...s, variant: "stomp" };
  assert.equal(Crouch.blowDrop(st, 1150), 0, "a stomp sinks nothing");
  near(Crouch.posed(0.3, st, 1000), 0.3, "a stomp starts crouched");
  near(Crouch.posed(0.3, st, 1050), 0.2, "halfway up through the windup");
  near(Crouch.posed(0.3, st, 1150), 0.1, "on the standing leg");
  near(Crouch.posed(0.3, st, 1400), 0.3, "crouched again after it");
  assert.equal(Crouch.posed(0.3, null, 1150), 0.3);
});
