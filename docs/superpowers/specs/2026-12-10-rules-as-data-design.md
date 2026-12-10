# Rules as data: more of the game judged by Fold3

Written 2026-12-10. Approved by the owner 2026-12-10 ("I approve").

## 1. What the owner asked for

After the performance pass: "revisit how we could start to bring more of the
game into Fold 3/Bog to truly demonstrate it as a core part of the data
infrastructure that informs the design of this game." Of durability, shared
live state and rules as data, the owner chose rules as data first. Blocks, the
game before Clash, was offered as a reference
(`flowerpanel-gallery/demos/blocks`, mainly `src/blocks/motion.rs` and the
views in `src/blocks.rs`).

## 2. The owner's answers

- **Positions in Fold3:** yes ("this seems solid").
- **Two stores, as in Blocks:** "whatever seems most performance-optimized":
  the durable store as today, plus an in-memory Fold3 database for positions
  and short windows.
- **The server judges falls and the moat** from stored positions: yes.
- **The match in the durable store** (deaths, scores, timing), so a restart
  does not end it: "yes, let's do this".
- **The server judges warmth** from positions, weather and fire: "yes, if it
  results in better performance/optimized gameplay" (it roughly evens out:
  pages stop sending warmth lines, the server does a few small sums a second;
  the gain is that warmth can't be wrong or faked).
- **Blows checked against where the target was** when the attacker swung, from
  a short window of recent positions: "yes, if there's no performance impact
  on the speed of gameplay + hit registering". That condition is a gate for
  slice 3 (section 9).

## 3. Today

- The durable store (60 tables, 10 views and slice 4's `held_by`) holds bodies,
  voxels, wounds, items and the rest. Each duel arena and the deathmatch are
  their own stores.
- Positions are not stored. Each page reports where its bodies are
  (`dm-at`), the server checks the move and passes it on, and keeps only the
  latest in plain memory.
- Each page judges its own falls and moat landings and sends them; the server
  trusts them.
- Each page works out its bodies' warmth inputs (wet, wind, fire, effort,
  roof) and sends a `warm` line.
- A blow's path comes from the attacker's page and is checked against the
  target where it is now.
- The match (seats, scores, the kill log, timing, recent deaths for spawning)
  is in plain memory in `game/src/dm.rs`; a restart loses it.

## 4. Two stores

- **The durable store** stays as it is.
- **The motion store**: a second Fold3 database held in memory
  (`Db::memory()`, which the pinned Fold3 has), one per durable store. A commit
  costs microseconds and never touches the disk; a restart starts it empty,
  which is right for things that last a moment. Its tables:
  - `poses`: every body's pose (feet, facing, velocity, stance flags) from the
    last half second, keyed by (body, server time); each new pose retracts that
    body's poses older than the window in the same commit, as in Blocks.
  - `latest`: a view, each body's newest pose.
  - `heat`: recent deaths and hits with where and until when, retracted as
    they expire (Blocks' spawn heat; replaces `dm.rs`'s `recent`).
- Moves are still passed on to the other pages at once, as now; they are
  committed to the motion store on its own thread, many to a transaction,
  so writing them adds no delay to what a player sees. **(guess, from Blocks)**
- Where a rule needs both stores (a fall's damage is a durable write judged
  from motion rows), the server reads the motion store and then writes the
  durable one in its usual transaction.

## 5. Falls and the moat

The server judges every fall from `poses`: where a body left the ground,
how far it dropped, what it landed on (floor, spikes, water, ice) and how
(feet first, flat, head). It writes the damage as today's fall code does. The
page still plays the fall at once; the server's result arrives a round trip
later, as blows already do. The page's `fall` line and the server's trust in
it go. One rule for every body, players and bots alike.

## 6. The match

The match moves into the durable store, as rows and views:

- `match`: one row, when it began and when its end began.
- `deaths`: one row per death: who, killed by whom, with what, where, when.
- `seats`: who plays which body, so a restart puts each page back in its body
  when it reconnects **(guess)**.
