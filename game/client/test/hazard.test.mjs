import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { load } from "./load.mjs";

// (hazards, slice 5) the clone in the living place: Hazard's costs on
// Nav's way, saving itself, its chances, on the arena's plan
load(["water.js", "fire.js", "mech.js", "movement.js", "nav.js", "hazard.js"]);
const { Place, Nav, Hazard, Water, Fire, Mech } = window;
const PLAN = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "../../models/place.txt"), "utf8");
const b = Place.build(Place.parse(PLAN));
Place.use(b);
const nav = Nav.build(b, { hull: 0.4, height: 1.8, step: 0.3, jump: 1.1 });
const K = Hazard.knobs({});
function fresh(over = {}) {
  const H = Hazard.make(b);
  Hazard.view(H, { water: Water.make(b), fire: Fire.make(), mech: Mech.make(b), now: 0, floats: true, wind: 1, k: K, ...over });
  return H;
}
const ctx = (H, me, you, over = {}) => ({ nav, me, yaw: 0, you, reach: 1, hull: 0.4, step: 0.3, height: 1.8, edge: { hand: "right" }, fighting: true, mode: "fight", dt: 1 / 60, maxDrop: 2.2, ...over });

test("its_knobs_are_thousandths_and_off_passes_the_decision_through", () => {
  assert.equal(K.spikes, 20);
  assert.equal(K.leaveSmoke, 0.2);
  assert.equal(K.chanceM, 8);
  assert.equal(K.chanceMs, 8000);
  const k = Hazard.knobs({ "clone.hazards": 0, "clone.spikes_cost": 5000, "clone.chance_mm": 3000000 });
  assert.equal(k.on, false);
  assert.equal(k.spikes, 5);
  assert.equal(k.chanceM, 3);
  const H = fresh(), dec = { goal: [1, 2] };
  assert.equal(Hazard.decide(Hazard.create(), H, dec, ctx(H, [6.4, -4.25, 5.6], [0, 0, -4]), k, 0).decision, dec);
});

test("the_place_dangers_by_their_matter_water_and_the_hung_things", () => {
  const H = fresh();
  assert.equal(Hazard.at(H, [-4.8, 0.1, 2.2]).kind, "spikes");
  assert.equal(Hazard.at(H, [6, -2.85, 4]).kind, "thinIce");
  assert.equal(Hazard.at(H, [-7, 0.03, -8.5]).kind, "ice");
  assert.equal(Hazard.at(H, [6, -5.3, 5.5]).kind, "deep");
  assert.equal(Hazard.at(H, [15, 0, 13]).kind, "under", "the floor under the chandelier");
  assert.equal(Hazard.danger(H, 0, 0, 0), 0, "the keep's floor");
  // (in plate it does not float: deep water is dearer)
  const S = fresh({ floats: false });
  assert.ok(Hazard.danger(S, 6, -5.3, 5.5) > Hazard.danger(H, 6, -5.3, 5.5));
});

test("its_way_goes_round_the_spikes_and_walking_straight_does_not_go_further_into_danger", () => {
  const H = fresh(), dz = Hazard.fn(H);
  const on = (w) => w.filter((p) => Hazard.danger(H, p.x, p.y, p.z) >= K.spikes).length;
  const plain = Nav.find(nav, [-4.8, 0, 0.3], [-4.8, 0, 5.6], 2.2, 20000);
  const round = Nav.find(nav, [-4.8, 0, 0.3], [-4.8, 0, 5.6], 2.2, 20000, dz);
  assert.ok(on(plain) > 0, "the plain way crosses them");
  assert.equal(on(round), 0);
  // (onto the cistern's ice from its dry west floor; off the gate's ice, out of it, it may)
  assert.equal(Nav.clear(b, [3.5, -2.8, 4], [5.5, -2.85, 4], {}), true);
  assert.equal(Nav.clear(b, [3.5, -2.8, 4], [5.5, -2.85, 4], { danger: dz }), false);
  assert.equal(Nav.clear(b, [-7, 0, -8.5], [-7, 0, -6.5], { danger: dz }), true);
  assert.equal(Hazard.fn(fresh({ k: Hazard.knobs({ "clone.hazards": 0 }) })), null, "off: no danger on its way");
});

test("afloat_in_the_cistern_it_swims_to_a_dry_bank_not_onto_the_ice", () => {
  const H = fresh();
  const bank = Hazard.bankOut(H, [6.4, -4.25, 5.6], -2.9, { hull: 0.4, step: 0.3, height: 1.8 });
  assert.ok(bank, "a bank");
  assert.equal(Hazard.danger(H, ...bank), 0);
  const r = Hazard.decide(Hazard.create(), H, { goal: [0, -4] }, ctx(H, [6.4, -4.25, 5.6], [0, 0, -4]), K, 0);
  assert.equal(r.kind, "water");
  assert.equal(r.decision.straight, true);
  assert.equal(r.decision.attack, null);
});

