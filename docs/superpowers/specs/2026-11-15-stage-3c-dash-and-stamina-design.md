# Stage 3C: the dash and wind (stamina) — design

Date: 2026-11-15. Third piece of stage 3 of the voxel duel arena
(`2026-11-12-voxel-duel-arena-design.md`; stage 3 is laid out in
`2026-11-13-stage-3a-clone-attacks-design.md` section 1). Designed while 3B
(`2026-11-14-stage-3b-clash-block-parry-design.md`) was being built: 3B-1
(clash) and most of 3B-2 (block, crouch) existed on `stage-3b` at 3467870;
3B-3 (parry) did not. 3C is built on `main` after all of 3B is merged.

Lines marked **(owner)** are the owner's words or direct answers. Lines marked
**(call)** are the designer's choices, for the owner to check. Everything else
is left to the builder.

"Wind" is this document's word for stamina: one store of breath per body.

## 1. What the owner asked for

**(owner)** Before any design: "double tap dashing should include
invulnerability iframes, and should be able to be performed with no cooldown,
but maybe expend a stamina bar". Evading is for getting out of an attack
"while I prepare my own".

**(owner)** Asked whether a blade should pass through a dashing body or the
dash must physically clear it: "Physical only". So there is no
invulnerability: no blade ever passes through a body. The dash avoids only
what it gets clear of or under.

**(owner)** Asked what should tire a fighter: "1 for sure": the whole body's
effort. One store per body, spent by dashing, swinging, running, jumping and
stopping blows on a guard; it comes back when you walk or stand; the clone
tires as the player does.

**(owner)** Asked how you know how much is left: the body shows it (breathing,
sagging, slowing), and a bar can be switched on from the tuning panel as a
testing aid, off by default.

**(owner)** Asked what happens when it runs out: everything weakens smoothly
and nothing is refused; and an action that drains the last of it leaves the
fighter gasping for about a second, slow and unable to dash.

**(owner)** Asked whether injuries change it: lungs count. How much wind a
body can hold and how fast it returns follow from how much lung is left.
Blood loss waits for the later bleeding piece.

**(owner)** Asked what the clone does about its wind in 3C: it rests when it
is low (stops attacking, backs off out of reach, breathes until it has most of
it back, comes in again). It does not dash by itself; a test key makes it
dash on demand.

