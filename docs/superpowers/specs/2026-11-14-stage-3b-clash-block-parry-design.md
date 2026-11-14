# Stage 3B: weapons clash, block, parry — design

Date: 2026-11-14. Second piece of stage 3 of the voxel duel arena
(`2026-11-12-voxel-duel-arena-design.md`; stage 3 is laid out in
`2026-11-13-stage-3a-clone-attacks-design.md` section 1). Builds on `main` at
1f2ee4c (3A complete: the clone walks up and attacks; the player is mortal;
either hand; one- and two-handed grips).

Lines marked **(owner)** are the owner's words or direct answers. Lines marked
**(call)** are the designer's choices, for the owner to check. Everything else
is left to the builder.

## 1. What the owner asked for

**(owner)** Four things a fighter does about an incoming blow:

1. "Evasive: I simply run/walk backward, or double-tap to evade the attack
   while I prepare my own."
2. "Defensive: I'd expect to be able to explicitly hold a button to block with
   the current weapon I'm holding, or a shield if one is equipped. Shields can
   block a greater area of attack, more styles of attacks (swings, thrusts,
   bludgeons), and potentially their material properties can withstand harder
   metals/penetrating weapons."
3. "Parry: With the same block button, I'd expect that a well-timed block
   (very close to exactly right as their weapon-arm is moving downstroke to
   hit me) actually knocks their weapon aside, giving me an opening for a
   counterattack. We'd need a 'weapon parried' animation with no iframes
   (possibly opposite, increases damage I do by giving my weapon more
   penetrating/bludgeoning power) that gives me time to attack them."
4. "Weapons clashing: … as the weapons are physical objects in this game, I
   could actually perform 'blocks' or 'parries' by actually using natural
   attacks or the weapon held up in front of me alone. For example imagine
   being able to hold off mace attacks by using my spear to attack the mace
   itself, pushing it backward."

**(owner)** On what a block is: "I want it to be a realistic system in the
physics of the game — blocks shouldn't be perfect bubbles of protection,
basically the physical area of the weapon defines its potential to block —
knives for example are pretty bad weapons for blocking, while a spear or mace
or even punching gloves offer a lot of area to withstand an attack."

**(owner)** On what a blocked blow costs: "I'd expect to be pushed back
slightly, and if I'm sustaining a lot of blows, my guard should be knocked
open — so blocks aren't invulnerable or able to be abused — critically, my
fingers (if ungloved) are still viable targets while holding a block, so if
the mace-wielder goes after an exposed hand I have while holding the block, my
hand could be broken, causing me to drop the weapon. An intelligent mace
wielder could also go for all other parts of my body that are exposed — legs,
outer arms, my back, etc. This is why spears are formidable against shielded
opponents — they have the ability to pinpoint attacks around a shield."

**(owner)** On placing the guard: "the block should follow where the user is
looking, which gets me thinking we need an explicit crouch button, instead of
crouching being a property of where a weapon is aimed, so that lower body
blocks can be controlled."

**(owner)** On a parry landing: "the clone is knocked back a step or two, and
depending on their weapon and 1 or 2 handed stance, they are 'opened up' for
attacking, which maybe equates to a slower swing-recovery animation, or is
something new."

**(owner)** On the clash mechanism described in section 3: "this sounds
exactly like what I have in mind."

**(owner)** Keys: "C should be crouch." "F … we should just remap that to
block."

## 2. Goals, non-goals, anti-goals

Goals
- Weapons are solid: a weapon's path that meets another weapon is stopped,
  slowed or pushed aside by it, whether the other weapon is swinging or held
  still.
- A held block: the weapon is raised into a guard that follows the look; what
  it physically covers is protected, everything else is not.
- A blocked blow costs the blocker: pushed back, and the guard is knocked open
  under enough force.
- A well-timed block is a parry: the attacker's weapon is thrown aside, the
  attacker staggers back and is opened up, and blows on an opened-up body hit
  harder.
- An explicit crouch.
- One mechanism for all of it: block and parry are ways of putting a weapon in
  the way of another; the clash rule decides what happens.

Non-goals (later pieces)
- Dash invulnerability and stamina (3C). Evading by moving already exists and
  is not changed here.
- Shields, a second weapon, choosing hands (3D). 3B must not make them harder:
  a shield later is another solid thing held in a hand, with a larger shape
  and its own material, going through the same clash rule.
