// The rack on the wall and hold-E to swap (Rack), with what it leans on:
// KeyE in Input, a weapon put down at the player's feet (Pieces), and a
// weapon's stains kept per weapon type (Paint).
import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

load(["movement.js", "mat.js", "rig.js", "ik.js", "motion.js", "attack.js", "voxels.js", "weapons.js", "rack.js", "input.js", "net.js", "pieces.js", "paint.js"]);
const { Rack, Input, Net, Pieces, Paint, Weapons } = window;

// (the server's spawn rack: nine places from stage 3D-3b, the round
// shield's place 6 empty while the clone holds it, the kite on place 7, the
// buckler on place 8)
const SPAWN_RACK = "rack\n0 - -\n1 3 mace\n2 4 morning-star\n3 5 spear\n4 6 dagger\n5 7 gloves\n6 - -\n7 9 kite-shield\n8 10 buckler\n9 11 broadsword\n10 12 mace\n11 13 morning-star\n12 14 spear\n13 15 dagger\n14 16 gloves\n15 17 round-shield\n16 18 kite-shield\n17 19 buckler\n18 20 scimitar\n19 21 falchion\n20 22 machete\n21 23 katana\n22 24 rapier\n23 25 zweihander\n24 26 executioners-sword\n25 27 sledgehammer\n26 28 axe\n27 29 scimitar\n28 30 falchion\n29 31 machete\n30 32 katana\n31 33 rapier\n32 34 zweihander\n33 35 executioners-sword\n34 36 sledgehammer\n35 37 axe\n36 2097152 bow\n37 2097153 bow\n38 4194304 torch\n39 4194305 torch\n40 4194306 torch\n41 4194307 torch\n42 4194308 oil-pot\n43 4194309 oil-pot\n44 4194310 oil-pot\n45 4194311 oil-pot\n46 4194312 oil-pot\n47 4194313 oil-pot\n48 38 epee\n49 39 ice-pick\n50 40 pickaxe\n51 41 glaive\n52 42 colossal-sword\n53 43 epee\n54 44 ice-pick\n55 45 pickaxe\n56 46 glaive\n57 47 colossal-sword\n58 8388608 pistol\n59 8388609 pistol\n60 8388700 revolver\n61 8388701 revolver\n62 8388750 rifle\n63 8388751 rifle\n64 2097174 longbow\n65 2097175 longbow\n66 2097196 crossbow\n67 2097197 crossbow\n68 16777216 throwing-knife\n69 16777217 throwing-knife\n70 16777218 throwing-knife\n71 16777219 throwing-knife\n72 16777220 throwing-knife\n73 16777221 throwing-knife\n74 16777222 javelin\n75 16777223 javelin\n76 16777224 javelin\n77 16777225 javelin\n78 16777226 javelin\n79 16777227 javelin\n";
// (stage 3E-5: the clone's rack, places 9..17, as the shown list has it)
const CLONE_SHOWN = ["broadsword", "mace", "morning-star", "spear", "dagger", "gloves", "round-shield", "kite-shield", "buckler"].map((weapon, i) => ({ place: 9 + i, body: 120 + i, weapon }));
// (the second row: the player's places 18..26, bodies 132..140, then the clone's 27..35, bodies 141..149)
const SECOND = ["scimitar", "falchion", "machete", "katana", "rapier", "zweihander", "executioners-sword", "sledgehammer", "axe"];
// (the bow, ranged slice 1: then the bows, places 36 and 37, bodies 150 and 151)
// (hazards, slice 3: then the sconces' torches and the shelves' oil pots, places 38..47, bodies 170..179)
const FIRE_SHOWN = Array.from({ length: 10 }, (_, i) => ({ place: 38 + i, body: 170 + i, weapon: i < 4 ? "torch" : "oil-pot" }));
// (weapons, batch 2: then the third row, places 48..57, bodies 180..189)
const THIRD = ["epee", "ice-pick", "pickaxe", "glaive", "colossal-sword"];
const THIRD_SHOWN = [...THIRD, ...THIRD].map((weapon, i) => ({ place: 48 + i, body: 180 + i, weapon }));
// (firearms, slice 1: then the guns, places 58 and 59, bodies 192 and 193)
const GUN_SHOWN = [{ place: 58, body: 192, weapon: "pistol" }, { place: 59, body: 193, weapon: "pistol" }, { place: 60, body: 194, weapon: "revolver" }, { place: 61, body: 195, weapon: "revolver" }, { place: 62, body: 196, weapon: "rifle" }, { place: 63, body: 197, weapon: "rifle" }, { place: 64, body: 198, weapon: "longbow" }, { place: 65, body: 199, weapon: "longbow" }, { place: 66, body: 200, weapon: "crossbow" }, { place: 67, body: 201, weapon: "crossbow" }, { place: 68, body: 202, weapon: "throwing-knife" }, { place: 69, body: 203, weapon: "throwing-knife" }, { place: 70, body: 204, weapon: "throwing-knife" }, { place: 71, body: 205, weapon: "throwing-knife" }, { place: 72, body: 206, weapon: "throwing-knife" }, { place: 73, body: 207, weapon: "throwing-knife" }, { place: 74, body: 208, weapon: "javelin" }, { place: 75, body: 209, weapon: "javelin" }, { place: 76, body: 210, weapon: "javelin" }, { place: 77, body: 211, weapon: "javelin" }, { place: 78, body: 212, weapon: "javelin" }, { place: 79, body: 213, weapon: "javelin" }];
const SECOND_SHOWN = [...[...SECOND, ...SECOND].map((weapon, i) => ({ place: 18 + i, body: 132 + i, weapon })), { place: 36, body: 150, weapon: "bow" }, { place: 37, body: 151, weapon: "bow" }, ...FIRE_SHOWN, ...THIRD_SHOWN, ...GUN_SHOWN];
const decode = (text) => Net.decode(text);
// The player standing `back` metres out from place `p`, facing it (or
// turned `turn` radians away).
const PLACES = Rack.places().slice(0, 9); // (the player's rack; the clone's is places 9..17: stage 3E-5)
function standAt(p, back, turn = 0) {
  const at = PLACES[p].pos;
  return { pos: [at[0], 0, at[2] + back], yaw: 0 + turn }; // yaw 0 faces −z: the wall
}

test("the_rack_hangs_on_the_wall_behind_the_spawn", () => {
  assert.equal(PLACES.length, 9);
  for (const [i, p] of PLACES.entries()) {
    assert.equal(p.place, i);
    assert.equal(p.pos[1], 1.2);
    assert.ok(p.pos[2] < -11.8 && p.pos[2] > -12, "on the −z wall, behind the player's spawn at z = −4 facing +z");
    if (i) assert.ok(Math.abs(p.pos[0] - PLACES[i - 1].pos[0] - 0.6) < 1e-9, "0.6 m apart");
  }
  assert.ok(Math.abs(PLACES[0].pos[0] + PLACES[8].pos[0]) < 1e-9, "centred");
  // out of the walk's way: the player's hull keeps 0.4 m from the wall (main.js LIMIT 11.6)
  assert.ok(PLACES[0].pos[2] < -11.6);
});

