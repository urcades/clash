# Fix-ups (project 12): design

Status: approved 2026-12-07 ("I approve"). Building on `fixups`.

## 1. What the owner asked for

"Let's work through 12 in a distinct branch and try to complete everything
we've recorded down as possible fix-ups." The list is `docs/BACKLOG.md`,
section 12. Each item was first checked against today's code and the duel
simulator (2026-12-07); then the owner made the calls in section 3.

## 2. Where each item stands

| # | Item | Found | Here |
|---|---|---|---|
| 1 | Dagger and gloves weak against a mover (across: sword 64 %, dagger 34 %, gloves 37 %; circling: dagger 1.5 a minute, gloves 0) | still true | **left as it is** (owner, C: short reach is meant to be hard against a mover) |
| 2 | The clone always picks the spear (40 of 40 rack trips) | still true | fixed: call 1 |
| 3 | After a shove its blows still land nothing on a held guard (72 shoves met, 0 landed) | still true | fixed: 4.3 |
| 4 | The stomp is a punch; no hand, no stomp | still true | fixed: call 2 |
| 5 | The spear's finishing blow is a low thrust along the floor | still true | fixed: call 3 |
| 6 | A one-handed spear waits over a lying player | still true (sim) | fixed: call 3 and 4.4 |
| 7 | Hits on a lying body report "torso" | fixed by bodies slice 1 | none |
| 8 | The camera ignores the extra sink and the stomp's rise | still true | fixed: 4.5 |
| 9 | Knees, shins and the back cannot be guarded | partly | fixed: call 4 |
| 10 | Wound carryover | the owner has seen it: see 4.6 | fixed: 4.6 |
| 11 | The carried sword in the way of frontal cuts | likely fixed (0 of 14 recorded lines meet it) | measured at long range only; no change unless it shows |
| 12 | Sideways and backward steps draw as forward | still true | fixed: 4.7 |
| 13 | Ribs and skull have no breaks | still true | fixed: call 5 |
| 14 | The clone walks 1.6 m/s, the player 2.8 | still true | fixed: call 6 |
| 15 | A dash in a thrust; mace head weights | parked | decided: call 7 |
| 16 | The master design has no 3E or buckler section | still true | retired: call 8 |

## 3. The owner's calls

1. **The clone's pick varies (A).** It picks at random among the items
   scoring within a margin of the best (`gear.pick_margin_pm`, a knob),
   so the spear no longer wins every time. The random draw is seeded like
   the rest of the clone's mind, so the simulator stays repeatable.
2. **The stomp is the foot's own blow (B).** A foot row of its own: a bare
   foot, or the worn boot's matter (sabaton, greave) when armour is worn.
   Any body with a standing leg may stomp; hands do not matter. The
   stomping leg needs a working foot: a crushed or lost foot stomps weaker
   (by what is left) or not at all. **In armour a stomp is devastating:
   about a charged morning-star blow** (owner). Its numbers are data rows
   and knobs.
3. **The spear's finishing blow drives down (A).** A steep thrust down into
   the lying body from near its feet, like the dagger's plunge with the
   spear's reach. A one-handed spear uses it too, so the clone no longer
   waits over a lying player. Existing swing pins are not re-recorded; the
   new path gets its own keys.
4. **A low guard covers to the knees (A).** The low guard is posed to reach
   the knees; the shins and the back stay open, the real weak spots. The
   clone's model of your guard is made true to that (it aims at what is
   actually open: shins and back always, knees only when the guard is
   high), and the player's view of the clone's guard follows the same rule.
5. **Ribs and skull break (A).** New break rows for the ribs and the skull.
   - Broken ribs cost breath (wind recovers slower, by how many) and add
     pain; a broken rib can be driven into the lung by a later blow there.
   - A cracked skull makes a knockout much easier; a crushed skull reaches
     the brain.
   One rule for both bodies, and for every kind whose row has bone (the
   skeleton's and the automaton's frame break as bone does already where
   their rows say so).
6. **The clone walks at 2.8 m/s (A),** as the player does. The sim's
   numbers move; its main table is re-measured and the new numbers shown to
   the owner, not pinned silently.
