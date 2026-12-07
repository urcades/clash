# Weapon variety, batch 2: the rest of the melee weapons

**Status:** drafted 2026-12-07; the flail set aside as its own project by
the owner the same day; built (see section 9), the looks approved and
merged to `main` on the owner's word ("These look good, I think they're
ready to merge"), 2026-12-07; not yet played.

Project 2 (weapon variety), after the first batch of nine (built
2026-11-18). The backlog's remaining melee list: the épée, the ice pick,
the pickaxe, the glaive, the colossal sword, and the flail (a morning star
on a chain). Ranged weapons and firearms are their own thread.

Lines marked **(owner)** are the owner's words. Lines marked **(call)** are
the designer's, for the owner to check.

## 1. What the owner asked for

- **(owner)** "start separate threads/branches for the rest of the physical
  melee weapons" (2026-12-07).
- **(owner, 2026-11-17)** the groups: thrusters (rapier, épée, ice pick:
  "very short, extreme penetration"), great weapons (glaive), crushers and
  pickers (pickaxe: "extreme piercing"), a colossal sword "in the style of
  Berserk", swinging mass (flail, a morning star on a chain).

## 2. Goals and non-goals

Goals
- Five new weapons on the racks, each drawn as itself, each fighting by
  the rules every other weapon fights by (matter, force model, armour,
  throwing, wear).
- The two small rule changes they need (section 4), and nothing else in
  the physics moves: every pinned "unchanged" fixture stays as it is.

Non-goals
- **(owner)** The flail: "Its own project after this batch" (2026-12-07).
  It needs a weight on a simulated chain, spun up for momentum: new
  physics, designed with the owner first (see section 7).
- Own swings for the glaive and the colossal sword: they use the great
  weapons' two-handed swings, as the Zweihänder does (the first batch's
  leftover "the great weapons' own swings" covers them too).
- The clone choosing the new weapons: it ignores the new places, as it
  ignores the second row.

## 3. The weapons (all numbers starting points)

Weights follow from the parts (`arms::weight_g`), as every row's do.

