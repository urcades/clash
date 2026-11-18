# Armour that dents, weapons that take damage — design

Date: 2026-11-15. The second and third of the four "later ideas" of the voxel
duel arena (`2026-11-12-voxel-duel-arena-design.md`), designed as one piece
because both need the same thing: items made of materials that can be hurt.
Read against the code at 3467870 (stage 3B-2 in progress) and against the
drafted 3D design on branch `cc/design-3d-082db2`
(`2026-11-15-stage-3d-per-hand-and-shields-design.md`, "the 3D design").

Lines marked **(owner)** are the owner's words or direct answers. Lines marked
**(call)** are the designer's choices, for the owner to check. Everything else
is left to the builder.

## 1. What the owner asked for

**(owner)** From earlier stages: "clothing and armor that turn cuts at the
cost of blunt trauma"; "weapons and armor with their own material that dent,
pierce and break"; a shield's "material properties can withstand harder
metals/penetrating weapons". In the 3D brainstorm: "materials should
definitely be a real physical property. one we apply to both actors/players,
armor/clothing, the environment, and weapons/items."

**(owner)** On armour: "I'd expect to see armor get nicked and scuffed or
discolored (like bruises), and with enough force, or repeated battering,
eventually becoming punctured or dented (a voxel collapses/repositions
inward). It would be pretty rare for armor to actually get properly cleaved
unless the weapon doing the attacking was a colossal weapon. bludgeoning
weapons would probably have the best time with armor, and piercing weapons
like spears or rapiers or glaives."

**(owner)** On weapons: "weapons themselves would also get nicked, and
potentially much more prone to being damaged/destroyed/cleaved, especially
weapons with non-metal parts. I think actually attacking hard objects,
weapons or environment or armor alike would degrade the weapons".

**(owner)** Armour is a preset suit first, built from the pieces a stand
would later hold; wearable pieces come after.

**(owner)** Weapon damage lands where the weapon was hit, in voxels: a notch
in the edge at that spot, a bite out of a shaft; a section cut through comes
off as a loose piece; what the weapon can still do follows from what is left.

**(owner)** The outcomes in section 7's table: "all of these are great."

**(owner)** "the sword is a great example of a weapon that has both slashing
and piercing attacks - this should give it more flexibility in combat
scenarios (it could, for example, pierce mail with a thrust, and slash at
exposed skin or cloth with a slice)".

**(owner)** An aside that shapes this design: a "weapon lab", a parallel app
to "design/model weapons that can be used in the game, basically allowing
for the placement of voxels, and assigning material/weight/whatever else to
them". Not designed here (section 10), but this design is what a lab-made
weapon would plug into.

## 2. Goals, non-goals, anti-goals

Goals
- Every item (weapon, shield, armour piece) is a voxel object whose voxels
  each have a material, and the server holds those voxels.
- Armour is worn outside the skin and takes blows first: scuffed, nicked,
  dented, punctured; the body under it is hurt by what comes through.
- What beats armour follows from materials and contact: blunt heads dent
  and break what is underneath; points make holes; edges are mostly turned.
- Weapons are damaged where they meet hard things: other weapons, shields,
  armour, the stone of the arena.
- A weapon's abilities follow from the voxels it has left: reach, where it
  cuts, where it pierces, whether it has a head.
- Three preset suits to judge it with: padded cloth, mail, plate.

Non-goals
- An armour stand and putting pieces on and off (the build after these;
  section 9). Pieces being knocked off a body.
- Repair, sharpening, spare weapons beyond the rack.
- Wielding a broken-off end. Destructible walls or floor.
- Visors and closed helmets: the plate suit's helmet leaves the face open,
  so sight is as the eyes design left it.
- The weapon lab itself.
- The clone choosing its targets by the armour it sees (3E).
- Bone damaging a blade.

Anti-goals
- A condition number, durability bar or "sharpness" value on any item. An
  item's state is its voxels.
- "Armour reduces damage by N %", or a table of weapon kind against armour
  kind. What happens comes from the material's own numbers and the contact.
