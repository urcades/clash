# Items as matter: voxel items, weapons that take damage, armour

**Status:** approved by the owner 2026-11-23 ("Approve it"), with the
builder check folded in (section 13).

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

## 14. What was built: slice 2a (weapons take damage)

Built on `items` (plan: `docs/superpowers/plans/2026-11-23-items-2a-weapon-damage.md`),
played by the owner on the deploy: "this works well - i'm able to see
weapons chip and hafts receive damage". Where this section and the design
above differ, this section is what the code does.

**The rule** (`game/src/wear.rs`). At a meeting of weapons (a clash, a guard,
a parry, a shield), each side's voxels at the meeting place are marked by
their own material against the force that side felt, in thousandths of
momentum: the struck item feels the blow (`clash::blow`), the attacker's
item what the struck one brought, at most the blow. These are the force
model's clash numbers, so a stronger body marks and breaks more.
- A voxel's threshold `T` is its material's `shear_y` when an edge or a
  point leads the other side, else its `impact_y`, × `wear.hold_pm`; an
  edge or point voxel (thin) has `wear.thin_pm` of it; each mark level
  lowers it by `wear.step_pm`.
- Force ≥ `T`: the voxel goes; a metal face struck blunt is pushed in first
  (state 1), and goes when struck at `T` again.
- Force ≥ `wear.mark_pm` of `T`: its mark rises (1 scuffed, 2 nicked, 3
  scored); a mark past 3 takes it.
- Below `wear.floor`, or below the mark line, nothing.

| Knob or row | Value |
|---|---|
| `wear.floor` | 40 units (40000) |
| `wear.hold_pm` | 16000 |
| `wear.thin_pm` | 300 |
| `wear.mark_pm` | 330 |
| `wear.step_pm` | 100 |
| `wear.keen_1_pm` / `_2_pm` / `_3_pm` | 850 / 650 / 400 |
| `wear.through_pm` | 100 a voxel cut |
| `wear.hold_mm` | 100 mm |
| `wear.debris_mm_s` | 2 m/s |
| item materials `keen_pm` | steel 1000, iron 900, wood, leather, padding 0 |
| wood `impact_y` | 30 (was 45) |

At these, a wooden shaft asks 960 units of an edge (marked from 317) and 480
of a blow; a steel edge asks 1920 to be cut through (marked from 634). Blows
at a guard meet at about 100 to 800, a mace heavy at about 600 to 990.

**Where wear lands** (`game/src/damage.rs`). Along an item, at the clash's
place (the struck weapon's `along_pm`, the attacker's `blade_pm`) moved from
the shape row it is held as into the item's own model (the one-handed spear
meets 400 mm further along the spear). On a plate, the cell nearest the
meeting point, worked out new from the blade at the meeting and the plate's
placed corners. Which voxels of that row (or the nearest row that has any):
for an edge leading, **one** edge voxel (which of a double edge led is not
known: the first), so a blade is notched at a meeting, never cut through;
for a thrust, the point; for a blunt zone, its faces; struck, an edge if the
row has one, else its faces, else every voxel of the row (a shaft is cut
through at the place); on a plate, the outermost voxel of the cell. Both
items are marked whoever won, after the carve (a blade that goes through
cuts at its keenness before the meeting). Voxels that are not the item's
weapon's model's (an item rewritten to another weapon, as some tests arm a
body) are not marked and say nothing of its reach or edge.

**Keenness.** An edged contact at a place along the blade cuts as keen as
the **mean** of that model row's edge voxels: whole steel 1000, a marked one
its level's `wear.keen_n_pm` of its material's `keen_pm`, a gone one 0 (a
notch on one side of a double edge halves it). Below 1000 it needs and pays
× 1000 / keen; at 0 the edge does not cut there (the blade stops on it). A
whole item takes the old code path exactly.