**(owner)** On the played-back whole (section 3 to 6 in short form, with the
designer's proposals marked): "this is perfect".

## 2. Goals, non-goals, anti-goals

Goals
- The dash is a short, low, quick step with no cooldown, and the only thing
  that protects a dashing body is where it physically is.
- One store of wind per body, spent by effort, that makes every action weaker
  as it runs down and punishes emptying it.
- Wind is read from the body, the player's own and the clone's.
- A damaged lung leaves a fighter short of wind.
- The plain clone tires by the same rule and rests when it is low, so a fight
  has exchanges and pauses.

Non-goals (later pieces)
- The clone dashing, blocking or managing its wind cleverly (3E).
- Blood loss affecting wind (the bleeding piece; it can lower the same
  capacity the lungs lower).
- Weapon weight changing what a swing costs (3D-2 brings item weight; the
  swing costs here are per attack kind and can be scaled by weight then).
- The struck body's own speed adding to or taking from a blow (the "physical
  blows" piece after 3D).
- Sound. **(call)** The existing noise outlines for a blind player get a
  "breath" kind for a winded body nearby.

Anti-goals
- No window in which a blade touching a body does nothing or does less. No
  server rule mentions the dash at all.
- No key that does nothing because of wind, except the dash during the gasp
  (the owner's "unable to dash").
- No meter on screen unless the owner switches the testing aid on.
- The clone must not cheat: it spends and recovers by the same sums.
- With full wind, every blow, clash and guard resolves exactly as after 3B
  (the pinned sword strike, the recorded strike and clash lines).

## 3. The dash

- **(owner)** No cooldown. No invulnerability.
- **(call)** It becomes a short step: about 2.5 m in 200 ms (today 9 m in
  225 ms), in the tapped direction relative to the look, as today. These are
  the existing `move.BOOST_SPEED` and `move.BOOST_MS` with new defaults;
  `move.BOOST_COOLDOWN` defaults to 0 and stays a knob.
- **(call)** It is low: for its length the body drops (start: 350 mm at the
  hips, eased in and out) and leans into the travel as it does today. This
  drop is real: it is in the pose that is drawn, in the pose the contact test
  uses and in the pose a strike line carries to the server, so a blade whose
  path crosses where the head was meets nothing, and a blade at the legs
  still cuts. The drop reuses the crouch's leg solve from 3B-2; it is not a
  second copy.
- **(call)** Ground only. Today's dash also works in the air; with no
  cooldown that would be flight. A double tap in the air does nothing and
  costs nothing.
- **(call)** A new dash can begin as soon as the last one has ended.
- **(call)** The speed kept on leaving a dash (`move.BOOST_EXIT`) drops from
  13 m/s to 6, so that a tap alone ends about 4 m away and not 5 or more
  (the body still slides to a stop as after any move; a fighter who was
  running keeps their run). The consequence: a lunge thrown during or just
  after the dash gets its extra force from 6 to 12.5 m/s of body speed, where
  today it gets it from 13 to 40. The lunge is weaker than today; how much
  is a knob the owner judges in play.
- **(call)** The first-person eye and the aim drop with the body.
- Unchanged: a click just after a dash is the lunge; no dash while blocking,
  crouched, opened up or down on an injury; the world and the other body are
  collided with as in any move (a dash does not pass through the clone).
- **(call)** A blow that catches a dashing body is resolved as any blow; it
  does not stop the dash.

## 4. Wind

### 4.1 The store

- **(owner)** One store per body, the same rule for both bodies.
- **(call)** It runs from 0 to the body's capacity. A whole body's capacity is
  1000; costs and rates below are in those units and are all tuning values
  (`wind.*`).
- **(call)** The browser keeps it, for both bodies, because the browser alone
  sees movement, dashes, jumps and held charges (the server sees only
  strikes, guard lines and the clone's stance). It is not stored: a reload or
  `R` gives both bodies full wind.

### 4.2 What it is spent on

**(owner)** Dashing, swinging, running, jumping, stopping blows on a guard.
**(call)** Starting figures, largest first:

| Effort | Cost |
|---|---|
| A dash | 180 |
| A heavy attack | 140, and up to 100 more by how far it was charged |
| A light attack | 70 |
| A jump | 60 |
| Holding a charge | 40 a second while held |
| Running | 35 a second |
| A blow stopped on the guard | by what the guard took off the blow (start: a sword heavy stopped whole costs about 80) |

- A swing is paid for when it is released; a dash and a jump when they begin.
- A cost is the same whether the body is fresh or tired.
- Walking, turning, crouching, raising or holding a guard, and crawling cost
  nothing.

### 4.3 How it comes back

**(call)**
- Standing, walking or crouched: 160 a second (empty to full in about six
  seconds).
- With a guard up: 0.4 of that.
- Not at all while running, in the air, dashing, holding a charge, or from a
  swing's windup to the end of its recovery.
- After any spending, recovery waits a full second before it starts
  (`wind.rest_ms`). This is what makes a run of swings tire a body: the usual
  gap between two blows gives almost nothing back, and a real step back does.

### 4.4 Being tired

- **(owner)** Everything weakens smoothly; nothing is refused.
- **(call)** A body is at full strength down to half its whole-body capacity
  (500); below that its strength falls in a straight line to a floor at
  empty. (The owner agreed to "smoothly from full to empty"; the fresh half is
  the designer's, so that a fighter who paces themself fights at full
  strength. `wind.fresh_pm` sets it; at 1000 the weakening starts at once.)
- **(call)** What weakens, and its floor at empty:
  - the dash: its distance, to 0.5;
  - a swing: its force (what the strike brings to flesh and to a clash), to
    0.6, and its windup takes up to 1.4 times as long;
  - the guard: what it brings to a clash and how much load it holds before it
    is knocked open, to 0.6, and it rises up to 1.4 times as slowly;
  - running: its top speed, down to the walk's;
  - the jump: its height, to 0.6.
- A weaker swing cuts shallower and loses clashes by the existing rules:
  wind changes what the blow brings, nothing else.
- **(call)** The measure is against a whole body's 1000, not the body's own
  capacity: a fighter with half its lungs is never above the fresh mark for
  long.

### 4.5 The gasp

- **(owner)** An action that drains the last of the wind leaves the fighter
  gasping for about a second: slow and unable to dash.
- **(call)** It begins when a cost is more than the wind left (the action
  still happens, at the strength the wind left gave it) or when running
  takes the wind to 0. It lasts `wind.gasp_ms` (1000). During it: the body
  moves at the crouch's pace, cannot run, dash or jump, and swings and guards
  at the floor strengths. Wind recovers during it.
- **(call)** It is not 3B's opened-up state: the body can still guard and
  swing, and blows on it get no extra force.

### 4.6 Lungs

- **(owner)** How much wind a body can hold and how fast it returns follow
  from how much lung is left.
- **(call)** The server already counts intact brain and heart per body; it
  counts lung the same way, as a share of what the body was made with. Only
  intact lung counts (a crushed lung does not breathe). The two lungs are not
  told apart. The share reaches the browsers with the capabilities.
- **(owner)** A punctured lung collapses: the loss counts steeply, not as a
  straight share. **(call)** Capacity = 1000 − 35 × each thousandth of lung
  lost (`wind.lung_gain`): a deep spear thrust into a lung (about 2 % of it)
  leaves a capacity near 300, a second leaves the floor, a nick takes about
  a tenth. The recovery rate is scaled by capacity ÷ 1000. There is a floor (`wind.lungs_floor_pm`, 150) so that a body still
  alive with no lung left can move at all until the bleeding piece says what
  becomes of it.
- When a wound lowers the capacity below the wind held, the wind falls to the
  capacity.

### 4.7 In the fight (what the server does)

**(call)**
- Every strike line says the attacker's wind, and, when the struck body's
  weapon is guarding or swinging, that body's wind. The server turns each
  into a strength (full above the fresh mark, down to the floor at 0) and
  multiplies: the attacker's blow by its strength (to flesh and to a clash);
  what the struck body's guard or swing brings, and the guard's knocked-open
  threshold, by the struck body's. A tired guard also counts as rising more
  slowly, and is pushed back further by the same blow.
- A line that says nothing about wind means full wind, so every recorded line
  and every existing test resolves as today.
- The server tells the browser what the guard took off a stopped blow (one
  more number beside the push in the clash reply); the browser spends wind in
  proportion.
- The server keeps no wind and no rule about dashing or gasping. An honest
  browser is assumed, as for the body's speed, the poses and the clone's mind.

### 4.8 Beside 3B

- Guard load (3B) is the arm being beaten down over a few blows and drains in
  a second or two; wind is the whole body over a fight. A stopped blow adds
  to both. Low wind lowers what the guard holds; being knocked open is
  otherwise unchanged.
- A parry (3B-3) is a stopped blow and costs as one. **(call)** Being
  parried or knocked open costs no wind and does not stop it recovering.
- Crouching costs nothing and recovers fully (4.3).

## 5. Showing it

- **(owner)** The body shows it; no bar unless the testing aid is on.
- **(call)** A breathing layer on both bodies, driven by wind:
  - the chest and shoulders rise and fall, slow and shallow when fresh (as
    good as still), faster and deeper as wind falls;
  - below the fresh mark the shoulders drop and what is carried hangs lower;
  - in first person the view rises and falls with the breath, a little;
  - the gasp is a pose of its own: bent forward at the waist, weapon low,
    heaving.
- The slowing in 4.4 (longer windup, slower guard, shorter dash, a run that
  sinks to a walk) is itself part of what is read.
- **(owner)** The testing aid: a tuning-panel switch (`wind.show`, off by
  default). **(call)** On, it draws two plain bars, the player's and the
  clone's, each with a mark at its capacity.

## 6. The clone

- **(owner)** It tires by the same rule. When its wind is low it stops
  attacking, backs off out of reach and breathes until it has most of it
  back, then comes in again. It does not dash by itself.
- **(call)** Low is under 250; most of it back is 700 or its capacity if that
  is lower (both knobs). While resting it walks backward away from the
  player to about 1.8 times its reach and faces them; if the player follows,
  it keeps backing away at a walk and does not attack. It does nothing
  cleverer (3E).
- **(call)** The clone only walks, so in practice it spends on swings and on
  blows it stops with the test guard. Calibration aims for a rest after
  about eight to twelve swings at its usual pace.
- A tired clone's longer windup is used for its held (charged) swings too, so
  it does not let go early.
- A passive clone (`P`) spends nothing and behaves as today.
- **(owner)** A test key makes the clone dash on demand. **(call)** `T`: the
  clone dashes straight back from the player, paying for it as the player
  does.

## 7. Constraints

- Server: Rust, fold3; no floats stored; views cannot read tuning or the
  clock; one transaction per strike. The server's only new knowledge is the
  lung count and the wind figures inside a strike.
- Client: plain JS, WebGL2, no libraries, no build step. The wind sums, the
  gasp, the strength curve, the dash's drop and the clone's rest rule are
  pure logic in loadable modules with `node --test` tests; `main.js` is
  wiring.
- One rule for both bodies: one wind module, called for each.
- With full wind and nobody dashing, every strike, clash and guard resolves
  exactly as after 3B. No pinned fixture is re-recorded.
- Works in all three views.
- New numbers are tuning values.

## 8. Two builds, each played before the next

**(call)**

1. **3C-1, the dash and the breath.** The short low dash with no cooldown,
   ground only. Wind kept in the browser and spent by dashing, running and
   jumping (and by swings, as a cost only); recovery; the weakened dash, run
   and jump; the gasp; the breathing layer; the testing bars. Playable alone:
   dash under the clone's high swing, dash until you gasp.
2. **3C-2, wind in the fight.** The strike line carries wind; swings and the
   guard weaken on the server; stopped blows cost wind; lungs; the clone
   tires and rests; the clone's test dash.

## 9. Left to the builder

- Where in the strike line the wind figures go, and how the lung share and a
  stopped blow's cost reach the browser.
- The breathing layer's joints and amounts, and the gasp pose.
- The dash's drop curve, and how it shares the crouch's leg solve.
- How the clone, which does not use the player's movement code, is made to
  dash for the test key.
- The seeded numbers, so long as the examples in section 10 come out.

## 10. Done means

- A double tap steps the body about 2.5 m, low; another can follow at once;
  nothing happens in the air.
- A level swing at head height passes over a dashing body and cuts nothing
  (shown with the player's swing over the clone's test dash started beside
  it, and pinned by a test); a swing at the legs of a dashing body cuts
  them. The clone's own sword swing is a diagonal slash aimed at the chest,
  which a duck does not clear: against it the dash protects by distance.
- Five or six dashes in a row leave the player gasping: bent over, slow,
  unable to dash for about a second.
- Running for a long stretch sinks to a walk; standing brings the wind back
  in about six seconds.
- A tired player's swing visibly winds up slower and cuts shallower than the
  same swing fresh; a tired guard is knocked open by fewer blows.
- A body with a deep spear wound in a lung tires after a couple of swings
  and never fights at full strength again; a second such wound leaves it at
  the floor.
- The clone, after a run of swings, backs off, breathes visibly, and comes
  back; a clone chased while resting does not fight back.
- With `wind.show` off there is no bar; with it on there are two.
- With full wind a blow gives exactly the wounds it gives after 3B.
- The owner plays each build and judges the feel; the numbers are tuning
  values.

## 11. What the builder check found, and the calls made on it

The check read the code at 3467870 against this document
(`.superpowers/sdd/2026-11-15-stage-3c/builder-check.md`, with file:line).

Facts
- The dash has three consumers in the browser (the lunge window, the pose's
  lean, foot smears) and none on the server. Ground-only is one added
  condition. Two movement tests pin today's distance and cooldown.
- A drop applied through the crouch layer reaches the drawn pose, the contact
  test and the pose a strike carries (the root's lift and the bent legs are
  both sent), so the server sees the lowered body with no server change. The
  first-person eye and the aim read the crouch's drop directly and need the
  dash's drop added.
- At 12.5 m/s with the old exit speed the body would not slow on leaving the
  dash and would slide about 2.8 m more.
- The clone always aims at the chest and its sword swing is always the
  diagonal slash; a 350 mm drop puts the head about where the chest was.
- The strike line names a struck weapon only when it is swinging; a guarding
  body's wind needs a new optional tail. Recorded lines are compared as
  strings, so the browser writes nothing about wind at full wind.
- The push in the clash reply is not in proportion to what the guard took
  (it is divided by the guard's weight); the taken force is at hand on the
  server and can be sent beside it.
- The server counts brain and heart for life; lung must be counted apart from
  that, or a body would die of a small lung wound. The two lungs are about
  250 to 310 voxels; a fully charged spear thrust to the chest removes about
  5 voxels of heart or lung, some 2 % of the lung.
- A swing's windup length is set once when the swing starts and the poses
  depend on its stage, not on milliseconds, so a stretched windup touches no
  recorded fixture. The server does not object to a longer windup.
- With the first figures (light 50, heavy 110, a 400 ms wait) the clone would
  gain wind between swings and never rest.
- `T` is free. The clone does not use the player's movement code.
- Nothing in 3C is stored, so the stored format does not change.

Calls made on it **(call)**
- The exit speed and the weaker lunge (section 3).
- The costs and the one-second wait (4.2, 4.3) were raised so that a run of
  swings does tire: a fighter who leaves less than a second between blows
  gets nothing back.
- The struck body's wind is sent when it swings as well as when it guards; a
  tired guard is pushed further.
- A tired dash is shorter by being slower, not briefer.
- The gasp caused by a dash begins when that dash ends.
- The "breath" noise is made only by a gasping body, one at a time per body,
  so it does not crowd out footfalls.
- The done-means line about ducking under a swing (section 10) is shown with
  a level swing; nothing the 3C clone throws by itself passes over a ducked
  body. The duck earns its keep against aimed blows (3E) and thrown ones.

Decided by the owner (2026-11-15, "It collapses")
- **(owner)** A punctured lung collapses: a lung wound takes wind steeply
  (4.6), not by the plain share of lung lost.

Approved by the owner (2026-11-15, "Approved"): this design and the plan
`docs/superpowers/plans/2026-11-15-stage-3c-dash-and-stamina.md`, with the calls
listed to them. The build waits for 3B to be merged.
