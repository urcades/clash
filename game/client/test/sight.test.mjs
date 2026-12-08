import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

load(["mat.js", "sight.js", "noise.js", "render.js"]);
const { Mat, Sight, Render } = window;

const CONSCIOUS = 4, ALIVE = 5, EYE_LEFT = 6, EYE_RIGHT = 7;
const ALL = 255;
const without = (bits, ...ix) => ix.reduce((b, i) => b & ~(1 << i), bits);
const K = Sight.DEFAULTS;
const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;

// A head bone's matrix (column-major) turned `yaw` about +y from the rig's
// rest (front +z, left +x), its pivot at `at`.
function head(yaw, at = [0, 1.6, 0]) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, at[0], at[1], at[2], 1]);
}
const side = (plane, p) => plane[0] * p[0] + plane[1] * p[1] + plane[2] * p[2] + plane[3];

test("the knobs come in the client's units: seconds, shares, degrees, m/s", () => {
  assert.deepEqual({ ...K }, {
    shut_1_ms: 3, shut_2_ms: 5.5, shut_3_ms: 8, clear_ms: 1, murk_keep: 0.12, blend_deg: 6, ring_speed: 12, outline_ms: 1, outline: 0.7,
    seen_pm: 0.05, dazzle_pm: 0.3, moon_pm: 1,
  });
});

test("a missing eye is blind; a present, open eye is not", () => {
  const st = Sight.create();
  assert.equal(Sight.blind(st, 1, ALL, 0, 1000, K), 0);
  assert.equal(Sight.blind(st, 1, ALL, 1, 1000, K), 0);
  assert.equal(Sight.blind(st, 1, without(ALL, EYE_LEFT), 0, 1000, K), 1);
  assert.equal(Sight.blind(st, 1, without(ALL, EYE_LEFT), 1, 1000, K), 0);
  assert.equal(Sight.blind(st, 1, without(ALL, EYE_RIGHT), 1, 1000, K), 1);
  assert.equal(Sight.blind(st, 1, without(ALL, EYE_RIGHT), 0, 1000, K), 0);
  assert.equal(Sight.status(st, 1, without(ALL, EYE_LEFT), 0, 1000), "lost");
  assert.equal(Sight.status(st, 1, ALL, 0, 1000), "fine");
  // no caps known yet (before the frame): seeing
  assert.equal(Sight.blind(st, 1, null, 0, 1000, K), 0);
  assert.equal(Sight.status(st, 1, null, 1, 1000), "fine");
});

test("an unconscious or dead body is blind in both", () => {
  const st = Sight.create();
  for (const caps of [without(ALL, CONSCIOUS), without(ALL, ALIVE), without(ALL, CONSCIOUS, ALIVE)]) {
    assert.equal(Sight.blind(st, 1, caps, 0, 0, K), 1);
    assert.equal(Sight.blind(st, 1, caps, 1, 0, K), 1);
    // (its eyes themselves are not lost)
    assert.equal(Sight.status(st, 1, caps, 0, 0), "fine");
  }
});

test("a shut eye is blind until its time, clearing over the last clear_ms", () => {
  const st = Sight.create();
  const t0 = 50000;
  Sight.onEyes(st, new Map([[2, [8000, 0]]]), t0); // the left shut 8 s from t0
  const deadline = t0 + 8000;
  assert.deepEqual(st.shut.get(2).until, [deadline, 0]);
  assert.equal(Sight.blind(st, 2, ALL, 0, deadline - 2000, K), 1);
  assert.ok(near(Sight.blind(st, 2, ALL, 0, deadline - 500, K), 0.5));
  assert.equal(Sight.blind(st, 2, ALL, 0, deadline, K), 0);
  assert.equal(Sight.blind(st, 2, ALL, 0, deadline + 100, K), 0);
  assert.equal(Sight.blind(st, 2, ALL, 1, deadline - 2000, K), 0, "the other eye sees");
  assert.equal(Sight.status(st, 2, ALL, 0, deadline - 500), "shut");
  assert.equal(Sight.status(st, 2, ALL, 0, deadline + 100), "fine");
  // clear_ms 0: it opens at once at its time
  assert.equal(Sight.blind(st, 2, ALL, 0, deadline - 1, { ...K, clear_ms: 0 }), 1);
  // the other body is untouched
  assert.equal(Sight.blind(st, 1, ALL, 0, t0, K), 0);
});