**Coming apart and debris.** After a meeting takes voxels off an item, it is
walked from its grip (the voxels behind its base; a shield's, from its
hold) through face-joined voxels; whole, marked and pushed-in voxels hold.
What is not reached comes off as a new item, weapon `debris`, lying loose as
a new piece body moving along the blow at `wear.debris_mm_s`; its voxels go
with it. Debris counts in `sever.max_pieces` with every other piece (oldest
out; an evicted debris item's voxels go with it), cannot be taken (the swap
is refused; the browser does not offer it), struck or wielded, and is drawn
from its voxels. A stub shorter than `wear.hold_mm` past the grip is let go
as debris too, and the hand is empty. When the struck item comes apart at
the meeting, the blow is not stopped: it goes through with `1000 −
wear.through_pm × voxels cut` per mille. Debris bodies are listed in the
strike reply's pieces, as dropped items are.

**Reach.** While an item keeps a voxel on its model's last row, its row is
its weapon's (reach is `length_mm`). After that, its zones are cut at the end
of the farthest row it keeps, for the attacker's blade and for the struck
solids alike; a spear without its point no longer pierces.

**Drawing.** A marked voxel is drawn a shade darker a level, a pushed-in one
darker still (`Weapons.wornRgb`); a gone one is not drawn.

**The tuning** (owner's targets, 2026-11-24). The first numbers broke the
recorded meetings too easily: repeated lights wore guarding edges through,
and a sword's edge cut a mace's haft in one guard blow. Changed: `wear.hold_pm`
2500 → 16000, `wear.mark_pm` 400 → 330, `wear.step_pm` 150 → 100, wood
`impact_y` 45 → 30. Now lights never wear a guarding edge; steel on steel is
marked slowly (a few heavies mark or nick a blade, none takes a row or its
tip); an edge marks a mace's haft and does not cut it in one blow (four at
one place take it); a mace heavy still snaps a carried wooden spear shaft,
as the design asks.

**Re-recorded on the owner's word** (2026-11-24, "let's just move forward"),
every one a spear meeting a mace heavy, whose blow snaps the shaft: the three
"mace's own line" fingerprints (`a_strike_with_no_hand_is_resolved_as_before`);
row 2 of `weight_example_a_charged_spear_thrust_is_not_stopped_by_a_mace_heavy`
(now through, 800 kept, at every roll); 43 entries of
`replies-before-3d3.json` (no other entry moved); the clash and guard
aggregate hashes of `with_one_item_every_clash_and_guard_example_is_unchanged`.
Rulings M5 and M8 changed: in `the_two_lines_of_one_recorded_meeting_never_contradict`
a line whose blow broke the other's weapon goes through by rule and does not
count toward "both go through".

**The open questions, as built.** Debris bodies are in the reply's pieces.
A tip chip that leaves the tip unjoined counts as coming apart. One edge
voxel meets a blow. A double edge's keenness is the mean of its edges.

