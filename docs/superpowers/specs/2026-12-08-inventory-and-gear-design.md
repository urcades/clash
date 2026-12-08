# Inventory and gear: places on the body, a pack, a quiver

**Status:** approved by the owner 2026-12-08 ("Approve as drafted"). The shape is the owner's
pick ("Places on the body, plus a pack"), and every call in section 1
is approved as written.

Project 6 (items as matter), the last of it: the "inventory beyond the
bandage belt" and the throwing leftover, "a quiver as its own item to
wear, take off and pick up; arrows as loose items". In the owner's words
(2026-12-06): "making all items, accessories, weapons, and armor/clothing
physical items that need to be stacked/paired/arranged appropriately to be
used". Persistence, the other part, is built (PR #19).

Lines marked **(owner)** are the owner's words or answers. **(call)** are
the designer's choices, for the owner to check.

## 1. The owner's questions

| # | Question | Call |
|---|---|---|
| 1 | Which places on the body | the left hip (today's sheath), a new right hip, the back strap (one long thing: spear, glaive, two-hander, rifle, shield), the belt's five pouches (small things), the quiver's place (right hip or back, by what else is there), and the pack on the back |
| 2 | What the pack holds and how | a worn item (on the racks, one per side) that holds things by size: its room is 6,000 voxels (about two swords and a mace, or a suit's worth of small plate), checked against each item's own voxels; reaching in takes 1.5 s each way and you walk slowly while you do; what is in it is not seen, only the pack fills out |
| 3 | Weight | everything carried counts in the walk's burden, as armour already does (`armour.burden_pm`); a new `gear.burden_pm` (guess 250) for what hangs on you and in the pack, so a full pack and a back strap slow you as plate does |
| 4 | The quiver | its own item, holding 20 arrows (starts with 10); the bow no longer holds arrows; the quiver goes where you put it (hip, back, floor, pack); taking the bow from the rack also takes its quiver when your quiver place is free, so the old one-press flow still works |
| 5 | Loose arrows | arrows lying are items (as today, `Stuck`); a bundle of 20 loose arrows on each rack to refill from; E by an arrow puts it in your quiver, or with no quiver into a free hand (a hand holds up to 10 as a fistful); a quiver cut through spills its arrows |
| 6 | Looting | in TAB, a corpse or a pile in reach shows under the doll ("at your feet", "on the body"); drag from it onto any of your places; the same times as taking it off yourself |
| 7 | The clone, 1:1 | the same lines and times; it uses them as it needs (a second weapon on the hip, its quiver, refilling from the rack bundle, shedding the pack in water); it does not loot until a later slice |

## 2. Goals, non-goals, anti-goals

Goals
- Everything you carry is somewhere on you, seen there (the pack's
  contents excepted), and has weight.
- Every move between places is a line the server checks and times, from
  the TAB doll by mouse or by key in the world, one rule for both bodies.

Non-goals (for now)
- Containers inside containers (a pouch in the pack), chests in the
  arena, trading, item stacks beyond arrows and rounds.
- New keys beyond today's (Q stow and draw stay; the new places are
  reached in TAB, and Q cycles the hips).

Anti-goals
- No grid, no slot icons: places are on the doll, things drawn from
  their voxels (the owner turned down a grid bag).
- No pin moves: a body carrying only what it carries today walks,
  strikes and is struck exactly as now.

## 3. What exists today

- One stowed item per body (`Place::Stowed`: hip or back by its length),
  the bow on the back (`OnBack`) with its quiver of 10 (`Quiver { bow,
  slot }`), arrows with no bow carried (`Carried`), the belt's five rolls
  (`Belt`), worn armour (`Armour`), loose things (`Floor`, `Stuck`).
- TAB (readout and bodies, slice 5) already lists hands, sheath, back,
  belt, quiver count and armour, and drags between hand, sheath, belt,
  worn and away (`Doll.act`).

## 4. The places (slice 1)

- `Place::Stowed` becomes `Place::On { body, spot }`, spots: `HIP_L`,
  `HIP_R`, `BACK`, `POUCH(0..5)`, `QUIVER`, `PACK`. Today's stowed item
  maps to its hip or the back; today's belt rolls to the pouches. Save
  format bump, migrated.
- What fits where, by the item's length and voxels (**call**): a hip takes
  a one-handed weapon up to 1 m; the back strap anything long or a
  shield; a pouch anything under 30 cm (a roll, a knife, a fistful of
  rounds or arrows).
- Q draws from, and puts away to, the hips first, then the back. TAB
  drags between any of them; each move is 0.5 s, as stowing is now.
- Each is drawn where it hangs, from the item's voxels, as the sheath is.

## 5. The quiver and loose arrows (slice 2)

- A `quiver` item; arrows at `Place::Quiver { quiver, slot }` (the item is
  now the quiver, not the bow). `Carried` goes (its arrows to a quiver
  or a hand).
- Taking off or putting on a quiver: 1 s in TAB. Dropped, it lies with its
  arrows in it; picked up the same.
- The rack bundle; the fistful; a cut quiver spills (section 1, 5).

## 6. The pack (slice 3)

- A `pack` item, worn at `PACK` (2 s to put on or take off, as a large
  armour piece); its contents at `Place::InPack { pack, n }`.
- Room by voxels; reaching in 1.5 s, walking slowly; TAB shows its
  contents as a row of drawn items under the doll when it is worn or in
  reach.
- A pack cut open spills (a blade through its cloth): a later call, not
  this slice.

## 7. Weight and looting (slice 4)

- `gear.burden_pm` over every item on the body's places and in its pack.
- TAB's "in reach": corpses' places and things lying within 1.5 m; drag
  from them.

## 8. The clone (slice 5)

- The same lines: a second weapon on its free hip; its own quiver; refills
  from the rack bundle when short; sheds the pack before plate when it
  sinks.

## 9. Slices

1. The places on the body (format bump).
2. The quiver as an item and loose arrows (format bump).
3. The pack.
4. Weight of what you carry, and looting in TAB.
5. The clone uses them.

Each is merged and deployed on its own; the backlog follows each.
