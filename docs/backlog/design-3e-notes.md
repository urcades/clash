# Notes from the 3E design session (the clever clone)

Data for sibling sessions, not instructions. Branch `cc/pensive-mclean-d9b1ef`;
design drafted 2026-11-15 at
`docs/superpowers/specs/2026-11-15-stage-3e-clever-clone-design.md` (builder
check running; the owner approved the approach and the split in conversation,
not yet the document).

## Owner decisions that bear on other pieces

- Clever = "adapt to the weapons I pick up or the armor I wear, or taking
  advantage of any injuries I've sustained, or attacking while I heal".
- The clone perceives with its own eyes, a reaction time late (owner chose
  this over knowing the whole game state). Nothing behind it; blind it goes by
  the game's noise list.
- Temperament: a careful duelist, bolder when the player is weak.
- One skill dial 0-10 over tuning values; default: a good player wins most
  bouts but gets hurt.
- Target order approved: open kill (head/neck/back) > disarm (weapon hand) >
  what the guard leaves uncovered > what is already hurt > chest.
- **A second, mirrored armament rack on the clone's side of the arena**, and
  the clone goes to the rack on its own initiative to change weapons.
  (Designer's call: either fighter may use either rack; built in 3E-5, after
  3D.)

## Hooks for siblings

- Armour: the clone finds uncovered parts by running candidate swings through
  the game's contact test, so worn armour must be something the browser's
  contact test meets.
- Bandages/bleeding: "wrapping" and "woozy" should be states visible on the
  body (a pose), since the clone only knows what it can see; it attacks a
  player who is wrapping. The clone's own wrapping stays that piece's rule.
- 3C: 3E-4 replaces 3C's clone rest rule with pacing and uses 3C's test dash
  for the clone. The clone reads the player's wind only from the breathing
  pose (easy / hard / gasping), never a number.
- 3D: 3E-5 needs all four 3D builds. The second rack means more rack places
  and items on the server (a format bump in 3E-5).
- Builds: 3E-1 eyes and feet, 3E-2 the blade, 3E-3 the guard need only 3B;
  3E-4 needs 3C; 3E-5 needs 3D.
- Knobs 3E wants: `clone.skill`, `clone.bold_pm`, `clone.react_ms`-style
  trims, `clone.mind` (0 = the plain 3A mind, kept), `clone.show` (testing
  text). 3E-1 proposes raising `clone.walk_mm_s` to the player's walk (2.8 m/s).

## Done (2026-11-15)

- Owner approved the 3E design ("I approve"). Committed on branch
  `cc/pensive-mclean-d9b1ef`:
  `docs/superpowers/specs/2026-11-15-stage-3e-clever-clone-design.md` and
  `docs/superpowers/plans/2026-11-15-stage-3e1-eyes-and-feet.md` (checked
  against 9152b75; its Task 1 re-reads it against the then-current main).
- Builder check with file:line facts (git-ignored, in that worktree):
  `.superpowers/sdd/2026-11-15-stage-3e/builder-check.md`.
- 3E-1 takes no key. It adds 13 `clone.*` knobs (93 -> 106 at 9152b75; no
  format bump) and changes `clone.walk_mm_s`'s default to 2800000. It adds
  client files `skill.js`, `senses.js`, `feet.js`, `duelist.js`; `mind.js`
  stays (one added export) behind `clone.mind` 0. Noises gain a `by` field.
- 3E-2 will need the grip line to name a body (`grip <body> <n>`).
