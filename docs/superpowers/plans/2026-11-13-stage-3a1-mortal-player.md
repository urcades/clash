# Stage 3A-1: The Mortal Player — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The player's body acts on its own damage in the browser as the clone's does (drops what a lost hand held, goes down and crawls, limbs hang), dies with a "YOU DIED" screen naming the cause, and a test key makes the clone's weapon strike the player once.

**Architecture:** The server stops special-casing the player in `release`, refuses strikes from bodies that cannot make them, and records the killing blow in a new `deaths` table sent as a `death` frame. In the browser the clone-only caps → posture → hinge machinery in `main.js` becomes per body, with the pure parts in a new `mortal.js`; `Move` learns a speed cap. The clone does not swing yet: the test strike is sent without an animation and its results apply at once.

**Tech Stack:** Rust (`game/src`, package `duel`, fold3 at `.reference/fold3`); plain JS + WebGL2 (`game/client`, no libraries, no build step); `cargo test --workspace`, `node --test game/client/test/`.

**Spec:** `docs/superpowers/specs/2026-11-13-stage-3a-clone-attacks-design.md` (sections 4, 6, and "3A-1" in section 8). Code map with line numbers: `.superpowers/sdd/2026-11-13-stage-3a1-mortal-player/interface-digest.md` — every task reads the parts of it named in its brief.

## Global Constraints

- Branch `stage-3a`, cut from `eyes` (1a708b6 or later). Nothing is pushed; `main` is not touched.
- Do not modify `../fold3` or `.reference/fold3`. Report database findings instead.
- Ports 8090, 8095, 8096 and the repo's `data/` folders are not touched. Checks use port 8097 (server tasks) or 8098 (client tasks) with a scratch data folder.
- Server: no floats stored; views cannot read tuning or the clock; one transaction per strike. `SCHEMA_VERSION` stays 11 (no view changes). `FORMAT_VERSION` goes 32 → 33 exactly once (Task 2).
- The pinned sword does not change: `a_sword_strike_is_unchanged`, `sword-paths.json`, `sword-contact.json` and `node game/client/tools/swing-keys.mjs check` pass unmodified. The pin's fingerprint must not include the `deaths` table.
- Client: every new file is registered in `game/src/page.rs` `FILES` (24 → 25 with `mortal.js`) and loaded in tests through `game/client/test/load.mjs`.
- With the player unhurt, play is exactly as before: the same strike lines for the same input, the same camera, the same frame. Tasks that touch the player's pose prove it.
- No hit indicator of any kind for the player. The player's own condition list is not shown.
- One server writer and one client writer at a time. Tasks 1–2 (server) and Task 3 (client, no `main.js`) may run side by side; Tasks 4–6 run in order after them.
- Commit trailer: `Co-Authored-By: <the model doing the work> <noreply@anthropic.com>`.
- Existing counts before this plan: duel lib 367 tests (+11 ignored), server 50, client 529. They only grow.

## Review Focus

