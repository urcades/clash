# Stage 3A: the clone attacks, and the player is mortal — design

Date: 2026-11-13. First piece of stage 3 of the voxel duel arena
(`2026-11-12-voxel-duel-arena-design.md`). Builds on `eyes` at 9228301
(stage 2B complete; walking is the default, Shift runs).

Lines marked **(owner)** are the owner's words or direct answers. Lines marked
**(call)** are the designer's choices; the owner read the list of them and
said "it was great, we should proceed", without ruling on each. Everything
else is left to the builder.

## 1. Where this sits

The owner described the fight they want: the clone "advancing up on me, or
taking advantage of my back turned and attempting to gank or surprise attack
me, def taking advantage of positioning"; an exchange is "a lot of circling
and cautious stabs - right now because we are unarmored, fights are deadly
and can end very quickly - we'd try to go for vital parts or disarming".
For defence: "I'd like to be able to parry, I'd like for weapons to be able
to bump against one another and prevent travel, I want active blocking
capability (maybe well-timed blocks are parries), I think we should consider
figuring out what per-hand wielding looks like, and allowing weapons to be
carried with shields (think: Elden ring or dark souls style multi-hand
armaments)"; "double tap dashing should include invulnerability iframes, and
should be able to be performed with no cooldown, but maybe expend a stamina
bar".

That is five pieces, in the order the owner agreed ("This works"):

1. **3A (this document):** a plain clone that attacks; the player can be
   hurt, crippled and killed.
2. 3B: weapons meet (bump and stop each other), active block, a well-timed
   block is a parry.
3. 3C: the dash gets a window of invulnerability, no cooldown, and spends
   stamina.
4. 3D: per-hand wielding and shields.
5. 3E: the clever clone (circling, probing, vitals and disarms, taking the
   player's back, backing off from a swing; blind and half-blind behaviour
   from the eyes design; it blocks, parries and dashes too).

Each is brainstormed, designed, planned and played in turn. Nothing in 3A
should make 3B–3E harder: in particular the clone's decisions are made in
one place that 3E replaces, and the clone attacks through the same code
path the player's attacks use.

## 2. Goals, non-goals, anti-goals

Goals
- The clone walks up to the player and attacks with the weapon it holds.
- The player's body takes damage by the same rules as the clone's and the
  player feels it: weapons dropped, going down, crawling, unconsciousness,
  death.
- A death screen, and R to start again.
- Either able hand can hold a one-handed weapon, for both bodies.
- The arena still works as a tester: a key makes the clone passive again.

Non-goals (later pieces)
- Blocking, parrying, weapons bumping (3B). Dash invulnerability and
  stamina (3C). Choosing hands, two things held at once, shields (3D).
  Circling, probing, flanking, fear, target choice by intent, blind
  behaviour (3E).
- Blood-loss effects (dimming vision, passing out from bleeding), bandages,
  healing: the later bleeding piece. In 3A the player dies as the clone
  does: by the brain or the heart.
- Any indicator of being hit. **(owner)** "The injuries I sustain on my
  character are enough": no flash, no direction marker, no health or damage
  text for the player.
- Multiplayer. One browser plays one player against one clone.

Anti-goals
- The clone must not cheat: its blows are resolved by the same server rules
  as the player's, with the same swings, reach, timing, rolls and damage.
- A passive clone (the toggle off) behaves exactly as the clone does today.
- The sword's pinned strike and fixtures stay as they are.

## 3. The plain clone

- **(call)** It walks (not runs) toward the player until the player is within
  the reach of what it holds, turns to face them, and attacks. If the player
  moves out of reach it follows. It keeps a small distance so the two
  bodies do not grind against each other.
- **(call)** Attacks: the same swings the player has for that weapon's style.
  Mostly light clicks, sometimes a heavy, occasionally a held charge; a
  short pause between attacks. Proportions and the pause are tuning values
  (start: 60 % light click, 25 % heavy click, 15 % charged, split evenly
  between light and heavy; a pause of 0.6 to 1.2 s after each swing's
  recovery). The swing variant is the one the style gives for its own
  movement at that moment (standing: the plain one).
