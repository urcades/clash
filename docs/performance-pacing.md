# How quickly does the next rifle hit register?

The [next comparison](performance-fragment.md) measures repeated terrain damage, four overlapping grenade blasts and the remaining dispatch delays across 38 new Shellshock attempts.

**225 of 228 contacts came back within 50 ms on the final server**, up from 203 of 216 on the reference. The 95th percentile fell from 59.8 to 34.2 ms. This pools all complete volleys from the final two-CPU comparison at a requested 90 ms trigger interval. The final release completed 19 of 19 attempts. The reference completed 18 of 19. A flinch interrupted the other volley.

The closest comparison is the 14 pairs in which both sides produced the same two-grenade workload. Across those pairs, the median second contact fell from **44.5 to 24.9 ms**, and 166/168 contacts met 50 ms, up from 161/168. The previously reported 491 ms follow-up came from a different workload and build. These tables use fresh reference runs.

- **102.5 m with three bots.** Median second contact after two explosions fell from 55.1 to 19.9 ms, or 55.1 to 30.4 ms using only matched pairs.
- **28.3 m without bots.** Median second confirmation from the trigger fell from 78.9 to 39.5 ms. Every contact on the final server met 50 ms. Including flight, 64 of 72 confirmations met 50 ms.
- **28.3 m with three bots.** Median second confirmation from the trigger was still 59.2 ms. Only 2/6 second confirmations and 61/72 confirmations overall met the trigger budget. Four pairs qualified on both sides. In those pairs median second contact rose from 34.5 to 35.5 ms, so the improvement in the larger group did not hold up here.

These are local release builds and the sample sizes are small. The earlier single-CPU trials had severe stalls. **A consistent 50 ms gameplay guarantee remains open.**

## Reading the measurements

The baseline is the [previous performance pass](performance-two-core.md). Each local run uses the Yard map, two stationary WebSocket clients, either zero or three native bots, and twelve rifle shots. Each comparison alternates which release binary runs first. The Linux environment has five available logical CPUs and a shared cgroup quota equivalent to four. CPU affinity restricts the server to the listed processors. Other tasks can run there too. No browser rendering, Internet transit or production traffic is measured here.

- **Fire acknowledgment** runs from sending a trigger to the matching `fired` reply. The fire handler timer only counts processing after dispatch.
- **Contact** runs from submitting the projectile contact to receiving the corresponding authoritative `shot` reply.
- **Confirmation from trigger** includes simulated flight at 850 m/s. At 28.3 m flight takes about 34 ms, leaving 16 ms for everything else. At 102.5 m flight takes about 121 ms, so even a perfectly responsive server cannot confirm the hit within 50 ms of the trigger. Both ranges can meet 50 ms after contact.
- **Follow-up** runs from queueing the first hit reply through the resulting secondary damage. It occupies the session, so subsequent triggers and contacts can wait. Do not add the whole follow-up to a later shot's measured latency.

The tables give milliseconds from reference to candidate. They report medians by volley except where p95 pools all 12 measurements per included volley using nearest rank. The 50 ms counts use times recorded to 0.001 ms in the CSV. The serial test waits for flight with a 110 ms minimum trigger period. With `--cadence-ms 90` the client can put the next round in the air before the first lands. The rifle cycle is 83 ms. Timers and client scheduling can shift individual sends.

Each **qualifying** volley has the expected starting poses, all 12 acknowledgments, 12 contact replies, 12 matching handler records, a target update and no observed errors. It must also have exactly two completed bursts of 60 authoritative fragment hits each between the first two rifle blows, and 120 in total. The `all` summaries include other valid workloads. The `--paired` option requires both sides of a pair to qualify. A bot can kill a player during warm-up, trigger another explosion, or force the shooter to flinch. Every attempt remains in the CSV, including failed attempts. A pose gap includes server relay and client scheduling and is only a proxy for bot update cadence.

## Rapid fire on two CPUs

The [final comparison](performance-pacing-final.csv) used the reference and the final server, with no other benchmark, test or build jobs running. The warm-up was reduced to 1.8 s because bots sometimes killed the stationary shooter while waiting for the first trigger. Each trigger was scheduled 90 ms after the previous one. These games start earlier than in the first comparison and have different bot positions. Compare builds within each row. All tables show reference → candidate, with times in milliseconds unless labeled otherwise.

### Two grenades, 120 fragment strikes

