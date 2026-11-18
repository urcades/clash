# Stage 3E: the clever clone — design

Date: 2026-11-15. Fifth piece of stage 3 of the voxel duel arena
(`2026-11-12-voxel-duel-arena-design.md`; stage 3 is laid out in
`2026-11-13-stage-3a-clone-attacks-design.md` section 1). It replaces the
inside of the plain clone's mind (3A-3, `game/client/mind.js`). Written while
3B (`2026-11-14-stage-3b-clash-block-parry-design.md`) was being built on
`stage-3b`: 3B-1 (clash) and 3B-2 (block, crouch) existed at 9152b75, 3B-3
(parry) did not. The 3C design (dash and wind) and the 3D design (two hands,
materials, shields, sheathing) are approved and unbuilt, on branches
`cc/design-3c-301350` and `cc/design-3d-082db2`. Section 13 says which build
of 3E needs which of them.

Lines marked **(owner)** are the owner's words or direct answers. Lines marked
**(call)** are the designer's choices, for the owner to check. Everything else
is left to the builder.

## 1. What the owner asked for

**(owner)** From the stage 3 brief, the fight wanted: the clone "advancing up
on me, or taking advantage of my back turned and attempting to gank or
surprise attack me, def taking advantage of positioning"; an exchange is "a
lot of circling and cautious stabs - right now because we are unarmored,
fights are deadly and can end very quickly - we'd try to go for vital parts or
disarming".

**(owner)** Asked what would make them think "that was clever": "Watching it
adapt to the weapons I pick up or the armor I wear, or taking advantage of any
injuries I've sustained, or attacking while I heal would all be clever".

**(owner)** Asked how it knows these things, between seeing with its own eyes
a moment late and knowing the whole game state at once: "1": its own eyes. It
knows only what a person standing there could see, notices a change after a
reaction time, has nothing behind it, can be surprised, has a real blind side
with an eye lost, and blind goes by noise.

**(owner)** On its temperament, shown a careful duelist that gets bolder when
the player is weak, with a berserker and a coward as the alternatives:
"Careful duelist is good framing".

**(owner)** On how good it is: a handful of tuning values (reaction time,
reading, parry timing, aim, boldness), one skill dial from 0 to 10 that moves
them together, and at the default a player who fights well wins most bouts
but gets hurt, while a careless one dies; it never gets worse on purpose and
never reads key presses: "That's right".

**(owner)** On where it hits, shown the order in section 6: "Yes this order is
correct".

**(owner)** On its gear: "I think it should proactively go to the rack to
change weapons - we should probably give it a mirrored armament rack on its
side of the arena".

**(owner)** On the approach and the split into builds (sections 3 and 13):
"Yes".

Recorded earlier and still standing:
- **(owner)** (eyes design) "A blind clone cannot start an attack on its own;
  it swings wildly or turns toward the last noise it heard".
- **(call; the owner was unsure)** (eyes design) A half-blind clone has a
  blind side, notices attacks from that side late or not at all, and judges
  distance worse, so its swings fall short or long more often.
- **(owner)** (3D design) The clone starts with the sword in its right hand
  and the round wooden shield on its left arm.

## 2. Goals, non-goals, anti-goals

Goals
- The clone reads its opponent and changes what it does: what they hold, how
  they stand and guard, what is hurt, when they are busy.
- It perceives as a body does: through its eyes and ears, a moment late.
- A careful duelist: it keeps its distance, circles, steps in and out, guards
  and parries; it presses when the player is weak and is careful when it is.
- It chooses where to hit by what is physically open, in the owner's order.
- It uses everything the player can: every swing, the guard, the parry, the
  crouch, the grip; the dash and its wind when 3C exists; two hands, shields
  and sheathing when 3D exists; and its own rack.
- One skill dial, and every number a tuning value.
- New things to see (armour, bandages, bleeding) can be added to what it
  senses without rewriting how it chooses.

Non-goals
- New swings, guard poses or weapons for the clone alone. Whatever it does,
  the player can do with the same keys.
- Learning between bouts. `R` gives a clone that remembers nothing.
- More than one clone, or a clone against a clone.
- Armour and bandages themselves (their own pieces; section 11 says what 3E
  leaves ready).
