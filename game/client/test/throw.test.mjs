// Throwing (ranged, part 2, slice 1): the speed as the server has it, the
// three shapes in flight (the same attitude at the same distance every
// time), what leads, and the model's matrix.
import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

load(["bow.js", "attack.js", "throw.js"]);
const { Throw, Bow } = window;

const K = Throw.knobs({});
const DENSITY = { steel: 7850, iron: 7700, wood: 700 };
// rows as the arms frame carries them (the seed's parts; each part's and
// the row's weight_g as the server works them out)
function row(length_mm, grip_mm, hands, zones, parts, plate) {
  const ps = parts.map(([name, from_mm, to_mm, width_mm, thickness_mm, material]) => ({
    name, from_mm, to_mm, width_mm, thickness_mm, material,
    weight_g: Math.floor(((to_mm - from_mm) * width_mm * thickness_mm * DENSITY[material]) / 1e6),
  }));
  const r = { length_mm, grip_mm, hands, zones, parts: ps, weight_g: ps.reduce((s, p) => s + p.weight_g, 0) };
  if (plate) r.plate = plate;
  return r;
}
const z = (from_mm, to_mm, contact, extra = {}) => ({ from_mm, to_mm, contact, half_thickness_mm: 2, contact_area: 45, pointed: false, soft: false, spikes: 0, pierce_pm: 1000, ...extra });
const ROWS = {
  dagger: row(280, 100, 1, [z(0, 280, "edged", { pointed: true })], [["pommel", -118, -100, 22, 22, "steel"], ["grip", -100, -8, 26, 20, "wood"], ["guard", -8, 0, 70, 8, "steel"], ["blade", 0, 280, 26, 3, "steel"]]),
  spear: row(1600, 800, 2, [z(0, 1300, "blunt"), z(1300, 1600, "piercing", { pointed: true })], [["shaft", -800, 1300, 28, 28, "wood"], ["head", 1300, 1600, 32, 5, "steel"]]),
  broadsword: row(900, 120, 1, [z(0, 900, "edged")], [["pommel", -150, -120, 28, 28, "steel"], ["grip", -120, -10, 30, 24, "wood"], ["guard", -10, 0, 160, 10, "steel"], ["blade", 0, 900, 38, 3, "steel"]]),
  mace: row(700, 120, 1, [z(0, 520, "blunt"), z(520, 700, "blunt")], [["haft", -160, 520, 26, 26, "wood"], ["head", 520, 700, 29, 29, "iron"]]),
  axe: row(600, 120, 1, [z(0, 520, "blunt"), z(520, 600, "edged")], [["haft", -120, 520, 30, 25, "wood"], ["head", 520, 600, 100, 9, "steel"]]),
  "round-shield": row(600, 0, 1, [z(0, 600, "blunt")], [["board", 0, 600, 459, 15, "wood"]], {
    outline: [[300, 0], [212, 212], [0, 300], [-212, 212], [-300, 0], [-212, -212], [0, -300], [212, -212]], half_thickness_mm: 7, hold: [-110, 0], face: "wood",
  }),
};
const ARMS = { throws: { dagger: "point", spear: "point", broadsword: "tumble", mace: "tumble", axe: "tumble", "round-shield": "flat" } };

test("the_speed_is_the_servers", () => {
  // (game/src/throw/tests.rs the_speeds_by_weapon_and_body, the default
  // body: whole mm/s as the server's integer rule gives them)
  const mm = (name, hands) => Math.round(Throw.fullSpeed(K, ROWS[name], hands) * 1000);
  assert.equal(mm("dagger", 1), 18793);
  assert.equal(mm("spear", 2), 13826);
  assert.equal(mm("broadsword", 1), 11030);
  assert.ok(Math.abs(mm("mace", 1) - 9900) < 100);
  // two hands push as two; a stronger arm, √ as fast; an arrow in the arm
  assert.ok(Throw.fullSpeed(K, ROWS.spear, 2) > Throw.fullSpeed(K, ROWS.spear, 1) * 1.4);
  assert.ok(Math.abs(Throw.fullSpeed(K, ROWS.dagger, 1, 2000) / Throw.fullSpeed(K, ROWS.dagger, 1) - Math.SQRT2) < 0.01);
  assert.ok(Throw.fullSpeed(K, ROWS.dagger, 1, 1000, 600) < Throw.fullSpeed(K, ROWS.dagger, 1));
  assert.equal(Throw.sharePm(K, 300), 500);
  assert.equal(Throw.sharePm(K, 6000), 1000);
  assert.equal(Throw.shapeOf(ARMS, "gloves"), null);
  assert.equal(Throw.shapeOf(ARMS, "dagger"), "point");
});

