# Overhead Camera with Hover Aiming Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A third view, cycled with `V`, that looks down on the arena Diablo-style; WASD moves in screen directions, the character turns toward a visible cursor, and a click swings at the hovered body part.

**Architecture:** Client only, apart from eight new `cam.over_*` tuning seeds. A new pure module `game/client/overhead.js` holds the camera placement, cursor ray, part picking, body-frame movement axes and variant hold; `Attack.aimPitch` inverts each style's pitch→height rule; `main.js` keeps three yaws apart (movement 0, cursor, body) and feeds the existing swing code a body yaw and a pitch exactly as third person does. The strike line and all server rules are untouched.

**Tech Stack:** Rust (`game/src`, package `duel`), plain JS + WebGL2 (`game/client`, no libraries, no build), `node --test`.

**Spec:** `docs/superpowers/specs/2026-11-13-overhead-camera-design.md`

## Global Constraints

- Branch `overhead-camera` from `stage-2b2` (after the review-fix commits land). Never commit to `main`.
- No change to `game/src/strike.rs`, `sever.rs`, `breaks.rs`, `arms.rs`, or the strike line layout. The only server change is Task 1.
- First and third person behave byte-identically: `game/client/test/fixtures/sword-paths.json`, `sword-contact.json` and the server test `a_sword_strike_is_unchanged` stay green and unmodified. `node game/client/tools/swing-keys.mjs check` passes.
- Plain JS, no libraries, no build step; a new client file is added to `FILES` in `game/src/page.rs` (count 21 → 22) before `main.js` and after everything it uses.
- Pure logic lives in functions tested with `node --test game/client/test/` (loaded through `game/client/test/load.mjs` like the other modules).
- `input.third` stays a boolean that is true in third person only; existing readers and `input.test.mjs` keep passing unmodified.
- Angles follow the rig: forward for yaw `y` is `[−sin y, 0, −cos y]`; positive yaw turns to the body's left; pitch radians, + up. Screen up in overhead is world −z (yaw 0).
- Do not touch ports 8090, 8095, 8096 or any `data/` directory; checks use another port and a scratch data folder.
- One server writer and one client writer at a time; Task 1 may run beside Task 2.
- Commit trailer: `Co-Authored-By: <the implementing model> <noreply@anthropic.com>`.

## Review Focus

1. The cursor has never moved (no `mousemove` yet) or is outside the canvas when overhead is entered: the character keeps its heading, nothing is hovered, a click swings level ahead; no NaN reaches a pose or a strike. (Task 2, Task 3)
2. The cursor is on or within 0.2 m of the character's own feet: the cursor yaw is undefined; the body keeps its yaw instead of spinning. (Task 3)
3. `V` pressed while a charge is held or a swing is in flight: the swing finishes with the aim it had; the held button still releases the strike; no stuck charge. (Task 2, Task 4)
4. The hovered part is cut away, or the clone falls, between hover and click: the hover falls to the stump's part, a piece, or nothing; never a stale index into a body that changed. (Task 4)
5. Window resize, device pixel ratio ≠ 1, and the tuning panel open: picking uses CSS pixels of the canvas consistently with `Hud.project`; with the panel open clicks do not attack. (Task 2, Task 4)

---

### Task 1: Overhead tuning seeds (server)

**Files:**
- Modify: `game/src/tuning.rs` (after `cam.down_drop`), the format version constant, and whichever tests count knobs (52 → 60)
- Test: `game/src/tuning.rs` tests / `game/tests/server.rs`

**Interfaces:**
- Produces: tuning keys (stored thousandths; the client divides by 1000 and strips `cam.`), `knob(key, seed, min, max)`:
  - `cam.over_pitch_deg` 50000, 20000, 85000 (degrees below level)
  - `cam.over_fov_deg` 30000, 10000, 90000
  - `cam.over_dist` 34000, 5000, 80000 (metres from the look-at point)
  - `cam.over_follow` 8000, 500, 30000 (ease rate, 1/s)
  - `cam.over_lean` 1000, 0, 4000 (max metres toward the cursor)
  - `cam.over_turn` 540000, 90000, 2000000 (body turn limit, degrees/s)
  - `cam.over_pick_px` 12000, 2000, 40000 (picking slack, CSS px)
  - `cam.over_waist` 500, 300, 1000 (share of the look yaw given to the waist, per mille/1000 → 0.5)