test("nearest_needs_range_and_facing", () => {
  const rack = decode(SPAWN_RACK).places;
  const near = standAt(1, 0.6);
  const t0 = Rack.nearest(near.pos, near.yaw, rack, []);
  assert.deepEqual({ ...t0, d: undefined }, { kind: "rack", place: 1, item: 3, weapon: "mace", d: undefined });
  assert.ok(Math.abs(t0.d - 0.6) < 1e-9);
  // too far
  const far = standAt(1, 1.7);
  assert.equal(Rack.nearest(far.pos, far.yaw, rack, []), null);
  // in range but turned away (60°), and facing within 50°
  assert.equal(Rack.nearest(near.pos, near.yaw + (60 * Math.PI) / 180, rack, []), null);
  const turned = Rack.nearest(near.pos, near.yaw + (40 * Math.PI) / 180, rack, []);
  assert.ok(turned && turned.kind === "rack");
  // an empty place is never a target: in front of place 0 the nearest filled one
  const zero = standAt(0, 0.5);
  const t = Rack.nearest(zero.pos, zero.yaw, rack, []);
  assert.ok(!t || t.place !== 0);
  // between two places, the nearer
  const between = { pos: [PLACES[2].pos[0] + 0.2, 0, PLACES[2].pos[2] + 0.5], yaw: 0 };
  assert.equal(Rack.nearest(between.pos, between.yaw, rack, []).place, 2);
  // with the back to the rack (the spawn's facing) nothing
  assert.equal(Rack.nearest(near.pos, Math.PI, rack, []), null);
  // nothing told: nothing to take
  assert.equal(Rack.nearest(near.pos, near.yaw, null, []), null);
});

test("a_floor_item_can_be_the_target", () => {
  const items = [{ id: 1000, weapon: "broadsword", pos: [1, 0.05, 2] }];
  // within 1.2 m, whichever way the player faces
  const f = Rack.nearest([1.5, 0, 2.8], 2.1, null, items);
  assert.deepEqual({ ...f, d: undefined }, { kind: "floor", id: 1000, weapon: "broadsword", d: undefined });
  assert.ok(Math.abs(f.d - Math.hypot(0.5, 0.8)) < 1e-9);
  assert.equal(Rack.nearest([1, 0, 3.3], 0, null, items), null);
  // facing a filled place, a floor item wins only when it is within 0.6 m
  // and faced too (to the side, the faced place wins)
  const rack = decode(SPAWN_RACK).places, at = standAt(1, 0.8);
  const close = [{ id: 1001, weapon: "broadsword", pos: [at.pos[0] + 0.3, 0, at.pos[2]] }];
  assert.equal(Rack.nearest(at.pos, at.yaw, rack, close).kind, "rack");
  const ahead = [{ id: 1001, weapon: "broadsword", pos: [at.pos[0], 0, at.pos[2] - 0.3] }];
  assert.equal(Rack.nearest(at.pos, at.yaw, rack, ahead).kind, "floor");
  const farther = [{ id: 1001, weapon: "broadsword", pos: [at.pos[0] + 1.1, 0, at.pos[2]] }];
  assert.equal(Rack.nearest(at.pos, at.yaw, rack, farther).kind, "rack");
  assert.equal(Rack.line({ kind: "floor", id: 1001 }), "swap floor 1001");
  assert.equal(Rack.line({ kind: "rack", place: 3 }), "swap rack 3");
});

test("the_players_swap_line_is_unchanged", () => {
  for (const body of [undefined, 1]) {
    assert.equal(Rack.line({ kind: "floor", id: 1001 }, body), "swap floor 1001");
    assert.equal(Rack.line({ kind: "rack", place: 3 }, body), "swap rack 3");
  }
});

test("the_swap_line_names_the_clone", () => {
  assert.equal(Rack.line({ kind: "floor", id: 1001 }, 2), "swap 2 floor 1001");
  assert.equal(Rack.line({ kind: "rack", place: 4 }, 2), "swap 2 rack 4");
});

test("hold_fires_once_after_half_a_second_and_resets_on_release", () => {
  const h = Rack.holdState();
  let fired = 0, t = 0;
  for (; t < 0.49; t += 1 / 60) if (Rack.hold(h, true, 1 / 60)) fired++;
  assert.equal(fired, 0, "not before half a second");
  assert.ok(Rack.progress(h) > 0.9);
  for (let i = 0; i < 6; i++) if (Rack.hold(h, true, 1 / 60)) fired++;
  assert.equal(fired, 1, "fires at half a second");
  // held on: never again until E is let go
  for (let i = 0; i < 120; i++) if (Rack.hold(h, true, 1 / 60)) fired++;
  assert.equal(fired, 1);
  // let go part way: starts over
  Rack.hold(h, false, 1 / 60);
  assert.equal(Rack.progress(h), 0);
  for (let i = 0; i < 20; i++) Rack.hold(h, true, 1 / 60);
  Rack.hold(h, false, 1 / 60);
  for (let i = 0; i < 20; i++) if (Rack.hold(h, true, 1 / 60)) fired++;
  assert.equal(fired, 1, "two short holds are not one long one");
  for (let i = 0; i < 20; i++) if (Rack.hold(h, true, 1 / 60)) fired++;
  assert.equal(fired, 2);
  // a long stalled frame counts only so much
  const s = Rack.holdState();
  assert.equal(Rack.hold(s, true, 5), false);
});

test("no_swap_during_a_swing_or_with_the_panel_open", () => {
  assert.equal(Rack.allowed(false, false, true), true);
  assert.equal(Rack.allowed(true, false, true), false, "the panel open");
  assert.equal(Rack.allowed(false, true, true), false, "a swing or a charge running");
  assert.equal(Rack.allowed(false, false, false), false, "the socket closed");
  // not allowed: the hold does not run (and starts over)
  const h = Rack.holdState();
  for (let i = 0; i < 20; i++) Rack.hold(h, true, 1 / 60, true);
  assert.ok(Rack.progress(h) > 0.5);
  let fired = false;
  for (let i = 0; i < 60; i++) fired = Rack.hold(h, true, 1 / 60, false) || fired;
  assert.equal(fired, false);
  assert.equal(Rack.progress(h), 0);
  // allowed again while still held: a fresh half second
  let n = 0;
  for (let i = 0; i < 29; i++) if (Rack.hold(h, true, 1 / 60, true)) n++;
  assert.equal(n, 0);
  for (let i = 0; i < 3; i++) if (Rack.hold(h, true, 1 / 60, true)) n++;
  assert.equal(n, 1);
});

test("the_hint_names_the_weapon", () => {
  const names = { broadsword: "broadsword", mace: "mace", "morning-star": "morning star", spear: "spear", dagger: "dagger", gloves: "gloves" };
  for (const [weapon, said] of Object.entries(names)) {
    assert.equal(Rack.hint({ kind: "rack", place: 1, weapon }, null), `hold E, or E + click for a hand: take the ${said}`);
  }
  assert.equal(Rack.hint({ kind: "floor", id: 1000, weapon: "broadsword" }, { id: 7, weapon: "gloves", hands: 2 }), "hold E, or E + click for a hand: take the broadsword");
  assert.equal(Rack.hint(null, null), null);
});

