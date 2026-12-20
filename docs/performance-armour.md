# Faster grenade chains and shorter waits for the next shot

**Follow-up** — [Where the next Shellshock shot waits](performance-queue.md) measures the queue behind each blast, bot navigation and the cost of sending damage updates.

**A rifle strike that set off two grenades fell from 534 ms to 211 ms in a fixed replay.** The ordered log still contained all 123 strikes. The largest stall came from how Clash moved thousands of tissue cells inside one strike. Changing the order of writes within that transaction cut the median time of the slowest fragment from 129 ms to 10 ms in a separate comparison.

In two local Shellshock matches per build with two clients, three bots and one server CPU, the median wait after submitting the **next** shot fell from 885 to 491 ms. The first reply slowed from 52 to 64 ms. The improvement is concentrated in the backlog after an explosion. Half a second still falls well short of responsive arena combat.

This pass starts at [82c3e0b](https://github.com/urcades/clash/commit/82c3e0b), after the [previous grenade and grid work](performance-contention.md). The [first stage](https://github.com/urcades/clash/compare/82c3e0b...373000e) changes armour placement, impact angles, severing and the buoyancy feed. The [second stage](https://github.com/urcades/clash/compare/373000e...68d3531) orders voxel writes and strengthens the test fixtures. The last runtime change is [7cc87e4](https://github.com/urcades/clash/commit/7cc87e4).

## Why one fragment could block the next shot

Clash can acknowledge the primary rifle strike before the grenades finish. Subsequent requests on that session still wait. In the slow replay, a single fragment caused roughly 3,900 tissue edits as a piece of the fighter separated. Grouping removals ahead of inserts still left many keys out of order within each group.

The [pinned Fold3 transaction implementation](https://github.com/flowercomputers/bog/blob/81cc0704ad7f4d69d1255e05b4145428697577b7/src/store/txn.rs#L613-L724) reads the previous value when writing a row. A read after an out-of-order write can force a merge of pending edits. Repeating that on a growing set of edits can make the total work quadratic. Time spent entering the writer or returning from commit misses this cost.

Clash now collects tissue edits through the connectivity walk, sorts them once by key and writes them before the first live reads for swelling and release. Armour edits are sorted separately. The sorts are stable, so a crush followed by deletion of the same cell stays in that order. The impact log retains physical contact order. Scratch space grows with the edits in one strike. Each strike still gets its own transaction. Fragment counts, collision tests, wound and bleeding rules, input cadence and network protocol are unchanged.

### Isolating the write order change

Seven alternating pairs on one CPU with `CLASH_STATS=1` compared the first stage against the final build. These are medians of the [individual observations](performance-ordered-phases.csv). Each row measures a different interval.

| Measurement | First stage | With ordered writes |
|---|---:|---:|
| Whole chain | 397.6 ms | 216.4 ms |
| Slowest fragment in each chain | 129.1 ms | 10.3 ms |
| Damage work across 120 fragments | 189.1 ms | 64.2 ms |
| Setup across 120 fragments | 55.0 ms | 49.0 ms |
| Of which armour | 25.8 ms | 22.0 ms |
| Contact across 120 fragments | 30.4 ms | 28.9 ms |
| Writer entry across 120 fragments | 0.092 ms | 0.091 ms |
| Finalization across 120 fragments | 7.8 ms | 7.4 ms |

One optimized run still had a 49.8 ms fragment. The phase counters cover successful fragment transactions. The whole chain also includes the rifle, tracing rays and both blasts. Never add the two grenade log durations together. The outer timer includes the inner explosion.

## Deterministic replays

Each comparison uses one warm-up pair and nine alternating timed pairs of release binaries, pinned to CPU 0. Times exclude fixture construction and hashing. Reductions compare medians. Wins count pairs where the new binary finished sooner.

| Case | Previous pass | Final | Reduction | Wins |
|---|---:|---:|---:|---:|
| 60 hits, bare | 133.8 ms | 112.8 ms | 15.7% | 8/9 |
| 60 hits, power armour | 273.5 ms | 182.2 ms | 33.4% | 9/9 |
| Rifle and two grenades, power armour | 533.7 ms | 211.1 ms | 60.4% | 9/9 |

[Final replay samples](performance-ordered-replays.csv) · [First-stage replay samples](performance-armour-replays.csv)

The first-stage comparison against the same baseline, measured separately, gave these results. Each trial has its own baseline to make run-to-run variation visible.

| Case | Previous pass | First stage | Reduction | Wins |
|---|---:|---:|---:|---:|
| 60 hits, bare | 138.5 ms | 120.5 ms | 13.0% | 7/9 |
| 60 hits, power armour | 277.3 ms | 180.5 ms | 34.9% | 9/9 |
| Rifle and two grenades, power armour | 522.8 ms | 376.7 ms | 27.9% | 8/9 |

The 60-hit fixtures stop before blast damage. The [nested Ring fixture](../game/examples/perf-chain.rs) starts at rifle contact. After 16 fragments a second belt grenade fires all 60 fragments and blasts the target. The original grenade then finishes its remaining 44 hits and blast. This exercises reuse of a body changed by another explosion between two hits.

The harness rejects changed hit counts, strike order or state fingerprints. The fixed chain matched `order=19a676ee35c75e1f` and `state=255439a17dfc1afa` across builds. The chain checks strikes, explosions and 22 tables covering tissue, equipment, wounds, blood, vitals and other effects. All 16 additional strike-time seeds matched across builds. Fifteen produced 123 strikes and one produced 62 when only one grenade went off. These Rust fingerprints are regression checks for the same toolchain and platform. They cannot prove equivalence for all matches.

## What else changed

| Work | Implementation and checks |
|---|---|
| [Worn armour](../game/src/strike/fragment_armour.rs) | For one target in one burst, reuse the placed armour cells. Consume committed `item_voxels` changes under the writer, including changes from nested explosions. Compact deletions and update marks and pushed cells. Rebuild on insertions, missing keys, geometry, pose, ownership, heavy plate, material or tuning changes, or subscription failure. Compare against fresh placement after updates, rollback, rotation and equipment changes. |
| [Impact angle](https://github.com/urcades/clash/commit/57c63b4) | Scan posed cells once at first contact. A 125-bit mask deduplicates the 5 × 5 × 5 neighbourhood used for the surface normal. A standalone power armour probe fell from 432 to 11.6 µs per query. All 36,028 forward and reverse comparisons matched. |
| [Severing](https://github.com/urcades/clash/commit/e4af0df) | Count intact tissue by part and stop testing a skin bridge once the threshold is known. Keep the connectivity walk. An 8,614-cell intact fixture fell from 1,132 to 529 µs. With 45% cut it fell from 970 to 593 µs. Checks included 100 generated inputs. |
| [Buoyancy feed](https://github.com/urcades/clash/commit/2f0d42e) | Sum mass and volume in the same pass over tissue, armour and carried items. Damage can wake this feed even on dry ground. A six-fighter power armour frame fell from 7.97 to 3.82 ms, with matching output bytes for all five suit configurations. This measures feed work, separate from writer latency. |

The standalone probes isolate operations. Their savings overlap with the integrated results and cannot be added together. The armour cache depends on [Fold3 publishing changes before the next writer starts](https://github.com/flowercomputers/bog/blob/81cc0704ad7f4d69d1255e05b4145428697577b7/src/store/subscribe.rs). Check that contract when upgrading the store. The few material rows in use are read directly to avoid accumulating subscriptions on a rarely changed table.

## What the shooter sees in Shellshock

With no bots and equal fragment counts, the median reply to the second shot went from **425 to 146 ms** with two clients and **649 to 281 ms** with six. With three bots on one CPU, 8 of 24 contacts still took over 100 ms, down from 15. On three CPUs the old server applied 510 fragment strikes and the new server applied 240. That difference in workload prevents attributing the full latency gap to code or CPU allocation. The torso controls triggered no fragment strikes. No contact reply in those controls took over 100 ms. All 240 shots across the final 20 matches received both acknowledgements without socket errors.

The delay shows up in the fire acknowledgement itself. With three bots on one CPU the median **second trigger to fire acknowledgement** fell from 1,002 to 594 ms. The next few replies arrive progressively faster as the queue drains. The table shows the median milliseconds from each trigger to the matching damage reply, including flight, in those same matches.

| Build | Shot 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Old | 174 | 1,006 | 896 | 780 | 665 | 551 | 440 | 324 | 212 | 128 | 125 | 126 |
| New | 185 | 612 | 502 | 384 | 268 | 182 | 128 | 129 | 139 | 133 | 133 | 132 |

[All 20 final matches with per-shot timings](performance-ordered-matches.csv) · [All 20 first-stage matches](performance-armour-matches.csv)

Each line pools two fresh Yard matches, 12 shots each, with build order reversed on the second trial. Old is `82c3e0b`. New includes both stages. The columns labelled First and Second give median **contact-to-reply** times for the respective shot. The contact p95 is the second-highest of 24 replies by nearest rank. Counts and maxima span both matches. CPU is median server usage as a percentage of one logical CPU.

| Aim | Clients | Bots | CPUs | Build | Fragment writes | First ms | Second ms | Contact p95 ms | Max ms | Over 100 ms | Confirmation p95 ms | CPU % |
|---|---:|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Belt | 2 | 3 | 1 | Old | 240 | 52.0 | 884.7 | 879.2 | 890.2 | 15 | 1000.0 | 89.1 |
| Belt | 2 | 3 | 1 | New | 240 | 63.7 | 490.9 | 462.5 | 569.0 | 8 | 586.7 | 90.8 |
| Belt | 2 | 3 | 3 | Old | 510 | 39.8 | 1021.6 | 1039.3 | 1161.6 | 16 | 1161.3 | 106.8 |
| Belt | 2 | 3 | 3 | New | 240 | 30.1 | 101.4 | 92.5 | 110.4 | 1 | 213.9 | 87.2 |
| Belt | 2 | 0 | 1 | Old | 240 | 49.4 | 424.8 | 383.9 | 465.6 | 7 | 504.7 | 16.0 |
| Belt | 2 | 0 | 1 | New | 240 | 28.9 | 145.5 | 124.7 | 166.3 | 2 | 246.0 | 10.6 |
| Belt | 6 | 0 | 1 | Old | 240 | 36.1 | 648.6 | 636.7 | 660.6 | 11 | 758.4 | 21.7 |
| Belt | 6 | 0 | 1 | New | 240 | 33.8 | 280.6 | 223.3 | 337.8 | 5 | 345.4 | 15.2 |
| Torso | 2 | 3 | 1 | Old | 0 | 44.1 | 8.8 | 51.5 | 76.4 | 0 | 173.6 | 77.5 |
| Torso | 2 | 3 | 1 | New | 0 | 40.9 | 11.0 | 34.5 | 48.6 | 0 | 156.1 | 82.2 |

- `fired` measures trigger to fire acknowledgement. `shot` starts when the client sends the contact path after simulated rifle flight. `confirmation` spans trigger through the authoritative shot reply. These measure separate experiences. A fast fire acknowledgement can still precede a long wait for damage.
- The clients send stationary poses every 33 ms. One rifle shoots across about 103 m at 850 m/s. The harness waits for flight before sending each nine-sample path. Flight takes about 121 ms and sets the effective minimum shot interval even though the loop targets 110 ms. Aim starts at 1,050 or 1,360 mm above the target's feet and rises 15 mm per shot.
- A fragment write is one successful strike transaction, which can edit many voxels. Even with fixed human seats and clear weather, bots move and grenade patterns depend on strike time. Larger hit counts can mean more fighters took damage. Equal counts alone do not guarantee identical tissue damage.
- The first-stage trial fixed only the first two seats. With six clients, two matches per build produced 240 vs 480 fragment writes. Contact p95 rose from 635 to 1,102 ms. Additional players could spawn within the blast. That comparison is retained in the first-stage CSV. For the final trials all six player starts were fixed and checked.
- The CSV also records the summed time Linux threads spent runnable while waiting for a CPU, from `/proc/<pid>/task/<tid>/schedstat`. Only threads present at both endpoints are included. Their waits can overlap and do not measure database lock time. Empty instrumentation cells mean the counter was unavailable or no fragments ran.

These are short, local loopback runs with the real server and scripted WebSocket clients. They measure neither network transport to production nor browser rendering. The fixed replays give the strongest evidence of a code improvement. The live samples show the size of the remaining stalls and should not be used to predict a production percentile. Deathmatch was outside this timing sample.

## Next measurements

1. **Separate scheduling from commit work.** In the final one-CPU bot matches the 120 fragment transactions per match spent a median 0.14 ms entering the writer and 193 ms after the damage closure. That latter interval includes cleanup, derived views, commit, hooks and time off CPU. The three-CPU runs with the same number of hits spent 32 ms there. Measure elapsed and thread CPU time around each phase and repeat with zero, one and five additional viewers. This distinguishes scheduling delays from per-viewer work.
2. **Profile bot CPU on a repeatable path.** The bot threads consumed about 5.1 CPU seconds per 6.5 seconds in the final one-CPU belt tests. Capture their movement and replay the same grenade seeds before comparing navigation, visibility or weather costs. Extra cores look useful, but bot positions and tissue damage vary. Check the deployed process's actual CPU quota before sizing it.
3. **Measure the production input queue.** Record timestamps by round ID for receipt, authoritative commit, outbound enqueue, browser receipt and first rendered feedback. Keep movement, triggers and damage events distinct. If a session queues behind the burst even with spare CPU, investigate moving ordered follow-up resolution off the socket reader. Gate that change on the same strike, wound and inventory checks and tests for simultaneous shooters.

## Reproduce

Use Linux with the same toolchain for both builds. These runs used Rust 1.93.1 and Node 24.24.0. Use separate checkouts and build directories. In a disposable checkout of `82c3e0b`, copy the two fixture files `game/examples/perf-chain.rs` and `game/examples/perf-seed.rs` plus `tools/perf` from this branch. Leave the server and libraries at the baseline revision. Build in each checkout, then run the comparisons from the new checkout. Set `BEFORE` to the baseline checkout's absolute path. Adjust CPU numbers for the machine.

```bash
cargo build --locked --release -p duel --bin duel --example perf-chain \
  --example perf-fragments --example perf-seed

for fixture in perf-fragments perf-chain; do
  taskset -c 0 node tools/perf/fragments.mjs \
    "$BEFORE/target/release/examples/$fixture" "target/release/examples/$fixture" 9
done

diff -u <("$BEFORE/target/release/examples/perf-chain" --sweep | grep '^seed=') \
        <(target/release/examples/perf-chain --sweep | grep '^seed=')
CLASH_STATS=1 taskset -c 0 target/release/examples/perf-chain
```

For the isolated ordering test, use `373000e` as the earlier build and alternate the final command on both builds for seven pairs. Read `max` as the larger of the two fragment maxima. Sum the other per-fragment counters across both bursts. `armour` is part of `setup`. Use the final `case=chain` line for wall time.

Run each server scenario separately in both checkouts. The [launcher](../tools/perf/shellshock.sh) creates a fresh temporary save and prints the path for `server.log` and `result.json`. The benchmark used the same fixed-seat seed helper for both servers. For each scenario run old then new, then repeat in reverse order. Save the starting poses, fragment counts and all per-shot values.

```bash
export FIXED_SEATS=1 KIND=0 WARMUP_MS=3800 CLIENT_CPU=3
export HUMANS=2 BOTS=3 HEIGHT_MM=1050 WINDOW_MS=6500 SERVER_CPU=0
bash tools/perf/shellshock.sh
SERVER_CPU=0,1,2 bash tools/perf/shellshock.sh
BOTS=0 WINDOW_MS=5500 bash tools/perf/shellshock.sh
HUMANS=6 BOTS=0 WINDOW_MS=5500 bash tools/perf/shellshock.sh
HEIGHT_MM=1360 bash tools/perf/shellshock.sh
```

## Test status

Across three targeted Rust test runs, 210 passed, 14 were ignored and one failed. Coverage includes comparing staged edits with direct commits, repeated keys, subscription changes, live derived views, severing, paint, armour, wounds, lag compensation and bot spawning. `cargo check --locked -p duel --tests --examples` passed with warnings. The full repository suite was not run.

The [Deathmatch kill-credit assertion](https://github.com/urcades/clash/blob/82c3e0b/game/src/dm.rs#L2554-L2556) also failed when run against the unchanged baseline library. The fixture expects no credit for a fall nine seconds after a blow. It sets the attacker to the victim, so the [existing self-inflicted death rule](https://github.com/urcades/clash/blob/82c3e0b/game/src/dm.rs#L231-L235) gives fighter 2 credit regardless of the five-second window. This pass leaves scoring and the assertion unchanged.