- The clone blocking, parrying, crouching or aiming around a guard (3E). In 3B
  the clone's blows can be blocked and parried and the clone can be opened up;
  it does none of these itself.
- Weapons taking damage, bending or breaking (the later weapon-wear piece).
- Any on-screen meter for the guard. **(call)** Like injuries, the guard's
  state is shown by the body: the weapon sagging, being knocked wide.

Anti-goals
- A block must never be a bubble: no blow is stopped unless its path
  physically meets the blocking weapon (or, unarmed, the forearms).
- No rule that reads "blocking reduces damage by N %". What gets through is
  what the clash leaves of the blow.
- The clone must not cheat and neither may the player: the clash is resolved
  on the server by one rule for both bodies.
- The pinned sword strike and the recorded strike lines stay as they are for
  a blow that meets no weapon.

## 3. Weapons clash (the foundation)

**(call, confirmed by the owner as a whole)**

- Every held weapon is a solid shape all the time: while swinging, while held
  in a guard, while merely carried. Its shape is the weapon's own (the zones
  the weapon rows already describe: grip, shaft, head, blade).
- When a strike's path meets another body's weapon before or instead of that
  body's flesh, the server compares what each side brings:
  - a swinging weapon brings what a strike brings today (the weapon's base,
    the roll, the body's speed, the charge) and its grip (one hand or two);
  - a weapon held in a guard brings its weight and its grip, and how squarely
    it meets the blow;
  - a weapon merely carried (not guarding, not swinging) brings little: it
    can be struck, and is knocked aside.
- The outcome:
  - the stronger keeps going, with what it spent taken off: a blow that beats
    a guard arrives on the body weakened and does less;
  - the weaker is stopped and pushed back along the stronger one's travel;
  - near even, both stop, and both fighters go to recovery.
- Two swings can meet each other in the air. A swing can be aimed at a weapon
  on purpose: **(owner)** a spear thrust into a mace's head pushes the mace
  back and spoils its blow, if the thrust carries more.
- Where on the weapon the meeting happens matters by its shape, not by a
  table: a blow on the far end of a long shaft has more leverage against the
  holder than one near the hands. **(call)** Start simple (a factor from the
  distance to the grip) and let the owner judge.
- A stopped or pushed weapon is seen and felt: the swing halts where it met
  the other weapon (the existing halt on contact), the pushed weapon's arm
  gives, and a hit pause applies to both. **(call)** A sound is out of scope
  (there is no audio); the existing noise outlines for a blind player get a
  "clash" kind.
- Hands are part of the body, not the weapon: a blow whose path meets the
  fingers on a grip hits the fingers, by the existing rules (bruise, break,
  cut off; the weapon drops when the hand can no longer grasp). Gloves
  protect as they do now.

## 4. Block

- **(owner)** Hold the block button (`F`) to raise what is held into a guard.
  While it is down the guard follows the look: up for the head, down for the
  legs; in the overhead view it follows the hovered part.
- **(owner)** The guard covers what the weapon physically covers. A dagger
  covers almost nothing; a spear shaft, a mace, a two-handed sword held
  across, and gloved fists cover a lot.
- **(call)** Each weapon style has a guard pose family (one-handed blade,
  two-handed blade, spear shaft held across, dagger, gloves as a boxing
  guard), swept by the look between high, middle and low, and a little left
  and right with the look's turn relative to the body.
- **(call)** Unarmed and bare-handed, the block raises the forearms; they
  take the blow and are hurt by it, by the existing rules.
- **(owner)** A stopped blow pushes the blocker back slightly.
- **(owner)** Sustained or heavy blows knock the guard open. **(call)** The
  server keeps a guard load per body: each stopped blow adds the force it
  stopped; it drains when the body is left alone; past a threshold (scaled by
  the weapon and the grip: two hands hold more than one) the guard is knocked
  open: the weapon is thrown wide and the body is opened up for a short time
  (section 5's state, shorter). These are tuning values, not a stamina bar;
  stamina is 3C.
- **(call)** Moving and acting while blocking: walking but not running or
  dashing; turning freely; pressing attack drops the guard and swings; no
  blocking during one's own swing or its recovery, or while opened up; a
  downed body can block from the ground with what it holds.
- **(call)** Raising the guard takes a short time (a tuning value, start
  about 120 ms); a guard still rising counts only for what it already covers.
- The server is the authority: it knows whether each body is guarding, since
  when, and where the guard is, and resolves the clash from that. How the
  guard's place reaches the server (the pose in a request, as a strike's
  target pose does today, or a small guard line) is the builder's choice.

## 5. Parry

- **(owner)** The same button: a block raised very close to the moment the
  blow would land is a parry.
- **(call)** The window is a tuning value (start: the block began no more
  than 150 ms before the meeting). It is judged on the server from when the
  block began and when the strike's path meets the guard. The meeting must
  still be physical: a parry that does not put the weapon in the blow's way
  is not a parry.
- **(owner)** A parried attacker's weapon is knocked aside and the attacker
  is knocked back a step or two.
- **(owner)** The attacker is then "opened up". **(call)** This is a new
  state, not a longer recovery: for its length the body cannot attack or
  block, its weapon arm is out wide, and it can move only slowly. Its length
  depends on what it holds and how: longer for a heavy weapon and a
  one-handed grip, shorter for a light weapon or two hands (start: 0.6 s to
  1.2 s; tuning values per weapon and grip, in data).
- **(owner)** No invulnerability in it; the opposite. **(call)** A blow on an
  opened-up body is resolved with more force (start: × 1.5, a tuning value),
  which the existing rules turn into deeper cuts and worse breaks.
- It works both ways: the player can be parried or knocked open by the same
  rules. In 3B the clone never blocks, so in practice the player is opened up
  only by having their guard knocked open; the parried state on the player is
  reached by the test aid (section 8).
- A parry needs no special weapon, but shape still decides whether the
  meeting happens: a dagger parry must be placed well.

## 6. Crouch

- **(owner)** `C` crouches, held. Crouching is no longer a side effect of
  where a weapon is aimed: aiming moves the weapon, crouching moves the body.
- **(call)** This changes how swings behave today: a swing aimed low no
  longer dips the body by itself. Low attacks reach low by the arm and the
  weapon alone unless the player crouches. The recorded sword fixtures cover
  standing swings at fixed aims; whether any of them includes the dip, and
  therefore whether a fixture must be re-recorded for this intended change,
  is for the builder check to find and the owner to approve.
- **(call)** Crouched: the body is lower (head, shoulders, guard and swings
  all come from lower), movement is slow, no run, dash or jump. Swings and
  the guard work as standing, from the lower shoulder.
- **(call)** The clone's aim treats a crouched player as a lower target (its
  chest is lower). The clone does not crouch in 3B.