test("sinking_it_puts_down_what_it_holds", () => {
  const H = fresh({ floats: false });
  const r = Hazard.decide(Hazard.create(), H, { goal: [0, -4] }, ctx(H, [6.4, -5.3, 5.6], [0, 0, -4], { heavy: { hand: "right" } }), K, 0);
  assert.equal(r.kind, "water");
  assert.equal(r.drop, "right");
});

// (bodies, slice 5: nothing in hand sinks it, its plate does)
test("sinking_with_empty_hands_it_sheds_its_armour", () => {
  const H = fresh({ floats: false });
  const r = Hazard.decide(Hazard.create(), H, { goal: [0, -4] }, ctx(H, [6.4, -5.3, 5.6], [0, 0, -4], { shed: 2 }), K, 0);
  assert.equal(r.kind, "water");
  assert.equal(r.drop, null);
  assert.equal(r.shed, 2);
  const both = Hazard.decide(Hazard.create(), H, { goal: [0, -4] }, ctx(H, [6.4, -5.3, 5.6], [0, 0, -4], { shed: 2, heavy: { hand: "right" } }), K, 0);
  assert.equal(both.drop, "right", "what it holds goes first");
  assert.equal(both.shed, null);
});

test("aflame_it_goes_for_deep_water", () => {
  const H = fresh();
  const r = Hazard.decide(Hazard.create(), H, { goal: [2, 13] }, ctx(H, [5, 0, 17], [2, 0, 13], { aflame: true }), K, 0);
  assert.equal(r.kind, "fire");
  assert.ok(r.decision.goal[1] > 21 && r.decision.goal[1] < 24, "the race");
});

test("you_under_the_chandelier_it_goes_to_cut_its_rope_with_an_edge_only", () => {
  const H = fresh();
  const r = Hazard.decide(Hazard.create(), H, { goal: [15, 13] }, ctx(H, [12.2, 9, 13.4], [15, 0, 13]), K, 0);
  assert.equal(r.kind, "chance");
  assert.equal(r.say, "the rope over you");
  const blunt = Hazard.decide(Hazard.create(), H, { goal: [15, 13] }, ctx(H, [12.2, 9, 13.4], [15, 0, 13], { edge: null }), K, 0);
  assert.notEqual(blunt.kind, "chance");
  const off = Hazard.decide(Hazard.create(), H, { goal: [15, 13] }, ctx(H, [12.2, 9, 13.4], [15, 0, 13]), Hazard.knobs({ "clone.chance": 0 }), 0);
  assert.notEqual(off.kind, "chance");
});

test("you_under_the_portcullis_it_holds_e_at_its_lever_as_you_would", () => {
  const H = fresh(), M = H.v.mech;
  const st = Hazard.create();
  let me = [-5, 3.4, -11.6], used = null;
  for (let f = 0; f < 600 && used === null; f++) {
    const now = f * 1000 / 60;
    Hazard.view(H, { ...H.v, now });
    const r = Hazard.decide(st, H, { goal: [-7, -14.3] }, ctx(H, me, [-7, 0, -14.3], { offer: (p) => Mech.offer(M, p, now), maxDrop: 1.2 }), K, now);
    if (r.use !== null) used = r.use;
    else if (r.decision.goal) {
      // (walked straight there, at a walk)
      const g = r.decision.goal, dx = g[0] - me[0], dz = g[1] - me[2], d = Math.hypot(dx, dz), s = Math.min(d, 1.6 / 60);
      if (d > 1e-6) me = [me[0] + dx / d * s, Number.isFinite(r.decision.goalY) && d < 0.3 ? r.decision.goalY : me[1], me[2] + dz / d * s];
    }
  }
  assert.ok(used !== null, "it used the lever");
  assert.equal(b.plan.uses[used].action, "drop");
});

test("aflame_with_no_water_near_and_off_the_fire_it_lies_down_and_rolls", () => {
  // (the readout and bodies, slice 2: hazard's save step 3)
  const H = fresh(), k = Hazard.knobs({ "clone.douse_mm": 1000000 });
  const r = Hazard.decide(Hazard.create(), H, { goal: [2, 13], attack: { kind: "light" } }, ctx(H, [5, 0, 17], [2, 0, 13], { aflame: true }), k, 0);
  assert.equal(r.kind, "fire");
  assert.equal(r.decision.roll, true);
  assert.equal(r.decision.attack, null);
  assert.equal(r.say, "lies down and rolls, burning");
  // not burning: no roll asked
  const calm = Hazard.decide(Hazard.create(), H, { goal: [2, 13] }, ctx(H, [5, 0, 17], [2, 0, 13]), k, 0);
  assert.ok(!calm.decision.roll);
});
