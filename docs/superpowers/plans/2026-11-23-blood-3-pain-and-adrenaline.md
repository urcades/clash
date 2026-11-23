# Blood, slice 3: pain and adrenaline — plan

Design: `docs/superpowers/specs/2026-11-21-blood-pain-insides-design.md`,
"Pain", "Adrenaline" and grit under "Stats"; every (call) approved. Branch
`blood`. A pinned fixture that moves stops the work for the owner.

## Calls made while planning

1. **One pain row per body** (`pains`: level as of `at_ms`, and until when
   it is flinched, surging, crashing), worked out when read: the level
   halves every `pain.fade_ms`; open wounds keep an ache under it
   (`pain.ache` per ml/s drained). Undead bodies feel none and get no surge.
2. **A blow's pain** is per tissue, per voxel removed or crushed: flesh
   `pain.flesh`, nerve `pain.nerve`, bone `pain.bone` (most), a bruise
   `pain.bruise`, a bone newly broken `pain.break` per level. Set in the
   strike, after the carve, on each struck body that is not loose.
3. **Flinch:** a blow whose pain reaches `pain.flinch`, or that bites or
   breaks bone, flinches the body for `pain.flinch_ms`: its strikes are
   refused (`flinched`, quiet) and the browser drops its windup and pushes
   it back as a parry does (`Guard.parried` with no open time).
4. **Grit and wear:** grit is a figure in the profile row (1000 ordinary;
   the clone's rolled in `pain.grit_min_pm`..`max`; settable). Wear is the
   pain above `pain.threshold` × grit, over `pain.wear_span`, 0..1. It
   lowers the attacker's push and a defender's grip by `pain.push_pm` at
   full wear (multiplied into the wind's strength, exactly 1000 with no
   pain, so no strike pin moves), shakes the aim (the player's view, the
   clone's blow height) and slows recovery from a swing (the browser
   stretches it by `pain.recovery_pm`). Grit grows by `pain.grit_grow` of
   each blow's pain past the threshold, to `pain.grit_max`.
5. **Adrenaline:** a serious wound (an artery opened, a neck wound that
   bleeds, a limb part cut free, a bone broken through, the heart or a lung
   opened) on a body that did not die of the blow starts a surge of
   `adren.surge_ms`, unless one runs or its crash has not ended: wear and
   woozy held off, push and grip × (1000 + `adren.boost_pm`), the walk
   faster by as much, and no faint from blood until it ends. Then the
   crash (`adren.crash_ms`): wind to nothing. Body and sound only: the
   heart and breath at full strain, a quicker step.
6. **The stand-ins go:** the sound's `strainOf` and the clone's `Feet.hurt`
   read pain and blood when the browser knows them.
7. **A wrap lowers pain** by `pain.wrap`.
8. Test aids in the ` menu: each body's pain (set) and grit, and a surge.
9. Format 49 (the profile's grit, the `pains` table).

## Tasks

1. Server `pain.rs`, the strike's pain, flinch, wear and surge, settle's
   grace, the wrap's relief, the `pain` frame, the aids. Tests: `pain_fades`,
   `bone_hurts_most`, `a_hard_blow_flinches`, `no_pain_is_exactly_1000`,
   `wear_weakens_push`, `a_serious_wound_surges_once`, `grace_holds_a_faint`,
   `grit_grows`, `instant_deaths_get_no_surge`.
2. Browser `pain.js`: the frame, local fade, flinch, crash, aim, recovery,
   surge pace; `strainOf` and `Feet.hurt` on pain; the menu. `pain.test.mjs`.
3. Full suites, sim, page on 8097, report.