- A crouched body's posture is one more posture for the existing posture
  code, not a second copy.

## 7. Constraints

- Server: Rust, fold3; no floats stored; views cannot read tuning or the
  clock; one transaction per strike. The server stays the authority for the
  clash, the guard load, the opened-up state and all damage.
- Client: plain JS, WebGL2, no libraries, no build step.
- One clash rule for both bodies, swinging or guarding; block and parry add
  no second damage path.
- A blow that meets no weapon is resolved exactly as today (the pinned sword
  strike, the same-blow test, the player's recorded strike lines).
- The guard poses stay within the joints' limits, and a two-handed guard
  keeps both hands on the weapon, as the two-handed swings do.
- Works in all three views; the overhead view's hover places the guard.
- Pure logic (the clash sum, the guard load, the parry window, the opened-up
  timing, the guard pose from the look) is tested with `cargo test` /
  `node --test`.
- New numbers are tuning values or weapon data, not constants buried in code.
- Keys: `F` blocks (it stops being a light-attack key; the left mouse button
  is light attack). `C` crouches. **(call)** `G` stays the heavy-attack key.

## 8. Three builds, each played before the next

**(call)**

1. **3B-1, weapons clash.** Weapons become solid for strikes: a swing that
   meets the other body's weapon (swinging or merely carried) is stopped,
   slowed or pushes it aside. Hands on the grip are targets. Playable alone:
   swing into the clone's swing and both stop; knock its carried sword aside.
2. **3B-2, block and crouch.** `F` holds a guard that follows the look; the
   push back; the guard load and being knocked open; `C` crouches and low
   aims stop dipping the body.
3. **3B-3, parry.** The timed block, the knock-back, the opened-up state and
   the stronger blow on an opened-up body.

A test aid, since the clone does not block until 3E: **(call)** a key (the
builder picks a free one) makes the clone hold a guard, and tapping it
makes the clone raise its guard for a moment, so blocking, knocking a guard
open and being parried can all be produced in play.

## 9. Left to the builder

- How the guard's place and timing reach the server.
- The clash sum's exact form and the seeded numbers (they must make the
  owner's examples come out: a mace on a one-handed sword guard pushes the
  blocker back and, repeated, knocks the guard open; a charged spear thrust
  into a mace swing stops it; a dagger guard stops almost nothing).
