# The next shot after a grenade chain

[Two-CPU follow-up and close-range tests](performance-two-core.md) cover the next set of server changes and measure shorter flights.

**The second contact after a double grenade detonation fell from 89.7 to 50.1 ms on two CPUs with three bots.** It fell from 291.8 to 100.4 ms on one CPU. These are local measurements starting after bullet flight. On two CPUs the median from trigger through authoritative confirmation was 171.2 ms, including about 121 ms of flight.

The 50 ms goal remains open. The last two-CPU comparison had five qualifying candidate follow-ups at **50.109, 96.118, 10.614, 9.430 and 63.624 ms**. Two beat the budget. Over all 60 contact replies in those volleys, 57 met it, giving a pooled p95 of 48.0 ms. Restricting the comparison to the four pairs that qualified on both builds gives 85.2 → 56.9 ms on the second contact. Small counts matter here.

**The four-CPU run is a reason to test CPU allocation on staging.** Three qualifying candidate matches produced follow-ups in 5.0, 2.2 and 20.0 ms, with all 36 contacts inside 50 ms. Three of six attempts qualified on each build and only one pair qualified on both. In that pair the next hit fell from 86.3 to 20.0 ms. This run had no competing benchmark, so it cannot isolate CPU count from host contention. No production configuration changed.

## Shellshock on the Yard

The last round of tests compares the [previous performance branch](performance-queue.md) with all three rounds of changes below. Each row gives the server CPU count, number of WebSocket clients, number of native bots and observed grenade group. `double` is a pair of 60-hit bursts. `none` is the torso control with no fragment strikes. Times are in milliseconds, before → after.

| CPU / clients / bots / group | First hit | First change | Next hit | Next confirmation | Pooled p95 | Within 50 ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 / 2 / 3 / double | 26.1 → 17.5 | 28.8 → 18.6 | 291.8 → 100.4 | 412.8 → 221.7 | 291.8 → 100.8 | 27/36 → 53/60 |
| 2 / 2 / 3 / double | 17.9 → 19.5 | 18.2 → 21.5 | 89.7 → 50.1 | 210.7 → 171.2 | 80.6 → 48.0 | 54/60 → 57/60 |
| 4 / 2 / 3 / double | 27.7 → 23.3 | 28.1 → 23.6 | 54.4 → 5.0 | 175.6 → 126.4 | 54.4 → 23.3 | 34/36 → 36/36 |
| 1 / 2 / 0 / double | 20.7 → 58.8 | 21.0 → 54.7 | 115.4 → 72.0 | 236.4 → 193.0 | 204.6 → 89.9 | 40/48 → 43/48 |
| 1 / 6 / 0 / double | 23.6 → 19.3 | 20.6 → 20.0 | 181.3 → 55.3 | 302.7 → 176.8 | 146.2 → 51.7 | 42/48 → 45/48 |
| 1 / 2 / 0 / none | 10.8 → 17.4 | 13.4 → 17.3 | 6.9 → 6.1 | 127.9 → 127.6 | 67.8 → 23.2 | 33/36 → 36/36 |
| 1 / 2 / 3 / none | 17.9 → 12.0 | 18.7 → 12.0 | 4.6 → 5.1 | 126.6 → 126.0 | 27.8 → 78.4 | 36/36 → 10/12 |

The single-CPU server has trouble meeting the budget on the shot right after the blast. With three bots, **none of five** qualifying second contacts met 50 ms, even though 53 of the 60 pooled contacts did. With six clients and no bots, two of four second contacts met the budget. The six-client first hit also recovered from the slower second round.

In the no-grenade control without bots the second reply took 6.1 ms. The control with bots produced only one valid candidate match. Two other attempts were interrupted when the shooter flinched or lost the gun. Its pooled p95 rose from 27.8 to 78.4 ms. This control is too small to establish a trend.

The two-client, no-bot grenade case had a first-hit regression. The four candidate first contacts were 152.5, 87.4, 22.4 and 30.2 ms. In the two slowest cases the server spent 112 and 87 ms respectively in the primary handler, before the secondary explosion. The follow-up counters cannot attribute a stall that occurred earlier.

I [reran those four pairs in isolation](performance-burst-recheck.csv), keeping the server on CPU 1 and moving the client to CPU 4. All eight attempts qualified. First contact was 40.3 → 33.7 ms, second contact 116.3 → 47.4 ms, and pooled p95 113.7 → 54.6 ms. The first-contact regression did not repeat. Both builds had 44 of 48 individual contacts within budget. I kept this follow-up comparison separate because the concurrent workload changed.