7. **Parked questions (A, A).** A dash keeps adding its full speed to a
   thrust. The maces keep about 1.2 kg heads; their drawn heads are made
   smaller or hollow so what is drawn matches the weight.
8. **The master design is retired (A):** a note at the top of
   `docs/superpowers/specs/2026-11-12-voxel-duel-arena-design.md` that it
   covers the early stages, pointing to the project designs for the rest.

## 4. Fixed without a call

- **4.3 After a shove.** A shove that opens the guard is followed at once
  by a quick blow while it is open. The simulator's open window is made the
  server's (`guard.open_ms`, 1050 ms; the sim used 600).
- **4.4 The one-handed spear over a lying body** takes two hands when the
  other hand is free (as it already does by stowing a shield), and the
  simulator gains the `spear-1h` row it lacks.
- **4.5 The camera** reads the crouch's sink and the stomp's rise
  (`playerPose.crouch`), not only `playerLow`.
- **4.6 Damage drawn on a new clone while a charge is held** (the owner, in
  play): "an opponent spawns in where the damage from the previous opponent
  seems to persist ... if I'm holding the 'charge attack' button. Their
  appearance returns to normal when I let go." The server's new body is
  fresh; the page keeps drawing the old one while the charge is held
  (likely a cached look, such as the charge's preview of the struck body,
  not cleared at the spawn). Reproduced by test first, then fixed so a
  spawn clears every cached look of the clone.
- **4.7 Steps by direction.** The standing walk follows the direction of
  travel: sideways steps cross or shuffle, backward steps step back. Both
  bodies. No pinned pose changes for forward walking.
- **Item 11** is measured at 1.35 to 1.6 m (where it was 37 %) with the
  carried and the trailing weapon; fixed only if it shows.

## 5. Not done

- Item 1 by the owner's word. Anything new found while building goes to the
  side list, not into this branch.

## 6. Build

On `fixups`, in slices, each committed and tested on its own; the owner's
play is the test, on 8096 (8095 stays the try-out copy).

1. **Small fixes:** the camera (4.5), the charge-held draw (4.6), the
   clone's varied pick (call 1), the walk speed (call 6, with the sim's new
   table), the master design note (call 8), item 11's measure.
2. **Blows:** the stomp's foot row (call 2), the spear's finishing blow and
   two hands (call 3, 4.4), the follow-up after a shove (4.3), the mace
   heads drawn to their weight (call 7).
3. **Guards:** the low guard to the knees and the clone's true model of
   what is open (call 4).
4. **Breaks:** ribs and skull (call 5).
5. **Steps by direction** (4.7).

Slices 1 to 5 go in one go, played as a whole at the end. Merge to `main`
only on the owner's word.

## What was built: slice 1

On `fixups`, 2026-12-07.

- **4.6, damage drawn on a new clone while a charge is held.** The cause:
  a swing's cut is made at its press, before anything is sent, and holds
  every change to the body it fights until its blade passes or the swing
  ends. The server sends the new clone's voxels as changes (a snapshot
  comes only on connect), so a charge held across a spawn kept them in its
  queue and the page went on drawing the dead one's wounds until it was
  let go. Now, at the spawn, every cut begun before it shows what it held
  and stops holding the clone (`Bout.remade`, called from `cloneReborn`);
  the player's next swing fights the new one as before. Reproduced first
  in `bout.test.mjs` (`a_charge_held_over_a_spawn_holds_nothing_of_the_new_clone`):
  main.js itself is loaded by no test.
- **4.5, the camera.** The first-person eye goes by the drop the body is
  posed with (`playerPose.crouch`, Crouch.posed), so it sinks into a
  finishing blow and rises into a stomp; the crouch and the dash as before.
