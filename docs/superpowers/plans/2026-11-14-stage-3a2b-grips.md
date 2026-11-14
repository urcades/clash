# Stage 3A-2b: Grips (one hand or two) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The sword, mace, morning star and spear can each be held in one hand or two, switched with `Q`; two hands hit harder, quicker and deeper with their own swings, and a body that loses a hand keeps a two-handed weapon in the other.

**Architecture:** A grip is how many `holds` rows name the item (one row is one hand, two rows are two), which the wire and the browser already read. The numbers and shape of a weapon's *other* grip are new seed rows beside today's, found by name (`<kind>-2h` / `<kind>-1h` attacks, an optional `<weapon>-1h` shape row), so today's rows and the `Weapon` struct are untouched and the recorded sword cannot move. The browser gets two new swing styles (two-handed blade, one-handed spear) chosen by weapon and grip.

**Tech Stack:** Rust (`game/src`, crate `duel`, fold3), plain JS (`game/client`), `cargo test -p duel`, `node --test game/client/test/`, `node game/client/tools/swing-keys.mjs`.

**Spec:** `docs/superpowers/specs/2026-11-13-stage-3a-clone-attacks-design.md`, section 5b and section 8 "3A-2b, grips". Built on 3A-2 (`docs/superpowers/plans/2026-11-14-stage-3a2-either-hand.md`). Code maps: `.superpowers/sdd/2026-11-14-stage-3a2-either-hand/interface-digest.md` and `builder-check-grips.md` (line numbers predate 3A-2; verify).

## Global Constraints

- Do not modify `.reference/fold3` or `../fold3`. Never touch ports 8090, 8095, 8096 or the repo's `data/`; checks use 8097/8098 and scratch data.
- Server: no floats stored; views cannot read tuning or the clock; one transaction per strike, swap or grip change.
- Client: plain JS, no libraries, no build step; tested logic lives in pure modules, not `main.js`.
- **The grip a weapon has today keeps today's rows and behaviour exactly.** No existing `weapons` or `attacks` row is edited; the `Weapon` and `Attack` structs gain no field. `a_sword_strike_is_unchanged`, `sword-paths.json`, `sword-contact.json`, `the_broadsword_row_is_one_plain_edged_zone` and `swing-keys.mjs check` pass untouched.
- Default grips: spear two-handed; sword, mace, morning star one-handed. Dagger: one-handed only. Gloves and the bare fist: no grip.
- While the right hand grasps, a one-handed grip is in the right hand; a two-handed grip is right hand rear, left hand ahead (spear) or left hand below the right on the handle (sword, mace, morning star).
- The strike line and every frame keep their layout. One new request line: `grip <1|2>`. `FORMAT_VERSION` 34 → 35; `SCHEMA_VERSION` stays 11.
- Naming rule (server and client agree on it): for a weapon whose default grip is `d` and other grip is `g`, the other grip's attack rows are `(<weapon>, "<kind>-<g>h")` for kind `light`, `heavy`; its shape, when it differs, is the weapon row `"<weapon>-<g>h"`. A weapon *has* the other grip exactly when its `light-<g>h` attack row exists.
- The key is `Q`. A grip cannot change during a swing or its recovery.
- Works in all three views. After any `main.js` change the page is loaded in a browser with no console errors.
- Commit trailer: `Co-Authored-By: <the model that wrote it> <noreply@anthropic.com>`.

## Review Focus

1. **`Q` pressed during a swing, during recovery, with the panel open, with one hand, with the dagger, gloves or bare fists** — nothing changes, a brief notice only where the weapon has two grips (Tasks 2, 4, 7).
2. **A strike naming the wrong grip's attack** (a stale browser, or a click sent before the `holds` frame of a grip change arrives) — refused by the server with a quiet refusal, never resolved with the other grip's numbers (Task 3; quiet in Task 4).
3. **Losing the right hand while two-handed** — the weapon ends in the left hand, one row, drawn and swung there; losing the left leaves it in the right (Tasks 3, 7).
4. **Reset and reload** — R gives each weapon its default grip; a reload shows the stored grip (Tasks 2, 7).
5. **Swapping weapons while two-handed** — the old weapon leaves both hands exactly once; the new one arrives in its default grip (Task 2).

---

### Task 1: Seed rows for the other grip (server data)

