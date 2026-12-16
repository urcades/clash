import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

load(["mortal.js"]);
const { Mortal } = window;

test("state reads the alive and conscious bits", () => {
  assert.equal(Mortal.state(255), "alive");
  assert.equal(Mortal.state(255 & ~16), "unconscious");
  assert.equal(Mortal.state(255 & ~32), "dead");
  assert.equal(Mortal.state(255 & ~32 & ~16), "dead");
  assert.equal(Mortal.state(null), "alive");
  assert.equal(Mortal.state(undefined), "alive");
});

test("locks is true for dead and unconscious", () => {
  assert.equal(Mortal.locks("dead"), true);
  assert.equal(Mortal.locks("unconscious"), true);
  assert.equal(Mortal.locks("alive"), false);
});

test("flags", () => {
  assert.deepEqual(Mortal.flags(0xffff, 255), { limp: 0, stand: [true, true], dead: false, aware: true, down: false });
  const f = Mortal.flags(0xffff & ~(1 << 5), 255 & ~4 & ~8);
  assert.equal(f.limp, 32);
  assert.equal(f.down, true);
  assert.deepEqual(f.stand, [false, false]);
  const one = Mortal.flags(0xffff, 255 & ~4);
  assert.equal(one.down, false, "one leg stands");
  assert.equal(Mortal.flags(0xffff, 255 & ~16).down, true, "unconscious is down");
  assert.equal(Mortal.flags(0xffff, 255 & ~32).dead, true);
});

test("cause wording", () => {
  const c = (cause, contact, weapon, eye = false) => Mortal.cause({ cause, contact, weapon, eye });
  for (const [w, name] of [["broadsword", "sword"], ["dagger", "dagger"], ["spear", "spear"], ["mace", "mace"], ["morning-star", "morning star"], ["gloves", "punch"], ["halberd", "halberd"]]) {
    assert.equal(c("head", "edged", w), `Decapitated by a ${name}`);
    assert.equal(c("head", "blunt", w, true), `Decapitated by a ${name}`);
    assert.equal(c("brain", "piercing", w, false), `Brain pierced by a ${name}`);
    assert.equal(c("brain", "edged", w), `Brain cut by a ${name}`);
    assert.equal(c("brain", "blunt", w), `Skull crushed by a ${name}`);
    assert.equal(c("heart", "piercing", w), `Heart pierced by a ${name}`);
    assert.equal(c("heart", "edged", w), `Heart cut by a ${name}`);
    assert.equal(c("heart", "blunt", w), `Chest crushed by a ${name}`);
    assert.equal(c("bleed", "edged", w), `Killed by a ${name}`);
  }
  assert.equal(Mortal.cause(null), "");
  assert.equal(c("brain", "piercing", "spear", true), "Spear thrust through the eye");
  assert.equal(c("brain", "piercing", "morning-star", true), "Morning star thrust through the eye");
  assert.equal(Mortal.cause({ cause: "head", weapon: "broadsword" }), "Decapitated by a sword");
  assert.equal(c("brain", "blunt", "gloves"), "Skull crushed by a punch");
});

test("screen", () => {
  assert.equal(Mortal.screen("alive", { cause: "head", weapon: "spear" }), null);
  assert.deepEqual(Mortal.screen("dead", { cause: "head", weapon: "spear" }), { title: "YOU DIED", sub: "Decapitated by a spear", hint: "press Esc", dim: 0.55, murk: false });
  assert.deepEqual(Mortal.screen("dead", null), { title: "YOU DIED", sub: "", hint: "press Esc", dim: 0.55, murk: false });
  assert.deepEqual(Mortal.screen("unconscious", null), { title: "UNCONSCIOUS — press Esc", sub: "", hint: "", dim: 0, murk: true });
});

test("moveInput", () => {
  const sp = [1.6, 0.45, 0.3, 0.2, 0];
  const s = { yaw: 1, fwd: 1, side: -1, jump: true, boost: "KeyW", walk: false };
  assert.equal(Mortal.moveInput(s, 0, sp), s);
  assert.deepEqual(Mortal.moveInput(s, 2, sp), { yaw: 1, fwd: 1, side: -1, jump: false, boost: null, walk: true, down: true, cap: 0.3 });
  assert.equal(Mortal.moveInput(s, 1, sp).cap, 0.45);
  assert.equal(Mortal.moveInput(s, 3, sp).cap, 0.2);
  const four = Mortal.moveInput(s, 4, sp);
  assert.equal(four.fwd, 0); assert.equal(four.side, 0); assert.equal(four.cap, 0); assert.equal(four.down, true);
  assert.equal(s.jump, true, "the sample is not mutated");
});

