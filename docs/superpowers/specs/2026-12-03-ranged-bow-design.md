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