1. **Standing unhurt is unchanged.** The player's root moves from `playerPose` to `Motion.root(...)`; a standing root must be `{pos, yaw}` with pitch, roll and shift exactly 0, so `sword-paths.json` and every strike line are identical. (Task 5, test `a standing root is the pose itself`.)
2. **A reload while dead or maimed.** Connect with the player already dead, down, or one-handed: the death screen, the posture and the empty hand must come from the frames alone, with no strike in this session. (Task 2 `death_survives_a_reconnect`; Task 6 browser check.)
3. **The test strike's reply is not taken for the player's own.** A `struck` or `error` answering the clone's strike while the player's own swing is pending must not finish or refuse the player's cut. (Task 4, test `a reply to the test strike leaves the player's swing pending`.)
4. **R while down, dead, or mid-fall** restores a standing, armed, seeing player at once: no posture blend left over, no dim, no lock, movement at full speed. (Task 5 and Task 6 browser checks; Task 3 `Mortal.screen(null …)`.)
5. **A dead or unconscious body's blows.** The browser must not send them and the server must refuse them, including a swing already wound up when the killing blow lands. (Task 1 refusal tests; Task 6 lock.)

---

### Task 1: The server lets the player's hands go, and refuses blows a body cannot make

**Files:**
- Modify: `game/src/strike.rs` (`release` ~2167–2285, `apply` ~1381–1462, `holds_weapon` ~2288, `mod apply_tests`)

**Interfaces:**
- Consumes: `caps::read`, `caps::read_in`, `caps::{GRASP_LEFT, GRASP_RIGHT, CONSCIOUS, ALIVE}`, `bodies::{PLAYER, CLONE, LEFT, RIGHT}`, `rack::is_worn`.
- Produces: refusal texts (the session prefixes `strike: `): `body {id} is dead`, `body {id} is unconscious`, `body {id} cannot grasp {weapon}`. Test helpers in `apply_tests`: `row_sweep_on(db, body, pose, part, y_mm) -> (row_y, Vec<Sample>)`, `player_pose() -> Pose` (`Pose::rest([0,0,0], 0)`), `clone_strikes(path) -> Request` (attacker `CLONE`, `broadsword` `heavy` `sweep`, one target `posed(PLAYER, player_pose())`).

Rules to implement
- `release` no longer skips `bodies::PLAYER`; correct its doc comment.
- In `release`, a struck body that is not `CONSCIOUS` after the strike grasps with neither hand (so an unconscious body drops what it holds, as a dead one already does). This is a new rule for the clone too.
- In `apply`, after the `holds_weapon` check and before cadence, read the attacker's committed caps: not `ALIVE` → `is dead`; else not `CONSCIOUS` → `is unconscious`; else look up which hands hold an item of `req.weapon` in `holds`: a held weapon needs the grasp bit of **every** hand holding it, a worn one (`rack::is_worn`) needs **at least one** hand's grasp bit; otherwise `cannot grasp`.

- [ ] **Step 1: Write the failing tests** in `apply_tests`, generalising `row_sweep` into `row_sweep_on` (the old name delegates with `CLONE`):

```rust
#[test] fn the_players_hand_lets_go_too()
// clone_strikes(row_sweep_on(&db, PLAYER, player_pose(), RIGHT_HAND or the forearm row
// used by losing_the_hand_drops_the_sword, ..)) charged as that test charges.
// assert: holds_rows(&db) has no (PLAYER, RIGHT); items(&db)[&1].at is Place::Floor(p);
// pieces row p has kind Item and origin PLAYER; the Struck's piece list ends with p.

#[test] fn the_player_keeps_the_sword_when_cut_elsewhere()
// a thigh row on the player: (PLAYER, RIGHT) still holds item 1.

#[test] fn an_unconscious_body_lets_go()
// write the clone's brain directly so it reads ALIVE and !CONSCIOUS (60 % of Brain
// voxels Crushed with mark 1), then a light strike on its thigh.
// assert: caps say alive, not conscious; (CLONE, RIGHT) holds nothing; item 2 on the floor.

#[test] fn a_dead_body_cannot_strike()
// sever the clone's head (as a_cut_head_means_not_alive), put item 2 back in its hand
// with the helper `holding` generalised to a body, then clone_strikes(..) at T0 + 10_000.
// assert: Err containing "body 2 is dead"; state(&db) equal before and after.

#[test] fn an_unconscious_body_cannot_strike()   // "body 2 is unconscious", same shape

#[test] fn a_hand_that_cannot_grasp_cannot_strike()
// disable the player's right arm so GRASP_RIGHT is false, then put the sword in it
// directly; heavy(..) → Err containing "body 1 cannot grasp broadsword"; state unchanged.

#[test] fn one_fist_still_punches()
// gloves worn, left hand severed: a gloves strike from that body is accepted.
```

- [ ] **Step 2: Run** `cargo test -p duel --lib apply_tests::the_players apply_tests::an_unconscious apply_tests::a_dead_body apply_tests::a_hand_that apply_tests::one_fist` (one filter at a time). Expected: the new tests fail; nothing else is run yet.
- [ ] **Step 3: Implement** the three rules above.
- [ ] **Step 4: Run** `cargo test --workspace`. Expected: all pass, including `a_sword_strike_is_unchanged`, `refusals_change_nothing`, `losing_the_hand_drops_the_sword`. If an existing test changes because an unconscious clone now drops its weapon, stop and report which.
- [ ] **Step 5: Commit** `feat(server): the player's hands let go; a body that cannot strike is refused`.