| Range and bots | Used / attempts | Second contact | Second contacts ≤50 ms | Contact p95 | Contacts ≤50 ms | Second from trigger | All from trigger ≤50 ms |
| --- |  ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 102.5 m, 3 bots | 6/7 → 5/7 | 55.1 → 19.9 | 2/6 → 4/5 | 55.3 → 34.2 | 67/72 → 59/60 | 177.5 → 140.7 | 0/72 → 0/60 |
| 28.3 m, no bots | 6/6 → 6/6 | 44.5 → 4.6 | 4/6 → 6/6 | 47.9 → 34.3 | 69/72 → 72/72 | 78.9 → 39.5 | 59/72 → 64/72 |
| 28.3 m, 3 bots | 4/6 → 6/6 | 34.5 → 24.7 | 3/4 → 5/6 | 30.4 → 25.6 | 47/48 → 71/72 | 69.3 → 59.2 | 40/48 → 61/72 |

### Matched pairs only

| Range and bots | Pairs per side | Second contact | First follow-up | Follow-up CPU | Runnable wait | Second dispatch wait | Second handler |
| --- |  ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 102.5 m, 3 bots | 4 → 4 | 55.1 → 30.4 | 115.3 → 86.1 | 87.7 → 76.3 | 24.5 → 13.7 | 51.9 → 28.1 | 2.3 → 1.8 |
| 28.3 m, no bots | 6 → 6 | 44.5 → 4.6 | 95.8 → 73.1 | 84.0 → 68.4 | 12.3 → 5.9 | 40.6 → 0.6 | 2.7 → 2.1 |
| 28.3 m, 3 bots | 4 → 4 | 34.5 → 35.5 | 100.1 → 100.9 | 87.2 → 79.5 | 15.9 → 15.6 | 32.0 → 30.8 | 2.1 → 3.3 |

### All complete volleys, including different explosion chains

| Range and bots | Complete / attempts | Trigger spacing¹ | Fire handler² (µs) | Fire ack p95 | Second contact | Contact p95 | Contacts ≤50 ms | From trigger p95 |
| --- |  ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 102.5 m, 3 bots | 7/7 → 7/7 | 89.4 → 89.4 | 482 → 451 | 80.6 → 50.1 | 59.8 → 19.9 | 55.3 → 38.7 | 78/84 → 82/84 | 176.6 → 161.2 |
| 28.3 m, no bots | 6/6 → 6/6 | 89.3 → 89.5 | 466 → 389 | 72.4 → 35.8 | 44.5 → 4.6 | 47.9 → 34.3 | 69/72 → 72/72 | 82.9 → 68.8 |
| 28.3 m, 3 bots | 5/6 → 6/6 | 89.5 → 89.4 | 488 → 478 | 112.4 → 52.3 | 38.6 → 24.7 | 77.0 → 25.6 | 56/60 → 71/72 | 112.4 → 61.0 |

¹ Median of per-volley median trigger intervals. ² Median across all accepted triggers. The time to acknowledge a trigger includes the wait to dispatch it. A handler taking less than a millisecond can still produce a late response.

In the four matched pairs at 102.5 m, three second contacts met 50 ms on the final build, up from one. The median time spent waiting for dispatch fell by much more than the time spent in the second hit handler. The cgroup counter recorded no CPU throttling during any of the 37 complete final measurement windows.

One long-range volley on the final build also set off a nearby bot’s grenades. It produced four bursts and 166 fragment strikes. The first follow-up took 196.5 ms, with 168.6 ms on CPU. The second contact took 130.7 ms including 128.8 ms waiting for dispatch. That volley is included with all complete attempts. The standard two-grenade comparison excludes it.

## What to address next

1. **Measure the entire blast chain with several players nearby.** In the 166-hit case most follow-up time was actual CPU execution. Freeze a multi-target chain as a deterministic fixture. Measure time spent on each target, setup, collision, damage, Fold3 finalization and outbound work. Preserve the exact order of effects when other grenades detonate.
2. **Recover another 10–15 ms on close follow-ups.** At this cadence the contact reports are about 90 ms apart. In the four matched close bot pairs, first follow-up alone took a median 100.9 ms. In the worst revised close bot volley, the second hit spent 63.7 ms waiting for dispatch and 3.7 ms in its own handler. Speeding up the gun check alone cannot recover that wait. Investigate which secondary work can be deferred without delaying authoritative changes to tissue, armour or equipment.
3. **Trace slow primary hits too.** Carry a shot ID through dispatch, handler, queued reply, socket write and the browser's first rendered change. Split queue wait, writer acquisition, simulation, transmission and frame scheduling. In the current capture a body update can come from another attacker, so the first visible change is only an approximation.
4. **Test deployment capacity before changing priorities.** Reproduce with measured production CPU quota and runnable wait on staging, then replay the same inputs on two dedicated CPUs. Include full matches, moving clients, melee, different levels, weather and real network delay. Keep gameplay rules and bot decision rates fixed.