- [ ] **Step 1:** Write a failing test `overhead_camera_knobs_are_seeded` asserting each key above exists with its seed, min and max, and that the knob count is 60.
- [ ] **Step 2:** Run `cargo test -p duel overhead_camera_knobs` — FAIL.
- [ ] **Step 3:** Add the eight knobs; bump `FORMAT_VERSION` by 1 (a seed set change moves an old arena aside); update any knob-count assertions.
- [ ] **Step 4:** `cargo test --workspace` — all pass, `a_sword_strike_is_unchanged` green.
- [ ] **Step 5:** Commit `feat(server): tuning values for the overhead camera`.

---

### Task 2: Three views, a tracked cursor, attacks without the lock (client input)

**Files:**
- Modify: `game/client/input.js`
- Test: `game/client/test/input.test.mjs` (add; do not change existing cases)

**Interfaces:**
- Produces on the input state: `view: "first" | "third" | "over"` (starts `"first"`); `third` (boolean, `view === "third"`); `cursor: { x, y, known }` in CSS pixels relative to the canvas (`known` false until a `mousemove` over the canvas; set false when the pointer leaves the window).
- Produces: `Input.over(i)` → `i.view === "over"`; `Input.sample(i, moveYaw)` — when `moveYaw` is a finite number it is returned as `yaw` instead of `i.yaw` (callers pass `0` in overhead, nothing otherwise).
- `KeyV` cycles first → third → over → first.
- `mouseDown(i, button)` counts when `(i.locked || i.view === "over") && !i.panel`.
- `mouse(i, …)` (look deltas) is ignored while `view === "over"`.
- `attach`: in overhead, `mousedown` on the canvas attacks without the lock; a canvas click does not request the lock; entering overhead calls `document.exitPointerLock()` if locked; `pointerlockchange` to unlocked does not `releaseAll` when the view is `"over"` (so a `V` press mid-charge keeps the held button); `mousemove` over the canvas updates `cursor` from `clientX/clientY` minus the canvas's bounding rect.

- [ ] **Step 1:** Write failing tests: `V cycles three views and third is true only in third person`; `in overhead a button attacks without the lock, and not with the panel open`; `look deltas do not turn the view in overhead`; `sample takes a movement yaw`; `the cursor is unknown until it moves over the canvas` (drive the pure functions; add a pure `cursorAt(i, x, y)` / `cursorLost(i)` pair that `attach` forwards to); `V while an attack button is held keeps it held`.
- [ ] **Step 2:** `node --test game/client/test/input.test.mjs` — new cases FAIL, old pass.
- [ ] **Step 3:** Implement. Update the header comment of `input.js` to describe the three views.
- [ ] **Step 4:** `node --test game/client/test/` — all pass.
- [ ] **Step 5:** Commit `feat(client): three views; a cursor and unlocked clicks in the overhead one`.

---

### Task 3: The overhead view: camera, screen-relative movement, turning to the cursor (client)

**Files:**
- Create: `game/client/overhead.js` (`window.Overhead`), `game/client/test/overhead.test.mjs`
- Modify: `game/src/page.rs` (`FILES`, 22 entries, `overhead.js` after `camera.js`), `game/client/test/load.mjs` if it lists modules, `game/client/main.js`, `game/client/motion.js` (waist share), `game/client/render.js` (hidden walls)
- Test: `overhead.test.mjs`, `motion.test.mjs` (add)