- Armour as a second skin that is always whole: it must show every blow it
  has taken, and a hole in it must be a real way in.
- A blow on an unarmoured body, with an undamaged weapon, must give exactly
  the wounds it gives without this piece (the pinned sword strike, the
  same-blow test, the recorded strike lines, as they stand when this is
  built).

## 3. Items as voxel objects

- **(call)** Each item kind has a voxel model on the server: for a weapon,
  filled from the parts list the 3D design gives it (each part's extent,
  width, thickness and material), in the item's own frame along its
  length. The browser's drawn models are made to agree with it (the
  server's voxels become the truth and are sent, as body voxels are).
- **(owner)** Item voxels are 20 mm, the body's own size, and the marks do
  the grading: a voxel is scuffed, nicked, scored, then gone. (Offered
  10 mm and 5 mm; the owner chose to keep the body's grain.) So a shaft or
  a blade is one voxel thick: a shaft is cut through when the voxel at that
  place goes, and a blade loses a 2 cm bite or nothing. A blade is thinner
  than a voxel: the fine shape is drawn.
- Item voxels live in a table of their own, keyed by item, never in the
  bodies' `voxels` table (the sword pin hashes every row of that table).
- Each item instance has its own voxels (state per voxel: whole, marked,
  pushed in, gone), so two swords wear differently. The rack shows each
  item as it now is. `R` restores every item.
- **(call)** Each voxel of a model carries, besides its material, what it
  is for (edge, point, striking face, plain) and which of the weapon's
  zones it belongs to. A zone's authored numbers stay authored and travel
  with the model: its contact kind, half thickness, contact area,
  `pierce_pm`, spikes, softness (they cannot be measured back out of
  voxels). What the voxels decide is how much of each zone is still
  there. A whole weapon gives exactly today's zone rows, which is the test
  that the change is silent.
- A voxel's weight is its part's weight (the 3D design's, from the part's
  true size and density) shared among that part's voxels, so a whole item
  weighs exactly what 3D-2 says and the clash does not move.
- From what is left after damage (section 6):
  - reach is the farthest voxel still joined to the grip;
  - a stretch of edge whose edge voxels are gone or pushed in is blunt
    there (it bruises, it does not cut);
  - a point that is gone no longer pierces; the end is blunt;
  - a head that has come off leaves a haft: a stick;
  - weight (the 3D design's, from size and density) falls with what is
    lost, and with it what the weapon brings to a clash.
- A voxel model is a small file of voxels with material and purpose. This
  is the thing the weapon lab would author.

### Materials

- **(owner)** One notion of material for everything hard. **(call)** This
  piece folds the 3D design's item materials (wood, iron, steel, leather,
  padding) and the new ones (cloth, mail, stone) into one table with the
  tissues, each row carrying the numbers tissues already have (the
  threshold an edge must reach and what cutting costs it, the threshold a
  blunt blow must reach and what crushing costs it, what it absorbs), plus
  density (from 3D) and:
  - **against a point**: how much of the edge threshold a point must pay
    (mail's is low: rings part for a point; plate's is high). If 3D-3 has
    already given shields such a number, this is that number, not a second
    one;
  - **hardness**: decides which side of a meeting is marked (section 6).
- The `Armor` tissue stays as it is, unused by any body: tests and two
  rules name it, and removing it would renumber the eye tissues, which the
  sword pin and the wire carry. Armour is an item made of a material. No
  body's voxels change.

## 4. Armour

- **(call)** An armour piece is an item whose voxels sit in the frame and on
  the 20 mm grid of the body part it covers, one or two voxels thick,
  outside the skin. Worn, it moves with that part. Being worn is a place of
  its own for an item (today's "worn" means the gloves and stays theirs).
  The pieces: helmet (head, face open), gorget
  (neck), cuirass (torso), fauld (hips), upper arm, forearm, gauntlet,
  thigh, shin, boot; left and right where there are two.
- **(owner)** Three suits, a preset each. **(call)** What they are:

| Suit | Made of | Covers | Character |
|---|---|---|---|
| Padded cloth | cloth over padding, 2 voxels | everything but the face, hands and feet | stops light cuts, soaks blunt blows a little, cut through by a charged cut |
| Mail | mail over padding | as cloth, plus a coif over head and neck | an edge does not get through and bruises; a point does |
| Plate | steel over padding | helmet, gorget, cuirass, fauld, arms, gauntlets, thighs, shins, boots; **gaps** at the armpits, inner elbows, backs of the knees and the face | turns edges and most points; dented by blunt heads; the gaps are bare |

- Test controls **(call)**: one key cycles the clone's suit (none, cloth,
  mail, plate) and another the player's; the builder picks free keys. The
  suit is put on whole and at once. Reset keeps the chosen suits and makes
  them new.
- **How a blow meets it.** **(call)** A worn piece's voxels are swept with
  the voxels of the part beneath, in the order the weapon meets them: at
  strike time they are added to the wearer's own group of placed voxels
  (blunt layers and the blade's binding are worked out per group), and what
  the blow did to armour is split from what it did to flesh before wounds,
  the attachment walk, deaths and totals are worked out. The body's stored
  voxels are not touched. The momentum left is compared with each voxel's
  material. A voxel's mark byte holds a scuff level or a dent code, not
  both: a pushed-in voxel shows its dent, not its scratches.
  - **(owner)** *Scuffed, nicked, discoloured.* A blow that does not yield
    the armour voxel marks it, in levels like a bruise (the voxel's mark
    byte): a scuff, a nick, a deep score. Marks are drawn as scratches and
    discolouring on the metal, fraying on cloth.
  - **(owner)** *Dented.* A blunt contact that passes the material's impact
    yield pushes the voxel in: it becomes "pushed in" with a direction (the
    dent code a crushed voxel already stores) and is drawn moved inward. A
    pushed-in voxel presses on what is under it: the blow goes on into the
    padding and the flesh as a blunt blow, by today's blunt rules, so the
    arm inside a dented vambrace bruises and breaks. Repeated blows on a
    pushed-in voxel take less to pass (as crushed tissue absorbs less
    today).
  - **(owner)** *Punctured.* A point that passes the material's threshold
    against a point removes the voxel (a hole one voxel wide) and goes on
    into the flesh as a piercing blow with what it has left. A blunt blow
    past the material's impact failure also removes the voxel (torn mail,
    split plate): rare, the far end of battering.
  - **(owner)** *Rarely cleaved.* An edge removes an armour voxel only past
    the material's failure against an edge. For steel plate that is beyond
    any weapon in the game today; the "colossal weapon" case is left to the
    physical-blows piece's axe and falling blows.
  - **An edge turned by armour is a new rule, for item materials only.**
    Today an edge that fails to cut flesh crushes the voxel under it as a
    very narrow blunt thing (or passes a small share on); applied to steel,
    every heavy sword cut would crush plate a mace can only dent. So: an
    edge that fails to cut an armour voxel marks it and is turned; what it
    had left goes inward as a blunt blow spread along the length of edge in
    contact (a bar, not a point), which bruises under the plate and does
    not dent it. This is "turn cuts at the cost of blunt trauma". On flesh
    a stopped edge behaves exactly as today.
- A hole stays a hole: a later blow through it meets no armour.
- Armour has weight (density times voxels). **(call)** Wearing it costs
  what weight costs in the pieces that give weight a meaning: the walk and
  the wind (3C), nothing if those are not built. No separate "encumbrance"
  number.
- The gloves: **(call)** they stay a weapon (3B, 3D) and gain nothing here;
  a plate gauntlet is the armour for a hand, and a gauntleted hand holds
  weapons as a bare one does.
- Bleeding under armour (if the bleeding piece is built): wounds are made
  by what reaches the flesh, as always; an inner wound under whole plate is
  the common case. Drops leave from the nearest hole or edge of the piece,
  or not at all.
- **(call)** Armour never holds a part on. The attachment walk is the
  flesh's alone; a piece's voxels follow the flesh they cover: a part freed
  whole takes its piece with it, and when a part is cut through, the
  piece's voxels go with whichever side they lie over.

## 5. The sword's point

- **(owner)** The sword slashes and pierces: a thrust can go through mail, a
  slice is turned by it.
- **(call)** The sword's model gets point voxels at its tip, and its one
  zone a flag saying so (not a second zone: the browser's sword model and
  its pinned contact test are keyed on one edged zone). Against an *item*
  material (armour, a shield, a shaft), a sword thrust that meets tip-first
  counts as a point, by the geometry test thrusts already use, where the
  contact kind is chosen.
  Against *flesh* the sword stays one edged zone, exactly as today, so
  `a_sword_strike_is_unchanged` and the sword fixtures hold. (Making the
  sword's thrust a true puncture in flesh is a change to the sword and
  would be the owner's separate decision.)
- The same reading applies to any model: what a weapon is against armour is
  what its voxels say (the dagger and spear already have points; the
  morning star's spikes are points over a blunt head).

## 6. Weapons take damage

- **(owner)** Hitting hard things degrades a weapon: weapons, shields,
  armour, the arena's stone.
- **(call)** At every meeting of two hard voxels (a weapon's voxel at the
  point of contact, and what it met), the server compares the two
  materials with the force of the meeting and marks or damages **both
  sides by their own material's numbers**:
  - the softer side is hurt more for the same force (hardness);
  - an edge or point voxel is a thin thing: it is hurt at a fraction of
    its material's threshold (a tuning value), so edges nick before
    faces dent;
  - the outcomes per voxel are the same four as armour: marked, pushed in
    (bent, flattened), removed (a notch, a bite), and nothing.
- Where on the weapon: the place along its length where the meeting
  happened. For the attacker's weapon the strike works this out today and
  throws it away, in the carve and in the clash; it must be kept. The
  server knows the attacker's weapon only as a line from base to tip, so
  which face or which of two edges led is not known: damage goes to the
  edge voxels at that place for an edged zone, the point for a point, the
  striking face otherwise.
- **Wearing through.** **(owner's choice of 20 mm; call on the detail)** A
  hard voxel is not lost at the first touch: a meeting that does not remove
  it raises its mark (scuff, nick, deep score), and each level lowers what
  the next meeting needs. The graded outcomes of section 7 come from the
  marks alone: three light cuts mark the shaft's voxel through its levels
  and the fourth takes it; a charged heavy takes it in one; twenty clashes
  leave a blade marked along its length, with a bite gone wherever four or
  so met the same place.
- **Coming apart.** After a meeting that removed item voxels, the server
  walks the item's voxels from the grip through voxels joined by faces
  (whole, marked or pushed in: bent metal still holds). This is a walk of
  the item's own: the body's walk does not fit (it wants three structural
  neighbours, keeps the largest group and discards crumbs). What is not
  reached comes off with the blow's push, tumbles and lies on the floor as
  a new loose item with those voxels. It is debris: walking into it nudges
  it, as a piece today; it cannot be wielded or struck. Shafts and hafts
  are where weapons come apart, because wood gives at far less than steel.
- **What breaks a weapon in practice** (the materials decide; these are
  what the seeds must give, section 7): wooden shafts and hafts are cut by
  edges and broken by heavy blunt blows; thin steel (a dagger blade) can be
  snapped by a heavy blunt blow across it; a sword blade is notched, not
  broken, in an ordinary duel.
- **The meetings that count:**
  - weapon on weapon or shield: at a clash (3B). Both items are damaged at
    their meeting places, whoever "won" the clash. **(call)** When the
    struck item comes apart at the meeting, it has not stopped the blow:
    whatever the clash rule said, the blow goes through, having spent what
    cutting or breaking the item cost by its material's numbers (today a
    stopped blow has nothing left; this is the one change to the clash's
    outcomes). Otherwise the clash outcome is unchanged.
  - weapon on armour: in the sweep (section 4), the weapon's contact voxel
    against each armour voxel it fails to pass, once per blow per place.
  - weapon on stone: **(call)** the floor and walls are stone. A blow's
    path ends where it reaches stone: what it met before that is resolved
    as today (a blade through a body lying on the floor still cuts it and
    then stops on the floor), the weapon is marked at that place, and the
    swing halts there (the existing halt). The server knows the arena's
    planes. A swing that meets only stone must be sendable: a strike with
    no body in it, which the wire, the server and the browser all refuse
    today. The stone takes a scuff (a mark in the arena's paint cells,
    drawn grey), nothing more. The recorded player strike lines meet no
    stone and do not change.
- A shield (3D) is an item like any other: the round wooden one is bitten
  and split by edges and can come apart; the iron-faced kite is scuffed and
  dented.
- The fighter feels it only through the weapon: a notched stretch cuts
  less, a shortened blade reaches less, the reticle and the contact test
  follow the weapon as it now is. No message, no icon.
- When what is left in the hand has no grip-side voxels worth holding
  (**(call)**: shorter than a hand's width beyond the grip), it is dropped
  as debris and the hand is empty.

## 7. What the numbers must reproduce

**(owner: "all of these are great")**

| Blow | What should happen |
|---|---|
| Sword cut on plate | Scuffs and small nicks; never cleaves; the wearer is bruised under it |
| Charged mace on plate | A visible dent on the first blow; two or three on the same forearm break the arm inside intact plate |
| Charged spear thrust on plate | Punches a one-voxel hole and wounds shallowly behind it |
| Sword cut on mail | Does not cut through; bruises. A spear or dagger point goes through mail |
| Sword thrust on mail | Goes through **(owner)** |
| Sword cut on padded cloth | A light cut is stopped; a charged one goes through |
| Sword on a wooden spear shaft | Light cuts notch it (three or four to get through); a charged heavy cuts it in one |
| Sword on a mace's wooden haft | Two or three heavy cuts and the head falls off |
| Sword on sword | A small notch on both each time; after twenty or so clashes the edges are ragged and cut shallower; steel does not snap in an ordinary duel |
| Charged mace on a guarding dagger | Can snap the thin blade |
| Any swing into the wall or floor | One notch each time |

These are calibration rows in the sense of the weapons build's table: tests
on the real models at the three rolls, standing still.

## 8. How it is built

**(call)** Approaches considered:
1. **Items are voxel objects of materials; armour is an item worn on a part
   (picked).** One kind of thing for weapons, shields, armour and lab-made
   weapons; the existing carving, blunt and attachment rules do the work.
2. Armour as a tissue in the body's own voxels (the first design's idea,
   and why the `Armor` tissue exists). Armour could then never come off,
   hang on a stand, or share anything with weapons and shields.
3. Weapons stay outlines with a list of damage on the side. Cheaper, but a
   hidden condition in all but name, which the owner turned down.

Consequences of the pick
- Stored, new: per item instance its voxels (position in the item's frame,
  material, purpose, state, mark); the suit each body wears and which part
  each piece is on; item kinds' models as seed data. The format bumps.
- An item on the floor today is a bare entry with a new body id at each
  drop, no pose, and refused as a strike target; held and racked items have
  no body id at all. Item voxels are therefore keyed by the item, wherever
  it is, and a broken-off end is a new item of a "debris" kind with its
  share of them.
- The strike already places the struck body's parts and, since 3B, its held
  weapons (`wield.rs`). Worn pieces are placed with their parts; held items
  are placed as now, but their solid is their remaining voxels' outline.
- The attacker's weapon is known to the server only as the sent path of
  its base and tip. Its damage is written to its item's voxels at the place
  along that line where the meeting was.
- The browser's contact test, reticle and drawn weapon read the weapon's
  current voxels and derived zones, sent as changes like body voxels.
- All thresholds are material rows; all new factors are tuning values
  (`wear.*`, `armour.*`).

## 9. Builds, each played before the next

**(call)**

1. **Items become voxel objects.** Models from the 3D parts, voxels per
   item, zones and weight derived from them, drawn from the server's
   voxels. Nothing behaves differently: the test is that every weapon's
   derived zones equal today's rows and every pin holds.
2. **Weapons take damage.** Marks, notches, pushed-in voxels, coming apart,
   debris, abilities from what is left; clashes, shields and stone.
3. **Armour.** The three suits on either body, the sweep through worn
   pieces, scuff, dent, puncture, the sword's point against items, weapon
   wear on armour.
4. **(later, its own short design) The armour stand:** pieces as items put
   on and taken off, partly armoured fighters, pieces knocked off.

## 10. What this needs, and where it sits

- **Needs from stage 3:** 3B's clash (built). **3D-2, materials and
  weight**: this design reads its parts lists, materials and densities and
  must not invent a second set. 3D-3's shields are damaged by this design's
  rule, so they should exist first. It does not need 3C, though armour's
  weight means most with 3C's wind.
- **Needs "physical blows"** (the piece the 3D design places right after
  3D): it changes how hard every blow is, from weight and motion.
  Section 7's rows are tuned against force; tuned before that piece they
  would be tuned twice. It also brings the axe, which is the "colossal
  weapon" that might cleave plate.
- **Before 3E** if the owner agrees: the clever clone should learn a fight
  that already has armour gaps and breakable shafts in it.
- **Proposed place:** 3D, physical blows, then this (three builds), then
  3E. Bleeding is independent of it.
- **For projectiles:** an arrow or thrown knife is an item with a point;
  it meets armour by this design's rule (a point on plate, on mail) with no
  addition.
- **The weapon lab** (a fifth idea, not designed): an app that authors the
  voxel models of section 3. It depends on build 1 here for the file's
  meaning, and could be designed any time after this design is approved.

## 11. Constraints

- Server: Rust, fold3; no floats stored; views cannot read tuning or the
  clock; one transaction per strike. The server is the authority for every
  item voxel.
- Client: plain JS, WebGL2, no libraries, no build step.
- One rule for both bodies and for every item.
- The pins as they stand when this is built hold for an unarmoured body
  struck with an undamaged weapon. Never re-record a pin without the owner.
- Strike time: a strike on an armoured body sweeps more voxels and may walk
  an item's attachment; the builder measures the transaction (the severing
  build's figures are the yardstick) and reports.
- Pure logic (zones from voxels, the meeting of two materials, the walk,
  what a piece covers) is tested with `cargo test` / `node --test`.

## 12. Left to the builder

- The model format, table and wire names.
- The exact form of the meeting rule and every seed, so that section 7
  holds.
- How marks, dents, notches and frayed cloth are drawn.
- Suit shapes, within section 4's table; the keys for the test controls.
- How the browser detects a swing meeting stone.
- How an item's solid for the clash is derived from its remaining voxels.

## 13. Done means

- Every row of section 7, played and seen.
- A fight in plate against a mace leaves the plate dented where it was hit
  and the body bruised and broken under it, with the plate uncut.
- A spear finds the armpit gap and wounds as on a bare body.
- A sword that has fought has notches where it met things, visibly, and
  cuts less along them; a spear cut through the shaft leaves its holder a
  staff and its head on the floor.
- An unarmoured body and a fresh weapon behave exactly as before this piece.

## 14. What the builder check found, and the calls made on it

The check read the code and the 3D design against this document
(`.superpowers/sdd/2026-11-15-later-ideas/builder-check-armour.md`, with
file:line). Its corrections of fact are folded in above: the body voxel is
20 mm; a stopped edge is not a blunt blow today; what the material numbers
mean; zones carry authored numbers; the `Armor` tissue stays; floor items
are not voxel pieces; the body's walk does not fit an item; the attacker's
place of meeting is discarded today; weight must follow 3D's parts.

Calls made on it **(call)**: wearing through by mark levels before a voxel
goes (section 6); a broken item does not stop the blow (section 6); a
blow's path ends at stone, and a strike may have no body (section 6);
armour never holds a part on and follows the flesh (section 4); the turned
edge as a new rule for item materials only (section 4); the sword's point
as a flag on its one zone (section 5).

Decided by the owner
- **(owner)** Item voxels stay at 20 mm and the marks do the grading
  (section 3). The exception the first draft made for worn armour is no
  longer an exception: everything is on one grain.
