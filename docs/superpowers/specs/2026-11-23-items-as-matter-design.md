# Items as matter: voxel items, weapons that take damage, armour

**Status:** draft from the owner's design conversation of 2026-11-23, with the
builder check folded in (section 13); waiting for the owner's approval.

Project 6 in `docs/BACKLOG.md`, parts 6a, 6b and 6c. This revises
`2026-11-15-armour-and-weapon-damage-design.md` (the "2026-11-15 design"),
which the owner approved before the force model, stats, blood and the
weapons batch existed. Where this document is silent, the 2026-11-15 design
stands: sections 3 (items as voxel objects), 4 (armour), 5 (the sword's
point) and 6 (weapons take damage), with its calls. Where the two differ,
this one wins.

Lines marked **(owner)** are the owner's words or direct answers. Lines
marked **(call)** are the designer's choices, for the owner to check.
Everything else is left to the builder.

## 1. What the owner asked for

- **(owner)** Items as matter is "a very large project"; its look and feel
  should be "dialled in and very precise rather than something we kind of
  just bolt on". It is split into parts.
- **(owner, 2026-11-23)** This design covers 6a to 6c: items become voxel
  objects, weapons take damage, armour suits. The armour stand (6d), the
  weapon lab (6e), persistence past the 64-piece limit and an inventory are
  designed later.
- **(owner)** Everything from the 2026-11-15 design's section 1 stands: armour
  nicked, scuffed and discoloured, dented and punctured with enough force,
  rarely cleaved; blunt and piercing weapons do best against it; weapons
  nicked and broken by hard things, non-metal parts most; damage lands where
  the weapon was hit; the sword pierces mail with a thrust and is turned by it
  with a slice; section 7's outcomes ("all of these are great").
- **(owner, force model)** The katana is meant to be superior when neither
  fighter is armoured and "close to useless" against armour; heavy weapons
  become "extremely viable when we introduce armor".
- **(owner, stats)** "A strong enough fighter can cleave armour, break
  weapons, or cut a body in half with a light attack."
- **(owner, 2026-11-23)** Item voxels are **20 mm**, the body's own grain and
  today's drawn look. Seen side by side with 5 mm: "I don't mind the 20mm
  voxels, seems easier for us and more true to what's happening."
- **(owner, 2026-11-23)** This is a debug arena. "At a later time, when we
  implement these systems into a real game, clothing will be able to be
  equipped/dropped freely, at any time."

## 2. Goals, non-goals, anti-goals

Goals
- Every weapon, shield and armour piece is a voxel object whose voxels each
  have a material; the server holds them.
- Weapons are damaged where they meet hard things, and what they can do
  follows from what is left, edge keenness included.
- Three preset suits (padded cloth, mail, plate) on either body: armour is
  hurt first and the body under it by what comes through.
- The clone sees the suit it faces and fights it.

Non-goals
- The armour stand, pieces put on, taken off or knocked off (6d); the weapon
  lab (6e); persistence past the 64-piece limit; an inventory.
- Sharpness that differs between weapons of the same material (below).
- Repair, sharpening, wielding a broken-off end, destructible walls or floor,
  visors, bone damaging a blade (as 2026-11-15).
- The clone reading the damage on the opponent's armour.

Anti-goals (as 2026-11-15)
- No condition number, durability bar or sharpness value on an item: its
  state is its voxels.
- No "armour reduces damage by N %", no table of weapon against armour.
- Armour is never a second skin that is always whole.
- **A blow on an unarmoured body with an undamaged weapon gives exactly the
  wounds it gives today**: every pin as it stands when each slice is built.
- Nothing assumes a suit is fixed for a fight: a piece is an item in a place
  on a body, so the real game can put it on and drop it at any time.

## 3. What has changed since 2026-11-15

- (Neither the force model's nor the stats design has a "what was built"
  section; their state is in `docs/BACKLOG.md`.)
- **The force model is built.** Section 7's rows are tuned against force,
  as the 2026-11-15 design asked (its section 10). Weight and speed come from
  the parts lists and densities the force model uses; this design reads them
  and invents no second set. The axe and the great weapons exist.
- **Stats are built.** Strength drives the push behind a blow, so "a strong
  enough fighter cleaves armour" is the same equation with a bigger push,
  never a special case. A calibration row checks it (section 8).
- **Blood, pain and the organs are built.** What comes through armour makes
  wounds by today's rules: under whole plate, inner wounds and bruises are the
  common case; a dent breaks bone under it; a hole bleeds where it opens.
  Pain follows from what reached the body. Drops leave from the nearest hole
  or edge of a piece, or not at all.
- **The belt and its rolls are items on a body.** Armour does not take the
  belt's places; a blow on a roll under armour is as today.
- **Shields exist** (round wooden, kite, buckler): items like any other.
- **The weapons batch** left sharpness and the obsidian blade to this project.

## 4. Items as voxel objects (6a)

As 2026-11-15 section 3, with:
- **(owner)** 20 mm voxels, drawn as today. A blade is one voxel thick; a
  notch is a 2 cm bite; marks do the grading below that.
