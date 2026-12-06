# The arena (project 10): the ruin in the field

**Status:** approved by the owner 2026-12-06 ("I approve").

Project 10 in `docs/BACKLOG.md` (FEEDBACK 2026-11-15, idea 7). The owner
asked for it while throwing was being built (2026-12-06): "adding more
texture to the environment itself, increasing its size, adding aspects to
give it more height, fall damage, destructible items, etc."

Lines marked **(owner)** are the owner's answers (2026-12-06). Lines marked
**(call)** are the designer's, for the owner to check.

## 1. What the owner asked for

- **(owner)** **One hand-built arena**, shaped on purpose, learnt over many
  fights ("A is perfect"). Several arenas or generated ones may come later,
  from the same pieces.
- **(owner)** **About 60 × 60 m or more**: "B seems good for
  flexibility-sake, we can also dedicate more area to specific
  environmental structures we want to explore".
- **(owner)** **Up by stairs and ramps, and by jumping onto anything about
  waist high**. "definitely want to support climbing or more involved
  traversal at some point" (the side list).
- **(owner)** **A fall hurts by its landing**, the force model's way, and
  landing on the feet lets the legs give: "B built on a is good". No fall
  damage figure.
- **(owner)** **Everything is matter weapons meet**, stone and floor
  included: "it's more interesting to me from the perspective of
  weapon-environmental interaction, missed hammer swings destroying
  cobblestone, swords getting lodged into the wall and slicing chunks of
  it, etc", "with full knowledge that we're not building a Minecraft
  'digger' experience".
- **(owner)** **A piece cut free of everything grounded falls** as one loose
  piece: "B to start, c later for sure" (structural stress later).
- **(owner)** **This project is the place, height, falls and matter only.**
  Hazards next, "with that expectation that b is the desired experience"
  (fire, spikes, a pit: the next arena project). Moving surfaces later.
- **(owner)** **A ruin in a field**, "the ruin occupied the center ish of
  the map, and the fighting flow naturally pushed player and clone to meet
  in the middle".
- **(owner)** **The weapons pull you in**: both bodies start at opposite
  edges of the field with a plain sword; the rack and the armour stand are
  in the ruin ("A").

## 2. Goals and non-goals

Goals
- A 60 m field with a ruined stone keep at its middle: floors at several
  heights, stairs and ramps, ledges, cover, a timber gallery.
- Bodies walk, run, jump and fall on it; a fall hurts by its landing.
- Weapons, arrows and thrown things meet the place as matter: stone,
  timber and earth each by their own material.
- The clone moves on it by the player's rules: up stairs, onto ledges,
  down drops it judges safe, and to the rack in the ruin.

Non-goals
- Digging, building or tunnelling. The place breaks only where a fight
  breaks it.
- Climbing (side list), structural stress (side list), hazards (the next
  arena project), moving surfaces (later).
- Several arenas, or generated ones.
- Weather, day and night, sound of the place beyond what exists.

## 3. The place

- **(call) The field.** 64 × 64 m of packed earth and grass, gently uneven
  (never more than a step), with walls round the edge high enough that a
  thrown thing or an arrow does not leave (6 m). A few lone pieces in the
  field: a boulder, a broken cart, a fallen column, so a walk in from the
  edge is not empty.
- **(call) The ruin**, about 20 × 20 m at the middle: a broken stone keep.
  - The ground floor: flagstone, with the **rack and the armour stand**
    against its inner wall.
  - Broken outer walls of cobblestone, 2 to 4 m high, with gaps to walk
    through and pieces to stand behind.
  - A **raised platform** of stone about 1 m up (jumped onto, or a ramp),
    and an **upper floor** about 3 m up, reached by a stone stair.
  - A **timber gallery** on one side, about 3 m up on posts, reached by a
    wooden stair, with a rail; a bridge of planks from it to the upper
    floor.
  - A drop from the upper floor to the field of about 4 m: one that hurts.