test("the_rack_draws_what_the_frame_says", () => {
  const spawn = decode(SPAWN_RACK).places;
  assert.deepEqual(Rack.shown(spawn), [
    { place: 1, body: 112, weapon: "mace" }, { place: 2, body: 113, weapon: "morning-star" }, { place: 3, body: 114, weapon: "spear" },
    { place: 4, body: 115, weapon: "dagger" }, { place: 5, body: 116, weapon: "gloves" }, { place: 7, body: 118, weapon: "kite-shield" },
    { place: 8, body: 119, weapon: "buckler" }, ...CLONE_SHOWN, ...SECOND_SHOWN,
  ]);
  assert.deepEqual([...Rack.SPAWN()], [...spawn], "the spawn rack as the server sends it");
  assert.deepEqual(Rack.shown(decode("rack\n0 - -\n1 - -\n2 - -\n3 - -\n4 - -\n5 - -\n").places), []);
  // models: a blade hangs point down under the bar, the spear stands, the gloves hang as a pair
  const sword = { grip_mm: 120, length_mm: 900 }, spear = { grip_mm: 600, length_mm: 2400 };
  const blade = Rack.matrix(0, sword, "blade", 20);
  assert.equal(blade[5], -1, "point down");
  assert.ok(blade[13] < 1.2 && blade[13] > 1.1);
  assert.ok(Math.abs(blade[12] - PLACES[0].pos[0]) < 1e-6 && Math.abs(blade[14] - PLACES[0].pos[2]) < 1e-6);
  const upright = Rack.matrix(3, spear, "spear", 20);
  assert.equal(upright[5], 1, "the spear upright");
  assert.ok(Math.abs(upright[13] - 0.62) < 1e-6, "on its butt: the grip above the floor");
  assert.ok(Rack.gloves(20).length > 0 && Rack.gloves(20).every((c) => c.y < 0 && c.rgb));
  const bar = Rack.bar(20);
  assert.ok(bar.length > 0 && bar.every((c) => c.rgb));
  const xs = bar.map((c) => c.x * 0.02);
  assert.ok(Math.min(...xs) <= PLACES[0].pos[0] && Math.max(...xs) >= PLACES[8].pos[0], "the bar spans every place");
});

test("a_swap_gives_up_to_its_own_place_in_the_picture", () => {
  // task 6's frames after sword → mace, then mace → spear
  let holds = decode("holds\n1 1 1 broadsword\n2 1 2 broadsword\n").holds, rack = decode(SPAWN_RACK).places;
  holds = decode("holds\n1 1 3 mace\n2 1 2 broadsword\n").holds;
  rack = decode("rack\n0 1 broadsword\n1 - -\n2 4 morning-star\n3 5 spear\n4 6 dagger\n5 7 gloves\n").places;
  assert.deepEqual(Weapons.held(holds, 1), { id: 3, weapon: "mace", hands: 1, hand: "right" });
  const shown = Rack.shown(rack);
  assert.deepEqual(shown.find((s) => s.place === 0), { place: 0, body: 111, weapon: "broadsword" }, "the sword on its own place 0");
  assert.equal(shown.find((s) => s.place === 1), undefined, "the mace's place empty");
  assert.deepEqual(Weapons.held(holds, 2), { id: 2, weapon: "broadsword", hands: 1, hand: "right" }, "the clone keeps its sword");
  // facing the mace's place, now empty: nothing to take there
  const at = standAt(1, 0.4);
  const t = Rack.nearest(at.pos, at.yaw, rack, []);
  assert.ok(!t || t.place !== 1);
  // the spear in both hands; the mace home again
  holds = decode("holds\n1 0 5 spear\n1 1 5 spear\n2 1 2 broadsword\n").holds;
  rack = decode("rack\n0 1 broadsword\n1 3 mace\n2 4 morning-star\n3 - -\n4 6 dagger\n5 7 gloves\n").places;
  assert.deepEqual(Weapons.held(holds, 1), { id: 5, weapon: "spear", hands: 2, hand: "right" });
  assert.deepEqual(Rack.shown(rack).map((s) => s.weapon), ["broadsword", "mace", "morning-star", "dagger", "gloves"]);
  // the gloves worn: both hands, nothing in the hand drawn
  holds = decode("holds\n1 0 7 gloves\n1 1 7 gloves\n2 1 2 broadsword\n").holds;
  assert.deepEqual(Weapons.held(holds, 1), { id: 7, weapon: "gloves", hands: 2, hand: "right" });
  const GLOVES = { contact: "blunt", grip_mm: 0, length_mm: 110, half_thickness_mm: 40, contact_area: 80, zones: [{ from_mm: 0, to_mm: 110, contact: "blunt", half_thickness_mm: 40, contact_area: 80, soft: true }] };
  assert.equal(Weapons.style(GLOVES), "fists");
  assert.deepEqual(Weapons.model(GLOVES, 20), []);
});

test("a_homeless_weapon_lands_at_the_players_feet", () => {
  const state = Pieces.create();
  Pieces.sync(state, decode("pieces\n").pieces, 0); // connected
  // a swap gave up the clone's old sword: a new item body from the player (origin 1)
  Pieces.sync(state, decode("pieces\n1001 2 1 5000 broadsword 0 0 0 0 0 0 0 10000 0 0 0 0 0 0 0\n").pieces, 100);
  const swordAt = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 5, 1, 5, 1]); // the clone's sword, far away
  const feet = [0.3, 0, -10.5];
  Pieces.placeItems(state, swordAt, [0, 0, 4], feet);
  const rec = state.pieces.get(1001);
  assert.ok(rec.placed && rec.go, "placed, and falls at once (no cut to wait for)");
  assert.deepEqual(rec.at.slice(0, 3), [0.3, 0.5, -10.5], "half a metre over the feet");
  // and it falls there
  Pieces.setShape(rec, Float32Array.from([0, 0, 0, 0, 0.5, 0, 0, 0.9, 0]), 0.01);
  for (let i = 0; i < 300; i++) Pieces.step(state, 1 / 60, { gravity: 20, now: 200 + i * 16 });
  assert.ok(Math.hypot(rec.at[0] - 0.3, rec.at[2] + 10.5) < 1, `near the feet: ${rec.at.slice(0, 3)}`);
  assert.ok(rec.sim && rec.sim.c[1] < 0.3, "on the floor");
  // the clone's dropped sword (origin 2) still starts in the clone's hand
  Pieces.sync(state, decode("pieces\n1001 2 1 5000 broadsword 0 0 0 0 0 0 0 10000 0 0 0 0 0 0 0\n1002 2 2 6000 broadsword 0 0 0 0 0 0 0 10000 0 0 0 0 0 0 0\n").pieces, 300);
  Pieces.placeItems(state, swordAt, [0, 0, 4], feet);
  assert.deepEqual(state.pieces.get(1002).at.slice(0, 3), [5, 1, 5]);
});