- **Call 1, the varied pick.** At the rack it picks at random among the
  items scoring within `gear.pick_margin_pm` (a new knob, 200: 0.2 of a
  score) of the best, drawn from its mind's chance (`Math.random` in the
  page, the seeded one in the simulator). It must still beat what it holds
  by the old margin (0.15), so holding a sword the spear is often the only
  item that qualifies. Rack trips in `rackguard` and `rackswap` (5
  loadouts, 8 seeds): 85 picks; 55 had only one item to pick (all spear);
  the other 30 went sledgehammer 8, spear 8, broadsword 7, zweihander 4,
  rapier 3. Before: 71 of 71 spear. The armour test at the rack now reads
  its best pick with the margin at 0 (with it, it may take the spear
  against plate, and lands more).
- **Call 6, the walk.** `clone.walk_mm_s` 2.8 m/s (was 1.6), and the page's
  and the simulator's defaults with it. The clone's footfalls now say
  whether it runs (its walk is over the voice's 2.5 m/s). `Clone.SPEEDS`
  keeps 1.6 standing: it is only the passive clone's backing away and the
  fallback with no walk, and `step_without_a_goal_is_todays` pins it by
  recorded numbers. The simulator's main table, walk 1.6 to 2.8 (both with
  the varied pick; means over the eleven loadouts, 8 seeds, 40 s):

```
scenario        blows/min       land%   firstLand s      dist m
still         20.2->20.3     91->90      4.81->4.71    1.44->1.44 
away          22.5->22.4     97->97      2.92->2.92    1.53->1.57 
walkaway      15.3->15.3     94->96      6.50->6.38    1.74->1.67 
across        21.2->21.3     58->58     12.71->11.63   1.41->1.43 
acrossSlow    20.4->20.4     69->71      7.24->6.63    1.43->1.44 
circling      11.1->13.0     71->72     17.35->17.20   1.58->1.62 
runaway       13.7->14.6     95->96      9.36->8.75    3.61->3.13 
guard         21.7->22.3      0->0          -->-       1.41->1.41 
wallback      16.0->16.3     78->78      6.71->5.80    1.41->1.41 
wallside      16.6->17.1     78->77      4.56->4.57    1.42->1.42 
pinned        20.2->20.4     91->90      4.81->4.71    1.44->1.44 
corner        16.0->16.1     77->78      5.08->4.89    1.41->1.41 
rackguard     17.0->18.3      0->0          -->-       2.95->2.75 
rackswap      14.2->15.9     80->76      7.90->5.70    2.91->2.62 
rackplate     17.1->18.2     85->87     11.88->9.51    2.52->2.26 
rackheavy     15.3->16.7     82->82     16.32->11.27   2.77->2.47 
standswap     20.4->20.5     90->90      4.81->4.71    1.46->1.43 
standstay     21.9->22.0     91->91      4.81->4.71    1.36->1.36 
standlost     20.2->20.3     91->90      4.81->4.71    1.44->1.44 
downed        21.2->21.7     91->90      6.66->6.41    1.39->1.38 
swing         18.8->18.9     95->95      5.53->5.06    1.53->1.54 
```

  No simulator baseline is pinned as a fixture; its tests pass.
- **Call 8.** The master design says at its top that it covers the early
  stages and points to the project designs and the backlog.
- **Item 11, measured, no change.** `record-clip-lines.mjs` makes the
  player's lines from 1.35 to 1.6 m in front of the clone (sword and mace,
  light and heavy, each variant a movement key gives), its sword carried
  still or trailing a turn (0.3 rad either side, 0.2 down: a guess); the
  ignored Rust measure takes them (`CARRIED_LINES`). 190 of 288 meet the
  carried sword (66 %; still 75 %, trailing left 77 %, right 46 %; by
  distance 71-75 % at 1.35-1.45 m, 54-62 % at 1.5-1.6 m). Every one goes
  through. 181 of them would have missed the body anyway; the other 9
  (all at 1.35-1.4 m) carve as much as at a clone holding nothing. So it
  shows as near-misses that ring and knock its sword, not as weaker cuts.
  The four ways out written in 2026-11-12 (another carried pose, carried
  weapons not solid, `clash.carried_pm` 0, or accept it) are the owner's.

### Not done in 1