---

### Task 2: The server records the killing blow

**Files:**
- Modify: `game/src/schema.rs` (table, row types, `FORMAT_VERSION` 33), `game/src/strike.rs` (`apply`, after `release`, before the strike row is pushed), `game/src/bodies.rs` (`remove_body`), `game/src/wire.rs` (`death` frame), `game/src/session.rs` (subscription, on-connect send after `eyes`, `forward_frame`), `game/tests/server.rs`

**Interfaces:**
- Produces, schema:

```rust
pub enum Cause { Head, Brain, Heart }                     // wire: head | brain | heart
pub struct Death { pub attacker: BodyId, pub weapon: String, pub attack: String,
                   pub variant: String, pub cause: Cause, pub contact: Contact,
                   pub eye: bool, pub at_ms: u64 }
pub deaths: Table<BodyId, Death>                           // keyed by the body that died
```

- Produces, wire: `pub fn death(rows: &[(BodyId, Death)]) -> String`, giving

```
death
<body> <attacker> <weapon> <attack> <variant> <cause> <contact> <eye 0|1>
```

  one line per row in body order; `contact` uses `arms::contact_name` (`edged|blunt|piercing`). With no rows the frame is `death\n`. It is the 15th on-connect frame (after `eyes`) and is re-sent to every connection whenever it changes.

Rules
- For each non-loose target body that was `ALIVE` in the snapshot read at the start of the transaction and is not `ALIVE` by `caps::read_in` after `release`, insert one `deaths` row. A body with a row is never rewritten.
- `cause`: `Head` when a piece made in this strike from that body holds more than half of the head voxels the body had before the strike; else `Heart` when the heart's organ condition fails after the strike; else `Brain`.
- `contact`: the most frequent `Contact` among this strike's effects on that body's voxels of the organ's tissue (`Brain` or `Heart`); for `Head`, among all its effects on that body. Ties go to `Piercing`, then `Edged`, then `Blunt`. With no such effect, the contact of the weapon's first zone.
- `eye`: true when this strike has a `Piercing` effect on an eye voxel (`EyeLeft`/`EyeRight`) of that body.
- `bodies::remove_body` removes the body's `deaths` row, so `reset` clears it.

- [ ] **Step 1: Write the failing tests.**

In `strike.rs` `apply_tests` (a `deaths(db) -> Vec<(BodyId, Death)>` helper):

```rust
#[test] fn a_decapitation_is_recorded()        // sever(NECK ..): [(CLONE, Death{attacker: PLAYER,
                                               //  weapon:"broadsword", attack:"heavy", cause: Head, contact: Edged, eye:false, ..})]
#[test] fn a_blade_in_the_brain_is_recorded()  // the strike of a_sword_that_stops_in_the_brain_still_kills: Brain, Edged
#[test] fn a_mace_on_the_skull_is_recorded()   // the strike of a_kill_to_the_head_drops_the_sword: Brain, Blunt
#[test] fn a_thrust_through_the_eye_is_recorded() // a dagger or spear thrust into an eye that kills
                                               //  (the eyes work has one): Brain, Piercing, eye: true
#[test] fn a_thrust_to_the_heart_is_recorded() // a charged spear thrust to the chest that kills: Heart, Piercing
#[test] fn a_wound_that_does_not_kill_records_nothing()   // forearm(db): deaths(db) is empty
#[test] fn a_dead_body_is_not_recorded_twice() // strike the headless clone's chest later: the row is unchanged
#[test] fn the_players_death_is_recorded()     // clone_strikes on the player's neck: (PLAYER, attacker CLONE, Head)
#[test] fn reset_forgets_the_dead()            // bodies::reset: deaths(db) is empty
```

