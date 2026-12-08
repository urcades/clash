# Weather: rain, snow, wind, fog and cold, as matter

**Status:** awaiting the owner's approval (2026-12-08).

A new project, after the primary pass (`docs/BACKLOG-2.md`, tier 7,
"Weather"). The owner (2026-12-08): "I'd like to work through a dedicated
pass for weather — rain, snow, wind (blows leaves or other debris) and so
on. It'd be nice if the physics of these weather effects were voxel-based
using the existing base voxel scale, i.e snowflakes were just voxels, they
accumulated into voxel-piles, and walking/attacks/movement deformed the
snow in voxelized manner. same with the water/rain effects - downstream from
voxel-driven rain, i think we'd need to treat water like voxel volumes, in
the same way minecraft does." And: "mechanically for the play loop, i
imagine every run has a randomized weather effect that persists for all
fights, through all stages/opponent loops."

Earlier, logged 2026-12-08 (BACKLOG.md side list): "fog that meaningfully
obscures vision, rain that accumulates water over time, obscures vision
with droplets, especially when looking up, snow that accumulates into thick
drifts that slow movement, obscure vision if standing still, all weather
effects being subject to various weather strength parameters, I.e gentle
snow vs blizzard. I'm inspired by ps2 era games like msg2 that had
beautiful weather effects that actually affected gameplay".

Lines marked **(owner)** are the owner's answers. **(call)** marks the
designer's choices, for the owner to check. The rest is left to the
builder.

## 1. The owner's answers

| # | Question | Answer (owner, 2026-12-08) |
|---|---|---|
| 1 | Which weathers | **A**: rain, snow, wind (with blown leaves and debris) and fog, each at a strength (gentle to a blizzard); wind can blow alongside any of them; a run can also draw clear |
| 2 | What snow is | **A**: stacks of 20 mm voxels on every up-facing surface (ground, wall tops, ledges, stairs, racks and stands); flakes fall as single voxels and land on the stack; wind drifts them into piles in the lee of things; feet pack snow into firmer, flatter voxels (paths and footprints show); deep snow slows by its depth; blows throw voxels up and out; a body falling or lying leaves its shape |
| 3 | What water is | **A**: voxel stacks on the same 20 mm grid; rain falls as voxel drops that add to where they land; water spills to lower neighbours in voxel steps, pools, runs down stairs and off ledges, soaks slowly into earth and grass but not stone; the hazards' stream, race and cistern become the same voxel water; snow melts into it, it freezes into ice in cold. Added by the owner: "to ensure that rain doesn't totally turn the level into a deep pool, maybe we add drainage grates along the edges of the arena that blood and water and other liquids can flow through. we could actively destroy water that falls beyond the grate so it's less of a performance issue" |
| 4 | Across a run | **A**: it builds across the whole run: snow, puddles and drifts carry from bout to bout, reshaped by feet and fights; the strength wanders slowly (a snowfall can thicken to a blizzard and ease), the weather's kind stays; a new run starts clear and draws again |
| 5 | What it does to the fight | **B**: footing (deep snow slows by depth, packed snow, wet stone and ice slip, puddles slow a little); wind pushes arrows, bolts, thrown things, the flail's head, leaves and debris by their weight, and a strong gust nudges a body; fog and heavy rain or snow hide what is far, for the clone's senses by the same measure; droplets on the view (more looking up), snow on the view standing still; rain puts out fires, washes blood, soaks cloth and padding so they weigh more; **and cold as a body state**: a body chills by the weather, wetness and what it wears; cold hands grip worse, shivering spends wind, a cold body tires; fire and moving warm it |
| 6 | The clone | **C**: it reads and uses the weather (firmer ground over deep snow and puddles, care on ice, fog and heavy snow to close unseen, losing you as you lose it, allowing for wind when it shoots or throws, moving or going to a fire when chilled), **and its temperament shifts with the weather** (some kinds bolder in fog or a blizzard; an undead or an automaton does not care about cold) |
| 7 | Liquids | **A**: spilt blood, oil, the undead's ooze, the automaton's oil and vomit join the voxel water: they run, pool and drain at the grates; blood tints puddles; oil floats and can burn on water; what soaks into earth, wood or cloth stays as today's paint stain, which rain slowly washes |
| 8 | How it reaches the owner | **A**: all slices on one branch, then one merge and deploy, minimal tests, judged in play |

