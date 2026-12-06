# Hazards and the living place (arena, part 2)

**Status:** proposed 2026-12-06, waiting for the owner's approval.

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