In `wire.rs`: `death_frame` asserting
`death(&[(1, Death{attacker:2, weapon:"broadsword".into(), attack:"light".into(), variant:"slash".into(), cause:Cause::Brain, contact:Contact::Edged, eye:false, at_ms:5})]) == "death\n1 2 broadsword light slash brain edged 0\n"` and `death(&[]) == "death\n"`.

In `tests/server.rs`: add `death` to `State`/`initial()` as the 15th frame (`"death\n"` on a fresh arena); `a_kill_sends_death` (a neck strike over the socket: a `death\n2 1 broadsword heavy sweep head edged 0\n` frame arrives); `death_survives_a_reconnect` (a second client's `initial().death` equals it); `reset_clears_death` (`reset` → `death\n`).

- [ ] **Step 2: Run** the new tests by name. Expected: compile errors, then failures.
- [ ] **Step 3: Implement** the table, the rule in `apply`, the frame and the session plumbing (follow how `shut`/`eyes` were added: digest §4–5).
- [ ] **Step 4: Run** `cargo test --workspace`. Expected: all pass; the pinned sword values are untouched.
- [ ] **Step 5: Commit** `feat(server): the killing blow is recorded and sent as a death frame` (the message names FORMAT_VERSION 33).

---

### Task 3: The pure client parts: `mortal.js`, a speed cap in `Move`, the `death` frame, the HUD's screen

**Files:**
- Create: `game/client/mortal.js` (`window.Mortal`), `game/client/test/mortal.test.mjs`
- Modify: `game/client/movement.js` (`wish`, `step`), `game/client/net.js` (`decodeText`), `game/client/hud.js` (`draw`, `notice`), `game/src/page.rs` (`FILES`, and its count test), tests `movement.test.mjs`, `net.test.mjs`, `hud.test.mjs`
- Not touched: `main.js`.

**Interfaces (produced; Tasks 4–6 use exactly these):**

```js
Mortal.state(caps)            // "alive" | "unconscious" | "dead"; caps null/undefined → "alive"
                              // dead = bit 5 clear; unconscious = bit 5 set, bit 4 clear
Mortal.locks(state)           // true for "dead" and "unconscious"
Mortal.flags(parts, caps)     // { limp: ~parts & 0xffff, stand: [bit2, bit3], dead, aware, down }
                              // aware = conscious && alive; down = (!stand[0] && !stand[1]) || !aware
Mortal.cause(death)           // wording, see table; death null → ""
Mortal.screen(state, death)   // null when alive;
                              // dead → { title: "YOU DIED", sub: Mortal.cause(death), hint: "press R", dim: 0.55, murk: false }
                              // unconscious → { title: "UNCONSCIOUS — press R", sub: "", hint: "", dim: 0, murk: true }
Mortal.moveInput(sample, posture, speeds)
                              // posture 0 → the same object, untouched
                              // 1..3 → { ...sample, walk: true, jump: false, boost: null, down: true, cap: speeds[posture] }
                              // 4 → the same with fwd: 0, side: 0, cap: 0
Mortal.fromHand(swapSentAt, now)   // true when now - swapSentAt > Mortal.SWAP_MS (1000): a new item of the
                                   // player's was dropped by a hand, not put down by a swap
Mortal.TEST = -1              // the id under which the clone's test strike waits for its reply

Move input: optional `cap` (m/s; the wish speed is min(itself, cap)) and `down` (jump and boost are ignored)
Net: "death\n1 2 broadsword light slash brain edged 0\n" →
     { type: "death", deaths: Map(1 → { attacker: 2, weapon: "broadsword", attack: "light",
       variant: "slash", cause: "brain", contact: "edged", eye: false }) }; "death\n" → an empty Map
Hud.notice(text, since, now)  // text while now - since < LABEL_MS (1500), else null
Hud.draw(ctx, { …, screen })  // screen as Mortal.screen returns, or null/absent (no change to today's drawing)
```

Cause wording (`Mortal.cause`), with weapon names `broadsword → sword`, `dagger`, `spear`, `mace`, `morning-star → morning star`, `gloves → punch`, any other id as it is:

| cause | contact | eye | text |
|---|---|---|---|
| head | any | any | `Decapitated by a <weapon>` |
| brain | piercing | true | `<Weapon> thrust through the eye` |
| brain | piercing | false | `Brain pierced by a <weapon>` |
| brain | edged | any | `Brain cut by a <weapon>` |
| brain | blunt | any | `Skull crushed by a <weapon>` |
| heart | piercing | any | `Heart pierced by a <weapon>` |
| heart | edged | any | `Heart cut by a <weapon>` |
| heart | blunt | any | `Chest crushed by a <weapon>` |
| anything else | | | `Killed by a <weapon>` |

HUD drawing of `screen`: a fill of `rgba(0,0,0,dim)` over the whole canvas before anything else when `dim > 0`; after everything else, `title` centred at 42 % of the height in bold `min(width / 8, 96)` px, `sub` centred below it at a third of that size, `hint` below that at a quarter; white text with a dark outline so it reads over murk and over the dimmed world.

- [ ] **Step 1: Write the failing tests.**

`mortal.test.mjs`: `state` for caps 255, `255 & ~16`, `255 & ~32`, `null`; `locks`; `flags(0xffff, 255)` → `{limp: 0, stand: [true, true], dead: false, aware: true, down: false}`, `flags(0xffff & ~(1<<5), 255 & ~4 & ~8)` → `limp === 32`, `down === true`; every row of the cause table plus `cause(null) === ""` and `{cause:"brain", contact:"piercing", eye:true, weapon:"spear"}` → `"Spear thrust through the eye"`, `{cause:"head", weapon:"broadsword"}` → `"Decapitated by a sword"`, `{cause:"brain", contact:"blunt", weapon:"gloves"}` → `"Skull crushed by a punch"`; `screen("alive", x) === null`, the dead and unconscious objects exactly as above; `moveInput(s, 0, sp) === s`, posture 2 with `speeds = [1.6, 0.45, 0.3, 0.2, 0]` → `cap: 0.3, walk: true, jump: false, boost: null, down: true` and `fwd`/`side` kept, posture 4 → `fwd: 0, side: 0, cap: 0`; `fromHand(1000, 1500) === false`, `fromHand(1000, 2001) === true`, `fromHand(-Infinity, 0) === true`.

`movement.test.mjs`: `a cap limits ground speed` (300 ticks of `{fwd: 1, side: 0, yaw: 0, cap: 0.45}` → horizontal speed in `(0.40, 0.45 + 1e-9]`); `down ignores jump and boost` (`{jump: true, boost: "KeyW", down: true, fwd: 1}` for 50 ticks → `s.ground` true throughout, `s.boost` falsy); `no cap moves as before` (the same 100 ticks with and without `cap: undefined, down: false` give identical `p` and `v`).

`net.test.mjs`: the two `death` decodes above.

`hud.test.mjs`: `notice` at `since`, `since + 1499`, `since + 1500`; `draw` with `screen: null` makes the same calls on the test's recording context as with no `screen` key; with the dead screen the first call is a full-canvas fill with `rgba(0,0,0,0.55)` and `"YOU DIED"`, the cause and `"press R"` are each drawn once (use the file's existing way of recording a 2D context; add one if there is none).