- Views: kills and deaths per player, lives (from respawns), the kill log
  (the newest deaths) and the scoreboard (an ordered view of kills), as in
  Blocks. The scoreboard on I and the kill feed read them.
- At a match's end, the match's rows are cleared with the corpses.

## 7. Warmth

The server works out each body's wet, wind, fire, effort and roof from its
pose, the run's weather, the water and snow grid, the fires and the hall's
roofs, all already in the stores, and what it wears. Pages stop sending
`warm` lines. Effort comes from the body's recent movement in `poses`.

## 8. Blows checked where the target was

A page's round trip is already measured (`dm-ping`/`dm-pong`). When a blow
arrives, the server reads the target's pose from `poses` at the time the
attacker saw it (the attacker's delay, at most 250 ms) and checks the blow's
path there. The duel, one page and one server, has no delay and is unchanged.
A blow that misses where the target was is refused, as a blow that misses
today is.

## 9. Performance gates

Every slice is measured before and after on the benchmark from the
performance pass (the hall, six fighters, 50 corpses, night snow), and must
not make it worse:

- **Hit registering** (slice 3): the time from a blow's line arriving to its
  result going out must not rise beyond the noise; the rewind is a read of an
  in-memory view inside the strike's transaction (guess: microseconds). If it
  can't meet that, the slice is not merged.
- **Moves:** no added delay in passing moves on (they are relayed before they
  are committed).
- **Server CPU and the store's writer time** per minute: not worse beyond the
  noise.

## 10. Slices

1. **The motion store.** The in-memory database, `poses`, `latest` and the
   commit thread; moves written to it. No rule changes yet: the server
   mirrors what it already receives. Measured: CPU and relay delay.
2. **Falls and the moat by the server.**
3. **Blows checked where the target was.** With its gate.
4. **Warmth by the server.**
5. **The match in the durable store.** Deaths, seats, timing and the views;
   the scoreboard and kill feed read them; a restart carries the match on.
   Format bump.
6. **Spawn heat** in the motion store, read by spawning.

## 11. Fold3 findings for the owner

From the performance pass, to report, not to change (`.reference/fold3` and
the bog crate are not modified):

- One writer at a time: a slow write holds up every page.
- No range delete: a death once deleted about 6,700 voxel rows one by one.
- Reading a view in the middle of a transaction splits the graph's work into
  smaller passes; in slice 4 that took a death from about 440 ms to 5 ms.
  Worth knowing, and perhaps worth documenting in Fold3.
- A body's voxels can't be handed to a new key as a range, so a dead body's
  voxels are copied to its corpse and resent to every page (about 130 KB).

## 12. Not in this design

The bodies' parting (solid bodies) stays on the page for its feel, with the
server's shoves as now. Interest management (sending moves only to players
nearby) is not needed for six players. A kill-cam replay from a longer pose
history (Blocks had one) is a possible later addition, not built here.

## 13. As built

### As built (slice 1)

The motion store. No rule reads it yet; no line, frame, knob or format
change.