**Format.** 52 (`keen_pm`), then 53 (wood's `impact_y`).

**Left for later.** Lost voxels do not yet subtract weight: the grams and
turning shares are stored but unread, so weight and balance stay whole. The
browser's own reach and contact still follow the `arms` row, not the worn
item (the server cuts the blade short). Debris starts from the browser's
default drop place, not exactly where the item broke. A thin steel blade
cannot be snapped by one blunt blow while one edge voxel meets a blow.

## 15. What was built: slice 2b (stone and the obsidian blade)

Plan: `docs/superpowers/plans/2026-11-24-items-2b-stone-obsidian.md`. Format 54.
- **Stone.** The browser sends a `stone` line whenever it stops a swing or a
  live weapon at a wall or the floor, for both bodies. The server needs no body
  for it, takes one transaction per line and allows 8 lines a second. The force
  is the force model's `swung_by` at that point and speed, with no roll, times
  `wear.stone_pm` (1500). It marks the item by the slice 2a rule, with stone
  leading blunt. Stone is a materials row; the arena takes no mark.
- **The obsidian blade.** A weapon row: one hand, 720 mm blade, 140 mm wooden
  grip, 484 g, edged, with the broadsword's light and heavy rows. Its model is
  exported into `items.txt` the same way (only its 150 voxels were added).
  Obsidian is a materials row with `keen_pm` 1600 and the new `shatter_pm`
  column at 1500 (0 for every other material): a blunt blow at 1.5× a voxel's
  threshold takes the whole obsidian row, so it shatters across. It is given
  from the ` menu in either hand, to either body; it is not on the racks, not
  a seed item and not one of the clone's kinds.
- **(owner, 2026-11-24)** A heavy swing into a wall shattering the obsidian
  blade is right: "shattering makes sense".
- **Not built:** stone itself showing scuffs; the browser's reach and contact
  for a shortened weapon (still the arms row).

## 16. The armour's look and the suits (owner, 2026-11-25)

Decided from two mock-ups drawn by the game's own renderer on all six bodies
(sheets and the throwaway code in `docs/superpowers/mockups/2026-11-25-armour/`:
`light-plate.png`, `heavy-plate.png`, `mail.png`, `cloth.png`, `mockup.diff`).
**(owner)** "let's move ahead with these designs, we can refine once we've seen
them in action." This section replaces the three-suit table of 2026-11-15
section 4 where they differ.
- **Five suits** the player can pick: none, padded cloth, mail, light plate,
  heavy plate. **(owner)** Light and heavy plate are two weights of plate,
  "both equally valid", not a mix.
- **Thickness.** Cloth and mail are drawn in place of the skin's outer layer:
  the body keeps its outline. Light plate is one 20 mm layer outside the skin;
  heavy plate two. (How a voxel "in place of the skin" is swept against a
  blow is the builder's: the body's stored voxels stay the flesh's.)
- **Pieces, not a jumpsuit.** **(owner)** Every suit is a set of separate
  pieces by body part: helmet or hood or coif (head), gorget (neck), cuirass
  or body (torso), fauld (hips), upper arm, forearm, gauntlet (hand and
  fingers), thigh and shin (a leg split at the knee), boot; left and right.
  Mail: hauberk and coif over cloth hose. Cloth: gambeson, hood, hose. Plate
  covers hands and feet; cloth and mail leave them bare.
- **Seams and rims.** Where two pieces meet, the voxels on the join are drawn
  as a dark seam; where a piece ends over bare skin, its edge is a rim in a
  trim colour (plate brass, mail leather, cloth red). Judged on the skin under
  each armour voxel.
- **Plate gaps**: the inner elbows (front), the backs of the knees and the
  armpits are left bare, with a rim round them.
- **Shaped plate**: a raised ridge down the breastplate, a brow ridge on the
  helmet, raised cops on the knees (front) and elbows (back) in brighter
  steel. Light plate's helmet is open-faced; **(owner)** heavy plate's helmet
  closes over the whole head save a dark eye slit.
- **Choosing.** **(owner)** The player picks a suit during or after picking a
  body (the chooser, as section 7). **(owner)** The clone is armed with
  "various combinations of armour": **(call, a guess for the owner to
  confirm)** it rolls piece by piece from its own draw: each piece none, or one
  of the suits' pieces, so a clone may come in a mail hauberk with plate
  forearms and bare legs. The first clone after R still has none.
- The rest of section 7 stands (the ` menu, R, a corpse keeps its armour, the
  burden, wraps reach under armour).

## 17. What was built: slice 3a (armour)

Plan: `docs/superpowers/plans/2026-11-25-items-3a-armour.md`. Built in two
parts, 3a-1 (worn and drawn) played before 3a-2 (armour in the fight). Where
this section and the design above differ, this section is what the code does.

