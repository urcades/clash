# Stage 3C: the dash and wind (stamina) — implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The double-tap dash becomes a short, low step with no cooldown that protects only by where the body is; each body has one store of wind, spent by effort, that weakens everything as it runs down, is read from the body, shrinks with lung wounds, and makes the plain clone rest.

**Architecture:** Wind lives in the browser, one record per body, in a new pure module `wind.js`; nothing about it is stored. The dash's duck is a drop fed through the crouch layer 3B-2 built, so it is in the drawn pose, the contact test and the pose a strike carries, and the server needs no rule for it. The server's part is small: it reads optional wind figures in a strike line (absent = full) and multiplies the blow, the guard and the guard's hold by a strength; it sends what a guard took and each body's lung share. Two builds in one plan: Tasks 2-5 are 3C-1 (dash and breath, played by the owner), Tasks 6-9 are 3C-2 (wind in the fight).

**Tech Stack:** Rust (crate `duel`, fold3 at `.reference/fold3`), plain JS client (no libraries, no build), `cargo test -p duel`, `node --test game/client/test`.

**Spec:** `docs/superpowers/specs/2026-11-15-stage-3c-dash-and-stamina-design.md`. It wins over this plan where they disagree; report the disagreement.

**Checked against:** commit **3467870** (`stage-3b` while 3B-2 was mid-build: its Tasks 1-4 in, Task 5 `guard.js` and Task 6 not, 3B-3 parry not started). Every file:line below is from that commit and from `.superpowers/sdd/2026-11-15-stage-3c/builder-check.md` (kept in the designing worktree; copy it into the build workspace). **All of them will have moved. Task 1 re-verifies them before anything is built.**

**Required reading for every task:** `docs/HANDOFF.md` sections 1-3 and whatever sections record 3B-2 and 3B-3 as built; the spec; the builder check above; the master design's sections for 3B-1, 3B-2 and 3B-3; the 3B-2 and 3B-3 ledgers (`.superpowers/sdd/…/progress.md`) for their rulings.

## Global Constraints

- **Build nothing before 3B (all three builds) is merged to `main`** and the owner has said to start 3C. Branch from that `main`.
- No blade passes through a body. No server code mentions the dash or the gasp. No rule of the form "a dashing body takes N % less".
- With full wind and nobody dashing, every strike, clash and guard resolves exactly as after 3B. Pinned, untouched and green: `a_sword_strike_is_unchanged`, `a_blow_is_resolved_the_same_whoever_throws_it`, `sword-paths.json`, `sword-contact.json`, `one-handed-poses.json`, `two-handed-spear-poses.json`, `player-strike-lines.json`, `clone.bin`, `game/tests/fixtures/blades.json`, `clash-lines.json`, `clash-lines-clone.json`, `guard-lines.json`, and whatever 3B-3 pins (Task 1 lists them). **No fixture is re-recorded in 3C.** A red pin is a stop.
- At full wind the browser writes nothing about wind into a strike line (`bout.test.mjs` compares lines to recorded strings).
- `node game/client/tools/swing-keys.mjs check` passes; no limit in it changes.
- Server: no floats stored; views cannot read tuning or the clock; one transaction per strike. Nothing in 3C is stored: `FORMAT_VERSION` does not change. `SCHEMA_VERSION` changes only if Task 6 must add a view (see its stop rule), with the `arms.rs` pin.
- One rule for both bodies: one `Wind` record per body through the same functions; no player/clone branch in `wind.js` or on the server.
- Client: no libraries, no build. Logic in loadable modules with tests; `main.js` is wiring. New files go in `game/src/page.rs` `FILES` before `main.js`. After any `main.js` change the client suite passes and the page loads with a clean console.
- New numbers are tuning knobs. All 25 are added once, in Task 2, with the four count pins.
- Knob storage follows the rulings in force (R1: `_ms` knobs in thousandths of a ms; `_mm_s` as `clone.walk_mm_s`); Task 1 confirms.
- An honest browser is assumed: the server takes the wind figures as it takes the body's speed.
- Never touch `.reference/fold3`, `../fold3`, ports 8090/8095/8096 or the repo's `data/`. Builders: 8097 (server writer), 8098 (client writer); reviewers 8099; scratch data folder; stop by pid, never `pkill`. One writer per file at a time.
- Play is judged at real 60 frames a second on the real clock.
- Commit trailer: `Co-Authored-By: <your model name> <noreply@anthropic.com>`.

## Calls made while planning

The designer's, beyond the spec's own **(call)** lines; the owner has not ruled on them.