## Where the wait remains

The following medians cover the qualifying two-grenade attempts from the last round. All times are in milliseconds. The two CPU columns describe the first hit's follow-up on the session thread. Runnable wait is time waiting for a CPU. The remaining wall time can include blocking, clock sampling differences and host scheduling. The fragment tails column sums transaction tails over the whole window. The next fire acknowledgment is measured from the second trigger.

| CPU / clients / bots / group | Build | Follow-up | CPU | Runnable wait | Next dispatch | Next reply | Fragment tails | Next fire ack |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 / 2 / 3 / double | before | 354.0 | – | – | 280.6 | 3.7 | 126.8 | 404.9 |
| 1 / 2 / 3 / double | after | 190.3 | 95.0 | 100.3 | 98.1 | 4.3 | 74.0 | 219.8 |
| 2 / 2 / 3 / double | before | 182.9 | – | – | 85.1 | 2.4 | 35.6 | 208.3 |
| 2 / 2 / 3 / double | after | 150.9 | 98.8 | 43.2 | 47.6 | 2.5 | 27.5 | 168.9 |
| 4 / 2 / 3 / double | before | 152.8 | – | – | 51.9 | 2.3 | 16.4 | 173.3 |
| 4 / 2 / 3 / double | after | 99.8 | 94.3 | 1.8 | 2.6 | 2.1 | 19.1 | 124.5 |
| 1 / 2 / 0 / double | before | 211.1 | – | – | 110.7 | 5.2 | 52.0 | 233.2 |
| 1 / 2 / 0 / double | after | 135.9 | 95.7 | 39.7 | 69.6 | 2.1 | 33.8 | 191.4 |
| 1 / 6 / 0 / double | before | 260.7 | – | – | 176.9 | 4.2 | 94.5 | 298.4 |
| 1 / 6 / 0 / double | after | 150.1 | 91.2 | 61.9 | 50.9 | 4.2 | 49.7 | 173.2 |

With three bots on one CPU, the median follow-up occupied the session for 190 ms. The median CPU measurement was 95 ms and the median runnable wait was 100 ms. Each median is computed independently. The next shot then spent roughly 98 ms awaiting dispatch and 4 ms in the handler. In the two-client runs without bots the follow-up also used about 96 ms of CPU, with about 40 ms of runnable wait. Other activity, including work for the extra fighters, changes the time available to the session.

On two CPUs, median runnable wait dropped to 43 ms while the session still spent 99 ms executing the follow-up. The next handler took just 2.5 ms once dispatched. The bots used 1.74 CPU seconds in the 6.5-second window versus 1.54 on the reference build. On a single CPU their corresponding medians were 1.18 versus 1.74 seconds. Bot decisions and encounters vary. This does not show a universal decrease in bot CPU consumption.

With four CPUs available and the other benchmark stopped, median runnable wait was only 1.8 ms. Median session CPU time was still 94 ms. The player benefited because the explosion could resolve while the next bullet was in flight. At closer ranges that overlap will be shorter. Even in these matches the second trigger waited a median 124.5 ms for its fire acknowledgment.

The practical constraint is completing the ordered blast before the next hit needs an answer. Delaying or removing a damage event, accepting a later shot early or shortening bullet flight would change that question. The next profiling target is the thread competition around each commit, alongside the remaining simulation cost.

## What used to block the session

