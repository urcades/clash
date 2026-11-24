# Blood, slice 2: bandages — plan

Design: `docs/superpowers/specs/2026-11-21-blood-pain-insides-design.md`,
"Bandages" and the clotting stat; the 2026-11-15 design's sections 5 and 6
where it is silent. Branch `blood`. Small commits; focused tests while
building; the full suites once at the end. A pinned fixture that moves
stops the work for the owner.

## Calls made while planning

1. **Rolls are items** of the weapon id `roll` (a small `weapons` row, so
   the browser draws and drops one as any loose item), at a new place
   `Place::Belt { body, slot }`. The swap and the rack refuse them; `pick
   <body> <item>` takes one from the floor to the first free belt slot.
   Format 48.
2. **The belt** (5 slots, 3 rolls at every spawn): right hip, front right,
   front left, small of the back, back right — clear of the left-hip and
   back sheaths. A dead clone's rolls fall beside its corpse.
3. **Hits on rolls** are judged by the strike's own effects: a blow that
   touches the hips' skin within two cells of a slot hits that roll
   (blunt knocks it to the floor, edged or piercing ruins it). A blade that
   passes a roll without touching the body misses it (a simplification:
   the strike does not place the rolls).
4. **Wrapping:** `wrap <body>` starts it (server clock), `wrap-done <body>`
   finishes it once `bandage.wrap_ms` (2.5 s; ×1.6 one-handed) has passed,
   no blow landed since, and the body is conscious with a working hand.
   The wound wrapped is the worst it can reach (largest open drain; not the
   heart; not with a hand on the same arm). A wound needs 1 roll (muscle),
   2 (a limb artery or a stump) or 3 (the neck's artery); each roll takes a
   share of its drain away. Hold O; attack or block abandons it; walking at
   0.4 of the walk meanwhile. A blow on the body, or its own strike, ends it.
5. **Bands** are the wound's `rolls`; an edged or piercing removal in the
   wound's part within two rows of it cuts them all. Drawn as cream on the
   part's skin at the wound's rows, reddened while it still drains.
6. **Clotting:** a body's `clotting` figure (per mille, 1000 ordinary; in
   its profile row, not in the five figures, so nothing else ripples) closes
   a muscle wound's drain at `bleed.clot_ul_s2` × clotting a second.
   Arteries, the heart, the neck's artery and stumps never clot. The clone
   rolls it within `bleed.clot_min_pm`..`max`; the player's named bodies are
   ordinary. Shown and settable in the ` menu.
7. **Blood returns** at `bleed.refill_ms` (240 s for a whole body) once no
   wound drains. A faint still does not wake.
8. **The clone wraps** in a new layer, `mend.js` (after Gear): with a
   wound that needs a roll and drains past `clone.wrap_ul_s` (or woozy), a
   roll, and a working hand, it backs off from the player to
   `clone.wrap_range_mm`, then wraps; a blow interrupts it and it fights
   for `clone.wrap_retry_ms` before trying again.
9. **Pain:** a wrap would lower pain; a hook comment where the wrap
   completes, for slice 3.
10. Test aids in the ` menu: the clone wraps now; each body's roll count
   (`rolls <body> <n>`); each body's clotting.

## Tasks

1. Server: Place::Belt, the roll item, belt at spawn, holds frame belt
   lines, swap/rack refusal, `pick`. Tests: `every_spawn_has_three_rolls`,
   `the_swap_refuses_a_roll`, `a_roll_on_the_floor_is_picked_up`.
2. Server: wraps (table, requests), rolls on wounds, open drain, bands
   cut. Tests: `a_wrap_closes_a_wound_a_step`, `a_blow_interrupts_a_wrap`,
   `the_heart_cannot_be_wrapped`, `an_edge_cuts_the_bands`.
3. Server: clotting and refill. Tests: `one_slash_clots_before_it_kills`,
   `arteries_never_clot`, `blood_returns_once_all_is_closed`.
4. Server: hits on rolls. Test: `a_blunt_blow_knocks_a_roll_off`.
5. Browser: O to wrap (pace, refusals, timing), belt rolls drawn, bands,
   E picks up a roll, the ` menu aids and clotting. Tests in
   `bandage.test.mjs`.
6. Clone: `mend.js` and its wiring; `mend.test.mjs`.
7. Full suites, the page loaded on 8097, report.
