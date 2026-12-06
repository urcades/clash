# Ranged, part 2: throwing

**Status:** approved by the owner 2026-12-05 ("I approve, let's do it").

Project 7, after the bow (`2026-12-03-ranged-bow-design.md`, merged
2026-12-05). This revises the first design's section 5
(`2026-11-15-projectile-weapons-design.md`), as the bow design said it would.
Where this document is silent, the bow design stands: its flight, its
landing, the angle rule, plate, shields, sticking, lodged items, pulling and
tearing all apply to a thrown thing as to an arrow.

Lines marked **(owner)** are the owner's answers (2026-12-05). Lines marked
**(call)** are the designer's, for the owner to check.

## 1. What the owner asked for

- **(owner)** **The thing sets the shape, the body sets the speed** ("Yeah
  this all feels good"). A dagger flies point first, a sword tumbles. How
  fast a thing leaves the hand follows from the body's muscle and the
  thing's weight and balance, not a speed written per weapon: a strong body
  throws a spear harder, a heavy weapon goes slower and shorter. The
  wind-up fills the same ring as the melee charge and the bow's draw.
- **(owner)** **Y throws** ("Y is fine for now"). Hold Y and a hand's attack
  button to wind up; let go of the button to throw what that hand holds,
  along the look. Y alone does nothing.
- **(owner)** **The clone throws too**: "let's try to keep all player
  capabilities and enemy capabilities 1:1 moving forward".
- **(owner)** **Only what is held, for now**: "throwing only what's held for
  now, with dedicated throwing weapons happening later seems good". No
  throwing knives or strap in this part.

## 2. Goals and non-goals

Goals
- Any held weapon or shield can be thrown, and flies and lands by the bow's
  rules, by its own shape, mass and point.
- The throw's speed comes from the body and the thing, never from a table.
- The clone throws, dodges and picks up by the same rules.

Non-goals
- Throwing knives, a strap, javelins as their own items (later).
- Catching, or knocking a thrown thing aside with a parry (a parry knocks it
  away as the first design says, if the existing parry already meets it;
  nothing new is built for it).
- Throwing loose pieces, cut-off limbs or armour pieces.

Not thrown: the gloves, a bare fist, the bow.

## 3. The throw

- **The wind-up.** Y held with a hand's attack button winds that hand back:
  the ring fills as it does for a charge. Letting go of the button throws;
  letting go of Y first, or block (F), lets it down without throwing.
  While winding up the body walks, as while drawing.
- **(call) The speed.** The force model already knows how hard the arm can
  push and how hard each weapon is to move (its mass and where the mass
  sits, `arms::part_g`). The throw's speed at full wind-up is what that push
  brings the weapon's balance point to over the throwing arc, times the
  wind-up's share; plus the body's own motion. A two-handed weapon thrown
  with two hands pushes as two hands. The builder tunes the arc (one knob,
  `throw.arc_mm`) so a default body reaches about the first design's figures:
  dagger 18 m/s, spear 16, sword 11, mace 10, shield 9. A sledgehammer or
  zweihander flies slow and short, and a stronger body throws everything
  faster, by the same rule.
- **(call) The shape.** How a thing leaves the hand is one data row per
  weapon family, the one authored fact about a throw: **point first** (the
  dagger, the spear: no tumble, the point leads), **end over end** (swords,
  axes, maces, hammers: a spin about the balance point, from the same throw
  every time, so its attitude at each distance follows from its spin and its
  flight time and a practised thrower can learn where a sword arrives point
  first) or **flat** (shields, spinning about their face). The spin's rate
  comes from the throw's speed and the thing's length.
- **(owner, first design)** A two-handed hold throws with the main hand.
  The thrower is without what was thrown until it is picked up.

## 4. Flight and landing

- **Flight** is the bow's: the browser flies it under gravity and drag
  (drag by the thing's own mass and size), stepped finely, and the server
  judges the throw and the hit. It can be dodged.
- **Landing** is the bow's, by whatever part arrives first: a point (the
  angle rule, plate square on, shields, sticking, lodged), an edge (a cut by
  the existing edge rules), or a blunt face or rim (a blow). Force is the
  bow's: mass × speed × the speed factor (`force.fast_mm_s`), so nothing
  thrown is authored.
- **(call)** A point that lodges in a body stays by slice 3 of the bow:
  plugs, hinders, can be pulled with E (the weapon then goes to the hand
  that pulled, if free, else drops), and is torn by a blow across it. A
  thrown spear lodged in a leg is a limp, as an arrow is.
- **Picking up.** A thrown weapon lying or stuck is picked up as any weapon
  on the floor is today.

## 5. The clone

**(owner: 1:1)**
- **(call) When it throws:** you are 4 to 10 m off and keeping away, it has
  no bow in hand, and what it holds is worth throwing: its spear, a dagger,
  or its held weapon when it has another sheathed. It never throws its only
  weapon at close range. After a throw it draws its sheathed weapon and
  closes, or goes to pick up what it threw.
- **(call) Facing your throw:** when it sees you wind up, it sidesteps, or
  raises its shield if it has one (as it does when you draw).
- It aims by the bow's aim code (the arc, a lead, `clone.aim_mrad`), and can
  miss.
- It pulls a thrown point out of itself as it does an arrow.

## 6. Build, in playable slices

1. **The throw.** Y and a button, the wind-up ring and the let-down; the
   speed by the arm's push; the three shapes; flight and landing by the
   bow's rules; lodged and pulled; picked up. The clone does not throw yet;
   `clone.aid` holds it still or walks it at you.
2. **The clone.** Throwing by section 5, dodging and shielding against your
   wind-up, picking up, pulling; the duel simulator runs throwing duels.

## 7. Constraints

- One rule for both bodies, and every capability the player has the clone
  has (the owner, 2026-12-05).
- No melee pin moves: the throw is a new strike entry, and the speed factor
  already leaves every melee contact as it is.
- New numbers are tuning knobs or weapon data rows; a format bump moves the
  stored arena aside.
- Every clone change is proven with the headless duel simulator.

## 8. Done means

The owner can throw anything held with Y, see it fly by its shape, have a
spear lodge in the clone's leg and watch it limp, miss a sword that arrives
flat, and face a clone that throws its spear when kept off and dodges a
wind-up, on 8095.

## What was built: slice 1

Section 6 item 1, server and browser. Format 63 (the `throws` table), 272
knobs. New: `game/src/throw.rs` (and `throw/tests.rs`),
`game/client/throw.js` (and `test/throw.test.mjs`). The clone does not
throw yet, but it is hit, lodged, limped and pulls by the same code.

**What changed**

- **Y.** Hold Y, then press a hand's attack button (mouse, or Z / G):
  that hand winds up. The charge ring fills over `throw.windup_ms`
  (600 ms). Let the button go: the thing in that hand is thrown along
  the look. Let Y go first, or press F, and it is let down. Y alone does
  nothing. While winding up you walk (no run, dash or jump). Under
  `throw.least_pm` (a quarter) nothing is thrown.
- **What is thrown.** One `throws` row per weapon, its shape: point first
  (dagger, spear), end over end (every blade and hafted weapon), flat
  (the three shields). The gloves, the fist, the bow and the arrow have
  none. A two-handed hold throws with both hands' push, from either
  button. The thrower is without it until it is picked up.
- **The server judges the throw** (`windup`, `throw` lines): the hand
  holds it and grasps; not opened, clashed, flinched, retching, stowing,
  guarding or mid-swing (the strike cadence); the wind-up's share by its
  own clock (the body's `draws` row, as the bow's draw). The answer is
  `thrown <item> <mm/s>`.
- **The speed.** The force model's arm pushes the thing plus the arm's
  own share (the clicked thrust's 156 g) along the throwing arc:
  `½ (M + 156 g) v² = push × arc`, the push the arm's 40 N·m read at a
  metre, two hands twice, × muscle, × `lodged.arm_pm` with an arrow in a
  throwing arm. `throw.arc_mm` is 2000. × the wind-up's share, plus your
  own walk.
- **The flight** (browser): the balance point under gravity and drag
  (`shot.drag_pm`, scaled by the thing's presented area over the arrow's
  and the arrow's mass over the thing's), 5 cm steps, drawn from the
  moment of the throw. Point first: the point along the flight. End over
  end: it leaves upright and turns forward in the upright plane of the
  throw at speed ÷ its whole length (rad/s), about its balance point; a
  blade turns its flat to the flight, a hafted head its edge. Flat: face
  up, spinning about its face.
- **Landing.** It meets a body or a held weapon by the bow's test and
  sends the `shot` line naming the item, attack `throw`, and what leads:
  `point` (a point-first thing; a pointed blade within ~37° of tip
  first), `edge` (a hafted head's bit leading), or `blunt` (a blade's
  flat, a hilt, a mace, a shield's rim). The server: force = mass × the
  balance point's speed × the speed factor. `blunt` meets as blunt (an
  edge's zone as wide as its widest part). A point gets the angle rule,
  plate's share and the shield's board, as an arrow; an edge or a blunt
  face is stopped by a shield or blade in its line. A point at least
  `shot.stick_voxels` deep lodges (`Place::Lodged`) or stays in a shield;
  else the thing falls to the floor as a dropped item. The room: it lies
  on the floor where it met (falling from there); a point into the earth
  or the racks' wood steep and fast enough stays stuck at rest.
- **Lodged.** A thrown point in a body plugs, hinders (a spear in the
  thigh limps), and is pulled with plain E as an arrow is. Pulled, it
  goes to the puller's free hand that grasps and is not on the same arm
  (both free hands for a two-handed one), else it drops at their feet. A
  blow across it tears its wound; it never snaps.
- **Picked up** with the ordinary E + click on the floor. R brings every
  thrown thing home; a page that reconnects drops anything in flight
  where it was thrown.
- New knobs: `throw.arc_mm` 2000, `throw.windup_ms` 600, `throw.least_pm`
  250.

**Speeds measured** (full wind-up, standing; `the_speeds_by_weapon_and_body`)

| Thing | Default body | Muscled (muscle 2000) |
|---|---|---|
| dagger | 18.6 m/s | 26.3 |
| spear (two hands) | 13.8 | 19.5 |
| broadsword | 11.0 | 15.5 |
| mace | 9.9 | 14.0 |
| round shield | 7.2 | 10.2 |
| kite shield | 5.3 | 7.5 |
| buckler | 19.3 | 27.3 |
| axe | 12.3 | 17.4 |
| katana, falchion | 12.3 | 17.3 to 17.4 |
| scimitar | 12.6 | 17.8 |
| rapier | 12.0 | 17.0 |
| machete | 15.1 | 21.3 |
| obsidian blade | 15.8 | 22.4 |
| zweihander (two hands) | 10.3 | 14.6 |
| executioner's sword (two hands) | 12.0 | 17.0 |
| morning star | 9.5 | 13.4 |
| sledgehammer (two hands) | 9.3 | 13.1 |

What they carry: a thrown sword about 486 units (a heavy slash is 500),
the spear 800, the dagger about 215.

**Tests** (`game/src/throw/tests.rs`): the speeds above; the throw
judged (no wind-up, under a quarter, the share held to the clock,
nothing in hand, the gloves, blocking); a two-handed throw; a full spear
through a bare chest (lungs, out the back, lodged in the torso); a full
spear lodged in the thigh, pulled by the clone into both its hands; a
sword landing flat: 84 voxels bruised, nothing opened (the same sword
edge on opens 33), and it falls to the floor; a dagger at plate: square
on it goes through the light plate and the chest, at 70° it skids and
falls with the flesh untouched; a dagger through the round shield stays
in it, a flat sword is stopped by it; landing on the floor, stuck or
falling, reconnect, R; the shapes; the lines. Browser
(`throw.test.mjs`): the speed equals the server's integer rule; a
tumbling sword has the same attitude at 2, 3, 4, 6 and 8 m every time
(and a different one at each); point first and flat; what leads; the
matrix; drag.

**What to try with the real keys**

- `clone.aid` 1000 in the panel. Hold Y, hold the right button, watch the
  ring fill, let the button go: the sword tumbles at the clone. Close in
  it lands flat (a bruise); try different distances.
- Take the dagger or the spear from the rack and throw it at the chest
  and the thigh: it lodges; with `clone.aid` 2000 the clone limps.
- Throw at the floor or the racks' wood: a dagger or spear coming down
  steeply stays stuck; a sword lies. E + click picks it up.
- Hold Y and a button, then let Y go: let down. F lets it down too.
- In the panel try `throw.arc_mm` (all speeds as √ of it) and
  `throw.windup_ms`.

**Deviations and calls**

- **(call)** The speed model is the clicked thrust's (mass plus the arm's
  156 g share, pushed along the arc), so where the mass sits does not
  change the speed; it sets the spin's centre and the balance point's
  speed the hit is judged by. The spear (13.8 m/s, aim 16) and the round
  shield (7.2, aim 9) come out slower than the first design's figures:
  their seed masses (1.53 kg, 2.89 kg) are heavier than those figures
  assume. Dagger, sword and mace meet theirs.
- **(call)** A blade tumbles with its flat to the flight, so it never
  arrives edge first; it arrives point first only if it is pointed
  (katana, rapier, zweihander, dagger shape), else as a blow. The
  broadsword has no point: tip first is a blow too. A hafted axe's bit
  leads its turn: edge.
- **(call)** The wind-up is the body's `draws` row (no new table); one
  wind-up knob, the same for every weapon.
- The angle rule and plate's share are a leading point's only; the
  skull share and the wound channel stay the arrow's.
- A thrown thing in a shield cannot be taken out (R brings it back), as
  an arrow in a shield.
- Wind is not spent by holding a wind-up (it does not come back while
  you hold it). No wind-up pose: the arm does not draw back; only the
  ring shows it. No streak behind a thrown thing.
- The thing is still drawn in the hand for a moment after the throw,
  until the server's holds frame arrives.

**Not checked**

- In the browser on port 8131 at about 1 frame a second (the pane was
  hidden), overhead view, aim by the hovered spot. Seen by the lines and
  frames: `windup 1 1`, `throw …` answered `thrown 1 10988` (the
  sword's 11.0 m/s); twice the sword fell short (overhead aim does not
  allow for the drop) and the `land` line put it on the floor, where it
  lay (seen in a screenshot); E + click picked it up again; a third throw
  hit the clone held still: the `shot` line named `blunt`, the server
  answered momentum 477, and the clone's head showed bruised in the next
  screenshot, the sword on the floor beside it. Not seen: the flight
  itself on screen (one frame a second), a dagger or spear lodging, the
  limp, pulling, a shield thrown, anything stuck in the floor.
- No feel for the wind-up time, the speeds or the spin at a real frame
  rate.

**Full runs, once, at the end**: `cargo test --workspace` passes (the
lib 1052; two socket tests in `game/tests/server.rs` failed once under the
load of the parallel client run and passed on their own); `node --test
game/client/test/` 1529, all pass but the corpses timing test, which
passed on its own rerun; `swing-keys.mjs check` passes; `duel-sim.mjs 40
8` is the same as on 74c5bb2, line for line. No melee pin moved.