test("lost wins over shut", () => {
  const st = Sight.create();
  Sight.onEyes(st, new Map([[2, [5000, 5000]]]), 0);
  assert.equal(Sight.status(st, 2, without(ALL, EYE_LEFT), 0, 1000), "lost");
  assert.equal(Sight.status(st, 2, without(ALL, EYE_LEFT), 1, 1000), "shut");
  // lost is blind through what would have been the shut's clearing
  assert.equal(Sight.blind(st, 2, without(ALL, EYE_LEFT), 0, 4800, K), 1);
});

test("the eyes frame says the time left: a reconnect mid-shut, a deadline past, a frame without the body", () => {
  const st = Sight.create();
  // connected at 1000 ms, the right eye shut with 3 s left
  Sight.onEyes(st, new Map([[1, [0, 3000]]]), 1000);
  assert.equal(Sight.blind(st, 1, ALL, 1, 2000, K), 1);
  assert.ok(near(Sight.blind(st, 1, ALL, 1, 3500, K), 0.5));
  // it reopens on its own, with no frame: nothing waits on the server
  assert.equal(Sight.blind(st, 1, ALL, 1, 4000, K), 0);
  // a reconnect (a fresh clock origin) mid-shut: the time left is taken anew
  const again = Sight.create();
  Sight.onEyes(again, new Map([[1, [0, 1800]]]), 77);
  assert.deepEqual(again.shut.get(1).until, [0, 1877]);
  // a deadline already past is sent as 0: open
  Sight.onEyes(again, new Map([[1, [0, 0]]]), 500);
  assert.equal(Sight.blind(again, 1, ALL, 1, 500, K), 0);
  assert.equal(Sight.status(again, 1, ALL, 1, 500), "fine");
  // the frame lists every body with a row: one left out has none
  Sight.onEyes(again, new Map([[1, [0, 9000]]]), 0);
  Sight.onEyes(again, new Map([[2, [9000, 0]]]), 0);
  assert.equal(again.shut.has(1), false);
  assert.equal(Sight.blind(again, 1, ALL, 1, 10, K), 0);
  // a reset forgets every shut
  Sight.clear(again);
  assert.equal(again.shut.size, 0);
});

test("the plane's left is the body's left", () => {
  // the rig's body faces +z with its left on +x; a head turned to face −z
  // (yaw π) has its left on −x: [-1, 1.6, -2] is ahead and to its left
  const facingMinusZ = Sight.plane(head(Math.PI));
  assert.ok(side(facingMinusZ, [-1, 1.6, -2]) > 0.99, "left: positive");
  assert.ok(side(facingMinusZ, [1, 1.6, -2]) < -0.99, "right: negative");
  assert.ok(Math.abs(side(facingMinusZ, [0, 3, -5])) < 1e-6, "straight ahead, at any height: on the plane");
  assert.equal(facingMinusZ[1], 0, "a vertical plane");
  // at rest (facing +z) the left is +x
  assert.ok(side(Sight.plane(head(0)), [1, 1.6, 2]) > 0.99);
  // turned 90° (facing +x, the left on −z), away from the origin
  const turned = Sight.plane(head(Math.PI / 2, [3, 1.6, 4]));
  assert.ok(side(turned, [5, 1.6, 3]) > 0.99, "−z of it: left");
  assert.ok(side(turned, [5, 1.6, 5]) < -0.99, "+z of it: right");
  assert.ok(Math.abs(side(turned, [9, 0, 4])) < 1e-6);
  // a head that also looks down keeps the same vertical plane
  const c = Math.cos(0.6), s = Math.sin(0.6);
  const down = head(Math.PI); // pitch about the head's own left axis (−x here)
  down.set([0, c, -s, 0, 0, -s, -c, 0], 4); // up and front tipped forward and down
  const tipped = Sight.plane(down);
  assert.ok(side(tipped, [-1, 0, -2]) > 0.99 && Math.abs(side(tipped, [0, 0, -3])) < 1e-6);
});

