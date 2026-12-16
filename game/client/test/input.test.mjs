import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

load(["movement.js", "input.js"]);
const { Input } = window;

test("wasd_maps_to_axes", () => {
  const i = Input.create();
  Input.keyDown(i, "KeyW", 0, false);
  assert.equal(Input.sample(i).fwd, 1);
  Input.keyDown(i, "KeyS", 10, false);
  assert.equal(Input.sample(i).fwd, 0);
  Input.keyUp(i, "KeyW", 20);
  assert.equal(Input.sample(i).fwd, -1);
  Input.keyUp(i, "KeyS", 30);
  Input.keyDown(i, "KeyA", 40, false);
  assert.equal(Input.sample(i).side, -1);
  Input.keyDown(i, "KeyD", 50, false);
  assert.equal(Input.sample(i).side, 0);
  Input.keyUp(i, "KeyA", 60);
  assert.equal(Input.sample(i).side, 1);
});

test("sample_reports_yaw_and_jump", () => {
  const i = Input.create();
  Input.mouse(i, 100, 0, 1);
  Input.keyDown(i, "Space", 0, false);
  const s = Input.sample(i);
  assert.equal(s.jump, true);
  assert.ok(Math.abs(s.yaw - 0.1) < 1e-9);
  Input.keyUp(i, "Space", 5);
  assert.equal(Input.sample(i).jump, false);
});

test("key_repeat_is_not_a_tap", () => {
  const i = Input.create();
  Input.keyDown(i, "KeyW", 0, false);
  for (let t = 30; t < 600; t += 30) Input.keyDown(i, "KeyW", t, true);
  assert.equal(Input.sample(i).boost, null);
  Input.keyUp(i, "KeyW", 600);
  Input.keyDown(i, "KeyW", 650, true);
  assert.equal(Input.sample(i).boost, null);
});

test("double_tap_sets_boost_once", () => {
  const i = Input.create();
  Input.keyDown(i, "KeyW", 0, false);
  Input.keyUp(i, "KeyW", 60);
  Input.keyDown(i, "KeyW", 120, false);
  assert.equal(Input.sample(i).boost, "KeyW");
  assert.equal(Input.sample(i).boost, null);
});

test("release_all_clears_held_keys", () => {
  const i = Input.create();
  Input.keyDown(i, "KeyW", 0, false);
  Input.keyDown(i, "Space", 0, false);
  Input.releaseAll(i);
  const s = Input.sample(i);
  assert.equal(s.fwd, 0);
  assert.equal(s.jump, false);
  // A release arriving afterwards (the key's keyup) is harmless.
  Input.keyUp(i, "KeyW", 100);
  assert.equal(Input.sample(i).fwd, 0);
});

test("pitch_is_clamped", () => {
  const i = Input.create();
  Input.mouse(i, 0, 1e6, 1);
  assert.equal(i.pitch, 1.55);
  Input.mouse(i, 0, -1e9, 1);
  assert.equal(i.pitch, -1.55);
  Input.mouse(i, 0, 500, 2);
  assert.ok(Math.abs(i.pitch - (-1.55 + 1)) < 1e-9);
});

test("v_toggles_camera", () => {
  const i = Input.create();
  assert.equal(i.third, false);
  Input.keyDown(i, "KeyV", 0, false);
  assert.equal(i.third, true);
  Input.keyDown(i, "KeyV", 50, true);
  assert.equal(i.third, true);
  Input.keyDown(i, "KeyV", 100, false);
  assert.equal(i.third, false);
});

test("backquote_toggles_panel", () => {
  const i = Input.create();
  assert.equal(i.panel, false);
  Input.keyDown(i, "Backquote", 0, false);
  assert.equal(i.panel, true);
  Input.keyDown(i, "Backquote", 100, false);
  assert.equal(i.panel, false);
});

test("opening_the_panel_releases_held_keys", () => {
  const i = Input.create();
  Input.keyDown(i, "KeyW", 0, false);
  Input.keyDown(i, "Backquote", 10, false);
  assert.equal(Input.sample(i).fwd, 0);
});

test("j_is_held_for_the_joint_demo_and_moves_nothing", () => {
  const i = Input.create();
  Input.keyDown(i, "KeyJ", 0, false);
  assert.ok(i.held.has("KeyJ"));
  const s = Input.sample(i);
  assert.deepEqual([s.fwd, s.side, s.jump, s.boost], [0, 0, false, null]);
  Input.keyUp(i, "KeyJ", 10);
  assert.ok(!i.held.has("KeyJ"));
  Input.keyDown(i, "KeyJ", 20, false);
  Input.keyDown(i, "Backquote", 30, false); // opening the panel lets go
  assert.ok(!i.held.has("KeyJ"));
});

const L = (kind = "light") => ({ hand: "left", kind });
const R = (kind = "light") => ({ hand: "right", kind });

test("mouse_buttons_make_attacks", () => {
  const i = Input.create();
  i.locked = true;
  Input.mouseDown(i, 0);
  assert.deepEqual(Input.takeAttack(i), L());
  assert.equal(Input.takeAttack(i), null, "taken once");
  Input.mouseDown(i, 2);
  assert.deepEqual(Input.takeAttack(i), R());
  Input.mouseDown(i, 1);
  assert.equal(Input.takeAttack(i), null, "the middle button does nothing");
  i.locked = false;
  Input.mouseDown(i, 0);
  assert.equal(Input.takeAttack(i), null, "nothing while unlocked");
  i.locked = true;
  Input.keyDown(i, "Backquote", 0, false);
  Input.mouseDown(i, 2);
  assert.equal(Input.takeAttack(i), null, "nothing with the panel open");
});

