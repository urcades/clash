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
