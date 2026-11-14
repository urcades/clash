# Stage 3A-2: Either Hand Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A body takes up and swings a one-handed weapon with its left hand when the right cannot grasp, punches bare-fisted when it holds nothing, and punches with whichever hand is left.

**Architecture:** The server already stores and resolves holds per hand; it changes only in which hand a swap fills and in accepting an implicit bare-fist weapon. In the browser a left-handed swing is the right-handed swing computed as today and then mirrored about the body's centre plane (the trick the fists already use: the same joint values on the left arm are the mirror image), with the side-named variants exchanged first so the blade still travels the way the player asked. Nothing right-handed is recomputed, so the recorded sword does not move.

**Tech Stack:** Rust (`game/src`, crate `duel`, fold3), plain JS (`game/client`, no libraries, no build), `cargo test -p duel`, `node --test game/client/test/`.

**Spec:** `docs/superpowers/specs/2026-11-13-stage-3a-clone-attacks-design.md`, section 5 and section 8 "3A-2, either hand". Section 5b (grips) is **not** part of this plan. Code map: `.superpowers/sdd/2026-11-14-stage-3a2-either-hand/interface-digest.md` (line numbers there are from d154841).

## Global Constraints

- Do not modify `.reference/fold3` or `../fold3`. Never touch ports 8090, 8095, 8096 or the repo's `data/` folders; checks use 8097/8098 and a scratch data folder.
- Server: no floats stored; views cannot read tuning or the clock; one transaction per strike or swap.
- Client: plain JS, no libraries, no build step. `main.js` is never loaded by a test: logic that is tested lives in a pure module.
- The right-handed sword does not change: `a_sword_strike_is_unchanged`, `client/test/fixtures/sword-paths.json`, `sword-contact.json` and `node game/client/tools/swing-keys.mjs check` pass untouched. Every new parameter defaults to today's behaviour.
- With both hands working and a weapon in the right hand, play is exactly as before.
- While the right hand can grasp, weapons go to the right hand. No choosing a hand, no second item (3D).
- The spear needs two grasping hands (this plan; grips change it later).
- The strike line, the swap line and every frame keep their layout. `FORMAT_VERSION` goes 33 → 34 (new seed rows); `SCHEMA_VERSION` stays 11.
- Works in first person, third person and overhead.
- After any `main.js` change, `node --test game/client/test/parse.test.mjs` passes and the page is loaded in a browser with no console errors.
- Commit trailer: `Co-Authored-By: <the model that wrote it> <noreply@anthropic.com>`.

## Review Focus

1. **A click in the gap between losing the right hand and the new `holds` arriving** — no swing starts from a hand that holds nothing; no refusal is shown (Task 5, `losesSwing` test in Task 4).
2. **R while left-handed** — the weapon is back in the right hand and the reticle and overhead aim are those of a right-handed swing, not a cached left one (Task 3 aim test; Task 5 check).
3. **Overhead hover aim with a left-handed swing** — lands on the hovered part as the right-handed swing does (Task 3 test).
4. **Taking a second weapon with the left hand while one is already in it** — the old one goes home or to the floor, exactly once (Task 1 test).
5. **No hand that can grasp** — no punch, the rack and floor offer nothing, nothing is sent (Task 2 and Task 4 tests).

---

### Task 1: The server puts a weapon in the able hand

**Files:**
- Modify: `game/src/rack.rs` (`swap`, grasp block at 101-124; doc comment 48-57; tests 540-590)
- Modify: `game/src/strike.rs` (test helper `holding_item` at ~9435; new tests beside `losing_the_hand_drops_the_sword`)
- Modify: `game/tests/server.rs` (`swap_refusals_are_labelled` ~735)

**Interfaces:**
- Produces: `pub(crate) fn hand_for(weapon: &Weapon, left: bool, right: bool) -> Result<Option<u8>, String>` in `rack.rs`. `Ok(None)` means worn; `Ok(Some(hand))` is the hand a held weapon goes to. A two-handed weapon answers `Some(RIGHT)` (as `move_item` stores it).
- Produces (tests only): `holding_item_in(db, body, item, hand: u8)`; `holding_item(db, body, item)` stays and calls it with `bodies::RIGHT`.
- Refusal texts (after the `swap: ` label the session adds):
  - worn, neither grasps: `neither hand can take the {name}` (unchanged)
  - two-handed, not both: `both hands must grasp to take the {name}` (unchanged)
  - one-handed, neither grasps: `neither hand can grasp the {name}` (replaces `the right hand cannot grasp the {name}`)