test("z_is_the_unlocked_left_hand", () => {
  const i = Input.create();
  Input.keyDown(i, "KeyZ", 0, false);
  assert.deepEqual(Input.takeAttack(i), L());
  Input.keyDown(i, "KeyG", 10, false);
  assert.deepEqual(Input.takeAttack(i), R());
  Input.keyDown(i, "KeyG", 20, true);
  assert.equal(Input.takeAttack(i), null, "a held key does not repeat");
  i.panel = true;
  Input.keyDown(i, "KeyZ", 30, false);
  assert.equal(Input.takeAttack(i), null, "nothing with the panel open");
  // opening the panel drops an attack not yet taken
  i.panel = false;
  Input.keyDown(i, "KeyZ", 40, false);
  Input.keyDown(i, "Backquote", 50, false);
  assert.equal(Input.takeAttack(i), null);
});

// -- block, crouch and the clone's test guard (held keys) -----------------

test("f_blocks_and_no_longer_attacks", () => {
  const i = Input.create();
  assert.equal(Input.blockHeld(i), false);
  Input.keyDown(i, "KeyF", 0, false);
  assert.equal(Input.takeAttack(i), null, "F asks for no attack");
  assert.equal(Input.attackHeld(i, "left") || Input.attackHeld(i, "right"), false, "F holds no attack");
  assert.equal(Input.blockHeld(i), true, "F is held: the block");
  Input.keyDown(i, "KeyF", 40, true); // the key's repeats change nothing
  assert.equal(Input.blockHeld(i), true);
  assert.equal(Input.crouchHeld(i), false);
  assert.equal(Input.cloneGuardHeld(i), false);
  assert.deepEqual([Input.sample(i).fwd, Input.sample(i).side, Input.sample(i).jump], [0, 0, false], "it moves nothing");
  Input.keyUp(i, "KeyF", 500);
  assert.equal(Input.blockHeld(i), false);
  // locked, with the left button down too: F is still only the block
  i.locked = true;
  Input.mouseDown(i, 0);
  assert.deepEqual(Input.takeAttack(i), L());
  Input.keyDown(i, "KeyF", 600, false);
  assert.equal(Input.takeAttack(i), null);
  assert.equal(Input.blockHeld(i), true);
  assert.equal(Input.attackHeld(i, "left"), true, "the button's attack, not F's");
});

test("c_and_b_are_held_keys", () => {
  const i = Input.create();
  for (const [code, held, others] of [
    ["KeyC", Input.crouchHeld, [Input.blockHeld, Input.cloneGuardHeld]],
    ["KeyB", Input.cloneGuardHeld, [Input.blockHeld, Input.crouchHeld]],
  ]) {
    assert.equal(held(i), false, code);
    Input.keyDown(i, code, 0, false);
    assert.equal(held(i), true, `${code} down`);
    for (const o of others) assert.equal(o(i), false, `${code} holds only itself`);
    assert.equal(Input.takeAttack(i), null, `${code} asks for no attack`);
    assert.equal(Input.takeTest(i), null, `${code} asks for no test swing`);
    const s = Input.sample(i);
    assert.deepEqual([s.fwd, s.side, s.jump, s.boost, s.walk], [0, 0, false, null, true], `${code} moves nothing`);
    Input.keyDown(i, code, 40, true);
    assert.equal(held(i), true, `${code} repeating`);
    Input.keyUp(i, code, 100);
    assert.equal(held(i), false, `${code} up`);
  }
  // all three at once, each let go on its own
  for (const code of ["KeyF", "KeyC", "KeyB"]) Input.keyDown(i, code, 200, false);
  assert.deepEqual([Input.blockHeld(i), Input.crouchHeld(i), Input.cloneGuardHeld(i)], [true, true, true]);
  Input.keyUp(i, "KeyC", 300);
  assert.deepEqual([Input.blockHeld(i), Input.crouchHeld(i), Input.cloneGuardHeld(i)], [true, false, true]);
});

test("block_crouch_and_clone_guard_are_let_go_with_everything_else", () => {
  for (const [what, letGo] of [
    ["focus or pointer lock lost", (i) => Input.releaseAll(i)],
    ["the panel opened", (i) => Input.keyDown(i, "Backquote", 300, false)],
  ]) {
    const i = Input.create();
    for (const code of ["KeyF", "KeyC", "KeyB", "KeyW"]) Input.keyDown(i, code, 0, false);
    letGo(i);
    assert.deepEqual([Input.blockHeld(i), Input.crouchHeld(i), Input.cloneGuardHeld(i)], [false, false, false], what);
    assert.equal(Input.sample(i).fwd, 0, what);
    // their own releases, arriving later, are harmless
    for (const code of ["KeyF", "KeyC", "KeyB"]) Input.keyUp(i, code, 400);
    assert.deepEqual([Input.blockHeld(i), Input.crouchHeld(i), Input.cloneGuardHeld(i)], [false, false, false], what);
  }
});