- **(call)** **The shape is today's drawn model, exported once as seed data.**
  Each weapon's model as the browser draws it today (`Weapons.model`,
  `Attack.sword`, the LOOKS shapes, curved blades included) is written out once
  by the JS into a model file the server loads: the weapon lab's format later.
  From then on the browser draws the server's voxels. Porting the generators
  to Rust is avoided (their rounding differs). One item has one model in one
  frame; the one-handed spear's other shape row maps onto it.
- **(call)** **Matter stays from the parts list.** A whole weapon's weight,
  balance and turning resistance are exactly today's (the force model's
  uniform rods per part). Damage subtracts each lost voxel's share: its part's
  grams over that part's voxels, and its turning share at its row, kept in
  per mille so no remainder is lost. The drawn shape is never re-weighed.
- **(call)** **Zones and solids stay authored, shortened only by loss.** Reach
  is `length_mm` until the tip's voxels go, then the farthest voxel still
  joined to the grip. A zone's contact numbers travel with the model; what
  the voxels decide is how much of each zone is left. The clash, guard and
  shield solids are today's capsules, shortened by loss, never rebuilt from
  voxels. So a whole weapon gives exactly today's rows.
- Each voxel carries its material, purpose (edge, point, face, plain), zone,
  state and mark.
- The gloves stay drawn on the hands, a model with no voxels in the grip;
  belt rolls and spilled guts keep their browser models (they are not
  weapons).
- The server sends item voxels as it sends body voxels; the browser draws
  each item as it now is, in the hand, on the rack and on the floor.
- **(call)** Weapon stains become per item (today per weapon type), since
  each item now wears on its own.

## 5. Sharpness

- **(owner)** Keenness is the edge's material's: a row of the materials table
  (steel takes a good edge; obsidian an extreme one). It dulls through the
  marks section 6 already gives: a scuffed or nicked edge voxel cuts as a less
  keen one, a gone one not at all. No sharpness number is stored.
- **(owner)** Weapons of one material are equally keen for now. Sharpness
  that differs within a material (a honed blade against a rough-forged one)
  comes when materials are simulated at that grain, or when a crafting system
  lets a player begin with rough weapons and later make honed ones. Side list.
- **(call)** Every edge in the game is steel (heads are also iron, gloves
  leather and padding), so keenness multiplies today's cut by exactly 1000
  per mille when whole: no pin moves.
- **(call)** The obsidian blade is added in slice 2b as the extreme case:
  keener than steel, brittle (it chips at far less force, and a hard blow on
  its flat can shatter it). The racks are full, so the ` menu puts it in
  either hand; it does not join the rack's kinds (which would shift the
  loadout pins and the duel simulator).

## 6. Weapons take damage (6b)

As 2026-11-15 section 6, with its calls: both sides of a hard meeting are
marked by their own material; edges and points nick before faces dent; wear
by mark levels before a voxel goes; the item's own walk from the grip; what
comes off is debris on the floor; a broken item does not stop the blow; a
blow's path ends at stone, and a swing may strike nothing but stone; shields
are items like any other.
- **(call)** The force at each meeting is the force model's, so a stronger
  body's blows mark and break more, by the same rule.
- **(call)** Debris counts against today's 64-piece limit
  (`sever.max_pieces`) with every other piece, oldest first out, and an
  evicted debris item's voxels go with it. Persistence past it is later.
- **(call)** Where on the weapon: clashes already compute the place along
  each blade and keep it until the record; it is kept. The carve keeps only
  the zone today and must keep the place along it. A shield's point of
  meeting on the plate is computed new.
- **(call)** Within one strike, a clash marks both weapons after the carve, so
  a blade that goes through cuts at its keenness before the meeting.
- **(call)** A floor knob (`wear.floor`): meetings below it mark nothing, so
  the live weapon brushing things (the force model counts every meeting)
  does not wear a blade away at rest.
- **(call)** Stone: the server does not know the walls today (the browser
  stops swings itself), and a strike needs a body. A swing meeting only stone
  is a new wire line, from the browser's own stop. It is slice 2b.

## 7. Armour (6c)

As 2026-11-15 section 4 (pieces on the body's grid, the sweep through worn
pieces, scuffed, dented, punctured, rarely cleaved, the turned edge as blunt
trauma along its length, holes stay holes, armour never holds a part on),
with:
- **(owner)** How a fighter gets a suit, in this debug arena:
  - the player picks one in the body chooser, beside the body: none, padded
    cloth, mail or plate;
  - the clone is rolled a suit at each respawn, as it is rolled a loadout,
    from its own draw (the spawn seed with a constant, as the body's roll is
    made) so no later roll moves;
  - **(call)** the first clone after R has its fixed loadout and no suit, as
    today; R reopens the chooser with the player's last suit picked;
  - the ` menu sets either body's suit at any time;
  - R and a respawn give a fresh suit.
  No keys are used.