test("fromHand and constants", () => {
  assert.equal(Mortal.SWAP_MS, 1000);
  assert.equal(Mortal.TEST, -1);
  assert.equal(Mortal.fromHand(1000, 1500), false);
  assert.equal(Mortal.fromHand(1000, 2000), false);
  assert.equal(Mortal.fromHand(1000, 2001), true);
  assert.equal(Mortal.fromHand(-Infinity, 0), true);
});

test("cause guards its weapon", () => {
  assert.equal(Mortal.cause({ cause: "head", weapon: "constructor" }), "Decapitated by a constructor");
  assert.equal(Mortal.cause({ cause: "head", weapon: "toString" }), "Decapitated by a toString");
  assert.equal(Mortal.cause({ cause: "head" }), "Decapitated by a weapon");
  assert.equal(Mortal.cause({ cause: "head", weapon: "" }), "Decapitated by a weapon");
  assert.equal(Mortal.cause({ cause: "brain", contact: "piercing", eye: true }), "Weapon thrust through the eye");
  assert.equal(Mortal.cause({}), "Killed by a weapon");
});

test("moveInput guards its speeds and posture", () => {
  const s = { yaw: 0, fwd: 1, side: 1, jump: true, boost: null, walk: false };
  const sp = [1.6, 0.45, 0.3, 0.2, 0];
  const five = Mortal.moveInput(s, 7, sp);
  assert.equal(five.fwd, 0); assert.equal(five.side, 0); assert.equal(five.cap, 0);
  assert.equal(Mortal.moveInput(s, 2, undefined).cap, 0);
  assert.equal(Mortal.moveInput(s, 2, [1]).cap, 0);
});

test("showCaps fills a pose from a caps line, as the clone's always was", () => {
  const s = { limp: 0, stand: [true, true], down: false, dead: false };
  const limpAt = new Float64Array(16).fill(-1);
  const ALL = 0b111111;
  // the left leg lost (part 12) and its STAND bit gone: newly limp, not down
  let r = Mortal.showCaps(s, limpAt, { parts: 0xffff & ~(1 << 12), caps: ALL & ~(1 << 2) }, 500);
  assert.equal(s.limp, 1 << 12);
  assert.deepEqual(s.stand, [false, true]);
  assert.equal(s.dead, false);
  assert.equal(s.down, false);
  assert.deepEqual(r, { aware: true, fell: false });
  assert.equal(limpAt[12], 500);
  assert.equal(limpAt[0], -1);
  // both legs: down, newly; the left keeps its first time
  r = Mortal.showCaps(s, limpAt, { parts: 0xffff & ~(1 << 12) & ~(1 << 14), caps: ALL & ~(1 << 2) & ~(1 << 3) }, 900);
  assert.equal(s.down, true);
  assert.deepEqual(r, { aware: true, fell: true });
  assert.equal(limpAt[12], 500);
  assert.equal(limpAt[14], 900);
  // dead: down already, not newly; not aware
  r = Mortal.showCaps(s, limpAt, { parts: 0xffff, caps: 0 }, 1000);
  assert.equal(s.dead, true);
  assert.equal(s.limp, 0);
  assert.deepEqual(r, { aware: false, fell: false });
});

test("the view's up rolls toward the body's right", () => {
  assert.deepEqual(Mortal.up(1.3, 0), [0, 1, 0]);
  // yaw 0 faces −z: the right is +x
  const u = Mortal.up(0, 0.5);
  assert.ok(Math.abs(u[0] - Math.sin(0.5)) < 1e-12 && Math.abs(u[1] - Math.cos(0.5)) < 1e-12 && Math.abs(u[2]) < 1e-12, String(u));
  // yaw π/2 faces −x: the right is −z
  const v = Mortal.up(Math.PI / 2, 0.5);
  assert.ok(Math.abs(v[0]) < 1e-12 && Math.abs(v[2] + Math.sin(0.5)) < 1e-12, String(v));
});

