# Items slice 3b: the clone reads the armour it faces

Design: `docs/superpowers/specs/2026-11-23-items-as-matter-design.md`, section 7's
clone bullets. Branch `items`, from 2b15ae1.

## What the owner should see

- The player picks plate (light or heavy) in the chooser or the ` menu. A clone with
  a sword goes to its rack, when it has the time, and comes back with the mace (or the
  spear).
- Against mail it prefers a point (the spear, the dagger) or the mace; against cloth or
  a bare body it keeps what it has, as today.
- Against plate with an edged weapon it still holds, it thrusts at the face (light plate's open helmet)
  and the neck (the gorget's seam) first, by its usual aim.
- Changing the player's suit in the ` menu mid-fight is a reason for a rack visit, as a
  new weapon in the player's hand is.
- It does not read damage on the armour.

## The pieces

1. **The wire tells the suit of each piece.** The `armour` line becomes
   `<body> <item> <piece> <suit>` (suit 0..4, `armour::SUITS`, from the piece item's
   weapon name). `net.js` reads three or four numbers. This changes no stored data and
   needs no format bump.
2. **What the clone sees** (`main.js` `playerLook`): `look.suit`, the player's sixteen
   pieces' suits (0: none), from the armour the browser already holds. It is what a
   person sees, so no truth beyond the drawn armour.
3. **The fit rule** (`blade.js`, one place, used by gear, blade and the sim):
   - `Blade.stuffOf(suit, piece)`: none, cloth, mail, plate (and whether it is heavy), as
     the server's `armour::spec`;
   - `Blade.fits(row, variant, stuff, gap)`: whether a blow of that weapon (its head zone)
     gets through. Cloth or none: every blow fits. Mail: a blunt head or a point (the
     spear's head, or any thrust variant). Plate: a blunt head or the spear's point; a
     thrust fits only at a gap (light plate's face, either plate's neck seam).
     This is the clone's reading of section 8's table, not the server's sum.
4. **Gear** (`gear.js`): `score` weighs each trial blow by its fit to the piece over
   the height it is aimed at (an unfit blow counts `clone.unfit_pm` of a fitting one).
   Against plate it also tries the neck's height. A suit seen changed since it last looked (or seen for the first time, if any piece is worn)
   is a reason to go to the rack, as "you changed weapons" is, held for `SEEN_MS`. What it
   takes is still the best score over what it holds by `MARGIN`, if it has the time.
5. **Blade** (`blade.js`): against plate on the chest, with a weapon whose head is not
   blunt, the face (light plate only) and neck are tried first, with its thrusts only;
   if no thrust reaches, the usual order follows.
6. **Knobs** (`tuning.rs`, wired in `main.js`, and in the sim's `KNOBS`):
   - `clone.armour` 1000 (0..1000): 0 is exactly the clone before 3b;
   - `clone.unfit_pm` 200 (0..1000): what an unfit blow is worth in its weapon's score.
7. **The duel simulator**: `simulate({ suit })` dresses the scripted player (the server's
   pieces per suit). A blow that lands on a piece it does not fit is counted `turned`
   (reported to the clone as landed, as the game does). Two new scenarios by the racks,
   `rackplate` (light plate) and `rackheavy` (heavy plate), the player still, facing the
   clone. They are added to the default table; every old row stays as it is. Before and
   after come from `clone.armour` 0 and 1000 on the same scenarios.
8. **Tests**:
   - `net.js` decodes the fourth number;
   - `Blade.fits` and `Blade.stuffOf` against the design's list;
   - Gear picks the mace (or the spear) over the sword against plate, and keeps the sword
     bare;
   - a suit change is a reason to go;
   - Blade aims a thrust at the neck against heavy plate;
   - everything off at `clone.armour` 0;
   - the wire's `armour` line, server side.
9. **Design**: section 18, "What was built: slice 3b".

## Pins

No unarmoured run may move: the sim's old rows, the respawn pins and every fixture.
Every new branch is taken only when a piece is worn and `clone.armour` is on. If a pin
moves, stop and report.

## Checks before the report

`cargo test -p duel`, `node --test game/client/test/`, `swing-keys.mjs check`,
`duel-sim.mjs 40 8` (old rows compared with the 3a run), and the new scenarios before and
after.