- Item 11's fix: waits for the owner's choice among those ways.
- The page was loaded once (8099): it comes up with no console errors.
  Not played: the charge held over a spawn, the eye in a finishing blow
  or a stomp, the walk's look and sound at 2.8 m/s, a rack trip's pick.

## What was built: slice 2

On `fixups`, 2026-12-07.

- **Call 2, the stomp is the foot's own blow** (`game/src/stomp.rs`). The
  page's `stomp` (the fists' finisher, thrown crouched at a body on the
  floor) is judged by the foot that comes down: a row of its own (`FEET`),
  the bare foot by the body's kind (a new `foot` on each kind row: flesh
  for men, orcs and the undead, `foot-bone` for the skeleton, `foot-frame`
  for the automaton), or the plate boot worn on that foot (`sabaton`,
  `sabaton-heavy` for heavy plate's two layers, `sabaton-iron` for the
  works plate). The light stomp is the left foot, the heavy the right.
  - Any body with a standing leg may stomp, whatever its hands hold or
    have lost: the leg it stands on must stand, the stomping foot must
    work, and it stomps by what is left of the foot (its bone and muscle
    still whole over what it was made with). Its timing stays the fist's
    or glove's row; its force is the foot row's × `stomp.force_pm` (a new
    knob, 1000).
  - The measure (`strike`'s `a_plate_stomp_lands_about_like_a_charged_morning_star`),
    a fully charged heavy into the lying clone, four places: the heavy
    plate stomp brings 2000 against the charged morning star's 1950; it
    breaks to the same level at each place; it crushes and removes 366
    voxels against the star's 472 (the star's spikes tear more). A bare
    stomp is far lighter (`a_plate_stomp_is_far_harder_than_a_bare_one`).
- **Call 3, the spear's finishing blow drives down.** The crouched finisher
  is a new path family, `drive`; the old low thrust along the floor (8°)
  is kept but unused.
  - In two hands the shaft is pitched 20° down, the rear palm from the
    hip, the waist leaning in. Steeper was tried: at 30° the rear palm must
    start by the head, the arm misses the line by 0.15 m and the lead hand
    lets go. Sunk the finishing drop, the point goes 0.17 m under the floor
    1.8 m ahead: through what lies there.
  - In one hand it is 41° down, ending 0.14 m above the floor.
  - Neither is turned by the aim (`aim: 0`: it goes for the floor ahead;
    aimed down, the one-handed arm ran out of reach at its end).
  - Found by two new `swing-keys.mjs` commands (`spear-drive`,
    `spear-drive-refs`); `check` passes; no pinned key re-recorded.
- **4.4, the one-handed spear over a lying body** takes two hands when the
  other hand is free (`grip 2 2`), and one again once the player is up.
  The simulator gains the `spear-1h` loadout. The `downed` row (40 s, 8
  seeds), before and after:

```
loadout     blows/min   land%   first landed s
spear       27.4->24.2  86->90   3.53->3.50
spear-1h    16.9->21.6  69->76  13.62->3.50
```

  The one-handed spear's own wait is not explained: with the drive but
  without the two hands its row is the same as before (16.9, 69 %, first
  blow at 10.6 s). With 4.4 it fights as the two-handed spear does.
- **4.3, after a shove.** A shove that knocks the guard open (seen within
  `gear.follow_ms`, a new knob, 400 ms, of the shove ending) is followed at
  once by the weapon hand's light, uncharged; the shield is not stowed for
  two hands while that blow is to come. The simulator's open window is the
  server's `guard.open_ms` (1050 ms, was 600), counted from the shove's
  touch, and a blow's guard is judged where it meets, not at the swing's
  end. The `guard` row: sword+round 0 % landed to 24 %, sword+buckler 0 %
  to 22 % (every follow-up blow landed in a check run: 5 of 5, 6 of 6). The
  loadouts without a shield do not shove and still land 0 %.
- **Call 7, the mace heads.** The weights stay (1.17 and 1.23 kg, the parts
  list); the drawn heads are made smaller, their outer faces at the head
  zone's half thickness from the centre line (they were a voxel past it),
  the core the haft's own two columns. Drawn as solid iron:

