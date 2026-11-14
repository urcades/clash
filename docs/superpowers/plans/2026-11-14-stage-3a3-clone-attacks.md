# Stage 3A-3: the clone attacks — implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** From a fresh load the clone walks up to the player and attacks with what it holds, through the same swing, contact and strike code the player uses; `P` makes it passive again.

**Architecture:** The browser's swing/cut/strike glue, today single globals in `main.js` wired to "player strikes clone", moves into a loadable module and becomes a *fighter* record per attacker. Held (not yet revealed) results become per target. A new pure module, the clone's *mind*, decides move/face/attack from a narrow view; the clone's fighter feeds those decisions to `Attack.step` as synthetic input. The server gains only: `swap` for a named body, six tuning knobs, and a test that a blow is resolved the same whoever throws it.

**Tech Stack:** Rust (crate `duel`, fold3 at `.reference/fold3`), plain JS client (no libraries, no build), `cargo test -p duel`, `node --test game/client/test`.

**Spec:** `docs/superpowers/specs/2026-11-13-stage-3a-clone-attacks-design.md` (sections 3, 6, 7, 8 "3A-3", 9).

**Required reading for every task:** `.superpowers/sdd/2026-11-14-stage-3a3-clone-attacks/interface-digest.md` (file:line map of everything named here; line numbers are as of e840f65).

## Global Constraints

