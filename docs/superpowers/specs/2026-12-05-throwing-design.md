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

## What was built: slice 2

Section 5 and section 6 item 2, in the browser (the clone's mind is the
browser's). The server is unchanged but for four knobs (276 in all). New:
`game/client/thrower.js` (Thrower, a layer over the Archer, the last of
the clone's mind), its tests `thrower.test.mjs` and
`duel-sim-throw.test.mjs`.

**What changed**

- **What it throws.** What flies point first (its spear, a dagger) in
  either hand; else its weapon when another weapon is stowed. Never a
  shield, the gloves, the fist or a bow. A shield stowed is not "another
  weapon". With only its sword it never throws.
- **When.** From the fight, not resting, seeing you, you up, you 4 to
  10 m off (`clone.throw_near_mm`, `clone.throw_far_mm`) for 1.5 s on end
  (`clone.throw_wait_ms`) without its having closed on you by more than
  1 m in that time. That is "you are keeping away": it tried to close and
  could not. If it did close, it looks again from there. A player
  standing still is closed on, not thrown at. And only if what it holds
  reaches you by the arc (a sword from 12 m does not).
- **The wind-up and throw.** By the player's own code: main.js's
  `throwWindUp` and `throwLaunch` for body 2 (`windup 2 <hand>`,
  `throw 2 …`); the thing flies by the player's flight code and hits by
  the same `shot` line. It stands and faces you for a full wind-up
  (`throw.windup_ms`), then throws. A blow, a swing, its wind spent, your
  coming inside its striking distance + 1.5 m, losing sight of you,
  leaving the fight, or your getting out of its reach (where its lead
  puts you) lets it down (`letdown 2`). It gets no wind back while it
  winds up, as the player.
- **Its aim.** The Archer's: by the arc for the thing's own speed (the
  server's rule: its mass, the hands on it, its muscle, an arrow in the
  arm) and drag, at your chest as it sees you (your thighs behind a raised
  shield), led by your seen pace, off by `clone.aim_mrad`. It can miss.
- **After a throw.** With a weapon stowed, it draws it into the hand that
  threw (`draw 2 <h>`, the gear's line; asked again a second later if not
  answered, given up after 5 s), then fights: it closes. With nothing
  stowed it is left as it is, and its feet re-arm by their ordinary rule:
  the cheapest weapon to reach on the floor or the rack. That is what it
  threw when that lies on its side of you (a thing lying or stuck in the
  floor or the racks is a floor item), taken by the ordinary floor take.
  **(call)** This is the simple rule: draw if stowed, else the feet.
- **Pulling.** Nothing new: a thrown point in the clone is an entry in
  the lodged list, so the Archer's pull already pulls it (with room, as
  an arrow). The server puts it in its free hands.
- **Facing your wind-up.** Your wind-up is now part of what it sees of
  you (`look.winding`). While it sees you wind up, or a thing you threw is
  in flight, from the fight and farther than its striking distance +
  1.5 m, it sidesteps as it closes on your bow: the Archer's weave (now
  `Archer.weave`, the same code), 3 m on and `clone.weave_mm` to a side
  that changes every 0.5 to 1 s, running. With a shield it raises it and
  walks.
- **Knobs:** `clone.throw` (1000, on), `clone.throw_near_mm` (4000000),
  `clone.throw_far_mm` (10000000), `clone.throw_wait_ms` (1500000).
  `clone.aid` turns it off, as it does the Archer.
