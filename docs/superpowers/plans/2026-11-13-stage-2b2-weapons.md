# Stage 2B-2: Six Weapons, the Rack and Blunt Damage — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Five more weapons (mace, morning star, spear, dagger, gloves) chosen from a wall rack with hold-E, each leaving its own kind of damage: slices, tunnels, bruises, breaks that make a limb hang, and parts knocked off.

**Architecture:** A weapon becomes zones along its length, and the server decides cut, pierce or crush per voxel from the zone that met it and how the weapon was travelling. Blunt zones bruise skin, crush what is underneath, split skin only when heavy enough, and burst flesh that is already crushed; each voxel row gains one byte for its bruise level or dent direction. Breaks are worked out in the strike's transaction per limb segment and stop the part working; crushed muscle still holds a part on. Weapons become individual items with a place (a hand, a rack place, the floor), moved by one `swap` transaction. The browser draws each weapon from its zones, swings the one-handed ones with the sword's keyed poses, gets new keyed poses for the spear and the fists, hinges a broken limb at its break, and draws the rack and the hint.

**Tech Stack:** Rust (`game/src`, fold3 at `.reference/fold3`), plain JavaScript + WebGL2 (`game/client`, no libraries, no build), `cargo test --workspace`, `node --test game/client/test/`, `node game/client/tools/swing-keys.mjs`.

**Spec:** `docs/superpowers/specs/2026-11-13-stage-2b2-weapons-design.md` (builds on `2026-11-12-voxel-duel-arena-design.md` sections 14–16 and `2026-11-12-stage-2b1-severing-design.md`). Interface digest of the code as it stands: `.superpowers/sdd/2026-11-13-stage-2b2-weapons/interface-digest.md` (read its last section, "What this piece will collide with").

## Global Constraints

- Branch `stage-2b2`, cut from `stage-2b1`. Nothing is pushed.
- **The sword does not change.** Its seed numbers, and every test the digest lists under "Sword-pinning tests that must not change", stay as they are, apart from mechanical edits for new signatures. A sword strike must produce the same effects and momentum as before, voxel for voxel.
- No floats stored in fold3. One transaction per strike and per swap; refusals write nothing.
- In bulk moves, remove before writing; never write a key that sorts before many keys already removed in the same transaction.
- A change to a stored row, key or seed value bumps `FORMAT_VERSION` (16 today), +1 from whatever HEAD has, once per task that changes one. A new or changed view bumps `SCHEMA_VERSION`.
- Tuning knobs are `tuning::KNOBS` entries in thousandths; update the knob-count tests (41 today).
- Body ids: 1 player, 2 clone, 100 and 101 are browser sword bodies today, server-made bodies start at 1000. Browser-only bodies for weapons use ids 100–199.
- Client: no libraries, no build step; a new file goes into `page.rs` `FILES` in dependency order.
- Do not run `cargo fmt` on the workspace. Do not edit `.reference/`.
- Do not change how standing and walking feel. `motion.js` changes only where a task says so, and the gait, motion, attack and attack-hold test files stay unmodified unless a task names them.
- The server tests rigid parts; a limb dangling from a break is drawn hinged by the browser only. That mismatch is accepted in this piece.
- The owner plays a copy on port 8095: ports 8090, 8095, 8096 and every `data/` directory are off limits. Commit trailers name the model that wrote the commit.

## Review Focus

1. **A sword strike after all of this** gives byte-identical effects to before on the calibration scenes (Task 2 and Task 3 each assert it against recorded outcomes).
2. **A blunt blow that crushes bone across with muscle still present** leaves the limb attached and not working; only bursting the muscle frees it. And 2B-1's severing tests still pass with the one changed rule (Task 4).
3. **A weapon is always in exactly one place** across swap, drop on severing or grip loss, pick-up from the floor, eviction by the piece limit, reset and restart (Tasks 1 and 6).
4. **Bad input on the new messages and fields:** `swap` naming an empty place, a place out of range, a floor item that is not an item or no longer exists, a swap during a swing; a strike naming a weapon not held, or an attack kind that weapon lacks; a voxel record from an old client (Tasks 1, 6).
5. **Gloves can never open skin** at any momentum, roll, charge or knob setting (Task 3), and **a broken limb never makes the client exceed its bone array** however many parts are broken (Task 9).

---

### Task 1: Weapons as zones, items with places, and one more byte per voxel (server)

