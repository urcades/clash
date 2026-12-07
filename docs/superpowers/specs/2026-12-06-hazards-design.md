# Hazards and the living place (arena, part 2)

**Status:** approved by the owner 2026-12-06 ("I approve").

The next arena project, named by the arena design ("hazards next") and in
`docs/BACKLOG.md` (project 10). The owner (2026-12-06): "Let's keep going
with hazards, or more actively involved environmental effects/systems".

Lines marked **(owner)** are the owner's answers (2026-12-06). Lines marked
**(call)** are the designer's, for the owner to check.

## 1. What the owner asked for

- **(owner)** **Both fixed hazards and systems that spread and change**,
  with full examples of each ("C would be a good approach, but I do want to
  see full examples of both A and B"). **Fire is the system to focus on**,
  "since it could affect other weapons/secondary effects".
- **(owner)** **Bodies drown in water and slip on ice; spikes are in.**
  "things like large weights or crushing gears/wheels/doors/gates should be
  considered".
- **(owner)** **The ruin grows**: "adding a few floors, some objects strung
  up with chains or ropes that can be cut free, etc".
- **(owner)** **Fire from everywhere**: "All of the above - fixed fire that
  can be grabbed or interacted with, shelves of oil pots, etc". Braziers
  and wall torches; torches carried, thrown and used; lit arrows; weapons
  made hot; oil.
- **(owner)** **Fire on a body ("C")**: it chars skin and burns deeper with
  time; cloth catches and burns on the body; mail and plate heat and burn
  what is under them; fire and smoke spend wind and choke; burns add pain
  and weaken the part.
- **(owner)** **Water flows ("C for sure")**: bodies float or sink by their
  weight, swim at a cost in wind, and drown under; armour and wounds drag
  them down; water puts fire out and washes oil off; "we should design a
  flowing water feature of the test level that interacts with the central
  ruin".
- **(owner)** **Ice ("B")**: slippery; fire melts it to water; ice over
  water breaks under weight or a heavy blow. Cold as a body system is not
  in this project (side list).
- **(owner)** **Mechanisms driven by the water ("C")**: the stream turns a
  wheel, the wheel drives gears and a lift; a sluice gate decides whether
  the water runs; levers, pressure plates and ropes work the gates and
  weights; either body can use them.
- **(owner)** **The ruin spreads ("C")**: a stream across the field, a mill
  house with its wheel, a causeway, a gatehouse with a portcullis, a
  flooded undercroft under the keep, and a tower of several floors with an
  open shaft.
- **(owner)** **The clone avoids and takes chances ("B")**: it keeps out of
  danger, puts itself out, swims out, steps off ice; and takes what is in
  front of it (the lever while you are under the gate, the rope above you,
  an oil pot then a torch). Planning around hazards is not in this project
  (side list).
- **(owner)** **Built in one go and played as a whole ("C")**.

## 2. Goals and non-goals

Goals
- A bigger ruin with water through it, heights, and things hung over drops.
- Fixed hazards: spikes, ice, hanging weights, deep water.
- Systems that change the place over a fight: fire that spreads and burns
  timber away, water that floods and drains, mechanisms that move.
- Every hazard physical: what it does is voxels, tissues, breath and
  matter, judged by the server, by the same code for both bodies.

Non-goals
- A general fluid or heat simulation. Water runs along a laid-out course
  and fills set basins; fire lives on what can burn; heat is a figure per
  item and per body part, not a field.
- Cold as a body state, weather, day and night (side list).
- The clone planning traps (side list); a deliberate shove (still on the
  side list: bodies go into hazards by knock-back, knock-downs and falls).
- Climbing (side list), though ladders in the tower are walked as stairs.

## 3. The place, grown

**(call)** The plan (`game/models/place.txt`) gains new lines, materials
and named places; the field stays 64 × 64 m and the ruin takes more of it.

- **The stream** enters the field at the west wall through a grated
  culvert, runs east in a channel about 3 m wide and 1.2 m deep (deep
  enough to drown a body lying in it, shallow enough to stand in), passes
  the mill, goes under the keep's north side into the undercroft, and
  leaves by a culvert in the east wall. It splits the field: you cross by
  the causeway, the mill's footbridge, or by wading.
- **The mill house** (timber on a stone footing) stands on the stream's
  bank north-west of the keep. Its undershot wheel (about 4 m across) turns
  in the race. Inside, the wheel's shaft drives a great gear and a lift
  (a timber platform on a rope) up the mill's three floors. The gears are
  exposed: a body caught in them is crushed.
- **The sluice** at the head of the mill race: a timber gate worked by a
  lever on the bank. Open, the water runs through the race and the wheel
  turns; shut, the race drains and the water goes by the bypass into the
  undercroft, which floods.
- **The causeway and gatehouse**: the south approach to the keep crosses a
  ditch on a stone causeway into a gatehouse with a portcullis (iron-shod
  timber, held by a chain on a windlass, dropped by a lever inside or by
  cutting the rope that holds the windlass's pawl). A pressure plate in the
  gate passage can drop a weight from the murder hole above.
- **The undercroft**: vaulted cellars under the keep, reached by a stair
  from the keep floor and through the broken floor of the platform. The
  cistern (2.5 m deep) fills from the stream; how full it is depends on the
  sluice. A spiked pit in one corner, its spikes under the water when it
  floods. Ice on the cistern's still end (call: the undercroft is cold, the
  one place ice sits on water).
- **The tower** rises from the keep's north-east corner: four floors at
  3 m apart (to 12 m), timber floors on stone walls, joined by ladders and a
  stair, with an open shaft through the middle. Hung in the shaft and over
  the drops: an iron chandelier with candles (a fire source), a cage, a
  stone counterweight; each on a rope or chain over a beam. Shelves of oil
  pots on the second floor. Braziers on the top floor and in the keep.
- **Spikes**: the gatehouse ditch, the undercroft pit, and a row under the
  bridge in the keep. Spikes are a material (iron points set in timber):
  a body falling or knocked onto them is struck by their points, by the
  force model, as a thrust per spike under the body (a fall's blow,
  divided over the spikes it meets).
- **Ice**: the cistern's still end; a frozen puddle on the gatehouse's
  north side (call: "it is the shade"); both data in the plan.

**(call)** Blocks stay the slice-1 grid. New materials: water (not a
block a body stands on), ice, iron (portcullis, chains, chandelier, spikes),
rope, cloth (awnings, banners: they burn), oil (pots on shelves; as a
spill, a layer on tops), and coal (braziers). The frame-time budget is
watched as in slice 1: the place is about twice the blocks.

## 4. Water and ice

- **(call)** **Water is a level per cell**, not blocks: the stream's course
  and the basins (the race, the ditch, the cistern) are laid out in the
  plan with a bottom and a level. The level of each basin changes over
  seconds as the sluice is opened or shut (flooding or draining at a rate,
  a knob), and as fire melts ice. The server keeps the levels; the page
  draws them.
- **(call)** **Current**: each stream cell has a flow direction and speed
  (from the course in the plan). A body or a loose thing in moving water is
  pushed along by it, more when floating than when standing; through a
  culvert's grate a body is held against the bars (and can drown there).
- **Standing, floating, sinking**: in water up to the chest a body wades,
  slowed by depth. Deeper, it floats if its density with what it carries is
  below water's, else sinks and walks the bottom slowly. Density comes from
  the body's voxels (fat floats, bone and muscle sink, air in the lungs
  floats) plus held, stowed, carried and worn mass. **(call)** A body can
  shed a weapon or a strap of armour to rise (dropping, which exists).
- **Swimming**: a floating body swims at a slow pace, spending wind (a
  knob); wounded arms or legs swim worse, by the same capability rule that
  slows walking. A body without wind stops swimming and sinks.
- **Drowning**: when the head is under the water level, the body cannot
  breathe: wind runs down and then the existing suffocation rule takes it.
  Coming up, breath returns as it does now.
- **Fighting in water**: swings in water are slowed by depth (the water's
  drag on the blade, a knob); arrows lose most of their speed entering it.
- **Water and fire**: water puts out a burning body or thing that enters it;
  thrown water is not in this project (call). A soaked body or thing does
  not catch for a while (a knob).
- **Water and oil**: oil on a body or thing is washed off in water; oil on
  water floats and burns there.
- **Blood** in water is drawn as a cloud that drifts with the current
  (call: drawn only; the paint is not kept).