**Files:** Modify `game/src/arms.rs`, `game/src/schema.rs` (`FORMAT_VERSION` 35 and its tests).

**Interfaces — Produces:**
- `pub fn other_grip(weapon_hands: u8) -> u8` (1 ↔ 2).
- `pub fn grip_attack(kind: &str, grip: u8, default: u8) -> String`: `kind` when `grip == default`, else `"{kind}-{grip}h"`.
- `pub fn grip_shape(weapon: &str, grip: u8, default: u8) -> String`: `weapon` when default, else `"{weapon}-{grip}h"` (the caller falls back to `weapon` when that row is missing).
- `pub fn base_kind(attack: &str) -> &str`: strips a `-1h`/`-2h` suffix.
- New attack rows (base_momentum, windup, active, recover), seeded as today's row with force × 4/3, wind-up and active × 5/6, recovery × 5/4 for a new two-handed grip:
  - `broadsword/light-2h` 117, 150, 133, 325; `broadsword/heavy-2h` 667, 350, 167, 600
  - `mace/light-2h` 187, 217, 150, 425; `mace/heavy-2h` 1047, 433, 183, 750
  - `morning-star/light-2h` 213, 250, 158, 475; `morning-star/heavy-2h` 1040, 483, 192, 825
  - `spear/light-1h` 60, 183, 150, 240; `spear/heavy-1h` 68, 383, 183, 416 (force × 3/4, wind-up and active × 5/6, recovery × 4/5)
- New weapon shape row `spear-1h`: `grip_mm 1200, length_mm 1200, hands 1, speed_pm 250`, zones `[0,900) Blunt ht 15 area 2000; [900,1200) Piercing ht 6 area 1900 pointed` (the hand at the middle of the same 2.4 m spear). It is never an item.

- [ ] **Step 1: Failing tests** in `arms.rs`: `the_other_grip_has_rows` (each of the eight attack rows exists with the numbers above; `spear-1h` exists; dagger, gloves and fist have no `-1h`/`-2h` row); `todays_rows_are_untouched` (every row present before this task equals a literal copy of its old value); `grip_names` (`grip_attack("light", 2, 1) == "light-2h"`, `grip_attack("light", 1, 1) == "light"`, `grip_shape("spear", 1, 2) == "spear-1h"`, `base_kind("heavy-2h") == "heavy"`, `base_kind("heavy") == "heavy"`); `arms_json` lists the new rows; format version 35.
- [ ] **Step 2:** Run `cargo test -p duel --lib arms::` — fails.
- [ ] **Step 3:** Implement. Check everything that iterates `weapons` (item seeding, rack, client-facing frames) ignores `spear-1h` as it ignores `fist`.
- [ ] **Step 4:** Run `cargo test -p duel` — all pass.
- [ ] **Step 5:** Commit `feat(server): seed rows for each weapon's other grip`.

---

### Task 2: The grip is stored in `holds` and changed by a request

**Files:** Modify `game/src/bodies.rs` (`two_handed`, `hands_at`, `move_item`, `each_item_in_one_place`), `game/src/rack.rs` (`swap`, `hand_for`, new `grip`), `game/src/wire.rs` (`ClientMsg::Grip(u8)`, parse), `game/src/session.rs` (dispatch, rate), `game/tests/server.rs`.

**Interfaces:**
- Consumes: Task 1's naming functions.
- Produces:
  - `pub(crate) fn grip_of(tx, body: BodyId, item: ItemId) -> Result<u8>` in `bodies.rs`: the number of `holds` rows of `body` naming `item` (0 when not held).
  - `pub(crate) fn set_grip(tx, body, item, grip: u8, hand: u8) -> Result<()>`: writes the rows for that grip (`grip == 2`: both hands, `items.at = Held { hand: RIGHT }`; `grip == 1`: only `hand`), upserting kept rows and removing the other; never remove-then-write the same key.
  - `move_item(tx, item, to)` to `Held { body, hand }`: the weapon's **default** grip (`weapons[..].hands`), unless only one hand is given by the caller's new argument or helper for a one-handed take of a two-handed-default weapon (the spear with one hand).
  - `pub fn grip(db, body, grip: u8, now_ms) -> Result<(), String>` in `rack.rs`, one write transaction. Refusals, in order: `grip` not 1 or 2 → `a grip is 1 or 2`; no held (non-worn) weapon → `nothing held to grip`; the weapon lacks that grip → `the {name} has no {one|two}-handed grip`; already in that grip → `Ok` with no write; still recovering → `body {body} is still recovering for {} ms` (as `swap`); `grip == 2` and a hand cannot grasp → `both hands must grasp to hold the {name} in two`.
  - Wire: `grip 1` | `grip 2` → `ClientMsg::Grip(n)`; anything else → ``a grip line is `grip 1` or `grip 2` ``. Session: rate as `swap` (4 per second, `slow down`), label `grip: `, body `PLAYER`.
  - `swap` (`hand_for`): a weapon whose default grip is two-handed and that has a one-handed grip is taken one-handed in the able hand when only one hand grasps (replaces `both hands must grasp to take the {name}` for the spear); with both hands it is taken in its default grip.
  - The `holds` frame is unchanged: two lines naming one item are two hands.

