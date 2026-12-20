# Clash latency during grenade chains and grid saves

**Follow-up** — [Faster grenade chains and shorter waits for the next shot](performance-armour.md) measures the full two-grenade sequence, including blast damage, and tests ordered Fold3 writes with up to six clients.

**A fixed 60-hit burst took 44% less time against a bare fighter and 27% less against power armour.** Both cases finished sooner in all nine paired comparisons, with identical strike and state fingerprints. In two Shellshock pairs where both builds triggered two explosions, the next shot still took 403–462 ms to confirm. That remains too long for an arena shooter.

The biggest remaining opportunity in these traces is inside each strike and around commit. The new instrumentation found very little time entering Fold3 writes. Keep the grid durability fixes and measure a larger match under heavy weather before changing when saves commit.

**Scope.** This compares [the previous performance pass](performance-follow-up.md) at [c3ee6d8](https://github.com/urcades/clash/commit/c3ee6d8) with [the integrated changes](https://github.com/urcades/clash/compare/c3ee6d8...845c663). All timings are local. No schema, network protocol, input cadence, fragment count or damage rules changed. The server still commits each strike separately, sends the primary result on commit and resolves subsequent explosions in order.

## Why the next shot can stall

A rifle hit on a worn grenade can occupy the same session for two bursts. Each can trace 3,000 rays and apply up to 60 close hits **per target**. Returning the primary hit early helps the shooter see the first result. Further input can still queue while the server places tissue, evaluates armour, changes wounds, checks limb connectivity and publishes transactions. A fast database commit alone cannot clear that queue.

| Change | What it preserves | Where to review |
|---|---|---|
| Build two levels of conservative boxes over consecutive groups of posed voxels. Test individual cells only inside intersected boxes. | Ray order, strict tangency, floor and cover checks, nearest contact and distance | [Ray culling](https://github.com/urcades/clash/tree/perf/clash-fragments) |
| Keep one target's posed voxels for a burst. Subscribe while holding the writer and apply committed changes before the next strike. | Intervening writes, deletions and rollbacks. A pose change, insertion, inconsistent prior row or broken subscription triggers a fresh read. Armour is placed anew. | [Pose cache](https://github.com/urcades/clash/tree/perf/clash-pose) and [integration](https://github.com/urcades/clash/commit/972dcc9) |
| Reuse ordered tissue for severing, index sparse hits by key, and bound cavity searches by part and x range. | Connectivity uses rest coordinates. Seared rims still see neighbours. Distance, bleeding preference and tie-breaking remain the same. | [Strike processing](https://github.com/urcades/clash/commit/8a0004c) |
| Skip wound frame rebuilds for unrelated item changes, use wound rows already read and release item snapshots before compression. | Lodging, pulling and deleting arrows still update plugs. Pain events keep their existing subscriptions. | [Feeds](https://github.com/urcades/clash/tree/perf/clash-wait) |
| Keep dirty chunks pending on failed writes. Persist the last deletion after evaporation. Separate melt, flames and save timings and log outside the host lock. | A save is still synchronous and due after 20 active steps. The epoch check prevents stale writes after a reset. | [Grid](https://github.com/urcades/clash/tree/perf/clash-save) |

The pose cache relies on the publication order in [the pinned Fold3 store](https://github.com/flowercomputers/bog/blob/81cc0704ad7f4d69d1255e05b4145428697577b7/src/store/subscribe.rs). Changes reach subscribers before the next writer starts. Recheck that contract on upgrades. A nested explosion can queue unrelated voxel changes on an outer subscription. The cache filters them by body and is dropped after that target's burst. It never persists across sessions.

## Same grenade, same fighter

[The replay](../game/examples/perf-fragments.rs) creates a fresh in-memory Ring, moves the thrower away and explodes at the clone's chest with seed 0x5eed. Timing covers the fragment path from ray generation through cleanup. It excludes building the world, verifying results, the separate blast, socket delivery and bot activity. Each sample is a fresh process. Both builds run once to warm up, then alternate order across nine measured pairs.

| Target | Previous median | New median | Reduction | Faster pairs |
|---|---:|---:|---:|---:|
| Bare | 268.6 ms | 151.4 ms | 43.6% | 9 of 9 |
| Power armour | 436.2 ms | 318.7 ms | 26.9% | 9 of 9 |

[Raw replay times in microseconds](performance-fragments.csv). An earlier series overlapped a test rebuild on another CPU. Its median reductions were 53% and 38% respectively. The table uses a separate series with no competing local builds or tests.

Every run produced 60 strikes and the same fingerprints on both builds. One fingerprint covers strike records in key order. The second covers 22 additional tables including tissue, detached pieces, nerve signals, vitals, blood, wounds, deaths and items. Rust's default hash is a same-toolchain regression check. These two inputs cannot establish parity for every shot in the game.

| Target | Ordered strikes | Resulting state |
|---|---|---|
| Bare | `bbe39a9d832425f4` | `20a5d808f895015d` |
| Power armour | `cafaa87009229f47` | `0aeffff35282fb41` |

An isolated check of the ray stage on 8,614 voxels matched contact order and distance across 45 seeded bursts from five origins. The median belt-level search fell from 78.7 to 4.1 ms and the central search from 71.1 to 7.2 ms. Those timings cover only candidate selection. They are already included in whole-burst times.

## Shellshock on Yard

[All individual replies and server measurements](performance-contention.csv) come from two stationary WebSocket clients, fresh saves, clear weather, a 3.8 s warmup and 12 rifle paths per match. Each path starts 15 mm higher than the previous one. Trigger spacing is roughly 110 ms and poses are sent every 33 ms. The 1,050 mm start aims at a belt and 1,360 mm at a torso. Observation lasted 5.5 s without bots and 12 s with three native bots. The release server and bots shared CPU 0. Node ran on CPU 3. No other local build or benchmark ran alongside the matches.

**Reading the results.** A contact starts when the client submits the path after simulated flight and ends at the authoritative `shot` reply. Fire latency runs from trigger submission to `fired`. The two timers overlap. Neither includes rendering or a public network. Percentiles use nearest rank over all replies in a row. CPU is the median server usage across matches as a percentage of one core.

| Start | Bots | Build | Matches | Bursts | Contacts | p50 ms | p95 ms | Max ms | Over 100 ms | Fire p95 ms | CPU |
|---|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Belt | 0 | Previous | 3 | 6 | 36 | 30.8 | 514.6 | 618.6 | 14 | 618.4 | 18.0% |
| Belt | 0 | New | 3 | 5 | 36 | 7.8 | 402.8 | 462.3 | 8 | 463.1 | 13.8% |
| Torso | 3 | Previous | 4 | 0 | 48 | 20.0 | 59.3 | 120.7 | 1 | 53.3 | 70.1% |
| Torso | 3 | New | 4 | 1 | 48 | 20.1 | 48.2 | 80.2 | 0 | 54.1 | 65.9% |
| Belt | 3 | Previous | 2 | 4 | 24 | 875.6 | 1372.3 | 1473.0 | 22 | 1430.9 | 65.3% |
| Belt | 3 | New | 2 | 2 | 24 | 16.5 | 371.3 | 401.1 | 5 | 493.9 | 59.6% |

The number of grenades that go off varies with spawn geometry and events elsewhere in the arena. In the first two pairs without bots, **both** builds produced two 60-hit bursts per match. These are the first six contact replies in each run, rounded to milliseconds.

| Pair | Build | 1 | 2 | 3 | 4 | 5 | 6 |
|---|---|---:|---:|---:|---:|---:|---:|
| 1 | Previous | 41 | 515 | 407 | 305 | 196 | 90 |
| 1 | New | 52 | 462 | 345 | 228 | 110 | 7 |
| 2 | Previous | 31 | 619 | 503 | 383 | 264 | 146 |
| 2 | New | 36 | 403 | 297 | 190 | 83 | 25 |

The first reply was slightly slower in both pairs. The second arrived 52 and 216 ms sooner, respectively, using unrounded times. The delay then fell by about one trigger interval per reply as the queue drained. The third pair produced two bursts on the previous build and one on the new build, which helps the aggregate result. Across all zero-bot 60-hit bursts the median fragment time went from 253 ms (six bursts) to 201 ms (five bursts), excluding blast time.

**The three-bot belt trials are unequal workloads.** The previous build logged two 60-hit bursts in each match and the new build logged one in each. Spawn positions and initial rifle momentum also differed (6,070 versus 6,171). The large drop in p95 cannot be attributed entirely to code. Individual 60-hit bursts took 479–750 ms previously and 378–464 ms now. Both are long enough to delay several inputs.

For the three-bot torso runs, the single logged grenade hit no bodies. Typical contact latency was essentially flat around 20 ms. The observed p95 improved by 11 ms, but these are only four matches per build. All 216 contacts and 216 fire requests received replies, each target received voxel changes and neither build reported a socket error.

The CSV gives replies in arrival order. Columns starting with `fragment_` and ending in `_us` sum the recorded strike phases over all bursts in a match. The `fragment_ms` column covers the entire fragment path. The server counts include background bot events and any events during warmup, so a logged burst may strike zero targets. `target_frames` counts updates received by the target. Frame counts can vary with coalescing. Empty timing fields mean there was no applicable trace. Phase maxima need not come from the same event.

## Where Fold3 time goes

Clash pins [flowercomputers/bog at 81cc070](https://github.com/flowercomputers/bog/blob/81cc0704ad7f4d69d1255e05b4145428697577b7/src/schema/db.rs). Measure the arena database directly. Motion writes use a separate in-memory database. With `CLASH_STATS=1` the server reports wall time in microseconds, including time a thread spent off CPU.

- `stats: grid save` separates building rows, entering the write, mutating rows and returning from the write.
- `stats: slow strike` reports successful ordinary writes taking at least 25 ms. `stats: fragments` sums the successful strike writes for a target and gives the maximum single write. The rest of the burst, including ray culling, is outside those totals.
- `begin` includes synchronization on the graph, retention and writer plus transaction setup. `tail` includes local cleanup, finalization, views, commit and hooks. Neither measures pure lock contention. Do not sum maxima or treat wall time as CPU time.

In 42 instrumented saves, each touching one chunk, the median total was 0.28 ms and the maximum was 8.14 ms. Entry took at most 13 µs. These saves occurred in the three-bot torso matches. None of the instrumented belt matches logged a grid save. The earlier 828 ms interval covering melt, flames and saving did not recur. Small, clear-weather saves cannot rule out a large storm, spill or scheduler stall.

To compare busy matches with quiet ones, sum the 60 write intervals per burst. These are medians for the new build on Yard, in milliseconds. Each column is summarized independently.

| Bots | Bursts | Enter write | Setup including armour | Contact | Damage | Return after closure |
|---|---:|---:|---:|---:|---:|---:|
| 0 | 5 | 0.067 | 74.0 | 34.2 | 24.9 | 47.6 |
| 3 | 2 | 0.070 | 133.1 | 69.8 | 50.1 | 161.7 |

Across all 420 fragment writes, entry totalled 0.482 ms. Setup and the return from the closure together accounted for about 69% of the measured write time. On one busy core, a thread can lose its time slice in any phase. This evidence supports investigating armour preparation and the work around commit before adding a background save queue.

To check the instrument, [the competing writer example](../game/examples/perf-writer.rs) holds an unrelated arena write across the twentieth grid step. On a warmed in-memory run, delays of 0, 50 and 100 ms produced entry times of 0.075, 50.399 and 100.374 ms. All persisted the same grid hash and step. This calibration demonstrates where contention appears in the trace. It does not establish what caused a previous stall.

## Reproduce

Use Linux, the same Rust toolchain on both builds (tested with 1.93.1) and Node 24. Adjust CPU IDs for the host. Build each revision separately. Copy only `game/examples/perf-fragments.rs` into the earlier checkout to give it the same replay. Keep the resulting executables in separate target directories.

```bash
# Run in each checkout.
cargo build --locked --release -p duel --bin duel --example perf-seed --example perf-fragments

# On the new branch, set BEFORE to the path of the earlier executable.
taskset -c 0 node tools/perf/fragments.mjs "$BEFORE" target/release/examples/perf-fragments 9
CLASH_STATS=1 taskset -c 0 target/release/examples/perf-fragments
CLASH_STATS=1 cargo run --locked --release -p duel --example perf-writer

# Alternate checkouts between matches. The script creates a new save for each run.
export SERVER_CPU=0 CLIENT_CPU=3 WARMUP_MS=3800 KIND=0
HEIGHT_MM=1050 BOTS=0 WINDOW_MS=5500 bash tools/perf/shellshock.sh
HEIGHT_MM=1360 BOTS=3 WINDOW_MS=12000 bash tools/perf/shellshock.sh
HEIGHT_MM=1050 BOTS=3 WINDOW_MS=12000 bash tools/perf/shellshock.sh

CLASH_STATS=1 cargo test --locked -p duel --lib -- grid::tests:: pose::tests:: feeds::tests:: \
  lodged::tests:: gun::tests:: grenade::tests:: strike::tests:: sever::tests:: \
  shot::arena_tests:: blood::tests:: organs::tests:: blast::tests::
```

The initial focused run had 140 passes, two failures and eight ignored probes. Both failures reproduced on unchanged main. Two pose tests still expected a six-kilometre coordinate to fail after [Tower raised the limit to 12 km](https://github.com/urcades/clash/commit/09f56c5). They now test both the accepted limit and a position one millimetre beyond it. Only tests changed for this correction. The final targeted run passed all 23 tests, including every pose test, the new collision, tissue, feed and grid checks and the commit-before-reply check. The release build, example checks and intentional replay mismatch check also passed.

## What to tackle next

1. **Split strike setup and measure armour placement.** [`place_armour`](../game/src/strike.rs) scans worn items and their voxel rows, transforms them and clones the tissue vector for combined collision. Try reusing geometry for unchanged item IDs and poses, refreshing damage, ownership, material and tuning changes each transaction. Require exact replay agreement for plate failure, a suit swap and a nested chain.
2. **Trace the time after the write closure.** Compare a match with and without viewers. Attribute time to commit hooks, view updates and thread scheduling before changing Fold3. Capture per-thread CPU alongside wall time. Keep saves synchronous until a matched run shows persistence is the bottleneck.
3. **Measure the next input separately from the first reply.** Record server queue age by round and the client's first visible hit on hardware GPUs. Include a real six-player match, bots, snowfall and a late join in both modes. Test any attempt to interleave queued commands against ordering, ammo, deaths, wound progression and kill credit. Reordering damage to improve the timing number risks changing who wins.