1. **One plan, two builds.** Task 5 ends 3C-1 with the owner playing it; Tasks 6-9 do not start before the owner's word.
2. **The 25 knobs** (plain units; stored by the rulings): `wind.dash` 180, `wind.light` 70, `wind.heavy` 140, `wind.charge` 100, `wind.jump` 60, `wind.hold_per_s` 40, `wind.run_per_s` 35, `wind.block` 160 (wind per 1000 whole units of momentum the guard took: a sword heavy of base 500 stopped whole costs 80), `wind.regen_per_s` 160, `wind.guard_regen_pm` 400, `wind.rest_ms` 1000, `wind.fresh_pm` 500, `wind.gasp_ms` 1000, `wind.dash_floor_pm` 500, `wind.force_floor_pm` 600, `wind.windup_pm` 1400, `wind.guard_floor_pm` 600, `wind.raise_pm` 1400, `wind.jump_floor_pm` 600, `wind.lung_gain` 35, `wind.lungs_floor_pm` 150, `wind.clone_rest` 250, `wind.clone_ready` 700, `wind.show` 0 (a switch as `clone.evade` is: on when > 0), `dash.drop_mm` 350. The server reads only `fresh_pm`, `force_floor_pm`, `guard_floor_pm`, `raise_pm`.
3. **Dash defaults:** `move.BOOST_SPEED` 12.5 m/s, `move.BOOST_MS` 200, `move.BOOST_EXIT` 6, `move.BOOST_COOLDOWN` 0, in both `movement.js` and `tuning.rs`.
4. **Strength** is one number `t` in 0..1: 1 at or above `fresh_pm`, wind ÷ fresh below it, 0 during a gasp. Each weakened thing is `floor + (1 − floor) × t` (or `1 + (stretch − 1) × (1 − t)` for the two stretches). The run's cap is `walk + (run − walk) × t`.
5. **A tired dash is slower, not briefer** (`BOOST_MS` stays the dash's length for the lunge window). A tired jump is lower by height.
6. **Spending follows what `Move` did, not what was asked:** `Move` counts dashes and hops on its state; the frame loop pays for the difference after `Move.advance`.
7. **The gasp never sends `down` to `Move`** (that would end the dash that caused it); it sends `walk`, no jump, no boost and the crouch's pace as `cap`. A gasp caused by a dash starts when the dash ends.
8. **The dash's drop and the crouch's do not add:** the pose gets the larger of the two.
9. **Wind in the strike line:** a second optional tail after 3B's `w` tail, `b <attacker_wind> <m> {<body> <wind>}` (integers 0..1000 against a whole body's 1000; a gasping body sends 0). Written only when some figure in it is below `fresh_pm`. Absent = full.
10. **What the guard took** is a third number in the clash frame's `g` tail: `g <push_mm> <open_ms> <taken>` (whole units of momentum). A tired guard's push uses its weakened hold, so it is pushed further.
11. **The lung share** is a fourth integer on each `caps` line (per mille of the torso's lung voxels still intact, against the stored baseline). No new view unless Task 6's stop rule says so.
12. **The breath noise** is pushed only for a gasping body, once at the gasp's start and once at its middle, reach 3 m.
13. **The clone's rest** is a flag in the mind's memory: set when its wind is under `wind.clone_rest`, cleared at `min(wind.clone_ready, capacity − 50)`. Resting: goal 1.8 × reach from the player, facing them, `attack` null. `K`/`L` still swing a resting clone (they bypass the mind, as today).
14. **The clone's test dash (`T`)** goes straight back from the player, by a dash branch in `Clone.step` using the same speed, time and drop, and pays `wind.dash`.
15. **The duck is proved by a test, not by the clone's own swing** (spec section 10 and 11): a level slash recorded at head height against a body posed mid-dash.
16. **Costs when a swing is released:** light and heavy are paid when the swing leaves its windup or hold; the charge's share is `wind.charge × charge`; holding trickles `wind.hold_per_s` from the end of the windup until release.

## Review Focus

- **The duck reaching the server.** The dash drop must be in the pose drawn that frame, in `placeBody`, and in `playerTarget()` / `Clone.target` (lift mm and leg joints). A drop applied after the target is built would let the browser's contact test and the server disagree. → Task 3 `the_dash_drop_is_in_the_strike_target`, Task 9's recorded lines.
- **A dash pose at 12.5 m/s with a 350 mm drop on a trailing leg** is untested ground for `Motion.crouch`. → Task 3 `a_dash_pose_stays_inside_the_joint_limits` (all four directions, every 20 ms of the dash).
- **Autohop and spending.** A held Space jumps on every landing; each must cost, and a body out of wind must still be able to hop (lower). → Task 4 `every_hop_is_paid_for`, `a_winded_jump_is_lower_not_refused`.
- **Wind across R, reload, death, unconsciousness, a body going down mid-dash, the panel open, the tab hidden** (a long frame must not refill or drain a whole store: `Move.advance` clamps to 250 ms; `Wind.step` must too). → Task 4 `a_long_frame_is_clamped`, `reset_refills_both_bodies`; Task 5 play.
- **A lung wound that changes no capability must still reach the browser**, and a capacity that falls below the wind held must pull the wind down without causing a gasp. → Task 6 `a_lung_wound_alone_sends_a_caps_frame`; Task 7 `capacity_falling_takes_the_wind_with_it_and_does_not_gasp`.
- **Full wind is a no-op everywhere:** `Motion.angles` with no breath asked is bit-identical; a line without the `b` tail parses to the same `Request`; `strength` at 1000 multiplies by exactly one (integer maths: no rounding drift). → Tasks 4, 6, 7 "unchanged" tests and the pins.
- **The clone's charged swing with a stretched windup** is let go early if its hold is timed from the row's windup. → Task 8 `a_tired_clones_hold_uses_the_stretched_windup`.

---

### Task 1: Refresh against the merged 3B (no product code)

**Files:**
- Write (workspace `.superpowers/sdd/<date>-stage-3c/`): `refresh.md`; copy in `builder-check.md`.
- Modify: this plan, only its numbers and file:line references (one docs commit).

- [ ] **Step 1: confirm the ground.** `main` contains 3B-1, 3B-2 and 3B-3; the owner has said to start 3C. Otherwise stop.
- [ ] **Step 2: counts and versions.** Record in `refresh.md` and correct in this plan: `cargo test -p duel` lib / ignored / server counts; `node --test game/client/test/` count; `FORMAT_VERSION`, `SCHEMA_VERSION` and their `arms.rs` pins; the tuning-knob count **N** and the four count pins (`tuning.rs` three, `game/tests/server.rs` one; at 3467870: 93 at `tuning.rs:274`, `:352`, `:371`, `server.rs:910`); `page.rs` `FILES` count; the list of pinned fixtures, adding any 3B-3 made.
- [ ] **Step 3: the strike interfaces.** Re-read and record with file:line: the strike line's exact grammar and tails (`Cut.request`, `wire.rs` `parse_strike`, `MAX_TAIL_WORDS`; did 3B-3 add a tail or a word?); `strike::Request` and every place it is built literally; `start_momentum` and its callers (`resolve_halted`, `apply`); `defence`, `guard::own`, `guard::risen_pm`, `guard::take` and `holds`; `clash::brings` for a swinging struck weapon; the helper `clash_figures`; anything 3B-3 multiplies a blow by (the stronger blow on an opened body) and in what order.
- [ ] **Step 4: the guard interfaces.** The clash frame and its `g` tail as built (`wire.rs`, `net.js` decode, `Bout.clashed`); `clash::GuardHit`; `guard.js` as built (`Guard.moveInput`, `Guard.weight` and where `guard.raise_ms` is read in the browser, `Guard.hit`); what 3B-3 added (parry window, opened-up state, its refusals, its keys).
- [ ] **Step 5: the client seams.** `movement.js` boost gate and exit rule; the `Move.advance` input chain in `main.js` (order of `Crouch.moveInput`, `Guard.moveInput`, `Mortal.moveInput`); where `playerPose.crouch` / `clonePose.crouch` are set and where the first-person eye and `aimState` read the crouch drop; `Motion.angles`' crouch line; `Attack.start`'s windup; the clone's hold timing; `Mind.decide`'s return shape and `Bout.view`; `Clone.step`; free keys (`T`); the caps frame and `applyCaps`; `Hud.draw`; `Noise.KINDS` and its pin; the tuning handler in `main.js`.
- [ ] **Step 6: rule on differences.** Where merged 3B differs from what this plan assumes, write the difference and the adjusted interface in `refresh.md`. **Stops (report to the controller, who asks the owner only if it changes what the owner sees):** the strike line can no longer take an optional tail; a guarding body's strength cannot be applied without changing a pinned guard example at full wind; 3B-3 made the opened-up state or the parry depend on something wind also scales in a way the spec's section 4.8 does not cover; `T` is taken.
- [ ] **Step 7:** commit the plan's corrected numbers: `docs: 3C plan refreshed against merged 3B`.

### Task 2: Server — the 25 knobs

**Files:**
- Modify: `game/src/tuning.rs` (`KNOBS`, the `move.BOOST_*` defaults at `:32-35`, three count pins), `game/tests/server.rs` (count pin)

**Interfaces:**
- Produces: the knobs of call 2 with ranges: costs and rates 0..2000; `_pm` floors 0..1000; `wind.windup_pm`, `wind.raise_pm` 1000..3000; `_ms` 0..10 s; `wind.lung_gain` 0..200; `wind.clone_rest`, `wind.clone_ready` 0..1000; `wind.show` 0..1; `dash.drop_mm` 0..600. `move.BOOST_SPEED` 12500, `move.BOOST_MS` 200000, `move.BOOST_EXIT` 6000, `move.BOOST_COOLDOWN` 0. Browser-only knobs carry the comment the `crouch.*` rows carry.

- [ ] **Step 1: failing tests.** `tuning.rs`: `wind_and_dash_knobs_are_seeded` (each of the 25 by name and default), `the_dash_is_a_short_step_with_no_cooldown` (the four `move.BOOST_*` defaults), the three counts N + 25; `server.rs` count pin N + 25.
- [ ] **Step 2:** run — fail. **Step 3:** implement. **Step 4:** `cargo test -p duel` all pass.
- [ ] **Step 5:** commit `feat(server): wind and dash tuning knobs; the dash's new defaults`.

### Task 3: Client — the dash: short, low, ground only, no cooldown

**Files:**
- Modify: `game/client/movement.js`, `game/client/crouch.js`, `game/client/main.js`, tests `movement.test.mjs`, `crouch.test.mjs`, `motion.test.mjs`, `bout.test.mjs`; `README.md` (the dash line)

**Interfaces:**
- `Move.C`: `BOOST_SPEED` 12.5, `BOOST_MS` 200, `BOOST_EXIT` 6, `BOOST_COOLDOWN` 0; the header comment brought up to date.
- `Move.step`: a dash starts only with `s.ground` true (a tap in the air is dropped, not kept). `input.boostScale` (optional, default 1) multiplies the dash's speed; `input.jumpScale` (optional, default 1) multiplies the jump's height. The state gains counters `s.dashes` and `s.hops` (integers, +1 when a dash or a jump actually starts). With both scales absent and on the ground, `step` is bit-identical to today's apart from the constants.
- `Crouch.dashDrop(elapsedMs, totalMs, depth) → metres`: 0 at both ends, `depth` through the middle half, eased (smoothstep) over the first and last quarter; 0 for `elapsedMs` outside 0..`totalMs`. `Crouch.lower(crouchDrop, dashDrop) → Math.max` of the two (call 8).
- `main.js` wiring only: the tuning handler reads `dash.drop_mm`; each frame the player's `dashDrop` from `player.boost` (elapsed) and `Move.C.BOOST_MS`; `playerPose.crouch = Crouch.lower(playerCrouch.drop, dashDrop)`; the first-person eye and `aimState()` use that same lowered figure (at 3467870 they read `playerCrouch.drop` at `main.js:2523`, `:2533`, `:334`).

- [ ] **Step 1: failing tests.** `movement.test.mjs`: `double_tap_steps_about_two_and_a_half_metres` (settled on the ground first; 2.3 to 2.7 m when the dash ends; replaces `double_tap_boosts`), `a_tap_alone_ends_about_four_metres_away` (no key held after; 3.4 to 4.4 m at rest), `a_dash_can_follow_a_dash_at_once` (replaces `boost_has_cooldown`), `no_dash_in_the_air` (position and velocity as with no tap; `s.dashes` unchanged), `a_runner_keeps_their_run_after_a_dash` (exit speed 8), `boost_scale_shortens_the_dash_not_its_time` (scale 0.5: half the distance within 5 %, the dash still ends at 200 ms), `jump_scale_lowers_the_jump` (0.6: apex 0.6 of the height within 3 %), `dashes_and_hops_are_counted_when_they_start`, `no_scales_is_todays_step`. `crouch.test.mjs`: `the_dash_drop_eases_in_and_out`, `crouch_and_dash_drops_do_not_add`. `motion.test.mjs`: `a_dash_pose_stays_inside_the_joint_limits` (boost 1, speed 12.5, travel forward, back, left, right, drop 0 → 0.35 in steps of 0.05: `Rig.clamp` changes nothing beyond 1e-6; each toe within 10 mm of the undropped pose's), `a_dashing_head_is_lower_by_the_drop` (head bone top within 20 mm of 0.35 m lower). `bout.test.mjs`: `the_dash_drop_is_in_the_strike_target` (a body posed mid-dash: the target entry's lift and leg joints, decoded and posed again, put the head within 5 mm of the drawn one), `a_level_slash_at_head_height_passes_over_a_dashing_body` (a sword slash whose path is level at the standing head's middle height, against a body mid-dash 1 m away: `Cut.nearby` finds no contact; against the same body standing it does), `a_slash_at_the_shins_meets_a_dashing_body`.
- [ ] **Step 2:** fail. **Step 3:** implement. If `a_dash_pose_stays_inside_the_joint_limits` cannot hold at 0.35 m in some direction, lower the drop for that direction only, keep the limits, and report the direction and the figure.
- [ ] **Step 4:** client suite; pins green; `swing-keys.mjs check`. Page on 8098, all three views: a double tap steps and ducks; a second follows at once; nothing in the air; a click after it lunges; no dash while crouched or guarding; the eye dips in first person. Screenshots `t3-dash-low.jpg`, `t3-dash-first-person.jpg`. Console clean.
- [ ] **Step 5:** commit `feat(client): the dash is a short low step, ground only, no cooldown`.

### Task 4: Client — wind: the store, spending, recovery, the gasp, weaker movement

**Files:**
- Create: `game/client/wind.js`, `game/client/test/wind.test.mjs`
- Modify: `game/client/main.js`, `game/src/page.rs` (`FILES` + 1, `wind.js` after `crouch.js`), `game/client/test/parse.test.mjs` if it lists files

**Interfaces:**
- `Wind.DEFAULTS` (call 2's figures in the units the module uses) and `Wind.knob(knobs, key, value)` for the `wind.*` tuning rows.
- `Wind.create() → w`: `{ wind: 1000, capacity: 1000, restUntil: 0, gaspUntil: 0, gaspDue: false }`. `Wind.reset(w)`.
- `Wind.cost(kind, detail, knobs) → number`: `kind` one of `"dash" | "jump" | "light" | "heavy" | "block"`; `detail.charge` 0..1 for heavy, `detail.taken` (whole momentum units) for block.
- `Wind.spend(w, cost, now, knobs, { defer } = {})`: takes `min(cost, wind)`; sets `restUntil = now + rest_ms`; if `cost > wind` before taking, the gasp starts now, or with `defer` (a dash) sets `gaspDue` for `Wind.dashEnded(w, now, knobs)` to start.
- `Wind.step(w, frameMs, doing, now, knobs)`: `doing = { running, air, dashing, holding, swinging, guarding }` (booleans). `frameMs` clamped to 250. Trickles `run_per_s` while `running` on the ground and `hold_per_s` while `holding`; a trickle that reaches 0 starts the gasp and holds `restUntil` off. Otherwise, once `now ≥ restUntil` and none of running, air, dashing, holding, swinging: recovers `regen_per_s × capacity ÷ 1000` (× `guard_regen_pm` when guarding), up to `capacity`. Recovery runs during a gasp.
- `Wind.gasping(w, now) → boolean`. `Wind.strength(w, now, knobs) → t` (call 4). `Wind.scale(t, floor) → number`. `Wind.stretch(t, most) → number`.
- `Wind.moveInput(sample, w, now, knobs, { run, walk, slow }) → sample`: adds `boostScale = scale(t, dash_floor)`, `jumpScale = scale(t, jump_floor)`; not walking, `cap = min(sample.cap ?? ∞, walk + (run − walk) × t)`; gasping: `walk: true, jump: false, boost: null, cap: min(sample.cap ?? ∞, slow)` and never `down` (call 7). At `t` = 1 and not gasping it returns a sample `Move.step` treats exactly as the one given.
- `Wind.paid(w, move, seen, now, knobs) → seen`: compares `move.dashes` / `move.hops` with `seen` and spends for each new one (the dash deferred).
- `main.js` wiring only: one `Wind` per body; the tuning handler → `Wind.knob`; `Wind.moveInput` last in the player's `Move.advance` input chain; `Wind.paid` after `Move.advance`; `Wind.dashEnded` when `player.boost` goes null; `Wind.step` each frame for both bodies with what each is doing; a swing's cost when it is released (call 16), for both bodies, **as a cost only** (no weakening of swings or guards yet: Task 7); `resetHere`, a lock, and `close` reset both.

- [ ] **Step 1: failing tests** (`wind.test.mjs`): `costs_are_the_knobs` (dash 180, light 70, heavy 140 uncharged and 240 fully charged, jump 60, a block of 500 taken costs 80), `spending_takes_wind_and_delays_recovery_a_second`, `standing_refills_from_empty_in_about_six_seconds` (6.0 to 6.5 s after the wait), `no_recovery_while_running_in_the_air_dashing_holding_or_swinging`, `a_guard_up_recovers_at_four_tenths`, `running_trickles_and_ends_in_a_gasp` (from full: gasp between 28 and 29 s), `a_cost_larger_than_the_wind_left_starts_the_gasp_and_still_spends`, `a_dash_that_empties_the_wind_gasps_when_it_ends`, `the_gasp_lasts_its_time_and_wind_recovers_during_it`, `strength_is_full_down_to_the_fresh_mark_then_falls_to_zero`, `strength_is_zero_while_gasping`, `six_dashes_from_full_end_in_a_gasp` (180 each, 400 ms apart: the sixth gasps), `every_hop_is_paid_for`, `a_winded_jump_is_lower_not_refused` (`jumpScale` 0.6, `jump` still true), `a_winded_run_sinks_to_a_walk` (`cap` = walk at `t` 0, absent or ≥ run at `t` 1), `a_winded_dash_is_half_as_far`, `gasping_walks_slowly_and_cannot_dash_or_jump_and_is_not_down`, `full_wind_changes_no_input`, `a_long_frame_is_clamped`, `reset_refills`.
- [ ] **Step 2:** fail. **Step 3:** implement.
- [ ] **Step 4:** client suite; pins green. Page on 8098 with a scratch `console.log` of the player's wind (not committed): six dashes gasp; running sinks to a walk at about half a minute; standing refills; `R` refills; the clone's wind falls as it swings. Console clean.
- [ ] **Step 5:** commit `feat(client): wind: spent by dashing, running, jumping and swinging; the gasp`.

### Task 5: Client — showing the wind; play 3C-1; document

**Files:**
- Create: `game/client/test/breath.test.mjs`
- Modify: `game/client/motion.js`, `game/client/hands.js` (the carried sag), `game/client/hud.js`, `game/client/noise.js`, `game/client/main.js`, tests `motion.test.mjs`, `hud.test.mjs`, `noise.test.mjs`; `docs/superpowers/specs/2026-11-12-voxel-duel-arena-design.md` (a new numbered section "The dash and the breath (stage 3C-1)"), `README.md`

**Interfaces:**
- `Wind.breath(w, frameMs, now, knobs) → { phase, depth, sag, gasp }`: `phase` 0..1 advancing at a rate from 0.25 Hz (fresh) to 1.6 Hz (empty or gasping); `depth` 0.05 fresh → 1 empty; `sag` 0 at or above fresh → 1 empty; `gasp` 0..1 eased in over 150 ms and out over 300 ms. Kept on `w`.
- `Motion.angles(rig, s, out)`: with `s.breath` present, a breathing layer after the gait and before the crouch: the chest and shoulders rise and fall by `depth` (start: spine pitch ± 2.5°, both shoulders lifted up to 25 mm at full depth), the shoulders dropped and the spine bowed by `sag` (up to 6°), and by `gasp` the waist bent forward up to 35° with the head down. Every changed joint stays inside its limits. With `s.breath` absent, or `{ depth: 0, sag: 0, gasp: 0 }`, the result is bit-identical to today's.
- `Hands`: the carried pose hangs lower by `sag` (the carried hand's target down up to 80 mm) and by `gasp` (to the gasp's low carry). No change at 0.
- First person: the eye rises and falls by up to 15 mm with `phase` × `depth` (`main.js`, where the eye is placed).
- `Hud.windBars({ player, clone }, size) → [{ x, y, w, h, fill, mark }]` (pure; `fill` = wind ÷ 1000, `mark` = capacity ÷ 1000), drawn by `Hud.draw` only when its new optional field `wind` is given; `main.js` gives it only when `wind.show` > 0.
- `Noise.KINDS.breath = 3` (the pinned table test updated); `main.js` pushes it at a gasp's start and middle for either body, at its chest (call 12).

- [ ] **Step 1: failing tests.** `breath.test.mjs`: `breathing_quickens_and_deepens_as_wind_falls`, `a_fresh_body_barely_moves` (no joint more than 0.2° from the unbreathed pose), `the_shoulders_sag_only_below_the_fresh_mark`, `the_gasp_bends_the_body_forward_and_eases_out`, `phase_is_continuous_across_a_rate_change`. `motion.test.mjs`: `no_breath_leaves_the_pose_unchanged`, `breathing_and_gasping_stay_inside_the_joint_limits` (standing, walking, crouched, guarding, each injury posture), `breathing_does_not_move_the_feet`. `hud.test.mjs`: `two_bars_with_a_capacity_mark`, `no_wind_field_draws_no_bar`. `noise.test.mjs`: the table with `breath`.
- [ ] **Step 2:** fail. **Step 3:** implement.
- [ ] **Step 4:** client suite; pins green; `swing-keys.mjs check`.
- [ ] **Step 5: play it** on 8098, real 60 fps, default knobs, keys only, all three views, and report counts: dashes from full until the gasp (expect 6); seconds of running until it sinks to a walk and until the gasp; seconds standing from the gasp to full; with the clone fighting, dash back from ten of its swings (how many cut) and sideways from ten; the clone's breathing after ten `K` swings in a row; `wind.show` 0 → no bar, 1 → two bars that agree with what the bodies show; `R`, a reload, death, and going down on an injury mid-dash. Screenshots `t5-*.jpg` (fresh, tired, gasping; first and third person; the bars). **Stops:** the gasp or the breathing cannot be told from fresh in a third-person screenshot; a dash pose breaks a joint limit in play; any pin red.
- [ ] **Step 6: docs.** The master design's new section in the style of 3B's: what was built, the calls (the spec's and this plan's 1-8, 12), what play showed with the counts, known and left (the duck against the clone's diagonal slash; the weaker lunge, with the measured momentum of a lunge after a dash before and after), judge by eye. README: the dash, `wind.*` and `dash.*` knobs, the testing bars.
- [ ] **Step 7:** commit `feat(client): the body shows its wind; testing bars`, then the docs. **Hand to the owner to play. Tasks 6-9 wait for the owner's word.**

### Task 6: Server — wind in the strike; what the guard took; the lung share

**Files:**
- Modify: `game/src/wire.rs` (strike tail, `MAX_TAIL_WORDS`, clash frame, caps frame), `game/src/strike.rs` (`Request`, `apply`, `resolve_halted`, `defence`, `clash_figures`), `game/src/guard.rs`, `game/src/clash.rs` (`GuardHit`), `game/src/session.rs` (caps frame and what wakes it), `game/tests/server.rs`

**Interfaces:**
- Wire: the strike line may end ` b <attacker_wind> <m> {<body> <wind>}` after the `w` tail (m ≤ the target count; each figure 0..=1000; a body not among the targets, a repeat or a figure out of range is a refusal `strike: …` as the `w` tail's are). `strike::Request` gains `wind: Winds { attacker_pm: i32, bodies: Vec<(BodyId, i32)> }`, `Winds::full()` for an absent tail; every literal `Request` gains `wind: Winds::full()`.
- `strike::strength_pm(wind_pm: i32, fresh_pm: i64, floor_pm: i64) -> i64`: 1000 at or above `fresh_pm`; below, `floor_pm + (1000 − floor_pm) × wind_pm ÷ fresh_pm`; exactly 1000 for 1000. `strike::stretch_pm(wind_pm, fresh_pm, most_pm) -> i64` likewise from 1000 up to `most_pm`.
- `apply`: the attacker's start momentum is multiplied by its `strength_pm(.., force_floor_pm)` ÷ 1000 in both places it is computed (to flesh, inside `resolve_halted` through a new argument, so `resolve` and `resolve_bodies` keep their signatures; and the `blow` handed to the clash). For a struck body named in `wind.bodies`: what its guard brings (`guard::own`'s result) and `holds` are multiplied by `strength_pm(.., guard_floor_pm)` ÷ 1000; `guard::risen_pm` is given `raise_ms × stretch_pm(.., raise_pm) ÷ 1000`; what its swinging weapon brings (`clash::brings` for `Swinging`) is multiplied by `strength_pm(.., force_floor_pm)` ÷ 1000. If 3B-3 multiplies a blow on an opened body, wind's factor is applied first and theirs after (Task 1 confirms the order makes no difference in integers at full wind). `clash_figures` follows `apply` on both sides.
- `clash::GuardHit` gains `taken: i64` (whole units of momentum, min(blow, brought) as `apply` has it); `wire::clash` writes ` g <push_mm> <open_ms> <taken>`.
- Caps frame: each line gains a fourth integer, the body's lung share per mille: intact Lung voxels in the torso over the stored baseline (absent intact = 0; no baseline = 1000). The frame is also re-sent when that figure changes though no capability did. **Stop rule:** if waking on it needs a new or changed view, add the narrowest one (intact Lung per body), bump `SCHEMA_VERSION` and its `arms.rs` pin, and say so in the report; Lung must **not** be added to `is_organ` (it would feed `organ_ok` and kill a body at a small lung loss).

- [ ] **Step 1: failing tests.** `wire.rs`: `parses_a_strike_with_winds`, `a_strike_without_winds_is_full_wind`, `rejects_malformed_wind_tails` (a body not targeted, a repeat, 1001, −1, a missing count, words after), `a_line_with_both_tails_parses`, `writes_a_clash_frame_with_what_the_guard_took`, `writes_a_caps_frame_with_lung_shares`. `strike.rs`: `strength_is_whole_at_and_above_fresh` (500, 750, 1000 → 1000), `strength_falls_to_the_floor_at_empty` (0 → 600; 250 → 800), `a_winded_blow_cuts_shallower` (the same recorded sword heavy at wind 1000, 250 and 0: removed counts strictly fall; printed), `a_winded_blow_loses_a_clash_it_won_fresh`, `a_winded_guard_brings_less_and_opens_sooner` (the number of the same blows to knock it open falls), `a_winded_guard_rises_slower`, `a_winded_guard_is_pushed_further`, `a_winded_swing_brings_less_when_struck`, `full_wind_changes_no_recorded_example` (every line of `player-strike-lines.json`, `clash-lines*.json`, `guard-lines.json` and 3B-3's: the same `Struck` with the tail absent and with every figure 1000), `wind_makes_no_difference_between_the_bodies` (the same-blow test at wind 300 for either thrower). `tests/server.rs`: `a_stopped_blow_reports_what_the_guard_took`, `a_lung_wound_alone_sends_a_caps_frame`, `a_whole_body_reports_full_lungs`, `a_spear_through_a_lung_lowers_the_share` (a recorded charged spear thrust to the chest; the share printed).
- [ ] **Step 2:** fail. **Step 3:** implement. **Step 4:** `cargo test -p duel` all pass; pins untouched; server on 8097 with scratch data, a recorded line with and without a `b` tail over a socket; stopped by pid.
- [ ] **Step 5:** commit `feat(server): a strike carries wind; what a guard took; lung share with the capabilities`.

### Task 7: Client — wind in the fight: weaker swings and guards, stopped blows, lungs

**Files:**
- Modify: `game/client/wind.js`, `game/client/cut.js` (`Cut.request`), `game/client/bout.js` (`strikeLine`, `clashed`), `game/client/net.js` (clash and caps decode), `game/client/guard.js`, `game/client/overhead.js` / `game/client/attack.js` (the windup handed to `Attack.start`), `game/client/main.js`, tests `wind.test.mjs`, `cut.test.mjs`, `bout.test.mjs`, `net.test.mjs`, `guard.test.mjs`, `attack-hold.test.mjs`

**Interfaces:**
- Consumes: Task 6's tails and frames.
- `Wind.claim(w, now, knobs) → integer 0..1000 | null`: null at or above the fresh mark (and not gasping); 0 while gasping; else the wind rounded.
- `Cut.request(…, winds)`: optional last argument `{ attacker, bodies: [[id, pm]] }` with nulls allowed; writes the `b` tail only if some figure is not null, writing 1000 for the nulls beside it. Absent or all null: the line is byte for byte today's.
- `Bout.strikeLine` passes the attacker's claim and each posed target's; `Bout.clashed` returns `guard.taken` too. `Net.decode`: `clash.guard.taken`; a `caps` line of four integers gives `lungs` (a three-integer line still decodes, lungs 1000).
- `Wind.capacity(lungPm, knobs) → max(lungs_floor, 1000 − lung_gain × (1000 − lungPm))`; `Wind.setLungs(w, lungPm, knobs)`: sets the capacity and lowers the wind to it without touching `restUntil` or the gasp.
- `Wind.windup(ms, t, knobs) → ms × stretch(t, windup_pm)`: the row handed to `Attack.start` has its `windup_ms` so stretched, for both bodies; at `t` 1 the row object is the same one.
- `Guard.weight(g, now, raiseMs)` is called with `raiseMs × Wind.stretch(t, raise_pm)`.
- `main.js` wiring only: the defender's `Wind.spend(… Wind.cost("block", { taken }) …)` in the `clash` handler; `Wind.setLungs` in `applyCaps` for each body (held with the caps until the cut is shown, as they are).

- [ ] **Step 1: failing tests.** `wind.test.mjs`: `no_claim_at_or_above_fresh`, `a_gasping_body_claims_zero`, `capacity_follows_the_lungs_steeply` (1000 → 1000; 980 → 300; 960 → 150; 997 → 895; 0 → 150), `capacity_falling_takes_the_wind_with_it_and_does_not_gasp`, `recovery_is_scaled_by_capacity`, `a_tired_windup_is_longer_up_to_1_4`, `a_fresh_windup_is_the_same_row`. `cut.test.mjs`: `no_wind_tail_at_full_wind`, `writes_the_wind_tail_after_the_weapon_tail`, `a_full_body_beside_a_winded_one_is_written_as_1000`. `bout.test.mjs`: `the_players_strike_lines_are_unchanged` green untouched; `a_winded_attacker_is_in_the_line`; `a_stopped_blow_reports_what_was_taken`. `net.test.mjs`: `decodes_what_the_guard_took`, `decodes_lung_shares`, `three_integer_caps_lines_still_decode`. `guard.test.mjs`: `a_tired_guard_rises_slower`. `attack-hold.test.mjs`: `a_stretched_windup_changes_no_pose_at_a_given_stage`.
- [ ] **Step 2:** fail. **Step 3:** implement.
- [ ] **Step 4:** client suite; pins green; `swing-keys.mjs check`. Page on 8098 with `wind.show` 1: dash until gasping, swing: the windup is visibly longer and the strike line ends in a `b` tail; hold `F` against `K` until the bar falls with each stopped blow. Console clean.
- [ ] **Step 5:** commit `feat(client): tired swings and guards; stopped blows cost wind; lungs set the capacity`.

### Task 8: Client — the clone tires, rests, and dashes on `T`

**Files:**
- Modify: `game/client/mind.js`, `game/client/bout.js` (`view`), `game/client/clone.js` (`step`), `game/client/input.js` (`KeyT`), `game/client/main.js`, tests `mind.test.mjs`, `bout.test.mjs`, `clone.test.mjs`, `input.test.mjs`; `README.md` (keys)

**Interfaces:**
- `Bout.view(…)` gives the clone's `wind` and `capacity`. `Mind.create()` gains `resting: false`.
- `Mind.decide`: fighting and not passive, sets `m.resting` when `me.wind < knobs.cloneRest`, clears it when `me.wind ≥ Math.min(knobs.cloneReady, me.capacity − 50)`. While resting: `goal` on the line from the player through the clone at `Mind.REST_OFF` (1.8) × `me.reach` from the player, `face` the player, `attack: null`, `crouch: false`; an order already given is finished, not dropped. The return gains `resting: boolean`.
- The clone's hold for a charged swing is timed from the swing's own (stretched) windup, not the row's.
- `Clone.step(state, dt, playerPos, posture, knobs, order)`: `order.dash` true starts a dash straight away from the player when the clone is standing, on its feet and not already dashing: `Move.C.BOOST_SPEED × boostScale` for `BOOST_MS`, held inside the walls as its walk is, then its speed at most `BOOST_EXIT`. `state.dash` is `{ elapsed }` while it runs (for the pose's `boost`, the drop through `Crouch.dashDrop`, and the smear flag); `state.dashes` counts.
- `Input`: `KeyT` is a pressed (not held) test key, `Input.takeCloneDash(i) → boolean`, ignored with modifiers or the panel open.
- `main.js` wiring only: `T` → the order; `Wind.paid` for the clone's `dashes`; `clonePose.boost`, `clonePose.crouch` (`Crouch.lower`) and the clone's smear flag from `state.dash`; the tuning handler hands `wind.clone_rest` / `wind.clone_ready` to the mind's knobs.

- [ ] **Step 1: failing tests.** `mind.test.mjs`: `the_clone_rests_when_its_wind_is_low`, `a_resting_clone_backs_off_to_1_8_reach_and_does_not_attack`, `it_comes_back_when_most_of_its_wind_is_back`, `a_clone_with_small_lungs_comes_back_at_its_capacity`, `a_followed_resting_clone_keeps_backing_and_does_not_attack`, `a_passive_clone_never_rests_or_spends`, `an_order_in_hand_is_finished_before_resting`, `a_tired_clones_hold_uses_the_stretched_windup`. `clone.test.mjs`: `the_test_dash_goes_straight_back_about_two_and_a_half_metres`, `the_test_dash_stops_at_the_wall`, `no_dash_when_down_or_already_dashing`, `no_order_is_todays_step` (bit-identical). `input.test.mjs`: `t_asks_for_the_clones_dash_once`. `bout.test.mjs`: `the_view_carries_wind`.
- [ ] **Step 2:** fail. **Step 3:** implement.
- [ ] **Step 4:** client suite; pins green. Page on 8098: `T` dashes the clone back, low; ten `T`s leave it gasping; with it fighting, count its swings until it backs off, the seconds it rests, and whether it returns. Console clean.
- [ ] **Step 5:** commit `feat(client): the clone tires and rests; T makes it dash`.

### Task 9: Calibrate, play at real 60 fps, document

**Files:**
- Create: `game/client/tools/record-wind-lines.mjs`, `game/client/test/fixtures/wind-lines.json` (pinned from here on)
- Modify: `game/src/strike.rs` (tests), `game/src/tuning.rs` defaults only if the examples need it, the master design (a new numbered section "Wind in the fight (stage 3C-2)"), `README.md`, `docs/HANDOFF.md` (counts, keys, where 3C stands)

- [ ] **Step 1: record**, modelled on `record-guard-lines.mjs`: both bodies standing still, lines built by the game's own code. Scenes: sword light and heavy and a charged spear thrust at the chest, attacker wind 1000, 400, 250, 0; the sword heavy on a middle one-handed sword guard with the guarding body's wind 1000, 250, 0; a level slash at head height and a slash at the shins against a body posed at the middle of a dash (the entry keeps whether the browser's contact test met the body).
- [ ] **Step 2: calibrate** with Rust tests replaying the lines at rolls 850, 1000, 1150, tuning only `wind.*`:
  - E1 `a_spent_fighters_heavy_cuts_about_as_a_fresh_light`: the sword heavy at wind 0 removes fewer voxels than at 1000 and no fewer than the fresh light.
  - E2 `a_spent_guard_is_knocked_open_by_about_two_thirds_as_many_blows`.
  - E3 `a_deep_spear_wound_in_a_lung_leaves_a_capacity_near_300`: the recorded charged thrust, then the share through `Wind.capacity`'s rule restated in the test: 200 to 450. If the thrust takes no lung at the recorded aim, re-aim the scene at the lung; if no aim gives 200 to 450 with `wind.lung_gain` inside its range, that is stop S2.
  - E4 `the_duck_is_real_on_the_server`: the level head-height line against the dashing pose is refused or removes nothing; the shins line removes voxels.
  - E5: every earlier example test (3B-1's, 3B-2's, 3B-3's) passes untouched.
- [ ] **Step 3: play it** on 8098, real 60 fps, default knobs, keys and mouse only, and report counts: (a) the fighting clone left alone to attack a guarding player: swings until its first rest (target 8 to 12), seconds resting, three cycles; (b) chase the resting clone: does it ever attack; (c) light swings as fast as they come until the gasp: how many; one a second: does the wind hold; (d) hold `F` against `L` until knocked open, fresh and after six dashes: blows each; (e) take the spear, thrust the clone's chest until its breathing changes: thrusts, and its swings before each rest after; (f) `T` beside a level player swing: does it pass over; (g) `R`, reload, death, a weapon swap and a severed weapon hand while winded.
- [ ] **Stops: report with the evidence, do not tune further or change code.** S1: no `wind.*` setting inside the ranges gives (a) 6 to 14 swings with E1 and E2 holding. S2: E3 cannot hold. S3: in (c) fewer than 8 or more than 25 light swings to the gasp. S4: any pin red or an earlier example changed.
- [ ] **Step 4: docs.** The master design's section in 3B's style: what was built, the calls (this plan's 9-16 and any made while building), the examples as a table with figures, what play showed, known and left, judge by eye. README: `T`, the `b` tail, the `g` tail's third number, the caps line's fourth, the fixture list, test counts. HANDOFF: an update section.
- [ ] **Step 5:** all suites; `swing-keys.mjs check`; commit `feat: wind in the fight; calibrated`.