test("key_e_is_a_held_key_and_releaseAll_clears_it", () => {
  const i = Input.create();
  Input.keyDown(i, "KeyE", 0, false, false);
  assert.ok(i.held.has("KeyE"));
  assert.deepEqual(Input.sample(i), { yaw: 0, pitch: 0, fwd: 0, side: 0, jump: false, boost: null, walk: true }, "it moves nothing");
  assert.equal(Input.takeAttack(i), null);
  assert.equal(Input.takeReload(i), false);
  assert.equal(i.third, false);
  Input.keyUp(i, "KeyE", 10);
  assert.ok(!i.held.has("KeyE"));
  Input.keyDown(i, "KeyE", 20, false, false);
  Input.releaseAll(i);
  assert.ok(!i.held.has("KeyE"));
  // a repeat while held changes nothing
  Input.keyDown(i, "KeyE", 30, false, false);
  Input.keyDown(i, "KeyE", 40, true, false);
  assert.ok(i.held.has("KeyE"));
  // with Ctrl, Meta or Alt held it is the browser's, not a swap
  const j = Input.create();
  Input.keyDown(j, "KeyE", 0, false, true);
  assert.ok(!j.held.has("KeyE"));
});

test("paint_stays_with_the_weapon_type", () => {
  const p = Paint.create({ seed: 3 });
  const keys = [Paint.key(0, -1, 10, 0), Paint.key(0, 0, 11, 0)];
  Paint.paintBlade(p, keys);
  assert.equal(Paint.bodyLevel(p, Paint.BLADE, keys[0]), 3);
  // the sword goes back on the rack, the mace in the hand: the hand is clean
  Paint.swapBlade(p, "broadsword", "mace");
  assert.equal(Paint.bodyPaint(p, Paint.BLADE).size, 0);
  // the sword on the rack wears its stains
  Paint.wearWeapon(p, 111, "broadsword");
  assert.equal(Paint.bodyLevel(p, 111, keys[1]), 3);
  Paint.wearWeapon(p, 112, "mace");
  assert.equal(Paint.bodyPaint(p, 112).size, 0);
  // bloody the mace, then take the sword again: its stains come back to the hand
  Paint.paintBlade(p, [Paint.key(0, 0, 30, 0)], 2);
  Paint.swapBlade(p, "mace", "broadsword");
  assert.deepEqual([...Paint.bodyPaint(p, Paint.BLADE).keys()].sort(), [...keys].sort());
  Paint.wearWeapon(p, 112, "mace");
  assert.equal(Paint.bodyLevel(p, 112, Paint.key(0, 0, 30, 0)), 2, "the mace keeps its own");
  // never sent
  assert.equal(Paint.line(Paint.step(p, 0.1, new Map(), true)), null);
  // a reset forgets them all
  Paint.clear(p);
  Paint.swapBlade(p, "broadsword", "mace");
  Paint.swapBlade(p, "mace", "broadsword");
  assert.equal(Paint.bodyPaint(p, Paint.BLADE).size, 0);
});

test("reset_clears_rack_and_hold", () => {
  // R puts back at once what Rack.afterReset says (main.js assigns it): the
  // rack as the server spawns it (its frame follows only if it changed), no
  // hold, no refused swap shown
  const back = Rack.afterReset();
  assert.deepEqual([...back.rack], [...decode(SPAWN_RACK).places]);
  assert.deepEqual(back.hold, Rack.holdState());
  assert.equal(back.error, null);
  // after swaps the picture is back at the start
  let rack = decode("rack\n0 1 broadsword\n1 - -\n2 4 morning-star\n3 5 spear\n4 6 dagger\n5 7 gloves\n").places;
  const h = Rack.holdState();
  for (let i = 0; i < 40; i++) Rack.hold(h, true, 1 / 60, true, "rack:1");
  assert.ok(h.fired);
  ({ rack } = Rack.afterReset());
  Object.assign(h, Rack.afterReset().hold);
  assert.deepEqual(Rack.shown(rack).map((x) => x.weapon), ["mace", "morning-star", "spear", "dagger", "gloves", "kite-shield", "buckler", ...CLONE_SHOWN.map((x) => x.weapon), ...SECOND_SHOWN.map((x) => x.weapon)]);
  assert.deepEqual(h, Rack.holdState());
  // each call a fresh map: changing one does not change the next
  back.rack.set(1, null);
  assert.ok(Rack.afterReset().rack.get(1));
  Rack.clearHold(h);
  assert.deepEqual(h, Rack.holdState());
});

test("frames_in_any_order_never_draw_a_weapon_twice", () => {
  // task 6's frames after sword → mace, then the mace → the spear: the
  // `holds` and `rack` frames applied in either order, and one of them a
  // moment late
  const steps = [
    ["holds\n1 1 3 mace\n2 1 2 broadsword\n", "rack\n0 1 broadsword\n1 - -\n2 4 morning-star\n3 5 spear\n4 6 dagger\n5 7 gloves\n"],
    ["holds\n1 0 5 spear\n1 1 5 spear\n2 1 2 broadsword\n", "rack\n0 1 broadsword\n1 3 mace\n2 4 morning-star\n3 - -\n4 6 dagger\n5 7 gloves\n"],
  ];
  // the items drawn: in a hand (any body's) and hanging on the rack
  const drawn = (holds, rack) => {
    const items = [];
    for (const body of [1, 2]) { const h = Weapons.held(holds, body); if (h) items.push(h.id); }
    for (const s of Rack.shown(rack, holds)) items.push(rack.get(s.place).item);
    return items;
  };
  for (const holdsFirst of [true, false]) {
    let holds = decode("holds\n1 1 1 broadsword\n2 1 2 broadsword\n").holds, rack = decode(SPAWN_RACK).places;
    for (const [h, r] of steps) {
      const frames = holdsFirst ? [h, r] : [r, h];
      for (const f of frames) {
        const m = decode(f);
        if (m.type === "holds") holds = m.holds; else rack = m.places;
        // (between the two frames: the gap)
        const items = drawn(holds, rack);
        assert.equal(new Set(items).size, items.length, `${holdsFirst ? "holds first" : "rack first"}, after ${f.split("\n")[0]}: ${items}`);
      }
    }
  }
  // the clone's sword (held by body 2) is never on the rack either
  const odd = decode("rack\n0 2 broadsword\n").places;
  assert.deepEqual(Rack.shown(odd, decode("holds\n2 1 2 broadsword\n").holds), []);
});

test("a_hold_restarts_when_its_target_changes", () => {
  const h = Rack.holdState();
  let fired = false;
  for (let i = 0; i < 24; i++) fired = Rack.hold(h, true, 1 / 60, true, "rack:1") || fired;
  assert.ok(!fired && Rack.progress(h) > 0.7);
  // turned to another weapon while still holding E: a fresh half second
  fired = Rack.hold(h, true, 1 / 60, true, "rack:2") || fired;
  assert.ok(Rack.progress(h) < 0.1, "started over");
  for (let i = 0; i < 25; i++) fired = Rack.hold(h, true, 1 / 60, true, "rack:2") || fired;
  assert.ok(!fired, "not yet");
  for (let i = 0; i < 10; i++) fired = Rack.hold(h, true, 1 / 60, true, "rack:2") || fired;
  assert.ok(fired);
  assert.equal(Rack.targetKey({ kind: "rack", place: 3 }), "rack:3");
  assert.equal(Rack.targetKey({ kind: "floor", id: 1001 }), "floor:1001");
  assert.equal(Rack.targetKey(null), null);
});

