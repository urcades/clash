# Readout and bodies on the ground

**Status:** approved by the owner 2026-12-06 ("I approve"), with the open questions' guesses as they stand. All five slices built, merged and deployed 2026-12-07.

Project 11 in `docs/BACKLOG.md`. It takes in FEEDBACK 2026-11-15 ideas 1
(blood runs down any steep surface), 2 (ground pieces become ragdolls) and
4 (a status and damage log per fighter), the TAB stats view from project 4,
and three fix-ups: "hits on a lying body report torso", "blood under the
gallery or bridge also shows on the deck above it", and the clone that
cannot roll out of fire (hazards slice 5).

Lines marked **(owner)** are the owner's answers from the design
conversation of 2026-12-06. Lines marked **(call)** are calls the main
session made and stated to the owner, who did not object. Lines marked
**(guess)** are this design's own, for the owner to check.

## 1. What the owner asked for

1. **Ragdolls, B: the living too.**
   - **(owner)** Corpses and severed parts become jointed and limp: they
     flop as they land, fold over edges, and can be hit, kicked or knocked
     into water or onto spikes.
   - **(owner)** A living body goes limp when it faints, is knocked out or
     falls badly, and gets up if it can.
2. **Readout, C.**
   - **(owner)** The one shared log splits into two logs, one per fighter,
     in plain words. Yours says what you felt. The clone's says only what
     could be seen happening to it, never its insides.
   - **(owner)** An after-fight report on any death: each wound, what it
     did, and what killed. It covers both fighters, closes with a key or
     after a while, and stays reachable in TAB.
   - **(owner)** A live TAB view of your own body as felt: no bars, no
     numbers. "I think a tab menu as a general-purpose paper doll
     equipment management ui is where we want to go anyways, so we might
     as well start somewhere."
3. **TAB, C. The game keeps running while TAB is open.**
   - **(owner)** A paper doll of your body as felt: where it hurts, what
     bleeds, what won't work. It also shows your stats, and what you hold,
     wear and carry.
   - **(owner)** With the mouse: take armour off and put it on; move
     weapons between hand, belt and sheath; drop things; click a wound to
     bandage that one; pull out a chosen lodged arrow.
   - **(owner)** Each action takes the same time and follows the same body
     rules as in the world: a hand that can't grip can't do it.
4. **Blood, C.** **(owner)** "I think it'd be good for blood to splatter
   aplenty, but to be subject to environmental dynamics - if a
   player/opponent is cut or bled in water, the water should start to take
   on the color of blood. But water also washes off surface blood - rain
   (if implemented) would also wash blood away."
   - Blood runs with gravity on any surface. On a lying body it runs
     world-down, not along the body's own down.
   - On walls, blocks and ledges it runs down, pools on floors and drips
     off edges.
   - Fix the bug where blood under the gallery or bridge also shows on the
     deck above (one paint cell per column).
   - Blood darkens and dries over time.
   - Feet and dragged or limp bodies smear it and leave tracks.
   - Bleeding in water tints the water. Running water carries the tint
     downstream, and still water holds it.
   - Water washes blood off bodies and blocks that go into it.
   - Rain is not built; rain should wash blood (side list, with weather).
5. **Getting up, C.**
   - **(owner)** Once the body can rise, any movement key starts getting
     up. It takes time, slower when more hurt, and can be interrupted.
   - **(owner)** While down, you can roll or crawl a little if your limbs
     work.
   - **(owner)** You can lie down at will: to roll out a fire, duck, or
     play dead.
   - **(guess, owner's own guess)** The key: crouch held plus dash. TAB is
     now taken by this project; I, U and the digits stay free.
   - **(owner)** The clone gets up, lies down and rolls by the same rules,
     1:1. It rolls out of fire, which hazards slice 5 left it unable to do.
6. **Calls by the main session:**
   - **(call)** A limp body takes real blows from what it tumbles into,
     through the existing landing and strike code.
   - **(call)** A blow on a lying body is aimed by where it lands. This
     fixes "hits on a lying body report torso".
   - **(call)** The living push limp bodies by walking into, kicking or
     hitting them.
7. **Build, C: all in one go,** played as a whole at the end, in about
   five slices (section 10).

## 2. Goals and non-goals

Goals
- Bodies on the ground behave as bodies: jointed, limp, heavy, pushed,
  struck, drowned and burned by the same rules as the standing.
- A living body can be down and come back up, by the same code for both.
- Blood is matter in the world: it lands where it lands, runs down, pools,
  dries, is smeared and is washed.
- The player learns what happened to them through their body, and what
  happened to the clone through their eyes, in words.
- A first TAB screen: the body as felt, and its gear, worked by the mouse.

Non-goals
- A general physics engine. Ragdolls collide with the place and are pushed
  by the living; ragdolls do not collide with each other (section 3.6).
- Carrying or dragging a body by hand, rain, a full inventory (side list).
- Any number or bar on screen for the body.

## 3. Ragdolls

### 3.1 Today

- `game/client/pieces.js` moves each corpse, severed part and loose item as
  **one rigid body**: a record `{ id, kind, origin, bornMs, item, rested,
  live, at, vel, frozen }`, where `at` is position plus a quaternion and
  `frozen` is the source body's 42 pose ints at the cut. Its voxels are
  drawn by `bones()` = the piece's transform × `Rig.matrices(frozen)`.
- `substep` integrates at 1/240 s (at most 24 a frame) and pushes the
  piece's corner points (up to 578 directions) out of blocks with
  `Place.pen`. It sleeps after 0.4 s still and sends one line,
  `rest <id> <x y z mm> <qx qy qz qw ×10000>`.
- Pieces touch only the place. Only the player's feet nudge them
  (`nudge`). They do not hurt or get hurt when they land:
  `fall::judge_at` refuses any piece ("body {} cannot land").
- A dead or fainted body is not physical: `Clone.posture` gives
  `CRUMPLED`, and `motion.js` eases to a fixed slack pose on the front, the
  back or a side (`fallOf`), over `STUMBLE_S` 1 s. When the clone's
  successor spawns, `respawn.rs` `lay_corpse` copies the dead clone into a
  `pieces` row of `Kind::Body`, rested at `STILL`, frozen in the drawn
  pose.
- The server already strikes pieces and corpses voxel by voxel
  (`Placement::Rigid`) and lying living bodies by their sent pose
  (`Placement::Posed`).

### 3.2 The model: the rig's own bones, jointed

- **A ragdoll is the rig's 18 bones** (`rig.js`: the 16 parts plus the two
  shins), each a rigid body with its own voxels (each voxel belongs to one
  bone: `Cut.boneOf`, server `rig::bone_of`).
- **Each bone's mass** is the mass of its voxels (the server's tissue
  masses, sent with the body; plus worn armour on that part, and a held
  item on the hand). **Each bone's contact points** are `Motion.hull`'s
  extreme voxel corners for that bone (a few per bone, about 16; the hull
  already used to lay bodies on the floor).
