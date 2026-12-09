# Weather and light: rain, snow, wind, fog and cold as matter; day, night and light

**Status:** approved by the owner 2026-12-08 ("I approve").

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
| 9 | Day, night and light | The owner: "Does it makes sense to fold day/night into this, and treat volumetric light (i.e. through smoke or fog) all as part of one pass?" **B**: one project, light first: the sun and moon, shadows, fires and torches casting light, light through fog, smoke and snow, and darkness feeding the same sight rule; every weather slice is then built and judged under real light; a run draws a time of day as well as a weather |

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
- The practice arena and arena selection (their own projects; the weather
  must work in any place, so they can use it).
- Weather in the weapon lab.

Anti-goals
- A weather that is only a look: every visible thing a body meets is
  matter it meets on both sides of the wire.
- Two kinds of water in one place (answer 3).
- Weather that drops the frame rate below 60 fps with both bodies in a
  blizzard (section 13).
- No pinned fixture re-recorded without the owner's word. Pins that depend
  on today's single-level water will move with answer 3; the builder lists
  each one and why, and asks before re-recording.

## 3. Light, day and night (slices L1 to L4, first)

What the renderer has today (`game/client/render.js`): light follows each
voxel surface's smoothed normal under one fixed light; fires, torches and
glows are drawn added but light nothing round them; there are no shadows
and no sky; "murk" (Sight) fades fragments by distance. Light comes first
(answer 9), in four slices:

- **L1. The sun, the moon and the sky.** A sun and a moon that move with
  the time of day, a sky drawn by the time (dawn, day, dusk, night, stars)
  and by the weather (overcast under rain and snow, white in fog), the
  light's colour and strength from them, and **shadows** from the sun or
  the moon: **(call)** a shadow map over the place round the listener
  (cascades: near detail, far coarse), cast by the place's blocks, bodies,
  weapons, and later snow and water. Ambient light from the sky, darker
  in enclosed places (the ring's corridor, rooms, under the gallery).
- **L2. Fires and torches cast light.** Every flame (braziers, candles,
  sconces, a carried torch, a burning body or block, oil on water, a lit
  arrow if any) lights what is round it by distance, flickering with the
  flame; **(call)** the nearest few (say 8 by brightness at the listener)
  cast shadows, the rest light without shadows. Glowing metal (a heated
  blade) lights a little.
- **L3. Light through the air.** Light scattering in fog, smoke, steam,
  falling rain and snow: shafts of sun or moon through gaps, a torch's
  halo in fog, a fire's glow in its own smoke. **(call)** done as
  ray-marched in-scattering at a low resolution, blended up (the usual
  way, cheap enough for 60 fps), its density from the fog's strength, the
  smoke the fires already make, and the falling rain and snow.
- **L4. Darkness and sight.** Darkness hides as fog does, by the same
  measure: what you and the clone can see is the light on a thing (sun,
  moon, flames near it) against the air's murk between. A body carrying a
  torch is seen far and sees near; a body in shadow at night is hard to
  see. The clone's senses use the same measure (Senses' sight), so it can
  lose you in the dark and find you by your torch. The existing murk
  (Sight) becomes this one rule.
- **(call)** **The time of day per run**: a run draws a time (dawn, day,
  dusk or night, starting points: day 40 %, dusk 20 %, night 25 %, dawn
  15 %) and the time passes slowly across the run (a knob: about an hour
  of the place's time per bout, a guess), so a long run can go from dusk
  into night. A new run, or `R`, draws again. The test aid (section 11)
  sets the time too.
- **(call)** **The ladder's ring at night** gets its own light: torches in
  sconces on the square's walls and by the gates and the terminal, lit at
  dusk, so a night bout is fought in firelight, not blackness.
- Every weather slice after these is built and drawn under this light:
  snow catching the sun and the torches, wet stone shining, rain streaks
  lit by flames, fog lit from within.

### As built (slice L1)

- **`game/client/sky.js`** (new, before `render.js` in `page.rs`): pure.
  `Sky.at(hour, weather)` gives the light: `sun`, `moon` (directions),
  `key` (the one that casts shadows: the sun while up, else the moon),
  `color` (its light, 0 below the horizon), `sky`/`ground` (ambient from
  above/below), `zenith`/`horizon`, `sunColor`/`moonColor` (discs),
  `stars`, `turn`, `phase`. Sunrise 6, noon 12 (about 61° up), sunset 18;
  the moon opposite. Night keeps moonlight and starlight ambient (dim, not
  black). The weather hook: `weather.overcast` (0..1: grey sky, the sun
  spread into the ambient) and `weather.haze` ([r, g, b, amount]: fog's
  colour). `Sky.map(built)` is the **sky map**: per 0.25 m column, the
  highest top of any block (`top`, m; `Sky.LOW` over nothing);
  `Sky.touch(map, built, box)` redoes the columns under a box (called when
  blocks break); `Sky.topAt(map, x, z)`. Slice "the grid" can use it as
  its open sky (a point is under sky when it is at or above its column's
  top). Doors opening (`off`) do not touch it yet.
- **`render.js`**: `frame.light` (Sky.at's object; none: a plain day as
  before). The place and the voxels are lit by `lightAt(n, face, p, wrap)`
  (GLSL in `LIT`): ambient by the normal's height times `skySeen` (the sky
  map's tops round the point, 8 directions at 0.7/2.2/5 m; a roof over it
  takes 80 %), plus the key light times the shadow. Drops, water and smoke
  take a plain `uLit` (1 at a clear midday); flames, glows and sparks stay
  their own light. The sky is drawn first (`HEAVEN_FS`: gradient, sun disc
  and glow, moon, square stars turning with the hour); the murk's sky pass
  draws over it as before.
- **Shadows**: two cascades side by side in one depth atlas
  (`SHADOW_SIZE` 2048 each; near ±8 m, far ±48 m, centred ahead of the
  eye, moved in whole steps). The place's chunks are drawn into a kept
  atlas only when the light turns (`SHADOW_TURN`), a cascade moves or the
  place changes; each frame it is copied (blit) to the live atlas and the
  bodies (weapons and items are bodies), falling pieces and mechanisms'
  parts are drawn in. A body may carry `shadowHide` (parts hidden in view
  but casting: the first-person head) and `noShadow` (the bow's mark).
  The far cascade skips bodies under `FAR_SHADOW_VOXELS`.
- **For L2 and L3**: a new light adds uniforms beside `uKey`/`uKeyColor`
  in `LIT` and a term in `lightAt` (it is shared by `VOXEL_FS` and
  `PLACE_FS`; `setLight` in `draw` sets the uniforms). The shadow atlas is
  `r.shadow.live.tex` (texture unit 3 while drawing, compare mode), its
  matrices `r.shadow.vp` (2 × mat4), `r.shadow.info`; `shadowPass` is the
  place to add a flame's own (cube) shadow maps. The sky map is
  `r.sky.map` (unit 4, R32F), its box `r.sky.box`; `Render.setSkyMap`.
- **Test aid**: the backtick panel's "time of day": a slider, dawn / day /
  noon / dusk / night, and "let the hours run" (0.2 h a second). Kept in
  the browser (`localStorage` `duel.hour`), not sent to the server; slice
  9's draw replaces it. No knobs added (the colours are rendering
  constants in `sky.js`).
- Measured (the built-in browser, hidden, Apple GPU; a draw plus a
  forced sync, 146 bodies, 80 k voxels, the ring): about 3 ms a frame
  with shadows, 2.6 ms without, at 1024 × 768; 4.1 ms at 2560 × 1440.

### As built (slice L2)

