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

## What was built: slice 2 (falls)

- **One tracker for both bodies** (`game/client/fall.js`, `Fall`): it
  keeps the highest the feet were since the body left the ground (the
  ground it walked off counts), and on landing says how far it came down.
  The player's Move state and the clone's own step (`placeClone`) feed it
  the same way. A landing that came down more than `move.STEP` (a stair
  walked down is not a fall) goes to the server as a `fall` line: the
  body, the top (mm), whether it came down on its feet, and its pose at
  the landing (a strike's posed target). On the feet means its posture
  stands and no push (a blocked blow's, a parry's knock-back, a flinch)
  sent it off its ground in the frame it left. Nothing is shown on
  screen; the body's state shows the hurt.
- **The server judges it** (`game/src/fall.rs`):
  - The landing is on the highest top under the body's hull at its held
    place (the slice 1 hold, `place::Held`, as any report).
  - The top is held under the highest top within `fall.reach_mm` (6 m)
    of the landing plus `place.rise_mm` (a jump), and under the body's
    last held place plus the rise a report may make since (`place.rise_*`).
    A claimed 20 m fall on the open field is a 1.4 m one.
  - The speed down is the drop's under real gravity (9.81 m/s²), not
    Move's 27.5: the hurt follows the height.
  - On the feet the legs take the energy of a drop of `fall.give_mm`
    (2.4 m), half each. A leg gives its half only if it stands (caps),
    nothing with its bone fully broken, half partly broken, and by the
    share of its leg's and foot's muscle still intact. Off the feet (the
    page says so, or the body cannot stand, is out or dead) nothing gives.
  - The blow is the body's mass (its voxels now, what it holds, wears on
    its hands, stows and carries, and its armour voxels at
    `armour.plate_g`, `mail_g`, `cloth_g`) × √(2 g (drop − give)), in the
    game's units, × `fall.blow_pm` (50 per mille: the share of a falling
    body's momentum that lands on what touches; the rest is its own give).
  - It is struck by the place's face: a blunt slab (100 mm thick each
    side, contact area `fall.area`, 1900, a hammer face's), horizontal,
    just under the lowest voxels and across them (both feet when
    standing), rising 400 mm through the body. One strike, one
    transaction, through the strike carving every blow takes
    (`strike::apply_landing`): armour takes its share; pain, breaks,
    wounds, caps (legs failing) and death follow as for any blow. A death
    by it reads "Killed by a fall", "Skull crushed by a fall".
  - An upright body landing off its feet lands on its back (its pose
    pitched back a quarter turn); a lying one on what is lowest.
- **What the defaults give** (the default body, measured in the tests):
  2 m on the feet costs nothing, nor 2.4 m. 3 m bruises the soles. 4 m
  bruises and cracks bone in both feet; the legs still stand. 8 m: neither
  leg stands. 12 m: both shins fully broken. Off the feet, 1 m bruises,
  2 m crushes the buttocks and the backs of the thighs, 3 m crushes into
  the gut and bleeds hard (an inner wound: the clone bled about 40 per
  mille a second after a 3 m fall on its back, seen live). Heavy plate
  lands harder. In this arena the drops are bounded by the place: the
  upper floor's outer face into the hollow is 4 m, 5.2 m from a jump off
  it.
- **Knocked off a ledge** comes from the pushes that exist: a push moves
  the body off its ground, Move (or the clone's step) drops it, and it
  lands off its feet. No new shove.
- **The strike machinery**: a landing is the attacker striking itself
  (`check` lets a landing name its body as its one target). It is quiet
  like a shot (no roll, no cadence, no guard lowered), makes none of a
  striker's own checks (a clashed, opened, flinched or retching body still
  lands), meets no weapon, grows no muscle, leaves the `clashes` row, and
  starts at full force on an opened body. Its `strikes` row keeps `fall`
  as weapon and attack; the cadence passes over it.
