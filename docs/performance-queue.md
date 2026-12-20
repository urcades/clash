# Where the next Shellshock shot waits

[Continue to the grenade burst study](performance-burst.md) for the latest follow-up measurements, including the two-CPU comparison and the 50 ms budget.

**After a shot detonated two grenades, the median wait for the next hit reply fell from 424 to 245 ms (42%)** in the local Shellshock comparison with two clients, three bots and 120 fragment strikes. From the second trigger through confirmation, including flight, it fell from 547 to 367 ms. That is still a long wait in a shooter. The biggest remaining delay is the session finishing the previous explosion before it processes the next input.

Only two baseline and four final matches met that workload filter. A separate comparison of the three pairs with the same two grenade bursts between the first two rifle hits gave a 34% improvement. Neither number is a production latency estimate.

These are local one-CPU server measurements. [The previous pass](performance-armour.md) saw a 491 ms wait with three bots. Use the newly measured baselines below for comparisons. Each grenade pattern, spawn and bot encounter can produce different work.

## Follow one round through the server

The reader already takes incoming messages on a separate thread. The session dispatches them in order. A shot that hits a belt grenade can enqueue its primary reply, run two grenade bursts and only then handle another trigger. [The browser](../game/client/main.js) predicts the outgoing projectile. The authoritative `shot` reply and state feeds tell it what happened.

[Per-round timings](../game/src/session.rs) are enabled by `CLASH_STATS=1`. Group `stats: fire` and `stats: shot` by body and round within a match. All three values are wall microseconds.

| Counter | Interval |
|---|---|
| `dispatch_us` | From the socket reader's timestamp to the start of the action handler. Includes queued input, parsing and validation. |
| `reply_us` | From handler entry through queuing `fired` or the primary `shot` result. Excludes network delivery. |
| `followup_us` | From queuing `shot` through returning from strike resolution. Includes secondary explosions and logging. Excludes the subsequent shove. |

The new counters point to a queue. In the four final three-bot matches with 120 fragment strikes, the server spent a median **339 ms** finishing the first strike after queuing the reply. The second contact waited **240 ms** before dispatch. The handler then took **5.6 ms** to queue its result. The intervals overlap because the player is already shooting while the first blast resolves. Adding them together would double count the delay.

We kept authoritative input and strike order. Letting later triggers overtake the blast could let a newly disabled fighter fire, or validate the shot against equipment and tissue that should already be gone.

## What changed