- The guard poses and how the look sweeps them.
- The opened-up pose and the knock-back's distance.
- How the guard load drains, and its thresholds per weapon and grip.
- The test aid's key.

## 10. Done means

- Swinging into the clone's swing stops both or lets the stronger through,
  weakened; a spear thrust into its mace head pushes the mace back.
- Holding `F` raises a guard that follows the look; the clone's blow on the
  guard is stopped and pushes the player back; its blow at the legs under a
  high guard still lands; a blow on the fingers still hurts them.
- Enough heavy blows knock the guard open.
- A dagger guard stops almost nothing; a spear across or gloves stop a lot.
- Pressing `F` just before the blow lands throws the attacker's weapon aside,
  knocks it back and opens it up; a blow on it then cuts visibly deeper than
  the same blow otherwise.
- `C` crouches; a low guard while crouched covers the legs; a low aim alone
  no longer dips the body.
- A blow that meets no weapon gives exactly the wounds it gives today.
- All existing tests pass (or change only as section 6 says, with the owner's
  approval).
- The owner plays each build and judges the feel; the numbers are tuning
  values.

## 11. What the builder check found, and the calls made on it

The check read the code against this document
(`.superpowers/sdd/2026-11-14-stage-3b/builder-check.md`, with file:line).

Facts
- The low-aim dip exists for slashes and for spear and dagger thrusts
  (`crouchOf`, `Motion.crouch` in the browser). Of the pinned fixtures only
  `two-handed-spear-poses.json` contains it (its 20 entries at pitch −0.4).
  The sword fixtures, the one-handed poses, the player's strike lines and the
  Rust sword pin do not. Some crouch tests in `attack.test.mjs` would change.
- The server knows the attacker's weapon only as the sent blade path. It can
  place the struck body's weapon itself: the strike already carries that
  body's full pose, the server has the rig, the holds, the grips and the
  weapon zones, and lacks only the hand-placement constants. It sees that
  weapon at one frozen instant, with no swing path, charge or speed.
- The browser sends a strike only when the blade touches a body or a piece,
  so its contact test must learn about weapons.
- The halt on contact exists end to end (`stopped_pm`, the 60 ms hit pause)
  but only for an edge that fails to cut; nothing pauses or moves the struck
  body's arm, and the reply cannot say a weapon was met. There is no server
  state for guarding, guard load, opened-up, or "both go to recovery".
- `F` is only the light attack, kept for browsers that cannot lock the
  pointer. `C` is free. There is no crouch posture; the five postures are
  injury-driven. `Motion.crouch` is reusable.
- The server resolves a strike on its own clock when the line arrives, and
  already caps the charge by server time, so a guard-start request stamped
  on arrival gives the parry window one clock.

Calls made on it **(call)**
- Two swings meeting: the strike request also says what the struck body's
  weapon is doing (guarding, carried, or swinging which attack at what stage
  and charge), and the server credits a swinging weapon with that attack's
  force while placing it frozen at the sent pose. When a clash stops the
  other swing, the server records it against that body, and that body's own
  strike arriving for the same swing is refused quietly; its browser halts
  the swing from the clash it was told about. The builder may refine this.
- An honest browser is assumed, as everywhere else in this game: the browser
  already drives the clone and builds both poses. The server judges the
  window and the clash on its own clock, and that is all.
- A guard's weight is derived from numbers the weapon rows already have
  (base momentum, length, grip), so no stored column and no format bump for
  it. Guarding, guard load and the opened-up state are new stored state and
  do bump the format.
- Bare forearms in a guard are flesh: struck by today's rules, with no
  clash, push-back, guard load or parry. Gloves are a weapon and do clash.
- With `F` taken for block, the light-attack key for browsers that cannot
  lock the pointer moves to `X`; `G` stays heavy.

Decided by the owner (2026-11-14, "Yes, both")
- **(owner)** The low-aim dip is removed for thrusts as well as slashes, and
  `two-handed-spear-poses.json` is re-recorded at its low-aim entries. This
  is the only pinned fixture that changes; the re-record is part of 3B-2
  and is shown to the owner as a before/after of those entries.
- Consequence, accepted with it: a standing fighter's low blows reach less
  far down; to reach an opponent lying on the ground you crouch, and the
  clone crouches for that one purpose in 3B.