**Files:** Modify `game/src/schema.rs`, `arms.rs`, `bodies.rs`, `strike.rs` (only `apply`'s checks, `release`, and mechanical signature edits), `wire.rs`, `session.rs`, `paint.rs`/`sever.rs` only if signatures require, `game/tests/server.rs`.

**Interfaces — Produces:**
- `pub struct Zone { from_mm: i32, to_mm: i32, contact: Contact, half_thickness_mm: i32, contact_area: i32, pointed: bool, soft: bool, spikes: u8 }` (distances from the weapon's base, the end of the grip).
- `pub struct Weapon { grip_mm: i32, length_mm: i32, hands: u8 /* 1 or 2 */, zones: Vec<Zone> }`. `Weapon::zone_at(mm) -> Option<&Zone>`.
- Seed rows (provisional numbers; Task 5 calibrates all but the sword): `broadsword` = grip 120, length 900, hands 1, one zone `{0, 900, Edged, 2, 45, pointed: false, soft: false, spikes: 0}` (exactly today's behaviour); `dagger` length 280, one Edged zone, `pointed: true`; `spear` length 2100, hands 2, zones `{0,1800, Blunt, 15, 20}` and `{1800,2100, Piercing, 6, 4, pointed: true}`; `mace` length 700, zones `{0,520, Blunt, 12, 10}` and `{520,700, Blunt, 55, 60}`; `morning-star` length 850, zones haft `{0,660,…}` and head `{660,850, Blunt, 60, 55, spikes: 4}`; `gloves` length 110, hands 2, one zone `{0,110, Blunt, 45, 40, soft: true}`. Attack rows `light` and `heavy` for each.
- `pub struct VoxelRow { tissue, state, mark: u8 }` (0 for now). Wire voxel record becomes 7 bytes: `part, x, y, z, tissue, state, mark`.
- `pub type ItemId = u32;` `pub struct ItemRow { weapon: String, home: i32 /* rack place, −1 none */, at: Place }`, `pub enum Place { Held { body: BodyId, hand: u8 }, Worn { body: BodyId }, Rack(u8), Floor(BodyId /* the loose item body */) }`. `Arena.items: Table<ItemId, ItemRow>`, `Arena.holds: Table<(BodyId, u8), ItemId>` (value is now an item id). `pub const RACK_PLACES: u8 = 6;`
- Spawn and reset seed seven items: 1 broadsword home 0 held by the player's right hand; 2 broadsword home −1 held by the clone's right hand; 3 mace home 1, 4 morning-star home 2, 5 spear home 3, 6 dagger home 4, 7 gloves home 5, each on its rack place.
- `strike::apply` refuses (`strike: not holding <weapon>`) when the attacker holds no item of the named weapon; `strike::release` moves the item to `Place::Floor(new body)` and keeps `PieceRow.item` = the weapon id; `bodies::remove_piece` of an item body returns the item to its home place, or removes it if it has none.
- Frames: `arms` JSON gains `length_mm`, `hands`, `zones:[{from_mm,to_mm,contact,half_thickness_mm,contact_area,pointed,soft,spikes}]` and keeps `blade_mm` (= `length_mm`) for old readers; `holds\n<body> <hand> <item> <weapon>`; new `rack\n<place> <item or -> <weapon or ->` for places 0..5, on connect after `holds` and on change.

- [ ] **Step 1: tests.** `seed_gives_six_weapons_with_zones`; `the_broadsword_row_is_one_plain_edged_zone`; `seven_items_after_spawn_and_after_reset` (each in exactly one place; rack places 1–5 filled, 0 empty); `a_strike_with_a_weapon_not_held_is_refused`; `a_dropped_sword_is_an_item_on_the_floor` (`items[2].at == Floor(id)`, no `holds` row); `an_evicted_floor_item_goes_home_or_is_removed`; `voxel_records_are_seven_bytes`; connect order test updated (…, `holds`, `rack`, `stance`, `caps`); every sword-pinning test passes.
- [ ] **Step 2–4:** fail, implement, `cargo test --workspace` green. `FORMAT_VERSION` +1.
- [ ] **Step 5:** commit `feat(server): weapons are zones; items have places; a mark byte per voxel`.

### Task 2: Contact from geometry: edge, point, and which zone (server)

**Files:** Modify `game/src/strike.rs`, `wounds.rs`, `tuning.rs`.

**Interfaces — Consumes:** Task 1. **Produces:**
- The path's `base`→`tip` segment is the weapon from the end of the grip to its tip. `meetings_in` keeps, per met voxel, the position along the weapon `along_mm = t × length_mm` (mid of the clip's t0, t1) and the cosine between the weapon's axis and the travel of that point between this instant and the previous one.
- Per voxel the contact is: the zone at `along_mm`; a `pointed` zone is **piercing** when `|cos| ≥ strike.thrust_cos/1000` (default 820) and otherwise its own kind; a voxel met where no zone covers is ignored.
- **Piercing:** sheared like an edge (`m ≥ shear_y`), cost `shear_f × cut_cost × strike.pierce_cost/1000` (default 500) with no width binding; only voxels whose centre is within `half_thickness_mm + VOXEL_MM/2` of the weapon's axis line are met while piercing. When it cannot shear it stops, as an edge does.
- **Edged:** unchanged, voxel for voxel.
- `Outcome` gains `contacts: Vec<Contact>` parallel to `effects`.
- `wounds::opened` takes each removed voxel's contact: a wound whose removed voxels are mostly Piercing gets `min(class + 1, SPRAY)`.
- Knobs `strike.thrust_cos` 820, `strike.pierce_cost` 500.

- [ ] **Step 1: tests.** `a_sword_strike_is_unchanged` (run the calibration scenes and three `apply_tests` strikes and compare effects, momentum, left and stopped_pm with values recorded from the parent commit; put the recorded values in the test); `a_thrust_with_a_pointed_zone_pierces` and `the_same_zone_swung_across_cuts` (dagger row); `piercing_goes_deeper_than_cutting_for_the_same_momentum` (constructed block: at least 2× the depth, at most a 3×3 voxel cross-section removed); `the_spear_shaft_is_blunt_and_the_head_pierces` (which voxels each zone meets); `a_voxel_past_the_tip_or_before_the_base_is_not_met`; `a_puncture_bleeds_one_class_higher`.
- [ ] **Step 2–4:** fail, implement, green.
- [ ] **Step 5:** commit `feat(server): the zone and the direction of travel decide cut, pierce or crush`.

### Task 3: Blunt blows: bruise, crush, split, burst (server)

**Files:** Modify `game/src/strike.rs`, `schema.rs` (only if `Effect` storage needs it), `tuning.rs`, `wire.rs` (mark in changes), tests.

**Interfaces — Consumes:** Tasks 1–2. **Produces**, for voxels met by a Blunt zone (a stopped blade keeps today's crush branch unchanged):
- `enum Effect { Removed, Crushed, Bruised(u8), Dented(u8) }`; `apply` writes `mark`.
- Momentum reaching a voxel is `m` as today (thousandths), spread by the zone's contact area as today (`spread_pm`).
- **Skin and Fat:** never crushed by a `soft` zone. Otherwise crushed only if `m ≥ impact_y × spread_pm × blunt.split/1000` (default 4000, i.e. 4×). In every other case the voxel is **bruised**: `mark = max(old, level)` with level 1 if `m ≥ blunt.bruise_1`, 2 if `≥ blunt.bruise_2`, 3 if `≥ blunt.bruise_3` (defaults 20000, 60000, 150000 thousandths), and the blow continues inward after paying `impact_f × crush_cost × blunt.skin_cost/1000` (default 300) and the tissue's absorb.
- **Other tissues, Intact:** crushed if `m ≥ impact_y × spread_pm`, cost and absorb as today; `mark` = the dent direction (the travel direction quantised to one of 26 neighbours, 1..26).
- **Already Crushed:** if the zone is not soft and `m ≥ impact_y × spread_pm × blunt.burst/1000` (default 3000), the voxel is **burst**: `Removed`, cost `impact_f × crush_cost`; otherwise half cost as today.
- **Spikes:** a zone with `spikes = n` also removes, for up to n skin voxels it meets that are at least 2 cells apart, that voxel and up to 2 more along the travel direction if `m ≥ shear_y` of each (contact recorded as Piercing).
- A strike with any Removed effect (burst or spike) goes through freeing and wounds as today. A bruise never bleeds.
- Knobs `blunt.split`, `blunt.burst`, `blunt.skin_cost`, `blunt.bruise_1`, `blunt.bruise_2`, `blunt.bruise_3`.

- [ ] **Step 1: tests** on the constructed limb and block: `a_light_blunt_blow_only_bruises`; `a_harder_one_crushes_muscle_under_whole_skin`; `bone_breaks_under_whole_skin`; `a_very_hard_one_splits_the_skin`; `bruises_deepen_and_never_lighten`; `a_blow_on_crushed_flesh_bursts_it` and `burst_voxels_are_removed_and_can_free_a_part`; `a_soft_zone_never_crushes_skin_or_fat_at_any_momentum` (momentum up to i32::MAX, every knob at its bounds, roll and charge at maximum); `spikes_leave_small_holes_that_bleed`; `a_stopped_blade_crushes_exactly_as_before`; `crushed_voxels_carry_a_dent_direction`; `a_sword_strike_is_unchanged` still passes.
- [ ] **Step 2–4:** fail, implement, green. `FORMAT_VERSION` +1 if `Effect`/rows changed storage.
- [ ] **Step 5:** commit `feat(server): blunt blows bruise, crush, split and burst`.

### Task 4: Breaks, and what holds a limb on (server)

**Files:** Modify `game/src/sever.rs`, `strike.rs`, `schema.rs`, `caps.rs`, `wire.rs`, `session.rs`, `bodies.rs`, `tuning.rs`; create `game/src/breaks.rs`.

**Interfaces — Produces:**
- `sever::split`: a Crushed **Muscle** voxel is structural (it conducts and holds). Crushed bone and every other crushed tissue are not. `crushed_bone_does_not_hold` stays; add `crushed_muscle_holds`.
- Limb segments: upper arms, forearms, hands (per part) and, for each leg part, thigh and shin (split at the knee row). `pub struct Break { level: u8 /* 0 whole, 1 partly, 2 fully */, y: i16 /* part-local row of the break */ }`; `Arena.breaks: Table<(BodyId, PartIx, u8 /* segment 0 or 1 */), Break>` (rows only where level > 0).
- `breaks::of(cells_of_part, segment_rows) -> Break`: for each row (part-local y) of the segment count Intact bone voxels; `fully` if any row that had bone at spawn has none intact AND no face-connected path of Intact bone joins the segment's two ends; `partly` if not fully and some row has fewer than `break.partly/1000` (default 500) of its spawn count; `y` = the row with the least intact bone (ties: nearest the body).
- Recomputed in the strike transaction for every struck body with signal rows, for parts the strike touched; moved with voxels to a piece (re-keyed) or dropped when its part has no voxels left on that body; cleared by reset.
- `part_works` additionally requires no segment of that part to be `fully` broken (view reads `breaks`). So a fully broken forearm fails `GRASP`, a fully broken thigh or shin fails `STAND`.
- Frame `breaks\n<body> <part> <segment> <level> <y>`, on connect after `wounds` and on change.
- Knob `break.partly` 500.

- [ ] **Step 1: tests.** `crushed_muscle_holds` and `burst_muscle_frees`; `a_bone_crushed_across_is_fully_broken_and_the_part_stops_working` (real clone forearm: crush every bone voxel of one row; `GRASP_LEFT` false; nothing freed); `a_half_crushed_row_is_partly_broken_and_still_works`; `the_break_row_is_the_weakest`; `a_broken_shin_cannot_stand_and_a_broken_thigh_cannot_stand`; `a_break_moves_with_a_severed_piece_or_is_dropped`; `reset_clears_breaks`; every 2B-1 severing test passes unchanged except for expectations that depended on crushed muscle not holding (list each one changed and why in the report).
- [ ] **Step 2–4:** fail, implement, green. `FORMAT_VERSION` +1, `SCHEMA_VERSION` +1.
- [ ] **Step 5:** commit `feat(server): breaks per limb segment; crushed muscle holds a part on`.

### Task 5: Calibrate the five new weapons on the real body (server)

**Files:** Modify `game/src/arms.rs`, `strike.rs` (tests), `tuning.rs` (defaults of the new knobs only).

**Interfaces — Produces:** final seed numbers for dagger, spear, mace, morning-star and gloves (zones, attack rows) and final defaults for the `blunt.*`, `break.*`, `strike.thrust_cos`, `strike.pierce_cost` knobs, chosen so these hold on the real clone at rolls 850, 1000 and 1150, using realistic paths (the `realistic` helper; a thrust path for stabs). No sword number and no pre-existing knob default changes.

| Weapon, attack, charge | Target | Must | Must not |
|---|---|---|---|
| mace light, click | bare upper arm | bruise level ≥ 1 | crush bone |
| mace heavy, click | upper arm | bruise level 3 at the centre; bone partly broken | fully break at roll 850; free anything |
| mace heavy, full | upper arm | bone fully broken, arm not working | free the arm |
| mace heavy, full | wrist | hand freed, flung ≥ 1.5 m/s | — |
| mace heavy, full | shin | shin fully broken, cannot stand | free the leg |
| mace heavy, full | head | not alive (brain crushed) | remove any skull skin |
| morning-star heavy, click | upper arm | as the mace click, plus 2–4 punctures and ≥ 1 wound | — |
| spear light, click (thrust) | chest | tunnel ≤ 4 voxels deep, stops at bone or before | reach an organ |
| spear heavy, full (thrust) | chest | reaches Heart or Lung; a wound of class spurt or higher | remove more than a 3×3 cross-section |
| spear heavy, full (thrust) | head | not alive | — |
| spear, any | target inside 0.9 m of the hands (shaft contact) | at most bruise level 1 | crush or remove |
| dagger light, click (slash) | upper arm | removes skin and some muscle | reach bone |
| dagger heavy, full (stab) | neck | a spray wound | sever the neck |
| gloves light, click | jaw (head, low front) | bruise level ≥ 1 | crush anything |
| gloves heavy, full | ribs (torso side) | at least one rib row partly broken or crushed bone voxels ≥ 3 | crush or remove skin or fat |
| gloves heavy, full | forearm | bone partly or fully broken | free anything |

Also a printed table (ignored test) of strikes per second and of damage per strike for each weapon, light and heavy, click and full charge.

- [ ] **Step 1:** write the table above as `weapons_on_the_real_body` (one case per row × three rolls) and a scan test (ignored) that prints margins, in the style of `calibration_on_the_real_body`.
- [ ] **Step 2:** run, see failures.
- [ ] **Step 3:** tune seed rows and the new knobs until every row holds with a margin; where a row cannot hold at any setting, stop and report the scan (do not weaken the row).
- [ ] **Step 4:** green; sword-pinning tests untouched. `FORMAT_VERSION` +1 (seed values changed).
- [ ] **Step 5:** commit `feat(server): the five new weapons calibrated on the real body`.

### Task 6: The swap (server)

**Files:** Modify `game/src/bodies.rs`, `wire.rs`, `session.rs`, `strike.rs` (cadence helper only), tests; create `game/src/rack.rs`.

**Interfaces — Produces:**
- Client → server: `swap rack <place>` and `swap floor <item body id>`. Errors `error\nswap: <why>`.
- `rack::swap(db, body, target, now_ms) -> Result<(), String>`, one transaction, body 1 only:
  - Refused: place ≥ 6; an empty place; a floor id that is not an item body; the attacker's last strike not yet recovered (`ready_at`); the right hand cannot grasp (and for a two-handed weapon, either hand).
  - The taken item goes to the hands (`Held` right hand; two-handed: `holds` rows for both hands; gloves: `Worn`, `holds` rows for both hands).
  - The item given up goes to its own home place; with no home (`home == −1`) it becomes a floor item: a new item body with `PieceRow { kind: Item, at: the zero transform, rested: false }` that the browser places at the player's feet and reports the rest of, as it does for dropped items today.
  - Taking from the floor removes that item body (`remove_piece` without sending the item home).
  - Taking the gloves when holding a weapon sends the weapon home; taking a weapon when wearing gloves sends the gloves home.
- The `holds`, `rack` and `pieces` forwarders carry the change. Reset restores the seven starting places.
- The clone never swaps.

- [ ] **Step 1: tests.** `taking_the_mace_puts_the_sword_on_its_own_place` (place 0 filled, place 1 empty, `holds (1,1)` = mace item); `taking_the_spear_fills_both_hands`; `gloves_are_worn_and_the_weapon_goes_home`; `a_homeless_weapon_is_put_on_the_floor` (pick up the clone's dropped sword, then take the mace: the clone's sword becomes a floor item again; the player's own sword is still on place 0); `picking_up_from_the_floor_removes_the_item_body`; the refusals (each writes nothing); `every_item_is_in_exactly_one_place` after a random sequence of 200 swaps, drops and resets (seeded); `a_restart_keeps_the_places`; end-to-end frames in `tests/server.rs`.
- [ ] **Step 2–4:** fail, implement, green. `FORMAT_VERSION` +1 if rows changed.
- [ ] **Step 5:** commit `feat(server): hold E swaps the held weapon with the rack or the floor`.

### Task 7: The browser follows: records, weapons from zones, the held weapon (client)

**Files:** Modify `game/client/net.js`, `voxels.js`, `main.js`, `attack.js`, `cut.js`, `pieces.js`, `clone.js`, `paint.js`, tests; create `game/client/weapons.js`, `game/client/test/weapons.test.mjs`; `game/src/page.rs`.

**Interfaces — Consumes:** Task 1's frames. **Produces:**
- `Net.decode`: 7-byte voxel records (`mark`); `arms` with zones; `holds` lines with item and weapon; `rack`; `breaks` (Task 9 uses it).
- `window.Weapons = { model(weapon, voxelMm) -> voxel list, colours(weapon), held(holds, body) -> {id, weapon, hands} | null, reach(weapon, voxelMm), zoneAt(weapon, mm) }`: a model per weapon built from its zones (sword as today; dagger short blade with a point; spear a thin shaft and a leaf head; mace a haft and a flanged head; morning star a haft and a spiked ball; gloves none).
- `main.js`: no `WEAPON` constant. The player's weapon comes from `holds` for body 1; the clone's from body 2. One voxel set per weapon type, used for the hand, the rack and floor items (an item is drawn as its own weapon). `Attack.blade(rig, bones, weapon)` runs base→tip over `length_mm`; the strike names the held weapon and its attack row; nothing is swung with no weapon held.
- `Cut.reach` uses the thickest zone; contact and preview test the whole weapon segment as today.
- The 2A/2B-1 behaviour with the sword is unchanged: every existing client test passes with mechanical updates only.

- [ ] **Step 1: tests.** decode tests for each frame; `each_weapon_has_a_model_as_long_as_its_row`; `held_reads_holds` (one-handed, two-handed, worn); `the_strike_names_the_held_weapon`; `an_item_is_drawn_as_its_own_weapon`; `no_weapon_no_swing`.
- [ ] **Step 2–4:** fail, implement, `node --test game/client/test/` green.
- [ ] **Step 5:** commit `feat(client): any weapon in the hand, drawn from its zones`.

### Task 8: Bruises, crushed flesh and dents you can see (client)

**Files:** Modify `game/client/voxels.js`, `render.js`, `main.js`, tests.

**Interfaces — Produces:**
- Bruise colours on Skin and Fat by `mark` 1..3: mixes toward `[150,60,70]`, `[95,40,85]`, `[45,25,55]` by 0.5, 0.7, 0.85. Blue-purple, so it cannot be mistaken for blood paint (`[107,8,10]`) or the sore red near a cut (`[115,26,26]`). Bruise is part of the voxel's base colour (set in `Voxels.exposed`); paint tints on top.
- Skin over crushed tissue (the voxel one step inward along the surface normal is Crushed) is darkened a further 15 % and drawn dented.
- Dents: a new per-instance attribute `aPush` (a signed byte triple, in 1/16 voxel) offsets the cube: a Crushed voxel is pushed 5/16 of a voxel along its stored dent direction; skin over crushed tissue 3/16 along the inward normal.
- A change of `mark` or `state` re-colours through the existing rebuild; no new per-frame work.

- [ ] **Step 1: tests.** `bruise_levels_have_their_colours_and_are_not_red` (hue check: blue channel ≥ red × 0.55 at levels 2–3); `paint_still_tints_over_a_bruise`; `a_crushed_voxel_is_pushed_along_its_dent`; `skin_over_crushed_flesh_is_dented_and_darker`; `an_unmarked_body_draws_exactly_as_before` (colours and positions byte-identical to the fixture run on the parent commit).
- [ ] **Step 2–4:** fail, implement, green.
- [ ] **Step 5:** commit `feat(client): bruises, crushed flesh and dents`.

### Task 9: A broken limb hangs from its break (client)

**Files:** Modify `game/client/rig.js`, `voxels.js`, `render.js`, `motion.js` (slack only), `main.js`, `hud.js`, tests.

**Interfaces — Consumes:** Task 4's `breaks` frame. **Produces:**
- Up to 8 extra bones for breaks (`Rig.BREAK_BONES = 8`; the shader arrays grow from 18 to 26; every `BONES`-sized buffer follows). A fully broken segment gets a break bone: voxels of that segment beyond row `y` (away from the body) follow it; it hinges at the centre of row `y` like the knee does, hangs toward the ground from wherever the limb is (limp, eased over 0.2 s), and swings a little with the body's motion (a damped pendulum, two angles). Children of the part (hand below a broken forearm, foot below a broken shin) follow the break bone.
- More than 8 full breaks: the 9th and later are not hinged (the limb is only limp). No overflow.
- The pose sent to the server is unchanged (the server stays rigid).
- Partly broken shows in the condition list as "<part> cracked"; fully as "<part> broken".
- Only the clone can be broken in this piece; the player's path is untouched.

- [ ] **Step 1: tests.** `a_break_bone_hinges_at_its_row`; `the_far_side_hangs_down_whatever_the_pose` (arm raised: the part beyond the break points within 20° of straight down after 1 s); `the_hand_follows_a_broken_forearm`; `nine_breaks_do_not_overflow`; `the_strike_pose_ignores_breaks`; `an_unbroken_body_is_drawn_exactly_as_before`; condition list lines.
- [ ] **Step 2–4:** fail, implement, green; gait, motion, attack and attack-hold test files unmodified.
- [ ] **Step 5:** commit `feat(client): a broken limb hangs from where it broke`.

### Task 10: Mace, morning star and dagger in the hand (client)

**Files:** Modify `game/client/attack.js`, `main.js`, `hud.js`, `cut.js`, tests.

**Interfaces — Produces:**
- One-handed weapons use the sword's `ARM_KEYS`/`WAIST_KEYS` and variants unchanged; stage times come from that weapon's attack rows; the grip sits at `grip_mm`; the carried pose is the same guard.
- Heavy blunt weapons get a longer follow-through: `SPANS` follow scaled by `1 + 0.3 × (weapon is blunt)`.
- Reticle: for a weapon whose last zone is Blunt, the preview highlights the voxels the head zone would meet at the swing's closest pass, and the path line ends in a filled disc of the head's radius; for a pointed weapon thrust, the existing ring. The reach used for "in reach" is the weapon's length.
- The dagger's forward attack is the stab; its slashes are the sword's.

- [ ] **Step 1: tests.** `each_one_handed_weapon_swings_every_variant_inside_joint_limits` (table: 3 weapons × 2 kinds × 6 variants; the path's samples are finite and the tip speed is non-zero); `stage_times_come_from_the_weapon`; `the_head_is_what_is_previewed_for_a_blunt_weapon`; `a_dagger_swing_reaches_less_far_than_a_sword_swing`; `the_sword_is_unchanged` (its path for each variant equals the parent commit's within 1e-9).
- [ ] **Step 2–4:** fail, implement, green.
- [ ] **Step 5:** commit `feat(client): the mace, the morning star and the dagger swing`.

### Task 11: The spear (client)

**Files:** Modify `game/client/attack.js`, `tools/swing-keys.mjs`, `tools/swing-metrics.mjs`, `main.js`, `clone.js` only if needed, tests.

**Interfaces — Produces:**
- Variants for a two-handed thrusting weapon, chosen by the same `variant(move)` inputs: standing → `thrust`; forward → `thrust` (longer); dash → `lunge`; strafe → `jab-left`/`jab-right` (short thrust at the same reach, body turned); backing → `draw-thrust`; air → `plunge` (downward thrust). No sweeps.
- Keyed right-arm poses for these found with the search tool, with spear acceptance figures added to `swing-metrics.mjs`: the point stays within 0.04 m of the aim line through the active stage; ≥ 92 % of the point's motion is along the shaft; the point travels ≥ 0.7 m; the point passes within 0.05 m of the aimed spot placed at 2.0 m; joints inside limits.
- The left hand holds the shaft 0.45 m toward the tip from the right hand's grip (the right hand is the rear hand): two-bone IK for the left arm to that point each frame (use `Motion.limb`), elbow down; if the left arm does not work the spear is held one-handed; this is visual only (the server does not scale the strike), and the report says so.
- Carried pose: shaft diagonal across the body, point forward and up.

- [ ] **Step 1: tests.** the search tool's `check` passes for spear variants; `thrusts_run_straight_along_the_aim_line` (figures above, light and heavy, pitch −0.4, 0, 0.4); `no_spear_variant_sweeps` (blade turn ≤ 25° through the active stage); `the_left_hand_stays_on_the_shaft` (within 0.03 m through every stage, joints inside limits); `a_released_thrust_does_not_follow_the_camera` (aim fixed at release); `every_input_gives_a_thrust_variant`.
- [ ] **Step 2–4:** fail, implement, green.
- [ ] **Step 5:** commit `feat(client): the spear, two hands, thrusts only`.

### Task 12: Fists (client)

**Files:** Modify `game/client/attack.js`, `tools/swing-keys.mjs`, `tools/swing-metrics.mjs`, `main.js`, `cut.js`, tests.

**Interfaces — Produces:**
- With gloves worn: a guard pose (both fists up in front of the chin, elbows down); light = the LEFT fist, heavy = the RIGHT fist.
- Variants: standing → `jab` (light) / `cross` (heavy); strafe → `hook-left` / `hook-right` with the kind's hand; forward → `straight`; air → `hammer`; dash → `lunging-straight`.
- Keyed poses for each arm (the left arm's are the right arm's mirrored where the motion is symmetric; found or checked with the search tool, with fist figures in `swing-metrics.mjs`: the knuckles pass within 0.05 m of the aimed spot at 0.7 m; straight punches ≥ 90 % along the forearm; hooks turn ≥ 70°; joints inside limits).
- The strike's segment for a punch runs from the wrist to 110 mm beyond it along the knuckles of the striking hand; the strike line is unchanged in layout.
- A fist whose hand cannot grasp does not punch (the kind is refused locally, as a swing without grasp is today).
- The gloves are drawn as a darker tint on the hands' and fingers' skin voxels of the wearer (browser only).

- [ ] **Step 1: tests.** tool `check` passes for the fist variants, both arms; `light_is_the_left_fist_and_heavy_the_right`; `the_punch_segment_is_the_striking_fist`; `hooks_come_round_and_straights_go_straight`; `the_guard_holds_both_fists_up`; `a_hand_that_cannot_grasp_does_not_punch`; `the_other_arm_keeps_its_guard_through_a_punch`.
- [ ] **Step 2–4:** fail, implement, green.
- [ ] **Step 5:** commit `feat(client): fists: jabs, crosses and hooks`.

### Task 13: The rack and hold-E (client)

**Files:** Modify `game/client/input.js`, `main.js`, `hud.js`, `render.js`, `weapons.js`, `pieces.js`, tests; create `game/client/rack.js`, `game/client/test/rack.test.mjs`; `game/src/page.rs`.

**Interfaces — Consumes:** Task 6's messages, Task 7's models. **Produces:**
- `window.Rack = { places() -> [{place, pos, yaw}], nearest(playerPos, playerYaw, rack, floorItems) -> {kind:"rack"|"floor", place|id, weapon} | null, hold(state, down, dt) -> boolean /* fires once after 0.5 s */, hint(target, held) -> string }`.
- The rack is on the wall behind the player's spawn (the builder states which wall that is), six places 0.6 m apart at 1.2 m height, each weapon drawn hanging at its place from the `rack` frame; a simple bar and pegs in the wall's colour, darker.
- `nearest`: within 1.6 m of a filled place and facing within 50° of it; or within 1.2 m of a floor item; the nearer wins.
- Hint text at the bottom centre of the HUD: `hold E: take the <weapon>`; with a fill ring while holding. `KeyE` is tracked as a held key; the panel open, a swing or a charge in progress, or no target, cancels the hold.
- Fires `swap rack <place>` or `swap floor <id>`; a `swap:` error is shown in the existing error line for 2 s.
- A weapon given up to the floor (homeless) appears at the player's feet and falls like a dropped item.
- Paint on a weapon stays with that weapon while the page lives (browser only) and is lost on reload.
- Reset returns the picture to the starting places when the server's frames arrive.

- [ ] **Step 1: tests.** `nearest_needs_range_and_facing`; `a_floor_item_can_be_the_target`; `hold_fires_once_after_half_a_second_and_resets_on_release`; `no_swap_during_a_swing_or_with_the_panel_open`; `the_hint_names_the_weapon`; `the_rack_draws_what_the_frame_says`.
- [ ] **Step 2–4:** fail, implement, green.
- [ ] **Step 5:** commit `feat(client): the rack on the wall and hold E to swap`.

### Task 14: Documents and the check in the browser

**Files:** Modify `README.md`, `docs/superpowers/specs/2026-11-12-voxel-duel-arena-design.md` (section 17).

- [ ] **Step 1:** README: controls (E), the six weapons in one table (hands, what each leaves), the new knobs, the new messages, what is stored.
- [ ] **Step 2:** Design section 17: what was built, the final numbers per weapon and the calibration table as measured, every difference from the 2B-2 design and why, what is known and left.
- [ ] **Step 3:** The final reviewer plays the design's eleven checks on its own server with real swings, with screenshots (`final-*.jpg`), and marks each SEEN / NOT SEEN / WRONG.
- [ ] **Step 4:** commit `docs: stage 2B-2`.

---

## Notes for the controller

- **Lanes:** server Tasks 1→2→3→4→5→6 in order (one writer). Client: Task 7 after Task 1; then 8; 9 after Task 4; 10 after Task 7 (needs Task 5's rows only for feel, not to build); 11; 12; 13 after Tasks 6 and 7; 14 last. Two writers never share a file.
- **Biggest risks:** Task 5 (calibration can block, as the sword's did three times: stop and report scans rather than weakening rows); Task 9 (the bone arrays touch rig, voxels and render); Tasks 11–12 (new keyed swings; the search tool was built for one arm and a sword).
- **Accepted in this piece, to tell the owner at hand-over:** the server hit-tests a dangling limb where it would be if it were not broken; the clone never changes weapon; weapon stains are lost on reload; the spear used with a dead left arm is only visually different.
