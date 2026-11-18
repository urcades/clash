# The force model: design

2026-11-18. Backlog project 3. Status: awaiting the owner's approval.

## Why

A blow's force today is a hand-written number per weapon and attack
(`Attack.base_momentum`: broadsword light 88, heavy 500), nudged by a roll, the
attacker's running speed and the charge. The weapon's real weight plays no
part, and a weapon does nothing at all outside a clicked swing.

The owner wants weapons to behave as the matter they are made of:

- "I want weapons to enable distinct types of attacks or movement following
  their material properties - fighting with a katana should feel fleet-footed
  and allow for very rapid dashs, and over-head downward slashes to feel super
  fast. Using a sledgehammer should feel slow but brutal when it connects.
  thrusting/stabbing weapons should be easier to use while tired, as a fighter
  simply needs to push/walk forward to drive the point of their weapon into an
  enemy."
- "the movement of the camera/look alone should contribute to attack momentum
  or swings or attacks - like if i simply hold a spear brandished in front of
  me, without explicitly clicking the attack button, i should be able to drive
  it into opponents, or the environment - i should be able to "swing" a blade
  by moving the direction my player is looking, and if the sharp edge catches
  something, it should cut."
- Earlier (backlog): "both the material/weight and the actual actor's strength
  + movement + momentum should factor into clashes, and fighting in general",
  and the test case: "an overhead axe swing, maximally charged, done from a
  leap or ground above an opponent, could literally cleave the opponent in
  two".

## The one rule

**A held weapon is always live.** Every point on it has a real speed in the
world. That speed can come from a clicked swing, from walking, dashing or
falling, from turning the view, or from the other body's own motion (speed is
relative). When an edge, a point or a blunt face meets something, what happens
follows from the weapon's mass behind that point and that speed. A click is one
way of moving a weapon, not the only moment it can hurt.

From that rule:

- the tired thrust: hold the point out and walk; the legs supply the speed;
- the leap attack: falling speed adds to the blade's;
- an enemy who runs onto a braced spear drives it into themselves;
- the sledgehammer is slow to get moving and terrible when it lands.

## Goals

- A blow's momentum is the weapon's mass (where the blow lands along it) times
  its real speed there, plus the body's own motion. No hand-written force.
- A weapon resists being moved according to its mass and where the mass sits.
  The view stays free; the weapon trails behind it and catches up as fast as
  its weight allows (owner's choice). That lag is seen, and it is the swing.
- Swing timing follows from the same facts: light and balanced near the hand
  is quick; heavy at the far end is slow to start and slow to stop. A downward
  swing is helped by gravity, an upward one fights it.
- Effort costs wind in proportion to the work of moving the weapon; a thrust
  driven by the legs costs little.
- What is carried burdens the feet: steps and dashes are quicker with a light
  weapon.
- Every meeting of two weapons counts, whatever caused it: each is stopped or
  knocked aside by mass and speed.
- The clone lives under every rule the player does.

## Non-goals

- Armour, and balancing weapons against it. The owner: the katana is meant to
  be superior when neither fighter is armoured and "close to useless" against
  armour; heavy weapons become "extremely viable when we introduce armor".
  Heavy weapons are therefore not propped up here.
- Stats. Strength is a single figure in this project; the stats project turns
  it into a per-body value (see "What plugs in later").
- Sharpness as a property of an edge, weapons that dull, chip or break (items
  as matter).
- Damage to the walls and floor.
- New swing animations for the great weapons.

## Anti-goals

- A flick of the mouse giving a heavy weapon absurd speed.
- The game fighting the player's mouse: the view never slows or drags.
- Feel that comes from per-weapon authored numbers. A new weapon must behave
  correctly from its parts alone.
- A weapon that merely happens to be in the way defending as well as a
  deliberate guard.
- Hurt from a slow brush. The existing cut and crush thresholds decide.

## Constraints

- The server decides every blow. Today the browser sends a strike request
  carrying the weapon's swept path as timed samples (`strike::Request.path`,
  `span_ms`) and the server resolves it; the live weapon should travel the
  same road, with the path's own speed replacing the authored force.
- Pinned fixtures are never re-recorded without the owner. Slice 1 must move
  none. Slice 2 moves the sword's by design and stops for approval first.