- **`game/client/firelight.js`** (new, `FireLight`, after `sky.js` in
  `page.rs`): pure. `FireLight.gather(F, b, t, extra, lamps, share)` is
  every flame's light this frame: `[{ p (m), color (rgb × strength,
  flickering), power (strength without flicker: its rank), reach (m),
  key (the same while it stands still), skip (drawn bodies casting no
  shadow from it), kind ("block", "torch", "hot", "body", "lamp") }]`.
  Burning blocks (braziers, candles, oil, a burning wall: those within
  1.2 m as one fire, by area, oil brighter), lit things wherever drawn
  (in a hand, on the rack, on the floor), hot metal (dim, red), a body
  aflame (one light per body). The page keeps this frame's list in
  main.js's `flameLights` (made in `fireFrame`) and gives it to Render
  as `frame.flameLights`. **L3: this list is where each flame is, its
  colour and strength.** Strengths and reaches are rendering constants
  at the top of `firelight.js`; no knobs.
- **The ring's lamps**: 24 torches in iron sconces (`ring.txt`: an iron
  bracket and a timber torch as plain blocks, and a `lamp-*` anchor at
  the flame, at 2.56 m): the square's walls, both faces of both gates,
  by the bell and the terminal, round the corridor. `FireLight.lamps(b)`
  reads any place's `lamp-*` anchors; `FireLight.lampShare(light)` lights
  them as the sun sets (from the sun's height: out by day, lit from about
  17.5 h to 6.5 h). They are the browser's alone (the server knows no
  hour): drawn as a torch's flames, heard as a torch (the sound pass's
  small flames), but a torch cannot be lit at them and they never go out.
  The ring's block count changes; no pinned digest covers the ring.
- **`render.js`**: `flamesAt` in `LIT` adds the flames to `lightAt`
  (uniforms `uFlame[16]` position + reach, `uFlameColor[16]` light +
  shadow slot, `uFlames`, `uCube` on unit 5). Each frame `chooseFlames`
  takes the 16 brightest at the eye (`FLAMES_MAX`), the 8 brightest of
  those casting shadows (`FLAME_SHADOWS`; one that cast last frame ranks
  a little higher, so slots do not change hands). Shadows are cube maps
  in one depth atlas (`r.cube`: 6 faces × 8 slots, 256 texels a face),
  kept per slot like the sun's: the place and the bodies that kept their
  pose 20 frames (racks, a body lying) are drawn only when the slot is new
  or they change; each frame only the moving bodies within 6 m of the
  flame, the falling pieces and the mechanisms' parts are drawn in. Light
  falls as 1 / (1 + 0.25 d²) to nothing at its reach; it ignores the sky
  map, so a torch lights the corridor and under roofs.
- Measured (the built-in browser, Apple GPU, 1024 × 768, the ring at
  night, 146 bodies, all 24 lamps lit, both bodies aflame): a draw plus a
  forced sync about 11 ms with the flames' light and shadows and about
  12 ms without (the same within the noise; the pane is throttled, so not
  a frame rate). Before the kept bodies the shadows cost about 8 ms.
- Not done: drops, water and smoke (`uLit`) are not lit by flames.

### As built (slice L3)

- **`game/client/air.js`** (new, `Air`, after `firelight.js` in
  `page.rs`): pure. **The one measure of the air**: σ, an extinction
  coefficient (1/m; a thing seen through d metres keeps exp(−σ d); air of
  σ is seen through to about 3 / σ). `Air.make()`; `Air.setFog(A, amount)`
  (0 none .. 1, about 4 m; slice 5 drives it); `Air.setFalling(A, kind,
  sigma)` (slices 2 and 3: "rain", "snow", their σ); `Air.setSmoke(A, F,
  b, lights, eye)` (the rooms' smoke from Fire's frame, σ 1.2 for a full
  room, and a plume over each burning block from FireLight's lights; the
  nearest 6 and 8 within 40 m); `Air.even(A)` (fog plus what falls);
  `Air.at(A, p)` → { t, s } (taken, scattered); **`Air.through(A, a, b)`**
  (0..1: how much of a thing at b an eye at a sees) and `Air.farSeen(A,
  p)`: **slice L4's sight and the clone's Senses read these**, so both
  sides see by the same air. `Air.GLSL` is the shaders' `airAt`, the same
  steps. Smoke scatters half of what it takes (it is dark); fog, rain and
  snow all of it. Rendering constants at the top of `air.js`; no knobs.
- **`render.js`**: `frame.air` (main.js's `air`, refreshed each frame by
  `airFrame`). When `Air.active` (anything in it), the solid things are
  drawn off screen (multisampled as the screen is), their depth resolved,
  and the light in the air is stepped (24 steps, closer near the eye) at
  half the screen's size, a quarter above 1.1 M pixels (`AIR_DIV`,
  `AIR_BIG`): the ambient (12 % under a roof, by the sky map), the sun or
  the moon by the shadow cascades, scattered forward (shafts), and each of
  the 16 flames within 6 m of the ray (`AIR_FLAME_REACH`): its fall-off
  summed exactly along the ray once, its cube shadow read where the ray
  passes nearest (the 8 that cast; the rest unshadowed). It is joined over
  the scene at full size with a depth-aware upsample, then water, ribbons,
  flames and smoke points are drawn faded by the even air (`AIR_SEEN`), then
  all of it is copied to the screen. With nothing in the air none of this
  runs: a clear day is drawn exactly as before.
- **The murk (Sight)**: where a blind eye sees nothing, the join adds no
  air light and lets nothing through, so the two never add up. L4 makes the
  murk and the air one sight rule (`Air.through`).
- **Test aid**: the backtick panel's "fog (test aid)" slider under the time
  of day (`localStorage` `duel.fog`), the distance seen shown beside it.
- Measured (the built-in browser, hidden, Apple GPU, a GPU timer round the
  whole draw, air on and off by turns; the field, fog 0.6, 8 flames, 4
  plumes): the air adds about 1 to 3 ms a frame at 1024 × 768 and about
  1.5 to 5 ms at 2560 × 1440 (the pane's timings wander a lot; the base
  draw was 11 to 13 ms there). Most is the stepping; the flames were
  summed per step at first (twice the cost).
- Not done: steam (nothing makes it yet); the smoke points stay drawn as
  well as the smoke's air (the room's screen tint too); the far cascade's
  rim fades toward lit, so a shadow past about 40 m from the eye casts no
  shaft.

### As built (slice L4)

- **The one sight measure** is in `sight.js` (Sight): what an eye sees of
  a thing is one share, `Sight.seen({ clear, through, light, d, dazzled,
  full })` = the eye (`Sight.clearOf(eyes)`: 1 − the better eye's
  blindness, the murk's own figure) × the air (`Air.through`) × darkness,
  exp(−σ_dark d), where σ_dark = `DARK_SIGMA` × (full / L − 1) for a thing
  in light L under `full` (none over it). `Sight.lightOn(light, flames, p,
  keyLit, roofed, knobs)` is the light on a body: the sky's ambient (half
  under a roof), the sun or the moon (0 in its shadow), every flame by the
  renderer's fall-off. `Sight.adapted(light)` is `full`: `LIGHT_FULL` (0.5)
  for an eye used to the night, less by day, so a shadow or a roof hides
  nothing by day. A thing is seen when `Sight.sees(share)`: at least
  `sight.seen_pm`. Holding a lit torch (or aflame) dims what the eye sees
  lit by `sight.dazzle_pm`; moonlight and starlight count × `sight.moon_pm`.
  Ranges at the defaults: by day unlimited (air aside); at night moonlit
  about 15 m (9 m dazzled), in the moon's shadow about 6 m, under a roof
  about 3 m; a torch-lit body as by day; fog 0.8 about 12 m.
- **The clone** (`Senses.perceive(..., look)`): `look` is the share of the
  player it gets (main.js's `seenShare`: the player's chest from its eye;
  the key light's shadow by `Place.ray` toward the sun or moon, kept 150
  ms; under a roof by the sky map). Under `seenAt` (sight.seen_pm) it does
  not see you, and memory, hearing and searching take over as when you
  leave its field; under `Senses.DIM` (0.3) it sees you late and misjudges
  your distance as on its one eye's blind side; the HUD line (clone.show)
  says "sees you, dimly". **The player's sight of the clone** (Readout's
  seen and heard, `playerSight`) uses the same `seenShare`.
- **The view**: `lightAt` (render.js) fades what it lights by the same
  σ_dark from the eye (`uDark`: the eye and the dazzle; `uDarkFull`:
  `Sight.adapted`), so at night what the lamps and torches light reads and
  what only the moon lights goes black with distance; by day nothing
  changes. The murk (blind eyes) stays as it was: it is the eye's term of
  the same share, and L3's join already keeps the air and the murk from
  adding up. `frame.dazzle`: the player's own lit torch.
- The server judges nothing by sight (only the shut-eye timings), so it is
  unchanged but for the three knobs (browser-read).
- **The duel simulator**: `DUEL_SIM_LIGHT=day | night | dark | torch | fog
  | fognight` runs every row seeing by `Sight.seen` (open sky; `dark` the
  moon hidden; `torch` the player carries one). Unset: as before.

## 4. The grid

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

## 5. Water and the grates (slice 1)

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
- Ice: water freezes in cold (section 9) into ice voxels; ice melts back;
  the existing ice tops (`ice` material) stay blocks.
- Fire: water on a burning column or thing puts it out (as today); fire
  dries wet columns over time.

### As built (slice 1)

- **The grid** (`game/src/grid.rs`, `game/client/grid.js`, line for line
  the same integer rules). Stacks on 20 mm columns over each floor in the
  column (a column can hold several, one per floor), sparse, in 2 m chunks
  (100 × 100 columns); only chunks that changed last step, and their four
  neighbours, are stepped (20 steps a second). A stack holds `packed`,
  `loose`, `ice` (unused yet), `water` (hundredths of a mm), `kind`,
  `tint` and its four outflows. The flow is an integer pipe model: each
  step a stack's outflow to a neighbour keeps `water.keep_pm` of last
  step's and adds `water.flow_pm` of the difference in tops; a film under
  `water.film_um` does not move; a step up past its top stops it; a
  column with nothing under it (a ledge out of the place) takes it away.
- **Stored**: tables `grid_cells` (a chunk's stacks) and `grid_clock` (the
  step, and an epoch `R` raises; `R` empties the grid). Saved every second
  while it changes. `FORMAT_VERSION` 89.
- **Sync**: the server steps by its clock; a change (a pour) is applied
  at the next step and sent as `gridc <step> pour x y z units`; the page
  steps the same rules 3 steps behind, checks the server's sum (`gridh`,
  every 40 steps) and asks for the whole grid (`grid-sync` → `grid`) on a
  mismatch. `gridt` keeps the page's clock.
- **The API later slices use**: a new `Change` kind (Rust `grid::Change`,
  JS `Grid.change`'s `kind`) to add rain, snow or a spilled liquid at a
  point; the stack's `packed`/`loose`/`ice`/`kind`/`tint` fields are there
  for snow, ice and liquids. A body's depth: `grid::water_at(db, pos, now)`
  → `(top_mm, floor_mm)` and `Grid.waterAt(G, x, y, z)` → `{ top, floor }`
  (m); `Water.at` and the server's `wet` fall back to them where no basin
  is wet, so wading, floating, drowning, sounds and missiles follow it.
- **Grates** are a plan layer (`grate <name> x0 z0 x1 z1`), not blocks: the
  field's digest and the pinned place tests do not move. Ring: 12 (the
  outer corridor's walls' feet, both edges of the square); field: 4 (the
  walls' feet). Drawn as iron bars 6 mm proud of the floor.
- **A call, not built as designed: the hazards' water stays as it was.**
  The stream, race, ditch, cistern and undercroft keep their levels
  (`water.rs`, the sluice drives them); free water flowing into a basin
  under its level is taken away. Making them voxel water would move the
  pinned water tests; that waits for the owner's word.
- **Drawing**: the grid's tops and sides, merged into runs per chunk,
  drawn by the water's program, now lit by the sun, moon and flames (L1,
  L2) and catching the sky.
- **Test aid**: "pour water here" in the backtick panel (`water.pour_l`
  litres where you look). Sounds: a splash where it is poured; wading
  sounds follow the grid through `Water.at`.
- **Knobs**: `water.flow_pm`, `water.keep_pm`, `water.film_um`,
  `water.soak_grass_mm_min`, `water.soak_earth_mm_min`, `water.pour_l`.
- **Costs**: the server (release) about 1.5 ms a step for 7 000 stacks; the
  page about 2× that in node. A 50 l pour on the field's flat floor
  spreads to 30 000 to 50 000 stacks of 2 to 5 mm before it drains or
  soaks: there the page's step is 10 to 30 ms (node), over budget. Not
  coarsened: for the owner (a thicker film, a coarser grid, fewer steps a
  second, or stepping in a worker).
- **Not yet**: mechanisms' moving blocks are not floors for the grid;
  basins never flow out; the grid's water does not douse fires; snow and
  ice fields are unused.

### As built (slice 1b: the water made fast)

- **The page steps the grid in a worker.** `Grid.remote(b, url)` (grid.js)
  makes it from `/grid-worker.js` (served by `page::grid_worker_js`:
  place.js, grid.js and `grid-worker.js`); main.js uses it and falls back
  to the old in-page grid if no worker can be made or it breaks. The worker
  keeps its own clock (the page sends its time, the basins' levels and the
  knobs a few times a second), steps, checks the server's sums, meshes the
  changed chunks (at most 24 a run, the whole drawn water handed over at
  most 10 times a second) and sends a read copy of each changed chunk's
  wet stacks. `Grid.waterAt` reads that copy, so wading, sounds and
  missiles work as before. The same calls (`load`, `change`, `clock`,
  `check`, `wanted`, `run`, `placeChanged`, `waterAt`, `mesh`, `stored`)
  take either kind of grid. The page's own cost is now about 0.01 to
  0.03 ms a frame.
- **New rules, the same on both sides** (hashes still match):
  - *Settling*: once a second per chunk (at steps where step + chunk key
    is a multiple of 20), water soaks into grass and earth (the soak
    moved here from every step), then any stack thinner than
    `water.dry_um` (6 mm) dries away. Dried water is counted in
    `dried` (`Grid.dried`, `G.dried`), a sink in the conservation test.
  - *Rest*: a stack with no outflow starts to run only toward a top
    lower than its own by more than `water.still_um` (0.2 mm). A pool
    stops moving and sleeps instead of creeping for minutes.
  - `water.film_um` is now 8 mm (was 2). 50 l on the field's grass
    makes a pool about 2.5 × 2.7 m (about 10 000 stacks, 8 to 12 mm
    deep). It soaks and dries away in about two minutes. On stone it
    stays, asleep, from about a minute on.
- **Sleeping stacks are skipped exactly**: a stack at rest is not worked
  out again unless its water or a neighbour's changed last step (marks
  per column; everything is woken after a load, a block change or a knob
  change). This is an optimisation only: results do not change.
- **Faster bookkeeping**: the page keeps each chunk's stacks in a list
  plus a per-column chain (no hash map). The server uses a fast hasher
  and does not sort keys each step. Both remove only the stacks that
  emptied.
- **Drawing**: the flow's speed is drawn in steps of 0.25, so neighbouring
  tops merge. A spreading pool now has about a third as many vertices.
- **Knobs**: `water.dry_um`, `water.still_um` (new), `water.film_um`
  (8 mm).
- **Costs** (field, 50 l pours on grass, 90 s; before → after):
  - Node (the step the worker runs), mean over the 90 s, worst 5 s
    window in brackets:
    - 1 pour: 5.9 (8.5) → 0.6 (2.0) ms
    - 2 pours: 18 (23) → 1.9 (4.9) ms
    - 4 pours: 36 (46) → 3.6 (9.2) ms
  - Server (release), same format:
    - 1 pour: 7.7 (11) → 0.28 (0.8) ms
    - 2 pours: 17 (22) → 0.79 (2.1) ms
    - 4 pours: 32 (42) → 1.5 (4.2) ms
  - The page (browser, worker): 0.01 to 0.03 ms a frame on the main
    thread, at 1 to 5 pours. The worker spends about 6 to 10 ms per run
    while pools spread. Each new mesh upload costs about 0.2 to 0.5 ms,
    at most 10 times a second.

## 6. Rain (slice 2)

- Drops fall at a strength (drizzle to a downpour), drawn as streaks; each
  that reaches open ground adds water where it lands (a voxel's worth of
  drops per column per minute at full strength, a starting point).
- **(owner)** Rain puts out fires that are open to it (by its strength),
  washes blood paint off (a rate), soaks cloth and padding (worn and lying)
  so they weigh more (a wet share per material, a knob) and dry slowly.
- Wet stone and wood slip (a share of ice's grip, a knob); puddles slow a
  little by depth (the wading rule at shallow depth).
- Sight: rain hides what is far by its strength (section 8); drops gather
  on your view, more looking up, and run off.
- Sound: the rain itself by strength, on stone, earth, water, metal and
  timber (a held sound per nearby surface type), puddles splashing under
  feet (the sound pass's water sounds).

### As built (slice 2)

- **The water rule chosen (cheaper than drop-by-drop).** Rain on every
  open column cost 27 ms a step on the field, over the 2 ms budget, and
  spread water thinly that the dry rule then ate. Instead the field is cut
  into squares (`rain.hollow_m`, 12 m); in each, 12 columns picked by the
  grid's hash, and the one with the lowest open top (no grate, basin or
  water material) is its **hollow**. Every 10 s (`FEED_S`, staggered by
  `FEED_SKEW` steps) a hollow takes 10 s of `rain.hollow_l_min` × the
  strength, while its chunk and the eight round it hold less than
  `rain.puddle_l` × the strength. So puddles gather in low spots, run off
  down the field's terraces, drain at the grates, soak into earth and grass;
  a full puddle sleeps. The rest of the open ground reads wet by a shader
  tint and sheen, not water. Same integers on both sides (`rain_on` /
  `rainOn`); the hashes match (grid test and node).
- `water.seep_mm_min` (0.5 mm a minute): every floor loses that much,
  counted as dried, so the field does not flood. A stack that only thins at
  settle no longer wakes its neighbours (only one that empties).
- The strength is the grid's: `Change::Rain { pm }`, `gridc <step> rain
  <pm>`, the frame header `at <epoch> <step> <rain>`, kept in
  `GridClock::rain` (FORMAT_VERSION 90). `grid::set_rain(db, pm)`,
  `grid::rain_in(r)`; the page's `Grid.rainOf(G)`. Test aid: `rain <pm>`
  (panel: slider and none/light/steady/heavy).
- Browser `Rain` (rain.js): eased strength, how wet the open ground is
  (wets in about 25 s, dries in 4 min), each body's soak (`rain.wet_s`,
  `rain.dry_s`), `sigma` for `Air.setFalling(A, "rain", σ)` (`rain.sight_m`),
  `overcast` for `Sky.at(hour, { overcast })`, `footing` (stone, wood grain,
  iron, ice: full; earth and grass: half), `mask`, `clothWeight`, `view`
  (drops on the view, more looking up, dimmed at night).
- Play: wet open ground grips at `move.WET_GRIP` (0.6) for both bodies
  (Move.grip's `wet`, Nav's `o.wet`); soaked cloth weighs up to
  1 + `rain.cloth_wet_pm` (worn cloth only, in `armourBurden`); the rain
  masks `rain.mask_pm` of what the clone hears (half under a roof); fires
  open to the sky go out by `rain.fire_out_pm` (items lying lit, burning
  blocks not lit by the plan, a held torch or a burning body; the plan's
  lamps stay lit). Puddles slow by the existing wading rule.
- Drawn: up to 9000 streaks round the eye, made in the vertex shader, not
  drawn under a column's top on the sky map, lit by the sky and the flames;
  wet open ground darker by material, with a sky, sun and flame sheen.
- Sound: one held bed (`Sound.setRain(strength, open, roof, water)`):
  hiss and patter in the open, dulled indoors, a drum and taps under a
  roof, plips by puddles.
- Costs (node, the worker's tick with its mesh; server release): heavy
  rain on the field 1.6 ms a tick (busiest 5 s 1.9), server 0.16 ms
  (busiest 0.37); light (300) field 0.3 / 0.03 ms; ring heavy 0.6 / 0.06,
  light 0.1 / 0.01. Main thread unchanged (~0.02 ms).
- Not done: blood paint washed off, lying cloth soaking, splashes under
  feet, per-surface rain sounds (one bed instead), the clone choosing
  cover (slice 8).

## 7. Snow (slice 3)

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
  fire is warmer (section 9).
- Sound: footsteps in snow (loose crunch, packed squeak), the blizzard's
  hiss, muffled distance (snow deadens the echo, the sound pass's place
  rule).

### As built (slice 3)

- **What lies is worked out, not stored (cheaper than a stack a column).**
  The field has 10 million columns; storing snow in each was out of
  budget. The grid keeps one number, `fallen` (hundredths of a mm at a
  full share), grown each step by `snow.fall_mm_min` × the strength. Each
  column's snow is its **share** of it (per mille, at most
  `snow.most_mm`): its highest top, 0 over water, grates and basins; less
  within 5 columns of a top 300 mm higher (sheltered, about 150 per mille a
  column nearer); ±60..120 per mille of lie on a 3 m lattice (hashed),
  so it lies unevenly. Only a column a foot, a body, a blow or a fire has
  touched is stored (`GridCell::fell`: packed voxels and loose snow, and
  the `fallen` when it was made, so snow keeps falling on a print). Same
  integers on both sides; the hashes match (grid test and node, and the
  shares over the whole field).
- Changes (`gridc <step> …`): `snow <pm>`, `fill <units>` (the test aid:
  the snow lying set to a depth; prints wiped), `press x y z dx dz hl hw
  keep` (an oriented rectangle: the snow under it packed to
  `snow.pack_pm` of its depth, in whole voxels), `dig x y z r dx dz bite`
  (snow taken in a round, deepest at its middle, up to `snow.bite_mm`; the
  same snow laid loose 1.5 r along the blow), `melt x y z r units water`
  (each fire, every 2 s, up to 16: `snow.melt_mm_min` within
  `snow.melt_r_mm`, `snow.water_pm` of it added to the grid's water).
  Header `at <epoch> <step> <rain> <snow> <fallen> <fall_rem>`, a `c` line
  ends with `fell` (FORMAT_VERSION 91). Pages send `snowpress x y z dx dz
  hl hw` and `snowdig x y z r dx dz pm` (`grid::press`, `grid::dig`, at
  most 40 a second a connection); test aid `snow <pm>`, `snowfill <mm>`.
- API: Rust `grid::set_snow`, `fill_snow`, `press`, `dig`,
  `Grid::share_at`, `top_at`, `snow_of`; browser `Grid.snowOf`,
  `Grid.fallenOf`, `Grid.snowAt(G, x, y, z)` → `{ depth, packed, loose,
  floor }`, `Grid.snowParts`; `Snow` (snow.js): `underFoot`, `mask`,
  `sigma`, `overcast`, `foot`, `lying`, `blow`, `facts`. Slice 4's drift
  hook: a `Change` that moves loose snow is a `take` at one place and the
  same units laid at another (dig's two halves), on stored stacks.
  Slice 8's trail: the stored stacks with `fell` and packed voxels are the
  prints, in order of `fell`.
- Drawn: per chunk, tops merged into rectangles and sides into runs (a
  side only where two columns differ), 20 mm voxels; every corner's height
  worked out in the shader from `fallen`, so falling snow needs no new
  mesh, only a print does (the chunk and the two it borders). Meshed in
  the worker (about 8 ms a run, nearest the eye first), sent in regions of
  4 × 4 chunks, uploaded 3 a frame. A side hangs 50 mm under the higher
  floor and stands 2 mm toward the eye, over the ground's own 25 mm steps.
  Flakes: up to 6000 voxels round the eye (instanced cubes, swaying,
  1.1 m/s), not under a roof. Lit as the place is (sun, sky, shadows,
  flames); packed snow greyer.
- Play (both bodies): loose snow drags the stride (to 1 − `snow.slow_pm`
  at `snow.shin_mm` loose depth; Move's wish speed, Nav's step); packed
  snow holds at `move.SNOW_GRIP` (Move.grip's `packed`); a foot down
  presses a print along the stride; a body down or dead presses its length
  (feet to head) and drags a furrow as it moves; a blow into the ground or
  a point or head swept through the snow digs (blunt heads wider). The
  snowfall's σ (`snow.sight_m`, Air), the sky overcast, and the snow
  masks up to `snow.mask_pm` of what the clone hears (falling, and lying
  at its ears). Fire melts snow into grid water; torches are not put out.
- Sound: a step in snow takes the stone scuff and softens the thump; loose
  snow a crunch (longer and lower deeper), packed a squeak; the snowfall a
  hush bed (`Sound.setSnow(strength, open, lying)`), and snow lying damps
  the place's echo.
- Costs (heavy snow, 500 mm over the field, two bodies trampling, a blow a
  half second, a body print every 2 s, 4 fires melting): server 0.06 ms a
  step (busiest 5 s 0.34; the first press in a chunk 20 ms once, its tops
  and shares); worker 0.1 ms a step + 1.6 ms of meshing a run (busiest
  5 s about 1.2 ms a step all told); the whole field's first mesh about
  2 s of worker time, spread 8 ms a run. Page: the regions' uploads and
  one instanced draw; not timed (the pane was throttled). A full `grid`
  frame with 28 000 prints is 1.3 MB.
- Not done: snow settling on a body or the view, drifts (slice 4),
  clods thrown as falling voxels (the dug snow lands at once), snow on
  a basin's dry floor (basins take none), thrown things and missiles
  digging, the clone's own reading of the snow (slice 8).

## 8. Wind and fog (slices 4 and 5)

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

### As built (slice 4: wind)

- **Names.** `Wind` and `wind.*` are a body's breath, so the weather's
  wind is the **gale**: knobs `gale.*`, the page's `Gale` (gale.js), the
  blown bits `Debris` (debris.js).
- **The server owns it.** The grid holds `wind` (per mille), `wind_dir`
  (degrees, the bearing it blows toward: 0 is +x, 90 is +z) and `gust`
  (per mille); change `gridc <step> wind <pm> <dir> <gust>`; the test aid
  sends `gale <pm> <dir> <gust>` (panel: strength, toward, gusts; calm,
  breeze, windy, gale). Slice 9 draws it per run. Saved in `GridClock`
  (FORMAT_VERSION 92).
- **Gusts and wander are the page's, from the grid's clock**
  (`Grid.timeOf`): smooth hash noise, knots 1.7 s apart, a factor 1−0.4g
  to 1+0.8g; the bearing wanders ±0.3 rad over 47 s. Every page and both
  bodies feel the same gust at once. Full strength is `gale.speed_mm_s`
  (14 m/s).
- **Shelter** (`Gale.keep`, from the sky map): under a roof 0.12; behind a
  wall upwind (looked for at 0.4..6 m) less by 0.9 × (1 − d / 6h).
- **Drifts are worked out, not stored** (as the lying snow). One number,
  `drifted`, grows while the wind is over `gale.drift_pm` by
  `gale.drift_mm_min` × the strength over it, at most `fallen`. Each
  column has a **lee share** (per mille, kept per chunk): the first top
  300 mm higher upwind within 75 columns, looked at every 4th, gives
  1500 × (76 − d) / 75; none gives −150 (the open loses a little). A
  column's snow is `fallen × share + drifted × lee`, clamped. A new
  octant first erodes the drift at 4×, then turns. Calm keeps the drifts;
  `fill` and `R` reset them. Same integers on both sides (hashes match
  node and Rust). The lying snow's mesh carries each corner's lee and the
  octant it was made for; the shader adds the drift only where they agree.
- **What it moves:** rain streaks slant and flakes drift (the carried
  offset, a uniform); plumes lean (`uAirLean`, wind / 1.5 m a metre up,
  at most 3) and flames lean (0.05 a m/s, at most 0.9, less in shelter);
  torches gutter (the flicker ducks and leaps with the wind; they do not
  go out). Debris: 1400 bits round the eye (leaves on grass and earth;
  60 % straw, 40 % grit elsewhere), lifted, skittering, flying with drag
  toward the wind, landing on snow, hidden when buried; one instanced
  draw. Banners are fixed voxels and do not move.
- **In play:** missiles (arrows and thrown things, `Bow.fly`) drag
  against the air, not the ground (none under water). Over
  `gale.nudge_mm_s` (11 m/s) a gust nudges a standing body by
  (speed − 11) × `gale.nudge_pm` × (76.7 kg / its weight, 0.5..2.5)
  m/s, at the chest, sheltered as above: Move's `env.nudge` for you,
  Nav's `nudge` for the clone, one rule. The wind at the clone's ears
  masks `gale.mask_pm` of what it hears at full strength, less in shelter.
- **Sound:** a gale bed (roar, rumble, a whistle near edges, rustle with
  the moving bits), quieter under a roof.
- **Not built:** the flail's head is not blown (an iron head; slight);
  loose chips, splinters and dust already in play are not blown; the hit
  mark and the clone's aim ignore the wind (slice 8).
- **Costs (busiest 5 s, this machine):** server grid step with snow,
  wind and prints, microseconds. Worker step 0.5..2 ms steady; when the
  drift turns to a new octant the whole lying snow is meshed again,
  time-sliced, about 10 ms a step for 12 s (the same rebuild slice 3 does
  when snow starts, 4 s, made longer by the lee shares). Page thread: the
  gale frame (gusts, 1400 bits, shelter) about 0.5..0.7 ms a frame.

### As built (slice 5: fog)

- **The server owns the density.** The grid holds `fog` (per mille);
  change `gridc <step> fog <pm>`; the header's 13th number; saved in
  `GridClock::fog` (FORMAT_VERSION 93); mixed into the grid's sum while
  there is any. Test aid: `fog <pm>` (the backtick panel's old fog slider,
  now sent when let go) and a "bank drift" box (the page's own). Slice 9
  draws it per run.
- **How it lies is the page's, from the grid's clock** (`Fog`, fog.js,
  pure; `Grid.fogOf`, `Grid.timeOf`, `Grid.windOf`): thickest over the
  place's low ground (`y0`: the lower third of its ground, sampled once a
  place) and thinning upward (1/e each `fog.tall_mm`, to `fog.aloft_pm`
  high up; up to 1.6× below `y0`, so hollows and the stream's bed fill);
  outside the banks it is 0.8 of the density; five banks (5..12 m round,
  1.4..3.6 m tall) each add up to `fog.bank_pm` × the density at their
  heart, with a drifting grain. Banks live 60..240 s (fading in and out),
  laid by a hash of (bank, its life's number) over the place, and drift
  along the wind's bearing at 0.35 m/s + `fog.drift_pm` × the wind's
  speed. A full wind thins it all by `fog.thin_pm`. Every page and both
  bodies see the same banks at the same moment. Not built: burning off
  toward midday (the design does not ask for it).
- **One measure.** `Air.setFog(A, amount)` is the density, and
  `Air.setFogShape(A, Fog.shape(F, k), eye)` the lie (null: even, as L3).
  `Air.at`, `Air.through`, `Air.farSeen` and the shaders' `airAt` (its new
  `fogAt`, uniforms `uAirFall`, `uAirFog`, `uAirFogMix`, `uAirBank[12]`,
  `uAirBanks`) read the same field, so the view, the player's sight of the
  clone and the clone's of the player (L4's `seenShare`) agree. `Air.even`
  is now the fog as at the eye (the see-through things' fade, the march's
  length); past the march the air is taken halfway along the rest (at most
  40 m on), so the sky over low fog is not drowned.
- **In play:** it hides by the one sight measure; it dampens open ground
  toward `fog.damp_pm` × its strength (`Rain.frame`'s `damp`, slowly): the
  wet sheen and the wet grip (`move.WET_GRIP`) for both bodies. It masks
  nothing the clone hears and fires burn as before (the design's guess).
- **Sound:** a fog bed (`Sound.setFog(strength, open)`): a low still hush
  and drips at no fixed time (more under a roof).
- **Duel simulator:** `DUEL_SIM_LIGHT=fogbank` (fog 0.8 laid as the
  weather lays it, banks drifting in a calm over a 40 m square).
- **Knobs** (browser-read): `fog.tall_mm`, `fog.aloft_pm`, `fog.bank_pm`,
  `fog.drift_pm`, `fog.thin_pm`, `fog.damp_pm`.
- **Costs:** server and worker: nothing (one number). Page thread: the fog
  frame about 0.01..0.02 ms. GPU (hidden pane, 1024 × 768, a timer round
  the frame): the air with banked fog adds about 1 ms over no air; banked
  and even fog cost the same (about 10.7 ms whole frames both). `Air.through`
  about 1 µs a call.

## 9. Cold (slice 6)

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

### As built (slice 6: cold)

- **The server keeps the chill** (`game/src/cold.rs`, table `warmth`:
  `Warmth { chill, at_ms, rate, air_mc }`, millionths of a deadly chill;
  no row is warm; removed with the body, so a spawn, a respawn and `R`
  start warm; FORMAT_VERSION 94). Nothing ticks: the page sends a `warm`
  line about twice a second, `warm <hour_cm> (<body> <wet> <wind> <fire>
  <effort> <roof>)+` (what only the page sees: the hour, which the server
  does not know; each body's soak, the wind at its head after shelter, the
  fires' heat at its chest, its effort, a roof). One transaction settles
  each chill at its old rate and sets the new one; the answer is a
  `warmth` frame to that page (`<body> <chill_pm> <rate_pm_min> <air_dc>`).
  Readers settle by the rate (`cold::chill_at`).
- **The rule** (`cold::rate_of`): the air is `night_c`..`day_c` on a cosine
  (coldest 4 h, warmest 16 h) less rain, snow and fog by strength (the
  grid's), brought `roof_pm` toward comfort under a roof. Loss = degrees
  under `comfort_c` × `loss_pm_min` × (1 + soak × `wet_pm` + wind ×
  `wind_pm`) × (1 − what it wears keeps: cloth, mail, plate by the share of
  the body each piece covers; soaked cloth keeps half, soaked plate is
  colder than bare; fat) × the kind's feeling (undead, skeleton, automaton
  none; orc `orc_pm`). Gain = the body's own heat + effort + fire + a surge.
- **What it does, one rule for both bodies.** Server: past `shiver_pm`
  the hands push and grip worse (`cold::hands_pm` inside `pain::fit_pm`,
  up to `grip_pm` at a deadly chill: so strikes and parries read it);
  past `numb_pm` pain is dulled (`cold::numb_pm` inside `pain::pain_of`).
  Browser (`Cold`, cold.js): shivering drains wind and cuts its regain
  (Wind.step's `doing.chill`), shakes the view and the clone's aim, shows
  as a hunch and tremble (Motion's `s.shiver`) and a shivering breath now
  and then (the sound pass's shiver voice); past `tired_pm` the wind store
  shrinks (`Cold.shrink` after setLungsOf) and the stride slows (the player's
  `Cold.moveInput` cap, the clone's walk × `Cold.pace`); past `numb_pm` it
  stumbles (brief slow strides, `stumble_s` apart on average). The skin
  goes pale blue-grey (Voxels' `look.cold`, hands, feet and face first);
  the TAB doll tints chilled hands and feet and says "shivering",
  "chilled through", "numb with cold". No bars, no numbers.
- **Breath and steam**: under `breath_c` each breath out puts a little
  cloud of 20..40 mm voxels at the mouth, carried by the wind (in first
  person just ahead of the eye); a soaked body by a fire dries (the rain's
  soak and the snow's) and its cloth steams. Drawn with Debris's instanced
  bits (`Debris.instances(D, extra)`, kind 3).
- **Not built**: frostbite, heat stroke (the design asks for neither);
  the automaton stiffening; frost on hair and cloth; teeth chattering;
  water freezing by the air; the clone seeking warmth (slice 8). The
  clone feels the same rule.
- **API for later slices**: `cold::air_mc` (the air for a weather and
  hour: slice 9's draw and freezing water can use it), `cold::chill_of`,
  `cold::hands_pm`, `cold::numb_pm`; browser `Cold.chill`, `Cold.stages`,
  `Cold.airOf` (slice 8: chilled → go to a fire; `Cold.heat` says where
  warmth is).
- **Test aid** (the ` menu, "cold"): the place's air set outright (a
  slider and −10 °C, `coldair <dc> | off`, held by the server process),
  "chill me" / "shiver" / "warm me" (`chill 1 <pm>`); the label shows the
  air at you and your chill.