- **(call) Starts.** You at one edge, the clone at the opposite one, about
  55 m apart, each with a plain sword (as the stand's slot gives today). A
  respawned clone walks in from its edge.
- **(call) The look.** Each surface is voxels of its material, coloured by
  it with a little variation per voxel (grain, mortar lines, grass),
  drawn the way weapons are. The grid floor goes.
- **(call) Scale of the room's voxels.** A weapon's voxels are 25 mm; the
  room cannot be (a 64 m floor would be billions). The room is built of
  blocks: cobbles and flagstones about 100-200 mm, planks and posts their
  own sizes, earth in 250 mm cells. A block is the room's voxel: it chips,
  cracks and breaks off whole. Where a weapon meets a block, the block
  takes the damage by its material, as a weapon's voxels do.
- **(call) Stored as a plan plus changes.** The arena's shape is a plan
  (data, versioned, like the weapon rows), built the same every time; the
  server stores only what a fight has changed (blocks broken, pieces
  fallen). R rebuilds the plan. A plan change is a format bump.

## 4. Moving on it

- **(call)** The ground has heights: a body stands on the highest surface
  under it. Stairs and ramps are walked up. A step up to about 0.3 m is
  taken in stride; up to about waist high (about 0.9 m for a default body,
  by its own height) needs a jump; higher needs a stair.
- **(call)** Walls, columns and posts stop bodies, as the four walls do
  today. The camera does not pass through them.
- **(call)** The server, the authority for damage, knows the heights: it
  holds a body's reported position to what the place allows (no standing
  in a wall, no walking up a cliff), as it holds speeds today.

## 5. Falling

- **(owner, call)** A body leaving a surface falls under gravity. It lands
  on whatever is under it. The landing is a blow by the force model: the
  body's mass × its speed down, met by whatever touches first.
  - **On the feet**, walking or running, the legs give: they bend and take
    the landing over the bend, so the force on the feet, shins and knees
    is the landing spread over that bend. A drop of about 2 m costs
    nothing; about 4 m bruises and can crack a shin or a knee; much
    higher breaks. The legs' give is a knob, and a body with a broken or
    weak leg gives less.
  - **Not on the feet** (knocked off, falling backwards, a downed body
    rolled off a ledge): whatever lands first takes it, with no give: the
    back, the shoulder, the head.
  - The legs failing, a knock-down and pain all follow as they do today
    for a blow.
- **(call)** Being knocked off a ledge comes from the knock-down that
  exists. A deliberate shove is not in this project (side list).
- **(call)** Weapons, armour and the body's mass all count: a body in heavy
  plate lands harder.

## 6. Weapons and the place

- **(owner, call)** Everything that meets a body or a weapon today meets
  the place: a swing, a thrust, an arrow, a thrown thing, a falling body
  or piece. The existing wall contact (the force model, slice 5: a weapon
  stopped, a point stuck) becomes contact with blocks of matter.