- A refused wind-up now clears the wind-up of the body that asked last
  (it cleared only the player's).
- Gear and Dress are unchanged.

**What to try with the real keys**

- Give the clone the spear (it takes one from the rack when its gear
  chooses it), then keep away: walk or run off and stay 4 to 10 m from
  it. When it cannot close, it stands, and a moment later the spear
  comes. `clone.show` 1000 prints "you keep away: winding up its spear".
- Then let it come: unarmed, it walks to its spear on the floor and takes
  it up, or goes to the rack.
- Hold Y and a button at it from 6 m: it runs at you weaving. With its
  round shield it raises it while you wind up.
- Throw a dagger into its thigh from far off and stand back: it pulls it
  out into its free hand.

**Sim numbers** (`DUEL_SIM_THROW=<mode> node game/client/tools/duel-sim.mjs 40 8`)

The wound rule is the bow's stand-in: a point in the torso or the head
"fells". Runs go on after that, so counts are for 40 s. The clone "wins"
by felling you or landing its first blow; you by felling it.

The clone throws (it starts 7 m off, 8 m when you stand):

| You | Throws | What led; where | Lodged | Room | Picked up | Duel over |
|---|---|---|---|---|---|---|
| keep away at a walk (off when it is within 8 m) | 7 | point 5: torso 3, head 1, arm 1 | 5 | lying 2 | 2 | 2.6..11.8 s, all 8 the clone's |
| keep away at a run | 18 | point 6: torso 2, head 2, arm 2 | 6 | lying 5, stuck 7 | 12 | 5.4..15.4 s (7/8) |
| run off all the while | 0 (5 let down: you got out of reach) | | | | | it catches you at 4.8..5.5 s |
| stand still | 0 (it closes) | | | | | 5.8..10.5 s |
| keep away, round shield up | 9 | point 6: legs 5, your shield 1 | 5 | stuck 3 | 3 | never (the sim has no blows from you) |
| its dagger (sword in the other hand) | 8 | point 6: torso 4, head 1, arm 1 | 6 | lying 1, stuck 1 | 0 | 2.5..14.8 s |
| its sword, a mace stowed | 8 | blunt 7: torso 6, arm 1 | 0 | lying 1 | 0 | drew the mace 8 times; 8.4..14.7 s |

Distance at its throws: 4.9 to 8.1 m. Its pulls: none (you never hit it).

You throw (a scripted thrower, 10 m off, a full wind-up from 3 to 12 m,
aimed by the clone's own aim code at its true chest and its pace a
quarter second late, the same spread; a fresh one 1.5 s after each, 8 in
all). With the Thrower on, and off (`DUEL_SIM_THROWER=0`, the clone as
before this slice):

| You | On: clone wins / you win | your hits on it | Off: clone / you | your hits |
|---|---|---|---|---|
| spears, standing | 7 / 1 | 9 thrown: torso 2 | 0 / 8 | 24: torso 14, head 1, arm 1 |
| spears, backing off between throws | 1 / 7 | 37: torso 24, arm 2 | 0 / 8 | 41: torso 32, head 1 |
| daggers, standing | 6 / 2 | 10: torso 2 | 1 / 7 | 23: torso 13, arm 2 |
| spears at its round shield | 2 / 6 | 24: torso 6, head 1, arm 2, shield 5 | 0 / 8 | 27: torso 15, head 1, arm 2, shield 1 |

It sidestepped 1.1 to 2.6 s a run. With the shield it walks behind it,
so it is hit more than when weaving, as against the bow. Daggers it
pulled out went into its free left hand.

Both (its spear, your spears, you standing): the clone 7, you 1. It never
threw: you were not keeping away, so it closed.

The default `duel-sim.mjs 40 8` is the same as on 619f805, line for line,
and so are all four `DUEL_SIM_BOW` modes (the weave moved into its own
function with the same draws). The sim has no `throws` table and no
Thrower unless `DUEL_SIM_THROW` is set.

**Deviations and calls**

- **(call)** "Keeping away" is: in the band for 1.5 s and it has not
  closed by 1 m. The 1 m (`CLOSED_M`), the reach test's 0.3 m and the
  draw's retry (1 s) and give-up (5 s) are constants, not knobs.
- **(call)** What it throws is read from the shape: point-first things
  always; an end-over-end weapon only with another weapon stowed. A
  shield is never thrown.
- **(call)** It stands to wind up (as it stands to draw), and throws at a
  full wind-up only.
- **(call)** After a throw with nothing stowed it does nothing special:
  its feet re-arm, as when disarmed. It does not insist on what it threw.
- **(call)** It sees your wind-up though there is still no wind-up pose
  (slice 1 has none); it reads it as it would see the arm drawn back.
  It also reacts to a thing you threw while it is in the air.
- It does not throw at you down, nor while the Archer pulls.
- The sim's stand-ins: a point always lodges; an edge or a blunt face is
  a blow and falls at the body's feet; anything at a raised shield is
  stopped (a point stays in it). The thing is tested at its tip, middle
  and butt against the capsules. A pulled thrown thing goes to the free
  hands without the server's "not on the same arm" detail. The scripted
  thrower has a supply of eight.

**Not checked**

- In the browser on port 8197, at about one frame a second (the pane was
  hidden). Lines sent from a second socket on the console gave the clone
  the spear and slowed its feet (`clone.walk_mm_s`, `clone.run_mm_s`
  300000). Some seconds later the page offered "hold E: pull the arrow
  out" with the spear drawn in the player's view: the clone had wound up,
  thrown, and the spear had lodged in the player. Its holds then showed
  the broadsword from the rack (its feet re-armed). No console errors.
  Not seen: the flight on screen, its sidestep from a real wind-up (the
  keys cannot be held from the tools), its shield raised, a draw of a
  stowed weapon, a pull, a pick-up from the floor.
- No feel for the 1.5 s wait or the band in real play.

**Full runs, once, at the end**: `cargo test --workspace` passes (the lib
1052; `a_spawn_brings_a_new_clone_after_a_kill` failed once in the full
run, failed once more alone, then passed three times alone and in its
file's full run: the known flake); `node --test game/client/test/` 1537,
all pass but the corpses timing test, which passed on its own rerun;
`swing-keys.mjs check` passes. No pin moved.

## 9. Throwing the bow (slice 3)

**Status:** approved by the owner 2026-12-06 ("Approve it").

Asked after slice 2's play: throwing is also a quick way to be rid of a
weapon, and the bow could not be thrown.

- **(owner)** **The bow is thrown, and lands as a blow, a weak one**: "it
  should definitely be a blow, but probably a highly ineffectual one, like
  throwing a stick at someone".
- **(owner)** **The arrows stay with you** ("b"): throwing the bow does not
  throw its arrows. You cannot shoot until you hold a bow again. This is a
  step towards the owner's aim that every item, accessory, weapon and
  piece of armour or clothing is a physical thing that has to be paired
  and arranged to be used.
- **(call) The shape.** The bow is end over end, like a sword: one row in
  the `throws` table.
- **(call) Why the blow is weak.** By the plain rule a 598 g bow at its throw
  speed hits about like a sword landing flat, harder than a stick. A bow's
  limbs are long, thin and springy, so most of the blow goes into bending
  them. The `throws` row gets a second fact, the **share of the blow that
  lands** (`blow_pm`): 1000 for everything thrown today, about 150 for the
  bow, so it bruises at most. It is a data row, tuned so a bow to a bare
  head leaves a bruise and never a break.
- **(call) Where the arrows go.** Each body gets its own quiver place
  (`Place::Carried { body, slot }`): when it throws its bow, the arrows in
  the bow's slots move there. When the body next holds a bow, its carried
  arrows fill that bow's empty slots; any that do not fit stay carried.
  Arrows lodged, stuck or on the floor are fetched to the held bow as now,
  or to the body's own quiver when it holds none. R brings every arrow to
  its own bow, as now. A format bump moves the stored arena aside.
- **(call) The clone, 1:1.** It throws its bow by the same code. When it
  changes over inside 5 m (today it stows the bow, Q), it throws the bow at
  you instead, if its stowed weapon is free to draw. Its arrows stay with
  it, and it goes back for the bow when it wants to shoot again (the
  Archer's Gear score already sends it for a bow).
- **Not in this slice:** a quiver as its own item to wear, take off or pick
  up; arrows dropped as loose items. These are the later "physical items"
  work, which goes in the backlog's side list.

## What was built: slice 3

Section 9, server and browser. Format 64 (the throw row's `blow_pm`, the
bow's row, `Place::Carried`); schema 18 as before; 276 knobs as before
(no new knob: the blow's share is a data row).

**What changed**

- **The bow is thrown.** Its `throws` row: end over end. Y and a button
  throw it as anything held: two hands push as two, so it leaves at
  20.6 m/s (the default body). Whatever leads it, it lands as a blow (it
  has no point and no edged head).
- **The blow is weak.** The `throws` row has a second fact, `blow_pm`, the
  share of a thrown thing's blow that lands: 1000 for everything thrown
  before, 200 for the bow (`arms::THROW_BLOWS`). The server multiplies the
  thrown thing's momentum by it.
- **The arrows stay with you.** A new place, `Place::Carried { body, slot
  }`: a body's own arrows with no bow. When a body throws its bow, the
  arrows in its quiver move there in the same write. When the body next
  takes a bow into its hands (any take, swap, pick-up, pull or draw: the
  one place every hold goes through, `bodies::move_item`), its carried
  arrows fill that bow's empty slots in slot order; any that do not fit
  stay carried. A fetched arrow (E by an arrow lying or stuck) goes to the
  bow carried as before, or with no bow to the carried quiver; an arrow
  pulled out of yourself (or out of a fallen body) the same. No bow, no
  draw. R brings every arrow home to its own bow. A clone that dies with
  arrows carried leaves them lying by its corpse. The floor frame's
  `arrows` block names them: `5 <arrow> <body> <slot>`.
- **Y while drawing.** Y and a button while the bow is drawn (an arrow
  nocked) does nothing; let the draw down first (F, or let the button go
  under a quarter). This was already so in the code (`throwInput`); now it
  is written down.
- **E with no bow.** E by an arrow lying offers "take up the arrow (n
  carried, no bow)" and fetches it to the carried quiver.
- **The clone, 1:1.** Where the Archer changed over inside 5 m (Q), it
  now throws its bow at you when its stowed weapon is a weapon it can draw
  after (the Thrower on, the bow throwable): it stands, faces you, lets
  any draw down and says so (`throwBow`); the Thrower winds the bow up by
  the player's own wind-up and throws it at a full wind-up, or, if you come
  within its striking distance + 1.5 m first, at what it has (a quarter at
  least). Then it draws its stowed weapon, as after any throw. Not thrown
  in 2.5 s (`Archer.BOW_THROW_MS`, a constant), it changes over as before.
  The Thrower never picks a bow on its own.
- **Going back for it.** Gear's list of rack items now has a bow lying on
  the floor too (`floor` its floor body): scored by the bow's score, its
  weapon stowed first, taken from the floor (`takeFrom` "floor"). The
  server's refill puts its carried arrows back in.

**The blow, measured** (`a_thrown_bow_lands_a_weak_blow`, full speed,
landing across, broadside)

| What | Momentum | Did |
|---|---|---|
| bow to a bare head | 94 | 7 voxels bruised; nothing crushed, opened or broken |
| bow to the chest | 94 | 54 bruised; nothing else |
| bow to the head, muscled body (√2 faster) | 130 | 7 bruised; nothing else |
| the same bow at share 1000, head | 470 | both eyes crushed |
| a thrown sword landing flat, chest | 486 | 84 bruised (as slice 1) |
| a thrown sword landing flat, head | 486 | eyes and brain crushed |

**Sim numbers** (`DUEL_SIM_BOW=clone node game/client/tools/duel-sim.mjs
40 8`; before is c7ffad4)

| Scenario | Before | After |
|---|---|---|
| still, across | change-over at 15.7 s (out of arrows, fetching near you) | its bow thrown 8 at 16.3 s, 4.9 to 5.0 m, full wind-up; on you: still arm 1, leg 4, torso 3; across leg 2, torso 1, arm 2; broadsword drawn 8 |
| walkin | change-over 1.6 s; you won 2, it 6 | thrown 8 at 2.2 s, 3.5 to 3.8 m (7 full); on you torso 6, head 2; drawn 8; same wins |
| runin | change-over 0.4 s; you reach it 1.1 s | thrown 8 at 0.7 s, 3.6 to 4.5 m, all at part of a wind-up (you came in); you reach it 1.0 to 1.1 s |
| roundin, kitein | change-over 1.6 s | thrown 8 at 2.2 s; round: leg 1, the room 1; kite: stopped by your shield |
| inaway (new: you walk in to 3 m, then keep away at a run) | - | thrown 8 at 2.2 s; it went back for its bow in 2 runs of 8 (10.3, 10.8 s), the carried arrows back in it (18), and loosed 18 more |

A thrown bow never fells you: the sim's wins and "reached" times are as
before but for runin's 0.1 s. In `inaway` the clone mostly chases you at
about 8 m, just inside Gear's 8 m "you keep away" reason, so it goes back
in 2 of 8 runs. `DUEL_SIM_BOW=both`: in 3 runs the clone came inside 5 m
at the end (38 to 40 s) and threw its bow instead of changing over.
`player` and `choose` are the same as before, line for line, and so are
the three `DUEL_SIM_THROW` modes. The default `duel-sim.mjs 40 8` is the
same as on c7ffad4, line for line. In bow duels the sim now runs the
Thrower, weighs the arms, shows a thrown bow on the floor to the feet and
to Gear, and fills a bow taken from the floor from what the clone carries.

**Tests**: server (`throw/tests.rs`): the weak blow (above), a thrown bow's
arrows carried, refilled, the overflow kept, fetched to the carried
quiver, R; an arrow pulled out with no bow carried. Browser: the Archer's
bow throw and its fall-back; Gear back to a bow on the floor; the
Thrower's bow (only when told, at once, early when you come in, the draw
after); the carried arrows read from the floor frame; the bow's flight
(both hands' speed, always a blow); the sim's bow duels.

**Deviations and calls**

- **(call)** `blow_pm` is 200, not about 150: at 150 the bow bruised
  nothing at all; 170 bruises a voxel of the head, 200 a few. Crushing
  does not begin until above 600.
- Two older tests stated the old rule and were changed: the clone with no
  bow fetching (`shot.rs`: it was refused "no bow, no quiver"; now it
  carries the arrow) and pulling an arrow out with no bow (`lodged.rs`: it
  lay at its feet; now it is carried). The shapes test now gives the bow
  its row. The sim test that wanted a walked-in change-over now wants the
  bow thrown. The bow's `blow_pm` lives in a separate table
  (`THROW_BLOWS`) so the `THROWS` rows, and the tests that read them, kept
  their shape.
- **(call)** A fetch with the bow carried but its quiver full is still
  refused; the carried quiver is for a body with no bow. The carried quiver
  has no size limit (there are only twenty arrows).
- **(call)** A clone's carried arrows lie by its corpse when it dies (not
  left on the new clone).
- **(call)** The clone throws its bow early (at what it has) only when you
  come in on it; any other let-down falls back to the change-over after
  2.5 s.
- The browser does not draw a carried quiver: carried arrows are not drawn
  at all this slice. The page knows them (`Bow.carriedBy`) and names the
  count on the E offer.
- The `arms` frame does not carry `blow_pm`: the page has no use for it.

**Not checked**

- In the browser on port 8198, by lines from a second socket only (no
  keys): the player took the bow from the rack (`swap rack 36`), wound up
  and threw it (`thrown 2097152 20601`); the floor frame then listed ten
  `5 … 1 <slot>` lines; a `land` line put it on the floor; `swap floor`
  took it back and its quiver had ten again, nothing carried. Not seen:
  the flight on screen, a thrown bow hitting a body in the page, the
  clone throwing its bow in the page, Y with the real keys, the E offer.
- The owner's mace and morning star "thrown and staying in the hand": not
  found. The server's refusals for a held one-handed weapon in either hand
  are the ones listed in slice 1; the page now says which.

**Full runs, once, at the end**: `cargo test --workspace` passes (the lib
1055, the rest as before); `node --test game/client/test/` 1544, all pass
but the corpses timing test, which passed on its own rerun;
`swing-keys.mjs check` passes. No pin moved.
