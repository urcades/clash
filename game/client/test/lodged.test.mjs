// The bow, slice 3: arrows lodged in a body, in the browser (lodged.js),
// and the wounds frame's `plugged`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

const { Lodged, Belt, Mend, Net } = load(["lodged.js", "belt.js", "mend.js", "net.js"]);

const lodged = (body, part) => ({ kind: "lodged", body, part, cell: [0, 0, 0], dir: [0, 0, 1000] });
const arrows = (...list) => new Map(list.map((a, i) => [2097154 + i, a]));

test("e_held_pulls_one_arrow_a_hold", () => {
  const p = Lodged.create(), ms = 1500, drop = [1234.4, -56.6];
  assert.equal(Lodged.frame(p, { held: true, can: true, abandon: false, now: 0, ms, drop }), "pull 1");
  assert.equal(Lodged.frame(p, { held: true, can: true, abandon: false, now: 1000, ms, drop }), null);
  assert.equal(Lodged.progress(p, 750, ms), 0.5);
  assert.equal(Lodged.frame(p, { held: true, can: true, abandon: false, now: 1500, ms, drop }), "pull-done 1 1234 -57");
  // still held: no second pull until E is let go
  assert.equal(Lodged.frame(p, { held: true, can: true, abandon: false, now: 3000, ms, drop }), null);
  assert.equal(Lodged.progress(p, 3000, ms), null);
  assert.equal(Lodged.frame(p, { held: false, can: true, abandon: false, now: 3100, ms, drop }), null);
  assert.equal(Lodged.frame(p, { held: true, can: true, abandon: false, now: 3200, ms, drop }), "pull 1");
  assert.equal(Lodged.frame(p, { held: false, can: true, abandon: false, now: 3300, ms, drop }), "pull-stop 1");
  assert.equal(Lodged.frame(p, { held: true, can: true, abandon: true, now: 4000, ms, drop }), null, "an attack held: no pull");
  assert.equal(Lodged.frame(p, { held: true, can: true, abandon: false, now: 4100, ms, drop }), "pull 1");
  assert.equal(Lodged.frame(p, { held: true, can: true, abandon: true, now: 4200, ms, drop }), "pull-stop 1", "a block abandons it");
});

test("a_hand_does_not_reach_its_own_arm", () => {
  const both = { left: true, right: true }, left = { left: true, right: false };
  assert.equal(Lodged.pullable(arrows(), 1, both), false, "none in it");
  assert.equal(Lodged.pullable(arrows(lodged(2, 12)), 1, both), false, "the clone's");
  assert.equal(Lodged.pullable(arrows(lodged(1, 4)), 1, left), false, "the left arm, the left hand only");
  assert.equal(Lodged.pullable(arrows(lodged(1, 8)), 1, left), true, "the right arm, the left hand");
  assert.equal(Lodged.pullable(arrows(lodged(1, 2)), 1, left), true, "the torso, any hand");
  assert.equal(Lodged.pullable(arrows(lodged(1, 2)), 1, { left: false, right: false }), false, "no hand");
});

test("a_leg_limps_and_two_limp_half_again", () => {
  assert.equal(Lodged.legs(arrows(lodged(1, 2), lodged(1, 4)), 1), 0);
  assert.equal(Lodged.legs(arrows(lodged(1, 12), lodged(1, 12)), 1), 1, "one leg, twice");
  assert.equal(Lodged.legs(arrows(lodged(1, 12), lodged(1, 14), lodged(2, 14)), 1), 2);
  assert.equal(Lodged.limpCap(5, 0), null);
  assert.equal(Lodged.limpCap(5, 1, 600), 3);
  assert.equal(Lodged.limpCap(5, 2, 600), 1.5);
  const s = { fwd: 1, walk: false, boost: "KeyW", jump: true };
  assert.equal(Lodged.moveInput(s, 5, 0), s, "no arrow: as it was");
  assert.deepEqual(Lodged.moveInput(s, 5, 1, 600), { fwd: 1, walk: true, boost: null, jump: true, cap: 3 });
  assert.equal(Lodged.moveInput({ ...s, cap: 2 }, 5, 1, 600).cap, 2, "a lower cap stays");
});