- **(call)** Aim: at whatever part of the player is in front of its weapon at
  the height the swing naturally comes in; it adjusts the aim height toward
  the player's torso when standing and toward whatever is highest when the
  player is on the ground. No deliberate target choice (3E).
- Its swings are visible and readable as the player's are: the same windup,
  hold when charging, active stage and recovery, at the same speeds.
- **(call)** It keeps fighting hurt, by what its body can still do (its
  existing capabilities): it cannot swing an arm that does not work; with
  its weapon hand gone it takes the weapon up in its other hand if it can
  reach it (section 5), or punches bare-fisted with the hand it has; down
  on a stump or its knees it shuffles toward the player and attacks from
  there; dragging itself by the arms it still comes. Unconscious or dead it
  does nothing. A clone with no working arm cannot attack and only follows.
- It stops attacking when the player is dead or unconscious **(call:**
  it stands over them**)**.
- A blind or half-blind clone behaves as a seeing one in 3A (its behaviour
  is 3E).
- **(call)** The passive toggle: one key (builder's choice of a free key,
  e.g. `P`) switches the clone between fighting and passive. The arena
  starts with the clone **fighting**. The state shows briefly on screen
  when it changes, like the view's name, and R does not change it.
- Where the clone's decisions are made (browser or server) is the
  builder's choice, with these constraints: the server resolves every
  strike and remains the authority on both bodies; whatever makes the
  decisions is one module with a narrow interface (what it sees: both
  bodies' positions, facings, capabilities, held weapons, swing states;
  what it returns: move, face, attack kind/variant/charge/aim), so 3E can
  replace its inside.

## 4. The player is mortal

The player's body already has the same voxels, tissues, capabilities, wounds,
breaks, severing and eyes as the clone's, on the server. 3A makes the
browser act on them for the player as it does for the clone.

- **Death.** **(owner)** 'I just want to see a "YOU DIED" (Cause of death
  goes here) Full screen text, then I can press r to reload the arena.'
  - **(call)** The text is over the world, which stays visible but dimmed;
    the clone carries on (it stands over the body). Input other than R, the
    view key and the tuning panel does nothing.
  - **(call)** The cause is read from the blow that killed: what it did and
    with what, e.g. "Spear thrust through the eye", "Decapitated by a
    sword", "Heart pierced by a dagger", "Skull crushed by a mace", "Brain
    cut by a sword". The builder lists the causes it can tell apart from
    what the server knows about the killing strike (weapon, contact kind,
    the organ or cut that crossed the threshold, whether the head came
    off) and falls back to "Killed by a <weapon>".
  - R reloads the arena as it does now: both bodies whole, weapons on the
    rack, blood gone.
- **The clone's death** shows no full-screen text. **(call)** A brief "CLONE
  DEAD" appears the way the view's name does; its condition list already
  says "dead".
- **Unconscious.** **(call)** Knocked out but alive (the brain rule's middle
  case): the screen goes to the both-eyes-blind murk with "UNCONSCIOUS"
  over it; the body drops; nothing can be done except R. There is no
  coming round in 3A (nothing heals), so this is in practice a slower
  death screen; say so on screen: "UNCONSCIOUS — press R".
