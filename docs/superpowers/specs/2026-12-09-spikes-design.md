# Spikes that kill (the hall's moat)

2026-12-09. A change to the spikes, from the owner's notes on deathmatch
slice 1 (the hall). It belongs with the deathmatch arena
(`2026-12-09-deathmatch-design.md`, section 5).

## 1. What the owner asked for

> I'd want spikes to be a lot more devastating, longer spikes the entire
> length of the body that do guaranteed maximum penetration damage, like
> long gunshot wounds. Landing on spikes should have a very real
> possibility of bisecting a player or instantly destroying their
> brain/spine

Asked whether plate should still stop a spike:

> I'd say nothing should stop them, they're intended to be a hard barrier
> around the level, and a definite death

## 2. Today

A spike is a block of the `spikes` material. A body landing on spikes
(`fall.rs`) is struck by at most `spikes.most` (4) points, each a thrust
weapon whose point is at most 300 mm (`POINT_MM`). The fall's momentum is
split between the points. The legs give a quarter of their usual give
(`spikes.give_pm`). How deep each point goes depends on the momentum and on
what it meets, so plate stops it and a short drop only wounds the feet. In
the hall the moat's spikes are 300 mm tall, every 300 mm.

## 3. The change

- **Long spikes in the moat.** The hall's moat spikes stand about 1.8 m
  tall, a body's length, on the moat's floor 4 m down. They are spaced so a
  body landing among them comes down on several, not lying across their
  tips **(guess: 100 mm square, every 400 to 600 mm; the builder picks the
  spacing that keeps the hall's block count and load time sane)**.
- **Full length, every time.** Each spike under a landing body goes its
  whole length up through the body along its line, however far the body
  fell: the body's own weight carries it down the spike. Like a round passing
  through, it carves every voxel on its line (bone, organs, spine, skull),
  and nothing stops it: plate, mail, a shield and bone all give way. Its
  momentum no longer comes from the fall.
- **Every spike under the body.** All the spikes under the landing body
  strike, not just four **(guess: capped at a knob, 16 or so, for cost)**.
  A body landing flat across a row is cut along that row, and the existing
  sever rules decide whether it comes apart. A spike under the head or neck
  destroys the brain or the spine.
- **One rule for every spike.** The rule is the material's, so the field's
  spiked pit, ditch and bridge spikes follow it too. Their spikes stay 300 mm
  tall, so they still go only 300 mm in, but all the way through what they
  reach, armour included **(guess)**.
- **A definite death.** With 1.8 m spikes going full length through
  everything, a body that falls into the moat dies. The builder checks this
  in play: feet first, flat on the back, and head first, in no armour and in
  heavy plate.
- **No way out.** A body that survives the landing (if any does) cannot walk
  out between 1.8 m spikes. Being held on a spike (impaled) is not in this
  change.

## 4. Knobs

- `spikes.most` stays, its default raised (the cap above).
- A new knob for a spike's strike, if one is needed (for example the
  momentum a spike's strike is given, set high enough that nothing stops
  it). The builder names it.
- `spikes.give_pm` no longer matters for the depth.

## 5. Not in this change

- **Bones through the skin from hard falls** (the owner: "the bone inside
  the legs should pierce through the skin from the inside - maybe we slot this
  in for body physics refinements later"). Goes to the backlog.
- Bodies held on spikes, spikes drawn bloodied, and falls of 8 m being
  deadlier on plain floor.

## 6. As built

- **The moat.** `game/models/hall.txt`: the four `moat-spikes-*` grids are
  now spikes 150 mm square and 1.8 m tall (one block each, tops at -2.2 m),
  every 250 mm. Thinner or sparser left a gap a body's brain fits through
  (100 mm square every 300 mm: about half the landings missed the brain).
  Blocks: 76,272 before, 82,448 after (the moat's spikes 13,604 to 19,780);
  the page's build of the plan plus its mesh, timed in node: about 133 ms
  before, 152 ms after. The server starts in about half a second, as before.
  A body lands on the spikes' tops (the hull stands on them), so the drop
  from the walkway's openings is now 6.2 m, not 8.
- **Every spike under the body** (`fall::spikes_under`): any spike under
  any voxel of the body that its height reaches (not only under the lowest
  voxels), nearest the middle of the lowest voxels first, at most
  `spikes.most`, now 16. A body flat on its back takes 16 (the cap); one on
  its feet 3 to 6 (between and under the feet, and under the head when one
  stands there).
- **Full length through everything** (`fall::spike_path`, `fall::judge`):
  each spike's point starts under the lowest voxel and rises the spike's
  whole height (17 samples), the weapon as long as the spike (`POINT_MM` is
  now only a 4 m sanity cap). Each starts with the new knob `spikes.units`
  (1,000,000 whole units), whatever the fall: in the tests heavy plate and
  naked come out voxel for voxel the same. A spike lands however short the
  drop (`fall::land` strikes the points even when the legs took the fall).
  No pass-through flag existed to reuse (a round has its own energy
  model); the momentum is simply more than anything on the line can take.
  `spikes.give_pm` now only sets the fall's own `units`, unused on spikes.
- **The field** keeps its 300 mm spikes; they now go 300 mm through
  whatever they reach (through the foot into the shin, plate or not).
- **What it does** (`fall::tests::calibrate_the_moat`, ignored, 1 m drop
  onto the moat, 36 spots over a spike's spacing, feet first and flat on
  the back, naked and heavy plate): about 78% die at once (brain through,
  often all of it, and the neck's bone); every one of the rest bleeds out
  within 10 s. A landing costs 35 to 145 ms on the server (release build,
  in-memory store; 16 strikes, each its own transaction).
- **Tests**: new `a_body_landing_in_the_halls_moat_in_heavy_plate_dies_from_a_short_drop`
  (`fall::judge_in` / `land_in` take the place, so a test can land in the
  hall). `a_body_landing_on_spikes_is_struck_by_their_points_as_thrusts`
  changed: each point's units are `spikes.units` (not a share of the
  blow), and the points reach the shins as well as the feet. The hall's
  place test moved its "between the spikes" point (the old one is now on a
  spike). Knobs: 596.
- **In the page** (8098, `DUEL_PLACE=hall`, the player put on the east
  walkway's moat opening with `duelPut` and walked off; the clone passive):
  naked, feet first: dead, "Cut in half by a fall": the brain, the cord
  cut, the heart, both legs' arteries, the right arm off. Knight (heavy
  plate, checked on the walkway), feet first: dead, "Heart pierced by a
  fall": the same line through the body, the brain and an eye, the cord
  cut. Flat on the back (naked; a `fall` line sent with the feet flag off,
  1 m onto the tops): dead, "Heart pierced by a fall", a leg off, no spike
  under the head (the 16 nearest the middle of the back). The field and
  the ring still start. Not checked in the page: a field spike landing,
  head first, the clone falling in.
- **Left:** a body's limp ragdoll afterwards drops between the spikes to
  the moat's floor (the page's ragdoll, not the hull); the death report's
  first line names the foot for a spike that went on through the arm.
