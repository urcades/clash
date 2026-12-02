# The armour stand (6d)

**Status:** approved by the owner 2026-12-02 ("Approve it").

Project 6 in `docs/BACKLOG.md`, part 6d. It builds on the items design
(`2026-11-23-items-as-matter-design.md`, sections 16 to 19: the five suits,
the sixteen pieces, armour in the fight, the clone reading armour). Where
this document is silent, that one stands.

Lines marked **(owner)** are the owner's answers. Lines marked **(guess)** are
the designer's, for the owner to check. Everything else is left to the
builder.

## 1. What the owner asked for

- **(owner)** The pieces come from **a stand in the arena**.
- **(owner)** They are taken **piece by piece**, not as a whole suit.
- **(owner)** Putting a piece on is **instant**: taking it from the stand puts
  it on, as taking a weapon from the rack puts it in a hand. Walking to the
  stand is the only cost.
- **(owner)** A piece comes off in a fight **only when it is destroyed** (its
  voxels cut or smashed away, as now). Nothing is knocked loose, "for now".
- **(owner)** The stand holds **two of everything**: a set for each body, so
  neither can deny the other.
- **(owner)** **The clone uses the stand**: it dresses at the start, choosing
  pieces by how it reads your weapon, and goes back mid-fight when it has the
  time, as it judges the weapon rack.
- **(owner)** **The menu's suit picker stays in the menu**: you can start
  already dressed, or use the stand.

## 2. Goals and non-goals

Goals
- Each body has its own stand holding every piece of the four suits.
- Either body takes a piece by standing at it and holding E. The piece goes on
  at once, and the piece it replaces goes back to the stand.
- The clone dresses at its stand and comes back to it.

Non-goals
- Pieces knocked loose, cut straps, pieces on the floor, picking pieces up
  (on the side list).
- Time to put a piece on.
- Repair. A damaged piece stays damaged until the stand is refilled.
- Taking from the other body's stand.

## 3. What the stand holds

- **Two stands, one for each body** **(owner: two of everything)**. Each holds
  every piece of cloth, mail, light plate and heavy plate that the suit has:
  - plate has all ten kinds: helmet, gorget, cuirass, fauld, upper arms,
    forearms, gauntlets, thighs, shins and boots;
  - mail and cloth have eight, with no gauntlets or boots. Mail's legs are its
    cloth hose.

  That makes 36 kinds per body.
- **Pairs go together** **(guess)**. Left and right are taken as one: both
  upper arms, both gauntlets, and so on. "Piece by piece" then means kind by
  kind, as the clone's roll already counts them.
- **Built for its body.** A stand's pieces are made from its own body's
  voxels, as worn armour is now. Each suit is built whole and its pieces are
  hung on the stand, so seams and rims look as they do on a whole suit. A
  mixed outfit shows each piece's seams as its own suit would have them.
- **Refilled** **(guess)**. The player's stand is refilled whenever the player
  is written fresh (R, the chooser, a body reshaped from the menu). The
  clone's stand is refilled whenever the clone is (its respawn, R, a reshape).
  A refill makes every piece new and puts every piece back, including what
  was worn. Between refills a piece put back keeps its damage, and a destroyed
  piece is gone.

## 4. Where it stands and how it looks

- **(guess)** Each body's stand is four plain mannequins, one per suit, wearing
  that suit, along a side wall of its own half: the player's on the −x wall
  near the player's spawn, the clone's mirrored on the +x wall. Each mannequin
  is a dark post with a head and shoulders. The pieces hang on it where they
  would sit on the body, so a full mannequin looks like the suit standing
  empty.
- An empty place on a mannequin is simply bare. You can see at a glance what
  each body has taken.

## 5. Taking and putting back

- **Hold E at a mannequin** (within the rack's reach, facing it) takes the
  piece you are aiming at.
  - **(guess, the open point)** The rack aims by where you stand and face,
    horizontally, so it cannot tell pieces one above another apart. The guess
    is that, at a mannequin, the camera's look up or down picks the piece from
    head to feet, and the aimed piece is lit while you are in reach. In the
    overhead camera, where you cannot look up or down, each hold takes the
    next piece down from the top that you do not already wear from that suit.
- **It goes on at once.** If you already wear a piece of that kind, that piece
  goes back to its own place on your stand in the same moment, damage and
  all. This works like the rack's swap.
- **Taking off.** Hold E at a piece you are wearing, at its empty place on
  your stand, and it goes back.
- **The menu.** The menu's suit buttons and the chooser's suit step dress the
  body from its stand. The stand is refilled first, then the pieces of that
  suit are taken from it. "Start already dressed" and "use the stand" are then
  the same pieces, and the stand shows what was taken.
- **Hands** are not needed and nothing held is given up. The burden is as now,
  by what is worn.
- **The clone's respawn roll goes** **(guess)**. A new clone starts bare and
  dresses at its stand. The menu can still dress it.

## 6. The clone at the stand

- **At the start** **(owner)** the clone walks to its stand before it engages
  and takes its pieces, kind by kind, choosing by your weapon.
  - **(guess, the rule)** For each kind, it takes the lightest suit that your
    weapon's head would not get through there, as it reads it (`Blade.through`,
    the same rule its weapon choice uses). If none stops it, it takes the
    lightest that helps at all, or none.
    - Against a sword that is mostly mail, since mail turns a cut.
    - Against a mace it is plate, since mail passes a blunt blow.
    - Against your spear it is plate, unless your body is strong enough for
      your spear to go through plate.
  - **(guess, the weight)** Heavy plate is taken only where light plate would
    not stop you, since its weight slows the clone.
- **Mid-fight** **(owner)** it goes back when it has the time, judged as it
  judges the rack: you are far off or hurt. Its reasons to go are your weapon
  changing, or a piece it relies on being destroyed.
- It can never take your pieces, and you can never take its pieces.
- **A knob**, `clone.stand` (1000). At 0 the clone ignores the stand and
  spawns with its rolled suit, as before 6d.

## 7. Build, in playable slices

1. **The stands and the player.** Both stands are drawn and filled. The player
   takes, swaps and puts back pieces with E. The menu and the chooser dress
   from the stand. The clone's roll still dresses the clone in this slice.
2. **The clone dresses at the start.** The clone spawns bare and dresses at
   its stand by the rule in section 6. The duel simulator gets a stand.
3. **The clone goes back mid-fight**, and the simulator's numbers are measured
   before and after.

## 8. Constraints

- One rule for both bodies: one take, swap and put-back on the server, used
  by the player's E and by the clone.
- One transaction for each take.
- A new `Place` for a piece on a stand moves the format on. The stored arena
  is moved aside.
- No pinned fixture is re-recorded without the owner's word. The clone's roll
  test changes only if the roll itself is removed, and at `clone.stand` 0 it
  stays.

## 9. Done means

The owner can walk to the stand, put on a plate helmet, mail and cloth hose
one piece at a time, and swap the mail for plate. The owner can watch the
clone dress for the weapon they hold, and come back to replace a destroyed
piece.

## 10. Side list (set aside)

- Pieces knocked loose by a heavy blow or a cut strap, lying on the floor,
  picked up by either body. **(owner)** "only when destroyed is fine for now".
- Time to strap a piece on, with hands busy, interrupted by a blow.
- A stand that refills on its own, or never empties.
- Taking from the other body's stand to deny it.