test("an_arm_draws_no_bow_and_a_hand_names_its_side", () => {
  assert.equal(Lodged.armHindered(arrows(lodged(1, 9)), 1), true);
  assert.equal(Lodged.armHindered(arrows(lodged(1, 10)), 1), false, "a hand is not an arm");
  assert.deepEqual([6, 7, 10, 11, 5].map(Lodged.handOf), [0, 0, 1, 1, null]);
  assert.deepEqual([4, 5, 8, 9, 6].map(Lodged.armOf), [0, 0, 1, 1, null]);
});

test("a_snapped_head_keeps_no_nock", () => {
  assert.equal(Lodged.snapped(null), false);
  assert.equal(Lodged.snapped([{ y: 0 }, { y: 36 }]), false);
  assert.equal(Lodged.snapped([{ y: 30 }, { y: 36 }]), true);
});

test("a_plugged_wound_is_not_wrapped", () => {
  const msg = Net.decode("wounds\n2 0 2 0 2 4 0 0 1000 5 1 0 0 0 0 0 0 0 0 1\n2 1 4 0 2 4 0 0 1000 5 1 0 0 30000 0 0 0 0 0 0\n");
  const w = [...msg.wounds.values()];
  assert.deepEqual(w.map((x) => x.plugged), [true, false]);
  assert.equal(Belt.canWrap([w[0]], [{ item: 1, slot: 0 }], 2), false);
  assert.equal(Belt.canWrap(w, [{ item: 1, slot: 0 }], 2), true);
  const ctx = { wounds: [{ ...w[1], drain: 30000, artery: true, plugged: true }], rolls: 3, hands: 2, woozy: 0 };
  assert.equal(Mend.wants(ctx, { wrapUl: 20000 }), false, "the clone does not try to wrap a plugged wound");
  assert.equal(Mend.wants({ ...ctx, wounds: [{ ...ctx.wounds[0], plugged: false }] }, { wrapUl: 20000 }), true);
});

test("the_knobs_default_as_the_server", () => {
  assert.deepEqual(Lodged.knobs({}), { legPm: 600, armPm: 600, pullMs: 1500, walkPm: 400 });
  assert.equal(Lodged.knobs({ "lodged.pull_ms": 900000 }).pullMs, 900);
});

// (bodies, slice 5: the doll's hold on a chosen arrow)
test("a_picked_arrow_is_named_and_a_changed_pick_stops_the_pull", () => {
  const p = Lodged.create();
  assert.equal(Lodged.frame(p, { held: true, can: true, abandon: false, now: 0, ms: 100, drop: [1, 2], pick: 40 }), "pull 1 40");
  assert.equal(Lodged.frame(p, { held: true, can: true, abandon: false, now: 100, ms: 100, drop: [1, 2], pick: 40 }), "pull-done 1 1 2 40");
  const q = Lodged.create();
  Lodged.frame(q, { held: true, can: true, abandon: false, now: 0, ms: 100, drop: [0, 0], pick: 40 });
  assert.equal(Lodged.frame(q, { held: true, can: true, abandon: false, now: 10, ms: 100, drop: [0, 0], pick: 41 }), "pull-stop 1");
});

// (bodies, slice 5: the doll's hold on a chosen wound)
test("a_picked_wound_is_named_and_a_changed_pick_stops_the_wrap", () => {
  const w = Belt.create();
  assert.equal(Belt.frame(w, { held: true, can: true, abandon: false, now: 0, ms: 100, pick: 7 }), "wrap 1 7");
  assert.equal(Belt.frame(w, { held: true, can: true, abandon: false, now: 50, ms: 100, pick: 7 }), null);
  assert.equal(Belt.frame(w, { held: true, can: true, abandon: false, now: 100, ms: 100, pick: 7 }), "wrap-done 1 7");
  assert.equal(Belt.frame(w, { held: true, can: true, abandon: false, now: 600, ms: 100, pick: 7 }), "wrap 1 7");
  assert.equal(Belt.frame(w, { held: true, can: true, abandon: false, now: 650, ms: 100, pick: 9 }), "wrap-stop 1");
  const v = Belt.create();
  assert.equal(Belt.frame(v, { held: true, can: true, abandon: false, now: 0, ms: 100 }), "wrap 1", "no pick: the server's");
});
