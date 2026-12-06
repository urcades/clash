# Ranged, part 2: throwing

**Status:** approved by the owner 2026-12-05 ("I approve, let's do it").

Project 7, after the bow (`2026-12-03-ranged-bow-design.md`, merged
2026-12-05). This revises the first design's section 5
(`2026-11-15-projectile-weapons-design.md`), as the bow design said it would.
Where this document is silent, the bow design stands: its flight, its
landing, the angle rule, plate, shields, sticking, lodged items, pulling and
tearing all apply to a thrown thing as to an arrow.

Lines marked **(owner)** are the owner's answers (2026-12-05). Lines marked
**(call)** are the designer's, for the owner to check.

## 1. What the owner asked for

- **(owner)** **The thing sets the shape, the body sets the speed** ("Yeah
  this all feels good"). A dagger flies point first, a sword tumbles. How
  fast a thing leaves the hand follows from the body's muscle and the
  thing's weight and balance, not a speed written per weapon: a strong body
  throws a spear harder, a heavy weapon goes slower and shorter. The
  wind-up fills the same ring as the melee charge and the bow's draw.
- **(owner)** **Y throws** ("Y is fine for now"). Hold Y and a hand's attack
  button to wind up; let go of the button to throw what that hand holds,
  along the look. Y alone does nothing.
- **(owner)** **The clone throws too**: "let's try to keep all player
  capabilities and enemy capabilities 1:1 moving forward".
- **(owner)** **Only what is held, for now**: "throwing only what's held for
  now, with dedicated throwing weapons happening later seems good". No
  throwing knives or strap in this part.

## 2. Goals and non-goals

Goals
- Any held weapon or shield can be thrown, and flies and lands by the bow's
  rules, by its own shape, mass and point.
- The throw's speed comes from the body and the thing, never from a table.
- The clone throws, dodges and picks up by the same rules.

Non-goals
- Throwing knives, a strap, javelins as their own items (later).
- Catching, or knocking a thrown thing aside with a parry (a parry knocks it
  away as the first design says, if the existing parry already meets it;
  nothing new is built for it).
- Throwing loose pieces, cut-off limbs or armour pieces.

Not thrown: the gloves, a bare fist, the bow.

## 3. The throw

- **The wind-up.** Y held with a hand's attack button winds that hand back:
  the ring fills as it does for a charge. Letting go of the button throws;
  letting go of Y first, or block (F), lets it down without throwing.
  While winding up the body walks, as while drawing.
- **(call) The speed.** The force model already knows how hard the arm can
  push and how hard each weapon is to move (its mass and where the mass
  sits, `arms::part_g`). The throw's speed at full wind-up is what that push
  brings the weapon's balance point to over the throwing arc, times the
  wind-up's share; plus the body's own motion. A two-handed weapon thrown
  with two hands pushes as two hands. The builder tunes the arc (one knob,
  `throw.arc_mm`) so a default body reaches about the first design's figures:
  dagger 18 m/s, spear 16, sword 11, mace 10, shield 9. A sledgehammer or
  zweihander flies slow and short, and a stronger body throws everything
  faster, by the same rule.
- **(call) The shape.** How a thing leaves the hand is one data row per
  weapon family, the one authored fact about a throw: **point first** (the
  dagger, the spear: no tumble, the point leads), **end over end** (swords,
  axes, maces, hammers: a spin about the balance point, from the same throw
  every time, so its attitude at each distance follows from its spin and its
  flight time and a practised thrower can learn where a sword arrives point
  first) or **flat** (shields, spinning about their face). The spin's rate
  comes from the throw's speed and the thing's length.
- **(owner, first design)** A two-handed hold throws with the main hand.
  The thrower is without what was thrown until it is picked up.

## 4. Flight and landing

- **Flight** is the bow's: the browser flies it under gravity and drag
  (drag by the thing's own mass and size), stepped finely, and the server
  judges the throw and the hit. It can be dodged.
- **Landing** is the bow's, by whatever part arrives first: a point (the
  angle rule, plate square on, shields, sticking, lodged), an edge (a cut by
  the existing edge rules), or a blunt face or rim (a blow). Force is the
  bow's: mass × speed × the speed factor (`force.fast_mm_s`), so nothing
  thrown is authored.
- **(call)** A point that lodges in a body stays by slice 3 of the bow:
  plugs, hinders, can be pulled with E (the weapon then goes to the hand
  that pulled, if free, else drops), and is torn by a blow across it. A
  thrown spear lodged in a leg is a limp, as an arrow is.
- **Picking up.** A thrown weapon lying or stuck is picked up as any weapon
  on the floor is today.

## 5. The clone

**(owner: 1:1)**
- **(call) When it throws:** you are 4 to 10 m off and keeping away, it has
  no bow in hand, and what it holds is worth throwing: its spear, a dagger,
  or its held weapon when it has another sheathed. It never throws its only
  weapon at close range. After a throw it draws its sheathed weapon and
  closes, or goes to pick up what it threw.
- **(call) Facing your throw:** when it sees you wind up, it sidesteps, or
  raises its shield if it has one (as it does when you draw).
- It aims by the bow's aim code (the arc, a lead, `clone.aim_mrad`), and can
  miss.
- It pulls a thrown point out of itself as it does an arrow.

## 6. Build, in playable slices

1. **The throw.** Y and a button, the wind-up ring and the let-down; the
   speed by the arm's push; the three shapes; flight and landing by the
   bow's rules; lodged and pulled; picked up. The clone does not throw yet;
   `clone.aid` holds it still or walks it at you.
2. **The clone.** Throwing by section 5, dodging and shielding against your
   wind-up, picking up, pulling; the duel simulator runs throwing duels.

## 7. Constraints

- One rule for both bodies, and every capability the player has the clone
  has (the owner, 2026-12-05).
- No melee pin moves: the throw is a new strike entry, and the speed factor
  already leaves every melee contact as it is.
- New numbers are tuning knobs or weapon data rows; a format bump moves the
  stored arena aside.
- Every clone change is proven with the headless duel simulator.

## 8. Done means

The owner can throw anything held with Y, see it fly by its shape, have a
spear lodge in the clone's leg and watch it limp, miss a sword that arrives
flat, and face a clone that throws its spear when kept off and dodges a
wind-up, on 8095.