The Rust server uses [Fold3 from the pinned bog revision](https://github.com/flowercomputers/bog/tree/81cc0704ad7f4d69d1255e05b4145428697577b7). A strike is an authoritative database write. The closure reads the pre-strike snapshot and live transaction data, including incrementally maintained views for things such as the state of a limb. Commits also wake subscribers that build network frames. Two adjacent fragments may hit the same part, but the second can see a different body. A single write around all 120 would change the snapshot seen by later fragments and the behavior of a nested explosion.

The [previous pass](performance-queue.md) measured 245 ms after two belt grenades. A session reads and timestamps messages on a separate thread. It can enqueue the [primary shot result](../game/src/session.rs) once Fold3 accepts the hit. A secondary explosion still runs on that session before it dispatches the next queued trigger. The next bullet can spend its entire flight in the air while the first explosion is still being resolved.

The [browser](../game/client/main.js) already predicts the outgoing round and can temporarily hide tissue at some bare-flesh impacts (`roundBores`). It reconciles that prediction on the shot reply. The `fired` callback itself is empty. A fast fire acknowledgment establishes that the server has handled the trigger, but says nothing about when the player saw damage.

At this range the next contact arrives about 121 ms after the first. To respond within 50 ms of that contact, the server has about 171 ms from the first contact to finish the primary hit, resolve both grenades, process intervening messages, judge the second hit and get its reply to the client. The queue and the first hit's follow-up overlap. Adding those two timers would double count most of the wait.

## Changes in this branch

The reference for all three rounds is [0af816b](https://github.com/urcades/clash/commit/0af816b), the previous performance branch. Each round includes the earlier rounds. Each comparison reruns the reference. The before numbers vary enough that subtracting two different rounds would give a misleading estimate for any one optimization.

### Round 1 · Reduce work per fragment

- [Grenades](../game/src/grenade.rs) search near groups of cells first and skip candidates that cannot beat an existing contact. Reuse the request and its path buffer between fragments. Restoring a model-less round avoids reading an unrelated weapon definition.
- [Poses](../game/src/pose.rs) and [armour](../game/src/strike/fragment_armour.rs) reuse projection buffers and look up small changes by key. When the previous projection cannot be reused, read it again. A nested detonation can change the body before the outer burst resumes.
- [Strike resolution](../game/src/strike.rs) rejects blocks of 12 samples only when a conservative bound misses the bone. The exact clipping and contact rules still decide each candidate. Ordered tissue rows replace temporary maps during severing. Fracture checks retain bone cells and a representative of each nonempty part. Wounds look up cells on the affected part.
- [Blood](../game/src/blood.rs) skips zero elapsed drainage when levels are normal. Overfull pools, fainting and death still take the original path. Capability and armour checks avoid redundant live view reads. The rules for injury, loss of function, bleeding and death are unchanged.
- [Feeds](../game/src/feeds.rs) remember the epoch actually read for paced snapshots, share the encoded inventory across listeners and consume ordered voxel rows by body. Growth settings that cannot affect the tuning frame no longer rebuild it. [Native bots](../game/src/native_bots.rs) opt into packed voxels and ordered sparse armour updates with a full refresh on a missing baseline.

### Round 2 · Reduce competition during a burst

- Native bots also negotiate ammo deltas before requesting inventory. They reconcile rounds by ID and retain the full inventory fallback for mixed changes.
- The voxel feed sends the first damage update after idle immediately. Subsequent drains can wait up to 4 ms by design, plus OS scheduling delay. The feed sends all queued per-body frames in commit order. It holds no snapshot or listener lock while waiting. The direct shot and fire acknowledgments bypass the wait.
- Concurrent native host tests exposed an unsafe process-wide mutable string table. [Native symbols](../crates/core/src/val.rs) now share an ID allocator under a mutex and cache per-thread lookups. Native symbols grow from 4 to 24 bytes on this 64-bit host. Their native tuple constructor is now private. The browser retains its single-threaded 32-bit representation. This is a correctness fix with a memory tradeoff.

### Round 3 · Reuse exact geometry and per-hit state

- Each burst keeps separate tissue and armour collision grids. It compares every bone number and local coordinate in order before reusing an index. A changed address, insertion, removal or reorder rebuilds it. Material state, marks and current transforms still come from the current strike. Clipped rows are visited in the same order.
- [Injury records](../game/src/harms.rs) reuse the history, capability mask and limit for one body's parts in a single strike. The killing strike records its harms in order. Subsequent strikes on the dead still affect the body but no longer prepare history entries that would be rejected. Cold items skip fire tuning after the oil-pot check.
- The [inventory feed](../game/src/feeds.rs) reads each stand owner's build once per snapshot and shares ordered stand state across listeners. A touched fresh piece still receives its cells.
- With `CLASH_STATS=1`, Linux now samples the session thread's CPU and runnable wait via `/proc/thread-self/schedstat` after enqueuing a shot reply and again when secondary work ends. Sampling stays outside the database writer. Platforms without these counters omit them. The reference build has no such counters.

Every fragment still commits in its original order. Later shots cannot overtake a blast that might disable the shooter or destroy cover. This pass changes neither the stored schema nor the Fold3 dependency.

## How to interpret the measurements

Each attempt starts a local release server against a fresh, fixed-seat Yard save made by the same reference seed binary. The Node client waits for inventories, the expected roster and at least 3.8 seconds. It sends 12 rifle triggers and nine-sample contact paths with 850 m/s flight. Other synthetic clients receive updates. Native bots play normally. A bot match is observed for at least 6.5 seconds after warm-up, a match without bots for 5.5 seconds.

- **Contact** starts when the client submits the hit path after flight and ends when the shooter receives the authoritative `shot` reply. **Confirmation** starts at the trigger and includes flight. **First change** is the shooter's first subsequent voxel update for the target. Another attacker can cause that change.
- **Dispatch** measures the interval from the socket reader's timestamp to the shot handler. **Reply** measures handler entry to queuing the primary result. **Follow-up** is the rest of the handler's judgment. These are wall times. CPU and runnable wait are measured separately for the same thread on the last build. Fragment `tail_us` includes local cleanup, commit hooks and descheduling. Armour time is a subset of setup.
- A valid attempt has the fixed starting seats, 12 fire acknowledgments, 12 confirmations, the matching handler traces, target voxel changes, a successful launcher and no reported errors. Each CSV retains failed attempts. The two-grenade group also requires 120 timed and 120 completed fragment hits and two 60-hit bursts between the first two rifle blows. The control group requires zero timed and zero completed fragment hits. Other workloads remain visible under `all` and `other`.
- The summary uses medians over qualifying matches and nearest-rank p95 over all 12 contact replies per qualifying match. A paired comparison retains only pair numbers where both builds qualified for the indicated group. The order alternates each pair. Grenade directions depend on strike time and bots can intervene. Even matched workloads are not identical simulations.
- The test host exposes five logical CPUs with a four-CPU quota. One-CPU server trials on CPUs 0 and 1 ran concurrently with separate client CPUs 3 and 4. Two-CPU trials used CPUs 0 and 1 together, with a separate control on CPU 2. Some builds or tests ran on CPU 2 at the same time, with idle-priority tests during the second round of controls. The four-CPU comparison ran alone after these tests finished, with the Node clients on CPU 4. This shared environment produced long outliers. The data include them. Small sample sizes and the timing-dependent workload limit precision.

These experiments cover server simulation and local WebSocket delivery. They do not measure Internet transit, browser rendering, input-to-display delay or a deployed match. The server is a local Cargo release build. The container build additionally enables fat LTO and one codegen unit.

## How much did each round change the result?

Each cell shows the reference followed by the candidate. The counts are **qualifying / valid / attempted**. The group `double` means two 60-hit detonations between the first two rifle hits. The group `none` means a higher aim with no fragment strikes in the window. The columns measure the second contact in milliseconds. All valid runs include different grenade patterns. Paired runs require both sides of a pair to qualify.

| Round | CPU / clients / bots / group | Before n | After n | All valid ms | Group ms | Pairs | Paired ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 1 / 2 / 3 / double | 5/6/6 | 4/5/6 | 280.8 → 148.7 | 276.2 → 157.5 | 4 | 271.9 → 157.5 |
| 1 | 1 / 2 / 0 / double | 4/4/4 | 4/4/4 | 129.5 → 59.1 | 129.5 → 59.1 | 4 | 129.5 → 59.1 |
| 1 | 1 / 6 / 0 / double | 4/4/4 | 4/4/4 | 198.9 → 184.2 | 198.9 → 184.2 | 4 | 198.9 → 184.2 |
| 2 | 1 / 2 / 3 / double | 3/4/6 | 5/6/6 | 438.1 → 110.1 | 343.0 → 124.2 | 2 | 463.3 → 92.0 |
| 2 | 2 / 2 / 3 / double | 4/4/6 | 4/6/6 | 115.5 → 50.6 | 115.5 → 50.6 | 3 | 120.2 → 49.9 |
| 2 | 1 / 2 / 0 / double | 4/4/4 | 4/4/4 | 107.3 → 94.8 | 107.3 → 94.8 | 4 | 107.3 → 94.8 |
| 2 | 1 / 6 / 0 / double | 4/4/4 | 3/3/4 | 145.4 → 122.2 | 145.4 → 122.2 | 3 | 142.9 → 122.2 |
| 2 | 1 / 2 / 3 / none | 3/3/3 | 1/1/3 | 6.2 → 5.3 | 6.2 → 5.3 | 1 | 8.4 → 5.3 |
| 3 | 1 / 2 / 3 / double | 3/3/6 | 5/5/6 | 291.8 → 100.4 | 291.8 → 100.4 | 2 | 277.5 → 94.3 |
| 3 | 2 / 2 / 3 / double | 5/6/6 | 5/6/6 | 85.2 → 30.4 | 89.7 → 50.1 | 4 | 85.2 → 56.9 |
| 3 | 4 / 2 / 3 / double | 3/4/6 | 3/4/6 | 47.3 → 3.7 | 54.4 → 5.0 | 1 | 86.3 → 20.0 |
| 3 | 1 / 2 / 0 / double | 4/4/4 | 4/4/4 | 115.4 → 72.0 | 115.4 → 72.0 | 4 | 115.4 → 72.0 |
| 3 | 1 / 6 / 0 / double | 4/4/4 | 4/4/4 | 181.3 → 55.3 | 181.3 → 55.3 | 4 | 181.3 → 55.3 |
| 3 | 1 / 2 / 0 / none | 3/3/3 | 3/3/3 | 6.9 → 6.1 | 6.9 → 6.1 | 3 | 6.9 → 6.1 |
| 3 | 1 / 2 / 3 / none | 3/3/3 | 1/1/3 | 4.6 → 5.1 | 4.6 → 5.1 | 1 | 5.2 → 5.1 |

Round 1 cut the two-client, three-bot median from 276.2 to 157.5 ms, but for two clients without bots the pooled p95 rose from 222.3 to 361.8 ms. The six-client median moved only from 198.9 to 184.2 ms. There was one invalid attempt in 28.

Round 2 reached 50.6 ms with two CPUs and three bots. The four qualifying candidate replies to shot two were 72.3, 49.9, 51.4 and 2.3 ms. Only two met the 50 ms budget. **46 of 48** pooled contact replies met the budget because most later shots were cheap. The three qualifying pairs gave 120.2 to 49.9 ms, with one pair slower. On a single CPU with six clients, first contact worsened from 15.7 to 52.1 ms, even though median second contact improved. Seven of 46 attempts failed validation. These samples do not justify a 50 ms service guarantee.

Round 3 had 54 valid attempts out of 64. Reasons for rejection included interrupted volleys after flinching, retching or losing the weapon and client assertions before all responses were available. Equal counts are particularly important here. One otherwise complete four-CPU attempt had 251 fragment strikes but only one rifle blow. The next contact got an early reply even though the first measured target change took over 1.6 seconds.

## Replay results

The [nested replay](../game/examples/perf-chain.rs) includes the primary rifle hit, 120 fragments and two wide blast strikes. The [single-burst replay](../game/examples/perf-fragments.rs) covers 60 strikes against a bare or power-armoured body. There are no WebSocket clients. Each fixture was warmed up, then run in nine alternating pairs. Times are median wall milliseconds. The comparison program checks the recorded strike order and state fingerprints on every run. Each candidate also repeated the 16-seed nested sweep.

| Round | Fixture | Before ms | After ms | Reduction |
| --- | ---: | ---: | ---: | ---: |
| 1 | chain | 219.5 | 147.4 | 33% |
| 1 | bare | 105.0 | 72.7 | 31% |
| 1 | power | 147.6 | 92.3 | 37% |
| 2 | chain | 197.7 | 156.3 | 21% |
| 2 | bare | 105.0 | 64.1 | 39% |
| 2 | power | 145.1 | 86.9 | 40% |
| 3 | chain | 210.3 | 141.9 | 33% |
| 3 | bare | 104.5 | 64.2 | 39% |
| 3 | power | 155.7 | 86.1 | 45% |

## Correctness checks and exceptions

All three rounds matched the ordered strike and state fingerprints for every replay pair and every seed in the 16-seed sweep against the reference. These fingerprints cover selected tables in the fixtures. They cannot prove equivalence for every pose, build, weapon or timing. The release binaries contained the corresponding checked-in WebAssembly bytes.

The final focused server suite passed 350 tests with 10 ignored. A separate set of Deathmatch, damage, equipment and projectile tests had 48 passes, four ignored and two failures detailed below. Some tests overlap. There were also 13 passes across the shared core and bot packages and 112 client passes across ammo, armour, gun, gunner, hits, prediction, navigation and networking. These were selected suites. The full repository suite was not run.

- The existing [kill-credit assertion](https://github.com/urcades/clash/blob/ddc99f8/game/src/dm.rs#L2554-L2556) failed on the previous test binary and on this branch. The fixture sets the attacker equal to the victim, invoking the self-inflicted-death rule that credits the last attacker outside the normal five-second window. Scoring and the test remain unchanged.
- The [spawn-heat restart check](https://github.com/urcades/clash/blob/ddc99f8/game/src/dm.rs#L2828) failed under CPU contention on both binaries. It compares a decaying value after a restart with a fixed tolerance. The candidate passed when run alone at ordinary priority on its own CPU. No tolerance or gameplay change was made.

## Reproducing the comparison

Use Linux, Rust 1.93.1 and Node 24. Build the reference and the candidate in separate checkouts, each with its own target directory. Use their checked-in WebAssembly binaries. Here `BEFORE` names the absolute path to the reference checkout and commands start in the candidate checkout.

```bash
build_server() {
  cargo build --locked --release -p duel --bin duel --example perf-seed \
    --example perf-chain --example perf-fragments
}
(cd "$BEFORE" && build_server)
build_server
old="$BEFORE/target/release"
new="$PWD/target/release"
for fixture in perf-chain perf-fragments; do
  taskset -c 0 node tools/perf/fragments.mjs \
    "$old/examples/$fixture" "$new/examples/$fixture" 9
done
diff -u <("$old/examples/perf-chain" --sweep | grep '^seed=') \
        <("$new/examples/perf-chain" --sweep | grep '^seed=')
```

The [volley launcher](../tools/perf/volley.py) alternates which binary goes first. Keep the same reference save generator throughout. Adjust CPU numbers for your machine. The examples below run sequentially for easier isolation. To reproduce the original parallel lanes, run the first two commands together and then the second two, assigning distinct `PORT` values. Run the four-CPU case on its own. The launcher prints the path to each temporary save and log on stderr.

```bash
compare_servers() {
  SERVER_CPU="$1" CLIENT_CPU="$2" PORT="$3" taskset -c "$2" \
    python3 tools/perf/volley.py "$old/duel" "$new/duel" "$old/examples/perf-seed" \
    --pairs "$4" "${@:5}"
}
compare_servers 0   3 19540 6 --case 2,3,1050 > bots.csv
compare_servers 1   4 19541 4 --case 2,0,1050 --case 6,0,1050 > clients.csv
compare_servers 0,1 3 19542 6 --case 2,3,1050 > dual.csv
compare_servers 2   4 19543 3 --case 2,3,1360 --case 2,0,1360 > control.csv
compare_servers 0,1,2,3 4 19544 6 --case 2,3,1050 > four.csv
compare_servers 1   4 19545 4 --case 2,0,1050 > recheck.csv
python3 tools/perf/volley-summary.py bots.csv
python3 tools/perf/volley-summary.py --paired bots.csv
```

[Round 1](performance-burst-round1.csv) used [246cedb](https://github.com/urcades/clash/commit/246cedb). [Round 2](performance-burst-round2.csv) used [4bb000e](https://github.com/urcades/clash/commit/4bb000e). [Round 3](performance-burst-round3.csv) used [ddc99f8](https://github.com/urcades/clash/commit/ddc99f8). [Raw replay pairs](performance-burst-replays.csv) record elapsed microseconds.

## What I would measure before rollout

1. Replay the same two-grenade volley on a staging host with the production CPU quota, build flags and normal logging. Run with a competing match and record per-match CPU throttling. Compare two and four available CPUs with identical background load. An affinity mask alone does not reserve that much processing time.
2. Trace a round ID from browser input through predicted contact, authoritative reply, the matching body update and the first rendered frame. Repeat at close range and at 103 metres. Separate flight, network transit, server queueing and display delay. The synthetic client waits for flight before starting the next trigger, which can understate queue depth for overlapping flights.
3. Reproduce the six-client tail with real moving clients. Record thread CPU for the item feed and socket writers alongside the session counters. Test a bounded group of already-framed voxel updates per writer wake-up, preserving all epochs and every intermediate hit. Verify last-frame delivery for mid-burst joins and compare the current 4 ms interval with immediate delivery.
4. Keep the scorecard split by first hit, the shot immediately after an explosion and later rounds. Track refused and incomplete shots separately. A good pooled p95 can hide a long wait on the follow-up that matters.