- **Ice**: a material on tops. Feet on ice hold poorly: a body cannot
  change speed or direction sharply (Move's grip on ice, a knob); a dash or
  a run slides; a hard swing, a blow taken or landing from a jump can put it
  down (the knock-down that exists, more likely on ice). Ice is matter:
  it cracks under weight over time and under a heavy blow, by the matter
  rules; ice over water that breaks drops the body in. Fire melts ice
  (the block goes, the water level rises a little).

## 5. Fire

- **Sources**: braziers (coal) in the keep and the tower; wall torches in
  sconces; the chandelier's candles; lit arrows; lit torches carried; hot
  weapons; burning oil; anything already burning.
- **What burns**: timber, plank, rope, cloth, coal and oil burn; stone,
  iron, earth, ice and water do not. Each burnable material has a row:
  how easily it catches, how hot and how long it burns, how fast it is
  consumed (data rows, not code).
- **(call)** **Fire on the place**: a burnable block has a burning state
  and a heat. Burning, it raises its neighbours' heat; a neighbour that
  passes its material's catch point catches. A burning block is consumed by
  its material's rate, by the matter levels slice 4 already keeps (marked,
  then gone); when it goes, what was held by it falls by the slice-5 rule.
  A rope burnt through drops what it held. The server ticks fire (a fixed
  step, integer heat, one transaction per tick for all of it, call); the
  page draws flames and embers on burning faces and changed chunks.
- **Smoke**: burning makes smoke that rises and fills enclosed rooms by
  volume (the keep's rooms, the tower's floors, the undercroft), drawn as
  haze. A head in thick smoke breathes it: wind runs down as in water, but
  more slowly, and the body coughs (the retching that exists). Smoke blocks
  sight: the clone does not see through it (its senses take the haze).
- **Fire you carry**:
  - **Torch**: an item (a weapon row: a short wooden club, its head
    burning). A blow with it is a weak club and lights what it touches.
    Thrown, it flies end over end (the throwing rules) and lights what it
    lands on. With E at a brazier or a burning thing, an unlit torch is lit.
  - **Lit arrows**: with E at a brazier while an arrow is nocked, the arrow
    is lit (call: a few seconds of burning; it lights what it lodges in).
  - **Hot weapons**: a blade or head held in fire (E at a brazier, held)
    heats; hot, it burns what it touches as well as cutting; it cools over
    time and at once in water. Heat is a figure per item.
  - **Oil pots**: items on shelves (taken with E, as from the rack). Thrown
    or dropped, a pot breaks and spills a pool on the top it hits and
    splashes what is near; struck on a shelf, it breaks there. Oil does not
    burn until lit; lit, it burns hot and fast. A body or weapon splashed
    with oil catches at once from any flame.
- **Fire on a body (owner, C)**:
  - A body in flame or touched by fire has its skin heated where it is
    touched; past a point, skin voxels char (a new tissue state, drawn
    dark), then the fat and muscle below, deeper with time in the fire.
  - Charred skin hurts by the existing pain rule and weakens the part it
    covers as other wounds do; it does not bleed (seared). **(call)** A
    charred part regrows with a scar after a kill, as wounds do.
  - Cloth (the cloth armour, a padded jack) catches and burns on the body,
    charring the skin under it, until it burns away or is put out; mail and
    plate heat (slowly) and burn the skin under them; a heated plate piece
    can be shed (dropped, which exists).
  - A burning body puts itself out by lying and rolling (call: lying down,
    which exists, puts out flames after a few seconds) or in water.
  - Fire and smoke spend wind; the head in flame chokes as in smoke, faster.
  - **(call)** Burns are applied by the server on its fire tick, as the
    bleeding clock is, one transaction per tick per body; the page reports
    nothing it does not see (what touches what is the server's, from the
    positions it holds).

## 6. Mechanisms

- **(owner, call)** **One connected machine**: the stream turns the mill
  wheel when the sluice is open; the wheel drives the gear train and the
  lift. Shut the sluice and the wheel stops, the race drains, the
  undercroft floods; open it and the gears run again.