```
             head voxels   drawn iron
mace          150 -> 60    9.2 -> 3.7 kg
morning star  169 -> 89   10.4 -> 5.5 kg
```

  At 20 mm a voxel of iron is 62 g, so no head that still reads as a head
  matches 1.2 kg (19 voxels); this is the least that does. The model file
  (`game/models/items.txt`) has the two models written again from the
  drawn ones (export-models' `modelOf`); the weapons test's head shape and
  model sizes follow (220 to 130 cells, 253 to 173). Zones, contact, the
  clash's solids and the weight are the rows' and do not move. An arena
  stored before keeps its items' old voxels until they are made again (R).

### Not done in 2

- Not played. The page was not loaded in this slice.
- The stomp's look (the heel's path) is as before; only its judging is
  the foot's.
- The one-handed spear's wait over a lying player without two hands (see
  4.4). The page and the simulator give the gear's reach and blade the
  spear's two-handed row for a spear held in one hand (a warning,
  `Attack.wield`); it was so before.

## What was built: slice 3

On `fixups`, 2026-12-07.

- **Call 4, the clone's model of your guard is made true.** It was a
  height band per level (low 0.58-1.10 m, mid 0.9-1.55, high 1.19-1.94),
  front only, the same for every weapon. Now `Blade.COVER` says, for each
  guard family (one-handed blade, the blade's left-hand keys, two hands,
  spear in two hands and in one, dagger, fists) and each shield (round,
  kite, buckler), at five look levels, and for each class of the clone's
  blow (cut: the slash down from high on your left; sweep and backhand:
  level cuts from either side; thrust), the aim heights where the blow
  meets the guarding item before flesh. It is measured, not guessed:
  `tools/guard-cover.mjs` throws the clone's broadsword (light, at its
  stand-off) through the posed guard with the browser's own contact code,
  the same scene the server's guard examples were recorded from.
  `test/guard-cover.test.mjs` measures the blade's and the round shield's
  rows again.
  - What the measure says (one-handed blade): the **low guard already
    turns the cut all the way down to the shins** (0.1-0.95 m: the blade
    stands out high on the left, where the cut comes in), but not a level
    cut or a thrust there (the sweep only at 1.0-1.35 m). Mid turns the cut
    at 1.2-1.55 m; high at 1.45 m and up. No weapon guard turns a thrust
    (only the shields and the spear's shaft). The round shield held low
    turns every standing blow from the shins to about 1.05 m; the kite
    turns nearly everything at every level (a gap for the sweep at about
    1.35 m).
  - The clone sees your guard's family and shield (`Bout.handsOf` gains
    `family`, `plate`) and its exact level. At an open target it throws
    only blows the guard does not turn there; a target no blow gets past
    counts as guarded and comes after the open ones (the owner's order
    otherwise unchanged).
  - Nothing is guarded from behind; the back is always open.
  - Rank 3 ("what the guard leaves") now lists the head, thighs, knees and
    a new shin target (`right-shin`), each when some blow gets past.
  - The disarm is aimed where the guard really holds your weapon hand
    (measured; a sword's mid guard holds it before the belly, about 1.03
    m, near the middle). It is no longer always "open": behind a raised
    shield it is guarded.
