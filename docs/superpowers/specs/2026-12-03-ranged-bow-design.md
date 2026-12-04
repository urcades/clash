# Ranged, part 1: the bow

**Status:** approved by the owner 2026-12-03 ("Approve it").

Project 7 in `docs/BACKLOG.md`. This revises
`2026-11-15-projectile-weapons-design.md` (the "first design"), which was
approved before the force model, stats, blood and pain, voxel items and
armour existed. Where this document is silent, the first design stands
(above all its section 7, an arrow in a living body, which is the owner's
own). Where the two differ, this one wins. Throwing (the first design's
section 5) follows the bow, with its own short check.

Lines marked **(owner)** are the owner's answers (2026-12-03). Lines marked
**(call)** are the designer's, for the owner to check. Everything else is
left to the builder.

## 1. What the owner asked for

- **(owner)** The bow first, "as the foundation to the other
  dynamics/considerations"; throwing follows.
- **(owner)** **Physical force, with speed counted properly.** An arrow is an
  item with its real mass, and its hit goes through the force model's one
  rule. The rule gains what it lacks: a fast thing hits harder than its
  momentum says, since its energy grows with the square of its speed. "Speed
  seems crucial to the ideal mechanics of ranged weaponry. Ideally mechanics
  like shooting up to arc the shot, gather momentum downwards, etc. could
  extend from these considerations." The longbow, the crossbow and later
  firearms come from the same rule, with no figures of their own.
- **(owner)** **No crosshair.** The arc is the archer's to learn. "At most
  we could paint a small hit mark in the same way we paint melee weapon hit
  zones, but at greater distances, it'd be more of a hint than an actual aim
  helper."
- **(owner)** **The bow sets the speed, the body sets the draw.** A fully
  drawn bow looses at its own speed. Muscle decides how quickly the draw is
  reached, how long it can be held, and whether a full draw is reached at
  all; a bow too heavy for the body is never fully drawn, and its arrows
  come out slower.
- **(owner)** **Walk only while drawing.** No run, dash, jump or block;
  pressing block lets the draw down without loosing. The archer's own
  motion adds to the arrow.
- **(owner)** **Ten real arrows in a quiver.** Taking the bow puts a quiver
  of ten on the back, seen over the shoulder, one fewer each shot; no number
  on screen. Arrows stay where they land, and E held by one puts it back in
  the quiver. An arrow broken or ruined is not shot again. R restores
  everything.
- **(owner)** **The bow has its own place on the back**, with the quiver,
  beside the one sheathed weapon. The sheathe key changes over in one press,
  taking about as long as sheathing.
