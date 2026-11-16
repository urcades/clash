# Stage 3D-3: shields — implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

## How this plan is run

`docs/HANDOFF.md` section 9 (the owner's instructions of 2026-11-15) replaces the review steps of the sub-skill above:

- **The owner reviews by playing.** The controller refreshes the owner's try-out copy (port 8095) when a task leaves something playable and says what changed and what to try with the real keys. The owner's word merges a piece to `main`; nothing merges without it.
- **One code-only automated review per task** (it reads the diff against the brief and runs focused tests; it does not play). No played review by agents, no big final review.
- **A builder is a fresh agent that reads one task and the Global Constraints.** Each task below names its files, its tests, its values and its commands, and stands alone. A builder runs its builds, tests and servers in the foreground and never ends a turn with one of its own still running.
- **One approval stop:** the owner approves Task 11's before-and-after table before any changed outcome counts as pinned. Until then such changes live in one commit marked `retune(unapproved)` that can be reverted.
- **When the try-out copy may show something new:**
  - after Task 1 (the swing fix; nothing else changes);
  - after Tasks 3 to 9 are all in (shields whole, not yet calibrated: say so). **This refresh moves the owner's stored arena aside**: Task 3 bumps the stored format, so the server renames the old store to `<store>.v40-<time>` and starts a fresh one (`schema::open_store`). Tuning overrides the owner had set stay in the old store. Say so when refreshing;
  - after Task 10 (calibrated) and after Task 12.
  - **Never between Task 3 and Task 9.** With the server's shields in and the browser's not, the clone holds an item the page cannot draw or meet; with only part of the browser in, the two sides disagree on what a blow meets.

**Goal:** Two shields, a round wooden one and an iron-faced kite, held in either hand as plates: carried at the side, raised with `F` while the other hand's weapon stays ready, stopping what their weight and material stop, struck around, and used to shove. The parry window becomes a property of the held item (the round shield 400 ms, a sword 240). Before that, one fix carried over from 3D-2's play: a swing ends in the browser when the server has emptied its hand.

**Architecture:** A shield is a weapon row with a `plate` (a convex outline, a thickness, where the palm holds it, its face material) and a `parry_ms`. The server places the plate from the hand bone of the pose a strike line already carries and meets a blade against it as a flat solid; the outcome rule is 3B's with the shield's real weight (3D-2). Every held shield guards; with none, the heavier item guards as now. A strike lowers the striker's guard only when the striking item is a guarding one, and the stored `clashes` row says which hand's swing it stopped, so a guard on the other arm stays up. The face material's stored yields (3D-2) decide whether an edge bites and a point punches through. The browser draws, places and meets the same plate with the same arithmetic.

**Tech Stack:** Rust (crate `duel`, fold3 at `.reference/fold3`), plain JS client (WebGL2, no libraries, no build), `cargo test -p duel`, `node --test game/client/test/`, `node game/client/tools/swing-keys.mjs check`.

**Spec:** `docs/superpowers/specs/2026-11-15-stage-3d-per-hand-and-shields-design.md`, section 7, and what sections 2, 3, 4 ("The server"), 9, 10, 12, 13 ("3D-3"), 14, 15 and 16 say about shields. It wins over this plan where they disagree; report the disagreement. Section 8 (sheathing, 3D-4) is not built here: no stowed place, no `Q` with both hands full, no back or hip.

**Checked against:** commit **9f7ade9** (branch `stage-3d` = `main`: 3B, 3C, 3D-1 and 3D-2 merged; 3D-2 on the owner's word of 2026-11-16). Every file:line below is from that commit.

**Required reading for every task:** this plan's Global Constraints; the spec's section 7; `docs/HANDOFF.md` sections 9 to 11; the master design `docs/superpowers/specs/2026-11-12-voxel-duel-arena-design.md` sections 29 (two hands) and 30 (materials and weight, its "For 3D-3" paragraph). This build's ledger and reports go in `.superpowers/sdd/2026-11-16-stage-3d3-shields/`.

## Facts at 9f7ade9

- **Suites.** `node --test game/client/test/`: 1050 pass (run for this plan). `node game/client/tools/swing-keys.mjs check`: "all keyed swings pass" (run for this plan). `cargo test -p duel`: lib 704 passed + 28 ignored, `tests/server.rs` 74, as HANDOFF section 11 records them; **the planner did not re-run the Rust suite**: Task 2 does, and reports the counts it finds.
- **Versions.** `FORMAT_VERSION` 40 (`game/src/schema.rs:738`, pin `game/src/arms.rs:1169`), `SCHEMA_VERSION` 14 (`schema.rs:732`, pin `arms.rs:1176`).
- **Tuning.** 128 knobs. Count pins: `game/src/tuning.rs:344`, `:532`, `:551`, `:616`, `game/tests/server.rs:976`.
- **`page.rs` `FILES`:** 31 (`game/src/page.rs:6`). This plan adds no client module.
- **A held item on the server** is a segment: `wield::Solid { base, tip, zones, hands }` (`wield.rs:87`), placed by `wield::solids` (`:96`) from the hand bone along the grip direction (`blade`, `:213`); `clash::meeting` (`clash.rs:329`) sweeps the attacker's blade against it and answers a `Meeting` (`:129`). `strike::first_weapon_met` (`strike.rs:2596`) takes the earliest meeting over every held item of every posed target; `strike::defence` (`:2359`) decides what the met item brings.
- **The guard** is one `guards` row per body (`schema::Guard`, `schema.rs:365`). The guarding item is derived: `guard::guarding` (`guard.rs:86`, the heaviest in grams, the right on a tie) through `strike::guards_with` (`strike.rs:2543`). A guard does not count while its body has a live `clashes` row or the line's tail names the body swinging (`strike.rs:2437-2445`); an accepted strike lowers its attacker's guard (`strike.rs:2236-2251`); `guard::change` refuses a raise while the body is recovering (`guard.rs:272`).
- **`clashes`** is `Table<BodyId, u64>` (`schema.rs:433`): until when the body's own strikes are refused `clashed` (`strike.rs:1690`). Written at `strike.rs:2218-2227`.
- **The parry** is decided inside `defence` (`strike.rs:2531`: `parry::timed(&g, at, pk)`, `parry.rs:79`) with the one knob `parry.window_ms` (240 000).
- **The gloves' pair rule is row-based, on both sides:** the server's `rack::is_worn` (`rack.rs:28`: a soft zone) makes one item of the two worn entries (`guard::same_item`, `guard.rs:96`); the browser's `Weapons.wornPair` (`weapons.js:425`: `hands` ≥ 2 and a soft zone) doubles the hint's weight. A shield row has `hands` 1 and no soft zone, so neither rule touches it; Tasks 3 and 7 pin that with a test each.
- **Item materials** (`item_materials`, seeded `arms.rs:65`): steel 7850 / 400 / 600 / 300 / 500 / 50, iron 7700 / 320 / 480 / 240 / 420 / 60, wood 700 / 60 / 95 / 45 / 85 / 300 (density, `shear_y`, `shear_f`, `impact_y`, `impact_f`, `absorb_pm`). Only `density` is read so far.
- **Spawn:** `bodies::SPAWN_HOLDS` (`bodies.rs:26`: each body its sword in the right hand), `SPAWN_ITEMS` (`:31`, seven items; rack places 1 to 5 filled, 0 the player's sword's home), `RACK_PLACES` 6 (`schema.rs:267`). The browser's copies: `main.js:679`, `rack.js:23` (`COUNT`), `rack.js:41` (`SPAWN`).
- **Keys** (README Controls): left click or `Z` the left hand, right click or `G` the right, `X` held makes it heavy, `F` guard (a fresh press parries), `C` crouch, `E` + click takes or puts down, `Q` grip, `N` the clone's loadout (today: its dagger on and off, `main.js:2004`), `K` and `L` the clone's swings, `B` the clone guards, `P`, `H`, `T`, `R`, `V`.
- **The carried-over fault** (master design section 30, "A strike refused after its hand was lost"): `main.js`'s `loseSwing` (`:1600-1608`) decides whether a running swing still has its item by reading `holds` and `f.grasp` **as shown**. Both are held back while a cut that strikes that body runs, to be shown with the cut's reveal: `Clone.holdsArrive` keeps the server's frame in `holdsWait.waiting` (`clone.js:205`, `main.js:969`), and `Bout.keepCaps` keeps the caps line in `waiting.caps` (`main.js:997`). So when the clone's blow empties the player's hand, the browser already has the server's word but the swing in flight does not read it, and sends its line (`strike: hand 0 does not hold the dagger`, `strike: body 1 cannot grasp fist`). A put-down or a swap is shown at once and already ends the swing; Task 1 pins that too.

### Every pinned fixture, and what this build does to it

No fixture below is re-recorded. Each still parses and still meets what it met, because no recorded scene holds a shield and the tests that replay them arrange a clone without one.

| Fixture | In this build |
|---|---|
| `game/tests/fixtures/clash-before-3d2.json` | **byte-identical**; sha256 1717badad3ad28a77545fc67c91444014028743cd5040e54df80fffcd3f95752 (Task 2 and Task 11 check it) |
| `game/tests/fixtures/blades.json`, `poses.json`; `game/client/test/fixtures/sword-paths.json`, `sword-contact.json`, `one-handed-poses.json`, `two-handed-spear-poses.json`, `clone.bin` | never change |
| `player-strike-lines.json`, `clash-lines.json`, `clash-lines-clone.json`, `guard-lines.json`, `guard-lines-gloves.json`, `parry-lines.json`, `wind-lines.json`, `pair-lines.json`, `weight-lines.json` | input, currency tests and outcomes unchanged |
| new: `game/tests/fixtures/replies-before-3d3.json` | created by Task 2 from 9f7ade9, pinned from then on |
| new: `game/client/test/fixtures/shield-lines.json` | created by Task 10, pinned from then on, with a currency test |

## Global Constraints

- 3D-2 is merged to `main`. Work on `stage-3d`; never push (there is no remote); never touch `main`.
- **Never touch** ports 8090, 8095 or 8096, or the repo's `data/`. Builders use **8097** (the server writer) and **8098** (the client writer), each with a scratch data folder and its own `CARGO_TARGET_DIR`. Stop a server by its pid, never `pkill`. Never modify `.reference/fold3` or `../fold3`. Never delete a path this run did not create.
- **Never wait idle on your own background run.** Run builds, tests and servers in the foreground and stop them before the turn ends. `cargo test -p duel` (the lib suite) takes up to about ten minutes: give it that time in the foreground.
- **The commands**, after every task: `cargo test -p duel`; `node --test game/client/test/`; `node game/client/tools/swing-keys.mjs check` ("all keyed swings pass").
- **A blow that meets no weapon and no shield gives exactly the reply it gives at 9f7ade9.** Task 2 records every recorded case's reply from 9f7ade9; the rule from 3D-1 holds: a test that says "unchanged" compares against literals recorded from the code before this stage, never new code against itself.
- **Every recorded strike line stays valid as input**; every currency test stays green; no fixture is re-recorded. If one fails, stop and report.
- **Outcome pins are never edited quietly.** An existing test that pins what a blow does (a reply, a figure, a fingerprint) and no longer holds gains one line, `#[ignore = "3D-3: outcome changed, see the marked commit"]`, in the task that broke it, and nothing else in it changes; the builder reports it. Its expectation changes only in Task 11's one commit, titled `retune(unapproved): …`, after which the owner approves the table. Structural pins that this plan changes by name (the knob count, the two versions, the number of rack places, weapons, attacks and spawned items, the `rack` frame's length) change in the task that says so.
- **Format 40 → 41 and schema 14 → 15, both in Task 3 and nowhere else.** Knobs 128 → 130 in Task 5 and 130 → 132 in Task 6, nowhere else. A task that finds it needs another stored change or knob stops and reports.
- **A solid is never larger than the thing drawn.** The plate's solid is its outline and its thickness, on both sides, and the browser's contact test and the server's meeting agree on it.
- **Nothing asks an item for its name.** A shield is a row with a plate; its parry window is the row's `parry_ms`; its material is its plate's `face`. No code path compares a weapon id against `"round-shield"` or `"kite-shield"` except seed data, the clone's test loadouts and tests.
- **One rule for both bodies on the server;** no player/clone branch. An honest browser is assumed, as in 3B.
- Weight is derived from parts and materials every time, never stored or typed (3D-2).
- Server: no floats stored (measured distances may be f64 while measured; what is stored or sent is integers); views cannot read tuning or the clock; one transaction per strike, take and put-down.
- Client: no libraries, no build step. Logic goes in loadable modules with tests; `main.js` is wiring only. After any `main.js` change the client suite passes (it has the parse test) and the page loads in a browser with no console errors.
- Poses stay inside the joints' limits; a raised shield does not pass through its bearer. Pose tables are code. No limit in `swing-keys.mjs` changes for an existing swing.
- New numbers are tuning values or data rows, not constants in code.
- **One writer per file at a time.** The server writer has Tasks 2, 3, 4, 5, 6 in that order. The client writer has Tasks 1, 7, 8, 9 in that order; Task 1 may run beside Task 2, and Tasks 7 to 9 beside Tasks 4 to 6 once Task 3 is committed (the browser's rows come from the tools' copy, so its tests do not need the server). Task 10 needs Tasks 6 and 9 and runs alone, as do Tasks 11 and 12.
- Play is judged at real 60 frames a second on the real clock, with the keys named.
- Commit trailer: `Co-Authored-By: <your model name> <noreply@anthropic.com>`. One commit per task, with the message the task gives.

## Review Focus

Inputs the spec implies and a person will meet. Each has its test in the task that owns the code.

- **The shield arm is cut or the shield is dropped while `F` is held.** The guard falls to what is left: the weapon in the other hand guards, as with no shield. → Task 5 `a_lost_shield_leaves_the_weapon_guarding`; Task 8 `the_guard_moves_to_the_weapon_when_the_shield_is_gone`.
- **Both hands hold a shield** (the round and the kite can both be taken). Both guard, on the body's one load; a blow is judged against the one it meets. → Task 5 `two_shields_both_guard_on_one_load`.
- **A blow from behind or from inside.** A plate has two faces: a blade that comes from the bearer's side meets the back of it, and a path that starts already touching meets it at once. Neither panics or passes through. → Task 4 `a_blade_from_behind_meets_the_back_of_the_plate`, `a_path_that_starts_touching_meets_at_once`.
- **A row with no plate, or a broken one** (an older server's `arms` frame; an outline of fewer than three points or no area). It is an ordinary item: no plate solid, no error. → Task 4 `an_outline_without_area_is_no_plate`; Task 7 `a_row_without_a_plate_is_as_before`.
- **`R`, a death and a reconnect with the new spawn.** The clone has its shield again, the round shield's rack place is empty, and the browser's own start agrees with the server's before the first frame. → Task 3 `nine_items_after_spawn_and_after_reset`; Task 7 `the_browsers_start_is_the_servers_spawn`.

---

### Task 1: Client — a swing ends when the server has emptied its hand

**Files:**
- Modify: `game/client/bout.js` (beside `losesSwing`, `:395`, and its export list `:925`), `game/client/mortal.js` (`quietRefusal`, `:44`), `game/client/main.js` (`loseSwing`, `:1600-1608`, only)
- Test: `game/client/test/bout.test.mjs` (beside `the_clone_loses_its_swing_with_its_hand`, `:588`), `game/client/test/mortal.test.mjs`

**Interfaces:**
- Produces: `Bout.heardHolds(gate) → Map | null`: what the server last said is held, whether or not it is shown yet: `gate.waiting` when a frame waits behind a cut's reveal, else `gate.shown` (`gate` is `Clone.holdsGate`'s record).
- Produces: `Bout.heardGrasp(held, body, grasp) → { left, right }`: from the caps line kept for `body` in `held.caps` (`Bout.held`'s record; bit 0 the left hand's grasp, bit 1 the right's) when one waits, else `grasp` as given.
- Changes: `Bout.losesSwing(f, held, sent, now, grasp = f.grasp)`: the fifth argument is the grasp it judges by.

- [ ] **Step 1: write the failing tests.** In `bout.test.mjs`, with the file's own helpers (`holdsOf`, `cloneSwinging`, `ARMS`):
  - `heard_holds_are_the_servers_last_word`: `g = Clone.holdsGate(shown)` where body 1 holds the dagger in hand 0 and the sword in hand 1; `Clone.holdsArrive(g, next, true, new Set([1]))` with `next` lacking `"1:0"`. Then `g.shown.has("1:0")` is true (still drawn) and `Bout.heardHolds(g).has("1:0")` is false. With nothing waiting, `Bout.heardHolds(g) === g.shown`.
  - `heard_grasp_reads_the_kept_caps`: `h = Bout.held()`; `Bout.keepCaps(h, 1, { caps: 0b111110 })`; `Bout.heardGrasp(h, 1, { left: true, right: true })` is `{ left: false, right: true }`; for body 2 (nothing kept) it is the object given.
  - `a_stab_in_flight_ends_when_the_server_has_emptied_its_hand`: a fighter whose left hand's dagger light is in its windup and again in its active stage, unsent. With `held = Weapons.swingFor(ARMS, Bout.heardHolds(g), 1, "light", "left")` (the bare fist's row now), `Bout.losesSwing(f, held, false, t)` is true at both moments. With `held` from `g.shown` it is false (the fault as it was, kept in the test as the reason). With `sent` true it is false (a sent strike finishes).
  - `a_swing_ends_when_the_server_says_its_hand_cannot_grasp`: both hands still holding, `Bout.losesSwing(f, held, false, t, Bout.heardGrasp(h, 1, f.grasp))` is true once the kept caps clear bit 0, false before.
  - `a_put_down_or_a_swap_ends_the_swing_at_once`: no cut running, `Clone.holdsArrive(g, next, false)` with the hand emptied, and with the hand holding the mace instead: `losesSwing` true for both (shown and heard are the same map).
  - In `mortal.test.mjs`, `a_strike_for_an_emptied_hand_is_refused_quietly`: `Mortal.quietRefusal` is true for `"strike: hand 0 does not hold the dagger"` and `"strike: hand 1 is not empty"`, and still false for `"strike: too soon"`.
- [ ] **Step 2: run them and see them fail.** `node --test game/client/test/bout.test.mjs game/client/test/mortal.test.mjs`. Expected: fail, `Bout.heardHolds is not a function`.
- [ ] **Step 3: implement.** The two functions and the fifth argument in `bout.js`; `quietRefusal`'s pattern gains `hand \d (does not hold |is not empty)`; in `main.js`, `loseSwing` reads what is held from `Bout.heardHolds(holdsWait)` (every read inside it, the gloves' `wears` test included) and passes `Bout.heardGrasp(waiting, f.id, f.grasp)` to `Bout.losesSwing`. Nothing else in `main.js` changes: what is drawn still waits for the reveal. (A press for a hand the server has emptied may still begin a swing from the shown hands; it is dropped on the next frame, before its active stage, so no line is sent.)
- [ ] **Step 4: run everything.** `node --test game/client/test/` (1050 + the new tests, 0 fail); `node game/client/tools/swing-keys.mjs check`. Then by play on 8098 against a server on 8097 (scratch data, a build of the branch): take the dagger in the left hand (`E` + left click at the rack), `P` (the clone fights), stand at about 1 m and left click as the clone swings, twenty times or until the left arm is lost. Report the count of `strike: hand …` and `strike: body 1 cannot grasp …` refusals in the console (expected 0; any that remain are the true race, a line already on the wire, and must be quiet).
- [ ] **Step 5: commit.** `fix(client): a swing ends when the server has emptied its hand, before the drop is shown`
- **Stop condition:** a refusal still appears for a line sent **after** the browser received the frame that emptied the hand (log the frame times). Stop and report.