- [ ] **Step 1: Failing tests** (`rack.rs`, `bodies.rs`, `wire.rs`):
  - `the_sword_goes_to_two_hands_and_back`: `grip(2)` → holds `[(PLAYER,LEFT,1),(PLAYER,RIGHT,1)]`, `items[1].at == Held{PLAYER,RIGHT}`; `grip(1)` → `[(PLAYER,RIGHT,1)]`; `each_item_in_one_place` holds after each.
  - `the_spear_goes_to_one_hand_and_back`; `the_dagger_has_one_grip` (exact text `the dagger has no two-handed grip`); `gloves_and_bare_hands_have_nothing_to_grip` (`nothing held to grip`).
  - `two_hands_need_two_grasps` (text above; nothing changes); `a_grip_waits_for_recovery`; `the_same_grip_writes_nothing` (no subscription fires).
  - `one_hand_takes_the_spear_one_handed` (right hand out → `Held{LEFT}`, one row); `both_hands_take_each_weapon_in_its_default_grip`.
  - `a_swap_out_of_two_hands_frees_both` (two-handed sword, take the mace: sword at its rack place, holds exactly the mace's one row).
  - `a_reset_gives_default_grips`.
  - wire: `parses_a_grip_line` (`grip 1`, `grip 2`; `grip 3`, `grip`, `grip 1 2` refused).
  - `tests/server.rs`: `a_grip_change_sends_holds` (send `grip 2`, the next `holds` frame has both lines; `grip 2` again sends nothing; a refusal arrives as `error\ngrip: …`).
- [ ] **Step 2:** Run — fails. **Step 3:** Implement; rewrite the checker so a held item has one or two rows and two only when the weapon has a two-handed grip (default or other). **Step 4:** `cargo test -p duel` — all pass (update 3A-2's spear-refusal tests to the new rule). **Step 5:** Commit `feat(server): a grip is stored in holds and changed by a grip request`.

---

### Task 3: Strikes use the grip's rows; a lost hand keeps the weapon in the other

**Files:** Modify `game/src/strike.rs` (`apply` row lookups, `cannot_strike`, `release`, tests).

**Interfaces:**
- Consumes: `grip_of`, `set_grip`, Task 1's naming functions.
- Produces:
  - In `apply`, after `holds_weapon`: `grip = grip_of(attacker, item)`; the request's `attack` must equal `grip_attack(base_kind(attack), grip, default)`, else refuse **`the {weapon} is held in {one hand|two hands}`**. The attack row is looked up by the request's `attack` as today; the weapon shape used for the blade's zones is `weapons[grip_shape(weapon, grip, default)]` when that row exists, else `weapons[weapon]`.
  - The `strikes` row and the `Death` record store the request's `attack` name (`heavy-2h`), so recovery reads the right row with no other change.
  - `release`: a held item drops only when **no** hand holding it still grasps and stays on the body. When some do and some do not, the failed hands' rows are removed and the item becomes one-handed in the remaining hand (`set_grip(.., 1, remaining)`); it drops as today when none remain. An unconscious body still lets go of everything.
- `cannot_strike` for a two-handed grip still needs both holding hands (after `release` a failed hand no longer holds).

- [ ] **Step 1: Failing tests** in `apply_tests`:
  - `a_two_handed_sword_hits_harder`: same path, roll 1000, charge 0: `broadsword/heavy-2h` in two hands reports starting momentum 667/500 of `heavy` in one (within integer rounding) and removes more voxels of the clone's upper arm.
  - `the_wrong_grips_attack_is_refused`: one-handed sword + `heavy-2h` → `the broadsword is held in one hand`; two-handed + `heavy` → `the broadsword is held in two hands`; nothing changes.
  - `a_one_handed_spear_uses_its_own_shape`: a blade path whose piercing zone lies at 900–1200 mm from the base wounds with the point in the one-handed grip, and the same path in the two-handed grip (point at 1300–1600) does not touch the target with the point.
  - `recovery_follows_the_grip_that_struck`: after `heavy-2h` the next strike is refused until 600 ms + its wind-up; after `heavy`, 480 ms.
  - `losing_the_left_hand_keeps_a_two_handed_sword_in_the_right`; `losing_the_right_hand_moves_a_two_handed_sword_to_the_left` (one row `(PLAYER, LEFT)`, `items.at == Held{PLAYER, LEFT}`, no item body on the floor); `losing_both_drops_it_once`; `a_two_handed_spear_survives_a_lost_hand` (replaces `a_two_handed_weapon_drops_once`'s expectation; keep a both-hands-lost case).
  - `an_unconscious_body_lets_go_of_a_two_handed_weapon`.
- [ ] **Step 2:** Run — fails. **Step 3:** Implement. **Step 4:** `cargo test -p duel` — all pass, `a_sword_strike_is_unchanged` untouched. **Step 5:** Commit `feat(server): strikes resolve with the grip's rows; a lost hand keeps the weapon`.

---

### Task 4: The browser knows the grip (pure modules)

**Files:** Modify `game/client/weapons.js`, `input.js`, `net.js` (only if a message type is needed: none expected), `mortal.js`, `rack.js`, `attack.js` (`style`, `canSwing` only); tests beside each.

**Interfaces:**
- Produces:
  - `Weapons.grips(arms, weaponId) -> number[]`: `[1]`, `[2]` or `[1, 2]` by the naming rule (default from `row.hands`; gloves and `fist` → `[]`).
  - `Weapons.swingFor(arms, holds, body, kind) -> { weapon, row, def, item, hands, hand, bare, grip, attack }`: `grip` = `hands`; `attack` = the wire name (`heavy-2h`); `def` = that attack's row; `row` = the grip's shape row when one exists, else the weapon's.
  - `Weapons.gripLine(n) -> "grip 1" | "grip 2"`; `Weapons.nextGrip(arms, held) -> 1 | 2 | null` (the other grip, or null when the weapon has one grip or nothing is held).
  - `Attack.style(row, grip)`: `"blade2"` for a non-pointed, non-soft weapon in two hands; `"spear1"` for the spear's shape in one hand; otherwise as today (`grip` absent → today's answer).
  - `Attack.canSwing(weapon, kind, grasp, hand, grip)`: two hands need both grasps; one hand needs `hand`'s.
  - `Input`: one-shot `KeyQ` → `Input.takeGrip(i) -> boolean` (ignored with the panel open, a modifier, or a repeat).
  - `Mortal.quietRefusal` also matches `strike: the .* is held in (one hand|two hands)`; `Rack.errorKind` treats `grip: slow down` and `grip: … still recovering` as hidden and other `grip:` errors as shown 2000 ms.
  - `Rack.offer`: the spear with one grasping hand is offered (`take: true`) now that it has a one-handed grip; a weapon with only a two-handed grip would still read `the <name> needs both hands`.
- [ ] **Step 1: Failing tests** for each line above (truth tables; `swingFor` for a two-handed sword gives `attack: "heavy-2h"` and the `-2h` def; for a one-handed spear gives `row === arms.weapons["spear-1h"]`; for an old server with no `-2h` rows gives today's answer and `nextGrip` null).
- [ ] **Step 2:** Run — fails. **Step 3:** Implement. **Step 4:** `node --test game/client/test/` — all pass. **Step 5:** Commit `feat(client): the browser reads and asks for a grip`.

---

### Task 5: Two-handed swings for the sword, mace and morning star (`attack.js`, the swing tool)

**Files:** Modify `game/client/attack.js`, `game/client/tools/swing-keys.mjs`, `tools/swing-metrics.mjs`; Test: `game/client/test/two-hands.test.mjs` (new).

**Interfaces:**
- Consumes: `Attack.style(row, grip)` = `"blade2"`.
- Produces:
  - `STYLES.blade2 = { keys: ARM_KEYS_2H, spans: SPANS_2H, stabs: … }` with variants `slash`, `sweep`, `backhand`, `stab`, `lunge`, `cleave`, `chop`. `Attack.variant(move, "blade2")`: as the blade's, except every grounded **heavy** that is not the lunge is `cleave` (the caller passes the kind; add a `kind` argument defaulting to today's behaviour). The air attack stays `chop`.
  - The right arm's keys are in the same six-row, six-angle form as `ARM_KEYS`, so everything that reads a keyed swing (path, aim tables, reticle) works unchanged.
  - `Attack.offHand(rig, angles, weapon, state, clock)`: places the left palm on the handle below the right hand (toward the pommel) by two-bone IK each frame, eased on and off like `twoHands`; `Attack.offHandGap(rig, bones, weapon) -> metres` (distance from the left palm to its spot on the handle) for tests and the tool.
  - `swing-keys.mjs`: `search <variant> --two` and `check` cover the two-handed keys; a two-handed swing passes when, at every one of 24 instants: the left palm reaches its spot within 0.03 m, both arms are inside joint limits, and the figures below hold.
- Acceptance figures (the "wider arcs, body turning into them" of the design, measured by the tool against the same weapon's one-handed swing of the same name): tip travel across the active stage ≥ 1.25 × the one-handed swing's; waist twist range ≥ 1.3 ×; the blade crosses the aimed height within the one-handed tolerance; `cleave` starts with the tip above and behind the head (tip height ≥ head top, behind the shoulders' plane) and ends below hip height in front, travelling within 15° of the body's forward-vertical plane.

- [ ] **Step 1: Failing tests** in `two-hands.test.mjs`: `every_two_handed_swing_keeps_the_left_hand_on` (`offHandGap` ≤ 0.03 m at 24 instants × sword, mace, morning star × light, heavy × every variant × pitch 0, 0.4); `two_handed_swings_stay_inside_joint_limits` (both arms); `two_handed_arcs_are_wider` (the two figures above); `a_grounded_heavy_is_a_cleave` and `the_lunge_and_the_air_chop_are_kept`; `the_cleave_comes_from_overhead`; `one_handed_swings_are_untouched` (a one-handed swing's `apply` output equals a recorded copy made before this task for mace and morning star; the sword is covered by `sword-paths.json`); `aim_tables_are_kept_apart` (`measuredTable` for `blade2` and for `blade` of the same kind and variant do not share a cache entry: key by style).
- [ ] **Step 2:** Run — fails. **Step 3:** Extend the tool, search the keys, implement. If a variant cannot keep the left hand on within limits after a real search (say how many iterations and the best gap), stop and report rather than loosening a figure. **Step 4:** `node --test game/client/test/`, `swing-keys.mjs check` — pass. **Step 5:** Commit `feat(client): two-handed swings for the sword, mace and morning star`.

---

### Task 6: One-handed spear strokes (`attack.js`)

**Files:** Modify `game/client/attack.js`, `tools/swing-keys.mjs` (`spear-refs` for the new reference arm); Test: `game/client/test/spear-one.test.mjs` (new).

**Interfaces:**
- Consumes: `Attack.style(row, 1)` = `"spear1"`; the `spear-1h` shape row; 3A-2's mirror (`swing.hand`, `mirrorVariant`).
- Produces: `STYLES.spear1` with the spear's six variants (`thrust`, `lunge`, `jab-left`, `jab-right`, `draw-thrust`, `plunge`) as one-arm strokes of the palm at the shaft's middle: reach (palm travel) 0.75 × the two-handed stroke's, the shaft kept within 5° of the stroke line through the active stage; a one-hand carried pose (shaft couched under the forearm, point forward and slightly up); `aimPitch` and the aim list cover `spear1`; left-handed by the 3A-2 mirror (not a separate set).
- [ ] **Step 1: Failing tests**: `one_handed_strokes_are_straight` (5°), `…_are_shorter` (0.75 ± 0.05), `…_stay_inside_joint_limits`, `the_left_arm_is_free` (`apply` leaves the left arm as the base pose; `twoHands`/`offHand` are not applied), `a_left_handed_spear_is_the_mirror` (as 3A-2's mirror test, 1e-6 m), `the_point_drives_in` (`Attack.drivesIn` true along the shaft), `the_carried_spear_points_forward`, `two_handed_spear_strokes_are_untouched` (recorded copy).
- [ ] **Step 2:** Run — fails. **Step 3:** Implement. **Step 4:** all client tests and `swing-keys.mjs check` pass. **Step 5:** Commit `feat(client): the spear in one hand`.

---

### Task 7: Wire it into the game, and document it (`main.js`)

**Files:** Modify `game/client/main.js`, `hud.js` (only if the notice needs it), `clone.js` (carry by grip); docs: arena design (new section 22), `README.md`.

**Behaviour:**
- `Q`: when `Weapons.nextGrip` is non-null, no swing is running and the body is not locked, send `Weapons.gripLine(next)`; during a swing or recovery show the notice `finish the swing first`; with one grasping hand and a weapon that has two grips show `needs both hands`; otherwise nothing. A change is confirmed by the `holds` frame, never assumed. A brief notice names the new grip: `two hands` / `one hand`.
- Swings, the reticle, overhead aim, the strike line (`attack` from `swingFor`), stage times and recovery use the grip's rows; `aimSwing` is rebuilt when weapon, hand **or grip** changes.
- Drawing: two-handed sword, mace or morning star → `Attack.offHand` for the player and the clone; one-handed spear → no second hand, carried pose of `spear1`; two-handed spear as today. A hand that is lost while two-handed lets go and the weapon stays in the other (left-handed if the right went).
- The test key `H` still takes the right hand (useful here to see a two-handed weapon stay in the left).
- [ ] **Step 1:** Implement. **Step 2:** all three suites and the tool pass.
- [ ] **Step 3: Play it** (port 8097, scratch data; screenshots `t7-*.png` in the plan's workspace) and report each as seen / forced / not checked:
  1. Sword: `Q` to two hands — both hands on the handle in third person and overhead; light and heavy swings; a heavy is the overhead cleave; the wound is deeper than the one-handed heavy on the same part (say the voxel counts).
  2. `Q` back to one hand: swings, reticle and aim exactly as before.
  3. Mace and morning star in two hands; dagger: `Q` does nothing.
  4. Spear: default two hands as before; `Q` → one hand, couched carry, shorter jabs that wound; `Q` back.
  5. `Q` during a swing and during recovery: notice, no change.
  6. Two-handed sword, `H` takes the right hand: the sword stays, now in the left hand, and swings left-handed one-handed; `Q` shows `needs both hands`.
  7. Two-handed spear, lose a hand: kept one-handed.
  8. One hand only: hold E on the spear takes it one-handed.
  9. Overhead view: hover aim with a two-handed slash and a one-handed spear jab lands on the hovered part.
  10. First person: the off hand does not block the view more than the gloves do.
  11. R and a reload: default grips after R; the stored grip after a reload.
  12. No console errors in any view.
- [ ] **Step 4: Document** (arena design section 22: the naming rule, the rows, `grip` line and refusals, the two styles, known and left, a judge-by-eye list: how much harder two hands feel, the cleave, the recovery cost, the one-handed spear's reach, the off hand's look). README: `Q`, counts, FORMAT 35.
- [ ] **Step 5:** Commit `feat(client): grips in play; docs`.

---

## Self-review notes

- Section 5b, line by line: which weapons (Tasks 1, 4); the key and default grip, remembered until the weapon changes (Tasks 2, 7); one hand ⇒ one-handed, a lost hand keeps the weapon, the spear usable one-handed (Tasks 2, 3, 6, 7); more force, faster, deeper, today's grip unchanged, numbers as rows (Tasks 1, 3); each grip's own swings (Tasks 5, 6); the recovery cost (Task 1's rows); the free hand does nothing (no task: nothing to build); the server is the authority (Tasks 2, 3); the clone uses the same rules and keeps its default grip (Tasks 3, 7; choosing is 3E); a lost hand drawn letting go (Task 7).
- Not built: choosing which hand holds, a second item, a left-handed two-handed grip (two hands are always right-rear), the clone changing grip.
- Order: 1 → 2 → 3 on the server beside 4 → 5 → 6 in the browser, then 7.
