# The shared Rust core (2026-12-16)

The owner chose this over porting Clash to a game engine (thread "Assess
porting Clash to a game engine", 2026-12-15): the deathmatch's choppiness is
the bots' node helper running out of CPU, and the long-term fix is the
fighter's code written once in Rust, run natively by the server for its bots
and as WebAssembly by the page for the player, keeping player and clone on
the same code.

## 1. Where the bots' CPU goes

A recorded local match replayed under node's profiler (`BOTS_RECORD`,
`tools/bots-replay.mjs`): 14 ms of CPU a frame in the melee match, 26 ms in
Shellshock (the live box is about three times slower). No hot spot: about 60
functions in 25 files, none much over 5 %. Roughly: the clone's mind 25 %
(melee), posing the bodies (gait, legs, arms) 20 %, the bow's and the guns'
flight 20 % (Shellshock), the way over the place 10 %, the blows' contact
5 to 8 %, blood 7 to 15 %.

So the server can run its bots only once the whole of a bot's frame is in
Rust: its mind, its way, its step, its pose, its blows and shots. A part
alone, run by the server, would still need the page's code for the rest.

## 2. The shape

- `crates/core` (`clash-core`): plain Rust, no dependencies; an rlib for the
  server and a cdylib for the page.
- `tools/build-core.sh` builds it for `wasm32-unknown-unknown` into
  `game/client/core.wasm` and the sum of the source it came from
  (`core.wasm.sum`). Both are committed: the deploy image needs no wasm
  target. `game/build.rs` stops the server's build when the sum is not the
  source's (run the script, commit both).
- The server sends it ahead of `game.js` as `window.CORE_WASM` (base64);
  `game/client/core.js` compiles it at once (synchronously, as browsers allow
  for a module this small: about 64 KB) as `window.Core`. The tests' `load.mjs` and
  `bots-replay.mjs` load it the same way.
- Its way in (`crates/core/src/ffi.rs`): plain numbers and pointers, no glue
  library. Long answers go in an out buffer of f64s. What the core asks of
  the page (a hazard's danger, the footing) is one import,
  `env.cb(kind, x, y, z)`; the clock is `env.now()`.
- The place stays the page's (`Place.build`); the core keeps a mirror of what
  its queries read (`Core.place(b)`, made the first time), kept in step
  block by block where the place changes (`Place.apply`, `raise`, `setOff`).

## 3. The port is line for line

Each part is ported with the JavaScript's numbers: f64 maths, f32 where the
page kept a `Float32Array`, V8's `Math.hypot` (`js::hypot`), the same order
of every sum and loop. Each slice is checked against the code it replaces:
the same answers on all three places, and a recorded match replayed sends
the same lines, byte for byte. That is what lets the server later run the
same bot the page would.

Fine-grained calls stay on the JS side until their callers move: a call
into the core costs more than one `Place.hits`, so the page keeps its own
`hits` and `groundAt` for its own callers (the core has them for its own).
A part moves when the loop around it moves with it.

## 4. Slices

1. The clone's map and ways (Nav: the map, the way, the reachable places,
   the straight walk) and the place's queries under them. Done: the same
   answers and the same lines sent; the map builds 2.7 times faster; the
   bots' CPU the same within noise.
2. The step: the clone's, the extras' and the bots' feet (`Nav.stepBody`
   and its water rule, ice, snow, a gust's nudge, a blow's shove:
   `crates/core/src/walk.rs`). What is at the feet (the water, the snow, the
   hold, the nudge) the page asks first, at `from` as before, and hands in;
   the server will ask its own. Done: the same lines sent on both recorded
   matches; CPU the same within noise. The player's `Move.step` is not a
   bot's and moves later.
3. Posing: the gait's walker (`Motion.step`) and the standing pose
   (`Motion.angles`: the walk and run by two-bone IK, the air, the dash, a
   lame leg, going down, the look, the breath, the shiver, limp parts, the
   crouch), in `crates/core/src/motion.rs` over `rig.rs` and `ik.rs`. The
   rig goes in once (`Core.motion`), the walker record and the state each
   call; a posture (kneeling, sitting, dragging, crumpled) is still posed
   over it by the page. Math.sin and Math.cos are the page's own
   (`env.msin`, `env.mcos`): V8's differ from Rust's in the last bit about
   once in a hundred. Done: bit for bit the old angles and walkers over
   8 million random values, the same lines sent on both recorded matches;
   a step and a pose about 3 times faster (50 to 15 µs); the bots' CPU the
   same within noise.