- **Knobs**: four new, 283 in all (`fall.give_mm`, `fall.blow_pm`,
  `fall.area`, `fall.reach_mm`). The slab's thickness (100 mm) and rise
  (400 mm) are constants in `fall.rs`. `FORMAT_VERSION` stays 65 and
  `SCHEMA_VERSION` 18: nothing stored changed shape (a landing is a
  `strikes` row like any).
- **Calls made here**: the page reports the fall (the server does not
  move bodies); the server holds the claim to what it knows and never
  takes a bigger fall than the place allows, but a page can always not
  report a fall it had. The speed is by real gravity from the height. The
  give is an energy (a height the legs take), so "about 2 m costs
  nothing" reads straight off the knob. A push off a ledge lands on the
  back. `fall` lines are rate limited (4 a second a connection) and
  answered with nothing; a refusal is labelled `fall:`.
- **Deviations**: the drawn body does not tumble in the air or land on
  its back: the server poses it on its back for the blow only. The
  ground's material (earth, timber, stone) does not change the blow.
- **Not done**: falling onto another body; a landing's sound; the clone
  does not yet know drops (slice 3); the off-feet landing is harsh at the
  defaults and may want its own knob after play.

## What was built: slice 3 (the clone on the place)

- **Its map** (`game/client/nav.js`, `Nav`): a 0.5 m grid over the field,
  up to four places one above another in a column (the floor under the
  bridge and the bridge). A place is a top under the middle of a body's
  hull (0.25 m each side, its blocks covering at least 30 % of that: no
  standing on a rail or a post's top) that leaves the hull clear lifted
  a step: the clone's own step rule. Places join to their eight
  neighbours as a walk (walked as the step walks it, an eighth of the way
  at a time: a stair is a walk, a 0.6 m ledge is not), a jump up (to
  `move.JUMP_HEIGHT` less 0.1 m, headroom checked) or a drop. Built from
  the blocks by the player's numbers (Move's hull, height, step, jump).
  About 18,000 places; 0.2-0.4 s to build in node, so the page grows it
  3 ms a frame after the place comes (a few seconds; until then the clone
  walks straight as before). `Nav.touch` marks a box to build again, for
  when blocks change (slices 4-5); nothing calls it yet.
- **Its way**: A* over the map, a jump counting 1.5 m more, a drop 0.5 m
  and 0.5 m a metre down; never a drop past what it is let. Each frame its
  goal (from its mind, its gear, its archer, its thrower, unchanged) goes
  through `Nav.route`: a goal it can walk straight to on one level within
  12 m is kept as it is (so a fight on a floor is exactly as before, and
  the old room never asks the map); else it heads for the farthest
  waypoint of its way it can walk straight to, closely at a stair's foot
  or a ledge, jumping at a jump's edge. The way is found again every
  0.5 s, or at once when the goal moves a metre or it strays 1.5 m. A way
  costs 0.1-3 ms in node.
- **Its step** is `Nav.stepBody`, the page's and the simulator's: held
  out of blocks (lifted a step on the ground, none in the air, sliding one
  axis at a time), on the highest top under its hull, a jump at Move's
  speed when its way says so, falling under Move's gravity. Its landings
  go to the server as the player's do (slice 2).
