# Items as matter, slice 3a: armour (plan)

Design: `docs/superpowers/specs/2026-11-23-items-as-matter-design.md`
sections 7 and 16 (the look and the five suits, from the owner's mock-up
review), on 2026-11-15 section 4 (how a blow meets armour). Reference for
pieces, seams, rims, gaps and details: `docs/superpowers/mockups/2026-11-25-armour/`
(`mockup.diff`, throwaway client code, and its four sheets).

**(owner)** "let's move ahead with these designs, we can refine once we've
seen them in action. I'd like to be able to select an armor configuration
during/after body selection, and have npcs randomly get equipped with
various combinations of armor."

## The split

Slice 3a is two slices, each played before the next:
- **3a-1, worn and drawn** (this plan's build): the suits are items on the
  server, worn in a place of their own, built per body from its own voxels,
  drawn by the browser from the server's item voxels; chosen after a body in
  the chooser, set in the ` menu, rolled piece by piece for the clone, fresh
  at R, kept by a corpse. **No effect on blows**: a strike does not read
  armour, so every pin holds by construction.
- **3a-2, armour in the fight** (planned after the owner has seen 3a-1): the
  sweep through worn pieces, scuffs, dents, holes, turned edges as blunt
  trauma, wear on weapons from armour, the burden, wraps under armour,
  drops from holes. Strike time on an armoured body is measured there (in
  3a-1 a strike reads nothing new).

## 3a-1

**Suits and pieces** (`game/src/armour.rs`). Five suits: none, padded cloth,
mail, light plate, heavy plate. Sixteen pieces by body part: helmet (head),
gorget (neck), cuirass (torso), fauld (hips), upper arm, forearm, gauntlet
(hand and fingers), thigh and shin (a leg split at the knee), boot (foot);
left and right. Per suit, as the mock-up: plate covers every piece (light
one 20 mm layer outside the skin, heavy two; heavy's helmet closed save a
dark eye slit, light's open-faced); mail is a hauberk and coif (helmet,
gorget, cuirass, fauld, arms) over cloth hose (thighs, shins), in place of
the skin; cloth is a gambeson, hood and hose, in place of the skin; cloth
and mail leave hands and feet bare.

**Built per body from its own voxels**: from the body's fills for its build
(what its voxels are at spawn), each part in its own frame, joined through
the parts' rest-pose origins (the anatomy's pivots, in voxels) as the
browser's `Voxels.origins` joins them. In place of the skin: the body's
surface voxels of a covered part. Outside: shells one or two cells out
from the surface, torso first (the mock-up's order). Then the plate gaps
(armpits, inner elbows at the front, backs of the knees), the shaped
details in brighter steel (a ridge down the breastplate, the helmet's brow
ridge, knee cops at the front, elbow cops at the back), and the colours:
seams dark where two pieces meet, rims in a trim colour (plate brass, mail
leather, cloth red) where a piece ends over bare skin, judged on the skin
under each armour voxel; mail and cloth with their alternate weave
colours. Integer arithmetic only; the mock-up's fractions as per mille.

**Items**: each piece worn is an item (weapon name the suit's: `cloth`,
`mail`, `light-plate`, `heavy-plate`) in a new place `Place::Armour { body,
piece }`; its voxels are `item_voxels` rows, each now carrying the body
`part` it sits on (0 for a weapon's). Materials: `cloth` and `mail` join the
item materials (plate is steel). Format 55.

**Which suit**: a new table `suits`, body → the suit of each of its sixteen
pieces. Dressed (its armour items rebuilt from its fills) whenever its body
is written: the player's choice of a body, `R`, the clone's respawn; and
when its suit is set.
- The chooser: after a body is picked, a row of the five suits, picked by
  clicking or the chooser's own arrows and Enter (no game keys); the player's
  last suit is picked to start. A `suit <body> <0..4>` line.
- The ` menu: either body's suit (`suit 1 n`, `suit 2 n`).
- `R`: the player keeps its last suit, dressed fresh; the clone has none.
- The clone's respawn: rolled piece kind by piece kind from its own draw (the
  spawn seed with a constant, as its body is), each kind none or one of the
  suits' pieces (left and right alike: **guess**, for the owner to judge in
  play); a suit with no such piece (mail's gauntlets) gives none.
- A corpse keeps its armour: the dead clone's armour items move with it to
  the corpse body.

**The wire**: frame 5 records gain the part (15 bytes); a new `armour` text
frame, `<body> <item> <piece>` per worn piece, sent with `floor` to a
browser that asked for items.

**The browser**: for each drawn body (player, clone, a corpse), its worn
pieces' voxels: those on a cell the body has are drawn by recolouring that
voxel (in place of the skin), the rest as a body of their own posed with
the same bones (the shell), only where the body still has a voxel of that
part within two cells (a shell never floats over a cut-off limb). The first
person view hides the helmet with the head.

## Checks

Focused: `armour` (pieces, layers, gaps, seams, rims, details on the default
body; every body builds; the roll is the draw's), `items`, `wire`, `respawn`,
`build`, `bodies` reset; client `armour`, `net`, `chooser`, `panel`, parse.
Then the full suites (every pin must hold: no strike reads armour), swing
keys, duel-sim. Screenshots from a scratch server.

## Steps (commits)

1. This plan.
2. Suits, pieces and the builder (pure), with tests.
3. Items in the worn place, the `suits` table, dressing at choose, R,
   respawn and the menu; the corpse keeps its armour; format 55.
4. The wire: the part in frame 5, the `armour` frame, the `suit` line.
5. The browser: drawing, the chooser's suits, the ` menu.
6. Suites, screenshots, report.