- [ ] **Step 1: Failing unit tests for `hand_for`** in `rack.rs` tests:

```rust
#[test]
fn a_one_handed_weapon_goes_to_the_able_hand_right_first() {
    let sword = weapon("broadsword"); // helper: the seeded row
    assert_eq!(hand_for(&sword, true, true), Ok(Some(RIGHT)));
    assert_eq!(hand_for(&sword, false, true), Ok(Some(RIGHT)));
    assert_eq!(hand_for(&sword, true, false), Ok(Some(LEFT)));
    assert_eq!(hand_for(&sword, false, false), Err("neither hand can grasp the broadsword".into()));
    let spear = weapon("spear");
    assert_eq!(hand_for(&spear, true, true), Ok(Some(RIGHT)));
    assert_eq!(hand_for(&spear, true, false), Err("both hands must grasp to take the spear".into()));
    assert_eq!(hand_for(&weapon("gloves"), true, false), Ok(None));
}
```
(`hand_for` takes the name for its text however fits; keep the texts exact.)

- [ ] **Step 2: Failing swap tests** in `rack.rs`, using `signal(&db, RIGHT_HAND, false)` and `swap_ok`:
  - `the_left_hand_takes_the_mace_when_the_right_cannot`: after the right hand is knocked out and the sword has dropped or been sent home, `swap rack 1` gives `at(db, 3) == Place::Held { body: PLAYER, hand: LEFT }` and `holds == [((PLAYER, LEFT), 3)]`.
  - `a_left_handed_swap_sends_the_old_weapon_home`: holding the mace in the left, taking the dagger leaves the mace at `Place::Rack(1)` and one `holds` row.
  - `the_spear_still_needs_both_hands`: refused with the text above; nothing changes (`state` equal before and after).
  - Rewrite `the_hands_must_be_able_to_take_it` for the new one-handed text and behaviour.
- [ ] **Step 3: Run** `cargo test -p duel --lib rack::` — the new tests fail.
- [ ] **Step 4: Implement** `hand_for` and use it in `swap`; update the doc comments in `rack.rs` and `bodies.rs:155,174` that say a held weapon is in the right hand.
- [ ] **Step 5: Failing strike tests** in `strike.rs` `apply_tests` (use `holding_item_in(db, PLAYER, 1, bodies::LEFT)` and `clone_strikes`/`row_sweep_on`):
  - `a_left_hand_sword_strikes`: the player's strike with the sword in the left hand is accepted with the left grasp only (right hand knocked out).
  - `losing_the_left_hand_drops_a_left_hand_sword`: the clone severs the player's left forearm; one item body on the floor, no `holds` row for the player.
  - `losing_the_right_hand_keeps_a_left_hand_sword`: severing the right forearm leaves `holds == [((PLAYER, LEFT), 1)]`.
- [ ] **Step 6: Run** `cargo test -p duel` — all pass (expect these three to pass without production changes; if one fails, fix `release`/`cannot_strike` and say so in the report). Update `swap_refusals_are_labelled` in `tests/server.rs` to the new text.
- [ ] **Step 7: Commit** `feat(server): a swap takes the able hand, right first`.

---

### Task 2: Bare fists on the server

**Files:**
- Modify: `game/src/arms.rs` (`weapons()` `; 6` → `; 7`, `ATTACKS` `; 12` → `; 14`, new `pub const BARE: &str = "fist"`, tests at 353-470)
- Modify: `game/src/strike.rs` (`holds_weapon` ~2481, `cannot_strike` ~2445, tests)
- Modify: `game/src/schema.rs` (`FORMAT_VERSION` 34 and its tests)
- Modify: `game/tests/server.rs` (one strike-line test)