- **(call)** The block and the weapon both take it, each by its own
  material, as two weapons do at a clash:
  - A hammer or mace missing into cobblestone cracks or knocks out a
    cobble, and the head is barely marked.
  - A sword's edge into stone notches the edge and chips the stone; into
    timber or earth it bites and can lodge, held until pulled free (the
    existing stick and pull).
  - Repeated cuts across a block slice it: a chunk is broken off where its
    voxels are cut through, as a weapon's are.
  - An arrow or thrown point sticks in timber and earth, skids or breaks on
    stone (the bow's angle rule against the material).
- **(owner)** **Loose pieces.** A piece cut free of everything that reaches
  the ground falls as one loose piece, under gravity, and lands as a blow
  on whatever is under it (a body included). It then lies as a thing on
  the floor. A post cut through drops its top; the plank bridge with its
  last joint smashed falls with whoever is on it.
- **(call)** Loose pieces cannot be picked up or thrown in this project
  (side list: improvised weapons).

## 7. The clone

**(owner: 1:1)**
- **(call)** It moves by the player's rules: the same heights, steps, jumps
  and falls. It needs to know the place: a map of where a body can stand
  and how places connect (walk, step, jump up, drop), built from the plan
  and kept up to date as pieces break. It finds its way to you, to the
  rack, to a bow, by that map.
- **(call)** It does not drop further than its legs will take unhurt,
  unless it is fleeing or you are below and it is losing (a choice by its
  wounds, as its other choices are). It takes the high ground with a bow,
  and stands behind cover against yours.
- **(call)** At the start it walks in from its edge to the rack in the
  ruin, as Gear already walks it to a rack.
- Every clone change is proven with the headless duel simulator, which
  gets the place.

## 8. Build, in playable slices

On its own branch, `arena`, after throwing is merged (arrows and thrown
things assume the flat floor and the 24 m room; building the arena on top
of merged throwing avoids untangling both).

1. **The place, walked.** The plan: the field, the ruin, its floors,
   stairs, ramps, walls and gallery, drawn by material. Moving on heights
   and jumping up; walls stop bodies; starts at the edges; the rack and the
   stand in the ruin. Nothing breaks and falls do not hurt yet. The clone
   walks on flat ground only: `clone.aid` walks it at you or holds it.
2. **Falls.** Gravity off ledges; the landing as a blow with the legs'
   give; knocked off a ledge.
3. **The clone on the place.** Its map, its way up and down, its choices
   of drop, height and cover; the duel simulator with the place.
4. **Weapons meet matter.** Blocks take blows, cuts, thrusts, arrows and
   thrown things by their material; weapons are marked by them; lodging in
   timber and earth.
5. **Pieces fall.** A piece cut free falls, lands as a blow, and lies.

## 9. Constraints

- One rule for both bodies, and every capability the player has the clone
  has.
- The server is the authority for damage, including falls and broken
  blocks; one transaction per strike; no floats stored.
- New numbers are tuning knobs or data rows (materials, the plan); a format
  bump moves the stored arena aside.
- No melee pin moves on flat ground: a swing that meets no block lands as
  it does today.
- The page must keep its frame rate on the 64 m place (drawn in chunks,
  only what changed rebuilt).

## 10. Done means

On 8095 the owner starts at the field's edge, walks in to a ruin at the
middle, arms at its rack, fights the clone across its floors, stairs and
gallery, gets hurt by a 4 m drop and not by a 2 m one, knocks cobbles out
of a wall with a missed hammer blow, lodges a sword in a timber post and
cuts the plank bridge out from under the clone.

## What was built: slice 1 (the place, walked)

- **The plan is data**: `game/models/place.txt`. Its header says the
  lines: the field, materials, the ground's noise, flats and dips, boxes
  tiled with blocks, stairs and ramps (steps), and named places (anchors).
  Eight materials: grass, earth, flag, cobble, ashlar, rock, timber, plank.
- **One source**: the server reads the file (`place.rs`, `include_str!`)
  and sends it whole in a `place` frame on connect, before anything that
  stands in it. The page builds the same blocks from it (`place.js`). Both
  use integer rules only, and both test suites pin the same digest of the
  blocks (73,380 blocks: 59,084 earth columns and 14,296 part blocks). The
  duel simulator and the tests read the file directly.
- **Plan plus changes**: blocks are numbered (ground first, then parts in
  the plan's order). The `place_changes` table (block -> state) is there
  and empty; `R` clears it; the frame carries a `changes` list. Format 65.
- **The place**: a 64 x 64 m field of grass with earth patches, never more
  than 0.1 m between neighbouring cells. 6 m ashlar walls round it. A
  boulder (2 m), a broken cart (bed at 0.8 m and 0.4 m, a wheel lying), a
  fallen column (a 2 m stump and its drums). The keep, 20 x 20 m, at the
  middle: flagstones at y 0; cobble outer walls 0.8 to 3.4 m with a breach
  in the south, north and east walls and low stretches at two corners; the
  upper floor (3 m, east side, solid masonry) reached by a stone stair of
  15 steps; its outer face drops 4 m into a hollow outside; the platform
  (1 m, north side) jumped onto or reached by a ramp of 50 mm steps; the
  timber gallery (3 m, west side) on posts and beams, with a rail and a
  wooden stair; a plank bridge (no rail) on two pairs of posts from the
  gallery to the upper floor. The middle of the keep (about 9 x 10 m) is
  bare flagstone.
- **Starts**: you at the south edge (z -27.5) facing north; the clone at
  the north edge (z +27.5); 55 m apart. A new clone and `R` put them there.
- **The racks and stands** are inside the keep: the player's rack on the
  south wall's inner face, the clone's mirrored on the north; the player's
  stand on the west wall, the clone's on the east (the `rack` and `stand`
  anchors).
- **Drawn by material**: every visible face of a block, in 8 m chunks
  built once (100 chunks, about 100,000 faces). Each block has its own
  shade; grass and earth are speckled per 50 mm; flags, cobbles and ashlar
  have joints; cobbles darken toward their corners; timber has grain. The
  grid floor is gone. Frame time measured in the browser (1427 x 1783):
  the old room 1.1 ms a frame (CPU and GPU, median), the field 1.0 ms,
  inside the keep 1.4 ms (p95 2.9 ms); 60 frames a second throughout.
- **Moving**: Move's own physics against the blocks. `move.STEP` (a new
  knob) is 0.3 m. A ledge up to the jump's height (1.2 m) is jumped onto;
  the platform's 1 m edge needs a jump; nothing climbable stands between
  1.2 m and 2 m. Walls, posts and rails stop bodies. Off an edge a body
  falls under gravity; no damage yet. The clone's step is held the same
  way (lifted a step, sliding along what stops it, falling off edges). The
  third-person camera and the first-person eye stop short of blocks.
