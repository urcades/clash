# Projectile weapons: a bow and arrows, thrown weapons — design

Date: 2026-11-15. The last of the four "later ideas" of the voxel duel arena
(`2026-11-12-voxel-duel-arena-design.md`). Read against the code at 3467870
(stage 3B-2 in progress), the drafted designs for 3C and 3D on their
branches, and this branch's bleeding design and armour and weapon damage
design ("the armour design").

Lines marked **(owner)** are the owner's words or direct answers. Lines marked
**(call)** are the designer's choices, for the owner to check. Everything else
is left to the builder.

## 1. What the owner asked for

**(owner)** "projectile weapons, a bow and arrows and thrown knives."

**(owner)** "a fighter equipped with a bow has a pretty massive advantage
against any opponent without a shield. a shielded fighter has a better chance
at survival, but could have their legs/feet shot out from under them. arrows
that hit do massive piercing damage at full charge, and can even penetrate
some armor/shields. arrows that are loosed and hit/stick in a surface should
remain".

**(owner)** An arrow in a living body stays and matters: it plugs its own
wound (a slow bleed while it is in), the part it is in works worse, the
fighter can pull it out, which frees the part and opens the wound to its full
bleed, and a blow that catches the shaft tears the wound wider.

**(owner)** Throwing is both: a strap of throwing knives, and a throw key
that throws whatever the hand holds, each flying by its shape.

**(owner)** The clone takes full part: it defends against a bow, and given a
bow or knives it shoots while far, throws as it closes, and puts the bow away
for a hand weapon when the player gets near.

## 2. Goals, non-goals, anti-goals

Goals
- A bow that is drawn, aimed and loosed; arrows that fly as things in the
  world, can be dodged, ducked and blocked, and wound by the rule a thrust
  already uses.
- Arrows and thrown weapons stay where they end up: in a body, a shield, the
  floor, or lying loose; they can be recovered.
- Arrows are few and physical: a quiver seen and counted by eye.
- An arrow lodged in a fighter is a lasting problem with a choice attached.
- Any held weapon can be thrown; throwing knives are the dependable kind.
- The clone uses and answers all of it by the same rules.

Non-goals
- Crossbows, slings, fire arrows, poison, different arrowheads.
- Shooting or throwing while running, dashing, jumping or crouched-moving
  (crouched and still is allowed).
- Arrows colliding with each other or with loose pieces.
- Ricochets off stone beyond "it drops there".
- Wind, or any spread added to the player's aim. The arrow goes where the
  bow points.
- Cover: the arena stays an empty room.

Anti-goals
- An instant hit. An arrow must take time to arrive and be avoidable by
  moving out of its line.
- A lock-on or aim assist for the player.
- Ammunition as a number on screen. The quiver and the strap show it.
- A second damage rule. A projectile's hit is a strike with that item as
  the weapon.
- The clone shooting with knowledge or precision the player cannot have:
  it aims by the same arc, with a human spread, and can miss.

## 3. The things

- **The bow (call).** A wooden stave about 1.5 m, one more item on the rack.
  It needs two working hands: the off hand holds it, the other draws. Taking
  it from the rack puts the **quiver** on the taker's back; putting the bow
  back returns the quiver and the arrows in it. Swung as a weapon it is a
  light stick (a weak blunt blow), and under the armour design it is wood
  that can be broken.
- **Arrows (call).** `shot.quiver` 10 at the start, each a real item: a
  wooden shaft about 0.8 m, a steel point, fletching that is only drawn.
  They stand in the quiver, visible over the shoulder, one fewer each shot.
- **Throwing knives (call).** A strap across the chest holding
  `throw.knives` 4 small knives, each a real item (a short steel blade with
  a point, lighter than the dagger). The strap is one more rack item, worn;
  it can be worn with any weapons.