### Task 2: Server — record the before (tests only)

**Files:**
- Modify: `game/src/strike.rs` (tests only: beside `recorded_cases`, `:23198`, and `a_line_that_meets_no_weapon_replies_as_before_weights`, `:23455`)
- Create: `game/tests/fixtures/replies-before-3d3.json`

**Interfaces:**
- Consumes: the test helper `recorded_cases()` (3D-2 Task 1: every recorded line of every fixture, each with the arena its replay builds, at rolls 850, 1000 and 1150). If it does not already cover `weight-lines.json`, add those 19 entries to it the way the others are added.
- Produces: `replies-before-3d3.json`: `{ "<fixture>|<key>|<roll>": "<the reply's fingerprint, its strike id zeroed>" }`, one entry per case, written by an ignored test `print_replies_before_shields` and committed as printed. The fingerprint is the one `print_no_weapon_digests` uses.
- Produces: the test `every_recorded_case_replies_as_before_shields`: every case's fingerprint equals the file's. It is green after every later task; a case that changes is an outcome change (Global Constraints).

- [ ] **Step 1:** run `cargo test -p duel` on the untouched tree and record the counts (lib passed and ignored, `tests/server.rs`) in the report: they replace the planner's quoted figures.
- [ ] **Step 2:** write the printer and the test; run the printer twice and compare the two files byte for byte.
- [ ] **Step 3:** `shasum -a 256 game/tests/fixtures/clash-before-3d2.json` prints `1717badad3ad28a77545fc67c91444014028743cd5040e54df80fffcd3f95752`. Run `cargo test -p duel`: all pass.
- [ ] **Step 4: commit.** `test(server): every recorded reply before shields, recorded`
- **Stop condition:** a case's reply differs between two runs of the untouched code. Stop and report.

