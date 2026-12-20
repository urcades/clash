# Can the next round land within 50 ms?

The [next comparison](performance-pacing.md) tests overlapping rifle flights, compact inventories and bot scheduling.

**The second hit came back within 50 ms of contact in all 14 qualifying two-CPU volleys on the revised build in the second code comparison.** At 28.3 m with no bots it also came back within 50 ms of the trigger in all six volleys. This is a local Shellshock stress test. A later burst of stalls in one of those six matches means a consistent 50 ms response remains open.

## Two CPUs, both grenades

The [second comparison](performance-two-core-second.csv) reran the reference against all the changes through [13059c2](https://github.com/urcades/clash/commit/13059c2). Each server had two WebSocket clients. The table reports the reference followed by the revised build. Latencies are medians in ms except for p95, which pools all twelve contacts from each qualifying volley using nearest rank. Each of the two grenades caused 60 authoritative fragment strikes between the first and second rifle blows.

| Range and bots | Qualifying / attempts | Second contact | Second confirmation from trigger | Second contacts ≤50 ms | All contacts ≤50 ms | Contact p95 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 102.5 m, 3 bots | 7/9 → 8/9 | 28.1 → 15.2 | 149.4 → 138.0 | 5/7 → 8/8 | 82/84 → 96/96 | 24.3 → 21.5 |
| Same range, matching pairs only | 6/9 → 6/9 | 17.7 → 23.6 | 138.8 → 145.0 | 5/6 → 6/6 | 71/72 → 72/72 | 24.3 → 21.4 |
| 28.3 m, no bots | 6/6 → 6/6 | 12.4 → 3.1 | 46.5 → 38.0 | 5/6 → 6/6 | 62/72 → 66/72 | 327.9 → 79.6 |

**The bot matches give stronger evidence for meeting the budget than for improving the median.** Six pairs qualified on both sides. In those pairs the median second contact increased by 5.9 ms. The revised build's eight qualifying second contacts were 41.8, 49.5, 40.1, 10.0, 20.4, 3.8, 7.1 and 2.2 ms. Both builds completed eight valid volleys out of nine. One valid reference volley had 120 total fragments but no matching chain between the first two rifle blows. One reference attempt failed an assertion. One candidate shooter flinched and the client did not complete its volley. All attempts are included in the data.

**At close range, the second confirmation met 50 ms from the trigger in 3/6 → 6/6 volleys.** The first confirmation moved from 52.6 to 48.0 ms. Across *every* trigger, 53/72 → 62/72 confirmations met 50 ms. One volley per build accounted for all contacts over budget in this group. In the slowest reference contact the third shot took 650.9 ms, including 447.6 ms before dispatch. On the revised build, the eighth shot of pair one took 167.1 ms. Its server trace measured 11.9 ms before dispatch and 144.7 ms in the primary handler, well after the grenade work had finished. This is why the benchmark now retains the dispatch and handling times for all twelve rounds.

### Where the delay remains

| Range and bots | First follow-up | Follow-up CPU | Runnable wait | Second contact dispatch | Second handler | Second fire acknowledgment |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 102.5 m, 3 bots | 130.6 → 115.5 | 92.6 → 87.9 | 35.5 → 20.7 | 25.0 → 11.0 | 2.7 → 2.5 | 147.9 → 135.6 |
| Same range, matching pairs only | 119.5 → 122.8 | 91.9 → 87.4 | 25.8 → 24.3 | 15.1 → 21.2 | 2.5 → 2.9 | 137.2 → 142.8 |
| 28.3 m, no bots | 95.7 → 90.1 | 81.3 → 82.0 | 7.4 → 8.8 | 9.2 → 0.1 | 2.8 → 2.4 | 43.9 → 31.2 |

These medians are independent. In the long-range candidate matches the second fire command spent a median 131.5 ms awaiting dispatch and 0.32 ms in the fire handler. The client already predicts the outgoing round. Faster fire acknowledgment alone would not confirm a hit.

In the close-range outlier, the eighth shot spent 45.3 ms setting up the strike, 47.4 ms finding contact, 12.7 ms resolving damage and 39.1 ms in transaction cleanup and commit. Armour work accounted for 42.7 ms **within** setup. Those are wall times and include interruptions. The data do not identify a single cause. The next useful trace would separate CPU, descheduling and blocking inside the primary strike, especially during armour reads, contact and commit. The current CPU counters bracket only follow-up work.

## One CPU still queues the next shot

The [single-CPU comparison](performance-two-core-one.csv) used the original 102.5 m seats with three bots. Only two of six reference attempts and four of six revised attempts produced complete volleys with the specified double chain. **Neither build had a qualifying second contact inside 50 ms.** The four revised contacts were 113.3, 94.9, 123.7 and 843.4 ms. Median first follow-up was 202.2 ms, with medians of 97.9 ms on CPU and 104.4 ms runnable. The second shot waited 113.5 ms for dispatch and took 3.4 ms to handle.

The double-chain median went from 235.6 to 118.5 ms. That comparison is fragile. Only pair six qualified on both builds. It went from 405.2 to 843.4 ms, including 838.0 ms before dispatch on the candidate. Across all valid workloads the median second contact also increased, from 77.6 to 118.5 ms. The last pair overlapped the start of the compiler comparison on other server CPUs and shared the client CPU. The single-CPU data do not establish a speedup. They show how little time a busy session has left to answer another shot.

## The deployment compiler settings

The [flags comparison](performance-two-core-flags.csv) holds game code fixed at 13059c2. Here `before` means the regular release and `after` means the same Rust code rebuilt with fat link-time optimization, a single code generation unit and stripped symbols as in the [Dockerfile](../Dockerfile). These were local executions of both binaries, with the same new seed helper and two server CPUs. The production site and container were untouched.

At 28.3 m with three bots, three regular releases and two whole-program builds produced the double chain in five attempts each. The latter confirmed the second hit 37.5 and 41.7 ms after the trigger. Only pair four qualified on both sides. In that pair the second confirmation took 37.3 → 37.5 ms. A separate regular release volley took 635.6 ms after contact on shot two. The large difference in pooled latency depends heavily on that one volley. Pair one overlapped the end of the single-CPU comparison, on separate server CPUs with a shared client CPU.

Removing the bots produced four matching double-chain pairs. Median second confirmation from the trigger was 38.5 → 37.1 ms. Median CPU time for the first follow-up was 73.0 → 68.7 ms. Both builds met the post-contact target on 48/48 shots. Across all triggers, 42/48 → 45/48 confirmations were within 50 ms and trigger-to-confirmation p95 was 64.5 → 52.0 ms. Keep the current deployment flags. This test does not establish end-to-end latency on the deployed host.

## What to test next

Start with the CPU quota and runnable wait on the deployed host. On a staging copy, replay the same workload on one and two dedicated CPUs. Compare the same shot positions, bot counts and burst counts. Record the time from input through the corresponding rendered damage frame. The measurements here stop at the WebSocket client. In parallel, trace the occasional slow primary strike separately from work queued behind a prior explosion. Those stalls occurred even without bots.

## Which clock matters?

A 102.5 m rifle shot at 850 m/s spends about 121 ms in flight. The server can use that time to finish the previous shot. At 28.3 m the client waits only 34 ms for flight. A 50 ms **trigger-to-confirmation** target then leaves about 16 ms for everything else. A 50 ms **contact-to-reply** target allows a further 50 ms after the client reports the contact.

These clocks also differ from the cost of the first shot's **follow-up**. After the database accepts that primary strike, the session can queue its reply. It still resolves the resulting explosions in order before dispatching the next input. A trigger or contact sent during that work spends time in the queue. Adding the two waits would double count some of the same interval. [The earlier investigation](performance-burst.md) describes the ordering constraints.

The [Yard fixture](../game/examples/perf-seed.rs) puts the shooter at anchor 5 for the original test and anchor 2 for the new test. Both aim at anchor 1. At close range it rotates both fighters by 589 mrad to keep the horizontal impact angle. The shorter path changes the vertical angle. Five calibration volleys on the reference at initial heights 1030, 1040, 1048, 1055 and 1060 mm produced one, two, one, one and zero detonations respectively. Those were geometry probes with a short warm-up. The timed comparisons retain the usual 3.8 s warm-up.

The [synthetic client](../tools/perf/shellshock.mjs) still waits for a round to reach its target before starting the next trigger, with a minimum period of about 110 ms. That means about 121 ms between contacts at long range and 110 ms at close range. The rifle's minimum cycle is 83 ms. Overlapping flights, moving human players, browser frame time and Internet transit remain unmeasured.

## What changed in the server

The reference is [599f9f6](https://github.com/urcades/clash/commit/599f9f6). The previous release artifact came from [ddc99f8](https://github.com/urcades/clash/commit/ddc99f8). Only reports and summary tooling changed between them.

### First build · [084bf1c](https://github.com/urcades/clash/commit/084bf1c)

- [Strike resolution](../game/src/strike.rs) reads a fighter's committed inventory once per strike. It reuses the ordered grenade slots and lodged items. Fuse checks and queries that need the current transaction still read them at the point of use.
- A strike that cannot drive a rib or a skull fragment inward skips the associated projections. A torso bruise can still press a broken rib into a lung. A head bruise alone cannot drive the skull inward.
- The [feed workers](../game/src/feeds.rs) drain tuning, body, profile and baseline changes together and build the affected character frames from a shared snapshot. The inventory worker also detects rack changes on both sides of a move. Repeated character or rack updates may wait up to 8 ms plus scheduling delay. Intermediate appearances may be superseded.
- The [WebSocket writer](../crates/kit/src/ws.rs) can take up to 16 queued voxel frames or 32 KiB in one handoff. Oversized frames travel alone. Each frame retains its own payload, ordering and negotiated compression. A client joining mid-burst receives only epochs later than its snapshot. The existing 4 ms voxel drain stays in place.

### Second build · [13059c2](https://github.com/urcades/clash/commit/13059c2)

- For sparse hits, index the handful of effects into the already sorted placements. Large cuts retain the direct map lookup. After severing, one pass counts remaining cells and intact lung tissue by side, collects fracture inputs and retains the cells needed for signal propagation. Keep a representative of every surviving part even when it contains no working nerve or bone.
- Partition nearby cells before sorting the chosen bruises or tears. The unique voxel key still breaks distance ties. Grenade fragments discard their response, so skip computing the unused shove vector there. Ordinary shots still return their shoves.
- Even an internal growth counter that changes no character frame starts the worker's pacing interval. An empty poll leaves it ready for the first update.

The physical injury model, projectile speed, bot behavior, database schema and pinned Fold3 revision are unchanged. Each hit still commits separately. Later fragments can encounter a different body or start another explosion.

## What the first comparison showed

The [first trials](performance-two-core-first.csv) illustrate why a median alone is risky. At 102.5 m with three native bots, 6 of 10 reference attempts and 8 of 10 candidates delivered complete volleys. Four and seven respectively met the double-detonation condition. Median second contact was 44.8 → 15.8 ms in those groups, but only two pairs qualified on both sides. Those pairs gave **44.8 → 42.3 ms**. Across all valid workloads, second contact went from 29.1 to 35.1 ms.

One first-build match took **794.8 ms** on the second contact. The first shot spent 217 ms in the primary handler and 708 ms in follow-up, including 371 ms on CPU and 299 ms runnable. The second contact then spent 786 ms awaiting dispatch and 4.8 ms in its own handler. The pooled double-detonation contact p95 rose from 40.7 to 225.0 ms. This sample does not establish a consistent latency reduction.

At 28.3 m with no bots and a single grenade, the first three pairs gave 5.9 → 6.0 ms from contact and 40.0 → 41.2 ms from trigger. Both builds kept all six second confirmations inside 50 ms. This lighter workload measures ordinary confirmation once the queue has cleared.

## How to read the data

Each local Linux trial uses a fresh Yard save, two stationary WebSocket players and twelve rifle shots. The launcher alternates which binary goes first between pairs. The two-CPU server uses logical CPUs 0 and 1, the one-CPU server uses CPU 4, and the Node client uses CPU 3. The host exposes five logical CPUs under a four-CPU quota. Compiles and tests could run on CPUs 2 and 4 during the two-CPU comparisons. The compiler used CPU 2 during the one-CPU test. Host contention remains possible. The recording window after warm-up is 6.5 s with bots and 5.5 s without them. Native bots play normally and fragment directions depend on strike time.

The [launcher](../tools/perf/volley.py) checks starting poses, 12 fire acknowledgments, 12 shot replies, matching handler counts, target changes and errors. Invalid attempts remain in the CSV. The [summary](../tools/perf/volley-summary.py) requires 120 timed and completed fragment hits and two 60-hit bursts between the first two rifle blows for `double`. The `single` group requires 60 total and one such burst. Other valid workloads appear in `all` and in their own groups. Paired rows require both runs to qualify for the same group. CPU and runnable totals cover the whole server window. Runnable time sums the waiting of threads present at both samples, so it can exceed wall time. The tables above use the session counters from the first shot's follow-up. The CSVs retain per-round dispatch and reply counters for all twelve shots and triggers. Earlier trials used the same server traces, with the extra columns reconstructed from each saved trial log and matched to the original client timings. A missing timer is blank.

## Isolated simulation cost

The [replay measurements](performance-two-core-replays.csv) use fixed inputs without sockets. The nested chain makes 123 ordered strikes, including 120 fragment hits. Each other fixture makes 60. The table shows median wall milliseconds over nine alternating pairs after a warm-up. Compare within each row because reference timings varied between runs.

| Comparison | Nested chain | Bare target | Power armour |
| --- | ---: | ---: | ---: |
| Reference → first build | 162.9 → 146.3 | 65.7 → 70.3 | 83.7 → 87.9 |
| Reference → second build | 180.2 → 173.0 | 72.1 → 69.0 | 93.0 → 76.8 |

The second build reduced the median by 4.0%, 4.2% and 17.4% respectively. The first build regressed on both single bursts. These are small samples on shared hardware and several trials had large outliers. Every pair matched the reference's hit counts, strike order and selected state fingerprints. Both builds also matched all 16 seeds in the separate chain sweep. These checks include the injury and inventory tables in [perf-chain](../game/examples/perf-chain.rs). They cannot establish equivalence for all possible inputs.

I also tried the host's jemalloc with the **first** build. In seven paired runs the chain went from 145.8 to 165.2 ms, bare targets from 76.0 to 81.3 ms and power armour from 86.1 to 88.1 ms. The branch keeps the original allocator.

## Regression coverage

The final focused Rust game suite passed 385 tests with 10 ignored. It covered both signal paths, severing, damage projections, grenade slot ordering, injuries, bot entry, inventory and join behavior. The kit package passed 14 unit tests and 3 integration tests with 1 ignored. All 101 selected Node tests for ammo, armour, guns, hit prediction and networking passed. Cargo checked the game library, tests and examples. The release servers contained the checked-in WebAssembly. The full repository suite and a deployed playtest remain unverified. The [previous pass](performance-burst.md) describes unrelated Deathmatch test failures outside this selection.

## Reproduction

Use Linux with Rust 1.93.1 and Node 24.24.0. Use the reference at 599f9f6 and the latest performance branch with the 13059c2 runtime, retaining the checked-in WebAssembly. Run the following from the performance branch with `BEFORE` pointing to the reference checkout. The examples use the same new seed binary on both servers. The first long-range comparison used the original seed helper with the same starting poses. To repeat the first comparisons, use 084bf1c as the candidate server with 10 long-range pairs and three close pairs at 1050 mm without bots. Use the new seed binary for the adjacent seats. The trial CSVs preserve individual errors.

```bash
build_server() {
  cargo build --locked --release -p duel --bin duel --example perf-seed \
    --example perf-chain --example perf-fragments
}
(cd "$BEFORE" && build_server)
build_server
old="$BEFORE/target/release"
new="$PWD/target/release"
for example in perf-chain perf-fragments; do
  taskset -c 0 node tools/perf/fragments.mjs \
    "$old/examples/$example" "$new/examples/$example" 9
done
diff -u <("$old/examples/perf-chain" --sweep | grep '^seed=') \
        <("$new/examples/perf-chain" --sweep | grep '^seed=')

run_volley() {
  SERVER_CPU=0,1 CLIENT_CPU=3 taskset -c 3 python3 tools/perf/volley.py "$@"
}
seed="$new/examples/perf-seed"
run_volley "$old/duel" "$new/duel" "$seed" --pairs 9 --case 2,3,1050 > bots.csv
run_volley "$old/duel" "$new/duel" "$seed" --close --pairs 6 --case 2,0,1040 > close.csv
SERVER_CPU=4 CLIENT_CPU=3 taskset -c 3 python3 tools/perf/volley.py \
  "$old/duel" "$new/duel" "$seed" --pairs 6 --case 2,3,1050 > one.csv
python3 tools/perf/volley-summary.py bots.csv
python3 tools/perf/volley-summary.py --paired bots.csv

CARGO_TARGET_DIR=target/container-flags CARGO_PROFILE_RELEASE_LTO=fat \
  CARGO_PROFILE_RELEASE_CODEGEN_UNITS=1 cargo build --locked --release -p duel --bin duel
strip -o target/stripped-duel target/container-flags/release/duel
run_volley "$new/duel" "$PWD/target/stripped-duel" "$seed" \
  --close --pairs 5 --case 2,3,1040 > flags.csv
run_volley "$new/duel" "$PWD/target/stripped-duel" "$seed" \
  --close --pairs 4 --case 2,0,1040 > flags-quiet.csv
```