- [ ] **Step 2: Run** `node --test game/client/test/mortal.test.mjs game/client/test/movement.test.mjs game/client/test/net.test.mjs game/client/test/hud.test.mjs`. Expected: the new tests fail.
- [ ] **Step 3: Implement**; add `mortal.js` to `FILES` (before `main.js`) and to the page's file-count test.
- [ ] **Step 4: Run** `node --test game/client/test/` and `cargo test -p duel --lib page`. Expected: all pass.
- [ ] **Step 5: Commit** `feat(client): mortal.js, a speed cap for movement, the death frame, the HUD's death screen`.

---

### Task 4: The test keys: the clone's weapon strikes the player once

**Files:**
- Modify: `game/client/input.js` (two one-shot keys, the `EYE_KEYS`/`takeEye` pattern), `game/client/main.js` (`handlers.struck`, `handlers.error`, a `testStrike(kind, now)` function, its call in `frame` beside `takeEye`), `game/client/cut.js` only if `Cut.sent`/`Cut.answered`/`Cut.refused` cannot carry `Mortal.TEST` as they are; tests `input.test.mjs`, `cut.test.mjs`

**Interfaces:**
- Consumes: `Mortal.TEST`; `Weapons.swingFor(arms, holds, CLONE, kind)`, `Attack.start`/`Attack.wield` or `Overhead.beginSwing`, `Attack.path(rig, root, angles, row, swing, u, n)`, `Cut.request(attacker, weaponId, kind, variant, speed, charge, spanMs, samples, targets)` (digest §17).
- Produces: `Input.takeTest(i)` → `"light"`, `"heavy"` or `null` (key `K` light, `L` heavy; not while the panel is open or with Ctrl/Meta/Alt). A strike line with attacker `2` and the single target `1 A <the player's pose>`.

