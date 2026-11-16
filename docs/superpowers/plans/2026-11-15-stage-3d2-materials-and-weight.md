# Stage 3D-2: materials and weight — implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

## How this plan is run

`docs/HANDOFF.md` section 9 (the owner's instructions of 2026-11-15) replaces the review steps of the sub-skill above:

- **The owner reviews by playing.** The controller refreshes the owner's try-out copy (port 8095) as soon as a task leaves something playable and tells the owner what changed and what to try with the real keys. The owner's word merges a piece to `main`; nothing merges without it.
- **One code-only automated review per task** (it reads the diff against the brief and runs focused tests; it does not play). No played review by agents and no big final review.
- **Builders keep their own play check to what the task names**, at real 60 frames a second on the real clock. A builder runs its builds, tests and servers in the foreground, never in the background, and never ends a turn with one of its own still running; servers are stopped by pid.
- **This build has one approval stop that the others did not:** the owner approves the before-and-after table of Task 8 before the changed clash and guard outcomes count as pinned. Until then they live in one marked commit that can be reverted.
- **When the try-out copy may show something new:**
  - after Tasks 2 and 3 (weights on the rack's hint; nothing else changes). **This refresh moves the owner's stored arena aside**: Task 2 bumps the stored format, the server renames the old store to `<store>.v39-<time>` and starts a fresh one (`schema::open_store`, `game/src/schema.rs:827`). Tuning overrides the owner had set are in the old store. Say so when refreshing;
  - after Tasks 1 to 6 are all in (the clash by weight, not yet calibrated: say so);
  - after Task 7 (calibrated) and after Task 9.
  - **Never with exactly one of Task 5 and Task 6 in.** With Task 5 alone the server reads the browser's `S` entry as a weapon being drawn back, so no swing ever brings more than a carried weapon, and the two sides can raise and credit different guarding hands. With Task 6 alone (and Task 4 missing) the server refuses every strike that names a swinging weapon.

**Goal:** Every item is made of materials and has a weight that follows from them, shown on the rack's hint. A clash between weapons and guards is decided by weight and motion: the thrust factor and the guard's estimated weight are gone.

**Architecture:** Each weapon row gains a list of parts along its whole length (handle and butt included), each of a material from a new table of item materials; weight is worked out from them and never stored. The server works out what a blow brings from the weight behind the meeting point and that point's speed in the sent path, and what a struck swinging weapon brings from its own travel, which the strike line's weapons tail now carries (a new optional entry, so every recorded line stays valid). A guard and a carried weapon bring their real weight. The outcome rule and everything a clash does afterwards are 3B's. In the browser: the weight on the hint, the guarding hand chosen by weight, and the swinging weapon's travel on the line. Stored data changes shape, so the format and the schema are bumped.

**Tech Stack:** Rust (crate `duel`, fold3 at `.reference/fold3`), plain JS client (no libraries, no build), `cargo test -p duel`, `node --test game/client/test`.

**Spec:** `docs/superpowers/specs/2026-11-15-stage-3d-per-hand-and-shields-design.md`, section 6, and what sections 2, 3, 9, 10, 12, 13 ("3D-2"), 14, 15 and 16 say about it. It wins over this plan where they disagree; report the disagreement. Sections 7 (shields, 3D-3) and 8 (sheathing, 3D-4) are not built here and must not be made harder.

**Checked against:** commit **7aeb0c0** (branch `stage-3d` = `main`: 3B, 3C and 3D-1 merged). Every file:line below is from that commit. The builder check (`.superpowers/sdd/2026-11-15-stage-3d/builder-check.md`, Part 2 section G) was written at 3467870: its facts about zones, the knobs and the wire hold, its line numbers do not.

**Required reading for every task:** `docs/HANDOFF.md` sections 1-3, 9 and 10; the spec; the builder check, Part 2 sections G and I; the master design `docs/superpowers/specs/2026-11-12-voxel-duel-arena-design.md`, sections 24 (clash; its open decisions 3 and 4 are answered here), 25 (guard), 26 (parry), 28 (wind in the fight) and 29 (two hands); `docs/superpowers/specs/2026-11-14-stage-3b-clash-block-parry-design.md`; the 3D-1 ledger `.superpowers/sdd/2026-11-15-stage-3d1-two-hands/progress.md` for its rulings. This build's ledger and reports go in `.superpowers/sdd/2026-11-15-stage-3d2-materials-and-weight/`.

## Stop for the controller

**Stop 1: a heavy is slower than a light in every recorded path, so weight and path speed alone make a heavy bring less than a light.**

- Evidence (the first interval of each recorded line, tip speed, standing still, uncharged): the sword's light 18.4 m/s and its heavy 16.3 (`guard-lines.json`, `sword|middle|sword-light|0|chest` and `…sword-heavy…`); the mace's light 13.7 and its heavy 12.3; the dagger's light 5.6 and its heavy 5.0 (`pair-lines.json`). A heavy's active stage is longer (`game/src/arms.rs:60-61`: 160 ms against 200 ms). Half a charge adds about 15 % to the speed (21.3 against 18.4), where today it multiplies the blow by 1.77.
- The spec's sum for the attacking weapon is "how much of its weight is behind the point of meeting, times how fast that point is travelling there" with the charge not counted again. Taken alone, a heavy cut and a light cut of one weapon bring nearly the same to a clash. Three pinned 3B-2 examples need a heavy to bring several times a light: the mace's heavy knocking a sword guard open on the third to fifth blow while sword lights never do (`strike.rs:18645`, `:18818`), and a sword heavy going through a glove that stops a mace light (`:18761`). Planner's arithmetic, not a measurement: with lights and heavies equal, a load that drains fast enough for a light a second never to open a guard also drains a mace blow every 2.5 s.
- Options:
  - (a) the spec's sum alone. Heavies and lights bring the same to a clash; those three examples change and the table shows it;
  - (b) one knob, `clash.drive_pm`: how much of an attack's typed force over its weapon's light counts in a cut's clash (0 is option (a); 1000 keeps today's ratio between a heavy and a light). A thrust never takes it: it has the whole weapon and the arm behind it instead, which is what lets the spear through a mace and stops the dagger, light or heavy. The typed force goes when "physical blows" replaces it;
  - (c) re-time the heavy swings to travel faster. That changes poses, the swing-keys limits and the pinned paths, and is not this build.
- **This plan assumes (b)**, starting at 1000, with Task 7 free to lower it. It is within "the exact sum and its knobs are the builder's" (spec section 6), but it adds a factor the spec's sentence does not name, so the controller should rule before Task 5 is dispatched. Under (a) the knob is dropped (the knob count becomes 127) and nothing else in the plan moves.

## Facts at 7aeb0c0

- **Suites** (run once for this plan): `cargo test -p duel`: lib 650 passed + 22 ignored, `tests/server.rs` 72; `node --test game/client/test/`: 1026; `node game/client/tools/swing-keys.mjs check`: "all keyed swings pass".
- **Versions:** `FORMAT_VERSION` 39 (`game/src/schema.rs:702`, pin `game/src/arms.rs:635`), `SCHEMA_VERSION` 13 (`schema.rs:696`, pin `arms.rs:642`; a new table has bumped it each time: `clashes` 12, `guards` 13).
- **Tuning:** 127 knobs. Count pins: `game/src/tuning.rs:341`, `:519`, `:538`, `game/tests/server.rs:976`. The three to remove: `clash.thrust_pm` (`tuning.rs:158`, pin `:482`; read `clash.rs:61`, used `:419`, `:448`), `guard.momentum_pm` and `guard.length_pm` (`tuning.rs:171-172`, pins `:349-350`; read `guard.rs:67-68`, used only in `guard::weight` `:81`). In the browser: `main.js:463`, `:1110-1111` (`guardKnobs`), `guard.js:334-340` (`heldWeight`), `tools/record-pair-lines.mjs:79`, `test/guard.test.mjs:699`. `README.md:173`, `:177`, `:187`.
- **`page.rs` `FILES`:** 31. This plan adds no client module.
- **Weapons and materials as stored:** `Material` is keyed by `Tissue` (`schema.rs:158`, table `:355`, seeded `arms.rs:25`); a `Weapon` is `grip_mm`, `length_mm`, `hands`, `speed_pm`, `zones` (`schema.rs:201`, seeded `arms.rs:145`, eight rows: broadsword, dagger, spear, spear-1h, mace, morning-star, gloves, fist). A zone's half thickness is a contact radius, not a cross-section, and the grip, guard and butt are not zones. Everything reaches the browser in the `arms` frame (`arms::arms_json`, `arms.rs:332`; `net.js:67-72` keeps `weapons` and `attacks` only). The tools carry their own copy of the rows: `ARMS` in `game/client/tools/record-clash-lines.mjs:55`, imported by every other recorder.
- **The clash sum today:** `clash::blow` (`clash.rs:446`), `brings` (`:404`), `carried` (`:438`), `resolve` (`:459`); `Meeting` (`:116`) has the place in time, where along the struck weapon, the travel's direction, `axis_cos_pm` and `across_pm`, but neither the speed nor where along the attacker's blade (both are at hand inside `meeting`, `:312-383`). `strike::defence` (`strike.rs:2305-2443`) decides the struck item's state and calls them; `held_weight` (`:2445`), `guards_with` (`:2464`), `parried_opening` (`:2502`) use `guard::weight`; the call is at `:1842-1871`. The test helpers `clash_figures` and `clash_figures_winded` (`:18297`, `:18308`) copy that arithmetic.
- **The weapons tail today** (`wire.rs:525-560`, written by `Cut.request`, `cut.js:691-703`): `w <m>` then entries `<body> C`, `<body> S <attack> <charge_pm>`, `<body> H <hand> <attack> <charge_pm>`. `Bout.weaponState` (`bout.js:270`) sends a swing alike in its windup, its hold and its active stage. `MAX_TAIL_WORDS` is at `wire.rs:406`.
- **A sent path** runs from the contact to the end of the active stage, its samples evenly spaced over `span_ms` (`bout.js:63-108`), built from one root: the body's own speed is not in it and arrives as `speed_mm_s`.
- **Guard weights today** (thousandths): broadsword 1 070 000, dagger 407 000, mace 1 287 750, morning star 1 364 500, spear 983 500 in two hands and 763 500 in one, a glove 325 000. By luck they are close to grams of a real weapon, which call 6 uses.
- **Keys** (HANDOFF section 10): left click or `Z` the left hand, right click or `G` the right, `X` held makes it heavy, `F` guard (a fresh press parries), `C` crouch, `E` + click takes or puts down, `Q` grip, `N` the clone's second item, `K` and `L` the clone's swings (`L` a half-charged heavy), `B` the clone guards, `P` clone fighting or passive, `H`, `T`, `R`, `V`. No key gives the clone a mace: examples with the clone's mace are tried from recorded lines only, as in 3B.

### Every pinned fixture, and what this build does to it

Recorded lines are inputs: no fixture below is re-recorded, and each still parses and still meets what it met. What a test expects of the **outcome** changes only where marked.

| Fixture | Holds | In this build |
|---|---|---|
| `client/test/fixtures/sword-paths.json`, `sword-contact.json`, `one-handed-poses.json`, `two-handed-spear-poses.json`, `clone.bin`; `game/tests/fixtures/blades.json`, `poses.json` | paths, contact, poses | never change |
| `player-strike-lines.json` | 14 player lines, flesh | never changes; replies unchanged (Task 1 pins each) |
| `clash-lines.json` (4), `clash-lines-clone.json` (1) | 3B-1's clash scenes; no currency test | input unchanged; **outcomes re-tuned**. Their `S` entries carry no travel and now read as a weapon not travelling (call 8); the scenes are recorded again, with travel, into a new fixture |
| `guard-lines.json` (432), `guard-lines-gloves.json` (6) | 3B-2's guard scenes; currency test `guard-lines.test.mjs` | input and currency unchanged; **outcomes re-tuned** |
| `parry-lines.json` | 3B-3's rising guards; currency test | input and currency unchanged; a parry stops by rule, so only the attacker's opening and the unparried rows move: **re-tuned** |
| `wind-lines.json` | 3C-2's scenes; currency test | input and currency unchanged; rows that meet a guard **re-tuned**, rows that meet flesh never |
| `pair-lines.json` | 3D-1's pairs; currency test `pair-lines.test.mjs` | input and currency unchanged (the pair is sword and dagger: the sword guards by either rule); rows that meet an item **re-tuned** |
| new: `client/test/fixtures/weight-lines.json` | this build's examples, with travel | created by Task 6, pinned from then on, with a currency test |

Pinned tests by name:

- **Never change** (flesh, and lines as bytes): `a_blow_is_resolved_the_same_whoever_throws_it`, `a_sword_strike_is_unchanged`, `a_blow_that_meets_no_weapon_is_unchanged` (`strike.rs:16257`), `flesh_before_the_weapon_is_cut_at_full_force` (`:16321`), `the_players_strike_lines_are_unchanged` and `a_carried_foe_leaves_the_players_lines_unchanged` (`bout.test.mjs`), the five currency tests (`the_guard_lines_are_current`, `the_gloves_guard_lines_are_current`, the parry, wind and pair ones), `full_wind_changes_no_recorded_example` (`:19638`: it compares two runs of today's code and stays true), and the player-line cases of `a_strike_with_no_hand_is_resolved_as_before` (`:20188`).
- **Outcome pins, re-tuned on purpose** (the list Task 5 starts from; it reports any it finds beyond it):
  - 3B-1: `a_blade_through_a_carried_sword_arrives_weaker` (`:16349`), `a_spear_thrust_stops_a_mace_swing`, `a_spear_thrust_knocks_aside_a_light_mace_swing`, `a_weapon_in_two_hands_brings_more`, `a_dagger_does_not_stop_a_mace`, `blunt_weapons_can_be_stopped`, the five `owner_example_*` of `:18151-18247`, `the_mace_does_not_go_through_whichever_line_arrives_first`, `a_dagger_heavy_or_charged_light_goes_through_a_mace_swing` (today's truth, which the spec ends);
  - 3B-2: the guard tests of `:16873-17218` where they assert a figure, and `owner_example_a_mace_on_a_sword_guard_pushes_back_and_opens_it`, `…a_dagger_guard_stops_almost_nothing`, `…a_spear_across_stops_a_lot`, `…gloves_stop_a_mace_light_and_a_sword_heavy_goes_through_weaker`, `lights_alone_never_open_a_guard`;
  - 3B-3: `the_opening_is_longer_for_a_heavy_weapon_in_one_hand`, `a_heavy_that_would_go_through_is_parried_too`, `the_opened_force_reaches_the_clash_sum`;
  - 3C: `a_winded_blow_loses_a_clash_it_won_fresh`, `a_winded_guard_brings_less_and_opens_sooner`, `a_winded_guard_is_pushed_further`, `a_winded_swing_brings_less_when_struck`, `a_spent_guard_is_knocked_open_by_about_two_thirds_as_many_blows`, `a_heavy_opens_a_spent_guard_in_about_as_many_blows`;
  - 3D-1: the clash, clone and guard cases of `a_strike_with_no_hand_is_resolved_as_before`, all four groups of `with_one_item_every_clash_and_guard_example_is_unchanged` (`:20642`: clash 15, guard 438, parry 576, wind 63), `a_recorded_blow_on_the_off_hand_item_meets_a_carried_one`, `a_recorded_blow_on_a_pairs_guard_is_guarded_only_on_the_heavier`, `the_heavier_item_guards` (`guard.rs:965`, its figures) and the browser's `the_browser_and_the_server_pick_the_same_guarding_hand` (`guard.test.mjs:702`);
  - unit tests of the sum itself in `clash.rs:474-779` and `guard.rs:339` onward, and `tests/server.rs:1453` (the sword's weight in a push). These test the rule, not a recorded outcome, and are rewritten with it in Task 5.

## Global Constraints

- 3D-1 is merged to `main`. Work on `stage-3d`; never push; never touch `main`.
- A blow that meets no weapon gives exactly the reply it gives at 7aeb0c0. Task 1 pins that with literals recorded from 7aeb0c0, per line; the rule from 3D-1: **a test that says "unchanged" compares against literals recorded from the code before this stage, never new code against itself.**
- Every recorded strike line stays valid as input. The new tail entry is optional; `C`, `S` and `H` still parse.
- No fixture listed above is re-recorded. If a currency test fails, stop and report.
- Outcome expectations change only as Task 5 and Task 8 say: first set aside untouched, then changed in one marked commit, then confirmed by the owner's approval of the table.
- Format 39 → 40 and schema 13 → 14, both in Task 2 and nowhere else. Knobs 127 → 128 in Task 5 and nowhere else (three removed, four added; 127 under Stop 1's option (a)). A task that finds it needs another stops and reports.
- Weight is derived from parts and materials every time it is needed. It is not a stored field, a knob or a typed-in number, on either side.
- One rule for both bodies on the server; no player/clone branch. An honest browser is assumed, as in 3B.
- The meeting itself does not change: the solids are the zones', as today, and the browser's contact test and the server's meeting agree as they do now. A part is weight only; it is never a solid. (3D-3 adds plates; nothing here is in its way.)
- Server: no floats stored (measured distances may be f64 while they are measured, as in `clash.rs` today; what is stored or sent is integers); views cannot read tuning or the clock; one transaction per strike.
- Client: no libraries, no build step. Logic goes in loadable modules with tests; `main.js` is wiring. After any `main.js` change the client suite passes (it has the parse test) and the page loads in a browser with no console errors.
- `node game/client/tools/swing-keys.mjs check` passes; no limit in it changes. No pose changes in this build.
- Never touch `.reference/fold3`, `../fold3`, ports 8090/8095/8096 or the repo's `data/`. Builders: 8097 (server writer), 8098 (client writer); scratch data folder; stop by pid, never `pkill`.
- A builder runs its own build, tests and server in the foreground and stops them before its turn ends. (3D-1 lost a check-in to a builder waiting on its own background run.)
- **One writer per file at a time.** The server writer has Tasks 1, 2, 4, 5, 7 and 8, in that order. The client writer has Tasks 3 and 6, in that order. Task 3 may run beside Task 2 (its play step waits for Task 2's commit); Task 6 may run beside Tasks 4 and 5 (its socket check needs Task 4 in, its play step Task 5). Task 7 needs Tasks 5 and 6. Task 9 runs alone.
- Play is judged at real 60 frames a second on the real clock; calibration and recipes are tried exactly as written, with the keys named.
- Commit trailer: `Co-Authored-By: <your model name> <noreply@anthropic.com>`.

## Calls made while planning

These are the planner's, not the owner's.

1. **The material table** is a new table, `item_materials`, keyed by name, beside the tissues' `materials`: `ItemMaterial { density, shear_y, shear_f, impact_y, impact_f, absorb_pm }`, all `i32`. `density` is kilograms per cubic metre; the other five are in the tissues' units (bone is 115, 130, 40, 80, 200). Only `density` is read in this build; 3D-3 reads the yields against an edge and a point.

   | name | density | shear_y | shear_f | impact_y | impact_f | absorb_pm |
   |---|---|---|---|---|---|---|
   | steel | 7850 | 400 | 600 | 300 | 500 | 50 |
   | iron | 7700 | 320 | 480 | 240 | 420 | 60 |
   | wood | 700 | 60 | 95 | 45 | 85 | 300 |
   | leather | 900 | 30 | 55 | 25 | 75 | 400 |
   | padding | 250 | 12 | 28 | 30 | 95 | 700 |

2. **The parts list** is a new field of the weapon row: `parts: Vec<Part>`, `Part { name, from_mm, to_mm, width_mm, thickness_mm, material }`. `from_mm` and `to_mm` are measured from the weapon's base as the zones are, and are negative behind it (the grip, the pommel, the spear's butt). Width × thickness is the part's cross-section as a rectangle of the same area. **A part weighs** `(to_mm − from_mm) × width_mm × thickness_mm × density ÷ 1 000 000` grams, rounded down; a weapon weighs the sum of its parts. Seeded (each shape row carries its own list; `spear-1h` is the same spear measured from its middle):

   | row | parts (name from..to, width × thickness, material: grams) | weight |
   |---|---|---|
   | broadsword | pommel −150..−120, 28 × 28 steel: 184; grip −120..−10, 30 × 24 wood: 55; guard −10..0, 160 × 10 steel: 125; blade 0..900, 38 × 3 steel: 805 | 1169 g |
   | dagger | pommel −118..−100, 22 × 22 steel: 68; grip −100..−8, 26 × 20 wood: 33; guard −8..0, 70 × 8 steel: 35; blade 0..280, 26 × 3 steel: 171 | 307 g |
   | spear | shaft −800..1300, 28 × 28 wood: 1152; head 1300..1600, 32 × 5 steel: 376 | 1528 g |
   | spear-1h | shaft −1200..900, 28 × 28 wood: 1152; head 900..1200, 32 × 5 steel: 376 | 1528 g |
   | mace | haft −160..520, 26 × 26 wood: 321; head 520..700, 29 × 29 iron: 1165 | 1486 g |
   | morning-star | haft −160..660, 26 × 26 wood: 388; head 660..850, 29 × 29 iron: 1230 | 1618 g |
   | gloves (one glove) | shell −80..110, 100 × 8 leather: 136; padding 0..110, 90 × 60 padding: 148 | 284 g; the pair, 568 g, is what the hint names |
   | fist | none | 0 |

   The heads' cross-sections are the iron in them, not the flanged outline the zone's radius describes. These are starting figures the owner checks on the hint; changing one after Task 2 is a seed change and needs the format bumped again.
3. **Format and schema.** `FORMAT_VERSION` 39 → 40 (the weapon row changes shape, a table is added, seeds change) and `SCHEMA_VERSION` 13 → 14 (a new table, as `clashes` and `guards` did). A format bump moves the owner's try-out arena aside at the next refresh. Both happen once, in Task 2.
4. **Knobs: 127 → 128.** Removed: `clash.thrust_pm`, `guard.momentum_pm`, `guard.length_pm`. Added: `clash.arm_g` (the weight of arm behind a thrust or a punch, per hand on the weapon, grams; start 6000, 0 to 20000), `clash.drive_pm` (Stop 1; start 1000, 0 to 1000), `clash.max_speed_mm_s` (the most speed either weapon is credited with, stored in thousandths as `sever.max_speed_mm_s` is; start 40 000 000, that is 40 m/s), `guard.weight_pm` (what a gram of a guard brings, thousandths of momentum; start 1000, 0 to 10000). `clash.carried_pm` keeps its key and changes its meaning and default: thousandths of momentum a gram of a carried weapon brings (start 11, 0 to 1000; it was 150 per mille of the light attack's force). `parry.open_pm` keeps its meaning and Task 7 re-tunes its default (start 1230, so the sword still opens about 1.44 s).
5. **The unit.** Momentum stays in thousandths, as stored loads and the `clash` frame have it. One whole unit is 0.1 kg·m/s: a weight in grams times a speed in mm/s, divided by 100, is thousandths. It is a constant (`clash::G_MM_S_PER_PM = 100`), a unit and not a tuning value; `guard.weight_pm` and `clash.carried_pm` are what scale a guard and a carried weapon against it.
6. **What each side brings** (`along` is where on that weapon the meeting is; integers, i128 inside):
   - **The weight behind a point of a weapon**, `clash::behind_g`: in line (below), the whole weapon plus `clash.arm_g` for each hand on it. Otherwise the weapon's moment about the palm over the square of the point's distance from the palm, at most the whole weapon: `min(weight, Σ part_g × (d² + len²/12) ÷ r²)`, `d` a part's middle from the palm, `r` the point from the palm (at least 1 mm). The palm is `grip_mm` behind the base, and at the base for the two spear rows (`wield.rs`'s `base_ahead`). At the seeded figures the sword has 1169 g behind a point a quarter along its blade, 502 g at three quarters and 305 g at its tip; the mace all 1486 g up to three quarters and 989 g at its end.
   - **In line:** the weapon has a soft zone (a fist, a glove: a punch has the arm behind it), or the point travels within `strike.thrust_cos` of the weapon's own axis (`Meeting::axis_cos_pm`). Any weapon, not only a pointed one: a sword's stab has the sword behind it.
   - **The attacking weapon:** `behind_g × speed ÷ 100 × drive × roll × force`, where `speed` is the meeting point's speed in the sent path (the fine step it was met in, over that step's share of `span_ms`) plus the line's `speed_mm_s` when positive, at most `clash.max_speed_mm_s`; `roll` is the blow's roll; `force` is the `force_pm` the starting momentum already takes (an opened target, a winded attacker: `strike.rs:1810`). The charge is not in it: it is already in the path's speed.
   - **Drive** (Stop 1): 1 for a blow in line. For a cut, `1 + (R − 1) × clash.drive_pm`, `R` the attack row's force over the same weapon's default-grip `light` row's (the sword's heavy 5.68, its light in two hands 1.33; 1 when a row is missing).
   - **A struck weapon that is swinging and travelling toward the blow:** the same sum from its own travel (call 7), its own attack row and grip, with no roll and with the wind strength a struck swing takes today. Neither two hands nor the lever multiply it: so the same meeting gives the same two figures whichever fighter's line arrives first. (The spec says "two hands and leverage along the struck weapon as now"; this keeps them for a carried weapon and a guard and drops them for the swinging one, whose weight behind the point already falls toward its tip. Report it in Task 5.)
   - **A struck weapon that is swinging but not travelling toward the blow** (drawn back, held, or moving away): what a carried one brings. It is still a swing for what follows: knocked aside on `T`, and it overrules a guard.
   - **A carried weapon:** `weight_g × clash.carried_pm`, then two hands and the lever as now.
   - **A guard:** `guard::own` as now, with its weight `weight_g × guard.weight_pm` and the carried share above; two hands and the lever as now; `holds` is that weight with its hands, as now. Glance, rise, load, drain, push and opening are untouched.
   - `clash::resolve` and everything after it are untouched. A parried attacker's opening is `parry::open_ms` of its striking weapon's guard weight by the same formula.
7. **The struck weapon's travel on the wire.** One new entry form in the `w` tail, eleven words: `<body> V <hand> <attack> <charge_pm> <bx> <by> <bz> <tx> <ty> <tz>`: the item in `hand` (0 left, 1 right) is in the active stage of `attack`; the last six words are the velocity of its solid's base and of its tip, world frame, mm/s. Example tail: `… w 1 2 V 1 heavy 0 -3650 -420 1210 -9810 -2140 3320`. The item is matched as `H` matches it (one in two hands is in both; the gloves are one item), so one form serves a body with one item or two. The point's velocity is the two ends' mixed by `along`; it is **toward the blow** when its dot product with the attacker's travel (`Meeting::dir`) is negative. The browser sends `V` only in the active stage of a swing that is not stopped; in the windup and the hold it sends `S` or `H` as today; otherwise `C` or nothing, as today.
8. **`S` and `H` from now on mean a swing that is not travelling** (call 6). That is the truth for every line a browser sends after Task 6, and it gives the five recorded lines that carry `S` (four in `clash-lines.json`, one in `clash-lines-clone.json`, all recorded in the active stage) a defined reading without touching them: their outcomes change, the table shows them, and the same scenes are recorded again with travel in `weight-lines.json`, which is what the spec's examples are judged on.
9. **The guarding hand** is the hand of the heavier item by weight in grams; the right hand's on a tie; the gloves one item. Both sides work it out from the parts and materials of the `arms` frame with the same integer arithmetic, and no knob is in it. What changes from 3D-1: a spear held in one hand (1528 g) now guards in preference to a sword (1169 g); sword and dagger, sword and mace, mace and morning star come out as before.
10. **The browser works the weight out itself** (`Weapons.weight`), from the frame's parts and materials, so the tools' `ARMS` copy carries parts and never a typed weight. The frame also carries each part's and each weapon's `weight_g` as the server derived it, for the owner to read and for a test that the two sides agree on every row.
11. **The hint** reads `hold E, or E + click for a hand: take the mace (1.49 kg)`: kilograms to two places; the gloves `(0.57 kg the pair)`. Nothing else on screen names a weight. (The spec's first draft spoke of a "weapons view"; its section 6 as approved says the hint and the weapons data.)
12. **The outcome pins are handled in three steps.** Task 1 records every before figure from 7aeb0c0. Task 5's code commit sets each outcome pin that no longer holds aside with `#[ignore = "3D-2: outcome re-tuned, see the marked commit"]` and changes nothing else in it. Task 8's one commit, titled `retune(unapproved): …`, takes the ignores off and changes the expectations. If the owner turns the table down, that commit is reverted and the old expectations are back, still set aside.
13. **The table for the owner** has one row per named example (about twenty-five), before and after in figures and a word, and under it one small grid per fixture counting its lines by outcome before and after. The full per-line listing is a file in the workspace, not in the table.
14. **The body's own speed** (`speed_mm_s`) is added to the meeting point's speed, plainly, without the weapon's `speed_pm`. No recorded line has it (all were made standing still), so calibration does not see it; Task 9 tries a running blow.
15. **The bare fist** has no parts and weighs nothing; in a clash a punch has `clash.arm_g` behind it. Tissue density is "physical blows".

## Review Focus

- **Flesh never changes.** A blow that meets no weapon, and the flesh a blow cuts before it meets one, are exactly today's. → Task 1 `a_line_that_meets_no_weapon_replies_as_before_weights` (literals from 7aeb0c0), green after every later task; the never-change pins.
- **Nothing is stored that should be derived.** No `weight` field in `schema.rs`, no weight in a knob, no typed weight in `ARMS` or a test's rows. Tests may assert literal weights; data may not carry them. → Task 2 `weight_is_derived_from_parts`, Task 3 `the_tools_rows_carry_parts_and_no_weight`.
- **The two sides weigh alike and raise the same hand.** → Task 2 and Task 3 share one table of literal weights; Task 5 `the_heavier_item_by_weight_guards` and Task 6 `the_browser_and_the_server_pick_the_same_guarding_hand` share one table of pairs.
- **Recorded lines are inputs.** Every fixture parses as before; the currency tests stay green; the `V` entry appears only for a swing in its active stage. → Task 4 `the_c_s_and_h_entries_parse_as_before`, Task 6 `a_swing_in_its_windup_or_hold_sends_no_travel`.
- **The same meeting from both sides.** A struck swinging weapon brings what it would bring as the attacker at that point, less the roll. → Task 5 `a_meeting_brings_the_same_from_either_side`, Task 7's two-line rows.
- **The charge is counted once**, and a weapon drawn back counts as carried. → Task 5 `the_charge_is_only_in_the_paths_speed`, `a_weapon_drawn_back_brings_what_a_carried_one_does`.
- **Outcome pins are never edited quietly.** In Task 5's code commit an outcome pin gains one `#[ignore]` line and nothing else; expectations change only in Task 8's marked commit. → the diff of each.
- **Shields are not made harder.** Weight, parts and materials are read through functions that take a weapon row (`arms::weight_g`, `clash::behind_g`), the guard's weight goes through `guard::weight`, and the parry decision stays inside `defence` where the guarding item is in hand (3D-1's ruling). No rule here asks whether an item "is a weapon".

---

### Task 1: Server — record the before, and pin flesh (no behaviour change)

**Files:**
- Modify: `game/src/strike.rs` (tests only)
- Create: `game/tests/fixtures/clash-before-3d2.json` (pinned from here on; the before column of Task 8's table)

**Interfaces:**
- A test helper `recorded_cases()`: every recorded line of `player-strike-lines.json`, `clash-lines.json`, `clash-lines-clone.json`, `guard-lines.json`, `guard-lines-gloves.json` (guard raised and guard down), `parry-lines.json` (with its press), `wind-lines.json` and `pair-lines.json`, each with the arena its existing replay builds for it, at rolls 850, 1000 and 1150. The existing helpers are the source: `player_line` (`strike.rs:19276`), `clash_line` and `clash_arena` (`:18124-18290`), `guard_line` and `guard_blow` (`:18428`, `:18488`), the parry and wind replays, `pair_entries` (`:21068`).
- `clash-before-3d2.json`: `{ "<fixture>|<key>|<roll>": { "met": bool, "outcome": "T"|"S"|"B"|"-", "left_pm", "push_mm", "open_ms", "taken", "parry_open_ms", "removed", "crushed" } }`, written by an ignored test `print_clash_before` and committed as printed.

- [ ] **Step 1: write the tests against today's code.** `a_line_that_meets_no_weapon_replies_as_before_weights`: for every case whose reply at 7aeb0c0 has no `clash`, the FNV fingerprint of the reply (id zeroed), as literals in the test, one per case, recorded by an ignored `print_no_weapon_digests`; and for every case that has a clash, a literal count per fixture, so a line cannot move between the two sets unseen. `the_before_table_is_as_recorded`: `clash-before-3d2.json` parses and has one entry per case.
- [ ] **Step 2:** run `cargo test -p duel`; both pass on untouched code. Record in the report: how many cases per fixture meet no weapon, how many meet one, and for the repeated-blow examples (`guard_repeat`, `strike.rs:18581`: the mace every 2.5 s, the sword light every second for 30 s) on which blow the guard opened at each roll (add these to the JSON under `repeat|<key>|<roll>`).
- [ ] **Step 3:** commit `test(server): the replies before weights, recorded`.
- **Stop condition:** a case's reply differs between two runs of the untouched code (the before would not be a fact). Stop and report.

### Task 2: Server — materials, parts and derived weights

**Files:**
- Modify: `game/src/schema.rs` (`Part` and `ItemMaterial` beside `Material` `:158` and `Zone` `:181`; `Weapon` `:201` gains `parts`; `Arena` `:341` gains `item_materials`; `SCHEMA_VERSION` `:696`, `FORMAT_VERSION` `:702`), `game/src/arms.rs` (the seeds `:25`, `:145`; `seed` `:273`; `arms_json` `:332`; the two version pins `:635`, `:642`), every `Weapon { … }` literal in tests (they gain `parts: vec![]` or the seeded list), `game/tests/server.rs` (the `arms` frame)

**Interfaces:**
- `schema::Part { name: String, from_mm: i32, to_mm: i32, width_mm: i32, thickness_mm: i32, material: String }` and `schema::ItemMaterial` (call 1), both `Codec`; `Arena::item_materials: Table<String, ItemMaterial>`.
- `arms::part_g(part: &Part, density: i32) -> i64` and `arms::weight_g(weapon: &Weapon, materials: &impl Fn(&str) -> Option<ItemMaterial>) -> i64` (call 2; a part whose material has no row weighs 0 and the test below forbids it in the seed). `arms::weight_in(r: &ArenaRead, weapon: &Weapon) -> fold3::Result<i64>` for callers inside a transaction.
- **The `arms` frame** (`arms\n{json}`) gains, top level, `"materials": { "<name>": { "density", "shear_y", "shear_f", "impact_y", "impact_f", "absorb_pm" } }`, and in each weapon `"weight_g"` and `"parts": [ { "name", "from_mm", "to_mm", "width_mm", "thickness_mm", "material", "weight_g" } ]`. Example, in the dagger's object: `"weight_g":307,"parts":[{"name":"pommel","from_mm":-118,"to_mm":-100,"width_mm":22,"thickness_mm":22,"material":"steel","weight_g":68},…]`. Nothing already in the frame moves.
- Nothing in a strike, a clash or a guard reads any of it yet.

- [ ] **Step 1: failing tests.** `arms.rs`: `the_item_materials_are_seeded` (the five rows of call 1), `every_part_names_a_seeded_material`, `the_seeded_weights` (the weights and every part's grams of call 2, as literals: 1169, 307, 1528, 1528, 1486, 1618, 284, 0), `weight_is_derived_from_parts` (doubling a part's width in a row read back from the table doubles that part's grams; no `Weapon` or `ItemRow` field holds a weight: assert by constructing the rows), `the_two_spear_rows_weigh_the_same`, `parts_cover_the_weapon_and_do_not_overlap` (for each row but the gloves and the fist: sorted, each part begins where the last ended, the last ends at `length_mm`; the gloves' two parts overlap on purpose), `a_mace_is_mostly_head` (over three quarters), `the_arms_frame_carries_materials_parts_and_weights`, `format_version_was_bumped` (40), `schema_version_was_bumped` (14). `tests/server.rs`: `the_arms_frame_names_each_weapons_weight`.
- [ ] **Step 2:** run — fail. **Step 3:** implement.
- [ ] **Step 4:** `cargo test -p duel` all pass; Task 1's two tests green; every never-change pin untouched. Server on 8097 with a scratch data folder: the `arms` frame carries the new members; stopped by pid.
- [ ] **Step 5:** commit `feat(server): item materials, parts and derived weights; format 40, schema 14`.
- **Stop conditions:** a seeded weight cannot be made to match call 2's figure with integer arithmetic as stated (report the figure found; do not adjust a part to fit a test); a stored-format test in `schema.rs` needs more than the two version numbers changed.

### Task 3: Client — weights in the browser and on the rack's hint

**Files:**
- Modify: `game/client/net.js` (`:67-72`, the header comment `:28`), `game/client/weapons.js`, `game/client/rack.js` (`hint` `:246`, `offer` `:261`), `game/client/tools/record-clash-lines.mjs` (`ARMS` `:55`, and its `row` helper), `game/client/main.js` (only what hands `Rack.offer` the materials, `:2459`), tests `net.test.mjs`, `weapons.test.mjs`, `rack.test.mjs`, `hud.test.mjs`

**Interfaces:**
- `Net`: an `arms` message is `{ type: "arms", weapons, attacks, materials }`; `materials` is `{}` when the frame has none (an older server).
- `Weapons.partGrams(part, materials) → integer` and `Weapons.weight(arms, id) → integer grams | null` (call 2's arithmetic exactly, with `Math.floor` per part on integers; `null` when the row has no parts or a part's material has no row). `Weapons.itemWeight(arms, id)`: twice `weight` for a row with a soft zone that is worn on both hands (the gloves), else `weight`. `Weapons.kg(grams) → "1.49 kg"`.
- `Rack.hint(target, arms)` → call 11's text; without a weight (`null`), today's text exactly. `Rack.offer` passes it through.
- `ARMS` (the tools' rows) gains `materials` and each row's `parts`, the figures of calls 1 and 2, and no weight.

- [ ] **Step 1: failing tests.** `weapons.test.mjs`: `the_browser_weighs_each_row_as_the_server_does` (the same literal table as Task 2's `the_seeded_weights`, computed from `ARMS`), `the_frames_weight_agrees_with_the_browsers` (a frame object with `weight_g` members: equal for every row), `a_row_without_parts_has_no_weight`, `the_gloves_weigh_the_pair`, `kilograms_to_two_places`, `the_tools_rows_carry_parts_and_no_weight`. `net.test.mjs`: `an_arms_frame_keeps_its_materials`, `an_arms_frame_without_materials_still_parses`. `rack.test.mjs`: `the_hint_names_the_weight`, `the_hint_without_a_weight_is_as_before` (the literal string of today's hint). `hud.test.mjs`: `a_hint_with_a_weight_is_drawn_as_given` (the HUD draws the text it is handed, whole; the longest is the morning star's).
- [ ] **Step 2:** fail. **Step 3:** implement.
- [ ] **Step 4:** client suite; the five currency tests green (the recorders import `ARMS`: a line or a pose must not move); `swing-keys.mjs check`. With Task 2 in: the page on 8098, console clean, and by keys only: walk to the rack and look at each place in turn; the hint under each reads its weight: broadsword 1.17 kg, dagger 0.31, spear 1.53, mace 1.49, morning star 1.62, gloves 0.57 the pair (screenshot `t3-hint-mace.jpg`). Put the sword down away from the rack (`E` + right click), stand over it: the floor hint names its weight too.
- [ ] **Step 5:** commit `feat(client): each item's weight, worked out from its parts, on the rack's hint`.
- **Stop condition:** a currency test fails (adding parts to `ARMS` moved a recorded line). Stop and report which line.

### Task 4: Server — the travel entry, the meeting's speed, the pure sums (no behaviour change)

**Files:**
- Modify: `game/src/wire.rs` (the `w` tail `:525-560`, `MAX_TAIL_WORDS` `:406`), `game/src/clash.rs` (`WeaponState` `:73`, `Meeting` `:116`, `meeting` `:312`; new functions beside `brings` `:404`), `game/src/strike.rs` (`first_weapon_met` `:2527` hands `meeting` the span; in `defence` `:2305` a `Travelling` entry is read as `SwingingHand` for now, so nothing resolves differently), `game/tests/server.rs`

**Interfaces:**
- `clash::WeaponState::Travelling { hand: u8, attack: String, charge_pm: i32, base_mm_s: [i32; 3], tip_mm_s: [i32; 3] }`; the tail's `V` entry parses to it (call 7): a hand that is not 0 or 1 is refused (`a travelling hand is 0 or 1`), a velocity word that is not an `i32` is refused. `MAX_TAIL_WORDS`'s `5 * MAX_TARGETS` becomes `11 * MAX_TARGETS`; `MAX_STRIKE_WORDS` and `MAX_STRIKE_BYTES` follow.
- `clash::Meeting` gains `blade_pm: i32` (where along the attacker's blade the touch is, 0 its base, 1000 its tip) and `speed_mm_s: i32` (the speed of that point over the fine step it was met in; 0 for a blade that did not move). `clash::meeting(path, span_ms, blade_zones, solid)`: the span is new. Every other field is bit for bit what it is today.
- New and pure, used by nothing yet: `clash::behind_g(parts: &[(i32, i32, i64)] /* from_mm, to_mm, grams */, palm_mm: i32, at_mm: i32, in_line: bool, hands: u8, arm_g: i64) -> i64`; `clash::in_line(soft: bool, axis_cos_pm: i32, thrust_cos: i64) -> bool`; `clash::drive_pm(attack_force: i32, light_force: i32, drive_pm: i64) -> i64`; `clash::swung(behind_g: i64, speed_mm_s: i64, max_speed: i64, drive_pm: i64) -> i64` (thousandths, before roll and force: call 6); `clash::toward(point_mm_s: [i64; 3], dir: [i32; 3]) -> bool`; `clash::point_velocity(base_mm_s, tip_mm_s, along_pm) -> [i64; 3]`.

- [ ] **Step 1: failing tests.** `wire.rs`: `parses_a_weapon_tail_with_travel`, `a_travel_entry_beside_a_carried_one` (`w 2 1 C 2 V 1 light 0 …`), `the_c_s_and_h_entries_parse_as_before` (the existing lines, and every line of the five fixtures that carry a tail parses to the same `Request` as at 7aeb0c0: compare the weapons lists against literals), `rejects_a_travelling_hand_that_is_not_0_or_1`, `a_travel_entry_cut_short_is_refused`, `the_longest_line_fits_the_new_limits`. `clash.rs`: `the_meeting_says_how_fast_and_where_on_the_blade` (a tip moving 100 mm over 10 ms across a still bar: 10 000 mm/s within 2 %, `blade_pm` 1000), `a_still_blade_has_no_speed`, `the_meetings_other_fields_are_unchanged` (literals from 7aeb0c0 for the existing `meeting` tests' cases), `the_whole_weapon_is_behind_a_thrust` (plus the arm, per hand), `less_of_a_blade_is_behind_a_point_nearer_its_tip` (the sword: 1169, 502, 305 at a quarter, three quarters, the tip, within 2 g), `a_mace_has_its_head_behind_it`, `nothing_behind_exceeds_the_weapon`, `a_punch_is_in_line`, `drive_is_one_in_line_and_the_rows_ratio_in_a_cut`, `drive_at_no_knob_is_one`, `swung_is_grams_times_speed_over_a_hundred`, `speed_is_held_to_the_most`, `toward_is_against_the_attackers_travel`. `tests/server.rs`: `a_strike_naming_a_travelling_weapon_is_accepted_over_the_socket`.
- [ ] **Step 2:** fail. **Step 3:** implement.
- [ ] **Step 4:** `cargo test -p duel`; Task 1's pins and `with_one_item_every_clash_and_guard_example_is_unchanged` green untouched (nothing resolves differently yet).
- [ ] **Step 5:** commit `feat(server): a struck weapon's travel on the line; the meeting's speed; the weight behind a point`.
- **Stop condition:** `Meeting`'s existing fields change for any recorded line. Stop and report.

### Task 5: Server — the clash by weight and motion

**Before dispatch:** the controller's ruling on Stop 1.

**Files:**
- Modify: `game/src/clash.rs` (`Knobs` `:25-66`, `State` `:91`, `brings` `:404`, `carried` `:438`, `blow` `:446`; its tests), `game/src/guard.rs` (`Knobs` `:38-75`, `weight` `:81`, `guarding` `:91`; its tests), `game/src/tuning.rs` (`:146-177`, the pins `:341`, `:349-350`, `:482`, `:519`, `:538`), `game/src/strike.rs` (`defence` `:2305-2443`, `held_weight` `:2445`, `guards_with` `:2464`, `parried_opening` `:2502`, the call `:1842-1871`; the helpers `clash_figures` `:18297`, `clash_figures_winded` `:18308`; tests), `game/tests/server.rs` (`:976`, `:1453`)

**Interfaces:**
- Knobs as call 4. `clash::Knobs` loses `thrust_pm` and `charge_gain`, gains `arm_g`, `drive_pm`, `max_speed_mm_s`; `guard::Knobs` loses `momentum_pm` and `length_pm`, gains `weight_pm`.
- `guard::weight(weight_g: i64, k: &Knobs) -> i64`; `clash::carried(weight_g: i64, knobs: &Knobs) -> i64`; `clash::State` becomes `Carried`, `Swinging { own: i64 }` (used as given: no hands, no lever), `Guarding { own: i64 }`; `clash::brings(state, carried: i64, hands, along_pm, knobs)`.
- `clash::blow(weapon parts and palm, grip, attack force, light force, soft, &Meeting, body_speed_mm_s, roll_pm, force_pm, knobs) -> i64` replaces today's `blow` (the exact argument list is the builder's; the sum is call 6's).
- `strike::defence`: the struck item's state by call 6. `Travelling` naming this item, travelling toward, not stopped by a live `clashes` row → `Swinging { own }` from its travel; `Travelling` away, `Swinging` or `SwingingHand` naming it → the carried share, with `swing` still `Some` (so the records after the clash are 3B's); else guard, else carried, as today. The guarding item is `guard::guarding` over weights in grams (call 9). `Defence` keeps its fields.
- `strike::parried_opening` weighs the striking shape row (`arms::weight_in`) through `guard::weight`.
- **Outcome pins (call 12):** each test of the "re-tuned on purpose" list that fails gains `#[ignore = "3D-2: outcome re-tuned, see the marked commit"]` and no other change. Tests of the rule itself (`clash.rs`, `guard.rs`, the synthetic-path tests of `strike.rs:16223-17278` that build their own figures) are rewritten here to the new rule. The report lists every test in each of the two groups.

- [ ] **Step 1: failing tests.** `tuning.rs`: the three knobs are gone, the four are seeded with call 4's bounds, `clash.carried_pm` defaults to 11, the count is 128 at its four pins. `guard.rs`: `a_guards_weight_is_its_grams`, `the_heavier_item_by_weight_guards` (sword + dagger: the sword; sword + mace: the mace; mace + morning star: the morning star; sword + a spear in one hand: the spear; the grams printed), `a_tie_goes_to_the_right_hand` and `gloves_guard_as_one_item` green as they are. `clash.rs`: `a_carried_weapon_brings_a_small_share_of_its_weight`, `two_hands_and_the_lever_apply_to_a_carried_weapon_and_a_guard`, `a_swinging_weapon_brings_its_own_as_given`. `strike.rs`: `a_blow_brings_the_weight_behind_its_meeting_point_times_its_speed` (a synthetic sword path at a known speed onto a carried bar: the figure by hand), `the_charge_is_only_in_the_paths_speed` (the same path with `charge_pm` 0 and 1000 brings the same; the same stroke over three quarters of the time brings a third more), `a_thrust_has_the_weapon_and_the_arm_behind_it`, `two_hands_on_a_thrust_bring_a_second_arm`, `a_weapon_drawn_back_brings_what_a_carried_one_does` (`S`, `H`, and `V` moving away: each equals the carried figure, and each still gets its `clashes` row on `T`), `a_weapon_travelling_toward_the_blow_brings_its_swing`, `a_meeting_brings_the_same_from_either_side` (one synthetic meeting sent as the player's line with the clone's travel and as the clone's line with the player's: the four figures agree within 3 % once the roll is 1000), `a_stopped_swing_counts_as_carried_whatever_its_travel` (ruling R2 kept), `the_bodys_own_speed_is_added_to_the_points`, `an_opened_target_and_a_winded_attacker_scale_the_blow_as_before` (ratios, not figures), `a_parried_attackers_opening_follows_its_weapons_weight`, `a_punch_into_a_carried_sword_has_the_arm_behind_it`. Task 1's `a_line_that_meets_no_weapon_replies_as_before_weights` stays green untouched.
- [ ] **Step 2:** fail. **Step 3:** implement.
- [ ] **Step 4:** `cargo test -p duel` all pass with the set-aside pins ignored; the never-change pins untouched; the four knob-count pins at 128. In the report: the count of tests set aside, by stage, and the count before and after (`passed`, `ignored`).
- [ ] **Step 5:** commit `feat(server): the clash by weight and motion; the thrust factor and the guard estimate removed`.
- **Stop conditions:** Task 1's flesh pin goes red (the change reached flesh); a never-change pin goes red; a test must be changed that is neither on the outcome list nor a test of the rule (report it; do not edit it); the sum needs a number that is neither a row, a knob of call 4 nor the unit of call 5.

### Task 6: Client — the swinging weapon's travel, the guarding hand by weight, the recorded examples

**Files:**
- Modify: `game/client/bout.js` (`weaponState` `:270`, `strikeLine` `:63-108` where it reads `foe.state`), `game/client/cut.js` (`Cut.request`'s tail `:691-703`, its header comment `:649`), `game/client/guard.js` (`heldWeight` `:334`, `hand` `:353`), `game/client/main.js` (`guardKnobs` `:461-463`, `:1110-1111`; `foeSolids` and `foeOfStrike` `:1706-1716`; the callers of `Guard.hand` `:2323`, `:2936`, `:3127`), `game/client/tools/record-pair-lines.mjs` (`GUARD_KNOBS` `:79` goes), tests `bout.test.mjs`, `cut.test.mjs`, `guard.test.mjs`
- Create: `game/client/tools/record-weight-lines.mjs`, `game/client/test/fixtures/weight-lines.json`, `game/client/test/weight-lines.test.mjs`

**Interfaces:**
- `Bout.travel(before, after, dtMs) → { base: [x, y, z], tip: [x, y, z] }`: the velocity of one solid's two ends between two frames, world, mm/s, rounded to integers, each held to ±60 000; `null` when `dtMs` is not positive or either solid is missing.
- `Bout.tracker()` and `Bout.track(state, solids, tMs) → travels[]`: keeps last frame's solids and gives each solid's travel this frame (logic out of `main.js`; `main.js` calls it where it builds `foeSolids`).
- `Bout.weaponState(f, now, holds, travel)`: in the active stage of a swing that is not stopped, and given the swinging item's `travel`, `{ hand, attack, chargePm, travel }` (the hand always named: `swing.hand`, `"right"` for a weapon in two hands); in the windup and the hold, today's value; with no `travel` given, today's value in every stage (so the pinned line tests that pass none do not move).
- `Cut.request` writes a state that has `travel` as `<body> V <0|1> <attack> <charge_pm> <bx> <by> <bz> <tx> <ty> <tz>`; any other state byte for byte as today.
- `Guard.hand(arms, holds, body)`: call 9, by `Weapons.weight` of the held shape row; the fourth argument goes. `Guard.heldWeight(arms, entry)` answers grams. `main.js`'s `guardKnobs` and its two tuning-frame lines go.
- `record-weight-lines.mjs`, modelled on `record-clash-lines.mjs`: both bodies standing still, full wind, posed at 60 a second by the game's own code, the struck weapon's travel from its pose a frame apart as `Bout.track` gives it. Each entry keeps the line, the struck weapon's stage, and which item the browser's contact test met first. Scenes (the clone's weapon is given by the scene, as the 3B recorders do):
  - the player's fully charged spear thrust into the clone's mace heavy, the mace uncharged and half charged (510); and the clone's own line for each of those two meetings (`--clone`, as `clash-lines-clone.json`);
  - the player's dagger light and dagger heavy into the same mace heavy, uncharged and half charged;
  - the player's sword light into the clone's dagger in its windup and into the clone's spear in its windup (the entry is `S`), and into each in its active stage;
  - two equal sword lights; and the clone's own line for that meeting;
  - the player's sword light and sword heavy through the clone's carried sword, and the same two cuts by the player's mace;
  - the clone's sword light into the player's active sword heavy (a heavy struck while it travels).

- [ ] **Step 1: failing tests.** `bout.test.mjs`: `travel_is_the_ends_velocity_in_mm_a_second`, `the_tracker_gives_no_travel_on_its_first_frame`, `an_active_swing_sends_its_travel_and_its_hand`, `a_swing_in_its_windup_or_hold_sends_no_travel`, `a_stopped_or_recovering_swing_is_carried_as_before`, `without_travel_the_state_is_as_before` (literals of today's values for windup, hold, active, a pair). `cut.test.mjs`: `a_state_with_travel_is_written_as_a_v_entry` (the example of call 7, byte for byte), `the_s_h_and_c_entries_are_written_as_before` (today's literal strings, `cut.test.mjs:120-202`, untouched and green). `guard.test.mjs`: `the_browser_and_the_server_pick_the_same_guarding_hand` rewritten to Task 5's table of pairs and grams (this is an outcome pin: its old figures are replaced in this task's commit, and the report quotes old and new), `only_the_guarding_arm_is_raised` green untouched. `weight-lines.test.mjs`: `the_weight_lines_are_current` (recorded afresh equals the file), `every_swinging_scene_carries_travel_and_every_windup_scene_does_not`. Each existing test whose expected tail changes is listed in the report with its old and new string.
- [ ] **Step 2:** fail. **Step 3:** implement; record the fixture.
- [ ] **Step 4:** client suite; the five older currency tests green; `swing-keys.mjs check`. With Task 4 in, on 8098 and a server on 8097's build of the branch: a strike that meets the clone's active swing is accepted (no `error` frame; the line in the network log ends with a `V` entry). With Task 5 in, by keys only, all three views, console clean:
  - (a) `P` (the clone passive), right click at its carried sword from about 1.4 m: the blade rings and goes on; the cut lands a little weaker, as before;
  - (b) `K` and at once right click so the two sword lights meet: both stop;
  - (c) take the dagger in the left hand (`E` + left click at the rack), `L` (the clone's half-charged heavy), and left click into its swing: the stab is stopped;
  - (d) put both items back (`E` + click at the rack for each), take the spear (hold `E`: two hands), hold right click to a full charge and let go into `L`'s swing: the thrust is not stopped;
  - (e) take the sword and the spear (`E` + right click the sword, `E` + left click the spear: the spear in one hand), hold `F`: the spear's arm rises, not the sword's; `K` on it is stopped and pushes;
  - (f) sword and dagger, `F`: the sword rises, as before.
  Report what each did; (b), (c) and (d) are not yet calibrated, so a different outcome is reported, not fixed.
- [ ] **Step 5:** commit `feat(client): a swinging weapon's travel on the strike line; the heavier item by weight guards; the weight examples recorded`.
- **Stop conditions:** an older currency test fails; the two sides disagree on a guarding hand in (e) or (f); the server refuses a line the browser built.

### Task 7: Server — calibrate against the spec's examples

**Files:**
- Modify: `game/src/tuning.rs` (defaults only, of `clash.arm_g`, `clash.drive_pm`, `clash.carried_pm`, `clash.even_pm`, `clash.tip_pm`, `clash.two_hands_pm`, `guard.weight_pm`, `guard.hold_pm`, `guard.drain_per_s`, `guard.glance_pm`, `guard.push_mm`, `parry.open_pm`, and their pins), `game/src/strike.rs` (tests)
- Write (workspace): `.superpowers/sdd/2026-11-15-stage-3d2-materials-and-weight/calibration.md`

No rule changes here, and no seeded weight or part changes (that would be Task 2's format again): only knob defaults.

- [ ] **Step 1: the example tests**, new, each replaying recorded lines at the default knobs and rolls 850, 1000 and 1150, named for the spec's list:
  - `weight_example_a_charged_spear_thrust_is_not_stopped_by_a_mace_heavy` (`weight-lines.json`: against the uncharged and the half-charged mace alike the outcome is `T` or `B`, and the mace's swing gets its `clashes` row; and from the mace's own line the mace does not go through);
  - `weight_example_a_dagger_stab_is_stopped_by_a_mace_heavy` (light and heavy, against both maces: `S`);
  - `weight_example_a_sword_cut_is_not_stopped_by_a_weapon_being_drawn_back` (the dagger and the spear in their windups: `T`, keeping what the same cut keeps through that weapon carried, within 20 per mille);
  - `weight_example_two_equal_sword_cuts_both_stop` (`B`, from either line);
  - `weight_example_a_sword_cut_through_a_carried_sword_loses_little` (`T` keeping at least 700 per mille; `clash-lines.json`'s `sword-light-into-carried-sword` and the new scene);
  - the 3B-2 examples from `guard-lines.json` and `guard-lines-gloves.json`, as new tests beside the set-aside ones and asserting what those assert: `weight_example_a_mace_on_a_sword_guard_pushes_back_and_opens_it` (uncharged: `S` or `B`, a push of 100 to 250 mm, not opened; half charged every 2.5 s: opened on the third to fifth blow), `weight_example_a_dagger_guard_stops_almost_nothing`, `weight_example_a_spear_across_stops_a_lot`, `weight_example_gloves_stop_light_blows` (the mace's light on a glove: `S` or `B`; a sword heavy on a glove: `T`), `weight_example_a_blow_under_a_high_guard_lands`, `weight_example_lights_alone_never_open_a_guard` (the sword light a second for 30 s).
- [ ] **Step 2: measure.** An ignored `measure_weight_examples` prints, per example and roll, the two figures, the outcome, the kept share, the push and on which blow a guard opened. Run it at the starting knobs and record the table in `calibration.md`.
- [ ] **Step 3: tune.** Change defaults, one knob at a time, each change and its table recorded in `calibration.md`. Start with `clash.arm_g` (the spear and the dagger against the mace), then `clash.drive_pm` and `guard.weight_pm` (heavies and lights on a guard), then `guard.hold_pm` and `guard.drain_per_s` (which blow opens it), then `clash.carried_pm` (what a carried sword takes off a cut), then `parry.open_pm` (the sword's opening near 1460 ms in one hand, between the existing least and most). Where the planner expects trouble, from arithmetic and not from a run: the spear needs an arm of about 5 kg or more to match a mace heavy at `drive_pm` 1000 and the dagger tolerates up to about 9; the gloves' example needs a sword heavy to bring more than a mace light where each meets the glove, which weight alone opposes.
- [ ] **Stop condition, from the spec: if no setting gives all of them, stop with the table at the best setting found.** "Best" is the setting that fails the fewest examples, the spec's first five ahead of the 3B-2 six; the report names each example that fails there, by how much, and which knob pulls it against which other example. Do not change the rule, a weight or a recorded line to make one pass. The controller takes the table to the owner.
- [ ] **Step 4:** `cargo test -p duel`; the knob pins updated to the calibrated defaults; Task 1's flesh pin and the never-change pins green.
- [ ] **Step 5:** commit `feat(server): the clash by weight calibrated against the owner's examples`.

### Task 8: Server — one before-and-after table, and the marked commit

**Files:**
- Modify: `game/src/strike.rs` (tests), `game/src/guard.rs` and `game/tests/server.rs` (any figure set aside in Task 5)
- Write (workspace): `.superpowers/sdd/2026-11-15-stage-3d2-materials-and-weight/table.md` (the table for the owner) and `table-lines.md` (every line)

- [ ] **Step 1: the table.** An ignored `print_weight_table` reads `clash-before-3d2.json` and replays every recorded case at the calibrated knobs. `table.md` is one table (call 13): a row per named example, in this order: the spec's five (with the old line and the new line with travel as two rows where both exist), the 3B-1 owner examples and the dagger heavy that used to go through, the six 3B-2 guard examples with their repeated-blow counts, the parry openings by weapon and grip (the README's list at `:187`), 3C's spent guard and spent heavy, 3D-1's pair on its guard and its carried dagger. Columns: the example in words; before (what each side brought, the outcome, the share kept, the push, the blow that opened it); after (the same); one word, "same", "weaker", "stronger" or "changed", and for "changed" one line saying why. Under it, per fixture, a grid of line counts by outcome before and after (none, `T`, `S`, `B`) and the largest change in the share kept. Under that, the weights of call 2 and the guarding hand of each pair. Plain words; no test names in the table.
- [ ] **Step 2: the marked commit.** Take the `#[ignore]` off each test Task 5 set aside and change its expectation to what the table shows: a fingerprint re-recorded by its own printer (`print_no_hand_digests`, `print_one_item_digests`), an asserted range moved, or, where the example is now covered by a `weight_example_*` test of the same meaning, the old test removed and the report saying which replaces it. Touch nothing else. `cargo test -p duel` passes with the ignored count back to what it was before Task 5 plus this build's new printers. Commit, by itself: `retune(unapproved): 3D-2 clash and guard outcomes, pending the owner's table`.
- [ ] **Step 3:** hand `table.md` to the controller. **The controller shows it to the owner and waits.** Approved: the ledger records the owner's words and Task 9 goes on. Turned down: the marked commit is reverted, the controller rules on what to re-tune, and Tasks 7 and 8 run again.
- **Stop conditions:** a case in the table changed that met no weapon before (flesh moved); a never-change pin is among the tests that need a new expectation.

### Task 9: Play at real 60 fps, document

**Files:**
- Modify: `docs/superpowers/specs/2026-11-12-voxel-duel-arena-design.md` (a new section 30, "Materials and weight (stage 3D-2)", after section 29), `README.md` (the tuning list `:166-187`, Messages, the fixture list, Tests `:291`), `docs/HANDOFF.md` (a new section 11)

- [ ] **Step 1: play it** on 8098, real 60 fps, real clock, default knobs, keys and buttons as the README lists them (no positions set through a hook, no item given over the wire except by `N`). Report counts:
  - (a) two minutes against the fighting clone (`P`) with the sword: clashes by outcome, and how many of the player's cuts met its carried sword;
  - (b) the same with the mace (`E` + right click at the rack): how many of the clone's guards (`B` held) a mace light and a mace heavy (`X` held) opened, and on which blow;
  - (c) the player's guard (`F`) with the sword, then the dagger, then the spear in two hands, against ten `K` and ten `L` each: stopped, both, through; pushes; openings;
  - (d) Task 6's recipes (b), (c) and (d) again, ten tries each, now calibrated;
  - (e) a running right click (Shift held) into the clone's `K` swing against the same standing: which wins (call 14);
  - (f) `N` (the clone holds sword and dagger), `B`: which arm it raises; the spear in one hand beside the sword on the player, `F`: which arm.
- [ ] **Stop conditions: stop and report with the evidence, do not tune further or change code.**
  - S1: any never-change pin is red, or a recorded line of an earlier stage changes.
  - S2: in (d), an example that its recorded line passes comes out otherwise in more than three tries of ten.
  - S3: the two sides disagree on a guarding hand, or the server refuses a line the browser built.
  - S4: in (a), the clone's carried sword stops a normal cut from 1.0 to 1.3 m more often than at 7aeb0c0 (`how_often_a_normal_cut_clips_the_carried_sword`, `strike.rs:18020`, gives the figure before).
- [ ] **Step 2: docs.** Section 30 in the style of section 29: what was built; stored data (the parts, the item materials, format 40, schema 14); the calls (this plan's 1 to 15, the ruling on Stop 1, and any made while building); the table as the owner approved it; what play showed; known and left; judge by eye. The judge-by-eye list includes at least: whether each weight on the hint makes sense; whether a heavy still feels heavier than a light against a guard; the dagger against a mace; the spear against a mace; a charge now adding speed only; the spear in one hand guarding in preference to the sword. It answers section 24's open decisions 3 and 4. It says what 3D-3 can read: the materials' yields, `arms::weight_g`, `guard::weight`, the parry decision inside `defence`. README: the knobs removed and added with their real units, `clash.carried_pm`'s new meaning, the `V` entry and the `arms` frame's new members in the wire table, `weight-lines.json` and `clash-before-3d2.json` in the fixture list, the counts. HANDOFF section 11: where the work stands, the counts, the versions, what is open for the owner. Every recipe is tried exactly as written before it is written.
- [ ] **Step 3:** all suites; `swing-keys.mjs check`; if the owner has approved the table, the ledger says so and the commit message of the docs names the approval. Commit `feat: materials and weight; recorded and played`.