test("the test strike's id is a number below 0 (never a swing's)", () => {
  assert.equal(typeof Mortal.TEST, "number");
  assert.ok(Mortal.TEST < 0);
});

test("the lock drops a swing whose strike was not sent, in any stage", () => {
  for (const stage of ["windup", "hold", "active", "recover"]) assert.equal(Mortal.dropsSwing(true, stage, false), true, stage);
});

test("a swing whose strike was sent finishes under the lock", () => {
  for (const stage of ["active", "recover"]) assert.equal(Mortal.dropsSwing(true, stage, true), false, stage);
});

test("nothing is dropped without the lock, nor a finished swing", () => {
  for (const stage of ["windup", "hold", "active", "recover", "done"]) assert.equal(Mortal.dropsSwing(false, stage, false), false, stage);
  assert.equal(Mortal.dropsSwing(true, "done", false), false);
});

test("the clone died: its shown caps went from alive to not alive", () => {
  assert.equal(Mortal.died(255, 255 & ~32), true);
  assert.equal(Mortal.died(255 & ~16, 255 & ~32 & ~16), true); // (unconscious, then dead)
  assert.equal(Mortal.died(255, 255), false);
  assert.equal(Mortal.died(255, 255 & ~16), false); // unconscious is alive
  assert.equal(Mortal.died(255 & ~32, 255 & ~32), false); // already dead
  assert.equal(Mortal.died(255 & ~32, 255), false); // back alive (R)
});

test("caps not known before (a connect, a reset) is no death", () => {
  assert.equal(Mortal.died(null, 255 & ~32), false);
  assert.equal(Mortal.died(undefined, 255 & ~32), false);
});

test("eyeShare: the head's share of the first-person eye, over the stumble down", () => {
  assert.equal(Mortal.eyeShare({ from: 0, to: 1, u: 0 }, true), 0);
  assert.equal(Mortal.eyeShare({ from: 0, to: 2, u: 0.5 }, true), 0.5);
  assert.ok(Math.abs(Mortal.eyeShare({ from: 0, to: 4, u: 0.25 }, true) - 0.15625) < 1e-12); // smoothstep
  assert.equal(Mortal.eyeShare({ from: 0, to: 3, u: 1 }, true), 1);
  assert.equal(Mortal.eyeShare({ from: 1, to: 2, u: 0.1 }, false), 1); // not going down from its feet
  assert.equal(Mortal.eyeShare(null, true), 1);
});

test("eyeDown: from standing, through a change of goal on the way, until the stumble ends", () => {
  let d = Mortal.eyeDown(false, { from: 0, to: 1, u: 0.02 });
  assert.equal(d, true);
  d = Mortal.eyeDown(d, { from: 1, to: 2, u: 0.02 }); // the legs counted a frame late
  assert.equal(d, true);
  assert.equal(Mortal.eyeDown(d, { from: 1, to: 2, u: 1 }), false); // over
  assert.equal(Mortal.eyeDown(false, { from: 1, to: 2, u: 0.3 }), false); // already off its feet
  assert.equal(Mortal.eyeDown(true, { from: 2, to: 0, u: 0.3 }), false); // back to standing
  assert.equal(Mortal.eyeDown(true, null), false);
});

test("losesSwing: an unsent swing is dropped when its weapon or grasp is gone", () => {
  const ok = { sent: false, stage: "hold", held: true, same: true, can: true };
  assert.equal(Mortal.losesSwing(ok), false);
  for (const stage of ["windup", "hold", "active", "recover"]) {
    assert.equal(Mortal.losesSwing({ ...ok, stage, held: false, same: false, can: false }), true, `${stage}: nothing held`);
    assert.equal(Mortal.losesSwing({ ...ok, stage, same: false }), true, `${stage}: another weapon`);
    assert.equal(Mortal.losesSwing({ ...ok, stage, can: false }), true, `${stage}: cannot grasp`);
  }
  // a strike that went finishes; a finished swing is not dropped
  assert.equal(Mortal.losesSwing({ ...ok, stage: "active", sent: true, held: false }), false);
  assert.equal(Mortal.losesSwing({ ...ok, stage: "done", held: false }), false);
});