- Guarding the rack, kicking weapons away or otherwise denying the player
  gear. **(call)** Clever, but it reads as cheap.
- Taunts, gloating, mercy. It fights until the player is dead or unconscious
  and then stands over them, as now.

Anti-goals
- The clone must not cheat. Its blows, guards, parries, dashes and swaps go
  through the player's own code and the same server rules.
- It must never act on something it could not have seen or heard: nothing
  behind it, nothing sooner than its reaction time, never the player's keys,
  never a number the body does not show (the server's guard load, the roll, a
  wind figure).
- No table of "this weapon beats that one" or "against a spear do X". What it
  knows about an opening comes from trying the blow against what it sees.
- No number about a blow's force written into the mind: the "physical blows"
  piece will change every force, and the mind must not need editing for it.
- It never plays worse on purpose. Its mistakes come from noticing late,
  reading wrongly and aiming imperfectly, all by the dials.
- A passive clone (`P`) behaves exactly as today.

## 3. Approaches

Three ways to build the mind were weighed.

1. **A mind in layers that tries its blows before it throws them (chosen).**
   Senses, reading, choosing, acting: four small pure parts in the browser.
   What is open is found by running the swing it is considering through the
   game's own contact test against what it sees. New guards, shields, armour
   and forces change its judgement with no rule rewritten.
2. **A hand-written rulebook** ("the player holds a spear: do X"). Quickest
   to a first result, but every new item needs new rules, and it is the
   who-beats-whom table the owner has ruled out for weapons and shields.
3. **The mind on the server.** The server does not know where bodies stand
   between blows; this would move all movement there. Honesty does not need
   it: the server already judges every blow, guard and swap.

**(owner)** Approach 1 ("Yes").

## 4. The senses (build 3E-1)

The mind is given only what this part produces. That is the whole of the
honesty rule, and it is structural: the choosing part has no other input.

### 4.1 Sight

- **(owner)** It sees what is in front of its working eyes and nothing behind
  it.
