import { test } from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

const { Stage, Blood, Panel, Mortal } = load(["stage.js", "blood.js", "panel.js", "mortal.js"]);

test("stages_cross_their_lines", () => {
  const k = Stage.DEFAULTS;
  assert.equal(Stage.of(1000, k), Stage.FINE);
  assert.equal(Stage.of(600, k), Stage.FINE);
  assert.equal(Stage.of(599, k), Stage.WOOZY);
  assert.equal(Stage.of(250, k), Stage.FAINT);
  assert.equal(Stage.of(100, k, true), Stage.FINE); // the undead are never woozy
  assert.equal(Stage.depth(600, k), 0);
  assert.equal(Stage.depth(250, k), 1);
  assert.ok(Stage.depth(420, k) > 0.4 && Stage.depth(420, k) < 0.6);
});

test("pallor_grows_with_blood_lost", () => {
  assert.equal(Stage.pallor(1000), 0);
  assert.ok(Stage.pallor(500) > 0 && Stage.pallor(500) < Stage.pallor(100));
});

test("a_woozy_body_walks_slower_and_cannot_run_or_dash", () => {
  const s = { fwd: 1, side: 0, walk: false, boost: "KeyS", jump: true };
  assert.equal(Stage.moveInput(s, 0, 2), s); // fine: as it was
  const w = Stage.moveInput(s, 1, 2);
  assert.equal(w.walk, true);
  assert.equal(w.boost, null);
  assert.equal(w.jump, false);
  assert.ok(w.cap < 2 && w.cap > 0.5);
  assert.ok(Stage.lungs(1000, 1) < Stage.lungs(1000, 0.5) && Stage.lungs(1000, 0) === 1000);
  assert.equal(Stage.vignette(0), null);
  assert.ok(Stage.vignette(1).dark > Stage.vignette(0.2).dark);
  assert.equal(Stage.sway(1, 0).roll, 0);
});

test("drops_follow_the_real_drain", () => {
  const K = Blood.knobs();
  const w = (o) => ({ body: 2, seq: 0, part: 4, cell: [0, 0, 0], out: [0, 0, 1000], size: 10, cls: 1, severed: false, atMs: 1, ...o });
  assert.equal(Blood.rate(w({ drain: 0 }), Infinity, false, K), 0); // closed: no drip
  assert.equal(Blood.rate(w({ drain: 300000, inner: true }), 1000, false, K), 0); // inner: no drops
  const slash = Blood.rate(w({ drain: 30000 }), Infinity, false, K);
  const artery = Blood.rate(w({ drain: 300000 }), Infinity, false, K);
  assert.ok(slash > 0 && artery > slash);
  // an old wound bleeds by its drain, not faded
  assert.equal(Blood.rate(w({ drain: 30000 }), 600000, false, K), slash);
});

test("the_menu_sends_undead_and_the_blood_aid", () => {
  assert.equal(Panel.undeadLine(2, true), "undead 2 1");
  assert.equal(Panel.undeadLine(1, false), "undead 1 0");
  assert.deepEqual(Panel.BLOOD_AIDS.map(([, pm]) => pm), [1000, 610, 420, 260, 240]);
});

test("bled_out_and_cut_in_half_are_worded", () => {
  assert.equal(Mortal.cause({ cause: "bled", weapon: "spear", part: 12, inner: false }), "Bled out from a spear wound to the leg");
  assert.equal(Mortal.cause({ cause: "bled", weapon: "mace", part: 5, inner: true }), "Bled out from a mace blow to the forearm");
  assert.equal(Mortal.cause({ cause: "bled", weapon: "-", part: null }), "Bled out");
  assert.equal(Mortal.cause({ cause: "halved", weapon: "broadsword" }), "Cut in half by a sword");
});

test("the_menu_pins_a_kind_on_a_body", () => {
  assert.equal(Panel.kindLine(2, 2), "kind 2 2");
  assert.equal(Panel.kindLine(1, 0), "kind 1 0");
});