- **Weapons meet the place**: the old wall contact now asks the place:
  how deep a point is in a block, and where a swept blade first enters
  one, including a post across the blade's length. Nothing is marked yet.
- **Arrows and thrown things**: they meet the first block. Earth takes a
  point as the old floor did, timber as the racks' wood, stone drops it at
  its foot. Lying things rest on the top under them.
- **Blood** lands on the first block a drop meets. A top is the floor
  cell; the field's walls keep their wall cells; the side of anything else
  runs down to its foot. The paint covers the 64 m field (cells of 20 mm,
  plus 300 up the field's walls). Pieces collide with the blocks.
- **The server holds positions**: strikes, live contacts, shots and the
  clone's stance are held inside the field by the hull, out of blocks (up
  onto a top within 0.5 m, else out of the part's nearest side), not under
  the ground, and not risen more than `place.rise_mm` (1.3 m) plus
  `place.rise_mm_s` (6 m/s) since that body was last reported. Arrows,
  thrown things, dropped arrows and the clone's dropped items lie on the
  place's tops; loose and land lines must be inside the field.
- **Knobs**: three new, 279 in all (`move.STEP`, `place.rise_mm`,
  `place.rise_mm_s`). `FORMAT_VERSION` 65, `SCHEMA_VERSION` 18.
- **The duel simulator** keeps the old 24 m room (`Place.FLAT`, the same
  room built as a plan): the clone's scenarios and numbers stay comparable,
  and its default run is unchanged. It gets the arena in slice 3.
- **Calls made here**: the plan is a text file read by both sides, not
  Rust rows; blood on a top is one cell per column (paint under the
  gallery also shows on its deck above); the player's own pulled arrow,
  with nowhere to go, lies on the highest top at the drop (the server does
  not keep the player's place); pieces keep 0.4 m off the field's walls,
  as they kept off the old walls.
- **Not done yet** (later slices): fall damage; blocks marked or broken;
  the clone's map of the place (with `clone.aid` 2 it walks straight at
  you and stops at a wall); the overhead view's camera still ignores
  height.
