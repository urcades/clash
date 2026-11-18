# Stage 3E-1: the clever clone's eyes and feet — implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The fighting clone perceives the player through its own eyes and ears a reaction time late, keeps a distance set by both reaches, circles, steps in to strike and out again, rushes a turned back, holds off when it is the weaker and presses when the player is; its blow is still the plain mind's one blow. A skill dial and a boldness dial; the plain mind kept behind a knob.

**Architecture:** Everything is in the browser, as the plain mind is. Four new pure modules: `skill.js` (the dial's figures and the `clone.*` knob reader), `senses.js` (field of view, a run of snapshots of what the player shows, the reaction delay, memory, hearing, touch), `feet.js` (the two distances, the circling side, goals that respect walls and the player's body) and `duelist.js` (the clever mind: intentions, and the plain mind called on a view built from what was sensed for the blow itself). `mind.js` is not changed except for one added export. `main.js` builds the snapshot, feeds the senses, chooses the mind by `clone.mind`, and passes the decision to the wiring the plain mind already uses. The server gains thirteen knobs and one changed default; no rule, no stored state.

**Tech Stack:** Rust (crate `duel`, fold3 at `.reference/fold3`), plain JS client (no libraries, no build), `cargo test -p duel`, `node --test game/client/test`.

**Spec:** `docs/superpowers/specs/2026-11-15-stage-3e-clever-clone-design.md` (sections 2, 4, 5, 7, 12, 13, 15 "3E-1", 16). It wins over this plan where they disagree; report the disagreement.

