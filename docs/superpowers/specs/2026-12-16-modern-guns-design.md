# Modern and energy guns (design)

Ed, 2026-12-16: eleven new ranged weapons, each with its own character. Clash
builds its own designs (the reference lists are for mood only). Every bullet
gun keeps the firearms rules (`2026-12-07-ranged-part-3-design.md`): a round is
a real item flown by the page, it wounds by the energy it loses in matter, and
penetration, holes, debris and ricochets come from its mass and speed, not from
authored damage numbers. A gun's character comes from its row (`gun::GUNS`):
its round, speed, magazine, cycle, kick, spread and the few new fields below.

## The guns

| Gun (weapon row) | Round | Character |
| --- | --- | --- |
| `sniper` | `sniper-round`, 42 g at 880 m/s (16 kJ, ~4x the rifle) | 5-round box, bolt cycle 1.4 s, huge kick, near-zero spread aimed, 6x zoom on F. Goes through power armour and the body behind it. Two hands. |
| `gatling` | `rifle-round` at 850 m/s | Spins up 0.6 s on hold before the first round, then 33 rounds/s. 300-round belt, 6 s reload. Wide bloom, heavy, two hands. |
| `hand-cannon` | `cannon-round`, 20 g at 460 m/s (2.1 kJ, hollow) | Five shots. Fires only held in both hands; one hand is refused. Kick that throws the look high. |
| `burst-rifle` | `rifle-round` | Three rounds a pull, 55 ms apart, then 330 ms before the next burst. Tight cone, two hands. |
| `lmg` | `rifle-round` | 100-round drum, 11 rounds/s, 5.5 s reload, two hands, blooms but holds steadier than the gatling. |
| `slug-gun` | `slug`, a 28 g solid slug at 480 m/s (3.2 kJ) | A shotgun firing one heavy slug a shell: breaks through cover and armour the pellets cannot. Pump, a shell at a time. |
| `smg` | `round` (the pistol's) | 25 rounds/s (40 ms), 40-round stick, one hand or two, wide cone from the hip. |
| `charge-pistol` | a battery (see below) | Plays like the energy pistols Ed named (Halo's plasma pistol, Marathon's V11 Punch): taps fire quick, visible, slowish bolts that sear; firing fast heats it until it vents. Held, it charges an overcharged bolt that curves gently toward the body in the reticle and breaks armour (shatters and cooks power armour's ceramic where it lands), costs about five taps of battery and overheats the gun ~1.5 s after. |
| `beam` | a battery | Held, a continuous beam that deposits heat where it lands: chars flesh, heats armour, sets cloth, timber and oil alight. Drains its battery in a few seconds. |
| `grenade-launcher` | `grenade`, slow (75 m/s), arcing | Bursts on impact: a blast that knocks out and cracks blocks near it (the place's matter rules), throws fragments, and strikes bodies by the blast. 6 in the cylinder, a round at a time. |
| `flamethrower` | fuel (oil) | Held, a stream of burning oil globs: where one lands, oil spills and catches (the hazards' fire), burning on for its fuel; a body it splashes is lit. |

The names are working names; Ed can rename any of them.

## New pieces

- **Per-gun reload time** (`reload_ms` on the row, 0 = the `gun.reload_ms`
  knob): the LMG and gatling reload long.
- **Both hands required** (`two_hand` on the row): the server refuses a shot
  from a gun held in one hand (the hand cannon).
- **Burst** (`burst`, `burst_ms`): a pull fires `burst` rounds `burst_ms`
  apart, then the gun's cycle. The page runs it; the server's cycle check lets
  rounds come `burst_ms` apart within a burst.
- **Spin-up** (`spin_ms`): held, the gun turns `spin_ms` before its first
  round; it stays spun while the button is held.
- **Zoom** (`zoom`): how far F zooms with this gun (2 by default, the sniper 6).
- **Battery** (energy guns): a battery is an item holding charge cells, like a
  magazine holding rounds. A shot spends cells (a charged bolt more, the beam
  many a second). Spent cells come back on their own, one at a time, slowly
  (the battery recharges). At 0% the gun cannot fire and the battery is
  swapped like a magazine (the same reload key and the chest rig).
- **Charge to fire** (`charge_ms`): the button held charges; let go fires.
- **Beam**: no flying round; the page traces the beam each tick and reports
  what it lands on; the server heats it (the fire rules' burn on bodies, kindle
  on blocks).
- **Explosive rounds**: on landing, a blast at the point. Blocks within the
  radius take levels by the matter rules (stone chips and cracks, timber goes),
  and what is left hanging falls (`matter::settle`). Bodies in the radius are
  struck by the blast and fragments.
- **Burning fuel**: a glob that lands spills oil (`fire::spill`) and kindles
  the block it met; on a body it splashes oil and lights it (`fire::touch`).

## Energy and blasts sear (Ed, 2026-12-16, after Blocks)

Borrowed from Blocks' Beam and rockets (its `beam.rs`, `carve.js`,
`holes.js`): energy weapons and blasts sear and burn the edges of whatever
they meet, players and the place alike.

- **The beam bores a hole straight through**: every body voxel within its
  radius along its path is gone, and the voxels round the hole are charred
  (the fire rules' `Charred` state). A seared wound does not bleed (it is
  cauterized), but the cut still severs what it cuts through, and the pieces
  fly as gibs that glow a moment, then cool to a scorch.
- **In the place** the beam cuts out or burns through each block it crosses
  (the matter levels; stone cut, timber burnt), the hole's edges glow
  white-orange like embers and cool to a scorch mark that stays; what burns
  catches (`fire::kindle`).
- **The charge pistol's bolt** is the same burn on a smaller scale: a seared
  hole, no blood, gibs where it takes a piece off.
- **Blasts** (the grenade) sear the edges of their crater and of the wounds
  they make.

## Slices

1. The seven bullet guns (sniper, gatling, hand cannon, burst rifle, LMG, slug
   gun, SMG) with per-gun reload, two-hand rule, burst, spin-up and zoom; each
   a Shellshock kit and a gun-range rack/kit choice.
2. Batteries, the charge pistol and the beam gun.
3. The grenade launcher and explosions that break the place.
4. The flamethrower.

Each slice is playable on its own and is judged by Ed's live play; tests stay
minimal (the existing count pins move with the new rows).

## Slice 2b as built: the beam

- Kit 18, "lancer": the beam gun in both hands, a battery of 60 cells (60
  spare). Held, it fires 20 pulses a second (3 s of beam), each a 30 mm bore
  flown at 1.5 km/s, drawn as one hot white line.
- A pulse goes on through every block it crosses: each is cut out
  (`matter::beam_cut`: gone whatever it is made of; a ground column only cut
  into, and it stops the pulse with a scorch), what it held falls, and the
  blocks round the cut that burn are kindled. The page cuts the block at once
  and the server's list follows.
- In a body it bores straight through, seared (no bleeding wound, charred
  edges), and severs what it cuts through as gibs.
- Not yet: glowing ember edges on the blocks round a cut, and glowing gibs.

## Slice 3 as built: the grenade launcher

- Kit 19, "bombardier": two-handed, six grenades a load (12 spare), lobbed at
  75 m/s so they arc; a 3.6 s reload.
- A grenade bursts where it lands, on the place or a body (`burst <grenade>
  <x y z>`, `blast::burst`): blocks within 1.4 m are knocked out (a ground
  column only cratered), blocks within 3.5 m cracked two levels, what they
  held falls, and what burns there catches. Each fighter within 3.5 m is
  struck by a wide blunt face on the side facing the burst, 220 N·s at the
  point, falling to none at the edge.
- The page knocks out the near blocks at once (the server's whole list
  follows), with a long flash, sparks, stone and earth thrown, and a scorch.

## Slice 4 as built: the flamethrower

- Kit 20, "torcher": two-handed, a tank of 100 globs (100 spare), held it
  throws 25 a second at 18 m/s (four seconds), arcing and spread wide.
- A glob lands (`douse <glob> <x y z> <body>`, `blast::douse`): on the
  place, 60 ml of oil spilt over 350 mm and the blocks topped just under it
  kindled, so it burns on for its fuel (the hazards' fire rules); on a wall
  it runs down to the floor under it. On a body, the body is oiled and its
  torso and the part nearest the splash catch.