4. Flight and contact: arrows, rounds, a blade's first touch. First part
   done: a blade's or a missile's first touch on the placed bodies near its
   path (`Bout.firstTouch`'s bodies, `Cut.nearby`, `Cut.firstTouch`, the
   box profile's `meetZone`: `crates/core/src/contact.rs`). The core keeps
   a copy of each placed body (`Core.body`), copied in again when next
   asked after `Cut.place` moved it; a body whose sphere is off the path's
   box is not copied. Exact over 34 million calls in the recorded
   Shellshock match (the old and new answer compared at each call), the
   same lines sent on both matches; with slices 1 to 3 the bots' CPU drops
   about 12 % in Shellshock (68 to 60 s) and about 5 to 9 % in melee. Second
   part done: the flight (`Bow.fly`) with each step's first touch on the
   bodies in one call (`Bow.flyTouching`, `crates/core/src/flight.rs`),
   asking the page whether a point is under water; and the bots' host keeps
   no tracer trails (they are only drawn). The same lines sent on both
   matches. Third part done: a weapon meeting the other fighter's held
   weapons (`Bout.weaponTouch`: `meets`, `plateGap`, `closest`), exact over
   1.1 million calls in the Shellshock match. With slices 1 to 4 the bots'
   CPU is about 13 % lower in Shellshock (62.8 to 54.5 s) and 5 to 8 % in
   melee.
5. The mind: the clone's choices (`Clone`, `Mind`, the hazard and weather
   minds). Measured after slice 4 (Shellshock replay): the mind's own
   modules are a small share of the bots' CPU; what costs is main.js's glue
   that gathers what a bot sees each frame (`playerLook` about 4 %,
   `mindView`, `asFoe`, `npcThink`, each 1 to 2 %), reading the page's
   world state (wounds, breaks, worn armour, guard, sight). So this slice
   is mostly about shape, not speed:
   - The mind modules are about 7,400 lines (clone 640, blade 718, feet
     758, bout 1,333, guard 491, hazard 540, senses 335, ward 353, pace
     306, archer, gunner, thrower, cower, stand, mind, weather-mind, dm,
     creature) and lean on `Attack` (about 4,000 lines), `Weapons`, `Move`
     and `Place`. Order, leaves first: Cower, WeatherMind, Dm, Creature,
     Senses, Mind, Ward; then Pace, Gear, Feet, Dress, Mend and the ranged
     minds (Archer, Gunner, Thrower), Guard, Blade; then Clone
     and Bout's view; `Attack`'s pure parts as they are needed.
   - The glue becomes one plain record, the bot's view (what `mindView`
     and `playerLook` build today), that the page fills now and the server
     fills from its own state in slice 6. The record is the boundary: the
     mind reads only it, so the same mind runs in both.
   - Each part is checked as before: line for line, the same lines sent on
     the recorded matches, and where the answers are numbers, both ways
     compared at every call.
   - The records cross as they are (`crates/core/src/val.rs`): a `Val` is
     a page record with JavaScript's rules (what is true, what a number
     is, what a missing key gives), on a tape of f64s with a string table
     both sides keep alike. A plain object crosses as its contents and as
     itself, so one handed back untouched is the same object; past a
     call's depth, or not plain, only as itself; one the core keeps past
     the call is pinned until it lets it go. A crossing costs a few µs and
     grows with what crosses, so each part is handed only the fields it
     reads. Until the whole mind is the core's, each part crosses on its
     own; then a bot's mind crosses once a frame, and in slice 6 not at
     all.
   - The recorded-match replay draws each random number from a stream
     keyed by the calling functions; frames in the parts the core runs are
     left out of the key (`bots-replay.mjs`'s UNKEYED), so a port draws
     the numbers the JavaScript drew. Old and new trees are replayed with
     the same tool.
   - Done: Cower (the helpless body), WeatherMind, Senses (its memory the
     core's), Mind (the plain mind), Ward (the clone's guard; whether a
     point is in the room is still the page's, asked through the core),
     Pace (its wind, dash, duck and run: the wind's costs, Blade's reading
     and Move's dash worked out by the page first; Bout's trial of a duck
     and a lunge's dash scale asked through the core; the room's figures
     handed over, `crates/core/src/room.rs`), Mend (wrapping its wounds).
     Under the rest, Attack's swing posing (`crates/core/src/attack.rs`):
     the arm through every style's swing (the keyed blade swings, the
     chop's and the carried poses' swivel plans, the spear's and dagger's
     strokes, the fists, the shield, the ground blow, the stomp), the bone
     matrices (as f32, as the page keeps them), where the weapon is, a
     swing's path, aiming at a height (`aimPitch`) and the clone's trial of
     a blow (`Bout.trialPath`, now the core's). Its tables are attack.js's
     own numbers, written out by `game/client/tools/core-attack-data.mjs`;
     Math.tan and Math.atan are the page's (`env.mtan`, `env.matan`), as
     sin and cos are. Checked: `apply` and `path` against attack.js over
     36,000 random poses and 3,100 paths of every style, and the trial
     over 4,900 random rows, blows and heights, all bit for bit.
     Gear (`crates/core/src/gear.rs`: changing weapons at a rack, the
     shield, two hands, which hand strikes), over Blade's reading of
     armour and cover (`crates/core/src/blade.rs`; COVER written out by
     `game/client/tools/core-blade-data.mjs`). The ctx's closures (a
     weapon's blade, reach and grips) are asked through the core, a weapon
     by its index in the ctx's `weapons`; the trial of a blow runs in the
     core. Checked over 24,000 random decisions against the old gear.js.
     Blade (`blade.rs`, slice 5m): what it sees of the player, the targets
     in the owner's order, plate's gaps and battered pieces, and the plan
     for a standing or a lying player, each blow tried in the core; blade.js
     keeps its tables (written out for the core) and hands the core only
     what it reads. Checked over 41,600 random calls against the old
     blade.js.
     Feet (`feet.rs`, slice 5n): the measure, circling, the step-in and
     the blade's blows, re-arming (`arsenal`, the way round the player),
     how hurt and how careful, fleeing, cowering and pleading, over the
     plain mind, Blade and the room (`room.rs`) all in the core; one
     call a frame (`feet_decide`). The page hands it what the feet read of
     the view, the blade's own view, the room's figures, the racks'
     stands and the take's reaches; Feet.hurt, care and arsenal are the
     core's too (`feet_fn`). Checked over 46,000 random decisions (the
     feet's memory and the plain mind's included) and 40,000 random
     bodies against the old feet.js.
     Brink (`brink.rs`, slice 5o): the drops round a body, driving the
     player to one behind them and keeping its own back off one, over the
     core's mirror of the place (`Core.place`) and Hazard's zones. Checked
     over 15,900 random senses and decisions on the arena and the hall
     against the old brink.js.
     Dress (`dress.rs`, slice 5p): the choice by the player's weapon (its
     head, through Blade's reading; cached by head, style and muscle),
     the reasons to go back and the time for it (Gear's `there`,
     `yours`), the trip and its takes. The page hands it its stand's
     mannequins and the one Stand.nearest names; its memory's Sets cross
     as lists. Checked over 42,000 random decisions against the old
     dress.js.
     Hazard (`hazard.rs`, slice 5q): saving itself (out from under a
     moving part, out of deep water, putting down or shedding what sinks
     it, to water or off the fire when aflame, out of smoke, off thin
     ice), the chances against the player (a rope cut, a lever held) and
     waiting by a goal in danger, with the danger itself on its way (the
     map's reachable places weighed by `danger`). The fixed map (Hazard.make's
     zones, ropes, levers) is copied to the core once a place
     (`hazard_make`); what changes (the water, the fire and its smoke,
     the parts' poses and motions, a block's level, a segment, the
     lever's offer) the page answers through a new import, `env.world`
     (op, ...), which the server's bots will answer from its own water,
     fire and mech (a `World`). Hazard.danger/fn/at stay the page's for
     its own routing. Checked over 126,000 random checks (with
     fires, smoke, moving and loose parts, cut ropes, deep water) and
     14,000 frames of the test's walks to the lever and the rope against
     the old hazard.js.
     The whole mind in one call (slice 5r, `ffi.rs` `think`): npcThink's
     layers, Feet (or the plain mind), the senses' steer, Ward, Pace,
     Dress, Gear, Mend, Archer, Gunner, Thrower, WeatherMind, Brink and
     Hazard, run one after another in the core, with npcThink's joins
     between them (dressing holds the gear, retching takes the blow,
     dash and run, each guard passed on). Each module gives its export's
     arguments (`args`, the decision left for the core to fill) and keeps
     its answer (`took`); `decide` still makes its own call for the duel
     simulator and the tests. What depends on a decision made in the same
     call is asked of the page mid-call through `env.world`: Pace's cost
     of the attack (op 20), which of the Thrower's two contexts (Archer's
     bow thrown or not, op 21), Hazard's world; Hazard's goal height and
     its way down the core works out itself. `Core.call` takes a list
     with its own depth (`Deep`), so each layer's arguments cross exactly
     as they did. Guard (the guard key, its rise and its lines) is the
     body's, not the mind's, and stays the page's: the server's bots use
     the server's guard. Checked by both recorded matches (the same lines
     as main) and 20 simulated duels; CPU the same within noise (the
     crossings were already a small share).
     The bot's view stays the page's: it is the boundary. The page fills
     it (main.js `mindView`, `playerLook`, Bout.view, then
     Senses.perceive in the core); in slice 6 the server fills the same
     record from its own state. What the mind reads of it:
     - `fighting`; `items` [{ id, pos, weapon, two }] (takeable weapons
       on the floor); `rack` [{ place, item, pos, weapon, two }].
     - `self`: pos, yaw, posture, alive, awake, grasp { left, right },
       armed, empty (free hands), reach, style, hand, radius, swinging,
       readyAt, strikeEnd (while a swing runs), wind, capacity, body (its
       wounds and breaks, Feet.hurt's), kind (Creature.mind's flags),
       blade { row, style, grip, hand, rig } (what its blade trials swing).
     - `other`: pos, radius, alive, awake, down, chest, top, centre, head,
       parts (lying), joints (standing), reach, yaw, swinging, swing
       (Ward.seen's), hands, look (playerLook's: guard level, opened,
       recovering, wounds, limp, eye gone, breath, suit, wear), blade.
     Each layer's own context (Gear's rack and kit, Archer's quiver,
     Hazard's world, ...) is gathered beside it in npcThink; slice 6
     gathers the same from the server's tables.
     A call may now be made from inside another's callback (`Core.call`
     keeps each call's page objects apart and tells the core's new
     strings first: `tape_tell`); every tape export answers, even one
     with nothing to say, since the page reads an answer after each.
     Each exact over its random calls,
     the same lines sent, the bots' CPU the same within noise. Dm (the
     page's networking) and Creature (the kinds' drawing rows) are not
     the mind and stay: the view's `self.kind` carries the flags the mind
     reads. `Stand` is the armour stand, not a mind; the clone's armour
     choices are Dress's. The clone's layers are checked by random
     decisions, by the recorded matches (the bots run them too), and by
     whole simulated duels (`tools/duel-sim.mjs`, the same tables old and
     new). The page's own console is quiet in the replay tool: count calls
     through a global, not a log.
     The Archer (the bow: aimed by the arc, drawn, loosed, arrows fetched)
     is the core's too; Math.asin and Math.log are the page's (`env.masin`,
     `env.mlog`) as sin and cos are, since the spread found one in the last
     bit. The Gunner (bursts, reloads, the gun put down) and the Thrower
     (what it throws, the wind-up, the throw, drawing after; a thing's
     full speed and drag asked of the page) are the core's too.
     Crossing into the core costs about 25 µs a call for each layer; with
     the six layers the bots run each frame (Ward, Pace, Mend, Archer,
     Gunner, Thrower) the bots' CPU is about 6 % higher than with the
     JavaScript in melee and within noise in Shellshock. It goes when the
     whole mind crosses once a frame (the next step), and in slice 6.