test("held_keys_ignore_the_panel_and_modifiers", () => {
  const i = Input.create();
  // Ctrl/Meta/Alt + F (find), C (copy), B: the browser's
  for (const code of ["KeyF", "KeyC", "KeyB"]) Input.keyDown(i, code, 0, false, true);
  assert.deepEqual([Input.blockHeld(i), Input.crouchHeld(i), Input.cloneGuardHeld(i)], [false, false, false], "modified");
  // with the panel open, keys belong to its fields
  i.panel = true;
  for (const code of ["KeyF", "KeyC", "KeyB"]) Input.keyDown(i, code, 10, false);
  assert.deepEqual([Input.blockHeld(i), Input.crouchHeld(i), Input.cloneGuardHeld(i)], [false, false, false], "the panel open");
  // closed again and plain: held (no modifiers given counts as none)
  i.panel = false;
  for (const code of ["KeyF", "KeyC", "KeyB"]) Input.keyDown(i, code, 20, false);
  assert.deepEqual([Input.blockHeld(i), Input.crouchHeld(i), Input.cloneGuardHeld(i)], [true, true, true], "plain");
});

test("r_requests_a_reload_once", () => {
  const i = Input.create();
  assert.equal(Input.takeReload(i), false);
  Input.keyDown(i, "KeyR", 0, false);
  assert.equal(Input.takeReload(i), true);
  assert.equal(Input.takeReload(i), false);
  Input.keyDown(i, "KeyR", 10, true);
  assert.equal(Input.takeReload(i), false, "a held key does not repeat");
  i.locked = true;
  Input.keyDown(i, "KeyR", 20, false);
  assert.equal(Input.takeReload(i), true, "locked or not");
});

test("escape_asks_for_the_menu_unless_it_closes_the_doll", () => {
  const i = Input.create();
  Input.keyDown(i, "Escape", 1000, false);
  assert.equal(Input.takeMenu(i), "toggle");
  Input.keyDown(i, "Tab", 2000, false);
  Input.keyDown(i, "Escape", 3000, false);
  assert.equal(i.tab, false);
  assert.equal(Input.takeMenu(i), null, "the Escape that closed the doll");
  i.lockLostAt = 4000;
  Input.keyDown(i, "Escape", 4100, false);
  assert.equal(Input.takeMenu(i), null, "the Escape that let go of the lock asked already");
});

test("shortcuts_with_ctrl_meta_or_alt_are_not_game_keys", () => {
  const i = Input.create();
  for (const code of ["KeyZ", "KeyG", "KeyR"]) Input.keyDown(i, code, 0, false, true);
  assert.equal(Input.takeAttack(i), null, "Ctrl+Z (undo), Ctrl+G, Cmd+R (reload) do not attack");
  assert.equal(Input.takeReload(i), false);
  Input.keyDown(i, "KeyG", 0, false, false);
  assert.deepEqual(Input.takeAttack(i), R(), "plain G still attacks");
  Input.keyDown(i, "KeyR", 0, false);
  assert.equal(Input.takeReload(i), true, "no modifiers given counts as none");
});

// -- held attacks ----------------------------------------------------------

test("attack_buttons_are_held_until_released", () => {
  const i = Input.create();
  i.locked = true;
  assert.equal(Input.attackHeld(i, "left"), false);
  Input.mouseDown(i, 0);
  assert.deepEqual(Input.takeAttack(i), L());
  assert.equal(Input.attackHeld(i, "left"), true, "still down after the press is taken");
  assert.equal(Input.attackHeld(i, "right"), false);
  Input.mouseUp(i, 0);
  assert.equal(Input.attackHeld(i, "left"), false);
  Input.mouseDown(i, 2);
  assert.equal(Input.attackHeld(i, "right"), true);
  Input.mouseUp(i, 2);
  assert.equal(Input.attackHeld(i, "right"), false);
  // a release with no press is harmless; the middle button is no attack
  Input.mouseUp(i, 0);
  Input.mouseDown(i, 1);
  assert.equal(Input.attackHeld(i, "left") || Input.attackHeld(i, "right"), false);
  // nothing is held from a press that did not count
  i.locked = false;
  Input.mouseDown(i, 0);
  assert.equal(Input.attackHeld(i, "left"), false, "unlocked");
});

test("z_and_g_hold_and_release_like_the_mouse_buttons", () => {
  const i = Input.create();
  Input.keyDown(i, "KeyG", 0, false);
  assert.deepEqual(Input.takeAttack(i), R());
  assert.equal(Input.attackHeld(i, "right"), true);
  Input.keyDown(i, "KeyG", 40, true); // the key's repeats change nothing
  assert.equal(Input.attackHeld(i, "right"), true);
  assert.equal(Input.takeAttack(i), null);
  Input.keyUp(i, "KeyG", 500);
  assert.equal(Input.attackHeld(i, "right"), false);
  Input.keyDown(i, "KeyZ", 600, false);
  assert.deepEqual(Input.takeAttack(i), L());
  assert.equal(Input.attackHeld(i, "left"), true);
  Input.keyUp(i, "KeyZ", 900);
  assert.equal(Input.attackHeld(i, "left"), false);
  // G and the right button both hold the right hand: it is held while either is
  i.locked = true;
  Input.keyDown(i, "KeyG", 1000, false);
  Input.mouseDown(i, 2);
  Input.keyUp(i, "KeyG", 1100);
  assert.equal(Input.attackHeld(i, "right"), true, "the button is still down");
  Input.mouseUp(i, 2);
  assert.equal(Input.attackHeld(i, "right"), false);
  // a modified key holds nothing
  Input.keyDown(i, "KeyG", 1200, false, true);
  assert.equal(Input.attackHeld(i, "right"), false);
});