**Checked against:** commit 9152b75 (branch `stage-3b`: 3B-1 and 3B-2 built, 3B-3 not; 3C and 3D not built). Every file:line below is from that commit and from `.superpowers/sdd/2026-11-15-stage-3e/builder-check.md` (facts 1-9 and 12, in the worktree this plan was written in; copy it into the build's workspace). **This plan is built only after all of 3B is merged to `main`; Task 1 re-reads it against the code as it then is.**

**Required reading for every task:** `docs/HANDOFF.md` sections 1-3; the spec sections above; the builder check's facts for the files the task touches; `game/client/mind.js` whole (116 lines); the master design's section 23 (the clone attacks) and the 3B sections after it.

## Global Constraints

- The clone must not cheat. The clever mind's only knowledge of the player is what `Senses` hands it. No module of this plan but `main.js` may read the player's live state, and `main.js` passes it only into `Senses.shot`.
- Nothing the mind does is new on the wire: orders to its fighter, the floor take, the crouch, as the plain mind's decision is wired today.
- `clone.mind` 0 gives the plain mind deciding exactly as today (`game/client/test/mind.test.mjs` untouched and green; its 22 tests are the pin). `P` gives the passive clone exactly as today (`step_without_a_goal_is_todays` green untouched).
- Pinned, untouched and green: `a_sword_strike_is_unchanged`, `a_blow_is_resolved_the_same_whoever_throws_it`, every fixture under `game/client/test/fixtures/` and `game/tests/fixtures/`. No fixture is re-recorded. If one fails, stop and report.
- `mind.js` changes by one line only (Task 4's added export). `Bout.view`'s present fields and the decision's present fields (`goal, face, attack, take, crouch`) keep their meaning; additions only.
- Counts at 9152b75, which only grow: 93 tuning knobs with four count pins (`game/src/tuning.rs:274`, `:352`, `:371`, `game/tests/server.rs:910`), `FILES` 30 (`game/src/page.rs:6`), `FORMAT_VERSION` 38, `SCHEMA_VERSION` 13. Knobs become 106 in Task 2 only. No format or schema bump: nothing stored changes.
- Client: no libraries, no build step. Logic in loadable modules with tests; `main.js` is wiring. A new module is added to `FILES` by hand, after what it uses and before `main.js`; no test catches a miss, so each task that adds one loads the page. After any `main.js` change the client suite passes and the page loads with a clean console.
- Chance comes only from the `rng` handed in. Tests use a seeded one.
- The numbers the owner tunes are knobs (Task 2). Dwell times and thresholds that shape an intention are named constants at the top of `feet.js` / `duelist.js`, as the plain mind's are, and are listed in the Task 8 docs as knob candidates.
- Never touch `.reference/fold3`, `../fold3`, ports 8090/8095/8096 or the repo's `data/`. Builders: 8097 (server writer), 8098 (client writer); reviewers 8099; scratch data folder; stop by pid, never `pkill`. One writer per file at a time: Task 2 (server) may run beside Tasks 3-6 (client); Task 7 needs 2-6; Task 8 runs alone.
- Play is judged at real 60 frames a second on the real clock (a scratch, uncommitted tick hook may drive `frame()`; never a slowed clock).
- Commit trailer: `Co-Authored-By: <your model name> <noreply@anthropic.com>`.

## Calls made while planning

1. **Knobs (13 new, 93 → 106).** Stored as the conventions at `tuning.rs` have it (thousandths, `_pm` plain per mille):
   `clone.mind` 1000 (0..1000; 0 plain, else clever), `clone.show` 0 (0..1000), `clone.skill` 5000 (0..10000), `clone.react_pm` 1000 (0..5000), `clone.aim_pm` 1000 (0..5000), `clone.bold_pm` 400 (0..1000), `clone.one_eye_pm` 2000 (1000..5000), `clone.eye_out_deg` 100000 (0..180000), `clone.eye_in_deg` 60000 (0..180000), `clone.head_deg_s` 360000 (0..3600000), `clone.accel_mm_s2` 20000000 (1000000..100000000), `clone.measure_mm` 200 (0..2000), `clone.strike_pm` 700 (100..1000). `clone.walk_mm_s` default 1600000 → 2800000. The spec's `clone.read_pm` and `clone.parry_pm` come with 3E-2 and 3E-3, which first read them. The spec's "three angles" are two knobs: each eye's outward and inward reach.
2. **The dial.** `Skill.figures` interpolates in straight lines through the spec's anchors at skill 0, 5 and 10; all four figures are returned though 3E-1 uses two. The reaction time is floored at 180 ms after its trim.
3. **An eye sees** while `Sight.blind` for it is under 0.5. The player is seen when the bearing of the middle of their placed body from the clone's head, measured from the head's front, is inside the field on that side, the clone is awake, and at least one eye sees.
4. **Snapshots.** One a frame while the player is seen, kept for 600 ms. The mind is handed the newest one at least a reaction time old. It is "fresh" when that snapshot is under 150 ms older than the reaction time; otherwise the player is out of sight and the same record serves as memory, with its age. The newest snapshot ever taken is kept as memory when the run empties.
5. **What a snapshot holds** (3E-1 needs no bones; 3E-2 adds them): place, facing, look yaw, head place, posture and `down`, crouch drop, chest, top, centre, radius, alive, awake, what is held (row, style, grip, hand, bare) and its measured reach, guard (`weight`, `level`, `side`) or null, swing (`hand`, `kind`, `stage`, `charge`) or null, `dash`, `opened`, each eye's status, each hand's grasp as shown, `atRack` (the rack hint is showing for the player).
6. **Hearing.** A noise gains `by` (the body that made it, or 0). The clone hears noises not its own whose reach covers its place: it keeps the latest as `{ pos, kind, t }`. Touch: a blow that lands on the clone or its guard is kept as `{ dir, t }`.
7. **Range error.** The clone's idea of how far the player is carries an error drawn once per intention: up to ± 3 × the aim figure (0.36 m at skill 0, 0.18 at 5, 0.06 at 10), times `clone.one_eye_pm` with one eye. Its blow's aim height carries up to ± the aim figure, times the same.
8. **The two distances.** Measure = max(the seen weapon's reach + `clone.measure_mm`, its own striking distance). Striking distance = max(`clone.strike_pm` × its own reach, the two radii). Reaches are `Bout.reach`'s.
9. **Boldness in play** = `clone.bold_pm` + 0.2 for each weakening it sees of the player (down, unarmed, knocked open, facing more than 90° away, blind on the side the clone stands on, at a rack) − 0.2 for each of its own the player does not share (a hand that cannot grasp, an eye that does not see, not standing, unarmed), held to 0..1.
   - ≥ 0.7 **press**: stay at the striking distance and strike whenever the plain rule allows.
   - ≤ 0.2 **hold off**: stay at the measure + 0.3 m, facing, and strike only if the player comes inside its striking distance.
   - between, **the duel**: come to the measure; circle there for 1.0 to 2.5 s × (1.3 − boldness); step in to the striking distance; one blow, or two with chance equal to boldness; step out to the measure.
10. **A turned back** (the player seen facing more than 90° away): rush, whatever the boldness: straight to the striking distance and strike.
11. **Circling side:** toward the player's side whose eye does not see, if one; else the side of a hand that holds nothing or cannot grasp; else the side that keeps the clone's own seeing eye toward the player, if it has lost one; else by chance. Re-chosen every 3 to 6 s, and at once when its goal would lie within 0.8 m of a wall limit.
12. **Not through the player.** `Clone.step`'s goal mode takes the player's place and the two radii and never moves the clone inside them (it slides round); `Feet.clear` also picks goals whose straight walk does not cross the player.
13. **Out of sight.** With memory only, it turns its head and then its body toward the latest of the last seen place and the last heard noise, and walks to the measure from the last seen place. It does not attack what it does not see.
14. **Blind** (no eye sees): it walks toward the last heard noise; when a noise newer than 500 ms lies within its reach, or it was struck within 500 ms, it turns there and throws the plain mind's blow at chest height (1.3 m above its feet) toward it. No floor take, no circling.
15. **The blow, the downed player, the dead player, its own injury postures** are the plain mind's: `Duelist.decide` calls `Mind.decide` on a view whose `other` is built from the snapshot, takes its `attack`, `take` and `crouch`, and takes its `goal` and `face` too whenever the player is down, dead or unconscious, or the clone is not standing. So 3B-2's downed-player rules stand until 3E-2.
16. **Half-blind stance.** While not striking, a clone with one seeing eye faces 0.3 rad past the player, toward its blind side, so its seeing eye leads. To strike it faces them squarely (the plain rule's 20°).
17. **The head.** Fighting under the clever mind, the look turns toward the mind's `look` point at `clone.head_deg_s`; the field of view is taken from the head bone as drawn. Under the plain mind and passive, `lookAt` is as today.
18. **Acceleration.** `clone.accel_mm_s2` applies in `Clone.step`'s goal mode (both fighting minds); the passive clone keeps `ACCEL` 6.
19. **`clone.show`** adds one line under the clone's condition list: the intention's name, then what it last noticed, e.g. `circling left · sees sword, guard up · 0.25 s late`, `seeking · last seen 1.4 s ago`, `blind · heard step`.
20. **`R` and `P`** start the senses and the clever mind afresh (nothing remembered), as they do the plain mind.

## Review Focus

- **The honesty rule.** A change to anything the player does outside the field, or within the last reaction time, must not change the decision. → Task 4 `what_is_behind_it_cannot_change_what_it_decides`, `what_is_newer_than_its_reaction_time_cannot_change_what_it_decides`; Task 7's grep step (no new read of player state in `main.js` outside the `Senses.shot` call).
- **Frame rate and stalls.** A long frame, a background tab or a reload leaves gaps in the snapshot run; the mind must get an old snapshot or memory, never a newer one and never an exception. → Task 4 `a_gap_in_the_run_serves_the_older_snapshot`, `an_empty_run_serves_memory`.
- **Held-back state.** What a blow did to the player is shown only at the cut's reveal; the snapshot must be built from what is shown (`holds` as gated, `playerRec` caps as shown), or the clone knows of a wound before anyone can see it. → Task 7 `the_snapshot_is_of_what_is_shown`.
- **Walls and corners.** A circling clone pushed to a wall, a player with their back in a corner: the clone must not jitter, stick or stand inside the player. → Task 5 `a_goal_past_the_wall_is_brought_inside`, `the_clone_never_enters_the_players_body`; Task 6 `circling_turns_back_at_a_wall`; Task 8 play (e).
- **Nothing changes for the plain and the passive clone** but the walking pace. → Global Constraints' pins; Task 5 `no_accel_and_no_avoid_is_todays_step`; Task 7 `the_plain_mind_is_wired_as_before`.
- **Its own noises and its own body.** The clone must not turn toward its own footfalls or count the player's lost hand as its own. → Task 4 `it_does_not_hear_itself`; Task 6 `its_own_injuries_lower_its_boldness_and_the_players_raise_it`.

---

### Task 1: Refresh against the then-current `main`

No product code. Output: `refresh.md` in the build's workspace, and this plan edited in place where a line number, count or name moved (one docs commit).

- [ ] **Step 1:** record `git rev-parse main`, and the counts: tuning knobs and the four pin sites, `FILES` length, `FORMAT_VERSION`, `SCHEMA_VERSION`, `cargo test -p duel` and client test totals. Replace 93, 106, 30 and the pin line numbers in this plan.
- [ ] **Step 2: 3B-3 (the parry).** Read its section of the master design and its ledger. Re-verify: `Guard`'s exports used here (`Guard.opened`, `Guard.weight`, `Guard.aim`, `Guard.hit`); where `Guard.aim` for the player is computed (was `main.js:2565`); whether a parried or opened-up body has a new state the snapshot's `opened` must cover; the clone block of `main.js` (was `:2418-2470`, `:2660-2720`).
- [ ] **Step 3: if 3C is built.** The clone's rest rule lives in or beside the mind: the clever mind must keep it (call it from `Duelist.decide` as the plain mind's is called) until 3E-4 replaces it; note where. A snapshot gains the breath state only in 3E-4. `T` and any new `clone.*`/`wind.*` knobs: check no key in call 1 collides.
- [ ] **Step 4: if 3D-1 or later is built.** `Weapons.swingFor`, `Bout.wielded`, `Bout.view`'s `self` (one item per body became one per hand): which hand's reach is "its reach" and "the player's reach" (the longer of the two hands' items); the snapshot's `held` becomes per hand; call 11's "a hand that holds nothing" reads the new holds. Keys: confirm none is taken by this plan (it takes none).
- [ ] **Step 5:** re-verify, with file:line: `Mind.decide` and its `choose` (`mind.js:45-95`); `Bout.view` (`bout.js:423-446`) and `Bout.reach` (`:371-395`); `mindView` (`main.js:1783-1795`); `Clone.step`/`approach` (`clone.js:186`, `:232-267`), `ACCEL` (`:35`), `LIMIT` (`:38`); `lookAt` for the clone (`main.js:2090-2096`, `:2698`); `Sight.blind`, `Sight.status`, `Sight.plane` (`sight.js:76-106`); `noiseAt` and its call sites (`main.js:2183-2187`, `:897`, `:931`, `:1051`, `:2176`, `:2195`, `:2603`, `:2741`, `:2778`), `Noise.push` (`noise.js:34-39`); the tuning handler (`main.js:938-957`) and `mindKnobs` (`:371`); `drawHud` lines (`main.js:1997-2024`); `clone_fight_knobs_are_seeded` (`tuning.rs:333`); tests and tools that name `Mind` (builder check fact 9).
- [ ] **Step 6:** any item above that no longer holds in a way a line edit cannot fix (a renamed module is a line edit; a mind that moved to the server is not) is a stop: report to the controller with the evidence before Task 2.

### Task 2: Server — the knobs

**Files:** Modify `game/src/tuning.rs` (`KNOBS`, the seed test at `:333`, the counts at `:274`, `:352`, `:371`), `game/tests/server.rs:910`.

**Interfaces:** the thirteen keys, defaults and ranges of call 1; `clone.walk_mm_s` default 2800000.

- [ ] **Step 1: failing tests.** `tuning.rs`: `clever_clone_knobs_are_seeded` (each key of call 1 with its default, min and max); `clone_fight_knobs_are_seeded` edited to 2800000 for the walk and nothing else; the three counts 106. `tests/server.rs`: the count pin 106.
- [ ] **Step 2:** run `cargo test -p duel` — the new and edited tests fail. **Step 3:** add the rows.
- [ ] **Step 4:** `cargo test -p duel` all pass; `git diff --stat` shows no `schema.rs` change.
- [ ] **Step 5:** commit `feat(server): knobs for the clever clone; the clone walks at the player's pace`.

### Task 3: Client — the dial (`skill.js`)

**Files:** Create `game/client/skill.js`, `game/client/test/skill.test.mjs`. Modify `game/src/page.rs` (`FILES` + 1, after `mind.js`).

**Interfaces (produces):**
- `Skill.DEFAULTS` (frozen): `{ mind: 1, show: 0, skill: 5, react: 1, aim: 1, bold: 0.4, oneEye: 2, eyeOut: 100° in rad, eyeIn: 60° in rad, headRate: 2π rad/s, accel: 20 m/s², measure: 0.2 m, strike: 0.7 }`.
- `Skill.knob(knobs, key, value) → boolean`: takes a tuning frame's `clone.*` key of call 1 into `knobs` in the units above (true when it was one of them), as `Crouch.knob` does (`crouch.js:26-34`).
- `Skill.figures(skill, trims = { react: 1, aim: 1 }) → { reactMs, read, parryMs, aimM }`: anchors (0, 5, 10): `reactMs` 450, 250, 180; `read` 0.5, 0.75, 0.95; `parryMs` 200, 90, 30; `aimM` 0.12, 0.06, 0.02; `skill` held to 0..10; `reactMs × trims.react` then floored at 180; `aimM × trims.aim`.
- `Skill.FLOOR_MS = 180`.

- [ ] **Step 1: failing tests** (`skill.test.mjs`): `the_anchors_are_the_specs` (the twelve figures at 0, 5, 10); `between_anchors_is_a_straight_line` (2.5 → 350 ms, 0.09 m; 7.5 → 215 ms, 0.04 m); `skill_is_held_to_its_range` (−1 as 0, 11 as 10); `a_trim_scales_one_figure_only`; `the_reaction_never_goes_under_180_ms` (skill 10 with react 0.1); `knob_reads_each_key_in_its_unit` (`clone.eye_out_deg` 100000 → 1.7453 rad within 1e-4; `clone.accel_mm_s2` 20000000 → 20; `clone.measure_mm` 200 → 0.2; `clone.skill` 5000 → 5; `clone.bold_pm` 400 → 0.4; `clone.mind` 0 → 0); `knob_ignores_other_keys` (`clone.walk_mm_s` → false, knobs unchanged).
- [ ] **Step 2:** run `node --test game/client/test/skill.test.mjs` — fail. **Step 3:** implement.
- [ ] **Step 4:** client suite passes. **Step 5:** commit `feat(client): the clone's skill dial`.

### Task 4: Client — the senses (`senses.js`), and noises that say who made them

**Files:** Create `game/client/senses.js`, `game/client/test/senses.test.mjs`. Modify `game/client/noise.js` (`push` keeps `by`), `game/client/mind.js` (add `choose` to the returned object: the one allowed line), `game/src/page.rs` (`FILES` + 1, after `skill.js`), `game/client/test/noise.test.mjs`.

**Interfaces (produces):**
- `Senses.KEEP_MS = 600`, `Senses.FRESH_MS = 150`, `Senses.NEAR_MS = 500`, `Senses.SEES = 0.5`.
- `Senses.field(eyes /* { left, right }: Sight.blind's 0..1 */, knobs) → { left, right }` radians seen to each side of the head's front: a side's reach is the largest of `eyeOut` if that side's eye sees and `eyeIn` if the other eye sees; 0 if neither.
- `Senses.sees(field, head /* { pos [x,y,z], front [x,z] unit } */, point [x,y,z]) → boolean` (horizontal bearing only; a point at the head is seen if any eye sees). "Left" is the head's left as `Sight.plane` gives it.
- `Senses.create() → s`; `Senses.reset(s) → s`.
- `Senses.shot(src) → snapshot`: a plain copy of call 5's fields from `src` (arrays copied), frozen.
- `Senses.look(s, now, snapshot | null)`: the frame's sight (null: not seen); drops shots older than `KEEP_MS`, always keeping the newest as memory.
- `Senses.hear(s, noise /* { kind, pos, reach, t (s), by } */, self /* { id, pos } */)`; `Senses.struck(s, dir [x,z], now)`.
- `Senses.recall(s, now, reactMs) → { you: snapshot | null, fresh: boolean, age: ms | null, heard: { pos, kind, t } | null, struck: { dir, t } | null }`: `you` is the newest shot taken at or before `now − reactMs` (else the memory shot if it is that old, else null); `fresh` when `you` is at most `reactMs + FRESH_MS` old; `age` is `now −` its time.
- `Noise.push` keeps `by` (0 when absent). `Mind.choose(knobs, rng)` exported unchanged.

- [ ] **Step 1: failing tests** (`senses.test.mjs`): `two_eyes_see_100_degrees_each_side`; `one_eye_sees_100_on_its_side_and_60_across` (left lost: left 60°, right 100°); `no_eye_sees_nothing`; `an_eye_half_cleared_sees` (blind 0.49 sees, 0.5 does not); `a_point_behind_is_not_seen` (bearings 99° and 101° either side of the edge; the head turned, not the body, moves the edge); `recall_serves_the_newest_shot_a_reaction_time_old` (shots every 16.7 ms, react 250: the one served is 250 to 267 ms old); `what_is_newer_than_its_reaction_time_cannot_change_what_it_decides` (replace every shot newer than `now − reactMs` with a different one: `recall` deep-equals); `a_gap_in_the_run_serves_the_older_snapshot` (no shots for 400 ms then one: for the next 250 ms `recall` gives the old one and `fresh` false once it is over 400 ms old); `an_empty_run_serves_memory` (seen once, then nothing for 5 s: `you` is that shot, `fresh` false, `age` ≈ 5000); `never_seen_is_null`; `shots_older_than_600_ms_are_dropped_but_memory_is_kept`; `a_snapshot_is_a_copy` (changing `src.pos` afterwards changes nothing; the shot is frozen); `it_hears_a_noise_within_its_reach_only` (a step 2 m away heard, 2.1 m not); `it_does_not_hear_itself` (`by` equal to its id); `the_latest_noise_wins`; `being_struck_is_kept_with_its_direction`; `reset_forgets_everything`. `noise.test.mjs`: `a_noise_keeps_who_made_it`; the existing tests green untouched. `mind.test.mjs` green untouched.
- [ ] **Step 2:** run — fail. **Step 3:** implement.
- [ ] **Step 4:** client suite passes; the page on 8098 loads with a clean console (two new files in `FILES`). **Step 5:** commit `feat(client): the clone's senses: a field of view, a reaction time, memory, hearing`.

### Task 5: Client — a body quick enough to step (`clone.js`)

**Files:** Modify `game/client/clone.js`, `game/client/test/clone.test.mjs`.

**Interfaces (produces):**
- `Clone.step(state, dt, playerPos, posture, knobs)` in goal mode reads two more optional keys: `knobs.accel` (m/s², standing only; absent: `ACCEL`) and `knobs.avoid = { pos [x,y,z], radius }` (the clone's centre is never moved to within `radius` of `pos` horizontally: the step is turned along the circle; already inside, it moves straight out). Absent both, not a bit changes.
- `Clone.turnLook(look /* { yaw, pitch } */, want /* { yaw, pitch } */, dt, rate /* rad/s */) → look` (changed in place: each angle moves toward `want` by at most `rate × dt`, yaw by the short way round).
- `Clone.lookTo(head [x,y,z], bodyYaw, point [x,y,z]) → { yaw, pitch }`: the look angles `lookAt` (`main.js:2090-2096`) would set, as a pure function (moved here; `lookAt` calls it).

- [ ] **Step 1: failing tests** (`clone.test.mjs`): `no_accel_and_no_avoid_is_todays_step` (the recorded numbers of the existing goal tests, with the keys absent and with `accel: 6`); `a_quicker_body_covers_a_short_step_sooner` (0.6 m to a goal at walk 2.8: under 0.40 s with accel 20, over 0.55 s with 6); `it_still_stops_at_its_goal` (accel 20: never past the goal by more than `GOAL_NEAR`); `the_clone_never_enters_the_players_body` (a goal straight across the player from 2 m: every step's distance to `avoid.pos` ≥ radius − 1e-6, and it arrives within 3 s); `already_inside_it_moves_out`; `a_goal_past_the_wall_is_brought_inside` (goal at x 13: it stops at `LIMIT` and its speed falls to 0); `the_look_turns_at_its_rate` (π rad/s for 0.1 s moves the yaw 0.314, not more; the short way across ± π); `look_to_is_look_ats_angles` (three points, against values recorded from `lookAt` before the move).
- [ ] **Step 2:** fail. **Step 3:** implement. **Step 4:** client suite passes; `step_without_a_goal_is_todays` green untouched. **Step 5:** commit `feat(client): the clone gathers pace by a knob, walks round the player, and turns its head at a rate`.

### Task 6: Client — the feet and the clever mind (`feet.js`, `duelist.js`)

**Files:** Create `game/client/feet.js`, `game/client/duelist.js`, `game/client/test/feet.test.mjs`, `game/client/test/duelist.test.mjs`. Modify `game/src/page.rs` (`FILES` + 2, after `senses.js`).

**Interfaces:**
- Consumes: `Skill.figures`, `Senses.recall`'s result, `Mind.decide/swung/rested/choose`, a view of the clone's own body shaped as `Bout.view(...).self` plus `items` and `fighting`.
- `Feet.strike(reach, radii, knobs) → m` and `Feet.measure(yourReach, strike, knobs) → m` (call 8).
- `Feet.side(f, you, me, now, rng) → 1 | −1` (call 11; `f` is the feet's memory `{ side, until }`; 1 is counter-clockwise seen from above); `Feet.flip(f, now)`.
- `Feet.ring(me [x,z], at [x,z], dist, side, arc /* rad */) → [x, z]`: the point `dist` from `at`, `side × arc` round from the clone's present bearing.
- `Feet.inside(goal, limit, margin) → boolean`; `Feet.clear(from, goal, at, radii) → [x, z]` (the goal itself when the straight walk stays `radii` clear of `at`, else the tangent point on the nearer side).
- `Feet.WALL = 0.8`, `Feet.ARC = 0.5`, `Feet.TURN_MS = [3000, 6000]`.
- `Duelist.create() → d`; `Duelist.rested(now, knobs, rng) → d`; `Duelist.swung(d, recoveredAt, knobs, rng) → d` (as `Mind`'s, forwarding to the plain memory it keeps inside).
- `Duelist.decide(d, view, sense, knobs, now, rng) → { goal, face, attack, take, crouch, look [x,y,z] | null, intent, note }`: `view` as above; `sense` is `Senses.recall`'s result plus `{ eyes: { left, right } /* its own, 0..1 */, limit }`; `knobs` is the plain mind's knobs plus `Skill`'s (`skill`, `react`, `aim`, `bold`, `oneEye`, `measure`, `strike`). `intent` is one of `"close" | "circle" | "step-in" | "step-out" | "press" | "hold" | "rush" | "seek" | "grope" | "plain" | "idle"`; `note` is call 19's text. Calls 7 and 9-16 are its rules. Not fighting, or dead, or unconscious: `Mind`'s nothing, with `intent` `"idle"`.
- Constants at the top of `duelist.js`: `WEAK = 0.2`, `PRESS = 0.7`, `HOLD = 0.2`, `HOLD_MARGIN = 0.3`, `DWELL_MS = [1000, 2500]`, `BACK = π / 2`, `RANGE = 3`, `LEAD = 0.3`, `BLIND_AIM = 1.3`.

- [ ] **Step 1: failing tests.** `feet.test.mjs`: `the_measure_is_outside_the_seen_reach` (sword against sword, reach 1.32: strike 0.924, measure 1.52; against a dagger 0.74: measure 0.94; against a two-handed spear 1.92: 2.12); `the_strike_distance_is_never_inside_the_two_radii` (fist 0.61: 0.5); `a_short_weapon_against_a_long_one_keeps_the_long_measure`; `it_circles_toward_a_blind_side` / `…_an_empty_hand` / `…_to_keep_its_good_eye` / `…_by_chance_otherwise` (seeded); `the_side_is_kept_between_3_and_6_s`; `ring_stays_at_its_distance`; `clear_goes_round_the_player`; `inside_knows_the_wall`.
  `duelist.test.mjs` (a seeded rng; snapshots made with `Senses.shot`): `it_comes_to_the_measure_not_to_arms_length` (from 6 m: the goal is 1.52 m ± its range error from the seen place); `it_circles_at_the_measure` (successive goals stay at the measure and move round by the side); `after_its_dwell_it_steps_in_strikes_and_steps_out` (drive `decide` at 60 Hz with a body that moves to each goal: the intents run close → circle → step-in → an `attack` → step-out → circle; one or two attacks per step-in over 20 cycles at bold 0.4, never three); `a_turned_back_is_rushed` (`you.yaw` facing away: `rush`, goal at the striking distance, at any boldness); `a_weakened_player_is_pressed` (unarmed and down-on-a-knee: no step-out); `the_weaker_clone_holds_off` (its right hand cannot grasp and it is unarmed, the player whole: goal at measure + 0.3, no attack while the player stays at the measure, an attack when the player stands inside its striking distance); `its_own_injuries_lower_its_boldness_and_the_players_raise_it`; `it_reacts_to_the_weapon_it_last_saw` (the snapshot holds a sword, the truth a spear: the measure is the sword's); `what_is_behind_it_cannot_change_what_it_decides` (two runs identical but for what the player does while `sense.fresh` is false: equal decisions frame for frame); `out_of_sight_it_seeks_the_last_seen_or_heard_place` (no attack; `look` at the newer of the two); `blind_it_walks_to_a_noise_and_swings_at_one_in_reach` (no eye sees: `grope`; a step heard 0.9 m away within 500 ms → an attack at height 1.3 facing it; nothing heard → no attack ever, over 10 s); `blind_and_struck_it_swings_that_way`; `one_eyed_it_leads_with_the_seeing_eye_and_squares_up_to_strike` (face 0.3 rad off while circling, within 20° when it attacks); `skill_changes_how_far_off_its_distance_is` (the spread of its goal's distance over 200 seeded intentions: at skill 0 over 0.25 m, at 10 under 0.07 m); `one_eye_doubles_its_errors`; `the_blow_is_the_plain_minds` (when it attacks, `kind` and `holdMs` are what `Mind.choose` gives for the same rng draw; `height` is the seen chest ± the aim figure); `a_downed_dead_or_unconscious_player_is_the_plain_minds` (goal, face, attack, crouch equal `Mind.decide`'s on the same seen view); `kneeling_it_is_the_plain_mind`; `near_a_wall_it_turns_back` (circling toward a wall 0.5 m off: the side flips, goals stay inside); `circling_turns_back_at_a_wall` over 30 s in a corner never yields a goal outside the limit; `not_fighting_or_dead_it_does_nothing`; `the_note_names_the_intent_and_what_it_noticed`; `decide_does_not_change_its_view_or_sense`.
- [ ] **Step 2:** run — fail. **Step 3:** implement.
- [ ] **Step 4:** client suite passes; `mind.test.mjs` untouched; page loads clean on 8098. **Step 5:** commit `feat(client): the clever clone's feet and mind: the measure, circling, stepping in and out`.

### Task 7: Client — wiring (`main.js`)

**Files:** Modify `game/client/main.js`, `game/client/bout.js` (`Bout.shown`), `game/client/test/bout.test.mjs`.

**Interfaces:**
- Consumes everything above and Task 2's knobs.
- `Bout.shown(src) → the object Senses.shot takes`, pure, from what `main.js` hands it: `{ fighter /* fp */, pos, yaw, look, head, posture, crouch, chest, top, centre, radius, caps /* as shown */, held /* Weapons.swingFor(arms, holds, PLAYER, "light") */, rig, guard /* { weight, aim } | null */, opened, dash, eyes /* [status, status] */, atRack, now }` → call 5's fields (`reach` by `Bout.reach`; `swing` from the fighter's swing and `Attack.phase`; grasp from the caps as shown).
- `main.js`, wiring only:
  1. the tuning handler passes `clone.*` keys to `Skill.knob(cleverKnobs, …)` beside the existing lines; the stand-in `walk: 1.6` at `:371` becomes 2.8;
  2. the player's `Guard.aim` (was computed inline at `:2565`) is kept in a variable the snapshot reads;
  3. `noiseAt(kind, pos, reach, by)`: every call site passes its maker (builder check fact 5); the clone's senses are fed every noise before the `Noise.wanted` gate; the display list is gated as today;
  4. the clone's flinch (`:934`) and `Guard.hit(cloneGuard, …)` (`:893`) also call `Senses.struck`;
  5. each frame before the decision: the clone's eyes by `Sight.blind(sightState, CLONE, cloneCaps, 0|1, now, sight)`, its head from `cloneBones` by `Sight.plane`, `Senses.look(senses, now, seen ? Senses.shot(Bout.shown(…)) : null)`, then `Senses.recall(senses, now, Skill.figures(…).reactMs)`;
  6. the decision: `clone.mind` 0 → `Mind.decide(mind, mindView(cloneCaps), …)` as today; else `Duelist.decide(duelist, { fighting, self: mindView(cloneCaps).self, items: … }, sense, knobs, now, Math.random)`. Everything below the decision is shared. `Mind.swung`/`Duelist.swung`, `Mind.rested`/`Duelist.rested` by the same choice; `R`, `P` and a change of `clone.mind` reset both and the senses;
  7. `Clone.step`'s fighting knobs gain `accel` and `avoid: { pos: player.p, radius: 2 × Move.BODY_RADIUS }`;
  8. the look: clever and fighting, `Clone.turnLook(clonePose.look, Clone.lookTo(cloneHead, cloneState.yaw, decision.look ?? ahead), dt, headRate)`; otherwise `lookAt` as today;
  9. `drawHud`: with `clone.show` on and the clever mind fighting, push `decision.note` after the clone's conditions.

- [ ] **Step 1: failing tests** (`bout.test.mjs`): `shown_copies_what_the_player_shows` (each of call 5's fields from a posed fighter with a sword, a raised guard and a swing in its windup); `shown_measures_the_held_weapons_reach` (sword 1.32, spear two-handed 1.92, bare 0.61, within 0.01); `the_snapshot_is_of_what_is_shown` (caps and holds passed as shown, with different live ones beside them, never read); `shown_holds_no_reference_to_live_state` (mutating the fighter afterwards changes nothing after `Senses.shot`); `the_plain_mind_is_wired_as_before` (`Bout.view` deep-equals its recorded output for the existing view tests' inputs).
- [ ] **Step 2:** fail. **Step 3:** implement.
- [ ] **Step 4:** client suite passes. `grep -n "player\.\|playerPose\|playerRec\|fp\." game/client/duelist.js game/client/feet.js game/client/senses.js game/client/skill.js` prints nothing. In `main.js`, list every line this task added that reads player state and confirm each is an argument of `Bout.shown` or the `avoid`/noise wiring; put the list in the report.
- [ ] **Step 5:** page on 8098, real 60 fps, keys only, all three views, `clone.show` on: from a fresh load the clone comes to about 1.5 m, circles, steps in, strikes, steps out; the note changes with it; `clone.mind` 0 in the panel gives the plain clone at once and back; `P` passive as before; `R` restarts it; walk behind it within arm's reach while it is turned (its head and then body come round at their rates); take the spear and watch its distance change a moment after it sees it. Screenshots `t7-*.jpg`. Console clean.
- [ ] **Step 6:** commit `feat(client): the clever clone in play: it sees a moment late, keeps its measure, circles and steps in`.

### Task 8: Play, measure, document

**Files:** Modify `docs/superpowers/specs/2026-11-12-voxel-duel-arena-design.md` (the next free section, "The clever clone's eyes and feet (stage 3E-1)", in the style of section 24), `README.md`, `docs/HANDOFF.md` (an update section). Defaults in `game/src/tuning.rs` only if a stop condition below is met by changing one (with its seed test).

- [ ] **Step 1: play it** on 8098, real 60 fps, real clock, default knobs, keys and mouse as the README lists them. Report counts and figures:
  - (a) standing still with each weapon in hand for 60 s: the distance the clone waits at (mean and spread, from its logged place), against call 8's figure; how many times it stepped in; blows thrown per step-in; how many landed; time to the player's death, against 3A-3's 19 to 28 s;
  - (b) swap sword for spear in its sight, ten times: ms from the swap to its goal's distance changing (expected near 250, never under 180); the same swapped behind its back: no change until it sees;
  - (c) turn your back at the measure, ten times: ms until it starts in, and whether its blow lands;
  - (d) get behind it by running round, ten times: how long until it faces you; whether it is struck first;
  - (e) back into a corner and against a wall for 60 s each: stuck frames (its place unchanged over 1 s while its goal is over 0.3 m away), overlaps (centres under 0.5 m apart), jitter (its goal's side flipping more than twice a second);
  - (f) the clone with one eye lost (a dagger thrust), 60 s: which side it circles to, how often its blows fall short against (a); both eyes lost: it turns to your steps, swings when you step within reach, and does not come straight at you when you stand still;
  - (g) `clone.skill` 0 and 10, 60 s each standing still with a sword: reaction in (b), spread of its waiting distance in (a), blows landed;
  - (h) `clone.bold_pm` 0, 400, 1000: step-ins a minute and time at the striking distance;
  - (i) how often two swings met (the `clash` frames between two swinging weapons) in three two-minute fights where the player attacks freely, against 3B-1's none in ordinary fighting; and how often the player's blade met the clone's carried sword;
  - (j) the plain mind (`clone.mind` 0) for 60 s: it walks in faster than before; say how its blows landed against 3A-3's and 3B-2's counts, since the guard figures were calibrated standing still;
  - (k) `R`, a reload, `P` twice, `clone.mind` toggled mid-swing, the player dead and unconscious, the clone kneeling: console clean, no stuck state.
- [ ] **Stop conditions: stop and report with the evidence; change knob defaults only where named.**
  - S1: in (a) the clone's waiting distance is inside the player's measured reach for more than a quarter of the time with any weapon.
  - S2: in (a) fewer than 3 step-ins a minute at default boldness, or it never steps out.
  - S3: in (b) any reaction under 180 ms, or any change of distance to a weapon swapped out of its sight.
  - S4: in (e) any overlap, or stuck or jittering for more than 2 s in 60.
  - S5: in (a) the player, standing still, is not dead within 90 s with the sword (the careful clone must still kill; `clone.strike_pm` and the dwell constants may be tuned once, with the figures before and after).
  - S6: any pin red; `mind.test.mjs` changed.
- [ ] **Step 2: docs.** The new section of the master design: what was built; stored data (none; knobs 106); the calls (this plan's 1-20 and any made while building); the figures of Step 1 as tables; what play showed; known and left (sideways steps draw as forward steps; a circling clone seldom reports its stance, so a reload puts it where it last stood still; step-in blows carry body speed; the blade is still the plain one; the constants that are knob candidates); the open decisions this build bears on (3A-3's stand-off and 3B-1's 1 and 2, with (i)'s counts); a judge-by-eye list for the owner: its distance with each weapon; whether circling, stepping in and stepping out read as a careful duelist; the rush at a turned back; being surprised from behind; the half-blind and blind clone; skill 0, 5 and 10; boldness 0 and 1000; the new walking pace and quickness; anything that felt cheap. Every recipe is tried as written before it is written. README: the new knobs and the changed default, the four new files, `clone.mind` and `clone.show`, the test counts. HANDOFF: an update section.
- [ ] **Step 3:** all suites; `node game/client/tools/swing-keys.mjs check`; commit `feat: the clever clone's eyes and feet; played and measured`.
