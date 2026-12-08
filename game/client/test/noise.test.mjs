import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

load(["mat.js", "sight.js", "noise.js", "render.js"]);
const { Noise, Sight, Render } = window;

const K = { ring_speed: 12, outline_ms: 1, outline: 0.7 };
const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;
const noise = (over = {}) => ({ kind: "step", pos: [0, 0, 0], reach: 6, t: 10, ...over });

test("a ring reaches a point after distance / speed and fades over outline_ms", () => {
  const n = noise({ reach: 6 }), p = [3, 1.2, 4]; // 5 m out (horizontally)
  const ta = 10 + 5 / 12;
  assert.equal(Noise.lit(n, p, ta - 0.01, K), 0, "before the ring");
  const fall = 1 - (5 / 6) * 0.5; // dimmer the further out
  assert.ok(near(Noise.lit(n, p, ta + 1e-9, K), fall, 1e-6), "as it arrives");
  assert.ok(near(Noise.lit(n, p, ta + 0.25, K), 0.75 * fall, 1e-9), "a quarter faded");
  assert.ok(near(Noise.lit(n, p, ta + 0.5, { ...K, outline_ms: 2 }), 0.75 * fall, 1e-9), "fading over outline_ms");
  assert.equal(Noise.lit(n, p, ta + 1.01, K), 0, "faded");
  // at the noise itself: at once, at full brightness; height does not matter
  assert.equal(Noise.lit(n, [0, 3, 0], 10, K), 1);
  // a nearer point is lit sooner
  assert.ok(Noise.lit(n, [1, 0, 0], 10 + 0.1, K) > 0);
  assert.equal(Noise.lit(n, [2, 0, 0], 10 + 0.1, K), 0);
});

test("nothing is lit beyond the reach", () => {
  const n = noise({ reach: 2 });
  for (let t = 10; t < 12; t += 0.01) {
    assert.equal(Noise.lit(n, [2.01, 0, 0], t, K), 0);
    assert.equal(Noise.lit(n, [0, 0, -2.5], t, K), 0);
  }
  assert.ok(Noise.lit(n, [1.99, 0, 0], 10 + 1.99 / 12, K) > 0.49);
  // reach 0 (an unused slot) lights nothing, even where it is
  assert.equal(Noise.lit(noise({ reach: 0 }), [0, 0, 0], 10, K), 0);
});

test("a louder blow reaches further", () => {
  assert.equal(Noise.KINDS.blow, 8);
  assert.deepEqual({ ...Noise.KINDS }, { step: 2, swing: 2.5, blow: 8, drop: 5, fall: 5, swap: 2, breath: 3, shot: 40,
    bow: 6, draw: 2.5, throw: 4, whiz: 3, missile: 8, reload: 3, pull: 2,
    impact: 6, shed: 5, shove: 4, chain: 3, damage: 4, hone: 3, anvil: 12,
    land: 6, crush: 10, crack: 3, move: 2.5, wrap: 2, frame: 3,
    splash: 6, swim: 3, slip: 3, fire: 6, mech: 10, break: 8, rubble: 10,
    bell: 40, terminal: 4, gear: 2, wrench: 3, jump: 3, crouch: 1.5, retch: 3, charge: 2, handle: 2, pry: 3, wheeze: 2 }); // (firearms, slice 1: a shot, heard far) (the sound pass, slices 2-6: ranged, melee, bodies, the place, the ladder and handling)
  assert.equal(Noise.blowReach(0, false), 8);
  assert.equal(Noise.blowReach(1, false), 12);
  assert.equal(Noise.blowReach(0, true), 10);
  assert.equal(Noise.blowReach(1, true), 15);
  assert.ok(Noise.blowReach(0.5, false) > Noise.blowReach(0.2, false));
  // a mace's full blow lights what a light sword cut's does not
  const at = [11, 0, 0], soft = noise({ kind: "blow", reach: Noise.blowReach(0, false) }), loud = noise({ kind: "blow", reach: Noise.blowReach(1, true) });
  assert.equal(Noise.lit(soft, at, 10 + 1, K), 0);
  assert.ok(Noise.lit(loud, at, 10 + 1, K) > 0);
});