test("losing_focus_or_the_lock_and_opening_the_panel_cancel_a_hold", () => {
  for (const [what, cancel] of [
    ["focus or pointer lock lost", (i) => Input.releaseAll(i)],
    ["the panel opened", (i) => Input.keyDown(i, "Backquote", 300, false)],
  ]) {
    const i = Input.create();
    i.locked = true;
    assert.equal(Input.takeCancel(i), false, what);
    Input.mouseDown(i, 2);
    Input.keyDown(i, "KeyZ", 0, false);
    cancel(i);
    assert.equal(Input.attackHeld(i, "right"), false, what);
    assert.equal(Input.attackHeld(i, "left"), false, what);
    assert.equal(Input.takeCancel(i), true, what);
    assert.equal(Input.takeCancel(i), false, `${what}: taken once`);
    // the button's own release, arriving later, is harmless
    Input.mouseUp(i, 2);
    Input.keyUp(i, "KeyZ", 400);
    assert.equal(Input.takeCancel(i), false, what);
  }
});

test("V cycles three views and third is true only in third person", () => {
  const i = Input.create();
  assert.equal(i.view, "first");
  assert.equal(i.third, false);
  const seen = [];
  for (let n = 0; n < 4; n++) {
    Input.keyDown(i, "KeyV", n, false);
    seen.push([i.view, i.third, Input.over(i)]);
  }
  assert.deepEqual(seen, [["third", true, false], ["over", false, true], ["first", false, false], ["third", true, false]]);
  Input.keyDown(i, "KeyV", 9, true); // a repeat does nothing
  assert.equal(i.view, "third");
});

test("in overhead a button attacks without the lock, and not with the panel open", () => {
  const i = Input.create();
  Input.mouseDown(i, 0);
  assert.equal(Input.takeAttack(i), null); // first person, unlocked
  Input.keyDown(i, "KeyV", 0, false);
  Input.keyDown(i, "KeyV", 1, false);
  assert.equal(i.view, "over");
  Input.mouseDown(i, 2);
  assert.deepEqual(Input.takeAttack(i), R());
  assert.equal(Input.attackHeld(i, "right"), true);
  Input.mouseUp(i, 2);
  Input.mouseDown(i, 0);
  assert.deepEqual(Input.takeAttack(i), L());
  Input.mouseUp(i, 0);
  Input.keyDown(i, "Backquote", 2, false);
  Input.mouseDown(i, 0);
  assert.equal(Input.takeAttack(i), null);
  assert.equal(Input.attackHeld(i, "left"), false);
});

test("look deltas do not turn the view in overhead", () => {
  const i = Input.create();
  Input.keyDown(i, "KeyV", 0, false);
  Input.keyDown(i, "KeyV", 1, false);
  Input.mouse(i, 100, 50, 2);
  assert.equal(i.yaw, 0);
  assert.equal(i.pitch, 0);
  Input.keyDown(i, "KeyV", 2, false); // back to first
  Input.mouse(i, 100, 0, 1);
  assert.ok(Math.abs(i.yaw - 0.1) < 1e-9);
});

test("sample takes a movement yaw", () => {
  const i = Input.create();
  Input.mouse(i, 100, 0, 1);
  assert.ok(Math.abs(Input.sample(i).yaw - 0.1) < 1e-9);
  assert.equal(Input.sample(i, 0).yaw, 0);
  assert.equal(Input.sample(i, 1.5).yaw, 1.5);
  assert.ok(Math.abs(Input.sample(i, NaN).yaw - 0.1) < 1e-9);
  assert.ok(Math.abs(Input.sample(i, undefined).yaw - 0.1) < 1e-9);
});

test("the cursor is unknown until it moves over the canvas", () => {
  const i = Input.create();
  assert.equal(i.cursor.known, false);
  Input.cursorAt(i, 120.5, 40);
  assert.deepEqual({ ...i.cursor }, { x: 120.5, y: 40, known: true });
  Input.cursorLost(i);
  assert.equal(i.cursor.known, false);
  Input.cursorAt(i, 3, 4);
  assert.deepEqual({ ...i.cursor }, { x: 3, y: 4, known: true });
});

test("V while an attack button is held keeps it held", () => {
  const i = Input.create();
  i.locked = true;
  Input.mouseDown(i, 0);
  Input.takeAttack(i);
  Input.keyDown(i, "KeyV", 0, false); // third
  Input.keyDown(i, "KeyV", 1, false); // over
  assert.equal(i.view, "over");
  assert.equal(Input.attackHeld(i, "left"), true);
  assert.equal(Input.takeCancel(i), false);
  // leaving overhead keeps it too; the button's release still ends the charge
  Input.keyDown(i, "KeyV", 2, false);
  assert.equal(i.view, "first");
  assert.equal(Input.attackHeld(i, "left"), true);
  assert.equal(Input.takeCancel(i), false);
  Input.mouseUp(i, 0);
  assert.equal(Input.attackHeld(i, "left"), false);
  // a real blur still releases everything
  Input.mouseDown(i, 2);
  Input.releaseAll(i);
  assert.equal(Input.attackHeld(i, "right"), false);
  assert.equal(Input.takeCancel(i), true);
});