### Task 3: Server — shields as data (no change to any blow yet)

**Files:**
- Modify: `game/src/schema.rs` (`Weapon` `:234`, a new `Plate` beside `Part` `:188`, a new `Stopped` beside `Guard` `:365`, `clashes` `:433`, `RACK_PLACES` `:267`, the two versions `:732`, `:738`), `game/src/arms.rs` (`ATTACKS` `:122`, `weapons()` `:227`, `arms_json` `:488`, the pins `:1169`, `:1176`, and the test `parts_cover_the_weapon_and_do_not_overlap`, which gains the two shields in its list of rows whose parts overlap on purpose, beside the gloves), `game/src/bodies.rs` (`SPAWN_HOLDS` `:26`, `SPAWN_ITEMS` `:31`, `reset`, its spawn tests), `game/src/strike.rs` (the reads and writes of `clashes`, `:1690`, `:2218-2227`, `:2386`; test helpers), `game/src/guard.rs` (`:272`, tests `:672`, `:883`), `game/src/session.rs` and `game/src/wire.rs` (the `rack` frame, `:270`), every `Weapon { … }` literal in tests, `game/tests/server.rs`

**Interfaces:**
- Produces: `schema::Plate { outline: Vec<[i32; 2]>, half_thickness_mm: i32, hold: [i32; 2], face: String }`. `outline` is a convex polygon, counter-clockwise, in mm in the plate's own plane, each point (across, along): "along" runs the way the row's base → tip runs, "across" toward the bearer's elbow. `hold` is where the palm holds it, in the same coordinates. `face` is a key of `item_materials`: what a blow meets first.
- Produces: `Weapon` gains `plate` (none or one `Plate`; `Option<Plate>` if fold3's `Codec` derives it, else a `Vec<Plate>` of at most one) and `parry_ms: i32` (the item's own parry window in whole ms; 0 means the knob `parry.window_ms`). The accessor every later task uses: `Weapon::plate(&self) -> Option<&Plate>`. Every existing row has no plate and `parry_ms` 0.
- Produces: `schema::Stopped { until_ms: u64, hand: u8 }` and `clashes: Table<BodyId, Stopped>`. `hand`: 0 the left hand's item, 1 the right's, 2 the whole body. **In this task every write uses 2 and every read uses only `until_ms`,** so nothing resolves differently; Task 5 gives the hand its meaning.
- Produces: `RACK_PLACES` 8; the `rack` frame has eight lines.
- **The two rows** (`weapons()` goes from 8 rows to 10). A plate row's base is the low end of its outline and its tip the high end, so `length_mm` is the outline's extent along, and its parts and its one zone are measured from that base like any row's:

  | row | `grip_mm`, `length_mm`, `hands`, `speed_pm` | zone | parts (from..to, width × thickness, material: grams) | weight | plate | `parry_ms` |
  |---|---|---|---|---|---|---|
  | `round-shield` | 0, 600, 1, 150 | 0..600 blunt, half thickness 7, contact area 1900 | board 0..600, 459 × 15 wood: 2891 | 2891 g | outline below, half thickness 7, hold [−110, 0], face `wood` | 400 |
  | `kite-shield` | 0, 1100, 1, 100 | 0..1100 blunt, half thickness 5, contact area 1900 | board 0..1100, 402 × 10 wood: 3095; face 0..1100, 295 × 1 iron: 2498 | 5593 g | outline below, half thickness 5, hold [−110, 0], face `iron` | 0 |

  - Round outline, a 16-sided figure inside a 300 mm circle (each corner rounded toward the centre, so it is never larger than the 0.6 m disc drawn): (300, 0), (277, 114), (212, 212), (114, 277), (0, 300), (−114, 277), (−212, 212), (−277, 114), (−300, 0), (−277, −114), (−212, −212), (−114, −277), (0, −300), (114, −277), (212, −212), (277, −114).
  - Kite outline, 1.1 m tall and 0.6 m wide, point down: (0, −700), (220, −250), (300, 150), (240, 400), (−240, 400), (−300, 150), (−220, −250). Area 442 000 mm².
  - A part's width is the outline's area over its length (the rectangle of the same area, as 3D-2's parts are); the kite's iron face is a 0.73 mm sheet over that width, written as 295 × 1.
- **Four attack rows** (`ATTACKS` goes from 22 to 26; force, windup, active, recover; starting points): `round-shield` `light` (110, 160, 140, 300) and `heavy` (200, 300, 160, 420); `kite-shield` `light` (150, 220, 160, 380) and `heavy` (240, 380, 180, 520).
- **Spawn:** `SPAWN_ITEMS` gains `(8, "round-shield", 6, Held { body: CLONE, hand: LEFT })` and `(9, "kite-shield", 7, Rack(7))`; `SPAWN_HOLDS` gains `((CLONE, LEFT), 8)`. The round shield's home is rack place 6, empty at spawn, as the player's sword's is place 0.
- Produces: `bodies::put_back_clone_shield(db: &Db<Arena>) -> fold3::Result<()>`: item 8 to `Rack(6)` and the clone's left hand emptied, in one transaction (what `put 2 0 home` does). **Every existing test helper that calls `ensure_spawned`** (`strike.rs:3920`, `:5465`, `:5736`, `:7394`, `:7496`, `:7623`, `:14804`; the helpers of `guard.rs`, `parry.rs`, `caps.rs`, `pose.rs`, `rack.rs`, `sever.rs`, `wield.rs`, `paint.rs`, `schema.rs`; `tests/server.rs:22`) calls it straight after, so every existing test and every recorded line keeps a clone with its sword alone (spec section 9). The tests of spawn itself in `bodies.rs` do not: they assert the new spawn.
- **The `arms` frame** gains in each weapon `"parry_ms"` and, for a row with a plate, `"plate": { "outline": [[x, y], …], "half_thickness_mm", "hold": [x, y], "face" }`. Nothing already in the frame moves.

- [ ] **Step 1: write the failing tests.** `arms.rs`: `the_two_shields_are_seeded` (the table above, every figure), `the_shields_weigh_what_their_parts_weigh` (2891 and 5593; the kite's board 3095 and face 2498), `a_plates_outline_is_convex_and_counter_clockwise` (both), `a_plates_length_is_its_outlines_extent` (600 and 1100, and the base is the outline's low end), `a_plates_parts_are_its_outlines_area` (each board's `(to − from) × width` within 2 % of the outline's area), `a_plates_face_is_a_seeded_material`, `only_the_round_shield_names_a_parry_window` (400; every other row 0), `a_shield_is_not_worn` (`rack::is_worn` false for both: the gloves' pair rule does not take them), `the_arms_frame_carries_the_plate_and_the_parry_window`, `the_shields_have_a_light_and_a_heavy`, `format_version_was_bumped` (41), `schema_version_was_bumped` (15). `bodies.rs`: `nine_items_after_spawn_and_after_reset` (replacing `seven_items_…`: the clone holds item 8 in its left hand, place 6 is empty, place 7 holds the kite; `reset` restores it after items are moved), `put_back_clone_shield_leaves_the_sword_alone`. `rack.rs`: `a_shield_is_taken_and_given_up_like_any_one_handed_item` (into either named hand; beside the sword; the gloves give both up; the spear beside it is held one-handed; `grip` on it is refused as for the dagger). `wire.rs` and `tests/server.rs`: the `rack` frame has eight lines, the last `7 9 kite-shield`. `strike.rs`: `a_stopped_row_reads_as_before` (a `Stopped { until_ms, hand: 2 }` refuses and expires as the bare number did).
- [ ] **Step 2: run them and see them fail.**
- [ ] **Step 3: implement.**
- [ ] **Step 4: run everything.** `cargo test -p duel`: all pass; `every_recorded_case_replies_as_before_shields` green untouched. Server on 8097 with a scratch data folder: the `arms` frame carries the two rows, the `holds` frame `2 0 8 round-shield`; stopped by pid.
- [ ] **Step 5: commit.** `feat(server): the round and kite shields as rows with a plate and a parry window; eight rack places; format 41, schema 15`
- **Stop conditions:** a seeded weight cannot be made to match with integer arithmetic as stated (report the figure; do not bend a part to fit); a recorded case's reply changes (a helper missed `put_back_clone_shield`: find it, do not ignore the test).

### Task 4: Server — the plate as a solid, and what a blade meets

**Files:**
- Modify: `game/src/wield.rs` (`Solid` `:87`, `solids` `:96`, `palm_mm` `:207`, `blade` `:213`), `game/src/clash.rs` (`meeting` `:329`, beside `touch` `:294`), `game/src/strike.rs` (`first_weapon_met` `:2596` only if `meeting`'s signature needs it; the two `soft:` lines `:2475`, `:2525`)

**Interfaces:**
- Consumes: `Weapon::plate()`, the two rows (Task 3).
- **Where a plate is, from the pose.** In the hand bone's frame, with `g` the grip direction `blade` already uses (the hand's +z tilted 15° toward +y), `e` the hand's +y made square to `g` (toward the elbow), and `n` their cross product turned to point out of the back of the hand (the hand's +x for the right hand, −x for the left): the outline point (across `a`, along `l`) is at `palm + (a − hold.across) × e + (l − hold.along) × g + PLATE_OFF_MM × n`. `PLATE_OFF_MM` is a new constant in `wield.rs` beside `PALM`, 30 (the back of the hand to the plate's middle plane), a pose figure and so code. The row's base and tip are the points (0, low end) and (0, high end): a plate row's `Solid.base` and `Solid.tip` are those, its zone runs between them as any row's, and `palm_mm` for a plate row is `hold.along − low end` (300 for the round shield, 700 for the kite).
- Produces: `wield::Solid` gains `plate: Option<PlateAt>`, `PlateAt { corners: Vec<[i32; 3]>, half_mm: i32 }`: the outline's corners in the world, whole mm, on the plate's middle plane, in the outline's order. `None` for a row with no plate, and for an outline of fewer than three points or no area.
- Produces: `clash::meeting` meets a solid that has a plate **as the plate only** (its segment is the shield's own striking line, used when the shield is the attacker, never as a second struck solid). A blade zone touches the plate when the distance between the zone's segment and the polygon is at most the zone's half thickness plus `half_mm`. The fine step uses `half_mm` as the plate's thinnest. For a plate meeting: `along_pm` is 0 (a plate is held at its middle: no lever), `across_pm` is |cos| × 1000 of the angle between the blade's travel and the plate's normal (1000 straight into the face, 0 sliding along it, 1000 when the blade did not move); every other `Meeting` field as for a segment.
- **The distance from a segment P0–P1 to a convex polygon** (the algorithm both sides implement; Task 7 ports it):
  1. `n` is the polygon's unit normal; `d0`, `d1` the signed distances of P0 and P1 from its plane.
  2. If `d0` and `d1` have different signs or one is zero, and the point where the segment crosses the plane is inside the polygon (on the inner side of every edge), the distance is 0 at that point.
  3. Otherwise it is the least of: |`d0`| if P0's foot on the plane is inside the polygon, the same for P1, and the segment-to-segment distance (`closest`, `clash.rs:232`) from P0–P1 to each edge.
  The answer also gives where along the blade (for `blade_pm` and the speed).
- Changes: in `strike.rs` the two `Wielded { soft: … }` values become "has a soft zone **or a plate**": a shield has the whole of itself and the arm behind it, as a fist has (`clash::in_line`). Nothing else in the sum changes.

- [ ] **Step 1: write the failing tests.** `wield.rs`: `a_plate_is_placed_from_the_hand` (a standing pose: the corners' count, all within 1 mm of one plane, the corner spread equal to the outline's within 2 mm, the plate's middle `PLATE_OFF_MM` from the palm along `n`), `the_left_hands_plate_is_the_rights_mirrored`, `a_plate_rows_base_and_tip_are_its_outlines_ends`, `a_plates_palm_is_where_it_is_held` (300, 700), `an_outline_without_area_is_no_plate` (two points; three in a line), `a_row_without_a_plate_is_placed_as_before` (the sword's solid equals its literal at 9f7ade9). `clash.rs`: `a_blade_through_the_face_meets_it` (a tip moving along the normal through the middle: met where the tip is `half_mm` + the blade's half thickness from the plane, `across_pm` 1000, `along_pm` 0), `a_blade_past_the_rim_misses` (the same stroke 10 mm outside the nearest edge plus both half thicknesses: `None`; 10 mm inside: met), `a_blade_sliding_along_the_face_meets_it_glancing` (`across_pm` under 100), `a_blade_from_behind_meets_the_back_of_the_plate`, `a_path_that_starts_touching_meets_at_once` (sample 0, `sample_pm` 0), `the_plate_is_never_larger_than_its_outline` (2000 random segments: any that is further than both half thicknesses from the exact polygon is not met; any that crosses its interior is), `a_thin_blade_cannot_pass_a_thin_plate_unseen` (a 2 mm blade at 40 m/s through the kite, three samples: met), `a_segment_solid_meets_as_before` (literals from 9f7ade9 for two existing `meeting` cases). `strike.rs`: `a_blow_on_a_hanging_shield_meets_a_carried_item` (the clone with its shield, no guard: a clash, what a carried 2891 g brings by `clash::carried`, no lever), `flesh_before_the_plate_is_cut_first` (a blow that reaches the forearm from the bearer's side before the plate cuts it at full force), `fingers_past_the_rim_are_struck` (a blow at the hand's knuckles outside the outline meets flesh, not the plate).
- [ ] **Step 2: run them and see them fail.**
- [ ] **Step 3: implement.**
- [ ] **Step 4: run everything.** `cargo test -p duel`; `every_recorded_case_replies_as_before_shields` green untouched.
- [ ] **Step 5: commit.** `feat(server): a shield's plate placed from the hand and met as a flat solid`
- **Stop conditions:** the plate as placed faces the palm side or lies across the forearm instead of along it in the standing pose (print the normal and the two axes against the forearm's direction; report, do not flip signs to fit a test); a recorded case's reply changes.

### Task 5: Server — which item guards, per hand; the rise by weight; the parry window of the item

**Files:**
- Modify: `game/src/guard.rs` (`Knobs` `:38`, `guarding` `:86`, `risen_pm` `:103`, `change` `:227`), `game/src/parry.rs` (`timed` `:79`), `game/src/strike.rs` (`defence` `:2359-2540`, `guards_with` `:2543`, the `clashes` writes `:2218-2227`, the striker's guard `:2236-2251`), `game/src/tuning.rs` (the guard block `:174-180`; the count pins `:344`, `:532`, `:551`, `:616`), `game/tests/server.rs` (`:976`)

**Interfaces:**
- Consumes: `Weapon::plate()`, `Weapon::parry_ms`, `Stopped` (Task 3); the plate meeting (Task 4).
- Produces: `guard::guarders(held: &[(Holding, i64)]) -> Vec<usize>`: every entry whose row has a plate; when none has, the one `guard::guarding` picks (3D-2's rule, unchanged: the heaviest in grams, the right on a tie, the gloves one item). `strike::guards_with` uses it. The gloves cannot be held beside a shield (taking them gives up both hands), so the two rules never meet.
- **A guard counts for the met item** when it is a guarder, the row is raised, the body is not opened, is alive and conscious, **and that item is neither swinging nor stopped**: the tail names it swinging (`S`: every item the body holds; `H` or `V`: the item its hand holds, as `names_it` has it), or a live `clashes` row is about it (`hand` 2, or the hand that holds it). A swing or a stopped swing of the **other** hand no longer takes the guard down. One load per body, as now: with two shields both add to the one row.
- **The `clashes` row's hand:** the attacker's own row (`mine`) carries the striking hand (2 for a weapon in two hands, the gloves, or a strike that names no hand while the body holds one item); the defender's row (`until`) carries the hand of the met item (2 in two hands or worn). The refusal `clashed` stays per body: one swing at a time per body (spec section 4).
- **A strike lowers its attacker's guard only when the striking item is one of the attacker's guarders.** A sword thrown from behind one's own raised shield leaves the `guards` row raised, its `since_ms`, `fresh` and load untouched.
- `guard::change` refuses a raise as `recovering` only when every guarder is the item a live `clashes` row is about.
- **Knobs 128 → 130:** `guard.raise_g` (3000, 0 to 50 000): the weight in grams at or under which a guard rises in `guard.raise_ms`; heavier, the rise takes `raise_ms × weight_g ÷ raise_g` (0 turns it off). The round shield (2891 g) rises as a sword does, 120 ms; the kite (5593 g) in 223 ms. `guard.walk_g` (4500, 0 to 50 000), read by the browser only (Task 8).
- Produces: `guard::raise_ms(weight_g: i64, k: &Knobs) -> i64` (thousandths of a ms), used by `defence` before the wind stretches it, where `gk.raise_ms` is read today.
- Produces: `parry::window_ms(weapon: &Weapon, k: &Knobs) -> i64` (thousandths of a ms: `parry_ms × 1000` when it is above 0, else `k.window_ms`) and `parry::timed(row: &Guard, met_at_ms: u64, window_ms: i64) -> bool`. `defence` passes the **met guarding item's** row: the window is read where the guarding item is in hand (3D-1's ruling), and nothing reads a name.

- [ ] **Step 1: write the failing tests.** `tuning.rs`: the two knobs with their bounds; the count is 130 at its five pins. `guard.rs`: `a_shield_guards_whatever_it_weighs` (round shield + mace: the shield, though the mace is not lighter by much; kite + sword: the kite), `two_shields_both_guard`, `with_no_shield_the_heavier_guards_as_before` (3D-2's table of pairs, untouched), `a_heavy_guard_rises_slower` (120 000 at 1169 g and at 2891 g; 223 720 at 5593 g; `raise_g` 0 gives 120 000), `a_raise_is_refused_only_when_every_guarder_is_recovering`. `parry.rs`: `the_window_is_the_items_own` (the round shield's row 400 000; the sword's and the kite's 240 000), `a_meeting_300_ms_after_the_press_parries_on_the_round_shield_and_not_on_a_sword`. `strike.rs`: `every_held_shield_guards_and_the_weapon_does_not` (a blow on the raised shield is guarded, its `g` tail present; the same body's sword, met by another blow, brings what a carried sword brings), `a_strike_from_behind_a_raised_shield_leaves_it_up` (the guard row is byte for byte what it was; a blow on the shield a moment later is still guarded), `a_strike_with_the_guarding_item_lowers_the_guard` (a shove with the shield; and the 3B-2 test `striking_lowers_the_strikers_guard`, untouched, green), `a_stopped_sword_swing_leaves_the_shield_guarding` (a `clashes` row with `hand` 1 on a body with the shield in its left: the shield still guards; with `hand` 0 or 2 it does not), `a_swinging_sword_named_by_hand_leaves_the_shield_guarding` (`H 1 …` and `V 1 …`; an `S` entry takes it down), `the_clash_rows_name_their_hands` (attacker and defender, one hand and two), `a_lost_shield_leaves_the_weapon_guarding` (the shield's hand emptied with the row still raised: the sword guards, by 3D-2's rule), `two_shields_both_guard_on_one_load` (a blow on each: the one row's load is the sum, less the drain), `a_shield_guard_brings_its_whole_weight_with_no_lever` (the kite met at its top edge brings what it brings at its middle), `the_kite_stops_what_the_round_shield_does_not` (one synthetic sword heavy, roll 1000: `S` or `B` on the kite, `T` on the round shield; the two figures printed), `a_shield_stops_more_than_a_weapon_held_across` (the same blow on a raised sword guard goes through keeping more).
- [ ] **Step 2: run them and see them fail.**
- [ ] **Step 3: implement.**
- [ ] **Step 4: run everything.** `cargo test -p duel`. `every_recorded_case_replies_as_before_shields` green untouched. Any existing outcome pin that fails is set aside as the Global Constraints say and listed in the report with the figure it had and the figure it has (the planner expects none: no recorded scene has a body swinging one item while guarding with another).
- [ ] **Step 5: commit.** `feat(server): every held shield guards; a guard falls only to its own item's swing; the rise follows weight; the parry window is the item's`
- **Stop conditions:** a recorded case's reply changes and the cause is not one of the rules above; `the_kite_stops_what_the_round_shield_does_not` cannot hold for any blow in the game's rows at the default knobs (report the figures for the sword, mace and spear heavies on each shield).

### Task 6: Server — the face's material: an edge bites wood, a point punches through it

**Files:**
- Modify: `game/src/clash.rs` (`Clash` `:148`; new pure functions beside `resolve` `:676`), `game/src/strike.rs` (where `clash::resolve`'s result is used, `:1867-1960`), `game/src/wire.rs` (`clash`, `:127`), `game/src/tuning.rs` (a new `shield.*` block after the guard's; the count pins), `game/tests/server.rs` (`:976`)

**Interfaces:**
- Consumes: the met item's `plate().face`; `Meeting::blade_pm` and `axis_cos_pm`; `clash::in_line`; the attacker's row, its zones and its parts; `item_materials`.
- **What struck the plate:** the attacker's zone at `blade_pm` along its blade (`Weapon::zone_at`). It is **a point** when that zone is `pointed` and the blow is in line by the travel alone (`axis_cos_pm` at least `strike.thrust_cos`); else **an edge** when the zone's contact is `Edged`; else blunt. Its material is that of the attacker's part that covers that place along it (the sword's blade and the spear's head are steel; none, for the bare fist, is blunt).
- **By the materials' own numbers:** the attacker's material **cuts** the face when its `shear_y` is above the face's `shear_f` (steel 400 over wood's 95: yes; steel 400 against iron's 480: no). Produces: `clash::cuts(attacker: &ItemMaterial, face: &ItemMaterial) -> bool`.
  - **An edge that cuts the face and is stopped** (the outcome is `S` or `B`) is held there: the attacker's `clashes` row runs `shield.bite_ms × min(blow, brought) ÷ brought` longer (whole ms; nothing when `brought` is 0). Produces: `clash::bite_ms(blow: i64, brought: i64, bite_ms: i64) -> i64`.
  - **A point that cuts the face and goes through** (`T`) keeps more: `left_pm` becomes `left_pm + (1000 − left_pm) × shield.pierce_pm ÷ 1000`. Produces: `clash::pierced(left_pm: i64, pierce_pm: i64) -> i64`. What it carries on wounds what is behind by the existing rules.
  - Iron does neither: an edge skids off (the plain outcome) and a point is turned unless the blow outweighs the shield (the plain outcome). A blunt blow meets both alike.
  - Nothing is stored about the shield: it is whole for the next blow.
- **Knobs 130 → 132:** `shield.bite_ms` (300 000, 0 to 2 000 000, thousandths of a ms), `shield.pierce_pm` (500, 0 to 1000).
- **The wire:** `Clash` gains `bite_ms: i32`; the `clash` frame gains, after the guard's and the parry's tails, ` k <ms>` only when it is above 0 (`clash\n1 2 S 412 0 -613 -98 784 g 61 0 208 k 240`). A frame with no bite is byte for byte today's.
- The rule applies to a plate carried, raised or swinging alike; it reads the face, not the guard.

- [ ] **Step 1: write the failing tests.** `tuning.rs`: the two knobs; the count is 132 at its five pins. `clash.rs`: `steel_cuts_wood_and_not_iron` (and wood cuts neither, iron cuts wood), `a_bite_holds_longer_the_harder_the_blow` (0 at blow 0; 150 at half of what was brought; 300 at equal or more), `a_point_keeps_half_of_what_it_lost` (400 → 700; 1000 → 1000; `pierce_pm` 0 leaves it). `wire.rs`: `a_bite_is_a_k_tail` (the example above, byte for byte), `a_clash_without_a_bite_is_as_before` (three existing literals). `strike.rs`, each on a raised shield from synthetic paths: `a_sword_cut_stopped_by_the_round_shield_is_held_in_it` (the attacker's `clashes` row ends later than the same blow stopped by the kite, by the reply's `k`), `a_sword_cut_on_the_kite_skids_off` (no `k`), `a_spear_point_that_beats_the_round_shield_punches_through` (a charged thrust, `T`: `left_pm` equals `pierced` of what the same thrust keeps with `shield.pierce_pm` 0, and the body behind is wounded), `a_spear_point_is_turned_by_the_kite` (the same thrust: `S` or `B`, no wound behind), `a_mace_meets_wood_and_iron_alike` (neither a `k` nor a changed `left_pm`, on either), `a_dagger_slash_is_an_edge_and_its_stab_a_point`, `a_weapon_guard_never_bites` (a sword cut stopped by a sword guard: no `k`).
- [ ] **Step 2: run them and see them fail.**
- [ ] **Step 3: implement.**
- [ ] **Step 4: run everything.** `cargo test -p duel`; `every_recorded_case_replies_as_before_shields` green untouched.
- [ ] **Step 5: commit.** `feat(server): an edge bites a wooden face and a point punches through it, by the materials' own yields`
- **Stop condition:** `a_spear_point_is_turned_by_the_kite` and `a_spear_point_that_beats_the_round_shield_punches_through` cannot both hold for one charged thrust at the default knobs (report the two figures at half and full charge; Task 10 calibrates only the new knobs and may not be able to mend it).

### Task 7: Client — a shield drawn, held, carried, on the rack, and in the contact test

**Files:**
- Modify: `game/client/tools/record-clash-lines.mjs` (`ARMS`, `:63`: the two rows and their four attacks, Task 3's figures, with `plate` and `parry_ms`; no weight), `game/client/weapons.js` (`shape` `:111`, `model` `:127`), `game/client/attack.js` (`style` `:880`, `carryOf` `:896`, `CARRIES` `:196`, `blade` `:2373`, beside `swordMatrix` `:2519`), `game/client/bout.js` (`solids` `:179`, `meets` `:212`, `weaponTouch` `:233`), `game/client/rack.js` (`COUNT` `:23`, `SPAWN` `:41`, `matrix` `:335`), `game/client/pieces.js` (a dropped item's model and rest, `:404`), `game/client/main.js` (`SPAWN_HOLDS` `:679`; the three `Attack.swordMatrix` calls `:709`, `:3058`, `:3063`; the rack's draw `:2435`), tests `weapons.test.mjs`, `attack.test.mjs`, `bout.test.mjs`, `rack.test.mjs`, `box-contact.test.mjs`, `pair-pose.test.mjs`

**Interfaces:**
- Consumes: the `arms` frame's `plate` and `parry_ms` (Task 3). **The geometry is Task 4's, stated again here so this task stands alone:** in the hand bone's frame, `g` the grip direction `Attack.blade` uses, `e` the hand's +y made square to `g`, `n` out of the back of the hand (+x right, −x left); the outline point (across `a`, along `l`) is at `palm + (a − hold[0]) × e + (l − hold[1]) × g + 30 mm × n`. A plate row's base and tip are the points (0, low end) and (0, high end) of its outline.
- Produces: `Attack.plate(rig, bones, row, hand) → { corners: [[x, y, z], …], half } | null` (world metres; null for a row with no plate or an outline of fewer than three points or no area). `Attack.blade` answers a plate row's base and tip as above. `Attack.plateMatrix(rig, bones, row, voxelMetres, out, hand)` places the model.
- Produces: `Weapons.shape(row)` is `"shield"` for a row with a plate; `Weapons.model` fills the outline one cell deep per `voxelMm` of thickness (at least one), **no cell outside the outline**, the face's material's colour on the outer layer (wood: the mace haft's brown; iron: the mace head's grey) and wood behind.
- Produces: `Attack.style(row)` is `"shield"` for a plate row; `Attack.carryOf` answers `"shield"` for it, paired or not. `CARRIES.shield`: the forearm bent forward and level at the bearer's side, the plate upright beside the hip (its along-axis within 25° of upright, its normal within 35° of straight out to that side, its low end at least 0.05 m off the floor for the kite). A weapon in the other hand is carried low at its side as beside any second item (`"side"`, 3D-1).
- Produces: `Bout.solids` gives a shield's solid a `plate` (`Attack.plate`'s); `Bout.meets` and `Bout.weaponTouch` meet a solid that has a plate as the plate only, by the segment-to-polygon distance: (1) `n` the polygon's unit normal, `d0`, `d1` the ends' signed distances from its plane; (2) if they differ in sign or one is zero and the crossing point is inside the polygon, 0; (3) else the least of |`d0`| if that end's foot is inside, the same for the other end, and the segment-to-segment distance (`closest`, `bout.js:189`) to each edge. `along` for a plate is 0. The fine step uses the plate's half thickness.
- Produces: `Rack.COUNT` 8 (places still 0.6 m apart, centred); `Rack.SPAWN` gains `[6, null]` and `[7, { item: 9, weapon: "kite-shield" }]`; a shield hangs flat against the wall, face out, its top under the bar. `main.js`'s `SPAWN_HOLDS` gains `` [`${CLONE}:0`, { item: 8, weapon: "round-shield" }] ``.
- The hint needs no change: `Rack.hint` reads `Weapons.itemWeight`, which is `Weapons.weight` for a row that is not a worn pair.

- [ ] **Step 1: write the failing tests.** `weapons.test.mjs`: `a_row_with_a_plate_is_a_shield`, `a_row_without_a_plate_is_as_before` (every existing row's `shape` and its model's cell count as today's literals), `the_shields_model_stays_inside_its_outline` (every cell's centre inside the outline, both shields, at 25 mm), `the_browser_weighs_the_shields_as_the_server_does` (2891, 5593), `a_shield_is_not_a_worn_pair` (`wornPair` false; `itemWeight` equals `weight`: the gloves' rule does not double it), `the_tools_rows_carry_plates_and_no_weight`. `attack.test.mjs`: `a_plate_is_placed_from_the_hand` (as Task 4's: one plane within 1 mm, the outline's own spread, 30 mm off the palm), `the_left_hands_plate_is_the_rights_mirrored`, `a_shield_hangs_upright_at_its_side` (the three figures of `CARRIES.shield`, each hand, both shields; every joint inside its limits: `Rig.clamp` changes nothing), `a_sword_beside_a_shield_is_carried_at_its_side`, `a_lone_weapon_is_carried_as_before` (literals). `bout.test.mjs`: `a_blade_through_the_face_meets_the_plate`, `a_blade_past_the_rim_misses_it` (10 mm outside and inside, as Task 4), `a_blade_from_behind_meets_the_back_of_the_plate`, `the_browsers_plate_is_never_larger_than_its_outline` (2000 random segments, as Task 4), `the_clones_hanging_shield_is_a_solid` (`Bout.wielded` and `Bout.solids` give two solids for sword and shield, the left with a plate). `rack.test.mjs`: `the_rack_has_eight_places`, `the_hint_names_a_shields_weight` (`… take the kite shield (5.59 kg)`), `the_browsers_start_is_the_servers_spawn` (`Rack.SPAWN` and `main.js`'s start against Task 3's table: read `main.js`'s map through the page's test hook the suite already uses, or move `SPAWN_HOLDS` into `Rack` beside `SPAWN` and test it there).
- [ ] **Step 2: run them and see them fail.**
- [ ] **Step 3: implement.**
- [ ] **Step 4: run everything.** `node --test game/client/test/` (every currency test green: adding rows to `ARMS` must not move a recorded line); `swing-keys.mjs check`. With Task 3 in, the page on 8098 against 8097, console clean, in all three views (`V`): the clone stands with its sword low at its right and the round shield upright at its left; `R` gives the same; the kite hangs at the rack's eighth place and its hint reads `5.59 kg`; `E` + left click takes it and it hangs at the left side with the sword low at the right; `E` + left click away from the rack puts it at the feet and it lies flat; walking does not push the kite's point into the floor. Screenshots `t7-clone-shield.jpg`, `t7-kite-carried.jpg`.
- [ ] **Step 5: commit.** `feat(client): shields drawn, carried at the side, on the rack and solid in the contact test`
- **Stop conditions:** a currency test fails; the plate as placed faces the palm side (the same finding as Task 4's stop: report, the two sides must change together); the carried kite cannot be kept off the floor inside the joints' limits.

### Task 8: Client — the shield raised: `F`, the other hand still attacks, the rise, the walk, the bite

**Files:**
- Modify: `game/client/guard.js` (`wants` `:93`, `moveInput` `:266`, `struck` `:304`, `hand` `:352`, the header), `game/client/attack.js` (`GUARDS` `:2191`, `guardFamily` `:2237`, `guard` `:2331`), `game/client/net.js` (the `clash` frame), `game/client/bout.js` (`clashed` `:706`, `halt` `:746`), `game/client/main.js` (the callers: `Guard.wants` `:2754`, `:2791`; `Guard.struck` `:1962`, `:2103`; `Guard.hand` `:2325`, `:2938`, `:3129`; `raiseFor` `:457`; `moveSample` `:2645`; the tuning frame `:1106`), tests `guard.test.mjs`, `guard-pose.test.mjs`, `net.test.mjs`, `bout.test.mjs`

**Interfaces:**
- Consumes: Task 7's `Attack.plate`, `Attack.style`, the rows. The knobs `guard.raise_g` (3000) and `guard.walk_g` (4500) from the tuning frame (Task 5).
- Produces: `Guard.hands(arms, holds, body) → ["left" | "right", …]`: the hands of every held item whose row has a plate; with none, `[Guard.hand(…)]` (3D-2's rule, unchanged), `[]` holding nothing. `main.js` raises each of those arms. `Guard.hand` stays for its existing callers' meaning (the one hand a ring sounds at): the first of `hands`.
- Changes: `Guard.wants(g, { held, swinging, pressed, … })`: `main.js` passes `swinging` and `pressed` as "the swing's (or the press's) hand is one of `Guard.hands`", so a sword swung from behind a raised shield leaves the guard up, drawn and told. `Guard.struck` is called only when the striking hand is a guarding one (the server lowers the guard only then).
- Produces: `Guard.raiseMs(baseMs, weightG, raiseG) → ms`: `baseMs` when `raiseG` is 0 or `weightG ≤ raiseG`, else `baseMs × weightG ÷ raiseG`; `raiseFor` uses it with the heaviest guarding item's `Guard.heldWeight`, before the wind's stretch.
- Produces: `Guard.walkPm(weightG, walkG) → per mille`: 1000 when `walkG` is 0 or `weightG ≤ walkG`, else `1000 × walkG ÷ weightG` (the kite: 804). `Guard.moveInput(sample, { guarding, opened, walkPm }, slow)`: guarding with `walkPm` under 1000, the walk's top pace is that share of the walking pace (`cap`, as the opened case sets it); 1000 or absent, as today.
- Produces: guard families. `Attack.guardFamily(row, grip)` answers `"shield"` for a plate row. `GUARDS.shield` has low, middle and high keys that follow the look as a weapon guard's do (in the overhead view the hovered part places it, through `Guard.aim` as now). **A plate whose along-extent is 1000 mm or more has one raised position:** its level is taken as 0 whatever the aim (the kite; read from the outline, not the name). Raised, at level 0, each hand: the plate's normal within 25° of the body's forward; its middle within 0.15 m of the body's centre line and at least 0.25 m ahead of the chest joint; the kite's top at or above the chin (1.45 m) and its point at or below mid-thigh (0.60 m); the round shield's middle between 1.15 and 1.45 m; no corner of the plate nearer than 0.03 m to the bearer's head, torso or thigh bones' own solids; every joint inside its limits. The round shield high covers the head (its top at or above 1.75 m), low the thighs (its low end at or below 0.55 m).
- Produces: `Net` decodes the clash frame's ` k <ms>` tail as `msg.bite` (ms; absent: 0). `Bout.clashed` passes it on, and the attacker's halted swing stays in its recovery that much longer (`Bout.halt`), its blade held where it stopped: the browser does not begin a swing the server would refuse `clashed`.

- [ ] **Step 1: write the failing tests.** `guard.test.mjs`: `every_held_shield_guards` (shield + sword: the shield's hand; shield + mace: the shield's; two shields: both; sword + dagger: `["right"]` as before; the same table as Task 5's `a_shield_guards_whatever_it_weighs`), `the_guard_moves_to_the_weapon_when_the_shield_is_gone`, `a_swing_of_the_other_hand_leaves_the_guard_wanted` (`wants` true with `swinging` false as `main.js` now passes it; and false when the shield itself swings), `a_heavy_guard_rises_slower` (120, 120, 223.7 for 1169, 2891, 5593 g), `a_raised_kite_slows_the_walk` (804; the round shield and every weapon 1000), `guarding_with_a_light_item_moves_as_before` (the literal sample of today's test). `guard-pose.test.mjs`: `a_raised_shield_faces_forward_and_clears_its_bearer` (every figure above, both shields, both hands), `the_round_shield_follows_the_look` (high and low), `the_kite_has_one_raised_position` (levels −1, 0 and 1 give one pose), `the_weapon_arm_stays_where_it_was_when_the_shield_rises` (the other arm's angles equal with the guard's weight 0 and 1), `an_existing_guard_pose_is_unchanged` (the sword's and the spear's, as today's literals). `net.test.mjs`: `a_clash_frame_with_a_bite`, `a_clash_frame_without_one_is_as_before`. `bout.test.mjs`: `a_bitten_swing_recovers_that_much_longer`.
- [ ] **Step 2: run them and see them fail.**
- [ ] **Step 3: implement.**
- [ ] **Step 4: run everything.** Client suite; `swing-keys.mjs check`. With Tasks 3 to 6 in, on 8098 against 8097, all three views, console clean, by keys only:
  - (a) take the kite in the left hand (`E` + left click at the rack's eighth place); hold `F`: the left arm brings the kite across the front and the sword stays low at the right; look up and down: the kite does not move;
  - (b) `N` until the clone holds its sword alone, then `K` with `F` held: the blow is stopped on the kite and pushes; no `error` frame;
  - (c) `F` held, right click: the sword thrusts or cuts from behind the kite, **the kite stays up**, and the network log shows no `guard 1 1` re-sent after the strike;
  - (d) put the kite back and stand where the round shield hangs after `N` put it home; take it; `F` and look up, level and down: it follows; a fresh press of `F` about a quarter second before `K` lands parries;
  - (e) walk with `F` held, the kite then the round shield: the kite is slower.
  Report what each did. Screenshots `t8-kite-raised.jpg`, `t8-thrust-behind.jpg`.
- [ ] **Step 5: commit.** `feat(client): F raises every held shield and the other hand still attacks; the rise and the walk follow its weight`
- **Stop conditions:** the two sides disagree on which item guards in (b) or (c) (a blow the page shows on the shield comes back with no `g` tail, or the reverse); the raised kite cannot clear its bearer inside the joints' limits.

### Task 9: Client — the shove and the rim blow; the clone's shield, its loadouts and its re-arming

**Files:**
- Modify: `game/client/attack.js` (`STYLES` `:766`, `variant` `:926`, the keyed swings and their mirroring), `game/client/tools/swing-keys.mjs` (the new swings' own figures and limits; no existing limit changes), `game/client/mind.js` and `game/client/bout.js` (`view` `:560`, the clone's weapon hand and re-arming), `game/client/main.js` (`cloneLoadout` `:2004`, `cloneHandFor` `:1501`; the logic moves out: see below), `game/client/rack.js` or `game/client/clone.js` (the loadout steps as a pure function), tests `attack.test.mjs`, `weapons-swing.test.mjs`, `mind.test.mjs`, `clone.test.mjs`, `rack.test.mjs`

**Interfaces:**
- Consumes: the four attack rows (Task 3); `Attack.style` `"shield"` (Task 7); `Guard.hands` (Task 8).
- Produces: style `"shield"` with two variants. **`shove`** (the hand's light): the plate driven straight forward, face first, about 0.30 m from the carried or raised place and back. **`rim`** (the hand's heavy, `X` held): the plate turned edge-on and its tip end swung forward and down, about 0.45 m. Both are the right hand's swings mirrored for the left, as every one-handed swing is. `Attack.variant` answers `shove` or `rim` for the style whatever the movement. The striking solid is the row's own base → tip line with its zone (half thickness 7 or 5): a shove lands along the plate's middle line, the rim blow at its end. Short in reach by construction; blunt by the row.
- The strike line is as for any item: weapon `round-shield` or `kite-shield`, attack `light` or `heavy`, the hand named when two items are held. A shove from a raised shield lowers the guard (it is the guarding item's swing: Task 5) and `Guard.wants` already says so (Task 8).
- Produces: the clone's weapon hand is its right if that holds an item **without a plate**, else its left if that does, else the hand of a shield (it shoves), else it punches (spec section 9). It re-arms from the floor into an empty hand when it holds **no item without a plate**; today it does so only when it holds nothing. `B` raises its shield when it holds one: that falls out of `Guard.hands`.
- Produces: `Clone.loadoutStep(holds, rack) → { line, note } | null`, the pure choice `N` makes, tested; `main.js` only sends and shows. **`N` steps the clone through four loadouts**, each one line: sword and round shield (the start) → `swap 2 rack 7 0` (sword and kite; the round shield goes home to place 6) → `swap 2 rack 4 0` (sword and dagger; the kite goes home) → `put 2 0 home` (the sword alone) → `swap 2 rack 6 0` (sword and round shield). When the item the next step needs is not on the rack (the player has it), the step is skipped to the next that can be made and the note says so (`clone: sword + dagger (no kite on the rack)`). The note names the loadout as today's does.

- [ ] **Step 1: write the failing tests.** `attack.test.mjs`: `a_shields_click_is_a_shove_and_its_heavy_the_rim` (whatever `fwd`, `side`, `ground`, `boost`), `a_shove_drives_the_face_forward` (over the active stage the plate's middle travels 0.25 to 0.35 m within 20° of the body's forward and the plate's normal stays within 25° of that travel), `a_rim_blow_leads_with_the_plates_end` (the tip end travels at least 0.40 m; the travel is within 30° of the plate's own plane), `the_left_hands_shove_is_the_rights_mirrored`, `a_shove_stays_inside_the_joints_limits` (both shields, both hands, light and heavy), `the_weapon_arm_is_still_while_the_shield_shoves`. `weapons-swing.test.mjs`: `a_shield_hand_swings_the_shields_rows` (`Weapons.swingFor` with the hand: the row, the attack names, `bare` false). `mind.test.mjs` / `bout.test.mjs`: `the_clone_swings_its_weapon_not_its_shield`, `a_clone_with_only_a_shield_shoves`, `a_clone_with_only_a_shield_re_arms_into_its_empty_hand`, `a_clone_with_a_weapon_does_not_re_arm` (today's test, untouched). `clone.test.mjs` or `rack.test.mjs`: `n_steps_through_four_loadouts` (the four lines above, in order, from the spawn's holds and rack), `n_skips_a_loadout_whose_item_is_taken`.
- [ ] **Step 2: run them and see them fail.**
- [ ] **Step 3: implement,** adding the two swings to `swing-keys.mjs check` with their own limits (the tip jump per frame at 60 a second under the tool's existing 0.08 m; joints at most 0° past).
- [ ] **Step 4: run everything.** Client suite; `swing-keys.mjs check`: "all keyed swings pass", and its output for every existing swing is what it was (diff the two runs' lines). With Tasks 3 to 6 in, on 8098 against 8097, console clean: with the kite in the left hand, left click shoves and `X` + left click swings the rim, each reaching the clone only from under about 0.8 m; with `F` held a shove takes the guard down and it comes back; `N` four times names and shows the four loadouts and returns to the first with nothing left on the floor; `P`: the clone swings its sword and never its shield; after `H` takes its sword hand (stand close and use the test key as the README says) it picks a weapon off the floor into that hand only if it can grasp, else it shoves.
- [ ] **Step 5: commit.** `feat(client): the shove and the rim blow; the clone's shield, its four loadouts on N, its re-arming`
- **Stop conditions:** any existing swing's line in `swing-keys.mjs check` changes; a shove's strike is refused by the server (quote the line and the refusal).

### Task 10: Both sides — the shield scenes recorded, the examples pinned, the new knobs calibrated

**Files:**
- Create: `game/client/tools/record-shield-lines.mjs`, `game/client/test/fixtures/shield-lines.json`, `game/client/test/shield-lines.test.mjs`
- Modify: `game/src/strike.rs` (tests), `game/src/tuning.rs` (defaults only, of `shield.bite_ms`, `shield.pierce_pm`, `guard.raise_g`, and their pins)
- Write (workspace): `.superpowers/sdd/2026-11-16-stage-3d3-shields/calibration.md`

**Interfaces:**
- Consumes: everything of Tasks 3 to 9.
- Produces: `record-shield-lines.mjs`, modelled on `record-weight-lines.mjs`: both bodies standing still at full wind, posed at 60 a second by the game's own code, each scene's bodies holding what the scene says. Each entry keeps the line, which of the struck body's solids the browser's contact test met first (or "flesh"), and the pose's guard level. Scenes, the attacker the player unless said:
  1. sword light and sword heavy at the chest of the clone with the round shield raised (level 0); the same two on the kite;
  2. the mace heavy on each raised shield;
  3. a fully charged spear thrust (two hands) at the middle of each raised shield;
  4. sword light at the clone's thigh with the round shield raised high (under it);
  5. a spear thrust aimed 0.15 m outside the raised kite's edge at shoulder height (past it);
  6. sword light from the clone's shield side with the shield hanging (its flank), and the same from its sword side;
  7. the player with the kite raised in its left hand and the sword in its right: its own sword light at the clone (from behind its shield), the line naming hand 1;
  8. the clone's sword light on the player's raised round shield, the guard raised by a press 300 ms before the meeting (the parry scene), and the same on the player's raised sword;
  9. the player's shove and rim blow with each shield at the clone's chest, and a shove at the clone's raised sword guard;
  10. the clone holding both shields raised, a sword heavy on each.
- Produces: `shield-lines.test.mjs`: `the_shield_lines_are_current` (recorded afresh equals the file), `every_scene_meets_what_it_names`.
- Produces in `strike.rs`, each replaying its recorded lines at the default knobs and rolls 850, 1000 and 1150, and `the_server_places_a_plate_where_the_browser_does` (every entry's plate corners as the server places them from the line's pose against the recorder's, worst axis difference at most 5 mm, and the same first-met solid):
  - `shield_example_a_blow_on_the_plate_is_stopped_or_weakened_and_pushes` (scene 1: `S`, `B`, or `T` keeping under 500 per mille; a `g` tail with a push above 0);
  - `shield_example_the_kite_stops_what_the_round_shield_does_not` (scenes 1 and 2: at least one blow at every roll is `S` or `B` on the kite and `T` on the round shield, and no blow does better against the kite);
  - `shield_example_a_shield_stops_more_than_a_weapon_held_across` (scene 1 against `guard-lines.json`'s sword heavy on a sword guard: less is kept);
  - `shield_example_a_blow_under_a_high_shield_lands` and `…a_spear_past_the_edge_lands` (scenes 4 and 5: no clash, flesh wounded; the replies equal the same lines against a clone holding its sword alone);
  - `shield_example_a_point_punches_through_wood_and_not_iron` (scene 3: on the round shield `T` at two rolls of three at least, with a wound behind; on the kite never `T`);
  - `shield_example_an_edge_sticks_in_wood` (scene 1: where the round shield stops the sword, a `k` of at least 100 ms; never one on the kite);
  - `shield_example_a_thrust_from_behind_ones_own_shield_lands` (scene 7: accepted, wounds, the player's guard row untouched);
  - `shield_example_a_hanging_shield_covers_its_flank` (scene 6: the shield side meets the plate first and cuts less than the sword side, or nothing);
  - `shield_example_the_round_shield_parries_at_300_ms_and_a_sword_does_not` (scene 8);
  - `shield_example_a_shove_loads_a_guard` (scene 9: the shove on a sword guard takes more than the same body's sword light does, by the `g` tail's `taken`);
  - `shield_example_two_shields_share_one_load` (scene 10).

- [ ] **Step 1:** write the recorder and the currency test; record the fixture; write the example tests.
- [ ] **Step 2: measure.** An ignored `measure_shield_examples` prints, per scene and roll, what each side brought, the outcome, the share kept, the push, the bite and the wound behind. Run it at the starting knobs; put the table in `calibration.md`.
- [ ] **Step 3: tune,** one knob at a time, each change and its table in `calibration.md`: `shield.pierce_pm` (the spear through wood), `shield.bite_ms` (the sword held in wood: felt, under half a second), `guard.raise_g` (the kite rising about twice as slowly as a sword guard). **Only these three.** No existing knob's default, no seeded weight, part, outline or attack row, and no recorded line changes here: an existing knob would move 3D-2's approved outcomes, and a seed is Task 3's format again.
- [ ] **Stop condition, as the spec's section 6 had it:** if no setting of the three gives every example, stop with the table at the best setting found, name each example that fails and by how much, and say which existing knob or seeded figure would mend it and what else that would move. The controller takes it to the owner.
- [ ] **Step 4: run everything.** `cargo test -p duel`; `every_recorded_case_replies_as_before_shields` green untouched; client suite; `swing-keys.mjs check`.
- [ ] **Step 5: commit.** `feat: the shield scenes recorded and pinned; the bite, the punch-through and the rise calibrated`

### Task 11: Server — the before-and-after table, and the marked commit

**Files:**
- Modify: `game/src/strike.rs`, `game/src/guard.rs`, `game/tests/server.rs` (only tests set aside in Tasks 3 to 10)
- Create: `docs/superpowers/specs/2026-11-16-stage-3d3-before-and-after.md` (the owner's document, as 3D-2's `2026-11-16-stage-3d2-before-and-after.md` is)

- [ ] **Step 1: the table.** One table in plain words, no test names. Columns: the example in words; before (9f7ade9); after; one word ("same", "weaker", "stronger", "changed", "new") and for "changed" one line saying why.
  - First, every existing example whose outcome moved: one row for each test set aside with `#[ignore = "3D-3: …"]`, with the figures the task that set it aside reported.
  - Then one row confirming what did not move: every recorded case of every earlier fixture replies as at 9f7ade9 (the count from `every_recorded_case_replies_as_before_shields`), and `shasum -a 256 game/tests/fixtures/clash-before-3d2.json` still prints `1717badad3ad28a77545fc67c91444014028743cd5040e54df80fffcd3f95752`.
  - Then the three rules that change how a body with two items behaves, each as a "changed" row though no recorded line shows it: a swing of one hand no longer lowers a guard on the other; a stopped swing no longer takes the other hand's guard down; with a shield held the shield guards even beside a heavier weapon.
  - Then the new examples of Task 10, one row each, "new", with their figures at the three rolls, and the three calibrated knobs with their starting and final values.
  - Under it: each shield's weight, rise time and parry window; and the planner's decisions of this plan that the owner has not ruled on.
- [ ] **Step 2: the marked commit.** Take the `#[ignore]` off each test set aside and change its expectation to what the table shows; touch nothing else. `cargo test -p duel` passes with the ignored count back to what Task 2 reported plus this build's printers. Commit the table and the tests together, by itself: `retune(unapproved): 3D-3 outcomes changed by shields, pending the owner's table`. **If nothing was set aside, the commit carries the table alone under the same title,** so the owner's approval has one commit to point at.
- [ ] **Step 3:** hand the document to the controller. **The controller shows it to the owner and waits.** Approved: the ledger records the owner's words and Task 12 goes on. Turned down: the marked commit is reverted, the controller rules, and Tasks 10 and 11 run again.
- **Stop conditions:** a case that met no weapon before now replies differently (flesh moved); `clash-before-3d2.json`'s sha256 differs; a currency test is among the tests that need a new expectation.

### Task 12: Play at real 60 fps, document

**Files:**
- Modify: `docs/superpowers/specs/2026-11-12-voxel-duel-arena-design.md` (a new section 31, "Shields (stage 3D-3)", after section 30), `README.md` (Controls `:26`, Weapons `:83`, Tuning `:154`, Messages `:219`, Tests `:268` and the fixture list), `docs/HANDOFF.md` (section 11 corrected; a new section 12)

- [ ] **Step 1: play it** on 8098 against 8097, real 60 fps, real clock, default knobs, keys and buttons as the README lists them (no position set through a hook; no item given over the wire except by `N`). Report counts:
  - (a) two minutes against the fighting clone (`P`) with the sword and the kite (`E` + left click at the rack's eighth place), `F` held about half the time: blows on the plate by outcome, pushes, openings, blows that came round or under it, strikes refused (expected 0);
  - (b) ten right clicks with `F` held: how many left the kite up; how many landed;
  - (c) `N` to sword and kite on the clone, `B` held: ten sword heavies (`X` + right click) and ten spear thrusts (hold `E` at the spear with both hands free, then hold right click to a full charge) on it; then `N` round to sword and round shield and the same twenty: stopped, both, through, bites, wounds behind;
  - (d) ten sword lights at the clone's shield side with its shield hanging (`P` passive), ten at its sword side: how many met the plate;
  - (e) the round shield in the left hand: twenty tries at parrying `K` with a fresh `F`, then twenty with the sword alone: parries of each;
  - (f) ten shoves (left click) and ten rim blows (`X` + left click) at the clone from 0.6 m, and ten shoves at its guard (`B`): landed, loaded, opened;
  - (g) both shields held, `F`: both rise; `K` on each;
  - (h) `H` on the shield hand while `F` is held: the shield drops, the sword guards; `R`: the start again.
- [ ] **Stop conditions: stop and report with the evidence; do not tune or change code.**
  - S1: a never-change pin or a currency test is red.
  - S2: in (a) to (g), an example its recorded line passes comes out otherwise in more than three tries of ten.
  - S3: the two sides disagree on what a blow met or on which item guards, or the server refuses a line the browser built.
  - S4: the raised or carried shield passes through its bearer in any view.
- [ ] **Step 2: docs.**
  - **Master design section 31**, in the style of section 30: what was built (the rows, the plate and where it sits on the hand, the meeting, every shield guards, the guard per hand, the rise and the walk by weight, the parry window of the item, wood and iron, the shove, the clone); stored data and the wire (format 41, schema 15, `Plate`, `parry_ms`, `Stopped`, eight rack places, nine items, the `k` tail, the `arms` frame's new members, knobs 128 → 132); the calls (this plan's "Planner's decisions" and any ruling made while building); the table as the owner approved it; recorded and pinned (`shield-lines.json`, `replies-before-3d3.json`); what play showed; known and left; for the owner to judge by eye; and "For 3D-4" (what sheathing can read: a shield is a row with a plate; a carried plate is already solid; the `clashes` row's hand).
  - **README:** Controls gains the shields (`F` raises every held shield and the other hand still attacks; a shield hand's click shoves, `X` + click is the rim; `N` steps the clone through sword and round shield, sword and kite, sword and dagger, sword alone); Weapons gains the two rows with their weights; Tuning gains the four knobs with their units; Messages gains the `k` tail, the eight-line `rack` frame and the `arms` frame's `plate` and `parry_ms`; Tests gets the counts and the two new fixtures.
  - **HANDOFF section 11:** it still says 3D-2 is "Not merged" (twice) and lists "approve or turn down the table" as open. Correct it: **3D-2 was merged to `main` at 9f7ade9 on the owner's word on 2026-11-16**; the table was approved the same day. Leave the rest of the section as the record it is.
  - **HANDOFF section 12** (new): 3D-3 built on `stage-3d` from 9f7ade9, **not merged**; the keys; the wire added; the counts and versions; what is open for the owner; that Task 1's fix answers section 30's open question on a stab in flight; what remains in 3D (3D-4 sheathing).
  - Every recipe is tried exactly as written before it is written.
- [ ] **Step 3: the play check for the owner,** written into section 31 and into the controller's message when the try-out copy is refreshed. **What to try, and with which keys:**
  1. **Look at the clone** (`V` for third person): sword low at its right, round shield upright at its left.
  2. **Give the clone each shield from the keyboard: `N`.** It starts with sword and round shield; `N` gives it sword and kite; `N` again sword and dagger; again the sword alone; again the round shield. The top line names each.
  3. **Take the kite:** walk to the rack's rightmost place, `E` + left click. It hangs at your left; your sword stays low at your right. The hint names its weight, 5.59 kg.
  4. **Raise it: hold `F`.** The kite comes across your front and the sword stays where it was. Look up and down: it does not move.
  5. **Attack from behind it:** with `F` held, right click. The sword thrusts or cuts and the kite stays up.
  6. **Let the clone hit it:** `K` (its light) and `L` (its half-charged heavy) with `F` held. Then lower it and take the same blows.
  7. **Strike around a shield:** `N` to sword and kite, hold `B` (the clone raises it). Cut at its legs under the kite; take the spear (hold `E` at the spear with both hands free) and place a thrust past the kite's edge.
  8. **Wood against iron:** with `B` held, a charged spear thrust at the middle of the kite, then `N` round to the round shield and the same thrust: it should punch through the wood and not the iron. A sword cut the round shield stops should hold your blade a moment.
  9. **The small shield's parry:** put the kite back (`E` + left click at the rack), take the round shield when `N` has sent it home (the seventh place). Tap `F` just before `K` lands: the window is 400 ms, where your sword's is 240. Look up and down with `F` held: the round shield follows.
  10. **Shove:** with a shield in the left hand, left click shoves with its face; `X` held and left click swings its rim. Try a shove on the clone's guard (`B`).
  11. **Its flank:** `P` so the clone stands, and cut at its shield side with the shield hanging, then at its sword side.
  12. **Both shields:** take the round shield and the kite; `F` raises both.
  13. **The fix carried over from 3D-2:** take the dagger in the left hand, `P` (the clone fights), and stab as it swings at you. When it takes your arm the stab should simply end; no red `strike: hand 0 does not hold the dagger` in the panel.
- [ ] **Step 4:** all three commands; if the owner has approved the table, the ledger says so and the commit message names the approval. Commit `feat: shields; recorded and played`.

---

## Planner's decisions

Where the spec left something open. None is the owner's; each is for the owner to overrule.

1. **The round shield is the "smaller shield" and gets the 400 ms window.** The spec has no buckler item; the owner's 400 ms was for small shields "when they exist", and the round one is the small one of the two.
2. **The parry window is a field of the weapon row, `parry_ms`, 0 meaning the knob.** A property of the held item, read where the guarding item is known; `parry.window_ms` and its pins stay as they are.
3. **A plate is a convex outline, a thickness, a hold point and a face material on the weapon row.** One shape serves the disc and the kite, and both sides meet it with one stated distance rule, so it is never larger than drawn.
4. **The plate lies in the plane of the forearm and the grip direction, on the back of the hand, 30 mm out.** The grip direction is already how every item is placed, so a shield's base and tip, its striking line and its parts need no new rule.
5. **Sizes and weights:** round 0.6 m, 15 mm of wood, 2.89 kg; kite 1.1 × 0.6 m, 10 mm of wood under a 0.73 mm iron sheet, 5.59 kg. The spec's "about three" and "five or six", from real densities.
6. **Every held shield guards; a shield guards even beside a heavier weapon.** The spec says `F` raises every shield held; without a shield 3D-2's heavier-item rule stands, and the gloves' row-based pair rule never meets a shield (gloves fill both hands).
7. **The `guards` row gains no hand; the `clashes` row does.** The guarding items are derived from what is held, which cannot go stale when a shield drops; which hand's swing was stopped cannot be derived, and without it a stopped sword would take the shield down.
8. **`clashed` stays per body.** One swing at a time per body is the spec's rule, so a body whose sword was stopped cannot shove at once either.
9. **Two shields share the body's one guard load.** One row per body is the spec's; a separate load per arm would be a second stored guard for a case nobody will play twice.
10. **A guard's rise follows weight through `guard.raise_g` (3000 g):** under it, today's 120 ms; over it, in proportion. The round shield rises as a sword does and the kite in about twice that, as the spec asks, and no weapon's rise changes.
11. **A raised heavy guard slows the walk through `guard.walk_g` (4500 g):** the kite walks at four fifths. "A little", from weight and one knob.
12. **Material by the stored yields:** an attacker's `shear_y` above the face's `shear_f` cuts it. Steel cuts wood and not iron with the numbers 3D-2 seeded, with no table of shield against weapon.
13. **A bite lengthens the attacker's recovery by up to `shield.bite_ms` (300 ms), in proportion to the blow; a point through wood keeps `shield.pierce_pm` (half) of what it would have lost.** Two knobs, the least that says "held a moment" and "more of its blow left".
14. **A shield is always "in line" in a clash, as a fist is.** The spec wants the shield's weight behind a shove; the whole item and the arm behind it is the rule a punch already has.
15. **The shove's solid is the plate's own middle line, as thin as the plate.** Anything wider would be a solid larger than the thing drawn.
16. **The kite has one raised position because its plate is 1 m or longer,** read from the outline, not from its name.
17. **Two shield items, not three: the clone starts holding the rack's round shield** (home place 6, empty at spawn, as the player's sword's place is). The clone's loadout key can then swap shields without leaving one on the floor, and the player can take whichever the clone is not holding.
18. **`N` is the loadout key** (it already is the clone's loadout key from 3D-1) and steps through four loadouts; the spear with a shield on the back waits for 3D-4.
19. **The rack grows to eight places in one row,** 0.6 m apart as now: 4.2 m of a 24 m wall.
20. **Existing tests keep a shieldless clone through one helper, `bodies::put_back_clone_shield`,** called by every test helper that spawns. The spec asks for it "arranged by the test"; one helper is the smallest change to 700 tests.
21. **The before for this build is a new file of reply fingerprints from 9f7ade9** (`replies-before-3d3.json`); `clash-before-3d2.json` is left byte-identical and only checked.
22. **Calibration may touch only the three new server knobs.** Any existing knob would move outcomes the owner approved on 2026-11-16.
23. **Task 1 reads the server's last word, not a new message:** the browser already holds the frame that emptied the hand; only the swing was not reading it. What is drawn still waits for the cut's reveal.