- **Legs.** **(owner)** "Crawl around". The player uses the clone's existing
  postures: one leg gone below the knee → down on the stump and the other
  knee, shuffling; gone at the thigh → a knee and a hand; both gone →
  dragging by the arms. A leg that is broken or cannot bear weight counts
  as it does for the clone. Movement is slow (the clone's posture speeds),
  no run, no dash, no jump. The first-person eye drops to the posture's
  head height **(call:** with the roll toward the bad side the original
  design's table asks for**)**; third person and overhead simply show it.
- **Arms.** **(owner)** "attack with whatever upper limbs I have". A hand
  that is cut off, or whose arm is broken through or nerve-cut, drops what
  it held (the server already decides this through the grasp
  capabilities). The player attacks with any arm that works: see section 5.
- **(call)** From the ground, swings come from the posture's shoulder
  height, so they meet legs and hips unless the target is down too. The
  aim (camera pitch, or the hovered part overhead) works as standing.
- **Eyes** are already built; the clone's blows can now cause them.
- **Being cut apart.** The player can be decapitated and lose limbs; the
  pieces fall, tumble, bleed and can be struck, as the clone's do. The
  player's view stays with the body (a severed head is a death).
- No hit feedback beyond this (section 2).
- **(call)** The player's own condition list is not shown (the owner: the
  injuries are enough); the clone's stays.

## 5. Either able hand

**(owner)** "Ideally we'd support being able to pick up a weapon in whatever
able hand is left over."

- **(call)** One-handed weapons (sword, mace, morning star, dagger) can be
  held in the left hand when the right cannot grasp. The rack's hold-E and
  picking a weapon up from the floor put it in the able hand; the swings
  mirror, as the fists' already do.
- **(call)** While the right hand can grasp, the body is right-handed:
  weapons go to the right hand as now. Choosing a hand, holding two things
  and shields are 3D.
- **(call)** The spear needs two working hands. With one, it cannot be
  wielded: the rack and the floor hint say so and offer nothing; a spear
  already held when a hand is lost is dropped. (This holds for the
  either-hand build only; section 5b replaces it when grips are built.)
- The gloves: a glove on a hand that is gone is gone with it; the other
  still punches.
- **(call)** With no weapon and at least one working hand, a body punches
  bare-fisted with it: the fists' swings without gloves (weaker and
  harder on the puncher is not modelled; the bare fist uses the glove's
  zone with its own, smaller numbers, to be seeded by the builder so a
  bare punch bruises but does not break bone on a click).
- The same rules hold for the clone: it re-arms with its other hand when
  its dropped weapon is within reach, else punches.
- The server's `holds` already keys by (body, hand); what changes is which
  hand a swap or pick-up uses and that a strike may come from the left
  hand's weapon. The strike line's layout is kept; if it cannot say which
  hand swung, the builder extends it in the least disruptive way and says
  how.

## 5b. Grips: one hand or two (added 2026-11-14)

**(owner)** "Maybe we do support both one-handed and two-handed holding for
all weapons where it makes sense to (two-handed wielding of gloves makes no
sense, but you can reasonably one or two-hand the other weapons)." Asked
what two hands should give: "More force for sure, higher-velocity attacks,
deeper penetration, maybe a slightly different attack pattern."

This replaces section 5's rule that the spear needs two hands, and is built
after either hand (see section 8, 3A-2b).

- **(call)** The sword, mace, morning star and spear each have two grips:
  one-handed and two-handed. The dagger is one-handed only and the gloves
  are unchanged.
- **(call)** One key switches grip while both hands can grasp. A weapon is
  taken up in the grip it has today (the spear in two hands, the others in
  one). The grip is remembered per body until the weapon changes.
- **(call)** With one grasping hand the grip is one-handed and the key does
  nothing. A body holding two-handed that loses the use of a hand keeps the
  weapon in the other hand, one-handed; it drops it only when neither hand
  can grasp. So the spear can now be held and used with one hand.
- **(owner)** Two hands give more force, faster blows and deeper wounds.
  **(call)** The grip a weapon has today keeps today's numbers exactly, so
  the recorded sword strikes (one-handed, right-handed) do not change. The
  new grip is seeded from it: a new two-handed grip (sword, mace, morning
  star) hits about a third harder, moves about a fifth faster and cuts or
  crushes deeper in proportion; the new one-handed spear loses about the
  same and reaches shorter, held nearer the middle ("faster" is made
  precise in section 8, 3A-2b). The exact numbers are
  the builder's to seed and the owner's to tune; each is a tuning value or
  a weapon number, not a constant buried in code.
- **(owner)** "Maybe a slightly different attack pattern." **(call)** Each
  grip has its own swings for the same clicks and aims:
  - two-handed sword, mace and morning star: wider arcs with the body
    turning into them, and the heavy attack is an overhead cleave;
  - one-handed spear: jabs only, shorter and quicker, no sweep;
  - one-handed sword, mace and morning star and the two-handed spear:
    today's swings.
  The owner judges these by playing; they are the first thing to change if
  they read wrong.