test("a_strike_for_an_emptied_hand_is_refused_quietly", () => {
  assert.equal(Mortal.quietRefusal("strike: hand 0 does not hold the dagger"), true);
  assert.equal(Mortal.quietRefusal("strike: hand 1 is not empty"), true);
  assert.equal(Mortal.quietRefusal("strike: too soon"), false);
});

test("quietRefusal: the player's own strike refused for a body that cannot strike", () => {
  for (const m of ["strike: not holding broadsword", "strike: body 1 is dead", "strike: body 1 is unconscious", "strike: body 1 cannot grasp mace"]) assert.equal(Mortal.quietRefusal(m), true, m);
  for (const m of ["strike: body 1 cannot strike again for 120 ms", "strike: bad line", "swap: no", "not holding broadsword"]) assert.equal(Mortal.quietRefusal(m), false, m);
});

test("an_opened_refusal_is_quiet", () => {
  // knocked open, the server refuses the body's strikes on its own clock: a
  // browser that ends the state a frame early is not told on the panel
  assert.equal(Mortal.quietRefusal("strike: opened"), true);
  assert.equal(Mortal.quietRefusal("strike: opened up"), false);
});

test("headClear: how far back along `back` the head must go to leave a circle", () => {
  // head at the circle's centre, going back along +z: the whole radius
  assert.ok(Math.abs(Mortal.headClear([0, 4], [0, 4], [0, -1], 0.4) - 0.4) < 1e-12);
  // head 0.1 inside the near edge
  assert.ok(Math.abs(Mortal.headClear([0, 3.7], [0, 4], [0, -1], 0.4) - 0.1) < 1e-12);
  // already clear: nothing
  assert.equal(Mortal.headClear([0, 3.5], [0, 4], [0, -1], 0.4), 0);
  assert.equal(Mortal.headClear([1, 4], [0, 4], [0, -1], 0.4), 0);
  // off to the side: less than the radius, and the result is on the edge
  const d = Mortal.headClear([0.3, 4], [0, 4], [0, -1], 0.4);
  assert.ok(Math.abs(Math.hypot(0.3, -d) - 0.4) < 1e-12);
});

test("the_bare_fist_is_a_punch_in_a_cause", () => {
  assert.equal(Mortal.cause({ weapon: "fist", cause: "brain", contact: "blunt" }), "Skull crushed by a punch");
});

test("a_click_before_the_new_holds_arrive_starts_nothing", () => {
  assert.equal(Mortal.losesSwing({ sent: false, stage: "windup", held: true, same: true, can: false }), true);
});

test("the_bare_fist_wording_for_heart_head_and_the_default", () => {
  const c = (cause, contact) => Mortal.cause({ weapon: "fist", cause, contact });
  assert.equal(c("heart", "blunt"), "Chest crushed by a punch");
  assert.equal(c("head", "blunt"), "Decapitated by a punch");
  assert.equal(c("other", "blunt"), "Killed by a punch");
});

// (creatures 5, design 11.3) The death screen names the killer's kind when
// told it: the weapon is theirs; not told, as before.
test("the_death_screen_names_the_killers_kind", () => {
  assert.equal(Mortal.cause({ cause: "head", weapon: "axe" }, "orc"), "Decapitated by the orc's axe");
  assert.equal(Mortal.cause({ cause: "bled", weapon: "broadsword", part: null }, "skeleton"), "Bled out from the skeleton's sword wound");
  assert.equal(Mortal.cause({ cause: "brain", contact: "piercing", eye: true, weapon: "dagger" }, "woman"), "The woman's dagger thrust through the eye");
  assert.equal(Mortal.cause({ cause: "brain", contact: "blunt", weapon: "fist" }, "automaton"), "Skull crushed by the automaton's punch");
  assert.equal(Mortal.cause({ cause: "suffocated", how: "drowned" }, "undead"), "Drowned");
  assert.equal(Mortal.screen("dead", { cause: "head", weapon: "spear" }, "undead woman").sub, "Decapitated by the undead woman's spear");
  assert.equal(Mortal.cause({ cause: "head", weapon: "spear" }), "Decapitated by a spear");
});