test("the blind side is the lost eye's side, with a soft edge", () => {
  const deg = Math.PI / 180, s = (b) => Math.sin(b * deg); // a bearing toward the left is positive
  // the left eye lost
  assert.equal(Sight.amount(s(30), 1, 0, 6), 1);
  assert.ok(near(Sight.amount(s(0), 1, 0, 6), 0.5));
  assert.equal(Sight.amount(s(-30), 1, 0, 6), 0);
  assert.ok(Sight.amount(s(3), 1, 0, 6) > 0.5 && Sight.amount(s(3), 1, 0, 6) < 1, "inside the edge: between");
  // the right eye lost: the mirror
  assert.equal(Sight.amount(s(30), 0, 1, 6), 0);
  assert.equal(Sight.amount(s(-30), 0, 1, 6), 1);
  // a shut eye clearing: its share
  assert.ok(near(Sight.amount(s(30), 0.4, 0, 6), 0.4));
  // through the plane and the head, the same: a point 30° to the left of a head facing −z
  const blind = Sight.frame(Sight.create(), 1, without(ALL, EYE_LEFT), 0, K, Sight.plane(head(Math.PI, [0, 1.6, 0])), [0, 1.6, 0]);
  assert.equal(Sight.murkAt(blind, [-2 * Math.sin(30 * deg), 0, -2 * Math.cos(30 * deg)]), 1);
  assert.equal(Sight.murkAt(blind, [2 * Math.sin(30 * deg), 3, -2 * Math.cos(30 * deg)]), 0);
  assert.ok(near(Sight.murkAt(blind, [0, 0.2, -6]), 0.5, 1e-6));
  assert.equal(Sight.murkAt(blind, [-0.5, 1, 4]), 1, "behind, on the left: blind too");
});

test("both lost is 1 everywhere", () => {
  const st = Sight.create();
  const blind = Sight.frame(st, 1, without(ALL, EYE_LEFT, EYE_RIGHT), 0, K, Sight.plane(head(0.3, [1, 1.6, 2])), [1, 1.6, 2]);
  for (const p of [[0, 0, 0], [5, 0, -3], [-8, 2, 9], [1, 1.6, 2], [1, 0, 2.0001]]) assert.equal(Sight.murkAt(blind, p), 1);
  for (const b of [-1, -0.1, 0, 0.05, 1]) assert.equal(Sight.amount(b, 1, 1, 6), 1);
});

test("seeing with both eyes: no murk to draw", () => {
  const st = Sight.create();
  const plane = Sight.plane(head(0));
  assert.equal(Sight.frame(st, 1, ALL, 0, K, plane, [0, 1.6, 0]), null);
  assert.equal(Sight.frame(st, 1, null, 0, K, plane, [0, 1.6, 0]), null, "caps not known yet");
  assert.equal(Sight.murkAt(null, [1, 2, 3]), 0);
  // a shut eye past its time is no murk either
  Sight.onEyes(st, new Map([[1, [400, 0]]]), 0);
  assert.notEqual(Sight.frame(st, 1, ALL, 100, K, plane, [0, 1.6, 0]), null);
  assert.equal(Sight.frame(st, 1, ALL, 400, K, plane, [0, 1.6, 0]), null);
  // the murk colour: unchanged at amount 0, the murk's at 1, never black
  assert.deepEqual(Sight.murkColor([0.55, 0.68, 0.82], 0, 0.12), [0.55, 0.68, 0.82]);
  const dark = Sight.murkColor([0, 0, 0], 1, 0.12), light = Sight.murkColor([1, 1, 1], 1, 0.12);
  assert.ok(dark.every((v) => v > 0.05) && light.every((v, k) => v > dark[k] && v < 0.2), `${dark} ${light}`);
});

test("first person: the blind side's edge is the screen's centre line, whatever the pitch", () => {
  const W = 1200, H = 700;
  for (const [yaw, pitch] of [[0, 0], [0.4, 0.7], [2.5, -1.2], [-1.1, 1.4]]) {
    const eye = [1.5, 1.7, -3];
    const cp = Math.cos(pitch), dir = [-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp];
    const vp = Mat.multiply(Mat.perspective(Math.PI / 2, W / H, 0.05, 100), Mat.lookAt(eye, [eye[0] + dir[0], eye[1] + dir[1], eye[2] + dir[2]], [0, 1, 0]));
    const plane = Sight.viewPlane(eye, yaw);
    const inv = Mat.invert(vp);
    for (const [nx, ny] of [[-0.6, 0.3], [0.6, -0.8], [-0.02, 0.9], [0.02, -0.9], [0, 0.5], [0, -0.7]]) {
      const v = [nx, ny, 0.5, 1], o = [0, 0, 0, 0];
      for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) o[r] += inv[c * 4 + r] * v[c];
      const p = [o[0] / o[3], o[1] / o[3], o[2] / o[3]];
      const d = side(plane, p);
      if (nx === 0) assert.ok(Math.abs(d) < 1e-6, `centre line on the plane: ${d} (yaw ${yaw}, pitch ${pitch})`);
      else assert.equal(Math.sign(d), nx < 0 ? 1 : -1, `screen ${nx < 0 ? "left" : "right"} is the body's (yaw ${yaw}, pitch ${pitch})`);
    }
  }
});