test("Z and G attack in every view", () => {
  const i = Input.create();
  for (const view of ["first", "third", "over"]) {
    assert.equal(i.view, view);
    Input.keyDown(i, "KeyZ", 0, false);
    assert.deepEqual(Input.takeAttack(i), L());
    Input.keyUp(i, "KeyZ", 1);
    Input.keyDown(i, "KeyG", 2, false);
    assert.deepEqual(Input.takeAttack(i), R());
    Input.keyUp(i, "KeyG", 3);
    Input.keyDown(i, "KeyV", 4, false);
  }
});

test("[ and ] are one-shot eye requests, not with the panel open", () => {
  const i = Input.create();
  assert.equal(Input.takeEye(i), null);
  Input.keyDown(i, "BracketLeft", 0, false);
  assert.equal(Input.takeEye(i), "left");
  assert.equal(Input.takeEye(i), null, "taken once");
  Input.keyDown(i, "BracketRight", 10, false);
  assert.equal(Input.takeEye(i), "right");
  Input.keyDown(i, "BracketRight", 20, true);
  assert.equal(Input.takeEye(i), null, "a key repeat asks nothing");
  Input.keyDown(i, "BracketLeft", 30, false, true);
  assert.equal(Input.takeEye(i), null, "not with Ctrl, Meta or Alt");
  Input.keyDown(i, "Backquote", 40, false);
  Input.keyDown(i, "BracketLeft", 50, false);
  assert.equal(Input.takeEye(i), null, "not with the panel open");
  Input.keyDown(i, "Backquote", 60, false);
  Input.keyDown(i, "BracketLeft", 70, false);
  assert.equal(Input.takeEye(i), "left");
  assert.equal(i.held.has("BracketLeft"), false, "not a held key");
});

test("moving is at a walk unless Shift is held", () => {
  const i = Input.create();
  Input.keyDown(i, "KeyW", 0, false, false);
  assert.equal(Input.sample(i).walk, true);
  Input.keyDown(i, "ShiftLeft", 10, false, false);
  assert.equal(Input.sample(i).walk, false);
  Input.keyUp(i, "ShiftLeft", 20);
  assert.equal(Input.sample(i).walk, true);
  Input.keyDown(i, "ShiftRight", 30, false, false);
  assert.equal(Input.sample(i).walk, false);
  Input.releaseAll(i);
  assert.equal(Input.sample(i).walk, true);
});

test("K and L are one-shot test strikes, not with the panel open or a modifier", () => {
  const i = Input.create();
  assert.equal(Input.takeTest(i), null);
  Input.keyDown(i, "KeyK", 0, false);
  assert.equal(Input.takeTest(i), "light");
  assert.equal(Input.takeTest(i), null, "taken once");
  Input.keyDown(i, "KeyL", 10, false);
  assert.equal(Input.takeTest(i), "heavy");
  Input.keyDown(i, "KeyL", 20, true);
  assert.equal(Input.takeTest(i), null, "a key repeat asks nothing");
  Input.keyDown(i, "KeyK", 30, false, true);
  assert.equal(Input.takeTest(i), null, "not with Ctrl, Meta or Alt");
  Input.keyDown(i, "Backquote", 40, false);
  Input.keyDown(i, "KeyK", 50, false);
  Input.keyDown(i, "KeyL", 55, false);
  assert.equal(Input.takeTest(i), null, "not with the panel open");
  Input.keyDown(i, "Backquote", 60, false);
  Input.keyDown(i, "KeyL", 70, false);
  assert.equal(Input.takeTest(i), "heavy");
  assert.equal(i.held.has("KeyK") || i.held.has("KeyL"), false, "not held keys");
  assert.equal(Input.takeAttack(i), null, "not the player's own attack");
});

test("H asks for the test blow at the hand", () => {
  const i = Input.create();
  Input.keyDown(i, "KeyH", 0, false);
  assert.equal(Input.takeTest(i), "hand");
  assert.equal(Input.takeTest(i), null, "taken once");
  Input.keyDown(i, "KeyH", 10, false, true);
  assert.equal(Input.takeTest(i), null, "not with a modifier");
  i.panel = true;
  Input.keyDown(i, "KeyH", 20, false);
  assert.equal(Input.takeTest(i), null, "not with the panel open");
});

test("p_toggles_the_clone_once_per_press", () => {
  const i = Input.create();
  assert.equal(Input.takeMode(i), false);
  Input.keyDown(i, "KeyP", 0, false);
  assert.equal(Input.takeMode(i), true);
  assert.equal(Input.takeMode(i), false, "taken once");
  Input.keyDown(i, "KeyP", 10, true);
  assert.equal(Input.takeMode(i), false, "a repeat asks nothing");
  Input.keyUp(i, "KeyP", 20);
  Input.keyDown(i, "KeyP", 30, false, true);
  assert.equal(Input.takeMode(i), false, "not with a modifier");
  // two presses before a frame takes it are still one toggle asked
  Input.keyDown(i, "KeyP", 40, false);
  Input.keyDown(i, "KeyP", 50, false);
  assert.equal(Input.takeMode(i), true);
  assert.equal(Input.takeMode(i), false);
  Input.keyDown(i, "Backquote", 60, false);
  Input.keyDown(i, "KeyP", 70, false);
  assert.equal(Input.takeMode(i), false, "not with the panel open");
  assert.equal(i.held.has("KeyP"), false, "P is not a held key");
});

