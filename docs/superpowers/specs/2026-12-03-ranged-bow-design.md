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
| Full draw, plate, square on (2026-12-05) | Through the plate and into the body, a little shallower than mail |
| Full draw, plate, off square | Part of the force by the angle rule; past about 60° it skids, a scratch |
| Half draw, plate | Dents or sticks; not through |
| Half draw, bare head (2026-12-05) | Into the skull and the brain: dead or down |
| Against a raised weapon | Stopped if the blade is in its line |

**Revised after the owner played slice 1b (2026-12-05), for slice 2:**

- **(owner)** "I think fully-drawn bows should absolutely penetrate plate
  when shot at straight on." This replaces "close and square on, one hole, a
  shallow wound" (section 1, and the plate rows above): range no longer
  matters except through the speed the arrow has lost, which in this room is
  little. Off square, the angle rule (section 7) still takes its share.
- **(owner)** "head shots with the current rules also don't seem to do as
  much damage as I'd expect." The head rows above stand: a full draw kills,
  and **(call)** a half draw that reaches the brain kills or drops. Slice 2
  starts by measuring real head shots (draw, distance, where on the head,
  helm or none) and finding why play fell short of the table; the cause is
  fixed there and reported before anything is tuned. **(guess)** likely
  causes: shots that strike the skull at a slant and stop in bone, a hit on
  the head that the brain rules don't count as deep enough, or a helm from
  the stand.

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
1b. **The draw seen** (section 13): the draw pose, the charge meter, the
   loose, and a flight that can be seen.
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

## 13. Slice 1b: the draw seen

**Status:** approved by the owner 2026-12-04 ("Approve it").

Added 2026-12-04 after the owner played slice 1: "there was no player
animation drawing back the bow, no circle "draw" indicator, no animation of
the arrow actually being loosed and traveling to its target - it felt
hitscan when i played". The flight was real (50 m/s, about 0.2 s across
10 m), but a 4 mm shaft going straight away from the eye, with no pose
before it, reads as an instant hit. Nothing here changes the rules of the
draw, the flight or the hit; it only shows them.

- **(owner)** **The draw meter.** "we already show an indicator for
  charging physical attacks, I think pose + circle indicator seems
  appropriate". The draw uses the melee charge meter as it is (`Hud`: the
  ring round the centre dot that fills a turn and closes with a halo at
  full). Its fill is the draw's share of full; a bow too heavy for the body
  stops short and never closes the ring. When wind runs out and the draw
  falls back, the ring falls back with it. This revises section 5's "No
  crosshair" for the draw only: the hit mark stays as it is.
- **(owner)** **The arrow seen in flight**: "both would be good additions".
  - **A streak**: a short trace behind each flying arrow along the path it
    has really flown, about 40 cm long, fading over a frame or two. It is
    drawn from the flight's own steps, never ahead of the arrow. A lob shows
    its curve; a shot across the view shows its line. **(call)** Its length
    and fade are tuning knobs.
  - **A brighter arrow**: the fletching a pale, easily seen colour, and the
    arrow in flight drawn no thinner than about a pixel and a half however
    far off it is. **(call)** Only in flight; a stuck or lying arrow is drawn
    at its true size.
- **(call)** **The draw pose.** Holding the bow, the bow arm is straight
  toward the look and the string hand sits at the string. As the draw grows
  the string hand pulls back toward the jaw, and the string bends back with
  it; an arrow lies on the string from the nock until it is loosed. Held at
  full draw past the time the wind allows comfortably, the hands tremble a
  little. A let-down (block) eases the string hand forward again. It is the
  same pose for either body, from the same draw state, so the clone's draw
  shows when it takes the bow (slice 4). In first person the string hand
  and the arrow are seen moving back past the view's edge.
- **(call)** **The loose.** On loosing, the string snaps forward in a frame,
  the string hand opens and drops back a little, and the bow arm kicks
  forward and down slightly, then settles. The next arrow comes to the
  string over `shot.nock_ms`, drawn from the quiver by the string hand.
- **(call)** No sound yet; the game has none.

Not in 1b: the bow's own limbs bending (the stave stays straight), and an
arrow seen passing out of a body it went through (slice 3).

## 14. Slice 3: lodged

**Status:** approved by the owner 2026-12-05 ("I approve").

