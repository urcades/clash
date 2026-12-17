# The Tower greybox: the town and the tower to walk

Ed, 2026-12-17: a coarse level with no combat, to feel on foot how big the
Tower is as a structure standing in its town and kingdom. The design is the
Tower story-mode spec (https://claude.ai/artifact/D4JekeAiLfqEDepKQg5CCV)
and its locked coarse model, the diorama "The Tower, coarse"
(https://claude.ai/artifact/Czrmqe26GXCs7xjCEnCGgN; project files
`tower/diorama/index.html`): variant II. Broken, 96 m floors, the town at
its foot, the Sea to Sierra land, the cloud deck over floors 21 to 40.
Ed's pick: the shell goes up to the top of the deck (floor 40, 3.84 km).

## What it is

- `/?tower=1` (T on the title): its own arenas (`{data}/arenas-tower`), no
  bouts. Body 2 is the meadow's dog, standing by the gate.
- `game/models/tower.txt`, written by `tools/tower-plan.py` (run it again,
  don't hand-edit): 67k blocks (25.6k ground columns of 8 m), ~300k faces,
  3.3 MB text (470 KB deflated).
  - The town: walled, 432 m in radius, gate north; ~800 houses on lots
    between ring streets and eight radial ones, stepped red roofs, a few
    domed stone halls; cobbled main streets; 20 wall towers.
  - The foot: the bailey wall (92-97 m, 56 m high, gate north), six
    accreted towers (one about 1 km tall), the outer spiral stair round
    floors 0 to 6 (3 turns, 8 m wide, no parapet) to a door into floor 7.
  - The drum: 96 m across, 4 m walls, 40 empty floors of 96 m, a 2 m slab
    at each floor's level. Undercroft windows on floors 0-9, arcades above
    (16 / 16 / 20 a band). Inside every floor a stair hugs the wall (one
    turn a floor, 384 steps of 250 mm), up through a hole in the slab
    above. Pentice roofs round floors 7-19. The second tear opens floors
    30-38 toward 3.8 rad with masonry floating off it; the rootwork's trunk
    rises through floors 19-38 with branches out of the arcades, leaves
    sickening to flesh with height. A parapet round the roof.
- The page's far view, `game/client/vista.js` (drawn by Render.draw when
  `frame.vista`): the land past the field (the diorama's Sea to Sierra
  height and colour, a fine 12 km grid and a coarse one to 240 km) drawn
  after the sky with its own projection, then the depth cleared; and the
  cloud deck (the diorama's raymarched clouds, heavy cover, 1.92-3.94 km)
  marched at half the screen's size up to the scene's depth and joined
  over it, with the air's haze on what is far.
- The page's keys, `game/client/tower.js`: L flies (Shift fast, Space and
  C up and down), PageUp and PageDown a floor, Home back to the gate; a
  readout of the floor, height, temperature (6.5 °C a km from 16 °C),
  wind and pressure by height, and whether you are in the deck.
- Engine changes for the size: the game's far plane in the tower is 9 km
  (near 0.1 m); place chunks are 64 m on a field over 256 m; the sky map
  keeps to 2048 columns a side; the bots' map (Nav) is not built there;
  poses may be up to 5 km out (`pose::MAX_POS_MM`, was 100 m). The page
  starts the tower at 15:30 in clear weather (`weather set 0`), the sun
  toward the sea; the deck is the place's own and is always there.

## Knobs

- `/?tower=1&clouds=0`: no clouds (a slow GPU); `&cloudres=3`: coarser.
- Console: `duelTower.to = [x, y, z]` (m) moves you, `duelTower.fly = true`,
  `duelTower.look = { yaw, pitch }`, `duelTower.jump = n` floors.
- `tools/tower-plan.py`: floor count and height, radii, the stair's rise,
  the town's rings, the tear and the trunk.

## Known

- No weather by height yet beyond the readout: the run's own weather (rain,
  snow, wind, fog) is the same at every height.
- The land's terrain past the field is drawn, not walked: the field ends
  at ±640 m.
- Falling off the spiral or a stair can kill (R starts again).