**Interfaces:**
- Produces: weapon id `fist`, never an item, never on the rack or in `holds`. Seed row: `Weapon { grip_mm: 0, length_mm: 90, hands: 1, speed_pm: 150, zones: [ [0,90) Blunt, half_thickness 38, contact_area 300, soft ] }`; attacks `fist/light` and `fist/heavy`, seeded at `attack(60, 100, 120, 160)` and `attack(140, 220, 140, 260)` and then calibrated by Step 4.
- Rule: a strike naming `fist` is "held" exactly when the attacker has **no** `holds` row; it needs at least one grasping hand. Refusals: holding anything → `not holding fist` (existing text); no grasp → `body {id} cannot grasp fist` (existing text).
- The `Weapon` struct gains no field (a pinned test compares the sword row whole).

- [ ] **Step 1: Failing tests** in `strike.rs` `apply_tests`:
  - `an_unarmed_body_punches`: after the player's holds are removed, `Request { weapon: "fist", attack: "light", variant: "jab", ..light(path) }` on the clone's upper arm is accepted and a `strikes` row names `fist`.
  - `a_body_holding_a_weapon_has_no_bare_fist`: same request while holding the sword → `Err("not holding fist")`.
  - `a_body_with_no_grasp_cannot_punch`: both hands knocked out → `Err("body 1 cannot grasp fist")`.
  - `one_hand_is_enough_to_punch`: right hand knocked out, unarmed → accepted.
  - `a_bare_click_bruises_and_breaks_nothing`: for roll 850, 1000 and 1150, an uncharged `fist/heavy` at standing speed (`speed_mm_s: 0`) on the clone's forearm, upper arm, thigh and head leaves at least one bruise wound on the heavy and **no** `breaks` row, no piece, no severed wound; an uncharged `fist/light` breaks nothing either.
  - `a_bare_fist_is_weaker_than_a_glove`: same request with `gloves` worn vs `fist` unarmed: the starting momentum reported in the reply is lower for `fist`.
- [ ] **Step 2: Failing arms tests**: `seed_gives_seven_weapons_with_zones` (rename; `fist` in the id list, `hands` 2 only for spear and gloves, light and heavy rows for every weapon); `format_version_was_bumped` to 34; `arms_json` lists `fist` and `fist/light`.
- [ ] **Step 3: Implement.** `holds_weapon`: `if weapon == arms::BARE { return Ok(no holds row for LEFT or RIGHT) }` before the loop. `cannot_strike`: for `BARE` the grasps are the body's two grasp bits and any one is enough.
- [ ] **Step 4: Calibrate** the two `fist` attack rows so Step 1's bruise test passes at all three rolls, changing `base_momentum` only; record the final numbers and the margin (how much higher `heavy` could go before something breaks) in the report. If no `base_momentum` both bruises and never breaks, stop and report the scan instead of changing a rule.
- [ ] **Step 5: Integration test** in `tests/server.rs` `an_unarmed_player_punches`: with the player's sword swapped away (a test-side db write, as other tests do), the line `strike 1 fist light jab 0 0 220 …` gets a `struck` reply.
- [ ] **Step 6: Run** `cargo test -p duel` — all pass, including `a_sword_strike_is_unchanged`.
- [ ] **Step 7: Commit** `feat(server): an unarmed body punches bare-fisted`.

---

### Task 3: A left-handed swing is the right-handed one mirrored (`attack.js`)

**Files:**
- Modify: `game/client/attack.js`
- Modify: `game/client/overhead.js` (`beginSwing` passes the hand through)
- Test: `game/client/test/either-hand.test.mjs` (new), `attack.test.mjs:144`, `fists.test.mjs:160-175`, `weapons-swing.test.mjs:91`
- Modify: `game/client/tools/swing-keys.mjs` only if `check` needs a left-hand line (optional)