Behaviour
- The clone's swing is built for the weapon it holds, the plain standing variant for its style, charge 0, body speed 0, **aimed with the player's own look pitch** (`input.pitch`) so looking up brings the blow high and looking down brings it low. The path is taken from the clone's place with its yaw turned to face the player (so it works with `clone.evade` off; with it on the clone keeps 1.8 m away and the blow falls short: say so in the header comment and the docs).
- The line is sent at the key press. No swing is drawn and nothing is held back: the player's voxel changes, caps, wounds, breaks, holds and pieces apply as they arrive (as they do today). Revealing a blow on the player as the blade passes is built with the clone's real swing in 3A-3.
- The strike waits in the same reply queue as the player's own, under the id `Mortal.TEST`. When its `struck` or `strike:` error is answered, the player's swing and cut are left alone; pieces named by its `struck` are released at once. If the clone holds nothing or the send fails, nothing is queued.

- [ ] **Step 1: Write the failing tests.** `input.test.mjs`: `K` then `takeTest` → `"light"` once, then `null`; `L` → `"heavy"`; neither with the panel open or with Ctrl held. `cut.test.mjs`: `a reply to the test strike leaves the player's swing pending`: queue ids `[7, Mortal.TEST]` with `Cut.sent`, answer twice, and assert the first answer is `7`, the second is `Mortal.TEST`, in order; and the reverse order `[Mortal.TEST, 7]`.
- [ ] **Step 2: Run** those two files. Expected: fail.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Check in the browser** on port 8098 with a scratch data folder, `clone.evade` set to 0 in the panel, standing in front of the clone: `K` while looking level cuts the player's torso or arm (third person shows the wound and blood); looking down, a leg; `L` looking up, the head. The player's own swing right before and right after still lands and reveals normally. Save two screenshots to the plan's workspace as `t4-*.png`.
- [ ] **Step 5: Run** `node --test game/client/test/`; commit `feat(client): test keys K and L make the clone's weapon strike the player`.

---

### Task 5: The player's body acts on its damage

**Files:**
- Modify: `game/client/main.js` (the largest change: state 150–450, `handlers.caps`/`breaks`/`pieces`, `showCloneCaps`, `showBreaks`, `clearCloneCaps`, `posePlayer`, `placeWound`, `sendStrike`, `resetHere`, `frame`), `game/client/pieces.js` (`placeItems`), `game/client/clone.js` only to let hard-wired `CLONE` defaults take a body; tests `motion.test.mjs` or `posture.test.mjs`, `pieces.test.mjs`

**Interfaces:**
- Consumes: `Mortal.flags`, `Mortal.moveInput`, `Mortal.fromHand`; `Clone.posture`, `Clone.legs`, `Clone.lameSide`, `Clone.SPEEDS`; `Motion.posture`, `Motion.settle`, `Motion.root`, `Motion.hull`, `Motion.floor`, `Motion.fallOf`; `Rig.breakage`, `setBreaks`, `hinges`, `breakSkin`, `breakRest`, `hinge`, `carry`, `BREAK_BONES`; Move's `cap`/`down`.
- Produces: one caps → pose routine used for both bodies (`showCloneCaps` becomes a function of the body's record; the arithmetic comes from `Mortal.flags`); a `playerRoot` (from `Motion.root`) that everything placing the player's body uses; `Pieces.placeItems(state, swordAt, dropAt, feetAt, handAt)` where a new item of the player's with `piece.fromHand` set starts at `handAt` (the player's weapon matrix as last drawn) instead of the feet.