6. The server runs its bots natively: a bot's frame in Rust, in the server's
   process, the bots spread over its cores; the node helper retired. The
   speed gate: bots at a steady 20 Hz on the live box, in both modes.

### Slice 6, planned (2026-12-16)

What a bot's frame still runs in JavaScript, measured: a local Shellshock
match recorded (`BOTS_RECORD`, 3,662 bot frames, 24,000 lines sent: 18,200
`dm-at`, 1,300 `paint`, 1,065 `fire`, 1,050 `meets`, 900 `land`, 500
`poise`, the rest rarer) and replayed under V8's coverage. About 12,000
lines run at least once every four frames: main.js 4,100 (npcThink's
glue, mindView and playerLook, npcPose, the swing's machine, the gun's
fire and its rounds, the corpses), attack.js 720, paint.js 710 and
blood.js 310 (blood on the bodies: `paint`), ragdoll.js 500 (the dead),
place.js 380, the core's glue 270, motion.js 270, pieces.js 250, net.js
230 (what the page is told), bout, cut, rig, weapons, movement, bow, gun
about 200 each, clone, live, guard, wind and the rest under 180 each. So
slice 6 is that much more porting, plus a server side that tells the bots
what a page is told.

The server's bots keep speaking the page's lines, both ways: the native
host plays its bots on a socket of the match like the helper's, but in
the server's own process (no websocket, no compression, no node). The
match's code stays as it is, a recorded match replays against it, and
`CLASH_BOTS=node` brings the helper back while the port is young.