test("a_weapon_put_down_at_the_rack_falls_behind_and_is_not_offered_back", () => {
  // at the rack (facing the wall): behind the player, away from the wall
  const at = Rack.dropAt([0.3, 0, -11.5], 0);
  assert.ok(Math.abs(at[2] - (-11.5 + 0.8)) < 1e-9 && Math.abs(at[0] - 0.3) < 1e-9, `${at}`);
  // in a corner (the wall behind too): to a side clear of every wall
  const corner = Rack.dropAt([11.5, 0, -11.5], 0);
  assert.ok(12 - Math.max(Math.abs(corner[0]), Math.abs(corner[2])) >= 0.5, `${corner}`);
  for (const yaw of [0, 1, 2, 3, 4, 5, 6]) {
    const p = Rack.dropAt([-11.55, 0, 11.55], yaw);
    assert.ok(12 - Math.max(Math.abs(p[0]), Math.abs(p[2])) >= 0.35, `corner, yaw ${yaw}: ${p}`);
  }
  // in the open: just ahead, as before
  const open = Rack.dropAt([0, 0, 0], 0);
  assert.ok(Math.abs(open[2] + 0.35) < 1e-9);
  // facing a filled place within reach: the rack wins over a floor item
  // that is not right there in front
  const rack = decode(SPAWN_RACK).places, p1 = PLACES[1].pos, me = [p1[0], 0, p1[2] + 0.9];
  const behind = [{ id: 1001, weapon: "broadsword", pos: [me[0], 0, me[2] + 0.5] }];
  assert.equal(Rack.nearest(me, 0, rack, behind).kind, "rack", "a sword behind does not shadow the faced mace");
  const nearSide = [{ id: 1001, weapon: "broadsword", pos: [me[0] + 0.5, 0, me[2]] }];
  assert.equal(Rack.nearest(me, 0, rack, nearSide).kind, "rack", "close but not faced: the rack");
  const inFront = [{ id: 1001, weapon: "broadsword", pos: [me[0], 0, me[2] - 0.4] }];
  assert.equal(Rack.nearest(me, 0, rack, inFront).kind, "floor", "close and faced: the floor item");
  // away from the rack a floor item is taken whichever way the player faces
  assert.equal(Rack.nearest([0, 0, 0], 2, rack, [{ id: 7, weapon: "mace", pos: [0.5, 0, 0] }]).kind, "floor");
});

test("how_errors_are_shown_and_when_a_swap_may_be_asked", () => {
  assert.equal(Rack.errorKind("swap: rack place 1 is empty"), "swap");
  assert.equal(Rack.errorKind("swap: the right hand cannot grasp the mace"), "swap");
  assert.equal(Rack.errorKind("swap: slow down"), "hidden");
  assert.equal(Rack.errorKind("swap: body 1 is still recovering for 480 ms"), "hidden");
  assert.equal(Rack.errorKind("rest: no piece 1004"), "hidden");
  assert.equal(Rack.errorKind("strike: not holding mace"), "shown");
  assert.equal(Rack.errorKind("set: no knob x"), "shown");
  assert.equal(Rack.SWAP_ERROR_MS, 2000);
  const base = { target: { kind: "rack", place: 1 }, panel: false, swinging: false, connected: true };
  assert.equal(Rack.mayRequest(base), true);
  assert.equal(Rack.mayRequest({ ...base, target: null }), false);
  assert.equal(Rack.mayRequest({ ...base, panel: true }), false);
  assert.equal(Rack.mayRequest({ ...base, swinging: true }), false);
  assert.equal(Rack.mayRequest({ ...base, connected: false }), false);
});

test("the_spear_with_one_hand_is_named_but_not_offered", () => {
  const t = { kind: "rack", place: 3, item: 5, weapon: "spear" };
  const weapons = { spear: { hands: 2 }, mace: { hands: 1 } };
  assert.deepEqual(Rack.offer(t, weapons, { left: false, right: true }), { text: "the spear needs both hands", take: false });
  assert.deepEqual(Rack.offer(t, weapons, { left: true, right: false }), { text: "the spear needs both hands", take: false });
});

test("a_mace_with_only_the_left_hand_is_offered", () => {
  const t = { kind: "rack", place: 1, item: 3, weapon: "mace" };
  assert.deepEqual(Rack.offer(t, { mace: { hands: 1 } }, { left: true, right: false }), { text: "hold E, or E + click for a hand: take the mace", take: true });
});

test("no_hand_no_offer", () => {
  const t = { kind: "rack", place: 1, item: 3, weapon: "mace" };
  assert.equal(Rack.offer(t, { mace: { hands: 1 } }, { left: false, right: false }), null);
  assert.equal(Rack.offer(null, {}, { left: true, right: true }), null);
});

test("both_hands_offer_as_before", () => {
  const t = { kind: "rack", place: 4, item: 6, weapon: "morning-star" };
  const g = { left: true, right: true };
  assert.deepEqual(Rack.offer(t, { "morning-star": { hands: 1 }, spear: { hands: 2 } }, g), { text: Rack.hint(t), take: true });
  const s = { kind: "floor", id: 9, weapon: "spear" };
  assert.deepEqual(Rack.offer(s, { spear: { hands: 2 } }, g), { text: Rack.hint(s), take: true });
});

test("a_weapon_without_a_row_is_not_offered", () => {
  const t = { kind: "rack", place: 1, item: 3, weapon: "halberd" };
  assert.equal(Rack.offer(t, { mace: { hands: 1 } }, { left: true, right: true }), null);
  assert.equal(Rack.offer(t, null, { left: true, right: true }), null);
});

test("a_refused_swap_is_the_oldest_unanswered_ones", () => {
  // the player swapped a moment before the clone: the first error is the
  // player's, the next the clone's, whatever the time between them
  const q = Rack.swaps();
  Rack.swapSent(q, 1, 1003, 100);
  Rack.swapSent(q, 2, 1003, 150);
  assert.equal(Rack.swapPending(q, 2), true);
  assert.equal(Rack.swapRefused(q).owner, 1);
  assert.equal(Rack.swapRefused(q).owner, 2);
  assert.equal(Rack.swapPending(q, 2), false);
  assert.equal(Rack.swapRefused(q), null, "an error for no swap this page sent");
  // the player's made (its holds show the item), then the clone's refused:
  // the error is the clone's, not the made one's
  Rack.swapSent(q, 1, 5, 200);
  Rack.swapSent(q, 2, 1003, 210);
  assert.deepEqual(Rack.swapHeld(q, decode("holds\n1 1 5 spear\n1 0 5 spear\n2 1 2 broadsword\n").holds).map((s) => s.owner), [1]);
  assert.equal(Rack.swapRefused(q).owner, 2);
  // the item a target asks for
  assert.equal(Rack.targetItem({ kind: "rack", place: 3, item: 5 }), 5);
  assert.equal(Rack.targetItem({ kind: "floor", id: 1003 }), 1003);
});

