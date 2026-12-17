# Clash multiplayer latency research and handoff

**Deathmatch and Shellshock** · [Second pass](https://github.com/urcades/clash/commit/86d40d3c8db27c7feb4fa47803bfe34919e13c9b) · [Branch](https://github.com/urcades/clash/tree/perf/arena-latency) · [First pass](https://github.com/urcades/clash/commit/119e05141a1f07e7072bedaaab1ac20a118e7519) · [Original baseline](https://github.com/urcades/clash/commit/b26a7a0d599baa34c7913d715cebc82dc045882f)

**Two repeatable wins were firing cadence and third-player admission.** The earlier server rejected 116 of 600 scheduled Gatling discharges at 60 Hz. The updated server accepted all 600 in four local trials. With two people already fighting, all three new Shellshock joins succeeded on the first request. Admission fell from 3.47–5.20 s to 60–186 ms. The physical injury model is intact.

**Full rooms still stall.** A fourth player can trigger an expensive bot eviction. The slowest contact reply in one updated trial took 1.90 seconds. Trace the time spent in `drop_bot`, the roster lock and the Fold3 write before increasing tick rates. This branch has not demonstrated consistent low latency under that load.

Players on the [production deployment](https://clash-49axq.bog.run) reported choppy movement, apparently missing attacks and delays of 3–5 seconds. All measurements below came from disposable local matches. We reproduced long pauses during roster changes. We have **no production trace** tying those pauses to a particular reported shot. No deployment or production tuning change was made.

The design constraint is to keep the physical damage model. Armour can stop a round, an organ injury can immediately incapacitate someone, and blood loss can kill later. The player should perceive contact promptly even when survival remains uncertain.

[Second pass](#second-pass-on-multiplayer-latency) · [Architecture](#where-a-shot-spends-time) · [First pass](#changes-on-this-branch) · [Earlier measurements](#local-release-measurements) · [Next work](#recommended-order-of-work) · [Reproduction](#reproduce-locally) · [Production checks](#production-checks) · [References](#references)

## Second pass on multiplayer latency

[Implementation 86d40d3](https://github.com/urcades/clash/commit/86d40d3c8db27c7feb4fa47803bfe34919e13c9b) builds on [a45529a](https://github.com/urcades/clash/commit/a45529ab225e0fc8fc004c50fcc17fef365967e8). The previous [release measurements](#local-release-measurements) are retained below. Neither the live deployment nor its settings were changed. All timings here are local. A compressed byte count, a triangle count and an action response time measure different things.

### What changed

| # | Implementation | Limits and checks |
|---|---|---|
| 1 | [Automatic fire](../game/src/gun.rs) advances the server deadline by the weapon cycle, carrying at most 17 ms or half a cycle of lateness, whichever is smaller. | Credit expires at 34 ms. The existing early allowance remains bounded. Manual, burst and multi-pellet firing keep their own rules. [Tests](../game/src/gun/tests.rs) exercise saturated input and several frame clocks. |
| 2 | [Input](../game/client/input.js) captures yaw and pitch on the press. [The frame loop](../game/client/main.js) fires before recoil, computes a fresh shoulder sight line and publishes the current pose after animation. | A 5° flick previously reused the previous 0° ray, a difference of 0.875 m at 10 m before spread. [Regression tests](../game/client/test/flick-aim.test.mjs) now get 5° at the click and 12° on held fire after another 7° of mouse motion. The muzzle still uses the displayed eye position. |
| 3 | [Match management](../game/src/dm.rs) defaults to three bots, leaves six human seats and defers refilling vacated seats for three seconds if people remain. [Join retries](../game/client/dm.js) for a bot making room start at 100 ms, doubling to 1 s. | Explicit `dm.bots` overrides survive. Full arenas and connection failures retain a 3 s retry. Solo matches have fewer opponents. A fourth player can still force eviction. |
| 4 | [Rendering](../game/client/render.js) tests static chunk bounds against the six camera planes once and shares the visible list between depth and colour passes. | The light still sees off-camera casters. Moving geometry, collision and damage are unchanged. |
| 5 | [The socket writer](../crates/kit/src/ws.rs) lets combat acknowledgements, combat refusals and tracer events pass queued live updates. It checks priorities every 16 KiB, except for indivisible larger frames. | Eight priority messages give way to a pending update. Inventory baselines, roster, respawn, control and other ordinary frames fence both directions. Equipment errors stay ordered. At 32 MiB or 32,768 pending frames a further overflow closes the connection for a clean resync. One oversized ordered snapshot can use a separate allowance. |
| 6 | [Voxel frames](../game/src/wire.rs) group like bytes before WebSocket DEFLATE. The broadcaster prepares each requested representation once per shared frame. | An updated match page requests `&vox=1`. Plain connections, including native bots, retain the previous format. Small ordinary payloads below 256 bytes skip transposition. |
| 7 | [The item feed](../game/src/feeds.rs) folds ordered changes to each worn piece into sparse, versioned replacements and removals. [The decoder](../game/client/net.js) keeps unchanged cells and converts only replacements. | Full snapshots cover joins, resyncs, inserts, overlapping epochs, dense edits and identity changes. Damage, severing and bleeding remain authoritative. The renderer still rebuilds a dirty shell. |
| 8 | [Damage resolution](../game/src/strike.rs) shares one effective tuning read across its direct blood, organ, force, driven-fragment and severing calculations. [Blood pulses](../game/src/blood.rs) share their own transaction read. | No cross-transaction cache or schema migration. The regression test changes a tuning override between identical strikes and checks that the second strike sees it. |

### Firing and contact

The older server re-anchored each late automatic shot at arrival. The browser carried the fractional overrun. At 60 Hz a 30 ms Gatling fires at approximately 0, 33, 67, 100, 133 and 150 ms. The prior server expected 163 ms for the sixth shot, outside the 10 ms early allowance. A player could see recoil followed by a refusal even on loopback.

| First-attempt cycle refusals | Previous | Updated |
|---|---:|---:|
| Handler, Gatling at 60 Hz | 29/150 | 0/150 |
| Handler, Gatling at 120 or 144 Hz | 0/150 each | 0/150 each |
| Handler, SMG at 30 Hz | 8/40 | 0/40 |
| Handler, beam at 30 Hz | 29/60 | 0/60 |
| Handler, SMG / beam / rifle at 60 Hz | 0/40, 0/60, 0/30 | 0/40, 0/60, 0/30 |
| Live Gatling at 60 Hz, four 150-round trials | 29, 29, 29, 29 | 0, 0, 0, 0 |
| Live Gatling at 120 Hz, four 150-round trials | 1, 1, 0, 1 | 1, 0, 0, 0 |

Across the four 60 Hz trials, the server refused **116 of 600** requests before the change and **0 of 600** afterward. All updated attempts received a reply at both frequencies. At 120 Hz one updated run still had a timing refusal and also recorded 14.81 ms maximum client send lateness. These measurements do not establish what caused that refusal. The updated runs had median successful `fire` → `fired` times of 0.99–1.17 ms and p95 times of 2.23–6.23 ms on loopback. The old live counts came from the preceding experiment with the same schedule and pinned CPUs.

The synthetic probe calls the real Rust handler at controlled timestamps. The live probe schedules unique rounds at the same frame boundaries over a real local WebSocket, with the bot cap set to zero before the first join. These are first attempts. A rejected round can be retried. The test skips spin-up, flight, impact, animation and rendering.

**A fixed damage transaction.** [The strike probe](../tools/perf/strike.rs) applies the same heavy cut to a reset chest in memory. It times only `strike::apply`, discards three warmups per run and checks the returned outcome each time. In three alternating 30-sample runs per build, the previous medians were 5.31 / 5.38 / 5.17 ms and the updated medians were 5.01 / 5.07 / 5.06 ms. One updated run had a 139.76 ms p95. A separate earlier trial overlapping software rendering reached 279 ms maximum. The table shows a subsequent 100-sample check per build without the rendering load.

| 100 identical cuts | Median | p95 | Maximum |
|---|---:|---:|---:|
| Previous | 5.01 ms | 14.49 ms | 136.05 ms |
| Updated | 4.73 ms | 12.98 ms | 78.66 ms |

The median improved by about 0.28 ms in that check. Both versions removed 86 voxels, crushed none and returned the same momentum (500), absorbed momentum (498), stopping point (625 per mille) and loose piece count (zero). This is one deterministic melee case. It does not establish a consistent tail improvement or prove all injury outcomes are equivalent.

### Joining during a fight

Each local Shellshock trial started two stationary rifle users in a fresh match and admitted the third during a 12-contact burst. The observation window was six seconds from the first shot. Admission and first inventory start at the first join attempt. Trigger and contact clocks start at their respective sends. Numbers are milliseconds. The server and client ran on separate CPU cores. The baseline build for the isolated strike benchmark ran on another core. These are small, variable samples.

| Build and run | Admission | First inventory | Longest pose gap | Trigger median / max | Contact median / max |
|---|---:|---:|---:|---:|---:|
| Previous 1 | 3,469.8 | 3,692.3 | 454.2 | 44.3 / 426.2 | 69.0 / 410.6 |
| Updated 1 | 186.2 | 520.8 | 214.7 | 0.9 / 187.6 | 14.6 / 188.9 |
| Updated 2 | 107.1 | 373.7 | 117.5 | 1.0 / 84.1 | 15.4 / 146.3 |
| Previous 2 | 3,526.3 | 3,749.4 | 504.5 | 22.2 / 480.8 | 60.6 / 477.3 |
| Previous 3 | 5,200.2 | 5,571.6 | 2,019.9 | 1,583.6 / 1,988.4 | 1,602.1 / 1,995.6 |
| Updated 3 | 60.1 | 521.3 | 174.3 | 1.0 / 45.2 | 16.6 / 49.5 |

All six bursts returned all 12 acknowledgements and 12 contact replies. All previous runs started with four bots, retired one and retried after three seconds. The slowest baseline join already took 2,003 ms to receive the initial wait response. Updated runs started with three bots and admitted the third player on the first attempt. The median of the three **per-run maximum** contact times fell from 477.3 to 146.3 ms. Different bot loads, spawns, timing, damage, client formats and the admission policy all vary together. This comparison cannot assign that improvement to a single change.

**Without a join**, one control run per build under its respective defaults returned 12 of 12 contacts. The earlier median and maximum were 39.1 and 154.3 ms. The updated run measured 16.4 and 35.0 ms. A separate Deathmatch pose-only check with the new defaults saw a 32.7 ms p95 and 82.7 ms maximum gap across 73 intervals. Melee contact timing remains unmeasured.

**A fourth human can still force eviction.** All trials below started with three humans and three bots. All received an initial `dm wait`. Each cell lists the three runs in order. Times are milliseconds. The second and third rows use the same server build. The third row disables packed voxels on the scripted clients.

| Build | Admission | First inventory | Longest pose gap | Slowest contact reply | Completed contacts |
|---|---:|---:|---:|---:|---:|
| Previous | 3,618 / 3,611 / 3,799 | 3,976 / 3,958 / 4,114 | 573 / 560 / 734 | 518 / 526 / 718 | 3 / 11 / 12 |
| Updated | 1,114 / 1,757 / 2,088 | 1,702 / 2,589 / 2,790 | 906 / 1,546 / 1,898 | 832 / 1,523 / 1,898 | 12 / 12 / 12 |
| Updated with `--plain` | 1,314 / 686 / 923 | 1,912 / 1,071 / 1,445 | 1,138 / 519 / 755 | 1,109 / 501 / 753 | 12 / 12 / 12 |

Players entered sooner with the new retry policy. **In-fight pauses in the three updated packed runs were worse.** The earlier build refused the last nine attempts in its first run and the last attempt in its second run because the shooter no longer held a gun. Those probes failed their full-burst checks. Their listed maxima cover only successful replies and understate the uncertainty.

Disabling packing still produced a pause above one second. The packed and plain trials ran at different times with different bots, so these results cannot isolate encoding cost. In the updated packed runs the first HTTP response alone took 886 / 1,550 / 1,888 ms, close to the observed pose gap and before the arriving player opened its WebSocket. Inspect the outgoing bot's teardown, subscription work for existing players and writer contention. A useful next test holds the outfit and spawn seed fixed, times each step under the match mutex and compares the two formats on alternating runs. Do not infer that faster retries fix existing players' stalls.

**Fixed delay.** In one more 12-contact run per build, a [loopback proxy](../tools/perf/delay.mjs) added 40 ms in each direction. Both builds received all replies. On the earlier build the median / maximum discharge time was 86.1 / 598.1 ms and contact reply time was 98.4 / 611.5 ms. On the updated build those were 81.6 / 82.5 ms and 92.8 / 117.9 ms. The updated ammunition map and final patched piece matched their resync. Bots were retired during warmup, which still had a 1.69 s pose gap in the updated build. A single pair of runs cannot establish a tail improvement. The proxy imposes a fixed timer on each data chunk without adding loss or random jitter.

### Replication and rendering

**Join traffic on the wire.** In each fresh store, two sockets joined the same seat concurrently. Both negotiated WebSocket DEFLATE. Only one requested the new voxel format. These are received payload bytes through the first `floor`, including unrelated messages and uncompressed small messages, excluding HTTP, WebSocket headers, control frames and TLS.

| Mode | Plain voxel layout, three trials | Packed layout, same trials | Reduction |
|---|---:|---:|---:|
| Deathmatch | 291,185 / 362,824 / 361,862 | 161,451 / 195,458 / 194,967 | 44.6% / 46.1% / 46.1% |
| Shellshock | 439,211 / 465,211 / 420,523 | 250,462 / 270,459 / 236,867 | 43.0% / 41.9% / 43.7% |

Body snapshots alone shrank by 81.6%. The keyed item layout can be **larger before compression**. The wire savings rely on DEFLATE. Bot activity varied between trials, and concurrent sockets could receive different incidental messages. Body and item frame counts matched within each pair.

**Live armour updates.** In each of three fresh Shellshock matches both clients observed the same 12 rifle contacts. The shooter opted in, the target received full items. The 36 updates to pieces worn by the target at burst start used **6,075 bytes instead of 665,739** after WebSocket decompression, a 99.1% reduction in that subset. This is separate from the join traffic above. It excludes initial state, resync, body voxels and protocol overhead.

| Trial | Full item bytes | Patch bytes | Pieces verified against resync | Median / slowest contact reply |
|---|---:|---:|---:|---:|
| 1 | 165,333 | 2,043 | 2 | 6.7 / 34.7 ms |
| 2 | 244,533 | 1,686 | 2 | 14.6 / 29.0 ms |
| 3 | 255,873 | 2,346 | 1 | 19.4 / 98.3 ms |

The reconstructed keys and cells for all five final patched pieces, and all three ammunition maps, matched explicit fresh snapshots. Both clients received all expected updates in the measured subset. Each burst had 12 discharge and contact replies. Setting `dm.bots` to zero **after** joining forced retirements during warmup. Maximum warmup pose gaps were 2,281 / 1,529 / 2,428 ms. Fewer bot retirements help under default settings, but expensive removals can still block the arena for seconds. Avoid reducing a busy match's live cap during a fight.

**Queued combat traffic.** The stalled-writer test enqueues 128 binary payloads of 4,096 bytes plus framing before `fired`. The previous FIFO order put 524,800 bytes ahead of the reply. The new order put zero ahead and preserved the data. This tests an in-memory backlog with no intervening barrier. It cannot preempt a frame already being written, TCP buffers, a proxy or a blocked client. It establishes no network latency saving by itself.

**Geometry.** [The hall benchmark](../game/client/tools/arena-culling.mjs) tested the 12 spawns and 16 level headings at each spawn, at 16:9. Each static camera pass previously submitted 64 chunks and 337,320 triangles. At 90° vertical FOV the mean fell to 26.93 chunks and 136,933 triangles (59.4% fewer). At 45° it fell to 18.25 and 90,414 (73.2% fewer). Using only each spawn's default heading gave smaller reductions of 32.8% and 53.6%. Shader time, dynamic geometry and hardware FPS were outside this measurement.

### Wire compatibility and recovery

- The existing 9-byte little-endian header carries kind, body or item ID and count. Kinds 129, 130 and 133 transpose the byte columns of kinds 1, 2 and 5. The client can still receive the original kinds in the same session.
- Kind 136 carries a full worn item, its 64-bit snapshot epoch, 15 byte columns and two more for the original Fold3 key minus the dense row number. Keeping holes matters when a cell has already been destroyed. A helmet and a weapon can both use part zero, so the server checks item placement.
- Kind 9 includes the exact base and next 64-bit epochs, then sorted keys with either a delete or a replacement cell. The server collapses repeated writes per key. It patches at most 128 keys and strictly less than a quarter of the previous piece. A patch advances to the last consumed edit for that item. A full snapshot can include later pending commits, which must never be replayed over it.
- The browser requests `items` again if it cannot apply a decoded patch to its baseline. Full sync includes empty worn pieces and ends with `floor`. Generated stand pieces have no physical row keys. They are always full frames. The earlier `arrows~` opt-in is independent. [Codec tests](../game/client/test/voxel-wire.test.mjs) cover holes, malformed lengths, exact large epochs and replay.

### Running the second pass benchmarks

Use the [fresh local server instructions](#reproduce-locally) below. The probes assume Node 24 and Linux. The compression probe uses Python 3 with `websockets==16.0`. The cadence script creates its own servers. For the comparison, run the same probes against a separate checkout of `a45529a`. Use `node game/client/tools/join-combat.mjs --old` against the old server. To run the current cadence harness against that checkout, pass its path to `cadence.sh`. Change the CPU numbers if necessary.

```sh
# No running server required
node game/client/tools/arena-culling.mjs
cargo test --locked -p kit stalled_writer_backlog_before_ack -- --nocapture
SERVER_CPU=1 CLIENT_CPU=3 REPEATS=4 bash tools/perf/cadence.sh
cargo build --release --locked -p duel --lib --bin duel
rustc --edition=2024 -O -L dependency=target/release/deps \
  --extern duel=target/release/libduel.rlib tools/perf/strike.rs -o /tmp/clash-strike
taskset -c 1 /tmp/clash-strike 30
taskset -c 1 /tmp/clash-strike 100

# One command per fresh server on port 8094
PORT=8094 taskset -c 3 node game/client/tools/join-combat.mjs
PORT=8094 taskset -c 3 node game/client/tools/join-combat.mjs --fourth
PORT=8094 taskset -c 3 node game/client/tools/join-combat.mjs --fourth --plain
PORT=8094 taskset -c 3 node game/client/tools/join-combat.mjs --no-join
PORT=8094 taskset -c 3 node game/client/tools/match-latency.mjs --no-bots --vox
PORT=8094 taskset -c 3 python3 tools/perf/packing.py

# For the delayed trial, start another fresh server on port 8094.
# Run the proxy separately and send the probe to its listening port.
node tools/perf/delay.mjs
PORT=8095 taskset -c 3 node game/client/tools/match-latency.mjs --no-bots --vox
```

**Verification.** All 285 focused Node tests, 163 focused game tests and 16 kit library tests passed. Five game probes and one library probe were ignored. Full suites were outside this pass. The earlier full JavaScript run and its known failures are [documented below](#validation-at-the-first-revision). A full firing check with software WebGL under build load reached the first inventory but timed out. A smaller headless Chromium check on the final release joined a bot-free match, negotiated the new format, received three packed snapshots, sixteen keyed items and a floor, then sent a pose without a script error. A follow-up on the same release observed a browser trigger and its server acknowledgement with no script or server errors. This confirms startup, pose publication and one discharge. It does not establish frame rate or sustained browser fire.

```sh
cargo test --locked -p kit --lib
cargo test --locked -p duel --lib -- feeds:: gun:: dm::tests::bots_leave_room \
  dm::tests::a_blow dm::tests::a_move dm::tests::the_poses blood:: organs:: \
  strike::apply_tests::consecutive shot:: session:: wire:: tuning::
node --test --test-concurrency=2 game/client/test/{dm-join,arena-culling,flick-aim,voxel-wire,ammo,gun,net,parse,input,item-models,bow,bow-draw,place,paint,bruise,skin-look,noise,sight,guard-pose,weapons,worn-weapon}.test.mjs
```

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

1. With the original defaults or a five-bot override, a six-seat match with five bots and one human has no vacant seat. A second human entering `join_in` triggers `bots_in` while holding the mutex.
2. An idle bot can leave immediately. A fighting bot may stay until death. Removing a live bot runs [`fighters::unmake`](../game/src/fighters.rs), including the body's voxels and nested equipment, in a database write. Pose relay and action handlers can wait behind that work.
3. The original [join code](https://github.com/urcades/clash/blob/a45529a/game/client/dm.js) waited **3,000 ms** before retrying `dm wait`. The second pass starts at 100 ms. This timer applies to the joining player. It cannot by itself explain a three-second delay on an existing player's shot.
4. Death and respawn create similar pressure. `referee` processes all due respawns while holding the mutex. `lay_and_seat` performs separate writes to lay down the old body and construct the new fighter. Human clients reload on `dm-respawn`.

A second possible delay is the [WebSocket outbox](../crates/kit/src/ws.rs). In the first pass each connection had an unbounded FIFO. The writer drained up to roughly 256 KiB before writing. The second pass prioritizes combat and limits the work per batch. TCP_NODELAY is already enabled. A large earlier frame can delay a small reply. We have yet to measure queue age on production.

## Changes on this branch

The [first implementation](https://github.com/urcades/clash/compare/b26a7a0d599baa34c7913d715cebc82dc045882f...119e05141a1f07e7072bedaaab1ac20a118e7519) keeps the existing schema, physical injury rules and WebSocket transport.

- **Incremental ammunition.** BogKit's pinned Fold3 subscription API provides ordered before/after changes and snapshot epochs. A match client sends `arrows~` before `items` to opt in. The initial full `floor` establishes the baseline. Ammo-only commits transmit changed rows, with `-1 <id>` for a removal. Mixed changes, reconnects and explicit resyncs can replace the baseline. Each listener skips commits already covered by its snapshot. Legacy clients keep full floors. Both [browser](../game/client/net.js) and [native bot](../crates/bots/src/page/world.rs) clients consume updates.
- **Less work per round.** Rack changes check both sides of a move. Pure ammo changes skip held-equipment and armour-weight recomputation. The item feed wakes on moves, removing a possible 200 ms idle wait on voxel changes. Secondary subscriptions use a 16 ms timeout. Scheduling, writes and lock contention can still add delay.
- **Roster and motion.** While humans are seated, each bot adjustment adds or retires at most one bot. Pose validation reads four limits from a single snapshot. [Tuning](../game/src/tuning.rs) indexes immutable definitions while reading overrides from the transaction. The default adaptive interpolation floor fell from 70 to 40 ms with the same 100 ms default ceiling, jitter adjustment, short extrapolation and validation bounds. The client finds the second-largest delay in one pass.
- **Presentation.** The browser waits for the first inventory before drawing the match. [Rendering](../game/client/render.js) culls off-camera bodies, polls a WebGL fence without blocking and skips redundant pending draws while input and simulation continue. Sustained slow frames lower pixel ratio and shadow work. Quality recovers with sustained headroom. A refused trigger now identifies its round so unrelated pending shots survive.

**Historical defaults for the following measurements** were five bots, a three-second join retry, all due respawns handled together and one FIFO per connection. The following bot-limit comparisons used local overrides on `119e051`.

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

The second pass addressed bot capacity, join retry timing and the outbound scheduler in the original roadmap. The remaining priorities below focus on tail latency. Measure each change independently so a faster join does not hide a regression in sustained combat.

| Order | Work | Effort | First check |
|---|---|---|---|
| P0 · 1 | Trace actions, lock waits and outbound queues | Small | Explain the slowest shot in a recorded burst |
| P0 · 2 | Stagger simultaneous respawns | Small | Force two or more deaths in one interval |
| P0 · 3 | Move expensive seat preparation outside the roster lock | Medium | Fourth human arriving during a burst |
| P0 · 4 | Reconcile immediate feedback for every trigger | Small–medium | Fire into armour, miss, lose the weapon and receive a late reply |
| P1 · 5 | Measure the priority queue under backpressure | Small | Add one slow receiver during sustained fire and resync |
| P1 · 6 | Offer a multiplayer performance preset | Small | Compare frame times on the same GPU, map and camera path |
| P1 · 7 | Cache pristine fighter templates | Medium | Separate construction CPU time from transaction time |
| P2 · 8 | Reclaim retired bodies incrementally | Medium–large | Reuse a seat while delayed messages are still in flight |
| P3 · 9 | Evaluate a separate transport for poses | Large | Establish that transport ordering still dominates after queue fixes |

### Roster and simulation

- **Verify the roster policy.** Measure solo engagement at three bots. Check explicit cap overrides before rollout. Trace simultaneous arrivals when two or more people must wait for a bot to retire. A shorter retry cannot shorten the critical section.
- **Limit expensive work per pass.** Start with one due respawn per referee pass, oldest first. Preserve death credit, match resets and the intended respawn delay. A single long write can still stall the match. Time `drop_bot`, `lay_and_seat`, `make_dressed`, `sweep` and `fresh` individually before splitting transactions.
- **Cache only immutable inputs.** If construction dominates, cache pristine body and equipment layouts by build, form, kit, outfit and relevant rule version. Keep identity, randomization, wounds, blood, inventory and mutable voxel state independent per life.
- **Protect life boundaries.** Before moving cleanup outside the lock, reserve the seat and identify each life by generation. Exclude retired bodies from collision, targeting, scoring and replication immediately. Reject stale work against a replacement life. Reclaim rows in bounded transactions with restart recovery. Exercise disconnects and late projectiles during reuse. Measure both mutex hold time and writer contention since reducing one can leave the other unchanged.

### Combat feedback and observability

The browser already predicts local effects. The [`fired()` handler](../game/client/main.js) currently ignores successful discharge acknowledgments. `bowRefused` handles some errors quietly. `missilesSent` and `roundsShot` each retain only 16 entries. Check for evictions during slow bursts and multi-pellet shots. Sound reconciliation may wait up to 120 ms after the reply for voxel facts.

Use a bounded per-life action trace keyed by round or strike ID. Record local input, simulation step, send, `fired`, predicted contact, `shot` send, reply or refusal, first voxel delta and first displayed effect. Give refusals a correlation ID where one is missing. Count timeouts and discarded entries explicitly. Distinguish misses, armour stops, tissue damage and rejection. Preserve immediate recoil and sound, then correct speculative effects exactly once. The server remains authoritative over wounds, incapacitation and death.

Extend [benchstat.rs](../game/src/benchstat.rs), `?hitscheck` and `window.duelHits()` with an optional **proposed** `?netgraph` view. Show frame time, RTT, pose age, session wait, match lock wait and hold time, transaction time, pending bytes, oldest outbound message age, socket write duration, contact confirmation and refusals. Split human and bot traffic by mode. Use monotonic durations within each process and correlate by ID across peers. Avoid subtracting unsynchronized clocks.

### Delivery and graphics

If outbound age still rises during stalls, evaluate the following extensions to the [current scheduler](../crates/kit/src/ws.rs).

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

For the second pass, use [join-combat.mjs](../game/client/tools/join-combat.mjs) above. The historical first-pass join experiments used temporary variants of the probe on `119e051`. The stock script seats two players together and retries after 300 ms. To reproduce the earlier browser behavior, use **3,000 ms** for `dm wait` in these variants. A raw socket command of `set dm.bots 4000` means four bots. The earlier revision defaulted to five.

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

### Validation at the first revision

The release build passed. The focused Rust run passed 80 tests with 9 ignored. A later roster and feed rerun under build load failed `spawn_heat_follows_the_deaths_and_survives_a_restart`, which passed again in isolation. The full Rust suite was not run.

All 152 focused browser-code tests passed. The full JavaScript run passed 1,803 of 1,811. Seven failures also appeared in the full baseline run. The eighth, `reading_is_cheap`, reproduced on the baseline in isolation. The eight cover reticle timing, resting-corpse blood timing, cut preview timing, ward timing and three unchanged-output checks. No thresholds were relaxed. See the new [ammo and frame-budget tests](../game/client/test/ammo.test.mjs).

## References

- [BogKit](https://github.com/flowercomputers/bogkit) and [Fold3 subscriptions at the pinned revision](https://github.com/flowercomputers/bogkit/blob/81cc0704ad7f4d69d1255e05b4145428697577b7/src/schema/subscribe.rs) explain the ordered changes and epochs used for incremental inventory. [Cargo.lock](../Cargo.lock) uses the earlier `flowercomputers/bog` URL.
- [QuakeWorld client prediction](https://github.com/id-Software/Quake/blob/master/QW/client/cl_pred.c) separates immediate local response and authoritative correction.
- [Quake III weapon timing](https://github.com/id-Software/Quake-III-Arena/blob/master/code/game/bg_pmove.c#L1576-L1706) carries elapsed time across shots. [Input prediction](https://github.com/id-Software/Quake-III-Arena/blob/master/code/cgame/cg_predict.c#L398-L417) explains command replay. Clash still uses server arrival time and does not trust a client-selected firing time.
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
