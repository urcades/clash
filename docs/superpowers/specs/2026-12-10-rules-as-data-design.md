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