test("t_asks_for_the_clones_dash_once", () => {
  const i = Input.create();
  assert.equal(Input.takeCloneDash(i), false);
  Input.keyDown(i, "KeyT", 0, false);
  assert.equal(Input.takeCloneDash(i), true);
  assert.equal(Input.takeCloneDash(i), false, "taken once");
  // its own flag: not K/L's slot, not a held key, not the player's attack or move
  Input.keyDown(i, "KeyT", 10, false);
  Input.keyDown(i, "KeyK", 12, false);
  assert.equal(Input.takeTest(i), "light", "K is not overwritten");
  assert.equal(Input.takeCloneDash(i), true, "nor T by K");
  assert.equal(i.held.has("KeyT"), false, "not held");
  assert.equal(Input.takeAttack(i), null);
  const s = Input.sample(i);
  assert.deepEqual([s.fwd, s.side, s.jump, s.boost], [0, 0, false, null]);
  Input.keyDown(i, "KeyT", 20, true);
  assert.equal(Input.takeCloneDash(i), false, "a key repeat asks nothing");
  Input.keyDown(i, "KeyT", 30, false, true);
  assert.equal(Input.takeCloneDash(i), false, "not with Ctrl, Meta or Alt");
  Input.keyDown(i, "Backquote", 40, false);
  Input.keyDown(i, "KeyT", 50, false);
  assert.equal(Input.takeCloneDash(i), false, "not with the panel open");
  Input.keyDown(i, "Backquote", 60, false);
  Input.keyDown(i, "KeyT", 70, false);
  assert.equal(Input.takeCloneDash(i), true);
});


// -- the buttons are hands (3D-1) -------------------------------------------

test("left_click_is_the_left_hand_and_right_click_the_right", () => {
  const i = Input.create();
  i.locked = true;
  Input.mouseDown(i, 0);
  assert.deepEqual(Input.takeAttack(i), { hand: "left", kind: "light" });
  Input.mouseUp(i, 0);
  Input.mouseDown(i, 2);
  assert.deepEqual(Input.takeAttack(i), { hand: "right", kind: "light" });
  Input.mouseUp(i, 2);
  Input.mouseDown(i, 1);
  assert.equal(Input.takeAttack(i), null, "the middle button is no hand");
  assert.deepEqual(Input.HAND_BUTTONS, { 0: "left", 2: "right" });
});

test("x_held_makes_the_press_heavy", () => {
  const i = Input.create();
  i.locked = true;
  assert.equal(Input.HEAVY_KEY, "KeyX");
  Input.keyDown(i, "KeyX", 0, false);
  assert.equal(Input.heavyHeld(i), true);
  Input.mouseDown(i, 0);
  assert.deepEqual(Input.takeAttack(i), { hand: "left", kind: "heavy" });
  Input.mouseDown(i, 2);
  assert.deepEqual(Input.takeAttack(i), { hand: "right", kind: "heavy" });
  Input.keyDown(i, "KeyG", 10, false);
  assert.deepEqual(Input.takeAttack(i), { hand: "right", kind: "heavy" }, "G too");
  Input.keyUp(i, "KeyX", 20);
  assert.equal(Input.heavyHeld(i), false);
  Input.mouseUp(i, 0);
  Input.mouseDown(i, 0);
  assert.deepEqual(Input.takeAttack(i), { hand: "left", kind: "light" }, "X let go: light again");
});

test("x_pressed_after_the_click_does_not_change_it", () => {
  const i = Input.create();
  i.locked = true;
  Input.mouseDown(i, 2);
  Input.keyDown(i, "KeyX", 5, false);
  assert.deepEqual(Input.takeAttack(i), { hand: "right", kind: "light" });
  assert.equal(Input.attackHeld(i, "right"), true, "still charging");
});

test("x_alone_attacks_nothing", () => {
  const i = Input.create();
  i.locked = true;
  Input.keyDown(i, "KeyX", 0, false);
  assert.equal(Input.takeAttack(i), null);
  assert.equal(Input.attackHeld(i, "left") || Input.attackHeld(i, "right"), false);
  assert.equal(Input.takeHand(i), null);
  const s = Input.sample(i);
  assert.deepEqual([s.fwd, s.side, s.jump, s.boost], [0, 0, false, null], "it moves nothing");
  Input.keyDown(i, "KeyX", 40, true);
  assert.equal(Input.takeAttack(i), null, "nor do its repeats");
});

test("z_and_g_are_the_hands_without_the_lock", () => {
  const i = Input.create();
  assert.deepEqual(Input.HAND_KEYS, { KeyZ: "left", KeyG: "right" });
  Input.mouseDown(i, 0);
  assert.equal(Input.takeAttack(i), null, "the buttons need the lock in first person");
  Input.keyDown(i, "KeyZ", 0, false);
  assert.deepEqual(Input.takeAttack(i), { hand: "left", kind: "light" });
  Input.keyDown(i, "KeyX", 5, false);
  Input.keyDown(i, "KeyG", 10, false);
  assert.deepEqual(Input.takeAttack(i), { hand: "right", kind: "heavy" });
});