**3a-1, worn and drawn.**
- Five suits, sixteen pieces (`game/src/armour.rs`), built per body from its
  own fills through the anatomy's rest-pose origins: cloth and mail in place
  of the skin; plate one shell layer (light) or two (heavy); plate's gaps,
  ridge, brow, knee and elbow cops; heavy plate's closed helmet with its eye
  slit; seams and rims judged on the skin under each voxel; the mock-up's
  colours. A faithful port of `mockup.diff`, not pixel-identical (cells are
  taken in another order).
- Each piece worn is an item in `Place::Armour { body, piece }`, its voxels
  `item_voxels` rows carrying the body `part` they sit on; the `suits` table
  holds each body's suit; `mail` and `cloth` join the item materials.
- Dressed whenever the body is written: the chooser's body (then its suit:
  a second step in the chooser, the five suits by ←/→, 1–5, Enter or a
  click, Esc back), R (the player's last suit made fresh, the clone none),
  the clone's respawn (rolled piece kind by piece kind from the spawn's draw,
  left and right alike, each kind any of the five suits equally; a suit with
  no such piece gives none), a body reshaped from the ` menu, and the `
  menu's five suit buttons per body. A corpse keeps the dead clone's armour;
  an evicted corpse takes it with it.
- The wire: `suit <body> <0..4>`; frame 5's records gain the part; an
  `armour` block (`<body> <item> <piece>`) after `floor`'s lines.
- The browser: an armour voxel on a cell the body has recolours that voxel;
  the rest is the body's shell, drawn with its bones and its hidden parts (the
  first person hides the helmet), only where the body still has flesh within
  two cells.

**3a-2, armour in the fight** (`strike::resolve_halted`, `place_armour`).
- **The sweep.** A struck body's worn armour voxels are placed with its bones
  and swept with its voxels in one group (tissue `Armor`, after the body's
  own). Armour on the very cell of a skin voxel (cloth, mail) is met before
  that skin voxel. Armour is met only where the blow lands: a body's armour of
  its first armour travel step; armour met later, along the blow's way through
  the body, is passed. That armour is one layer: every voxel of it meets the
  momentum entering it, and the layer pays the mean of their costs and keeps
  the mean of their shares once, when the flesh is met. With no armour worn,
  nothing of this runs: every unarmoured pin holds.
- **An edge** cleaves an armour voxel at its material's `shear_y` ×
  `armour.edge_pm`; short of that it marks it (from `armour.mark_pm` of that)
  and is **turned**: the rest of that body it meets as a blunt bar along its
  edge, spread as a zone of `armour.bar_area`, which bruises and at most
  crushes under the armour and never dents or tears it.
- **A point** (a piercing zone thrusting, or by **the plate point flag** the
  last 40 mm of an edged zone on a thrust, against armour only) passes at the
  material's `shear_y` × its new `point_pm` column × the zone's `pierce_pm`,
  making a hole, and goes on into the flesh; short of that it is turned as an
  edge is.
- **A blunt blow** dents a voxel (`Pushed`, its dent code in the mark) at its
  `impact_y` × `armour.dent_pm` (half that once dented) and goes on into the
  flesh by today's blunt rules, the dent pressing on what is under it. It
  tears a voxel only once it is dented and struck again at `armour.tear_pm`
  of that (rare: repeated blows at one place). Short of a dent it marks it
  and keeps out its material's `spread_pm` of the blow (plate 850, as tissue
  below its threshold; cloth 200; mail 0).
- **Mail is flexible** (owner, 2026-11-25): it is never dented and passes a
  blunt blow on, keeping out only its `absorb_pm` (40): a mace crushes under
  mail about as on bare flesh, at least as under plate.
- **Heavy plate is two layers** (owner, 2026-11-25): what an edge or a point
  needs to pass a heavy plate voxel is × `armour.heavy_pm` (2000), what a
  blunt blow needs to dent it × `armour.heavy_dent_pm` (1500). Light plate's
  numbers are as before.