- **The simulator** judges a guard the same way, at the height the blow
  was aimed. It gains rows `guardlow`, `guardhigh` (the player's sword
  guard low and high) and `guardkite` (sword plus a kite shield, mid);
  `rackguard` now stands behind a kite shield (a guard the clone cannot get
  through, which the sword's mid guard was wrongly taken to be). It counts
  what each blow was aimed at and where landed blows met the body. The
  shove test runs on `guardkite`. Slice 2's quick blow after a shove still
  works behind the kite (40 s, 8 seeds): round 29 shoves, 29 follow-ups,
  28 landed; buckler 25 shoves met, 25 follow-ups, 25 landed.

Before and after (40 s, 8 seeds, mean over the twelve loadouts; land% is
landed over judged blows):

```
scenario     blows/min     land%    aimed at (after, all loadouts)
guard        22.3->20.3     4->100   weapon hand 1001, forearm 300
guardhigh       -->20.4      -->95   weapon hand 1005, forearm 298
guardlow        -->20.4      -->79   neck 1003, head 306 (unchanged)
guardkite       -->21.7      -->18   forearm 726, hand 552, shoves 111
rackguard    19.0->19.5     2->15   (now behind a kite)
```

  Every other row of the main table is unchanged. Under the sword's mid
  and high guards the clone now goes at the hand and forearm in front of
  the belly, which the guard leaves open to the cut. In the contact code
  those cuts land on the guarding left arm or the weapon hand. Before,
  the old band judged them as guarded and it landed almost nothing. It
  still rarely aims at the shins or knees, because the order tries the
  disarm first and it is open. Those come up when the hand is covered
  (a shield) or the player holds nothing. "Landed" in the simulator is
  judged by the same table the clone reads, so it shows what the measure
  says, not what the server would say.
- No knob added (still 430). No pinned fixture, swing key or guard pose
  changed.

### Not done in 3

- **The low guard posed down to the knee: stopped, needs the owner's
  word.** The guard poses at the three levels are pinned:
  `test/fixtures/guard-lines.json` (and its fresh-recording test) records
  the clone's blows into the sword, mace, two-handed, dagger, spear and
  gloves guards at level -1, so any new `GUARDS.*.low` key changes the
  pin. A point-down low blade guard is feasible: a probe with the grip
  low on the left and the blade pointing down and forward reaches 0.33-0.40
  m. It was not searched against guard-pose.test's figures nor committed.
  The measure above also shows the low guard already turns the cut to the
  shins; it is the level cut and the thrust that pass under it. The
  shields cannot go lower standing (ruling S7).
- The design's "knees only when the guard is high" is not what the
  measure gives. It goes by the blow: a low blade guard covers knees and
  shins against the cut, not the sweep.
- Not measured: crouched blows (the clone crouches for low targets), aims
  off the middle line, weapons other than the broadsword as the striker,
  and the shield pair. The table is read at the nearest of five levels.
- The page was loaded once (8099) with no console errors, and
  `Blade.COVER` is present. Not played.

## What was built: slice 4

On `fixups`, 2026-12-07.

- **Call 5, ribs and the skull break.** Both are rows of the same
  `breaks` table the limbs use (`game/src/breaks.rs`), derived from the
  voxels by one rule for every body and kind, from that body's own spawn
  fill (so the skeleton's and the automaton's bone count where it is
  bone).
  - **A rib** is one row of the torso's banded rib cage on one side, off
    the midline (`sculpt::rib`): six a side, seven to ten bone cells each,
    numbered top down (the right side from 16). A rib is one voxel thick,
    so it is broken (level 2) once any of its bone is crushed or gone.
  - **The skull** is the head's bone round the brain (`sculpt::skull`, 107
    cells; not the jaw). It is cracked (level 1) at
    `break.skull_crack_pm` of it crushed or gone (40: 5 cells) and crushed
    (level 2) at `break.skull_crush_pm` (300: 33 cells).
  - Neither stops its part (`part_works` passes over them: SCHEMA_VERSION
    26), neither hangs on the page, neither is carried to a loose piece.
    No stored row changed shape: FORMAT_VERSION stays 77.
- **What they do** (all in the strike, one transaction):
  - Broken ribs cost breath: the page's wind returns slower by
    `wind.rib_pm` (8 %) for each, never below `wind.ribs_floor_pm` (40 %)
    of its rate (`Wind.setRibs`, both fighters, from the `breaks` frame).
  - They hurt: each rib newly broken adds `pain.rib` (150), and each broken
    rib keeps `pain.rib_ache` (60) of ache under the pain. The skull
    hurts as a limb's bone does (`pain.break` a level; crushed is
    serious).
  - A later blow at broken ribs (any effect on the torso within two cells
    of one) drives them into the lung: `break.rib_lung` (3) intact lung
    voxels in all, nearest those ribs, crushed as a blunt blow crushes.
    Not in a body that does not breathe (its kind row).
  - With the skull cracked before the blow, the knock-out line is
    `down.ko_cracked_pm` (400) of `down.ko`: 4 voxels instead of 10.
  - A blow that leaves the skull crushed, where it crushed or took some of
    it, drives it into the brain: `break.skull_brain` (6) brain voxels,
    dented as a blunt blow's (so they knock out but do not kill by
    themselves; 6 crushed by a blade would, under `BRAIN_ALIVE_PM`).
  - What is driven in is not counted in the strike's reply (`removed`,
    `crushed`): those pinned replies are unchanged.
