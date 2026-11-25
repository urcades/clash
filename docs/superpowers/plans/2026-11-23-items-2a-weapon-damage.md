# Items as matter, slice 2a: weapons take damage (plan)

Design: `docs/superpowers/specs/2026-11-23-items-as-matter-design.md`
sections 5, 6, 9 (2a), 10, 11 and 13, on the 2026-11-15 design's section 6.
Out of scope: stone and the obsidian blade (2b), armour (3).

The rule that bounds it: **an unarmoured body struck with an undamaged
weapon gives exactly today's wounds.** Keenness of whole steel is exactly
1000 per mille, a whole item's row is its weapon's row, and nothing about a
strike's reply text changes. If a pin moves anyway (a recorded sequence
whose later strike meets a weapon an earlier clash marked), the build stops
and reports it.

## The rule of a meeting (`game/src/wear.rs`, pure)

At a meeting, each side's voxels at the meeting place are marked by **their
own material**, against the force the meeting put on that side:
- the struck item feels the blow (`clash::blow`, thousandths of momentum);
  the attacker's item feels what the struck one brought, at most the blow
  (`clash::brings`): the force model's numbers, so a stronger body's blows
  mark and break more by the same rule;
- below `wear.floor` nothing happens (a live weapon brushing things);
- a voxel's threshold `T` is its material's `shear_y` against an edge or a
  point leading the other side, its `impact_y` against anything else, ×
  `wear.hold_pm`; an edge or point voxel (thin) has `wear.thin_pm` of it;
  each mark level lowers it by `wear.step_pm`;
- force ≥ `T`: wood, leather and padding go (removed); metal goes when it is
  an edge, a point or plain, and a metal face struck blunt is pushed in
  (state `PUSHED`), going only when struck at `T` again;
- `wear.mark_pm` of `T` ≤ force < `T`: its mark rises a level (1 scuffed, 2
  nicked, 3 scored); a mark past 3 takes the voxel;
- less: nothing.

Which voxels: the row of the item at the meeting place along it (the
clash's `along_pm` for the struck item, `blade_pm` for the attacker's; for a
shield, the plate cell nearest the meeting point, computed new from the
flat touch). In that row, the voxels of the purpose that leads: edges for an
edged zone, the point for a thrust, faces for a blunt zone or a plate,
else every voxel of the row (a shaft is cut through at the place). Both
weapons are marked whoever won, after the carve (a blade that goes through
cuts at its keenness before the meeting).

## What follows from the voxels

- **Keenness** (`wear.keen_1_pm`, `_2_pm`, `_3_pm`, and the materials'
  new `keen_pm` column: steel 1000): an edged contact at a place along the
  blade cuts as keen as the edge voxels of that row: whole steel 1000; a
  marked one its level's share; when every edge voxel of the row is gone,
  it does not cut there (it meets as blunt). Less keen raises both the
  shear it needs and what a cut costs, × 1000 / keen. Whole: exactly as
  today.
- **Coming apart**: after a meeting removed voxels, the item is walked from
  its grip (the voxels behind its base; a shield's nearest its hold) through
  face-joined voxels. What is not reached comes off as **debris**: a new
  item (`weapon` `debris`, no home) lying loose as a new piece body moving
  with the blow, its voxels moved to it. It counts in `sever.max_pieces`
  with every other piece, oldest out; an evicted debris item's voxels go
  with it. Debris cannot be taken (swap refused), struck or wielded.
- **A broken struck item does not stop the blow**: when the struck item
  comes apart at the meeting, the outcome is `T` with what the blow kept
  after paying for what it cut (`wear.through_pm` of the blow per voxel
  removed, at least nothing left).
- **What is left in the hand**: an item whose grip side keeps less than
  `wear.hold_mm` of length beyond the grip is dropped as debris and the
  hand is empty.
- **Reach**: a damaged item's zones are cut at the farthest voxel still
  joined to the grip (the strike's blade and the struck solid alike); a
  whole item's row is its weapon's, so reach is `length_mm` while the tip's
  voxels are there.

## Wire and browser

Item frames (slice 1) carry state and mark already. The browser draws a
marked voxel darker by its level, a pushed-in one darker still, and a gone
one not at all; debris lies on the floor drawn from its voxels. The browser
does not offer debris to take.

## Knobs and rows (new)

`wear.floor`, `wear.hold_pm`, `wear.thin_pm`, `wear.mark_pm`,
`wear.step_pm`, `wear.keen_1_pm` .. `wear.keen_3_pm`, `wear.through_pm`,
`wear.hold_mm`; the item materials' `keen_pm` (steel 1000, iron 900, the
others 0). Format 52 (a stored row type changes).

## Checks

Focused: `cargo test -p duel wear`, `items`, `clash`, the recorded-line
tests (`clash_lines`, `guard_lines`, `shield_lines`, `parry`, `pair`,
`weight_lines`, `replies`), client `item-models`, `net`, `rack`,
`swing-keys check`. Strike time measured for a clash strike before and
after.

## Steps (commits)

1. This plan.
2. Knobs, the `keen_pm` column, format 52; `wear.rs` with its tests.
3. Marks at clashes, guards and shields (both sides, after the carve).
4. Keenness in the carve.
5. Coming apart, debris, eviction, the dropped stub, the blow through a
   broken item; reach from what is left.
6. The browser: marks drawn, debris not offered.
7. Strike time, focused suites, report.