- **Cloth and mail lie on the skin's own cells**: the sweep searches a body's
  armour on a grid of its own, so neither hides the other (as first built, the
  armour voxel hid the skin under it from the blade).
- **Holes stay holes**: a removed armour voxel's row goes. Armour never holds
  a part on and is never walked.
- **Wear on weapons from armour**: where armour turned an edge or a point,
  once per body, the attacker's item is marked by 2a's rule at that place,
  with what the blow brought then, the armour leading blunt.
- **The burden**: the browser adds worn armour's weight to the feet's burden
  at `armour.burden_pm` (as a shield's 250), by its stuff's grams a voxel
  (`armour.plate_g`, `armour.mail_g`, `armour.cloth_g`).
- **Wraps** reach a wound under armour (nothing in the wrap reads armour).
- **Drops**: a wound under whole armour (an armour voxel on its cell, or one
  or two cells out along its outward direction) drips nothing; through a
  hole or a gap it drips.

| Knob or row | Value |
|---|---|
| `armour.edge_pm` | 5500 (plate cleaves at 2200 units, mail 1980, cloth 137) |
| `armour.dent_pm` | 1500 (plate dents at 450 units) |
| `armour.tear_pm` | 6000 |
| `armour.mark_pm` | 300 |
| `armour.bar_area` | 5000 |
| `armour.burden_pm` | 250 |
| `armour.plate_g` / `mail_g` / `cloth_g` | 4.6 / 5 / 1.25 g a voxel (light plate about 20 kg, heavy 43, mail about 12, cloth 4) |
| item materials `point_pm` | steel and iron 4000, stone 4000, mail 200, cloth 600, the rest 1000 |
| `mail` | absorb 40 (was 80, first 150); `cloth` absorb 250 |
| `armour.heavy_pm` / `heavy_dent_pm` | 2000 / 1500 |
| item materials `spread_pm` | plate's steel and iron 850, cloth 200, mail 0, the rest 850 |

**Section 8, as tests** (`armour_does_what_section_eight_asks`, a sweep across
the chest or forearm, a thrust into the chest): a katana's charged heavy on
light plate scuffs it and does nothing to the body; a mace's charged heavy on
plate dents it and breaks the bone under it; a very strong body's (muscle
11000) charged light cut cleaves plate, an ordinary one does not; mail turns a
charged sword cut; a dagger's thrust goes through mail; cloth stops a light
cut and a charged one goes through; heavy plate turns the cut that cleaves
light plate; a mace crushes under mail at least as under plate and near as on
bare flesh; a sledgehammer dents plate and tears a few voxels at most.
(`armour_probe` and
`armour_points_probe`, ignored, print every weapon against every suit.)

**Format** 55 (3a-1), 56 (`point_pm`), 57 (`spread_pm`).