What must hold
- **Caps.** The player's `caps` line fills the player's pose with `limp`, `stand`, `dead`, `down`, the fall time and noise exactly as the clone's line fills the clone's; `rightGrasp`/`leftGrasp` still follow. One routine, called per body.
- **Posture.** Each frame the player's posture is `Clone.posture(caps, legs)` from its own voxels, with `lame`, `hands`, `hull` and `fall` set as for the clone, and posed through `Motion.posture` → `Motion.angles` → the swing (`Attack.apply`) → `Motion.floor`, so a swing from the knees or the ground keeps the body on the floor. A swing is allowed in every posture but crumpled.
- **Root.** The player's bones, wounds, blood, weapon, strike path (`Attack.path`), the pose sent as a target in the test strike, footfalls and smears all use `playerRoot = Motion.root(playerPose, angles, …)`. While standing unhurt this is `playerPose`'s `pos` and `yaw` with pitch, roll and shift exactly 0.
- **Movement.** The sampler passed to `Move.advance` is wrapped with `Mortal.moveInput(sample, posture, Clone.SPEEDS)` (the posture the player is in or moving to). Standing: the sample object itself.
- **Eye.** In first person while the posture is not standing (or is still blending), the eye is taken from the posed head bone as third person takes it, and the view rolls by the root's roll; standing, the existing code path runs unchanged. Third person and overhead follow the body.
- **Hanging limbs.** The player gets its own `Rig.breakage()`, hinges, break skin and rest in the set rebuild, a bone array with room for `Rig.BREAK_BONES`, `Rig.hinge` each frame, and `Rig.carry` for pieces cut from a hanging limb, by the same code as the clone (a loop or a function over both, not a copy). `showBreaks` sets both bodies' breaks.
- **Dropped weapon.** `main.js` records when a swap was sent; in the `pieces` handler a new item whose origin is the player gets `fromHand = Mortal.fromHand(swapSentAt, now)`. `placeItems` starts such an item at `handAt` and lets it fall at once.
- **Reset.** `resetHere` clears the player's posture (`Motion.settle(playerPose, 0)`), flags, breaks, hinges and fall state, so the next frame is a standing player.