The rules are the first design's section 7 (`2026-11-15-projectile-weapons-
design.md`), the owner's own: an arrow in a body stays, plugs, hinders, can
be pulled, and is torn by a blow across its shaft. Slice 1 already keeps it
in the part and takes it along when the part comes off. This slice adds the
rest.

- **Plugs.** While it is in, the wound it made bleeds one level lower (as
  one bandage roll would), and that wound cannot be wrapped.
- **Hinders** (the first design's knobs): in a thigh or shin, a limp at
  `lodged.leg_pm` 600 of walking pace with no run or dash, and half that
  again with both legs hindered; in an upper arm or forearm, that hand's
  blows start at `lodged.arm_pm` 600 of their force, its guard holds less,
  and it cannot draw a bow; in a hand, it cannot grasp; torso, hips, neck
  and head have no hindrance of their own.
- **(owner)** **Pulling is E**: "E works I think, it's like a general
  purpose "use" button". Held for `lodged.pull_ms` (1500) with a working
  hand that can reach the part (the bleeding design's reach rule: not a hand
  on the same arm), at the same costs as wrapping: no attack or block, a
  slow walk, and a blow interrupts. Done: the hindrance ends, the wound
  bleeds at its full level, and the arrow goes to the quiver if one is worn,
  else it is dropped.
  - **(call)** Which E: plain E held (no click) pulls an arrow in your own
    body first; with none in you it fetches a lying arrow as now. E + a
    click still takes from the racks and the stands, so nothing there
    changes.
  - **(call)** Which arrow: the one that hinders most (a hand, then a leg,
    then an arm), then the one with the worst wound. One arrow a hold.
- **Torn.** A blow whose path crosses a lodged shaft raises its wound's
  bleed by one level (to grave at most) and snaps the arrow. The head stays
  in: it still plugs and hinders, can still be pulled, and is not shot
  again. The broken shaft falls as a loose piece.
- **From the fallen.** Plain E held beside a fallen body pulls its arrows,
  one a hold, as it takes a bandage roll.
- **(call)** The clone does not pull its own arrows until slice 4, but it is
  plugged, hindered and torn by the same rules from now on.

## What was built: slice 1

Plan: `docs/superpowers/plans/2026-12-03-bow-1-the-bow.md`. Built whole:
1a, then 1b (the hit mark, the overhead aim, and, after the first report,
the change-over on the back).

**What is there**

- **The bow** hangs on both racks: the player's at place 36 (two places
  beyond place 0, high), the clone's at 37, mirrored. It is a wooden stave
  1.5 m long (598 g), two-handed, a light blunt stick if it meets anything.
  Its draw weight (1000, the default body's muscle) and full-draw speed
  (50 m/s) are a `bows` row, so a longbow is another row.
- **The quiver** is ten real arrows (item ids from `shot::FIRST`) that go
  wherever their bow goes: on the rack, in the hands, on the back. With the
  bow in hand or on the back they are drawn over the right shoulder, one
  fewer each shot. No number on screen.
- **The draw**: with the bow held in both hands, either attack button nocks
  and draws (the server stamps the start); letting go looses. Time to full:
  `shot.draw_ms` 900 × draw weight ÷ muscle, never under `shot.draw_min_ms`
  500. A body under `shot.reach_pm` 700 of the draw weight never draws
  fully. Under `shot.least_pm` 250 of a draw nothing looses. The next arrow
  is nocked after `shot.nock_ms` 600. Holding costs wind (`shot.hold_wind`
  40 a second at full draw, × draw weight ÷ muscle) and no wind comes back
  while drawing; out of wind the draw falls back.
- **While drawing**: walk only (no run, dash or jump). Block (F) lets the
  draw down. Locked or knocked open lets it down too.
- **The speed factor**: a live contact's force (and an arrow's) is × speed
  ÷ `force.fast_mm_s` above that speed. Set to 40 m/s (see the numbers).
- **Flight**: the browser flies the arrow under 9.81 m/s² and `shot.drag_pm`
  1270 (a full-draw arrow keeps about 97 % over 24 m), in steps of 5 cm.
  It tests both the clone's body and its held weapons on each step.
- **Hits**: a strike with the arrow as the weapon (`strike::apply_shot`):
  its mass × the speed its path shows (held to what its loosing allows)
  × the factor; the steel point's keenness (`pierce_pm` 250) and the
  armour point rule as they are. No cadence, no guard lowered, no roll.
- **Sticking**: two or more voxels deep (`shot.stick_voxels`) it lodges at
  the deepest, along its flight, in the part's frame: it moves with the
  part, goes with it if the part is cut off, and with a dead clone's
  corpse. Less, it lies on the floor below. The floor is packed earth (a
  steep enough arrow sticks, sunk by its speed); the walls are stone (it
  drops at their foot); the racks' wall is wood (a point sticks).
- **Fetching**: hold E by an arrow stuck or lying in the room, with the bow
  held or on your back: it goes back in the quiver (not into a full one).
- **A reload mid-flight**: the arrow lies where it was loosed. **R**: both
  bows home, ten arrows each, every other arrow gone.
- **Aim**: no crosshair, and the melee reticle is not shown while a bow is
  held. While drawing, a small red mark (4 cm, fixed size in the world) sits
  where the arrow would land now, drop included, on a body, a weapon, the
  floor or a wall (`shot.mark` 0 turns it off). Overhead, the bow aims at
  the hovered part, else at chest height over the floor under the cursor.
- **Test aid**: `clone.aid` in the tuning panel: 0 as ever, 1000 the clone
  stands still, 2000 it walks at you; neither strikes.

**The numbers, measured**

- The fastest melee contact in any test that pins an outcome: 13.6 m/s
  (a live contact). The live bound test reaches 40.1 and 55.7 m/s but pins
  only that two equal paths judge equal. Recorded clicked swings' tips reach
  35.1 m/s (a two-handed mace slash), but a clicked strike's force does not
  come from speed. The arm alone whirls the fastest weapon's head (the
  dagger's) at 35.8 m/s. `force.fast_mm_s` is 40 m/s: above all of these.
  In play a live contact made while dashing can still pass 40 m/s and is
  then a little harder than before; nothing in the tests does.
- At 40 m/s the factor gives a 50 m/s arrow only × 1.23. A 30 g arrow then
  carries 71 units, and bone asks 115 whatever the point: it stopped at the
  ribs and the skull. So the seed arrow is a war arrow, **64 g** (a 10 mm
  shaft and a 15 g point), not the design's 30 g. The other way was a lower
  `force.fast_mm_s` (about 20 m/s with 30 g). **(owner, 2026-12-04)** "Keep
  64 g": the arrow stays 64 g, `force.fast_mm_s` 40 m/s.
- Section 9's bare rows, as tests (`game/src/shot.rs`), 10 m off, full draw
  151 units, half draw 60:
  - full draw, chest: through the ribs into a lung (5 lung voxels), 240 mm
    deep; a fully charged spear heavy by the same measure: 240 mm. Lodged.
  - full draw, thigh: to the bone (and through the leg), lodged.
  - full draw, head: through the skull into the brain: dead.
  - half draw, chest: skin, fat, muscle, stopped at the rib; no organ;
    lodged.

- **The change-over** (format 60, `Place::OnBack`): the bow has its own
  place on the back, beside the one stowed weapon, and its quiver stays on
  the back with it. The server's rule (`rack::stow` and `rack::draw`, for
  both bodies): Q with the bow in hand puts it on the back and draws what is
  stowed into the hand, in one move; Q with that weapon in hand and the bow
  on the back puts the weapon away and takes the bow in both hands; Q with
  the bow in hand and nothing stowed puts it on the back, hands empty; Q
  with empty hands, nothing stowed and the bow on the back draws it. Each is
  one `moves` row of both hands, `stow.move_ms` (sheathing's time). Plain Q
  and Q + a button both do it when a bow is in hand or on the back; without
  a bow Q does what it did. The bow on the back is drawn where a long
  stowed item goes, a hand's width further back. E still fills the quiver
  while the bow is on the back.

**What to try with the real keys**

- Put the sword home (E + click by its place, or put it down), walk to the
  left end of your rack and take the bow (it needs both hands free: with
  the sword in hand, E + the right button gives it up). See the ten arrows
  on your back.
- `clone.aid` 2000 in the panel (` key) brings the clone to you; 1000 holds
  it still. Hold a button to draw, watch the red mark, let go. Try a
  quarter draw, a full draw, a lob. F while drawing lets it down. Try
  running while drawing: you walk.
