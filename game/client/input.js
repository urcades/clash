// Keyboard and mouse state. All logic lives in the pure functions; `attach`
// only forwards DOM events to them.
//
// Angles follow the rig: positive yaw is a right-handed turn about +y (to the
// body's left), positive pitch looks up. `mouse` adds what it is given, so
// `attach` negates the browser's deltas (moving right turns right, moving up
// looks up).
//
// Three views, cycled by V: first person, third person, and overhead
// (`i.view`: "first", "third" or "over"; `i.third` mirrors `view === "third"`).
// Overhead has no pointer lock: the mouse is a visible cursor, tracked in CSS
// pixels relative to the canvas (`i.cursor`, `known` false until it has moved
// over the canvas or after it left the window), look deltas are ignored, and
// the buttons attack without the lock. Entering overhead drops the lock; that
// loss, and V itself, never let go of a held attack button.
//
// `attach(i, canvas, getSensitivity)` wires the DOM: a click on the canvas
// asks for pointer lock (a refusal is ignored and the game stays usable
// unlocked), and each locked mousemove turns by `getSensitivity()`
// milliradians per pixel, read on every event so tuning applies at once
// (`SENSITIVITY` when no getter is given). The canvas never shows a context
// menu.
//
// The buttons are hands (stage 3D-1): while the pointer is locked (or in
// overhead) and the panel closed, the left mouse button is the left hand's
// attack and the right button the right hand's (`HAND_BUTTONS`); Z and G
// are the same two hands, locked or not, for browsers (such as automated
// ones) that cannot lock the pointer (`HAND_KEYS`). A press is light, or
// heavy when X (`HEAVY_KEY`, a held key: `heavyHeld`) is already down as
// the press goes down; X pressed afterwards changes nothing, and X alone
// attacks nothing. A press asks for one attack { hand, kind }, kept until
// taken (`takeAttack`); its button or key is then held until released
// (`attackHeld(i, hand)`: any control of that hand still down): holding it
// charges the attack. While E is held a press is a take with that hand
// instead (`takeHand`: "left" or "right", one-shot), never an attack and
// never held: letting go of E with the button still down starts nothing,
// and a button already down when E went down keeps charging and takes
// nothing. R asks for a reload of the gun in hand (`takeReload`), locked
// or not. Escape (or the pointer lock lost to it) asks for the menu
// (`takeMenu`: "toggle" or "open"); the menu holds the reset and the other
// meta actions that R once had. F, C and B are
// held keys, locked or not, tracked while down: F the block
// (`blockHeld`), C the crouch (`crouchHeld`), B the clone's test guard
// (`cloneGuardHeld`); none asks for an attack. `[` and
// `]`, another testing aid, ask for the player's own left or right eye to
// move on (seeing, shut, gone, seeing; the server does it): `takeEye`,
// "left" or "right". K and L, testing aids too, ask the clone to swing at
// the player once, light or heavy (what it holds, else its fist), and H for
// its weapon's blow at the hand (`takeTest`: "light", "heavy" or "hand").
// T, another (stage 3C), asks the clone to dash straight back from the
// player once (`takeCloneDash`), a flag of its own beside K/L/H's. N,
// another (stage 3D-1), asks for the clone's next loadout once
// (`takeLoadout`: its sword alone, or its sword and the dagger).
// Q (stage 3D-4): held while a hand's button or key goes down, that press
// puts the hand's item away or draws the stowed one into it
// (`takeSheathe`: "left" or "right", one-shot), never an attack (E held
// wins: a take). A plain Q, let go with no hand pressed, asks for the
// other grip (`takeGrip`), on its release.
// 1-9 (quick-switch, Ed 2026-12-18) ask for what carries that number in
// the lower right corner (`takeSlot`: 1..9, one-shot; main.js and slots.js
// say what it does). While a grenade is readied (`setGrenade`), a hand's
// button is not an attack: it is held (`attackHeld`) to pull the pin and
// let go to throw (`grenadeHeld`).
// None of these (the hands, X, F, C and B included) counts with Ctrl, Meta
// or Alt held (the browser's undo, cut, find, copy, reload and the like) or
// with the panel open. Losing focus or the pointer lock, or opening the
// panel, lets go of everything (X, E, the block, the crouch and the clone's
// guard too, and an attack or take not yet taken) and asks for the held
// attack to be cancelled (`takeCancel`).
// TAB (bodies, slice 5) opens and closes the paper doll (`i.tab`); Escape
// closes it. While it is open the movement keys (and F, C, Shift, Space)
// still work, but no hand's button or key attacks, and E, O and Y are let
// go and not taken (the doll's mouse does those); losing the pointer lock
// to it lets go of nothing.
window.Input = (() => {
  const { taps, tapDown, tapUp } = window.Move;
  const PITCH_LIMIT = 1.55;
  const SENSITIVITY = 2.2; // milliradians per pixel
  const MOVE_KEYS = new Set(["KeyW", "KeyA", "KeyS", "KeyD"]);
  const HEAVY_KEY = "KeyX"; // held as a press goes down: the press is heavy
  const HELD_KEYS = new Set(["Space", "KeyJ", "KeyE", "ShiftLeft", "ShiftRight", "KeyF", "KeyC", "KeyB", "KeyO", "KeyI", HEAVY_KEY]); // tracked while down (I: the deathmatch's scoreboard, slice 5; J: the joint demo; E: hold to swap weapons, Rack, and a press then takes; Shift: run; F: block; C: crouch; B: the clone's test guard; X: heavy)
  // the held keys taken only plainly and with the panel closed
  const GAME_HELD = new Set(["KeyF", "KeyC", "KeyB", "KeyO", "KeyY", "KeyU", HEAVY_KEY]); // (U: hold to hone on the whetstone, weapon damage slice 7) // (O: hold to wrap a wound, blood slice 2) (Y: held with a hand's button, a throw: throwing, slice 1)

  const create = () => ({
    yaw: 0, pitch: 0, view: "first", third: false, cursor: { x: 0, y: 0, known: false }, panel: false, locked: false,
    held: new Set(), boost: null, taps: taps(),
    attack: null, attackLook: null, slot: null, grenade: false, take: null, sheathe: null, qAlone: false, reload: false, menu: null, lockLostAt: -1e9, eye: null, test: null, cloneDash: false, loadout: false, grip: false, mode: false,
    down: new Set(), cancel: false, // the hand keys and buttons held as attacks (their codes, `mouse<button>`)
    close: false, // (bodies, slice 4: Escape or TAB, to close the after-fight report)
    tab: false, // (bodies, slice 5: the paper doll is open)
    menuOpen: false, // (the Esc menu is up: the game's keys and buttons are its)
  });
  const HAND_KEYS = { KeyZ: "left", KeyG: "right" };
  const HAND_BUTTONS = { 0: "left", 2: "right" };
  const EYE_KEYS = { BracketLeft: "left", BracketRight: "right" };
  const TEST_KEYS = { KeyK: "light", KeyL: "heavy", KeyH: "hand" };

  const VIEWS = ["first", "third", "over"];
  // An Escape this soon after the pointer lock went is the one that let go
  // of it (a browser may or may not hand it on): it asked for the menu then.
  const LOCK_ESCAPE_MS = 400;
  const TAB_OFF = new Set(["KeyE", "KeyO", "KeyY"]); // (bodies, slice 5: not taken while the doll is open)

  // Open or close the paper doll (bodies, slice 5). Opening lets go of the
  // hands (an attack held is cancelled) and of E, O and Y; the movement
  // keys stay held.
  function setTab(i, open) {
    if (open === i.tab) return;
    i.tab = open;
    if (!open) return;
    for (const k of TAB_OFF) i.held.delete(k);
    if (i.down.size) i.cancel = true;
    i.down.clear();
    i.attack = null;
    i.attackLook = null;
    i.take = null;
    i.sheathe = null;
  }

  // Change the view, keeping `third` in step. Held buttons are untouched.
  function setView(i, view) {
    i.view = view;
    i.third = view === "third";
  }

  const over = (i) => i.view === "over";

  // The mouse is at (x, y) CSS pixels from the canvas's top-left corner.
  function cursorAt(i, x, y) {
    i.cursor.x = x;
    i.cursor.y = y;
    i.cursor.known = true;
  }

  // The pointer left the window: the cursor position is no longer known.
  function cursorLost(i) {
    i.cursor.known = false;
  }

  // Whether X (the heavy modifier) is held down.
  const heavyHeld = (i) => i.held.has(HEAVY_KEY);

  // A counted press of `hand` by the control `code`: a take while E is held
  // (not held as an attack), else an attack, heavy when X is down now.
  function press(i, hand, code) {
    if (i.held.has("KeyE")) { i.take = hand; return; }
    if (i.held.has("KeyQ")) { i.sheathe = hand; i.qAlone = false; return; }
    // (quick-switch: a grenade readied, the button pulls its pin)
    if (i.grenade) { i.down.add(code); return; }
    // A flick can continue past the click before the next animation frame.
    // Keep the direction at that edge separate from the live camera.
    i.attackLook = over(i) ? null : { yaw: i.yaw, pitch: i.pitch, view: i.view };
    // (throwing, slice 1: Y held, the press winds that hand up to throw)
    if (i.held.has("KeyY")) { i.attack = { hand, kind: "throw" }; i.down.add(code); return; }
    i.attack = { hand, kind: heavyHeld(i) ? "heavy" : "light" };
    i.down.add(code);
  }

  // `modified`: Ctrl, Meta or Alt is held.
  function keyDown(i, code, t, repeat, modified) {
    if (repeat) return;
    if (code === "KeyV") setView(i, VIEWS[(VIEWS.indexOf(i.view) + 1) % VIEWS.length]);
    else if (HAND_KEYS[code]) {
      if (!i.panel && !i.tab && !modified) press(i, HAND_KEYS[code], code);
    }
    else if (code === "KeyQ") { if (!i.panel && !modified) { i.held.add(code); i.qAlone = true; } }
    else if (/^Digit[1-9]$/.test(code)) { if (!i.panel && !i.tab && !modified) i.slot = Number(code.slice(5)); }
    else if (code === "KeyP") { if (!i.panel && !modified) i.mode = true; }
    else if (code === "KeyR") { if (!i.panel && !i.tab && !modified) i.reload = true; }
    else if (code === "Escape" || code === "Tab") {
      // (bodies, slice 4: the report closes; slice 5: TAB opens and closes
      // the doll, Escape closes it; an Escape with no doll open asks for
      // the menu, unless it is the one that just let go of the lock, which
      // asked already)
      if (!i.panel) {
        const doll = i.tab;
        i.close = true;
        setTab(i, code === "Tab" ? !i.tab : false);
        if (code === "Escape" && !doll && t - i.lockLostAt > LOCK_ESCAPE_MS) i.menu = "toggle";
      }
    }
    else if (EYE_KEYS[code]) { if (!i.panel && !modified) i.eye = EYE_KEYS[code]; }
    else if (TEST_KEYS[code]) { if (!i.panel && !modified) { i.test = TEST_KEYS[code]; if (code === "KeyK") i.held.add(code); } } // (crippling: K is also held, to give in in a match)
    else if (code === "KeyT") { if (!i.panel && !modified) i.cloneDash = true; }
    else if (code === "KeyN") { if (!i.panel && !modified) i.loadout = true; }
    else if (code === "Backquote") {
      i.panel = !i.panel;
      if (i.panel) releaseAll(i);
    } else if (code === "KeyE" && modified) {
      // (Ctrl/Meta/Alt+E: the browser's, not a swap)
    } else if (i.tab && TAB_OFF.has(code)) {
      // (the doll open: E, O and Y are its mouse's)
    } else if (GAME_HELD.has(code)) {
      if (!i.panel && !modified) i.held.add(code);
    } else if (MOVE_KEYS.has(code) || HELD_KEYS.has(code)) {
      i.held.add(code);
      if (MOVE_KEYS.has(code) && tapDown(i.taps, code, t)) i.boost = code;
    }
  }

  function keyUp(i, code, t) {
    // (a plain Q, no hand pressed while it was held: the grip)
    if (code === "KeyQ" && i.held.has(code) && i.qAlone) i.grip = true;
    if (code === "KeyQ") i.qAlone = false;
    i.held.delete(code);
    if (code === "KeyE") i.take = null; // (a take not read while E was held is not one later)
    i.down.delete(code);
    if (MOVE_KEYS.has(code)) tapUp(i.taps, code, t);
  }

  // A mouse button pressed on the canvas.
  function mouseDown(i, button) {
    if ((i.locked || over(i)) && !i.panel && !i.tab && !i.menuOpen && HAND_BUTTONS[button]) press(i, HAND_BUTTONS[button], `mouse${button}`);
  }

  // A mouse button released (anywhere).
  function mouseUp(i, button) {
    i.down.delete(`mouse${button}`);
  }

  // Whether a key or button of `hand` ("left" or "right") is held down as
  // an attack.
  function attackHeld(i, hand) {
    for (const d of i.down) if ((HAND_KEYS[d] || HAND_BUTTONS[d.slice(5)]) === hand) return true;
    return false;
  }

  // Whether F (the block), C (the crouch) or B (the clone's test guard) is
  // held down.
  const blockHeld = (i) => i.held.has("KeyF");
  // Whether Y (throwing, slice 1: held with a hand's button, a throw) is
  // held down.
  const throwHeld = (i) => i.held.has("KeyY");
  const crouchHeld = (i) => i.held.has("KeyC");
  const cloneGuardHeld = (i) => i.held.has("KeyB");

  // Whether the held attack was cancelled since the last call.
  function takeCancel(i) {
    const c = i.cancel;
    i.cancel = false;
    return c;
  }

  // The attack asked for since the last call ({ hand, kind }: "left" or
  // "right", "light" or "heavy"), or null.
  function takeAttack(i) {
    const a = i.attack;
    i.attack = null;
    i.attackLook = null;
    return a;
  }

  // The hand a press asked to take or put down with while E was held, since
  // the last call ("left", "right" or null).
  function takeHand(i) {
    const h = i.take;
    i.take = null;
    return h;
  }

  // The hand a press asked to stow or draw with while Q was held, since the
  // last call ("left", "right" or null; stage 3D-4).
  function takeSheathe(i) {
    const h = i.sheathe;
    i.sheathe = null;
    return h;
  }

  // The number (1..9) pressed since the last call, or null (quick-switch).
  function takeSlot(i) {
    const n = i.slot;
    i.slot = null;
    return n;
  }
  // A grenade readied in the hand (or not): the hands' buttons pull its pin.
  function setGrenade(i, on) {
    if (on === i.grenade) return;
    i.grenade = on;
    if (on && i.down.size) { i.cancel = true; i.down.clear(); }
    i.attack = null;
  }
  // Whether a hand's button is held with a grenade readied.
  const grenadeHeld = (i) => i.grenade && i.down.size > 0;

  // Whether N asked for the clone's next loadout since the last call (a
  // testing aid, 3D-1 call 16).
  function takeLoadout(i) {
    const n = i.loadout;
    i.loadout = false;
    return n;
  }

  // Whether a reset was asked for since the last call.
  // Whether Escape or TAB was pressed since the last call (bodies, slice 4).
  function takeClose(i) {
    const c = i.close;
    i.close = false;
    return c;
  }

  // Whether R (a reload of the gun in hand) was pressed since the last call.
  function takeReload(i) {
    const r = i.reload;
    i.reload = false;
    return r;
  }

  // The menu asked for since the last call: "toggle" (Escape), "open" (the
  // pointer lock lost to the browser's Escape, or the window left), or null.
  function takeMenu(i) {
    const m = i.menu;
    i.menu = null;
    return m;
  }

  // The Esc menu shown or put away: while it is up everything is let go
  // and only Escape reaches the game.
  function setMenu(i, open) {
    i.menuOpen = open;
    if (open) releaseAll(i);
  }

  // The eye asked to move on since the last call ("left", "right" or null).
  function takeEye(i) {
    const e = i.eye;
    i.eye = null;
    return e;
  }

  // The clone's test swing ("light", "heavy") or blow at the hand ("hand")
  // asked for since the last call, or null.
  function takeTest(i) {
    const k = i.test;
    i.test = null;
    return k;
  }

  // Whether T asked for the clone's test dash since the last call (one-shot).
  function takeCloneDash(i) {
    const d = i.cloneDash;
    i.cloneDash = false;
    return d;
  }

  // Whether Q asked for a grip change since the last call (one-shot).
  function takeGrip(i) {
    const g = i.grip;
    i.grip = false;
    return g;
  }

  // Whether P asked to switch the clone between fighting and passive since
  // the last call (one-shot).
  function takeMode(i) {
    const m = i.mode;
    i.mode = false;
    return m;
  }

  function mouse(i, dx, dy, sensitivity) {
    if (over(i)) return;
    i.yaw += (dx * sensitivity) / 1000;
    i.pitch = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, i.pitch + (dy * sensitivity) / 1000));
  }

  function lookDir({ yaw, pitch }) {
    const cp = Math.cos(pitch);
    return [-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp];
  }

  // First person fires along the look. The shoulder camera is offset,
  // so use its target if it is far enough and in front of the muzzle.
  function rangedDirection(i, from, pressLook, target) {
    const sample = pressLook && pressLook.view === i.view ? pressLook : i;
    const look = lookDir(sample);
    if (!i.third) return look;
    const aim = target(from, look, sample.yaw);
    if (!aim) return look;
    const d = [0, 1, 2].map((k) => aim.point[k] - from[k]), l = Math.hypot(d[0], d[1], d[2]);
    return l > 0.5 && (d[0] * look[0] + d[1] * look[1] + d[2] * look[2]) / l > 0.9 ? d.map((c) => c / l) : look;
  }

  // Forget every held key and button (X and E among them), half-finished
  // tap, and attack or take not yet taken, for when keyups may be lost
  // (focus or pointer lock leaving the page), and cancel the held attack.
  function releaseAll(i) {
    i.held.clear();
    i.down.clear();
    i.cancel = true;
    i.attack = null;
    i.attackLook = null;
    i.take = null;
    i.sheathe = null;
    i.slot = null;
    i.qAlone = false;
    i.boost = null;
    i.taps = taps();
  }

  // Input for one movement tick; the boost request is consumed. Moving is
  // at a walk unless Shift is held (`walk` false: a run).
  // `moveYaw`, when a finite number, is the yaw to move by instead of `i.yaw`.
  function sample(i, moveYaw) {
    const axis = (pos, neg) => (i.held.has(pos) ? 1 : 0) - (i.held.has(neg) ? 1 : 0);
    const boost = i.boost;
    i.boost = null;
    return { yaw: Number.isFinite(moveYaw) ? moveYaw : i.yaw, pitch: i.pitch, fwd: axis("KeyW", "KeyS"), side: axis("KeyD", "KeyA"), jump: i.held.has("Space"), boost, walk: !(i.held.has("ShiftLeft") || i.held.has("ShiftRight")) };
  }

  function attach(i, canvas, getSensitivity = () => SENSITIVITY) {
    const now = () => performance.now();
    const isLocked = () => document.pointerLockElement === canvas;
    canvas.addEventListener("click", () => {
      if (i.panel || i.menuOpen || over(i) || isLocked()) return;
      // Newer browsers return a promise that rejects when the lock is
      // refused (e.g. inside an embedding document); older ones may throw.
      try {
        const asked = canvas.requestPointerLock();
        if (asked && typeof asked.catch === "function") asked.catch(() => {});
      } catch {
        // stay unlocked
      }
    });
    canvas.addEventListener("mousedown", (e) => {
      i.locked = isLocked();
      mouseDown(i, e.button);
    });
    document.addEventListener("mouseup", (e) => mouseUp(i, e.button));
    canvas.addEventListener("contextmenu", (e) => e.preventDefault());
    document.addEventListener("pointerlockchange", () => {
      i.locked = isLocked();
      // (a lock asked for by a click just before V brought the overhead
      // view: let it go again)
      if (i.locked && over(i)) document.exitPointerLock();
      if (!i.locked && !over(i) && !i.tab) {
        releaseAll(i);
        // (lost to the browser's Escape, not to the panel: the menu)
        if (!i.panel && !i.menuOpen) { i.menu = "open"; i.lockLostAt = now(); }
      }
    });
    window.addEventListener("blur", () => releaseAll(i));
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") releaseAll(i);
    });
    window.addEventListener("keydown", (e) => {
      // While the panel is open, keys belong to its fields.
      if (i.panel && e.code !== "Backquote") return;
      // (the menu up: only Escape, which puts it away)
      if (i.menuOpen) {
        if (e.code === "Escape" && !e.repeat) i.menu = "toggle";
        return;
      }
      const was = i.tab;
      keyDown(i, e.code, now(), e.repeat, e.ctrlKey || e.metaKey || e.altKey);
      if ((i.panel || over(i) || i.tab) && isLocked()) document.exitPointerLock();
      // (the doll closed by its key: the lock back, as a click would ask)
      if (was && !i.tab && !i.panel && !over(i) && !isLocked()) {
        try {
          const asked = canvas.requestPointerLock();
          if (asked && typeof asked.catch === "function") asked.catch(() => {});
        } catch {
          // stay unlocked
        }
      }
      if (MOVE_KEYS.has(e.code) || e.code === "Space" || (e.code === "Tab" && !i.panel)) e.preventDefault();
    });
    window.addEventListener("keyup", (e) => keyUp(i, e.code, now()));
    canvas.addEventListener("mousemove", (e) => {
      if (isLocked()) return; // (a locked pointer stays put: its deltas turn)
      const r = canvas.getBoundingClientRect();
      cursorAt(i, e.clientX - r.left, e.clientY - r.top);
    });
    canvas.addEventListener("mouseleave", () => cursorLost(i));
    document.documentElement.addEventListener("mouseleave", () => cursorLost(i));
    document.addEventListener("mousemove", (e) => {
      if (i.locked) mouse(i, -e.movementX, -e.movementY, getSensitivity());
    });
  }

  return { HEAVY_KEY, HAND_KEYS, HAND_BUTTONS, create, keyDown, keyUp, mouseDown, mouseUp, over, cursorAt, cursorLost, attackHeld, heavyHeld, blockHeld, throwHeld, crouchHeld, cloneGuardHeld, takeAttack, takeHand, takeSheathe, takeSlot, setGrenade, grenadeHeld, takeReload, takeMenu, setMenu, takeClose, takeEye, takeTest, takeCloneDash, takeLoadout, takeGrip, takeMode, takeCancel, setTab, mouse, lookDir, rangedDirection, releaseAll, sample, attach };
})();
