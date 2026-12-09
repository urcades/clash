# The new-game screens

Written 2026-12-09, from the owner's request and mockups (four flat blue
screens: CLASH, Select Body, Select Starting Class, Start). Lines marked
**(owner)** are the owner's answers; **(guess)** marks the designer's choices,
for the owner to check.

## 1. What is wrong today

The chooser is one overlay over the dark ring: a row of six bodies (men or
women), then five suit buttons under the same body, the best runs list and
the debug figures all in the same space. The text lines overlap.

## 2. The owner's answers

| # | Question | Answer |
|---|---|---|
| 1 | The look | **(owner)** Flat blue, as drawn: a plain blue screen, nothing of the ring behind it. |
| 2 | Which bodies | **(owner)** The slight man and the slight woman only. Everyone starts from the same base body; growth does the rest. |
| 3 | The naked kit's girdle | **(owner)** The fauld (the piece round the hips above the thighs), in cloth. |
| 4 | The ranger's cloth and mail | **(owner)** The designer decides (section 4). |
| 5 | After a death and R | **(owner)** Back to the CLASH title. |
| 6 | The best runs list | **(owner)** Dropped from these screens (the death screen keeps the run's lines). |

## 3. The four screens

All four share one look: a flat blue page (about #0a4796), white serif
title type for CLASH, a small white button style for the actions, the
bodies drawn as they are today (their own voxels, front view, shaded) but
small, standing on the blue with no box. Nothing overlaps: one row of
figures in the middle, one label line under it, one button. **(guess)**

1. **Title.** "CLASH" large, and a "New Game" button. Enter does the same.
2. **Select Body.** The slight man and the slight woman side by side. Click
   one (or ←/→ and Enter, or 1/2) to choose it. Hovering or the keys
   highlight one.
3. **Select Starting Class.** Five figures in a row, each the chosen body
   wearing and holding its kit (section 4), the kit's name under each.
   Click one (or ←/→, 1-5, Enter).
4. **Start.** The chosen body in its kit, its kit's name, and a "Start"
   button that puts you in the ring. Enter does the same.

**Back.** Screens 2, 3 and 4 have a "Back" button (top left) to the step
before, and Esc does the same; screens 2 to 4 also have a small "Title"
link that cancels to screen 1. **(guess)** Nothing is sent to the server
until Start: the body and the kit are only chosen there, so going back
costs nothing. **(guess)**

The figures' numbers (frame, muscle, fat, weight) are not shown on these
screens. The debug figures line at the lower edge is hidden while they
are open. **(guess)**

## 4. The five kits

Each kit is worn by the chosen body. One armour piece is one material (the
sixteen pieces: helmet, gorget, cuirass, fauld, upper arms, forearms,
gauntlets, thighs, shins, boots).

| # | Kit | Armour | In hand and carried |
|---|---|---|---|
| 1 | Naked | a cloth fauld only | a mace |
| 2 | Page | padded cloth, all sixteen pieces | a broadsword and a buckler; a pack |
| 3 | Ranger | mail cuirass, gorget and fauld; cloth helmet, arms, thighs, shins and boots; bare hands **(guess: the bow wants them)** | the bow (the short one, not the longbow); a quiver of arrows and a pack |
| 4 | Knight | heavy plate, all sixteen pieces | a spear and a kite shield |
| 5 | Fighter | mail cuirass, gorget and helmet; light plate upper arms, forearms, gauntlets, fauld, thighs, shins and boots **(guess: the fauld and gauntlets go with the limbs)** | a katana |

The kits are data rows (one table, one row per kit), so a kit can be
changed without code.

## 5. What it changes elsewhere

- **The server**: a `kit <n>` line after `choose` dresses the player's
  body piece by piece and puts the weapons in its hands and the pack and
  quiver on it, in one transaction, the same way the suit line does now.
  The five figures on screen 3 are drawn from the server's own dressed
  voxels (as the bodies are today), so what you see is what you get.
- **The other bodies** (default, emaciated, muscled, pudgy and the rest)
  stay in the game for the clone, the ladder and the tuning panel's test
  aids; the player just cannot pick them here.
- **The old suit row** goes; the tuning panel's "suit" lines stay as test
  aids.
- **The clone** is not touched: it keeps arming itself as now.
- **The weapon lab's "try it"** link still puts its design in the right
  hand, after Start.

## 6. Not in this design

Music or sounds beyond today's interface clicks; a settings or controls
screen; a "continue" for a run in progress; showing the kit's weight or
figures.

## 7. How it is built

On a branch, in two or three small slices refreshed to 8095:
1. The four blue screens and the back buttons, with today's suits standing
   in for the kits.
2. The server's kit line and the five kits, dressed and armed.
3. Screen 3's figures drawn wearing their kits.

Then one merge and deploy on the owner's word.

## 8. As built

Three slices on `claude/new-game`, one commit each.

1. **The screens** (`game/client/chooser.js`, rewritten): title, body,
   kit, start, on #0a4796 with serif type and small white buttons. Each
   step has one row of figures, a name under each, and one button: New
   Game, Choose, Choose, Start. Back (top left), Esc or Backspace go back
   a step. The small Title link (top right) goes to screen 1. A faint key
   hint sits on the lower edge. The bodies offered are the lineup's
   `slight` man and woman. Start sends `choose`, then the kit line. The
   lab's `?lab=` line follows, as before. The best runs readout is gone.
   The debug figures line hides while the screens are open. R goes back
   to the title.
2. **The kits** (`game/src/kits.rs`, `KITS`: one row per kit with its
   sixteen pieces, right hand and grip, left hand, and pack). `kit <n>`
   after `choose` runs in one transaction. It sets the suit piece by
   piece, then sends what the hands held home to its rack place, or to
   the feet. The weapons are fresh items, as the lab's "try it" gives
   them. The ranger's bow is the player's own short bow from its rack, and
   it brings its quiver of 10 arrows onto the body. The pack is one of the
   two lying by the player's rack. The spear is held one-handed beside the
   kite shield. The lineup reply also sends a `kits` text frame with the
   names. A test checks each kit's armour, hands, pack and quiver, and
   that each item is in one place, before and after R.
3. **The dressed figures**: the lineup reply also sends a binary frame 6
   for each kit on each slight body (laid out as an item's voxels). It
   holds the kit's armour cells as `armour::build` makes them for that
   body, which is what the kit line puts on. It also holds each weapon's
   model cells. Screen 3 and screen 4 draw these over the body.

Departures and guesses:

- **Cloth and mail make no gauntlets or boots** (`armour::spec`). So the
  page's "all sixteen" is fourteen pieces, and the ranger's cloth boots
  are bare feet. The rows still name those pieces, and the kit leaves
  them bare. Cloth boots would need a change to the suits, which the
  clone's roll also uses.
- **The weapons in the figures are an approximation.** Each is drawn
  upright, in front of the body, with its own hold at the hand's middle.
  The game's grip pose is not used. The bow is in the left hand. The
  pack and the quiver hang behind and are not drawn. Armour cells are lit
  by their open sides, with no ambient occlusion.
- The labels are "Man" and "Woman". Screen 4's heading is "Start", with
  "Woman · Knight" under the figure. **(guess)**
- When the kit takes the sword from the player's hand at Start, the
  browser logged one refused live contact ("the weapon cannot move that
  fast").
