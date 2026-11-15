# Stage 3D-1: two hands — implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Each hand holds its own item. Left click is the left hand's attack and right click the right's, light by default and heavy with `X` held; an empty hand punches; `E` + click takes or puts down with a chosen hand; with two weapons `F` raises the heavier one.

**Architecture:** The server's `holds` already keys by (body, hand), places one solid per held item and drops only the item whose hand let go. What changes on the server is everything that found "the body's weapon" by name: a strike may name its hand (an optional tail, so every recorded line stays valid), the bare fist becomes per hand, a take names a hand and gives up only that hand's item, and the guard and the swinging state are credited to one item, not to whichever was met. Nothing stored changes shape: no format bump and no new knob. In the browser, holding becomes per hand in `weapons.js`, `bout.js` and `hands.js`, a press carries a hand, and `main.js` draws and wires a second item. One swing at a time per body, as today.

**Tech Stack:** Rust (crate `duel`, fold3 at `.reference/fold3`), plain JS client (no libraries, no build), `cargo test -p duel`, `node --test game/client/test`.

**Spec:** `docs/superpowers/specs/2026-11-15-stage-3d-per-hand-and-shields-design.md`, sections 4, 5, 9 (what applies before shields), 10, 12, 13 "3D-1", 14 and 16. It wins over this plan where they disagree; report the disagreement.

**Checked against:** commit 3467870 (branch `stage-3b` mid-build: 3B-1 and 3B-2 Tasks 1-4 in; 3B-2 Tasks 5-6 and all of 3B-3 not built). Every file:line below was read there, most of them by the builder check (`.superpowers/sdd/2026-11-15-stage-3d/builder-check.md`, Part 2). **None may be relied on until Task 0 has refreshed them against the merged 3B.**

**Required reading for every task:** `docs/HANDOFF.md` sections 1-3 and whatever it has gained since; the builder check above, Part 2 sections A to E and I; the master design's sections for 3A-2, 3A-2b, 3B-1, 3B-2 and 3B-3; the ledgers of the 3B-2 and 3B-3 builds under `.superpowers/sdd/`.

## Global Constraints

- Nothing changes for a body holding one item or none. Pinned, untouched and green: `a_sword_strike_is_unchanged`, `a_blow_is_resolved_the_same_whoever_throws_it`, `sword-paths.json`, `sword-contact.json`, `one-handed-poses.json`, `two-handed-spear-poses.json`, `player-strike-lines.json` (`the_players_strike_lines_are_unchanged` rebuilds lines and compares bytes), `clone.bin`, `game/tests/fixtures/blades.json`, `clash-lines.json`, `clash-lines-clone.json`, and every fixture 3B-2 Task 6 and 3B-3 added (Task 0 lists them). If one fails, stop and report. Nothing is re-recorded in this plan.
- Every recorded strike line stays valid as input: the new tails are optional, and the browser leaves them off whenever the body they concern holds one item or none.
- No format bump, no schema bump, no new tuning knob. A task that finds it needs one stops and reports.
- One rule for both bodies on the server; no player/clone branch. An honest browser is assumed, as in 3B.
- One swing at a time per body. No task adds a second swing record.
- A solid is never larger than the thing drawn. The browser's `Bout.wielded` and the server's `wield::held_by` name the same items in the same hands and grips.
- Server: no floats stored; views cannot read tuning or the clock; one transaction per strike, take and put-down.
- Client: no libraries, no build step. Logic goes in loadable modules with tests; `main.js` is wiring. After any `main.js` change the client suite passes (it has the parse test) and the page loads in a browser with no console errors.
- `node game/client/tools/swing-keys.mjs check` passes; no limit in it changes.
- Poses stay inside the joints' limits (`Rig.clamp` changes nothing).
- Never touch `.reference/fold3`, `../fold3`, ports 8090/8095/8096 or the repo's `data/`. Builders: 8097 (server writer), 8098 (client writer); reviewers 8099; scratch data folder; stop by pid, never `pkill`. One writer per file at a time: Tasks 1-3 are the server writer's, in order; Tasks 4-6 the client writer's, in order, and may run beside them; Task 7 needs 1-6; Task 8 runs alone.
- Play is judged at real 60 frames a second on the real clock; calibration and recipes are tried exactly as written, with the keys named.
- Commit trailer: `Co-Authored-By: <your model name> <noreply@anthropic.com>`.

## Calls made while planning

These are the planner's, not the owner's.

