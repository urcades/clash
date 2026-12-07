// The rack's third row (weapons, batch 2): the épée, the ice pick, the
// pickaxe, the glaive and the colossal sword (game/src/arms.rs, their rows
// copied here as the `arms` frame sends them): each one's swing family
// (Attack.style: the two new rules, the short point and the pick head),
// hung past the bow on each wall (Rack), taken from where the player stands.
import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

load(["movement.js", "mat.js", "rig.js", "ik.js", "motion.js", "attack.js", "cut.js", "voxels.js", "weapons.js", "rack.js", "input.js", "net.js", "live.js"]);
const { Weapons, Attack, Rack, Live } = window;

const zone = (from_mm, to_mm, contact, half_thickness_mm, contact_area, flags = {}) => ({
  from_mm, to_mm, contact, half_thickness_mm, contact_area, pointed: false, soft: false, spikes: 0, pierce_pm: 1000, ...flags,
});
const row = (grip_mm, length_mm, hands, speed_pm, zones) => ({
  grip_mm, contact: zones[0].contact, half_thickness_mm: zones[0].half_thickness_mm, contact_area: zones[0].contact_area,
  blade_mm: length_mm, length_mm, hands, speed_pm, zones, parts: [],
});
// (as game/src/arms.rs seeds them; parts left out)
const ROWS = {
  epee: row(110, 900, 1, 1000, [zone(0, 900, "edged", 1, 15, { pointed: true, pierce_pm: 400 })]),
  "ice-pick": row(100, 200, 1, 200, [zone(0, 200, "piercing", 3, 10, { pointed: true, pierce_pm: 250 })]),
  pickaxe: row(150, 900, 2, 250, [zone(0, 840, "blunt", 15, 1900), zone(840, 900, "piercing", 60, 200, { pointed: true, spikes: 1, pierce_pm: 300 })]),
  glaive: row(400, 1650, 2, 250, [zone(0, 1200, "blunt", 15, 1900), zone(1200, 1650, "edged", 2, 50, { pointed: true })]),
  "colossal-sword": row(450, 1700, 2, 1000, [zone(0, 1700, "edged", 4, 90)]),
};
const SPEAR = row(800, 1600, 2, 250, [zone(0, 1300, "blunt", 15, 2000), zone(1300, 1600, "piercing", 6, 1900, { pointed: true })]);

test("each third-row weapon swings as its shape says", () => {
  // the épée a blade (the rapier's kind); the ice pick a short point, the
  // dagger's stabs, not a one-handed spear; the pickaxe's head a pick's,
  // not a spear's point; the glaive and the colossal sword two-handed blades
  const want = { epee: "blade", "ice-pick": "dagger", pickaxe: "blade2", glaive: "blade2", "colossal-sword": "blade2" };
  for (const [id, w] of Object.entries(ROWS)) assert.equal(Attack.style(w), want[id], id);
  assert.equal(Attack.isShortPoint(ROWS["ice-pick"]), true);
  assert.equal(Attack.isPick(ROWS.pickaxe.zones[1]), true);
  // the spear is as before
  assert.equal(Attack.style(SPEAR), "spear");
  assert.equal(Attack.isPick(SPEAR.zones[1]), false);
  // held at the grip, not at the base as a spear is (the server's live::hand_mm)
  assert.equal(Live.handMm(ROWS.pickaxe), -150);
  assert.equal(Live.handMm(ROWS["ice-pick"]), -100);
  assert.equal(Live.handMm(SPEAR), 0);
});

test("the third row hangs past the bow on each wall", () => {
  const all = Rack.places(), spawn = Rack.SPAWN();
  assert.equal(Rack.THIRD_FIRST, 48);
  assert.deepEqual(Rack.THIRD_ROW, ["epee", "ice-pick", "pickaxe", "glaive", "colossal-sword"]);
  for (let q = 0; q < 5; q++) {
    const a = all[48 + q], b = all[53 + q];
    assert.equal(a.place, 48 + q);
    assert.deepEqual(spawn.get(48 + q), { item: 38 + q, weapon: Rack.THIRD_ROW[q] });
    assert.deepEqual(spawn.get(53 + q), { item: 43 + q, weapon: Rack.THIRD_ROW[q] });
    // the player's on its wall past the bow (−3.6 m), clear of the gate (−6 m); the clone's its mirror
    assert.ok(a.pos[0] < -3.6 - 0.5 && a.pos[0] > -6, `${a.pos[0]}`);
    assert.ok(Math.abs(b.pos[0] + a.pos[0]) < 1e-9 && Math.abs(b.pos[2] + a.pos[2]) < 1e-9);
    assert.equal(Rack.rackOf(48 + q), 0);
    assert.equal(Rack.rackOf(53 + q), 1);
    assert.equal(Rack.isFire(48 + q), false);
    assert.equal(Rack.bodyOf(48 + q), 180 + q);
    // each hangs off the floor and under the wall's top, inside its own place
    const w = Rack.THIRD_ROW[q], r = ROWS[w], V = 20, m = V / 1000;
    for (const p of [48 + q, 53 + q]) {
      const M = Rack.matrix(p, r, Attack.style(r), V), cells = Weapons.model(r, V, w);
      const ys = cells.map((c) => M[13] + M[5] * c.y * m), xs = cells.map((c) => M[12] + M[0] * c.x * m);
      assert.ok(Math.min(...ys) - m / 2 > 0.15, `${w}: off the floor (${Math.min(...ys).toFixed(2)})`);
      assert.ok(Math.max(...ys) + m / 2 < 3, `${w}: under the wall's top`);
      assert.ok(Math.max(...xs.map((x) => Math.abs(x - all[p].pos[0]))) < 0.25, `${w}: within its place`);
    }
  }
  // taken from in front of it
  for (const p of [48, 50, 52, 53, 57]) {
    const at = all[p].pos, mine = p < 53;
    const t = Rack.nearest([at[0], 0, at[2] + (mine ? 0.6 : -0.6)], mine ? 0 : Math.PI, spawn, []);
    assert.equal(t.place, p, `${p}`);
    assert.equal(Rack.line(t), `swap rack ${p}`);
  }
  // the third row's bars: about its middle, at its height
  const bar = Rack.barMatrix(20, new Float32Array(16), 0, 2), xs = Rack.bar(20, true).map((c) => c.x);
  assert.ok(Math.abs(bar[13] - (all[48].pos[1] - 0.02)) < 1e-6);
  assert.ok((Math.min(...xs) * 0.02 + bar[12]) <= all[48].pos[0] && ((Math.max(...xs) + 1) * 0.02 + bar[12]) >= all[52].pos[0]);
});

test("each third-row weapon has a look of its own", () => {
  const seen = new Set();
  for (const [id, w] of Object.entries(ROWS)) {
    const cells = Weapons.model(w, 20, id);
    assert.ok(cells.length > 15, id);
    assert.ok(Math.max(...cells.map((c) => c.y)) <= Math.floor(w.length_mm / 20), `${id}: never past its tip`);
    const key = JSON.stringify(cells.map((c) => [c.x, c.y, c.z]));
    assert.ok(!seen.has(key), id);
    seen.add(key);
  }
});