- **(call)** Its field follows where its head looks, as a person's does. Each
  working eye covers 100° to its own side and 60° across to the other side,
  so two eyes see 100° to each side of the look, and a clone with one eye
  sees 100° on that eye's side and only 60° on the lost side. All three
  angles are tuning values. An eye that is swollen shut sees nothing while it
  is shut (the existing eye states, read as the player's own are).
- **(call)** Seeing is of the whole opponent or not at all in 3E: the
  opponent is seen when the middle of their body is inside the field. Walls
  never hide a body in this arena, and nothing else is big enough to.
- **(call)** What it sees of the player, when it sees them: where they stand
  and which way they face and look; their posture (standing, crouched, down
  and how they lie); what each hand holds and in which grip; whether a guard
  is up, how far risen and where it is placed; a swing from the first frame
  of its windup: which hand, which attack, its stage, and where it is aimed
  as the pose shows it; a held charge; a dash; being knocked open; the body's
  drawn pose itself (for trying blows, section 6); what the body plainly
  shows of its injuries: a missing or hanging limb, a hand that has dropped
  its weapon, a shut or lost eye, the posture an injury forces, wounds on the
  side it can see; and, when 3C exists, whether they breathe easily, hard, or
  are bent over gasping.
- It sees the floor: weapons lying on it, and the racks and what is on them,
  when they are in its field.
- **(call)** It never sees: the player's keys or anything queued but not yet
  drawn; the roll; the server's guard load; a wind figure; capabilities the
  body does not show (a cracked bone with no change of pose).

### 4.2 The moment late

- **(owner)** It notices a change after a reaction time.
- **(call)** The mind acts on the player as they were one reaction time ago
  (250 ms at the default skill; section 5). What it sees of the player is kept as a short
  run of snapshots and the choosing part is handed the one that old. Slow
  facts and fast ones are delayed alike. Its own body it knows at once (where
  it is, what it holds, its own wind, its guard, being knocked open, where it
  was just hit).
- **(call)** So a light attack whose windup is shorter than the reaction time
  cannot be answered by reaction at all; it is answered only by a guard
  already up or by distance. That is intended.

### 4.3 Memory

- **(call)** What it cannot see now, it remembers as last seen, with how long
  ago: where the player was and where they were heading, what they held, what
  was hurt, what lay on the floor and on each rack. A player who steps behind
  it and swaps weapons has, to the clone, the old weapon until it looks.
- **(call)** It turns its head and then its body toward where it last saw or
  last heard the player, at its ordinary turning rates.

### 4.4 Hearing and touch

- The game already makes a list of noises (footfalls, swings, blows, clashes,
  drops, falls, swaps), each with a place and a reach. **(call)** The clone
  hears those within their reach of it: a place and a kind, nothing more.
  (The list is made today only while the player is blind; it is made always.)
- **(call)** It feels being struck: which side of it, and that its guard was
  hit.

### 4.5 Half-blind and blind

- **(call)** One eye: the narrow side of section 4.1 is its blind side. It
  judges distance worse: the error on where its blows are aimed (section 5)
  and on how far it thinks the player is grows by `clone.one_eye_pm` (start
  × 2). It tries to keep the player on its good side (section 7).
- **(owner)** Blind: it cannot start an attack on its own. It turns toward
  the last noise it heard. **(call)** It walks toward that place, and when a
  noise comes from within its reach, or it is struck, it swings there, wide
  and at chest height ("wildly"). This swing is in from 3E-1 (it is the plain
  mind's one blow, thrown at a noise), so that a blinded clone is never
  harmless. From 3E-3 it also guards after it has been struck, toward that
  side, for a moment. It does not go to the rack.

## 5. Skill and temperament

- **(owner)** A handful of tuning values and one skill dial that moves them
  together; the default as described in section 1.
- **(call)** `clone.skill` runs from 0 to 10 (default 5) and sets four
  figures; each also has its own trim (a per-mille multiplier, 1000 by
  default) so that one can be changed without the others:

  | Figure | Skill 0 | Skill 5 | Skill 10 |
  |---|---|---|---|
  | Reaction time | 450 ms | 250 ms | 180 ms |
  | Reading: how often it takes the answer its trial found, not a neighbouring one | 5 in 10 | 7.5 in 10 | 9.5 in 10 |
  | Parry timing: how far off the moment it raises its guard, at most | 200 ms | 90 ms | 30 ms |
  | Aim: how far from the chosen spot its blow is aimed, at most | 120 mm | 60 mm | 20 mm |

  The reaction time never goes below 180 ms, whatever the trims say: that is
  the floor for a person. The knobs are the dial and the four trims
  (`clone.skill`, `clone.react_pm`, `clone.read_pm`, `clone.parry_pm`,
  `clone.aim_pm`); the twelve figures of the table are the dial's shape and
  live in one pure function, as pose tables live in code.
- **(call)** In 3E-1 only part of the dial has anything to act on: the
  reaction time, the aim error of its one blow, and the error in how far it
  thinks the player is (which moves where it stands). Reading and parry
  timing come alive in 3E-2 and 3E-3.
- **(call)** Boldness is temperament, not skill: `clone.bold_pm`, its own
  dial, not moved by the skill dial (in the conversation it was listed with
  the other four; it is kept apart so that a skilled clone can be made timid
  or rash). 0 is the coward's end, 1000 the berserker's, default 400.
- **(call)** The plain mind of 3A-3 is kept, whole and in its own file,
  behind `clone.mind` (0 = plain, 1 = clever, default clever); the clever
  mind is new modules beside it. The recorded guard lines, the
  calibration tools and several play counts were made against the plain
  mind, and it is a useful thing to test against.
- **(call)** A testing aid, off by default, in the tuning panel
  (`clone.show`): a line of text under the clone's condition list saying what
  it intends and what it last noticed ("probing; sees: spear, guard high").
  It is for judging whether the clone does what it does for a reason.
- Chance comes from one injected random source, so tests are repeatable.

## 6. The blade (build 3E-2)

### 6.1 Trying the blow

- **(call)** Before it attacks, the mind takes a few candidate blows and
  tries each: it builds the swing with the game's own swing code, from where
  it stands or one step from there, and runs it through the game's own
  contact test against the player's pose as it sees it (a moment old). The
  trial says what the blade would meet first: a weapon, a raised guard, a
  shield, or which part of the body, and whether it reaches at all.
- A candidate is a place to hit, a kind (light or heavy), an aim height,
  standing or crouched, and the step it would take first. The swing variant
  is whatever the style gives for that movement, as for the player.
- **(call)** At most `clone.tries` (start 6) per decision, spread over
  frames; results are kept while neither body has moved much.
- **(call)** Whether a guard that would be met will stop the blow is not
  worked out: the mind has no force sum. It goes by what it has seen in this
  bout: whether its recent blows on that guard were stopped, went through or
  knocked it open (it sees the outcome of its own blows). A guard it has not
  tested it treats as one that stops lights and may give to heavies.

### 6.2 Where it hits

**(owner)** Each time it attacks it picks from what its trials found open and
in reach, preferring in this order:

1. a killing blow that is open: the head or neck when the guard is low or the
   player is knocked open; the back when they are turned away;
2. a disarm: the weapon hand or forearm, most of all on a held guard where
   the fingers show past the weapon, and when the hand is bare;
3. whatever the guard leaves uncovered: legs under a high guard, the head
   over a low one, round the edge of a shield (with a thrust, holding a
   spear);
4. what is already hurt: a wound it can see, the leg the player limps on, the
   side where an eye is gone;
5. otherwise the chest.

- **(call)** The order is a ranking of what the trials found, not a script: a
  lower entry is taken when no higher one is open. The reading figure of
  section 5 is the chance it takes its best find and not the next one down.
- **(call)** The blow is aimed at the chosen spot with the aim error of
  section 5.

### 6.3 Which blow

- It throws every swing the player has for what it holds: lights and heavies
  at high, middle and low aims, from standing or a crouch, with the variants
  its own movement gives.
- **(call)** A heavy when it has time: the player is knocked open, down,
  turned away, far into a recovery, or busy (section 6.5). It charges only as
  long as the opening lasts as far as it can see, and lets go early if the
  player raises a guard or starts a swing.
- **(call)** It crouches (`C`'s rule) for a low blow the trial shows it
  cannot reach standing.
- **(call)** It changes grip (`Q`'s rule) as the player can: two hands for a
  heavy at an opening or to finish a downed player, one hand otherwise, when
  the weapon has both grips and both its hands grasp. The grip change takes
  the time it takes the player.
- **(call)** One blow, or two, then it steps out (section 7), unless the
  player is weakened.

### 6.4 A downed player

- **(call)** It walks round to the side of a lying body (across it, not at
  its head or feet), stands near, and strikes down into it, moving its aim
  along the body from blow to blow by the same order of preference (the neck
  and head first if open). This replaces the three constants the plain mind
  uses over a downed foe.
- **(call)** If the trials show nothing it holds reaches a lying body (today
  the spear and the dagger do not), it does not swing at air: it stands off
  until the player rises or, from 3E-5, fetches a weapon that reaches. Giving
  the spear and dagger a downward stab is a swing-set matter for both bodies,
  outside 3E, and is on the owner's list from 3B-2.

### 6.5 Taking its chances

- **(owner)** It takes advantage of injuries and attacks while the player is
  busy.
- **(call)** The player is "weakened" to its eyes when they are down,
  unarmed, knocked open, turned away, blind on the side it stands on, at a
  rack with a hand out, and, as those pieces arrive, gasping (3C), with a
  shield on their back or mid-sheathe (3D), wrapping a bandage or woozy (the
  bleeding piece). Each weakening adds to its boldness for as long as it
  sees it; with enough it stops stepping out and presses.
- **(call)** The player's guards must cover what is aimed at them. The guard
  poses of 3B-2 were shaped to the plain clone's one slash; 3E-2 includes
  making each guard level meet the blows the clever clone aims at that level
  (a pose task with its own measured target, as 3B-2's Task 5b was), since a
  clone that aims around guards is otherwise unblockable by accident and not
  by cleverness. This is the one place 3E changes something the player does.

## 7. The feet (build 3E-1)

- **(owner)** A careful duelist: it stays just outside the player's reach,
  circles, steps in for a blow or two and steps out again.
- **(call)** Two distances, both measured as the reach is today (from the
  swing itself), neither typed in:
  - **the measure**: just outside the reach of what it sees the player
    holding (start: that reach plus 0.2 m), or its own striking distance if
    that is longer. It waits and circles here;
  - **the striking distance**: where its chosen blow lands deep, not at the
    tip (start: 0.7 of its reach; the plain clone's 0.85 puts a heavy at
    about half depth). It is here only to strike.
  This answers the open 3A-3 decision on how close the clone stands and makes
  swings meet swings more often, since both fighters now spend time at blade
  length (the open 3B-1 decision 2).
- **(call)** It adapts its distance to the player's weapon by this rule
  alone: against a dagger the measure is short and it strikes from outside
  the dagger's reach; against a spear the measure is long, so it must get
  past the point, and it does so by stepping in just after a thrust has been
  thrown or stopped.
- **(call)** Circling: it walks sideways round the player at the measure,
  facing them. Which way: toward the player's blind side if they have one;
  else toward the side of a hand that is empty or gone; else so as to keep
  its own good eye on them; else either, re-chosen every few seconds. Near a
  wall it turns back along it and does not back into a corner.
- **(owner)** It takes the player's back. **(call)** When it sees the player
  facing more than 90° away from it, it closes at its full pace and strikes
  (preference 1).
- **(call)** It walks at the player's walking pace (2.8 m/s; today 1.6):
  stepping in and out of reach needs a body as quick as the one it fights,
  and one rule for both bodies says a walk is a walk. `clone.walk_mm_s` stays
  a knob. It does not run until 3E-4, since running spends wind. The plain
  mind reads the same knob, so the plain clone also closes faster than
  today; it decides exactly as today. The passive clone is untouched.
- **(call)** It also gets a body's quickness off the mark. Today the clone
  gathers pace at 6 m/s², so a 0.6 m step in takes over half a second and
  never reaches walking pace. A new knob `clone.accel_mm_s2` (start 20 m/s²)
  applies while it fights; the passive clone keeps today's.
- **(call)** Its head turns at a rate (a knob), toward what it means to look
  at; today it snaps to the player's head every frame, which would make the
  field of view meaningless.
- **(call)** What it does at any moment is one of a few intentions, scored by
  what it sees and by its boldness, and kept for a moment once chosen so it
  does not dither: come to the measure; circle; step in and strike; step out;
  hold off (keep away and guard); press (stay in and keep striking); take a
  weapon up; and later rest (3E-4), fetch or change gear (3E-5).
- **(call)** When it is the weaker one (it has lost a hand, an eye, a leg, or
  its weapon, and the player has not), it holds off: keeps the measure plus a
  margin, guards, and strikes only at an opening. It never flees for good.
- On its knees or dragging itself it cannot do any of this footwork: it
  turns, guards and strikes what comes in reach, as its posture allows.
- In 3E-1 the blade is still the plain mind's (one blow at the chest); only
  the senses and the feet are new.

## 8. The guard (build 3E-3)

- **(call)** Reading a threat: when it sees a swing begin (a reaction time
  late), it tries that swing, from the player's pose as seen, against its own
  body, and learns where and about when it would land. It then tries its
  answers and takes the first that works, in an order set by boldness:
  - **step out** of the blow's reach, if it can get there in time;
  - **guard** at the level and side the trial says the blow comes to. With
    the chance its reading figure leaves, it guards a neighbouring level;
  - **parry**: the same guard, raised to meet the blow at the right moment,
    off by up to its parry-timing figure. With 3B-3's window (150 ms to
    start) that succeeds perhaps one time in four at the default skill. It
    tries a parry only against a blow whose windup is long enough to time: a
    heavy, or a charge it watched being held;
  - **strike first**, when bold enough and its own trial shows its blow
    landing before the player's;
  - nothing, when it noticed too late.
- **(call)** It also holds a guard up without a swing to answer, placed
  toward the player's weapon, while it is inside the player's reach and not
  striking, and while it holds off. This is what answers a fast light.
- **(call)** Against a weapon whose blows its guard has not held in this bout
  (a mace against a one-handed sword), it stops guarding those and steps out.
- **(call)** It can be feinted by anything the player can physically do: a
  charge held and never thrown draws its guard up and loads nothing but its
  patience; a swing at one level begun while it watches draws the guard
  there.
- **(call)** Knocked open or parried, it backs away as fast as that state
  lets it.
- **(call)** Protecting what is hurt: it keeps its good eye toward the player
  (it stands a little turned, section 4.5); with its weapon hand gone it
  takes the weapon in the other (the existing rule) and walks to one on the
  floor if none is in arm's reach, keeping the measure from the player as it
  goes.
- Blind and half-blind behaviour (section 4.5) is fully in by this build: the
  senses are in 3E-1; the wild swing and the guard after being struck need
  the blade and the guard.

## 9. Wind and the dash (build 3E-4; needs 3C)

- **(call)** It replaces 3C's rest rule (stop when low, back off, breathe)
  with pacing: it knows its own wind and what each thing costs, keeps itself
  above the fresh mark when it can, steps out to breathe before it would
  gasp, and never spends its last wind on a blow unless that blow is at an
  opening worth it.
- **(call)** It reads the player's breath from their body only (easy, hard,
  gasping) and presses a gasping player.
- **(call)** It dashes, paying as the player does: back out of a blow it
  cannot guard or step out of; in, for the lunge, at an opening that will
  close; under a level blow at its head when its trial shows the duck clears
  it. Not when it would gasp, and not twice in a row without need.
- **(call)** It runs (spending wind) to close on a player who has turned
  away or is at a rack, and to reach a weapon.
- The clone does not use the player's movement code; 3C builds its test dash
  and 3E-4 uses that.

## 10. Gear (build 3E-5; needs 3D)

- **(owner)** The clone has its own armament rack, mirrored, on its side of
  the arena.
- **(call)** It holds the same items as the player's rack. Either fighter may
  use either rack: they are racks, not belongings. The clone starts as 3D
  says (sword and round shield), those two taken from its own rack.
- **(owner)** It goes to the rack on its own initiative to change weapons.
  **(call)** It decides to when it sees what the player has taken up and has
  the time, and when what it holds is plainly not working (several blows in a
  row stopped or out of reach). "Has the time" is physical: it can walk there
  and back to the measure before the player can reach it, by their paces and
  the distance.
- **(call)** What it takes is chosen by trial, not by a table: for the items
  it remembers seeing on a rack, it compares reach against the player's reach
  and tries their blows against the player's guard and shield as last seen.
  It does not change more than once in a while (`clone.regear_ms`, start
  20 s), so the fight is not a race to the racks.
- **(call)** Disarmed, it walks to the nearest weapon it knows of, on the
  floor or a rack, keeping away from the player; walking to a rack turns its
  back for a moment, and the player may punish that.
- **(call)** With a shield: it raises it (the block key's rule) where section
  8 says guard; thrusts or cuts from behind it; raises it and comes forward
  against a weapon its trials show the shield stops. It puts the shield on
  its back to take its weapon in two hands when the player is down or
  knocked open, and draws it again after.
- **(call)** With two weapons it uses each hand's blow by the same trials.
- **(call)** The off-hand shove with a shield is one more candidate blow; it
  uses it to load a guard it has not got through.

## 11. What later pieces add

Nothing here is built in 3E; this is what 3E leaves ready.

- **Armour.** **(owner)** It adapts to the armour the player wears. A worn
  piece is something the contact test meets, so the trials of section 6 find
  what is uncovered with no new rule; what the mind must learn is that a
  blow on armour does less, which it does as it learns about guards (6.1).
- **Bandages and bleeding.** **(owner)** It attacks while the player heals.
  Wrapping is one more "busy" state it can see (6.5). It wraps its own
  wounds by that piece's simple rule, and the clever version steps out to the
  measure first. A woozy player is weakened.
- **Projectiles.** A thing in flight is a threat to read as a swing is
  (section 8), and a bow in the player's hands makes the measure meaningless;
  that piece must say what the clone does about it.
- **Physical blows.** Section 6.1 holds no force figures, so nothing in the
  mind changes when forces do.

## 12. Constraints

- The mind runs in the browser, as the plain one does. The server stays the
  authority for every strike, clash, guard, parry, swap, grip and death, and
  gains no rule about the clone. An honest browser is assumed, as everywhere
  in this game.
- Everything the clone does goes out through the same orders and lines the
  player's keys produce: an attack order to its fighter, the guard line, the
  crouch, the grip and swap lines, and later the dash, the stow and the draw.
  Where a line cannot yet name the clone's body (the grip line, today the
  player's only), it gains the body as `swap` did in 3A-3; that is wire
  form, not a rule about the clone.
- The mind is pure and split into loadable modules with `node --test` tests:
  the senses (field, delay, memory, hearing), the trial of a blow, the
  choice of target, the footwork, the threat reading, the intentions. It
  reads its view and never changes it; `main.js` is wiring. A test pins that
  what is outside its field or newer than its reaction time cannot change
  what it decides.
- The trials use the game's own swing and contact code, not a copy.
- The plain mind stays and decides exactly as today behind `clone.mind` 0
  (it shares the new walking pace; section 7);
  `P`, `K`, `L`, `B`, `H` (and 3C's `T`, 3D's loadout key) work as they do.
- No pinned fixture changes. The sword does not change.
- Works in all three views (the mind does not depend on the camera).
- New numbers are tuning values (`clone.*`).
- Two browsers on one server each run a mind, as today; not addressed.

## 13. Five builds, each played before the next

**(owner, "Yes")**

| Build | What it adds | Needs built first |
|---|---|---|
| **3E-1, eyes and feet** | The senses (field, reaction time, memory, hearing); a wider view of the player; the measure and the striking distance from both reaches; circling, stepping in and out, taking the back and the blind side, holding off; the skill and boldness dials; `clone.mind`, `clone.show` | 3B (all three builds merged) |
| **3E-2, the blade** | Trying the blow; the order of targets; every aim and kind, charges, low blows from a crouch, grip changes; a downed player finished from the side; pressing a weakened player; the player's guards made to cover what is now aimed at them | 3B, 3E-1 |
| **3E-3, the guard** | Reading a swing; stepping out, guarding, parrying, striking first; the held guard; being feinted; protecting its own injuries; walking to a floor weapon; blind and half-blind fighting | 3B (the parry, 3B-3), 3E-2 |
| **3E-4, wind and dash** | Pacing, pressing a gasping player, dashing out, in and under, running | 3C (both builds), 3E-3 |
| **3E-5, gear** | Its own rack; walking to re-arm; choosing a weapon; the shield; two weapons; sheathing to two-hand | 3D (all four builds), 3E-3 |

- 3E-1 to 3E-3 need only 3B and can be built before 3C and 3D. 3E-4 and
  3E-5 are independent of each other.
- **(call)** If 3C or 3D is built before 3E-1 to 3E-3, those three are
  unchanged in what they do but must be re-read against the then-current
  code: 3C changes the clone's rest rule and adds wind to strike lines; 3D
  changes which hand swings, the keys, and what a body holds. Each plan
  begins with a task that does this.
- The 3D design places a "physical blows" piece before 3E. 3E does not depend
  on it (section 11); the owner decides the order.

## 14. Left to the builder

- The shape of the view, the snapshot run and the memory.
- How trials are budgeted and cached, and how a candidate's step is tried.
- The scoring of intentions and how long one is kept.
- How the field of view follows the head, and how the clone looks about.
- How the clone is given a sideways and backward walk (it has a goal and a
  facing today) and kept out of corners.
- The seeded figures, so long as section 15 comes out.
- The wording of `clone.show`.
- In 3E-5: where the second rack stands and how its items are numbered.

## 15. Done means

3E-1
- From a fresh load the clone comes to just outside the player's reach, not
  to arm's length, circles, steps in to strike and steps out.
- Its distance changes when the player changes weapon, and only once it has
  seen the new weapon.
- A player who turns their back within its sight is rushed and struck; a
  player who gets behind it is not noticed until it turns or hears them.
- With one eye gone it circles to keep the other on the player, and a player
  on the blind side is noticed late.
- A blinded clone turns to noises and swings at one within its reach.
- The skill dial at 0 and 10 changes how late it answers a change of weapon
  or a turned back and how well it keeps its distance (measured, since in
  this build that is all the dial reaches); `clone.mind` 0 gives back the
  plain clone's decisions; `P` gives back the passive one.

3E-2
- Hold a high guard and it goes for the legs or the weapon hand; hold a low
  one and it goes for the head; turn away and it goes for the back.
- A limp, a lost eye or a lost hand changes where it stands and what it hits.
- Knocked open, the player gets a heavy, charged for about as long as the
  opening.
- A downed player is finished from the side, with blows that move along the
  body, lying in any direction (with a weapon that reaches).
- Each of the player's guard levels stops most of the blows the clone aims at
  that level, measured as 3B-2 measured it.

3E-3
- It guards the level a blow comes to most of the time, sometimes the wrong
  one; it steps out of a heavy; now and then it parries, and the player is
  knocked back and opened up by their own rule.
- A held charge draws its guard; a fast light at close range lands unless its
  guard was already up.
- Disarmed, it walks to a weapon on the floor and takes it up.
- Blind, it turns to noises and swings wide at them; it does not come
  straight at a silent player.

3E-4
- It steps out to breathe before it gasps; it presses a gasping player; it
  dashes out of a mace heavy and in at a turned back.

3E-5
- There is a second rack on its side. The player takes a spear; the clone,
  having seen it and having room, goes to a rack and comes back with
  something else. It does not do so twice within a few seconds.
- It raises its shield against a swing, strikes from behind it, and puts it
  on its back to finish a downed player two-handed.

All builds
- A recorded exchange shows the clone's blow, guard and parry resolved by the
  same rules and numbers as the player's.
- All existing tests pass; no pinned fixture changes.
- The owner plays each build and judges whether it fights as a careful
  duelist and whether anything it does feels cheap; the dials are tuning
  values.

## 16. What the builder check found, and the calls made on it

The check read the code at 9152b75 against this document
(`.superpowers/sdd/2026-11-15-stage-3e/builder-check.md`, with file:line).

Facts
- The mind's view today holds only places, whether the player is down, their
  chest, top and middle, and the floor's weapons, read from the true state
  with no field, delay or memory. Everything section 4.1 lists exists in
  `main.js`; none of it is in the view.
- The clone's walk already takes a goal and a facing separately, so sideways
  and backward steps need nothing new there. It does not collide with the
  player. Sideways steps draw as forward steps, as the player's strafe does.
- The clone's look snaps to the player's true head every frame, and its test
  guard is aimed from that look.
- The clone's eyes are already known per eye in the browser (lost, shut,
  fine), by the function the player's use.
- Noises are recorded only while the player is blind and do not say who made
  them.
- The reach of any held weapon can be measured for the player as it is for
  the clone: fist 0.61 m, dagger 0.74, mace 1.14, sword 1.32, spear 1.60 in
  one hand and 1.92 in two.
- A knob is one line on the server and bumps no stored format; the count (93
  at 9152b75) is pinned in four places. `clone.walk_mm_s`'s default is
  pinned by a test.
- The clone's acceleration is a constant 6 m/s².
- The grip line names no body and the server applies it to the player only.
  The clone can already raise a guard and crouch through existing paths.
- The frame-by-frame contact loop lives in `main.js`, which no test loads;
  its only other form is a hand-kept rebuild in a calibration tool. One
  trial of a blow along its sampled path costs 0.3 to 0.5 ms and names the
  part met among sixteen (a whole leg is one part; "the back" is not one).
  A trial against a moment-old pose needs its own placed copy of the body.
- Many tests and tools call the plain mind by name.

Calls made on it **(call)**
- 3E-1 is planned now against 9152b75 and built after all of 3B is merged;
  every 3E plan starts by re-reading itself against the then-current code.
- The blind clone's wild swing moves into 3E-1 (4.5).
- The dial's knobs and what it reaches in 3E-1 (section 5).
- One walking-pace knob for both minds, its default and its pinned test
  changed; the new acceleration knob; the head's turning rate (section 7).
- The grip line gains a body, in 3E-2 (section 12).
- In 3E-2 a trial is run along the blade's sampled path with the game's own
  path, cut and weapon-meeting functions, in a new pure module, and a test
  holds it to the calibration tool's frame-by-frame result. The player's
  frame loop is not refactored for it.
- "The back" and the finer targets (neck, weapon hand) are told apart in
  3E-2 from the part met and where on it, and which way the player faces.

Nothing in the check needed the owner.

Approved by the owner (2026-11-15, "I approve"): this design, with the calls
listed to them. The plan for the first build is
`docs/superpowers/plans/2026-11-15-stage-3e1-eyes-and-feet.md`; it waits for
all of 3B to be merged.