**Interfaces:**
- Consumes: Task 1 knobs as `cam.over_*` (defaults in `Overhead.DEFAULTS` with the same numbers until the server sends them); Task 2 `input.view`, `input.cursor`, `Input.sample(i, moveYaw)`.
- Produces (all pure, arrays are `[x, y, z]` world metres):
  - `Overhead.DEFAULTS = { over_pitch_deg: 50, over_fov_deg: 30, over_dist: 34, over_follow: 8, over_lean: 1, over_turn: 540, over_pick_px: 12, over_waist: 0.5 }`
  - `Overhead.focus(prev, feet, cursorFloor, knobs, dt)` → the eased look-at point: target = feet (y = 1.0) plus the horizontal offset toward `cursorFloor` clamped to `over_lean`; eased `prev + (target − prev)·(1 − exp(−over_follow·dt))`; `prev` null → target.
  - `Overhead.eye(focus, knobs)` → `[focus.x, focus.y + dist·sin(pitch), focus.z + dist·cos(pitch)]` (camera south of the focus, looking north and down; screen up = −z).
  - `Overhead.ray(cursor, invViewProj, width, height)` → `{ from, dir }` (dir unit) or null when `cursor.known` is false.
  - `Overhead.floorPoint(ray)` → where the ray meets y = 0, or null (ray null, or not descending).
  - `Overhead.cursorYaw(feet, point, keep)` → `atan2(−dx, −dz)` for `point − feet`; `keep` when `point` is null or within 0.2 m horizontally.
  - `Overhead.turn(yaw, target, knobs, dt)` → yaw moved toward `target` by at most `over_turn·π/180·dt`, shortest way, wrapped to [−π, π].
  - `Overhead.axes(fwdKeys, sideKeys, bodyYaw)` → `{ fwd, side }`: the screen-relative key vector (world direction `[side, 0, −fwd]`) expressed in the body's frame (`fwd` along `[−sin, 0, −cos]`, `side` to the body's right), each in [−1, 1].
  - `Overhead.snapAxes(axes, last)` → integer `{ fwd, side }` each in {−1, 0, 1}: the dominant axis by magnitude (a component under 0.38 of the larger is dropped to 0); when the two magnitudes are within 0.15 of each other and `last` is non-null, `last` is returned (the hold that stops flicker). Zero input → `{0, 0}`.
  - `Overhead.hides(wall, eye, focus)` → true when the wall (`{ axis: "x"|"z", at }`) lies between the eye and the focus along that axis.
- `Motion`: `s.look.waist` (optional, default 0.3) replaces the fixed 0.3 share of look yaw on the torso twist; the neck share stays 0.2.
- `main.js` state: `bodyYaw()` = `input.view === "first" ? input.yaw : playerPose.yaw`; `overFocus` (eased focus); `overAim = { ray, floor, yaw }` refreshed each frame; `lastAxes`.

`main.js` wiring (each place that reads `input.yaw` or `input.third` today):
- `posePlayer`: add an overhead branch — `s.yaw = Overhead.turn(s.yaw, overAim.yaw, cam, dt)`, `s.look.yaw = wrap(overAim.yaw − s.yaw)`, `s.look.pitch = 0`, `s.look.waist = cam.over_waist`; first and third person branches unchanged (they leave `look.waist` unset).
- Movement tick: `Input.sample(input, Input.over(input) ? 0 : undefined)`.
- `view(eye)` and the projection: in overhead `Mat.lookAt(Overhead.eye(overFocus, cam), overFocus, UP)` and `Mat.perspective(cam.over_fov_deg·DEG, aspect, 1, 200)`; no wall clamp.
- Eye/body drawing: in overhead the whole player body is drawn (`hideOf(false, gloves)`), the eye-bob and `firstPersonEye` are skipped.
- `currentVariant`: in overhead `fwd`/`side` come from `Overhead.snapAxes(Overhead.axes(…, playerPose.yaw), lastAxes)`; otherwise as now.
- `Rack.nearest(player.p, bodyYaw(), …)` and `Rack.dropAt(player.p, bodyYaw())`.
- Swings in this task go out with pitch 0 in overhead (every read of `input.pitch` for a swing or the aim preview goes through one new function `aimPitch()` that returns `input.pitch` outside overhead and 0 inside; Task 4 fills it in).
- Entering overhead: `playerPose.yaw` is kept. Leaving it: `input.yaw = playerPose.yaw`, `input.pitch = 0`.
- Rendering: walls for which `Overhead.hides` is true, and rack bodies standing on them, are not drawn that frame.

