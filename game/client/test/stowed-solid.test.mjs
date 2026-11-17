import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { load } from "./load.mjs";
import { ARMS as TOOL_ARMS } from "../tools/record-clash-lines.mjs";

// Stage 3D-4, slice 3: a stowed item is solid, where it is drawn, by the
// one rule the server has too (wield.rs `stow_place`).

load(["movement.js", "mat.js", "rig.js", "ik.js", "motion.js", "attack.js", "overhead.js", "voxels.js", "net.js", "cut.js", "weapons.js", "pieces.js", "hands.js", "clone.js", "mortal.js", "bout.js"]);
const { Rig, Attack, Bout } = window;

const fx = JSON.parse(fs.readFileSync(new URL("../../tests/fixtures/poses.json", import.meta.url), "utf8"));
const rig = Rig.build(fx.anatomy, fx.voxel_mm);
const ROWS = TOOL_ARMS.weapons;
const V = fx.voxel_mm / 1000;

// A pose as the strike line carries it (42 integers), posed as the server
// poses it (clamped).
function bonesOf(pose) {
  const root = { pos: pose.slice(0, 3).map((v) => v / 1000), yaw: pose[3] / 1000, pitch: pose[5] / 1000, roll: pose[6] / 1000 };
  let a = Rig.zero(rig);
  a.lift = pose[4] / 1000;
  let n = 7;
  for (const [key, count] of fx.joint_order) for (let k = 0; k < count; k++) a[key][k] = pose[n++] / 100;
  a = Rig.clamp(rig, a);
  return Rig.matrices(rig, root, a);
}
// The same two poses as wield.rs's agreement test: standing, turned and
// moved; crouched (lowered 300 mm, the torso bent 30°, legs and knees bent).
const STAND = [700, 0, -1200, 1300, 0, 0, 0, ...new Array(35).fill(0)];
const CROUCH = [700, 0, -1200, 1300, -300, 0, 0, 0, 3000, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 6000, 0, 0, 0, 0, 6000, 0, 0, 0, 0, 9000, 9000];
// (row, line base, line tip, a plate's first corner), world mm: computed
// once from Attack.stowPlace and pasted here and into wield.rs's test.
const FIGURES = {
  stand: [
    ["broadsword", [594, 1060, -1004], [971, 250, -900], null],
    ["dagger", [594, 1060, -1004], [711, 808, -972], null],
    ["mace", [582, 1060, -963], [876, 430, -881], null],
    ["morning-star", [581, 1060, -958], [937, 295, -859], null],
    ["spear", [842, 950, -926], [1084, 2270, -1797], null],
    ["round-shield", [866, 980, -1154], [866, 1580, -1154], [946, 1280, -1443]],
    ["kite-shield", [864, 730, -1155], [864, 1830, -1155], [864, 730, -1155]],
    ["buckler", [861, 1120, -1155], [861, 1440, -1155], [904, 1280, -1309]],
  ],
  crouch: [
    ["broadsword", [594, 760, -1004], [971, -50, -900], null],
    ["dagger", [594, 760, -1004], [711, 508, -972], null],
    ["mace", [582, 760, -963], [876, 130, -881], null],
    ["morning-star", [581, 760, -958], [937, -5, -859], null],
    ["spear", [873, 771, -918], [478, 1915, -1965], null],
    ["round-shield", [887, 778, -1148], [598, 1298, -1228], [823, 1038, -1477]],
    ["kite-shield", [1006, 561, -1115], [476, 1513, -1262], [1006, 561, -1115]],
    ["buckler", [815, 897, -1168], [661, 1174, -1211], [781, 1035, -1344]],
  ],
};

const near = (got, want, what) => {
  const d = Math.hypot(...got.map((v, k) => v * 1000 - want[k]));
  assert.ok(d <= 5, `${what}: ${got.map((v) => Math.round(v * 1000))} vs ${want} (${d.toFixed(1)} mm)`);
};