## What changed

The first build [f988b5f](https://github.com/urcades/clash/commit/f988b5f) reduces work on the path shared by the two multiplayer modes.

- The [inventory worker](../game/src/feeds.rs) reads equipment and ammo in one item scan. It prepares at most one full floor message per negotiated format for a snapshot. A client advertising `quivers=1` accepts a run of consecutive item IDs in consecutive slots of the same weapon. A gap, an item in flight or a change of weapon ends the run. Older clients retain individual entries. Already queued updates go to the socket writer in groups of up to 16 with no additional timer. Every client starts after the last epoch it received.
- [Strike setup](../game/src/strike.rs) classifies armour materials once per index and computes thickness once per piece. Adjacent fragments can reuse [global rule values and material tables](../game/src/strike/fragment_rules.rs). A failed write or an intervening commit, including a nested detonation, invalidates the cached rules. Each fragment still commits separately. Each one sees the wounds, remaining armour and equipment left by earlier hits.
- [Native bot clients](../crates/bots/src/lib.rs) skip the display-only paint records and detached-piece updates they previously decoded and discarded after initialization. Their [collision code](../crates/bots/src/page/fly.rs) repairs the shifted part of the voxel index after deletion and reuses buffers. [Posture calculations](../crates/bots/src/page/posture.rs) skip interior samples on the same bone when they cannot win a support test. The existing tick, pathfinding and aim rules are intact.

The [final build](https://github.com/urcades/clash/commit/a8e3d0e) adds two changes to hit and trigger processing.

- Once a death has been recorded, the server skips the nerve and fracture queries used only to compute pain. The existing pain handler already ignored dead bodies. The strike still damages tissue, creates wounds, detaches pieces and processes equipment. Survivors still feel a blow that cuts a nerve because sensation comes from the pre-hit snapshot. The check for life now reads just the alive capability.
- [Single-round fire](../game/src/gun.rs) checks the requested item, its owning weapon and loaded slot directly. Pellet timing and battery overcharge still use the full magazine. The server still determines injury and death.

### What the inventory savings mean

Two simultaneous clients in one quiet Yard match asked for different formats. Both decoded the same complete floor, including **2,077 projectile entries in identical order**.

| Cost of one inventory | Legacy | Compact | Reduction |
| --- | ---: | ---: | ---: |
| Text payload | 47,842 B | 5,041 B | 89.5% |
| Compressed payload via `kit::ws::squeeze` | 11,114 B | 1,345 B | 87.9% |
| Median main-thread CPU per decode in Node.js | 1.697 ms | 0.278 ms | 83.6% |

The [decode experiment](performance-pacing-floor.csv) alternated nine pairs of 100 decodes after a warm-up pair. One compact measurement was slower than its legacy counterpart. The compression test applied the game's per-message compressor offline and excludes WebSocket framing and TLS. Match CSVs count application bytes on the shooter's connection before compression. A reduction in the cost of one inventory does not imply the same reduction in shot latency.

## First comparison under load

The [52 attempts](performance-pacing-first.csv) used the previous 3.8 s warm-up. All but eight completed. The 102.5 m tests used three bots and the 28.3 m tests used none. A separate match, tests or a lower-priority compiler shared the host during portions of this comparison. The two single-CPU tests ran concurrently on different logical CPUs. Treat these as contention tests.

| CPUs, range, trigger spacing | Qualifying volleys | Second contact | Second from trigger | Follow-up | Contacts ≤50 ms | Contact p95 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1, 102.5 m, serial | 3/7 → 2/7 | 133.9 → 52.9 | 289.3 → 173.9 | 244.9 → 152.0 | 31/36 → 18/24 | 133.9 → 809.3 |
| 1, 28.3 m, serial | 6/7 → 7/7 | 3.9 → 13.3 | 38.5 → 48.3 | 91.8 → 106.6 | 64/72 → 70/84 | 305.8 → 794.3 |
| 2, 102.5 m, serial | 5/7 → 6/7 | 25.0 → 16.1 | 146.4 → 137.8 | 124.1 → 117.3 | 57/60 → 66/72 | 49.4 → 73.5 |
| 2, 28.3 m, 90 ms | 5/5 → 5/5 | 8.6 → 11.5 | 42.8 → 51.9 | 77.3 → 91.7 | 59/60 → 53/60 | 17.3 → 140.0 |

With three bots on two CPUs, four pairs qualified on both builds. Median second contact in those pairs fell from 31.3 to 13.2 ms. Only three of four met 50 ms on the first revision versus four of four on the reference. On one CPU only one bot pair qualified on both sides and its second contact rose from 49.5 to 78.8 ms. Using every qualifying volley and using matching pairs can tell different stories.

### Two causes of stalls

The Linux counters enabled by `CLASH_STATS=1` now separate time executing the primary hit from time ready to run while waiting for CPU. Both primary and follow-up samples come from the session thread's `/proc/thread-self/schedstat`. Short intervals can read zero between scheduler accounting updates. The process-wide runnable column sums waits across threads and can exceed elapsed time.

- **Behind an explosion.** In single-CPU close pair 3, the revised server took 1,703 ms to complete the first follow-up, including 276 ms running and 1,372 ms runnable. Shot two spent 1,636 ms waiting for dispatch and 3.5 ms in its own handler. Its client measured 1,641 ms after contact.
- **Inside a later hit.** In two-CPU close pair 1 at 90 ms spacing, shot seven took 575 ms after contact. The previous follow-up took less than 1 ms. This hit spent 94 ms awaiting dispatch, then 442 ms in the primary handler, including 202 ms running and 223 ms runnable.

The reference also stalled. In single-CPU close pair 2 its eighth shot spent 460 ms in the primary handler. These examples show why profiling only grenade code, or only bots, misses part of the problem. They cannot establish the cause of production stalls.

## CPU scheduling experiment

The [first scheduling probe](performance-pacing-priority.csv) used the same f988b5f executable on both sides on one CPU. The benchmark lowers only the native bot simulation threads from Linux nice 0 to +5. Socket readers, database writers, physics and player sessions keep their priorities. The client verifies the selected threads and nice values before and after timing. Match rules and damage ordering stay unchanged.

Four of seven normal-priority volleys and three of seven lower-priority volleys produced the standard double burst. In those groups the median follow-up dropped from 141.2 to 127.3 ms, with runnable wait down from 64.7 to 49.4 ms. Median second contact went from 46.4 to 32.2 ms. The median of per-match bot pose gap p95s rose from 66.6 to 71.1 ms. Only two pairs qualified on both sides. Both met the second-contact budget at both priorities, with medians of 38.6 and 31.5 ms.

The [90 ms scheduling repeat](performance-pacing-priority90.csv) used the final server with a 1.8 s warm-up. No pair produced a valid standard double burst on both sides. One normal-priority match generated 206 fragment strikes, including a nearby bot. The other side of that pair generated 120. Only one of the four qualifying lower-priority second contacts met 50 ms. The probe ran alongside other work, including tests. **Keep the default priority.** A repeatable benefit needs matched explosions, stable bot update intervals and comparable bot actions.

## Deterministic simulation and correctness

The [replay timings](performance-pacing-replays.csv) measure elapsed time in the simulation, without sockets, clients or the bot controller. Each row below compares the reference against the indicated build, with alternating order after a warm-up pair. The final column counts faster pairs for the final build. Timings include shared-host stalls.

| Workload | First comparison, 9 pairs | Final comparison, 13 pairs | Final median reduction | Faster pairs |
| --- | ---: | ---: | ---: | ---: |
| Rifle, 120 fragments and two blasts | 144.4 → 158.3 ms | 149.4 → 132.4 ms | 11.4% | 8/13 |
| 60 hits on bare tissue | 57.6 → 57.9 ms | 64.5 → 54.4 ms | 15.6% | 11/13 |
| 60 hits on power armour | 84.4 → 82.3 ms | 78.9 → 75.6 ms | 4.1% | 7/13 |

The first revision regressed on the full chain. The final comparison uses a fresh set of reference trials. Differences between the two comparisons cannot isolate the effects of the last two changes. The final power-armour result is particularly close. The strike count, ordered event fingerprint and final state fingerprint matched for both builds in the replay harness and across all 16 chain seeds. Damage still commits during follow-up, so this entire cost does not have to elapse before the primary reply goes out.

### Regression coverage

On the final build, 471 distinct selected Rust game tests passed, with 10 explicitly ignored. The bot and core packages passed 16 tests, and 102 focused client tests passed. These checks cover split quiver runs, listeners joining at different epochs, material edits, a failed fragment write, nerve and pain behavior, damage after death, a different gun's ammo, spent and spare rounds, pellet timing, overcharge, voxel indexing and tied collision supports. Two stale wire tests initially failed. Their fixtures now use a position beyond the current map bound and recognize the existing dog and deer kind IDs. The runtime protocol limits were unchanged.

The server binaries include the checked-in WebAssembly. This is targeted regression coverage. Shellshock is the measured multiplayer workload. Melee Deathmatch shares several code paths and needs its own live timing measurements.

## Reproducing the results

Use Linux with Rust 1.93.1 and Node 24.24.0. Use the same toolchain and checked-in WebAssembly in each checkout. The baseline is [b655cbe](https://github.com/urcades/clash/commit/b655cbe), with runtime code identical to 13059c2. The fixture was built once and shared across all comparisons. As in the [previous measurements](performance-two-core.md), native bot movement, weather seeds, grenade timing and OS scheduling can vary. Keeping the seats and aim fixed does not fix those variables.

Run this build in each checkout. Use the current branch's harness for every server.

```bash
cargo build --locked --release -p duel --bin duel --example perf-seed \
  --example perf-chain --example perf-fragments
```

Set `OLD`, `FIRST` and `NEW` to the release directories for the reference, f988b5f and the final build. All commands below run from the updated repository root. Adjust CPU numbers to fit the host and choose a free loopback port. The launcher creates disposable saves and writes the directory names to stderr.

```bash
seed="$NEW/examples/perf-seed"
volley() {
  local cpus=$1 client=$2
  shift 2
  SERVER_CPU=$cpus CLIENT_CPU=$client taskset -c "$client" python3 tools/perf/volley.py "$@"
}

# First comparison, one command per group
volley 0 3 "$OLD/duel" "$FIRST/duel" "$seed" --pairs 7 --case 2,3,1050 > one.csv
volley 1 4 "$OLD/duel" "$FIRST/duel" "$seed" --pairs 7 --close --case 2,0,1040 > alone.csv
volley 0,1 3 "$OLD/duel" "$FIRST/duel" "$seed" --pairs 7 --case 2,3,1050 > two.csv
volley 0,1 3 "$OLD/duel" "$FIRST/duel" "$seed" --pairs 5 --close --case 2,0,1040 --cadence-ms 90 > fast.csv

# Only the scheduling probe changes the bot workers' Linux nice value
volley 2 4 "$FIRST/duel" "$FIRST/duel" "$seed" --pairs 7 --case 2,3,1050 --after-bot-nice 5 > priority.csv
export WARMUP_MS=1800
volley 2 1 "$NEW/duel" "$NEW/duel" "$seed" --pairs 6 --case 2,3,1050 \
  --cadence-ms 90 --after-bot-nice 5 > priority90.csv

# Final comparison, serial trials with the build and test jobs finished
rapid() {
  volley 0,1 3 "$OLD/duel" "$NEW/duel" "$seed" --cadence-ms 90 "$@"
}
rapid --pairs 7 --case 2,3,1050 > rapid.csv
rapid --pairs 6 --case 2,0,1040 --close > near.csv
rapid --pairs 6 --case 2,3,1040 --close > battle.csv
unset WARMUP_MS
python3 tools/perf/volley-summary.py docs/performance-pacing-final.csv
python3 tools/perf/volley-summary.py --paired docs/performance-pacing-final.csv

# Replays, nine pairs for the first comparison and thirteen for the final
for example in perf-chain perf-fragments; do
  taskset -c 0 node tools/perf/fragments.mjs \
    "$OLD/examples/$example" "$NEW/examples/$example" 13
done
diff -u <("$OLD/examples/perf-chain" --sweep | grep '^seed=') \
        <("$NEW/examples/perf-chain" --sweep | grep '^seed=')

# Inventory check. Set DIR to the directory printed by the launcher.
CHECK_FLOOR=1 QUIET=1 FIXED_SEATS=1 WARMUP_MS=1800 WINDOW_MS=2300 \
  SERVER_BIN="$NEW/duel" SEED_BIN="$seed" bash tools/perf/shellshock.sh
node tools/perf/floor.mjs "$DIR"
```

To repeat the compressed byte count, run the following with the same `DIR` and `NEW` values. Select the matching release build's kit library if several are present.

```bash
rustc --edition=2024 -L "dependency=$NEW/deps" \
  --extern kit="$(find "$NEW/deps" -name 'libkit-*.rlib' -print -quit)" \
  -o "$DIR/size" - <<'RS'
fn main() {
    for name in std::env::args().skip(1) {
        let bytes = std::fs::read(&name).unwrap();
        println!("{name} {} {}", bytes.len(), kit::ws::squeeze(&bytes).len());
    }
}
RS
"$DIR/size" "$DIR/legacy.txt" "$DIR/compact.txt"
```