| Weapon | Hands | Shape | About |
|---|---|---|---|
| Épée | 1 | a 0.90 m stiff triangular blade, a bell guard, no real edge; a keen point (`pierce_pm` 400, keener than the rapier's 450) | 0.7 kg |
| Ice pick | 1 | a 0.20 m round steel spike on a short wooden handle; one pointed, piercing zone, as keen as the arrow's point (`pierce_pm` 250); a slash lands as a blunt tap | 0.12 kg |
| Pickaxe | 2 | a 0.99 m wooden haft and a steel pick head 0.45 m across; its point stands across the haft and lands on the swing (`pierce_pm` 300) | 2.7 kg |
| Glaive | 2 | a 1.7 m wooden pole and a 0.45 m single-edged blade with a point; 2.05 m ahead of the rear hand | 1.8 kg |
| Colossal sword | 2 | **(call)** a 1.8 m blade, 0.25 m wide, of iron, thick-edged and blunt-pointed, more a slab than a blade; a 0.45 m grip | ~10 kg |

- **(call) The colossal sword's weight.** 10 kg is three and a half
  Zweihänders: the force model makes it lag and overshoot, most bodies
  swing it slowly and a strong build swings it properly. A truer "Berserk"
  slab would be 50 kg or more and unswingable by anyone; the owner may
  want it heavier or lighter after playing.
- **(call) The épée's edge.** Edged like the rapier (so it falls into the
  rapier's family and swings), but its slash is weak by its low force.

## 4. The two rule changes

**4a. The short point.** Today the shape rule reads any one-handed weapon
whose last zone is pointed and piercing as a one-handed spear (`spear1`):
long thrusting swings and the base at the palm. The ice pick is not a
spear. New rule, in the three places the rule is written (the client's
`Attack.style`, the server's `wield::is_spear1`, `force::family` and
`force::is_thrust`): a weapon with **one** zone, pointed, under
`SHORT_MM` (0.4 m) long, is a dagger whether its zone is edged or
piercing. The dagger's stabs, carry and stored attack rows apply.

**4b. The pick.** Today a piercing zone pierces only on a thrust; swung, it
lands blunt. A pick's point stands across its haft, so it lands point
first on the swing. A piercing zone with `spikes` ≥ 1 (the field the
morning star's head already has: points standing out across the haft) is
a **pick head**: swung, it drives its point (the piercing rule, at its
`pierce_pm`); thrust, it lands blunt (the side of the head). The shape
rule does not read it as a spear (it is a hafted head: `blade2` swings,
the force model's hafted family). No new field, so no schema change.

## 5. The racks

- **(call)** A third row of places, five on each rack wall, the clone's a
  mirror of the player's as the other rows are: places 48..52 (the
  player's) and 53..57 (the clone's), after the torches' and pots'
  38..47, so no existing place moves. Items 38..47.
- **(call)** Where they hang is judged by eye on the keep's walls; the
  colossal sword and the glaive are too long to hang and stand on end
  against the wall.
- This adds rack places: **save format 77 → 78**. On the next start the
  server moves the stored arena aside and starts a fresh one (nothing is
  deleted).

## 6. Throwing and the rest

- Thrown: the épée tumbles; the ice pick flies point first (the dagger's
  shape); the pickaxe, the glaive and the colossal sword tumble.
- Wear, armour, stats and the readout need nothing new: they read the
  weapon's matter.

## 7. The flail (not in this batch)

What it needs, for the owner's design conversation: a head on a chain,
the chain a few linked segments simulated each frame on the client and
the server; the swing spins the head up and the blow's momentum is the
head's real speed and mass; the chain wraps a guard or a shield's rim and
goes round it; a parry meets the chain, not the head. The flail and the
morning star on a chain are the same thing with different heads.

## 8. Judge by eye

- Each new weapon in the hand, carried and on the rack.
- The ice pick stabs like the dagger and goes through skin and muscle to
  bone far more easily; it barely marks with a slash.
- The pickaxe's swing punches a deep narrow hole; plate turns it less
  than a mace's blow but more than a spear's thrust.
- The colossal sword is slow to start and slow to stop, and ruinous when
  it lands.

## 9. What was built (2026-12-07)

- The five rows in `game/src/arms.rs` (weapons, attacks, throws), ids
  `epee`, `ice-pick`, `pickaxe`, `glaive`, `colossal-sword`. Weights from
  the parts: 699 g, 116 g, 2739 g, 1777 g, 10111 g.
- **The short point** (4a): `Weapon::is_short_point` and
  `Weapon::is_spear_point` in `schema.rs`, read by `wield`, `force` and
  `live`; the browser's `Attack.style` and `Live.handMm` the same.
- **The pick head** (4b): `Zone::is_pick`; `strike.rs` drives its point on
  a swing and lands it blunt on a thrust; wear and the arena's matter
  (`stone.rs`) read a pick's swing as a point. A test
  (`a_pick_pierces_on_the_swing_and_the_ice_pick_on_the_stab`) pins both.
- **The racks:** places 48..52 (the player's) and 53..57 (the clone's),
  items 38..47, format 78. The bandage rolls of the spawn, which take the
  next free ids, moved up by ten. In the browser the third row
  hangs past the bow on each wall, 0.43 m apart from 4.2 m to 5.92 m out
  (the gate is at 6 m), at 1.95 m, so the glaive and the colossal sword
  hang clear of the floor; its own short bar.
- **Looks:** each drawn as itself (`Weapons` LOOKS), exported into
  `game/models/items.txt` (only the five added: a full re-export now
  fails on the torch's rag colour, which the export tool's classes lack).
  The pick head's pale tip is its `point` voxel, the rest of the head
  `face`.
- **The force model** derives the épée's, the pickaxe's, the glaive's and
  the colossal sword's clicked rows from their matter (the pickaxe and
  the glaive in the hafted family); the ice pick keeps its stored rows, as
  the dagger does. A strong enough body may take the pickaxe, the glaive
  or the colossal sword into one hand (stats 1c's unlock), as with the
  other great weapons.
- Not built: the clone choosing them (it keeps to the first row), the
  duel simulator's rows for them, the flail.

Tests: Rust library 1,178, server 82, arenas 4, all pass; client 1,686 of
1,693, the 7 failing also failing before this branch (timing benchmarks
and three pose pins, not re-recorded).
