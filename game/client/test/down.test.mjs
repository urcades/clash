// The readout and bodies, slice 2: down and up (down.js).
import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

load(["down.js"]);
const { Down } = window;
const K = { ...Down.DEFAULTS };
const whole = Down.able({ legs: 0, arms: [true, true], stands: [true, true] });
const c = (over = {}) => ({ legs: 0, fell: false, move: false, crouch: false, dash: null, able: whole, windOk: true, hurt: 0, gasp: false, hit: false, ...over });

test("its_knobs_are_read_in_natural_units", () => {
  const k = { ...Down.DEFAULTS };
  assert.equal(Down.knob(k, "rise.ms", 2000000), true);
  assert.equal(k.riseMs, 2000);
  Down.knob(k, "roll.mm", 900000);
  assert.equal(k.rollM, 0.9);
  Down.knob(k, "crawl.speed_mm_s", 300000);
  assert.equal(k.crawlSpeed, 0.3);
  Down.knob(k, "rise.most_pm", 2500000);
  assert.equal(k.riseMost, 2.5);
  assert.equal(Down.knob(k, "fire.roll_ms", 1), false);
});

test("crouch_and_a_dash_lie_it_down_limp_for_a_moment_then_down", () => {
  const d = Down.create();
  let o = Down.step(d, c({ dash: { dir: [0, -1], left: false } }), K, 0);
  assert.equal(o.state, Down.STANDING, "a dash alone does not lie down");
  o = Down.step(d, c({ crouch: true, dash: { dir: [0, -1], left: false } }), K, 0);
  assert.equal(o.state, Down.LIMP);
  assert.equal(o.spend, "dash");
  assert.deepEqual(o.throw, { kind: "lie", dir: [0, -1] });
  assert.equal(Down.limp(d), true);
  assert.equal(Down.step(d, c(), K, K.lieMs - 1).state, Down.LIMP);
  o = Down.step(d, c(), K, K.lieMs);
  assert.equal(o.state, Down.DOWN);
  assert.equal(o.lay, true, "the ragdoll's rest is settled from");
  assert.equal(Down.motion(d), 4, "lying");
  assert.equal(Down.lying(d), true);
  // out of wind, it does not lie down
  const e = Down.create();
  assert.equal(Down.step(e, c({ crouch: true, dash: { dir: [1, 0] }, windOk: false }), K, 0).state, Down.STANDING);
});

test("a_move_key_rises_slower_when_hurt_and_a_blow_puts_it_back", () => {
  const d = Down.restore(Down.create(), Down.DOWN);
  let o = Down.step(d, c({ move: true, hurt: 0.5 }), K, 1000);
  assert.equal(o.state, Down.RISING);
  assert.equal(o.spend, "rise");
  assert.equal(d.riseMs, K.riseMs * 1.5);
  assert.equal(Down.span(d), K.riseMs * 1.5 / 1000);
  assert.equal(Down.motion(d), Down.STANDING, "blended toward standing");
  assert.equal(Down.step(d, c(), K, 1000 + d.riseMs - 1).state, Down.RISING, "let go of the key, it goes on rising");
  assert.equal(Down.step(d, c(), K, 1000 + d.riseMs).state, Down.STANDING);
  // interrupted: back down, the time lost
  const e = Down.restore(Down.create(), Down.DOWN);
  Down.step(e, c({ move: true }), K, 0);
  assert.equal(Down.step(e, c({ hit: true }), K, 500).state, Down.DOWN);
  // gasping, at most riseMost of the time
  assert.equal(Down.riseMs(K, 5, true), K.riseMs * K.riseMost);
  // out of wind it cannot start
  const f = Down.restore(Down.create(), Down.DOWN);
  assert.equal(Down.step(f, c({ move: true, windOk: false }), K, 0).state, Down.CRAWLING, "it crawls instead");
});