test("the_drawn_place_and_the_solid_agree_with_the_servers_figures", () => {
  for (const [name, pose] of [["stand", STAND], ["crouch", CROUCH]]) {
    const bones = bonesOf(pose);
    for (const [id, base, tip, corner] of FIGURES[name]) {
      const row = ROWS[id], s = Attack.stowSolid(rig, bones, row, []);
      near(s.base, base, `${name} ${id} base`);
      near(s.tip, tip, `${name} ${id} tip`);
      if (corner) near(s.plate.corners[0], corner, `${name} ${id} corner`);
      else assert.equal(s.plate, undefined);
      // what is drawn is where the solid is: the model's line (or its
      // plate's outline origin) goes through the solid's
      const m = Attack.stowMatrix(rig, bones, row, V), at = (p) => [0, 1, 2].map((r) => m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r]);
      if (corner) {
        const pl = Attack.plateOf(row), q = pl.outline[0], layers = Attack.plateLayers(pl, fx.voxel_mm);
        near(at([q[0] / 1000, q[1] / 1000, ((layers - 1) / 2) * V]), corner, `${name} ${id} drawn corner`);
      } else near(at([-V / 2, -V / 2, 0]), base, `${name} ${id} drawn base`);
    }
  }
});

// A sword blade moving from `from` to `to` (its middle), lying along `along`.
const blade = (mid, along, half) => ({ base: mid.map((v, k) => v - along[k] * half), tip: mid.map((v, k) => v + along[k] * half) });

test("a_blow_at_the_back_meets_a_stowed_shield_and_one_at_the_front_does_not", () => {
  const bones = bonesOf(STAND), sword = ROWS.broadsword;
  const stowed = new Map([[2, { item: 8, weapon: "round-shield" }]]);
  const arms = { weapons: ROWS };
  const s = Bout.stowedSolid(rig, bones, arms, stowed, 2);
  assert.ok(s && s.plate && s.hands === 0);
  assert.equal(Bout.stowedSolid(rig, bones, arms, new Map(), 2), null, "nothing stowed: no solid");
  assert.equal(Bout.stowedSolid(rig, bones, arms, stowed, 1), null, "another body's: not this one's");
  const p = Attack.stowPlace(rig, bones, ROWS["round-shield"], V);
  const mid = [0, 1, 2].map((k) => s.plate.corners.reduce((t, c) => t + c[k], 0) / s.plate.corners.length);
  const out = p.Z, across = p.X;
  // from 0.3 m behind the plate to 5 mm short of it: met
  const behind = blade(mid.map((v, k) => v + out[k] * 0.3), across, 0.4), at = blade(mid.map((v, k) => v - out[k] * 0.005), across, 0.4);
  const w = Bout.weaponTouch(behind, at, [s], sword);
  assert.ok(w && w.solid === 0, "the blow from behind meets the shield on the back");
  // the same sweep in front of the body (0.6 m the other way): not met
  const front = (d) => blade(mid.map((v, k) => v - out[k] * d), across, 0.4);
  assert.equal(Bout.weaponTouch(front(0.9), front(0.5), [s], sword), null, "a blow at the front does not meet it");
});

test("a_stowed_sword_at_the_hip_is_met_where_it_hangs", () => {
  const bones = bonesOf(STAND), sword = ROWS.broadsword;
  const s = Bout.stowedSolid(rig, bones, { weapons: ROWS }, new Map([[2, { item: 1, weapon: "broadsword" }]]), 2);
  assert.ok(s && !s.plate && s.zones.length);
  const p = Attack.stowPlace(rig, bones, sword, V);
  const mid = s.base.map((v, k) => (v + s.tip[k]) / 2);
  // a blade lying fore and aft, swept in from the left onto the hanging blade
  const from = blade(mid.map((v, k) => v + p.Z[k] * 0.3), p.X, 0.3), to = blade(mid, p.X, 0.3);
  assert.ok(Bout.weaponTouch(from, to, [s], sword), "met");
});