- **(call)** Two hands cost something so the choice is real: a two-handed
  swing takes longer to recover from than the same weapon's one-handed
  swing. Stamina is 3C and is not part of this.
- **(call)** The free hand of a one-handed grip does nothing in 3A. A
  second weapon, a shield, or choosing which hand holds are 3D.
- The server is the authority for the grip: it is part of what a body
  holds, the strike is resolved with the numbers of the grip the server
  has, and the server refuses a two-handed grip when a hand cannot grasp.
- The clone uses the same rules. In 3A-3 it holds each weapon in the grip
  it is taken up in and goes one-handed when it loses a hand; choosing a
  grip to suit the moment is 3E.
- A lost hand that held a two-handed weapon is drawn letting go: the
  weapon stays in the other hand and does not fall.

## 6. Constraints

- Server: Rust, fold3; no floats stored; views cannot read tuning or the
  clock; one transaction per strike or swap. The server stays the authority
  for both bodies' damage, capabilities, holds and deaths.
- Client: plain JS, WebGL2, no libraries, no build step.
- The clone's attacks go through the same swing, contact and strike code as
  the player's (the anti-cheat goal is structural, not a tuning promise).
- The player's postures reuse the clone's posture code; no second copy.
- Works in all three views; the overhead view's hover aiming works from the
  ground too.
- With the clone passive and the player unhurt, play is exactly as before.
- Pure logic (the clone's decision function, the cause-of-death wording,
  which hand takes a weapon, the posture chosen for the player) is tested
  with `node --test` / `cargo test`.
- Walking is 0.35 of the run speed (`Move.C.WALK`); Shift runs. The clone
  walks in 3A.

## 7. Left to the builder

- Where the clone's decisions run, within section 3's constraints.
- How the clone's swing reaches the server (the existing strike request
  with the clone as attacker, or a server-made strike), provided the same
  rules resolve it.
- The key for the passive toggle; the exact on-screen wording and timing of
  the brief notices.
- The list of causes of death the server can tell apart.
- Bare-fist numbers; the clone's attack mix and pause as tuning values and
  their names.
- How the first-person eye follows the player's posture.

## 8. What the builder check found, and the calls made on it

The check read the code against this document. The server already resolves
a strike from any body against any body with no player/clone split in
damage, capabilities, wounds, breaks, pieces or holds, and never looks at
which hand swung; left-hand holds and per-hand grasp exist. The rest is
**(call)** unless marked.

Three plans, built in this order (the third needs the first two):

1. **3A-1, the mortal player.** 2. **3A-2, either hand.** 3. **3A-3, the
clone attacks.**

3A-1, the mortal player
- The server's `release` skips the player ("the player's hands cannot be
  lost yet"): that skip goes, so a lost or useless hand drops what it held.
  A dropped item follows the hand it fell from, as the clone's does (today
  the player's drops appear at the feet).
- The browser's posture, limp, hull, break-hinge and reveal machinery is
  wired for the clone only, and the player's changes apply the moment they
  arrive. It becomes per body: the player gets the same postures, the same
  hanging broken limbs (seen in third person and overhead), and its wounds
  are revealed as the blade passes, as the clone's are. One implementation,
  two bodies.