1. **Navigation construction.** A bot on the Yard used to spend much of the first match building the graph. On a regular grid, [the shared core](../crates/core/src/nav.rs) now checks the middle and corners against one candidate set. Where support and overhead clearance cover an entire neighbourhood it can prove the flat walking links together. Uncertain geometry falls back to individual link tests. Off-grid custom maps retain the individual ground probes.
2. **Route search.** Keep scores, visit flags and cached hazard costs together. Compute neighbouring node offsets once per search. Grow the priority queue as needed and reuse it. Maintain path tie breaks and hazard callback order.
3. **Mass and buoyancy.** Damage can wake the buoyancy feed on dry ground. Two [Fold3 count views](../game/src/schema.rs) replace scans of each fighter's tissue and equipment with counts per tissue or item material. Crushed and charred cells still weigh something. Leg function uses only intact muscle. Rounding remains per cell for volume and per body or suit for mass.
4. **Contact detection.** [Strike resolution](../game/src/strike.rs) uses a slot per voxel with full details only for cells that were hit. An earlier forearm contact can still override the blade. Sorting breaks ties in the original group and voxel order. Material validation indexes a 256-entry table by the tissue byte.
5. **Paced snapshots.** In [the final experiment](https://github.com/urcades/clash/commit/a042577), a busy [feed](../game/src/feeds.rs) waits until 8 ms have elapsed since it last started reading. It can sample the latest wounds, blood, organ, pain, capability or buoyancy state after several damage transactions. Inventory moves still drain in epoch order with the existing full-state fallback. Each feed has its own deadline and holds no database snapshot or listener lock while sleeping.

The first update after an idle interval runs immediately. During a burst a repeated inventory or injury update can wait up to 8 ms by design, plus scheduling delay. A short-lived intermediate state may never appear on screen. The game continues to apply each individual strike. Direct `fired` and `shot` replies, death events and ordered voxel updates bypass the delay.

### Navigation and browser cost

| Yard operation | Before | After | Scope |
|---|---:|---:|---|
| Build 238,245 nodes | 9,388 ms | 1,007 ms | Median of three paired wall times |
| 380 hazard-aware routes | 892 ms | 817 ms | Median of seven paired CPU times |
| 380 unweighted routes | 707 ms | 734 ms | Median of seven paired CPU times |

[Raw navigation trials](performance-queue-navigation.csv) include the slower unweighted search. The native bots use hazard-aware routes. The first old graph build overlapped compilation on the shared machine. The other two old builds took 8.86 and 9.39 seconds. The route times isolate search on an already built graph. They use a synthetic hazard field and measure CPU time on the calling thread.

Both builds produced the same graph digests and route fingerprints for 2,968 ordered spawn-to-spawn searches, counting plain and hazard-aware searches separately. The combined build also matched the hazard callback counts.

| Map | Graph digest | Searches | Plain route digest | Weighted route digest |
|---|---:|---:|---:|---:|
| Yard | 2267731399 | 760 | 1833049342792435614 | 5409843200391823777 |
| Hall | 3805356621 | 1,104 | 12101358833946100579 | 15408515965020489512 |
| Crypt | 622254485 | 1,104 | 4778144058834414065 | 16138512846381102796 |

The shared browser core went from 1,087,639 to 1,026,947 bytes. Rebuilding with Rust 1.97.0, the compiler used for the earlier browser artifact, and omitting the optional debug names kept all 9 imports and 86 exports. Set `CARGO_PROFILE_RELEASE_STRIP=none` for a profiling build.

### Save compatibility

**The derived schema changes from 29 to 30. The stored row format stays at 102.** Allow for a one-time rebuild of derived views when opening an existing arena. A disposable six-client Yard save made by the old build reopened twice with the same seats, positions, body and armour mass, total mass, leg function and buoyancy output. The median cost of building its buoyancy frame over 40 reads fell from 4.91 ms to 0.18 ms on first open and 0.20 ms on reopening. This is a component measurement. An actual large production save was not tested.

## Match results

The second round of benchmarks alternated [the old build](https://github.com/urcades/clash/commit/1a6d6d9) (`before`) and [the final build](https://github.com/urcades/clash/commit/a042577) (`after`). Matches without bots rotated in [the same changes without snapshot pacing](https://github.com/urcades/clash/commit/b147d11) (`unpaced`). Each server was pinned to one logical CPU with the clients on another. The two groups ran concurrently on a shared host, with the replays on a separate CPU. The Node clients in either round did not fetch the browser binary.

Each fixed-seat Yard match submits 12 shots from about 103 metres away. Aim starts at the belt (1,050 mm) or torso (1,360 mm) and rises 15 mm per round. **First** and **second** measure contact submission through the corresponding authoritative hit reply, after roughly 121 ms of simulated flight. **Second fire** measures trigger to `fired` acknowledgement. Those columns are medians. The last two columns pool all 12 shots in each qualifying match for nearest-rank p95, from contact or from trigger through the hit reply. A pooled p95 can be lower than a median restricted to the slowest shot in each match.

| Clients | Bots | Warm-up ms | Aim mm | Build | n | First ms | Second ms | Second fire ms | Contact p95 ms | Confirmation p95 ms |
|---:|---:|---:|---:|---|---:|---:|---:|---:|---:|---:|
| 2 | 3 | 3800 | 1050 | before | 2 | 103.4 | 424.1 | 540.6 | 380.6 | 502.2 |
| 2 | 3 | 3800 | 1050 | after | 4 | 28.2 | 245.4 | 362.4 | 230.4 | 351.5 |
| 2 | 0 | 3800 | 1050 | before | 3 | 26.6 | 205.7 | 320.4 | 205.7 | 327.5 |
| 2 | 0 | 3800 | 1050 | unpaced | 3 | 17.5 | 181.8 | 297.7 | 181.8 | 302.9 |
| 2 | 0 | 3800 | 1050 | after | 3 | 19.1 | 97.0 | 217.6 | 97.0 | 218.4 |
| 6 | 0 | 3800 | 1050 | before | 3 | 28.0 | 331.4 | 450.0 | 416.6 | 537.5 |
| 6 | 0 | 3800 | 1050 | unpaced | 3 | 15.2 | 191.9 | 310.0 | 191.9 | 313.8 |
| 6 | 0 | 3800 | 1050 | after | 3 | 21.0 | 163.4 | 280.0 | 243.8 | 386.3 |

**Which matches count?** The [raw results](performance-queue-matches.csv) include all 34 attempts. A valid run requires the full volley, target voxel changes and no harness or server response errors. The table covers the 3.8-second belt trials with 120 recorded fragment strikes, including any other fighting on the server. The separate torso control targets zero strikes. Both the fragment counters and completed burst logs must agree. The same number of strikes can still damage different cells. Treat the small samples, especially p95, as diagnostic.

**Three bots.** With a 3.8-second warm-up, including all completed volleys regardless of other explosions gives 607 ms before (six runs) and 230 ms after (five runs). One old run had 371 strikes and took 1.61 s for the second contact. In one new run the grenades went off before the first rifle hit. The sixth new volley ended after the shooter lost its gun. The 120-strike subset in the table used a median 5.16 vs 1.25 bot CPU seconds per 6.5-second window. Most of the old bot cost here is constructing the map.

As a cross-check, pairs 1, 3 and 4 each recorded twelve rifle blows from the shooter to the target, with the same two 60-fragment grenades between blows one and two. Median second contact went from 397 to 260 ms. All three pairs improved. This includes an old run where an unrelated later burst was still in progress when measurement stopped, explaining the 180 fragment strikes but only 120 in completed bursts.

**Is pacing worth keeping?** With no bots, median second contact improved from 182 to 97 ms with two clients and from 192 to 163 ms with six relative to the unpaced build. In those groups median time summed across transaction tails fell from 84 to 49 ms and from 126 to 93 ms. This is consistent with less competition for the CPU during commits.

The six-client result is mixed. Adding pacing increased median first contact from 15 to 21 ms and pooled contact p95 from 192 to 244 ms. Only one of three six-client runs beat its unpaced counterpart on second contact. Both first contact and p95 remained faster than the original build. Keep the change on the performance branch for the two-client gains, then test more six-client matches before rollout. The [separate pacing commit](https://github.com/urcades/clash/commit/a042577) makes it possible to retest or revert it independently.

**Controls.** In the torso pair, the second replies came back in 8.6 and 6.7 ms. A later grenade burst in the old run makes the whole-window workloads different. The 16-second warm-up produced no comparable pair. In the final run both human-controlled fighters died and respawned. The fixed-seat script received no shot acknowledgements or target voxel changes. The old run logged 197 fragment strikes and a 1,449 ms second contact. The long warm-up needs a harness that can reset its poses, aim and inventory after respawn. This pass cannot establish a steady-state improvement with active bots.

### What the first round revealed

Before the pacing experiment, [the integrated changes](https://github.com/urcades/clash/compare/1a6d6d9...b147d11) ran against [the previous build](https://github.com/urcades/clash/commit/1a6d6d9). We attempted 26 matches. In the two-client, three-bot scenario with 3.8 seconds of warm-up, four matches per build completed all 12 shots and recorded exactly 120 fragment strikes. Median second-contact latency fell from 407 to 294 ms. During the 6.5-second sampling window, the bot threads used a median 5.32 CPU seconds before and 1.61 after. They reached active play much sooner. This is primarily a startup comparison.

There was a reason to keep investigating. With two clients and no bots, the median second contact went from 158 to 175 ms across two matches per build. With six clients it went from 314 to 203 ms. Each comparison is sensitive to the particular damage pattern and CPU scheduling. The early 16-second warm-ups did not yield a comparable sample. One shooter lost its gun and other runs began without the expected rounds.

[First-round match details](performance-queue-stage1-matches.csv) · [First-round fixed replays](performance-queue-stage1-replays.csv)

## Verification and reproduction

The targeted test runs passed 284 distinct Rust tests and 62 client tests. Eleven Rust cases were ignored. Checks included mass after rollback, severing, ammunition, wounds, lag compensation, bot seats, match restart and the last blood state at two clients after 60 rapid changes, including a client joining the feed mid-update. These were selected suites. The launcher also completed a 12-shot smoke test with an older seed binary. The previously reported Deathmatch kill-credit failure was not rechecked. The final release server contained the checked-in browser binary.

### Deterministic combat

Nine alternating pairs per fixture gave these median wall times. All three ordered strike and final state fingerprints matched across the two builds, as did the 16 extra seeds in the chain sweep. These fixtures run without WebSocket subscribers, so they do not measure snapshot pacing.

| Fixture | Before | Final | Reduction |
|---|---:|---:|---:|
| Bare body, 60 fragments | 120.4 ms | 100.0 ms | 17% |
| Power armour, 60 fragments | 188.7 ms | 148.6 ms | 21% |
| Nested explosions, 123 strikes | 200.8 ms | 198.7 ms | 1% |

The full chain changed little in isolation. Most of the improvement seen with connected clients depends on the other work running during combat. [Raw replay pairs](performance-queue-replays.csv)

### Commands

Use Linux, Node 24 and Rust 1.93.1 for the native release builds. Use the checked-in browser core or rebuild it with the wasm32-unknown-unknown target. Copy only the [navigation example](../crates/bots/examples/perf-nav.rs) to the baseline checkout for comparison. Set `BEFORE` to the absolute path of the old checkout at `1a6d6d9`. Run each build command in both checkouts and compare from the new checkout.

```bash
RUSTUP_TOOLCHAIN=1.97.0 bash tools/build-core.sh
cargo build --locked --release -p duel --bin duel --example perf-seed \
  --example perf-chain --example perf-fragments
cargo run --locked --release -p clash-bots --example perf-nav -- --routes

for fixture in perf-fragments perf-chain; do
  taskset -c 2 node tools/perf/fragments.mjs \
    "$BEFORE/target/release/examples/$fixture" "target/release/examples/$fixture" 9
done
diff -u <("$BEFORE/target/release/examples/perf-chain" --sweep | grep '^seed=') \
        <(target/release/examples/perf-chain --sweep | grep '^seed=')
```

The [loopback launcher](../tools/perf/shellshock.sh) writes a separate `server.log` and `result.json` per run. Use a new save per match. The comparisons here used the old fixed-seat seed executable for all servers. Keep the same seed revision to exercise the derived view upgrade. Alternate the order of the builds. Adjust CPU IDs as needed.

```bash
export SEED_BIN="$BEFORE/target/release/examples/perf-seed"
export SERVER_BIN="$PWD/target/release/duel" # alternate with "$BEFORE/target/release/duel"
export FIXED_SEATS=1 HUMANS=2 BOTS=3 KIND=0 HEIGHT_MM=1050
export WARMUP_MS=3800 WINDOW_MS=6500 SERVER_CPU=0 CLIENT_CPU=3
bash tools/perf/shellshock.sh
HEIGHT_MM=1360 bash tools/perf/shellshock.sh
WARMUP_MS=16000 bash tools/perf/shellshock.sh
BOTS=0 WINDOW_MS=5500 bash tools/perf/shellshock.sh
HUMANS=6 BOTS=0 WINDOW_MS=5500 bash tools/perf/shellshock.sh
```

## Where to work next

1. Measure CPU and runnable wait separately at the writer, derived view maintenance and each subscriber. The raw `tail_us` column sums wall time after fragment transaction closures. It includes scheduling and hooks. It cannot identify a database bottleneck by itself.
2. Replay a real chain with subscribers attached and the same starting world on both builds. Pin bots to a recorded action stream to measure steady-state AI separately from the advantage of finishing the map sooner.
3. Test amortizing work that repeats per fragment, starting with the per-client projection of the changed cells. Check explosions that cause death or severing in the middle of the chain. Keep every committed hit in order and verify the next trigger against that state.
4. Collect the same per-round counters on a staging server and correlate them with browser trigger, first visible effect and confirmation times. Only the browser can establish whether shorter server waits improve the feel of play over the internet.
