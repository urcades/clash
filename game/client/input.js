// Keyboard and mouse state. All logic lives in the pure functions; `attach`
// only forwards DOM events to them.
//
// Angles follow the rig: positive yaw is a right-handed turn about +y (to the
// body's left), positive pitch looks up. `mouse` adds what it is given, so
// `attach` negates the browser's deltas (moving right turns right, moving up
// looks up).
//
// `attach(i, canvas, getSensitivity)` wires the DOM: a click on the canvas
// asks for pointer lock (a refusal is ignored and the game stays usable
// unlocked), and each locked mousemove turns by `getSensitivity()`
// milliradians per pixel, read on every event so tuning applies at once
// (`SENSITIVITY` when no getter is given). While the pointer is locked and
// the panel closed, the left mouse button asks for a light attack and the
// right one a heavy attack; the canvas never shows a context menu.
//
// Attacks and resets are one-shot requests, kept until taken (`takeAttack`,
// `takeReset`). R asks for a reset, locked or not. F and G also ask for a
// light and a heavy attack, locked or not: testing aids for browsers (such
// as automated ones) that cannot lock the pointer. None of the three counts
// with Ctrl, Meta or Alt held (the browser's find, reload and the like).
window.Input = (() => {
  const { taps, tapDown, tapUp } = window.Move;
  const PITCH_LIMIT = 1.55;
  const SENSITIVITY = 2.2; // milliradians per pixel
  const MOVE_KEYS = new Set(["KeyW", "KeyA", "KeyS", "KeyD"]);
  const HELD_KEYS = new Set(["Space", "KeyJ"]); // tracked while down (J: the joint demo)

  const create = () => ({
    yaw: 0, pitch: 0, third: false, panel: false, locked: false,
    held: new Set(), boost: null, taps: taps(),
    attack: null, reset: false,
  });
  const ATTACK_KEYS = { KeyF: "light", KeyG: "heavy" };
  const ATTACK_BUTTONS = { 0: "light", 2: "heavy" };

  // `modified`: Ctrl, Meta or Alt is held.
  function keyDown(i, code, t, repeat, modified) {
    if (repeat) return;
    if (code === "KeyV") i.third = !i.third;
    else if (ATTACK_KEYS[code]) { if (!i.panel && !modified) i.attack = ATTACK_KEYS[code]; }
    else if (code === "KeyR") { if (!i.panel && !modified) i.reset = true; }
    else if (code === "Backquote") {
      i.panel = !i.panel;
      if (i.panel) releaseAll(i);
    } else if (MOVE_KEYS.has(code) || HELD_KEYS.has(code)) {
      i.held.add(code);
      if (MOVE_KEYS.has(code) && tapDown(i.taps, code, t)) i.boost = code;
    }
  }

  function keyUp(i, code, t) {
    i.held.delete(code);
    if (MOVE_KEYS.has(code)) tapUp(i.taps, code, t);
  }

  // A mouse button pressed on the canvas.
  function mouseDown(i, button) {
    if (i.locked && !i.panel && ATTACK_BUTTONS[button]) i.attack = ATTACK_BUTTONS[button];
  }

  // The attack asked for since the last call ("light", "heavy" or null).
  function takeAttack(i) {
    const a = i.attack;
    i.attack = null;
    return a;
  }

  // Whether a reset was asked for since the last call.
  function takeReset(i) {
    const r = i.reset;
    i.reset = false;
    return r;
  }

  function mouse(i, dx, dy, sensitivity) {
    i.yaw += (dx * sensitivity) / 1000;
    i.pitch = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, i.pitch + (dy * sensitivity) / 1000));
  }

  // Forget every held key, half-finished tap and attack not yet taken, for
  // when keyups may be lost (focus or pointer lock leaving the page).
  function releaseAll(i) {
    i.held.clear();
    i.attack = null;
    i.boost = null;
    i.taps = taps();
  }

  // Input for one movement tick; the boost request is consumed.
  function sample(i) {
    const axis = (pos, neg) => (i.held.has(pos) ? 1 : 0) - (i.held.has(neg) ? 1 : 0);
    const boost = i.boost;
    i.boost = null;
    return { yaw: i.yaw, fwd: axis("KeyW", "KeyS"), side: axis("KeyD", "KeyA"), jump: i.held.has("Space"), boost };
  }

  function attach(i, canvas, getSensitivity = () => SENSITIVITY) {
    const now = () => performance.now();
    const isLocked = () => document.pointerLockElement === canvas;
    canvas.addEventListener("click", () => {
      if (i.panel || isLocked()) return;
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
      if (isLocked()) mouseDown(i, e.button);
    });
    canvas.addEventListener("contextmenu", (e) => e.preventDefault());
    document.addEventListener("pointerlockchange", () => {
      i.locked = isLocked();
      if (!i.locked) releaseAll(i);
    });
    window.addEventListener("blur", () => releaseAll(i));
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") releaseAll(i);
    });
    window.addEventListener("keydown", (e) => {
      // While the panel is open, keys belong to its fields.
      if (i.panel && e.code !== "Backquote") return;
      keyDown(i, e.code, now(), e.repeat, e.ctrlKey || e.metaKey || e.altKey);
      if (i.panel && isLocked()) document.exitPointerLock();
      if (MOVE_KEYS.has(e.code) || e.code === "Space") e.preventDefault();
    });
    window.addEventListener("keyup", (e) => keyUp(i, e.code, now()));
    document.addEventListener("mousemove", (e) => {
      if (i.locked) mouse(i, -e.movementX, -e.movementY, getSensitivity());
    });
  }

  return { create, keyDown, keyUp, mouseDown, takeAttack, takeReset, mouse, releaseAll, sample, attach };
})();
