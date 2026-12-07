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
