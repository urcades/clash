import { test } from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

const { Belt, Mend, Net, Panel } = load(["belt.js", "mend.js", "net.js", "panel.js"]);

test("o_held_wraps_then_finishes_and_letting_go_stops", () => {
  const w = Belt.create(), ms = 2500;
  assert.equal(Belt.frame(w, { held: true, can: true, abandon: false, now: 0, ms }), "wrap 1");
  assert.equal(Belt.frame(w, { held: true, can: true, abandon: false, now: 1000, ms }), null);
  assert.equal(Belt.progress(w, 1250, ms), 0.5);
  assert.equal(Belt.frame(w, { held: true, can: true, abandon: false, now: 2500, ms }), "wrap-done 1");
  assert.equal(Belt.frame(w, { held: true, can: true, abandon: false, now: 2600, ms }), null, "a moment before the next");
  assert.equal(Belt.frame(w, { held: true, can: true, abandon: false, now: 3000, ms }), "wrap 1");
  assert.equal(Belt.frame(w, { held: false, can: true, abandon: false, now: 3100, ms }), "wrap-stop 1");
  assert.equal(Belt.frame(w, { held: true, can: true, abandon: true, now: 4000, ms }), null, "an attack held: no wrap");
  assert.equal(Belt.frame(w, { held: true, can: false, abandon: false, now: 4000, ms }), null, "nothing to wrap");
});

test("the_wrap_time_and_the_slow_walk", () => {
  assert.equal(Belt.wrapMs({}, 2), 2500);
  assert.equal(Belt.wrapMs({}, 1), 4000);
  assert.equal(Belt.wrapMs({ "bandage.wrap_ms": 3000000 }, 2), 3000);
  const m = Belt.moveInput({ fwd: 1, walk: false, boost: "KeyS", jump: true }, 2, 400);
  assert.deepEqual([m.walk, m.boost, m.jump, m.cap], [true, null, false, 0.8]);
});

test("belts_rolls_and_bands_are_read", () => {
  const h = Net.decode("holds\n1 1 1 broadsword\n1 belt 39 1\n1 belt 38 0\n2 belt 43 0\n");
  assert.deepEqual(h.belts.get(1), [{ item: 38, slot: 0 }, { item: 39, slot: 1 }]);
  assert.equal(h.holds.get("1:1").weapon, "broadsword");
  const w = Net.decode("wounds\n2 0 2 1 3 0 0 0 1000 5 1 0 9 30000 0 0 0 1\n").wounds.get("2:0");
  assert.equal(w.rolls, 1);
  assert.deepEqual(Belt.bands([w], 2), [{ part: 2, y: 3, red: true }]);
  assert.ok(Belt.canWrap([w], [{ item: 1, slot: 0 }], 2));
  assert.ok(!Belt.canWrap([w], [], 2), "no roll");
  assert.ok(!Belt.canWrap([{ ...w, core: true }], [{ item: 1, slot: 0 }], 2), "the heart");
  const b = Net.decode("blood\n1 1000 0 1400\n").blood.get(1);
  assert.equal(b.clotting, 1400);
  assert.equal(Belt.model().length, 15);
});

test("the_clone_backs_off_wraps_and_retries_after_a_blow", () => {
  const m = Mend.create(), knobs = { wrapUl: 20000, range: 3, retryMs: 2000 };
  const view = (dist) => ({ self: { pos: [0, 0, 0] }, other: { pos: [0, 0, dist] } });
  const ctx = (o = {}) => ({ wounds: [{ drain: 60000, artery: false, core: false }], rolls: 3, hands: 2, woozy: 0, wrapMs: 2500, struck: false, force: false, down: false, ...o });
  const d = { attack: { kind: "light" }, goal: [0, 1], mode: "fight" };
  let r = Mend.decide(m, view(1), d, ctx(), knobs, 0);
  assert.equal(r.decision.attack, null);
  assert.ok(r.decision.goal[1] < 0, "away from the player");
  assert.equal(r.line, null);
  r = Mend.decide(m, view(4), d, ctx(), knobs, 100);
  assert.equal(r.line, "wrap 2");
  assert.ok(r.wrapping);
  r = Mend.decide(m, view(4), d, ctx({ struck: true }), knobs, 500);
  assert.equal(r.line, "wrap-stop 2");
  r = Mend.decide(m, view(4), d, ctx(), knobs, 1000);
  assert.equal(r.decision, d, "it fights for retryMs");
  r = Mend.decide(m, view(4), d, ctx(), knobs, 2600);
  assert.equal(r.line, "wrap 2");
  r = Mend.decide(m, view(4), d, ctx(), knobs, 2600 + 2500);
  assert.equal(r.line, "wrap-done 2");
  // a small wound, the heart, no roll or no hand: it fights on
  for (const o of [{ wounds: [{ drain: 1000 }] }, { wounds: [{ drain: 900000, core: true }] }, { rolls: 0 }, { hands: 0 }]) {
    assert.equal(Mend.decide(Mend.create(), view(1), d, ctx(o), knobs, 0).decision, d, JSON.stringify(o));
  }
  // the menu's "wrap now": where it stands, at once
  assert.equal(Mend.decide(Mend.create(), view(1), d, ctx({ wounds: [{ drain: 1000 }], force: true }), knobs, 0).line, "wrap 2");
});

test("the_menu_lines_for_clotting_and_rolls", () => {
  assert.equal(Panel.clottingLine(2, "1300"), "clotting 2 1300");
  assert.equal(Panel.clottingLine(2, "9000"), "clotting 2 2000");
  assert.equal(Panel.clottingLine(2, "x"), null);
  assert.equal(Panel.rollsLine(1, 7), "rolls 1 5");
  assert.equal(Panel.CLONE_WRAP, "clone-wrap");
});

test("belt_rolls_draw_under_ids_no_other_body_uses", () => {
  // the racks drew their bar and gloves on the belts when these were 110..
  const { Rack, Pieces } = load(["rack.js", "pieces.js"]);
  const taken = new Set([1, 2, 100, 101, 102, 103, 104, 105, 106, 107, Rack.BAR, Rack.BAR2, Rack.BAR3, Rack.BAR4]);
  for (let p = 0; p < Rack.COUNT; p++) taken.add(Rack.bodyOf(p));
  for (const body of [1, 2]) {
    for (let slot = 0; slot < Belt.SLOTS; slot++) {
      const id = Belt.drawId(body, slot);
      assert.ok(!taken.has(id), `belt ${body}:${slot} as ${id}`);
      assert.ok(id < Pieces.FIRST_LOOSE);
      taken.add(id);
    }
  }
});