// A throw along −z from 1.5 m up at full speed, flown to `metres` level
// distance: its state and attitude there.
function flownTo(name, metres) {
  const r = ROWS[name], shape = ARMS.throws[name];
  const v = Throw.leaving([0, 0, -1], Throw.fullSpeed(K, r, r.hands), [0, 0, 0]);
  const f = Throw.start(r, shape, [0, 1.5, 0], v);
  const c = Throw.dragPerM(K, f.fig);
  let s = f.s, t = 0;
  const dt = 1 / 240;
  while (-s.p[2] < metres) { s = Bow.step(s, dt, c); t += dt; }
  return { f, s, t, at: Throw.attitude(f, t, s.v) };
}

test("a_tumbling_sword_arrives_the_same_way_at_the_same_distance_every_time", () => {
  for (const m of [2, 3, 4, 6, 8]) {
    const a = flownTo("broadsword", m), b = flownTo("broadsword", m);
    assert.deepEqual(a.at, b.at, `${m} m`);
    // it turns in the upright plane of the throw, its flat to the flight
    assert.ok(Math.abs(a.at.a[0]) < 1e-9 && Math.abs(a.at.e[0] - 1) < 1e-9, `${m} m: ${a.at.a}`);
  }
  // it leaves upright, turns forward, and turns once in its length's time
  const f = flownTo("broadsword", 0.01).f;
  assert.ok(Math.abs(f.spin - Throw.fullSpeed(K, ROWS.broadsword, 1) / (f.fig.hi - f.fig.lo)) < 1e-9);
  assert.ok(Throw.attitude(f, 0).a[1] > 0.999, "upright at the throw");
  const quarter = Throw.attitude(f, Math.PI / 2 / f.spin);
  assert.ok(quarter.a[2] < -0.999, "point forward a quarter turn on");
  // the attitude at each distance differs (it does turn)
  const angles = [2, 3, 4].map((m) => Math.atan2(flownTo("broadsword", m).at.a[1], -flownTo("broadsword", m).at.a[2]).toFixed(3));
  assert.equal(new Set(angles).size, 3, angles.join(" "));
});

test("a_point_first_thing_flies_point_first_and_a_flat_one_face_up", () => {
  const d = flownTo("dagger", 6), sp = Math.hypot(...d.s.v);
  for (let i = 0; i < 3; i++) assert.ok(Math.abs(d.at.a[i] - d.s.v[i] / sp) < 1e-9);
  assert.equal(Throw.variant(d.f, d.at, d.s.v), "point");
  const s = flownTo("round-shield", 4);
  // its face up: its model's z (x × a) is the throw's up
  const zf = [s.at.e[1] * s.at.a[2] - s.at.e[2] * s.at.a[1], s.at.e[2] * s.at.a[0] - s.at.e[0] * s.at.a[2], s.at.e[0] * s.at.a[1] - s.at.e[1] * s.at.a[0]];
  assert.ok(zf[1] > 0.999, `${zf}`);
  assert.equal(Throw.variant(s.f, s.at, s.s.v), "blunt");
});