- **Told as a limb's break is.** Your log: "A rib snaps. It hurts to
  breathe." (joined: "Two ribs snap. ..."), "Something cracks in your
  skull.", "Your skull caves in." The clone's: "Its ribs crack.", "Its
  skull caves in." (a crack in its skull is not seen; a machine's chest or
  head buckles; a skeleton's bone splinters). The report: "broke a rib",
  "broke two ribs" (the harm's broke field holds the count), "cracked the
  skull", "crushed the skull". The TAB doll: "two ribs broken", "skull
  cracked".
- **Nine knobs**, 430 to 439.
- **What it takes** (the ignored `strike` measure `cage_measure`: the
  test harness's own swing at a rib at the front and at the side, and at
  the skull's side and top, the same blow up to eight times, at the
  harness's fixed swing speeds; light uncharged, heavy fully charged):
  - Light blows: no mace, morning star, sledgehammer, spear or fist broke
    a rib or crushed skull bone in eight. Edges nick: the sword broke a
    rib at its fifth light cut at the front, the axe at its second or
    third, the dagger at its third; the zweihander cracked the skull at
    its second light cut.
  - Heavy, fully charged: the fist breaks three ribs at once and cracks
    the skull (29-31 of 107 cells: knocked out; a second crushes it, 35).
    Mace, morning star, sledgehammer: three to six ribs at once, and the
    skull crushed and the blow killing (53-95 cells). The axe cracks the
    skull (8); the dagger cracks or crushes it (15-53); the swords crush
    it and kill. The spear's sweep (not its thrust) met nothing here.

### Not done in 4

- Not played. The page was loaded once (8099): no console errors, `Wind.setRibs` present, a rib's row not hung. No rib or skull broken in the page.
- The measures are the harness's fixed swings, not the page's real speeds,
  and none was made with armour on, on the clone's blows at the player,
  or with the stomp. The numbers above are guesses to play with: the
  thresholds and what is driven in are knobs.
- The duel simulator knows nothing of ribs or the skull (it never did of
  breaks); the clone's mind does not read its own broken ribs beyond the
  slower wind.
- A rib's wind cost and ache last the life: nothing mends a bone yet.

## What was built: slice 5

On `fixups`, 2026-12-07.

- **4.7, steps by direction.** The walker (`game/client/motion.js`, one
  for both bodies) now steps along the travel (`s.travel`, the body
  frame), not always along the front. The player's travel comes from its
  velocity, the clone's from its move, as before; nothing else changed in
  `main.js` or `clone.js`.
  - **Back:** a step back. The foot lands behind its rest place and the
    ground carries it forward under the body. The steps are a fifth
    shorter (`BACK_STRIDE` 0.8). The foot lands on the toes and leaves on
    the heel (its own pitch keys, `PITCH_BACK`, gentler than the forward
    walk's). The chest leans a little back instead of forward.
  - **Sideways, walking:** a shuffle. The steps are shorter and quicker
    (a cycle of at most `SIDE_CYCLE` 0.5 m), and the feet are flat and set
    wider apart. The trailing foot closes in toward the leading one and
    never crosses it: the ankles stay at least about 0.11 m apart across.
    The arms swing less (`SIDE_ARMS`).
  - **Sideways, running:** a gallop. The trailing foot lands a fifth of a
    cycle before the leading one (`GALLOP_PHASE`), so the two do not meet
    in the air, and the cycle can be longer (`GALLOP_CYCLE` 1.0 m).
  - **Between:** a blend. Diagonal steps go along the diagonal.
  - **Turning:** the steps' direction follows the travel at `TURN_RATE`
    (10 a second) along a straight line, not round the circle. A reversal
    (ahead to back, left to right) passes through short steps in place
    and never through a sideways step. A standing foot is carried by the
    travel itself, so it holds on the floor however fast the travel
    turns. A standing foot lifts early when the body steps away from
    where it was put down: when it is about to over-reach (now even with
    the other foot up, off straight ahead), when it is carried in toward
    the midline past its step's own reach (`IN_MOST` 0.1 m at most), or
    when it comes within `CROSS_GAP` (0.09 m) across of the other,
    swinging foot.
  - **Dashing:** the legs keep stepping straight ahead, as before, under
    the dash's own lean.
- **Straight ahead, unchanged.** Every new term is exactly zero or one
  for the travel [0, 1]. A 3000-frame forward run (speeds 0 to 8 m/s,
  four frame rates, a dash) poses byte-identical to the last commit's.
  No pinned fixture moved, and the swing-key pins pass.
- **Footfalls follow the new steps.** The sound and the soles' paint count
  the walker's landings (`lands`), and a shuffle lands more often. At
  2.8 m/s sideways that is about 5 landings a foot a second, against 2
  straight ahead.
- **Measured** (`gait.test.mjs`, three new tests; 120 frames a second):
  - Walking steadily left, right, back, ahead-left and back-right at 0.5,
    1.4, 2.8, 5 and 8 m/s: the planted soles drift at most 35 mm
    (diagonals; sideways and back at most 18 mm; straight ahead already
    drifts up to 15). No sole goes more than 2.2 mm into the floor. The
    ankles are never nearer than 107 mm across while side by side.
  - The player's own movement (`Move`), walking and running at 60 and 144
    frames a second, through ahead, left, right, back, the diagonals and
    stops: a standing sole drifts at most 37 mm walking and 29 mm running.
    No sole goes more than 3.3 mm into the floor. Walking, no leg joint
    turns faster than 14° per 1/120 s, against 14° straight ahead.
- **No knobs.** The new numbers are constants in `motion.js`, beside the
  gait's own (`STANCE_MAX`, the pitch keys), which were never knobs
  either.

### Not done in 5

- Not played with the real keys. The page was loaded once on 8099 (third
  person, the player only). Strafing left and backing up showed the
  shuffle and the step back, with no console errors. Screenshots were
  taken. The clone was not seen stepping across in a fight; it uses the
  same walker and the same travel as before.
- Running across is quick: the gallop's cycle of at most 1 m gives up to
  about 8 landings a foot a second at 8 m/s, and the legs then turn up to
  about 35° per 1/120 s (straight ahead, 14°). A real body cannot run
  sideways at 8 m/s. If it looks frantic, the fix is a longer
  `GALLOP_CYCLE` or a cap on the speed across. The speed cap would be a
  movement change, so it was not made here.
- Feet still turn with the body when it turns on the spot or turns while
  walking: they are planted in the body's frame, as before. Only the
  direction of travel is new.
- The hips do not turn toward the travel. The pelvis stays square to the
  facing, and only the chest's counter-turn and the arms' swing are
  scaled down across.
- Hard turns at full run still show short slides of a few centimetres
  as a foot lands. The new turning test bounds them at 5 cm.

### What is left after project 12

- The owner's play of the whole branch (slices 1 to 5) on 8096, then the
  word to merge.
- Item 1 stays out by the owner's word. Whatever turns up in play goes to
  the backlog's side list.

## The owner's later calls

- **Item 11 (A, 2026-12-07):** at 1.35 to 1.6 m two thirds of cuts meet the
  clone's carried sword, but nearly all would have missed the body and the
  rest carve as deep. Accepted: a near-miss that rings off its carried sword
  is fair. No change.
- **`Clone.SPEEDS[0]`** (the passive clone's backing away, and the fallback
  walk; `Down.speeds` too) is 2.8 m/s (owner: "Yes, 2.8").
  `step_without_a_goal_is_todays` was re-recorded on that word, and the
  backing-away test's stop allows 0.7 m past the range (0.4 at 1.6 m/s).