test("holding_a_press_is_held_for_its_hand_only", () => {
  const i = Input.create();
  i.locked = true;
  Input.mouseDown(i, 0);
  Input.takeAttack(i);
  assert.deepEqual([Input.attackHeld(i, "left"), Input.attackHeld(i, "right")], [true, false]);
  Input.keyDown(i, "KeyZ", 0, false); // the left hand's other control
  Input.mouseUp(i, 0);
  assert.equal(Input.attackHeld(i, "left"), true, "Z still holds the left");
  Input.keyUp(i, "KeyZ", 10);
  assert.equal(Input.attackHeld(i, "left"), false);
  Input.keyDown(i, "KeyG", 20, false);
  assert.deepEqual([Input.attackHeld(i, "left"), Input.attackHeld(i, "right")], [false, true]);
  // X held is not a hand held
  Input.keyUp(i, "KeyG", 30);
  Input.keyDown(i, "KeyX", 40, false);
  assert.deepEqual([Input.attackHeld(i, "left"), Input.attackHeld(i, "right")], [false, false]);
});

test("a_click_while_e_is_held_is_a_take_and_never_an_attack", () => {
  const i = Input.create();
  i.locked = true;
  assert.equal(Input.takeHand(i), null);
  Input.keyDown(i, "KeyE", 0, false);
  Input.mouseDown(i, 0);
  assert.equal(Input.takeAttack(i), null, "no attack");
  assert.equal(Input.attackHeld(i, "left"), false, "not held");
  assert.equal(Input.takeHand(i), "left");
  assert.equal(Input.takeHand(i), null, "taken once");
  Input.mouseUp(i, 0);
  Input.keyDown(i, "KeyX", 5, false);
  Input.keyDown(i, "KeyG", 10, false);
  assert.equal(Input.takeAttack(i), null, "with X held neither");
  assert.equal(Input.takeHand(i), "right");
  // the panel and modifiers block a take as they block an attack
  Input.keyUp(i, "KeyG", 20);
  Input.keyDown(i, "KeyG", 30, false, true);
  assert.equal(Input.takeHand(i), null, "modified");
  i.locked = false;
  Input.mouseDown(i, 2);
  assert.equal(Input.takeHand(i), null, "the button unlocked in first person");
});

test("letting_go_of_e_with_a_button_down_starts_no_attack", () => {
  const i = Input.create();
  i.locked = true;
  Input.keyDown(i, "KeyE", 0, false);
  Input.mouseDown(i, 2);
  Input.keyDown(i, "KeyZ", 5, false);
  assert.equal(Input.takeHand(i), "left", "the last press");
  Input.keyUp(i, "KeyE", 10);
  assert.equal(Input.takeAttack(i), null);
  assert.equal(Input.attackHeld(i, "left") || Input.attackHeld(i, "right"), false);
  Input.mouseUp(i, 2);
  Input.keyUp(i, "KeyZ", 20);
  assert.equal(Input.takeAttack(i), null);
});

test("a_button_down_before_e_keeps_charging_and_takes_nothing", () => {
  const i = Input.create();
  i.locked = true;
  Input.mouseDown(i, 2);
  assert.deepEqual(Input.takeAttack(i), { hand: "right", kind: "light" });
  Input.keyDown(i, "KeyE", 10, false);
  assert.equal(Input.attackHeld(i, "right"), true, "still charging");
  assert.equal(Input.takeHand(i), null);
  Input.keyUp(i, "KeyE", 20);
  assert.equal(Input.attackHeld(i, "right"), true);
  assert.equal(Input.takeAttack(i), null);
  Input.mouseUp(i, 2);
  assert.equal(Input.attackHeld(i, "right"), false);
});

test("the_panel_and_modifiers_block_presses_as_before", () => {
  const i = Input.create();
  i.locked = true;
  // Ctrl/Meta/Alt + Z (undo), G, X (cut): the browser's
  for (const code of ["KeyX", "KeyZ", "KeyG"]) Input.keyDown(i, code, 0, false, true);
  assert.equal(Input.heavyHeld(i), false, "a modified X is not held");
  assert.equal(Input.takeAttack(i), null);
  assert.equal(Input.attackHeld(i, "left") || Input.attackHeld(i, "right"), false);
  i.panel = true;
  Input.keyDown(i, "KeyX", 10, false);
  Input.keyDown(i, "KeyZ", 10, false);
  Input.mouseDown(i, 2);
  assert.equal(Input.heavyHeld(i), false, "X with the panel open");
  assert.equal(Input.takeAttack(i), null, "nothing with the panel open");
  assert.equal(Input.takeHand(i), null);
  i.panel = false;
  Input.keyDown(i, "KeyX", 20, false);
  Input.keyDown(i, "KeyZ", 20, false);
  assert.deepEqual(Input.takeAttack(i), { hand: "left", kind: "heavy" }, "plain and closed");
});

