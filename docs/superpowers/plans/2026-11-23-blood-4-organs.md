# Blood, slice 4: the organs — plan

Design: `docs/superpowers/specs/2026-11-21-blood-pain-insides-design.md`,
"Organs"; every (call) approved. Branch `blood`. A pinned fixture that
moves stops the work for the owner.

## Calls made while planning

1. **Four tissues appended after Artery**: Stomach, Intestine, Liver,
   Spleen, each Gut's material, density and crush rule, carved only from
   gut cells by place (`voxels::organ_at`): the liver the upper belly on
   the body's right, the spleen a small upper-left-back piece, the
   stomach the upper left and middle, the intestines the rest (the lower
   belly and the bowl). The liver and spleen are one-sided.
2. **Lungs left and right by the voxel's side** (x > 0 the left), not two
   tissues, so no lung cell is relabelled and the wind's lung share is as
   it was.
3. **Retching**: a stomach or intestine wound that drains makes the body
   retch in waves (`retch.every_ms` from the stomach, slower from the
   intestines, each `retch.ms` long) while it is open: the server refuses
   its strikes and guard (`retching`), the browser doubles it over and
   throws vomit drops. Adrenaline does not hold it off. The undead never.
4. **Suffocation**: both lungs below `breath.lung_pm` of their spawn, or
   the cord cut in the neck, starts a `breath` row: faint at
   `breath.faint_ms` (8 s), dead at `breath.dead_ms` (15 s), cause
   `Suffocated`; a surge's grace holds both off until it ends. The undead
   never.
5. **Spilled intestines**: a cut that opens intestine voxels deep enough
   (`spill.voxels`) marks the wound `spilled`: drawn as a loop of gut
   hanging from it, and it needs a roll more to close.
6. Liver and spleen bleed by `bleed.liver`, `bleed.spleen` (heavy),
   stomach and intestines by `bleed.gut`; set with `print_clocks`.
7. Test aids in the ` menu: retch now, suffocate now.

## Tasks

1. The tissues and the layout, then the CHECKPOINT (full suites, what
   moved, folded back to Gut; stop for the owner).
2. Retching, suffocation, spilling, the liver and spleen's rates, the
   frames and refusals, the clone obeying them.
3. The browser: the doubled-over pose, vomit, the spilled loop, the aids.
4. Clocks, full suites, sim, page on 8097, report.