- **Knobs** (34, `cold.*`): comfort_c, day_c, night_c, rain_c, snow_c,
  fog_c, roof_pm, loss_pm_min, wet_pm, wind_pm, rest_pm_min, effort_pm_min,
  fire_pm_min, adren_pm_min, cloth/mail/plate_keep_pm, cloth/plate_wet_pm,
  fat_pm, keep_most_pm, orc_pm, shiver/tired/numb_pm, grip_pm,
  numb_pain_pm; browser: shiver_wind_per_s, regen_cut_pm, wind_cut_pm,
  slow_pm, aim_mrad, stumble_s, breath_c.
- **Duel simulator**: `DUEL_SIM_COLD=<chill pm>` holds the clone that cold.
- **Costs**: one small transaction twice a second (it reads the items for
  what is worn); the page a few microseconds a frame and up to 400 puffs.

## 10. Liquids join the water (slice 7)

- **(owner)** Spilt blood, oil, the undead's ooze, the automaton's oil and
  vomit become liquid voxels on the grid (each with its own kind), run
  downhill, pool, and drain at the grates; blood mixes into water and tints
  it; oil floats on water and burns there; what soaks into earth, wood or
  cloth stays as paint (today's stains), and rain washes paint slowly.
- Today's blood in the world (running, drying, tracks, project 11) keeps
  its look where it soaks; the liquid part is what runs and pools.

### As built (slice 7: liquids)

- **One grid, a dye in the water** (`GridCell::dye`, FORMAT_VERSION 95):
  a stack's `dye` is how much of its `water` is the liquid of its `kind`
  (0 water, 1 blood, 2 ooze, 3 vomit, 4 oil; a mix takes the higher
  kind); `tint` 255 marks oil aflame. The dye flows with the water in
  the same pass, in proportion (order free: shares from old values, the
  remainder a unit at a time where there is room), so a stack never holds
  more dye than water. A stack's film, drying and flow are blended toward
  its kind's by the dye's share (`liquid.blood_film_um`, `blood_dry_um`,
  `blood_flow_pm`, `oil_film_um`, `oil_dry_um`): blood thicker and slower,
  oil spreading thin. Soaking and seeping take dye in proportion; pure
  water steps exactly as before (the water hashes did not move). Rust and
  grid.js agree to the hash (the liquids test's hashes are the page's).
- **The rain**: once a second a stained stack open to the sky takes
  `wash_mm_min` × the rain's strength of water: blood thins and runs on
  toward the hollows and the grates. Blood paint on tops open to the sky
  washes down a level now and then (`Paint.rainWash`; the server takes a
  top's wash in the rain when the top is open: `paint::apply`).
- **Fire**: oil lit (`Change::Ignite`) burns `oil_burn_mm_min` and goes out
  under `oil_least_um`; it spreads to the four neighbours on a floor
  within 100 mm. Burning grid oil is a fire source at oil's heat for the
  server's fire (bodies, blocks' heat, `fire_near`, light) through
  `grid::with_flames`; flame points (burning blocks, torches, bodies
  aflame) light oil within 300 mm. Oil on water floats as the mix's kind
  and burns there.
- **Where liquids come from** (server, `grid::liquids`, every 4th step,
  one `Spill` per body per look): a body's blood lost becomes blood (an
  undead's ooze) at its feet; a retch spills `vomit_ml` ahead of the face;
  a block's oil (pots, the automaton's leak) gains spill `oil_run_pm` of
  it as oil at its top. The server's in-memory host tracks what it last
  saw; nothing new is stored but the grid.
