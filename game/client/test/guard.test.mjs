// The guard in play (guard.js): raised and lowered with its line, placed by
// the look, pushed by a stopped blow, knocked open, and the clone's test
// guard (B).
import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

load(["guard.js", "wind.js"]);
const { Guard, Wind } = window;

const FRAME = 1000 / 60;
const near = (a, b, what, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${what}: ${a} vs ${b}`);
const ok = { held: true, swinging: false, pressed: false, locked: false, crumpled: false };
// `g` stepped and told each frame from `t` for `ms` with `wants`; the lines
// that went out.
function run(g, wants, t, ms) {
  const lines = [];
  for (let at = t; at <= t + ms + 1e-9; at += FRAME) {
    const line = Guard.step(g, wants, at);
    if (line) { lines.push(line); Guard.sent(g); }
  }
  return lines;
}

test("the_guard_rises_over_its_time_and_falls_back", () => {
  const g = Guard.create(1);
  assert.equal(Guard.weight(g, 0, 120), 0);
  Guard.step(g, true, 1000);
  assert.equal(Guard.weight(g, 1000, 120), 0, "it starts from nothing");
  near(Guard.weight(g, 1060, 120), 0.5, "halfway at half the time (eased: smoothstep's middle)");
  assert.ok(Guard.weight(g, 1010, 120) < 10 / 120, "eased in");
  assert.equal(Guard.weight(g, 1120, 120), 1, "risen after raise_ms");
  assert.equal(Guard.weight(g, 5000, 120), 1);
  // monotonic on the way up
  let last = -1;
  for (let t = 1000; t <= 1130; t += 5) { const w = Guard.weight(g, t, 120); assert.ok(w >= last, `${t}`); last = w; }
  // let go: down over the same time
  Guard.step(g, false, 2000);
  assert.equal(Guard.weight(g, 2000, 120), 1);
  near(Guard.weight(g, 2060, 120), 0.5, "half down");
  assert.equal(Guard.weight(g, 2120, 120), 0);
  // a reversal halfway goes back from where it is: no jump
  const r = Guard.create(1);
  Guard.step(r, true, 0);
  Guard.weight(r, 30, 120);
  const at = Guard.weight(r, 30, 120);
  Guard.step(r, false, 30);
  near(Guard.weight(r, 30, 120), at, "no jump at the reversal");
  assert.equal(Guard.weight(r, 60, 120), 0, "and down in the time it rose");
  // raise_ms 0: at once
  const z = Guard.create(2);
  Guard.step(z, true, 0);
  assert.equal(Guard.weight(z, 0, 0), 1);
});

test("pressing_attack_drops_the_guard_and_it_returns_after_the_swing", () => {
  const g = Guard.create(1);
  assert.deepEqual(run(g, Guard.wants(g, ok, 0), 0, 0), ["guard 1 1"]);
  // the press: the guard goes down (and the server is told), the swing runs
  assert.equal(Guard.wants(g, { ...ok, pressed: true }, 500), false);
  assert.deepEqual(run(g, false, 500, 0), ["guard 1 0"]);
  assert.equal(Guard.wants(g, { ...ok, swinging: true }, 520), false, "windup to the end of recovery");
  assert.deepEqual(run(g, false, 520, 600), []);
  // F still down when the swing is done: up again (a new since on the server)
  assert.equal(Guard.wants(g, ok, 1200), true);
  assert.deepEqual(run(g, true, 1200, 200), ["guard 1 1"]);
  assert.equal(Guard.weight(g, 1200 + 130, 120), 1);
  // let go of F during the swing: it stays down
  const h = Guard.create(1);
  assert.equal(Guard.wants(h, { ...ok, held: false, swinging: true }, 0), false);
});

test("no_guard_while_swinging_recovering_locked_crumpled_or_opened", () => {
  const g = Guard.create(1);
  assert.equal(Guard.wants(g, ok, 0), true);
  assert.equal(Guard.wants(g, { ...ok, held: false }, 0), false, "F up");
  assert.equal(Guard.wants(g, { ...ok, swinging: true }, 0), false, "swinging or recovering");
  assert.equal(Guard.wants(g, { ...ok, pressed: true }, 0), false, "an attack asked this frame");
  assert.equal(Guard.wants(g, { ...ok, locked: true }, 0), false, "dead or unconscious");
  assert.equal(Guard.wants(g, { ...ok, crumpled: true }, 0), false, "crumpled");
  Guard.hit(g, { pushMm: 20, openMs: 500 }, [0, 0, 1], 100);
  assert.equal(Guard.wants(g, ok, 300), false, "knocked open");
  assert.equal(Guard.wants(g, ok, 600), true, "the opening over");
  // locked: the line lowers it (a dead or unconscious body's guard is told down)
  const l = Guard.create(2);
  run(l, true, 0, 0);
  assert.deepEqual(run(l, Guard.wants(l, { ...ok, locked: true }, 200), 200, 0), ["guard 2 0"]);
});

test("a_line_goes_out_once_per_change_and_again_if_unsent", () => {
  const g = Guard.create(2);
  assert.equal(Guard.step(g, false, 0), null, "down, and the server thinks so");
  assert.equal(Guard.step(g, true, 100), "guard 2 1");
  // not sent (no socket): offered again next frame
  assert.equal(Guard.step(g, true, 100 + FRAME), "guard 2 1");
  Guard.sent(g);
  assert.equal(Guard.step(g, true, 100 + 2 * FRAME), null, "told once");
  assert.equal(Guard.step(g, true, 900), null);
  assert.equal(Guard.step(g, false, 1000), "guard 2 0");
  Guard.sent(g);
  assert.equal(Guard.step(g, false, 1000 + FRAME), null);
  // a change back before the line went: nothing to tell
  assert.equal(Guard.step(g, true, 2000), "guard 2 1");
  assert.equal(Guard.step(g, false, 2000 + FRAME), null, "the server was never told up");
  // flapping is held to one line per GAP_MS a body (the server's 20 a second)
  const f = Guard.create(1), lines = [];
  for (let i = 0; i < 60; i++) { const l = Guard.step(f, i % 2 === 0, i * FRAME); if (l) { lines.push(l); Guard.sent(f); } }
  assert.ok(lines.length <= Math.ceil(1000 / Guard.GAP_MS) + 1, `${lines.length} lines in a second`);
  assert.ok(2 * (1000 / Guard.GAP_MS) <= 20, "two bodies stay within the server's 20 a second");
  // the weapon held changes under a raised guard (a swap, a grip, a hand
  // lost, one picked up): told down, then up again, rising afresh
  const w = Guard.create(1);
  assert.equal(Guard.holding(w, "7:broadsword:right:1", 0), false, "the first is no change");
  run(w, true, 0, 200);
  assert.equal(Guard.weight(w, 200, 120), 1);
  assert.equal(Guard.holding(w, "8:mace:right:1", 300), true);
  assert.equal(Guard.weight(w, 300, 120), 0, "the new weapon rises from nothing");
  assert.deepEqual(run(w, true, 300, 300), ["guard 1 0", "guard 1 1"]);
  assert.equal(Guard.holding(w, "8:mace:right:1", 700), false);
  // a change while down says nothing
  const d = Guard.create(1);
  Guard.holding(d, "a", 0);
  assert.equal(Guard.holding(d, "b", 10), true);
  assert.deepEqual(run(d, false, 10, 100), []);
});

test("the_look_places_the_guard", () => {
  const at = (pitch, lookYaw) => Guard.aim({ over: false, pitch, lookYaw, hover: null, feet: 0 });
  assert.deepEqual(at(0, 0), { level: 0, side: 0 });
  near(at(0.3, 0).level, 0.5, "up");
  near(at(-0.3, 0).level, -0.5, "down");
  assert.equal(at(0.6, 0).level, 1);
  assert.equal(at(1.4, 0).level, 1, "held to 1");
  assert.equal(at(-1.4, 0).level, -1);
  // side: + is the body's left (a look turned to a greater yaw than the body's)
  near(at(0, 0.3).side, 0.5, "left");
  assert.equal(at(0, -2).side, -1);
});

test("the_hovered_part_places_the_guard_in_the_overhead_view", () => {
  const at = (hover, feet = 0, pitch = 0.5) => Guard.aim({ over: true, pitch, lookYaw: 0, hover, feet });
  assert.equal(at(null).level, 0, "nothing hovered: middle (the pitch plays no part)");
  near(at({ centre: [0, 1.1, 0] }).level, 0, "1.1 m: middle");
  near(at({ centre: [0, 1.65, 0] }).level, 1, "high");
  near(at({ centre: [0, 0.55, 0] }).level, -1, "low");
  near(at({ centre: [0, 1.375, 0] }).level, 0.5, "between");
  assert.equal(at({ centre: [0, 0.1, 0] }).level, -1, "held");
  near(at({ centre: [0, 1.5, 0] }, 0.4).level, 0, "from the feet");
});

test("a_stopped_blow_pushes_back_along_its_travel", () => {
  const g = Guard.create(1), ms = 250;
  Guard.hit(g, { pushMm: 21, openMs: 0 }, [600, -500, 800], 1000);
  assert.equal(Guard.opened(g, 1000), false, "not opened: the guard stays");
  let x = 0, z = 0, prev = 900;
  for (let t = 900; t <= 1400; t += FRAME) {
    const [dx, dz] = Guard.pushStep(g, prev, t, ms);
    if (t < 1000) assert.deepEqual([dx, dz], [0, 0], "nothing before the meeting");
    x += dx; z += dz; prev = t;
  }
  near(Math.hypot(x, z), 0.021, "the whole push", 0.001);
  near(x / z, 600 / 800, "along the horizontal travel", 1e-9);
  assert.ok(z > 0, "the way the blow went");
  assert.deepEqual(Guard.pushStep(g, 1400, 1500, ms), [0, 0], "over");
  // most of it early (it starts quick)
  const h = Guard.create(1);
  Guard.hit(h, { pushMm: 100, openMs: 0 }, [1, 0, 0], 0);
  assert.ok(Guard.pushStep(h, 0, ms / 2, ms)[0] > 0.06);
  // a straight-down blow pushes nowhere; none pushes nothing
  const v = Guard.create(1);
  Guard.hit(v, { pushMm: 100, openMs: 0 }, [0, -1, 0], 0);
  assert.deepEqual(Guard.pushStep(v, 0, 100, ms), [0, 0]);
  assert.deepEqual(Guard.pushStep(Guard.create(1), 0, 100, ms), [0, 0]);
});

test("a_knocked_open_guard_cannot_guard_or_attack_until_it_ends", () => {
  const g = Guard.create(2);
  run(g, true, 0, 200);
  assert.equal(Guard.weight(g, 200, 120), 1);
  // the frame comes at 300 for a meeting at 340
  Guard.hit(g, { pushMm: 22, openMs: 500 }, [0, 0, -1000], 340);
  assert.equal(Guard.opened(g, 300), true, "opened from when it is heard");
  assert.equal(Guard.opened(g, 839), true);
  assert.equal(Guard.opened(g, 840), false, "open_ms from the meeting");
  // the guard is down without a line: the server lowered it
  assert.deepEqual(run(g, Guard.wants(g, ok, 300), 300, 400), []);
  assert.equal(Guard.weight(g, 340, 120), 1, "drawn up until the meeting");
  assert.equal(Guard.weight(g, 340 + 130, 120), 0, "and down from it");
  // the weapon arm is thrown along the blow, held, easing out over the last 150 ms
  assert.equal(Guard.openGive(g, 320), null, "not before the meeting");
  const full = Guard.openGive(g, 340);
  assert.deepEqual(full.dir, [0, 0, -1]);
  assert.equal(full.amount, 1);
  assert.equal(Guard.openGive(g, 690).amount, 1);
  const easing = Guard.openGive(g, 765).amount;
  assert.ok(easing > 0 && easing < 1, `${easing}`);
  assert.ok(Guard.openGive(g, 830).amount < easing);
  assert.equal(Guard.openGive(g, 840), null);
  assert.equal(Guard.OPEN_M, 0.6);
  // over: it may guard again (a new line)
  assert.deepEqual(run(g, Guard.wants(g, ok, 850), 850, 0), ["guard 2 1"]);
  // what an opened body's attacks become is main.js's: `opened` says so
  assert.equal(Guard.opened(Guard.create(1), 0), false);
});

test("guarding_walks_and_cannot_run_or_dash", () => {
  const sample = { yaw: 1, fwd: 1, side: 0.5, jump: true, boost: "KeyW", walk: false };
  const out = Guard.moveInput(sample, { guarding: true, opened: false }, 0.8);
  assert.deepEqual(out, { yaw: 1, fwd: 1, side: 0.5, jump: true, boost: null, walk: true });
  assert.equal(sample.walk, false, "the sample itself is left alone");
  assert.equal(Guard.moveInput(sample, { guarding: false, opened: false }, 0.8), sample, "not guarding: the sample itself");
});

test("an_opened_body_moves_slowly", () => {
  const sample = { yaw: 1, fwd: 1, side: 0, jump: true, boost: "KeyW", walk: false };
  assert.deepEqual(Guard.moveInput(sample, { guarding: false, opened: true }, 0.8),
    { yaw: 1, fwd: 1, side: 0, jump: false, boost: null, walk: true, down: true, cap: 0.8 });
});

test("the_clones_test_guard_holds_while_b_is_down_and_a_tap_lasts_400_ms", () => {
  const g = Guard.create(2);
  assert.equal(Guard.TAP_MS, 400);
  assert.equal(Guard.testKey(g, false, 0), false);
  // a tap: down for one frame at 1000
  assert.equal(Guard.testKey(g, true, 1000), true);
  assert.equal(Guard.testKey(g, false, 1017), true);
  assert.equal(Guard.testKey(g, false, 1399), true);
  assert.equal(Guard.testKey(g, false, 1400), false);
  // held: as long as it is down, and 400 ms from when it went down at least
  assert.equal(Guard.testKey(g, true, 2000), true);
  assert.equal(Guard.testKey(g, true, 3000), true);
  assert.equal(Guard.testKey(g, false, 3001), false, "held past 400 ms: down when let go");
});

test("a_refused_guard_goes_down", () => {
  const g1 = Guard.create(1), g2 = Guard.create(2);
  run(g2, true, 0, 200);
  assert.equal(Guard.refused([g1, g2], "guard: body 2 is recovering"), g2);
  assert.equal(Guard.weight(g2, 200 + 130, 120), 0, "drawn down");
  // held down a moment (no line: the server has it down), then tried again
  assert.deepEqual(run(g2, true, 217, Guard.RETRY_MS - 50), []);
  assert.deepEqual(run(g2, true, 217 + Guard.RETRY_MS, 0), ["guard 2 1"]);
  // the other body's, and lines that name no body, change nothing
  assert.equal(g1.told, false);
  assert.equal(Guard.refused([g1, g2], "guard: slow down"), null);
  assert.equal(Guard.refused([g1, g2], "guard: only body 1 or 2 guards, not 9"), null);
  assert.equal(Guard.refused([g1, g2], "swap: no"), null);
  assert.equal(Guard.refused([g1, g2], "guard: body 1 is opened"), g1);
});

test("reset_forgets_everything", () => {
  const g = Guard.create(1);
  Guard.holding(g, "x", 0);
  run(g, true, 0, 200);
  Guard.hit(g, { pushMm: 50, openMs: 500 }, [1, 0, 0], 300);
  Guard.testKey(g, true, 300);
  Guard.reset(g);
  const fresh = Guard.create(1);
  assert.deepEqual(g, fresh);
  assert.equal(Guard.weight(g, 400, 120), 0);
  assert.equal(Guard.opened(g, 400), false);
  assert.deepEqual(Guard.pushStep(g, 300, 400, 250), [0, 0]);
  // the server forgot it too (R, a new connection): nothing is told down
  assert.equal(Guard.step(g, false, 400), null);
});

// --- fix round 1 ---

load(["movement.js", "clone.js"]);
const { Move, Clone } = window;
// main.js's player: the limit its moves treat as solid (main.js LIMIT), its
// `env.hits` with no clone in the way, and an input walking along `dir`
const LIMIT = 11.6;
const env = { hits: (p) => p[1] < 0 || Math.abs(p[0]) > LIMIT || Math.abs(p[2]) > LIMIT };
// a player at `p` walking for `ticks` frames toward `yaw` (Move's: forward
// is [−sin yaw, 0, −cos yaw]); where it ends
function walk(s, yaw, frames = 120) {
  for (let i = 0; i < frames; i++) Move.advance(s, FRAME, () => ({ yaw, fwd: 1, side: 0, jump: false, boost: null, walk: true }), env);
  return s.p;
}

test("a_push_keeps_the_player_inside_the_walls", () => {
  // a 250 mm push with the back to the +x wall, then into the +x/+z corner
  for (const [start, dir] of [[[11.5, 0, 0], [1, 0, 0]], [[11.5, 0, 11.5], [0.7071, 0, 0.7071]]]) {
    const s = Move.make(start.slice());
    Move.advance(s, FRAME, () => ({ yaw: 0, fwd: 0, side: 0, jump: false, boost: null, walk: true }), env);
    const g = Guard.create(1);
    Guard.hit(g, { pushMm: 250, openMs: 0 }, dir, 0);
    for (let t = 0; t <= 300; t += FRAME) Guard.shove(s.p, s.prev, Guard.pushStep(g, t - FRAME, t, 250), LIMIT);
    for (const k of [0, 2]) assert.ok(Math.abs(s.p[k]) <= LIMIT && Math.abs(s.prev[k]) <= LIMIT, `${s.p} inside ${LIMIT}`);
    assert.ok(!env.hits(s.p), "not inside the wall");
    // and walking inward moves it (yaw π/2 faces −x; π/4 faces −x and −z)
    const x0 = s.p[0], z0 = s.p[2];
    walk(s, dir[2] ? Math.PI / 4 : Math.PI / 2);
    assert.ok(s.p[0] < x0 - 1, `walked in from ${x0} to ${s.p[0]}`);
    if (dir[2]) assert.ok(s.p[2] < z0 - 1, `and from ${z0} to ${s.p[2]}`);
  }
});

test("a_player_already_past_the_limit_is_brought_back_and_can_walk", () => {
  // (a place from before the fix: 11.75 m, where every move is refused)
  const stuck = Move.make([11.75, 0, -11.75]);
  walk(stuck, Math.PI / 2, 60);
  assert.equal(stuck.p[0], 11.75, "stuck there as the review saw it");
  // a frame's shove (no push) brings it to the limit, and it walks again
  const s = Move.make([11.75, 0, -11.75]);
  s.prev = s.p.slice();
  Guard.shove(s.p, s.prev, [0, 0], LIMIT);
  assert.deepEqual([s.p[0], s.p[2]], [LIMIT, -LIMIT]);
  walk(s, Math.PI / 2, 60);
  assert.ok(s.p[0] < LIMIT - 1, `${s.p[0]}`);
  // inside, nothing moves
  const q = [1, 0, 2], qp = [1.1, 0, 2.1];
  Guard.shove(q, qp, [0, 0], LIMIT);
  assert.deepEqual([q, qp], [[1, 0, 2], [1.1, 0, 2.1]]);
});

test("the_clones_push_stays_inside_its_own_limit", () => {
  assert.equal(Clone.LIMIT, 11.4);
  const pos = [11.3, 0, -11.35], g = Guard.create(2);
  Guard.hit(g, { pushMm: 250, openMs: 0 }, [1, 0, -1], 0);
  for (let t = 0; t <= 300; t += FRAME) Guard.shove(pos, null, Guard.pushStep(g, t - FRAME, t, 250), Clone.LIMIT);
  assert.ok(Math.abs(pos[0]) <= Clone.LIMIT && Math.abs(pos[2]) <= Clone.LIMIT, `${pos}`);
  assert.ok(pos[0] > 11.3, "pushed as far as the limit lets it");
});

test("the_largest_push_since_3d2_keeps_both_bodies_inside_the_walls", () => {
  // guard.push_mm is 275 since 3D-2 (it was 170 when the clamp was
  // written): the most any guard is pushed. With the back to a wall, into
  // a corner, and from far enough out that the whole push fits.
  const PUSH = 275;
  for (const [start, dir, end] of [[[11.5, 0, 0], [1, 0, 0], [LIMIT, 0]], [[11.5, 0, 11.5], [0.7071, 0, 0.7071], [LIMIT, LIMIT]], [[11.0, 0, -3], [1, 0, 0], [11.275, -3]]]) {
    const s = Move.make(start.slice());
    Move.advance(s, FRAME, () => ({ yaw: 0, fwd: 0, side: 0, jump: false, boost: null, walk: true }), env);
    const g = Guard.create(1);
    Guard.hit(g, { pushMm: PUSH, openMs: 0 }, dir, 0);
    for (let t = 0; t <= 400; t += FRAME) Guard.shove(s.p, s.prev, Guard.pushStep(g, t - FRAME, t, 250), LIMIT);
    assert.ok(Math.abs(s.p[0] - end[0]) < 1e-9 && Math.abs(s.p[2] - end[1]) < 1e-9, `${start} pushed to ${s.p}, not ${end}`);
    for (const k of [0, 2]) assert.ok(Math.abs(s.p[k]) <= LIMIT && Math.abs(s.prev[k]) <= LIMIT, `${s.p} inside ${LIMIT}`);
    assert.ok(!env.hits(s.p), "not inside the wall");
    const x0 = s.p[0];
    walk(s, dir[2] ? Math.PI / 4 : Math.PI / 2);
    assert.ok(s.p[0] < x0 - 1, `walked in from ${x0} to ${s.p[0]}`);
  }
  // the clone, in its corner
  const pos = [11.3, 0, -11.35], g = Guard.create(2);
  Guard.hit(g, { pushMm: PUSH, openMs: 0 }, [1, 0, -1], 0);
  for (let t = 0; t <= 400; t += FRAME) Guard.shove(pos, null, Guard.pushStep(g, t - FRAME, t, 250), Clone.LIMIT);
  assert.deepEqual([pos[0], pos[2]], [Clone.LIMIT, -Clone.LIMIT]);
});

test("a_slow_down_refusal_offers_the_line_again", () => {
  // a lowering line refused for its rate: the server still has the guard up
  const g = Guard.create(2), h = Guard.create(1);
  run(g, true, 0, 0);
  assert.deepEqual(run(g, false, 500, 0), ["guard 2 0"]);
  assert.equal(Guard.refused([h, g], "guard: slow down", 500), null, "no body named");
  // not again at once, but after the retry delay, for each body
  assert.deepEqual(run(g, false, 500 + FRAME, Guard.RETRY_MS - 50), []);
  assert.deepEqual(run(g, false, 500 + Guard.RETRY_MS + FRAME, 0), ["guard 2 0"]);
  assert.deepEqual(run(g, false, 1000, 200), [], "once told, nothing more");
  // a raise refused for its rate is offered again too
  const r = Guard.create(1);
  assert.deepEqual(run(r, true, 0, 0), ["guard 1 1"]);
  Guard.refused([r], "guard: slow down", 10);
  assert.deepEqual(run(r, true, 10 + Guard.RETRY_MS + FRAME, 0), ["guard 1 1"]);
  // a record that sent nothing lately is offered nothing new
  assert.deepEqual(run(Guard.create(1), false, 2000, 200), []);
  // margin under the server's 20 a second: two bodies at one line a GAP_MS
  assert.ok(2 * (1000 / Guard.GAP_MS) <= 16, `${2 * (1000 / Guard.GAP_MS)} lines a second`);
});

test("a_strike_lowers_the_guard_and_it_is_told_up_again", () => {
  // H (the clone's test strike) while B holds its guard: the server lowers
  // an attacker's guard on its strike; the browser says it up again
  const g = Guard.create(2);
  assert.deepEqual(run(g, true, 0, 0), ["guard 2 1"]);
  Guard.struck(g, 300);
  assert.equal(Guard.weight(g, 300, 120), 1, "drawn as it was");
  assert.deepEqual(run(g, true, 300, 200), ["guard 2 1"]);
  // a guard the browser holds down: nothing to say
  const d = Guard.create(1);
  Guard.struck(d, 0);
  assert.deepEqual(run(d, false, 0, 200), []);
});

// --- the parry (3B-3 Task 2): the pressed raise and the parried fighter ---

// `g` stepped from `t` for `ms` with `wants`, its key `down` told first each
// frame (Guard.key); the lines that went out, with when.
function press(g, down, wants, t, ms) {
  const lines = [];
  for (let at = t; at <= t + ms + 1e-9; at += FRAME) {
    Guard.key(g, down, at);
    const line = Guard.step(g, wants, at);
    if (line) { lines.push(line); Guard.sent(g); }
  }
  return lines;
}

test("a_fresh_press_sends_2", () => {
  assert.equal(Guard.PRESS_MS, 250);
  const g = Guard.create(1);
  assert.deepEqual(press(g, false, false, 0, 500), []);
  assert.deepEqual(press(g, true, true, 1000, 0), ["guard 1 2"]);
  // a 2 tells the server up: nothing more while it is held
  assert.equal(g.told, true);
  assert.deepEqual(press(g, true, true, 1000 + FRAME, 300), []);
  // let go: down as ever
  assert.deepEqual(press(g, false, false, 1400, 0), ["guard 1 0"]);
  // a record never told its key sends only 1 and 0
  const plain = Guard.create(1);
  assert.deepEqual(run(plain, true, 0, 0), ["guard 1 1"]);
});

test("holding_sends_2_once_and_never_again", () => {
  const g = Guard.create(1);
  assert.deepEqual(press(g, true, true, 0, 0), ["guard 1 2"]);
  // an unsent line is offered again as it was, within the press's time
  const h = Guard.create(1);
  Guard.key(h, true, 0);
  assert.equal(Guard.step(h, true, 0), "guard 1 2");
  Guard.key(h, true, FRAME);
  assert.equal(Guard.step(h, true, FRAME), "guard 1 2");
  // F held: a lowering (a pressed attack) and up again within the press's time is a plain raise
  assert.deepEqual(press(g, true, false, 130, 0), ["guard 1 0"]);
  assert.deepEqual(press(g, true, true, 140, 300), ["guard 1 1"]);
  assert.deepEqual(press(g, true, false, 2000, 0), ["guard 1 0"]);
  assert.deepEqual(press(g, true, true, 2200, 300), ["guard 1 1"]);
});

test("the_guard_back_after_a_swing_is_a_plain_raise", () => {
  const g = Guard.create(1);
  // F went down long before; the guard was up, then a swing (wants false)
  assert.deepEqual(press(g, true, true, 0, 500), ["guard 1 2"]);
  assert.deepEqual(press(g, true, false, 1000, 600), ["guard 1 0"]);
  // the swing done, F still down: up again, plainly
  assert.deepEqual(press(g, true, true, 1700, 200), ["guard 1 1"]);
  // and so with a key-down never sent (F down through the whole swing)
  const h = Guard.create(1);
  assert.deepEqual(press(h, true, false, 0, 800), []);
  assert.deepEqual(press(h, true, true, 900, 100), ["guard 1 1"]);
});

test("a_press_in_a_swings_last_moments_is_a_press_when_the_guard_can_rise", () => {
  const g = Guard.create(1);
  Guard.struck(g); // (the swing's strike went)
  // F pressed 100 ms before the recovery ends: the guard cannot rise yet
  assert.deepEqual(press(g, true, false, 900, 100 - FRAME), []);
  // it can at 1000, 100 ms after the key-down: a press
  assert.deepEqual(press(g, true, true, 1000, 100), ["guard 1 2"]);
  // pressed 300 ms before: too long ago when the guard rises
  const h = Guard.create(1);
  assert.deepEqual(press(h, true, false, 700, 300 - FRAME), []);
  assert.deepEqual(press(h, true, true, 1000, 100), ["guard 1 1"]);
});

test("a_refused_raise_sent_again_is_a_plain_raise", () => {
  const g1 = Guard.create(1), g2 = Guard.create(2);
  assert.deepEqual(press(g2, true, true, 0, 0), ["guard 2 2"]);
  assert.equal(Guard.refused([g1, g2], "guard: body 2 is recovering", 20), g2);
  assert.deepEqual(press(g2, true, true, 20, Guard.RETRY_MS + 50), ["guard 2 1"]);
  // refused before the press's raise was sent: the key-down is spent
  const h = Guard.create(1);
  Guard.key(h, true, 0);
  Guard.refused([h], "guard: body 1 is opened", 0);
  assert.deepEqual(press(h, true, true, 0, Guard.RETRY_MS + 50), ["guard 1 1"]);
});

test("a_rate_resend_is_a_plain_raise", () => {
  const g = Guard.create(1);
  assert.deepEqual(press(g, true, true, 0, 0), ["guard 1 2"]);
  Guard.refused([g], "guard: slow down", 10);
  assert.deepEqual(press(g, true, true, 10 + FRAME, Guard.RETRY_MS + 50), ["guard 1 1"]);
  // a fresh key-down while the resend waits is spent by it
  const h = Guard.create(1);
  assert.deepEqual(press(h, false, false, 0, 0), []);
  assert.deepEqual(run(h, true, 0, 0), ["guard 1 1"]);
  Guard.refused([h], "guard: slow down", 10);
  assert.deepEqual(press(h, true, true, 100, 250), ["guard 1 1"]);
});

test("a_raise_under_a_changed_weapon_is_a_plain_raise", () => {
  const g = Guard.create(1);
  Guard.holding(g, "7:broadsword:right:1", 0);
  assert.deepEqual(press(g, true, true, 0, 0), ["guard 1 2"]);
  // a swap 10 ms later: down and up again, the raise inside the press's time but plain
  assert.equal(Guard.holding(g, "8:mace:right:1", 10), true);
  const lines = [];
  for (const at of [10, 60, 125, 200, 250]) {
    Guard.key(g, true, at);
    const line = Guard.step(g, true, at);
    if (line) { lines.push([line, at]); Guard.sent(g); }
  }
  assert.deepEqual(lines, [["guard 1 0", 125], ["guard 1 1", 250]]);
  assert.ok(250 <= Guard.PRESS_MS, "a press by time alone");
});

test("a_raise_after_the_bodys_own_strike_is_a_plain_raise", () => {
  // B held, H (the clone's test strike): the server lowers its guard, the
  // browser says it up again: plainly
  const g = Guard.create(2);
  assert.deepEqual(press(g, true, true, 0, 0), ["guard 2 2"]);
  Guard.struck(g, 50);
  assert.deepEqual(press(g, true, true, 50, 200), ["guard 2 1"]);
  // B tapped again while its guard is up (no line), then H: the raise that
  // follows comes within the press's time, but plainly
  const h = Guard.create(2);
  assert.deepEqual(run(h, true, 0, 0), ["guard 2 1"]);
  assert.deepEqual(press(h, false, true, FRAME, 0), []);
  assert.deepEqual(press(h, true, true, 20, 0), [], "already up: nothing to say");
  Guard.struck(h, 40);
  const lines = [];
  for (let at = 40; at <= 240; at += FRAME) {
    Guard.key(h, true, at);
    const line = Guard.step(h, true, at);
    if (line) { lines.push([line, at]); Guard.sent(h); }
  }
  assert.equal(lines.length, 1);
  assert.ok(lines[0][1] - 20 <= Guard.PRESS_MS, `${lines[0][1]}`);
  assert.equal(lines[0][0], "guard 2 1");
});

test("a_press_that_waited_too_long_is_a_plain_raise", () => {
  // the guard told up plainly; a lowering at 1140, after the key went down
  // at 1000, holds the raise back GAP_MS: it would go at 1265, past PRESS_MS
  const g = Guard.create(2);
  assert.deepEqual(run(g, true, 0, 0), ["guard 2 1"]);
  assert.deepEqual(press(g, false, true, 500, 0), []);
  Guard.key(g, true, 1000);
  assert.deepEqual(press(g, true, false, 1140, 0), ["guard 2 0"]);
  const lines = [];
  for (let at = 1150; at <= 1400; at += FRAME) {
    Guard.key(g, true, at);
    const line = Guard.step(g, true, at);
    if (line) { lines.push([line, at]); Guard.sent(g); }
  }
  assert.equal(lines.length, 1);
  assert.ok(lines[0][1] - 1000 > Guard.PRESS_MS && lines[0][1] - 1140 >= Guard.GAP_MS, `${lines[0][1]}`);
  assert.equal(lines[0][0], "guard 2 1");
});

test("a_press_paced_by_the_gap_is_still_a_press", () => {
  // a lowering at 1000 (F let go), F down again at 1025: the raise waits to 1125
  const g = Guard.create(1);
  assert.deepEqual(press(g, true, true, 0, 0), ["guard 1 2"]);
  assert.deepEqual(press(g, false, false, 1000, 0), ["guard 1 0"]);
  const lines = [];
  for (let at = 1025; at <= 1300; at += FRAME) {
    Guard.key(g, true, at);
    const line = Guard.step(g, true, at);
    if (line) { lines.push([line, at]); Guard.sent(g); }
  }
  assert.equal(lines.length, 1);
  near(lines[0][1] - 1025, 100, "held back 100 ms", FRAME);
  assert.equal(lines[0][0], "guard 1 2");
});

test("a_tap_of_b_is_a_press_for_the_clone", () => {
  const g = Guard.create(2), lines = [];
  for (let at = 0; at <= 1000; at += FRAME) {
    const down = at >= 100 && at < 100 + FRAME; // one frame
    Guard.key(g, down, at);
    const held = Guard.testKey(g, down, at);
    const line = Guard.step(g, Guard.wants(g, { ...ok, held }, at), at);
    if (line) { lines.push([line, at]); Guard.sent(g); }
  }
  assert.deepEqual(lines.map((l) => l[0]), ["guard 2 2", "guard 2 0"]);
  near(lines[1][1] - lines[0][1], Guard.TAP_MS, "held 400 ms", FRAME);
});

test("a_parried_fighter_is_knocked_back_along_the_way", () => {
  const g = Guard.create(1), backMs = 400;
  assert.deepEqual(press(g, true, true, 0, 0), ["guard 1 2"]);
  Guard.parried(g, { backMm: 700, openMs: 900 }, [0.6, 0.5, 0.8], 1000, [1, 0, 0], backMs);
  let x = 0, z = 0, prev = 900, after = 0;
  for (let t = 900; t <= 1600; t += FRAME) {
    const step = Guard.pushStep(g, prev, t, 250); // (the give's 250: the push keeps its own time)
    assert.equal(step.length, 2, "nothing vertical");
    if (t < 1000) assert.deepEqual(step, [0, 0], "nothing before the meeting");
    if (prev >= 1000 + backMs) after += Math.abs(step[0]) + Math.abs(step[1]);
    x += step[0]; z += step[1]; prev = t;
  }
  near(Math.hypot(x, z), 0.7, "the whole knock-back", 0.001);
  near(x / z, 0.6 / 0.8, "along the way on the floor");
  assert.equal(after, 0, "none after its time");
  // half of it is not done at the give's 250 ms
  const h = Guard.create(1);
  Guard.parried(h, { backMm: 700, openMs: 900 }, [1, 0, 0], 0, [0, 0, 1], backMs);
  const part = Guard.pushStep(h, 0, 250, 250)[0];
  assert.ok(part > 0.35 && part < 0.69, `${part}`);
});

test("a_parried_fighter_is_opened_for_its_time", () => {
  assert.equal(Guard.PARRIED_M, 0.8);
  const g = Guard.create(1);
  assert.deepEqual(press(g, true, true, 0, 300), ["guard 1 2"]);
  const wide = Guard.wide([0, 0, -1], "right");
  // heard at 960 for a meeting at 1000
  Guard.parried(g, { backMm: 700, openMs: 900 }, [0, 0, 1], 1000, wide, 400);
  assert.equal(Guard.opened(g, 960), true);
  assert.equal(Guard.opened(g, 1899), true);
  assert.equal(Guard.opened(g, 1900), false);
  // cannot guard: its guard down without a line, and no raise until it ends
  assert.equal(Guard.wants(g, ok, 1200), false);
  assert.deepEqual(press(g, true, Guard.wants(g, ok, 960), 960, 900), []);
  assert.equal(Guard.weight(g, 1000 + 130, 120), 0, "drawn down");
  // moves slowly (an attack refused is main.js's, by `opened`)
  assert.deepEqual(Guard.moveInput({ fwd: 1, jump: true, boost: "KeyW", walk: false }, { guarding: false, opened: Guard.opened(g, 1200) }, 0.8),
    { fwd: 1, jump: false, boost: null, walk: true, down: true, cap: 0.8 });
  // the weapon arm thrown wide, held, easing out
  assert.equal(Guard.openGive(g, 990), null);
  const full = Guard.openGive(g, 1000);
  for (let k = 0; k < 3; k++) near(full.dir[k], wide[k], `along wide [${k}]`, 1e-12);
  assert.equal(full.amount, 1);
  assert.equal(full.metres, Guard.PARRIED_M);
  assert.equal(Guard.openGive(g, 1700).amount, 1);
  const easing = Guard.openGive(g, 1825).amount;
  assert.ok(easing > 0 && easing < 1, `${easing}`);
  assert.equal(Guard.openGive(g, 1900), null);
  // then free: F still down guards again, plainly (the key-down was spent)
  assert.deepEqual(press(g, true, Guard.wants(g, ok, 1900), 1900, 0), ["guard 1 1"]);
  // a knocked-open arm says its own reach
  const k = Guard.create(2);
  Guard.hit(k, { pushMm: 20, openMs: 500 }, [0, 0, 1], 0);
  assert.equal(Guard.openGive(k, 0).metres, Guard.OPEN_M);
});

test("a_parry_after_a_knocked_open_keeps_the_later_end", () => {
  const g = Guard.create(1);
  Guard.hit(g, { pushMm: 20, openMs: 1050 }, [0, 0, 1], 0);
  Guard.parried(g, { backMm: 700, openMs: 600 }, [1, 0, 0], 100, [1, 0, 0], 400);
  assert.equal(Guard.opened(g, 1049), true);
  assert.equal(Guard.opened(g, 1050), false);
  // a longer opening runs to its own end
  const h = Guard.create(1);
  Guard.hit(h, { pushMm: 20, openMs: 300 }, [0, 0, 1], 0);
  Guard.parried(h, { backMm: 700, openMs: 1200 }, [1, 0, 0], 100, [1, 0, 0], 400);
  assert.equal(Guard.opened(h, 1299), true);
  assert.equal(Guard.opened(h, 1300), false);
  assert.equal(Guard.openGive(h, 200).metres, Guard.PARRIED_M);
});

test("wide_is_to_the_weapon_hands_side", () => {
  // forward [−sin yaw, 0, −cos yaw]; the body's right [cos yaw, 0, −sin yaw]
  for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
    const f = [-Math.sin(yaw), 0, -Math.cos(yaw)], right = [Math.cos(yaw), 0, -Math.sin(yaw)];
    for (const [hand, side] of [["right", right], ["left", right.map((x) => -x)]]) {
      const w = Guard.wide(f, hand), n = Math.hypot(1, 0.4);
      near(Math.hypot(...w), 1, `${hand} ${yaw}: unit`);
      assert.equal(w[1], 0, "level");
      for (const k of [0, 2]) near(w[k], (side[k] - 0.4 * f[k]) / n, `${hand} ${yaw} [${k}]`);
      assert.ok(w[0] * side[0] + w[2] * side[2] > 0.9, "mostly out to the side");
      assert.ok(w[0] * f[0] + w[2] * f[2] < 0, "a little back");
    }
  }
});

test("wide_of_no_forward_is_null", () => {
  // no facing known (null, undefined, a zero or vertical vector): no arm thrown
  for (const f of [null, undefined, [0, 0, 0], [0, 1, 0]]) assert.equal(Guard.wide(f, "right"), null, String(f));
});

test("a_guard_push_still_takes_the_gives_time", () => {
  const g = Guard.create(1);
  Guard.hit(g, { pushMm: 100, openMs: 0 }, [1, 0, 0], 0);
  near(Guard.pushStep(g, 0, 125, 250)[0], 0.1 * (1 - 0.25), "half the give's time: three quarters");
  assert.deepEqual(Guard.pushStep(g, 250, 300, 250), [0, 0]);
});

test("reset_forgets_a_parry_and_the_key", () => {
  const g = Guard.create(1);
  Guard.key(g, true, 0);
  Guard.parried(g, { backMm: 700, openMs: 900 }, [1, 0, 0], 100, [1, 0, 0], 400);
  Guard.reset(g);
  // everything forgotten but whether F is down now (so F held through R or
  // a new connection is no fresh press)
  assert.equal(g.keyDown, true);
  assert.deepEqual({ ...g, keyDown: false }, Guard.create(1));
  assert.equal(Guard.opened(g, 200), false);
  assert.deepEqual(Guard.pushStep(g, 100, 200, 250), [0, 0]);
  assert.deepEqual(press(g, true, true, 200, 0), ["guard 1 1"]);
  // let go and pressed again: a press
  assert.deepEqual(press(g, false, false, 400, 0), ["guard 1 0"]);
  assert.deepEqual(press(g, true, true, 600, 0), ["guard 1 2"]);
});

// --- wind (3C Task 7): main.js hands Guard.weight the rise stretched by
// the body's strength (Wind.stretch(t, raise)), as the server credits it ---

test("a_tired_guard_rises_slower", () => {
  const k = { ...Wind.DEFAULTS }, raise = 120;
  const rise = (t) => raise * Wind.stretch(t, k.raise);
  const fresh = Guard.create(1), tired = Guard.create(1);
  Guard.step(fresh, true, 1000);
  Guard.step(tired, true, 1000);
  assert.equal(rise(1), raise, "fresh: guard.raise_ms itself");
  near(rise(0), raise * 1.4, "empty or gasping: 1.4 times as long");
  // halfway through the fresh rise the tired one is further back; done at 1.4×
  near(Guard.weight(fresh, 1060, rise(1)), 0.5, "fresh, halfway");
  const u = 60 / (raise * 1.4);
  near(Guard.weight(tired, 1060, rise(0)), u * u * (3 - 2 * u), "tired, at the same time");
  assert.ok(Guard.weight(tired, 1060, rise(0)) < 0.5);
  assert.equal(Guard.weight(fresh, 1120, rise(1)), 1);
  assert.ok(Guard.weight(tired, 1120, rise(0)) < 1, "not yet risen when the fresh one is");
  near(Guard.weight(tired, 1000 + raise * 1.4, rise(0)), 1, "risen at 1.4×");
});

// --- two hands (3D-1, planning call 3): which hand's item guards ---

const { rig: poseRig } = await import("../tools/record-strike-lines.mjs");
const { Weapons, Attack, Motion } = window;
// The server's seeded rows (game/src/arms.rs) that the guarding hand is
// chosen by (stage 3D-2, call 9): each held shape row's parts and the item
// materials (planning calls 1 and 2), from which both sides work its grams
// out; no weight is typed here.
const part = (name, from_mm, to_mm, width_mm, thickness_mm, material) => ({ name, from_mm, to_mm, width_mm, thickness_mm, material });
const seededRow = (length_mm, hands = 1, zones = [{ from_mm: 0, to_mm: length_mm, contact: "edged", half_thickness_mm: 2, contact_area: 45, pointed: false, soft: false, spikes: 0 }], parts = []) => ({ grip_mm: 100, length_mm, blade_mm: length_mm, hands, contact: zones[0].contact, half_thickness_mm: 2, contact_area: 45, zones, parts });
const SWORD_PARTS = [part("pommel", -150, -120, 28, 28, "steel"), part("grip", -120, -10, 30, 24, "wood"), part("guard", -10, 0, 160, 10, "steel"), part("blade", 0, 900, 38, 3, "steel")];
const SEEDED = {
  weapons: {
    broadsword: seededRow(900, 1, undefined, SWORD_PARTS),
    dagger: seededRow(280, 1, [{ from_mm: 0, to_mm: 280, contact: "edged", half_thickness_mm: 2, contact_area: 25, pointed: true, soft: false, spikes: 0 }],
      [part("pommel", -118, -100, 22, 22, "steel"), part("grip", -100, -8, 26, 20, "wood"), part("guard", -8, 0, 70, 8, "steel"), part("blade", 0, 280, 26, 3, "steel")]),
    mace: seededRow(700, 1, undefined, [part("haft", -160, 520, 26, 26, "wood"), part("head", 520, 700, 29, 29, "iron")]),
    "morning-star": seededRow(850, 1, undefined, [part("haft", -160, 660, 26, 26, "wood"), part("head", 660, 850, 29, 29, "iron")]),
    spear: seededRow(1600, 2, undefined, [part("shaft", -800, 1300, 28, 28, "wood"), part("head", 1300, 1600, 32, 5, "steel")]),
    "spear-1h": seededRow(1200, 1, undefined, [part("shaft", -1200, 900, 28, 28, "wood"), part("head", 900, 1200, 32, 5, "steel")]),
    gloves: seededRow(110, 1, [{ from_mm: 0, to_mm: 110, contact: "blunt", half_thickness_mm: 30, contact_area: 30, pointed: false, soft: true, spikes: 0 }],
      [part("shell", -80, 110, 100, 8, "leather"), part("padding", 0, 110, 90, 60, "padding")]),
  },
  attacks: { "broadsword/heavy": { base_momentum: 500 }, "dagger/heavy": { base_momentum: 220 }, "mace/heavy": { base_momentum: 785 }, "spear/heavy": { base_momentum: 90 }, "gloves/heavy": { base_momentum: 230 } },
  materials: { steel: { density: 7850 }, iron: { density: 7700 }, wood: { density: 700 }, leather: { density: 900 }, padding: { density: 250 } },
};
const holdsOf = (entries) => new Map(entries.map(([hand, item, weapon]) => [`1:${hand === "right" ? 1 : 0}`, { item, weapon }]));

test("the_browser_and_the_server_pick_the_same_guarding_hand", () => {
  // the grams (planning call 2; the server's arms::weight_g, Task 2's and
  // Task 5's table) of each held shape row: the spear's own row in two
  // hands, its `spear-1h` row in one; one glove (the pair is 568)
  for (const [weapon, grip, grams] of [["broadsword", 1, 1169], ["dagger", 1, 307], ["mace", 1, 1486], ["morning-star", 1, 1618], ["spear", 2, 1528], ["spear", 1, 1528], ["gloves", 1, 284]]) {
    assert.equal(Guard.heldWeight(SEEDED, { weapon, grip }), grams, `${weapon} in ${grip}`);
  }
  // the table (Task 5's the_heavier_item_by_weight_guards, and 3D-1's
  // rows): the heavier item in grams guards; a tie the right; the gloves
  // one item (the right); one item always guards; nothing held, no hand
  const table = [
    [[["right", 7, "broadsword"], ["left", 6, "dagger"]], "right", "sword 1169 + dagger 307: the sword"],
    [[["left", 7, "broadsword"], ["right", 6, "dagger"]], "left", "the sword in the left"],
    [[["right", 7, "broadsword"], ["left", 5, "mace"]], "left", "sword 1169 + mace 1486: the mace"],
    [[["left", 7, "broadsword"], ["right", 5, "mace"]], "right", "the mace in the right"],
    [[["right", 5, "mace"], ["left", 3, "morning-star"]], "left", "mace 1486 + morning star 1618: the morning star"],
    [[["left", 5, "mace"], ["right", 3, "morning-star"]], "right", "the morning star in the right"],
    [[["right", 7, "broadsword"], ["left", 4, "spear"]], "left", "sword 1169 + a spear in one hand 1528: the spear (3D-1: the sword)"],
    [[["left", 7, "broadsword"], ["right", 4, "spear"]], "right", "the spear in the right"],
    [[["left", 7, "broadsword"], ["right", 8, "broadsword"]], "right", "a tie: the right"],
    [[["left", 9, "gloves"], ["right", 9, "gloves"]], "right", "the gloves: one item"],
    [[["left", 6, "dagger"]], "left", "one item guards"],
    [[["right", 4, "spear"], ["left", 4, "spear"]], "right", "one item in two hands"],
    [[["left", 4, "spear"], ["right", 6, "dagger"]], "left", "the spear in one hand beside a dagger"],
    [[], null, "nothing held"],
  ];
  for (const [entries, hand, what] of table) assert.equal(Guard.hand(SEEDED, holdsOf(entries), 1), hand, what);
  assert.equal(Guard.hand(SEEDED, null, 1), null, "not told");
});

test("only_the_guarding_arm_is_raised", () => {
  const ARMJ = { right: ["upper-right-arm", "lower-right-arm", "right-hand"], left: ["upper-left-arm", "lower-left-arm", "left-hand"] };
  const snap = (a) => Object.fromEntries(Object.keys(a).filter((k) => a[k] && a[k].length !== undefined).map((k) => [k, Array.from(a[k])]));
  for (const entries of [[["right", 7, "broadsword"], ["left", 6, "dagger"]], [["left", 7, "broadsword"], ["right", 6, "dagger"]], [["right", 7, "broadsword"], ["left", 5, "mace"]]]) {
    const holds = holdsOf(entries), guarding = Guard.hand(SEEDED, holds, 1), other = guarding === "left" ? "right" : "left";
    const a = Motion.angles(poseRig, { speed: 0, stride: 0, air: 0, boost: 0, t: 3 });
    for (const e of Weapons.items(holds, 1, SEEDED)) Attack.carry(poseRig, a, SEEDED.weapons[e.weapon], e.hand, e.grip, true);
    const was = snap(a), e = Weapons.heldIn(holds, 1, guarding, SEEDED);
    Attack.guard(poseRig, a, SEEDED.weapons[e.weapon], guarding, e.grip, { level: 0, side: 0 }, 1);
    const now = snap(a);
    for (const k of ARMJ[other]) assert.deepEqual(now[k], was[k], `${entries.map((x) => x[2])}: the ${other} arm keeps its carry`);
    assert.notDeepEqual(ARMJ[guarding].map((k) => now[k]), ARMJ[guarding].map((k) => was[k]), `the ${guarding} arm is raised`);
    assert.deepEqual(now.torso, was.torso, "the waist is not the guard's");
  }
});

test("a_missing_row_is_said_aloud", () => {
  const was = console.error, said = [];
  console.error = (m) => said.push(m);
  try {
    // a held item whose grams cannot be worked out (a part of a material
    // with no row): said once, taken as the lightest
    const holds = holdsOf([["right", 7, "broadsword"], ["left", 3, "nothing-known"]]);
    const rows = { ...SEEDED, weapons: { ...SEEDED.weapons, "nothing-known": { ...SEEDED.weapons.dagger, parts: [part("blade", 0, 280, 26, 3, "unobtainium")] } } };
    assert.equal(Guard.hand(rows, holds, 1), "right");
    assert.equal(said.length, 1, "said once");
    assert.ok(/nothing-known/.test(said[0]));
    Guard.hand(rows, holds, 1);
    assert.equal(said.length, 1, "and only once");
    // and in the left, the right's sword still guards
    assert.equal(Guard.hand(rows, holdsOf([["left", 7, "broadsword"], ["right", 3, "nothing-known"]]), 1), "left");
  } finally { console.error = was; }
});

// --- shields (stage 3D-3, Task 8): every held shield guards ---

const { ARMS: TOOL_ARMS } = await import("../tools/record-clash-lines.mjs");
const WITH_SHIELDS = { ...SEEDED, weapons: { ...SEEDED.weapons, "round-shield": TOOL_ARMS.weapons["round-shield"], "kite-shield": TOOL_ARMS.weapons["kite-shield"], buckler: TOOL_ARMS.weapons.buckler }, materials: { ...SEEDED.materials, ...TOOL_ARMS.materials } };

test("every_held_shield_guards", () => {
  const table = [
    [[["left", 8, "round-shield"], ["right", 7, "broadsword"]], ["left"], "shield + sword: the shield's"],
    [[["right", 8, "round-shield"], ["left", 7, "broadsword"]], ["right"], "the shield in the right"],
    [[["left", 8, "round-shield"], ["right", 5, "mace"]], ["left"], "shield + mace: the shield's"],
    [[["left", 9, "kite-shield"], ["right", 7, "broadsword"]], ["left"], "the kite + sword"],
    [[["left", 8, "round-shield"], ["right", 9, "kite-shield"]], ["left", "right"], "two shields: both"],
    [[["right", 7, "broadsword"], ["left", 6, "dagger"]], ["right"], "sword + dagger: as before"],
    [[["left", 9, "kite-shield"]], ["left"], "a shield alone"],
    [[], [], "nothing held"],
    // (stage 3D-3b) the buckler beside a sword: its hand; beside the round shield: both
    [[["left", 10, "buckler"], ["right", 7, "broadsword"]], ["left"], "the buckler + sword"],
    [[["right", 10, "buckler"], ["left", 7, "broadsword"]], ["right"], "the buckler in the right + sword"],
    [[["left", 10, "buckler"], ["right", 8, "round-shield"]], ["left", "right"], "the buckler + the round shield: both"],
    [[["right", 10, "buckler"], ["left", 8, "round-shield"]], ["left", "right"], "the round shield + the buckler: both"],
  ];
  for (const [entries, hands, what] of table) {
    assert.deepEqual(Guard.hands(WITH_SHIELDS, holdsOf(entries), 1), hands, what);
    assert.equal(Guard.hand(WITH_SHIELDS, holdsOf(entries), 1), hands.length ? hands[0] : null, `${what}: Guard.hand the first`);
  }
  // Task 5's a_shield_guards_whatever_it_weighs: whatever it weighs (the
  // round 2891 g beside the mace 1486, the kite beside the sword), either hand
  for (const [shield, weapon] of [["round-shield", "mace"], ["kite-shield", "broadsword"]]) for (const [sh, wh] of [["left", "right"], ["right", "left"]]) {
    assert.deepEqual(Guard.hands(WITH_SHIELDS, holdsOf([[sh, 8, shield], [wh, 7, weapon]]), 1), [sh], `${shield} ${sh}, ${weapon} ${wh}`);
  }
  assert.deepEqual(Guard.hands(WITH_SHIELDS, null, 1), [], "not told");
});

test("the_guard_moves_to_the_weapon_when_the_shield_is_gone", () => {
  // the shield arm cut or the shield dropped: what is left guards, as with no shield
  const before = holdsOf([["left", 8, "round-shield"], ["right", 7, "broadsword"]]), after = holdsOf([["right", 7, "broadsword"]]);
  assert.deepEqual(Guard.hands(WITH_SHIELDS, before, 1), ["left"]);
  assert.deepEqual(Guard.hands(WITH_SHIELDS, after, 1), ["right"]);
  // drawn rising afresh in the other hand (Guard.holding: its key changes)
  const g = Guard.create(1);
  Guard.holding(g, `x|${Guard.hands(WITH_SHIELDS, before, 1)}`, 0);
  assert.equal(Guard.holding(g, `y|${Guard.hands(WITH_SHIELDS, after, 1)}`, 100), true);
});

test("a_swing_of_the_other_hand_leaves_the_guard_wanted", () => {
  const hands = ["left"]; // (the shield in the left)
  // main.js asks Guard.lowers whether a swing or press is the guarding item's
  assert.equal(Guard.lowers(hands, "right"), false, "the sword's swing");
  assert.equal(Guard.lowers(hands, "left"), true, "the shield's own");
  assert.equal(Guard.lowers(["left", "right"], "right"), true, "two shields: either");
  assert.equal(Guard.lowers([], "right"), true, "nothing guarding (bare): any swing, as before");
  assert.equal(Guard.lowers(["right"], "left", true), true, "the gloves (worn): one item, any hand's swing");
  assert.equal(Guard.lowers(hands, undefined), true, "a swing of no known hand: as before");
  const g = Guard.create(1);
  assert.equal(Guard.wants(g, { ...ok, swinging: Guard.lowers(hands, "right"), pressed: Guard.lowers(hands, "right") }, 0), true, "a sword swung from behind a raised shield");
  assert.equal(Guard.wants(g, { ...ok, swinging: Guard.lowers(hands, "left") }, 0), false, "the shield itself swings");
  // its line: up, and not said again because the other hand struck
  assert.deepEqual(run(g, true, 0, 50), ["guard 1 1"]);
  assert.deepEqual(run(g, Guard.wants(g, { ...ok, swinging: false }, 100), 100, 200), [], "no guard 1 1 re-sent");
});

test("a_heavy_guard_rises_slower", () => {
  near(Guard.raiseMs(120, 1169, 3000), 120, "a sword");
  near(Guard.raiseMs(120, 2891, 3000), 120, "the round shield");
  near(Guard.raiseMs(120, 5593, 3000), 223.72, "the kite", 1e-9);
  near(Guard.raiseMs(120, 5593, 0), 120, "the knob at 0: off");
  near(Guard.raiseMs(120, 3000, 3000), 120, "at the knob");
  near(Guard.raiseMs(120, null, 3000), 120, "no weight known");
  near(Guard.raiseMs(120, 272, 3000), 120, "the buckler (stage 3D-3b)");
});

test("a_raised_kite_slows_the_walk", () => {
  assert.equal(Guard.walkPm(5593, 4500), 804);
  for (const g of [2891, 1169, 307, 1486, 1618, 1528, 4500, 272]) assert.equal(Guard.walkPm(g, 4500), 1000, `${g} g`);
  assert.equal(Guard.walkPm(5593, 0), 1000, "the knob at 0: off");
  // the walk's top pace is that share of the walking pace
  const sample = { yaw: 1, fwd: 1, side: 0.5, jump: true, boost: "KeyW", walk: false };
  const out = Guard.moveInput(sample, { guarding: true, opened: false, walkPm: 804 }, 0.8);
  near(out.cap, Move.C.sv_maxspeed * Move.C.WALK * 0.804, "cap");
  assert.equal(out.walk, true);
  assert.equal(out.boost, null);
  // under a lower cap already set (crouched), that one
  assert.equal(Guard.moveInput({ ...sample, cap: 0.5 }, { guarding: true, opened: false, walkPm: 804 }, 0.8).cap, 0.5);
  // not guarding: the sample itself
  assert.equal(Guard.moveInput(sample, { guarding: false, opened: false, walkPm: 804 }, 0.8), sample);
});

test("guarding_with_a_light_item_moves_as_before", () => {
  // today's test's literal sample (guarding_walks_and_cannot_run_or_dash)
  const sample = { yaw: 1, fwd: 1, side: 0.5, jump: true, boost: "KeyW", walk: false };
  for (const walkPm of [undefined, 1000]) {
    assert.deepEqual(Guard.moveInput(sample, { guarding: true, opened: false, walkPm }, 0.8), { yaw: 1, fwd: 1, side: 0.5, jump: true, boost: null, walk: true }, `${walkPm}`);
  }
});

// --- the code pass on Task 8 (stage 3D-3): the decisions main.js asked ---

test("a_guarding_item_in_two_hands_is_lowered_by_either_hands_swing", () => {
  // the server counts an item in two hands as both (strike.rs: hand 2)
  const spear = holdsOf([["right", 4, "spear"], ["left", 4, "spear"]]);
  for (const hand of ["left", "right"]) assert.equal(Guard.swingLowers(SEEDED, spear, 1, hand, false), true, `the spear in two, the ${hand}'s swing`);
  assert.equal(Guard.lowers(["right"], "left", false, true), true, "lowers with `two`");
  assert.equal(Guard.lowers(["right"], "left", false, false), false, "without it, the other hand's");
  // in one hand beside a shield: only the shield's own
  const pair = holdsOf([["left", 8, "round-shield"], ["right", 7, "broadsword"]]);
  assert.equal(Guard.swingLowers(WITH_SHIELDS, pair, 1, "right", false), false, "the sword beside the shield");
  assert.equal(Guard.swingLowers(WITH_SHIELDS, pair, 1, "left", false), true, "the shield's own");
  // the gloves: one item on both hands, either swing
  assert.equal(Guard.swingLowers(SEEDED, holdsOf([["left", 9, "gloves"], ["right", 9, "gloves"]]), 1, "left", true), true);
});