The parts, each checked by replaying a recorded match (the same lines
sent as the JavaScript host, byte for byte):

- 6a. The page's maths in the core (`crates/core/src/vmath.rs`), the
  owner's choice: natively, `js::sin`, `cos`, `tan`, `atan`, `asin`, `log`
  and the `JsF64` methods (`jatan2`, `jacos`, `jexp`, `jpow`, in place of
  Rust's `atan2`, `acos`, `exp`, `powf` across the core) compute what node
  24 computes. V8's are fdlibm's (its kernels, its `rem_pio2`, `k_tan`,
  `atan2` and `log10` as fdlibm wrote them; `atan`, `asin`, `acos`, `exp`
  as musl ported them) and libc's `pow` with V8's short ways (a square is
  `x * x`, a power of a half a square root) and JavaScript's NaNs. Rust's
  own (glibc's) differed in 1 to 10 % of random values. Checked against
  node 24 over a million random values each (any bits, huge, tiny, near
  multiples of pi/2, the specials): all bit for bit; a few hard points
  pinned (`crates/core/tests/vmath.rs`). The page's WebAssembly still asks
  the page's own maths, and the recorded Shellshock match replays the
  same with the rebuilt core.
- 6b. The host: a bot host in the server (bots over threads, a frame every
  50 ms), the virtual socket, and a replay tool in Rust that feeds a
  recording's messages to it and prints the lines it sends.
- 6c. What the bots are told: the messages the bots read (the place and
  its changes, poses, holds, worn, wounds, breaks, caps, organs, pain,
  warmth, blood, figures, the floor, rounds in flight, weather, water,
  fire, mech) decoded into the host's world, as net.js and main.js's
  handlers keep it.
- 6d. A Shellshock bot's whole frame: the view, npcThink's joins, npcPose,
  the gun (aim, fire, recoil, reload, the rounds' flight: `fire`, `meets`,
  `land`, `shot`), wind, cold, down, crouch, guard, blood on itself
  (`paint`), the corpse, `dm-at`, `poise`, `stance`, `heat`. Playable:
  Shellshock's bots native, melee's still the helper's. Deployed, then
  measured on the live box (the gate: 20 Hz steady).
- 6e. Melee: the swing's machine and the blows (strike lines), the guard,
  the bow, throwing, the rack, gear and dressing, hazards' world (a
  `World` over the server's water, fire and mech), wrapping. Then the
  helper retired.
- 6f. Bots spread over the box's cores; the box tried on xsmall again.

Each slice: measured by the recorded-match replay (CPU a frame, before and
after), playable, merged and deployed on the owner's go.
