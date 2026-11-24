# Blood, slice 1: blood and the clock — plan

Design: `docs/superpowers/specs/2026-11-21-blood-pain-insides-design.md` ("Build,
in playable slices" item 1). The 2026-11-15 design's sections 3, 4 and 8 supply
the settle and pulse. The 2026-11-15 build-1 plan is stale and is not followed.
Branch `blood`. Small commits; focused tests per task; full suites only at the
checkpoint and before the merge.

## What is not in this slice

Clotting, bandages, rolls, pain, adrenaline (and so the grace), organs. A
surface slash drains here and never clots yet; its clock is set so that the
clotting of slice 2 can close one before it kills (one slash alone is 2 to 3
minutes, well past a fight).

## Tasks

1. **Arteries (then the CHECKPOINT).** `Tissue::Artery`, appended after
   `EyeRight` (the wire and the browser index tissues by position), with
   Muscle's material and density everywhere a tissue is listed (`arms.rs`
   materials, `build.rs` `voxel_mg`, `sever.rs` crushed-muscle-holds, the
   browser's colour and sound group). `build.rs` `spawn_weight_g`'s range
   ends at `Tissue::LAST`. The layout in `voxels.rs`: after every cell has its
   tissue, artery runs are laid as cheapest paths along lines (the nerve
   chains' search, a muscle cell cheapest), and only the Muscle cells on a
   path become Artery. Nothing is made solid; no other tissue changes. Runs:
   the neck (one up each side), the trunk (the midline from the heart down,
   splitting at the hips), each thigh (inside, two cells thick) and shin
   (thin) to the ankle, each upper arm (two cells thick) and forearm (thin) to
   the wrist. Layout lines are body data beside `sculpt::ARM_NERVE` (the
   creature hook). Then commit, run the three full suites, and stop with the
   report.
   Tests: `arteries_only_relabel_muscle` (the fills before and after differ
   only Muscle -> Artery), `arteries_follow_the_layout` (per-part counts, the
   neck/trunk/limbs all have some, mirrored, none in the head, hands' fingers
   or feet beyond the first row), `the_artery_is_the_last_tissue`.
2. **Profile and blood row.** A tiny body profile (`blood.rs`): `undead`
   flag now; comments where blood per kg, colour, what running out does, pain,
   adrenaline, artery layout and organs would go (skeleton, slime, giant,
   dragon, caustic blood). Stored: `blood` row per body (amount in
   millionths of full, `settled_ms`), `profile` row (undead), `down` row
   (faint / dead, present only when true). Capacity from spawn mass. Refill
   at spawn, R, respawn and the kill re-form. Format and schema bump.
   Tests: `capacity_follows_mass`, `refilled_at_every_spawn`.
3. **Bleeding by tissue.** Per-tissue vascular knobs (`bleed.vasc.<tissue>`,
   ‰ of full per minute per voxel) plus `bleed.artery_upper` and
   `bleed.artery_lower` (per artery opened). A wound row gains `drain`
   (millionths of full per second), `arteries`, `inner`, `attacker`,
   `weapon`. A cut face bleeds by what the face shows. Blunt: a full break or
   burst flesh opens an inner wound by the same rule; a severe blow (bone
   broken through or burst flesh against an artery) opens that artery inside;
   a soft zone (fists, gloves) never does. The wound cap evicts closed, then
   smallest drain; never an artery or core (heart) wound.
   Tests: `drain_is_by_tissue`, `a_freed_limb_face_drains_its_artery`,
   `a_severe_blunt_blow_opens_an_artery_inside`, `fists_never_open_an_artery`,
   `the_cap_keeps_arteries_and_the_heart`.
4. **Settle, pulse, stages, deaths.** `blood::settle(tx, body, now)` drains
   for the time since (at most `bleed.max_step_ms`, 1000), writes the `down`
   row on crossing 250 ‰ (faint) and 0 (dead: a `Bled` death naming the
   worst wound's part and weapon, the dying body lets go). Runs at the top of
   a strike and in a `pulse` line the browser sends about four times a second
   while any body bleeds. Capability views read `down` as they read a lost
   organ. Undead: settle drains but writes no `down`. New instant cause
   `Halved` when a cut frees the hips or the lower trunk. Heart: dead at once
   only when more than half is gone; any heart voxel removed is a core wound
   (fastest clock). Kill re-form (the test arena's stub, marked in code) also
   zeroes stump drains.
   Tests: `settle_drains_for_the_time_since`, `one_settle_counts_a_second_at_most`,
   `stages_cross_their_lines`, `bled_out_names_the_worst_wound`,
   `cut_in_half_is_instant`, `half_a_heart_kills_and_less_bleeds`,
   `the_undead_never_bleed_out`, `the_stub_stops_a_stump_draining`.
5. **The browser.** Pulse pacing; pallor from blood left (the `blood` frame:
   thousandths of full for each body, never shown as a number); woozy: wind
   capacity lowered, no run or dash, slower, sway, the player's view closing
   from the edges; faint and dead from the `down` row without a blow; the
   death words; drops follow the real drain (artery spurts in pulses, a
   closed wound stops). The ` menu: undead for either fighter, and a test aid
   setting the player's blood near each stage line.
   Tests: `blood.test.mjs` (drops from drain), `stage.test.mjs` (pallor, view,
   woozy wind), `panel.test.mjs` (the entries).
6. **Calibration.** An ignored `print_clocks` scan: on the default body, one
   wound of each table kind alone, time to death. Tune the knobs until the
   table roughly holds.
7. **Pins.** Re-record only what the owner approved after the checkpoint.