test("what_leads_a_tumbling_thing", () => {
  const f = flownTo("broadsword", 0.01).f;
  const along = [0, 0, -1];
  // the broadsword has no point: tip first is still a blunt blow; flat, blunt
  assert.equal(Throw.variant(f, Throw.attitude(f, Math.PI / 2 / f.spin), along), "blunt");
  assert.equal(Throw.variant(f, Throw.attitude(f, 0), along), "blunt");
  // a pointed tumbling blade tip first: its point
  const pointed = Throw.start({ ...ROWS.broadsword, zones: [z(0, 900, "edged", { pointed: true })] }, "tumble", [0, 1.5, 0], [0, 0, -11]);
  assert.equal(Throw.variant(pointed, Throw.attitude(pointed, Math.PI / 2 / pointed.spin), along), "point");
  // the axe's bit leads its turn: upright, the bit is forward
  const axe = flownTo("axe", 0.01).f, up = Throw.attitude(axe, 0);
  assert.ok(up.e[2] < -0.999, `${up.e}`);
  assert.equal(Throw.variant(axe, up, along), "edge");
  // the mace: always a blow
  const mace = flownTo("mace", 3);
  assert.equal(Throw.variant(mace.f, mace.at, mace.s.v), "blunt");
});

test("the_blade_and_the_matrix_place_the_model", () => {
  const f = Throw.start(ROWS.broadsword, "tumble", [0, 1.5, 0], [0, 0, -11]);
  const at = Throw.attitude(f, 0), b = Throw.blade(f, [0, 1.5, 0], at);
  // the balance point is where the flight is, the blade its length long
  assert.ok(Math.abs(Math.hypot(...b.tip.map((c, i) => c - b.base[i])) - 0.9) < 1e-9);
  assert.ok(Math.abs(b.base[1] - (1.5 - f.fig.balance)) < 1e-9);
  const m = Throw.matrix(ROWS.broadsword, b, at.e, 0.02);
  // the model's +y along the blade, its x the edge, right-handed
  assert.ok(Math.abs(m[5] - 1) < 1e-9 && Math.abs(m[0] - 1) < 1e-9);
  const det = m[0] * (m[5] * m[10] - m[6] * m[9]) - m[4] * (m[1] * m[10] - m[2] * m[9]) + m[8] * (m[1] * m[6] - m[2] * m[5]);
  assert.ok(Math.abs(det - 1) < 1e-9);
  // its transform for the room, and back
  const p = Throw.pieceAt(m), q = p.slice(3).map((c) => c / 10000);
  assert.ok(Math.abs(Math.hypot(...q) - 1) < 1e-3);
  // (the base 285 mm under the balance point, half a cell in)
  assert.deepEqual(p.slice(0, 3), [10, 1225, 0]);
});

test("a_drag_by_size_and_mass", () => {
  const sword = Throw.figures(ROWS.broadsword, "tumble"), dagger = Throw.figures(ROWS.dagger, "point");
  assert.ok(Throw.dragPerM(K, sword) > Throw.dragPerM(K, dagger));
  // a sword keeps most of its level speed over 10 m, a dagger more
  const kept = (n, v) => -flownTo(n, 10).s.v[2] / v;
  const sw = kept("broadsword", 10.988), dg = kept("dagger", 18.589);
  assert.ok(sw > 0.8 && sw < 0.95 && dg > sw && dg < 1, `${sw} ${dg}`);
});

// (throwing, slice 3) The bow: end over end, both hands (the server's
// 20739 mm/s, game/src/throw/tests.rs), and whatever leads it is a blow:
// no point, no edged head.
test("the_bow_tumbles_from_both_hands_and_lands_a_blow", () => {
  const bow = row(750, 60, 2, [z(0, 750, "blunt")], [["lower limb", -810, -60, 30, 18, "wood"], ["handle", -60, 0, 32, 24, "wood"], ["upper limb", 0, 750, 30, 18, "wood"]]);
  assert.equal(Throw.shapeOf({ throws: { ...ARMS.throws, bow: "tumble" } }, "bow"), "tumble");
  assert.equal(Math.round(Throw.fullSpeed(K, bow, 2) * 1000), 20739);
  const f = Throw.start(bow, "tumble", [0, 1.5, 0], [0, 0, -20.6]);
  for (let t = 0; t < 0.6; t += 0.01) {
    const v = [0, -9.81 * t, -20.6], at = Throw.attitude(f, t, v);
    assert.equal(Throw.variant(f, at, v), "blunt");
  }
});
