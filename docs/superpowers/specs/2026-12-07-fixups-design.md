# Fix-ups (project 12): design

Status: drafted 2026-12-07 for the owner's approval. Branch `fixups`.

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