- **(owner)** **What a full-draw arrow gets through:** cloth and mail, a
  little shallower than bare skin; a wooden shield, its head out the back by
  a hand's width; plate turns it, save close and square on, where it may
  punch one hole and wound shallowly; the gaps in plate (armpits, inner
  elbows, backs of the knees, light plate's open face) take it as bare skin.
- **(owner)** **Just a little drag**: "enough where it doesn't matter most
  times, but matters a whole lot in larger levels/arenas, with varied forms
  of cover".
- **(owner)** **The angle matters**: an arrow or other point meeting armour
  or a shield at a shallow angle puts only part of its force in and skids,
  leaving a scratch; square on puts it all in. Rounded plate turns more than
  flat; an angled shield deflects better. Not on flesh.
- **(owner)** **The clone takes full part**, and chooses the bow itself
  (section 8).

## 2. Goals and non-goals

Goals
- A bow drawn, aimed by eye and loosed; an arrow that flies in the world
  under gravity and a little drag, can be dodged, and hits by the one rule.
- Arrows few and physical; they stay where they land and are fetched.
- The clone shoots, defends and chooses by the same rules.

Non-goals (this part)
- Throwing, the longbow, the crossbow, firearms (later parts, same rule).
- Different arrowheads, fire, poison.
- Arrows meeting each other or loose pieces.
- Shooting while running, dashing or jumping.

Anti-goals (from the first design)
- An instant hit; aim assist or lock-on; a number on screen; a second
  damage rule; a clone that aims with knowledge the player lacks.

## 3. The things

- **The bow (call).** A wooden stave about 1.5 m, one more item on the rack
  (both racks, as every weapon). It needs two working hands: the off hand
  holds it, the other draws. It has a **draw weight** (the muscle a full
  draw needs) and a **full-draw speed** (start: 50 m/s), item data, so the
  longbow later is another row. Swung, it is a light wooden stick: a weak
  blunt blow, and it can be broken (it is wood, voxels and all).
- **Arrows (call).** Real items: a wooden shaft about 0.75 m, a steel point,
  fletching drawn only; about 30 g. Ten stand in the quiver.
- **The quiver** is a worn place for arrows, as the bandage belt is for
  rolls. A blow through an arrow in it knocks it loose (the belt's rule).

## 4. The force of fast things

**(call, the core change)** The force model's one rule is momentum: mass
times speed. A point's penetration in life follows energy, which grows with
speed squared. So:

- A contact's force is its momentum times a **speed factor**: 1 at or below
  `force.fast_mm_s` (start: a little above the fastest a swung or thrust
  weapon reaches, so every melee blow and every pin stays exactly as it is),
  and speed / `force.fast_mm_s` above it. A fast thing's force then grows as
  its speed squared, as its energy does.
- It applies to any contact, not only arrows: whatever is fast enough. Today
  nothing held reaches it.
- An arrow's force is then its mass × its speed at the moment it meets
  something (after gravity and drag) × the factor. Its steel point carries
  the point rules that exist (keenness, `pierce_pm`, the armour point rule).
  The seed is tuned so section 9 holds; if `force.fast_mm_s` can't be set to
  leave every melee pin untouched, the builder stops and reports.

## 5. Shooting

- **The draw.** With the bow held, holding either attack button nocks and
  draws; releasing looses. The draw is a charge from 0 to full.
  - **(call)** Time to full draw: `shot.draw_ms` (start 900) × the bow's draw
    weight / the body's muscle, never less than `shot.draw_min_ms` (500). A
    body whose muscle is below the draw weight × `shot.reach_pm` (start 700)
    never reaches full: its draw stops at muscle / that, and the arrow leaves
    at that share of speed.
  - Holding a draw costs wind, more for a weaker body; when wind runs out the
    draw falls back (the arrow is not loosed).
  - The speed at loosing is the full-draw speed × the draw's share (the least
    that looses is a quarter draw), plus the archer's own velocity.
  - Between shots the next arrow is nocked in `shot.nock_ms` (600).
- **While drawing:** walking pace only; no run, dash, jump or block; the body
  turns with the look. Block lets the draw down. A hand that stops grasping
  drops the bow and the arrow falls.
- **Aim.** The arrow leaves along the look. **No crosshair.** **(call)** A
  small hit mark is painted where the arrow would land at the current draw,
  drop included, on whatever is in its way (a body, a shield, the floor, a
  wall), in the style of the melee hit zones; it is a fixed small size in the
  world, so far off it is a speck. A tuning switch turns it off.
- **Up close.** The bow goes on the back with the quiver; the sheathe key
  changes over between the bow and the sheathed weapon in one press.

## 6. Flight

- **(call, as the first design's section 11)** The server stamps the draw's
  start, checks the loosing (holds the bow, has an arrow, hands work, the
  draw's share by its own clock) and takes the arrow from the quiver; the
  browser flies it and reports what it meets; the server resolves the hit as
  a strike with that arrow as the weapon.
- **In flight:** real gravity (9.81 m/s²), and a little drag. **(call)**
  `shot.drag_pm` per metre, so a full-draw arrow keeps about 97 % of its
  speed across this room's 24 m. A heavier arrow, or a faster one, keeps
  more by the same rule (drag proportional to speed squared over mass).
  Stepped finely enough that no body or blade is skipped.
- **A lob** gathers speed as it falls, and hits by its speed at the end.

## 7. Landing

- **On a body:** a strike by section 4 at the point where it meets, along
  its flight. On armour and shields, the angle rule below first.
- **The angle (owner).** Against armour (any worn piece) and a shield: the
  share of the arrow's force that goes in is the cosine of the angle between
  its flight and the surface's outward direction there (the surface read from
  the struck voxel's neighbours), and if that share is below
  `shot.skid_pm` (start 500, about 60° off square) it skids: a mark on the
  voxel, the arrow drops or flies on deflected. Not applied on flesh.
- **Shields and guards:** a weapon or shield in its line meets it by the
  clash rule, with its true small weight, so any blade in the way stops it.
  A point that beats a shield goes on and wounds what lies behind; the arrow
  stays in the shield.
- **The room:** the floor is packed earth (arrows stick at the angle they
  came in); walls are stone (the arrow drops, its point may be marked or its
  shaft snapped); the racks' and stands' wood holds a point.
- **Sticking:** at least `shot.stick_voxels` (2) deep, it stays at its depth
  and angle; less, it falls beside. Through a thin part with force left, it
  stays through it.
- **In a body** it stays, moves with the part, and comes off with it. In this
  part it does only that and its wound; the first design's section 7 (the
  plug, the hindrance, pulling, tearing) is slice 3.
- **Fetching:** E held by a stuck or lying arrow puts it in the quiver (if
  worn and not full).

## 8. The clone

**(owner, the designer's guess accepted)**
- **Facing your bow:** it closes at its fastest, weaving rather than in a
  straight line, behind its shield if it has one, and at its stand dresses
  against arrows (mail and plate on chest and legs).
- **With a bow:** it keeps 5 to 12 m off, draws fully, aims by the arc and a
  simple lead for a moving player with a human spread (`clone.aim_mrad`,
  start 25), and can miss. It shoots the legs when your chest is behind a
  shield. Inside 5 m it changes over to its sheathed weapon.
- **Choosing:** it takes the bow from the rack as it chooses any weapon, by
  its score against you: likeliest when you are slow, unshielded or far off.
- **Arrows:** it fetches them when it runs out; it pulls arrows out of itself
  when it has room, once lodged arrows exist.

## 9. What the numbers must reproduce

**(call: the first design's guesses, kept, for the owner to correct by
play)**

| Shot | What should happen |
|---|---|
| Full draw, bare chest, 10 m | Through the ribs into a lung or the heart: as deep as a fully charged spear heavy |
| Full draw, thigh | In to the bone and lodged |
| Full draw, head | Through the skull: dead |
| Half draw, bare torso | Stops in muscle, lodged, no organ |
| Full draw, round wooden shield | Through, head out the back a hand's width |
| Full draw, iron-faced kite shield | Sticks or drops; not through |
| Full draw, cloth or mail | Through, a little shallower than bare |
| Full draw, plate, close and square on | One hole, a shallow wound |
| Full draw, plate, far or off square | Turned or skids; a scratch |
| Against a raised weapon | Stopped if the blade is in its line |

The owner's picture is the test: an archer with ten arrows against an
unshielded fighter 10 m off usually wins or cripples before contact; against
the kite shield the archer needs the legs or a second weapon.

## 10. Build, in playable slices

1. **The bow.** The stave, the quiver and ten arrows; the draw by muscle;
   loosing; flight with gravity and drag; the speed factor; hits on bodies by
   the one rule; sticking in bodies, the floor and wood; fetching with E; the
   hit mark; walk-only and block's let-down; the change-over on the back. The
   clone does not use the bow yet; a test aid in the tuning panel makes it
   stand still or walk at you.
2. **Armour and shields.** The angle rule, shields and guards in the way,
   arrows through cloth and mail and (close, square) plate; section 9's rows
   as tests.
3. **Lodged.** The first design's section 7: the plug, the hindrance,
   pulling, tearing.
4. **The clone.** Defending, dressing against arrows, choosing and shooting,
   fetching, pulling.

Then throwing, with its own check against this.

## 11. Constraints

- One rule for both bodies; one transaction per request; no floats stored.
- Every melee pin holds (the speed factor is 1 below `force.fast_mm_s`).
- New numbers are tuning knobs (`shot.*`, `force.fast_mm_s`, `clone.*`) or
  item data (the bow's draw weight and speed, the arrow's mass).
- Keys: the bow uses the attack buttons, block, the sheathe key and E; no new
  key. Test aids go in the tuning panel.
- Works in all three views; the overhead view aims at a hovered spot.

## 12. Done means

The owner takes the bow, sees ten arrows over the shoulder, draws (slower
with a weak body, never full with too weak a one), learns the drop by
watching where arrows land, and puts a full-draw arrow through a bare chest
at 10 m. Arrows stand where they fell and go back in the quiver with E. Up
close one press brings the sword. Later slices: plate turns arrows unless
close and square, an angled shield skids them, an arrow in the thigh limps,
and the clone shoots back.
