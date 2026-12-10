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