- **(call)** Worn armour is a new place for an item (today's "worn" is the
  gloves'). A dead body keeps its armour on the corpse; gloves still drop.
- **(call)** The fauld leaves the belt's slots bare, so the rolls and the
  blows on them are as today.
- **(call)** Plate's point flag is a new flag that counts only against items
  (`pointed` on an edged zone would make every flesh thrust piercing and draw
  the broadsword as a dagger). Point numbers become material rows, and the
  shield's `shield.pierce_pm` knob is read from them.
- The `Armor` tissue stays: removing it would renumber seven tissues (the
  eyes, the artery and the four organs).
- **(owner)** The clone reads the suit it faces, as a person would see it,
  and prefers a fitting weapon through the rack swaps it already makes: a
  mace or spear against plate, a point against mail, anything against cloth
  or a bare body. Against plate it aims thrusts at the gaps with its usual
  aim. It does not read damage on the armour yet.
  - **(call)** Its aim today has no armpit or back-of-knee points, so it aims
    at the face and neck first; the armpits, inner elbows and backs of the
    knees go to the side list.
  - **(call)** A suit changed in the ` menu mid-fight counts as a reason for
    a rack visit, as a new weapon faced does.
- **(call)** Armour's weight joins the browser's burden (today a carried
  item's grams, a shield's at 250 per mille, plus body weight over the
  default) at its own share, a knob `armour.burden_pm` starting near the
  shield's 250: at full weight plate would pin step and dash to their
  floors. Wind pays through the dash, as today. Knock-back mass from armour
  goes to the side list.
- **(call)** A wrap (O) reaches a wound under armour in this debug arena.
  Taking a piece off to wrap belongs to the stand (6d).
- **(call)** Blood, pain and the organs take what comes through, by today's
  rules (section 3). A suffocating or retching body in plate is as today.
  Drops leave through the holes the browser now knows (the item voxels are
  sent); a band under plate is not seen.

## 8. What the numbers must reproduce

2026-11-15 section 7's rows (the owner's "all of these are great"), tuned
against the force model at the three rolls, plus:

| Blow | What should happen |
|---|---|
| Katana on a bare body | As today: the best cutter in the game |
| Katana on plate | Scuffs and nothing more: "close to useless" |
| Sledgehammer or mace on plate | Dents and broken bone under it: "extremely viable" |
| A very strong body's light cut on plate | Can cleave it (a stats setting from the ` menu) |
| Obsidian on a bare body | Cuts deeper than steel at the same force |
| Obsidian on plate or another blade | Chips, and a hard blow can shatter it |

## 9. Build, in playable slices

**(owner: "that order")** Voxel items, then weapon damage, then armour; each
played before the next. **(call)** The builder check found slices 2 and 3
each two slices' work, so each is split:
1. **Voxel items.** Models exported and loaded, voxels per item, matter, zones
   and solids as section 4, drawn from the server's voxels in the hand, on the
   rack and on the floor. Nothing behaves differently; every pin holds.
2. **Weapon damage.**
   - **2a.** Marks, notches, dents, coming apart and debris at clashes, guards
     and shields; keenness from the marks.
   - **2b.** Stone (the new wire line) and the obsidian blade.
3. **Armour.**
   - **3a.** The three suits worn and drawn, the new place, the sweep, dents,
     holes, turned edges, wear on weapons from armour, the chooser, the `
     menu, the roll, R, the burden, wraps and drops.
   - **3b.** The clone reading the suit, its weapon choice and its aim.

## 10. Constraints

As 2026-11-15 section 11, and the project's rules: one rule for both bodies
and every item; the server is the authority for every item voxel; no floats
stored; one transaction per strike; never re-record a pin without the owner
(an unarmoured body and an undamaged weapon must reproduce them); the builder
measures strike time on an armoured body and reports.

## 11. Left to the builder

As 2026-11-15 section 12, less the test keys: the model format and wire
names, the meeting rule and its seeds so section 8 holds, how marks, dents,
notches and frayed cloth are drawn, suit shapes, how a swing meeting stone is
detected, and an item's solid for the clash.

## 12. Done means

2026-11-15 section 13, and every row of section 8 played and seen.

## 13. What the builder check found

A read of the code against the first draft. Its corrections of fact are
folded in above (sections 3 to 9); the main ones:
- Today's drawn models differ from the parts lists and zones well beyond
  width: the katana's grip, the sledgehammer's and axe's heads, curved
  blades. Hence the shape from the drawn model, exported once, and matter
  and zones kept from today's rows (section 4).
- Reach from voxels alone would fall short by up to 10 mm (rows are whole
  voxels): reach stays `length_mm` until the tip goes.
- Edges are all steel, but heads are iron and the gloves leather and padding.
- The carve keeps only the zone met, not the place; clashes keep the place.
- The server does not know the walls, and a strike needs a body: stone is a
  new line (slice 2b).
- The racks are full: the obsidian blade comes from the ` menu.
- The 2026-11-15 sword point cannot reuse `pointed`.
- The burden is the browser's; running is not scaled by it.
- Slice 1 is silent only if the strike reply's text, piece and item ids,
  matter, reach, solids and the sword's model are all unchanged. Slice 2 can
  move clash, guard, parry, pair and shield lines if marking changes a blow
  that goes through. Slice 3 can move the duel simulator's results and the
  respawn pins. Each stops and reports if a pin moves.