**Left for later.** The armpit, inner elbow and knee gaps are where a thrust gets through plate, but the clone does not aim at
them yet (3b). Debris does not come off armour. A band under plate is not
hidden. The burden counts armour on the feet only (not the swing's wind).

## 18. What was built: slice 3b (the clone reads the armour it faces)

Plan: `docs/superpowers/plans/2026-11-25-items-3b-clone-reads-armour.md`.

- **What it sees.** The `armour` line names the suit each worn piece is from:
  `<body> <item> <piece> <suit>` (0..4, `armour::SUITS`). The browser puts the
  player's sixteen pieces' suits in what the clone sees of it (`look.suit`),
  only when something is worn. It reads the pieces, not the damage on them.
- **What gets through, as the clone reads it** (`Blade.through`, one rule for
  gear, aim and the simulator; the clone's judgement, not the server's sum):
  nothing worn or cloth, every blow; mail, a blunt head or a point (a piercing
  head or any thrust); plate, a blunt head, or at a gap: light plate's open face
  takes any blow, a plate gorget's seam a thrust.
  - **(call, for the owner)** The design said "a mace or spear against
    plate". The server's thrust probe (`armour_points_probe`) has the spear's
    charged heavy thrust doing nothing to light or heavy plate (nothing
    removed, nothing crushed, not even a mark), while the mace's charged heavy
    crushes 121 voxels under it. So the clone counts the spear as any other
    point against plate: at the gaps only. Against mail it is a point, as
    asked.
- **Its weapon** (`gear.js`): each trial blow in a weapon's score counts 1 if
  it gets through the piece over the height it is aimed at, `clone.unfit_pm`
  (200 per mille) if not; against plate the neck's height is tried too. A suit
  seen changed (or first seen) is a reason to go to the rack ("your armour"),
  held 10 s as a weapon the player took up is, but only when what it holds
  would not get through it all: a mace stays in hand against plate. What it
  takes is still the best score by the margin, if it has the time.
- **Its aim** (`blade.js`): against plate on the chest, with a head that is not
  blunt, it tries the face (light plate only) and then the neck first, with its
  thrusts only, unguarded before guarded; if no thrust reaches, its usual order.
- **Knobs:** `clone.armour` 1000 (0: exactly the clone before 3b) and
  `clone.unfit_pm` 200. No format change.
- **The duel simulator:** `simulate({ suit })` dresses the scripted player (the
  server's pieces per suit, `Blade.suitPieces`). A blow that lands on a piece it
  would not get through is `turned` (told to the clone as landed, as the game
  tells it). Two new scenarios by the racks, `rackplate` and `rackheavy`, the
  player still and facing the clone, in light and heavy plate; their detail line
  gives what landed, what was turned, the rack trips and what it ended holding.
  Every old row is as it was (`duel-sim.mjs 40 8`, compared line by line with
  the 3a run).
- **Measured** (40 s, 8 seeds, `clone.armour` 0 → 1000): a clone with a sword
  against light or heavy plate by the racks landed 0 of 116 blows (all turned);
  now every seed goes to the rack and comes back with a blunt head (the
  sledgehammer alone, the morning star beside a shield), landing 51 (light) and
  51 (heavy). With no rack in reach (`still`, the suit given), a sword against
  light plate lands 101 of 118 (the open face), against heavy plate 29 of 118
  (the neck); a dagger 88 and 7.
- **Left for later.** The armpits, inner elbows and backs of the knees (on the
  side list). Damage on the armour. The simulator's clone may take from both
  rack rows, where the game's takes from the first row only, so in the
  simulator it can come back with the sledgehammer. Taking a one-handed weapon while a
  two-handed one (the spear, the zweihander) is held leaves that one in the other
  hand: this was already the case before 3b.

## 19. The spear through plate (owner, 2026-11-25)

The owner's call on section 18's question: a spear should get through plate
when "the player has enough muscle", "the point of the spear is fresh", "it's
fully charged, with both hands holding it". Measured before (the probe
`armour_points_probe`): a charged two-handed spear thrust brings 225 at the
default body, 452 muscled (2000), 909 at muscle 4000, 2536 herculean; a point
needs 1600 to pass light plate, 3200 heavy. So only the herculean body got
through, and only light plate.

- **The rule.** A thrust with the spear's piercing head (the only one) needs
  `armour.lance_pm` (275 per mille) of what any other point needs against a
  plate voxel (steel armour), when all of these hold: the charge is full, it is
  held in both hands, and its point is fresh (every point voxel there, unmarked,
  not pushed). Otherwise it is any point, as before. Cloth and mail are as
  before. Strength is the momentum, as ever.
- **Where it lands** (the owner chose): muscled (2000) and up through light
  plate (448 needed), muscle 4000 and up through heavy (896). The default body
  through neither. The point takes the plate voxels it meets and goes on into
  the flesh.
- **The clone** counts its spear as a weapon that gets through plate (light, or
  heavy) only when its own body is strong enough by the same numbers; it still
  has to charge the thrust in play.