- The clone must not cheat: its strike is the existing `strike` line with attacker 2, resolved by the same server rules. No server-made strikes.
- With the clone passive and the player unhurt, play is exactly as before: `Clone.step` with today's knobs, today's evade, K/L/H still work.
- The player's strike lines are byte-identical to today's for the same inputs (pinned by Task 2's fixture before anything moves).
- Pinned and untouched: `a_sword_strike_is_unchanged`, `sword-paths.json`, `sword-contact.json`, `one-handed-poses.json`, `two-handed-spear-poses.json`, `clone.bin`, `the_broadsword_row_is_one_plain_edged_zone`; `node game/client/tools/swing-keys.mjs check` passes.
- No `FORMAT_VERSION` / `SCHEMA_VERSION` change (nothing stored changes; tuning stores only overrides).
- Server: no floats stored; views cannot read tuning or the clock; one transaction per strike or swap.
- Client: no libraries, no build step; every new client file is added to `FILES` in `game/src/page.rs` before `main.js`.
- Do not modify `.reference/fold3` or `../fold3`. Do not touch ports 8090/8095/8096 or the repo's `data/`; builders use 8097 (server writer) / 8098 (client writer) with a scratch data folder.
- After any `main.js` change: `node --test game/client/test` (includes the parse test) and load the page once in a browser with no console errors before reporting done.
- No hit indicator for the player (spec section 2): no flash, no camera jolt, no lean of the player's body from a blow.
- Commit trailer: `Co-Authored-By: <your model name> <noreply@anthropic.com>`.

## Calls made while planning (also recorded in the spec, section 8)

1. Results of the clone's blow on the player (voxel changes, wounds, breaks, caps, eyes, holds, pieces) are held until the clone's blade passes, exactly as the clone's are for the player's blow, **including** the player's grasp and lock. A strike the player sends in that window that the server refuses stays quiet (`Mortal.quietRefusal`).
2. The hit pause applies to the clone's swing as to the player's. The player's body does not lean when struck (no hit indicator); the clone's lean stays.
3. The clone's weapon does not take blood stains in 3A-3 (only body 100 is painted today). Known and left.
4. Re-arming: the clone never walks to a weapon. Unarmed, with a hand that grasps, it takes a weapon item lying within the player's own floor reach of it (`Rack.ITEM_REACH`), else punches. It never uses the rack.
5. `K`/`L` become real: the clone performs a visible light/heavy swing at the player through its fighter (works passive or fighting; needs the player in reach). `H` stays as it is.
6. The passive toggle is `P`. The arena starts fighting. Notices: `clone fighting` / `clone passive`. `R` keeps the mode.
7. Wire: `swap <body> rack <place>` / `swap <body> floor <id>`; the 3-word forms stay and mean the player.
8. Stand-off: the clone stops walking when the player is inside 0.85 of the reach of what it holds and never comes nearer than the two bodies' radii plus 0.15 m; it attacks when within reach and facing within 20°.
9. A charged attack holds for a random 40 %–100 % of the full charge time.
10. Aim height: the middle of the player's chest when the player stands; the highest point of the player's body when the player is down. From its knees or the ground the clone's aim is worked out as if standing (known since 3A-1) and lands low.
11. Fighting and the `J` joint demo are exclusive: holding `J` while fighting does nothing.

## Review Focus

- Both cuts running at once (the player and the clone trade blows in the same frames): each reply, each held change, each new piece goes to the right cut. → Task 3 tests.
- A clone strike refused by the server (cadence, dead, lost hand mid-swing): no error shown to the player, the clone's swing ends cleanly, nothing of the player's is touched. → Task 3 and Task 4 tests.
- The clone loses its weapon hand mid-swing; loses both hands; is down on a stump; the player is dead or unconscious. → Task 5 mind tests, Task 4 `loseSwing` test.
- Reload (`R`) or socket close while the clone's cut is pending: nothing stays held, the mode is kept. → Task 3 and Task 6 tests.
- The clone unarmed next to its dropped weapon while the player's cut is running (a swap inside a reveal). → Task 6 test.

---

### Task 1: Server — swap for a body, clone knobs, same-blow test

**Files:**
- Modify: `game/src/wire.rs` (`parse_swap`, `ClientMsg::Swap`), `game/src/session.rs` (swap dispatch), `game/src/rack.rs` (`swap`), `game/src/tuning.rs` (`KNOBS`, count pins), `game/tests/server.rs` (count pin at ~859, swap tests), `game/src/strike.rs` (tests only)

**Interfaces:**
- Produces (wire): `swap rack <place>` and `swap floor <id>` unchanged (the player); new `swap <body> rack <place>` and `swap <body> floor <id>` where `<body>` is `1` or `2`. `swap rack 1 2` is still refused as today.
- Produces (Rust): `ClientMsg::Swap(BodyId, Take)`; `rack::swap(db, body, take, now_ms)` accepts `bodies::PLAYER` and `bodies::CLONE`, refuses any other body with `only the player or the clone swaps, not body {body}`, and refuses a dead or unconscious body with the same wording `grip` uses (`body {N} is dead` / `body {N} is unconscious`). Errors stay labelled `swap: …`.
- Produces (tuning, thousandths like their neighbours): `clone.walk_mm_s` 1600000 (0..8000000), `clone.light` 600 (0..1000), `clone.heavy` 250 (0..1000), `clone.charged` 150 (0..1000), `clone.pause_min_ms` 600000 (0..10000000), `clone.pause_max_ms` 1200000 (0..10000000). Knob count 69 → 75 in all four pins.

- [ ] **Step 1: failing tests.** In `wire.rs` tests: `parses_a_swap_line_for_a_body` (`swap 2 floor 205` → `Swap(CLONE, Take::Floor(205))`, `swap 1 rack 3` → player, `swap rack 3` → player, `swap 3 rack 1` and `swap rack 1 2` and `swap 2 rack` refused). In `rack.rs` tests: `the_clone_takes_a_floor_item_in_its_able_hand` (clone's right hand cannot grasp, a mace on the floor → after `swap(CLONE, Floor(id))` the `holds` row is (CLONE, LEFT)); `a_dead_body_cannot_swap`; `an_unconscious_body_cannot_swap`; update `refusals_write_nothing` for the new wording with body 3. In `tuning.rs`: `clone_fight_knobs_are_seeded` asserting the six defaults; bump the count pins. In `tests/server.rs`: `the_clone_swaps_over_the_wire` (send `swap 2 floor <id>` after forcing a floor item; expect a `holds` frame naming body 2) and the count pin.
- [ ] **Step 2:** run `cargo test -p duel swap` and `cargo test -p duel knobs` — expect the new tests to fail.
- [ ] **Step 3:** implement. `parse` already takes 4 words; a first word after `swap` that parses as an integer is the body.
- [ ] **Step 4: the same-blow test** in `strike.rs` tests: `a_blow_is_resolved_the_same_whoever_throws_it`. Two fresh arenas. In A the player strikes the clone with the broadsword `light`; in B the clone (holding the same broadsword; force its `holds`) strikes the player with the identical request, the two bodies' placements exchanged so the geometry is the same. With the same roll source (use whatever the existing strike tests use to fix the roll), assert equal `removed`, `crushed`, `stopped_pm`, `momentum`, `absorbed`, and that the set of changed voxel indices in the struck body is equal. If the roll cannot be fixed identically for two attackers, stop and report how rolls are derived instead of weakening the assertion.
- [ ] **Step 5:** `cargo test -p duel` — all pass (lib and server suites; counts in the report).
- [ ] **Step 6:** commit `feat(server): swap for a named body, clone fight knobs, same-blow test`.

### Task 2: Client — lift the strike glue into `bout.js`; the player becomes a fighter

**Files:**
- Create: `game/client/bout.js` (`window.Bout`), `game/client/test/bout.test.mjs`, `game/client/test/fixtures/player-strike-lines.json`, `game/client/tools/record-strike-lines.mjs`
- Modify: `game/client/main.js`, `game/src/page.rs` (`FILES` 26 → 27, `bout.js` before `main.js`)

**Interfaces:**
- Produces: `Bout.fighter(id, other) → f` with fields `{ id, other, swing: null, early: null, seq: 0, cut: null }` plus per-frame fields the caller fills: `rec, pose, root, angles, bones, grasp: {left, right}, crumpled, locked, velocity: [x,y,z], position: [x,y,z], paints: bool`.
- Produces: `Bout.strikeLine(f, env, now, weapon, u, first) → { line, targets, samples, travel, at, charge, blunt, uAt, uEnd } | null` — a pure rebuild of `sendStrike` steps 1–6 (digest 1.4). `env = { rig, bodies /* placed bodies this fighter may hit */, target(body) /* → strike target entry */, voxelMm, thrustCos, pathSamples }`. It sends nothing and mutates nothing.
- Produces: `Bout.placed(all, f)` → the placed bodies fighter `f` may hit: every body except its own (`f.id`), plus kind-1 pieces. For the player this must equal today's `placedBodies()`.
- main.js keeps `sendStrike`, `cutFrame`, `beginCut`, `finishCut`, `makeSwing`, `stepSwing`, `lockSwing`, `loseSwing`, `dropSwing`, `swingSent`, `speedToward`, `paintBlade`, `cutFor`, each now taking the fighter as first argument and reading `f.swing/f.early/f.seq/f.cut/f.root/f.angles/f.bones/f.grasp/f.crumpled/f.locked` instead of the globals. One fighter exists: `fp = Bout.fighter(PLAYER, CLONE)`, `fp.paints = true`.

- [ ] **Step 1: record today's lines first.** Write `tools/record-strike-lines.mjs`: with the same loader the tests use, build the rig, a player root at the spawn facing the clone at `Clone.HOME`, the `clone.bin` body placed, and for sword light, sword heavy, spear light, dagger light, mace light-2h and a left-handed sword light, start+wield the swing the way `makeSwing` does and build the strike line the way `sendStrike` does **by calling the existing public functions in the same order** (`Attack.path`, `Attack.carryThrough`, `Cut.markThrust`, `Cut.nearby`, `Cut.fromSkin`, `Clone.target`, `Cut.request`) at u = 0 and u = 0.5. Write the lines to `fixtures/player-strike-lines.json`. Commit the tool and fixture alone (`test: record the player's strike lines`). This recording is made from code that predates `bout.js`; do not regenerate it after Step 3.
- [ ] **Step 2: failing test** `bout.test.mjs`: `the_players_strike_lines_are_unchanged` (for each fixture case `Bout.strikeLine(...).line === fixture`); `a_fighter_never_targets_itself` (`Bout.placed` for the clone fighter returns the player and pieces, never body 2; for the player fighter never body 1); `no_target_in_reach_is_null`.
- [ ] **Step 3:** implement `Bout`, add it to `FILES`, convert main.js to the fighter record. No behaviour change: K/L/H stay as they are (they still build their own line).
- [ ] **Step 4:** `node --test game/client/test` all pass; `node game/client/tools/swing-keys.mjs check`; `cargo test -p duel page` (the bundle); serve on 8098 with scratch data, load the page, strike the clone with a light and a heavy swing by synthetic input, confirm wounds appear and the console is clean.
- [ ] **Step 5:** commit `refactor(client): the swing and strike glue takes a fighter`.

### Task 3: Client — replies by owner, held results per target

**Files:**
- Modify: `game/client/bout.js`, `game/client/clone.js` (`holdsArrive`), `game/client/main.js`, `game/client/pieces.js` (`placeItems` origin rule), `game/client/test/bout.test.mjs`, `game/client/test/clone.test.mjs`, `game/client/test/cut.test.mjs` as needed

**Interfaces:**
- Produces: reply ids are `{ owner, id }` tags: `Bout.tag(f) → { owner: f.id, id: f.swing.id }`; `Mortal.TEST` replies keep working until Task 4 removes K/L's fake line (tag them `{ owner: 0, id: Mortal.TEST }`).
- Produces: `Bout.held() → h` and pure helpers over it: `Bout.holding(h, cuts, body, origin) → bool` (is a running cut targeting `body`, or, for a new piece, the body it came from); `Bout.keepCaps(h, body, entry)`, `Bout.takeCaps(h, body) → entry|undefined`; `Bout.heldBodies(cuts) → Set` (for `Sight.onEyes`); `Bout.lastCut(cuts) → bool` (true when no cut is running; whole-arena `wounds`/`breaks` frames are released only then). `cuts` is `[fp.cut, fc.cut]` filtered of nulls.
- Changes: `Clone.holdsArrive(g, next, cutRunning, gated)` accepts a `Set` of gated bodies as well as today's number (default 2 unchanged).
- Changes: `Pieces.placeItems`: an item whose origin body is not the target of any running cut is placed from its origin's hand/feet at once (today only origin PLAYER is); an item whose origin is a running cut's target waits for the reveal as the clone's does today. Signature gains a predicate argument `waits(origin) → bool`; with the predicate omitted, behaviour is today's.
- main.js: `holdsFor`, `applyHeld`, `heldPoint`, `cloneCapsHeld`/`releaseCloneCaps`/`clearCloneCaps`, `eyesHeld`/`CLONE_ONLY`, `holdsWait`, `hingeSnaps` snapshot, the `changes`/`caps`/`eyes`/`holds`/`breaks`/`wounds`/`pieces`/`struck`/`error`/`close`/`snapshot` handlers all go by the struck body and the reply's owner. `heldPoint` gains the PLAYER case (player bones + `playerRec.skin`). The player's caps, when held, are applied (grasp, lock, `showCaps`) at release (call 1). A second fighter `fc = Bout.fighter(CLONE, PLAYER)` exists with `paints = false` but never swings yet.

- [ ] **Step 1: failing tests.** `bout.test.mjs`: `a_clone_reply_never_touches_the_players_swing` (two fighters each with a pending cut; answering the clone's tag stops only the clone's swing and frees only its cut's pieces); `held_results_go_by_the_struck_body` (`Bout.holding` true for PLAYER only while the clone's cut names it; a new piece with origin PLAYER is held by the clone's cut, not the player's); `whole_arena_frames_wait_for_the_last_cut`; `caps_kept_for_a_body_come_back_once`; `a_refused_clone_strike_is_quiet_and_leaves_the_player_alone`; `closing_the_socket_forgets_both_cuts`. `clone.test.mjs`: `the_holds_gate_takes_a_set_of_bodies`. A pieces test: `an_item_put_down_outside_a_cut_does_not_wait`.
- [ ] **Step 2:** run them — fail.
- [ ] **Step 3:** implement; keep every existing test green without editing its assertions (adding arguments to calls is fine).
- [ ] **Step 4:** full client suite; browser check on 8098: strike the clone (wounds revealed as the blade passes, as before), sever its sword hand (the sword hangs then falls at the reveal, as before), press K (the player is wounded at once, as before), R.
- [ ] **Step 5:** commit `refactor(client): replies by owner, held results by struck body`.

### Task 4: Client — the clone swings (K and L become real)

**Files:**
- Modify: `game/client/clone.js` (`finish`, `arm`, `carries`), `game/client/hands.js` if the bare-fist posing is lifted there, `game/client/bout.js`, `game/client/main.js`, tests `clone.test.mjs`, `bout.test.mjs`, `mortal.test.mjs`/`input.test.mjs` if K/L wording changes

**Interfaces:**
- Changes: `Clone.finish(rig, s, angles, holds, flinch, t, row, both, grip, swing = null, body = CLONE)`; with `swing` null the result is today's exactly. With a swing it calls `Attack.apply(rig, angles, swing, t, row, hand, grip)`. Bare fists: the player's keep/ease/hang posing (main.js 2201–2214) is lifted into one function both bodies use (`Hands.poseFists(...)` or inside `Bout`; the player's pose must not change — pin with a test that records the player's fist angles before the lift).
- Produces: `Bout.begin(f, held, kind, variant, now, charging, aim, rig) → swing|null` — `Attack.canSwing` + `Overhead.beginSwing` with an aim state `{ over: true, hover: { centre: [x, aimY, z] }, feet }` when `aim.height` is given (the clone), or the player's `aimState()` passed through unchanged.
- Produces: `Bout.input(order, now) → { pressed, down(kind), cancel, pitch: undefined, height }` — synthetic input for `Attack.step` from an order `{ kind, holdUntil, height }`.
- main.js: the clone's fighter runs the same per-frame sequence as the player's: `holdClock` → `lockSwing`/`loseSwing`+`stepSwing` → posed with its swing → `cutFrame(fc, …)` after both bodies are placed; its strike line has attacker 2 and targets the player (+ pieces). Hit pause applies to its swing. `fc.grasp` comes from `cloneRec.caps`, `fc.crumpled`/`fc.locked` from its posture and `Mortal.state`.
- K/L: `testStrike` for `light`/`heavy` now issues an order to the clone's fighter (aim height: call 10) instead of building a fake line; the `hand` (H) path is unchanged. If the clone holds nothing it punches (the bare fist) instead of warning. The `Mortal.TEST` reply path remains for H only.

- [ ] **Step 1: failing tests.** `clone.test.mjs`: `finish_without_a_swing_is_unchanged` (already pinned by existing tests; add one asserting equality with and without the new defaulted arguments), `the_clone_arm_follows_its_swing` (angles of the swinging arm at mid-active differ from the carry and equal `Attack.apply` on a bare rig), `an_unarmed_clone_poses_a_punch`. `bout.test.mjs`: `the_clones_strike_line_names_it_and_targets_the_player` (attacker `2`, one target with body `1`, never body 2); `a_clone_swing_at_chest_height_reaches_a_standing_player` (clone root 1.2 m from a standing player body facing it, sword light with aim height at the chest: `Bout.strikeLine` is non-null at some u in the active stage); the same for spear two-handed at 1.8 m, dagger at 0.9 m, bare fist at 0.8 m; `synthetic_input_releases_a_charge_at_hold_until`; `the_clone_loses_its_swing_with_its_hand` (grasp of the swinging hand goes false mid-windup → the swing is dropped, no line sent); `the_players_fist_pose_is_unchanged`.
- [ ] **Step 2:** run — fail. **Step 3:** implement.
- [ ] **Step 4:** client suite, swing-keys check, browser on 8098: with `clone.evade` 0 walk the player into reach, press K: the clone's arm visibly winds up, swings and recovers; the wound on the player appears as the blade passes; L heavy; a few blows kill; "YOU DIED" with a cause; R. Screenshots of the clone mid-swing (third person and overhead) saved in the task report folder.
- [ ] **Step 5:** commit `feat(client): the clone swings through the same pipeline`.

### Task 5: Client — the clone's mind and its approach

**Files:**
- Create: `game/client/mind.js` (`window.Mind`), `game/client/test/mind.test.mjs`
- Modify: `game/client/clone.js` (`step`), `game/client/test/clone.test.mjs`, `game/src/page.rs` (`FILES` 27 → 28, `mind.js` before `main.js`)

**Interfaces:**
- Produces: `Mind.create() → m` (`{ nextAt: 0, order: null }`), and

```
Mind.decide(m, view, knobs, now, rng) → {
  goal: [x, z] | null,        // where to walk; null = stay
  face: yaw | null,           // yaw to turn toward; null = keep
  attack: { kind: "light"|"heavy", holdMs, height } | null,
  take: itemId | null         // a floor weapon to take up now
}
view = {
  fighting: bool,
  self:  { pos:[x,y,z], yaw, posture, alive, awake, grasp:{left,right}, armed: bool,
           reach /* m, of what it holds or the fist */, radius, swinging: bool, readyAt /* ms */ },
  other: { pos:[x,y,z], radius, alive, awake, down: bool, chest /* y of chest middle */, top /* highest y */ },
  items: [{ id, pos:[x,y,z], weapon: bool }]
}
knobs = { light, heavy, charged, pauseMin, pauseMax, chargeMs }   // shares 0..1, ms
rng() → [0,1)
```

  Rules (all pure, spec section 3 and calls 4, 8, 9, 10): not `fighting`, or self dead/unconscious → all null. Other dead or unconscious → goal the stand-off point, face them, no attack. No grasping hand → follow and face only. Unarmed with a grasping hand and a weapon item within `Rack.ITEM_REACH` of `self.pos` → `take` it (once per `now` step; not while swinging). Otherwise: goal = the point on the line to the other at distance `max(0.85 × reach, self.radius + other.radius + 0.15)`; `face` = yaw toward the other; attack when not swinging, `now ≥ m.nextAt`, distance ≤ reach and facing error ≤ 20°: pick by `rng` among light click / heavy click / charged (split evenly light/heavy) in the knobs' shares (normalised by their sum; all zero → light click), `holdMs` 0 for a click or `chargeMs × (0.4 + 0.6 × rng())`, `height` = `other.down ? other.top : other.chest` minus `self.pos[1]`. `Mind.swung(m, recoveredAt, knobs, rng)` sets `m.nextAt = recoveredAt + pauseMin + (pauseMax − pauseMin) × rng()`.
- Changes: `Clone.step(s, dt, player, posture, knobs, env)` — when `knobs.goal` is present (`{ goal:[x,z]|null, face:yaw|null, walk /* m/s for posture 0 */ }`) it turns toward `face` at `TURNS[posture]` and walks toward `goal` at `walk` (posture 0) or `SPEEDS[posture]` (down), eased by `ACCEL`, stopping within 0.05 m, held inside `LIMIT`; with no `knobs.goal` key the function is today's exactly (evade).

- [ ] **Step 1: failing tests** in `mind.test.mjs` (each one view → one expectation): `passive_decides_nothing`; `it_walks_to_the_stand_off_and_faces_the_player`; `it_never_comes_nearer_than_the_two_radii`; `in_reach_and_facing_it_attacks`; `out_of_reach_or_turned_away_it_does_not`; `it_waits_out_the_pause` (`swung` then `decide` before/after `nextAt`); `the_mix_follows_the_knobs` (rng sequence → 600/250/150 over 1000 draws within ±40; all-zero shares → light); `a_charge_holds_between_40_and_100_percent`; `it_aims_at_the_chest_of_a_standing_player_and_the_top_of_a_downed_one`; `it_stands_over_a_dead_or_unconscious_player`; `dead_or_unconscious_it_does_nothing`; `with_no_working_hand_it_only_follows`; `unarmed_beside_its_weapon_it_takes_it`; `unarmed_with_nothing_near_it_punches` (reach is the fist's, attack non-null); `it_does_not_take_while_swinging`. In `clone.test.mjs`: `step_with_a_goal_walks_and_turns`, `step_with_a_goal_stops_at_it`, `a_downed_clone_shuffles_at_its_posture_speed`, `step_without_a_goal_is_todays` (same outputs as the existing evade tests).
- [ ] **Step 2:** run — fail. **Step 3:** implement. **Step 4:** client suite passes; `cargo test -p duel page`.
- [ ] **Step 5:** commit `feat(client): the clone's mind and its approach`.

(This task does not touch `main.js`; it may run while Task 3 or 4 is in review, but not while another writer has `clone.js` open.)

### Task 6: Client — wire the mind in: fighting, P, knobs, re-arming

**Files:**
- Modify: `game/client/main.js`, `game/client/input.js` (`KeyP`, `Input.takeMode`), `game/client/rack.js` (`Rack.line(target, body)`), `game/client/hud.js` only if the notice merge needs it, tests `input.test.mjs`, `rack.test.mjs`, `bout.test.mjs`
- Docs: `docs/superpowers/specs/2026-11-12-voxel-duel-arena-design.md` (new section 23), `README.md` (key P, K/L wording, counts)

**Interfaces:**
- Consumes: `Mind.create/decide/swung`, `Clone.step` goal knobs, `Bout.begin/input`, `swap <body> floor <id>` (Task 1), the six `clone.*` knobs.
- Produces: `Input.takeMode(state) → bool` (one-shot on `KeyP`, ignored with the panel open, like `takeGrip`); `Rack.line(target, body)` → today's line when `body` is undefined or the player, else `swap 2 floor <id>`; `Bout.view(...)` (or a main.js function) that builds the mind's `view` from the two records, poses, `Weapons.swingFor`, the placed player body (chest middle and top y) and the floor items; `Bout.reach(row, style)` → the reach in metres used for stand-off (measured from the swing itself: the largest horizontal distance of the tip from the root over the active stage of that weapon's standing light swing, cached per row/style/grip).
- Behaviour: `fighting` starts true; `P` flips it and shows `clone fighting` / `clone passive` in the notice slot (third note in the merge at main.js ~1794); `R` keeps it. Fighting: `Clone.step` gets the mind's goal/face and `clone.walk_mm_s`; `clone.evade` is ignored; `J` does nothing. Passive: today's call exactly. The clone's look goes to the player's head, not the camera eye, while fighting. The mind's `attack` becomes an order to the clone's fighter (variant from `Attack.variant({fwd:0, side:0, ground:true, boost:false}, style, kind)`); when its swing's recovery ends, `Mind.swung`. `take` sends `swap 2 floor <id>` (at most one pending; cleared by the `holds` frame or an `error`; swap errors for body 2 are quiet). Tuning: `handlers.tuning` reads the six knobs (shares /1000, ms /1000, walk /1e6).

- [ ] **Step 1: failing tests:** `input.test.mjs` `p_toggles_the_clone_once_per_press`; `rack.test.mjs` `the_swap_line_names_the_clone`, `the_players_swap_line_is_unchanged`; `bout.test.mjs` `reach_is_measured_from_the_swing` (sword < spear two-handed; spear one-handed < spear two-handed; fist smallest), `the_view_reports_a_downed_player` , `at_the_stand_off_every_weapons_light_swing_reaches_a_standing_player` (for sword, mace, morning star, spear, dagger, fist: clone placed at `0.85 × Bout.reach` from a standing player, chest aim → `Bout.strikeLine` non-null within the active stage).
- [ ] **Step 2:** run — fail. **Step 3:** implement.
- [ ] **Step 4: play it** on 8098 (scratch data): fresh load → the clone walks up and attacks; standing still the player dies within a few blows and the cause matches; `P` → `clone passive`, it stops and evades as before; `P` again; cut off the clone's sword hand → it drops the sword and, if within reach, takes it left-handed and keeps attacking, else punches; take both its hands → it only follows; cut a leg → it shuffles and attacks low; trade blows at once (both cuts running) → both sets of wounds appear, no console errors; `R` mid-swing. Record what could not be produced in play. Screenshots into the task report folder.
- [ ] **Step 5:** docs: arena design section 23 "The clone attacks" (what was built, calls 1–11, known and left, judge-by-eye list), README keys.
- [ ] **Step 6:** all suites (`cargo test -p duel`, `node --test game/client/test`, swing-keys check); commit `feat: the clone fights; P makes it passive`.