- `Move` learns posture: crawl and shuffle speeds (the clone's), no run, no
  dash, no jump when down.
- Cause of death: the server knows nothing today that could word it. It
  gains a `deaths` table written in the strike's transaction when a body
  stops being alive: the body, the weapon, the attack, whether the contact
  was an edge, a point or blunt, and what crossed the line (brain, heart,
  or the head coming off). A `death` frame carries it, so a reload while
  dead shows the same screen. R clears it.
- The death screen overrides the blindness murk (a dead body otherwise
  reads as fully blind): the world is dimmed, not murked. Unconscious keeps
  the murk.
- The server refuses a strike from a body that is dead, unconscious, or
  cannot grasp with the hand that holds the weapon (today only the browser
  enforces this).
- Testing this plan before the clone attacks: a second test key makes the
  clone's held weapon strike the player once with a plain light swing from
  where it stands (through the real strike path), so every injury can be
  produced; it is removed or kept as a testing aid when 3A-3 lands.

Calls made while planning 3A-1 (`docs/superpowers/plans/2026-11-13-stage-3a1-mortal-player.md`)
- Revealing a blow on the player as the blade passes moves to 3A-3: until
  the clone has a swing there is no blade to pass, and the reveal is tied
  to the swing that 3A-3 makes per attacker. In 3A-1 a blow on the player
  applies when the server answers.
- The test key needs no new server message: the strike line already names
  its attacker. `K` is a light and `L` a heavy blow from the clone's weapon,
  aimed with the player's own look pitch; `clone.evade` must be off or the
  clone keeps out of its own reach.
- An unconscious body lets go of what it holds (today it keeps its grasp);
  this holds for the clone too.
- Unconsciousness comes only from a blunt blow to the head, and the clone
  holds only its sword until 3A-3, so in 3A-1 it is checked by forcing the
  state, not in play.

3A-2, either hand
- `swap` on the server always uses the right hand and checks only its
  grasp: it takes the able hand (right first), and refuses the spear
  unless both hands grasp.
- The swing code is right-arm-only except the fists. A left-handed swing is
  the right-handed one mirrored, side-dependent variants swapped with it
  (a cut from the right becomes a cut from the left), for the keyed sword
  swings, the dagger's stabs, the aim, the reticle and the overhead aim
  tables. This is the riskiest part of 3A; the sword's pinned right-handed
  fixtures do not change.
- Bare fists: there is no unarmed weapon today (fists are the worn gloves
  item). An unarmed body has an implicit bare-fist weapon with its own
  smaller numbers; the mechanism is the builder's.
- With one working hand, both click kinds punch with that hand (today light
  is the left fist and heavy the right).
- A glove is not drawn on a hand that is gone.

Calls made while planning 3A-2 (`docs/superpowers/plans/2026-11-14-stage-3a2-either-hand.md`)
- A left-handed swing is computed as its right-handed twin and mirrored
  about the body's centre plane; the side-named variants are exchanged
  first, so the blade crosses the way the player asked. The strike still
  names the variant the player asked for.
- The bare fist is a seventh weapon row, `fist`, that is never an item: a
  body with nothing in either hand holds it, and one grasping hand is
  enough. Its numbers are set so an uncharged punch bruises and breaks
  nothing.
- An unarmed body stands with its arms down, as today; the guard is the
  gloves'.
- One-handed and neither hand grasps: the swap is refused with "neither
  hand can grasp the <weapon>". With one hand, the spear is named but not
  offered: "the spear needs both hands".
- A test key, `H`: the clone's sword takes the player's right hand (the
  left if the right is gone), so either hand can be tried in one press.
- The clone cannot pick anything up until 3A-3; in 3A-2 its left-hand
  holding is checked by forcing its holds.

3A-2b, grips (section 5b; built after 3A-2 and before 3A-3, its own plan)
- Built second so either hand can be played while it is made, and so the
  mirroring of 3A-2 is settled before each weapon gains a second set of
  swings.
- It undoes one thing 3A-2 builds: the spear being refused and dropped
  with one hand.
- What the builder check found (2026-11-14,
  `.superpowers/sdd/2026-11-14-stage-3a2-either-hand/builder-check-grips.md`);
  all **(call)**:
  - "Faster" has no meaning in the server's force sum (momentum is the
    weapon's base, the roll, the body's speed and the charge; the blade's
    speed never counts). It means shorter wind-up and active times in the
    grip's attack rows. Seed for a new two-handed grip: force × 4/3,
    wind-up and active × 5/6, recovery × 5/3. (First seeded at × 1.25;
    the final review measured that two hands then cost nothing between
    swings, so the recovery was raised until a full two-handed cycle is
    about a fifth longer than the one-handed one.)
  - Today's rows are not edited. A new grip is new rows beside them (the
    attack name carries the grip, so the recorded strike, the recovery
    timing and the death wording can tell them apart), and the `Weapon`
    row gains no field, because a pinned test compares it whole.
  - The grip lives in `holds`: one row is one hand, two rows naming one
    item are two. Every place that derives two-handedness from the
    weapon's `hands` number follows the holds instead. Which grips a
    weapon allows comes from data.
  - The one-handed spear is a different shape on the server as well as in
    the browser (grip point, length, zones), not only different numbers.
    It has no sweep today; its six strokes become shorter one-arm strokes.
  - Every grounded heavy attack of a two-handed sword, mace or morning
    star is the overhead cleave, except the lunge; the air chop is kept.
  - A grip cannot change during a swing or its recovery; the key shows a
    brief notice then, and does nothing with the dagger or gloves. Taking
    an item up again gives its default grip.
  - A two-handed weapon whose right hand is lost goes to the left hand, so
    the one-handed spear needs left-hand (mirrored) strokes too.
  - The toggle is one new request line; the strike request is unchanged.
  - The key is Q.
  - Size: eight or nine tasks. The riskiest is the two-handed swings: the
    swing-key tool has only ever solved one arm, and must keep a second
    hand on the handle through wide arcs within the joints' limits.