test("the shaders and Sight.murkAt are one arithmetic, from one source", () => {
  // the GLSL function is generated from the same steps Sight evaluates
  for (const [name, expr] of Sight.STEPS) assert.ok(Sight.GLSL.includes(`highp float ${name} = ${expr};`), name);
  // every program that draws the world murks it, through that function
  for (const key of ["VOXEL_FS", "GLOW_FS", "PLACE_FS", "DROP_FS", "LINE_FS", "SKY_FS"]) {
    const src = Render.SHADERS[key];
    assert.ok(src.includes(Sight.GLSL), `${key} includes the murk`);
    assert.ok(/murk(ed|Amount|Seen)\(/.test(src.replace(Sight.GLSL, "")), `${key} uses it`);
  }
  // and the JS evaluation gives what the formula, worked by hand, gives
  // (left 0.7, right 0.2, a 6° soft edge; the plane 0.6 x + 0.8 z = 0.5
  // through the head): fully left, fully right, on the edge (the mean), and
  // inside the soft edge at a bearing sine of 0.05
  const sin6 = Math.sin(6 * Math.PI / 180);
  const blind = { plane: [0.6, 0, 0.8, -0.5], head: [0.3, 1.6, 0.4], left: 0.7, right: 0.2, blend: sin6, keep: 0.12 };
  assert.ok(near(Sight.murkAt(blind, [3, 1, 4]), 0.7, 1e-12), "left: bearing sine 1");
  assert.ok(near(Sight.murkAt(blind, [-3, 1, -4]), 0.2, 1e-12), "right: bearing sine −1");
  assert.ok(near(Sight.murkAt(blind, [1.9, 1, -0.8]), 0.45, 1e-12), "on the plane, ahead");
  assert.ok(near(Sight.murkAt(blind, [0.3, 0, 0.4]), 0.45, 1e-12), "under the head");
  const m = 0.05 / Math.sqrt(1 - 0.05 * 0.05); // 1 m along the plane, m off it: a sine of 0.05
  const t = (0.05 + sin6) / (2 * sin6), w = t * t * (3 - 2 * t); // 0.7392, 0.8314
  assert.ok(near(w, 0.8314, 1e-4));
  assert.ok(near(Sight.murkAt(blind, [0.3 + 0.8 + 0.6 * m, 1, 0.4 - 0.6 + 0.8 * m]), 0.2 + 0.5 * w, 1e-9), "inside the soft edge");
});

test("a held body's eyes row waits, then applies as it came", () => {
  const st = Sight.create(), PLAYER = 1, CLONE = 2, hold = new Set([CLONE]);
  Sight.onEyes(st, new Map([[CLONE, [4000, 0]]]), 1000); // the clone's left shut until 5000
  assert.equal(Sight.status(st, CLONE, ALL, 0, 1500), "shut");
  // during a cut: the player's row applies now, the clone's waits (its old one stays)
  const held = Sight.onEyes(st, new Map([[PLAYER, [0, 3000]], [CLONE, [0, 6000]]]), 2000, hold);
  assert.equal(Sight.status(st, PLAYER, ALL, 1, 2000), "shut", "the player's at once");
  assert.equal(Sight.status(st, CLONE, ALL, 0, 2500), "shut", "the clone's old row kept");
  assert.equal(Sight.status(st, CLONE, ALL, 1, 2500), "fine");
  // shown with the blow: as it came, its time counted from its arrival
  Sight.release(st, held);
  assert.equal(Sight.status(st, CLONE, ALL, 0, 2500), "fine");
  assert.equal(Sight.status(st, CLONE, ALL, 1, 2500), "shut");
  assert.equal(Sight.status(st, CLONE, ALL, 1, 8001), "fine", "until 2000 + 6000");
  assert.equal(Sight.status(st, PLAYER, ALL, 1, 2500), "shut", "the player's untouched");
  // a held frame without the clone's row: on release it has none (shut → lost: the server cleared it)
  const gone = Sight.onEyes(st, new Map(), 3000, hold);
  assert.equal(Sight.status(st, CLONE, ALL, 1, 3000), "shut", "kept until shown");
  assert.equal(Sight.status(st, PLAYER, ALL, 1, 3000), "fine", "the player's frame applied");
  Sight.release(st, gone);
  assert.equal(Sight.status(st, CLONE, ALL, 1, 3000), "fine");
  // nothing held: release does nothing; no hold: nothing returned held
  Sight.release(st, null);
  assert.equal(Sight.onEyes(st, new Map([[CLONE, [100, 0]]]), 4000).size, 0);
});