- No new tuning knob, save-format bump or schema bump without asking. This
  project needs at least one knob (the arm's strength) and will ask when it
  gets there.
- Every clone change is proven with the headless duel simulator.
- The owner's method: playable slices on 8095, judged by play.

## Approaches considered

How the weapon is made to trail the view:

1. **A spring.** The weapon chases the look direction with a stiffness and
   drag written by hand per weapon. Quick, but the feel is authored numbers
   again.
2. **Limited strength against real inertia (chosen by the owner).** The arm
   can push only so hard. How fast the weapon turns follows from that push and
   from how hard the weapon is to turn, computed from its parts (each part's
   mass and distance from the hand). No per-weapon feel numbers; strength is
   the size of the push.
3. **No visible lag, only a cap** on how much speed counts for heavy weapons.
   Cheapest, but the weight is never seen.

## Design

### The weapon's inertia

Each weapon row already lists its parts (span along the weapon, cross-section,
material) and each material has a density, so each part's mass is known
(`arms::part_g`). From them, per weapon and grip:

- its mass;
- its balance point (distance of the centre of mass from the hand);
- how hard it is to turn about the hand (the sum of each part's mass times its
  distance from the hand squared).

Two hands on a weapon push harder and from two places, so a two-handed grip
turns the same weapon faster.

### The trailing weapon

The held weapon has a direction of its own. Each frame the arm pushes it toward
where the carried pose would put it for the current view and body, with a push
no greater than the arm's strength; the weapon's turning speed changes by that
push divided by its resistance to turning. Gravity acts on its balance point.
The result is the weapon's real direction and turning speed.

- Light and hand-balanced weapons are where the view is almost at once.
- Heavy, tip-heavy weapons swing round late and overshoot a little.
- Tiredness weakens the push (wind already yields a strength figure:
  `strike::strength_pm`), so a winded fighter's weapon drags.
- The wrist turns the edge into the direction of travel, so a look-driven
  sweep leads with the edge (the builder's call, accepted by the owner unless
  played otherwise).

### Momentum from real motion

For a contact at a point along the weapon:

- its speed is the weapon's turning speed times the distance from the hand,
  plus the hand's own velocity (the body walking, dashing, falling), taken
  relative to the thing met;
- the mass behind it is what the weapon presents at that point (a tip-heavy
  hammer presents nearly all its mass at the head; a blade's tip presents a
  fraction), plus a share of the body's when the body is driving straight
  along the weapon (a thrust, a braced spear);
- momentum is the product, in the units the existing thresholds use.

Everything downstream of the starting momentum (cutting, crushing, bruising,
clashes) is unchanged.

### Meetings of weapons

Any two weapons that touch exchange momentum by mass and speed and each is
stopped or knocked aside. Guard and parry remain explicit defensive moves and
are better than chance: a guard is braced (it resists as if far heavier, as it
does today), a parry keeps its window and its reward. A weapon caught idle is
pushed around.

### Clicked swings

A click still plays the weapon family's keyed swing. The swing becomes a strong,
shaped push on the same live weapon: its timing stretches or shortens with the
weapon's resistance to turning and the direction against gravity, and its force
is whatever speed the weapon really reached. The authored force numbers retire.
Charge becomes a longer, fuller wind-up (more distance to gather speed), not a
multiplier.

### Wind and the feet

- A swing costs wind by the work done on the weapon.
- Carried weight slows steps and dashes. The lightest weapons leave them as
  they are today or quicker.

### What plugs in later

- **Stats:** strength is the size of the arm's push and of the legs' drive;
  mass is the body's share behind a thrust and its resistance to being knocked
  back; endurance is how long the push stays strong. Because the weapon's feel
  is computed and never authored, a stronger body simply handles every weapon
  faster, and "a strong enough fighter cleaves armour or a body with a light
  attack" (the owner's ruling) falls out of the same equation.
- **Armour and items as matter:** more materials for the thing met.
- **Higher ground and leaps:** already covered; falling speed is speed.

## Build, in playable slices

1. **The live weapon.** Outside of swings, the held weapon trails the view and
   body with real inertia and gravity, and cuts, pierces or bruises the other
   body by its real speed. The spear brandished and walked in; the blade swung
   by looking. Clicked swings untouched, so no pin moves. The clone holds its
   weapon under the same rule and is hurt by walking onto a point.
2. **Clicked swings on the same footing.** Force from real mass and speed,
   timing from the weapon; the authored force retires. The sword's pins are
   re-recorded here: stop and get the owner's approval with the before and
   after figures first.
3. **Every meeting of weapons counts,** with guard and parry kept as the better,
   deliberate defence.
4. **Wind cost and the burden on the feet,** including the cheap tired thrust
   and the katana's quick dash.
5. **Walls and floor:** a point that sticks, an edge that stops.

The owner plays each slice on 8095 before the next begins.

## Left to the builder

- The exact equations and their integer forms on the server.
- How the browser reports a live contact (a path of its own, or a variant of
  the strike request) and how the server refuses a claimed speed the weapon
  could not have reached.
- How often a live contact may land on the same spot (a resting edge must not
  saw through a body frame by frame).
- How the trailing weapon and a keyed swing blend when a click comes mid-turn.
- What the clone's mind needs to know so that it neither ignores a point held
  at it nor freezes in front of one.

## Calls made here, for the owner to check

- The edge turns itself into the direction of travel.
- Charge becomes a fuller wind-up, not a multiplier.
- One strength figure for both fighters until stats exist.
- No independent review of this document before building, in keeping with the
  playable-slice method.