test("one_leg_rises_to_kneeling_none_crawls_and_crouch_crawls", () => {
  const one = Down.able({ legs: Down.KNEELING, arms: [true, true], stands: [true, false] });
  assert.equal(one.rise, true);
  assert.equal(one.to, Down.KNEELING);
  const d = Down.restore(Down.create(), Down.DOWN);
  Down.step(d, c({ legs: Down.KNEELING, move: true, able: one }), K, 0);
  assert.equal(Down.step(d, c({ legs: Down.KNEELING, able: one }), K, d.riseMs).state, Down.KNEELING);
  const none = Down.able({ legs: Down.DRAGGING, arms: [true, false], stands: [false, false] });
  assert.equal(none.rise, false);
  assert.equal(none.crawl, true);
  const e = Down.restore(Down.create(), Down.DOWN);
  assert.equal(Down.step(e, c({ legs: Down.DRAGGING, move: true, able: none }), K, 0).state, Down.CRAWLING);
  assert.equal(Down.motion(e), Down.DRAGGING, "the dragging pose");
  assert.equal(Down.speeds(K)[Down.CRAWLING], K.crawlSpeed);
  assert.equal(Down.step(e, c({ legs: Down.DRAGGING, able: none }), K, 100).state, Down.DOWN, "let go: down");
  // crouch held: a crawl even when it could rise
  const f = Down.restore(Down.create(), Down.DOWN);
  assert.equal(Down.step(f, c({ move: true, crouch: true }), K, 0).state, Down.CRAWLING);
  // no arm and no leg: it lies
  const nothing = Down.able({ legs: Down.DRAGGING, arms: [false, false], stands: [false, false] });
  const g = Down.restore(Down.create(), Down.DOWN);
  assert.equal(Down.step(g, c({ legs: Down.DRAGGING, move: true, able: nothing }), K, 0).state, Down.DOWN);
});

test("a_dash_while_down_rolls_over_toward_a_side_that_works", () => {
  const d = Down.restore(Down.create(), Down.DOWN);
  const o = Down.step(d, c({ dash: { dir: [1, 0], left: true } }), K, 0);
  assert.equal(o.state, Down.ROLLING);
  assert.deepEqual(o.throw, { kind: "roll", dir: [1, 0] });
  assert.equal(Down.rolling(d), true);
  assert.equal(Down.limp(d), true, "a short ragdoll throw");
  assert.equal(Down.step(d, c(), K, K.rollMs).state, Down.DOWN);
  // the far side has no arm or leg that works: no roll
  const lame = Down.able({ legs: Down.KNEELING, arms: [false, true], stands: [false, true] });
  const e = Down.restore(Down.create(), Down.DOWN);
  assert.equal(Down.step(e, c({ legs: Down.KNEELING, dash: { dir: [1, 0], left: true }, able: lame }), K, 0).state, Down.DOWN);
  assert.equal(Down.step(e, c({ legs: Down.KNEELING, dash: { dir: [-1, 0], left: false }, able: lame }), K, 0).state, Down.ROLLING);
});

test("out_of_its_senses_it_is_limp_until_it_wakes_and_a_bad_fall_a_while", () => {
  const d = Down.create();
  Down.step(d, c({ legs: 4 }), K, 0);
  assert.equal(d.state, Down.LIMP);
  assert.equal(Down.step(d, c({ legs: 4 }), K, 60000).state, Down.LIMP);
  const o = Down.step(d, c(), K, 61000);
  assert.equal(o.state, Down.DOWN, "woken: down, not up");
  assert.equal(o.lay, true);
  const e = Down.create();
  Down.step(e, c({ fell: true }), K, 0);
  assert.equal(e.state, Down.LIMP);
  assert.equal(Down.step(e, c(), K, K.fallMs).state, Down.DOWN);
  // a stored stance comes back down
  assert.equal(Down.restore(Down.create(), Down.RISING).state, Down.DOWN);
  assert.equal(Down.restore(Down.create(), Down.KNEELING).state, Down.KNEELING);
});

test("what_each_posture_allows_is_the_servers_table", () => {
  for (let p = 0; p <= 3; p++) for (const a of ["swing", "heavy", "guard", "reach", "stand", "wrap", "throw"]) assert.equal(Down.allows(p, a), true, `${p} ${a}`);
  for (const a of ["swing", "guard", "reach", "wrap"]) assert.equal(Down.allows(Down.DOWN, a), true, a);
  for (const a of ["heavy", "stand", "throw"]) assert.equal(Down.allows(Down.DOWN, a), false, a);
  for (const p of [Down.LIMP, Down.ROLLING, Down.CRAWLING, Down.RISING]) for (const a of ["swing", "heavy", "guard", "reach", "stand", "wrap", "throw"]) assert.equal(Down.allows(p, a), false, `${p} ${a}`);
});