## 2. Goals, non-goals, anti-goals

Goals
- Weather that is matter: snow and water are voxels at the bodies' and
  weapons' scale (20 mm, `VOXEL_MM`), that weapons, feet and bodies move
  and that move bodies, missiles and fires.
- Weather that changes how a fight goes (footing, sight, wind, cold), the
  same for both bodies (the 1:1 rule).
- One run, one weather, building over the run.
- Beautiful: the owner's bar is MGS2's weather.

Non-goals (for now)
- Thunder, lightning and hail (answer 1 chose A, not B).
- Day and night (its own project).
- The practice arena and arena selection (their own projects; the weather
  must work in any place, so they can use it).
- Weather in the weapon lab.

Anti-goals
- A weather that is only a look: every visible thing a body meets is
  matter it meets on both sides of the wire.
- Two kinds of water in one place (answer 3).
- Weather that drops the frame rate below 60 fps with both bodies in a
  blizzard (section 10).
- No pinned fixture re-recorded without the owner's word. Pins that depend
  on today's single-level water will move with answer 3; the builder lists
  each one and why, and asks before re-recording.

## 3. The grid

- **(call)** **One 20 mm column grid over the place's open sky.** Each
  column (20 × 20 mm, on the place's ground and every up-facing top) holds
  a short stack: from the surface up, packed snow, loose snow, ice, and
  water (with a liquid's kind and tint: water, blood, oil, ooze), each a
  count of 20 mm voxels (water and loose snow may carry part-voxels as a
  level within the top voxel, as Minecraft's water carries a level).
  Stacks sit on the place's blocks (which stay at their own sizes); a
  block's top is where its columns start. Where more than one surface lies
  in a column (a ledge over the ground), each surface has its own stack.
- **(call)** **Sparse and in chunks.** The ring is 38 × 38 m (3.6 million
  columns), the field 64 × 64 m (10 million). Only columns that hold
  something are stored, in chunks (e.g. 2 × 2 m); only chunks where
  something is moving (falling, flowing, drifting, melting, packed) are
  stepped. A chunk at rest costs nothing but its memory.
- **(call)** **Open sky.** Rain and snow reach a column only if nothing is
  above it: a roof, an overhang, the gallery, the gate's arch keep them
  off. Worked out once per place from its blocks (a sky map), and again
  when blocks break.
- **(call)** **Who keeps it.** The server keeps the grid, as it keeps the
  place's blocks and water levels today (it decides what a body stands in,
  what slows it, what it slips on, how cold it is). Both sides step the
  same integer rules from the same seed (as both build the place from the
  same plan today), so falling and flowing need not cross the wire; what a
  body or a weapon changes (packing, digging, throwing snow, a body's
  imprint, liquids spilt) is sent as changes, as block changes are now. The
  falling flakes and drops are drawn by the browser from the same seed;
  a flake is a voxel only once it lands.
- **(call)** **Kept across a run.** The grid is saved with the run (as the
  ladder keeps its rung): bout to bout it stays (answer 4); a new run, or
  `R`, clears it. A save-format bump.

## 4. Water and the grates (slice 1)

- **(owner)** Water spills to lower neighbours in voxel steps, Minecraft's
  way: a column whose water top is above a neighbour's top passes it water,
  a level at a time, at a rate (a knob); water falls straight down off a
  ledge; it fills dips and finds its own level.
- **(owner)** It soaks slowly into earth and grass (a rate per material, a
  knob), never into stone, ashlar, flag, iron or timber's top.
- **(owner)** **Drainage grates** along the edges of each place's floor:
  iron grates in the floor (new place lines, drawn as iron bars), through
  which any liquid falls and is gone. The ring's outer corridor and the
  square's edges get them; the field's walls' feet get them. Water that
  leaves the grid's edge is gone too.
- **(owner)** **The hazards' water becomes voxel water**: the field's
  stream, race, ditch, cistern and undercroft are filled from the plan as
  voxel water; the sluice and the mill drive the same water (the current
  becomes the water's own flow downhill plus the plan's flow lines as a
  push); wading, floating, swimming, sinking and drowning read depth from
  the grid instead of a basin's level (`water.rs`, `water.js`).
- Ice: water freezes in cold (section 8) into ice voxels; ice melts back;
  the existing ice tops (`ice` material) stay blocks.
- Fire: water on a burning column or thing puts it out (as today); fire
  dries wet columns over time.

## 5. Rain (slice 2)

- Drops fall at a strength (drizzle to a downpour), drawn as streaks; each
  that reaches open ground adds water where it lands (a voxel's worth of
  drops per column per minute at full strength, a starting point).
- **(owner)** Rain puts out fires that are open to it (by its strength),
  washes blood paint off (a rate), soaks cloth and padding (worn and lying)
  so they weigh more (a wet share per material, a knob) and dry slowly.
- Wet stone and wood slip (a share of ice's grip, a knob); puddles slow a
  little by depth (the wading rule at shallow depth).
- Sight: rain hides what is far by its strength (section 7); drops gather
  on your view, more looking up, and run off.
- Sound: the rain itself by strength, on stone, earth, water, metal and
  timber (a held sound per nearby surface type), puddles splashing under
  feet (the sound pass's water sounds).

## 6. Snow (slice 3)

- **(owner)** Flakes fall as single voxels (drawn falling, a voxel on
  landing), at a strength (a few flakes to a blizzard), on every open
  up-facing surface: the ground, wall tops, ledges, stairs, the racks and
  stands.
- **(owner)** **Drifts**: wind moves loose snow along the ground and over
  edges, piling it in the lee of walls and things (a simple rule per
  column: loose snow on the windward side lifts and moves downwind until it
  meets a sheltered column).
- **(owner)** **Feet pack it**: a foot turns the loose voxels under it into
  packed voxels (fewer, firmer: a share, a knob), so paths and footprints
  show and stay; packed snow slips (a share of ice's grip).
- **(owner)** **Deep snow slows** by its loose depth over the shin (the
  wading rule, by depth, a knob).
- **(owner)** **Blows throw snow**: a weapon's path through snow lifts the
  voxels it meets and throws them along its swing (a spray that lands as
  voxels); a body falling or lying presses its shape in.
- Snow on a body: it settles on a body standing still (on shoulders, a
  helmet, the head) and falls off as it moves; it settles on the view
  when you stand still, and brushes off as you move.
- Snow and fire: a fire melts the snow round it into water; a body near a
  fire is warmer (section 8).
- Sound: footsteps in snow (loose crunch, packed squeak), the blizzard's
  hiss, muffled distance (snow deadens the echo, the sound pass's place
  rule).

## 7. Wind and fog (slices 4 and 5)

- **(owner)** **Wind**: a direction and a strength, gusting, wandering
  slowly over the run; with any weather or alone. It pushes arrows, bolts,
  thrown things and the flail's head by their weight and area (their drag),
  and a strong gust nudges a body (a share of the shove rule). It lifts
  leaves and light debris: **(call)** leaves are a new loose kind, small
  voxel pieces of a few voxels each, scattered over grass and earth at a
  run's start in the field, and blown as pieces; loose chips, splinters,
  rubble dust and cloth scraps already loose are blown too, by weight.
  Wind drives rain and snow at a slant and builds the drifts.
- **(owner)** **Fog**: a density that hides what is far, drawn as the
  scene fading toward the fog's colour with distance (and the bodies'
  outlines with it). Strength from a light haze to a few metres.
- **(owner)** **Sight for the clone**: fog and heavy rain or snow shorten
  what the clone can see, by the same measure as they fade your view
  (Senses' sight range times the weather's), so you can lose each other.
  Its hearing is the sound pass's: the weather's own noise masks quieter
  sounds (a share by strength).
- Sound: the wind by strength and gusts (the sound pass's bed rises with
  it), leaves skittering; fog deadens nothing (a guess) but hides.

## 8. Cold (slice 6)

- **(owner)** **A body's warmth**, a value per body: it falls by the
  weather's cold (the air's temperature for the weather and strength, a
  table), faster when wet, slower with more worn cloth, padding and armour
  (by material: padding warm, plate cold when wet), and with more fat; it
  rises with moving (by effort), near a fire (by distance) and with
  adrenaline.
- **(owner)** **What cold does**, by stages: cold hands grip worse (a
  share on the grip and the parry, a knob), shivering spends wind (the
  sound pass's shiver voice already exists), a cold body tires (endurance
  falls) and slows. Very cold, it numbs (pain dulled) and stumbles. Warmth
  comes back by the same rules.
- **(call)** **Creatures by kind**: the undead and the automaton feel no
  cold (the automaton's oil thickens and its joints stiffen in deep cold,
  a guess, worth a knob); the skeleton feels none; the orc chills slower
  (hide).
- **(call)** **Air temperature per weather**: rain cool, snow and blizzard
  cold, fog cool and damp, clear and wind by strength; water and ice freeze
  and melt by it.
- The readout: no bars (the game's rule); cold is seen and heard: breath
  shows as vapour in cold air, the body shivers (pose and voice), hands
  shake on the weapon (a small tremor), frost on hair and cloth; the TAB
  doll shows chilled hands and feet as a colour, as it shows wounds.

## 9. Liquids join the water (slice 7)

- **(owner)** Spilt blood, oil, the undead's ooze, the automaton's oil and
  vomit become liquid voxels on the grid (each with its own kind), run
  downhill, pool, and drain at the grates; blood mixes into water and tints
  it; oil floats on water and burns there; what soaks into earth, wood or
  cloth stays as paint (today's stains), and rain washes paint slowly.
- Today's blood in the world (running, drying, tracks, project 11) keeps
  its look where it soaks; the liquid part is what runs and pools.

## 10. The run's weather (slice 9) and the test aid

- **(owner)** A run draws a weather and a starting strength when it starts
  (the ladder's start, `game/src/ladder.rs`); it lasts the whole run; the
  strength wanders slowly (a random walk within the weather's range, a
  knob for its pace); the wind's direction wanders too. A new run, or `R`,
  starts clear ground and draws again.
- **(call)** **The draw's odds** (starting points, knobs): clear 20 %,
  rain 25 %, snow 25 %, fog 15 %, wind alone 15 %; wind with rain or snow
  half the time.
- **(call)** **A test aid** in the backtick panel: pick any weather and
  strength, and the wind, to try it without waiting for a draw; clear the
  grid.
- **(call)** The run report and the death screen name the run's weather.

## 11. The clone reads the weather (slice 8)

- **(owner)** It prefers firmer ground (its path cost rises with snow
  depth, puddles and ice), takes care on slippery ground (shorter steps,
  no dash), uses fog and heavy snow to close unseen (it knows your sight is
  short as its own is), loses you when you are out of its sight, allows
  for the wind when it shoots or throws (leading the wind as it leads a
  mover), and keeps moving or goes to a fire when chilled.
- **(owner)** **Temperament by weather**: some kinds bolder in fog or a
  blizzard (the orc, the undead: a guess), a man more careful; the undead
  and the automaton ignore cold.
- The duel simulator models the weather as far as it needs for the
  clone's choices (depth, slip, sight, wind, cold), not the voxels.

## 12. How it is built and judged

- **(owner)** All slices on one branch (`claude/weather`), then one merge
  and deploy (answer 8); minimal tests: only the server's rules that would
  be costly to get wrong (water flow conserving water, a body's depth and
  slip read from the grid, the save and reload of the grid) and the
  existing suites kept passing; the rest judged in play.
- **(call)** **Budget**: 60 fps in a full blizzard with both bodies
  fighting, measured in a visible window on the owner's machine; the
  server's step within its frame. If the 20 mm grid cannot hold that, the
  builder stops and says, before coarsening anything.
- New numbers are tuning knobs (the backtick panel), as every rule's are.
- Slices, in order: (1) the voxel water and the grates, (2) rain, (3) snow
  and drifts, (4) wind and blown debris, (5) fog, (6) cold, (7) liquids
  join the water, (8) the clone reads the weather, (9) the run's draw and
  the test aid. Each slice adds its sounds by the sound pass's rules.

## 13. Calls for the owner to check

- The grid: 20 mm columns over open sky, sparse, in chunks, kept by the
  server and stepped the same on both sides from a seed.
- Grates in the ring's corridor and the square's edges, and at the field's
  walls.
- Leaves as a new loose kind in the field.
- Creatures and cold: the undead, skeleton and automaton feel none (the
  automaton stiffens in deep cold); the orc chills slower.
- The draw's odds; the test aid; the run report naming the weather.
- The frame-rate budget and stopping before coarsening the grid.