- **The store** (`game/src/motion.rs`): a Fold3 `Motion` schema opened with
  `Motion::memory()`, one per durable store (`motion::of(&db)`, kept while
  the durable store is open, as `feeds` keeps its hubs). Tables: `poses`
  `(body, server ms) -> Moved` and the view `latest` (body -> its newest
  `(ms, Moved)`, a `max` over each body's rows). `Moved` is feet (mm),
  yaw, pitch, roll (mrad), lift (mm), velocity (mm/s), posture, poise
  flags and grip, and `from` (a move or a stance line).
- **What goes in** is only what the server already takes: a match page's
  `dm-at` once `Match::report` kept it (the bots' helper's too), a `stance`
  line once `bodies::set_stance` kept it (the duel's player, clone and
  extras, and the match's pages), a `poise` line (its flags ride on the
  body's next rows; with no new pose, the newest row is rewritten). The
  velocity is worked out from the body's pose before (within 500 ms;
  else 0): the server is told none. **Guess:** no airborne flag, since no
  line says one; the full joint angles are not kept (slice 3 can add them;
  the store is in memory, so that is no format bump).
- **The thread.** The socket's thread hands each over with a channel send
  after the move is already what the next poses frame relays; the store's
  thread (`motion`) takes everything waiting into one transaction (up to
  4096): each new row upserted and that body's rows older than its newest
  minus 500 ms (`WINDOW_MS`) removed in the same commit (Blocks' window).
  A pose older than the body's newest is left out. A still body keeps its
  last pose.
- **For later slices:** `Store::latest(body)`, `Store::at(body, t)` (the
  pose at a past server time: straight between the two either side, yaw
  the short way round, flags the nearer one's; held at the ends), also
  `poses(body)`, `everyone()`, `sync()` (wait for the commit, for tests),
  `db()`; `motion::at_time(&poses, t)` for a list in hand.
- **A measuring aid** (`game/src/benchstat.rs`, off unless
  `CLASH_STATS=1`): every 10 s the relay delay (a move line's arrival to
  the poses frame that carries it going out) and the time a `dm-at` line
  takes to handle; with the store, its commits, poses, writer time, rows
  and memory. Off it costs a flag load.
- **Tests:** `motion::tests` (the window slides and `latest` follows, with
  velocity; a still body keeps its pose and a late one is left out; a past
  pose between two; stance and poise flags; one store per durable store; a
  minute of six bodies at 30 a second stays 96 rows and 18.8 KB of
  memtable throughout); `server.rs`'s
  `the_motion_store_mirrors_kept_stances` (the duel's clone and player
  through the socket; a refused stance puts nothing there).
- **Wire unchanged.** Same script, before and after builds (six scripted
  match pages, `scratchpad/rad1/pages.mjs`: each joins, sends a `dm-at`
  every 100 ms for 12 s, a `stance` and `poise` every 2 s, one jump that is
  pulled back; bots off): per page, its replies (`dm-back`, errors), the
  roster lines, and every body's poses in the kind 7 frames (report time
  masked, a pose repeated beat after beat counted once) are byte-identical:
  48 of 48 sequences, about 120 poses each, in two before/after pairs (and
  before against before). The rest of what a page is sent differs between
  any two runs, before against before too (the weather and spawns are
  drawn, the frames carry times), and is not built from anything this
  slice touches.
- **Measured.** The machine was shared and heavily loaded (load average
  66 to 170), so CPU is mostly noise. Scripted match, six pages at 30
  moves a second (about 150 taken a second), release, server CPU by `ps`
  over 40 s: before 1.38, 2.05, 0.74 s; after 2.35, 0.89, 0.80 s.
  Relay delay p50/p95 per 10 s: before 15.8-17.5 / 31.6-33.6 ms, after
  15.9-18.4 / 31.9-33.5 ms (the 33 ms beat). A `dm-at` line's handling
  p50: before 22-32 µs, after 28-44 µs (the channel send; under 0.1 % of
  the beat). The store's writer: about 35 µs a commit, two poses a
  commit, 21-29 ms of writer time each 10 s (0.2-0.3 % of a core); 75
  rows, 14.7-15 KB of memtable, steady. The benchmark case (DM_AIDS=1,
  the page and five bots, 50 corpses, night snow; one pair, the pane
  hidden): server CPU 4.0 % before, 2.5 % after; relay p50 13-25 ms both;
  the bots, starved by the load, sent about 10 moves a second.
- **Left:** a body laid down or made anew keeps its rows (at most six ids
  a store; the next pose's velocity is a jump); server-made places
  (respawn, `dm-back`) are not written; nothing reads the store yet.

### As built (slice 5)

The match in the durable store. Format 99, schema 28. No knob, no line, no
client change.

- **Tables** (in every arena's schema; only the match's store has rows):
  `dm_match` (key 0: `clock_ms`, the poses frame's clock origin, kept across
  restarts so the pages' times only go forward; `began_ms`; `ending_ms`),
  `dm_seats` (body -> who, name, build, form, kit, bot number, life began,
  dead at, due back), `dm_players` (who -> name: a scoreboard row each, seated
  or gone), `dm_deaths` ((when the referee saw it, body) -> who, name,
  killer's who and body, weapon, cause, last harm, death time, the pose it
  lay in, life length, growth, whether it counts, its kill-feed line).
  Named `dm_*` because `deaths` is already the body's killing blow.
- **Views** (as Blocks' `kills`/`died`/`frags`): `dm_kills` and `dm_died`
  (counts by who), `dm_lives` (best life and growth by who), `dm_board`
  (an `OrderedView`: every player by kills, 0 for none). The kill log is
  the `dm_deaths` table read newest first (its key is time), not a view.
- **dm.rs.** `Inner` lost `scores`, `began_ms`, `ending`, `log`. The slots
  stay as the in-memory side of `dm_seats` (sockets, poses, round trip,
  shoves); every change of a seat writes its row in the transaction that
  makes the body (`lay_and_seat`), lays it down or takes it away. The
  referee reads `dm_match` and the scores each beat (about 3 µs) and writes
  a death's row and its seat's row in one transaction the beat after the
  death. **Not in the death's own transaction**: deaths are written in four
  places (strike, blood, organs, respawn), and the last harm can be pushed
  after the death row in the same transaction; the referee's read sees
  both. A restart between the two is caught on the next beat (the seat
  still says alive, the body has a death row). The scoreboard (`I`, the
  match's end) and `dm-board`/`dm-log` read the views; `greet` sends the
  last 8 deaths and the end line from the store. At a match's end the
  `dm_deaths` and `dm_players` rows are cleared in the reset's transaction
  (`fresh_in`), with the corpses.
- **A restart** (`Match::open` finds a `dm_match` row): the arena is not
  reset; clock, scores and kill feed carry on; each human seat waits
  `FIRST_SOCKET` (30 s) for its page, whose socket reconnects by itself
  (every second) and plays its body again; a dead one respawns when due,
  its corpse laid in the pose stored with its death. Checked live: a page
  and five bots, two deaths, the server killed and started: the same board
  (kills, deaths, lives, names), the clock 6:02 left (not 10:00), the page
  back on body 1, the poses frame's time going on (170 s, not 0).
- **What breaks at a restart:** the bots are taken away (a living one whole,
  a dead one laid down) and new ones come, because the helper process is new
  and their places were only in memory; their tallies carry on by name
  (`bot1`..), but a bot's life still running at the restart is not counted
  as its longest. A human page that never reconnects is laid down where its
  stance row says (its spawn), not where it stood, since poses are not
  stored (slice 1's motion store is in memory). A death line older than
  8 s is not resent, as before.
- **Same input, old against new:** `dm::tests::scripted_match` (ignored;
  two pages, a blow kill, a shove-to-fall credit, a drowning, the kill goal
  ending the match, the fresh arena, every frame both pages were sent and
  what a page coming is told) printed the same text on origin/main and on
  this branch (clock values masked). Kept tests:
  `a_restart_carries_the_match_on` (reopen the store: same row, board, kill
  feed, roster; each page's socket finds its body; the dead one is not
  counted again and is laid where it died), and `referee_times` (ignored).
- **Measured.** In-process, release, 50 corpses (`referee_times`, median):
  a quiet beat 0.002 ms before, 0.003 after; a beat sending the board
  0.003 / 0.005; a beat that sees a death 0.014 / 0.11 ms (the new
  transaction: writer time about 0.1 ms per death). Live (DM_AIDS=1, a page
  and five bots, 50 corpses, night heavy snow, 90 s, the machine shared,
  load 150-180): server CPU 3.3 % before, 3.0 % after; no deaths fell in
  either window.
- **For slice 6:** `recent` (spawn danger) is untouched in memory.

### As built (slice 4)

The server judges warmth. Pages no longer send `warm` lines in play; the
page's old rules are ported to `game/src/warmth.rs` and serve every body.
No knob, no format change.

- **The tick** (`warmth::tick`, run by a `Warm` feed in `feeds.rs`, one
  thread a store, every 500 ms while a page is on it): for each body with a
  pose in the motion store (`everyone`, `poses`), its wet, wind, fire,
  effort and roof are worked out, then `cold::warm` moves its chill on in
  one transaction, as a page's line did; the `warmth` frame goes to each
  page whose last one differs. A store with no run's weather drawn judges
  nothing.
- **The rules, from where they live on the server:** the weather
  (`RunWeather`: rain, snow, wind, gust, hour) and the grid (water,
  `Grid::snow_at`, new, mirroring grid.js `snowAt`; basins by
  `water::level_at`); the sky map at 0.25 m from the place's blocks
  (sky.js, roof = covered above the chest); rain and snow soaks (rain.js,
  coldFrame's snow soak at the head, a fire's drying); the wind (gale.js:
  gusts, bearing, the lee, kept by the roof); the lights (firelight.js:
  burning blocks joined within 1.2 m, lit and hot items held, racked,
  dropped or stuck, bodies aflame, oil flames, the lamps by the sun's
  height); effort (cold.js `effort`, eased over 6 s) from the body's poses
  since the last tick: a swing or dash (the poise flags), swimming, running
  (faster than a walk over 300 ms), guarding, else its speed. Down (caps:
  not conscious or not standing) lowers the head and chest as the page did.
  Unit tests pin each against the JS's own numbers (`warmth::tests`).
- **Lines:** `at (<body> <x> <y> <z> <yaw>)+` (mm, mrad; the duel's page, 5
  a second, the bodies it plays, into the motion store; refused in the
  match, whose pages already send `dm-at`). **Frames:** `warmcheck` (one
  line a body: the page's five facts, then the server's five).
- **Check mode:** `?warmcheck` (or `duelWarmCheck(true)`) makes the page
  send its old `warm` line; the server answers `warmcheck` and applies
  nothing (`warmth::check` works the facts out now and keeps nothing).
  `DM_WARMCHECK=1` does the same for the bots' host, whose rows go to the
  server's log (`bots: warmcheck <t> {json}`, with the page's own read of
  what the body did).
- **For later slices:** `warmth::tick(db, now)`, `warmth::check`,
  `warmth::last(db, body)` (a body's last facts), the pure rules
  (`sky_top`, `wind_now`, `wind_keep`, `heat`, `wet`, `effort_want`,
  `lamp_share`), `benchstat::warmed` (with `CLASH_STATS=1`, the stats line
  adds the ticks' work and write times).
- **Compared** (deathmatch, the page and five bots, check mode, all
  rows; tolerances wet 50, wind 100, fire 100, effort 100 per mille, roof
  exact). A night blizzard, 1,000 rows: wet 93 %, wind 98 %, fire 99 %,
  roof 98 % within; chill over 1.8 min at 0 °C by the page's facts against
  the server's, per bot: 17.2/17.9, 0/0, 150.5/149.6, 150.6/158.6,
  8.9/13.7 pm. A run through clear day, clear night (lamps), rain,
  blizzard and wind, 2,700 rows, the 8 s after each change and bodies the
  page had stopped updating left out: wind 95 %, fire 99 %, roof 99.6 %,
  effort 88 %. The player (in a roofed spawn room, 170 rows): equal but for
  the wind's easing after a change. In the duel's ring (`?warmcheck`, a
  blizzard): the clone's effort and wind within 5.
- **The differences, each explained:**
  - **Rain wets the bots now.** The page soaked only the player and the
    clone in rain; the server soaks every body by the same rule (the 1:1
    rule). In the run above this is nearly all the wet difference and most
    of the chill difference (with the page's wet put back, chill agrees
    within 2-20 pm for four of five bots).
  - **No easing of the weather.** The page eased the rain, snow and wind
    shares over about 3 s; the server takes the run's weather at once, so
    for a few seconds after a change the two differ.
  - **Effort is read from movement.** The page knew intent (the run key,
    the swing's stage); the server sees poses: a swing counts until 400 ms
    after its flag (**guess**, for the recovery the page counted), running
    is faster than 0.35 of 8 m/s (the page used each bot's burdened walk).
    Running rows differ most (mean -105, p95 560); over a run effort
    moves chill by under 10 pm.
  - **A held light's tip** is a guess (hand 0.3 m out, 1.05 m up; the tip
    0.6 m out, 0.75 m up): the server draws no hand. Fire within 100 for
    96 % of the rows near one.
  - Open mechanism doors are not in the server's sky map; the moments the
    two read differ by up to 500 ms and gusts change fast.
- **Measured** (the benchmark: DM_AIDS=1, the page and five bots, 50
  corpses, night heavy snow; release, port 8100, the same machine one after
  the other, load average 10-40): server CPU 5.1 % before, 3.0 % after
  (noise at this load); the store's writer 31-34 µs a commit after (47-59
  before, noise); relay p50 19-20 ms both; a `dm-at`'s handling p50 25-27
  µs after (60 µs before). The warmth tick: work p50 360 µs, write p50
  520 µs, about 1.9 ms a second (0.2 % of a core) for six bodies. The
  page's script time saved: the facts' working out cost the bots' host
  about 74 µs a line (400 lines, 29.6 ms; five bots), the player's page
  about 27 µs, two lines a second each.
- **Left:** the page still works out its soaks every frame for its own
  looks (breath, steam); the check's `doing` note is check-mode only; a respawned body keeps its soaks and effort (as its
  motion rows). What a body wears was already the server's (`cold::warm`'s
  keep: cloth, mail, plate), unchanged.

### As built (slice 2)

The server judges every fall from the poses it is sent and the place.

- **The judge** (`game/src/falls.rs`). Each pose the server keeps (a match
  page's and the bots' `dm-at`, the duel's new `at` line) goes through
  `falls::moved` before the motion store. The body's footing comes first
  (`falls::footing`). The place's highest top under its hull box counts
  (`place::Built::ground_under`, new: the judge's 5-point `landing_y` missed
  the moat's spikes), then the water's level (ice is the level), then a
  mechanism's block posed now. Only off the place's heights is the store
  read. Then the page's tracker rule runs (`falls::step`, `Fall.step`'s): take-off, the
  top, and a landing more than `move.STEP` below the top. That landing is
  struck by today's `fall::land` (the drop, legs, water, ice, spikes).
  Feet first when the body left standing and no shove of the server's sent
  it off. A body limp or rolling when it left the ground counts as on the
  ground: its ragdoll lands it, and the page's own `fall` impact line for
  ragdolls and pieces is kept and still trusted. A body that left on its
  feet and went limp in the air is still landed here. Its page may play
  the landing's blow, and send the limp stance, before the pose that
  lands it.
- **Slice 1's gaps closed** (`motion.rs`, additive). `Moved::air` and
  `Moved::top_mm` record whether the feet are in the air and the top of the fall.
  `Store::seen` (air and pose in one hand-over), `Store::air`. `Store::put`
  writes a pose the server made (`FROM_SERVER`; velocity 0): `dm-back`,
  respawns, a body made anew. `Store::forget` clears a body remade on the
  same id. `dm.rs` `anew` and `session::placed_anew` forget and put
  (join, sweep, respawn, bots added or dropped, Reset, Spawn, a fighter or
  corpse). Velocity is still derived from the pose before.
- **Lines.** New `at <body> <pose>` (the duel page: the player and each
  clone it drives, every 33 ms; rate `AT_PER_SECOND` 45, the position held
  like `stance`'s). The page no longer sends `fall` for a walking body.
  Rebased on slice 4: its own duel `at (<body> x y z yaw)+` line (12 a
  second, `ClientMsg::At`) is gone; the duel page sends this one position
  line, and warmth reads the same motion rows it writes.
  New `fallcheck <the old fall words>`, sent only with `fall.check` on.
  It is judged without a write, set beside the server's landing within
  `PAIR_MS` (1.5 s), and printed: `fall check: body N same|DIFFERENT|page
  only|server only …`. No frame or format change.
- **Knobs** (636 → 639): `fall.air_mm` 60 (feet this close are on
  something), `fall.push_ms` 400 (a shove this recent sent it off its
  feet), `fall.check` 0 (the comparison). The check is kept, off, as an
  owner's aid; it can be dropped with the `fallcheck` line.
- **Proof.** Tests (`falls::tests`) walk a body the way Move walks it at 60 Hz
  and sample it at 30 Hz for the server: the keep's wall, the bridge deck, the
  ditch's spikes, the undercroft pit, a jump, a flooded ditch, the hall's
  moat. The server sees the same falls. The ring's terraces are no fall.
  The differences are explained. A landing is found a sample later or
  earlier, up to 67 mm at a run. On spikes that changes which spikes lie
  under the body. The judge's 5-point `landing_y` then finds a spike's top
  or the floor: moat drop 6.2 vs 8.0 m, spikes 4 vs 6. `server.rs`
  `the_server_judges_a_fall_from_the_at_lines` covers the socket path.
- **In play** (`fall.check` on). Duel ring: no terrace counted; a 1.15 m
  jump-down matched within 9 mm. Match (page and five bots): 13 of 18
  landings the same. A bot's high fall was found 2 m lower on the server
  (its `dm-at` came every ~200 ms from a starved helper). A spawn's drop
  in from 4 m is a fall for the page (730-795 units) but not for the
  server, which puts the body where it spawns. The moat with spikes:
  drop 6.2 m both, spikes 9 vs 15, landing 243 mm apart (the page was
  hidden at 2.5 frames a second, so a pose came every 600 ms).
- **Measured** (the benchmark case, alternating before/after, heavy
  machine load). Server CPU before 3.4, 4.1, 4.7 %; after 5.1, 4.6, 3.5 %.
  Handle p50 19-31 µs before, 21-28 µs after; p95 41-59 µs before, 52-69 µs
  after. Writer 13-16 ms per 10 s at 32-36 µs a commit, both. Relay p50
  18-22 ms, both. A footing costs about 0.4 µs a pose. One early after run showed a
  1.4 ms p95; it did not come back once the air and pose went to the writer
  as one job.
- **For later slices:** `falls::of(&db)` (`Falls::in_air`, `posture`,
  `shoved`, `forget`), `falls::footing`, `falls::moved`, the motion rows'
  `air`/`top_mm`, `Store::put`/`forget`/`seen`, `session::placed_anew`.
- **Left.** The judge's 5-point `landing_y` and the flooded ditch's spikes
  striking a body floating over them. A body sunk among the spikes (the
  page stands it below their tops) reads as in the air until it climbs out.
  Ragdolls and pieces still land by the page's line (their physics is the
  page's). The spawn drop no longer hurts (**guess:** intended; the
  owner's word wanted).

### As built (slice 3)

Blows checked where the target was, from the motion store. Deathmatch
only; the duel never calls the check. No line, frame or format change.

- **Where.** The match's existing check (`dm::Match::check_blow`, run on
  the socket's thread when a strike, live, flail or shot
  line is parsed, before the place holds and before the strike's one
  transaction). The transaction is untouched; the check only reads.
- **The rule.** The attacker's page draws the others `dm.interp_ms` (100)
  behind the newest it has (`Dm.at`, by report time), which came a trip
  down, and its blow came a trip up: so its view is the line's arrival
  less `dm.interp_ms` and its round trip (`dm-ping`/`dm-pong`), the round
  trip counted up to `dm.lag_ms` (250; unmeasured, 250). Each posed target
  with a seat (not the attacker itself) must have passed within
  `dm.blow_slack_mm` (500) of the feet the line names, along its path in
  the motion store (`Store::poses`, straight between poses as
  `motion::at_time` draws them) from `dm.band_ms` (100) before that view,
  never more than `dm.rewind_ms` (450) back, until now. **Until now**, not
  until the view: the bots' helper sees the bots it plays itself without
  delay, so one rule serves every page and every bot. A body with no rows
  is not refused (as before). Refused: `body N was not there`, as before.
- **What changed from before.** The old check looked through the match's
  in-memory places (`Slot::seen`, sample points only) with 1.5 m slack
  (`dm.slack_mm`, still the moves' slack) from interp + round trip (at most
  450 ms) ago. Now: the motion store, the path between poses, 0.5 m, the
  round trip capped at 250 ms. `dm::was_near` became `dm::passed_near`.
- **Knobs** (639 → 642): `dm.lag_ms` 250, `dm.band_ms` 100,
  `dm.blow_slack_mm` 500. **Guess:** feet only. The motion store keeps no
  joint angles, and the check needs none: reach is where the feet were.
  A line's claimed limbs and facing are still the page's (left).
- **Measuring aid.** With `CLASH_STATS=1` the stats line adds
  `blow check n= p50= p95= max=` (`benchstat::blow`).
- **Proof.** `dm::tests::a_blow_is_checked_where_the_target_was_when_the_attacker_saw_it`
  (a body running 10 m/s; at 0, 80 and 200 ms: where the attacker saw it,
  90 ms either side, and where it is now are taken; where it had left
  250 ms before the view, or 0.8 m beside its path, refused; one gone
  target refuses the blow; a page 600 ms behind is not waited for).
  Scripted match over the socket (`scratchpad/rad3/strikes.mjs`: six pages,
  no bots; the striker's lines and frames each delayed half the added
  latency; it draws the target as `Dm.at` does; the target stands, sways
  ±1.5 m, dashes 4 m; `live` blows). Before and after, at 0, 80, 200 and
  400 ms added: every blow where the striker saw the target taken (15 of
  15 each); every blow naming where the target was 800 ms before and more
  than 0.6 m from anywhere it has been since the view refused (6 of 6;
  3 of 3 at 400 ms), the near ones taken (7 of 7). A blow 1 m beside where
  the striker saw it: taken by main (14 of 14), refused now (14 of 14).
  At 400 ms the after binary refused one more "near" blow (the cap).
  **Same outcomes at 0 latency:** one store made by main, copied four
  times; main and this branch each ran the same 29 fixed blows twice: all
  four reply sequences the same byte for byte but the `lived` reply's
  first number (the strike row's id, which differs main against main).
  Spawns, weather and strike rolls are drawn from the clock, so separate
  stores cannot be compared.
- **Measured** (release, port 8097, load 5-8). Strike line to reply, at the
  page (localhost, 552 blows a run, 442 taken, 110 refused by the line's
  parse in both; three alternating pairs):
  p50 before 4.39 / 5.45 / 4.13 ms, after 4.51 / 5.23 / 5.34 ms; p95 before
  8.32 / 9.38 / 7.88, after 8.35 / 9.57 / 9.06 (the runs' own spread). The
  check itself on the server: p50 11-12 µs, p95 15-56 µs (in process,
  six bodies, two targets: p50 1.6 µs, `dm::tests::blow_check_times`,
  ignored). Server CPU over the 43 s runs:
  before 6.7, 4.4, 8.5 s; after 6.1, 4.7, 4.4 s. The store's writer 75-106
  µs a commit both (two poses a commit). The benchmark (DM_AIDS=1, the page
  and five bots, 50 corpses, night heavy snow, 90 s): server CPU 2.7 %
  before, 2.6 % after; relay p50 19-22 ms both; a `dm-at`'s handling p50
  18-26 µs both; writer 29-30 µs a commit both; the bots' blows refused
  as "not there": 0 before, 0 after (about 130 checked). Moves are not
  touched (the check is on blow lines only).
- **Left:** joint angles and facing are not checked; a ragdoll piece
  (`R`/folded targets) is not checked, as before; the window is the motion
  store's 500 ms, so `dm.lag_ms` plus interp and band cannot usefully pass
  about 400 ms.