test("at most eight noises are kept, the oldest dropped", () => {
  const list = Noise.create();
  for (let i = 0; i < 11; i++) Noise.push(list, { kind: "step", pos: [i, 0, 0], t: i });
  assert.equal(Noise.MAX, 8);
  assert.equal(list.length, 8);
  assert.deepEqual(list.map((n) => n.t), [3, 4, 5, 6, 7, 8, 9, 10]);
  // a reach not given is its kind's
  assert.equal(list[0].reach, 2);
  Noise.push(list, { kind: "blow", pos: [0, 0, 0], reach: 15, t: 11 });
  assert.equal(list[7].reach, 15);
});

test("finished noises are dropped", () => {
  const list = Noise.create();
  Noise.push(list, { kind: "step", pos: [0, 0, 0], t: 0 }); // 2 m: ring done at 1/6 s, faded at 1 + 1/6
  Noise.push(list, { kind: "blow", pos: [0, 0, 0], reach: 12, t: 0 }); // ring done at 1 s, faded at 2
  Noise.live(list, 1.1, K);
  assert.equal(list.length, 2);
  Noise.live(list, 1.2, K);
  assert.deepEqual(list.map((n) => n.kind), ["blow"]);
  // what it drops lights nothing anywhere
  for (let x = 0; x <= 2; x += 0.25) assert.equal(Noise.lit({ pos: [0, 0, 0], reach: 2, t: 0 }, [x, 0, 0], 1.2, K), 0);
  Noise.live(list, 2.01, K);
  assert.equal(list.length, 0);
});

test("a foot that plants makes a footfall; a foot already down does not; standing still makes none", () => {
  const feet = [[0.1, 0.05, 0], [-0.1, 0.05, 0]];
  assert.deepEqual(Noise.footfalls([3, 2], [4, 2], feet), [feet[0]], "the left foot planted");
  assert.deepEqual(Noise.footfalls([3, 2], [4, 3], feet), [feet[0], feet[1]], "both, within one slow frame");
  assert.deepEqual(Noise.footfalls([4, 3], [4, 3], feet), [], "standing still");
  assert.deepEqual(Noise.footfalls(null, [4, 3], feet), [], "not known yet");
});

test("uniforms pack x, z, t0, reach and zero the unused slots", () => {
  const list = Noise.create();
  Noise.push(list, { kind: "step", pos: [1.5, 0.1, -2], t: 1000.25 });
  Noise.push(list, { kind: "blow", pos: [-3, 1, 4], reach: 12, t: 1000.5 });
  const u = Noise.uniforms(list, 1000.75);
  assert.ok(u instanceof Float32Array);
  assert.equal(u.length, 32);
  assert.deepEqual(Array.from(u.subarray(0, 8)), [1.5, -2, -0.5, 2, -3, 4, -0.25, 12]);
  assert.ok(u.subarray(8).every((x) => x === 0));
  // the times are the frame's own: small after hours on the page
  const late = Noise.create();
  Noise.push(late, { kind: "step", pos: [0, 0, 0], t: 36000.001 });
  assert.ok(near(Noise.uniforms(late, 36000.501)[2], -0.5, 1e-6));
});

test("no noise is recorded while both eyes see", () => {
  assert.equal(Noise.wanted(0, 0), false);
  assert.equal(Noise.wanted(1, 0), true);
  assert.equal(Noise.wanted(0, 0.3), true);
  assert.equal(Noise.wanted(1, 1), true);
});

test("the shaders and Noise.lit are one arithmetic, from one source", () => {
  for (const [name, expr] of Noise.STEPS) assert.ok(Noise.GLSL.includes(`highp float ${name} = ${expr};`), name);
  // the three programs that murk the world outline it there, after the murk
  for (const key of ["VOXEL_FS", "PLACE_FS", "DROP_FS"]) {
    const src = Render.SHADERS[key];
    assert.ok(src.includes(Sight.GLSL + Noise.GLSL), `${key} includes the outlines`);
    assert.ok(/sensed\(/.test(src.replace(Sight.GLSL, "").replace(Noise.GLSL, "")), `${key} uses them`);
  }
  // packed as the shader has them, lit agrees with itself through uniforms
  const list = Noise.create();
  Noise.push(list, { kind: "blow", pos: [1, 0, 2], reach: 9, t: 5 });
  const u = Noise.uniforms(list, 5.4);
  const packed = { pos: [u[0], 0, u[1]], t: 5.4 + u[2], reach: u[3] };
  for (let x = -6; x <= 8; x += 1.5) assert.ok(near(Noise.lit(list[0], [x, 0, 1], 5.4, K), Noise.lit(packed, [x, 0, 1], 5.4, K), 1e-6));
});
