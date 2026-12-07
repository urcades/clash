# Ranged, part 3: the rest of the ranged weapons

**Status:** draft, 2026-12-07, for the owner's answers. Not approved.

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

### 6.1 The fast round in a body (the core change)

**(ask: the main question for the owner)** How a very fast, very small
thing wounds. Three ways:

- **(a) Energy into the body (recommended).** Above `force.fast_mm_s`,
  flesh drags on what passes through it, as air does but far more: each
  voxel crossed takes a share of the round's speed by that tissue's density
  (`shot.tissue_drag_pm`), so it loses energy fast at high speed and slowly
  at low. The energy it loses in a voxel is not lost: it tears the tissue
  round the track, crushing the nearest intact voxels (organs and vessels
  first, as the brain's wound channel already does for arrows), one voxel
  per `shot.cavity_j` joules. So a pistol round makes a track with a little
  ragged tissue round it and often stops inside or barely exits; a rifle
  round dumps most of its energy in the first 15 to 20 cm and leaves a
  wound cavity several voxels wide; a crossbow bolt at 65 m/s crushes
  almost nothing extra. One rule, no figures per gun, and it is how real
  wound ballistics are usually described (the permanent track plus the
  stretch cavity). Every melee pin holds: nothing in melee is above 40 m/s.
  The arrow's brain wound channel (`shot.brain`) stays as it is, so no
  arrow pin moves.
- **(b) Just a very fast point.** No change. A one-voxel line straight
  through anything, most of its force spent in the wall behind. Simple and
  honest to the current rule, but every gun wounds like a thin arrow; the
  rifle is no deadlier than the pistol, it only passes through more.
- **(c) Authored round types.** A row per round: full metal jacket goes
  through, a hollow point widens, a rifle round tumbles after 10 cm. More
  real, but it is per-weapon authoring, which the owner set aside for the
  bow.

### 6.2 The round against armour and bone

- **(call)** The round meets armour by the angle rule and the point rules,
  but not with the arrow's `shot.plate_pm` share (a bodkin's narrow cutting
  point): a round nose meets plate's full point threshold (400 units light,
  800 heavy, today's figures), or a bullet share of it tuned so the table
  below holds. Plate is a real fight for a round.
- **(call) What the numbers should reproduce** (for the builder to tune
  `shot.tissue_drag_pm`, `shot.cavity_j` and the plate threshold toward):

| Shot, 10 m | What should happen |
|---|---|
| Pistol, bare chest | Through the ribs into a lung, a track with a ragged edge; often stops inside, sometimes exits |
| Pistol, bare head | Through the skull: dead |
| Pistol, mail | Through, a little shallower |
| Pistol, light plate square on | Through, shallow |
| Pistol, heavy plate | Stopped: a dent, and the blow behind it as a bruise (momentum, not energy) |
| Revolver, heavy plate square on | Just through |
| Rifle, bare chest | A cavity several voxels wide; lung and whatever lies near the track destroyed; exits |
| Rifle, any plate square on | Through |
| Any round, round or kite shield | Through (wood; the kite's thin iron face too) |
| Any round off square on plate past the skid | Skids, a mark |
| Rifle, thigh | Femur broken |

- **(call)** A round stopped by plate hands its momentum to the body behind
  as a blunt blow (small: a pistol round's momentum is under the arrow's).

### 6.3 The guns

- **(ask)** Which guns. The backlog names three; "basic firearms" may mean
  fewer. **(call)** All three, as rows of one gun kind:
  - **Pistol** (semi-automatic): one hand, 15 rounds, a shot per press.
  - **Revolver**: one hand, 6 rounds, a shot per press, a heavier round.
  - **Rifle** (automatic): two hands, 30 rounds, a shot per press, or held
    for about 12 a second.
- One-handed guns leave the other hand free: a pistol and a shield, or a
  pistol and a dagger.
- **(call) Aim.** The gun points along the look. No crosshair; the bow's hit
  mark is not shown either (at these speeds it would be a laser dot). In
  first person the gun is drawn at the eye line so its sights are the aim.
- **(call) Recoil: the gun sets the speed, the body sets the control.** Each
  shot gives the gun a kick (the round's momentum and the powder's, as an
  impulse on the hands). It throws the look up and a little aside, and the
  look settles back over a time set by muscle. One hand settles slower than
  two. The rifle held down climbs. A weak body sprays.
- **(call) Rounds are real items.** A gun's rounds are in it (slots, as a
  quiver's); spare rounds are carried by the body (the carried quiver
  place); a gun taken from the rack comes loaded with two more loads
  carried. A round fired is spent: it is not fetched again (an arrow broken
  is not shot again). The spent case flies out as a loose piece.
- **(ask)** Which key reloads. `R` restores the arena. **(call)** Hold E
  with a gun in hand and nothing to pull or fetch nearer: the pistol and
  rifle take a fresh load in `gun.reload_ms` (2000); the revolver loads one
  round at a time (500 each, a press of a button stops it ready to fire).
  While reloading: walk, no attack or block.
- **(call)** Swung, a gun is a small club (the pistol and revolver light,
  the rifle a stock blow). It can be thrown (end over end).
- **(call) Sound.** A shot is the loudest noise in the game; the clone
  hears it across the field (its hearing as built).

### 6.4 Flight

- **(call)** The bow's flight, stepped as finely, under gravity and drag (a
  round keeps most of its speed across the field: little drop). A rifle
  round crosses the 64 m field in under a tenth of a second, so it is drawn
  as a bright tracer streak along its path, the bow's streak, longer.
- **(call)** A round that leaves a body flies on with what it has left, and
  can hit what is behind it, including the other side of the room. A round
  that meets stone may ricochet at a shallow angle; else it stops, a mark on
  the wall.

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

1. **The longbow and the crossbow.** Rows, the stave, the crossbow and its
   bolts, spanning; the clone uses both.
2. **Knives and javelins.** The strap, the carrier, draw-and-throw; the
   clone uses both.
3. **The fast round.** Section 6.1 and 6.2 with the pistol alone: the
   tissue drag, the cavity, plate and the stopped round's blow, the shot,
   recoil, reload, rounds as items; tests for the table above.
4. **The revolver and the rifle.** Rows, automatic fire, the tracer, the
   ricochet.
5. **The clone with guns.**

**(ask)** The order. **(call)** As above: the two bows are small and
familiar, so they come first. Firearms could equally come first if the
owner wants the experiment soonest; slice 3 does not depend on 1 or 2.

## 9. Constraints

- One rule for both bodies; one transaction per request; no floats stored.
- No melee pin moves; no arrow pin moves (the new rules start above
  `force.fast_mm_s` or apply to new items only).
- New numbers are knobs (`shot.*`, `xbow.*`, `gun.*`, `clone.*`) or item
  data rows (mass, speed, draw weight, magazine).
- No new key unless the owner chooses one (section 6.3's reload).
- Every clone change is proven with the headless duel simulator.
- Never re-record an "unchanged" pin without the owner.