test("only_the_holds_frame_showing_the_clones_item_answers_its_swap", () => {
  const q = Rack.swaps();
  Rack.swapSent(q, 2, 1003, 0);
  // a strike's holds frame (the player lets its sword go) answers nothing
  assert.deepEqual(Rack.swapHeld(q, decode("holds\n2 1 2 broadsword\n").holds), []);
  assert.deepEqual(Rack.swapHeld(q, new Map()), []);
  assert.equal(Rack.swapPending(q, 2), true);
  // the player holding that item answers the clone's swap no more
  assert.deepEqual(Rack.swapHeld(q, decode("holds\n1 1 1003 broadsword\n").holds), []);
  // the clone holding it (in its left hand) does
  assert.deepEqual(Rack.swapHeld(q, decode("holds\n2 0 1003 broadsword\n").holds).map((s) => [s.owner, s.item]), [[2, 1003]]);
  assert.equal(Rack.swapPending(q, 2), false);
  // and one never answered is forgotten after a while, oldest first
  Rack.swapSent(q, 2, 1004, 0);
  Rack.swapSent(q, 1, 6, 2500);
  assert.deepEqual(Rack.swapStale(q, 3100, 3000).map((s) => s.item), [1004]);
  assert.equal(q.length, 1);
});

// --- E + click: a take names its hand, a put-down (3D-1 Task 5) ---

test("a_take_names_the_hand_asked_for", () => {
  // the hand is the line's last word, 0 the left and 1 the right
  assert.equal(Rack.line({ kind: "rack", place: 3 }, undefined, "left"), "swap rack 3 0");
  assert.equal(Rack.line({ kind: "rack", place: 3 }, 1, "right"), "swap rack 3 1");
  assert.equal(Rack.line({ kind: "floor", id: 1001 }, 1, 0), "swap floor 1001 0");
  assert.equal(Rack.line({ kind: "floor", id: 1001 }, 2, 1), "swap 2 floor 1001 1");
  assert.equal(Rack.line({ kind: "rack", place: 4 }, 2, "left"), "swap 2 rack 4 0");
  // no hand: as before
  assert.equal(Rack.line({ kind: "rack", place: 3 }, undefined, undefined), "swap rack 3");
  assert.equal(Rack.line({ kind: "rack", place: 3 }, 2, null), "swap 2 rack 3");
});

test("a_click_during_the_hold_fires_at_once", () => {
  for (const take of ["left", "right", 0, 1]) {
    const h = Rack.holdState();
    assert.equal(Rack.hold(h, true, 1 / 60, true, "rack:1"), false);
    // a click a few frames into the hold: fired that frame, and the hold is over
    assert.equal(Rack.hold(h, true, 1 / 60, true, "rack:1", take), true, String(take));
    let again = 0;
    for (let i = 0; i < 60; i++) if (Rack.hold(h, true, 1 / 60, true, "rack:1")) again++;
    assert.equal(again, 0, "the hold ended: E must be let go");
    // a click on the very first frame fires too
    const g = Rack.holdState();
    assert.equal(Rack.hold(g, true, 1 / 60, true, "rack:1", take), true);
  }
  // not while the take is not allowed (a swing, the panel, no socket)
  const n = Rack.holdState();
  assert.equal(Rack.hold(n, true, 1 / 60, false, "rack:1", "left"), false);
  // nor without E held (a click alone is an attack, never a take)
  assert.equal(Rack.hold(Rack.holdState(), false, 1 / 60, true, "rack:1", "left"), false);
  // nor after E alone has fired, until it is let go
  const f = Rack.holdState();
  let fired = 0;
  for (let i = 0; i < 40; i++) if (Rack.hold(f, true, 1 / 60, true, "rack:1")) fired++;
  assert.equal(fired, 1);
  assert.equal(Rack.hold(f, true, 1 / 60, true, "rack:1", "right"), false);
  Rack.hold(f, false, 1 / 60);
  assert.equal(Rack.hold(f, true, 1 / 60, true, "rack:1", "right"), true);
});

test("the_hold_alone_fires_at_half_a_second", () => {
  for (const take of [undefined, null]) {
    const h = Rack.holdState();
    let fired = 0, frames = 0;
    while (!fired && frames < 120) { frames++; if (Rack.hold(h, true, 1 / 60, true, "rack:2", take)) fired++; }
    assert.equal(fired, 1);
    assert.ok(Math.abs(frames / 60 - Rack.HOLD_S) <= 1 / 60 + 1e-9, `${frames} frames`);
    assert.equal(Rack.HOLD_S, 0.5);
  }
});

test("a_put_down_says_home_near_the_rack_and_feet_away", () => {
  assert.equal(Rack.putLine("left", true), "put 0 home");
  assert.equal(Rack.putLine("right", true), "put 1 home");
  assert.equal(Rack.putLine(0, false), "put 0 feet");
  assert.equal(Rack.putLine(1, false), "put 1 feet");
  // near: within the rack's reach of a place (as a rack take is offered)
  assert.equal(Rack.nearRack(standAt(2, 1.0).pos), true);
  assert.equal(Rack.nearRack(standAt(0, Rack.REACH - 0.01).pos), true);
  assert.equal(Rack.nearRack(standAt(2, Rack.REACH + 0.01).pos), false);
  assert.equal(Rack.nearRack([0, 0, -4]), false, "the spawn is far from the rack");
  assert.equal(Rack.putLine("left", Rack.nearRack(standAt(3, 0.8).pos)), "put 0 home");
  assert.equal(Rack.putLine("left", Rack.nearRack([0, 0, 0])), "put 0 feet");
  // a refused put-down is shown as a refused swap is
  assert.equal(Rack.errorKind("put: the left hand holds nothing"), "swap");
  assert.equal(Rack.errorKind("put: slow down"), "hidden");
  assert.equal(Rack.errorKind("put: body 1 is still recovering for 200 ms"), "hidden");
});

test("the_hint_names_both_ways", () => {
  const h = Rack.hint({ kind: "rack", place: 1, weapon: "morning-star" });
  assert.ok(/hold E/.test(h) && /E \+ click for a hand/.test(h), h);
  assert.equal(h, "hold E, or E + click for a hand: take the morning star");
  assert.equal(Rack.hint({ kind: "floor", id: 1000, weapon: "dagger" }), "hold E, or E + click for a hand: take the dagger");
  assert.equal(Rack.hint(null), null);
});

test("the_clones_put_down_names_it", () => {
  // (3D-1 Task 7, N) another body's put-down names it first, as its swap does
  assert.equal(Rack.putLine("left", true, 2), "put 2 0 home");
  assert.equal(Rack.putLine(1, false, 2), "put 2 1 feet");
  assert.equal(Rack.putLine("left", true, 1), "put 0 home", "the player's names no body");
  assert.equal(Rack.putLine("left", true, undefined), "put 0 home");
});

