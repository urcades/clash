# Clash multiplayer latency research and handoff

**Scope** — Deathmatch and Shellshock · [`perf/arena-latency`](https://github.com/urcades/clash/tree/perf/arena-latency) · [Measured code `119e051`](https://github.com/urcades/clash/commit/119e05141a1f07e7072bedaaab1ac20a118e7519) · [Baseline `b26a7a0`](https://github.com/urcades/clash/commit/b26a7a0d599baa34c7913d715cebc82dc045882f)

**Start with roster changes.** When a third player joined during a rifle burst, the slowest damage reply in each of the original three local runs took **547–734 ms** with the default bot limit. Leaving room for that player reduced the range to **182–244 ms**. Even the faster runs had noticeable stalls. The first experiment to repeat is a three-bot cap applied **before** filling the arena, with six seats still available to humans.

Players on the [production deployment](https://clash-49axq.bog.run) reported choppy movement, apparently missing attacks and delays of 3–5 seconds. All measurements below came from disposable local matches. We reproduced long pauses during roster changes. We have **no production trace** tying those pauses to a particular reported shot. No deployment or production tuning change was made.

The design constraint is to keep the physical damage model. Armour can stop a round, an organ injury can immediately incapacitate someone, and blood loss can kill later. The player should perceive contact promptly even when survival remains uncertain.

[Architecture](#where-a-shot-spends-time) · [Implemented changes](#changes-on-this-branch) · [Measurements](#local-release-measurements) · [Next work](#recommended-order-of-work) · [Reproduction](#reproduce-locally) · [Production checks](#production-checks) · [References](#references)

## Where a shot spends time

Deathmatch and Shellshock have separate durable Fold3 arenas and match keepers. Within each arena, actions, bots, environmental simulation and roster management share the database writer. Deathmatch uses a Node bot helper. Shellshock normally uses the native Rust host. Both submit actions over local WebSockets through the same server handlers as humans.

| Stage | What happens | Where to look |
|---|---|---|
| Input and local flight | The shooter selects a loaded round, sends `fire` and starts recoil, sound, flash and projectile simulation. | [main.js](../game/client/main.js) · `gunInput`, `gunVolley`, `bowFly` |
| Authoritative discharge | The server checks weapon ownership, hand function, ammo and timing, commits the flight and replies `fired`. Other clients receive a tracer event. | [session.rs](../game/src/session.rs) · [gun.rs](../game/src/gun.rs) · `fire` |
| Local contact | The shooter tests the flight against the scene it saw, predicts contact and sends a separate `shot` with a sampled path and target pose. The shooter can send it before receiving `fired`. | [main.js](../game/client/main.js) · `bowShot`, `missileAwait`, `contactFelt` |
| Position check | The session timestamps incoming messages and keeps the newest pose per body under backlog while preserving action order. The server checks claimed placement against recent motion, arrival time, interpolation allowance, measured RTT and bounded rewind. This checks plausibility without replaying the entire world. | [session.rs](../game/src/session.rs) · `newest_poses` · [dm.rs](../game/src/dm.rs) · `check_blow` · [motion.rs](../game/src/motion.rs) |
| Damage and presentation | The server validates the round and path, resolves armour and tissue damage in a transaction and returns `shot`. Separate subscriptions carry voxel changes, wounds, capabilities, inventory and deaths. The browser reconciles effects and rebuilds affected meshes. | [strike.rs](../game/src/strike.rs) · `apply_shot` · [feeds.rs](../game/src/feeds.rs) · [hits.js](../game/client/hits.js) |

**Keep the clocks separate.** Trigger to `fired` measures discharge acknowledgment. Contact request to `shot` measures the authoritative reply after simulated travel. The two intervals can overlap. Adding them double-counts time. Neither measures when a player actually saw the effect. A slow browser can delay sending `shot` in the first place.

### Why a join can interrupt a fight

The keeper in [dm.rs](../game/src/dm.rs) aims to relay poses every 16 ms and runs housekeeping roughly every 33 ms. The match mutex protects roster and pose state. A session also takes it in `stale` before acting on a message.

1. A six-seat match with five bots and one human has no vacant seat. A second human entering `join_in` triggers `bots_in` while holding the mutex.
2. An idle bot can leave immediately. A fighting bot may stay until death. Removing a live bot runs [`fighters::unmake`](../game/src/fighters.rs), including the body's voxels and nested equipment, in a database write. Pose relay and action handlers can wait behind that work.
3. The joining client receives `dm wait` and [`Dm.boot`](../game/client/dm.js) waits **3,000 ms** before retrying. This timer applies to the joining player. It cannot by itself explain a three-second delay on an existing player's shot.
4. Death and respawn create similar pressure. `referee` processes all due respawns while holding the mutex. `lay_and_seat` performs separate writes to lay down the old body and construct the new fighter. Human clients reload on `dm-respawn`.

A second possible delay is the [WebSocket outbox](../crates/kit/src/ws.rs). Each connection has an unbounded FIFO. The writer drains available messages until the buffer reaches roughly 256 KiB, then writes it. It sends immediately if nothing else is queued. TCP_NODELAY is already enabled. A large earlier frame can delay a small reply. We have yet to measure queue age on production.

## Changes on this branch

The [first implementation](https://github.com/urcades/clash/compare/b26a7a0d599baa34c7913d715cebc82dc045882f...119e05141a1f07e7072bedaaab1ac20a118e7519) keeps the existing schema, physical injury rules and WebSocket transport.

- **Incremental ammunition.** BogKit's pinned Fold3 subscription API provides ordered before/after changes and snapshot epochs. A match client sends `arrows~` before `items` to opt in. The initial full `floor` establishes the baseline. Ammo-only commits transmit changed rows, with `-1 <id>` for a removal. Mixed changes, reconnects and explicit resyncs can replace the baseline. Each listener skips commits already covered by its snapshot. Legacy clients keep full floors. Both [browser](../game/client/net.js) and [native bot](../crates/bots/src/page/world.rs) clients consume updates.
- **Less work per round.** Rack changes check both sides of a move. Pure ammo changes skip held-equipment and armour-weight recomputation. The item feed wakes on moves, removing a possible 200 ms idle wait on voxel changes. Secondary subscriptions use a 16 ms timeout. Scheduling, writes and lock contention can still add delay.
- **Roster and motion.** While humans are seated, each bot adjustment adds or retires at most one bot. Pose validation reads four limits from a single snapshot. [Tuning](../game/src/tuning.rs) indexes immutable definitions while reading overrides from the transaction. The default adaptive interpolation floor fell from 70 to 40 ms with the same 100 ms default ceiling, jitter adjustment, short extrapolation and validation bounds. The client finds the second-largest delay in one pass.
- **Presentation.** The browser waits for the first inventory before drawing the match. [Rendering](../game/client/render.js) culls off-camera bodies, polls a WebGL fence without blocking and skips redundant pending draws while input and simulation continue. Sustained slow frames lower pixel ratio and shadow work. Quality recovers with sustained headroom. A refused trigger now identifies its round so unrelated pending shots survive.

**Still at the measured defaults** — five bots maximum, three-second join retry, all due respawns handled together, one outbound queue per connection. The following bot-limit comparisons used local overrides.

## Local release measurements

### Steady shooting and forced roster changes

Three local runs per build, 12 synthetic rifle contacts per run, one CPU for the server, fresh store each time. The probe set the bot limit to zero on connect. Warmup includes bot removal. Shooting started after both clients saw two players. Each comma-separated list follows run order within a build. The baseline is the original branch point, which predates later changes on `main`.

| Measure | Baseline `b26a7a0` | Branch `119e051` |
|---|---:|---:|
| Largest warmup pose gap per run, seconds | 2.82, 5.02, 6.68 | 1.12, 1.33, 2.50 |
| Pose gap p95 during play per run, ms | 35.5, 33.3, 33.2 | 37.7, 35.6, 32.1 |
| Trigger acknowledgment median per run, ms | 1.0, 0.8, 0.6 | 0.8, 0.8, 0.8 |
| Flying rounds observed in inventory | 0 of 36 | 36 of 36 |
| Decoded inventory bytes across all bursts | 320,718 | 36,991 |
| Contact reply median per run, ms | 10.7, 11.5, 12.7 | 13.9, 12.2, 11.0 |
| Worst contact reply per run, ms | 83.3, 42.5, 33.0 | 81.3, 67.9, 34.1 |

**The inventory feed used 88% fewer decoded bytes.** The branch showed a flying round in a median 0.8–0.9 ms per run. A full snapshot could miss a short flight entirely. Both builds acknowledged all 36 triggers and returned all 36 contact replies. The missing inventory states therefore cannot establish lost hits. Damage resolution showed no consistent speedup.

The warmup gap measures time between successive observed pose frames. It excludes time before the first frame and does not measure the total roster transition. A concurrent test run still saw a 3.44 s gap on the branch.

### Second human entering a match

One local run per cell, with the same three-second retry policy as the browser. Admission ends when the join request succeeds. First inventory ends when the new socket receives `floor`. Both start at the first join attempt. Pose gap is the maximum seen by the existing player over the observation window.

| Mode | Bot cap | Admission | First inventory | Existing player's largest pose gap |
|---|---:|---:|---:|---:|
| Shellshock | 5 | 3,607 ms | 3,835 ms | 609 ms |
| Shellshock | 4 | 30 ms | 291 ms | 82 ms |
| Deathmatch | 5 | 3,250 ms | 3,503 ms | 224 ms |
| Deathmatch | 4 | 85 ms | 305 ms | 149 ms |

With five bots, each first attempt returned `dm wait`. With four bots the first attempt succeeded. Most of the newcomer's improvement came from avoiding the retry.

### Third human joining during a Shellshock burst

Each row is one complete 12-shot run on the measured branch. With two humans already playing, a cap of five allowed four actual bots. A cap of three left one seat vacant. Times are milliseconds.

| Bot cap | Run | Third player admission | Worst pose gap | Worst trigger acknowledgment | Median contact reply | Worst contact reply |
|---|---:|---:|---:|---:|---:|---:|
| 5 | 1 | 3,801 | 756.7 | 740.2 | 171.4 | 734.0 |
| 5 | 2 | 3,665 | 626.8 | 601.4 | 153.4 | 579.9 |
| 5 | 3 | 3,589 | 553.8 | 521.0 | 35.4 | 547.4 |
| 3 | 1 | 40 | 56.6 | 155.8 | 25.3 | 211.5 |
| 3 | 2 | 212 | 231.4 | 197.5 | 19.3 | 182.0 |
| 3 | 3 | 251 | 260.5 | 242.5 | 32.8 | 244.2 |

One additional three-bot run ended with 10 accepted shots. A bot killed the shooter and the last two triggers were refused. It is excluded from the complete-burst comparison. In another run, only 10 of 12 flying states appeared in inventory despite 12 replies.

The cap changed both CPU demand and the need to evict a bot. Spawn positions, equipment and fights varied. The observation window for poses also included waiting for admission, so longer joins had more opportunity for a large gap. These samples justify a larger test. They cannot isolate the cost of the mutex, database writes or bot simulation individually.

### Other checks

- **Fixed network delay.** A local TCP proxy added 40 ms each way. Across 12 shots, median trigger acknowledgment was 81.1 ms and median contact reply was 92.2 ms, peaking at 105.9 ms. Reconstructed ammunition matched a fresh snapshot. Packet loss and jitter were outside this test.
- **Normal bot play.** A short Deathmatch pose check saw a 34.3 ms p95 gap. Shellshock saw 34.9 ms and returned all 12 contacts with a median of 12.7 ms and maximum of 66.6 ms. Concurrent test load pushed pose p95 to 84.9 and 96.3 ms respectively. No melee strike latency was measured.
- **Browser.** A software WebGL development check reached the first inventory and sent a rifle burst. Rendering still stalled. Hardware FPS, realistic aiming and the production network path remain unverified.

## Recommended order of work

These are proposals. The first six form the suggested next pass. Measure each change independently so a faster join does not hide a regression in sustained combat.

| Order | Work | Effort | First check |
|---|---|---|---|
| P0 · 1 | Cap bots at three and delay refills | Very small | Repeat joins during fire, then test a fourth human |
| P0 · 2 | Stagger simultaneous respawns | Small | Force two or more deaths in one interval |
| P0 · 3 | Trace actions, lock waits and outbound queues | Small | Explain the slowest shot in a recorded burst |
| P0 · 4 | Reconcile immediate feedback for every trigger | Small–medium | Fire into armour, miss, lose the weapon and receive a late reply |
| P1 · 5 | Prioritize combat traffic if queue age warrants it | Medium | Add one slow receiver during sustained fire and resync |
| P1 · 6 | Offer a multiplayer performance preset | Small | Compare frame times on the same GPU, map and camera path |
| P1 · 7 | Cache pristine fighter templates | Medium | Separate construction CPU time from transaction time |
| P2 · 8 | Reclaim retired bodies incrementally | Medium–large | Reuse a seat while delayed messages are still in flight |
| P3 · 9 | Evaluate a separate transport for poses | Large | Establish that transport ordering still dominates after queue fixes |

### Roster and simulation

- **Keep room for humans.** Try changing the default `dm.bots` in [tuning.rs](../game/src/tuning.rs) from `5000` to `3000` in the stored thousandths convention. Preserve six human seats and explicit overrides. Delay replacement bots briefly after a departure to absorb reconnects. Avoid retiring several live bots by changing a busy arena mid-fight. Measure the trade-off in solo match density. A fourth human can still require eviction.
- **Retry precisely.** In [dm.js](../game/client/dm.js), try a short bounded retry with backoff for `dm wait`. Keep a slower policy for a genuinely full arena or failed connection. Avoid retry storms when a fighting bot cannot yet leave.
- **Limit expensive work per pass.** Start with one due respawn per referee pass, oldest first. Preserve death credit, match resets and the intended respawn delay. A single long write can still stall the match. Time `drop_bot`, `lay_and_seat`, `make_dressed`, `sweep` and `fresh` individually before splitting transactions.
- **Cache only immutable inputs.** If construction dominates, cache pristine body and equipment layouts by build, form, kit, outfit and relevant rule version. Keep identity, randomization, wounds, blood, inventory and mutable voxel state independent per life.
- **Protect life boundaries.** Before moving cleanup outside the lock, reserve the seat and identify each life by generation. Exclude retired bodies from collision, targeting, scoring and replication immediately. Reject stale work against a replacement life. Reclaim rows in bounded transactions with restart recovery. Exercise disconnects and late projectiles during reuse. Measure both mutex hold time and writer contention since reducing one can leave the other unchanged.

### Combat feedback and observability

The browser already predicts local effects. The [`fired()` handler](../game/client/main.js) currently ignores successful discharge acknowledgments. `bowRefused` handles some errors quietly. `missilesSent` and `roundsShot` each retain only 16 entries. Check for evictions during slow bursts and multi-pellet shots. Sound reconciliation may wait up to 120 ms after the reply for voxel facts.

Use a bounded per-life action trace keyed by round or strike ID. Record local input, simulation step, send, `fired`, predicted contact, `shot` send, reply or refusal, first voxel delta and first displayed effect. Give refusals a correlation ID where one is missing. Count timeouts and discarded entries explicitly. Distinguish misses, armour stops, tissue damage and rejection. Preserve immediate recoil and sound, then correct speculative effects exactly once. The server remains authoritative over wounds, incapacitation and death.

Extend [benchstat.rs](../game/src/benchstat.rs), `?hitscheck` and `window.duelHits()` with an optional **proposed** `?netgraph` view. Show frame time, RTT, pose age, session wait, match lock wait and hold time, transaction time, pending bytes, oldest outbound message age, socket write duration, contact confirmation and refusals. Split human and bot traffic by mode. Use monotonic durations within each process and correlate by ID across peers. Avoid subtracting unsynchronized clocks.

### Delivery and graphics

If outbound age rises during stalls, try a scheduler in [ws.rs](../crates/kit/src/ws.rs) with the following rules.

| Traffic | Scheduling rule |
|---|---|
| Fire, strike and shot replies, refusals, deaths | Send at the earliest point consistent with prerequisites and per-life ordering. |
| Movement and orientation | Merge unsent poses by fighter and life. Pose frames can contain a subset of bodies, so discarding a whole older frame can lose another fighter's last pose. |
| Snapshots, meshes and cosmetic state | Budget bytes between urgent messages. Prevent starvation. Preserve baseline-before-delta order and reliable damage and inventory changes. |

The scheduler can only reorder unsent work. Never block the match lock on a slow socket. Test bounded backpressure, resync and reconnect under load. A separate unreliable pose channel would need sequence numbers, recovery, independent baselines and hosting support. Defer that migration until measurements justify it.

For graphics, build on the adaptive budget in [render.js](../game/client/render.js). Try a selectable cap of one device pixel per CSS pixel, fewer shadow passes, fewer cosmetic particles and less frequent distant corpse animation. Coalesce redundant mesh rebuilds. Keep the collision model, visibility rules, injury simulation and input processing intact. Capture GPU and main-thread timing separately.

## Reproduce locally

Use Node 24.24.0 and a release build. Run one server per trial in a **fresh disposable directory**. Joins, tuning, ammunition and wounds persist. The probe targets loopback. Do not run these tuning experiments against live matches.

From the checkout root, start the server in one terminal.

```sh
cargo build --release --locked -p duel
server="$PWD/target/release/duel"
run_dir=$(mktemp -d)
(cd "$run_dir" && CLASH_STATS=1 PORT=8094 exec "$server")
```

For the original Linux CPU constraint use `exec taskset -c 1 "$server"` in the last line, choosing an available core. From the checkout in another terminal choose **one** command per fresh server.

```sh
# Shellshock, two stationary clients after forced bot retirement
PORT=8094 node game/client/tools/match-latency.mjs --no-bots

# Shellshock with normal bots
PORT=8094 node game/client/tools/match-latency.mjs

# Deathmatch pose delivery only
PORT=8094 node game/client/tools/match-latency.mjs --melee

# Run this branch's probe against a separately built b26a7a0 server
PORT=8094 node game/client/tools/match-latency.mjs --no-bots --legacy
```

The [probe](../game/client/tools/match-latency.mjs) sends poses every 33 ms and twelve synthetic rifle paths roughly 110 ms apart. Check errors, accepted counts and target changes. A target update can come from another player. The byte count covers decoded `floor` and `arrows~` payloads at the shooter during measurement, excluding compression, headers, voxel meshes and unrelated traffic. With `--no-bots` on this branch, the probe compares its reconstructed ammo with a fresh server snapshot after the burst.

### Repeat the join experiments

The join experiments used temporary variants of the probe. The stock script seats two players together and retries after 300 ms. To reproduce the browser's behavior, use **3,000 ms** for `dm wait` in these variants. A raw socket command of `set dm.bots 4000` means four bots. Leave the default untouched for five.

1. **Second player.** Seat and connect the first client alone. Apply the cap on its socket at open, request items and stream poses. Wait for its first inventory, a pose and a roster of `1 + cap`, then wait 500 ms. Time the second join from the initial request through successful admission and the new socket's first `floor`. Collect pose gaps on the first socket through at least 5.8 s from the request and at least 1 s after the new inventory. Repeat with caps five and four in each mode.
2. **Third player during a burst.** Start two clients in Shellshock. Apply the cap on the shooter's socket. Wait for both inventories, at least one second and a roster of `min(6, 2 + cap)`. Start the third join asynchronously just before the second shot, wait 15 ms and continue the burst without waiting for admission. Connect the new player on success, keep it for one second after both the burst and admission complete, then observe for another 500 ms. Use caps five and three. The appendix provides a patch for this variant.
3. **Control the confounders.** Setting the cap on socket open can retire bots already created. One three-bot trial saw a 2.46 s warmup gap. For the next experiment, set the default before the first join and compare both policies. Use a fixed observation window for pose gaps, record the actual roster and alternate run order. Repeat with joins disabled to isolate steady bot CPU cost.

## Production checks

| Proposed acceptance target | Measurement |
|---|---|
| Local weapon feedback within one rendered frame | Input to first presented recoil or flash, with sound onset logged separately |
| At least 60 FPS on representative gaming hardware | Record hardware, resolution, frame-time distribution and long frames |
| Contact confirmation p95 within RTT plus 35 ms | Compare each contact-to-reply interval with contemporaneous RTT |
| No ordinary join or respawn freeze above 100 ms | Report maximum pose gap and maximum local frame time independently |
| No unexplained disappearing shots | Account for each action through rejection, miss, impact, disconnect or explicit timeout and investigate every timeout |

These targets are **unmet or unverified**. Capture several hundred contacts per condition before interpreting tail percentiles. Keep map, equipment, match age and hardware comparable. Include both modes active, moving targets, melee strikes, simultaneous respawns, reconnects, one slow receiver, jitter and packet loss.

- Start with `?dm&guns&hitscheck` or `?dm&hitscheck`. Collect browser frame timings, WebSocket traffic and refused actions. Separate time to contact from time to visible injury and eventual death.
- Compare `shots: waited`, `checked` and `judged` in server logs. Existing counters aggregate bots and modes. A high wait warrants tracing earlier session work and lock acquisition. A long judgment warrants profiling the writer and damage transaction. Fast server work with late client feedback warrants outbound and rendering traces.
- Preserve the physical model while testing. The data so far supports trying roster and scheduling changes before replacing BogKit, moving to WebTransport or simplifying anatomy.

### Validation at the measured revision

The release build passed. The focused Rust run passed 80 tests with 9 ignored. A later roster and feed rerun under build load failed `spawn_heat_follows_the_deaths_and_survives_a_restart`, which passed again in isolation. The full Rust suite was not run.

All 152 focused browser-code tests passed. The full JavaScript run passed 1,803 of 1,811. Seven failures also appeared in the full baseline run. The eighth, `reading_is_cheap`, reproduced on the baseline in isolation. The eight cover reticle timing, resting-corpse blood timing, cut preview timing, ward timing and three unchanged-output checks. No thresholds were relaxed. See the new [ammo and frame-budget tests](../game/client/test/ammo.test.mjs).

## References

- [BogKit](https://github.com/flowercomputers/bogkit) and [Fold3 subscriptions at the pinned revision](https://github.com/flowercomputers/bogkit/blob/81cc0704ad7f4d69d1255e05b4145428697577b7/src/schema/subscribe.rs) explain the ordered changes and epochs used for incremental inventory. [Cargo.lock](../Cargo.lock) uses the earlier `flowercomputers/bog` URL.
- [QuakeWorld client prediction](https://github.com/id-Software/Quake/blob/master/QW/client/cl_pred.c) separates immediate local response and authoritative correction.
- [Quake III snapshot deltas](https://github.com/id-Software/Quake-III-Arena/blob/master/code/server/sv_snapshot.c) illustrate baseline selection and changed-state delivery. Clash can use the last sent inventory on its ordered connection.
- [Source SDK lag compensation](https://github.com/ValveSoftware/source-sdk-2013/blob/master/src/game/server/player_lagcompensation.cpp) accounts for latency and interpolation while limiting trusted history. Clash checks placement against a bounded motion history.

## Appendix · Join during fire

**Independent reproduction check.** The patch below applied to a clean copy of `119e051`. A fresh run per cap returned 12 discharge acknowledgments and 12 contact replies with no errors. With the default cap, admission took 3,665 ms and the slowest contact reply took 591.2 ms. At three bots those measurements were 43 ms and 69.7 ms. These two validation runs are separate from the original six complete runs above.

<details>
<summary>Recreate the third-player experiment with a temporary patch</summary>

Use a disposable checkout of `119e051` and a fresh server per command. Save the diff below as `join.patch` in the checkout root. The variant fixes the mode to Shellshock with ammo deltas, matches the browser retry interval and prints admission time. The default-cap trial assumes an untouched local store. The maximum of 12 observations is also the probe's nearest-rank p95. Report it as a maximum.

```sh
git apply --check join.patch
git apply join.patch
CAP=5 PORT=8094 node game/client/tools/match-latency.mjs
# Restart the server with another fresh store before the next command.
CAP=3 PORT=8094 node game/client/tools/match-latency.mjs
```

```diff
--- a/game/client/tools/match-latency.mjs
+++ b/game/client/tools/match-latency.mjs
@@ -10,3 +10,6 @@
 const guns = !process.argv.includes("--melee"), delta = !process.argv.includes("--legacy");
-const noBots = process.argv.includes("--no-bots");
+const cap = Number(process.env.CAP);
+assert.ok(guns && delta && [3, 5].includes(cap));
+const noBots = false;
+let third;
 const host = "127.0.0.1:" + (process.env.PORT || 8090);
@@ -25,3 +28,3 @@
     if (!text.startsWith("dm wait:")) break;
-    await sleep(300);
+    await sleep(3000);
   } while (now() < deadline);
@@ -45,3 +48,3 @@
   ws.onopen = () => {
-    if (p === shooter && noBots) ws.send("set dm.bots 0");
+    if (p === shooter && cap === 3) ws.send("set dm.bots 3000");
     if (delta) ws.send("arrows~");
@@ -111,4 +114,4 @@
   const start = now();
-  while (!shooter.ready || !target.ready || now() - start < 1500 ||
-      (noBots && (shooter.roster?.length !== 2 || target.roster?.length !== 2))) {
+  while (!shooter.ready || !target.ready || now() - start < 1000 ||
+      shooter.roster?.length !== Math.min(6, 2 + cap)) {
     assert.ok(now() - start < 30000, "waiting for floor and roster");
@@ -122,3 +125,13 @@
     assert.equal(rounds.length, 12);
+    let admission;
     for (const [i, [round]] of rounds.entries()) {
+      if (i === 1) {
+        const began = now();
+        admission = seat("third").then(p => {
+          console.log("admission ms", Math.round(now() - began));
+          third = p;
+          connect(p);
+        });
+        await sleep(15);
+      }
       const t = now();
@@ -127,4 +140,8 @@
     }
+    await admission;
+    await sleep(1000);
+    clearInterval(third.timer);
+    third.ws.close();
   }
-  await sleep(1500);
+  await sleep(500);
   measuring = false;
@@ -158,3 +175,3 @@
 } finally {
-  for (const p of [shooter, target]) {
+  for (const p of [shooter, target, third].filter(Boolean)) {
     clearInterval(p.timer);
```

</details>