test("the_guards_weight_is_its_heaviest_guarding_items", () => {
  assert.equal(Guard.grams(WITH_SHIELDS, holdsOf([["left", 9, "kite-shield"], ["right", 7, "broadsword"]]), 1), 5593, "the kite, not the sword");
  assert.equal(Guard.grams(WITH_SHIELDS, holdsOf([["left", 8, "round-shield"], ["right", 9, "kite-shield"]]), 1), 5593, "two shields: the heavier");
  assert.equal(Guard.grams(SEEDED, holdsOf([["right", 7, "broadsword"], ["left", 6, "dagger"]]), 1), 1169, "the sword");
  assert.equal(Guard.grams(SEEDED, holdsOf([]), 1), null, "nothing held");
});

test("what_is_raised_and_how_the_guard_is_drawn", () => {
  const of = (h) => (h === "left" ? { row: "L", grip: 1 } : h === "right" ? { row: "R", grip: 1 } : null);
  assert.deepEqual(Guard.raised(["left", "right"], of), [{ hand: "left", row: "L", grip: 1 }, { hand: "right", row: "R", grip: 1 }]);
  assert.deepEqual(Guard.raised(["left", "right"], of, "right"), [{ hand: "left", row: "L", grip: 1 }], "the swinging hand's left out");
  assert.deepEqual(Guard.raised(["left"], () => ({ row: null })), [], "no row, nothing");
  const d = (o) => Guard.drawn({ weight: 1, crumpled: false, swinging: false, pair: false, lowered: false, ...o });
  assert.equal(d({ weight: 0 }), "none");
  assert.equal(d({ crumpled: true }), "none");
  assert.equal(d({}), "one");
  assert.equal(d({ pair: true }), "each");
  assert.equal(d({ swinging: true, lowered: false }), "beside");
  assert.equal(d({ swinging: true, lowered: true }), "none");
});

