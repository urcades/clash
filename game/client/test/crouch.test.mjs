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
