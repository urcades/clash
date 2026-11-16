# Stage 3D-3b: the buckler — implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

## How this plan is run

`docs/HANDOFF.md` section 9 replaces the review steps of the sub-skill above:

- **Opus builders, one fresh builder per task.** A builder reads its one task and the Global Constraints, nothing else of this plan. Each task names its files, values, tests and commands and stands alone. A builder runs builds, tests and servers in the foreground and never ends a turn with one of its own still running.
- **One code-only automated review per task** (it reads the diff against the task and runs focused tests; it does not play). No played review by agents, no big final review.
- **The owner reviews by playing on port 8095.** The controller refreshes 8095 and says what changed and which keys to try. The owner's word merges; nothing merges without it.
- **The controller refreshes 8095 only when both sides agree:**
  - **never between Task 1 and Task 2** (the server would seed an item the page has no rack place for), and **not before Task 3 is in** (Task 3 may still change the buckler's board under the same stored format: see Global Constraints);
  - after Task 3 (the buckler whole and calibrated; the table not yet approved: say so). **This refresh moves the owner's stored arena aside**: Task 1 bumps the stored format to 42, so the server renames the old store to `<store>.v41-<time>` and starts a fresh one (`schema::open_store`). Tuning overrides the owner had set stay in the old store. Say so when refreshing;
  - after Task 5.
- **One approval stop:** the owner approves Task 4's addendum before any changed outcome counts as pinned. Until then those changes live in the one commit titled `retune(unapproved): …`, which can be reverted.
- **Side by side:** Task 1 (the server writer) and Task 2 (the client writer) may run together. Tasks 3, 4 and 5 each run alone, in that order.

**Goal:** A third shield, a small light wooden buckler with the 400 ms parry window, so that the three examples the round shield cannot give (B, E, F) hold against the buckler; the round shield and the kite stay as they are, except that the round shield's parry window becomes the knob's 240 ms.

**Architecture:** The buckler is one more weapon row with a plate (3D-3's `Plate`), two attack rows, one item and a ninth rack place. Nothing in the rules changes: every held shield already guards, the parry window is already the row's `parry_ms`, the face's material already decides the bite and the punch-through, and the browser already draws, poses and meets any plate row. The work is data, the tests that prove the existing code carries a third plate, six new recorded scenes, and the owner's table.

**Tech Stack:** Rust (crate `duel`, fold3 at `.reference/fold3`), plain JS client (no libraries, no build), `cargo test -p duel`, `node --test game/client/test/`, `node game/client/tools/swing-keys.mjs check`.

**Spec:** the owner's decision of 2026-11-16, "Add a buckler" (option 3 of `docs/superpowers/specs/2026-11-16-stage-3d3-before-and-after.md`); `docs/superpowers/specs/2026-11-15-stage-3d-per-hand-and-shields-design.md` section 7; the master design `docs/superpowers/specs/2026-11-12-voxel-duel-arena-design.md` section 31. Rulings S1 to S12 are in `.superpowers/sdd/2026-11-16-stage-3d3-shields/progress.md`. This build's ledger and reports go in `.superpowers/sdd/2026-11-16-stage-3d3b-buckler/`.

**Checked against:** commit **68766e1** (branch `stage-3d`; 3D-3 built, not merged). Every file:line below is from that commit.

## Facts at 68766e1

- **Suites, as the ledger records them** (the planner did not re-run them; Task 1 does and reports what it finds): `cargo test -p duel` lib 786 passed + 34 ignored, `tests/server.rs` 75; client 1130; `swing-keys.mjs check` "all keyed swings pass".
- **Versions:** `FORMAT_VERSION` 41 (`game/src/schema.rs:775`, pin `game/src/arms.rs:1283`), `SCHEMA_VERSION` 15 (`schema.rs:769`). Knobs 132. `RACK_PLACES` 8 (`schema.rs:294`). `weapons()` 10 rows (`arms.rs:239`), `ATTACKS` 26 (`arms.rs:122`), `SPAWN_ITEMS` 9 (`game/src/bodies.rs:36`), `SPAWN_HOLDS` 3 (`bodies.rs:26`).
- **A shield row** (`arms.rs:413-471`) is `plate(parts(weapon(grip, length, hands, speed_pm, zones), parts), outline, half_thickness, face, parry_ms)`; the `plate` closure (`arms.rs:252`) writes `hold: [-110, 0]` for both shields. Weight is `arms::part_g` (`arms.rs:75`): length × width × thickness × density ÷ 1 000 000, floored.
- **`arms::seed` writes only missing rows** (`arms.rs:491`), so a changed seed value needs a format bump (`schema.rs:771-775`).
- **The round shield's `parry_ms` is 400** (`arms.rs:442`); every other row 0 (the knob `parry.window_ms`, 240 000). `parry::window_ms` (`game/src/parry.rs:79`).
- **Tests keep a shieldless clone** through `bodies::ensure_spawned_without_shield` (`bodies.rs:143`, test-only: the spawn and item 8's move home in one transaction, ruling S2); `tests/server.rs:22` calls `ensure_spawned` then `put_back_clone_shield`.
- **The browser's copy of the rows** is `game/client/tools/record-clash-lines.mjs` `ARMS` (the shields at `:87-89`, their attacks `:104-105`, the `plate` helper `:64` with `hold: [-110, 0]`). `Rack.COUNT` 8 (`game/client/rack.js:24`), `Rack.SPAWN` (`rack.js:47`). The clone's loadouts: `Clone.LOADOUTS = ["round-shield", "kite-shield", "dagger", null]` (`game/client/clone.js:562`). `swing-keys.mjs` checks the shields by a list of ids (`game/client/tools/swing-keys.mjs:793`).
- **Every plate row already gets** style `"shield"`, the carry `CARRIES.shield`, the guard family `GUARDS.shield` (following the look unless its outline is 1000 mm or more along), the pair keys `GUARDS.shieldPair`, the swings `shove` and `rim`, the model, the rack hang and the contact test, by reading the row's plate. No code names a shield.
- **The shield scenes:** `game/client/tools/record-shield-lines.mjs` (`SCENES`, `:79`), `game/client/test/fixtures/shield-lines.json` (24 entries, one a line), `game/client/test/shield-lines.test.mjs`. The server reads them in `game/src/strike.rs`: `shield_scene_of` (`:21970`), `shield_scene_arena` (`:22026`), `shield_reply` (`:22097`), `shield_parry` (`:22295`), `measure_shield_examples` (`:22163`, ignored), and the examples (`:22395-22700`). Three are ignored: `shield_example_the_kite_stops_what_the_round_shield_does_not` (`:22420`), `shield_example_a_point_punches_through_wood_and_not_iron` (`:22526`), `shield_example_an_edge_sticks_in_wood` (`:22551`).
- **What a raised shield brings is in proportion to its weight** (measured on the round shield's board, `calibration.md` of 3D-3, sections 4 and 5: 2891 g brings 1 984 208 to a sword heavy, 578 g 396 704, 385 g 264 240: 686 a gram). A bite is `shield.bite_ms × min(blow, brought) ÷ brought`, with `shield.bite_ms` 499 999 (S12). The recorded sword light brings 41 850 at the weak roll, so it is held 100 ms only by a shield that brings 209 250 or less: about 305 g. At 385 g (the 2 mm board the owner was shown) the light is held 79, 93 and 108 ms.

### Every pinned fixture, and what this build does to it

| Fixture | In this build |
|---|---|
| `game/tests/fixtures/replies-before-3d3.json` | **byte-identical**; sha256 77ff222c2acf6d17958a4c5a5d68c9b14449d56210fa55ae43c0354549065adc |
| `game/tests/fixtures/clash-before-3d2.json` | **byte-identical**; sha256 1717badad3ad28a77545fc67c91444014028743cd5040e54df80fffcd3f95752 |
| every other fixture of an earlier stage (`blades.json`, `poses.json`, `clone.bin`, the `*-lines.json` and pose files) | never change; their currency tests stay green |
| `game/client/test/fixtures/shield-lines.json` | this stage's own: **grows by six entries in Task 3**. Its first 24 entries stay byte for byte, but for the comma the 24th gains |

## Global Constraints

- Work on `stage-3d`; never push; never touch `main`. Commit by explicit path. `docs/FEEDBACK.md` and `docs/superpowers/specs/2026-11-16-dwarf-fortress-research.md` are the owner's: never stage or change them.
- **Never touch** ports 8090, 8095 or 8096, or the repo's `data/`. Builders use **8097** (server) and **8098** (client) with a scratch data folder and their own `CARGO_TARGET_DIR`, both inside a fresh folder made with `mktemp -d`. Stop a server by its pid, never `pkill`. Never modify `.reference/fold3` or `../fold3`. Never delete a path this run did not create.
- **Never wait idle on your own background run.** Run builds, tests and servers in the foreground and stop them before the turn ends. `cargo test -p duel` (the lib suite) takes about ten minutes: give it that time in the foreground.
- **Tests first.** The commands, after every task: `cargo test -p duel`; `node --test game/client/test/`; `node game/client/tools/swing-keys.mjs check` ("all keyed swings pass", and every line it printed before is unchanged).
- **A blow that meets no buckler replies exactly as at 68766e1,** but for a parry on the round shield between 240 and 400 ms. `every_recorded_case_replies_as_before_shields` stays green untouched; the two sha256 above are checked in Tasks 1, 3 and 4.
- **Every recorded strike line stays valid as input;** every currency test stays green; no fixture of an earlier stage is re-recorded. If one fails, stop and report.
- **Outcome pins are never edited quietly.** An existing test that pins what a blow or a parry does and no longer holds gains one line, `#[ignore = "3D-3b: outcome changed, see the marked commit"]`, in the task that broke it, and nothing else in it changes; the builder reports it. Its expectation changes only in Task 4's one commit, titled `retune(unapproved): …`. Structural pins this plan changes by name (the format, the counts of rack places, weapons, attacks and items, the `rack` frame's length, the seeded rows' own figures, the loadout list) change in the task that says so.
- **Every stored change is in Task 1 and nowhere else:** format 41 → 42 (the buckler's rows, the round shield's `parry_ms`), nine rack places, ten items. Schema stays 15; knobs stay 132. **One named exception:** Task 3 may change the thickness of the buckler's `board` part, under format 42, because no store of format 42 exists outside builders' scratch folders until the controller's refresh after Task 3. A task that finds it needs any other stored change or a knob stops and reports.
- **Old test helpers keep their transaction counts (S2).** The spawn's holds do not change; `ensure_spawned_without_shield` and every helper that calls it are untouched.
- **Nothing asks an item for its name.** The buckler is a row with a plate, a face and a `parry_ms`. No code path compares a weapon id against `"buckler"` except seed data, the clone's test loadouts, the recorder's scenes and tests.
- **The plate, as ruled:** its normal is the right hand's −x and the left hand's +x (S5); its middle plane is 50 + 30 mm from the palm (S4); an outline wound clockwise is no plate (S6); an outline is symmetric about across = 0 (S8). A solid is never larger than the thing drawn.
- **Poses** stay inside the joints' limits; a shield carried, raised, shoving or beside another never passes through its bearer. The low guard's low end is where the arm puts it, no lean (S7); the face may turn up to 26° off forward only in the band of levels 0.62 to 0.635 (S9), 25° elsewhere. A builder that finds no pose inside the limits stops and reports; it does not loosen a limit.
- **A clash with no bite prints as before (S10).** **Every bite stays under half a second (S12):** `shield.bite_ms` is at most 499 999.
- **Calibration (Task 3 only) may move** `shield.bite_ms` (downward only), `shield.pierce_pm`, `guard.raise_g`, and the buckler's board thickness (4 to 7 mm). Nothing else: no other knob, no other row, no scene bent to fit.
- Weight is derived from parts and materials, never stored or typed. Server: no floats stored; one rule for both bodies. Client: no libraries; logic in modules with tests, `main.js` wiring only; after any client change the page loads with no console errors.
- Play is judged at real 60 frames a second on the real clock, with the keys named.
- Commit trailer: `Co-Authored-By: <your model name> <noreply@anthropic.com>`. One commit per task, with the message the task gives.

## Review Focus

- **Both small shields held at once (buckler and round shield).** Each blow's parry window is the met shield's own: 400 ms on the buckler, 240 on the round. → Task 1 `with_two_shields_the_window_is_the_met_ones`.
- **A blow just past the buckler's rim.** The face is 0.32 m: a blade 10 mm outside it meets flesh, not the plate, on both sides. → Task 1 `a_blade_past_the_bucklers_rim_misses`; Task 2 `a_blade_past_the_bucklers_rim_misses_it`.
- **`N` while the player holds the buckler.** The clone's buckler loadout is skipped and the note says so. → Task 2 `n_skips_the_buckler_when_the_player_has_it`.
- **`R`, a death and a reconnect.** Ten items, the buckler back at place 8, the browser's own start equal to the server's. → Task 1 `ten_items_after_spawn_and_after_reset`; Task 2 `the_browsers_start_is_the_servers_spawn`.
- **A parried heavy blow on the buckler.** A parry stops whatever the blow, so the bite is the longest there is: it must still be under 500 ms. → Task 3 `a_parried_heavy_on_the_buckler_bites_under_half_a_second`.

---

### Task 1: Server — the buckler as data; nine rack places; the round shield's window; format 42

**Files:**
- Modify: `game/src/schema.rs` (`RACK_PLACES` `:294`, `FORMAT_VERSION` `:775` and its comment), `game/src/arms.rs` (`ATTACKS` `:122`, `weapons()` `:239`, the `plate` closure `:252`, the round shield's `parry_ms` `:442`, tests from `:781`), `game/src/bodies.rs` (`SPAWN_ITEMS` `:36`, its tests `:1214`), tests in `game/src/parry.rs` (`:358-386`), `game/src/guard.rs` (`:1177-1295`), `game/src/wield.rs` (`:666`, `:749`, `:770`, `:804`, `:905`, `:961`), `game/src/clash.rs`, `game/src/rack.rs` (`:1871` and the "no rack place" refusal), `game/src/wire.rs` (`:887`), `game/src/strike.rs` (new tests only, and one `#[ignore]`), `game/tests/server.rs` (the rack strings `:460-873`, `rack_layout` `:521`, `:540`)

**Interfaces:**
- Produces: the row **`buckler`**, a centre-gripped lime-wood disc 0.32 m across and 5 mm thick:

  | `grip_mm`, `length_mm`, `hands`, `speed_pm` | zone | part | weight | plate | `parry_ms` |
  |---|---|---|---|---|---|
  | 0, 320, 1, 150 | 0..320 blunt, half thickness 2, contact area 1900 | `board` 0..320, 243 × 5 `wood`: 272 g | 272 g | outline below, half thickness 2, **hold [0, 0]**, face `wood` | 400 |

  Outline, a 16-sided figure inside a 160 mm circle, counter-clockwise, symmetric: (160, 0), (147, 61), (113, 113), (61, 147), (0, 160), (−61, 147), (−113, 113), (−147, 61), (−160, 0), (−147, −61), (−113, −113), (−61, −147), (0, −160), (61, −147), (113, −113), (147, −61). Area 77 912 mm²; the board's 243 × 320 = 77 760.
- The `plate` closure gains a `hold` argument; the round shield and the kite pass `[-110, 0]` as now.
- Produces: attack rows `buckler` `light` (90, 130, 120, 240) and `heavy` (160, 240, 140, 340) (force, windup, active, recover; starting points). `ATTACKS` 26 → 28; `weapons()` 10 → 11.
- Changes: **`round-shield` `parry_ms` 400 → 0** (the knob's 240 ms). Nothing else of the round shield or the kite changes.
- Produces: `RACK_PLACES` 9; `SPAWN_ITEMS` gains `(10, "buckler", 8, Place::Rack(8))`. `SPAWN_HOLDS` is unchanged: the clone still starts with its sword and the round shield. The `rack` frame has nine lines, the last `8 10 buckler`.
- Produces: `FORMAT_VERSION` 42. `SCHEMA_VERSION` stays 15.

- [ ] **Step 1: run the three commands on the untouched tree** and record the counts in the report.
- [ ] **Step 2: write the failing tests.**
  - `arms.rs`: `the_three_shields_are_seeded` (was `the_two_…`: the table above, every figure; the round shield's `parry_ms` 0), `the_shields_weigh_what_their_parts_weigh` gains 272, `a_plates_outline_is_convex_and_counter_clockwise`, `a_plates_length_is_its_outlines_extent` (`("buckler", 320, -160, 160)`), `a_plates_parts_are_its_outlines_area`, `a_plates_face_is_a_seeded_material` and the S8 symmetry pin each take the buckler through the `SHIELDS` list (`:1590`); `the_buckler_is_held_at_its_middle` (its hold is [0, 0]; the other two [−110, 0]); `only_the_buckler_names_a_parry_window` (was `only_the_round_shield_…`: 400 for `buckler`, 0 for the other ten rows); `the_arms_frame_carries_the_plate_and_the_parry_window` (the buckler's `"parry_ms":400,"plate":{"outline":[[160,0],[147,61],`; the round shield's `"parry_ms":0`); `the_shields_have_a_light_and_a_heavy` (the two new rows; 28); `seed_gives_eleven_weapons_with_zones`; `format_version_was_bumped` (42, its comment saying why).
  - `bodies.rs`: `ten_items_after_spawn_and_after_reset` (was `nine_…`: place 8 holds item 10; `reset` puts it back after it is moved).
  - `parry.rs`: `the_window_is_the_items_own` now says `buckler` 400 000 at any knob, `round-shield`, `kite-shield` and `broadsword` the knob's (240 000; 100 000 when the knob is).
  - `guard.rs`: `a_shield_guards_whatever_it_weighs` gains `("buckler", "broadsword")` (the buckler guards, though the sword is four times its weight); `a_heavy_guard_rises_slower` gains the buckler (120 000).
  - `wield.rs`: the buckler joins every shield list; `a_plates_palm_is_where_it_is_held` gains 160.
  - `clash.rs`: `a_blade_past_the_bucklers_rim_misses` (a stroke along the normal 10 mm outside the nearest edge plus both half thicknesses: `None`; 10 mm inside: met); `a_thin_blade_cannot_pass_a_thin_plate_unseen` gains the buckler (half thickness 2).
  - `rack.rs`: `a_shield_is_taken_and_given_up_like_any_one_handed_item` gains `(8, 10, "buckler")`; "there is no rack place" moves from 8 to 9. `wire.rs`: `the_rack_frame_has_nine_lines`; the parse test's out-of-range place 8 → 9. `tests/server.rs`: every rack string gains `8 10 buckler`; `the_rack_frame_has_nine_places`; `rack_layout` nine; `swap rack 8` (no such place) → `swap rack 9`.
  - `strike.rs`, on synthetic paths as the neighbouring 3D-3 tests build them: `a_raised_buckler_guards_beside_a_heavier_sword` (the body holds sword and buckler, guard raised: a blow on the buckler has its `g` tail; a blow that meets the sword brings what a carried sword brings); `the_buckler_parries_at_300_ms_and_the_round_shield_does_not` (one blow, the guard pressed 300 ms before the meeting: parried on the buckler, guarded and not parried on the round shield and on a sword); `with_two_shields_the_window_is_the_met_ones` (buckler left, round shield right, pressed 300 ms before: the blow that meets the buckler is parried, the one that meets the round shield is not).
- [ ] **Step 3: run them and see them fail.**
- [ ] **Step 4: implement** the row, the two attacks, the item, the two constants and the round shield's `parry_ms`.
- [ ] **Step 5: run everything.** `cargo test -p duel`. Expected to fail and be set aside with the one `#[ignore]` line, nothing else in them changed: `strike::…::shield_example_the_round_shield_parries_at_300_ms_and_a_sword_does_not` (`strike.rs:22625`) and `parry::…::a_meeting_300_ms_after_the_press_parries_on_the_round_shield_and_not_on_a_sword` (`parry.rs:377`). Any other outcome pin that fails is set aside the same way and listed in the report with what it had and has. `every_recorded_case_replies_as_before_shields` green untouched; both sha256 as in the table above. Then a server on 8097 with a scratch data folder: the `rack` frame ends `8 10 buckler`, the `arms` frame carries the buckler with `"parry_ms":400` and the round shield with `"parry_ms":0`; stopped by pid.
- [ ] **Step 6: commit.** `feat(server): the buckler as a row with a plate and the 400 ms parry window; the round shield's window is the knob's; nine rack places; format 42`
- **Stop conditions:** a recorded case's reply changes; a strike id or fingerprint pin moves (a helper's transaction count changed: S2); the weight does not come out at 272 by `part_g`.

### Task 2: Client — the buckler's rows, its rack place, its poses proved, the clone's fifth loadout

**Files:**
- Modify: `game/client/tools/record-clash-lines.mjs` (`plate` `:64` gains a `hold` argument; the rows `:87-89`; the attacks `:104-105`), `game/client/rack.js` (`COUNT` `:24`, `SPAWN` `:47`), `game/client/clone.js` (`LOADOUTS` `:562` and its comment), `game/client/tools/swing-keys.mjs` (`checkShields` `:791`, `SHIELD_LIMITS`), tests `weapons.test.mjs`, `attack.test.mjs`, `guard-pose.test.mjs`, `guard.test.mjs`, `bout.test.mjs`, `box-contact.test.mjs`, `rack.test.mjs`, `clone.test.mjs`, `pieces.test.mjs`
- `game/client/attack.js`, `guard.js`, `bout.js`, `weapons.js` and `main.js` are **not** expected to change. If a test below cannot pass without changing one, that is a finding: report it before changing it.

**Interfaces:**
- Consumes (Task 1's figures, repeated so this task stands alone): the row `buckler`: `row(0, 320, 1, 150, [zone(0, 320, "blunt", 2, 1900)], [part("board", 0, 320, 243, 5, "wood")])`, plate outline (160, 0), (147, 61), (113, 113), (61, 147), (0, 160), (−61, 147), (−113, 113), (−147, 61), (−160, 0), (−147, −61), (−113, −113), (−61, −147), (0, −160), (61, −147), (113, −113), (147, −61), half thickness 2, hold [0, 0], face `wood`, `parry_ms` 400; attacks `buckler/light` (90, 130, 120, 240), `buckler/heavy` (160, 240, 140, 340). The round shield's `parry_ms` becomes 0. Item 10 at rack place 8; nine places.
- Produces: `Rack.COUNT` 9 (0.6 m apart, centred; the rack's body ids 111 to 119); `Rack.SPAWN` gains `[8, { item: 10, weapon: "buckler" }]`.
- Produces: `Clone.LOADOUTS = ["round-shield", "kite-shield", "buckler", "dagger", null]`. From the spawn `N` sends, in order: `swap 2 rack 7 0`, `swap 2 rack 8 0`, `swap 2 rack 4 0`, `put 2 0 home`, `swap 2 rack 6 0`.
- **Poses: the buckler reuses the round shield's keys** (carry, raise at every level, the pair's keys, shove, rim). Why this is safe: both plates lie in the same plane, 80 mm off the palm; the buckler is a 160 mm disc about the palm, the round shield a 300 mm disc about a point 110 mm toward the elbow, and 110 + 160 is under the round outline's least radius (294 mm). So in any pose the buckler's plate lies inside the place the round shield's plate has in that pose, and its face is turned the same way. The tests below prove it rather than trust it.
- Produces: `swing-keys.mjs check` prints and checks the buckler's four swings in each hand. Limits: the shove's as the other shields' (`SHIELD_LIMITS.shove`, `off`, `face`), the tip step and joints as theirs; **the rim's tip end travels at least 0.30 m** for a plate under 400 mm along (read from the outline; the other shields keep 0.40), because its end is 0.14 m nearer the hand.

- [ ] **Step 1: write the failing tests.**
  - `weapons.test.mjs`: the buckler joins `SHIELD_IDS` and `SEEDED_WEIGHTS` (`buckler: [272, [272]]`); `the_browser_weighs_the_shields_as_the_server_does` (272); `the_shields_model_stays_inside_its_outline`; `a_shield_is_not_a_worn_pair`; the attack rows' literals; `the_tools_rows_carry_the_parry_windows` (buckler 400, round shield 0, kite 0).
  - `attack.test.mjs` (`SHIELDS`, `:1048`, gains the buckler): `a_plate_is_placed_from_the_hand`, `the_left_hands_plate_is_the_rights_mirrored`, `a_plate_outline_is_symmetric_about_its_middle`, `a_shield_hangs_upright_at_its_side`, `a_carried_plate_hangs_outside_its_arm_and_clear_of_the_body`, `a_shove_drives_the_face_forward`, `a_rim_blow_leads_with_the_plates_end` (0.30 m for the buckler), `a_shove_stays_inside_the_joints_limits`, each for both hands; `the_bucklers_plate_lies_inside_the_round_shields_place` (carried and raised at levels −1, 0 and 1, each hand: every buckler corner is inside the round shield's outline placed in the same pose, in the plate's own plane, and within 1 mm of that plane).
  - `guard-pose.test.mjs` (`SHIELD_ROWS`, `:387`, gains the buckler): in `a_raised_shield_faces_forward_and_clears_its_bearer`, at level 0, each hand, alone and beside a sword: the face within 25° of forward, the middle at least 0.25 m ahead of the chest joint and within 0.20 m of the centre line, no corner nearer than 0.03 m to the head, torso or thighs; at every level and weight of the rise, standing and through a stride, no corner inside the bearer and every joint inside its limits; walking, no corner nearer than 0.01 m. `the_buckler_follows_the_look` (levels −1, 0, 1 give three poses, the middle higher at each; the face within 25°, or 26° in the S9 band; the test prints the top and the low end at each level, for Task 4's table). `two_raised_shields_keep_each_to_its_own_side` gains the pairs buckler + round shield and buckler + kite, both ways round. `a_crouch_lowers_the_low_guard_and_it_clears_the_thighs` gains the buckler (crouches 0.02 to 0.3 m: every corner at least 0.01 m clear, inside the limits).
  - `guard.test.mjs`: `every_held_shield_guards` gains buckler + sword (the buckler's hand) and buckler + round shield (both); `a_heavy_guard_rises_slower` and `a_raised_kite_slows_the_walk` gain the buckler (120 ms; 1000).
  - `bout.test.mjs`: `a_blade_past_the_bucklers_rim_misses_it` (10 mm outside and inside, as the round shield's test); `box-contact.test.mjs` and `pieces.test.mjs`: the buckler joins the shields' lists (zoned contact; a dropped buckler rests flat).
  - `rack.test.mjs`: `the_rack_has_nine_places`; `the_hint_names_a_shields_weight` gains `… take the buckler (0.27 kg)`; `the_browsers_start_is_the_servers_spawn` (the nine-line rack text ending `8 10 buckler`; the holds unchanged); `a_shield_hangs_flat_against_the_wall` gains the buckler.
  - `clone.test.mjs`: `n_steps_through_five_loadouts` (was four: the five lines above, in order, from the spawn's holds and rack); `n_skips_the_buckler_when_the_player_has_it` (place 8 empty: after the kite comes `swap 2 rack 4 0`, its note ending `(no buckler on the rack)`).
- [ ] **Step 2: run them and see them fail.**
- [ ] **Step 3: implement:** the tools' rows, the two constants, the loadout list, the buckler in `checkShields` with its rim limit.
- [ ] **Step 4: run everything.** Client suite (every currency test green: the new rows must not move a recorded line); `swing-keys.mjs check`: "all keyed swings pass", every line of the earlier run unchanged (diff the two runs), eight new lines. Then, **if Task 1's commit is in**, the page on 8098 against a server on 8097 (scratch data), console clean, third person (`V`): the buckler hangs at the rack's ninth place and its hint reads `0.27 kg`; `E` + left click takes it; `F` raises it and it follows the look up and down; `C` with `F` held; a left click shoves; `N` twice gives the clone the buckler and `B` raises it. Screenshots `t2-buckler-carried.jpg`, `t2-buckler-raised.jpg`, `t2-clone-buckler.jpg` in the ledger folder. If Task 1 is not in when the tests pass, commit and report the play check as owed: the Task 3 builder does it first.
- [ ] **Step 5: commit.** `feat(client): the buckler on the rack, carried, raised and swung on the round shield's keys; the clone's fifth loadout`
- **Stop conditions:** a currency test fails; any figure above cannot be met by the reused keys (report the figure measured against the figure asked, for each hand; do not write new keys and do not loosen a limit: the controller rules); an existing line of `swing-keys.mjs check` changes.

### Task 3: Both sides — the buckler's scenes recorded, B, E, F and the parry pinned against it, calibrated

**Files:**
- Modify: `game/client/tools/record-shield-lines.mjs` (`SCENES`, appended at its end only; a `BUCKLER = ["buckler", 10]` beside `ROUND` and `KITE`), `game/client/test/fixtures/shield-lines.json`, `game/client/test/shield-lines.test.mjs`, `game/src/strike.rs` (tests only: `shield_scene_of` `:21970`, `measure_shield_examples` `:22163`, new tests after `:22690`), `game/src/tuning.rs` (defaults of `shield.bite_ms`, `shield.pierce_pm`, `guard.raise_g` and their pins, only if moved)
- Only if the board's thickness moves: `game/src/arms.rs` (the buckler's `board` part and the weight literals in its tests), `game/client/tools/record-clash-lines.mjs` (the same part), the weight and hint literals in `weapons.test.mjs` and `rack.test.mjs`
- Write (workspace): `.superpowers/sdd/2026-11-16-stage-3d3b-buckler/calibration.md`

**Interfaces:**
- Consumes: Tasks 1 and 2.
- Produces: six scenes appended to `SCENES`, each shaped like its 3D-3 neighbour (both bodies still, the clone's sword in its right hand, the buckler in the left; places and aims found by trying until the contact test meets what the name says, as 3D-3's were):
  1. `sword-light-on-buckler`, `sword-heavy-on-buckler`: the player's sword at the middle of the clone's raised buckler (level 0);
  2. `mace-heavy-on-buckler`;
  3. `spear-charged-on-buckler`: a fully charged two-handed thrust at its middle;
  4. `sword-light-under-the-buckler`: a sword light at the clone's thigh with the buckler raised at level 0 (it lands on flesh);
  5. `clone|sword-light-on-raised-buckler`: the clone's sword light on the player's raised buckler (the parry scene).
- Produces: the fixture with 30 entries. `shield-lines.test.mjs`: `the_shield_lines_are_current` (unchanged), `every_scene_meets_what_it_names` gains the six (`left buckler` five times, `flesh` once).
- Produces in `strike.rs`: `shield_scene_of` knows the six keys (item 10 where the round shield's scenes have 8), and these tests, each at the seeded knobs and rolls 850, 1000 and 1150:
  - `buckler_example_the_kite_and_the_round_shield_stop_what_the_buckler_does_not` (B): for the sword light, the sword heavy and the mace heavy, no blow does better against the round shield than against the buckler, nor against the kite than against the round shield (`kept_of`'s rank, then share); and at every roll at least one blow is stopped or both stop (`S`, `B`) on the kite and on the round shield and goes through (`T`) the buckler.
  - `buckler_example_a_point_punches_through_the_bucklers_wood_and_not_the_kites_iron` (E): `spear-charged-on-buckler` is `T` at two rolls of three at least, with a wound on the clone at each of those; `spear-charged-on-kite` is never `T`.
  - `buckler_example_an_edge_sticks_in_the_bucklers_wood` (F): for the sword light and the sword heavy on the buckler, wherever the outcome is `S` or `B` the bite is at least 100 ms; at every roll at least one of the two is `S` or `B`; on the kite the bite is 0; and over every entry of the fixture at every roll no bite reaches 500.
  - `buckler_example_the_buckler_parries_at_300_ms` (the restated I): `shield_parry("clone|sword-light-on-raised-buckler", 300, roll)` is parried; the same on `clone|sword-light-on-raised-sword` is guarded and not parried.
  - `buckler_example_a_blow_under_the_buckler_lands`: `under_or_past("sword-light-under-the-buckler")`.
  - `a_parried_heavy_on_the_buckler_bites_under_half_a_second`: a synthetic sword heavy, the buckler's guard pressed 100 ms before the meeting: parried, stopped, its bite above 0 and under 500.
  - `the_server_places_a_plate_where_the_browser_does` covers the new entries as it stands (it walks the file).
- Produces: `measure_shield_examples` reads one more test-only setting, `BUCKLER_MM` (the board's thickness on that thread's arenas, as `SHIELD_SET` is read: by the ignored measuring test only), and prints the six lines with the rest.

- [ ] **Step 1 (if owed):** Task 2's play check.
- [ ] **Step 2:** add the scenes; record; `git diff --stat` and `git diff` on the fixture show six added lines and one changed line (the 24th, by its comma). Write the tests above and see which fail.
- [ ] **Step 3: measure.** `cargo test -p duel measure_shield_examples -- --ignored --nocapture` at the seed, and with `BUCKLER_MM` 4, 6 and 7. Put the four tables for the six lines in `calibration.md`, with the buckler's weight at each (217, 272, 326, 381 g) and B, E and F judged at each as the tests judge them.
- [ ] **Step 4: calibrate,** each change and its table in `calibration.md`:
  - **the board:** the thickest of 4 to 7 mm at which B, E and F all hold at every roll (the planner expects 5: about 305 g is the most that holds a sword light 100 ms at the weak roll). If it is not 5, change the part on both sides and the weight and hint literals; the plate's half thickness stays 2, so no recorded line moves (`the_shield_lines_are_current` proves it);
  - **`shield.pierce_pm`** (500): only if E's thrust goes through and does not wound;
  - **`shield.bite_ms`** (499 999): downward only, and only if a bite reaches 500;
  - **`guard.raise_g`** (2900): not expected to move (the buckler is under it at any thickness).
- [ ] **Stop condition:** if no thickness of 4 to 7 mm with the three knobs gives B, E and F, stop with the tables, name each example that fails, at which roll and by how much, and say what would mend it and what else that would move. Do not move a scene's place to change an outcome (a place is chosen only so the blow meets the buckler's middle). The controller takes it to the owner.
- [ ] **Step 5: run everything.** `cargo test -p duel` (the ignored count is Task 1's plus nothing new: every new test runs); `every_recorded_case_replies_as_before_shields` green untouched; both sha256; client suite; `swing-keys.mjs check`.
- [ ] **Step 6: commit.** `feat: the buckler's scenes recorded and pinned; the wood's bite and punch-through shown on it`
- Report, for Task 4's table, at each roll: what each of the five blows does to the buckler (outcome, share kept, push, bite, wound behind); the same blows on the round shield and the kite beside them; and the 7 mm (381 g) figures, which are what the owner was told to expect.

### Task 4: The marked commit — the round shield's tests say what it does; the owner's addendum

**Files:**
- Modify: `game/src/strike.rs` (the three ignored round-shield examples `:22420`, `:22526`, `:22551`; the test Task 1 set aside `:22625`), `game/src/parry.rs` (the test Task 1 set aside `:377`), any other test Task 1 or 3 set aside
- Modify: `docs/superpowers/specs/2026-11-16-stage-3d3-before-and-after.md`

- [ ] **Step 1: restate and un-ignore,** touching nothing else:
  - `shield_example_the_kite_stops_what_the_round_shield_does_not` becomes `shield_example_the_round_shield_and_the_kite_stop_every_recorded_blow`: the sword light, the sword heavy and the mace heavy are `Stopped` on both at every roll, with a push above 0.
  - `shield_example_a_point_punches_through_wood_and_not_iron` becomes `shield_example_a_charged_spear_is_stopped_by_the_round_shield_and_the_kite`: `Stopped` on both at every roll, no wound on the clone.
  - `shield_example_an_edge_sticks_in_wood` becomes `shield_example_the_round_shield_holds_an_edge_for_a_moment`: the bites as literals from a run (expected 10, 12, 14 ms for the light and 52, 62, 71 for the heavy at rolls 850, 1000, 1150); 0 on the kite.
  - `shield_example_the_round_shield_parries_at_300_ms_and_a_sword_does_not` becomes `shield_example_the_round_shield_parries_as_a_sword_does`: pressed 300 ms before, guarded and not parried on the round shield and on the sword; pressed 200 ms before, parried on both.
  - `a_meeting_300_ms_after_the_press_parries_on_the_round_shield_and_not_on_a_sword` becomes `…_parries_on_the_buckler_and_not_on_the_round_shield_or_a_sword` (`timed` true at 300 and 400, false at 401 for the buckler's window; false at 300 for the other two).
  - `cargo test -p duel`: all pass; the ignored count is three fewer than Task 3 reported, less every test Task 1 set aside.
- [ ] **Step 2: the addendum,** in the owner's document, plain words, no test names, every figure from Task 3's report or from a run made for this step:
  - **The headline section rewritten.** "First: three of the design's examples do not hold" becomes what happened: the owner chose option 3 on 2026-11-16 ("Add a buckler"); what the buckler is (0.32 m, its thickness, its weight); what it gave (B, E and F against it, with the figures at the three rolls); what it did not (anything Task 3 reported as failing or thin); that the round shield and the kite are as built. The four options stay below it as the record, marked as decided.
  - **Rows added to the table** under a new heading "The buckler (added 2026-11-16)": what it stops (sword light, sword heavy, at each roll); what goes through it (mace heavy, charged spear, with what is kept and the wound behind); the kite and the round shield stopping the same blows; its bite (light and heavy); its push; its rise time (120 ms); its walk speed with the guard raised (2.8 m/s); its parry window (400 ms; parried at 300 ms where a sword is not); its coverage (its width, and from Task 2's printed figures its top and low end at the low, middle and high guard, against the round shield's 0.579 m and 1.755 m; a sword light under it lands); that with a buckler and a sword the buckler guards and brings a quarter of what the sword would; that "a shield stops more than a weapon held across" is true of the round shield and the kite and not of the buckler (Task 3's figures for the sword heavy on each).
  - **Rows changed:** row 17 (the parry example is now the buckler's; the round shield at 300 ms is no longer parried) and row 27 (parry window: the buckler 400 ms, everything else 240) marked "changed since first written", each with one line of why; rows 8, 13 and 14 marked "now shown against the buckler; on the round shield as before".
  - The count line, the keys line (`N` steps through five loadouts; the buckler at the rack's ninth place) and "The planner's choices, not yet ruled on" (the first bullet struck as decided; this plan's Planner's decisions added) brought up to date. Each changed pinned expectation is listed in one short list at the end: the test in plain words, what it said, what it says.
- [ ] **Step 3: commit,** the tests and the document together, by itself: `retune(unapproved): the round shield's examples say what it does; its parry window is the knob's; the buckler's addendum, pending the owner's table`
- [ ] **Step 4:** hand the document to the controller. **The controller shows it to the owner and waits.** Turned down: the marked commit is reverted and the controller rules.
- **Stop conditions:** a test that needs a new expectation is not on the lists above (report it; do not restate it); either sha256 differs; a currency test is red.

### Task 5: Play at real 60 fps, document

**Files:**
- Modify: `README.md` (Controls `:26`, Weapons `:84`, Tuning `:157`, Messages `:224`, Tests `:273`), `docs/HANDOFF.md` (section 12 corrected where it says the round shield has the 400 ms window; a new section 13), `docs/superpowers/specs/2026-11-12-voxel-duel-arena-design.md` (a new section "31b. The buckler (stage 3D-3b, 2026-11-16)" after section 31, before whatever follows; section 31 itself is left as the record)

- [ ] **Step 1: play it** on 8098 against 8097, real 60 fps, real clock, default knobs, keys only (no position set through a hook; no item given over the wire except by `N`). Report counts:
  - (a) take the buckler (`E` + left click at the rack's ninth place, the rightmost), `F` held, `P`: two minutes against the fighting clone: blows on the buckler by outcome, parries, blows that came past it, strikes refused (expected 0);
  - (b) twenty tries at parrying `K` with a fresh `F` about 300 ms before it lands, with the buckler; twenty with the round shield (`N` until the clone has put it home, then take it at the seventh place); twenty with the sword alone;
  - (c) `N` twice (the clone holds sword and buckler), `B` held: ten sword lights, ten sword heavies (`X` + right click), ten charged spear thrusts (hold `E` at the spear with both hands free, hold right click to a full charge) at the buckler; `N` on to the kite's and the round shield's loadouts and the same thirty on each: stopped, both, through, how long the blade was held, wounds behind;
  - (d) ten shoves (left click) and ten rim blows (`X` + left click) with the buckler; the buckler and the round shield both held, `F`: both rise; `C` with `F` held; all three views (`V`): the buckler never inside its bearer;
  - (e) `R`: the start again, the buckler at the ninth place.
- [ ] **Stop conditions: stop and report with the evidence; do not tune or change code.** A never-change pin or currency test is red; an example its recorded line passes comes out otherwise in more than three tries of ten; the two sides disagree on what a blow met or on which item guards, or the server refuses a line the browser built; the buckler passes through its bearer in any view.
- [ ] **Step 2: docs,** every recipe tried exactly as written before it is written.
  - **README:** Controls (`N` steps the clone through sword and round shield, sword and kite, sword and buckler, sword and dagger, sword alone; the buckler is at the rack's ninth place); Weapons (the buckler's row, its weight, its 400 ms window; the round shield's window is 240 ms); Messages (the nine-line `rack` frame); Tests (the counts; `shield-lines.json` has 30 entries).
  - **Master design 31b**, in section 31's style: the decision and its date; what was built (one row, its parts and outline, held at its middle, the round shield's keys reused and why that is safe); stored data and the wire (format 42, nine rack places, ten items, weapons 11, attacks 28; schema 15 and knobs 132 unchanged); the examples as they now come out (B, E, F and the parry on the buckler; what the round shield's tests now say); the calls (this plan's Planner's decisions and any ruling made while building); recorded and pinned; what play showed; known and left; for the owner to judge by eye.
  - **HANDOFF section 13:** 3D-3b built on `stage-3d` from 68766e1, **not merged**; the owner's words; the keys; the counts and versions; what is open for the owner (the table with its addendum); what remains in 3D (3D-4 sheathing).
- [ ] **Step 3: the play check for the owner,** written into 31b and into the controller's message at the refresh. **What to try, and with which keys:**
  1. **See it:** the buckler hangs at the rack's rightmost place. Walk to it; the hint names its weight.
  2. **Take it:** `E` + left click. It sits on your left fist; your sword stays at your right. `V` for third person.
  3. **Raise it:** hold `F`; look up and down: it follows. `C` crouches behind it.
  4. **Its parry:** tap `F` just before the clone's `K` lands. The window is 400 ms; with the sword alone, or the round shield, it is 240.
  5. **Give the clone the buckler:** `N` twice (the top line names each loadout). Hold `B`: it raises it.
  6. **Wood:** with `B` held, cut at the buckler (right click): your blade is held a moment. A heavy (`X` + right click) or the mace's heavy goes through it. A charged spear thrust (take the spear with both hands free; hold right click) punches through and wounds.
  7. **Against the others:** `N` on to the kite and the round shield and give the same blows: both stop them.
  8. **Its small face:** with `B` held, cut at the clone's legs or its sword side: the buckler covers little.
  9. **Shove:** left click with the buckler in the left hand; `X` + left click swings its rim.
- [ ] **Step 4:** all three commands; if the owner has approved the table, the ledger says so and the commit message names the approval. Commit `feat: the buckler; recorded and played`.

---

## Planner's decisions

Where the owner's words and the caller's brief left something open. Each is for the owner to overrule.

1. **The buckler is 0.32 m across, a 5 mm lime-wood board, 272 g, one part.** A real buckler's width; the weight follows from wood at 700 kg/m³. It is lighter than the "about 0.4 kg" the owner was shown, because at 385 g the measured bite of a sword light is 79 and 93 ms at two rolls of three and F asks 100: the most that holds it 100 ms is about 305 g. Task 3 measures 4 to 7 mm and takes the thickest that gives B, E and F; the 7 mm (381 g) figures go in the table beside it.
2. **No boss, no second part.** An iron boss would be iron in front of a face the row calls wood; the face's material is what the bite and the punch-through read.
3. **The round shield's parry window becomes the knob's 240 ms; the buckler has the 400.** The owner asked for the wide window on bucklers; the round shield had it only as a stand-in. It changes pinned example I, which is restated against the buckler and listed for the owner's table.
4. **Held at its middle: `hold` [0, 0].** A buckler is gripped behind its centre; the other two keep their off-centre hold.
5. **It reuses every key of the round shield** (carry, raise, pair, shove, rim). Its plate lies inside the round shield's place in every pose, so what clears the bearer for one clears it for the other; tests prove it. The rim blow's reach limit is 0.30 m for a plate under 400 mm, since its end is nearer the hand.
6. **A ninth rack place,** at the right-hand end, 0.6 m on: no existing item moves, and the rack's body ids (111 to 119) have exactly one left.
7. **The clone still starts with its sword and the round shield.** The spawn's holds do not change, so no test helper's transaction count moves (S2) and no recorded scene's arena changes.
8. **`N` gains a fifth loadout,** sword and buckler, after the kite: the one key already gives the clone each shield, and the player takes the buckler at the rack.
9. **Format 42 in Task 1; schema 15 and the 132 knobs stay.** A seed value changed (the round shield's window) and rows came; no table or view did.
10. **Task 3 may thin or thicken the board under format 42.** No store of format 42 exists outside scratch folders until the refresh after Task 3; a second bump would move the owner's arena aside twice for one decision.
11. **The plate's half thickness stays 2 mm whatever board Task 3 settles on.** Then no recorded line moves when the weight is calibrated, and the solid is never thicker than the thinnest board allowed.
12. **F is judged where the buckler stops the sword.** As 3D-3's test had it: a blow that goes through is not held. A sword light held 100 ms means the sword heavy at least evens the buckler, so the heavy is "both stop" or through: a buckler stops lights and is parried with, and the table says so.
13. **"A shield stops more than a weapon held across" stays the round shield's example.** A 272 g buckler brings less than a guarding sword; that is what a buckler is, and the row in the table says it.
14. **The buckler guards even beside the heavier sword** (3D-3's rule: a shield is what you guard with). With a buckler raised, a blow on the sword meets a carried sword.
15. **Six new scenes, appended to this stage's own fixture.** B, E, F and the parry need five; the sixth (a cut under it) shows its small face on a recorded line. The first 24 entries stay as they are.
16. **The three round-shield tests are kept and restated, not removed,** in the marked commit: they then pin that the heavy board stops every recorded blow, which is the reason the buckler exists.