- **The page**: the water mesh carries the liquid in its face number
  (blood dark red, ooze near black, vomit sour yellow, oil near black with
  a sheen); snow over a liquid is stained by it (blood in snow red); where
  a liquid lay the top keeps a paint stain (`Grid.takeStains` → `Paint.stain`,
  48 a frame), so prints, smears and drying are paint's as before. Burning
  oil is drawn and lit as flames (one light, as one body's fire).
- **Footing** (one rule, both bodies): blood, ooze and vomit wet the ground
  (`liquid.blood_slip_pm` of the rain's wettest, by share); oil holds the
  feet toward `move.OIL_GRIP` (`Move.grip`'s fourth input, `env.slick`,
  Nav's `slick`).
- **Sound**: a step in a pool smacks and pulls off tacky (blood, ooze,
  vomit) or smears slick (oil), by depth (step facts `pool`, `poolDepth`);
  a bleed's drop into a pool plips (drip `pool`).
- **Test aid** (` menu, by "pour water here"): "pour blood here", "pour oil
  here" (a tenth of the water's litres), "light oil here" (`pour x y z
  <litres> <kind>`, kind 255 lights).
- **Not built**: freezing (the design does not ask); vomit leaves no paint;
  oil spilt by a body (the automaton's wounds) still lands as paint only;
  the clone does not avoid pools (slice 8).
- **API for later slices**: `grid::pour_as`, `grid::flames_of`,
  `Grid::unlit_oil_near`; browser `Grid.waterAt` (now `{ top, floor, kind,
  share }`), `Grid.flamesOf`, `Grid.takeStains`, the kinds `Grid.BLOOD` ..
  `Grid.OIL`.
- **Knobs** (12): `move.OIL_GRIP`; `liquid.blood_film_um`, `blood_dry_um`,
  `blood_flow_pm`, `oil_film_um`, `oil_dry_um`, `wash_mm_min`,
  `oil_burn_mm_min`, `oil_least_um`, `oil_run_pm`, `vomit_ml`,
  `blood_slip_pm` (browser).
- **Costs** (grid.js in node, 3 min, two bodies bleeding 8 ml/s each):
  dry 0.02 ms a step; in rain 0.42 ms (rain alone before: 0.39). A far
  heavier bleed (90 ml/s) in rain reached 3 ms a step late on (21 000
  stacks): the budget's edge. The server's grid in release: full-field
  rain 0.13 ms a step.

## 11. The run's weather (slice 9) and the test aid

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

### As built (slice 9: the run's weather and the test aid)

- **The server draws it** (`game/src/weather.rs`): table `run_weather`
  (one row, `RunWeather`: the draw's seed, `kind` clear / rain / snow /
  fog / wind, `windy`, the grid's rain, snow, fog, wind, bearing and
  gusts now, the hour now and at the draw (hundredths), the bouts since,
  `forced`; FORMAT_VERSION 96). `weather::draw(seed, odds)`: the kind by
  `weather.clear_pm` .. `wind_pm` (20/25/25/15/15), the wind with rain or
  snow by `weather.windy_pm` (half), a strength in `weather.least_pm`..1000
  (wind alone at least 300; the wind with rain or snow at most 900; fog
  drifts at most 100; clear has light airs under `least_pm`), a bearing, a
  gustiness 150..850, and a starting hour in its time's window (dawn
  5..7 h, day 7.5..16, dusk 17..19, night 20..4, by `weather.dawn_pm` ..
  `night_pm`: 15/40/20/25).
- **When**: a server arena draws one the first time a page enters
  (`weather::ensure`, seeded from the clock); `R` draws again inside
  `bodies::reset` (`weather::new_run`, the seed drawn from the last), and
  the new weather goes into the grid's clock in the same write as
  `grid::clear` (it now takes the run's weather). Death does not draw:
  the run ends at `R`, as the ladder has it. A store with no row (the
  tests' arenas) draws nothing and `R` leaves the grid's weather alone.
- **What persists and what wanders**: the kind (and whether it is windy)
  lasts the run. At every spawn (`weather::next_bout`, the ring's and the
  field's) the strength takes a step of a random walk (at most
  `weather.wander_pm`, 150, within the kind's range), so does the wind's,
  the bearing turns up to 30°, the gusts move up to 100 ‰, and the hour
  moves on `weather.bout_cm` (an hour), wrapping through dusk, night and
  dawn. The grid is set from the row by the old setters (`grid::set_rain`
  .. `set_fog`), so the pages get it as before.
- **The hour is the server's.** The `weather` frame (`weather\n<kind>
  <windy> <rain> <snow> <fog> <wind> <dir> <gust> <hour_cm> <start_cm>
  <bouts> <forced>`, sent whenever the row changes) gives the page its
  hour: at once on a new run or the test aid, eased at 0.1 h a second
  after a bout. The sky, the light and the ring's lamps (L2's
  `FireLight.lampShare`) follow it. The cold uses the run's hour
  (`weather::hour_of` in `cold::warm`); the page's `warm` line still says
  its hour, which is now the same (used only where no weather was drawn).
  The old browser-only `duel.hour` is gone.
- **Seen**: no menu, no indicator. The death screen in the ring has a
  third run line, "the weather: heavy snow and wind, from dusk into
  night" (`RunWeather.name`, `RunWeather.timeOf`).
- **Browser** `game/client/run-weather.js` (`RunWeather`, after `sky.js`):
  the names, `draw` (the server's draw, the same integers, for the
  simulator), `name(w)` ("a blizzard" for snow and wind both at 600 ‰ or
  more), `timeOf`, `toward` (the hour's easing).
- **Test aid** (the ` menu, "weather (test aid): the run's draw"): what the
  run drew and its numbers, "draw again" (`weather draw`), a strength and
  a wind slider and clear / rain / snow / fog / wind / blizzard (`weather
  set <kind> <pm> <wind>`), "let it wander" (`weather free`); the time of
  day under it (its slider and buttons send `weather hour <cm>`; "let the
  hours run" sends the hour every 2 s); then the old sliders as overrides
  (fog, rain, snow, wind, cold). A set, an hour or an override is held
  (`forced`): nothing wanders and the hour stands until "let it wander",
  "draw again" or `R`. No keys.
- **Duel simulator**: `DUEL_SIM_WEATHER=draw node game/client/tools/
  duel-sim.mjs 40 8` draws a run a seed and plays still / across /
  walkaway in it (`drawnWeather`: wet or snowy footing, fog and falling
  snow as air, the hour's light, a guessed chill, the wind), then a table
  per weather.
- **Knobs** (13): `weather.clear_pm`, `rain_pm`, `snow_pm`, `fog_pm`,
  `wind_pm`, `windy_pm`, `dawn_pm`, `day_pm`, `dusk_pm`, `night_pm`,
  `least_pm`, `wander_pm`, `bout_cm`.
- **Tests**: the draw follows the odds over 20 000 seeds; the run's row is
  read back after the store is opened again, lasts 30 bouts (kind kept,
  an hour a bout, the grid following), and `R` draws again (the grid in
  memory read again with it).
- **Found on the way**: inside one fold3 transaction a read does not see
  the transaction's own writes, so writing the grid's clock twice in `R`
  (once in `grid::clear`, once for the weather) lost the epoch's move and
  the grid in memory was never read again; hence the one write.
- **Not built**: the strength does not wander within a bout (only between
  bouts); best runs (`clash.best`) do not keep the weather; the death
  screen's line was not seen in a browser.

## 12. The clone reads the weather (slice 8)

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

### As built (slice 8: the clone reads the weather)

- **A layer of its own** (`game/client/weather-mind.js`, `WeatherMind`):
  over the Thrower, under the hazards, wired alike in main.js and the duel
  simulator. It is told only what a player could see or feel: the grip
  under its feet, the air between its eye and where it thinks you are,
  the prints and blood it sees by the one sight measure (`seenShare`), the
  fires, its own chill, the wind. `decide(w, view, d, belief, ctx, k, now)`
  returns `{ decision, say, light, doing }`; every choice is said on the
  HUD (clone.show).
- **Firmer ground**: Nav's route takes a `footing` cost a metre
  (`WeatherMind.cost`: loose snow's drag, standing water or liquid over
  0.3 m, the slip `clone.slip_cost` × (1 − grip), all × `clone.footing_pm`;
  burning oil 30 more), and `Nav.clear` refuses a straight walk onto
  footing worse by 0.75 than where it stands. main.js caches the footing
  a 0.5 m cell, within 14 m, 300 new cells a frame.
- **Care**: grip under `clone.care_grip_pm` (ice, oil, packed snow, wet
  ground, blood): no dash, no lunge in, no run, its walk at most
  `clone.care_walk_mm_s` ("careful on the oil").
- **Sight**: having lost you, it follows the newest of your prints in the
  snow or your blood it can see ("follows your tracks", "follows your
  blood"); while it searches it looks all round for them, else only in its
  field. Signs are logged where they fall (the player's footfalls in snow,
  bloody prints, blood drops); a print counts while the snow there is
  still packed and not filled in, blood for 300 s (less in rain).
- **Fog and snow**: thick air (under `clone.close_air_pm`) between it and
  where it thinks you are, and no flame on it: no run or dash, it comes
  in at a walk ("closes in the fog unseen"). Carrying a flame it never
  counts on that ("its torch shows it").
- **Night**: out of the fight and not badly hurt, a free hand and no flame,
  it fetches the nearest sconce torch within `clone.torch_mm` and lights
  it at a fire (`light 2 <hand>`) (`clone.torch` 0: never).
- **Cold**: shivering, out of the fight, it goes to a fire within
  `clone.warm_mm` and stands by it, else keeps moving.
- **Temperament**: `WeatherMind.temper` adds to its boldness: orc and
  undead bolder by `clone.fog_bold_pm` in fog or a blizzard, a man or a
  woman more careful by half that; shivering, less bold by
  `clone.cold_bold_pm` × shiver (undead and automaton feel no cold).
- **Wind**: the archer's `aim` takes the wind (`Archer.drift` flies the
  arrow with and without it) and leads it when over 0.3 m/s; shots and
  throws alike (`clone.wind_lead` 0: no lead).
- **Knobs** (14, after `clone.douse_mm`): clone.weather, footing_pm,
  slip_cost, care_grip_pm, care_walk_mm_s, close_air_pm, sign_mm,
  sign_seen_pm, warm_mm, cold_bold_pm, fog_bold_pm, torch, torch_mm,
  wind_lead.
- **The simulator** (`DUEL_SIM_WEATHER=ice|oil|trail|cold|fog|wind node
  game/client/tools/duel-sim.mjs 40 4`, the table before and after): grip,
  darkness with hiding moves, chill, a fog bank, a steady wind.
  40 s, 4 seeds, before → after: trail (hide) refound never → 1-2 s;
  ice/oil dashes 37 → 0, run 21.6 s → 0; fog (orc) first blow 5.6 → 5.2 s;
  wind bow hits 40 → 42 of 60.
- **Not built**: lighting oil under you; luring you onto slick ground;
  keeping to the dark when hurt; the gunner's wind; the simulator does not
  model slipping itself, and looks for signs only in the clone's field.

## 13. How it is built and judged

- **(owner)** All slices on one branch (`claude/weather`), then one merge
  and deploy (answer 8); light first (answer 9); minimal tests: only the server's rules that would
  be costly to get wrong (water flow conserving water, a body's depth and
  slip read from the grid, the save and reload of the grid) and the
  existing suites kept passing; the rest judged in play.
- **(call)** **Budget**: 60 fps in a full blizzard with both bodies
  fighting, measured in a visible window on the owner's machine; the
  server's step within its frame. If the 20 mm grid cannot hold that, the
  builder stops and says, before coarsening anything.
- New numbers are tuning knobs (the backtick panel), as every rule's are.
- Slices, in order: light first: (L1) the sun, the moon, the sky and
  shadows, (L2) fires and torches cast light, (L3) light through the air,
  (L4) darkness and sight; then the weather: (1) the voxel water and the grates, (2) rain, (3) snow
  and drifts, (4) wind and blown debris, (5) fog, (6) cold, (7) liquids
  join the water, (8) the clone reads the weather, (9) the run's draw and
  the test aid. Each slice adds its sounds by the sound pass's rules.

## 14. Calls for the owner to check

- The grid: 20 mm columns over open sky, sparse, in chunks, kept by the
  server and stepped the same on both sides from a seed.
- Grates in the ring's corridor and the square's edges, and at the field's
  walls.
- Leaves as a new loose kind in the field.
- Creatures and cold: the undead, skeleton and automaton feel none (the
  automaton stiffens in deep cold); the orc chills slower.
- The draw's odds; the test aid; the run report naming the weather.
- The frame-rate budget and stopping before coarsening the grid.
- Light: shadow maps round the listener; the nearest 8 flames cast
  shadows; low-resolution ray-marched light in the air; darkness and fog
  one sight rule; the time of day drawn per run and passing about an hour
  per bout; the ring lit by torches at night.

## 15. Fix-ups after play (2026-12-09)

### As built (fix 2: soft flame shadows)

- **Cause.** The flames' cube shadows were one hard look each (no blur),
  so every edge was a razor; a thing close to a flame (the bell beside
  lamp s3, the gate's winch) threw a vast hard wedge; the torch's own
  stick and iron sconce sat inside its near plane's reach and shadowed
  the wall and floor below it; and a flame's shadow held only the sky's
  ambient, which L4's darkness then faded to black (see fix 5).
- **Built** (`render.js`, `LIT`): `flameShadowSoft`, a cheap PCSS. Each
  flame is a ball (`FireLight`'s new `size`, m: torch and lamp 0.08, a
  body 0.25, a burning block 0.15 to 0.4; packed in the fraction of
  `uFlameColor.w` beside its slot). Six looks search for casters (read
  raw through a second sampler on the same atlas, unit 8, `r.cubeRaw`),
  counting only what stands in the cone between the flame's ball and the
  point; the penumbra's angle is size × (d − caster) / (caster × d) (at
  most `FLAME_SOFTEST`, 0.3 rad), then eight compare looks over it, each
  taken where its ray meets the surface's plane, with room by the slant
  (so a wall a lamp lights at a slant does not shadow itself). A caster
  near the flame blurs most: the bell's wedge is now a broad soft dimming.
  `CUBE_NEAR` 0.05 → 0.5 m: the sconce, the stick and a hand holding a
  torch cast nothing from it. `FLAME_FILL` (0.2): a fifth of each flame's
  light reaches every way, no shadow and no turn of the face (bounced off
  the floor, the walls and the snow), so a flame's shadow is dim, not
  black. The air's pass keeps one hard look, read 0.3 m before a surface
  its ray ends on (it cut the halo round each lamp into a sharp disc).
  The sun's and moon's cascades were filtered already (four bilinear
  compare looks); they now sit a texel out, a little softer.
- Constants (rendering, `render.js`): `CUBE_NEAR`, `FLAME_SEARCH`,
  `FLAME_SOFTEST`, `FLAME_FILL`, `FLAME_SIZE`; `FireLight.SIZE`. No knobs.

### As built (fix 5: the far torches stay lit)

- **Cause**, two parts. (1) Only the 16 flames brightest at the eye lit
  anything (`FLAMES_MAX`); the ring has 24 lamps and the rack's torches,
  so from near one wall the far wall's lamps dropped out. (2) L4's
  darkness was judged by the light the renderer put on each face: a lamp
  0.3 m off its wall lights that wall at a slant (a few per cent of its
  light), so between lamps a wall measured as dark and faded with its
  distance from the eye; from the centre every wall is 12 m away and went
  black, from an edge the near wall was close enough to keep.
- **Built.** `FLAMES_MAX` 32 (every lamp and the fires with them light
  wherever the eye is; the 8 that cast shadows are still the brightest at
  the eye). The darkness's measure (`lightAt` → `litSeen`) now takes the
  light round the point as `Sight.lightOn` takes a body's: the sky and
  the key light as before, plus each flame's light there unshadowed and
  regardless of the face's turn, counted `Sight.FLAME_SEEN` (2) times
  (firelight stands out against the night). `Sight.lightOn` counts flames
  the same (× FLAME_SEEN), so the clone's sight of you and what is drawn
  agree. Water's reflection and the wet sheen take `litSeen` (one fade).
  Exposure: there is none; `Sight.adapted` is by the sky, not the eye.
- What stays dark: the stretch of the square's east and west walls
  midway between their two lamps (12 m apart) is lit only at a slant; it
  reads dim, no longer black.

### As built (fix 6: breath as mist)

- Breath and steam (Debris kind 3) are no longer drawn with the solid
  debris: `PUFF_VS`/`PUFF_FS` draw them after the bodies, blended, writing
  no depth: the same voxel-sized cubes (20 to 56 mm, turned at random),
  pale, lit as mist (mostly by the light behind them, toward the eye),
  their opacity soft toward each face's border and corners. `Cold.instances`
  gives each its opacity (`PUFF_OPACITY` 0.75 at its heart, quickly in,
  fading as it rises and spreads) in the instance's pitch slot
  (`Debris.instances` passes `yaw`/`pitch`/`roll` from `extra` and
  counts `puffs`).

### As built (fix 7: flames as voxels)

- `Fire.points` makes no soft points for flames now: each flame (a lamp,
  a held or lying torch, a body aflame, a burning block's flames, the
  grid's oil) is `tongue`: a heart of 4 white-hot voxels flickering in
  size at its base, and 36 voxels a torch (24 each of a block's flames;
  by the flame's size) born in the heart, rising through its height,
  wandering, shrinking and going from white-yellow to orange to red,
  then born again; each on a 20 mm grid, edge the flame's width × 0.13
  (20 to 50 mm: a torch about 29 mm). No glow points. `render.js`
  draws them as solid instanced cubes (`FLAMEBOX_VS`/`FS`: the fire's
  buffer as instances, the top face a little brighter and the sides
  darker), faded by the air and the murk. Smoke stays as it was. The
  light is FireLight's, unchanged.
- The fire test's count of a torch's points changed (now 20..64 voxels,
  each a flame, 8..70 mm).

### As built (the glow: no dome round the brazier)

- **Cause** (made visible by f3af79c, not started by it): the air pass
  added each flame's in-scatter once, over its whole reach, at the air of
  one jittered sample. Under the brazier's plume that sample landed in
  smoke on some pixels and not on others, so the whole 6 m reach lit or
  did not: a dome with a dithered edge. f3af79c's softer, wider flame
  made it plain.
- **Built** (`render.js`, `airFs`, commit 1b9efc7): each of the 24 steps
  takes the part of each flame's chord it holds, lit by the air where the
  step passes nearest the flame, attenuated to that point; the flame's
  shadow is read once. The glow now fades smoothly into the smoke.

### As built (fix 1: blood on snow)

- **Cause.** Drops landed on the ground under the snow (the place's hits),
  so the paint they left was hidden; the grid's dye showed only for a pool.
  A body lying down pressed Snow.lying's one box, 0.44 m wide and 2.4 m
  long, again every 0.12 m while it fell: the "melted tract".
- **Built.** On snow, `Blood.step` hits the snow's surface (`snowHitter`,
  `Grid.snowAt`); a landing there stains, not paints. The page gathers the
  spots by column and sends `snowblood <kind> (x y z n)…` (at most 2 lines
  of 32 a 120 ms; the server `STAIN_PER_SECOND` 20 lines a second). The
  server's `grid::stain` makes `Change::Stain` (up to `STAIN_SPOTS` 8 spots
  each, so a spray does not flood the 256-change ring); both grids apply it
  by one rule (`Grid::stain`, `grid.js stain`): the column gets n (to 15),
  the four round it a quarter of what it gained; a spill of blood, ooze or
  oil stains the snow it lies on too. `GridCell` gains `stain` (kind << 4 |
  1..15) and `bled` (the `fallen` then); the stain survives a press or a
  dig, is in the hash, is cleared by `snowfill`, and is buried (fades in
  the shader) as `STAIN_COVERED`/`STAIN_BURIED` (15 mm) more snow falls.
  The shader draws it bright red, darker as it soaks (more drops).
  `FORMAT_VERSION` 96 → 97.
- A body down prints each bone's segment (`Snow.shape`), once it has lain
  still 300 ms, and again only if it moves 0.12 m; a dead body's corpse
  pieces print the same way. One rule for both bodies.
- Test: `blood_on_the_snow_stains_its_columns` (grid.rs).

### As built (fix 3: snow on things)

- The place's own tops (gate tops, wall tops, ledges, stairs) already take
  the grid's snow. New, page-side only, no knobs: `Snow.settle` gives each
  drawn body and thing (bodies, worn, held, racked and lying items, corpse
  pieces) a cover 0..1, from the seconds of full snowfall (`snow.fell`, the
  page's clock × the snowfall's share) since it last moved: any of its
  first 24 bones moving 4 cm shakes it all off (a step, a swing, a blow, a
  fall); none while its highest bone is under a roof. `VOXEL_FS` whitens
  the up-facing voxel tops, voxel by voxel, a share of them first, all at
  `CAP_S` 45 s. The mechanisms' parts (the portcullis, doors, the chandelier,
  levers) the same in `PLACE_FS`, by their model matrices. Snow on the
  view (`Snow.view`): while you stand still and do not turn, under the
  open sky, flakes of a few pixels gather at the top and the edges (at
  most 90), and slide off within 0.35 s once you move.

### As built (fix 4: finer snow near the eye)

- Draw only; no server rule changed; no worker cost. `SNOW_FS`, within
  `FINE_NEAR` 2.5 m of the eye fading out by `FINE_FAR` 4.5 m, on loose
  snow (not packed): each 20 mm column's top has a height of 0..2 voxels
  (`fineAt`: ridges running with the wind's octant, a few voxels across
  and tens long, bumps of 4 voxels, a little grain) and is shaded as a
  stepped voxel: its edge toward a lower neighbour as a step's side,
  higher columns brighter. No geometry, so the silhouette stays smooth;
  mounds against things are the grid's drifts, as before.

### As built (fix 8: melee blows on walls and floors)

- **The cause.** The swing's wall rule (force model, slice 5:
  `swingWall`, `Live.crossing`) was there and found the blow, but two
  things hid it. (1) The carried weapon leaning on a wall (its tip in the
  stone, as it is whenever you stand within a blade's length of a wall)
  met the wall every frame and sent a `stone` line every frame; the server
  takes 8 a second, so the swing's own line came back "slow down": the
  weapon was not marked, the block not judged. (2) The swing's impact
  sound shared its timer with the scrape of its own tip going into the
  wall a frame before, so the blow was not heard. Its mark was one 20 mm
  scuff: too small to see. The drag worked because it marks every frame.
- **Built.** A swing's blow on the place is always heard (`more.blow`:
  the impact recipe by the block's matter and the weapon's striking part,
  edge or blunt, as before) and marked by `blowMarks` (main.js): an edge
  or a point a scratch along the blade's line on the face, a blunt head a
  round dent (deeper at its middle), a glance a scrape along its travel,
  as long as it came in fast (`wall.mark_mm` a m/s, at most 0.4 m);
  scuffs, drawn on this page as the drag's are. A blow with less than
  `wall.glance_pm` of its speed into the surface glances (`Live.meeting`):
  heard as a scrape after the knock, marked, and the swing goes on and
  still strikes a body beyond (`Live.cutAtWalls` does not cut a glance);
  one more square into it stops there as before (held to the end of its
  active stage, then its recovery: the jar). A fist (a soft zone: bare or
  gloved) is now stopped by walls too (`Live.meetsWalls`), heard, and
  marks nothing. The leaning weapon's `stone` lines go at most every
  `wall.live_ms`, and the server keeps a second limit for lines naming an
  attack (a swing's blow), so a lean never uses them up. The weapon is
  marked and dulled by the server's existing stone rule (`stone::meet`,
  `wear.stone_pm`). The clone's swings go through the same code.
- **Knobs**: `wall.glance_pm` (350), `wall.mark_mm` (25), `wall.live_ms`
  (250).
- **Not done**: the swing paths are pinned, and none of the broadsword's
  reaches the floor, even crouched and looking down; a longer weapon's
  that reaches it meets it by the same rule. Kicks are not stopped by
  walls. A bare fist on stone does not hurt the hand. The ring's stone has
  no `matter` row, so the server does not mark stone blocks (the marks are
  the page's scuffs, as the drag's).

### As built (fix 9: a stepped ring floor)

- **The floor** (`ring.txt`, three `dip` lines with a 1 mm blend: sharp
  steps): a band 2 m wide along the square's walls stays at the old floor
  (the gates' sills, the bell, the inner grates and the sconces as they
  were), then three steps of 50 mm down, each tread 2 m wide (−50 from
  10 m out of the middle, −100 from 8 m), the middle a 12 m square at
  −150. The corridor, racks, stand and terminal are outside the square and
  do not move. The spawns land in the middle (y −0.15). A guess: the band
  at the walls stays at the old floor, so nothing built against the walls
  moves.
- **Walking**: 50 mm is well under `move.STEP` (300 mm): walking up is
  taken in stride, walking down is one frame off the ground, as on the
  field's 25 mm ground. The clone's Nav steps 0.3 m.
- **The rain**: a new plan line `catch <name> <x0> <z0> <x1> <z1> <x>
  <z>` (not a block; the digest does not see it): a hollow (slice 2's) in
  its footprint gives its rain at the catch's point, its lowest, as one
  pool held to `rain.pool_l` (60 l at full rain) instead of a puddle's
  `rain.puddle_l`. The ring's catch is the square, to (0, 0). The same
  integers on both sides (`caught` in grid.rs and grid.js; the ring's
  hashes match over 2400 steps of heavy rain). In heavy rain 8 hollows
  feed the middle about 24 l a minute; the pool holds about 15 to 17 l
  (its edges dry and soak into the earth floor as fast as it grows), about
  2 m² and 8 to 15 mm deep; after the rain it is gone in about 3 minutes.
  Other puddles are as before.
- `FORMAT_VERSION` 97. Knob: `rain.pool_l` (60 000).