1. **The strike's hand** is an optional tail ` h <0|1>` (0 left, 1 right), after the targets and after the `w` tail when there is one. Absent, the striking item is found as today. The browser sends it only when the attacker holds two different items, or throws a bare punch while its other hand holds something.
2. **What the struck body's weapons are doing** gains one entry form in the `w` tail: `<body> H <hand> <attack> <charge_pm>`, "this hand's item is swinging, anything else this body holds is carried". The browser sends it in place of `S` only when that body holds two different items. `C` and `S` mean what they mean today.
3. **The guarding item is derived, not stored:** of a guarding body's held items, the one with the greatest `guard::weight`; the right hand's on a tie; the gloves count as one item on both hands. Only that item is credited as guarding; the other is carried. The browser makes the same choice from the same numbers.
4. **The stored clash and guard rows do not gain a hand in 3D-1.** With one swing at a time and any strike lowering the striker's guard (3B-2), nothing in this build can tell. They gain it in 3D-3, where a thrust from behind one's own raised shield first needs it. (The spec's section 4 puts the sentence under 3D-1; this is a planning call on timing only.)
5. **A take names a hand** as a last word: `swap [<body>] rack <place> [<0|1>]`, `swap [<body>] floor <id> [<0|1>]`. Without it: an empty hand, the right first; both full, the right; one weapon in two hands is given up whole, as today.
6. **A put-down** is `put [<body>] <0|1> <home|feet>`. The browser says `home` when the body is within the rack's reach (the test `Rack` already makes for an offer), `feet` otherwise. `home` with the item's place taken, or an item with no home, falls to the feet.
7. **Where an item given up by a take goes:** a take from the rack sends it to its own rack place, as now (the feet if it has none or it is taken); a take from the floor puts it at the feet. "At the feet" is today's mechanism for a homeless item: a new item body at the identity transform, which the browser places and reports the rest of.
8. **A named-hand take with one weapon in two hands** keeps that weapon in the other hand in its one-handed grip when it has one, and gives it up when it has none. A two-handed-by-default weapon taken while the other hand stays full is held one-handed if it has that grip, else refused with today's `the other hand is not free`.
9. **The buttons:** mouse 0 is the left hand, mouse 2 the right; `Z` and `G` the same for a browser without the pointer lock; `X` held when the press goes down makes it heavy (`Input.HEAVY_KEY`, one constant). Holding the press charges. While `E` is held a press is a take or a put-down and never an attack.
10. **`E` alone** fires by itself after its half second, as today. A press during the hold fires at once for that hand and ends the hold.
11. **A hand that is gone or cannot grasp** does nothing on its button. A hand that holds nothing and can make a fist punches with the bare fist's rows, one arm only when the other hand holds something; with both hands empty the punch is today's.
12. **A weapon in two hands, and the gloves:** either button swings a two-handed weapon; each button punches with its own glove.
13. **Two items carried:** when both hands hold different items, each one-handed blade-style or short item is carried low at its own side (a new carried family, `side`, mirrored for the left). A lone item keeps today's carry bit for bit. The change eases over the 150 ms the grip change uses (`Hands.carryBlend`, per hand).
14. **The reticle** shows the swing of the hand whose button was pressed last; the right until one is.
15. **Stains:** the second held item keeps its own stains if the browser's paint store takes a second blade body with nothing stored changing; otherwise it shows none, and that goes under "Known and left".
16. **The clone:** its weapon hand is the right if that holds a weapon, else the left; `K` and `L` swing it. It re-arms from the floor when it holds no weapon, into an empty hand (a named-hand take). **`N` is a test key** that steps the clone through two loadouts by body-named takes from the rack: its sword alone; its sword and the dagger in its left hand. (The spec's loadout key is 3D-3's; it is brought forward because nothing else gives the clone two items.)
17. **`Q`** acts on the right hand's item if it has two grips, else the left's; with the other hand full it is refused with today's text, shown as the HUD's swap line.

## Review Focus

- **Recorded lines stay byte for byte.** The `h` tail and the `H` entry must be absent for a body with one item, a two-handed weapon, the gloves, or bare hands. → Task 1 `a_strike_with_no_hand_is_resolved_as_before`, Task 5 `one_item_sends_no_hand`, the pins.
- **Two items of the same kind** (two maces): every lookup by weapon name is wrong for them. → Task 1 `two_maces_strike_each_from_its_own_hand`, Task 5 `two_items_of_one_kind_are_two_entries`, Task 7 play (c).
- **The two sides agree on what is held and what guards.** `Bout.wielded` against `wield::held_by`; `Guard`'s choice against the server's. A pose that raises one arm while the server credits the other is a silent miss. → Task 3 `the_heavier_item_guards`, Task 6 `the_browser_and_the_server_pick_the_same_guarding_hand` (figures from a shared table in both tests), Task 8 recorded lines.
- **A hand lost while holding two.** Only its item drops; a swing in progress with that hand ends as a severed swing does today; the other item's carry eases back to the lone pose; the lost hand's button is dead and the other still does light and heavy. → Task 1 `a_ruined_left_hand_does_not_stop_the_right_hands_weapon`, Task 5 `a_hand_that_cannot_act_gets_no_swing`, Task 7 play (e).
- **`E` and the buttons.** A click during `E` never attacks; letting go of `E` while a button is still down starts no swing; a button already charging when `E` goes down keeps charging and takes nothing; with the pointer unlocked `Z`/`G` do what the buttons do. → Task 4 tests, Task 7 play (d).
- **A take never loses an item.** Every path through `swap` and `put` leaves each item in exactly one place (`each_item_in_one_place`), including a refused two-handed take, the gloves over two items, and a put-down at a taken home. → Task 2 tests.
- **Nothing changes with one item.** `Attack.apply`, `Clone.finish`, `Hands.carryBlend` and the carried pose for a body holding one item are bit-identical. → Tasks 5 and 6 "unchanged" tests and the pins.

---

### Task 0: Refresh against the merged 3B

No code. The plan was written before 3B-2 and 3B-3 finished.

**Files:**
- Write (workspace, not the repo): `.superpowers/sdd/<date>-stage-3d1-two-hands/refresh.md`

- [ ] **Step 1:** confirm 3B is merged to `main` on the owner's word and branch `stage-3d` from it. Run `cargo test -p duel`, `node --test game/client/test/`, `node game/client/tools/swing-keys.mjs check`; record the counts. (At 3467870: lib 517 + 15 ignored and server 62, counted by grep, not run; client 790, run.)
- [ ] **Step 2:** record `FORMAT_VERSION` and `SCHEMA_VERSION` (38 and 13 at 3467870; `game/src/schema.rs`, pinned in `arms.rs`), the knob count and its four pins (93; `tuning.rs` ×3, `game/tests/server.rs`), the `FILES` count in `game/src/page.rs` (29; 30 once `guard.js` is in).
- [ ] **Step 3:** list every pinned fixture now in `game/client/test/fixtures/` and `game/tests/fixtures/`, and add any that 3B-2 Task 6 (`guard-lines.json`) and 3B-3 created to the Global Constraints' list.
- [ ] **Step 4:** re-verify, with file:line, each interface this plan names:
  - the guard: `guard::set`, `guard::weight`, `guard::Knobs`; `strike.rs`'s `defence` and `first_weapon_met`; whether a strike still lowers its striker's guard; the browser's `guard.js` (`Guard.wants`, `Guard.step`, `Guard.aim`), `Attack.guard`, `Attack.guardFamily`, and where `main.js` poses the guard;
  - the parry (3B-3): what it stores, whether the opened-up time is per weapon and grip, and anything it reads from "the body's weapon" that Task 3 must make per item;
  - the clash: `clash::State`, `clash::brings`, the `w` tail's parser and its word limits in `wire.rs`, `Bout.weaponState`;
  - the keys: what `X`, `G`, `Z`, `F`, `C`, `B`, `Q`, `E`, `N` do and which letters are free (`input.js`); every test, tool and recipe that presses `X` for a light or `G` for a heavy;
  - holding: `Weapons.held`, `Weapons.swingFor`, `Bout.wielded`, `Bout.weaponHand`, `carriedBy`, `Hands.carryBlend`, `Clone.weapon`, `Mind.decide`'s re-arm condition; `rack::swap`, `rack::hand_for`, `rack::grip`, `strike::held_item`, `holds_weapon`, `cannot_strike`.
- [ ] **Step 5:** write `refresh.md`: each count and each interface as found, and every place this plan's text is now wrong. The controller corrects the plan's figures from it before Task 1 is dispatched. A change in 3B that removes something a task depends on (for example the guard no longer being one row per body) is a stop: report to the controller, who rules or goes to the owner.

### Task 1: Server — a strike names its hand; the bare fist per hand

**Files:**
- Modify: `game/src/wire.rs` (strike parser `:440-545`, the limits `:387-402`), `game/src/strike.rs` (`apply`'s weapon and grip check `:1624-1641`, `cannot_strike` `:2935`, `holds_weapon` `:2958`, `held_item` `:2972`), `game/tests/server.rs`

**Interfaces:**
- `wire::Request` gains `hand: Option<u8>`; the parser takes ` h <0|1>` once, after the targets and the `w` tail, and refuses any other value (`a strike's hand is 0 or 1`). `MAX_TAIL_WORDS`, `MAX_STRIKE_WORDS`, `MAX_STRIKE_BYTES` grow by the two words.
- `strike::striking(tx, body, weapon: &str, hand: Option<u8>) -> Result<Striking, String>` replaces the name lookups: `Striking { item: Option<ItemId>, hands: Vec<u8>, grip: u8 }`. With `Some(h)`: the item in hand `h` must be a `weapon` (else `hand <h> does not hold the <weapon>`); `fist` needs hand `h` empty and on the body. With `None`: exactly today's result, including the left-first lookup and the fist only for a body holding nothing.
- `cannot_strike` asks only `Striking::hands` to grasp; the grip check reads `Striking::grip`.

- [ ] **Step 1: failing tests.** `wire.rs`: `parses_a_strike_with_a_hand`, `a_hand_tail_follows_the_weapon_tail`, `rejects_a_hand_that_is_not_0_or_1`, `a_strike_without_a_hand_parses_as_before` (the existing `HEAD` line and every line of `player-strike-lines.json` give `hand: None`). `strike.rs`: `two_maces_strike_each_from_its_own_hand` (a mace in each hand of the player; `h 0` and `h 1` each resolve, each with the cadence and grip of its own item), `a_ruined_left_hand_does_not_stop_the_right_hands_weapon`, `a_named_hand_must_hold_the_named_weapon`, `an_empty_hand_punches_while_the_other_holds_a_sword` (`fist` with `h 0`, a sword in hand 1: accepted, resolved with the fist's rows), `a_fist_from_a_full_hand_is_refused`, `a_fist_with_no_hand_named_still_needs_empty_hands`, `the_grip_check_reads_the_named_hands_item` (a spear one-handed in hand 0 and a sword in hand 1: `light-1h` with `h 0` accepted, `heavy-2h` refused), `a_strike_with_no_hand_is_resolved_as_before` (every line of `player-strike-lines.json`, `clash-lines.json` and `clash-lines-clone.json` gives the same `Struck` as before this task; record the expected values from the code before changing it). `tests/server.rs`: `a_strike_from_the_left_hand_of_two_is_accepted_over_the_socket`.
- [ ] **Step 2:** run — fail. **Step 3:** implement.
- [ ] **Step 4:** `cargo test -p duel` all pass; pins untouched.
- [ ] **Step 5:** commit `feat(server): a strike names its hand; an empty hand punches beside a held item`.

### Task 2: Server — takes and put-downs per hand

**Files:**
- Modify: `game/src/rack.rs` (`hand_for` `:49`, `swap` `:117-240`, `grip` `:241-`), `game/src/wire.rs` (`parse_swap`, the four-word cut `:679-681`, `ClientMsg`), `game/src/session.rs` (dispatch, label, rate), `game/tests/server.rs`

**Interfaces:**
- `rack::swap(db, body, take: Take, hand: Option<u8>, now_ms) -> Result<(), String>` (calls 5, 7, 8). `rack::hand_for` gains what each hand holds and the hand asked for, and answers `Ok(Placed { hand, grip, give_up: Vec<ItemId>, regrip: Option<(ItemId, u8 /*hand*/)> })` or the refusal's text.
- `rack::put(db, body, hand: u8, to: PutTo, now_ms) -> Result<(), String>`, `enum PutTo { Home, Feet }` (call 6). Refused: a body that is not the player or the clone, dead or unconscious (the texts `swap` uses), an empty hand (`hand <h> holds nothing`), during the body's recovery (as `swap`). A put-down of one glove puts down the gloves. A weapon held in two hands is put down whole from either hand.
- `rack::grip` picks its item by call 17.
- Wire: `ClientMsg::Swap(BodyId, Take, Option<u8>)`; `put [<body>] <0|1> <home|feet>` → `ClientMsg::Put(BodyId, u8, PutTo)`, refusals labelled `put: …`, rate-limited with the swaps (`SWAPS_PER_SECOND`).

- [ ] **Step 1: failing tests.** `rack.rs`: `a_take_with_no_hand_goes_to_the_empty_hand_right_first`, `a_take_with_no_hand_and_both_full_swaps_the_right`, `a_take_with_no_hand_gives_up_a_two_handed_weapon_whole` (today's `a_swap_out_of_two_hands_frees_both` stays green), `a_named_hand_takes_and_leaves_the_other_hand_alone`, `a_named_hand_swaps_only_that_hands_item`, `a_take_from_the_rack_sends_the_item_given_up_home`, `a_take_from_the_floor_puts_the_item_given_up_at_the_feet`, `a_named_take_beside_a_two_handed_spear_leaves_it_one_handed`, `a_named_take_beside_a_two_handed_sword_leaves_it_one_handed`, `a_spear_taken_beside_a_full_hand_is_held_one_handed`, `the_gloves_give_up_both_hands`, `a_gloved_hand_takes_nothing_else_without_giving_up_the_gloves`, `a_hand_that_cannot_grasp_takes_nothing`, `put_down_at_the_rack_goes_home`, `put_down_away_goes_to_the_feet`, `put_down_home_falls_to_the_feet_when_the_place_is_taken`, `put_down_of_an_empty_hand_is_refused`, `q_acts_on_the_right_hands_weapon_else_the_left`, `every_take_and_put_leaves_each_item_in_one_place` (a table of twenty sequences over sword, dagger, mace, spear and gloves, checked with the invariant `each_item_in_one_place` uses). Every existing `rack.rs` test stays green unchanged, except any that pinned an item given up by a floor take going home: each such test is listed in the report with its old and new expectation. `wire.rs`: `parses_a_swap_with_a_hand`, `a_swap_without_a_hand_parses_as_before`, `parses_a_put`, `rejects_malformed_put_lines`. `tests/server.rs`: `a_take_into_the_left_hand_shows_both_items_in_the_holds_frame`, `a_refused_put_is_labelled`.
- [ ] **Step 2:** fail. **Step 3:** implement.
- [ ] **Step 4:** `cargo test -p duel`; server on 8097 with scratch data: `swap rack 4 0` then the `holds` frame shows the sword in hand 1 and the dagger in hand 0; `put 0 home`; stopped by pid.
- [ ] **Step 5:** commit `feat(server): take and put down with a chosen hand`.

### Task 3: Server — one item swings, one item guards

**Files:**
- Modify: `game/src/wire.rs` (the `w` tail `:502-527`), `game/src/clash.rs` (`WeaponState`), `game/src/guard.rs`, `game/src/strike.rs` (`defence` `:2086-2174`, `first_weapon_met` `:2181`, the helper `clash_figures`)

**Interfaces:**
- `clash::WeaponState` gains `SwingingHand { hand: u8, attack: String, charge_pm: i32 }`; the tail's `<body> H <hand> <attack> <charge_pm>` parses to it (call 2).
- `guard::guarding(held: &[(wield::Holding, i64 /*weight*/)]) -> Option<usize>` (call 3): the index of the item that guards.
- `strike::defence` credits `State::Swinging` only to the item in the named hand under `SwingingHand` (to every held item under `Swinging`, as today), and `State::Guarding` only to `guard::guarding`'s item; any other item met is `State::Carried`. Guard load, the push and being knocked open follow the guarding item only. With one held item every path is as before.

- [ ] **Step 1: failing tests.** `wire.rs`: `parses_a_weapon_tail_that_names_a_hand`, `the_s_and_c_entries_parse_as_before`. `guard.rs`: `the_heavier_item_guards` (sword + dagger: the sword; sword + mace: the mace; the figures printed), `a_tie_goes_to_the_right_hand`, `gloves_guard_as_one_item`, `one_item_always_guards`. `strike.rs`: `a_blow_on_the_swinging_hands_item_meets_a_swing_and_on_the_other_a_carried_one`, `a_blow_on_the_guarding_item_is_guarded_and_on_the_other_is_not` (sword + dagger guarding, the same blow placed on each: the sword's meeting is `S` or `B` with a push; the dagger's is the carried result, with no push and no load), `only_the_guarding_item_takes_load`, `with_one_item_every_clash_and_guard_example_is_unchanged` (every recorded clash and guard line, same `Struck`).
- [ ] **Step 2:** fail. **Step 3:** implement; `clash_figures` follows `defence`.
- [ ] **Step 4:** `cargo test -p duel`; pins untouched.
- [ ] **Step 5:** commit `feat(server): with two items, one swings and one guards`.

### Task 4: Client — the buttons are hands

**Files:**
- Modify: `game/client/input.js`, `game/client/test/input.test.mjs`, and every test, tool and recipe Task 0 listed that presses `X` for a light or `G` for a heavy

**Interfaces:**
- `Input.HEAVY_KEY = "KeyX"`; `HAND_BUTTONS = { 0: "left", 2: "right" }`; `HAND_KEYS = { KeyZ: "left", KeyG: "right" }`.
- A press outside an `E` hold sets the one-shot `i.attack = { hand, kind }` (`kind` "heavy" when `HEAVY_KEY` is down as the press goes down, else "light") and adds its code to `i.down`. `Input.takeAttack(i) → { hand, kind } | null`; `Input.attackHeld(i, hand) → boolean` (any code of that hand still down).
- A press while `KeyE` is held sets the one-shot `i.take = hand` instead and is not added to `i.down`. `Input.takeHand(i) → "left" | "right" | null`.
- `Input.heavyHeld(i) → boolean`. `releaseAll` lets go of everything, the modifier included. The panel, Ctrl/Meta/Alt and the pointer-lock rules are today's. The header comment is brought up to date.

- [ ] **Step 1: failing tests.** `left_click_is_the_left_hand_and_right_click_the_right`, `x_held_makes_the_press_heavy`, `x_pressed_after_the_click_does_not_change_it`, `x_alone_attacks_nothing`, `z_and_g_are_the_hands_without_the_lock`, `holding_a_press_is_held_for_its_hand_only`, `a_click_while_e_is_held_is_a_take_and_never_an_attack`, `letting_go_of_e_with_a_button_down_starts_no_attack`, `a_button_down_before_e_keeps_charging_and_takes_nothing`, `the_panel_and_modifiers_block_presses_as_before`, `everything_is_let_go_together`. Existing tests that pressed `KeyX` for a light move to `KeyG` or `KeyZ` by the hand they meant; each is listed in the report.
- [ ] **Step 2:** fail. **Step 3:** implement. `main.js` is not touched here; until Task 7 it reads the old names through a two-line shim the report names (`takeAttack(i).kind`), so the page still loads.
- [ ] **Step 4:** client suite; `swing-keys.mjs check`; the page loads on 8098, console clean.
- [ ] **Step 5:** commit `feat(client): each mouse button is a hand; X makes it heavy`.

### Task 5: Client — holding per hand

**Files:**
- Modify: `game/client/weapons.js`, `game/client/bout.js`, `game/client/rack.js`, tests `weapons.test.mjs`, `bout.test.mjs`, `rack.test.mjs`
- Create: `game/client/test/two-hands.test.mjs`

**Interfaces:**
- `Weapons.items(holds, body) → [{ hand: "left" | "right", item, weapon, grip }]`, each held item once, left first, a two-handed weapon at "right", the gloves once per hand in grip 1: what `wield::held_by` gives. `Weapons.heldIn(holds, body, hand) → entry | null`. `Weapons.held` keeps its meaning (the right's first) for callers not yet moved.
- `Weapons.swingFor(arms, holds, body, kind, hand, able)`: the swing of what `hand` holds; a bare-fist swing (`bare: true`, and `oneArm: true` when the other hand holds something) when that hand is empty; `null` when `able[hand]` is false (`able = { left, right }`: the hand is on the body and can grasp, as the existing capability frame says). With `hand` omitted, today's answer.
- `Weapons.pair(holds, body) → boolean`: two different items held.
- `Bout.wielded(arms, holds, id)` → one entry per `Weapons.items` entry. `Bout.weaponState(f, holds)` → today's value, or `{ hand, attack, charge }` when `Weapons.pair` (the swing's `hand`). `Bout.strikeLine` appends ` h <0|1>` under call 1 and writes the `H` entry under call 2; otherwise its output is byte for byte today's. `Bout.weaponHand` takes the met solid's index.
- `Rack.line(offer, hand)` → the swap line with the hand as its last word when `hand` is given; `Rack.putLine(hand, near) → "put <0|1> home" | "put <0|1> feet"`; `Rack.hold(state, held, dt, ask, key, take)` fires at once when `take` is a hand, and at `HOLD_S` as today otherwise; `Rack.hint(offer)` names both ways.

- [ ] **Step 1: failing tests.** `two-hands.test.mjs`: `items_lists_each_held_item_once_left_first`, `a_two_handed_weapon_is_one_entry_at_the_right`, `the_gloves_are_one_entry_per_hand`, `two_items_of_one_kind_are_two_entries`, `swing_for_a_hand_swings_that_hands_item`, `an_empty_hand_beside_a_sword_gets_a_bare_swing`, `a_hand_that_cannot_act_gets_no_swing`, `swing_for_without_a_hand_is_as_before` (deep-equal against values recorded before the change for sword right, sword left, spear in two, gloves, bare). `bout.test.mjs`: `wielded_places_both_items` (sword + dagger: two solids, each within 3 mm of `Attack.blade` for its hand), `one_item_sends_no_hand`, `two_items_send_the_hand`, `a_bare_punch_beside_a_sword_sends_the_hand`, `the_struck_bodys_swinging_hand_is_named_only_for_a_pair`, `the_players_strike_lines_are_unchanged` green untouched. `rack.test.mjs`: `a_take_names_the_hand_asked_for`, `a_click_during_the_hold_fires_at_once`, `the_hold_alone_fires_at_half_a_second`, `a_put_down_says_home_near_the_rack_and_feet_away`, `the_hint_names_both_ways`.
- [ ] **Step 2:** fail. **Step 3:** implement.
- [ ] **Step 4:** client suite; pins green.
- [ ] **Step 5:** commit `feat(client): what each hand holds; lines that name a hand`.

### Task 6: Client — two arms posed: the side carry, the one-arm punch, which arm guards

**Files:**
- Modify: `game/client/attack.js`, `game/client/hands.js`, `game/client/guard.js` (3B-2's), `game/client/clone.js`, tests `attack.test.mjs`, `hands.test.mjs`, `guard.test.mjs`, `clone.test.mjs`
- Create: `game/client/test/pair-pose.test.mjs`

**Interfaces:**
- `Attack.CARRIES.side`: a one-handed blade-style or short item carried low at its own side, the grip beside the hip, the point forward and down (the owner's pictures: about 35° below level, turned 10° outward), solved as the other carried poses. `Attack.carryOf(weapon, grip, paired)` gives `"side"` for the `blade` and `short` styles when `paired`, and today's family otherwise.
- `Attack.carry(rig, angles, weapon, hand, grip, paired) → angles`: poses that hand's arm only; with `paired` false the result is bit-identical to today's carried pose. Called once per held item.
- A bare punch with `swing.oneArm` true poses the punching arm and the waist and leaves the other arm's joints as they were; `oneArm` false is today's punch bit for bit.
- `Hands.carryBlend` keeps one record per (body, hand) and eases each arm from the pose last shown over 150 ms when that hand's `{ item, grip, paired }` changes with no swing running.
- `Guard.hand(arms, holds, body, knobs) → "left" | "right" | null`: call 3, from `guard.momentum_pm` and `guard.length_pm` as the tuning frame gives them. `Attack.guard` is asked for that hand's item only; the other arm keeps its carry.
- `Clone.weapon(holds) → { hand, … }`: the right if it holds a weapon, else the left; `Clone.finish` poses every held item's carry, then the swing or guard of the one in use. With one item, not a bit changes.

- [ ] **Step 1: failing tests.** `pair-pose.test.mjs`: `a_lone_weapons_carry_is_unchanged` (deep-equal with `paired` false and absent, sword, mace, dagger, either hand), `a_pair_is_carried_low_at_the_sides` (sword right + dagger left, standing: each tip lower than its hand, each blade's middle 0.15 to 0.45 m to its own side of the centre line, the two solids at least 0.3 m apart everywhere), `the_side_carry_stays_inside_the_joint_limits` (standing, walking a whole stride, crouched), `the_left_side_carry_is_the_rights_mirror`, `a_swing_from_the_side_carry_starts_and_ends_without_a_jump` (the tip moves under 0.08 m between the last carried frame and the first of the windup, and between the last of the recovery and the carry, at 60 a second), `posing_both_arms_composes` (carry right then carry left equals carry left then carry right; a right-hand swing leaves the left arm's carry untouched, and the reverse), `a_one_arm_punch_leaves_the_other_arm_alone`, `a_two_arm_punch_is_unchanged`. `hands.test.mjs`: `each_hand_eases_its_own_change`, `taking_a_second_item_eases_the_first_to_the_side`, `losing_the_second_eases_it_back`. `guard.test.mjs`: `the_browser_and_the_server_pick_the_same_guarding_hand` (the table of Task 3's `the_heavier_item_guards`, same figures), `only_the_guarding_arm_is_raised`. `clone.test.mjs`: `the_clones_weapon_hand_is_the_right_else_the_left`, `finish_poses_both_carried_items`, `finish_with_one_item_is_unchanged`.
- [ ] **Step 2:** fail. **Step 3:** implement. If the side carry cannot satisfy the limits test and the "low at the sides" test together in some gait frame, keep the limits, relax the pose there, and report the frame and the figure.
- [ ] **Step 4:** client suite; pins green; `swing-keys.mjs check`.
- [ ] **Step 5:** commit `feat(client): two items carried at the sides; one arm punches, one arm guards`.

### Task 7: Client — two hands in play

**Files:**
- Modify: `game/client/main.js`, `game/client/mind.js`, `game/client/hud.js`, `game/client/paint.js` (only under call 15), `game/client/pieces.js` if a second dropped item needs it, tests `mind.test.mjs`, `hud.test.mjs`, `bout.test.mjs`

**Interfaces:**
- Consumes everything Tasks 1-6 produce.
- `Mind.decide`'s view: `me.armed` is "holds a weapon in either hand"; `me.hand` the weapon hand (Task 6); it asks for a floor weapon when not armed, with the empty hand named. Orders carry `hand`.
- `Bout.view` gives `me.reach`, `me.style` from the weapon hand's item.
- `main.js` wiring only: (1) the press: `Input.takeAttack` → `Weapons.swingFor(…, kind, hand)`; a `null` swing is dropped silently; `early` and `down` carry the hand (`Input.attackHeld(i, hand)`); a two-handed weapon and the gloves under call 12; (2) `carriedBy` per hand, `Attack.carry` per held item with `Weapons.pair`, `Hands.carryBlend` per hand; (3) a second weapon body per fighter, drawn, with its matrix from `Attack.blade` for its hand (free body ids beside 100 and 101, checked against `rack.js`'s 110-119 and the pieces' range); stains under call 15; (4) the dropped-item start place per held item, so a death or a lost hand drops each where it was; (5) the rack: `Input.takeHand` into `Rack.hold`'s `take`, `Rack.line(offer, hand)`, and with no offer in reach `Rack.putLine(hand, near)`; the swap line of the HUD shows `put:` refusals as it shows `swap:` ones; (6) the reticle under call 14, rebuilt when that hand's item, grip or pairing changes; (7) the guard: `Guard.hand` chooses the arm; (8) `Q` under call 17; (9) the clone: `Clone.weapon`'s hand for `K`, `L` and the mind's orders; `N` under call 16 (two `swap 2 rack …` lines; the HUD's top line names the loadout); (10) the solids the contact test uses are `Bout.wielded`'s, both items.

- [ ] **Step 1: failing tests.** `mind.test.mjs`: `the_mind_swings_its_weapon_hand`, `it_rearms_when_it_holds_no_weapon_naming_the_empty_hand`, `it_does_not_rearm_while_it_holds_a_weapon`. `hud.test.mjs`: `the_hint_offers_e_and_e_plus_click`, `a_put_refusal_shows_on_the_swap_line`. `bout.test.mjs`: `a_blade_that_meets_only_the_off_hand_item_sends_a_strike`, `the_view_reads_reach_and_style_from_the_weapon_hand`.
- [ ] **Step 2:** fail. **Step 3:** implement.
- [ ] **Step 4:** client suite; pins green. Page on 8098 at real 60 fps, keys and buttons only, all three views:
  - (a) with the sword, hold `E` at the dagger and left click: the dagger is in the left hand at once, both hang at the sides (screenshot `t7-pair-carry.jpg`); left click stabs with the dagger, right click cuts with the sword, `X` with each is its heavy, holding charges;
  - (b) `E` + right click at the mace: the sword goes to its rack place, the dagger stays; `E` + left click away from everything: the dagger lies at the feet; the right-hand mace's carry eases back to the lone pose;
  - (c) a mace in each hand: each button swings its own;
  - (d) a click during an `E` hold never swings; `E` alone still takes after half a second; unlocked, `Z` and `G` do what the buttons do;
  - (e) `H` (the clone takes your right hand) while holding sword and dagger: only the sword drops, right click does nothing, left click and `X` + left click still stab;
  - (f) the left hand empty beside a sword: left click punches with one arm and the sword arm stays;
  - (g) `F` with sword + dagger raises the sword; with sword + mace, the mace; `K` on it is stopped and pushes;
  - (h) `N`: the clone holds sword and dagger at its sides; a cut at its left flank meets the dagger and rings; `N` again: the dagger is back on the rack;
  - (i) `R`, a reload and death while holding two.
  Console clean.
- [ ] **Step 5:** commit `feat(client): two hands in play; E + click at the rack; N gives the clone a second item`.

### Task 8: Record, play at real 60 fps, document

**Files:**
- Create: `game/client/tools/record-pair-lines.mjs`, `game/client/test/fixtures/pair-lines.json` (pinned from here on)
- Modify: `game/src/strike.rs` (tests), `docs/superpowers/specs/2026-11-12-voxel-duel-arena-design.md` (a new numbered section, "Two hands (stage 3D-1)"), `README.md`

- [ ] **Step 1: record.** `record-pair-lines.mjs`, modelled on `record-clash-lines.mjs`: both bodies standing still, posed at 60 a second by the game's own code. Scenes: the player with sword right + dagger left throwing each hand's light and heavy at the clone's chest from 0.85 of that item's reach; the player's sword light at a clone holding sword + dagger, aimed to meet the dagger; the clone's sword light at a player guarding with sword + dagger, placed on each; the player's left bare punch beside a sword. Each entry keeps the line and which item the browser's contact test met first.
- [ ] **Step 2: pin.** Rust tests replay them: `a_recorded_left_hand_strike_resolves_with_the_daggers_rows`, `a_recorded_blow_on_the_off_hand_item_meets_a_carried_one`, `a_recorded_blow_on_a_pairs_guard_is_guarded_only_on_the_heavier`, `a_recorded_one_arm_punch_bruises_as_a_bare_punch_does`; and `the_server_places_a_pair_where_the_browser_does` (each recorded entry's solids from `wield::solids` within 5 mm of the browser's).
- [ ] **Step 3: play it** on 8098, real 60 fps, real clock, default knobs, keys and buttons as the README lists them (no positions set through a hook, no item given over the wire except by `N`). Report counts:
  - (a) two minutes against the fighting clone with sword + dagger: strikes by hand, how many the server refused and why, clashes;
  - (b) the same with `N` on (the clone holds sword + dagger): how many of the player's blows met its dagger, and whether any pinned-distance cut (1.0 to 1.3 m, chest) did;
  - (c) twenty takes and put-downs in a row at the rack and away from it, by hand: any refusal, any item not where the HUD says;
  - (d) Review Focus line 4 (a hand lost while holding two), from both sides: the player's hand by `H`, the clone's by cutting it.
- [ ] **Stop conditions: stop and report with the evidence, do not tune further or change code.**
  - S1: any pin is red, or a recorded line of an earlier stage changes.
  - S2: in (a), more than one strike in twenty is refused by the server for a reason the player could not see (a hand, a grip, a recovery the browser did not wait for).
  - S3: in (b), the clone's side-carried dagger is met by more than one in five chest cuts from 1.0 to 1.3 m in front (the 3B-1 open decision on the carried sword must not get worse; report the count either way).
  - S4: the two sides disagree on a solid by more than 5 mm, or on which item guards.
- [ ] **Step 4: docs.** The new section in the style of the 3B-1 one: what was built, stored data (nothing; say so), the calls (this plan's 1-17 and any made while building), what play showed, known and left, judge by eye. The judge-by-eye list includes at least: the side carry against the owner's pictures; whether `X` is reachable while strafing; whether two weapons with one swing at a time feel worth holding; the dead button of a lost hand; the one-arm punch; where a swapped-out item goes. README: Controls (the buttons, `X`, `Z`, `G`, `E` + click, `N`), the wire table (`h`, `H`, the swap's hand, `put`), the fixture list, the test counts. Every recipe is tried exactly as written before it is written.
- [ ] **Step 5:** all suites; `swing-keys.mjs check`; commit `feat: two hands; recorded and played`.