- **Moving parts are moving blocks**: the wheel, the gears, the lift, the
  portcullis, the sluice gate and doors are groups of blocks with a pose
  (an angle or a height) that the server keeps and both pages draw.
  Moving surfaces carry what stands on them (the lift, the wheel's paddles).
- **(call)** **Crushing**: a body between a moving part and something solid
  (a gear's teeth and the next gear, the portcullis and the floor, the lift
  and the shaft's top) is struck by the moving part's force, as a crush
  (slice 5's `crush`), each tick it is caught; a strong enough body or a
  wedged weapon can stall a light part (call: a part stalls when the force
  it needs passes its drive, a knob; a weapon jammed in the gears is
  damaged by the matter rules).
- **Levers and plates**: a lever is pulled with E (two states: the sluice,
  the portcullis, the trap in the tower floor). A pressure plate trips under
  a body's weight (the gate passage's murder-hole weight). Either body can
  use them.
- **Ropes and chains**: a rope is matter (cut by an edge, burnt by fire); a
  chain is iron (not cut; its beam or its pin can be). What a rope holds
  falls or swings when it is cut: the chandelier, the cage, the
  counterweight, the portcullis's pawl. A swinging weight on a rope swings
  as a pendulum and strikes what it meets. Falling things land as blows
  (slice 5's rules); the chandelier also scatters its candles (fire).
- **Doors and gates**: timber doors on hinges in the keep, the tower and the
  mill, opened and shut with E, barred from one side; they are matter
  (hacked through, burnt down).

## 7. The clone (owner: B)

- **(owner)** It uses the same capabilities by the same code: carries and
  throws torches and oil, lights arrows, pulls levers, cuts ropes, swims.
- **Avoiding**: its map of the place (slice 3's Nav) learns costs: fire,
  thick smoke, deep water (unless it can swim with the wind it has), ice,
  spikes, the gears, under a hanging weight, the portcullis's line. It does
  not stand in them, and goes round them when a way exists.
- **Saving itself**: burning, it lies and rolls or makes for water; in deep
  water it swims to the nearest way out, shedding what drags it down when
  sinking; on ice it slows and keeps its feet; in smoke it leaves.
- **Taking chances in front of it**: the lever when you are under the
  portcullis or in the flooding undercroft; the rope above you; an oil pot
  thrown at you and then a torch or a lit arrow; lighting the timber under
  you when you stand on it; fighting you toward water, spikes or a drop by
  its blows' knock-back. Each is a choice by its wounds and yours, as its
  other choices are.
- **(call)** Every clone change is proven with the duel simulator, which
  gets the grown place, water, fire, ice and the mechanisms (as stand-ins
  where the full rule is the page's).

## 8. Build

On its own branch, `hazards`, built in one go and given to the owner as a
whole on 8096 **(owner: C)**. The builders still go in this order, each
step committed and tested, so a problem is found where it starts:

1. **The place grows, with the fixed hazards**: the stream's course (dry
   until 2), the mill and its wheel (still until 4), the causeway and the
   gatehouse, the undercroft and the cistern, the tower and its shaft;
   spikes; ice (slippery); things hung on ropes and chains, cut free to fall.
2. **Water and ice**: levels, the current, wading, floating, sinking,
   swimming, drowning, slowed swings, ice breaking into water.
3. **Fire**: braziers, torches, lit arrows, hot weapons, oil, fire on the
   place and on bodies, smoke, water putting it out, fire melting ice.
4. **Mechanisms**: the wheel and gears by the water, the sluice, the lift,
   the portcullis, levers, the plate and the murder hole, doors, crushing.
5. **The clone in it all**, and the simulator.

## 9. Constraints

- One rule for both bodies; every capability the player has, the clone has.
- The server is the authority for damage, water levels, fire and the
  mechanisms' poses; one transaction per strike or per tick; no floats
  stored.
- New numbers are tuning knobs or data rows; a format bump moves the
  stored arena aside.
- No new keys: E uses (levers, doors, lighting, taking pots), the rest
  exists. Free letters stay I, U and the digits.
- No melee or swing pin moves on dry flat ground.
- The page keeps 60 frames a second on the grown place, with fire, smoke
  and water drawn (budgets for flames and haze, chunks rebuilt only when
  they change).

## 10. Done means

On 8096 the owner crosses the stream by the causeway, drops the portcullis
on the clone with the lever, throws an oil pot and a torch onto the
gallery and watches it burn until the bridge falls, is dragged into the
flooded undercroft in plate and has to shed it to come up, slips on the
ice into the cistern, cuts the chandelier down onto the clone in the
tower, shuts the sluice to stop the gears that had caught the clone's
sword, and sees the clone pull the lever while they are under the gate.

## 11. Side list (set aside here)

- Cold as a body state (chill, numb hands, death in icy water).
- Thrown water (buckets); fire spreading by wind; weather; day and night.
- The clone planning around hazards (luring, setting fires ahead).
- A deliberate shove; climbing (ropes and chains climbed).
- General heat (a forge, metal glowing, tempering) beyond a hot weapon.

## What was built: slice 1 (the place grows)

- **The plan grows**: `game/models/place.txt` (plan 3). The same ground
  and the same ruin at the middle, with more round it. 76,079 blocks
  (55,516 earth columns, 20,563 part blocks), about 110,000 faces in the
  same 100 chunks (the arena had 73,580 blocks and 100,000 faces). The
  page builds it in about 50 ms; the clone's map in about 720 ms (grown 3 ms
  a frame, about 18,750 places). Format 67 (`SCHEMA_VERSION` 18).
- **New plan lines**: `grid` (bars at a pitch: grates, the portcullis, the
  cage, spikes), `basin` (a still water's box, bottom, level and brim) and
  `flow` (a stretch of the course and its way and speed), both kept in the
  plan and used by nothing yet. A part with cut 2 is a ceiling: its
  underside is drawn (the undercroft's vault). Both sides parse them and
  pin the same digest.
- **New materials**, each with a `matter` row: ice (stone, 917 kg/m³,
  chips and cracks), iron (no edge, blow or point bites), rope (an edge
  cuts it), cloth (an edge or a point), coal (a blow breaks it), spikes
  (iron points). Water and oil are rows only: no block is made of them.
  The shader takes 24 materials and draws ice (pale, streaked), iron (dark,
  rust spots), rope (twist), cloth (weave), coal and water.
- **The layout** (x and z in metres, the keep is −10 .. 10 both ways):
  - *The stream* (dry): the race, 3 m wide and 1.2 m deep, along
    z 21 .. 24 from the west wall to the east, each end a grated culvert.
    Fords of stone steps at x −2 .. 2 and x 22 .. 24; the mill's
    footbridge (x −15.5 .. −14.5) and the bypass's plank bridge (x −20.5 ..
    −19.5). The sluice at x −26.6 (a timber gate in a frame, raised, and its
    lever on the south bank). The bypass leaves at x −29, runs south to
    z 9, east along z 7 .. 9, through a grate and a shaft under the keep's
    west wall and into the undercroft's channel, which leaves by a grate in
    its east wall. Basins: race (bed −1.3, level −0.3), bypass, the
    undercroft's channel (bed −4.0), the cistern (bed −5.3, level −2.9),
    the pit, the two halves of the ditch. Flows: the race east at 0.9 m/s,
    the bypass and the channel at 0.5 to 0.6 m/s.
  - *The mill* (x −24 .. −16, z 14 .. 21): a stone footing to 1 m, timber
    walls to 8 m, a door south (x −21 .. −19.6) and a loading door high in
    the east of the north wall (6 to 8 m). Floors at 3 and 6 m, ladders
    along the south and the west walls, a lift platform in the south-east
    corner on its rope to a beam. The wheel (4 m across, its axle at
    (−20, 1.4), in the race at z 21.2 .. 22), its shaft, a great gear and a
    pinion, all blocks, still. A hoist beam out over the race from the north
    wall's top (8 m); the cage (1 × 1 × 1.4 m, iron bars on a timber floor,
    its floor at 4 m) hangs from it over the race.
  - *The gatehouse* (x −10 .. −4, z −15 .. −10, its roof at 3.4 m) on the
    keep's south side, its passage x −8 .. −6. The portcullis (iron bars,
    up, in a slot), its chain and the windlass on the roof, a weight over
    the murder hole, the pressure plate in the passage (iron, flush), a
    banner, a ladder up the east side to the roof. The causeway (x −8.5 ..
    −5.5) crosses the ditch (z −21 .. −16, 1.9 m deep, x −14 .. −8.5 and
    −5.5 .. −1), whose bottom is timber beds set with iron spikes. A frozen
    puddle north of the gate (x −8 .. −5.8, z −9.4 .. −7.9).
  - *The undercroft* (x −8.4 .. 8.4, z 3.2 .. 9, its floor at −2.8 m, a
    vault under the keep's floor): a stone stair of 14 steps down from an
    opening in the keep's floor (x −6.8 .. −2.4, z 3.2 .. 4.8); the broken
    floor under the platform's east end (x 1.4 .. 3, z 5.6 .. 7), a 2.8 m
    drop; the cistern (x 4.4 .. 8.4, z 3.2 .. 6.6, 2.5 m deep) with ice on
    its still end (z 3.2 .. 4.6, its top at −2.85); the spiked pit (x −8.4
    .. −6.6, z 5 .. 7, its bed at −4.3); the channel along the north wall
    (z 7 .. 9).
  - *The tower* (x 10 .. 20, z 8 .. 18, against the keep's north-east
    corner, walls to 13 m): doors south and west, floors at 3, 6, 9 and the
    roof at 12 m round an open shaft (x 13.8 .. 16.2, z 11.8 .. 14.2),
    ladders turning round it. Two beams over the shaft at 12 m: from one
    the iron chandelier (its ring at 6.9 m, four cloth candles) on a rope
    over the beam and down to a cleat on the third floor; from the other a
    stone counterweight (at 2 m) on an iron chain. Oil shelves on the
    second floor's east wall; a brazier on the roof, a sconce, a banner.
  - *In the keep*: a row of spikes on the floor under the bridge's west
    span (x −6.4 .. −3.2, z 1.7 .. 2.7, points to 0.4 m); a brazier (iron
    leg and bowl, coal) at (−6.5, −3.5); two sconces.
  - Anchors for the later slices: the braziers, torches, candles, the six
    oil pots, the sluice's and the portcullis's levers, the windlass, the
    plate, the murder hole, the lift.
  - The old cart moved south out of the tower's ground floor (it is now at
    z −13.8 .. −10.1) and the fallen column 0.8 m east, clear of the mill.
- **Ladders are stairs**: treads of 250 mm rising 250 mm (12 to a floor of
    3 m), 1 m wide, with a metre clear before the bottom tread. Move walks
    them as any stair; the clone's map links them as walks. A steeper run
    (250 up in 200) was too steep for the map's walk link and too narrow
    for its footing rule.
- **Spikes** (`fall.rs`, the server, both bodies): a body landing with
  blocks of the material named `spikes` under its lowest voxels (within a
  voxel of the lowest; their tops no higher than its feet) is struck by
  their points, not by the slab. The legs keep `spikes.give_pm` of their
  give (250 per mille); the blow is the fall's as ever, divided evenly
  over the points met, at most `spikes.most` (4), the nearest the middle
  first. Each point is a pointed piercing zone (a thrust by
  `force::is_thrust`, the strike's variant `point`) of contact area
  `spikes.area` (45, a spear's point) as thick as the spike, rising
  0.4 m through the body at that spike, each its own strike and its own
  transaction. A 2.4 m drop onto the keep's floor costs nothing on the
  feet; onto a point it goes into the foot. Spikes stand 300 mm apart,
  so a foot can come down between them and a body is often met by one.
- **Ice** (the page; the clone's step too): `Place.footing` names the
  material under the feet (the block topped within 50 mm under them, the
  hull's middle first). On ice Move's ground friction and the stride's push
  are × `move.ICE_GRIP` (150 per mille): a run takes about four times as
  far to stop, a turn carries on, a dash slides on after it. The clone's
  step (`Nav.stepBody`) on ice holds its velocity to change by at most
  Move's push × the grip a second, so it slides the same way; off ice its
  step is as before. The duel simulator steps by the same code.
- **Hung things** need no new code: a rope is blocks, joined only to its
  cleat (its run over the beam keeps 1 mm off it and off the floors), so
  slice 5's settle drops what it held when it is cut. A rope's run down to
  its cleat is one block, so a cut there leaves no stub for the rest to
  fall onto. Cut at the cleat, the chandelier drops 6.9 m down the shaft
  to the tower's floor; the cage drops 5.3 m into the race's dry bed. A
  chain is iron: an edge does nothing to it. What falls lands on a body
  under it as slice 5's crush.
- **The clone's map**: six levels a column (the tower's five floors and
  the ground). It finds its way to the tower's roof, the mill's top floor
  and its loading door, the gatehouse's roof, down the undercroft's stair
  (or by the broken floor), onto the ice, over the fords, and to its rack.
  `Nav.nodeAt` now looks a ring farther out while the level it found is
  more than a step under the feet: over the undercroft the floor beside it
  wins (a new clone at its rack stood "in the cellar" and never set off).
- **Knobs**: four new, 293 in all (`move.ICE_GRIP`, `spikes.give_pm`,
  `spikes.area`, `spikes.most`).
- **The duel simulator** (`node game/client/tools/duel-sim.mjs 40 8`): the
  flat room's rows are unchanged. The arena's:

  | arena scenario | took (s) | met (s) | max y | worst drop | blows/min | land % |
  |---|---|---|---|---|---|---|
  | walkin | 7.4 (a spear) | 14.9 | 0.1 | none | 12.6 | 81 |
  | meet | - | 9.1, at (−4.2, −6.2) | 0.1 | none | 16.3 | 99 |
  | upper | - | 9.2 | 3.0 | none | 16.9 | 100 |
  | hollow | - | 12.1 | 3.0 | 0.4 m | 6.9 | 91 |
  | hollowlosing | - | 4.8 | 3.0 | 3.0 m | 16.1 | 92 |

  Its choices: with a bow the upper floor in 3.5 s from the keep's north,
  10.3 s from the field; against your bow behind the keep's north wall in
  1.8 s, unseen 20 s of 20. The map built in 716 ms.
- **Frame time**: not measured at 60 frames a second: the browser pane
  was in the background (its frames came three a second). The work of one
  frame there, CPU and GPU (`gl.finish`), in the field: median 4.6 ms, p95
  18.7 ms; a background frame runs several ticks of catch-up, so these are
  upper bounds. The faces drawn rose by about 9%.
- **Calls made here**: the tower stands outside the keep against its
  north-east corner (not on it), so the keep's floor and racks stay as they
  were; the stream does not pass under the keep: the race runs along the
  north and the bypass goes into the undercroft (so shutting the sluice
  floods it, as section 6 has it); ladders are stairs; the knock-down on
  ice is not built (there is no knock-down that comes and goes: down is
  only a body with no leg to stand on, or out), so a push on ice slides
  further and no more; the doors are openings until slice 4; the cistern
  is dry and its ice is a slab over the empty basin (it falls in if it is
  broken).
- **Not done** (and not checked): spikes struck only by a fall, not by a
  body walking or knocked onto them along the ground; the clone does not
  avoid spikes, ice or hanging weights (slice 5); the oil, braziers,
  candles and torches are inert; the wheel, gears, sluice, portcullis,
  lift and plate do not move; a swinging weight does not swing. The new
  places were walked with Move and the map in node, and the page was
  looked at once (the ditch and the gatehouse); the tower, the mill and
  the undercroft have not been looked at in the page. The map keeps a
  place 0.1 m under the keep's floor over the vault (its top is at −0.1
  and a body lifted a step fits); it is harmless so far.
- **Seams for slices 2-5**:
  - *Water* (2): `Plan.basins` and `Plan.flows` (both sides) are the
    levels and the current to start from; the levels are data in the plan,
    the server will keep their changes as it keeps `place_changes`. The
    material rows `water` and `oil` and the `water` pattern (12) are
    there for drawing a level. The ice's matter row (chips, cracks) is the
    start of ice breaking; `Place.footing` is where a foot in water or on
    oil can be told.
  - *Fire* (3): the anchors (braziers, torches, candles, oil-1 .. 6);
    cloth and rope are timber-class (they will burn); coal under the
    braziers' bowls.
  - *Mechanisms* (4): the wheel, gears, sluice gate, portcullis and lift
    are named parts in the plan, each a group of blocks to pose (the tower
    floor's trap is not laid out yet); the levers, windlass, plate and murder hole are anchors. The
    portcullis is iron (`grid portcullis-bars`), held by an iron chain.
  - *The clone* (5): `Place.footing` tells it ice; the spikes, the hung
    things and the gears are found by material and part name.

## What was built: slice 2 (water and ice)

- **Levels, the server's** (`game/src/water.rs`). One level per basin of
  the plan (`basin` lines). With the sluice open each basin rests at its
  plan level. Shut, it rests at its new `fill <basin> <level>` line's
  level. When the sluice moves, a `water` row (from, toward, since) moves
  each level at `water.fill_mm_s`. Nothing ticks: a level is worked out
  from the row and the time. The `sluice` table holds the mill's sluice.
  Until slice 4's lever, the ` panel has a test aid button ("shut the
  sluice" / "open the sluice"; the lines `sluice 1` / `sluice 0`). The
  `water` frame gives the page each basin's level now and where it is
  going, and the page moves it on at the same rate. Open (the start):
  the race is 1 m deep and running east, the cistern is full under its
  ice, and the bypass, the undercroft's channel and pit are dry. Shut:
  the race drains to its bed, and the channel and pit flood to −2.9.
- **The plan** (version 4): the race split into `race-head` (always
  full) and `race`. Five `fill` lines. The cistern's sill raised so it
  holds the water at −2.9. 76,088 blocks (55,516 ground), digest
  2004572039.
- **Floating, by density** (server `water::density`, the `float` frame).
  Mass is `fall::mass_g`. Room is the body's voxels, plus the lungs' air
  (`water.air_ml`), plus what it holds and carries (by its parts' volume),
  plus its armour (by mass over the material's density). Defaults: a bare
  body 981 kg/m³ (floats); padded cloth 886 (floats); mail 1021 (sinks,
  barely); light plate 1188 and heavy plate 1412 (sink).
- **Bodies in water** (`game/client/water.js`, Move's `water` tick,
  Nav.stepBody's `wade`). One rule for both bodies, the duel simulator's
  clone included. Wading: the step × a share that falls with depth (to
  `water.wade_pm` at the chest, `water.bottom_pm` past it), no dash, a
  jump only below 1 m. The feet follow steps down as on land. Afloat
  (floats, deep enough, wind left, not gasping, not locked): it swims at
  `water.swim_pm` of the run, its feet `water.float_mm` under the
  surface, and it hauls itself out onto a bank a step over the water. Not
  afloat, deep: it falls as on land until the water is over its chest,
  then sinks at no more than `water.sink_mm_s`, and walks the bottom. The
  current (the plan's `flow` lines) pushes it: fully afloat, a share
  (`water.push_pm`) by depth wading.
- **Wind**: afloat (swimming or treading) trickles `wind.swim_per_s`. The
  head under trickles `wind.under_per_s` as well. No recovery in water.
- **Drowning** by the suffocation rule. The page sends `wet <body> <x y z>
  <0|1>` lines (4 a second per body while in water or on ice, and one
  more on leaving). The 1 means the head is under with no wind left, or
  locked. The server holds that to its own levels (`water.under_mm` of
  water over the held feet) and stops the body's breath (a `breaths` row,
  marked in `drowning`). It faints and dies by `breath.*`. Head up again,
  the water's breath goes. A breath stopped for another reason stays as
  it was.
- **Ice over water**: each `wet` line on ice over a basin adds the
  body's weight × time. Each `ice.crack_kgs` (kg·s) raises the block a
  level by the matter rules. At the last level it goes, and the body
  drops into the water. An 80 kg body breaks the cistern's ice in about
  7.5 s. A landing on it strikes it (`water::ice_blow`), and a blow
  breaks it as any block.
- **Falls into water** (`fall::caught`): each metre of water over the
  landing's top takes `water.catch_pm` (3 m) off the drop. Afloat counts
  as landed for the page's fall tracker.
- **Swings in water**: with the water over the waist, a swing's windup,
  active and recover times stretch, up to × `water.drag_pm` with the
  water at the shoulders. Both bodies, at the start of the swing.
- **Arrows and thrown things**: going in they keep `water.arrow_pm` of
  their speed, and under water the drag is 60× the air's (at least 0.5 a
  metre). They sink.
- **Drawn**: one translucent quad per wet basin at its level, ripples
  drifting with the current, both faces, after the solid things (Render's
  `frame.water`, `Water.surfaces`). With the eye under water, the screen
  is tinted. In the page, 3 wet basins are 18 vertices. Building them
  costs about 0.002 ms, and a body's water lookup about 0.0006 ms.
- **Knobs** (15 new, 308 in all): `water.fill_mm_s`, `water.catch_pm`,
  `water.under_mm`, `water.air_ml`, `water.wade_pm`, `water.bottom_pm`,
  `water.swim_pm`, `water.sink_mm_s`, `water.float_mm`, `water.push_pm`,
  `water.drag_pm`, `water.arrow_pm`, `wind.swim_per_s`,
  `wind.under_per_s`, `ice.crack_kgs`. FORMAT_VERSION 68.
- **Calls and deviations**:
  - One level per basin, not one per cell. The current is per flow box,
    not per cell.
  - The ditch stays dry. Nothing fills it yet.
  - The voxel body alone is too dense to float (1172). `water.air_ml`
    (9 L) stands for the air in the chest and the room the shell of
    voxels misses.
  - Swing drag stretches the page's times only. The server's blow force
    is unchanged in water (a seam).
  - Locked or down bodies do not float. Treading water costs wind. So a
    floater who stays in long enough tires, sinks and drowns unless it
    gets out (about 33 s from full wind).
  - The ice's load is kept per connection. Two pages open would count it
    twice.
  - Thrown things use the arrow's keep share.
  - The sluice's state starts open on a reset.
- **Not done, and not checked**: the clone does not avoid water or seek
  the ford (slice 5), and does not choose to swim. Nav's map does not
  know water. Fire put out by water is a seam for slice 3 (`Water.under`
  and the server's `water::level_at` are the test). Nothing floats but
  bodies: dropped items and pieces sink or lie as before. There is no
  splash, no sound and no wet look. The page was loaded on 8099 and the
  sluice moved the levels both ways. Nobody waded, swam, drowned or broke
  the ice in the page (the pane was hidden, so nothing was driven by the
  keys and the frame time was not measured). Those were tested in node
  and in the server's tests.
- **Seams for slices 3-5**:
  - *Fire* (3): `Water.under(W, p)` / `water::level_at` say whether a
    flame or a burning body is under water.
  - *Mechanisms* (4): `water::set_sluice(db, shut, now)` is what the
    lever calls. The mill wheel can turn while the race's level is over
    its bed.
  - *The clone* (5): `Water.body` tells it depth, swimming and drowning,
    and the density frame tells it whether its armour sinks it. Nav's
    map can take the water's wade share as a cost.

## What was built: slice 3 (fire)

- **First, the respawn fix** (`place::Built::standing_top`,
  `respawn.rs`). A respawned clone was set down at the lowest top under
  its anchor (the undercroft's floor, y −2.8 m, under the keep). Now it
  stands on the highest top at its anchor with 2 m clear over it. The
  first spawn and `R` were already right: the page puts a body at the
  anchor from 50 m above, and `R` clears the stance so the page does so.
- **What burns: data rows** (the plan, version 5). `burn <material>
  <catch> <heat> <burn_ms> <leaves> <smoke>`: timber (700, 120, 30 s
  a 100 mm), plank (500, 120, 40 s), rope (250, 80, 20 s), cloth (150,
  100, 20 s), coal (900, 200, never used up), oil (40, 400, 20 s a litre).
  Stone, iron, earth, ice and spikes have no row and do not burn. `room
  <name> <box> <vent_pm> <up>`: the undercroft, the tower's four floors
  (each rising into the next) and the mill's three. `lit <part>`: the two
  braziers' coal and the chandelier's four candles burn from the start.
  Both parsers (place.rs, place.js) read them. The digest covers blocks
  only, so it did not move.
- **Fire on the place** (`game/src/fire.rs`, `step`). The server ticks it
  every 250 ms (a thread per connection, `fire::tick`; at most 8 steps
  caught up; one transaction a step; a `fire_clock` row keeps the last
  step, so two pages do not tick twice). Each source (a burning block, a
  lit part, a lit thing lying or stuck) heats the burnable blocks joined
  to it, twice as much to those over it within 500 mm (fire climbs).
  Heat cools by `fire.cool_pm` a second. Past its material's catch point
  a block catches (oil on it: oil's catch point). Burning, it uses its
  fuel (oil first), is marked levels 1..3 as it goes (char), and then:
  timber, plank, rope and cloth go (`leaves` 0), and what they held falls
  by the slice-5 settle and crush code. A burnt rope drops the chandelier.
  Coal never runs out. Ice by a fire melts at `fire.melt`. Under water
  nothing catches and a burning block goes out (`water::level_at`, read
  before any write in the step).
- **Smoke**: each burning block's material smokes into the room over its
  top (per mille of the room, by its volume). A room vents by its
  `vent_pm` and rises into the room over it by `fire.rise_pm` a second.
  Drawn as drifting grey puffs and, with the eye in it, a haze over the
  screen. A head in thick smoke (`fire.thick_pm`) spends
  `wind.smoke_per_s`. Out of wind there, it chokes by the existing breath
  rule (a `breaths` row, marked in `choking`; it faints and dies by
  `breath.*`; out of the smoke the smoke's breath goes).
- **Fire you carry**:
  - Torches: an item and a weapon row (a weak club, 342 g, wood haft and
    a cloth head). Four burn in sconces from the start (rack places
    38..41, at the plan's `torch-*` anchors), lit for ever until water
    takes them. Taken with E as from the rack. Lit, one burns
    `fire.torch_ms` (10 minutes).
  - E by a fire (within `fire.reach_mm` of the chest: a burning block or
    a sconce's torch) with something in hand: the offer reads "hold E:
    light the torch", "light an arrow (drawn)" or "heat the <weapon>". It
    sends `light 1 <hand>` (the server answers `lit <body> torch|arrow
    N|hot`, or refuses). An arrow is lit only on a drawn bow (the first
    in the quiver, the one the page looses next), for `fire.arrow_ms`.
    A weapon is heated to `fire.hot` and cools by `fire.item_cool_s` a
    second; it burns while over `fire.burns_at`.
  - A lit thing or a hot weapon that meets a block heats it past
    catching (a struck block, `stone.rs`; a thrown thing or an arrow that
    meets one, `matter::thing_meets`). One that strikes a body chars
    `fire.touch` voxels on up to two parts it touched, catches cloth or
    oil there, and heats metal there (`strike.rs`, after the blow's pain).
    A lit thing lying or stuck is a source as a burning block is.
  - Oil pots: an item and a weapon row (held by the neck, about 0.9 kg).
    Six stand on the tower's top-floor shelves (rack places 42..47).
    Thrown with Y (the existing throw), a pot that lands breaks
    (`fire::break_pot`): `fire.pot_ml` spills over the tops within
    `fire.spill_mm` (by nearness; covered tops and tops under water take
    none) and bodies within that reach are splashed. A pot that strikes a
    body splashes it and breaks where it falls. Oil on a block catches at
    oil's catch point (40) and burns hot (400) and fast.
- **Fire on a body** (`fire::heat`, one rule for both bodies). The page
  sends `heat <body> <x y z> <flags>` 4 a second while a body is within
  3 m of a fire, aflame or oiled, or with smoke at its head (and one
  more on leaving); flags: 1 lying, 2 out of wind or locked. The server
  holds the position to its own `held` places and works it out:
  - The flames touch the parts at their height (bands: feet and legs to
    600 mm, hips and hands to 1100, the trunk and arms to 1500, the neck
    and head over; lying, every part). Each part touched chars
    `fire.char_per_s` voxels a second: its intact skin first, then fat,
    then muscle (`VoxelState::Charred`, appended last; drawn dark). A
    charred voxel is not intact, so it counts as lost by every rule that
    counts what is intact (strength, the legs, the lungs): the
    capabilities follow by the existing rules. It does not bleed. Each
    voxel charred is `fire.pain` pain by `pain::take`. No bars.
  - Worn cloth where the flames touch catches. Aflame, a part chars
    `fire.burn_per_s` a second and its cloth burns away at
    `fire.cloth_per_s` voxels a second (the piece goes when it has none
    left). The flames climb to the next part with cloth on it at
    `fire.spread_per_min` parts a minute. Bare skin keeps no flame: with
    no cloth left and no oil, a part goes out.
  - Oiled (splashed), every part is fuel: it catches from any flame and
    burns until `fire.oil_ms` has passed since it caught.
  - Worn mail and plate heat by `fire.metal_per_s` in the flames (to
    `fire.hot`) and cool out of them; over `fire.metal_burns` they char
    the skin under them as a flame does.
  - Water over the feet past `fire.douse_mm` puts it all out, cools the
    held things, and soaks the body (`fire.soak_ms`: it does not catch).
    Lying for `fire.roll_ms` puts the flames out.
  - Aflame, a body spends `wind.flame_per_s`. A head aflame chokes as in
    thick smoke.
- **Drawn** (`game/client/fire.js`, Render's `frame.fire`): round points,
  sized in metres, no textures. A burning block has up to 6 flickering
  flames rising off its top and a glow; a lit thing a few flames at its
  tip wherever it is drawn (hand, sconce, floor); a hot weapon's tip a
  small glow; a body aflame flames up its height. Flames and glows are
  added (light), the smoke blended over them, murked where the eyes do
  not see. Two draw calls and one buffer upload each a frame. A charred
  voxel is mixed 85% toward a near-black brown.
- **Knobs** (27 new, 335 in all): `fire.cool_pm`, `fire.rise_pm`,
  `fire.melt`, `fire.item_heat`, `fire.hot`, `fire.item_cool_s`,
  `fire.burns_at`, `fire.torch_ms`, `fire.arrow_ms`, `fire.reach_mm`,
  `fire.pot_ml`, `fire.spill_mm`, `fire.douse_mm`, `fire.roll_ms`,
  `fire.char_per_s`, `fire.burn_per_s`, `fire.cloth_per_s`,
  `fire.spread_per_min`, `fire.metal_per_s`, `fire.metal_burns`,
  `fire.oil_ms`, `fire.soak_ms`, `fire.thick_pm`, `fire.touch`,
  `fire.pain`, `wind.smoke_per_s`, `wind.flame_per_s`. FORMAT_VERSION 69
  (the `fires`, `smoke`, `item_fire`, `burning`, `choking` and
  `fire_clock` tables; the charred state; rack places 48).
- **The duel simulator** leaves the torches and pots out of the clone's
  rack (they are nobody's rack), and the clone's "at the rack" test
  (`pace.js`) takes its span from the racks only, not the sconces and
  shelves. Without that the corner and circling rows moved. With it the
  sim (`duel-sim.mjs 40 8`) is the same as before slice 3, line for
  line, flat rows and arena rows alike.
- **Planned counts that moved** (no pinned fixture): FORMAT_VERSION 69,
  knobs 335, plan format 5, rack places 48 (and 52 rack body ids), attacks
  56, weapon rows 25, page files 63; the rack strings in `server.rs` and
  the place counts in `rack.test.mjs` and `second-row.test.mjs`.
- **Frame time**: not measured (the test page ran in a hidden pane,
  where frames are held to about one a second). Building the fire's
  points costs about 0.015 ms a frame with 167 blocks burning.
- **Test aid** (the ` panel, "fire (test aid)"): "set alight what you
  face (or stand on)" sends `kindle <block>` for the block the player
  faces within 2.5 m, else the one under its feet. What does not burn
  does not catch.
- **Calls and deviations**:
  - Torches and pots live on rack places of their own (38..47), so E
    takes them by the rack's code and `R` puts them back. They are
    nobody's rack; the clone's gear does not choose them.
  - Lit parts (the braziers, the candles) are never used up and are not
    stored: the plan says they burn. They burn contained: they light what
    is put to them (E) and burn a body in their flame, but they do not
    heat the blocks round them and make no smoke. (At first they did, and
    the tower's floors caught from the brazier on their own and spread to
    the keep within a minute; a still arena now stays still.) Water over
    one puts it out while it is there.
  - Timber and plank burn through and go (nothing is left as char). The
    marks on the way (levels 1..3) are the char.
  - Smoke is per room, not per cell: one figure a room. In the open there
    is none.
  - A body's fire goes by height bands and parts, from the page's held
    position, not by voxel contact with the flames.
  - Heat lines are counted per connection (like the ice's load): two
    pages open would burn twice as fast.
  - The fire tick runs in a thread per connection, guarded by the stored
    clock, so it never steps twice for the same time. The `fire` frame is
    sent on connect (after `float`) and then only when it differs, so a
    still arena sends nothing. A hot weapon's cooling sends a frame each
    step while it is hot.
  - A kindled block is set a quarter past its catch point, so one step's
    cooling does not take it back under.
  - The torch is one-handed only (no two-handed rows): two hands on a
    300 g club changed nothing and broke the rule that two hands are
    quicker.
  - The pot's clay is not its own part (leather stands in for oil and
    clay together), so the parts do not overlap.
- **Not done, and not checked**:
  - Oil on water does not float and burn: oil spilt on water is lost (a
    seam: `spill` skips wet tops; a floating pool would be a basin's
    second level).
  - A pot struck on its shelf does not break there (only thrown pots
    break). A pot dropped (put down) does not break.
  - Smoke does not block the clone's sight, and the clone does not cough
    (the retching). The clone does not seek fire, light anything, throw
    pots or avoid flames (slice 5's mind). It burns, chokes and puts
    itself out in water by the same rule as the player when it happens
    to be there.
  - Charred voxels do not regrow differently from other wounds (they are
    made whole with the body after a kill, as every wound is).
  - A heated plate is not shed by a rule of its own (dropping exists).
  - No sound for fire.
  - No embers on burning faces: the flames are points over the block's
    top, not on each face.
- **Seams for slices 4 and 5**:
  - *Mechanisms* (4): `fire::kindle(tx, block, now)` sets a block
    alight; `fire::spill(tx, at, ml, radius, now)` pours oil (a tipped
    cauldron, a trap). A burnt rope already drops what it holds through
    `matter::settle`, as a cut one will.
  - *The clone* (5): the `fire` frame tells it which blocks burn, the
    smoke by room (`Fire.smokeAt`), whether it is aflame (`Fire.aflame`)
    and what is lit; `Fire.near` says whether a fire is in reach to light
    from. Nav's map can take burning blocks as a cost, and Senses can
    take a room's smoke as a haze.

## What was built: slice 4 (mechanisms)

- **The plan** (version 6; `place.txt`, both parsers). Four new lines:
  `mech <name> <kind> <parts> <pivot x y z> <axis> <lo> <hi> <start>
  <driver> <ratio_pm>` (kinds: turn, slide, hinge, swing; driver `-`,
  `water` or another mechanism), `use <thing> <action> <target>` (what E
  does at a thing: sluice, lift, drop, wind, door, push), `hold <mech>
  <part>` (a part whose going lets the mechanism fall) and `plate <part>
  <targets>`. 18 mechanisms: the mill's wheel (driven by the water), its
  great gear (on the wheel's shaft) and pinion (2.4 times faster, the
  other way), the lift, the sluice's gate, the portcullis, the windlass's
  drum (turned by the portcullis, 10 mrad a mm), the murder hole's weight
  and its trap, three doors (the mill's, two in the tower), three levers
  (sluice, mill, portcullis) and three swings (the chandelier, the cage,
  the counterweight). New parts were added at the end, so old block ids
  stand: three timber doors, the trap under the weight (the weight moved
  over the murder hole), the windlass's pawl and its rope, the
  portcullis's lever, the mill's lever. 76,120 blocks, digest
  1141317881.
- **Poses from a row and the time** (`game/src/mech.rs`). Each
  mechanism's motion is a `mechs` row (`MechRow`: from, since, rate,
  start, stop, mode). Its pose is worked out from the row and the clock,
  as a basin's level is, so nothing ticks and nothing is written while a
  thing moves:
  - linear: from + rate × the time inside [start, stop], held to lo..hi
    (a turn has no ends);
  - fall: from − ½gt², down to lo;
  - swing: A·e^(−t/`mech.swing_ms`)·sin(ωt), with ω = √(g/L) and L the
    pivot over the swing's blocks' middle.

  A driven turn's pose is its driver's × ratio. With no row, the wheel
  turns and everything else stands at its start. The `mech` frame sends
  one line per mechanism with a motion of its own (driven turns are
  worked out by the page), on connect (after `fire`) and when the rows
  change.
- **The mill**. When the sluice moves (`water::sluice_in`, the panel's
  aid and the lever alike, one transaction), `sluice_moved` works out when
  the race's level crosses `mech.wheel_mm` over its bed at
  `water.fill_mm_s`, and sets the wheel to stop then (shut) or start then
  (open). The lift is retimed to the wheel's window. The gate goes down
  or up at `mech.gate_mm_s`, and the sluice's lever is thrown. The lift
  moves only while the wheel turns: up or down at `mech.lift_mm_s` by
  the mill's lever or a pull on its rope. Shut the sluice and the lift
  stops where it is.
- **E** (`use <body> <thing>`, `mech::use_thing`). Refused when the
  thing is more than `mech.reach_mm` from the chest (the body's held
  place + 1.2 m) or cannot do it now:
  - the sluice lever shuts or opens the sluice;
  - the mill's lever and the lift's rope send the lift up or down;
  - the portcullis lever trips the pawl and the portcullis falls; pulled
    again it only resets;
  - the windlass winds the portcullis up or down at `mech.wind_mm_s`. It
    refuses while it falls, and refuses to raise it once the pawl's rope
    is gone ("the windlass will not hold it");
  - a door opens or shuts at `mech.door_mrad_s`;
  - a hung thing is pushed `mech.push_mrad` more, away from the body, up
    to its most.

  On the page the offer reads "hold E: …" (the nearest thing within 90%
  of the reach, unless the rack or the floor offers something nearer). It
  takes the same half-second hold as the rack. A refusal shows as a
  refused swap does.
- **The gatehouse**. A `hold` part that goes (cut through by `matter`,
  burnt by `fire::go`, both through `mech::block_gone`) drops the
  portcullis. The pressure plate (`plate <body> x y z`, sent once each
  time a body comes onto it) opens the trap at `mech.lever_mrad_s`, and
  the weight falls.
- **Ropes and chains**. The mill lift's rope and the swings' ropes go by
  the existing cut and burn code. A swing whose block is gone or has
  fallen is loose: no more swinging, drawn in the place's chunks, and
  refused a push. The chains are iron and are not cut by edges, as
  before.
- **Caught** (`caught <body> <mech> <block> <what> <pose>`,
  `mech::caught`). The page, which moves the bodies, says when a body is
  caught (what 0) or a weapon lodged in a moving part (what 1 or 2, by
  hand: the `stuckBy` entry's block). It sends one line every 250 ms per
  part and body. The server checks the part moved within `mech.late_ms`
  and its block, posed, is by the held body. Then:
  - Drive. A falling or swinging thing has no drive to stop. The mill
    (wheel, gears, lift) has `mech.mill_drive` (4000). A hand (doors,
    windlass, levers, trap) has `mech.hand_drive` (600).
  - Stall. If the drive is no more than what holds it (`mech.body_hold`
    1000, `mech.blade_hold` 2000), the part stalls for `mech.stall_ms`,
    from where it is: a door shut on a body, the windlass on a body under
    the portcullis.
  - Grind. A weapon jammed in a part that does not stall is ground by
    `stone::meet` at the teeth's speed (the wear rule).
  - Strike. Otherwise the body is struck through
    `strike::apply_landing`, one transaction per strike:
    - a fall: its mass from its height (as a falling piece's crush);
    - a swing: the drop its speed is worth (none under
      `mech.swing_hit_mm_s`; then it keeps `mech.swing_keep_pm` of its
      swing);
    - turning teeth: `mech.grind`;
    - a driven part: `mech.press`.

    The face moves through the body the way the part moves (down, up or
    sideways slab paths). The session strikes a body at most once per
    fall or swing pass, and once a step otherwise.
- **The page** (`game/client/mech.js`, wired in `main.js`; `mech` in
  `net.js`). The frame's rows are moved on each frame by the same rule.
  `Mech.step` puts the place where the mechanisms are, for both bodies:
  - a slide's blocks are raised in the place (`Place.raise`), so Move,
    Nav and the weapons meet them there;
  - a body standing on a rising slide is carried up (going down, Move's
    fall takes it);
  - a hinge's blocks are out of the way while it is open
    (`Place.setOff`, passed over by every query, as a gone block is), and
    while a body stands where it would shut. That body is then caught.

  Nav is told where a slide or hinge started or stopped. Each part is
  drawn by itself (`Render.setMoving`: its own mesh, with faces inside
  the part left out, and a model matrix). The place shader's `uLift`
  became a `uModel` matrix: patterns keep to the part, light to the
  world. A part's mesh is built again when its blocks change.
- **Knobs** (20 new, 355 in all): `mech.wheel_mrad_s`, `mech.wheel_mm`,
  `mech.lift_mm_s`, `mech.wind_mm_s`, `mech.gate_mm_s`,
  `mech.door_mrad_s`, `mech.lever_mrad_s`, `mech.reach_mm`,
  `mech.mill_drive`, `mech.hand_drive`, `mech.body_hold`,
  `mech.blade_hold`, `mech.grind`, `mech.press`, `mech.stall_ms`,
  `mech.swing_ms`, `mech.push_mrad`, `mech.swing_hit_mm_s`,
  `mech.swing_keep_pm`, `mech.late_ms`. FORMAT_VERSION 70 (the `mechs`
  table).
- **Planned counts that moved** (no pinned fixture): FORMAT_VERSION 70,
  knobs 355, plan version 6, blocks 76,120 and the place digest (both
  parsers' tests), page files 64. The socket tests' connect sequence has
  one more frame (`mech`, after `fire`).
- **The duel simulator** (`duel-sim.mjs 40 8`). Every flat row is the
  same as before, line for line. Of the arena rows, only "meet" moved:
  meet 9.1 s to 8.9 s, at −2.6,−4.3 (was −3.9,−5.7), routed 21% to 19%,
  17.3 blows a minute (was 15.6), land 100% (was 99). Walk-in, upper,
  hollow and hollowlosing are the same. The likely cause is the plan's
  new parts (doors, levers) changing the map a little. The sim gets no
  `mech` frame: the doors stand open and the slides stand at their start.
- **Frame time**: not measured (the test page ran in a hidden pane).
  `Mech.step` for two bodies plus 18 model matrices costs about 0.03 ms
  a frame.
- **Calls and deviations**:
  - Poses are analytic, not ticked: the server writes a row only when a
    motion changes (E, the sluice, a stall, a fall, a push, a strike on a
    swing).
  - A fold3 transaction's `read()` is of its start, not its own writes.
    Anything that reads a row written in the same transaction is handed
    the row (`retime_driven` takes the wheel's new row).
  - The page reports catches; the server judges them, as it judges
    `crush`. Crush "per tick" is a caught line every 250 ms while it
    lasts, each its own transaction.
  - Turning parts (the wheel, the gears, the windlass) are solid as
    built: they turn only in the drawing, and a body touching one while
    it turns is caught. Swings are solid at rest; where the swing is,
    `posed` finds it for the catch. An open door's leaf is drawn swung
    but is not solid (its doorway is clear).
  - The server's `place::hold` leaves moving blocks out (doors, the lift,
    the slides), so an open door or a raised lift does not push a body
    out of where the page put it.
  - Doors start open (so Nav and the sim are not shut in); the trap
    starts shut.
  - A slide coming down on a body is caught only when its bottom is over
    the body's knees: it lands on the body from above.
  - The levers are hinges, thrown by what they work (drawn only).
- **Not done, and not checked**:
  - The wheel's paddles do not carry a body; nothing rides a turning
    part.
  - A door is not barred from one side.
  - The chandelier's fall does not scatter its candles (fire's seam is
    there: `fire::kindle`).
  - A body on the lift going up into the shaft's top is not caught
    (only slides coming down catch).
  - A weapon jammed in a moving door or slide is reported and ground as
    in the gears; not tried in a browser.
  - Not tried with the real keys: E at each thing, the portcullis on a
    body, the lift ride, a door shut on the clone. The page loaded on
    8099 with no console errors, and the gatehouse and windlass were
    drawn. The pane was hidden, so motion was not watched.
- **Seams for slice 5 (the clone and the sim)**:
  - E for the clone: `Mech.offer(mech, cloneState.pos, now)` gives the
    `use` index within reach; send `use 2 <thing>`. The server's
    `use_thing` already takes either body.
  - Danger: `Mech.moving(mech, i, now)` and `Mech.posed` say where a
    moving part is. Nav can take a moving slide's or a turning part's
    cells as a cost, and avoid the plate (`b.plateBlocks`).
  - The sim: give `duel-sim.mjs` a `Mech.make(b)` and call `Mech.step`
    each tick with both bodies, to play doors, the portcullis and the
    lift.
  - Traps by the clone: the portcullis lever, the plate and the
    windlass are `use` lines, the same for both bodies.

## What was built: slice 5 (the clone and the sim)

- **Nav weighs danger** (`nav.js`). `find`, `spot`, `route` and `clear`
  take an optional `danger(x, y, z)`: the m of way that each metre walked
  at a place costs. It is a cost and not a wall: a hazard is still
  crossed when the way round costs more. It is worked out once per node
  per search.
  - A straight walk is not clear where it steps into more danger than it
    starts in, so the way is asked for instead.
  - With no danger, Nav is as before, with one exception. `nodeAt` now
    passes over a node well above the feet, as it already did for one
    well below. A body on ice over the cistern, which has no node, used
    to take the keep's floor 2.75 m above as its place. A body in the
    hollow used to take the floor over it.
- **Hazard** (`game/client/hazard.js`, new, in `page.rs` FILES after
  `nav.js`; 64 files became 65). The clone in the living place, as a
  layer over the Thrower in `main.js` and in the sim.
  - **Its costs**, read from the plan:
    - spikes and ice by their matter (ice over a basin is thin ice);
    - deep water: swimming, or sinking when it does not float or is out
      of wind;
    - wading: 1/wade − 1;
    - burning blocks (`Fire.burning`, a 1 m grid each frame);
    - smoke at its head, scaled up to thick;
    - the ground under the hung things (chandelier, cage) and under a
      raised or held slide (portcullis, the murder-hole trap's plate);
    - the paths of moving parts (gears, the lift, other slides).
  - **Saving itself** (`save`), first match wins:
    1. Out from under a part that is falling, lowering or turning,
       straight out of its box.
    2. Out of deep water. It swims straight to the nearest bank whose
       whole hull is dry and not on the ice, without crossing the ice;
       otherwise its way to the nearest shallow place. Sinking, it puts
       down what it holds (`put 2 <hand> feet`, the player's line).
    3. Aflame: straight to water deep enough to put it out (`fire.douse_mm`
       under its whole hull, within `clone.douse_mm`); otherwise off the
       fire and out of the smoke.
    4. Out of smoke past `clone.smoke_leave_pm` at its head.
    5. Off ice over water.

    While saving itself it makes no blow, dash or run (it runs only when
    the save says so). On any ice it neither runs nor dashes.
  - **Chances** (`chance`), at most one every `clone.chance_ms`, within
    `clone.chance_mm` of way, while it fights and you are not near it on
    its own floor:
    - **Cut a rope** over you: the chandelier's, the cage's, or the
      portcullis's pawl rope, with an edged weapon in hand. It goes to a
      place 0.4 to 1 m from the rope, not under what the rope holds,
      faces it, and swings a heavy blow at the rope's height. The blow
      goes through `Bout.give`, the swing and the stone line, as any
      blow does. It gives up after 3 swings.
    - **Pull a drop lever** over you (the portcullis lever). It goes in
      reach and holds E for 0.5 s by `Mech.offer` at its own feet, then
      sends `use 2 <thing>`, the player's line.
    - It gives up when the chance closes, when you come near, or when
      the time runs out.
  - **Waiting**: when the mind's goal costs more than `clone.refuse_cost`
    a metre (you standing in fire or on the spikes), it waits at the
    nearest place within half that, as near your goal as it can.
- **Knobs** (16; the count went from 355 to 371 in `tuning.rs` and
  `tests/server.rs`, a planned change). Costs are in m of way per metre:
  - `clone.hazards` 1000
  - `clone.spikes_cost` 20000, `clone.ice_cost` 3000,
    `clone.thin_ice_cost` 10000
  - `clone.fire_cost` 30000, `clone.smoke_cost` 20000
  - `clone.sink_cost` 40000, `clone.swim_cost` 6000
  - `clone.under_cost` 4000, `clone.gear_cost` 30000,
    `clone.refuse_cost` 10000
  - `clone.smoke_leave_pm` 200000, `clone.douse_mm` 15000000
  - `clone.chance` 1000, `clone.chance_mm` 8000000,
    `clone.chance_ms` 8000000
- **The sim** (`duel-sim.mjs`). In the arena it now does each frame:
  - keeps a Fire and a Mech (`Mech.step` for both bodies; a body caught
    is counted);
  - reads the water with the clone's floating;
  - gives its wind the swimming, under-water and smoke drains;
  - routes with the danger.

  Also:
  - An edged swing that meets a rope's block cuts it. A hung piece falls
    by the least gap and comes loose; a slide gets a fall row. A drop
    lever's `use` drops the portcullis.
  - Breaks go through `placeChanged`, which calls `Nav.touch`. This closes
    the arena leftover "Nav.touch is not called by breaks in the sim".
  - `hazardTable` runs each scenario with the layer on, and off
    (`clone.hazards 0`) where that compares.

  `node game/client/tools/duel-sim.mjs 40 8` (8 seeds, 40 s):

  | scenario | layer on | layer off (`clone.hazards 0`) |
  |---|---|---|
  | cistern | out of the water 8 of 8 at 1.2 s; 0.1 s on the ice | out 8 of 8 at 0.9 s; 1.6 s on the ice |
  | cistern in plate | puts down its sword 8 of 8, never out; head under 40 s | — |
  | spikes | 0.1 s on the spikes; met you at 2.6 s | 1.2 s on the spikes; met you at 2.1 s |
  | gate ice | 1.5 s on the ice | the same |
  | smoke (you in the burning tower room) | out at 2.4 s, then waits on the ground floor; 0 s by the fire | 40 s in thick smoke, 23 s by the fire |
  | aflame | put out in the race 8 of 8 at 1.6 s | 0 of 8 |
  | chandelier | cuts the rope 8 of 8 at 1.4 s; it falls on you 8 of 8 | 0 of 8 |
  | gate (you under the portcullis) | pulls the lever 8 of 8 at 1.5 s; caught 8 of 8 | 0 of 8 |

  - The cistern in plate stays under because it has no way to climb a
    2.4 m wall. The gate ice has no dry way: the ice fills the passage.
- **The rows that moved.** The old room's rows (lines 1–719) are the
  same line for line. The arena's rows moved:

  | row | meet (s), before → after | other changes |
  |---|---|---|
  | walkin | — | blows/min 12.9 → 13.1, land 68 → 72 % |
  | meet | 8.9 → 8.7 | — |
  | hollow | 12.1 → 18.6 | — |
  | hollowlosing | 4.8 → 10.7 | — |
  | the bow's spot | first reached 10.3 → 9.0 s | — |

  The hollow rows moved because of the `nodeAt` fix. Before, 4 of 8
  seeds "met" at 1.2 s by standing on the floor over you, since your
  place was taken as that floor. Now it walks round and down to you. The
  small moves in the other rows come from the same fix, from its way's
  costs (it keeps off the keep's spikes and the hung things' ground) and
  from the mechanisms now stepping in the sim. Turned off
  (`clone.hazards 0`), the meet row is 8.8 s.
- **Calls and deviations**:
  - **No roll.** A body has no lie-down of its own will, so aflame the
    clone does not roll. It goes for water, or else off the fire.
  - **Armour stays on.** No line sheds armour. Sinking, it puts down only
    what it holds, and that does not make it float. In plate in the
    cistern it drowns. That is the physics of the place, not a bug.
  - **No trap chance.** The trap is worked only by the plate, so the
    clone takes no chance with it. The pawl rope is a rope chance, and
    the portcullis lever is the lever chance.
  - **No torch or oil-pot chances.** Lighting a torch or arrow at a
    brazier and throwing an oil pot at you on timber or oil were not
    built.
  - Smoke does not blind the clone's senses.
  - **Its ways out ignore danger in their bound.** The search's cost
    counts the danger, so the reach of a way out is kept by distance
    (`most` m) and not by cost.
  - **Ice zones are wider.** Each is grown 0.3 m. A way off the ice wants
    0.4 m more, so its slide does not carry it back on.
  - **Chances are judged on its own floor.** It gives a chance up for
    "you came" only when you are within reach and on its floor. You,
    under the chandelier, are near on the map only.
- **Not done, and not checked**:
  - Not tried with the real keys. The page loaded on 8099 with no
    console errors, and `Hazard.decide` ran each frame. The pane was
    hidden, so the clone's saves and chances were not watched in the
    browser; the sim and `hazard.test.mjs` are the checks.
  - The server's answer to the clone's `use 2` and `put 2 … feet` was not
    watched: the lines are the player's, and the sim models them.
  - Smoke does not block its sight. Its chances do not count the risk to
    itself beyond its way's costs.