- **Joints are the rig's joints with the rig's limits** (`rig.js` `TYPES`,
  the server's `rig::limits()`): waist, neck, head, shoulder, elbow, wrist,
  knuckles, hip, knee, ankle, each with its own degrees of freedom and
  ranges. **(guess)** A dead body uses the same limits as a living one:
  they are the body's, not the will's. Joints are soft near the limit and
  damped, so a body flops and settles instead of snapping.
- **The solver (guess):** position-based, as `pieces.js` is velocity-based
  today. Each substep: move each bone; hold each joint's pivot together;
  then turn each child bone so that its angles to its parent, read in the
  joint's own order, fall inside the limits (read, clamp, rebuild); then
  push contact corners out of blocks with `Place.pen`, with
  `pieces.js`'s restitution and friction. At 1/120 s, 2 substeps a frame,
  6 iterations.
- **What is drawn is what the server judges.** After each frame's step the
  page reads the pose back as pose ints (section 3.4) and draws from
  `Rig.matrices` of those ints. So the voxels drawn, hit-tested by
  `cut.js`, and placed by the server are the same, to the int.

### 3.3 Severed parts: joints from what was cut

- `sever::split_with` decides a piece by voxel connectivity, not by bones.
  A forearm cut gives one piece holding lower-arm, hand and finger voxels,
  with their part ids. This stays.
- **A piece's joints are the rig's joints between two bones it holds**,
  where structural voxels (the same rule as `split_with`'s) still join
  the two bones across the joint. A cut through the wrist that leaves only
  skin joins nothing there: the hand is its own piece already.
- **A piece's root is its bone nearest the hips** in the rig's tree (the
  lower arm for a forearm with its hand). Its `at` is that bone's frame.
  Joints below it move; angles above it stay frozen and do not matter.
  **(guess)** This is chosen so that a joint's angle never moves the root,
  which keeps the `at × matrices(pose)` rule `pieces.js` and `pose.rs`
  already share.
- **A broken bone becomes a joint.** A bone broken to level 2 (`breaks`)
  already hangs on the page by `BREAK_BONES` pendulum bones in `rig.js`.
  In a ragdoll the break is a loose hinge with a wide range, like those.
  **(guess)** The break bones stay page-only, as today: the server places
  the voxels of a broken limb by the rig's bones, as it does now.
- A piece of one bone (a hand alone, a head) is a rigid body, exactly as
  today.
- Items (`Kind::Item`) stay rigid.

### 3.4 Pose ints carry a ragdoll's pose

- `pose.rs` already has the form: 42 ints, position (mm), yaw (mrad),
  lift (mm), pitch and roll (mrad), then 35 joint angles in centidegrees in
  `rig::JOINT_ORDER`. `Pose::clamped` keeps the angles inside the limits.
- **A living or dead whole body's ragdoll pose is its pose ints**: the
  hips bone's frame gives position, yaw, pitch and roll (lift 0); each
  joint's relative turn gives its angles.
- **A piece's pose is `at` plus its pose ints**: `at` is the root bone's
  frame, `frozen` is the pose ints with the angles below the root as they
  are now.
- **The rest line grows** (format bump): `rest <id> <at 7> <n> <n pose
  ints>`. The server checks the pose with `Pose::clamped` (refusing one
  that is out of range), keeps the position inside the place, and stores
  the ints in `PieceRow.frozen`, with `at` and `rested`. **No floats are
  stored**; nothing new is stored while a ragdoll moves.
- The `pieces` frame already carries `frozen`, so a reload lays every
  corpse and part where it came to rest, in its own folded pose.
- A corpse is made at death, not at the successor's spawn: the dying clone
  goes limp as a ragdoll (section 4), and `lay_corpse` copies its last
  sent pose. **(guess)** `Respawn.line` sends the ragdoll's pose ints as
  it sends the drawn pose today.

### 3.5 Landing, blows and what a tumble does

- **(call)** A limp body takes real blows from what it tumbles into.
  Each bone keeps the speed of its last contact. When a bone meets a block
  faster than `rag.blow_speed` (knob, **guess** 3 m/s, about a 0.45 m
  drop), the page sends a landing for that body:
  - a living body: the existing `fall <body> <top mm> <feet 0> <pose
    ints>` line, with `top` the height its centre fell from;
  - a corpse or a part: the same line, now accepted for pieces.
    `fall::judge_at` today refuses pieces; it is changed to place a piece
    by `Placement::Rigid` with its pose, as strikes do, and judge it by the
    same rule: the momentum of the drop, `fall.blow_pm`'s share, a blunt
    slab under the lowest voxels, spikes and water by their own variants.
  - At most one landing per body per `rag.land_ms` (**guess** 300 ms); the
    server caps the drop by what the place allows, as it does now.
- So a corpse knocked onto the spikes is pierced by them, a severed arm
  thrown off the tower breaks its bones, and a fainting body that falls
  down the stair is hurt by each step it hits hard enough.
- **Water:** a ragdoll in a basin floats or sinks by its density
  (`water.rs`, the clone's floating rule: fat floats, bone and muscle sink,
  worn mass drags), bone by bone, and is carried by the flow boxes. This
  closes "items and pieces do not float" for bodies and parts. A limp
  living body face down in water drowns by the existing breath rule.
- **Fire:** a limp body burns as any body does (`fire.rs`, the lying
  height); a corpse's cloth burns. **(guess)** Fire on a corpse chars it
  (`fire::heat` for its parts) and is sent as today for the living.

### 3.6 Pushed, kicked and hit

- **(call)** The living push limp bodies. Each frame, each living body's
  hull (both bodies, not only the player, as `nudge` is today) pushes
  any ragdoll bone it overlaps out, and gives it a share of the walker's
  speed (`rag.push_share`, **guess** 0.5, `nudge`'s figure). A walker is
  slowed by the mass it pushes (**guess** by the pushed mass over its own,
  capped), so a walk into a corpse shoves it and does not pass through it.
- **Kicks:** there is no kick move. The stomp (fists and gloves, attack
  while crouched) and every blow that lands on a ragdoll give the struck
  bone an impulse: the `struck` reply's momentum left (`momentum`) along
  the blow's direction, × `rag.blow_share` (**guess** 1.0). A heavy mace
  blow throws a severed arm; a sword's thrust turns a corpse over.
- **Strikes** on a ragdoll are struck by its pose now, exactly as a piece
  is struck "by its transform now" (main.js): the strike line gains the
  pose ints for a piece that has them.
- Ragdolls do not collide with each other or with loose items
  (**guess**: the cost; side list). A ragdoll lying on another sinks
  through it.

### 3.7 Cost at 60 fps

- A ragdoll in motion: 18 bones × about 16 corners × 2 substeps = about
  600 `Place.pen` calls a frame, plus 6 iterations of 17 joints. Today one
  moving piece can cost up to 24 substeps × 578 corners. A ragdoll is
  cheaper than a rigid corpse is today. **(guess)** `pieces.js` moves to
  the same 1/120 s step for rigid pieces with fewer corners, with
  `pieces.js`'s 578-direction hull kept for pieces of one bone only.
- At rest a ragdoll costs nothing a frame (as now): it is not placed
  again, and its voxels' world positions are worked out once when it sleeps
  (blood runs need them, section 6.3).
- **At most `rag.awake_max` ragdolls move at once** (**guess** 6). Past
  that, the oldest moving ones are put to sleep where they are (they send
  their rest). Wakes come from a blow, a push, a change of voxels, or the
  block under them going.
- Measure: the builder logs the frame time with 6 ragdolls tumbling down
  the tower stair, on the grown place with fire and water drawn.

### 3.8 The clone's Nav and the duel simulator

- **Nav** (`nav.js`) maps only blocks. Ragdolls stay out of it: the clone
  walks into a corpse and pushes it, as you do (section 3.6). **(guess)**
  Its way is not blocked, only slowed, so no map change is needed.
- **Hazard** (`hazard.js`) costs no ragdolls.
- **The duel simulator** does not run ragdoll physics. A limp or down body
  in the sim is its pose from `tools/lying-body.mjs` (the four fixed
  falls), as the `downed` scenario does now, with section 4's timers (how
  long limp, how long to rise). Corpses and parts are not in the sim.
- **The lying aim (call).** "Hits on a lying body report torso" comes from
  the clone's aim, not the server: `blade.js` `downed` aims the neck at 0.6
  of the way from the body's box centre to the head, which falls on upper
  torso voxels. The fix aims at the bones where they lie: each target
  (head, neck, chest, hips, a limb) is that bone's place by
  `Rig.matrices` of the lying body's pose. The sim's `bladeToLying` tally
  stays the judge. The `struck` reply gains the parts it reached (section
  7.2), so the server says which part a blow met.

## 4. The states a living body passes through

### 4.1 Today

- The server's caps bits: grasp L and R, stand L and R, conscious, alive,
  two eyes (`caps.rs`). `Mortal.state` reads alive, unconscious, dead.
- `Clone.posture` gives STANDING 0, KNEELING 1, SITTING 2, DRAGGING 3 by
  the legs, CRUMPLED 4 when not conscious or dead. Speeds 1.6, 0.45, 0.3,
  0.2, 0 m/s. The server stores a posture only for the clone (`stance`
  line, `bodies::set_stance`).
- A faint (blood below `bleed.faint_pm`, or 8 s without breath) writes a
  `down` row, clears CONSCIOUS, lets go of what is held, and never wakes:
  R is the only way out. Pain never knocks a body down. A push off a ledge
  lands upright bodies on the back for damage only, then they stand.
- Fire on a body goes out after `fire.roll_ms` (3 s) with the `heat`
  line's LYING flag, but only a body with no working leg or no
  consciousness sends that flag, so no one can choose it.

### 4.2 The states

The postures grow from five to nine. The numbers stay where they are for
0 to 3, so the stored clone stance keeps its meaning.

| # | State | How in | How out | Moves |
|---|---|---|---|---|
| 0 | standing | rising done | going limp, lying down | as now |
| 1-3 | kneeling, sitting, dragging | by the legs, as now | as now | as now |
| 4 | **limp** | faint, knock-out, death, a bad fall | still and aware: down | none; a ragdoll |
| 5 | **down** | limp ends; lying down at will; a rise interrupted | rising, rolling, crawling | none |
| 6 | **rolling** | dash while down | the roll ends: down | a turn over, about 0.7 m |
| 7 | **crawling** | crouch held and a move key while down | let go: down | `crawl` speed |
| 8 | **rising** | a move key while down, if it can rise | done: standing (or kneeling); a blow: down | none |

- **Limp is the ragdoll.** The body's pose is the ragdoll's (section 3)
  and it is sent as pose ints, as the crumpled pose is today. CRUMPLED (4)
  becomes limp: the fixed crumpled pose of `motion.js` is kept for the
  duel simulator and as the shape "down" settles toward.
- **Down is the lying body under its own control**: from the ragdoll's
  rest, the body eases over `STUMBLE_S` into a lying pose on its back,
  front or side, whichever the ragdoll came to rest nearest (motion.js
  already has the three; **guess**). A body down has its weight on the
  ground and can be stood over.

### 4.3 What sends a body limp

- **A faint** (blood or breath, as today): limp until it wakes.
  - **(guess)** A breath faint wakes when breath comes back for
    `down.wake_ms` (**guess** 4 s): pulled out of water, smoke cleared. The
    `down` row is cleared then. A blood faint wakes only if the blood
    left rises back over the faint line, which nothing does yet, so it
    still does not wake. (The backlog lists "waking from a faint" as a
    call nobody ruled on; this is that call.)
- **A knock-out (new):** a blunt blow to the head whose blow on the brain
  passes `down.ko` (**guess**: a share of what crushes brain voxels, so a
  knock-out comes just below brain damage) clears CONSCIOUS for
  `down.ko_ms` × its share past the line (**guess** 3 to 12 s). It writes a
  `down` row of a new kind, KNOCKED, with the time it ends; `caps` reads
  it as a faint. It lets go of what the hands hold, as a faint does.
  Waking is a strike-free check in `blood::settle`'s pulse.
- **Death:** limp, for good.
- **A bad fall (new):** a landing judged off the feet, or on the feet with
  a drop past `fall.give_mm` × legs (the legs could not take it), or a
  landing whose blow broke a leg bone. The body goes limp for
  `down.fall_ms` (**guess** 600 ms) while the ragdoll settles, then is
  down. It keeps what it holds (**guess**: it is awake). Today's "lands on
  its back for the damage, then stands" goes: a body pushed off a ledge
  now lands and lies.
- **Not in this project:** knock-downs from a blow's push on flat ground,
  or a slip on ice (side list). These would move swing pins and the
  force model's tuning.

### 4.4 What it takes to rise (owner: C)

- **It can rise** when it is alive, conscious, not limp, has at least one
  leg that stands (STAND_L or STAND_R), and a hand or both legs to push
  with. A body with one leg rises to kneeling; with none it stays down and
  can only crawl (dragging, as today).
- **Any move key starts the rise** (**owner**). It takes `rise.ms`
  (**guess** 1200 ms) × (1 + how hurt), where how hurt is the pain's wear
  (`pain.rs`), plus `rise.wind_pm` for a body that is gasping or woozy
  (**guess** up to × 3 in all). Rising spends `rise.wind` of wind
  (**guess** a dash's worth). Out of wind, it cannot start.
- **It can be interrupted.** A blow that flinches the body (`pain.flinch`),
  a landing, or the body going limp puts it back down; the time spent is
  lost. While rising it cannot swing, guard or use E.
- Drawn as a blend from the lying pose through kneeling to standing, by
  the existing posture blend in `motion.js`.

### 4.5 Lying down, rolling and crawling

- **Lying down at will** (**owner**; the key is a guess, marked as the
  owner's own guess): crouch held plus a dash (the double tap of a move
  key). The body drops toward that side: limp for a moment as a ragdoll,
  then down. It spends a dash's wind. It can be used to roll out a fire,
  to duck under a blow or a swinging weight, or to play dead.
- **Rolling:** while down, a dash (double tap) rolls the body over once
  toward that side (about 0.7 m, `roll.ms` **guess** 500 ms), spending a
  dash's wind. It needs a working arm or leg on the far side (the side it
  rolls over). It is a short ragdoll throw with a turn, so it can roll off
  a ledge into water or onto spikes.
- **Crawling:** while down, a move key with crouch held crawls at
  `crawl.speed` (**guess** 0.25 m/s), the dragging pose, if one arm or one
  leg works. Without crouch, the same key rises (section 4.4).
- **Fire:** the `heat` line's LYING flag now comes from any down state
  (5 to 8). Rolling adds a new ROLLING flag, and a roll counts as
  `fire.roll_ms` / `fire.roll_pm` (**guess**: each roll counts as 1 s of
  lying), so three rolls put out a burning body.

### 4.6 What a body can do while down

| | down | rolling, crawling, rising | limp |
|---|---|---|---|
| swing | a light blow per hand, from the ground (below) | no | no |
| heavy | no | no | no |
| guard (F) | yes, what is held held across the body; no parry | no | no |
| E (take from the floor in reach, pull, light) | yes, in reach of a hand | no | no |
| E on levers, doors, the stand | no (**guess**: out of reach) | no | no |
| wrap (O) | yes | no | no |
| throw (Y) | no (**guess**) | no | no |

- **The ground blow (guess).** A new swing variant `ground` per weapon
  kind, as `crouch-plunge`, `rim-down` and `stomp` were made for the
  finishing blow: a short arc of the hand, in the lying body's frame,
  aimed by the look. Its speed and reach are less than a standing light
  blow by the force model (the body has no legs and waist behind it). It
  is judged by the server as any blow.
- **The server knows the posture.** Today it stores only the clone's
  stance. The player's page now sends the same `stance 1 …` line on each
  change of state, and the server refuses a strike from limp, rolling,
  crawling or rising, a heavy from down, a guard from anything but
  standing to down, and E and throw lines as in the table. **(guess)** The
  server trusts the page's posture as it trusts the pose it sends; the
  caps still decide what the body can do.

### 4.7 The clone, 1:1 (owner)

- **The same states by the same code**: its caps, faints, knock-outs and
  bad falls make it limp; it rises with a move it wants to make, by the
  same time; it crawls and rolls by the same lines.
- **It gets up** when its mind wants to go anywhere and it can rise.
  `feet.js` (helpless, re-arm) and `cower.js` (cower, plead) run on a down
  body as they run on a kneeling one now; when it cannot rise it crawls to
  a weapon (re-arm) or away (flee).
- **It rolls out of fire** (**owner**): `hazard.js` save step 3 becomes:
  water within `clone.douse_mm`, else lie down and roll, else off the fire.
  Lying in fire is worse than walking out of it when the fire is under
  it: **(guess)** it walks off the burning block first, then lies and rolls.
- **It lies down to duck**: not in its mind in this project (**guess**:
  the mind has no reason for it yet; side list). Nor does it play dead.
- **Against a lying player** who can now swing and guard from the
  ground, `feet.js` `downed` keeps out of a ground blow's reach and the
  finishing-blow aim uses the bone places (section 3.8). The comment "a
  lying body swings nothing" becomes wrong and goes.
- **Every clone change is proven with the duel simulator**, which gains
  the states and their timers (rise, roll, crawl) as stand-ins.

## 5. The two logs and the after-fight report

### 5.1 Today

- The page has no event log. The "one shared log" is the server's
  `strikes` events (the last 256, `schema.rs`), which hold no parts or
  tissues and are never sent.
- The HUD's top left lists the clone's conditions (`Hud.conditions`:
  "dead", "unconscious", eyes, a part disabled or damaged, a bone cracked
  or broken). Some of that is inside the clone.
- The death screen says how you died (`Mortal.cause`, `Mortal.screen`).
- No list of a life's wounds exists. The `wounds` table holds the open
  wounds only, merged within `MERGE_CELLS` and capped at 16; `by` and
  `weapon` are not sent. `Suffocated` cannot tell drowning, smoke, lungs
  and a cut cord apart.
- What reaches the page per body: `struck`, `caps`, `wounds`, `breaks`,
  `eyes`, `blood`, `pain`, `organs`, `death`, `holds`, `fire`, `water`,
  and the noises (`noiseAt`: swing, blow, step, fall, drop, clash,
  breath).

### 5.2 What the server keeps: harms (new)

- **A new table, `harms`**: one row per thing done to a body in a life,
  appended in the same transaction that did it, never merged:
  `(body, life, seq) → { at_ms, by, weapon, attack, variant, cause (blow,
  fall, spikes, fire, water, smoke, blood, breath), part, what (cut,
  crush, pierce, burn), reached (skin, fat, muscle, bone, artery, organ
  bits), broke (bone segment and level), severed (the part freed, if any),
  organ (which), stopped (caps bits lost by it) }`. All ints.
- Written by `strike.rs` (blows, falls and spikes go through it), `fire.rs`
  (a burn that chars a part, once per part per catching), `water.rs` and
  `organs.rs` (breath lost under water or in smoke), `blood.rs` (a faint
  from blood).
- **A life** is from spawn, R, or a growth re-form to death. Kept while the
  body or its corpse is kept; the player's last life and each corpse's
  only.
- **The death row gains `how`**: drowned, smoke, lungs, cord for
  `Suffocated` (the row's cause stays as is).
- **The `struck` reply gains the parts reached**: a tail ` w <part>…` of
  the parts whose voxels the blow removed or crushed, first touched first.
  This tells the logs where a blow landed, and fixes the "torso" report
  for good.

### 5.3 Your log: what you felt

- Built on the page from your own body's frames: `struck` (with parts),
  `wounds` (new or grown), `breaks`, `caps` (a hand, a leg, an eye
  lost), `pain` (flinch, surge, crash), `organs` (retching, no breath),
  `blood` (woozy, near a faint), `fire`, `water`, falls, and your own
  gear's lines.
- **In plain words, as sensation, no numbers.** Each line names the part
  and what it felt like, by the size and kind of wound and what it
  reached:
  - "A cut across your left forearm." "It is bleeding hard." (an artery:
    "Blood pumps from your left forearm.")
  - "Something cracks in your right shin." "Your right hand won't close."
  - "A blow to the head. The world rings." "Your breath is short."
  - "You are burning." "Water in your throat." "You feel faint."
  - Your own deeds: "You wrapped your left forearm." "You pulled the
    arrow from your thigh."
- Lines that say the same thing within a second are joined ("Two cuts to
  your left forearm.").
- Drawn at the bottom left, the newest at the bottom, the last six lines,
  each fading after `log.fade_s` (**guess** 8 s).

### 5.4 The clone's log: what could be seen

- **Only from what shows**: the clone's drawn body and what you can see
  and hear of it. Never its blood left, pain, organs, wind, broken bones
  inside the flesh, or consciousness as such.
- Seen events, each with its source:
  - a blow landing and where (`struck` parts on its outer voxels): "Your
    blade bites its right thigh."
  - a part cut off (`pieces`): "Its left hand comes off."
  - a wound that spurts or pours (the drops drawn): "Blood spurts from its
    neck."
  - a hand that drops what it held (`holds`): "It drops its sword."
  - a limb that hangs wrong (a level 2 break draws the pendulum bones):
    "Its arm hangs wrong."
  - limping, kneeling, dragging (its posture); it goes limp: "It falls and
    lies still." (not "it fainted"; dead or fainted look the same until it
    moves)
  - flinching, doubling over (retching), gasping (breath noises), screams
  - burning, under water, swimming
  - its gear: wrapping a wound, pulling an arrow, drawing, putting on a
    piece.
- **Only when you could see or hear it (guess).** Sight: your eyes work,
  the clone is in your field of view (`senses.js`'s 100° each side, your
  own here) and `Place.ray` finds nothing between. Hearing: by the noise's
  reach, as the clone hears you. What you only heard is said as heard:
  "You hear it cry out behind you."
- The HUD's top-left list (`Hud.conditions`) goes; this log replaces it.
  Drawn at the top left in the same way as yours.

### 5.5 The after-fight report (owner: C)

- **On any death**, either body's, the page asks for the `report` (new
  frame: both bodies' harms for the life that just ended, and the death
  row). The server sends it once.
- **It covers both fighters**, in two columns, yours on the left:
  - each harm in order, one line each: where, by what, what it did
    ("A cut to the left forearm by the sword: through the muscle, opened
    the artery; the hand stopped closing.")
  - **what killed**, last, in the death screen's words, now telling
    drowning from smoke ("Drowned.", "Choked on smoke.").
- **Both columns say everything**: the fight is over, so the clone's
  insides are told here (**guess**: the owner asked for "each wound, what
  it did, and what killed" for both fighters; the logs keep the felt and
  seen rule while fighting).
- Words, no numbers, except a count of blows when they repeat
  ("Three blows to the head by the mace.").
- **It closes with a key or after a while**: TAB, Escape or any attack
  closes it; it fades after `report.show_s` (**guess** 15 s). It does not
  pause: the next clone comes in after `spawn.delay_ms` as now.
- **It stays in TAB**: the last report is a page of the TAB screen,
  "Last fight", until the next death replaces it.
- The death screen ("YOU DIED / cause / press R") stays; the report sits
  under it.

## 6. Blood in the world

### 6.1 Today

- Drops are page-only particles (`blood.js`): up to 3000, 3 s life,
  spat by class (drip, spurt, spray) from each wound's place.
- Paint (`paint.js`) is levels 0 to 3, no drying:
  - **the floor**: one 3200 × 3200 grid of 20 mm cells over the field,
    keyed by (x, z) alone;
  - **the field's four walls**: 300 cells up each;
  - **body voxels**: a level plus a page-only wetness per voxel.
- `arenaHit` paints the floor cell under any drop that hits a top face,
  and sends a drop that hits the side or underside of a block to the
  ground at its foot. The shader (`render.js` `paintAt`) draws the floor
  texel on **every** upward face at that x, z. Both halves make the
  gallery bug: blood on the ground under a deck shows on the deck, and
  blood on the deck shows on the ground.
- Bodies: `run` already moves wet paint to the voxel below in **world y**
  on the posed body, so it works on a lying body; with nothing below, the
  voxel dries.
- Smears and prints (`smear`, `plant`, `print`) move paint on the floor
  and walls only, in 2D. A sole loads from painted cells and prints for 6
  steps.
- The server stores `paint_body` (body, part, voxel → level) and
  `paint_arena` ((surface, u, v) → level), raised only, capped at
  `blood.max_cells`, sent once on connect.

### 6.2 Paint on block faces

- **A painted cell is keyed by its face**: (block number, face 0 to 5, u,
  v), u and v in 20 mm cells from the face's low corner. Block numbers are
  the place's own (ground columns first, then parts), already what the
  server's `place_changes` key on. A fallen block's paint goes with it; a
  block knocked out loses its paint.
- **The ground floor texture goes.** The earth is ground columns (blocks),
  so it is painted like every other top. The four field walls keep their
  surfaces 1 to 4.
- **Server:** `paint_arena` becomes `paint_place: Table<(u32, u8, i16, i16),
  u8>` for faces, with the walls as before. The value is the level (2
  bits). Same cap. The `paint` line's `a` entries for the floor become
  `f <block> <face> <u> <v> <s>`.
- **Drawing (guess):** a paint atlas, one R8 texture (4096 × 4096) of
  tiles of 16 × 16 cells (0.32 m), allocated to a face the first time a
  drop lands in that tile. A chunk whose face gains a tile is rebuilt once,
  with the painted faces split into tile-sized quads carrying their tile's
  place in the atlas; later paint in that tile is a `texSubImage` of the
  cells, as today. 65,536 tiles, far past the cell cap.
- **The fix:** each drop paints the face it hit, at its height. Nothing is
  shared by a column.

### 6.3 Running, pooling, dripping

- **On a side face**: a wet cell past level 2 runs down the face (the
  walls' `WALL_WALK` rule, now on every side face), one cell per
  `blood.run_ms`. At the face's bottom edge it goes on to the top face
  below it if one meets it there, else it **drips**: a drop leaves the
  edge and falls (a real drop in `blood.js`, landing where it lands).
- **On a top face**: a full cell passes its overflow to its lowest
  neighbour cell (as the floor does now with `POOL_WALK`), across to the
  next block's top at the same height. At an edge with a drop beyond it,
  the overflow drips off. So blood pools on the floor, runs off a ledge,
  and drips from the deck onto the ground below.
- **On an underside**: a cell hangs, then drips after `blood.hang_ms`
  (**guess** 1.5 s).
- **On a body, standing, lying or limp**: `run` stays (world-down on the
  posed body). New: a run that reaches a voxel with nothing below it
  drips instead of drying, so a lying body bleeds into a pool under it. A
  ragdoll at rest has its voxels' world places worked out once (section
  3.7), so its runs cost no placing.
- **Drops from a wound on a lying body** leave along the wound's outward
  normal as now, and fall with gravity; the wound's own trickle runs
  world-down over the body.

### 6.4 Drying and darkening

- **(guess)** Each cell's look has an age: wet (bright, runs, smears),
  tacky after `blood.tacky_s` (**guess** 60 s: darker, still smears, no
  longer runs), dry after `blood.dry_s` (**guess** 5 min: dark brown, no
  longer smears or loads a sole). Ages live on the page, in a byte beside
  the level.
- The server stores only the level; paint loaded on connect is dry, as
  today. **(guess)** No time is stored per cell: a reload ends the wet
  phase, which is rare and harmless.

### 6.5 Smears and tracks

- `smear`, `plant` and `print` work on any face a contact is on: a foot on
  a deck, a ragdoll bone on a stair, a crawling body on the floor. The
  contact's face is the block under it (`Place.groundAt` gives the block
  as well as the top).
- **Only wet and tacky blood smears or loads a sole.** Dry blood stays.
- **Dragged and limp bodies smear**: each ragdoll bone in contact and
  moving lays a smear along its way and picks up paint onto its touching
  voxels (raising their body paint). A crawling or rolling body does the
  same with its touching hull. The clone's lying patch (`LYING_PATCH`) is
  this rule now.
- Tracks are sole prints, as today, on any top face.

### 6.6 Blood in water

- **The tint is a look (guess)**, kept by the page and not stored, as
  wet paint is not. A reload clears it.
- **A dye grid**: one cell per 0.5 m over every water cell of every basin,
  holding an amount of blood. Drawn by `WATER_FS` mixing the water's
  colour toward blood by the cell's amount over its depth (a small R8
  texture over the field's water cells).
- **What adds dye:**
  - a drop that lands in water adds its blood to its cell instead of
    painting;
  - a wound under the water's level adds its drain (the `wounds` frame's
    `drain`) to its cell at that rate, instead of spitting drops;
  - blood washed off a body or a block adds what it took (6.7).
- **Running water carries it**: each frame the dye moves along the flow
  boxes' direction at their speed (a simple upwind step), spreads a little,
  and leaves by the culvert. Still basins (no flow box: the cistern, the
  ditch) only spread it slowly. All of it fades over `water.clear_s`
  (**guess** 3 min in still water; in the stream it is carried out long
  before).
- About 2,000 water cells at 0.5 m: a cheap step.

### 6.7 Water washes blood off

- **Bodies:** a body voxel under a basin's level loses one paint level
  every `blood.wash_ms` (**guess** 2 s; half that in a flow box), and its
  part's paint goes into the dye. A ragdoll in water washes the same way.
  This is the place where `fire::douse` already washes oil off.
- **Blocks:** a painted face below a basin's level (the level rises over
  it when the sluice floods the undercroft, or it lies in the stream bed)
  washes the same way.