test("e_and_a_button_take_in_reach_and_put_down_away", () => {
  // (3D-1 Task 8 fix h) Rack.frameChoice: what E with a hand's button does
  const both = { left: true, right: true };
  const holdsIn = (hand) => hand === "right"; // the right holds something
  const base = { grasp: both, ask: false, target: null, holding: true, locked: false, allowed: true, holdsIn };
  // a takeable target in reach: the take, into the hand pressed (or E alone)
  assert.deepEqual(Rack.frameChoice({ ...base, take: "left", ask: true, target: {} }), { take: "left", put: null, allowed: true, mayPut: false });
  assert.deepEqual(Rack.frameChoice({ ...base, take: null, ask: true, target: {} }), { take: null, put: null, allowed: true, mayPut: false });
  // nothing in reach: a hand that holds puts down, an empty one does nothing
  assert.deepEqual(Rack.frameChoice({ ...base, take: "right" }), { take: "right", put: "right", allowed: true, mayPut: true });
  assert.deepEqual(Rack.frameChoice({ ...base, take: "left" }), { take: "left", put: null, allowed: false, mayPut: true });
  // a hand that cannot grasp does nothing on its button (call 11)
  assert.deepEqual(Rack.frameChoice({ ...base, take: "right", grasp: { left: true, right: false } }), { take: null, put: null, allowed: false, mayPut: true });
  assert.deepEqual(Rack.frameChoice({ ...base, take: "left", ask: true, target: {}, grasp: { left: false, right: true } }), { take: null, put: null, allowed: true, mayPut: false });
  // holding nothing, locked, or not allowed (a swing, the panel, no socket): no put-down
  for (const over of [{ holding: false }, { locked: true }, { allowed: false }]) {
    assert.deepEqual(Rack.frameChoice({ ...base, take: "right", ...over }), { take: "right", put: null, allowed: false, mayPut: false }, JSON.stringify(over));
  }
});

// -- materials and weight (stage 3D-2, Task 3) ---------------------------------

test("the_hint_names_the_weight", async () => {
  const { ARMS } = await import("../tools/record-clash-lines.mjs");
  const said = { broadsword: "broadsword (1.17 kg)", dagger: "dagger (0.31 kg)", spear: "spear (1.53 kg)", mace: "mace (1.49 kg)", "morning-star": "morning star (1.62 kg)", gloves: "gloves (0.57 kg the pair)" };
  for (const [weapon, tail] of Object.entries(said)) {
    assert.equal(Rack.hint({ kind: "rack", place: 1, weapon }, ARMS), `hold E, or E + click for a hand: take the ${tail}`, weapon);
    assert.equal(Rack.hint({ kind: "floor", id: 1000, weapon }, ARMS), `hold E, or E + click for a hand: take the ${tail}`, `${weapon} on the floor`);
  }
  // offer passes it through, the materials handed beside the rows
  const g = { left: true, right: true };
  assert.deepEqual(Rack.offer({ kind: "rack", place: 1, item: 3, weapon: "mace" }, ARMS.weapons, g, ARMS.attacks, ARMS.materials),
    { text: "hold E, or E + click for a hand: take the mace (1.49 kg)", take: true });
  assert.deepEqual(Rack.offer({ kind: "rack", place: 5, item: 7, weapon: "gloves" }, ARMS.weapons, g, ARMS.attacks, ARMS.materials),
    { text: "hold E, or E + click for a hand: take the gloves (0.57 kg the pair)", take: true });
  // a weapon the hands cannot take names no weight (only the hint does)
  assert.deepEqual(Rack.offer({ kind: "rack", place: 3, item: 5, weapon: "spear" }, { spear: { ...ARMS.weapons.spear } }, { left: false, right: true }, {}, ARMS.materials),
    { text: "the spear needs both hands", take: false });
});

test("the_hint_without_a_weight_is_as_before", () => {
  const before = "hold E, or E + click for a hand: take the morning star";
  const t = { kind: "rack", place: 2, item: 4, weapon: "morning-star" };
  assert.equal(Rack.hint(t), before);
  assert.equal(Rack.hint(t, null), before);
  assert.equal(Rack.hint(t, { weapons: { "morning-star": { hands: 1 } }, materials: {} }), before, "a row without parts");
  assert.equal(Rack.hint(t, { weapons: { "morning-star": { hands: 1, parts: [{ name: "head", from_mm: 0, to_mm: 10, width_mm: 10, thickness_mm: 10, material: "iron" }] } } }), before, "an older server: no materials");
  assert.deepEqual(Rack.offer(t, { "morning-star": { hands: 1 } }, { left: true, right: true }, {}), { text: before, take: true });
  assert.equal(Rack.hint(null, null), null);
});

// -- shields (stage 3D-3, Task 7) ---------------------------------------------

test("the_rack_has_nine_places", () => {
  // (stage 3D-3b: the buckler's place 8; eight from stage 3D-3; stage
  // 3E-5: nine more, the clone's rack; the second row: eighteen more)
  // (the bow, ranged slice 1: and the two bows'; hazards, slice 3: and
  // the four torches' and six oil pots'; weapons, batch 2: and the third
  // row's ten; firearms, slice 1: and the two guns'; slice 3: and four more)
  assert.equal(Rack.COUNT, 80);
  assert.equal(Rack.ROW, 18);
  assert.equal(Rack.PER, 9);
  assert.equal(PLACES.length, 9);
  for (const [i, p] of PLACES.entries()) {
    assert.equal(p.place, i);
    if (i) assert.ok(Math.abs(p.pos[0] - PLACES[i - 1].pos[0] - 0.6) < 1e-9, "0.6 m apart");
  }
  assert.ok(Math.abs(PLACES[0].pos[0] + PLACES[8].pos[0]) < 1e-9, "centred");
  assert.ok(Math.abs(PLACES[8].pos[0] - 2.4) < 1e-9);
  // its bodies: the bar, then one per place (110–119); the clone's rack's
  // places 120–128 and its bar 129
  assert.equal(Rack.FIRST + Rack.PER - 1, 119, "the player's last place's body is its rack's last id");
  assert.equal(Rack.FIRST + Rack.ROW - 1, 128);
  assert.equal(Rack.BAR2, 129);
  assert.deepEqual(Rack.shown(decode(SPAWN_RACK).places).map((s) => s.body), [112, 113, 114, 115, 116, 118, 119, ...CLONE_SHOWN.map((x) => x.body), ...SECOND_SHOWN.map((x) => x.body)]);
  // the kite faced from in front of the eighth place
  const at = standAt(7, 0.6), t = Rack.nearest(at.pos, at.yaw, decode(SPAWN_RACK).places, []);
  assert.deepEqual({ ...t, d: undefined }, { kind: "rack", place: 7, item: 9, weapon: "kite-shield", d: undefined });
  // the buckler from in front of the ninth
  const at8 = standAt(8, 0.6), t8 = Rack.nearest(at8.pos, at8.yaw, decode(SPAWN_RACK).places, []);
  assert.deepEqual({ ...t8, d: undefined }, { kind: "rack", place: 8, item: 10, weapon: "buckler", d: undefined });
});

