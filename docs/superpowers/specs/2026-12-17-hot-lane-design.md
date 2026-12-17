# The hot lane: a deathmatch that answers at once

Written 2026-12-17. The owner chose the direction the same day ("I'm up for
as large a change as is necessary to make this game feel as snappy as
Counter-Strike: Source or Quake. The server loop rewrite seems like the way
to go"). The slices below are a proposal; slice 1 is built.

## 1. What was asked

On the live site Deathmatch and Shellshock "feel very choppy, slow, and
attacks and actions don't seem to instantly register": a shot's effect shows
3 to 5 seconds later, or never. The owner wants a fast arena shooter's feel
with the game's physical model kept: no health, bodies of voxels, blood,
real projectiles.

## 2. What was found

Measured locally (release build, Shellshock, one standing player and five
native bots) with `tools/netprobe.mjs` and the server's `CLASH_STATS=1`.

- **The server has no slack.** With the whole machine: the others' poses at
  20.6 a second, gaps of 65 ms at most, a shot's line looked at in under a
  millisecond. Held to a quarter of a core (`tools/netprobe-starved.sh`):
  poses at 6 to 8.5 a second with gaps up to 1.2 s; a shot's line waited up
  to 2.3 s before it was looked at and its transaction took 0.4 to 1.2 s.
  That is the 3 to 5 seconds. A shot that waited that long is then refused
  ("was not there": the blow check looks back 450 ms at most), which is the
  shot that does nothing.
- **Nothing a page sends is costly by itself.** By kind, on the whole
  machine: a `shot` 11 ms (its transaction), a `fire` 0.4 ms, `meets` and
  `land` 0.1 ms; all of a match's lines together about 2 % of a core. The
  lines wait because other work has the processor and the store's writer.
- **The match's thread held the match while it wrote.** One thread sent the
  poses (60 a second) and ran the referee, and the referee made a respawned
  body with the match's lock held: 15 to 22 ms on a fresh store, 75 to 110
  ms on one a few matches old (about three times that on the live box, by
  the earlier measurements). Through each, no pose was taken or sent and no
  blow was checked. A new match's reset held it 5 to 6 seconds on the aged
  store.
- **Work no player is waiting for.** The `float` frame (how a body floats)
  read every worn item voxel by voxel at each commit to `items`, which a
  firefight writes at every shot, hole and landing: 11 % of a core. The
  bots 9 to 12 %. The weather grid 1 to 5 % on a fresh store, more as
  liquids gather (21 % seen once on an aged store).
- **The live image is behind main.** It runs `duel:3fac4b0` (#86), from
  before the native Shellshock bots (#87): there the bots are still the
  node helper, 75 to 110 ms of CPU a 50 ms frame on the medium box (the
  Rust core design's figure). The box is `medium`: 2 vCPUs, 8 GB.
- **Tried and not kept:** lowering the priority of the weather, fire and
  warmth threads and the bots. No difference under a quota; on a core shared
  with busy neighbours the bots ran slower and the worst stalls grew past
  800 ms (a low thread holding a lock a high one wants).
- **Not measured:** the live box (this session's network passes no
  WebSocket). `node tools/netprobe.mjs https://clash-49axq.bog.run guns 30`
  from the owner's machine says it.

## 3. The owner's answers

- The size of the change: as large as it takes.
- The budget's order. First: bodies, attacks, input, healing, and what
  attacks do to bodies and the place (destruction, blood and gibs, ragdolls):
  "in a game without HP, they are the closest thing we have towards
  real-time signaling of other player or enemy state". Second, a distant
  one: weather seen (rain, snow, fog over the view and the aim, snow lying,
  pools, blood in them); it need not be simulated exactly. Third, more
  distant: what is not seen (cold, heat): may run much more coarsely.
- Projectiles and every weapon stay physical. No hitscan.
- The transport: not known. `flowercomputers/bogkit` is the data runtime and
  says nothing of the hosting's network; the design assumes one HTTP port
  behind the router (WebSocket) and keeps the hot lane's messages apart
  from their carrier, so datagrams can replace it if the host offers them.

## 4. The shape

**(call) The firing page keeps flying and judging its own rounds.** Earlier
in this work the proposal was for the server to fly every round. On
reflection that is the wrong trade here: a round with travel time, judged on
the server, lands where the server's world says and not where the shooter
saw it, and the shooter's page must then be corrected. What the page does
now (fly it, judge it against the bodies as drawn, send the hit; the server
checks the target was there when the shooter saw it, `check_blow`) is the
"favour the shooter" rule that fast shooters use, and it keeps the round
physical. The server flies only the rounds of the bots it plays itself.
What changes is everything after the line arrives.

1. **A hot lane on the server**: the match's fast state (poses, who fired
   what, which hit was accepted) kept in memory and passed on at a fixed
   beat by a thread that never waits on the store, its writer or the
   referee. A line of the hot lane is answered in the beat it arrives.
2. **A hit is told before it is written.** When a blow or a shot passes its
   check, every page is told at once (who, with what, where, which way), and
   shows it: blood, the flinch, the sound, on the victim's and the
   spectators' pages as on the striker's. The damage (the voxels, the
   wounds, the capabilities, a death) follows from its transaction as now.
3. **One writer's queue, in the budget's order.** Blows and what bodies do
   first; then what marks the place (paint, holes, snow), gathered into one
   transaction a beat and left out when the queue is long; then what is not
   seen.
4. **Background work on a budget**, in the owner's order: frames no page
   needs at once are read at a pace (slice 1: `float`); the weather steps in
   the time left and falls back to coarser steps; warmth and heat run a few
   times a second at most.
5. **A body as its template and its changes** (the performance pass's slice
   7, not built): a spawn and a death a handful of rows in place of several
   thousand, so a respawn no longer holds the store's writer 50 to 110 ms
   and a new match's reset not seconds.
6. **The bots inside the match**, not on a socket of it (the Rust core's
   slice 6 goes on to this): no loopback, no text, no second copy of the
   world; their rounds flown by the hot lane.
7. **Two sockets a page**: one for the hot lane (small binary messages),
   one for everything large (a body's voxels, the grid, a page's first
   load), so a long frame never stands in front of a pose.
8. **A net graph on the page** (a key): round trip, poses a second and
   their lateness, the delay the others are drawn at, a blow's time to its
   hit and to its damage, the server's beat. What the owner reads on the
   live site in place of a guess.

## 5. Slices

1. **The match no longer waits on its own writes** (built, below).
2. The net graph, and the server's beat and queue sizes sent to it.
3. A hit told before it is written (`dm-hit`), shown by every page.
4. The writer's queue in the budget's order; marks on the place batched
   and shed.
5. A body as its template and its changes.
6. The bots inside the match; the hot lane flies their rounds.
7. The hot socket and its binary messages.
8. The weather's budget.

Each: measured with `tools/netprobe.mjs` before and after, whole machine and
starved; played; merged and deployed on the owner's word.

## 6. As built (slice 1)

No rule, no knob, nothing on the wire changed.

- **The relay has its own thread** (`dm::Match::keep`): the poses and the
  pings go out on their 16 ms beat whatever the referee is at. The referee
  (the leavers, deaths, respawns, the bots' seats) keeps its 33 ms beat on
  another.
- **A respawn is written with the match not held** (`Match::respawn`, in
  three parts: what the body is to be, read held; its corpse laid and its
  new body written not held; the slot and the pages told, held again). Only
  the referee's thread respawns, so no body is made twice; a pose its old
  page reports meanwhile is cleared with the slot's as before.
- **A new match's reset the same** (`Match::fresh`); no page joins while it
  is written (`resetting`: `/dm/join` answers `dm wait: a new match is
  starting`, and the page asks again as it does for a full match).
- **The `float` frame is read twice a second at most**
  (`feeds::Feed::run_paced`, `FLOAT_PACE` 500 ms): the commits that come
  meanwhile are taken together.
- **Measuring** (`CLASH_STATS=1`): `lines:` every ten seconds, each kind of
  line's wait and turn; `stats: the match's beat took …` for a referee's
  beat over 20 ms; `stats: respawn … written in … ms`. `tools/netprobe.mjs`
  and `tools/netprobe-starved.sh`.
- **Measured** (this machine, release, the aged store): the match held
  through a respawn 74 to 109 ms before, not held after (the write itself
  43 to 63 ms, on the store's writer still); through a reset 5.6 s before,
  not held after. The `float` feed's thread 10.8 % of a core before, under
  1 % after. The probe's own figures (poses a second, their gaps, the echo)
  are the same before and after on this machine: a 50 to 100 ms hold is
  inside the gaps the bots' 50 ms frames already make here. On the live
  box the holds were about three times as long; not measured there.
- **Known and left:** a respawn and a reset still hold the store's writer
  for as long (slice 5), so a blow's transaction waits behind them; the
  reset's 5 seconds on an aged store. The server now says where they go
  (`dm: the reset written in … ms`, `dm: N bodies made in … ms`): 4.1 s in
  the reset's own transaction (`fresh_in`, the tables cleared) and 0.5 s to
  make one body straight after it, against 25 ms and under 1 ms on a fresh
  store.

## 7. The other branch (`perf/arena-latency`), and slice 1b

A second line of work ran beside this one (`docs/multiplayer-latency.md`,
its own report). It is merged into this branch, with main; the one
conflict was the `float` feed, which keeps both changes (its pace, from
here; its quiet over ammunition alone, from there).

**What it adds that this design did not have:**

- Automatic fire refused by the server's own clock on loopback (116 of 600
  Gatling rounds at 60 Hz, none after): a cause of "I shoot and nothing
  happens" that is not load at all. Found and mended there.
- The aim taken at the press, not the frame before (a flick's shot went
  where the eye was a frame ago).
- A socket's outbox in two classes, combat lines past queued bulk: the
  first half of section 4's hot lane, on one socket. Section 5's slice 7
  (a second socket) now waits on a measure of whether this is enough.
- Items told as changes, voxel frames packed for deflate: 99 % and 44 % of
  their bytes gone. Part of slice 5 (changes, not whole frames) done.
- Three bots by default, three seconds before a left seat is refilled.

**What it found and left**, in its own words the next thing to do: a
fourth player coming into a full room stalls everyone 0.8 to 1.9 s (its
box) while a bot is taken away under the match's lock. That is the same
family as slice 1 here (the match waiting on its own writes), in the three
places slice 1 had not reached. Slice 1b reaches them:

- A bot made, a bot taken away, a gone page's body laid down, a joining
  page's body made: each noted with the match held and written with it
  not held, its seat marked `busy` meanwhile so no other hand takes it
  ([`Match::chores`], the referee's thread; a join, its own thread). A
  reset waits for a join's write to end before it begins.
- A leaving bot's body unmade two items to a transaction, not all in one.
  In one, it held the store's one writer about 450 ms and every `fire` and
  `shot` waited behind it; in parts, the whole is 30 to 80 ms and no part
  over 22 ms. (The one large transaction cost several times the sum of
  its parts: worth remembering for the reset, section 6's known-and-left.)
- A bot told to leave "at its next death" no longer keeps a page waiting
  while another bot lies dead: whichever is ready first goes. Before, one
  run in five here ended with the fourth player never seated in 15 s.

**Measured** with the other branch's own probe
(`game/client/tools/join-combat.mjs --fourth`: three people fighting, a
fourth comes in during a 12-shot burst; server on one core, fresh store,
this machine):

| | wait reply | admitted | longest pose gap | slowest `fired` | slowest `shot` |
|---|---:|---:|---:|---:|---:|
| merged, before 1b (1 run) | 459 ms | 586 ms | 482 ms | 443 ms | 432 ms |
| writes not under the lock (3 runs) | 2–5 ms | 730–762 ms | 34–48 ms | 366–435 ms | 403–435 ms |
| and the body unmade in parts, the ready bot goes (4 runs) | 2–6 ms | 324–339 ms | 34–48 ms | 3–11 ms | 22–36 ms |

A third player (a free seat, two runs): admitted in 41 ms, slowest `shot`
34 and 42 ms. Not measured: an aged store, a small box, the live one.