- [ ] **Step 1:** Write failing tests in `overhead.test.mjs`:
  - `the eye sits south of and above the focus at the pitch and distance` (focus `[0,1,0]`, defaults → eye ≈ `[0, 1 + 34·sin 50°, 34·cos 50°]` within 1e-6).
  - `a standing character is about a tenth of the screen tall`: project feet `[0,0,0]` and head `[0,1.8,0]` through `Mat.perspective(30°, 16/9, 1, 200) × lookAt(eye, focus)` for a 1080-px-high view; height in px between 85 and 125.
  - `screen up is north`: the projected point `[0,0,−1]` is above `[0,0,0]` on screen; `[1,0,0]` is to its right.
  - `the ray through a projected point returns to it` (project a floor point, build the ray from that pixel, `floorPoint` within 1 mm); `no ray without a known cursor`.
  - `the cursor yaw faces the point; a point at the feet keeps the yaw` (point `[0,0,−3]` → 0; `[−3,0,0]` → +π/2; `[0.1,0,0.1]` → keep).
  - `the turn is limited and takes the short way` (from 3.0 toward −3.0 rad with dt 0.01 moves +0.0942 and wraps).
  - `the focus leans toward the cursor by at most over_lean and eases`.
  - `keys are read in the body's frame`: W held, body yaw 0 → `{fwd:1, side:0}`; W held, body yaw π (facing down the screen) → `{fwd:−1, side:0}`; A held, body yaw π → `{fwd:0, side:1}` (screen-left is the body's right when facing the camera).
  - `near ties keep the last choice; a clear axis wins`.
  - `a wall between the eye and the focus is hidden, the far one is not`.
  - in `motion.test.mjs`: `the waist's share of the look can be raised; unset it is 0.3` (angles identical to today with `look.waist` unset — compare against a pose computed before the change for three look yaws).
- [ ] **Step 2:** Run — FAIL (module missing).
- [ ] **Step 3:** Implement `overhead.js`, register it in `page.rs`, the `Motion` share, and the `main.js`/`render.js` wiring above.
- [ ] **Step 4:** `node --test game/client/test/`, `node game/client/tools/swing-keys.mjs check`, `cargo test --workspace` — all pass.
- [ ] **Step 5:** Run it (`PORT=8097`, a scratch data dir): press `V` twice, hold W/A/S/D, move the cursor round the character. Save screenshots of: standing in overhead; facing down the screen; next to the near wall. Report the measured character height in px and the waist twist reached at 90° of cursor offset.
- [ ] **Step 6:** Commit `feat(client): the overhead view: a fixed camera, screen-relative movement, turning to the cursor`.

---

### Task 4: Hover a part, swing at it (client)

**Files:**
- Modify: `game/client/overhead.js`, `game/client/attack.js` (add only), `game/client/main.js`
- Test: `game/client/test/overhead.test.mjs`, `game/client/test/attack.test.mjs` (add), new `game/client/test/overhead-aim.test.mjs`

**Interfaces:**
- Consumes: Task 3 `overAim.ray`, `aimPitch()`; the placed bodies `main.js` already keeps for `Cut.preview` (`placedBodies()`, each with `id`, `rigid` world voxel positions and per-voxel part).
- Produces:
  - `Attack.aimPitch(swing, row, height)` → the pitch (radians) for which this swing's own aim-height rule gives `height` (metres above the attacker's feet), clamped to the pitches the style accepts; for styles whose rule clamps height (e.g. the sword's `SLASH_LOW..SLASH_HIGH`) a height outside gives the limit's pitch. Implemented per style by inverting the existing rule in closed form where there is one and by bisection on the existing forward function (40 steps, pitch −1.2..1.2) otherwise. The existing forward functions are not modified.
  - `Overhead.parts(bodies)` → for each placed body a list `{ body, part, centre:[x,y,z], points }` where `centre` is the mean of that part's present voxel world positions and `points` up to 8 extreme voxel positions of it (for screen bounds); a loose piece (id ≥ 1000) is one entry with `part: -1`. Parts with no voxels left are absent. May be cached per body until that body's voxels or pose change.
  - `Overhead.pick(cursor, parts, viewProj, width, height, slackPx)` → the entry whose projected bounds (the screen-space box of its `points`, grown by `slackPx`) contain the cursor; among several, the one whose projected centre is nearest the cursor, ties to the one nearer the camera; null when none or the cursor is unknown. Bodies `1` (the player) and 100–119 (held and rack weapons) are never passed in.
  - `main.js`: `hover` (`null` or `{ body, part, centre }`) refreshed each frame in overhead; `aimPitch()` in overhead = `hover ? Attack.aimPitch(aimSwingOrSwing, row, hover.centre[1] − player.p[1]) : Attack.aimPitch(…, CHEST)` with `CHEST = 1.3`; `overAim.floor` becomes the point under `hover.centre` when hovering (so the body turns to the part, not to the floor behind it).
- A held (charging) swing keeps receiving `aimPitch()` each frame, as it receives `input.pitch` today; a released swing keeps the aim it had.

- [ ] **Step 1:** Write failing tests:
  - `attack.test.mjs` — `the pitch for a height is the inverse of each style's rule`: for each style (blade/sword slash and chop, spear thrust, fists jab, dagger stab) and heights 0.3, 0.9, 1.3, 1.7 m, the existing forward aim height of a swing given `Attack.aimPitch(...)` is within 10 mm of the height, or equals the style's limit when the height is outside it. `pitch 0 is returned for the style's level height`.
  - `overhead.test.mjs` — `the part under the cursor is picked`; `a cursor 10 px beside a 6 px wide forearm still picks it; 30 px away picks nothing`; `between two overlapping parts the nearer projected centre wins`; `a part with no voxels left cannot be picked`; `a loose piece is one target`; `an unknown cursor picks nothing`.
  - `overhead-aim.test.mjs` — `the same swing from first person and from overhead sends the same strike line`: with the rig and the sword fixtures' loading helpers, build a swing with body yaw 0.4 and pitch `p = Attack.aimPitch(swing, row, 1.5)` once through the first-person path (`input.yaw = 0.4`, `input.pitch = p`) and once through the overhead path (`playerPose.yaw = 0.4`, hover centre at height 1.5), same position, variant and charge; the `Cut.request` lines are identical strings. (Extract the small function in `main.js` that makes the swing's aim into a pure helper if needed to test this; no behaviour change outside overhead.)
- [ ] **Step 2:** Run — FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `node --test game/client/test/`, `swing-keys.mjs check` — pass; the sword fixtures unmodified (`git diff --stat` shows none).
- [ ] **Step 5:** Run it on a scratch port: in overhead with the sword, hover the clone's head, right forearm and left thigh in reach and click each; report which part each strike's reply damaged (from the `struck` reply's wounds/parts) for 5 clicks per part. Repeat one part with the spear, fists, dagger and mace.
- [ ] **Step 6:** Commit `feat(client): hover a part, swing at it`.

---

### Task 5: What the player sees; docs (client)

**Files:**
- Modify: `game/client/main.js`, `game/client/hud.js`, `game/client/render.js`, `README.md`, `docs/superpowers/specs/2026-11-12-voxel-duel-arena-design.md` (a short section 18 pointing at the overhead design, with what was built and the figures measured)
- Test: `game/client/test/hud.test.mjs` (add)

**Interfaces:**
- Consumes: `hover`, `aim.contact`, `aim.samples`, `aim.close` (existing), `input.view`.
- Produces:
  - The hovered part is tinted on the body in the world (a per-part tint the renderer applies to that body's voxels of that part; a loose piece is tinted whole): bright when the aim preview finds contact on that body this frame (`aim` met that body), dim (about 40 % strength, desaturated) when it does not.
  - `Hud.draw` takes `view`; in `"over"` the centre reticle and its contact mark are not drawn; the swing's projected path (`points`, the same `Hud.reticle(samples, viewProj, …)` polyline, now seen from above) is drawn, dimmed when there is no contact; the blunt head disc is kept. Charge ring: drawn at the cursor in overhead.
  - `Hud.viewLabel(view, since, now)` → the text (`"first person"`, `"third person"`, `"overhead"`) for 1.5 s after a change, else null; drawn top-centre.
  - The page cursor over the canvas in overhead is `crosshair`; outside overhead as now.

- [ ] **Step 1:** Write failing tests in `hud.test.mjs`: `the view's name shows for 1.5 s after a change`; `in overhead the centre reticle is not drawn and the path is` (using the existing fake 2D context pattern in that file); `the path is dim without contact`.
- [ ] **Step 2:** Run — FAIL.
- [ ] **Step 3:** Implement the tint, the HUD changes and the cursor style.
- [ ] **Step 4:** `node --test game/client/test/`, `swing-keys.mjs check`, `cargo test --workspace` — pass.
- [ ] **Step 5:** Run it; save screenshots: hovering the head in reach (bright), a forearm out of reach (dim), the path drawn for a slash from the right, a spear thrust, the view label. Measure frame time in overhead with the clone and 20 loose pieces on the floor against first person in the same scene; report both.
- [ ] **Step 6:** Update `README.md` (controls: `V` cycles three views; overhead controls) and add section 18 to the arena design. Commit `feat(client): the hovered part and the swing's path are shown from above; docs`.