test("everything_is_let_go_together", () => {
  for (const [what, letGo] of [
    ["focus or pointer lock lost", (i) => Input.releaseAll(i)],
    ["the panel opened", (i) => Input.keyDown(i, "Backquote", 300, false)],
  ]) {
    const i = Input.create();
    i.locked = true;
    Input.keyDown(i, "KeyX", 0, false);
    Input.mouseDown(i, 0);
    Input.keyDown(i, "KeyG", 0, false);
    Input.keyDown(i, "KeyE", 5, false);
    Input.mouseDown(i, 2); // a take not yet taken
    letGo(i);
    assert.equal(Input.heavyHeld(i), false, what);
    assert.deepEqual([Input.attackHeld(i, "left"), Input.attackHeld(i, "right")], [false, false], what);
    assert.equal(Input.takeAttack(i), null, what);
    assert.equal(Input.takeHand(i), null, what);
    assert.equal(i.held.has("KeyE"), false, what);
    assert.equal(Input.takeCancel(i), true, what);
  }
});

// --- carried from Task 4's review, and N (3D-1 Task 7) ---

test("a_heavy_press_stays_heavy_when_x_is_let_go_mid_charge", () => {
  const i = Input.create();
  i.locked = true;
  Input.keyDown(i, "KeyX", 0, false);
  Input.mouseDown(i, 2);
  assert.deepEqual(Input.takeAttack(i), { hand: "right", kind: "heavy" });
  Input.keyUp(i, "KeyX", 100); // let go while the button still charges
  assert.equal(Input.attackHeld(i, "right"), true, "still held: still charging");
  assert.equal(Input.takeAttack(i), null, "no new press, nothing turns light");
  Input.mouseUp(i, 2);
  assert.equal(Input.attackHeld(i, "right"), false);
});

test("both_buttons_held_are_each_held_for_their_own_hand", () => {
  const i = Input.create();
  i.locked = true;
  Input.mouseDown(i, 0);
  Input.mouseDown(i, 2);
  assert.deepEqual(Input.takeAttack(i), { hand: "right", kind: "light" }, "the last press is the one asked");
  assert.equal(Input.attackHeld(i, "left"), true);
  assert.equal(Input.attackHeld(i, "right"), true);
  Input.mouseUp(i, 0);
  assert.equal(Input.attackHeld(i, "left"), false);
  assert.equal(Input.attackHeld(i, "right"), true, "the right still held");
  // a key and a button of the two hands, too
  Input.keyDown(i, "KeyZ", 10, false);
  assert.equal(Input.attackHeld(i, "left"), true);
  Input.mouseUp(i, 2);
  assert.equal(Input.attackHeld(i, "right"), false);
  assert.equal(Input.attackHeld(i, "left"), true, "the left's Z still held");
});

test("letting_go_of_e_forgets_a_take_not_taken", () => {
  const i = Input.create();
  i.locked = true;
  Input.keyDown(i, "KeyE", 0, false);
  Input.mouseDown(i, 0);
  Input.keyUp(i, "KeyE", 10);
  assert.equal(Input.takeHand(i), null, "a click during E never read cannot fire later");
});

test("n_asks_for_the_clones_next_loadout_once", () => {
  const i = Input.create();
  assert.equal(Input.takeLoadout(i), false);
  Input.keyDown(i, "KeyN", 0, false);
  assert.equal(Input.takeLoadout(i), true);
  assert.equal(Input.takeLoadout(i), false, "once");
  Input.keyDown(i, "KeyN", 10, false, true);
  assert.equal(Input.takeLoadout(i), false, "not with a modifier");
  i.panel = true;
  Input.keyDown(i, "KeyN", 20, false);
  assert.equal(Input.takeLoadout(i), false, "not with the panel open");
});

// (bodies, slice 5: the paper doll)
test("tab_opens_and_closes_the_doll_and_escape_closes_it", () => {
  const i = Input.create();
  Input.keyDown(i, "Tab", 0, false);
  assert.equal(i.tab, true);
  assert.equal(Input.takeClose(i), true, "TAB still closes the report");
  Input.keyDown(i, "Tab", 10, false);
  assert.equal(i.tab, false);
  Input.keyDown(i, "Tab", 20, false);
  Input.keyDown(i, "Escape", 30, false);
  assert.equal(i.tab, false);
  i.panel = true;
  Input.keyDown(i, "Tab", 40, false);
  assert.equal(i.tab, false, "not with the panel open");
});

test("with_the_doll_open_you_move_but_attack_take_wrap_or_throw_nothing", () => {
  const i = Input.create();
  i.locked = true;
  Input.keyDown(i, "KeyW", 0, false);
  Input.keyDown(i, "KeyO", 0, false);
  Input.mouseDown(i, 0);
  Input.keyDown(i, "Tab", 10, false);
  assert.equal(Input.takeCancel(i), true, "the held attack is let go");
  assert.equal(Input.attackHeld(i, "left"), false);
  assert.equal(i.held.has("KeyO"), false, "O let go");
  assert.equal(Input.sample(i).fwd, 1, "W still held");
  Input.takeAttack(i);
  for (const k of ["KeyE", "KeyO", "KeyY"]) Input.keyDown(i, k, 20, false);
  for (const k of ["KeyE", "KeyO", "KeyY"]) assert.equal(i.held.has(k), false, k);
  Input.keyDown(i, "KeyZ", 30, false);
  Input.mouseDown(i, 2);
  assert.equal(Input.takeAttack(i), null);
  Input.keyDown(i, "KeyF", 40, false);
  assert.equal(Input.blockHeld(i), true, "the block still works");
  Input.keyDown(i, "Tab", 50, false);
  Input.keyDown(i, "KeyZ", 60, false);
  assert.deepEqual(Input.takeAttack(i), { hand: "left", kind: "light" }, "closed: attacks again");
});