**Interfaces:**
- Consumes: the rig's mirrored joint sign (`rig.js:27-31,61`); `putArm`, `LEFT`, `LEFT_FINGERS`, `PALM_L` (attack.js ~1817, ~1993).
- Produces (all default to today's right-handed behaviour when `hand` is absent or `"right"`):
  - `swing.hand: "left" | "right"` for every style. `Attack.wield(swing, row, opts)` where `opts = { hand, grasp }`; for fists `opts.grasp = { left, right }` picks the fist.
  - `Attack.mirrorVariant(variant) -> string`: `sweep`↔`backhand`, `hook-stab-right`↔`hook-stab-left`, `jab-right`↔`jab-left`; every other name unchanged.
  - `Attack.fistHand(kind, grasp) -> "left" | "right"`: both grasp (or no `grasp`) → light left, heavy right; one grasps → that hand.
  - `Attack.canSwing(weapon, kind, grasp, hand) -> boolean`: fists → any grasping hand; else the grasp of `hand` (default `"right"`); a two-handed style needs both.
  - `Attack.apply(rig, angles, swing, t, weapon, hand)`: `hand` is used when `swing` is null (the carried pose); with a swing, `swing.hand` rules.
  - `Attack.blade(rig, bones, weapon, hand)` and `Attack.swordMatrix(rig, bones, weapon, voxelMetres, out, hand)`: left uses the left hand bone and the mirrored grip frame, the matrix kept right-handed (determinant +1) so the model is not drawn inside out.
  - `Attack.path(...)` follows `swing.hand`.
  - `Attack.aimPitch`, `measuredTable`, `stabLimits`: answer for a left-handed swing from its right-handed twin (same kind, `mirrorVariant(variant)`, hand right); caches stay keyed as today.

**Approach:** in `apply`, a left-handed non-fist swing is computed as its right-handed twin (variant mirrored) into the angles as today, then transferred: the left arm and fingers take the right arm's solved values, the right arm and fingers go back to what they held before the call, and the waist twist the swing added is negated. The carried pose mirrors the same way. The spear (two-handed) is never mirrored in this plan.

- [ ] **Step 1: Failing tests** in `either-hand.test.mjs` (load list as `weapons-swing.test.mjs`; rig from `tests/fixtures/poses.json`; `mirror(p)` negates the body-frame sideways coordinate):
  - `a_left_swing_is_the_mirror_of_its_right_twin`: for broadsword, mace, morning-star, dagger × light, heavy × every variant of the style × pitch 0 and 0.4 × 12 instants over the swing: `blade(left swing)` base and tip equal `mirror(blade(right twin))` within 1e-6 m in the body frame.
  - `the_blade_travels_the_way_the_player_asked`: for `sweep` and `backhand`, the sign of the tip's sideways travel across the active stage is the same for the left-handed and the right-handed swing of the same name.
  - `a_left_swing_leaves_the_right_arm_alone`: after `apply` with a left swing the right arm's and right fingers' angles equal their values before the call; replaces/generalises `apply_only_touches_the_right_arm_and_waist` (the right-handed case stays asserted).
  - `a_left_swing_stays_inside_joint_limits`: as `weapons-swing.test.mjs:91` for the left arm's parts.
  - `the_carried_weapon_mirrors`: `apply(rig, angles, null, 0, row, "left")` then `blade(..., "left")` is the mirror of the right-handed carry.
  - `the_weapon_matrix_is_right_handed_in_either_hand`: determinant of the upper 3×3 of `swordMatrix(..., "left")` is +1 within 1e-9, and its origin and long axis match `blade(..., "left")`.
  - `overhead_aim_is_the_same_for_either_hand`: `aimPitch(leftSwing, row, h, rig) === aimPitch(rightTwin, row, h, rig)` for heights 0.3, 0.9, 1.5 and for slash, sweep, stab; and asking for a left swing first then a right one (same rig and row) gives the right swing the value it has on a fresh rig (the cache is not poisoned).
  - `mirrorVariant_swaps_only_side_names` and `fistHand_uses_the_hand_that_is_left` (truth table: both → left/right by kind; only left → left for both kinds; only right → right for both).
  - `canSwing` truth table: sword in left hand with only the left grasp → true; sword in right hand with only the left grasp → false; fists with one grasp → true for both kinds; neither grasp → false; update `fists.test.mjs:170-171`.
- [ ] **Step 2: Run** `node --test game/client/test/either-hand.test.mjs` — fails.
- [ ] **Step 3: Implement** in `attack.js` per Interfaces and Approach; `Overhead.beginSwing(held, …)` passes `held.hand` and the grasp it is given into `wield`.
- [ ] **Step 4: Run** `node --test game/client/test/` and `node game/client/tools/swing-keys.mjs check` — all pass; `the_sword_is_unchanged` reports worst error < 1e-9 with no fixture edit.
- [ ] **Step 5: Commit** `feat(client): a left-handed swing is the right-handed one mirrored`.

---

### Task 4: Which hand, what is offered, what is worn (pure client modules)

**Files:**
- Modify: `game/client/weapons.js`, `game/client/rack.js`, `game/client/clone.js`, `game/client/mortal.js`, `game/client/input.js`
- Test: `weapons.test.mjs`, `rack.test.mjs`, `clone.test.mjs`, `mortal.test.mjs`, `input.test.mjs`, `gloves.test.mjs`

**Interfaces:**
- Consumes: `Attack.canSwing(weapon, kind, grasp, hand)`, `Attack.style(row)` (Task 3); weapon id `fist` in the `arms` frame (Task 2).
- Produces:
  - `Weapons.held(holds, body) -> { id, weapon, hands, hand } | null`; `hand` is `"right"` when the right hand holds it (or both do), else `"left"`.
  - `Weapons.BARE = "fist"`. `Weapons.swingFor(arms, holds, body, kind) -> { weapon, row, def, item, hands, hand, bare }`: when nothing is held and `arms.weapons.fist` exists it answers the bare fist (`item: null`, `bare: true`, `hands: 1`, `hand: "right"`); `null` only when a row is missing.
  - `Weapons.gloveHides(hasLeft, hasRight) -> number[]`: the glove model's part indices to hide (left is part 0, right part 1); `[]` when both hands are there.
  - `Rack.offer(target, weapons, grasp) -> { text, take }`: `take` is whether a swap may be sent. Texts: able → `hold E: take the <name>` (today's `Rack.hint`); two-handed weapon with one grasping hand → `the <name> needs both hands`, `take: false`; no grasping hand → `null` (nothing shown). `<name>` as `Rack.hint` writes it.
  - `Clone.weapon(holds, body = CLONE) -> { id, weapon, hand } | null`, either hand, right first; `Clone.carries/arm/finish` use its hand.
  - `Mortal.NAMES.fist = "punch"`; `Mortal.losesSwing` unchanged in shape (its `can` is computed by the caller with the swing's hand).
  - `Input`: `TEST_KEYS` gains `KeyH` → `takeTest` answers `"hand"`.

- [ ] **Step 1: Failing tests**
  - weapons: `held_names_the_hand` (`"1:1"` → right; `"1:0"` only → left; both rows same item → hands 2, right); `an_empty_hand_swings_the_bare_fist` (no holds → `{ weapon: "fist", bare: true, item: null }`, def is `arms.attacks["fist/light"]`); `no_fist_row_means_no_swing`; `gloveHides` table.
  - rack: `the_spear_with_one_hand_is_named_but_not_offered` (`{ text: "the spear needs both hands", take: false }`); `a_mace_with_only_the_left_hand_is_offered`; `no_hand_no_offer` (`null`); `both_hands_offer_as_before` (text equals `Rack.hint(target)`).
  - clone: `the_clone_carries_in_either_hand` (`"2:0"` only → `hand: "left"`; `carries` true).
  - mortal: `cause` wording with weapon `fist`, cause brain, contact blunt → `Skull crushed by a punch`; `a_click_before_the_new_holds_arrive_starts_nothing` (`losesSwing({ sent: false, stage: "windup", held: true, same: true, can: false })` is true).
  - input: `H asks for the test blow at the hand` (`takeTest` → `"hand"`, once; ignored with the panel open or a modifier).
  - gloves: with `gloveHides(false, true)` the left glove part is in the hide list and the right is not.
- [ ] **Step 2: Run** `node --test game/client/test/` — the new tests fail.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `node --test game/client/test/` — all pass.
- [ ] **Step 5: Commit** `feat(client): the holding hand, the bare fist and what the rack offers`.

---

### Task 5: Wire it into the game, and document it (`main.js`)

**Files:**
- Modify: `game/client/main.js`, `game/client/camera.js` (only if a lost hand's glove needs it), `game/client/pieces.js` (only if the hand matrix needs it)
- Modify: `docs/superpowers/specs/2026-11-12-voxel-duel-arena-design.md` (new section 21), `README.md` (keys, counts, FORMAT 34)

**Interfaces:**
- Consumes: everything Tasks 1-4 produce.
- Produces: no new module interface. Behaviour:
  - **Swing:** `makeSwing` uses `held.hand` and `{ left: leftGrasp, right: rightGrasp }` in `canSwing`, `beginSwing`, `loseSwing` and the reticle; `aimSwing` is rebuilt when the held weapon **or its hand** changes; `cutFrame`, `sendStrike` and the swing noise use the swing's hand; the strike line names `fist` for a bare punch and sends the variant the player asked for (not the mirrored name).
  - **Drawing:** the player's and the clone's weapon are drawn in the hand that holds them (`swordMatrix(..., hand)`); the carried pose is taken by that arm; `handWorks` treats the holding hand, not the right, as busy; `playerSwordAt`/`cloneSwordAt` follow the hand so a dropped weapon falls from it.
  - **Unarmed:** the body stands as today (arms down, no guard) and punches on a click; the arm rises over the wind-up with no pop. `wears()` stays false, so no gloves are drawn and the hands show.
  - **One hand:** with gloves or bare, both clicks punch with the hand that is left; the gloves' missing-hand part is hidden via `Weapons.gloveHides` (a hand counts as there while its part is on the body, limp or not).
  - **Rack and floor:** `swapFrame` and `drawHud` use `Rack.offer`; nothing is sent when `take` is false.
  - **Test key `H`:** the clone's sword makes one heavy horizontal blow through the player's right wrist (the left if the right hand is already gone), through `testStrike`'s path (attacker 2, reply queued under `Mortal.TEST`), so the right hand can be taken off in one press. `clone.evade` must be 0, as for `K`/`L`.

- [ ] **Step 1: Implement** the wiring above. Keep each change beside the code it replaces; no new globals where a per-body record exists.
- [ ] **Step 2: Run** `node --test game/client/test/`, `cargo test -p duel`, `node game/client/tools/swing-keys.mjs check` — all pass.
- [ ] **Step 3: Play it** on port 8097 with a scratch data folder (the builder's uncommitted `?tick` hook is allowed) and save screenshots to the plan's workspace as `t5-*.png`. Check and report each, with what was seen:
  1. Unhurt, sword in the right hand: light and heavy swings, reticle and overhead hover aim as before (compare a strike line with one from `main`).
  2. `H` takes the right hand: the sword falls from that hand; the hint offers the sword; hold E takes it in the left; it is drawn in the left hand in third person and overhead; light and heavy swings land on the clone and wound it.
  3. Left-handed `sweep` and `backhand` travel the same way across the screen as right-handed ones.
  4. Left-handed, overhead view: hover a part of the clone, click, the wound is on that part.
  5. The spear with one hand: `the spear needs both hands`, no progress ring, no `swap` sent.
  6. Mace and dagger in the left hand swing and wound.
  7. Unarmed (weapon lost, not picked up): both clicks punch; the clone is bruised, not broken; no error text.
  8. Gloves, then lose a hand: one glove drawn, both clicks punch with the hand that is left.
  9. Both hands gone: no swing, no hint, no error text.
  10. R while left-handed: sword back in the right hand; swing, reticle and overhead aim right-handed.
  11. Reload while left-handed: the weapon is drawn in the left hand at once.
  12. The page loads with no console errors in all three views.
- [ ] **Step 4: Document.** Arena design section 21: what was built, the swap rule and texts, the bare fist's numbers, the mirror rule, the `H` key, "Known and left", and a judge-by-eye list (how a left-handed swing reads, the bare punch's weight, standing unarmed with arms down). README: keys, test counts, FORMAT 34.
- [ ] **Step 5: Commit** `feat(client): either hand in play; docs`.

---

## Self-review notes

- Spec section 5, line by line: able-hand pick-up from rack and floor (Tasks 1, 4, 5); right-handed while the right grasps (Task 1); the spear rule and its hint (Tasks 1, 4, 5); a held spear dropped on losing a hand (already so: `release` drops a two-handed item when either hand fails; pinned by `a_two_handed_weapon_drops_once`); gloves (Tasks 3-5); bare fists (Tasks 2-5); the clone re-arming is 3A-3, but the clone is drawn and resolved in either hand here (Tasks 1, 4, 5), checked by forcing its holds.
- Not in this plan: grips (3A-2b), the clone picking anything up (3A-3), a left-hand spear.
- Calls made here, recorded in the design's section 8: the wire sends the variant the player asked for; an unarmed body stands with its arms down; the bare fist is a seventh weapon row named `fist` that is never an item; the `H` test key.
