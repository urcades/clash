# Ranged, part 3: the rest of the ranged weapons

**Status:** approved by the owner 2026-12-07 ("Approve, build slice 1"), firearms first.

Project 7 in `docs/BACKLOG.md`, after the bow
(`2026-12-03-ranged-bow-design.md`) and throwing
(`2026-12-05-throwing-design.md`). It covers what row 7 names as not built:
the longbow, the crossbow, throwing knives and their strap, javelins, and
firearms (the owner, 2026-12-07: "I'd like to include basic firearms in the
ranged weapon thread"). Where this document is silent, the two earlier parts
stand: the one force rule with its speed factor, flight under gravity and
drag, the angle rule, plate, shields, sticking, lodged items, pulling,
tearing, fetching, and the clone 1:1.

Lines marked **(owner)** are the owner's. Lines marked **(call)** are the
designer's, for the owner to check. Lines marked **(ask)** are open
questions.

## 1. What the owner has already said

- **(owner, 2026-12-03)** "The longbow, the crossbow and later firearms come
  from the same rule, with no figures of their own." Each is a data row: a
  mass, a speed, a point. Nothing authored per weapon about what it does to
  a body.
- **(owner, 2026-11-17)** Firearms are an experiment: "how bullets and very,
  very high speed projectiles are modeled when it comes to damage design, or
  the makeup of bodies in this game". A Garry's Mod style testing
  environment; the eventual game stays mostly classical melee. The backlog
  names a semi-automatic pistol, a revolver and an assault rifle.
- **(owner, 2026-12-05)** Every capability the player has, the clone has.
- **(owner, 2026-12-03)** No crosshair; at most a small hit mark, a hint.
- **(owner, 2026-12-06)** The eventual aim: every item a physical thing to
  be paired and arranged. Ammunition here is real items, as arrows are.

## 2. What the one rule gives, before any change

Units are the game's momentum units (37.7 per kg·m/s), times the speed
factor above `force.fast_mm_s` (40 m/s). The bow's full-draw arrow is the
yardstick: 151 units, through a bare chest with 146 left.

| Thing | Mass | Speed | Units | × the arrow |
|---|---|---|---|---|
| Bow, full draw (built) | 64 g | 50 m/s | 151 | 1 |
| Longbow, full draw | 64 g | 60 m/s | 217 | 1.4 |
| Crossbow bolt | 80 g | 65 m/s | 319 | 2.1 |
| Throwing knife (by the arm rule) | ~150 g | ~22 m/s | ~124 | 0.8 |
| Javelin (by the arm rule) | ~800 g | ~18 m/s | ~550 | 3.6 |
| Pistol round (9 mm) | 8 g | 360 m/s | 977 | 6.5 |
| Revolver round (.357) | 10 g | 440 m/s | 1860 | 12 |
| Rifle round (5.56 mm) | 4 g | 940 m/s | 3330 | 22 |

The bows, knives and javelins fit the existing rules as they are: they are
rows. **The firearms do not.** Today a point pays very little to pass
through flesh (the arrow keeps 146 of 151 through a chest). A round with
1,000 to 3,300 units would bore a one-voxel line straight through anything
and out the far side with nearly all of its force unspent. A rifle would
wound exactly like a very fast arrow, only more often through-and-through.
That is the experiment the owner asked for, so section 6 is its heart.

## 3. The longbow

- **(call)** Another `bows` row and another stave on the rack: about 1.9 m,
  draw weight 1500 (one and a half times the default body's muscle),
  full-draw speed 60 m/s. The same arrows and quiver of ten.
- By the bow's own rules a default body (muscle 1000) never draws it fully:
  it reaches about 95 % of a full draw, and slower (1.35 s rather than
  0.9 s). A muscled body draws it fully. Holding it costs more wind. This is
  the owner's "the bow sets the speed, the body sets the draw", unchanged.
- What it adds: plate passed further off square, more left after a body,
  a flatter arc. Heavy plate is passed within about 50° of square rather
  than 20°.

## 4. The crossbow

- **(call) The thing.** A wooden stock with a steel prod, about 0.8 m and
  3.5 kg, two-handed. Its bolts are shorter and heavier than arrows (about
  0.35 m, 80 g, a square steel point), ten in a quiver at the hip. Bolt
  speed 65 m/s.
- **(call) Spanning instead of drawing.** The prod is far too strong to
  draw by hand; it is spanned with a lever. Holding either attack button
  spans it, over `xbow.span_ms` (start 2500) × the crossbow's draw weight
  ÷ muscle. Spanning is all or nothing: let go early and it slips back.
  While spanning: walk only, as while drawing.
- **(call) Spanned, it holds forever.** No wind is spent holding it, no
  tremble. Spanned, the body moves freely (run, dash, jump), and a press
  of either attack button looses at once. This is the crossbow's whole
  character: slow to load, then patient and deadly, and anyone can use it.
- **(call) What the body sets:** only the spanning time. Every bolt leaves
  at the crossbow's own speed, whoever spans it (the bow's opposite).
- **(call)** It hits by the arrow's rules: the angle rule, `shot.plate_pm`,
  the skull share and the brain's wound channel. At 319 units it passes
  heavy plate at any angle short of the skid (about 60° off square) and goes through the round shield
  with more to spare; the kite's iron face still stops it.
- Swung, it is a heavy wooden club (it can be broken).

## 5. Throwing knives and javelins

- **(call) The strap.** A leather strap across the chest holding five
  throwing knives, worn as the belt holds rolls (one more rack item, taken
  and worn with E + click). Each knife is a real item: a small balanced
  steel blade, about 22 cm and 150 g, point first (a `throws` row).
- **(call) Drawing and throwing in one move.** Y and a hand's attack button
  with that hand empty and a knife on the strap: the hand takes a knife and
  winds up in the same motion; the rest is the throw as built. With
  something in the hand, Y throws that, as now.
- **(call) Javelins.** A light spear, about 2 m and 800 g, point first, a
  slim steel head. Three hang together on the rack: take one in the hand;
  the other two go on the back in a carrier (the bow's place on the back).
  With the hand empty after a throw, Y and a button draws the next from the
  back, as a knife from the strap. In the hand it is also a poor thrusting
  spear.
- Both are fetched with E to the strap or the carrier, lodge, plug, hinder
  and are pulled exactly as thrown things are now. Nothing new about how
  they hit: the arm rule sets the speed, the point does the rest.

## 6. Firearms

**(owner, 2026-12-07)** Firearms come first: "I want to experiment with the
extremes of these additional weapons first. I do want high-velocity
projectiles like bullets to manifest more interesting dynamics than simply
boring 1 voxel holes into things, we should think about environmental
damage, shredding/percussive damage, entry/exit wounds, bullets bounding
off surfaces, etc."

**(owner, 2026-12-07)** Energy into the body, not a plain
fast point and not authored round types.

**(owner, 2026-12-07)** ~~Toned down for duels~~ **Reversed the same
evening: realistic.** "Bullets at point blank range aren't penetrating
plate armor, which it absolutely should be, also headshots aren't as
destructive as they should be." A pistol round goes through plate up
close; a round into the head wrecks it. **(owner)** Pistol rounds act like
**hollow points**: they open up in flesh (wider, more dramatic entry and
exit wounds) but still go through plate up close, and blood splatters
copiously when anyone is shot.

The whole section rests on one idea: **a round is energy looking for
somewhere to go.** Wherever it slows down (in flesh, bone, timber, stone,
plate) the energy it loses does damage there, and whatever breaks off can
fly on as a fragment of its own. Every dynamic the owner names comes from
that and from the materials, not from figures per gun.

### 6.1 Energy into the body

- **(call) Drag in matter.** Above `force.fast_mm_s`, whatever a round
  passes through drags on it as air does, but far harder: each voxel takes
  a share of its speed by the material's density (`shot.tissue_drag_pm`,
  scaled per material). Fast, it sheds energy quickly; slow, it barely does.
- **(call) The cavity.** The energy a round loses in a voxel tears what is
  round it: the nearest intact voxels are crushed (vessels and organs
  first, as the brain's wound channel does for arrows), one per
  `shot.cavity_j` joules. A pistol round leaves a track with a ragged edge;
  a rifle round dumps most of its energy in the first 15 to 20 cm and
  leaves a cavity several voxels wide.
- **(call) Entry and exit.** The entry is small: the round has not yet
  slowed much where it goes in. The cavity widens along the track as it
  sheds energy, so where it leaves, the exit is ragged and wider. Both are
  real wounds on the skin's surface (the wound rows as built), so they
  bleed by the bleeding rules and the paper doll shows both. A round with
  nothing left stops inside (no exit) and stays lodged as an arrow head
  does, though it cannot be pulled (too small).
- **(call) Blood out the back.** An exit throws blood and tissue on along
  the round's line, painting the floor or the wall behind (the world's
  blood, as built). A rifle exit paints a spray metres long.

### 6.2 Shredding: bone and fragments

- **(call) Bone shatters.** A round that meets bone breaks it (the breaks as
  built) and loses much of its speed there. The bone it destroys becomes
  **fragments**: a few small, fast secondary points that fly on from the
  break, fanned round the round's line, and wound what lies near by the
  same cavity rule. A rifle round through a femur shreds the thigh round
  it.
- **(call) The round breaks up.** A rifle round (light, very fast) that
  slows hard in flesh breaks into two or three pieces, each flying on as
  its own fragment. Pistol and revolver rounds stay whole.
- **(call) Fragments are real, but few.** Each is flown by the browser and
  judged by the server like any shot, capped at `shot.fragments` (start 4)
  per hit, so a burst does not flood the page. They fall below
  `force.fast_mm_s` within a short way and then do nothing more.

### 6.3 Percussion

- **(call)** A hit's pain is by the energy the body takes, not only the
  voxels lost: a rifle round in the shoulder flinches and staggers by the
  pain rules as built (a sharp spike flinches). A round through a hand
  that holds a weapon knocks it loose by the grip rules.
- **(call)** The push itself stays physical: a round's momentum is small
  (a pistol's is under an arrow's), so no one is thrown off their feet.
  What drops a body is what the round destroyed, and its pain.

### 6.4 Rounds and the place

- **(call) Through cover.** Matter drags as flesh does, by its own
  density, and its matter row (arena slice 4) takes the lost energy as
  levels. A plank is shot through, splintered, and the round goes on
  slower; a timber post stops a pistol round and is chewed by a rifle; a
  cobble is chipped and cracked, and enough rounds knock it out (a wall
  shot down block by block). Earth swallows a round. Bodies hiding behind
  a plank are not safe.
- **(call) Spall.** Stone and plate that stop a round throw chips back
  out of the face, as fragments (6.2): standing close to a wall being shot
  can hurt.
- **(call) Ricochets.** A round meeting a hard face (stone, flag, plate, a
  steel blade, an iron shield face) at a shallow angle (under
  `shot.ricochet_pm` of square on, start 300, about 70° off) glances off:
  it keeps a share of its speed, leaves along the reflected line with a
  little scatter, and is flattened (it tears a wider cavity in what it
  hits next). Soft faces (earth, grass, timber, flesh) never ricochet.
  The same rule replaces the arrow's "it skids and drops" only for rounds.
- **(call) Marks.** Every hit leaves a mark on the block: a chip on stone, a
  hole through plank, a dent in plate. They stay until R.

### 6.5 Armour

- **(call)** A round meets armour by the angle rule (with the ricochet
  above, not the arrow's skid) and plate's full point threshold, not the
  arrow's narrow-point share: a round nose has to push through.
- **(call)** A round that plate stops still hands it energy: the plate
  dents inward and the body behind takes a blow (by the energy the plate
  took, as a bruise to a cracked rib). Plate saves the life and hurts.
- **(call) What the numbers should reproduce** (for the builder to tune
  `shot.tissue_drag_pm`, `shot.cavity_j` and the round's share of plate's
  threshold toward):

| Shot, 10 m | What should happen |
|---|---|
| Pistol, bare chest | Into a lung, a ragged track, bleeding hard; still fighting; sometimes stops inside, sometimes exits with a wider wound |
| Pistol, bare head | Through the skull: dead; bone fragments in the brain |
| Pistol, mail | Through, a little shallower |
| Pistol, light plate square on | Through, shallow |
| Pistol, heavy plate | ~~Stopped~~ (owner, realistic): through, up close and at 10 m |
| Revolver, heavy plate square on | Just through |
| Rifle, bare chest | A cavity a few voxels wide, a lung badly hurt, a wide exit, blood sprayed behind; down to two or three such hits, not one |
| Rifle, thigh | Femur broken, fragments in the thigh; a limp, not a lost leg |
| Rifle, any plate square on | Through |
| Any round, round or kite shield | Through |
| Any round, plate or stone at 70° or more off square | Ricochets |
| Pistol, plank / timber post / cobble | Through / stopped in it / chips it |
| Rifle, plank / timber post / cobble | Through / through, splintered / cracks it |

### 6.6 The guns

- **(call)** Three, as rows of one gun kind:
  - **Pistol** (semi-automatic): one hand, 15 rounds, a shot per press.
  - **Revolver**: one hand, 6 heavier rounds, a shot per press.
  - **Rifle** (automatic): two hands, 30 rounds, a shot per press, or held
    for about 12 a second.
- One-handed guns leave the other hand free: a pistol and a shield, or a
  pistol and a dagger.
- **(call) Aim.** The gun points along the look. No crosshair and no hit
  mark (at these speeds it would be a laser dot). In first person the gun
  sits at the eye line so its sights are the aim.
- **(call) Recoil: the gun sets the speed, the body sets the control.**
  Each shot kicks the look up and a little aside; it settles over a time
  set by muscle. One hand settles slower than two; held, the rifle climbs;
  a weak body sprays.
- **(call) Rounds are real items.** A gun's rounds are in it (slots, as a
  quiver's); spare rounds are carried (the carried quiver place); a gun
  from the rack comes loaded with two more loads carried. A round fired is
  spent. The spent case flies out as a loose piece.
- **(call) Reload: hold E** with a gun in hand and nothing nearer to pull
  or fetch. Pistol and rifle: a fresh load in `gun.reload_ms` (2000). The
  revolver: a round at a time, 500 ms each; a press stops it, ready to
  fire. Walk only while reloading; no attack or block.
- **(call)** Swung, a gun is a small club; thrown, it tumbles.
- **(call) Sound.** A shot is the loudest noise in the game; the clone
  hears it across the field.

### 6.7 Flight

- **(call)** The bow's flight, stepped as finely, under gravity and drag.
  A rifle round crosses the field in under a tenth of a second, so it is
  drawn as a bright tracer streak along the path it really flew (the bow's
  streak, longer). A round goes on after a body or a plank with what it has
  left, and can hit whatever is behind.

## 7. The clone, 1:1

- **(call)** It chooses each of these from its rack by the bow's score
  (likeliest when you are slow, unshielded or far off), and uses each by
  the player's own code: it draws the longbow as far as its muscle allows,
  spans the crossbow out of your reach and then closes on you with it
  spanned, throws knives as it closes (6 to 3 m), throws javelins when you
  keep away, and shoots guns from range in bursts it controls, aiming by
  the Archer's aim with recoil added. It reloads when empty, backing off
  first if you are near.
- **(call) Facing a gun** it cannot dodge the round, so it does what it does
  facing a bow (weaves, closes, raises a shield, dresses in plate), and
  dresses in heavy plate where the stand has it.

## 8. Build, in playable slices

**(owner, 2026-12-07)** Firearms first.

1. **The pistol and the round in a body.** The gun, its rounds, the shot,
   recoil and reload; drag in flesh, the cavity, entry and exit, blood out
   the back; armour and the blow behind plate. Section 6.5's body rows as
   tests. The clone stands or walks by `clone.aid`.
2. **Shredding and the place.** Bone fragments and break-up; rounds
   through and into blocks, spall, ricochets, marks.
3. **The revolver and the rifle.** Rows, automatic fire, the tracer.
4. **The clone with guns.** Choosing, shooting in controlled bursts with
   recoil in its aim, reloading out of reach; facing guns (weaving,
   shields, heavy plate).
5. **The longbow and the crossbow**, then 6. **knives and javelins**, each
   with the clone.

## 9. Constraints

- One rule for both bodies; one transaction per request; no floats stored.
- No melee pin moves; no arrow pin moves (the new rules start above
  `force.fast_mm_s` or apply to new items only).
- New numbers are knobs (`shot.*`, `xbow.*`, `gun.*`, `clone.*`) or item
  data rows (mass, speed, draw weight, magazine).
- No new key unless the owner chooses one (section 6.6's reload).
- Every clone change is proven with the headless duel simulator.
- Never re-record an "unchanged" pin without the owner.

## 10. What was built: slice 1 (the pistol and the round in a body)

- **The things.** `pistol` (one hand, 15 rounds, 30 spare, 360 m/s, a
  shot per 120 ms at most, 60 mrad of kick) and `round` (a 9.6 g steel
  slug, pointed, `ROUND_PIERCE_PM` 400) are weapon rows; the gun's own row
  is `gun::GUNS`, sent in the arms frame's `guns` block. Each fighter's
  pistol hangs on its own rack's wall at the first row's height, past the
  third row's end (places 58 and 59, ids from `gun::FIRST` = 1 << 23); its
  rounds are items at `Place::Quiver { bow: gun, slot }`, slots under the
  magazine loaded, the rest spare. Format 79.
- **Firing.** A press of the gun hand's button sends `fire <body> <round>
  <from> <dir> <velocity>`; the server checks the cycle, the reload and
  that the round is loaded, and the round flies as an arrow does (its own
  mass, a quarter of the arrow's drag for its mass) and is judged by the
  shot path. Drawn as a pale tracer, 3 m long; no hit mark.
- **Into the body (section 6.1, toned down).** The carve bores the track;
  on top of it every bored voxel takes `shot.tissue_drag_pm` × the
  tissue's density of the round's speed, and the energy lost tears the
  nearest intact voxels of that part (crushed, one per `shot.cavity_j`),
  ramped in over `shot.neck_mm`, so the entry is small and the way on
  wider. A round that falls to `force.fast_mm_s` inside is spent and
  stays (lodged); one that goes through lies past where it left. In the
  browser blood sprays out of the exit.
- **Armour (6.5).** Rounds meet plate at `gun.plate_pm`; cloth, mail and
  light plate are passed, heavy plate stops a pistol round, and a round
  plate stopped bruises the body behind where it met.
- **Measured at 10 m** (`gun::tests`): a bare chest, a lung bored and
  about 18 voxels torn, alive and awake, through; the head, dead; a slow
  round (70 m/s) spent inside.
- **Recoil, reload, sound.** The kick throws the look up and aside by
  turns and settles over a time set by muscle (two hands steadier); the
  hand kicks with it. E held reloads (`gun.reload_ms`, walk only, the
  ring shows it). A shot is a new `shot` noise, heard 40 m off; an empty
  gun clicks.
- **Realistic, hollow point (after slice 1, owner's reversal).**
  `shot.cavity_j` 25000 → 10000 and `gun.plate_pm` 1500 → 500: a pistol
  round goes through every suit, heavy plate too, point blank and at 10 m.
  New knobs: `gun.hollow_pm` (2000: a round that met no armour drags twice
  as hard in flesh, the hollow point opening), `shot.head_cavity_pm` (250:
  the head tears at a quarter of the cost, wider), `shot.exit_pm` (150: a
  round that leaves blows out an exit with that share of its energy).
  Measured (`gun::tests`): bare chest 12 bored and 60 torn, alive, through;
  head about 250 removed and 125 torn, dead; heavy plate chest, through to
  a lung. The browser sprays 40 + 2 per torn voxel back out of the entry
  (to 240) and 80 + 4 per torn voxel out of the exit (to 480). The report
  reads "A shot to the head", not "a stab by the round".
- **Fixed with it:** the page dropped every `shot` reply that carried the
  parts it reached (` w ...`, as `struck` has), so arrows and rounds that
  hit a body freed no pieces and rounds sprayed no blood.
- **Not yet.** Rounds don't meet the place's matter (slice 2: blocks,
  spall, ricochets), nor shred bone into fragments; no spent case; the
  clone doesn't take up or shoot a gun (slice 4); a round lying or lodged
  is not drawn (too small for a voxel) and is not fetched.

## 11. What was built: slice 2 (rounds and the place, bone fragments)

- **A round meets the place's matter.** The page flies the round on into
  the block it meets (`Gun.meetBlock`): it bores in, spending
  `shot.earth_mj` / `shot.timber_mj` / `shot.stone_mj` mJ a millimetre for
  each kg/m³ of the material's density (a 600 kg/m³ plank 3.6 J a mm, a
  2400 kg/m³ cobble 48). With energy left past the block's far side it goes
  through, slowed to what is left, and flies on (a pistol round through a
  50 mm plank keeps about 80% of its speed; a 300 mm post or any stone
  keeps it). Stone met at a glancing angle (cosine with the normal at most
  `shot.ricochet_cos_pm`, about 70° off square) ricochets, mirrored,
  keeping `shot.ricochet_keep_pm` of its speed; timber and earth never
  glance.
- **The block takes it** (`meets <round> <block> <surface> point`, once a
  block; the server's `matter::round_strike`, by the energy it left the
  muzzle with): timber loses a level for each twice its depth's cost, so a
  plank goes after a few rounds (shredded); stone and earth are raised to
  a level by how far the round bores (5 mm chips it, every 40 mm more one
  level), never past 3: a pistol chips a cobble, a rifle cracks it, no
  round knocks stone out.
- **What it looks like.** A hole where it went in (and out), painted on the
  face as a near-black cell with a chipped rim (`Paint.hole`, the oil look:
  never dries, never runs; this page's only, not kept by the server: the
  block's chip is). Chips (stone), splinters (timber) or dust (earth) thrown
  back off the face and, through a plank, on out of the far side; sparks
  off a ricochet (`Gun.throwDebris`, drawn with the blood's drops, shades 5
  to 8, larger; they lie a few seconds). A meeting makes a blow's sound.
- **(call) Bone fragments, on the server.** The first bone a round breaks
  flies on as `shot.fragments` (4) shards that tear the flesh round the
  track a little further on, `shot.fragment_pm` (2000) per mille of what the
  bone took from the round, on top of the cavity's own tearing (the bone's
  mass flung on). Judged in the same strike, not flown by the browser as
  separate shots (section 6.2's wording): simpler, and nothing to flood the
  page. Measured: a pistol round through the femur tears more than 4 more
  voxels of the thigh than with no fragments.
- **Checked in the browser:** a row of holes with chipped rims in the
  ruin's wall; a glancing round off the wall flew on and met the field's
  far wall.
- **Not yet.** Holes are lost on a reload; a round's speed at the block is
  the server's muzzle speed, not the speed it arrived at; no rifle yet to
  crack stone.


## 12. What was built: slice 3 (the revolver and the rifle)

- **Two new guns, each a `GUNS` row** (`gun.rs`), two of each on the rack
  wall beside the pistols (places 60..63; `RACK_PLACES` 64; format 81):
  - **Revolver:** 440 m/s heavy hollow round (16 mm), six in the cylinder
    and 18 spare, 250 ms between shots, a hard kick (120 mrad). It loads a
    round at a time (`round_ms` 500): a reload held for 1.5 s loads three,
    and one let go early keeps the rounds already in (`reload_stop`).
  - **Rifle:** 850 m/s full-metal-jacket round (28 mm, not hollow:
    `hollow_pm` 1000), 30 in the magazine and 60 spare, 83 ms between
    shots, light kick (50 mrad), **automatic** (`auto`): held, it fires on.
- **Two hands for the rifle.** It is a two-handed weapon (stock in wood,
  barrel in steel; `one_handable` refuses guns). The page holds it lower
  and further out (`RIFLE_REACH`, `RIFLE_BELOW`), the other hand on the
  fore-end (`Gun.support`), and fires it from either button.
- **The `guns` frame** names `auto` and `round_ms` for each gun, so the
  page draws the reload ring for the time this reload will take
  (`Gun.reloadMs`).
- **Item ids:** each gun row has its own id block, so the pistols' ids are
  unchanged (revolver rounds from `FIRST`+92, rifle rounds from +142).
- **Checked in the browser:** the rifle held down fired 8 to 9 rounds in
  1.5 s at the headless page's frame rate; the revolver fired once a press
  (5/6 left); both poses keep the sight clear.
- **Not yet.** The clone does not take up a gun (slice 4); a rifle's round
  through stone at range is judged at muzzle speed.

## 13. What was built: slice 4 (the clone with a gun)

- **Gear takes its guns** (the second of each pair on the rack wall,
  places 59, 61, 63) as it takes the bow: scored by `Gear.gunScore` (the
  bow's score × 1.8 ÷ 1.5, so likelier; 0 within 3 m), against anything
  the player holds; a rifle needs the other hand free; the weapon in hand
  is stowed first.
- **Gunner** (`gunner.js`, over the Archer) with a gun in hand: keeps 3 to
  18 m off, coming in by the layers below's way (round walls) when far or
  not seeing you; backs off inside 3 m, firing as it goes (no change-over:
  up close a round goes through plate). It fires in bursts (pistol and
  revolver 2 to 3 shots with a 180 ms pull, rifle 3 to 6 at its cycle),
  pausing 0.5 to 0.9 s between, out to 35 m, only while it **sees** you
  (not from memory: a round through a wall is wasted). Each shot is aimed at
  your chest (thighs behind a raised shield) by `Archer.aim`, off by
  `clone.aim_mrad` and by its own recoil, which `Gun.shot` and `Gun.settle`
  kick and settle as the player's. Empty, it backs off to 6 m and reloads
  (`reload 2 0`/`1`, by `Gun.reloadMs`); you coming within reach lets the
  reload go. With no rounds at all it puts the gun down.
- **Facing your gun** it does what it does facing a bow (closes, weaving,
  behind a raised shield), unless it holds a gun too.
- **Checked in the browser:** a clone given the revolver walked in, fired
  17 rounds in bursts from about 30 m and reloaded twice.
- **Not yet.** The duel simulator has no guns on its rack.

## 14. What was built: slice 5a (the longbow)

- **A second `bows` row** (`arms::BOWS`): `longbow`, draw weight 1500,
  full-draw speed 60 m/s; a 1.9 m yew stave (lower limb 1010 mm, upper
  950 mm), 1.0 kg; swung, a heavier stick; thrown end over end, as the bow.
  By the bow's own rules a default body draws it to about 95 %, and slower.
- **On the guns' wall** past the rifles: the player's at place 64, the
  clone's at 65 (`RACK_PLACES` 66; format 83). Each `bows` row has its own
  id block (`shot::spawn_rows`): the bows' ids are unchanged, the longbows
  are `shot::FIRST` + 22, 23, with ten arrows each.
- **The clone** takes its longbow (place 65) as it takes its bow
  (`Gear.bowScore`), and the Archer uses it by the bow's code.
- **Checked in the browser:** taken from the wall, drawn and loosed.

## 15. What was built: slice 5b (the crossbow)

- **A third `bows` row**, `crossbow`: draw weight 1000, 65 m/s; a 0.8 m
  wooden stock with a steel prod and stirrup, about 3.5 kg, two-handed;
  swung, a heavy club; thrown end over end. Places 66 (the player's) and 67
  (the clone's) past the longbows (`RACK_PLACES` 68; format 84); ids
  `shot::FIRST` + 44, 45, ten arrows each.
- **Spanned, not drawn** (`shot::spans`, `shot::SPAN_MS` 2500 × draw ÷
  muscle, a constant rather than the design's `xbow.span_ms` knob): the
  server allows a loose only once the span time has passed, and then at the
  full share, whatever the body's muscle. The `bows` frame names `span_ms`.
- **The page** (`Bow.spans`, `Bow.spanSharePm`): hold either button to span
  (walking only); let go early and it slips back (`letdown`). Spanned, it
  holds with nothing held, costs no wind, and the body moves freely; the next
  press looses. Shouldered as the rifle (`gunPose`), not drawn as a bow.
- **The clone** takes its crossbow (place 67) as its bow, and the Archer
  spans it (no wind cost) and looses once spanned.
- **Not yet.** It looses ordinary arrows, not the design's heavier bolts;
  the clone does not walk in on you with it spanned.
- **Checked in the browser:** a short hold slipped back; a full hold spanned
  it; it stayed spanned while walking; a press loosed at full speed.

## 16. What was built: slice 6a (throwing knives and javelins on the rack)

- **Two new rows** (`hurl.rs`, `arms.rs`): `throwing-knife` (a 150 mm flat
  steel blade, edged with a keen point, about 100 g; in the hand a light
  dagger) and `javelin` (a 1.9 m ash shaft with a slim steel head, about
  850 g; in the hand a poor one-handed spear). Both thrown point first
  (`throws` rows), by the throw as built: Y and a hand's button.
- **On the rack wall** past the crossbows: three knives each (68..73) and
  three javelins each (74..79), each pair the player's then the clone's
  (`RACK_PLACES` 80; format 85); ids from `hurl::FIRST` (1 << 24), seeded
  by `hurl::seed` through `gun::seed_block`.
- **The clone** throws one in hand as it throws a dagger or a spear (the
  Thrower); Gear does not yet go to the rack for them.
- **Checked in the browser:** a knife and a javelin each taken, wound up,
  thrown and stuck in the ruin's wall.
- **Not yet** (the design's section 5): the chest strap of five knives and
  drawing one with Y on an empty hand; the javelins' back carrier and
  drawing the next from it.