3A-3, the clone attacks
- The swing, cut and strike pipeline in the browser is a set of single
  globals wired to the player as attacker and the clone as target. It
  becomes per attacker, so the clone's swing is the same code with the
  bodies exchanged. This refactor is the largest cost in 3A.
- The clone's decisions run in the browser (the server does not know where
  the clone is). They live in one module with the narrow interface of
  section 3.
- Re-arming: `swap` gains the body it is for, so the clone can take a
  weapon from the floor with the same reach and hand rules as the player.
- Fighting ignores the existing `clone.evade` behaviour (today's clone turns
  toward the player and backs away within 1.8 m); passive is today's clone
  exactly, evade included. The toggle is separate from that tuning value.
- The clone walks at its existing 1.6 m/s (the player's walk is 2.8 m/s,
  the run 8): the player can always walk away from it. Its speed is a
  tuning value for the owner to judge.

Calls made while planning 3A-3 (`docs/superpowers/plans/2026-11-14-stage-3a3-clone-attacks.md`); all **(call)**
- What the clone's blow did to the player is shown as its blade passes, as
  the player's blow on the clone is, and that includes the player losing
  grasp or being locked out.
- The hit pause applies to the clone's swing too. The player's body does
  not lean when struck (no hit indicator); the clone's lean stays.
- The clone's weapon takes no blood stains yet.
- The clone never walks to a weapon and never uses the rack: unarmed, it
  takes a weapon lying within floor reach of it, else punches.
- `K` and `L` make the clone perform a real light or heavy swing; `H`
  stays. The passive key is `P`; the arena starts fighting; R keeps the mode.
- The clone stops at 0.85 of the reach of what it holds, never nearer than
  the two bodies' radii plus 0.15 m, and attacks when in reach and facing
  within 20 degrees. A charged attack is held 40 to 100 % of full charge.
- It aims at the middle of a standing player's chest and the highest point
  of a downed one; from its knees or the ground its aim lands low.
- `swap` names its body as an optional first word; the old lines mean the
  player. New tuning values: `clone.walk_mm_s`, `clone.light`,
  `clone.heavy`, `clone.charged`, `clone.pause_min_ms`, `clone.pause_max_ms`.

## 9. Done means

- From a fresh load the clone walks to the player and attacks; standing
  still, the player is hurt and killed within a few blows, by the same
  wounds the player's own weapon makes on the clone.
- "YOU DIED" with a cause that matches what happened; R starts again.
- Losing a leg puts the player down; they can crawl and still attack.
  Losing the sword hand drops the sword; walking to it and holding E takes
  it up in the left hand, and it swings.
- The clone, maimed the same ways, does the same.
- After 3A-2 the spear cannot be used one-handed; after 3A-2b it can, and
  the sword, mace, morning star and spear each switch between one hand and
  two with a key, two hands hitting visibly harder and deeper.
- The passive key gives back today's clone.
- A recorded exchange shows the clone's blow resolved with the same
  numbers the player's identical blow gets (same weapon, attack, charge,
  roll and geometry → same wounds).
- All existing tests pass.
- The owner plays it and judges the clone's pace, how often it lands, and
  how the injuries feel; the mix and pauses are tuning values.