- **Server:** paint is raised only today (`paint::apply`). A new entry
  kind lowers it: `w b <body> <part> <x> <y> <z> <s>` and `w f <block>
  <face> <u> <v> <s>`. The server takes a lowering only where water is:
  the voxel's or face's place below `level_now` of a basin. Smears stay
  page-only, as today.
- **Rain** is not built (side list, with weather).

## 7. TAB: the paper doll

### 7.1 Today

- TAB is not bound. The HUD is a 2D `overlay` canvas over the world
  (`pointer-events:none`). The tuning panel (`` ` ``) and the chooser are
  DOM overlays; the chooser draws bodies from their voxels into canvases,
  is clickable, releases pointer lock and holds play.
- Equipment lines today, with time:

  | Action | Line | Time | Who chooses |
  |---|---|---|---|
  | wrap a wound | `wrap 1`, `wrap-done 1`, `wrap-stop 1` | 2.5 s with two hands, 4 s with one | the server: the worst reachable wound |
  | pull an arrow | `pull 1`, `pull-done 1 <x> <z>`, `pull-stop 1` | 1.5 s | the server: `next_pull` by rank |
  | stow, draw | `stow 1 <h>`, `draw 1 <h>` | 0.5 s busy | one sheath place (and the bow's back) |
  | two hands | `grip 1 <n>` | | |
  | put down | `put 1 <h> feet` | at once | |
  | take | `swap 1 floor <id> [hand]` | | |
  | armour | `don 1 <suit> <piece>` | 0.5 s hold at the stand | toggles at your own stand only |

### 7.2 The screen

- **TAB opens and closes it.** The game keeps running (**owner**): the
  clone fights on, wounds bleed, fire burns. Pointer lock is released;
  look stops; the mouse works the screen.
- **(guess)** The keys still move you (WASD, run, dash, crouch, guard),
  so you can back off while you look. Attacks are off while it is open
  (the mouse is the screen's, and Z and G with it), and E, O and Y are
  off: the screen's own actions do those.
- **A DOM overlay** like the chooser, drawn on its precedent: no library.
- **Layout (guess):**
  - **Middle: the doll.** Your body drawn from its own voxels (front and
    back, turnable by dragging), as you are now: cut parts gone, armour
    on, held things in the hands. On it, as felt, no bars and no numbers:
    - **where it hurts**: parts with wounds or breaks glow warm, by how
      bad the wound is in words on hover ("deep cut", "crushed");
    - **what bleeds**: each open wound is a mark at its place; one that
      pumps (artery) pulses; a wrapped wound shows its bands;
    - **what won't work**: a part whose bit is off in `caps`' part bits is
      greyed, with its words ("won't close", "won't bear weight",
      "blind");
    - **lodged arrows and thrown things**: drawn where they are;
    - **burning, soaked, oiled**: as words on the part.
  - **Left: you, in words**: your build in words, not figures ("lean,
    strong, long-winded": frame, muscle, fat, endurance, speed from the
    `figures` frame), and the state of the whole ("short of breath",
    "faint", "in a fury" for a surge). **(guess)** The debug figures line
    at the bottom edge stays until the arena's debugging aids go.
  - **Right: what you hold, wear and carry**: left hand, right hand, the
    sheath (and the bow on the back), the belt (its rolls), the quiver (its
    count), and each worn armour piece by place.
  - **Tabs along the top**: "Body" (the above) and "Last fight" (the
    report, section 5.5).

### 7.3 The mouse actions

Each action sends the same line the key sends, takes the same time, and is
refused by the same rules (**owner**). A refusal is said in the felt words
("Your right hand won't close.").

- **Bandage a chosen wound:** hold the mouse on a wound's mark. Sends
  `wrap 1 <seq>` (new optional word: the wound's seq). The server checks
  it as it checks its own pick: open, not the heart, not plugged, needs a
  roll, and reached by a grasping hand not on that wound's own arm
  (`bandage::reaches`). Letting go before the time sends `wrap-stop 1`.
  The clone's `wrap 2` is unchanged (it lets the server choose).
- **Pull a chosen arrow:** hold the mouse on the arrow. Sends `pull 1
  <arrow>` (new optional word). Same checks as `next_pull`'s choice (a
  free grasping hand), same 1.5 s.
- **Weapons between hand and sheath:** drag a held weapon onto the sheath
  (`stow 1 <h>`), the sheathed one onto a hand (`draw 1 <h>`); drag a
  weapon onto both hands (`grip 1 <n>`). The 0.5 s move as in the world.
  **(guess)** The "belt" holds rolls; there is no weapon place on the belt
  yet, so a weapon cannot be put on it (a hip loop is in the side list).
  Rolls can be taken from the belt into a hand and back (new: `unbelt 1
  <slot> <h>`, `belt 1 <h>`; **guess** 0.5 s each).
- **Drop:** drag a held thing off the doll: `put 1 <h> feet`. A sheathed
  thing is drawn and then put (two lines, the two times).
- **Take armour off (new):** drag a worn piece off the doll. New line
  `strip <body> <suit> <piece>`: the piece comes off and lies at your feet
  as a loose item. Time `armour.strap_ms` per piece (**guess** 2 s, pairs
  together; × 1.6 with one grasping hand, as a one-handed wrap; refused
  with none). A blow stops it, as it stops a wrap.
- **Put armour on (new):** drag a loose piece lying in reach (shown under
  the doll as "at your feet") onto the doll: `wear <body> <item>`, the same
  time. At your own stand, `don` stays as it is.
- **Loose armour pieces** are new items: a `Kind::Item` piece carrying the
  armour piece's voxels, picked up by either body (`wear`) and taken off
  by either (`strip`). This is the "pieces lying on the floor, picked up by
  either body; time to strap a piece on" leftover of the armour stand.
- **(guess) The clone gets `strip` and `wear` too**, 1:1, and uses `strip`
  in one place this project: sinking in water, after it has put down what
  it holds, it sheds its heaviest pieces (`hazard.js` save step 2). In
  plate in the cistern it can now come up.

### 7.4 What the server adds for TAB

- `wrap <body> [<seq>]`, `pull <body> [<arrow>]`: optional words.
- `strip`, `wear`, `belt`, `unbelt`: new lines, each its own transaction,
  sharing `swap_rate` (4/s) as the other gear lines do, with a `busy`
  until time like `stow`.
- Loose armour pieces in `pieces` and `items`.

## 8. Constraints

- **One rule for both bodies**: the clone goes limp, rises, rolls, crawls,
  strips and wraps by the player's code and lines. Every new capability is
  the clone's too, proven in the duel simulator.
- **No health bars**, no numbers or bars for the body anywhere, the TAB
  screen and the report included.
- **No swing pin moves on flat ground for standing fighters.** The new
  `ground` swing variants are new rows; `swing-keys.mjs check` stays
  byte-identical for every existing swing. No pinned fixture is
  re-recorded without the owner's word; the duel simulator's `downed` and
  arena rows may move (a lying body now swings back) and are reported.
- **The server is the authority** for damage, landings, rests, wrap,
  pull, strip and wear, and for paint and its washing. One transaction
  per strike or line. **No floats stored**: ragdoll poses are pose ints,
  paint is levels, harms are ints.
- **Format bump**: `FORMAT_VERSION` 70 → 71 (pieces' rest poses, paint by
  face, harms, the new `down` kind, loose armour) moves the stored arena
  aside; `SCHEMA_VERSION` 18 → 19.
- **Keys**: TAB is taken. Crouch plus dash lies down (a guess). Free after
  this project: I, U and the digits.
- **New numbers are tuning knobs** (`rag.*`, `down.*`, `rise.*`, `roll.*`,
  `crawl.*`, `blood.*`, `water.clear_s`, `log.*`, `report.*`,
  `armour.strap_ms`) or data rows (the ground swing variants).
- **60 fps** on the grown place with six ragdolls moving, the paint atlas
  and the dye drawn, measured in a visible window.
- New client files (`ragdoll.js`, `down.js`, `readout.js`, `doll.js`, a
  guess at names) are added to `game/src/page.rs` `FILES`. `main.js` is
  loaded by no test: after changing it, the client suite and a page load.

## 9. Done means

On the try-out copy the owner:

- kills the clone on the tower stair and watches the body tumble down it,
  fold over the steps and come to rest; kicks it into the stream and sees
  it carried off, the water reddening downstream of it;
- cuts off the clone's forearm and sees it flop at the wrist as it lands;
  knocks it onto the spikes with a mace blow;
- faints from a blow to the head, wakes, and gets up with W, slowly;
- is knocked off the gallery, lands badly, lies there, and crawls out of
  the clone's way with one leg gone;
- catches fire, lies down with crouch and dash, rolls three times and is
  out; sees the clone, burning on dry ground, do the same;
- sees blood run down a column, pool on the deck, drip off its edge onto
  the floor below, and not show on the deck from below; walks through it
  and leaves tracks that stop once it is dry;
- reads their own log ("Blood pumps from your left forearm.") and the
  clone's ("It drops its sword."), never seeing the clone's insides
  before it dies;
- after a death, reads both fighters' wounds and what killed, and finds
  it again under TAB;
- opens TAB mid-fight, sees where it hurts, clicks the bleeding forearm to
  wrap it, pulls the arrow from the thigh rather than the shoulder, takes
  off a plate piece and drops the mace, while the clone comes on.

## 10. Build

On its own branch, `bodies`, built in one go and given to the owner as a
whole at the end (**owner: C**). Each slice is committed and tested in
order, so a problem is found where it starts:

1. **Ragdolls, dead and living**: the jointed solver; corpses and parts;
   the rest line with poses; landings for pieces; pushes and blows; the
   living limp on faint, knock-out, death and a bad fall (with today's
   rise in its place until slice 2); the lying aim and the `struck` parts;
   the format bump.
2. **Getting up, lying down, rolling and crawling**: the states, the
   player's stance line, what the server refuses by posture, the ground
   blows, fire's roll; the clone's rise, crawl and roll, and the sim's
   timers.
3. **Blood in the world**: paint by face and the atlas, runs, pools, drips,
   drying, smears and tracks on any face, the dye, washing.
4. **The two logs and the after-fight report**: harms, the death's `how`,
   the felt and seen logs, the report.
5. **The TAB paper doll**: the screen, the doll, the mouse actions, the new
   lines (`wrap`/`pull` choices, `strip`, `wear`, `belt`, `unbelt`), loose
   armour; the clone's shedding in water.

## 11. Side list (set aside here)

- **Rain**, with weather: rain should wash blood off bodies and the place.
- **Carrying and dragging a body by hand** (a corpse, a fainted fighter);
  carrying a severed part as an item or weapon.
- Ragdolls colliding with each other and with loose items; corpses piling.
- Knock-downs on flat ground from a blow's push, a slip on ice, a shove.
- The clone lying down to duck, or playing dead; the clone seeing through
  a played-dead player (it treats a lying player as down, by its caps).
- A weapon place on the belt (a hip loop) and a quiver as its own item to
  wear (the throwing leftover).
- Blood tint stored on the server; dried blood that flakes; blood on
  weapons stored (it is page-only now); blood on items lying in water.
- Smell, flies, and a corpse that changes over time.
- A blood faint that wakes (with healing over time, which was set aside).
- A full inventory and containers beyond the TAB's hands, sheath, belt,
  quiver and armour.
- TAB for the clone's body (an inspect of the dead), beyond the report.

## 12. Open questions for the owner

1. The lie-down key: crouch held plus dash (your guess), and crouch held
   plus a move key to crawl so that a bare move key rises. Keep these?
2. With TAB open, should you still move with the keys (this design), or
   stand still?
3. Your stats in TAB: in words ("lean, strong"), as this design has it, or
   the figures?
4. The after-fight report tells the clone's insides too (the fight is
   over). Right, or should its column also keep to what was seen?
5. Waking: a breath faint and a knock-out wake; a blood faint still does
   not. Right?

## What was built: slice 1 (ragdolls)

Where this differs from the sections above, this wins.

### What was built

- **`ragdoll.js`** (new, in `page.rs` FILES): one rigid body per rig bone
  that has voxels, held at the rig's joints inside the rig's limits; a
  position solver at `rag.step_hz` with `rag.iterations` passes; contact
  points are each bone's corners along the 14 cube directions, pushed out
  of the place by a new `Place.penAmong` (the blocks near the body found
  once a frame); field walls; water floats each bone by its density and
  carries it with the flow; friction; sleep when still. It reads back as
  the 42 pose ints (a whole body) or as a piece's `at` and frozen ints
  (below the root bone moved, above it as frozen), and the page draws from
  those ints, so what is drawn is what the server judges.
- **Corpses and parts**: `pieces.js` makes a ragdoll for any piece of more
  than one bone (one bone stays the rigid piece of today; items stay
  rigid). A loaded piece starts asleep; a fresh one starts with the
  piece's speed. At rest it sends `rest <id> <at 7> 42 <pose ints>`; the
  server clamps the pose (`Pose::clamped`), refuses one out of range,
  refuses poses for items, and stores it in `frozen`.
- **Strikes on a ragdoll** go by its pose now: a new target tag `F`
  (`at 7` + 42 ints) after `R`. `Placement::Folded`.
- **Landings for pieces**: `fall <id> <top> <feet> <42 pose> <at 7>`;
  the server judges a piece by its place and pose, as a strike would.
  At most one per `rag.land_ms`.
- **Blows and pushes**: each `struck`/`lived` reply's momentum left, ×
  `rag.blow_share`, pushes the struck bone (ragdolls) or the piece (rigid
  pieces too). Both living bodies push ragdolls they overlap at
  `rag.push_share` of their speed, and are slowed by 80 / (80 + kg
  pushed).
- **The living go limp** on a faint, a knock-out, death, and a bad fall
  (a landing on no feet, or a drop past `fall.give_mm`; limp for
  `down.fall_ms`). While limp, the body is the ragdoll; its pose ints and
  root are what is drawn and sent, and a hard meeting sends today's
  living `fall` line. When it ends, today's rise takes over from the lying
  pose (`Motion.settle`). A dying clone's corpse is laid from its last
  ragdoll pose (the respawn line already sends the drawn pose).
- **Knock-outs and waking** (server): a blunt blow that crushes or dents
  head bone, with brain counted × `down.ko_brain`, past `down.ko`
  voxels, knocks out for `down.ko_ms`, up to `down.ko_most_ms` at twice
  the line. A new `wakes` table holds when a downed body wakes; `pulse`
  wakes it (a knock-out on time; a breath faint `down.wake_ms` after it
  breathes again; a blood faint never).
- **`struck` names the parts reached**: ` w <n> <body> <part>…` at the
  end of `struck` and `lived`, the parts a blow removed, crushed or dented
  first, else the parts it bruised, first touched first. `net.js` decodes
  it as `reached`.
- **The lying aim**: the clone's finishing blows on a lying body aim at
  the chest's and hips' own bones where they lie, and the neck half way
  from the old spot toward the neck bone (the neck alone is thin: the
  blows missed it by a centimetre). `lying-body.mjs` and `bout.js` carry
  the parts (`parts`).
- Format 71, schema 19.

### Knobs (15 new; 386 in all)

`rag.blow_speed` 3 m/s, `rag.land_ms` 300, `rag.push_share` 0.5,
`rag.blow_share` 1.0, `rag.awake_max` 6, `rag.joint_damp` 6,
`rag.iterations` 6, `rag.step_hz` 120, `rag.water_drag` 2,
`down.fall_ms` 600, `down.ko` 10 voxels, `down.ko_brain` 5,
`down.ko_ms` 3000, `down.ko_most_ms` 12000, `down.wake_ms` 4000.

### Calls made in the build

- The knock-out's proxy: crushed or dented skull bone plus 5 × brain,
  under blunt contact only. A knock-out is a faint row with a wake time,
  not a new kind of down.
- A breath faint's wake is scheduled in `pulse` once breath is back.
- `reached` falls back to bruised parts when nothing was removed,
  crushed or dented; parts go as body/part pairs. `Struck`'s Debug leaves
  `reached` out, so the pinned fingerprints do not move.
- A ragdoll's fall `top` is its lowest point plus how far its mass centre
  dropped. The fall line rate is unchanged.
- Rigid pieces take blow impulses too (the same rule).
- A walker is slowed by 80 / (80 + kg pushed) (80 kg a walker).
- Yaw snaps to the lying body's at the rise.
- Ragdolls do not meet each other or items (as the design guessed).
- Joints in a piece are the rig's joints between bones it holds; a bone
  with no parent in the piece is welded to its nearest ancestor that is.
  The "structural voxels across the joint" test of 3.3 is not made.

### Not done in slice 1

- Broken bones as loose hinges in a ragdoll (3.3): breaks are drawn as
  before, not simulated.
- Fire on a corpse (3.5), blood from ragdolls (slice 3).
- `rag.awake_max` puts the oldest moving pieces to sleep; the limp living
  are not counted in it.
- The 6-on-the-stair measure was made in node, not in the page with
  fire and water drawn.

### Seams left for slices 2 to 5

- Slice 2: `limpFrame` in `main.js` is the one place a limp body ends; the
  rise is `Motion.settle(s, CRUMPLED, …)` there, to be replaced by the
  get-up. `wakes` and `blood::wake` already end a down; the stance line
  and refusals by posture hang on the same rows.
- Slice 3: `Ragdoll.bones(rd)` gives each bone's world frame a frame;
  a sleeping ragdoll's voxels can be placed once for runs and pools.
- Slice 4: `reached` and the knock-out are where harms and the death's
  `how` begin.
- Slice 5: pieces carry their pose; armour shed from a body would use the
  same rest line.

## What was built: slice 2 (down and up)

Where this differs from the sections above, this wins.

### What was built

- **`down.js`** (new, in `page.rs` FILES, after `ragdoll.js`): the states
  on the ground, one rule for both bodies. Postures 0..3 by the legs as
  before; 4 limp, 5 down, 6 rolling, 7 crawling, 8 rising. `Down.step`
  takes what the body asks (a move, crouch, a dash and its direction) and
  what it has (`Down.able`: a leg that stands and a hand or both legs to
  push with to rise, to kneeling on one leg; an arm or a leg to crawl; an
  arm or a leg on that side to roll), and answers the state, the wind it
  spends and the ragdoll throw. `Down.allows` is the table of 4.6, kept the
  same as the server's.
- **The keys**, with no new letter: C and a dash (double tap) lies down
  (limp for `down.lie_ms`, then down); down, a dash rolls toward that side
  (a short ragdoll throw over `roll.ms`, about `roll.mm` along the floor);
  C and a move key crawls at `crawl.speed_mm_s` in the dragging pose; a
  move key alone rises over `rise.ms` × (1 + the pain's wear, +
  `rise.wind_pm` gasping or woozy, at most × `rise.most_pm`). A flinch or
  a landing while rising puts it back down. Out of wind (none, or
  gasping) it neither lies down, rolls nor rises; a move key then crawls.
- **Limp ends down**, not standing: the ragdoll's rest eases into the
  lying pose the way it lies (`Motion.lay`), and the yaw is the ragdoll's
  (the player's camera turns with it, not in overhead). A faint, a
  knock-out or death is limp until it wakes; a bad fall for
  `down.fall_ms`. The rise blends over its own time (`Motion.posture`'s
  new span).
- **The server learns each body's posture** (`down.rs`): the player's
  page now sends `stance 1 … <posture>` on each change of state (checked,
  not stored); the clone's stance stores 0..8. Each connection keeps the
  postures it was told (`Postures`) and refuses by them: a swing from
  limp, rolling, crawling or rising; any but a light `ground` blow from
  down; the `ground` blow from the feet; a guard, a reach (the floor, a
  pull, a light, a stow or draw, a put-down, a roll picked up, an arrow
  fetched) or a wrap begun from limp, rolling, crawling or rising; the
  rack, the armour stand, a lever or a door, a don, a throw's wind-up or a
  nock from anything but 0..3. A guard press from down only raises the
  guard: no parry from the ground. Each body has its own stance rate (5 a
  second), so the player's lines do not crowd out the clone's.
- **The ground blow**: a new variant `ground` for every weapon kind
  (`Attack.variant` gives it first when the body is down), a fixed short
  arc of the hand from raised to struck (`GROUND_KEYS`), its force ×
  `ground.blow_pm` on the server. No swing pin moved.
- **Fire**: the `heat` line's LYING flag now comes from any state on the
  ground (4 to 8); a new ROLLING flag (4) makes rolling time count ×
  `fire.roll_pm` toward `fire.roll_ms`, so with the start values a roll
  counts one second and three put a body out. The heat line takes flags
  0..7.
- **The clone, 1:1**: the same `Down.step` through the same `downFrame`;
  its mind asks as the player's keys do. It rises whenever it can (unless
  it is rolling out a fire), crawls when it cannot and wants to go
  somewhere, crawls at the crawl's pace (`Clone.step`'s `crawl`). It
  swings, guards, wraps and throws only as the table allows (a heavy
  asked from down becomes a light one, the ground blow); its gear, its
  dressing and its takes wait while it is off its feet.
- **It rolls out of fire**: `hazard.js` save step 3 is now water within
  `clone.douse_mm`; else, standing in the burning block, off it first;
  else it lies down and rolls (`roll` on the decision: main asks crouch
  and a dash, then dashes while down, toward its right or the side that
  works) until the flames are out.
- **The duel simulator** has the states as stand-ins (`Down.step` itself,
  the server's lying and rolling rule for the flames) and a new hazard
  row, `aflamedry`: aflame with no water within 1 m.

- **Counts that moved by plan**: knobs 386 → 396 (the tuning tests and
  `tests/server.rs`), page files 66 → 67. The server test
  `stance_is_stored_checked_and_reset` now takes the player's stance (and
  checks it refuses a wind-up from down) and refuses posture 9, not 5.
  No pinned fixture or swing pin was re-recorded.
- **The simulator** (40 s, 8 seeds): no existing row moved; the new
  `aflamedry` row: on, rolled out 8 of 8 (mean 2.0 s, 3 rolls); off,
  aflame the whole 40 s.

### Knobs (10 new; 396 in all)

`down.lie_ms` 900, `rise.ms` 1200, `rise.wind_pm` 1000, `rise.most_pm`
3000, `rise.wind` 180, `roll.ms` 500, `roll.mm` 700,
`crawl.speed_mm_s` 250, `ground.blow_pm` 500, `fire.roll_pm` 2000.
(`down.fall_ms` from slice 1 is now read by `down.js`.)

### Calls made in the build

- The player's posture is the connection's, not stored: a reload starts
  standing and the page says again. The clone's is stored; one stored
  limp, rolling, crawling or rising comes back down.
- The server trusts the posture the page says, as it trusts the pose.
- Rise wind is its own knob, `rise.wind` (180, a dash's worth); lying down
  and a roll spend a dash's wind (`Wind.cost("dash")`).
- Out of wind, or unable to rise, a bare move key crawls if it can.
- A roll goes toward the side the dash names in the body's own frame by
  its shoulders as last drawn; it needs an arm or a leg on that side.
- Lying down is a ragdoll throw toward the dash's side (1.2 m/s and a tip
  of 2.5 rad/s: fixed guesses in `main.js`, not knobs); a roll is a
  ragdoll throw across the body's length, a half turn over `roll.ms`.
- Choosing a body (the chooser's lock) does not go limp; only the caps'
  lock (dead, out) does.
- The ground blow's pose is a fixed arc, not aimed by the look, and not
  seen in the page (the clone was never near enough in the check).
- No parry from the ground is the server's: a `guard N 2` from a body
  down is taken as a plain raise.
- The clone rises whenever it can, not only when its mind wants to go
  somewhere (a body lying still for no reason looked wrong in the
  design's terms "it gets up").
- The clone's gear, dressing and takes wait while it is off its feet:
  stricter than the server's table, which lets a body that is down reach
  the floor.
- In `feet.js` `downed`, the wait over a lying player who has no blow in
  reach still stands at the clone's striking distance; it does not yet
  keep out of the player's ground blow. The old comment ("a lying body
  swings nothing") is reworded.

### Not done in slice 2

- `feet.js` keeping out of a lying player's ground blow, and `cower.js`
  on a down clone (it cowers as before, by `lying`).
- The clone does not lie down to duck or play dead (side list, as the
  design says).
- The ground blow is not aimed by the look, nor checked by eye.
- The player's first-person eye while rolling and crawling was not
  looked at (the page was checked hidden: states and lines only).
- The duel simulator's player does not swing back from the ground in
  `downed`.

### Seams left for slices 3 to 5

- Slice 3: a crawling or rolling body (`Down.rolling`, state 7) is where
  smears are laid; `downFrame` is the one place each frame's state is
  known for both bodies.
- Slice 4: `Down.step`'s answer (`was`, `state`) is each change of state
  for the felt and seen logs; refusals come back as `down::refuses`'s
  sentences.
- Slice 5: the TAB doll's mouse actions are reaches and wraps, so they go
  through the same `Down.allows` and `Postures::gate`.

## What was built: slice 3 (blood in the world)

On `bodies`, after slice 2. The page's paint, the server's store, the
water's tint.

### What was built

- **Paint by block face (6.2).** A painted cell is (block, face 0..5,
  u, v), 20 mm cells from the face's low corner, on every face of the
  place: tops, sides and undersides. The floor texture is gone; the four
  field walls keep their own texture (surfaces 1..4). Drawing: one R8
  atlas (4096², 16 × 16-cell tiles of 0.32 m, 65,535 slots) and an R32UI
  directory (each face → its tile list, a tile allocated the first time
  paint lands in it). The mesh carries each corner's block number, so the
  shader finds its face's tile itself: no chunk is rebuilt when paint
  lands (the design's "rebuild the chunk once" was not needed). A cell's
  byte is its level and its look. The gallery bug is fixed: a drop paints
  the top it met, at its height (`Place.topAt`), so blood under the deck
  is on the ground only.
- **Runs, pools, drips (6.3).** Tops: a full cell passes its overflow to
  its lowest neighbour, across to the next block's top (down a little
  step preferred), and off an edge with nothing beyond it drips: a real
  drop (`Blood.drip`) that falls and lands where it lands. Sides: a full
  wet cell runs a cell down every `blood.run_ms`; at the face's foot it
  goes onto the top it meets there, or drips; a cell covered by a
  neighbouring block stops it. Undersides: a cell at 2 or more hangs and
  drips after `blood.hang_ms`. Bodies: a wet run that reaches a voxel with
  nothing of its body below it drips (a lying body bleeds into a pool).
- **Wet, tacky, dry (6.4).** Each wet cell and body voxel keeps when it was
  bled (page only); tacky after `blood.tacky_s`, dry after `blood.dry_s`.
  Three colours (bright, darker, dark brown) and a little wet shine. Only
  wet runs and drips; only wet and tacky smears or loads a sole. Paint
  loaded on connect is dry.
- **Smears and tracks on any face (6.5).** `smear`, `plant` and `print`
  take a surface: the tops near a height, a field wall, or a side face
  `{ k, side, plane }`. Feet print and smear on the top under them (a
  deck's or the ground's). A ragdoll (a limp body, a corpse, a piece)
  smears the top it lies on and the block side or field wall it rubs; a
  body down, crawling, rolling or rising smears where it lies; one rule
  for both bodies (`smearDown`; the clone's old `LYING_PATCH` is this
  rule). Whatever lies or drags in wet or tacky blood takes some up:
  its voxels there rise a level, up to 2 (`Paint.pickup`).
- **Blood in water (6.6).** `dye.js`: a 0.5 m grid over the field, wet
  only inside a basin's footprint where `Water.at` says there is water
  (read every 0.5 s). A drop that falls into water adds itself to its
  cell (`Blood.waterHit`); a wound under the surface bleeds its drops
  straight into the water (they start under the level). Running water
  carries it (an upwind step along the flow boxes), it spreads a little,
  what is carried past the water's edge (the culvert, the field's edge)
  is gone, and all of it fades over `water.clear_s`. A cell that goes
  dry loses its blood. Drawn by the water's shader, mixed toward blood by
  1 − e^(−blood / (depth × `water.dye_drops`)); the eye under red water
  sees red.
- **Washing (6.7).** Every `blood.wash_ms` / 2, painted body voxels
  (both bodies, corpses, pieces) and face cells under a basin's water lose
  a level: in running water every time, in still water every other. What
  is lost goes into the dye where it was. The server hears `w b` / `w f`.
- **Server.** `paint_place: Table<(u32, u8, i16, i16), u8>` (blood by
  face) with a count view `paint_faces`; `paint_arena` keeps the walls
  only (surface 0 is skipped). The `paint` line's new entries: `f
  <block> <face> <u> <v> <s>`, `w b <body> <part> <x> <y> <z> <s> <wx>
  <wy> <wz>` and `w f <block> <face> <u> <v> <s>`. A face entry is kept
  only if its block is there and the cell on its face. A wash lowers a
  spot only where `water::level_at` is over it (50 mm slack). The `paint`
  frame's new tag 2 carries face cells. A block knocked out or burnt
  through loses its faces' rows (`paint::block_gone`, from `matter.rs`
  and `fire.rs`). `R` clears them. Format 72, schema 20.

### Knobs (7 new; 403 in all)

`blood.run_ms` 120, `blood.hang_ms` 1500, `blood.tacky_s` 60,
`blood.dry_s` 300, `blood.wash_ms` 2000, `water.clear_s` 180,
`water.dye_drops` 400. All read by the page only.

### Calls made in the build

- No chunk rebuild: the mesh's per-corner block number and the face
  directory let the shader find a face's tile (design said a chunk would
  be rebuilt once per new tile).
- A `w b` entry carries the voxel's world place (mm), which the design's
  line did not have: the server cannot place a body's voxels, so it checks
  the water at the place the page says, as it trusts the pose. A page
  could wash its own body's blood anywhere it claims is water; only looks
  are at stake.
- A wound under the water is not a separate drain: its drops start under
  the level and go into the dye at once, so the tint follows the bleeding
  as the drops do (`blood.rate` and the wound's own flow).
- Format 72 and schema 20, not reusing slice 1's 71: a try-out store at
  71 is moved aside rather than read wrongly.
- The tops are found per 20 mm world cell (smears' contacts) and resolved
  to face cells; a pool's overflow prefers a neighbour lower by at least
  5 mm, so blood runs down the ground's small steps.
- Blood that drips off an edge is a drop in the air, counted against
  `blood.max_drops`, so a pool's overflow is seen falling.
- Wet cells and voxels keep their age on the page only; a reload makes
  everything dry (as the design guessed).
- The page's console has `duelBlood()` (the blood, paint, dye and water
  states, and the cost measure) for looking in, alongside `duelProbe()`.

### Not done in slice 3

- A block moved by a mechanism (a door, the trap) or one that fell
  (`drop_mm`) keeps its paint keyed by its block, but the page paints and
  draws it at the plan's place: blood landing on a fallen block's face
  may miss. Its stored rows are kept.
- A walking body brushing a block's side (not a field wall) does not
  smear it; only ragdolls and pieces do.
- A body's own pick-up is by distance to the contact, not per ragdoll
  bone.
- Rain (side list, with weather).
- Not checked by eye in a real fight: the page was loaded (port 8099),
  paint dropped on the ground and a wall's face from the console, seen,
  stored, and seen again dry after a reload. Runs, drips and the water's
  colour were checked in tests and numbers, not by eye (the pane ran at
  about 1.5 frames a second).

### Seams left for slices 4 and 5

- Slice 4: `Paint.wash` returns what each wash took and where; the felt
  log could say "washed" or "the water reddens", and `Dye.at` tells how
  red the water is where a body is (the seen log).
- Slice 5: armour stripped or worn changes which voxels show paint;
  `Paint.pickup` and `wash` work on whatever is placed, so loose armour
  pieces take and lose blood as pieces do.

## What was built: slice 4 (the logs and the report)

On `bodies`, after slice 3. The server keeps what was done to each body
in a life; the page tells it in two logs while it happens, and in a
report after a death.

### What was built

- **The `harms` table (server, `harms.rs`).** Keyed (body, seq): one row
  per thing done to a body in its life. A row holds when (ms), by whom
  (0: nothing), the weapon, attack and variant, the cause (blow, fall,
  spikes, fire, water, smoke, blood, breath), the part (255: none), what
  it was (cut, crush, pierce, burn), the tissues it reached (a bit mask in
  the tissue order, organs included), what it broke (segment and level),
  the parts it severed, and the caps the body had before it. Written by:
  each struck body of a strike (`strike.rs`: the parts reached or bruised
  and those newly broken, one row each, the severed parts on the first; a
  fall is cause fall, or spikes for a `point` variant); fire (once per
  part in a life) and the start of choking (`fire.rs`); each submersion
  (`water.rs`, on the head); a faint from blood (`blood.rs`) or from
  breath (`organs.rs`). Only the two fighters keep rows, and only while
  alive; at most `harms.max` rows a body. A new body clears its rows; on a
  respawn the dead clone's rows move to its corpse and the player's are
  cleared.
- **The death's how.** A death row has `how`: for a suffocation, drowned
  (a drowning row), smoke (choking), cord (a harm on the neck that
  reached the nerve), else lungs. The `death` frame adds the word only
  when there is one, so older lines read as before. The death screen says
  "Drowned", "Choked on smoke", "Suffocated, the cord in the neck cut",
  "Suffocated, the lungs gone".
- **The report frame.** The page sends `report` on a new death of either
  fighter; the server answers `report` with a `d` line per death and an
  `h` line per harm (seq, how long ago, by, weapon, attack, variant,
  cause word, part, what, reached, broke, severed, stopped). `stopped`
  (the caps a harm took) is worked out when the frame is made: the caps
  had before the next harm (or now) against this one's, given to the harm
  of that strike whose part holds the cap; a dead body's last strike gets
  none of it (the death says that), and ALIVE is never told.
- **Your log (felt).** Bottom left, over the wind bars: what your body
  felt, in its words, at most `log.lines` lines, each fading after
  `log.fade_s`; the same line again within `log.join_ms` is joined
  ("Two cuts to your left forearm."). Made by diffing your body's state
  each frame (wounds, breaks, caps, breath, fire, water, blood, surge,
  hands, posture) and by your strike replies.
- **The clone's log (seen or heard).** Top left. It replaces the
  condition list (`Hud.conditions` is gone). A change in the clone is told
  as seen only when it is in your field of view (your own sight: a shut
  or lost eye narrows it) and its chest or feet are in line of sight from
  your eye; otherwise as heard, only if it is within the sound's reach
  (blows and cries 8 m, falls and drops 5 m, gasps and retching 3 m), with
  "behind you" when it is behind. What is inside it (its caps) is never
  told; only what shows.
- **The after-fight report.** On any death of either fighter, two
  columns, "You" and "The clone": a line per harm (like harms in a row
  joined: "Three blows to the head by the mace"), then how it ended.
  Drawn under the death screen when you died, else high on the view.
  Closed by Escape, TAB or any attack key, or after `report.show_s`.
  The last one is kept (`lastFight`; `duelReport()` in the console).
- **No numbers.** Counts are words (two, three, ... many); no health,
  no hit marks.

### The words

Your log:

- "A cut across your left forearm." / "Two cuts to your left forearm."
- "Something stabs into your hips." "A blow to the head. The world rings."
- "Blood pumps from your left forearm." "An arrow sinks into your right leg."
- "Something cracks in your right shin." "Your right forearm snaps."
- "Your right hand won't close." "Your left leg won't bear you."
  "Your left eye goes dark." "Everything goes black." "You come to."
- "You double over, retching." "You can't breathe." "You are burning."
  "Water in your throat." "You feel light-headed." "You feel faint."
- "Your legs give. You drop to a knee." "You go down." "You are on your feet."
- "You wrapped your left forearm." "You pulled the arrow from your left forearm."

The clone's log:

- Seen: "Your sword bites its right leg." "Blood spurts from its neck."
  "Its right arm hangs wrong." "Its left eye swells shut." "Its left hand
  comes off." "It gasps for air." "It drops its sword." "It drops to a
  knee." "It falls and lies still." "It tries to get up." "It flinches."
  "It wraps its left forearm."
- Heard: "You hear it cry out behind you." "You hear blows land."
  "You hear it fall." "You hear it gasping." "You hear something drop."

A report (a drowning after a mace fight):

```
You                                          The clone
A cut to the left forearm by the sword:      Three blows to the head by the mace:
opened the artery; the left hand stopped     to the bone.
closing.                                     A blow to the head by the mace: into
Lived.                                       the brain; knocked senseless.
                                             Went under the water twice.
                                             Blacked out for want of air.
                                             Drowned.
```

Other lines: "A hard fall on the right leg: broke the shin; the right leg
gave way." "Burned on the chest." "A cut to the left forearm by the axe:
through the muscle, took off the left forearm; the left hand stopped
closing." A body nothing was done to: "Untouched."

### Knobs (5 new; 408 in all)

`harms.max` 400 (rows a body keeps in a life), `log.fade_s` 8,
`log.lines` 6, `log.join_ms` 1000, `report.show_s` 15. The last four are
read by the page only.

### Calls made in the build

- A life is not stored: a body's rows are its life's. Rows are cleared
  for a new body, and the killer's at the next spawn; the corpse takes
  the clone's rows (so slice 5's corpse page can read them).
- Organs are folded into the `reached` tissue mask (artery, stomach,
  intestine, liver, spleen, eyes as their own bits) instead of a separate
  organ column.
- `stopped` is worked out from the `had` snapshots when the report is
  made, because the caps view cannot be read inside the transaction that
  writes the harm. A knock-out is the one cap set at the time (CONSCIOUS).
- Fire writes one harm per part in a life (not one per tick); every
  submersion is a harm ("twice" in the report).
- "Severed" means at least a third of the part's spawn voxels went off in
  the piece.
- No harm for a blow the armour held all of (nothing reached): the felt
  log still says the blow; the report does not.
- The death frame's how word is only sent when there is one.
- Escape and TAB close the report. TAB is not bound otherwise yet; its
  default (focus moving) is stopped while the panel is closed.
- The sight check's eye: your eye's place (standing), with the clone's
  chest and feet points at 1.6 m standing and 0.35 m down.
- A flinch is told only in the clone's log (yours is felt by the view's
  shake).
- The clone's eyes (swollen shut, lost) are in its seen log.
- What a connect or a reload brings is not news: the logs start
  `READ_SETTLE_MS` (1.5 s) after the first caps frame.
- Counts moved with the plan: knobs 403 → 408, the page's files 68 → 69
  (`readout.js`), format 73, schema 21. The condition list's tests were
  removed with it (`hud.test.mjs`, `breaks.test.mjs`).

### Not done in slice 4

- No TAB page (slice 5): the report shows once, then lives in
  `lastFight`.
- The water's tint and washing are not told (slice 3's seam).
- Heard lines have no direction other than "behind you".
- A harm's attacker is the strike's; a fall after a shove is told as a
  fall, not as the shove.
- Not checked by eye in a real fight: the page was loaded on 8099, a
  felt line was seen ("You double over, retching."), no console errors.
  The seen and heard logs and the report were checked in tests, not by
  eye.

### Seams left for slice 5

- `lastFight` (`duelReport()`): the TAB "Last fight" page draws it with
  `Hud`'s report drawing; `Input.takeClose` already takes TAB.
- The corpse keeps its harms: a corpse page can ask `report` for it.
- `Readout.harmWords` makes one harm's words; slice 5's armour can add
  "the armour held" lines when rows say so.

## What was built: slice 5 (the TAB paper doll)

Branch `bodies`. TAB opens a screen over the game; the game keeps
running. Everything it does goes through server lines the server checks
by the same rules as in the world.

### What was built

- **The screen** (`game/client/doll.js`, new; the page's files 69 → 70).
  It is a DOM overlay on a dark backing. Two tabs, "Body" and "Last
  fight". TAB opens and closes it; Escape closes it. If the after-fight
  report is showing, TAB closes the report and does not open the doll.
- **While it is open** you still move: W A S D, Shift, Space, F and C
  work. The hands' buttons and keys do not attack, and E, O and Y are let
  go and not taken. Opening it lets go of a held attack. The pointer lock
  is let go, and TAB asks for it back on close. Losing the lock to the
  doll lets go of nothing.
- **Body page, left column: you, in words.**
  - Your build: "middling of frame, lean, strong, long-winded, quick".
  - Your state: "steady", "short of breath", "faint", "in a fury",
    "burning", "under water", and the like.
  - "Where it hurts": one line per part, for example "Right forearm: a
    deep wound, blood pumping; won't close."
  - What you are doing: "Taking armour off…", "Wrapping a wound…".
  - No numbers anywhere.
- **Body page, middle: the doll.**
  - It is drawn from your own voxels, armour and plate shell included,
    lit like the chooser's bodies. Drag it to turn it.
  - A hurt part is tinted warm and pulses. A part that won't work is
    greyed.
  - Each open wound is a red mark: it pulses when it pumps, and has a
    cream ring when wrapped. Each lodged arrow is drawn as a shaft. A mark
    on the far side is dimmer.
  - Hovering names the part and its words.
  - Under the doll is an "At your feet" box. It lists the loose armour
    pieces within reach (`Rack.ITEM_REACH`) and is where things are
    dropped.
- **Body page, right column: your gear.** Hands (each says "won't close"
  when it can't), the sheath (and the bow on your back), the belt's rolls,
  the quiver in words ("a few arrows"), and every worn piece by suit and
  name.
- **Mouse actions.** Each sends the line its key sends in the world and
  takes the same time:
  - Hold the button on a wound to wrap that one (`wrap 1 <seq>` …
    `wrap-done 1 <seq>`), at `Belt.wrapMs`. The wrap stops when you let
    go, move off the wound, attack or block, as with O.
  - Hold the button on an arrow to pull that one (`pull 1 <arrow>` …
    `pull-done 1 <x> <z> <arrow>`), as with E.
  - Drag between hands and sheath: `stow 1 <h>`, `draw 1 <h>` (the move
    plays as Q's does). A held thing dragged onto the other hand sends
    `grip 1 2` (both hands), or `grip 1 1` when it is already in both.
  - Drag a held thing to your feet: `put 1 <h> feet`. Dragging the sheath
    there draws, then puts down after `stow.move_ms`.
  - A roll goes from hand to belt with `belt 1 <h>` (new) and from belt to
    hand with `unbelt 1 <slot> <h>` (new). Both are busy moves at
    `stow.move_ms`.
  - Drag a worn piece to your feet: `strip 1 <piece>` … `strip-done 1
    <piece>` (new). It takes the piece's kind off together (a pair is
    taken off as one) and leaves them lying at your feet.
  - Drag a loose piece from your feet onto the doll: `wear 1 <loose
    body>` … `wear-done 1 <loose body>` (new).
  - A strip or wear takes `armour.strap_ms` (2 s), × `bandage.one_hand_pm`
    (1.6) with one working hand. It slows you to the wrap's walk, and it
    stops if you attack, block, close the screen or take a blow (as the
    wrap does).
- **Refusals in felt words** on the screen: "Your left hand won't
  close.", "The belt is full.", "You wear one already.", "No hand reaches
  it.", "You have no roll left.", and so on (`Doll.refusalWords`).
- **Last fight page.** It shows `lastFight` (`Readout.report`'s two
  columns, each with its "how it ended" line), or "No fight has ended
  yet."
- **The server** (`game/src/strap.rs`, new):
  - The `straps` table (a body's strap under way: since, what, target)
    and the `shed` table (a loose armour item → its piece). Format 74,
    schema 22.
  - `strip`, `wear`, `belt` and `unbelt` lines, with their done and stop
    lines, and their labels.
  - Posture gate: a strip or wear needs what a wrap needs; belt and
    unbelt need a reach.
  - Wrap and pull now take an optional chosen wound or arrow. "That wound
    cannot be wrapped" and "arrow N is not in it" are refused.
  - A blow interrupts a strap as it does a wrap.
  - The floor frame adds a `shed` block after `stand`; the client reads
    it into `shed`.
  - A loose piece is drawn whole on the floor: its cells are put at their
    parts' rest-pose origins and centred (`itemModel`).
- **The clone sheds plate in water.**
  - Trigger: Hazard's water branch. If the clone is not afloat, is deep
    or under, and has nothing in hand that sinks it, Hazard returns
    `shed` (its heaviest worn kind, by voxels × stuff: `Doll.heaviest`).
  - main.js runs the clone's strap by the player's own state machine
    (`Doll.strapFrame`, `strip 2 <piece>`), one kind after another.
  - It says "sheds its armour". What it holds goes first, as before.
- **The readout** no longer tells a roll put back on the belt as dropped
  (the snap's `belted`).

### Knobs (1 new; 409 in all)

- `armour.strap_ms` 2000 ms: one piece's kind on or off, with two hands.

### Calls made in the build

- The accepted guesses:
  - keys still move you, and attacks, E, O and Y are off;
  - stats in words;
  - 2 s a piece, × 1.6 with one hand;
  - the clone sheds plate in water.
- A "piece" is a kind. A strip takes the pair (both vambraces, both
  boots) as the server's `armour::KINDS` has them. Wear puts on one loose
  piece. Taking off was easier to make one step than two; wearing a pair
  is two drags.
- A strap runs while the screen is open and stops when it closes. It
  does not need the button held: a drag is a one-time ask.
- A refused strap or wear ends it. You drag again; it is not retried.
- The clone's refusals are told from the player's by which body sent a
  strap line last (as the stand's `don` refusals are).
- The server does not check reach for `wear` (it does not for a take
  either). The page offers only pieces within `Rack.ITEM_REACH`.
- Dragging a one-handed thing onto the other hand asks for both hands
  (`grip`). It does not move it to the other hand; the server has no line
  for that.
- Wounds pump on an artery or a spurting class, like the readout's SPURT.
- The DOM lists are rebuilt only when their words change, so a drag
  begun on them survives. The doll's canvas is redrawn at 20 Hz.
- Counts that moved by plan:
  - knobs 408 → 409;
  - page files 69 → 70;
  - format 73 → 74, schema 21 → 22;
  - `item-models.test.mjs`'s floor decode now expects an empty `shed`
    map;
  - the session test that reads the `stand` block now ends it at `shed`.
  - `items_are_sent_to_a_browser_that_asks` (server.rs) counts one more
    floor line (`shed`).
- No fixture was re-recorded, and no swing pin moved.

### The clone in the cistern in plate: what it does and doesn't fix

- The server's strap test measures it (`shedding_plate_heaviest_first_
  floats_the_clone`). Shedding heaviest kind first, it takes 9 of the 10
  kinds before the clone floats:
  - light plate: 1202 → 988 kg/m³;
  - heavy plate: 1437 → 993 kg/m³.
- At 2 s a kind that is about 18 s. In the sim (cisternplate) it now
  comes up afloat at about 18 s and gets out every time (8 of 8). It is
  out of wind for about 8.3 s on the way.
- The server faints a body at `breath.faint_ms` (8 s out of wind) and the
  sim does not model the faint. On the server it is therefore a near
  thing, and the clone may still faint and drown before the last kind is
  off.
- `armour.strap_ms` at about 1.5 s or lower would make it safe. It was
  left at the accepted 2 s for the owner to set.

### Not done in slice 5

- Weapons lying at your feet are not listed. You take them with E, as
  before. Only loose armour is listed.
- No "the armour held" lines in the report.
- No corpse page.
- No keyboard use of the screen. It is mouse only; TAB is the only new
  key.
- Not checked by eye:
  - wrapping or pulling from the doll with a real wound or arrow (the
    lines are tested, the page was not);
  - the Last fight page with a real fight in it;
  - the clone shedding in the real cistern.
- Checked on 8099:
  - TAB opens and closes the screen;
  - a helmet stripped lies at your feet, and dragged back on, is worn;
  - the sword stowed by a drag;
  - a roll unbelted to the left hand and belted back;
  - "No fight has ended yet."
- The console shows `Guard.hand: no parts or materials to weigh "roll"`
  when a roll is in hand: Guard has no weight row for a roll. It was not
  changed.

## What is left after project 11

- The cistern in plate: set `armour.strap_ms` so the clone comes up
  before it faints, or let it start shedding sooner, as it wades in.
- Wrapping and pulling from the doll, and the Last fight page, played
  with real wounds and a real fight.
- Weapons and other things at your feet listed in TAB, so they can be
  taken by mouse (a `take` by the doll).
- Wearing a pair in one drag; a per-piece strap time (a helmet quicker
  than a cuirass) as a data row.
- "The armour held" lines in the report; a corpse's report page.
- Guard's weight row for a roll.
- Water's tint and washing in the logs (slice 3's seam), and heard lines
  with a direction other than "behind you".
