# Beasts (non-human bodies that bite and latch) and the meadow

The design lives in a Claude Doc: https://claude.ai/artifact/Yb8YpUmxWFBh5UddCqhLPu
(owner's answers 2026-12-17: dog first, friendly until hurt, each page its own
field, not playable as a beast).

## Slices

1. **The meadow and a standing dog (built).** `/?meadow=1`; `game/models/meadow.txt`;
   kind `creature::DOG` (5) with its own fill, `dog::fill()`. The dog is sculpted
   on a man's 16 parts in `dog::STANCE` (the page's `Creature.hold` holds the same
   angles: change both together). Cells are taken back into each part's frame
   through the stance, joined in the rest grid (flesh to trunk, nerves to brain),
   and skinned where open in the rest grid.
2. Gait and mind: wander, sniff, follow, flee; petting.
3. The bite: a jaw strike.
4. The latch: a `grapple::grab` held by the dog's HEAD, a shake act re-cutting.
5. A pack; then the boar or deer.

## Known in slice 1

- The root's pitch puts the dog's place (`state.pos`) at its hips (Motion.root's
  hip shift), so its head is ~0.9 m ahead of its place.
- A few joining cells show at the shoulders, hips and over the neck.