- The quiver and the strap are worn places for items, as the bandage belt
  is. A blow through an arrow in the quiver or a knife on the strap
  **(call)** knocks it loose to the floor (the belt's rule for a blunt blow;
  an edge does not ruin steel).

## 4. Shooting

- **(call)** With the bow held, holding an attack button nocks and draws;
  releasing looses. The draw is the charge that exists: full at
  `shot.draw_ms` (start 900). Either attack button draws; there is no light
  and heavy shot.
- A draw can be held. **(call)** While drawing or holding: walking pace only,
  no run, dash, jump or block; the body turns with the look. Holding a full
  draw costs wind once 3C exists. Pressing block lets the draw down without
  loosing.
- Between shots the next arrow is nocked in `shot.nock_ms` (start 600), part
  of the next draw.
- **Speed and drop (call).** A full draw looses at `shot.speed_mm_s` (start
  40 000, so the 24 m room is crossed in 0.6 s); less draw, less speed (a
  quarter draw is the least that looses, at about half speed). Arrows fall
  under real gravity (9.81 m/s², as blood drops do, not the world's 27.5):
  about 0.1 m of drop at 6 m and 0.45 m at 12 m at full draw.
- **Aim (call).** The arrow leaves along the look. The reticle shows where it
  will land at the current draw, drop included, on whatever is in the way.
  This is new work: today's reticle previews only against body and piece
  voxels, and the overhead view hovers a body part, not a spot. The preview
  must land on the floor, the walls and a shield too, and the overhead view
  must aim at a hovered spot on the floor or a body.
- A bow needs both hands and both arms working through the draw: a hand that
  stops grasping mid-draw drops the bow and the arrow falls.
- Up close the archer must put the bow away to fight or strike with the
  stave. **(call)** 3D-4's sheathing has one place for one put-away thing
  and no exchange. The bow gets a place of its own on the back, with the
  quiver, beside that one place, and one press changes over: bow to the
  back and the put-away weapon to the hand, or the reverse.

## 5. Throwing

- **(call)** A throw modifier key held with a hand's attack button throws
  what that hand holds, at the look; holding the button winds up (the same
  charge) for more speed. With that hand empty and knives on the strap, it
  draws a knife and throws it in one motion. The builder picks the key from
  what 3C and 3D leave free.
- **(owner)** Each thing flies by its shape. **(call)**

| Thrown | Flight | Speed at full wind-up (start) | Lands as |
|---|---|---|---|
| Throwing knife, dagger | point first, no tumble | 18 m/s | a point: a shallow puncture; sticks |
| Spear | point first, level | 16 m/s | a point with the spear's weight behind it; sticks |
| Sword | tumbling end over end | 11 m/s | whatever part arrives first: mostly a blunt blow from the flat or hilt, sometimes the edge. Never a stab in flesh: the sword is one edged zone there, and that is pinned |
| Mace, morning star | tumbling | 10 m/s | a blunt blow, less than a swung one |
| Shield | flat, spinning | 9 m/s | a blunt blow with the rim |

- A tumbling weapon's attitude at any distance follows from its spin and its
  flight time, the same every time, so a practised thrower can learn the
  distances at which a sword arrives point first. Nothing is rolled.
- The gloves, a bare fist and the bow are not thrown. The thrower is
  without what was thrown until it is picked up.
- A two-handed hold throws with the main hand.

## 6. Flight and landing

- **(call, section 11)** The server judges the two ends; the browser flies
  the thing in between. The idea is the loose pieces', but the flight is
  new code: pieces today start slowly, fall under the world's heavy
  gravity, bounce off five planes, pass through bodies and never test for
  contact, and tumble the same whatever their shape.
- **Loosing or throwing** is a request the server checks: the body holds the
  bow and has an arrow (or holds the item, or has a knife and a free hand),
  can grasp with the hands it needs, is not mid-swing, blocking or opened
  up, and the draw is credited by the server's clock since the draw began,
  from a start the server stamps (section 11). The item then leaves its place and is in flight.
- **In flight** it is a thing with a position and velocity in the browser,
  under gravity, stepped finely enough that a body is never skipped (an
  arrow covers 0.67 m in a frame; the blade test allows 0.32 m a frame
  today). It can be sidestepped, ducked under, outrun to the side.
- **Meeting a body.** The browser tests the flight against bodies as it
  tests a blade's path, and on a meeting sends a projectile strike: the
  item, and the flight continued on through the body (the server carves
  along the sent path only). It is an entry of its own beside the swing's:
  it names the item, is checked against that item's stored loosing, does
  not count toward the shooter's swing cadence, does not lower the
  shooter's guard, and does not carry the shooter's body speed as a blade's
  strike does. The server resolves it as a thrust or a blow of that shape
  and answers with where the point stopped, in every case (today the reply
  says so only when a point fails to cut).
- **Its force (call).** On flesh, an authored figure per projectile (an
  attack row: the arrow's, the throwing knife's, each weapon's "thrown"),
  scaled by the draw or the wind-up, with a keen point for the arrow. This
  is permanent, not a stand-in: weight times speed ranks an arrow below a
  thrown knife and far below a mace, because what an arrow does comes from
  a hard point on a narrow shaft, which the figures and its point's keenness
  carry. In a clash it brings only its true, small weight (3D-2's rule), so
  any weapon or shield physically in its line stops it, and an arrow
  stopped on a guard loads that guard by next to nothing.
- **Meeting a weapon, a guard or a shield.** These are solid since 3B and
  3D, so a projectile's path that meets one first goes through the clash
  rule. A weapon in its way stops it and it drops. Against a shield it is
  a point meeting a material, by the shield's material numbers (3D-3; the
  armour design's rule once that is built): **(owner)** through some
  shields. 3D-3 lets a point that beats a shield carry on along its path;
  **(call)** an arrow or thrown spear that does so stays in the shield once
  its force is spent or its shaft is in to the fletching, and wounds what
  lay within that travel behind the shield.
- **A parry** (3B-3) of a projectile knocks it away; nobody is opened up.
- **Meeting armour** is the armour design's rule for a point, unchanged.
- **Meeting the room (call).** To a point arriving at speed the floor is
  packed earth: arrows, knives and a thrown spear stick in it at the angle
  they came in (drawn sunk by their depth; the floor has no voxels to
  enter). Earth is one more row in the armour design's materials; for a
  swung blade the floor is as hard as that design says. The walls are
  stone: a projectile drops at their foot, and under the armour design its
  point is marked or its shaft broken. The weapon rack's wood holds a point.
- **(owner)** Whatever lands remains: stuck or lying, it stays through the
  round. `R` clears and restores everything.
- **Sticking.** A point that went at least `shot.stick_voxels` (start 2)
  deep into flesh, wood or earth stays in, at its depth and angle. Less, and
  it falls beside what it hit.
- **Through and out.** A point with force left after leaving the far side of
  a thin part (a hand, a forearm) stays lodged through it, sticking out both
  sides; it does not fly on.

## 7. An arrow in a living body

**(owner)** It stays and it matters. This applies to anything lodged: an
arrow, a throwing knife, a thrown spear.

- **Stays.** The lodged item is drawn in the body, moves with the part, and
  is stored as lodged there (part, place, angle, depth), in the part's own
  frame as a wound is, so it goes with the part if the part comes off. It
  does not depend on a wound row: a shallow puncture may make none. Lodged
  and stuck items are spared by the limit on loose pieces.
- **Plugs.** With the bleeding piece built: the wound the point made bleeds
  one level lower while the item is in (as one bandage roll would lower it),
  and cannot be wrapped while it is in.
- **Hinders (call).** A part with something lodged in it works worse, by
  tuning values:
  - leg, thigh or shin: a limp (walking pace `lodged.leg_pm` 600 of normal,
    no run or dash); two hindered legs, half of that again;
  - upper arm or forearm: that hand's blows start with `lodged.arm_pm` 600
    of their force, a guard held by it holds less, and a bow cannot be
    drawn with it;
  - hand: it cannot grasp while the item is in;
  - torso, hips, neck, head: no hindrance of its own (the wound is the
    cost).
- **Pulling it out (call).** Hold a key (the builder picks; not the wrap
  key, because pulling starts a bleed and wrapping stops one) for
  `lodged.pull_ms` (start 1500) with a working hand that can reach the part
  (the bleeding design's reach rule: not a hand on the same arm). The same
  costs as wrapping: no attack or block, slow walk, a blow interrupts. On
  completing: the hindrance ends, the wound bleeds at its full level, and
  the item is in the hand (an arrow goes to the quiver if one is worn, else
  it is dropped).
- **Torn (owner).** A blow whose path crosses the shaft of a lodged item
  tears the wound: its bleed level rises by one (to grave at most) and,
  under the armour design, a wooden shaft snaps. **(call)** A snapped arrow
  leaves its head in: it still plugs and hinders, cannot be reused, and can
  still be pulled. (The broken-off shaft is debris; the head in the body is
  still a lodged item.)
- **Recovery by the other fighter.** `E` held beside a fallen body pulls a
  lodged item from it, as it takes a bandage roll.
- A part that comes off takes what is lodged in it along.

## 8. Recovering

- `E` held near a stuck or lying arrow, knife or weapon takes it: an arrow to
  the quiver (if worn and not full), a throwing knife to the strap, a weapon
  to the hand by 3D's rules. Pulling from a shield or the floor is quick; it
  needs one working hand.
- Under the armour design an arrow is an item of wood and steel like any
  other: it can be marked, and snapped by a blow or by landing on stone. A
  snapped arrow cannot be shot.

## 9. The clone

**(owner)** Full part. **(call)** These are rules for the clever clone's
mind (3E) and are built after it: today's mind returns only a goal, a
facing, an attack, a pick-up and a crouch, and the clone only walks. They
need from 3E a faster pace, raising a shield by itself, backing off, and
putting things away. No rule here needs the mind to see a projectile in
flight; it reads the other fighter's bow and draw. Until 3E, only the test
aids and the aim arithmetic are built.

- **Facing a bow:** it raises its shield toward the archer if it has one and
  closes at its fastest pace, not in a straight line (it shifts its line every
  `clone.weave_ms`); without a shield it closes faster and weaves more. It
  does not stand at range against a bow unless it has one too.
- **Lodged arrows:** it pulls one when it has room, by the rule it uses to
  decide to wrap (the bleeding design), preferring a hindered leg or weapon
  arm; it wraps afterwards if it has rolls.
- **With a bow:** it keeps `clone.bow_near_mm` to `clone.bow_far_mm` (start
  5 to 12 m) from the player, draws fully, aims at the chest with the arc
  for the distance and a simple lead for a moving player, with a spread of
  `clone.aim_mrad` (start 25), and looses. It shoots at the legs when the
  chest is behind a shield. When the player comes inside `clone.bow_near_mm`
  it puts the bow away and takes its hand weapon (or strikes with the stave
  if it has none).
- **With knives:** it throws as it closes, between `clone.knife_far_mm` and
  `clone.knife_near_mm` (start 6 to 3 m), then fights by hand.
- **Throwing its weapon:** only when it has no other way to reach a player
  it cannot catch (a crippled clone), and never its last weapon when it can
  still walk.
- **Recovering:** it picks up arrows and knives it passes when out of them.
- Test aids: a key gives the clone the bow, another the knife strap; the
  passive toggle stops it using them; a key makes it loose one arrow at the
  player now.

## 10. What the numbers must reproduce

**(call: these are the designer's guesses at "massive piercing damage" and
"some armour and shields", for the owner to correct)**

| Shot or throw | What should happen |
|---|---|
| Full-draw arrow, bare chest, 10 m | Through the ribs into a lung or the heart: as deep as a fully charged spear heavy |
| Full-draw arrow, thigh | In to the bone and lodged; a limp until pulled; a seep while in, grave when pulled if it took the nerve |
| Full-draw arrow, head | Through the skull into the brain: dead |
| Half-draw arrow, bare torso | Stops in muscle, lodged, no organ |
| Full-draw arrow, round wooden shield | Through, head out the back by a hand's width: wounds a forearm held behind it |
| Full-draw arrow, iron-faced kite shield | Sticks in or drops; not through |
| Full-draw arrow, padded cloth or mail | Through, a little shallower than bare |
| Arrow, plate | At full draw it punches a one-voxel hole and wounds shallowly; under about three-quarters draw it skids off. (No rule for a glancing angle or for losing speed over distance: neither exists in the game, and drag would change the arc.) |
| Arrow against a raised weapon guard | Stopped if the weapon is physically in its line; a sword covers little |
| Throwing knife, bare flesh, 5 m | A puncture two or three voxels deep, lodged |
| Throwing knife, mail or plate | Bounces off |
| Thrown spear, bare chest | About a spear's uncharged heavy thrust, lodged |
| Thrown mace, bare body | About a mace's light blow: a deep bruise, no break |
| Thrown sword | Usually a bruise; at the right distance, a shallow cut |

The owner's picture is the test of the whole: an archer with ten arrows
against an unshielded fighter starting 10 m apart should usually win or
cripple before contact; against the kite shield the archer needs the legs or
a second weapon.

## 11. How it is built

**(call)** Approaches considered:
1. **The browser flies it, the server judges the two ends (picked).**
   Described in section 6. It is how loose pieces already work, it keeps the
   hit a strike like any other, and it needs no clock in the server.
2. The server simulates flight. It has no ticking clock and does not know
   where bodies stand between requests.
3. An instant line from bow to target. Not avoidable, and the arrow is not
   a thing in the world.

Consequences of the pick
- Stored, new: item kinds (bow, arrow, throwing knife, quiver, strap); item
  places for the quiver and the strap, for in flight, for stuck in the room
  (position and direction), for lodged in a body (part, cell, direction,
  depth) and for stuck in another item; the draw in progress per body. The
  format bumps.
- The honest browser is assumed, as for every blade today: it reports the
  flight's last stretch and what it met. The server checks what it can on
  its own clock and data: that the item was loosed, when, how fast at most,
  and that the reported meeting is no farther than it could have flown.
- An item in flight when the page is reloaded **(call)** lands where it was
  loosed from, lying loose.
- A strike today must come from a body that holds the named weapon now and
  has recovered from its last swing. A projectile's strike is its own
  request, keyed by the item against its stored loosing (section 6).
- The draw's start is stamped on the server when the draw begins, as the
  guard's raise is; the charge today has no stamped start.
- The hindrance of a lodged item is read where blows start, where the guard
  is weighed and where the browser paces movement, each a per-mille factor
  that is exactly 1000 with nothing lodged.
- Pure logic (the arc, the reticle's landing point, the tumble's attitude,
  sticking, the hindrance, the clone's aim and its choices) is tested with
  `cargo test` / `node --test`.
- All new numbers are tuning values (`shot.*`, `throw.*`, `lodged.*`,
  `clone.*`) or item data.

## 12. What this needs, and where it sits

- **3D** is required: two hands with different things in them (3D-1), a
  thing put away on the body and drawn again (3D-4, for the archer's hand
  weapon), shields to shoot at and around (3D-3), item materials and weights
  (3D-2).
- **Physical blows** (after 3D) is not required: a projectile's force on
  flesh is authored (section 6). If that piece later re-bases every blow's
  force, the projectile rows are re-seeded with the rest.
- **The armour design**: a point against plate, mail, cloth and a shield's
  material; arrows as wood and steel that snap; blades marked by stone.
  Without it, sections 6 and 8 fall back to 3D-3's shield numbers and
  unbreakable arrows, and the armour rows of section 10 do not apply.
- **The bleeding design**: the plug, the pull's cost and the torn wound.
  Without it a lodged item only hinders.
- **3C**: ducking under an arrow with the low dash; the cost of holding a
  draw.
- **3E**: the clone's part (section 9) is built only after the clever
  clone exists.
- **Proposed place: last.** After 3D, physical blows, armour and weapon
  damage, and 3E. Bleeding can be anywhere before it.
- **Builds, each played before the next (call):**
  1. Throwing: the throw key, flight, landing, sticking, recovering; the
     knife strap. (This build alone needs only 3D-1 and could be pulled
     earlier if the owner wants throwing sooner, with authored force.)
  2. The bow: the stave, quiver and arrows, the draw, the arc and the
     reticle, shields and guards in the way.
  3. Lodged: staying in a body, the plug, the hindrance, pulling, tearing.
  4. The clone: defending, shooting, throwing, recovering.

## 13. Constraints

- Server: Rust, fold3; no floats stored; views cannot read tuning or the
  clock; one transaction per request. The server is the authority for what
  was loosed, what a hit did, and where every item is.
- Client: plain JS, WebGL2, no libraries, no build step.
- One rule for both bodies.
- A blow from a held weapon is resolved exactly as before this piece; the
  pins as they stand hold.
- Works in all three views.
- No number or icon for arrows or knives.

## 14. Left to the builder

- Names, the wire format, the keys (throw modifier, pull, test aids).
- The bow's pose through the draw, the throw's motion per weapon, the
  quiver and strap shapes.
- How the reticle draws an arc's landing point.
- How the browser's flight and contact test handle a fast thin thing (an
  arrow moves 0.67 m in a frame at full speed).
- The seeds, so that section 10 holds.
- How far the reported flight is cross-checked.

## 15. Done means

- Holding attack with the bow draws; releasing sends an arrow that takes
  visible time to arrive, drops with distance, and lands where the reticle
  said.
- A full-draw arrow into an unshielded body is a grievous wound and stays in
  it; into a wooden shield it goes through; into the kite shield it does
  not; below the shield it takes the leg.
- A fighter with an arrow in the thigh limps until they pull it, and bleeds
  for having pulled it.
- Arrows stand in the floor and in shields where they landed and can be
  taken back.
- The quiver empties visibly; at none, the bow is a stick.
- A knife from the strap, a spear, a sword or a mace can be thrown, each
  flying and landing by its shape, and each is gone from the hand until
  fetched.
- The clone with a bow shoots, keeps its distance and switches to its hand
  weapon up close; without one it comes on behind its shield, and pulls the
  arrows out of itself when it can.

## 16. What the builder check found, and the calls made on it

The check read the code and the sibling designs against this document
(`.superpowers/sdd/2026-11-15-later-ideas/builder-check-projectiles.md`,
with file:line). Its corrections are folded in above. The calls made on it
**(call)**:

- **Force** is authored per projectile and permanent; the clash uses true
  weight (section 6). Physical blows is no longer a prerequisite.
- **The clone's part waits for 3E** (section 9); build 4 follows it.
- **The bow has its own place on the back** and one press changes over with
  the put-away weapon (section 4). This adds to 3D-4 and should be read by
  whoever plans it.
- **Plate:** the draw decides, not the angle or the distance (section 10).
- **Arrows on a guard** load it by their small weight only.
- **Keys.** Few letters are left once 3C, 3D and bleeding have theirs, and
  this design promises a throw modifier, a pull key and three test aids. No
  key is fixed here: they are settled when each build is planned, and the
  test aids may live on the tuning panel instead of keys.
- **No plan is written now.** Exact interfaces exist only for build 1
  (throwing), and only once 3D-1 is merged.