- [ ] **Step 1: Write the failing tests.** `posture.test.mjs` (or `motion.test.mjs`): `a standing root is the pose itself` — for a pose made as `main.js` makes the player's, with no posture and after `Motion.settle(s, 0)`, `Motion.root(s, Motion.angles(rig, s, {}), {})` has `pos` deep-equal to `s.pos`, `yaw === s.yaw`, and `pitch`, `roll` equal to 0 or undefined; `a kneeling root is lowered` (`settle(s, Clone.KNEELING)` → the head bone's height from `Rig.matrices` is below 1.2 m and above 0.4 m). `pieces.test.mjs`: `an item dropped by the player's hand starts at the hand` (a new item, origin 1, `fromHand: true`, `handAt` a translation to `[1, 1.2, 3]` → its position after `placeItems` is that, and it is falling); `an item put down by a swap starts at the feet` (`fromHand: false` → today's feet rule, unchanged).
- [ ] **Step 2: Run** those files. Expected: the new tests fail (or, for the standing root, pass already — then keep it as the guard and say so in the report).
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Prove nothing changed for an unhurt player.** `node --test game/client/test/` and `node game/client/tools/swing-keys.mjs check` pass. In the browser (port 8098, scratch data, the uncommitted `?tick` hook), record the strike line of a standing heavy sword swing at the spawn positions before the change (stash or the previous commit) and after: the two lines are identical character for character. Put both in the report.
- [ ] **Step 5: Check the injuries in the browser** with the test keys (`clone.evade` 0), in first person, third person and overhead, a screenshot each to the workspace as `t5-*.png`:
  - a leg cut below the knee: the player goes down on the stump and a knee, moves at the kneeling speed, cannot run, dash or jump; the first-person eye is low and tilted;
  - a thigh: a knee and a hand; both legs: dragging;
  - a broken or severed sword arm: the sword falls from the hand (not at the feet), the arm hangs if broken;
  - a swing from the knees meets the clone's legs or hips;
  - R: standing, armed, full speed, no leftover tilt.
  Report anything that could not be produced with a sword.
- [ ] **Step 6: Commit** `feat(client): the player goes down, crawls, hangs broken limbs and drops what a lost hand held`.

---

### Task 6: Death, unconsciousness, the lock and the notices; documents

**Files:**
- Modify: `game/client/main.js` (`handlers.death`, `drawHud`, `frame`, `resetHere`, the `Sight.frame` call), `docs/superpowers/specs/2026-11-12-voxel-duel-arena-design.md` (a new section 20), `README.md` or wherever the keys are listed (find with `grep -rn "takeEye\|\\[ and \\]" docs README* game/client/*.js | head`)

**Interfaces:**
- Consumes: `Mortal.state`, `Mortal.locks`, `Mortal.screen`, `Hud.notice`, `Hud.draw({screen})`, the `death` decode.

What must hold
- `handlers.death` keeps the latest `deaths` Map. The player's state is `Mortal.state(the player's caps)`; the screen is `Mortal.screen(state, deaths.get(PLAYER))`, passed to `Hud.draw`.
- **Dead:** the blindness passed to the renderer and to the HUD is `null` (no murk, no noise outlines), the HUD dims the world and shows `YOU DIED`, the cause and `press R`. The body is crumpled; the camera stays with it.
- **Unconscious:** the both-eyes murk as it already falls out of `Sight`, with `UNCONSCIOUS — press R` over it.
- **The lock:** while `Mortal.locks(state)`, movement input is the crumpled sample (`Mortal.moveInput` posture 4), no new swing starts, a swing in windup or held is dropped without a strike, the swap, the eye keys and the test keys do nothing. R, V and the tuning panel work.
- **The clone's death:** when the clone's shown caps change from alive to not alive, `CLONE DEAD` shows through `Hud.notice` in the view label's place for its 1.5 s (the later of the two notices wins the slot).
- **R** clears the deaths Map, the lock and the notice locally at once (the server's `death\n` follows).
- **Reload:** connecting to an arena where the player is already dead shows the same screen from the frames alone.
- Section 20 of the arena design records: what 3A-1 built; the `deaths` table and `death` frame layout; the refusal texts; the test keys `K`/`L` and that they need `clone.evade` 0; that a blow on the player applies at once until 3A-3; that unconsciousness cannot be produced in play yet (the clone holds only its sword); and a "for the owner to judge by eye" list (crawl speeds, the first-person eye when down, the dim's strength 0.55, the cause wording).

- [ ] **Step 1: Implement** (the logic under test already lives in `mortal.js`/`hud.js`; `main.js` has no test harness).
- [ ] **Step 2: Check in the browser** (port 8098, scratch data; screenshots `t6-*.png`):
  - `L` looking up until the player dies: `YOU DIED` with a cause matching the blow (a neck cut reads "Decapitated by a sword"), world dimmed and visible, not murked; W/A/S/D, mouse buttons, E, `[`, `K` do nothing; V changes the view; the panel opens;
  - reload the page while dead: the same screen;
  - R: playing again at once;
  - kill the clone: `CLONE DEAD` for about 1.5 s, no full-screen text;
  - unconscious, forced through the scratch hook by setting the player's caps to `255 & ~16`: murk, `UNCONSCIOUS — press R`, locked;
  - hold a charge, get killed by `L` from a second key press: no strike line is sent on release (watch the socket).
- [ ] **Step 3: Run** `cargo test --workspace`, `node --test game/client/test/`, `node game/client/tools/swing-keys.mjs check`. Expected: all pass.
- [ ] **Step 4: Commit** `feat(client): YOU DIED with the cause, unconscious, the lock; docs for stage 3A-1`.

---

## After the tasks

Final whole-branch review on the most capable model (the reviewer exports the branch with `git archive` and probes it on its own port), one fix round, then: refresh the owner's try-out copy on 8095 (say so first), hand over with the keys and the judge-by-eye list. `main` moves only on the owner's word.