- **Its drops**: no further than its legs take unhurt: `fall.give_mm` ×
  its standing legs (caps) of two, less 0.2 m (2.2 m whole). Any drop when
  it flees (Feet's "flee"), or when you are more than a metre below it and
  it is losing: its blood less than yours by `clone.losing_pm` (150 per
  mille).
- **With a bow, the high ground**: looked for once a second, within 35 m
  of way: a place at least `clone.high_mm` (1.5 m) above you that sees
  you, 5 to 18 m off; higher, nearer and nearer the middle of that range
  is better. It goes there and faces you; the Archer draws and looses as
  before.
- **Against your bow, cover**: with your bow in your hands and its not,
  more than 6 m off, a place within 10 m of way your eye does not see
  (its chest and head both hidden), at least 1.5 m nearer you; it waits
  there `clone.cover_ms` (1.5 s), then the next. With no cover ahead it
  comes straight on.
- **The walk-in**: in the arena a new clone's first rack trip (Gear) is
  made at once from its edge, for anything on the racks that scores above
  its plain sword at all, whatever the time (`walkIn`); in the old room
  nothing changes.
- **Heights in its blows**: Ward's and Senses' blow heights were world
  heights where the rest are from its feet; now from its feet (no change
  at floor level).
- **Knobs**: four new, 287 in all (`clone.nav`, `clone.high_mm`,
  `clone.losing_pm`, `clone.cover_ms`). `FORMAT_VERSION` 65 and
  `SCHEMA_VERSION` 18 unchanged.
- **The duel simulator** keeps the old room for every table it printed,
  identical to before slice 2 and 3 (diffed line for line), and then
  prints the arena's: scenarios on the heights (the clone's way, step and
  walk-in as the page's; the player scripted, walking its own way) and
  its choices of a place. Its player's chest, top and head are now from
  its feet, and a blade's height is taken from the player's feet, so a
  fight on the upper floor is judged as one on the floor (0 in the old
  room). With `node game/client/tools/duel-sim.mjs 40 8`:

  | arena scenario | took (s) | met (s) | max y | worst drop | blows/min | land % |
  |---|---|---|---|---|---|---|
  | walkin: from its edge, you in the keep | 5.8 (a spear) | 13.4 | 0.1 | none | 14.3 | 68 |
  | meet: both from the edges | - (ran at you instead) | 7.7, at (-4.1, -6.2) | 0.1 | none | 18.4 | 95 |
  | upper: you on the upper floor | - | 9.2 | 3.0 | none | 16.9 | 100 |
  | hollow: you below the 4 m face | - | 12.2 (the way round) | 3.0 | 0.4 m | 6.4 | 94 |
  | hollowlosing: the same, losing | - | 4.7 | 3.0 | 3.0 m | 15.8 | 88 |

  Its choices: with a bow from the keep's north, the upper floor's top
  step reached in 3.5 s; from the field, 8.2 s; against your bow from the
  north field, behind the keep's north wall in 1.5 s and unseen 20 s of
  20.
- **Calls made here**: the page plans and the server is not asked (the
  server has no map; it holds places and judges falls as in slices 1-2).
  The map is the plan's built blocks, not a hand-drawn graph. A straight
  goal stays straight so the fighting clone's footwork is untouched.
  The clone's view of you keeps its sight rules; cover is the place's
  blocks only.
- **Deviations**: the simulator's arena runs are its melee scenarios with
  the place (its own room's bow and throwing duels stay flat); high ground
  and cover are measured by walking the choice, not by a bow duel. In
  the meet the clone ran at you as you passed your own rack (its feet's
  rule) rather than finishing its walk-in.
- **Not done**: the map is not told of changed blocks (none change yet);
  the overhead camera still ignores height; the clone jumps only where its
  way says (never to dodge); it never climbs onto the bridge from below
  by a jump (3 m); its run to the high ground is not weighed against your
  approach; a way search that finds nothing costs up to about 3 ms, once
  each 0.5 s at most.

## What was built: slice 4 (weapons meet matter)

- **Matter rows** (`game/models/place.txt`, plan 2): each material says
  the force that adds a level per 100 mm of depth for an edge, a blow and
  a point (the depth is the block's size along the struck face's axis),
  its wear on a weapon (per mille of stone's), the most levels it takes,
  and how fast an edge bites into it (mm/s; 0 is none). Cobble, timber
  and plank go to 4 (gone); flag and rock crack to 3; grass and earth
  take nothing (a blade lodges in them). Materials with no row (the old
  room) keep the old rule.
- **The posts and beams** are laid in shorter blocks so a cut takes a
  piece and not the whole: posts in 300 mm courses, the gallery's beams
  500 mm along z, the bridge's 500 mm along x. 73,580 blocks (59,084
  ground); the digest both sides pin is 1943984728.
- **The server judges** (`game/src/matter.rs`): a stone line may now name
  its block (and a surface, 5 being an underside). In the strike's one
  transaction the weapon is marked by the material's wear (`stone::meet`)
  and the block raised by `force / (per100 × depth / 100)` levels, the
  force being what the weapon brought (`clash::swung_by`), capped at the
  row's most; ground columns stop at 3. A thrown thing or an arrow sends
  `meets <item> <block> <surface> <edge|point|blunt>` before it lands,
  judged the same way at the stone rate (thrown things are not marked by
  it). A block more than `matter.reach_mm` from the body is refused. The
  result is a `BlockState` (level, drop, since) in `place_changes`, sent
  to both pages in a new `blocks` frame and with the place on connect. R
  clears it.
- **The page**: a stone line names the block it found. A weapon sticks
  and an edge bites by the block's matter: a blade lodges in timber, plank
  and earth and glances off stone; a mace never lodges. A weapon stuck in
  a block that goes is let go. Gone blocks leave `near` and `nearGround`;
  only the chunks a change touches are rebuilt (about 5 ms for two); a
  marked block is drawn darker with cracks by its level.
- **What it takes**: a mace heavy missed into a keep wall cracks a
  cobble; two knock it out. A sword heavy chips a cobble and lodges in a
  timber post; two cut through a course. A plank goes in one sword heavy,
  a bridge beam in two.
- **Knobs**: two new, 289 in all (`matter.blow_pm`, `matter.reach_mm`).
  `FORMAT_VERSION` 66 (the `place_changes` table); `SCHEMA_VERSION` 18
  unchanged. The server test's knob count (279, already stale) is now 289.
- **Calls made here**: knocked-out blocks vanish rather than lie as
  rubble. Whether a weapon lodges is the page's call, as sticking was;
  the server judges the block and the wear. Edges bite only in clicked
  swings, as before.
- **Not done**: arrows into blocks and the look of the cracks were not
  seen in play; the simulator's place never breaks (its tables are
  unchanged, see slice 5).

## What was built: slice 5 (pieces fall)

- **Pieces** (`matter::settle`): after a block goes, a search from each
  of its neighbours over joined blocks (meeting on every axis, touching
  on at most one). A piece with nothing footed (a ground column, or a
  block standing at or below the ground that has not fallen) is loose.
  It falls straight down by the least gap to a top beneath it, and every
  block of it is stored fallen by that drop with one `since`. The search
  stops at 30,000 blocks. No stress: a piece held by one block stays.
- **What falls**: a free-standing stair post cut low drops its five
  courses 300 mm onto its stub (36 kg); the bridge cut through inside both
  pairs of posts (a plank and the two beams at each end, about ten sword
  heavies) drops its middle 2.7 m to lie on the floor, its top at 0.3 m.
- **On the page**: a falling piece is drawn coming down at Move's gravity
  (a `uLift` on its own meshes), then lies in the chunks. A body on it is
  set on its top and falls with it (its landing judged as any fall, slice
  2); the clone's map is told (`Nav.touch`) over the changed box.
- **A crush**: a body whose feet are under a landed piece's top is
  reported, `crush <body> <block> <pose>`. The server checks the block
  fell, within `CRUSH_MS` (4 s), over the body's held place and within
  1.9 m above its feet, once per piece and body, then strikes it as a
  fall's blow from above: `fall::units(mass, drop, 0, matter.blow_pm)`
  through the landing path, so the body's tissues take it as any blow.
- **The duel simulator** (`node game/client/tools/duel-sim.mjs 40 8`):
  every old-room and arena number is as before slice 4 (diffed line for
  line against 05a4814; only the map's build time differs, 432 ms against
  421 ms). The old room has no matter rows, and in the arena runs no
  weapon met timber or stone in a way that changed its sticking; the
  sim's place never breaks.
- **Calls made here**: pieces fall straight down and never topple (a cut
  post's top drops onto its stub and stands). The search runs from the
  ground's side, by connection only, as asked.
- **Deviations**: the server's hold, rest and landing checks still read
  the plan, not its changes, so a body is held where the page says it
  stands; a crush's death reads as a fall.
- **Not done**: a crush and a body riding a piece down were not seen in
  play; rubble, toppling and dust; the clone does not know to cut the
  bridge or to keep out from under a piece.