test("the_rise_and_the_walk_follow_the_tuning_frames_weights", () => {
  // before the tuning frame: none, so the weight slows neither (the seeded
  // figures live on the server alone; a browser that has not heard them
  // does not guess them)
  const w = Guard.weights();
  assert.deepEqual(w, { raiseG: null, walkG: null });
  assert.equal(Guard.raiseMs(120, 5593, w.raiseG), 120, "no knob yet: no slower");
  assert.equal(Guard.walkPm(5593, w.walkG), 1000, "no knob yet: no slower walk");
  // the frame's values are taken (at least 0), and nothing else is
  assert.equal(Guard.knob(w, "guard.raise_g", 2900), true);
  assert.equal(Guard.knob(w, "guard.walk_g", -5), true);
  assert.equal(Guard.knob(w, "guard.raise_ms", 120000), false);
  assert.deepEqual(w, { raiseG: 2900, walkG: 0 });
  // and the rise follows them: the kite, 5593 g, rises 120 × 5593 ÷ 2900 ms
  assert.equal(Guard.raiseMs(120, 5593, w.raiseG), Guard.raiseMs(120, 5593, 2900));
  assert.ok(Guard.raiseMs(120, 5593, w.raiseG) > 120);
});

test("a_guard_is_posed_with_its_hand_its_others_and_beside_a_swing", () => {
  const aim = { level: 0, side: 0 }, at = { hand: "left", row: "L", grip: 1 };
  assert.equal(Guard.posed({ aim, weight: 0, at, also: [], swinging: false, pair: true, lowered: false }), null, "not risen");
  assert.deepEqual(Guard.posed({ aim, weight: 0.5, at, also: [], swinging: false, pair: true, lowered: false }), { aim, weight: 0.5, ...at });
  const also = [{ hand: "right", row: "R", grip: 1 }];
  assert.deepEqual(Guard.posed({ aim, weight: 1, at, also, swinging: false, pair: true, lowered: false }), { aim, weight: 1, ...at, also });
  // a swing of a hand that does not lower it: beside; one that does: not
  assert.deepEqual(Guard.posed({ aim, weight: 1, at: {}, also: [], swinging: true, pair: true, lowered: false }), { aim, weight: 1, beside: true });
  assert.deepEqual(Guard.posed({ aim, weight: 1, at: {}, also: [], swinging: true, pair: true, lowered: true }), { aim, weight: 1 });
});