test("a_shield_hangs_flat_against_the_wall", async () => {
  const { ARMS } = await import("../tools/record-clash-lines.mjs");
  for (const [id, at] of [["round-shield", 7], ["kite-shield", 7], ["buckler", 8]]) {
    const row = ARMS.weapons[id], V = 20, m = V / 1000, M = Rack.matrix(at, row, Weapons.style(row), V);
    // face out: the model's x along the wall, its y up, its z (the plate's
    // normal, the face outermost) out from the wall into the arena
    assert.deepEqual([M[0], M[1], M[2], M[4], M[5], M[6], M[8], M[9], M[10]], [1, 0, 0, 0, 1, 0, 0, 0, 1], id);
    assert.ok(Math.abs(M[12] - PLACES[at].pos[0]) < 1e-6 && Math.abs(M[14] - PLACES[at].pos[2]) < 1e-6, id); // (a Float32Array)
    // its top under the bar (the bar's cells end a voxel under the place's height), its low end off the floor
    const cells = Weapons.model(row, V), top = Math.max(...cells.map((c) => c.y)), low = Math.min(...cells.map((c) => c.y));
    const topAt = M[13] + (top + 0.5) * m, lowAt = M[13] + (low - 0.5) * m;
    assert.ok(topAt <= PLACES[at].pos[1] - 1.5 * m + 1e-6 && topAt >= PLACES[at].pos[1] - 3 * m, `${id}: its top ${topAt.toFixed(3)} under the bar`);
    assert.ok(lowAt > 0.02, `${id}: off the floor (${lowAt.toFixed(3)})`);
  }
});

test("the_hint_names_a_shields_weight", async () => {
  const { ARMS } = await import("../tools/record-clash-lines.mjs");
  assert.equal(Rack.hint({ kind: "rack", place: 7, weapon: "kite-shield" }, ARMS), "hold E, or E + click for a hand: take the kite shield (5.59 kg)");
  assert.equal(Rack.hint({ kind: "rack", place: 6, weapon: "round-shield" }, ARMS), "hold E, or E + click for a hand: take the round shield (2.89 kg)");
  assert.equal(Rack.hint({ kind: "rack", place: 8, weapon: "buckler" }, ARMS), "hold E, or E + click for a hand: take the buckler (0.27 kg)");
  // one-handed: offered to one hand
  assert.deepEqual(Rack.offer({ kind: "rack", place: 7, item: 9, weapon: "kite-shield" }, ARMS.weapons, { left: true, right: false }, ARMS.attacks, ARMS.materials),
    { text: "hold E, or E + click for a hand: take the kite shield (5.59 kg)", take: true });
});

test("the_browsers_start_is_the_servers_spawn", async () => {
  // the server's spawn (game/src/bodies.rs SPAWN_HOLDS, SPAWN_ITEMS; Task 3):
  // the frames it sends after a reset
  assert.deepEqual([...Rack.SPAWN()], [...decode(SPAWN_RACK).places], "the rack");
  const holds = decode("holds\n1 1 1 broadsword\n2 0 8 round-shield\n2 1 2 broadsword\n").holds;
  assert.deepEqual([...Rack.spawnHolds(1, 2)].sort(), [...holds].sort(), "who holds what");
  // fresh each time (the page changes its copy)
  assert.notEqual(Rack.spawnHolds(1, 2), Rack.spawnHolds(1, 2));
  assert.notEqual(Rack.SPAWN(), Rack.SPAWN());
  // the page starts from them (main.js is wiring: its start is Rack's)
  const fs = await import("node:fs");
  const main = fs.readFileSync(new URL("../main.js", import.meta.url), "utf8");
  assert.match(main, /const SPAWN_HOLDS = \(\) => Rack\.spawnHolds\(PLAYER, CLONE\);/);
  assert.match(main, /let rack = Rack\.SPAWN\(\);/);
});

test("the_bar_fits_a_model_and_spans_every_place", () => {
  // (stage 3D-3b) nine places: the bar the rack's width would be 135 cells
  // from its middle at 20 mm, past a model's −128..127 (Voxels.put throws
  // and the page does not start); it reaches BAR_PAST past the outer pegs
  for (const V of [20, 25]) {
    const m = V / 1000, xs = Rack.bar(V).map((c) => c.x);
    assert.ok(Math.min(...xs) >= -128 && Math.max(...xs) <= 127, `${V} mm: ${Math.min(...xs)}..${Math.max(...xs)}`);
    assert.ok(Math.min(...xs) * m <= PLACES[0].pos[0] - 0.05 && (Math.max(...xs) + 1) * m >= PLACES[8].pos[0] + 0.05, `${V} mm: past the outer pegs`);
  }
  // the model is built as the page builds it
  load(["voxels.js"]);
  assert.doesNotThrow(() => { const set = window.Voxels.create(); for (const v of Rack.bar(20)) window.Voxels.put(set, v.part, v.x, v.y, v.z, 0, 0, v.rgb); });
});

// Stage 3E-5: the clone's rack, mirrored on the +z wall behind its spawn,
// a copy of each of the player's rack's items, usable by either fighter.
test("the_clones_rack_mirrors_the_players_on_the_far_wall", () => {
  const all = Rack.places();
  for (let p = 0; p < 9; p++) {
    const a = all[p], b = all[9 + p];
    assert.equal(b.place, 9 + p);
    assert.ok(Math.abs(b.pos[0] + a.pos[0]) < 1e-9, "mirrored in x: the left as each faces its own wall");
    assert.ok(Math.abs(b.pos[2] + a.pos[2]) < 1e-9 && b.pos[2] > 11.8, "on the +z wall");
    assert.equal(b.pos[1], a.pos[1]);
    assert.equal(b.yaw, 0);
    assert.equal(Rack.rackOf(9 + p), 1);
    assert.equal(Rack.rackOf(p), 0);
  }
  const spawn = Rack.SPAWN();
  for (let p = 1; p < 9; p++) if (spawn.get(p)) assert.equal(spawn.get(9 + p).weapon, spawn.get(p).weapon);
  assert.equal(spawn.get(9).weapon, "broadsword");
  assert.equal(spawn.get(15).weapon, "round-shield");
  // stands in front of it, facing it: offered as the player's rack is
  const s = Rack.stand(12, 0.6), t = Rack.nearest([s[0], 0, s[1]], Math.PI, spawn, []); // (yaw π faces +z)
  assert.deepEqual({ ...t, d: undefined }, { kind: "rack", place: 12, item: 14, weapon: "spear", d: undefined });
  assert.equal(Rack.line(t), "swap rack 12");
  assert.equal(Rack.line(t, 2, "right"), "swap 2 rack 12 1");
  assert.ok(Rack.nearRack([s[0], 0, s[1]]));
  // drawn turned to face into the room: a blade's x and z turned about
  const blade = Rack.matrix(9, { grip_mm: 120 }, "blade", 20), front = Rack.matrix(0, { grip_mm: 120 }, "blade", 20);
  assert.equal(blade[0], -front[0]);
  assert.equal(blade[10], -front[10]);
  assert.equal(blade[5], front[5], "still point down");
  const bar = Rack.barMatrix(20, undefined, 1), bar0 = Rack.barMatrix(20);
  assert.ok(Math.abs(bar[14] + bar0[14]) < 1e-9 && bar[0] === -1 && bar[10] === -1);
});