- Walk to a stuck arrow and hold E. Shoot the far wall by the clone's rack
  (wood: it sticks) and a bare wall (stone: it drops). R puts all back.
- The change-over: stow the sword (Q + a button), take the bow, then press
  Q: the bow goes on your back and the sword comes to your hand. Q again:
  back to the bow. Put the sword down and Q: the bow goes on your back with
  empty hands; Q again draws it. Fetch an arrow with the bow on your back.

**Not built, and not checked**

- The change-over: with a bow on the back, a plain Q no longer changes a
  held sword's grip (it changes over). There is no move animation when the
  bow comes off the back. The bow on the back is no solid: a blow passes
  through it (the stowed item is solid). A shield in the other hand
  refuses the change-over back (`the other hand is not free`).
- No draw pose: the bow is carried as a two-handed weapon and the arms do
  not draw it; no nocked arrow is drawn on the string; no sounds.
- An arrow does not hit its own archer, nor loose pieces; the stands do not
  hold a point (only the racks' wall is wood); arrows on the rack's quiver
  are not drawn while the bow hangs there.
- Shields and blades in its line stop every arrow and it drops (slice 2
  lets points through shields); armour is met by the existing point rules
  only (no angle rule).
- A body re-formed after a kill keeps arrows drawn in it where its old
  cells were.
- Checked in the browser only at about 1.5 frames a second (the pane was
  hidden): a loose, a landing on the far wall's wood, a lying arrow, a shot
  that lodged in the clone's right arm (its hand stopped grasping), the
  quiver drawn, the test aid. The hit mark was not seen at a readable size;
  the fetch with E and the overhead aim were not tried by hand. The
  change-over was seen both ways with a plain Q (sword stowed); the cases
  with nothing stowed were tested on the server and in `bow.test.mjs` only.

## What was built: slice 1b

Section 13, all of it, in the browser only. The server is unchanged except
for five new knobs (256 in all).

**What changed**

- **The draw meter.** The melee charge ring round the centre dot fills
  with the draw. Full draw closes it with the halo. A body that cannot
  draw fully never closes it. A let-down (F, or out of wind) eases the
  ring back with the string; a loose empties it at once. The hit mark is
  as it was.
- **The pose** (`Bow.pose`, the same for both bodies). Holding the bow in
  both hands and upright, the bow arm reaches straight along the look and
  the string hand sits at the string. As the draw comes back the string
  hand pulls back to the jaw, the torso turns its bow side toward the
  look (up to 30°, the head turning back so the face keeps to the look),
  and the string bends back to the string hand. An arrow lies on the
  string from the nock to the bow. Held at its most past
  `shot.tremble_ms` (2 s), the hands tremble a little. The pose eases on
  and off over 0.2 s (taking the bow, stowing it).
- **The loose.** The string snaps straight in a frame. The string hand
  opens and drops back; the bow hand kicks forward and down and settles
  (`shot.recoil_ms`, 250 ms). Over `shot.nock_ms` the string hand goes to
  the quiver over the right shoulder, comes back with the next arrow, and
  nocks it.
- **In first person** the bow stands a little left of the arrow and leans
  its top 15° to the left, so the middle of the view stays clear. The
  string hand and the arrow's end go back past the right edge of the view.
- **The arrow in flight** is drawn from the moment of the loose. Before,
  it was hidden (drawn in the quiver) until the server's floor frame said
  "flying": a round trip, often the whole flight. It is also drawn where
  it met a body until the server says where it lodged.
- **Never thinner than 1.5 px** in flight, its last 12 cm in a bright
  pale cream (the fletching). Stuck, lying and lodged arrows are drawn at
  true size only.
- **The streak**: a pale trace behind the arrow's tail along the path the
  tail really flew (the flight's own 5 cm steps), `shot.streak_mm` 400 mm
  long, fading back along its length, and fading out over
  `shot.streak_ms` (40 ms) once the arrow stops.
- **New knobs** (browser only): `shot.streak_mm`, `shot.streak_ms`,
  `shot.letdown_ms` (400: a full let-down's time), `shot.recoil_ms`,
  `shot.tremble_ms`.
- **Rendering**: a new thin-line pass (`Render`'s ribbons) draws the
  string, the arrows in flight and the streaks: a width in the world,
  never under a least in pixels, hidden behind what stands in front.

**What to try with the real keys**

- Take the bow. Without pressing anything: the bow arm is out along your
  look, the string hand on the string, an arrow on it.
- Hold a button: the string hand comes back past the right edge, the ring
  fills, closes at full. Hold on for a few seconds: the view of the bow
  trembles a little. F: the string eases forward, the ring empties.
- Let go at full: the string snaps, the bow kicks, the hand goes to the
  quiver and back with the next arrow. Watch the arrow leave: a pale trace
  behind it; shoot across the view (third person, V) to see its line.
- In the panel (`` ` ``) try `shot.streak_mm` 1000 and `shot.streak_ms`
  300 to see the streak plainly.
- The clone with the bow (if it takes one) stands in the same pose; it
  does not draw yet (slice 4).

**What deviates**

- The torso turn grows with the draw (none at rest). At rest with the
  shoulders square the string hand can reach the string; turned, it cannot.
- The rig's arms are short for the jaw anchor: at full draw the string
  hand stops about 4 cm short of the anchor (the joints' limits), and the
  string bends to where the hand is, so a full draw looks a little short.
  At rest the bow hand stops about 4.5 cm short of its grip (it reaches
  across the body). Pinned in `bow-draw.test.mjs` as under 5 cm.
- The arrow's fletching voxels keep the server's colour (already a pale
  cream, 206 200 182); the brighter fletching is the in-flight line's.
- The arms are solved by a small least-squares search over each arm's six
  joint angles (`Bow.armOnto`), not the melee code's two-bone solver,
  which could not bring the right elbow out and back within its limits.
- While the bow is in the pose, its solid (for clashes and the arrow's own
  hit test on the clone's held weapons) is still placed by the right hand
  as before; only the drawing moved.

**Not checked**

- In the browser only at about 1.5 frames a second (the pane was hidden).
  Seen: the rest pose in first person (bow out on the left, string hand
  at the string), a full draw (the ring closed with its halo, the string
  bent back past the right edge, the nocked arrow across the view), the
  frame after a loose (string straight, hand dropped, open), and the
  posed body in third person from behind (small). The arrow's flight,
  the streak, the 1.5 px line far off, the kick, the fetch from the
  quiver, the tremble and the let-down were not caught on a frame; they
  are tested in `bow-draw.test.mjs` only. No shader errors were logged.
- The clone's pose was not seen (the clone did not hold the bow).
- Overhead aiming with the pose was not tried.

## What was built: slice 2

Section 7's landing on armour and shields, and section 9's rows as
tests (`game/src/shot.rs`). Server and browser. Format 61, 261 knobs.

**Head shots first (measured, then fixed by the owner's choice)**

Measured on the server (`head_shot_probe`, ignored; run it with
`cargo test -p duel head_shot_probe -- --ignored --nocapture`). The
default clone has 105 brain voxels. Distance in the room changes
nothing (a full draw is 146 to 151 units from 5 m to 20 m). Bare head:

| Where | Full draw | Half draw |
|---|---|---|
| Forehead, square | through the skull, 6 brain gone: dead | stopped by the skull, skin only, drops |
| Brain's middle, square (the eye line) | 7 brain gone, no bone met: dead | 7 brain gone: dead |
| Face, eye level | through the cheekbone, 4 brain gone, 2 crushed: alive, awake | in the face, no brain |
| Face, mouth | through the face, no brain: alive | in the face, no brain |
| Side of the skull | through, 5 brain gone: alive, awake | stopped by the skull, drops |
| 30° down into the forehead | 9 brain gone: dead | stopped by the skull |
| 45° across | 5 brain gone, 2 crushed: alive, awake | 3 gone, 2 crushed: alive |
| 40 mm off the middle, square | through, 3 brain gone: alive, awake | 3 gone: alive |
| 60 mm off (the edge) | through bone only: alive | in the scalp |

Helms (before this slice): cloth and mail let every full draw through;
light plate turned every shot on the helm (its open face let the eye
line through); heavy plate turned all of them. A plate point then
needed 400 units; a full draw has 151.

The cause, in plain words:

- **The brain rule.** A body dies when more than 5 % of its brain is
  gone, and is knocked out when half is. An arrow is one voxel wide: it
  bores a line of 3 to 9 brain voxels. 6 or more kills; 5 or fewer
  leaves the clone awake and fighting with an arrow through its head.
  So a full draw kills only on a line through the brain's long middle
  (forehead square, or slanting down); through the side, the face or a
  little off the middle it does not. This is the main cause.
- **The skull stops a half draw.** Bone asks 115 units whatever the
  point (ruling Q43); a half draw has 60. It never gets into the brain
  except where no bone is in its line (the eye line).
- **A helm from the stand** turned every arrow (plate). Slice 2 changes
  that (below).
- Not a slant or bone problem for the full draw: the skull never
  stopped one.

Not fixed: both fixes need a new rule, which the owner should choose.
Options (none built): (a) a fast point's track through the brain
counts for more than its own voxels (a wound cavity: above
`force.fast_mm_s`, so only arrows; no melee pin moves); (b) a lower
share of brain lost kills or knocks out (moves melee pins); (c) for the
half draw, an arrow's point against bone needs a share of bone's yield
(a knob like `shot.plate_pm`), tuned so the half draw passes the skull
but still stops at the rib behind the chest's muscle. (c) alone does
not meet the row: a half draw in the brain bores 3 to 7 voxels, so it
needs (a) or (b) too. The test pinned from slice 1 (full draw, forehead
square, dead) still holds.

**(owner, 2026-12-05)** "a + c makes sense". Built:

- **(a) A wound channel** (`shot.brain` 3000). Each brain voxel an
  arrow bores counts as three toward the brain's loss: for each one, two
  more of the intact brain round its track (within two cells, the
  nearest first) are crushed as a stopped point crushes (gone, for the
  brain's rules). Arrows only (any draw: a half draw flies at 25 m/s,
  under `force.fast_mm_s`, and the half-draw row needs it too, so it is
  every shot, not only the fast). Two bored voxels kill; 3000 rather than
  the least that met the rows (2000), for room on a bigger head.
- **(c) The skull** (`shot.skull_pm` 450). An arrow's point needs 450
  per mille of the skull's yield: 52 units, under a half draw's 58 to 60
  (a quarter draw, about 30, is still stopped). **(call)** The head's
  bone only, not all bone: the ribs at the measured chest spot sit
  under skin and fat alone, so the momentum reaching a rib and the skull
  differs by under one unit, and no share of all bone lets a half draw
  through the skull and not the rib (it went into the lung at every
  share tried, 300 to 500). A 20 mm voxel of skull stands for a few mm
  of bone. The ribs keep their full yield: the half-draw torso row
  holds.

After (bare head, 10 m; brain voxels bored + crushed):

| Where | Full draw | Half draw |
|---|---|---|
| Forehead, square | 6 + 12: dead | 6 + 12: dead |
| Eye line, square | 7 + 14: dead | 7 + 14: dead |
| Face, eye level | 4 + 14: dead | 3 + 6: dead |
| Face, mouth | no brain: alive | no brain: alive |
| Side of the skull | 5 + 10: dead | 5 + 10: dead |
| 30° down | 9 + 17: dead | 7 + 15: dead |
| 45° across | 5 + 12: dead | 3 + 8: dead |
| 40 mm off the middle | 3 + 6: dead | 3 + 6: dead |
| 60 mm off (the edge) | bone only: alive | bone only: alive |

Helmed (full draw): every shot that reaches the brain through cloth,
mail, light or heavy plate kills. Heavy plate turns the shots 40 and 60
mm off the middle (too far off square on its curve). A half draw on a
light plate helm drops off the forehead and the side (the plate stops
it), and one 45° across gets 1 brain voxel through the open face: 1 + 2,
alive. Tests: `a_full_draw_into_the_brain_kills_wherever_it_enters`
(and a miss does not) and `a_half_draw_into_the_bare_head_reaches_the_brain`.

**What changed**

- **The angle rule** (`shot.skid_pm` 500). Where an arrow first meets a
  body's armour, the surface is read from the struck voxel's neighbours
  (the body's and the armour's cells within two cells, in the part's
  frame). The arrow puts in the cosine of its angle off square; the rest
  is lost. Under 500 (about 60°) it skids: a mark on that voxel, nothing
  else, and it drops. Not on flesh. Only arrows: melee blows meet armour
  exactly as before.
- **Plate** (`shot.plate_pm` 175). An arrow's point needs 175 per mille
  of what any point needs against plate (as the charged spear's
  `armour.lance_pm`): 70 units for light plate, 140 for heavy (two
  layers). A full draw (146 to 151 in the room) goes through either
  square on. Off square, the cosine first: light plate is passed up to
  the skid; heavy plate only within about 20° of square. A half draw
  (60) goes through neither: a mark, and it drops.
- **Cloth and mail**: as before (the existing point rule); through, a
  little shallower than bare.
- **Gaps in plate** were already bare skin (the armour is not there);
  light plate's open face takes an arrow as the bare face.
- **A blade in its line** stops it, as before (it drops).
- **A shield in its line**: the arrow puts in the cosine of its angle
  to the board (it skids under `shot.skid_pm`). What goes in passes the
  board if it reaches the face material's point threshold (one layer, as
  armour): wood 15 units, so the round shield is passed by any loose;
  the kite's iron face 320, so it never is. Through, it pays the
  board's cost and goes on with the rest, but only `shot.through_mm`
  (100 mm, a hand's width) past the board: what lies within that behind
  is wounded (the arm). The arrow stays in the shield.
- **An arrow in a shield** (`Place::InShield`, format 61): its tip and
  way in the shield's model frame, so it goes where the shield goes. The
  `arrows` block's line `4 <arrow> <shield> <x y z mm> <dir × 1000>`.
  The browser draws it with the shield while the shield is in a hand.

**Section 9, as tests** (10 m; units left once through the chest)

| Row | Test | Result |
|---|---|---|
| Full draw, bare chest | `a_full_draw_into_the_bare_chest_…` | lungs, right through, 146 left |
| Full draw, cloth / mail | `a_full_draw_goes_through_cloth_mail_and_plate_square_on` | lungs; 141 / 138 left |
| Full draw, plate square on | same | lungs; 137 left, light and heavy |
| Full draw, plate off square | `off_square_plate_takes_its_share_…` | 30° down: lungs, 14 left (bare 18); 70°: skids, a mark, drops |
| Half draw, plate | `a_half_draw_does_not_go_through_plate` | nothing through, drops (light and heavy) |
| Gaps | `light_plates_open_face_is_bare` | the open face as the bare face |
| Full draw, round shield | `a_full_draw_goes_through_the_round_shield_…` | through, head 98 mm out the back, stays in it, 1 voxel of the arm behind |
| Full draw, kite shield | `the_kite_shield_stops_a_full_draw` | stopped, drops, nothing behind |
| Against a raised weapon | `a_blade_in_its_line_stops_it` | stopped, drops |
| Full draw, head | `a_full_draw_into_the_brain_kills_wherever_it_enters` | dead wherever it reaches the brain; the mouth and the skull's edge miss it and do not kill |
| Half draw, bare head | `a_half_draw_into_the_bare_head_reaches_the_brain` | forehead and side: through the skull, dead |
| Half draw, bare torso | slice 1's test | still stops at the rib, no organ |

**What to try with the real keys**

- `clone.aid` 1000 holds the clone still. Dress it at its stand (or
  choose a suit for it in the panel) and shoot its chest square on: the
  arrow goes in. Shoot it from well to the side: it skids off the plate
  and drops.
- Give it the round shield (it spawns with it) and shoot the board: the
  arrow stays in the shield, its head out the back. With the kite
  shield it drops.
- A half draw at plate: it drops.

**What deviates**

- Shields and guards are not met "by the clash rule with the arrow's
  true small weight". By the clash rule's own numbers a 64 g arrow at 50
  m/s brings about 26 (capped at `clash.max_speed_mm_s`), more than a
  carried sword's 13, so it would knock a blade aside, against "any
  blade in its line stops it". So: a blade stops it by rule, and a
  shield is met by its board (the angle, then the face's point rule).
  No clash rows, no guard load, nobody opened.
- Skidding: the arrow drops; it does not fly on deflected.
- The shield is not marked or holed by an arrow; a skid on plate marks
  the voxel.
- Heavy plate is passed square on (the owner's "plate", both suits); off
  square it turns arrows sooner than light plate.
- The angle rule is for arrows only: melee points still meet armour
  without it (it would move melee pins).

**Not checked**

- An arrow in a shield on the rack, on the floor or on the back is not
  drawn (only in a hand), and cannot be fetched with E (R brings it
  back). A shield stowed on the back is treated as held in the left hand
  for where the arrow sits.
- The skull share and the wound channel were tuned on the default body
  only; other builds' heads were not measured.
- In the browser (port 8131, about 1 frame a second, so not a fair
  look): the clone dressed in light plate with its round shield, held
  still. Two full draws from overhead went through the plate: one
  lodged in its left thigh, one in its chest (the `arrows` block said
  so; the arrows were too small to see at that size). Two shots aimed
  at the shield went into the floor (the overhead aim is coarse), so
  an arrow in a shield was not seen drawn. The bow, its pose and the
  plated clone were seen; no errors from the page.

**Tests run** (once, at the end): `cargo test --workspace` passes (one
knob-count pin in `game/tests/server.rs` moved from 256 to 259 and
passed on rerun); `node --test game/client/test/` 1498 pass;
`swing-keys.mjs check` passes; `duel-sim.mjs 40 8` is the same as on the
slice's base, line for line.

After the head-shot fix (a + c), once more: `cargo test --workspace`
passes (knob-count pins 259 -> 261); `node --test game/client/test/` 1497
of 1498, the one the corpses timing test (load-sensitive), which passed
on its own rerun; `swing-keys.mjs check` passes; `duel-sim.mjs 40 8` the
same as the base, line for line. Not seen in the browser.

## What was built: slice 3

Section 14, server and browser. Format 62 (the `pulls` table), schema 18
(the caps view reads arrows in a hand), 264 knobs (`lodged.leg_pm` 600,
`lodged.arm_pm` 600, `lodged.pull_ms` 1500). New: `game/src/lodged.rs`,
`game/client/lodged.js`.

**What changed**

- **Plugs.** An arrow plugs the wound it made: the wound of its part
  whose middle is nearest its track, within 3 cells (as near as a new
  wound merges into an old one). It is worked out from the arrow's place
  each time; the wound row is unchanged. While in, that wound drains a
  step less, exactly as one more roll would make it (a muscle wound
  drains nothing; an artery half). It cannot be wrapped, and the clone
  does not try. The wounds line ends in `1` for a plugged wound.
- **Hinders.**
  - A hand (or its fingers): it cannot grasp (the caps view), so it lets
    go of what it holds, as a hand that does not work.
  - An upper arm or forearm: a blow from that hand (both, for a weapon in
    two hands) starts at 600 of its force, clicked or live; a guard in
    that hand holds 600 of its load; no bow is drawn while either arm has
    one (the server refuses the nock; the browser does not start it).
  - A thigh or shin: the walk at 600 of its pace, no run or dash; both
    legs half that again (300). The browser's, for both bodies by one
    rule (`Lodged.moveInput`). Jumping is still allowed.
- **Pulling.** Plain E held, no click, with an arrow in you that a working
  hand reaches (not a hand on the same arm). The ring that shows a wrap
  shows the pull; the hint says "hold E: pull the arrow out". A slow walk
  (the wrap's), no attack or block (either ends it), a blow ends it (the
  server's `interrupt`, as for a wrap). After `lodged.pull_ms` the server
  takes the arrow that hinders most (a hand, then a leg, then an arm),
  then the one whose wound drains most. It goes to the quiver of the bow
  you hold or carry on your back, if there is room; else it lies at your
  feet. One arrow a hold: let E go to pull the next. While an arrow is in
  you, plain E does nothing else; E + a click still takes and puts.
- **Torn.** A blow whose path (up to where it stopped) crosses a lodged
  shaft snaps it where it crossed. The head keeps the rows from the tip
  to there (at least its two steel rows); the rest falls as debris from
  where the shaft was. The wound it plugs becomes grave: an artery's
  class (it never clots and takes two rolls), draining at least its
  part's artery run (the upper arm's for the trunk and the head). A wound
  already that bad, the neck or the heart is unchanged. The head still
  plugs, hinders and can be pulled; a snapped head is never torn again,
  never goes back in a quiver, and is not fetched.
- **From the fallen.** E held by an arrow in a fallen body (the clone
  dead or out, a corpse, a cut-off piece) pulls it out at once, one a
  hold, at the ordinary E hold, as a roll is taken. It goes to your
  quiver or lies at your feet. When a lying arrow is nearer, E fetches
  that instead.
- **The clone** is plugged, hindered (it limps, its blows and guard
  weaken, a hand lets go) and torn by the same code. It does not pull.
- The wounds and pain frames now also follow the items, so a pull shows
  at once.

**What to try with the real keys**

- No key puts an arrow in you. Two ways: let the clone shoot you when it
  can (slice 4), or in the console of a second socket send its loose and
  shot lines (what was done here). Then hold E: the ring fills over 1.5 s
  and the arrow comes out; the wound bleeds again.
- `clone.aid` 1000, shoot the clone's thigh and watch it limp with
  `clone.aid` 2000; shoot its sword arm and trade blows; shoot its hand:
  it drops what it held.
- Cut across an arrow standing out of the clone with a sword: the shaft
  falls, a stub stays. Its blood runs faster.
- Kill the clone with arrows in it; stand by the corpse and hold E.

**What deviates, and the calls**

- **(call)** "Half that again" for two legs is read as half of 600: 300.
- **(call)** A torn wound becomes an artery wound. In the drain model a
  "level" is a roll's step; tearing a muscle wound only by a step would
  still leave it closed while the head plugs it, so "grave" is taken as
  the artery's class, as the bleeding design's grave was.
- **(call)** Plugging is one step per wound, however many arrows are in
  it.
- **(call)** The pull from a fallen body takes the ordinary E hold, not
  `lodged.pull_ms`.
- A blow that crosses a shaft standing out of the body without touching
  the body sends nothing from the browser (its contact test does not know
  the shafts), so nothing is torn. The server tears on any strike it is
  sent, contact or not. A blow that touches the body and crosses the
  shaft does tear it.
- A pulled arrow lies where the browser says (the player's feet): the
  server does not know where the player stands.

**Not checked**

- The browser ran about 1 frame a second (the pane was hidden), so
  nothing was judged by feel. Arrows were put in the player from a second
  socket (the clone's loose and shot lines), aimed at a body in the
  default pose, not where the player stood.
- Seen: the hint "hold E: pull the arrow out" with an arrow in the
  player's thigh; with E held the pull finished and the wounds frame
  showed the wound unplugged and bleeding (by the frames, twice). The ring
  was not caught on a frame at 1.5 s; with `lodged.pull_ms` set to 10 s
  the overlay had a ring's pixels round the middle (counted, not looked
  at). A corpse with two arrows in it: E held beside it pulled the arrow
  out of its head (its wound unplugged) and the arrow was no longer drawn
  in the head.
- Not seen: the limp, an arm's weaker blow and guard (tested on the
  server: a blow at 600), a hand letting go in play, a shaft snapping and
  falling (tested on the server only), the clone limping.
- Several arrows put in the player bled it out in the browser (it fainted;
  R).

## What was built: slice 4

Section 8, in the browser (the clone's mind is the browser's). The server
is unchanged but for five knobs (269 in all). New: `game/client/archer.js`
(Archer, a layer over Mend, the last of the clone's mind), its tests
`archer.test.mjs` and `duel-sim-bow.test.mjs`.

**What changed**

- **The clone with a bow** (in both hands). No blow, no guard. It keeps
  5 to 12 m off (`clone.bow_near_mm`, `clone.bow_far_mm`): farther, it
  walks in to 10 m (runs, past 15 m); nearer than 5 m it changes over to
  its stowed weapon with the player's Q change-over (`stow 2 1`). With
  nothing stowed it backs away instead, and shoots only when it cannot
  back further.
- **Its shot.** It stands, nocks (`nock 2`), draws fully (what its muscle
  reaches, `Bow.capPm`: the player's rule) and looses (`loose 2 …`). The
  arrow is flown in the browser by the player's own flight code and hits
  by the same `shot` line (`bowFly` now flies each arrow against the
  bodies its own archer fights). The draw pose is the player's, from its
  own draw; a held draw costs its wind; out of wind it lets down.
- **Its aim.** At your chest as its senses see you. By the arc: it flies
  the arrow in its head (gravity and drag, `Archer.aim`) and corrects the
  pitch. A simple lead: your seen pace × the flight's time (less what
  its senses already led you by). Then a human spread: a normal error of
  `clone.aim_mrad` (25) on yaw and on pitch. It can miss. Your chest
  behind a raised shield: it aims at your thighs. You down: at the middle
  of your body. It does not shoot the dead.
- **Arrows.** Its quiver empty, it walks to the nearest arrow lying at
  least 5 m from you, stands half a second (E's hold) and sends
  `fetch 2`; then the next, until its quiver fills or none lies. None to
  fetch: it changes over (or puts the bow on its back with nothing stowed,
  and its feet re-arm).
- **Back to the bow.** Bow on its back, a weapon in hand, arrows in the
  quiver, you 8.5 m off or more: it changes back (not within 2 s of its
  last change).
- **Pulling.** An arrow in it a working hand reaches, and room (you cannot
  come within your reach of it before 1.5 s are up, at your seen pace, half
  a second to spare): `pull 2`, it stands, `pull-done 2` after
  `lodged.pull_ms`. A blow, your coming near, or the arrow gone stops it
  (`pull-stop 2`); it tries again 2 s later.
- **Facing your bow** (it holds none): from the fight, while farther than
  its striking distance + 1.5 m, it runs at you weaving: its goal is 3 m on
  and `clone.weave_mm` (1.5 m) to one side, the side changing every 0.5 to
  1 s. With a shield it raises it while it sees you draw (your draw is now
  part of what it sees of you), and then walks, as any guarding body.
- **Dressing against arrows.** While you hold a bow, its stand's choice is
  light plate on the chest, hips, thighs and knees (heavy plate if no light,
  else mail), nothing elsewhere. Your taking the bow is "you changed
  weapons", so it goes back to its stand mid-fight if it has the time.
- **Choosing.** Its bow (place 37) is now on the list its gear chooses
  from. It is scored by `Gear.bowScore`: 1.5 × how far you are (0 at 5 m or
  nearer, 1 from 8.5 m) × a third of (1 + how slow you have been seen + 1
  if you hold no shield). Never against your bow, never with a shield in
  its other hand. A new reason to go to the rack: you have been more than
  8 m off for 2.5 s, and its bow is on the rack; then only the bow is
  considered. At the rack it first stows its weapon, so it can change over
  to it later.
- **Knobs:** `clone.archer` (1000, on), `clone.aim_mrad` (25000),
  `clone.bow_near_mm` (5000000), `clone.bow_far_mm` (12000000),
  `clone.weave_mm` (1500000).
- `clone.aid` (1000 still, 2000 walk at you) turns the Archer off: the
  clone neither shoots nor weaves.
- A fix: `Rack.rackOf` put the bows' places on the wrong wall (place 37 is
  on the clone's), so a trip to its bow went to the player's wall.

**What to try with the real keys**

- Take your bow (put the sword home, take the bow at the left end of your
  rack). Watch the clone go to its stand for plate on its chest and legs,
  then run at you zigzagging. Give it the round shield: it raises it when
  you draw. `clone.show` 1000 in the panel prints what it is doing.
- Put it far from you with its bow: hard to arrange with keys today.
  Run away from it round the room (more than 8 m for 2.5 s) while it holds
  a weapon: it goes to its rack for its bow, then shoots you. Walk at it:
  inside 5 m it changes over to its sword.
- Hide behind a raised shield: arrows go at your legs.
- Shoot it in the thigh from far off, then stand back: it pulls the arrow
  out.
- `clone.aim_mrad` 0: it nearly never misses; 80: it sprays.

**Sim numbers** (`DUEL_SIM_BOW=<mode> node game/client/tools/duel-sim.mjs 40 8`)

The sim's wound rule is a stand-in: a torso or head hit "fells", the other
side "reaches" at 1.6 m (or with the clone's first landed blow). Runs go on
after that (nobody dies in the sim), so the counts are for 40 s.

The clone with the bow, 10 m off, its sword stowed:

| You | Clone's bow wins | You reach it | Its arrows | Notes |
|---|---|---|---|---|
| stand still | 8/8 | 0 | 80 loosed: torso 36, arm 12, head 2, leg 1, room 29 | first fells 1.1 s (worst 11.6); range kept 9.7 m mean |
| strafe at a walk | 8/8 | 0 | 80: torso 23, arm 8, head 3, leg 1, room 45 | |
| walk at it | 6/8 | 2 | 8 (one each): torso 6 | change-over at 1.6 s, 4 m |
| run at it | 0 | 8/8 | none (inside 5 m before a full draw) | change-over at 0.5 s |
| walk in, round shield up | 2/8 | 6 | legs 3, torso 2 | aims at the legs |
| walk in, kite shield up | 0 | 8/8 | legs 3, shield 2 | the legs crippled in 3/8 |

Your bow against the clone (you stand and shoot; `DUEL_SIM_ARCHER=0` is the
Archer off, as before this slice):

| Clone | Archer on: you win / it wins | it reached you | Archer off | it reached you |
|---|---|---|---|---|
| sword | 6 / 2 | 2.9 s | 8 / 0 | 6.4..8.5 s |
| sword + round shield | 7 / 1 | 6.2..14.8 s (pulled 18 arrows) | 8 / 0 | 7.5..8.9 s |
| sword, you back away | 8 / 0 | 12.2..22.3 s | 8 / 0 | 11.8..23.4 s |

Both with bows (`both`): the clone's bow 5, yours 3; it kept 10.2 m; it
fetched 46 arrows and pulled 46 out of itself over the eight runs.

Choosing (`choose`, by the racks, its sword in hand): you standing off or
walking away, it never takes the bow (it closes before 2.5 s pass). You
running away: it took its bow in 8/8 (at 6.2 to 6.5 s), shot 80 arrows,
felled you at 10 to 16 s, and changed back to its sword when out of
arrows with none to fetch.

The default `duel-sim.mjs 40 8` is the same as the base, line for line
(the sim has no bow row unless DUEL_SIM_BOW is set). In the game the clone
may now take its bow in an ordinary duel when you keep more than 8 m away.

**Deviations and calls**

- **(call)** Facing a bow it does not choose its own bow; it closes.
- **(call)** "Mail and plate": light plate where the stand has it (plate
  turns more arrows than mail), mail only where no plate is left.
- **(call)** It runs weaving without its guard; it raises its shield (and
  walks) only while it sees you draw. The player's rule is that a guard
  walks, so "fastest" and "behind its shield" are both kept that way.
- It stands to draw and loose (it does not walk while drawing).
- The scripted archer in the sim aims with the clone's own aim code at the
  clone's true place and its pace a quarter second late (a person's
  reaction), with the same spread.
- The far reason (8 m, 2.5 s), the bow's weight (1.5) and the stand-to-draw
  rule are constants, not knobs.
- A shield on the clone's other arm keeps it from choosing the bow.

**Not checked**

- In the browser on port 8131, at about 1.3 frames a second (the pane was
  hidden). Seen by the lines the page sent and the server's frames: the
  clone given its bow (by lines sent from the console) nocked, drew a
  second, loosed at full draw, again and again; two arrows went past the
  player to the far wall, then shot lines struck the player, whose blood
  fell to 382 of 1000. A first screenshot showed the clone far off with
  the bow raised (too small to judge the pose). With the player holding a
  bow, the clone went to its stand and took light plate on its chest,
  hips, thighs and knees (`don 2 3 2`, `3`, `10`, `12`), then the HUD said
  "your bow: closing, weaving". Its weave, the change-over in play, a
  fetch, a pull and the choice at the rack were not seen in the browser,
  only in the sim and the tests.
- Armour is not judged in the sim's bow duels; the server judges it in the
  game.
- No feel for the aim's spread at a real frame rate.
