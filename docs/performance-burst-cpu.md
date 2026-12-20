# How much faster can the server process a grenade chain?

The [next comparison](performance-surge.md) recreates the four-grenade stall with a nearby fighter, profiles impact and pressure, and measures follow-up latency after sharing work across explosions.

**The median second confirmation at 28.3 m went from 55.3 to 50.1 ms across ten matched pairs with two grenades.** The updated build returned 105 of 120 close-range confirmations within 50 ms of the trigger, up from 101. Once the client submitted the contact path, 119 of 120 replies arrived within 50 ms, up from 117. The same pairs had **worse p95** from the trigger (63.6 → 66.3 ms) and after flight (29.1 → 31.5 ms). Five of ten second confirmations and eight of ten first confirmations still missed the trigger deadline. These samples do not establish a consistent gameplay latency win.

**The simulation itself got cheaper on fixed inputs.** In a deterministic replay the server processed a two-grenade chain in 96.9 ms instead of 104.5 ms. A larger four-grenade crossfire fell from 408.4 to 356.5 ms. Median CPU time fell by 9.3 and 50.3 ms respectively. Isolated rifle hits barely changed. The branch keeps the server changes for the repeatable savings on large fights. The live tests below show why another pass on opening hits and scheduling is still needed.

**A separate CPU placement trial reproduced a [495.8 ms confirmation](#a-half-second-delay-round-by-round) on the updated server.** The first shot and its explosions consumed about 392 ms of session CPU. Preserving input order at that cost stalls several subsequent shots.

## When players get an answer

A **fire acknowledgment** means the server accepted the trigger. **Contact** starts when the client sends a trajectory after projectile flight and ends when the server's authoritative answer arrives. **Confirmation** measures from trigger to that answer. At 850 m/s the close shot needs about 34 ms of flight and leaves about 16 ms to finish within 50 ms. The long shot spends about 121 ms in flight alone. The long-range target applies to processing and delivery after flight.

These [40 local Shellshock attempts](performance-burst-cpu-final.csv) compare [the previous release](performance-primary.md) on the left to the four server changes on the right. The Linux server had logical CPUs 0 and 1 and the two WebSocket clients shared CPU 3. There was no browser, wide-area network or production traffic. Neither these results nor the fixed replays measure how soon a frame on a player's screen shows the change.

The launcher alternated build order. Each trial used a fresh Yard save with fixed seats and clear weather, 1.8 seconds to warm up and a 12-round rifle volley at a requested 90 ms spacing. The first shot aimed 1,040 mm above the feet at close range, 1,050 mm at long range or 1,450 mm for the chest control. Aim rose 15 mm on each round. CPU scheduling, loot distribution, bot decisions, fragment seeds and the resulting damage could vary even between runs with the same hit count.

The matched belt rows require both runs of a pair to have exactly two 60-hit bursts between the first and second hits and no other fragments. The chest control requires zero fragments. A complete run must have the expected starting positions, all 12 trigger and contact replies, all 12 shot traces, a target change and no errors. The last table includes every complete run. Times are milliseconds. Per-position timings use medians. Pooled p95 uses nearest rank. Shots from one volley are correlated.

### Same fragment count on both builds

| Trial | Pairs | First contact | First from trigger | First ≤50 ms from trigger | Second contact | Second from trigger | Second ≤50 ms from trigger |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 28.3 m, 0 bots, belt | 6 | 25.9 → 24.1 | 60.4 → 59.0 | 0/6 → 0/6 | 13.1 → 13.0 | 47.5 → 47.7 | 3/6 → 3/6 |
| 28.3 m, 3 bots, belt | 4 | 17.4 → 15.6 | 52.0 → 50.2 | 0/4 → 2/4 | 21.7 → 19.7 | 56.0 → 53.8 | 1/4 → 2/4 |
| 28.3 m, 0 bots, chest | 2 | 12.3 → 10.6 | 47.2 → 45.3 | 1/2 → 2/2 | 5.6 → 8.6 | 40.4 → 43.9 | 2/2 → 2/2 |
| 102.5 m, 3 bots, belt | 3 | 20.3 → 15.5 | 141.5 → 136.9 | 0/3 → 0/3 | 25.1 → 15.8 | 146.0 → 137.5 | 0/3 → 0/3 |

### What occupied the handler in those pairs

| Trial | First CPU | First runnable wait | Follow-up | Follow-up CPU | Follow-up runnable wait | Second dispatch wait | Second handler |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 28.3 m, 0 bots, belt | 19.8 → 19.9 | 2.5 → 3.0 | 75.0 → 74.0 | 64.0 → 64.9 | 10.6 → 9.1 | 11.4 → 11.1 | 1.6 → 1.8 |
| 28.3 m, 3 bots, belt | 15.1 → 12.7 | 2.2 → 2.1 | 87.7 → 80.0 | 66.3 → 69.3 | 18.8 → 10.5 | 19.4 → 9.9 | 1.7 → 2.1 |
| 28.3 m, 0 bots, chest | 9.6 → 8.9 | 1.8 → 1.0 | 0.0 → 0.0 | 0.0 → 0.0 | 0.0 → 0.0 | 0.1 → 0.1 | 7.9 → 5.6 |
| 102.5 m, 3 bots, belt | 15.9 → 12.2 | 2.2 → 2.0 | 90.0 → 86.3 | 72.5 → 73.4 | 15.8 → 13.5 | 20.8 → 14.2 | 3.3 → 1.8 |

Times are medians by column. CPU time is on the session thread and can overlap other server work.

### Every complete volley, including different explosion chains

| Trial | Complete / attempts | Fire ack p95 | Contact p95 | Contacts ≤50 ms | From trigger p95 | Within 50 ms of trigger |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 28.3 m, 0 bots, belt | 6/6 → 6/6 | 37.9 → 39.1 | 38.9 → 34.9 | 70/72 → 71/72 | 72.8 → 72.3 | 61/72 → 61/72 |
| 28.3 m, 3 bots, belt | 7/9 → 9/9 | 54.6 → 41.2 | 26.5 → 23.6 | 82/84 → 106/108 | 61.1 → 58.9 | 72/84 → 98/108 |
| 28.3 m, 0 bots, chest | 2/2 → 2/2 | 3.2 → 1.5 | 20.0 → 21.0 | 24/24 → 24/24 | 54.9 → 55.2 | 22/24 → 22/24 |
| 102.5 m, 3 bots, belt | 3/3 → 3/3 | 53.1 → 45.8 | 25.1 → 29.9 | 36/36 → 36/36 | 146.0 → 150.8 | 0/36 → 0/36 |

Two reference attempts lacked a usable rifle at the end of warm-up. The CSV retains both. The other 38 windows had no recorded cgroup quota throttling. The two chest pairs returned 22 of 24 confirmations within 50 ms on both builds. All 72 long-range contacts across the two builds finished within 50 ms after flight.

In the 40-run comparison, the largest stall on the revised build was close-range bot pair 3. The initial follow-up took **249.5 ms** including 188.1 ms of CPU and 53.8 ms ready to run. Four bursts recorded 230 fragment strikes. The next two contacts took 181.3 and 93.5 ms, including 179.8 and 92.2 ms waiting for dispatch. The second trigger acknowledgment itself spent 212.5 ms waiting to be handled. The largest reference stall was a different fight with 166 fragment strikes and a 124.0 ms second contact.

Do not assign all fragments in a match to the player. In close bot pair 9 the revised build logged 358 fragment strikes, yet the shooter's first follow-up was only 38 µs and the second contact took 1.7 ms. The other explosions overlapped the volley. Even the two-burst filter can pick up unrelated fights. Check the individual `shot1_followup_us` and `shot2_dispatch_us` columns before diagnosing a queue stall.

## Where the 50 ms budget goes

For the matched close belt pairs, subtracting each shot's measured dispatch wait shows how many would still be late if that wait alone disappeared. This is a diagnostic calculation. Changing the order of inputs can change the fight. Flight includes time in the scripted client until it sends the path. CPU and runnable wait cover the primary handler through the reply. The server begins its follow-up after that reply and can still be busy when the next input arrives.

| Rounds | Replies per build | Missed 50 ms | Still late after subtracting dispatch | Flight and client scheduling | Dispatch | Handler | Handler CPU | Runnable wait | From trigger p95 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| First | 10 | 10 → 8 | 10 → 8 | 34.7 → 34.6 | 0.1 → 0.1 | 19.8 → 19.2 | 17.7 → 15.1 | 2.2 → 2.5 | 82.8 → 77.5 |
| Second | 10 | 6 → 5 | 0 → 1 | 34.3 → 34.8 | 19.1 → 9.9 | 1.7 → 1.9 | 1.4 → 1.7 | 0.0 → 0.1 | 86.7 → 98.3 |
| 3–12 | 100 | 3 → 2 | 3 → 2 | 34.2 → 34.3 | 0.1 → 0.1 | 3.1 → 3.0 | 2.7 → 2.7 | 0.3 → 0.2 | 43.4 → 41.9 |

- The median second dispatch wait fell from 19.1 to 9.9 ms across these ten pairs. Removing the measured queue time would cover the excess on four of the five late second confirmations and none of the eight late first confirmations. The next ten shots per volley met the target 98 of 100 times on the updated build.
- Treat the pooled median cautiously. Within the no-bot group there was almost no change in second confirmation. With bots, the median improvement was 2.2 ms. In that group the session thread spent 8.3 ms less time runnable but waiting during the first follow-up and used 3.0 ms more CPU. Variable scheduling and different fragment paths could account for the live difference. The medians of individual components need not add to the median total.
- At this cadence, if the opening contact takes 24 ms and the second handler takes 2 ms, a 34 ms flight leaves about 80 ms for the first follow-up before the second reply misses 50 ms from its own trigger. That allowance drops with a slower first hit. It is already much smaller than the time needed by some four-grenade chains.

## CPU placement on this host

Linux reported five logical CPUs with a four-CPU quota. CPUs 0 and 1 share the reported L1 and L2 caches. CPUs 0 and 4 have different reported L1 and L2 caches. CPU 3 remained the client throughout. The [24 additional attempts](performance-burst-cpu-affinity.csv) alternate these placements on **the exact same updated executable**. Here the arrows mean 0,1 → 0,4. Both placements allow the server two logical CPUs. The guest topology does not establish how the hypervisor schedules them on the host. Different CPU speeds, neighbours and bot actions can all affect this test.

| Bots | Workload | Runs | First contact | Follow-up CPU | Follow-up runnable | Second dispatch | Second contact | From trigger p95 | Within 50 ms of trigger | Bot pose gap p95¹ |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 3 | Matched | 3 → 3 | 16.8 → 16.6 | 66.3 → 64.6 | 13.5 → 13.7 | 6.3 → 8.7 | 9.1 → 12.5 | 53.3 → 57.9 | 33/36 → 33/36 | 66.3 → 64.2 |
| 3 | All complete | 6 → 7 | 16.1 → 16.4 | 63.1 → 66.3 | 11.7 → 15.3 | 4.9 → 14.4 | 7.2 → 16.7 | 238.5 → 57.9 | 62/72 → 75/84 | 66.1 → 64.3 |
| 0 | Matched | 4 → 4 | 31.7 → 44.7 | 65.4 → 68.3 | 8.9 → 13.1 | 14.7 → 53.4 | 16.6 → 55.6 | 65.5 → 90.8 | 42/48 → 40/48 | – |
| 0 | All complete | 4 → 4 | 31.7 → 44.7 | 65.4 → 68.3 | 8.9 → 13.1 | 14.7 → 53.4 | 16.6 → 55.6 | 65.5 → 90.8 | 42/48 → 40/48 | – |

¹ Median of the per-match 95th percentiles of gaps between received bot poses. The server runs the same bot logic on both sides.

**Keep the deployment settings for now.** In the three matched bot pairs both placements returned 33/36 confirmations within 50 ms. The 95th percentile for all bot volleys looks much better on 0,4 because of a single 275-hit chain on 0,1, detailed below. Its paired run on 0,4 had 120 hits. The bot comparison lost two runs to missing rifles at warm-up and another to rejected inputs including a flinch. In the four pairs without bots, second contact went from 16.6 to 55.6 ms. No complete placement trial recorded cgroup throttling. The sample is too small to pick a topology. No production setting changed.

The [launcher](../tools/perf/volley.py) accepts an explicit affinity for the second run. The [summary](../tools/perf/volley-summary.py) still separates CPU lists by default. Its new option joins across exactly two lists, preserves both on output and rejects ambiguous pair IDs. Use the following after the builds in [the reproduction steps](#reproducing-the-comparisons).

```bash
lscpu -e=CPU,CORE,CACHE
placement() {
  WARMUP_MS=1800 PORT=19838 SERVER_CPU=0,1 CLIENT_CPU=3 taskset -c 3 \
    python3 tools/perf/volley.py "$new/duel" "$new/duel" "$old/examples/perf-seed" \
    --after-server-cpu 0,4 --close --cadence-ms 90 "$@"
}
placement --pairs 8 --case 2,3,1040 > "$scratch/distributed.csv"
placement --pairs 4 --case 2,0,1040 > "$scratch/quiet.csv"
python3 tools/perf/volley-summary.py --compare-affinity --paired docs/performance-burst-cpu-affinity.csv
```

### A half-second delay, round by round

The CPU placement experiment reproduced a severe stall with the revised server on CPUs 0 and 1. In three-bot pair 4 the opening shot separated 3,267 tissue cells and set off a chain of four explosions with 275 committed fragment strikes. The first reply took 132.0 ms in the handler. Its session thread used 56.1 ms of CPU and waited 74.4 ms while runnable. The follow-up took **418.8 ms** including another 335.7 ms of CPU and 67.9 ms runnable. There was no recorded cgroup throttling. The next shot spent **453.6 ms in the queue and 1.5 ms in its handler**. The first seven confirmations missed the deadline, even on loopback.

| Round | Fire ack | Contact dispatch wait | Contact handler | Contact | From trigger |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 17.8 | 0.2 | 132.0 | 138.2 | 177.9 |
| 2 | 493.9 | 453.6 | 1.5 | 458.7 | 495.8 |
| 3 | 407.4 | 372.9 | 3.6 | 378.1 | 412.3 |
| 4 | 324.0 | 290.0 | 1.2 | 291.4 | 325.1 |
| 5 | 236.5 | 201.7 | 2.0 | 203.9 | 238.5 |
| 6 | 152.8 | 114.1 | 0.9 | 118.5 | 152.8 |
| 7 | 63.8 | 28.2 | 1.3 | 29.9 | 63.8 |
| 8 | 4.0 | 0.1 | 1.5 | 2.0 | 36.0 |

The [filtered server log](performance-burst-cpu-stall.txt) includes all twelve rounds and the grenade timings. Both trigger and trajectory were already on their way before the previous shot finished, so their waits overlap. The second trigger was 101.2 ms after the first. Contact submission followed 37.1 ms later. Even eliminating every runnable wait on the session thread would leave the opening hit and follow-up consuming roughly 392 ms of CPU between them. This is why scheduling alone cannot solve the worst stalls.

The fragment traces record 92.5 ms of setup including 75.0 ms of armour work, 40.5 ms of contact search, 116.1 ms of damage and 56.8 ms of transaction finalization. These are wall times. The server still does significant work outside these counters. A useful next replay would preserve the exact two-body geometry, nested detonations and partial misses in this run. The existing four-grenade replay has a different number of hits.

## Fixed simulation workloads

The [93 paired replay measurements](performance-burst-cpu-replays.csv) exclude fixture construction, verification and networking. Each pair uses both releases on CPU 0 with alternating order after a warm-up. First rifle impacts on an undamaged suit are controls. The bare and power-armoured targets each take 60 fragment hits. The Ring chain has 123 strikes including 120 fragments. The Yard crossfire has 489 strikes including 480 fragments against two armoured fighters carrying two grenades each. These are single-thread simulation stress tests. They do not predict the exact course of a live volley.

| Case | Median ms | Change | Faster pairs | Thread CPU ms | CPU wins | Runnable wait ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| standing | 3.96 → 3.98 | +0.5% | 4/9 | – | – | – |
| stepping | 4.80 → 4.79 | -0.1% | 4/9 | – | – | – |
| turning | 7.38 → 7.49 | +1.4% | 6/9 | – | – | – |
| bare | 54.15 → 51.56 | -4.8% | 12/15 | – | – | – |
| power | 68.50 → 65.62 | -4.2% | 12/15 | – | – | – |
| chain | 104.48 → 96.94 | -7.2% | 17/21 | 106.30 → 97.04 | 18/21 | 1.28 → 1.28 |
| crossfire | 408.37 → 356.52 | -12.7% | 12/15 | 402.29 → 352.01 | 13/15 | 5.23 → 4.87 |

The [separate instrumented runs](performance-burst-cpu-stages.csv) record nine pairs per case. Setup, contact, damage and the transaction tail are sums of wall times for committed fragment strikes. Armour is included in setup. These counters omit the primary shot, blast handling outside the fragment strikes and other work. CPU and runnable wait cover the whole sequence on the serving thread. The scheduler counters can lag a tick. Each column shows its own median. Nested grenade timers overlap and must never be summed.

| Case | Setup | Of which armour | Contact | Damage | Transaction tail | Thread CPU | Runnable wait |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| chain | 10.06 → 10.22 | 6.12 → 6.21 | 16.87 → 15.11 | 33.86 → 34.06 | 6.28 → 6.57 | 97.18 → 91.90 | 1.23 → 1.18 |
| crossfire | 46.27 → 47.80 | 29.00 → 31.35 | 75.58 → 67.40 | 142.22 → 134.61 | 35.29 → 34.55 | 376.50 → 356.41 | 4.82 → 5.89 |

The most consistent stage gain is in contact search. It saved about 1.8 ms over 120 fragment strikes and 8.2 ms over 480. Damage work still accounts for 34.1 and 134.6 ms. Placement and the transaction tail show no consistent gain. The four changes ran together, so these measurements cannot attribute the total savings to any one of them.

## What changed on the server

A CPU sample of the reference [chain replay](../game/examples/perf-chain.rs) found the contact search in 17% of Ring stacks and 15% of Yard stacks. The walk that checks whether damaged tissue is still attached appeared in 9% and 11%, armour placement in 8% and 10%, and Fold3 commit in 8% and 12%. The temporary Linux profiler requested 1 ms of CPU per sample around the strike and captured 1,809 and 2,621 stacks in 70 and 24 repetitions. The percentages include callers and overlap. They guided the changes below. All timed runs used unprofiled release builds.

- [Contact search](../game/src/strike.rs) records the first intersection per cell in a bitset for single-pass fragments. A second pass for a forearm can change the winner, so it keeps the old index. After a cut, later fragments can reuse the offsets of surviving cells inside the grid for each bone. The order and all six bounds must still match. The last occupant of an overlapping cell still wins. If validation fails the server rebuilds the grid.
- [Body connectivity](../game/src/sever.rs) compares surviving tissue counts directly with each row of the fighter's original body shape. A component needs a qualifying structural cell to hold together. Once it finds one, the walk can skip the remaining seed checks for that component. Skin and fat can connect groups under the same rules as before. The last pass attaches the remaining cells in the same order and stops when all are assigned.
- [Grenade rays](../game/src/grenade.rs) retain the nearest 60 unblocked hits as they go. A ray that cannot improve on the last of those hits can stop early. A tie still goes to the earlier direction. A late point-blank hit can raise the limit, so the server only reduces the list to 12 after checking every direction. The diagnostic line now reports how many fragments were selected for each body. The unlimited query remains available.
- [Debris limits](../game/src/strike/fragment_debris.rs) use a burst-local count of active debris. The first scan and subscription run under the writer lock. Committed Fold3 changes advance the count even when another strike intervenes. If new pieces might exceed the limit, the server still scans to choose evictions with the current exemptions and rest order. A disconnected subscription also forces a scan. This is a small part of the original profile (0.3–1.3%). Fold3 prunes dropped senders on a later publication. A long run with many bursts and few changes to the pieces table could move some cleanup cost into that next commit.

The same session still resolves the first hit's consequences before dispatching the next shot. That preserves the order in which a blast can injure a shooter, remove equipment or set off another grenade. No damage model, bot behaviour, projectile speed, client code or database dependency changed in this pass.

## Checking that the fights stayed the same

The release comparisons checked the hit count, order and state fingerprints for each fixture on every measured run. A separate sweep varied the strike time over 16 seeds in each arena. All 32 fingerprints matched, along with 1,907 Ring and 6,848 Yard `blow:` lines in order. The selected Rust tests had 238 passes, 10 ignored and 1,217 filtered out. They include cover and tied ray distances, repeated grid edits and duplicates, debris eviction across commits, body separation, guns and injuries.

The [standalone comparison](../tools/perf/sever.rs) checks every kept cell, detached group, crumb and torn cell in order against the old implementation. Six body conditions, two anchors, 29 bridge thresholds and three crumb limits give 1,044 comparisons. The overlap case uses a different build, reversed cells and duplicates. The [timings](performance-burst-cpu-sever.csv) below use the hips, a bridge threshold of three and a crumb limit of six. Each sample averages four calls with alternating build order across 31 pairs. This isolates the connectivity calculation from contact search and the database.

| Body | Cells | Detached groups | Median µs | Change | Faster pairs |
| --- | ---: | ---: | ---: | ---: | ---: |
| whole | 8614 | 0 | 597 → 412 | -31.0% | 26/31 |
| sparse | 8423 | 1 | 719 → 563 | -21.7% | 31/31 |
| punctured | 7962 | 2 | 689 → 560 | -18.7% | 28/31 |
| bisected | 8225 | 3 | 712 → 692 | -2.8% | 19/31 |
| scattered | 4972 | 58 | 797 → 688 | -13.7% | 26/31 |
| overlap | 6743 | 0 | 578 → 469 | -18.9% | 27/31 |

## Reproducing the comparisons

Use separate checkouts of [f17d550](https://github.com/urcades/clash/commit/f17d550) and [4745aff](https://github.com/urcades/clash/commit/4745aff) as `BASE` and `NEW_TREE`. The latter contains the four server changes. Run the scripts from the branch with this report. Both builds used Linux, Rust 1.93.1, Node 24.24.0, the same client WebAssembly and the locked database revision. Adjust CPU IDs and the local port to the host. Run the comparisons serially with no competing build.

```bash
for tree in "$BASE" "$NEW_TREE"; do
  (cd "$tree" && cargo build --locked --release -p duel --lib --bin duel \
    --example perf-primary --example perf-chain --example perf-fragments --example perf-seed)
done
old="$BASE/target/release"
new="$NEW_TREE/target/release"
compare() {
  local example=$1
  shift
  taskset -c 0 node tools/perf/fragments.mjs \
    "$old/examples/$example" "$new/examples/$example" "$@"
}
compare perf-primary 9
compare perf-fragments 15
CLASH_REPLAY_SCHED=1 compare perf-chain 21
CLASH_REPLAY_SCHED=1 compare perf-chain 15 --crossfire
CLASH_STATS=1 CLASH_REPLAY_SCHED=1 compare perf-chain 9
CLASH_STATS=1 CLASH_REPLAY_SCHED=1 compare perf-chain 9 --crossfire

scratch=$(mktemp -d)
for mode in ring yard; do
  args=()
  if [ "$mode" = yard ]; then args=(--crossfire); fi
  for build in old new; do
    "${!build}/examples/perf-chain" "${args[@]}" --sweep \
      | grep -E '^(blow: |seed=)' > "$scratch/$mode-$build"
  done
  diff -u "$scratch/$mode-old" "$scratch/$mode-new"
done
cp "$BASE/game/src/sever.rs" "$scratch/original.rs"
cp "$NEW_TREE/game/src/sever.rs" "$scratch/trial.rs"
cp tools/perf/sever.rs "$scratch/sever.rs"
rustc --edition=2024 -O -L dependency="$old/deps" \
  --extern duel="$old/libduel.rlib" "$scratch/sever.rs" -o "$scratch/sever"
taskset -c 0 "$scratch/sever" > "$scratch/sever.csv"

volley() {
  WARMUP_MS=1800 PORT=19838 SERVER_CPU=0,1 CLIENT_CPU=3 taskset -c 3 \
    python3 tools/perf/volley.py "$old/duel" "$new/duel" \
    "$old/examples/perf-seed" --cadence-ms 90 "$@"
}
volley --pairs 6 --case 2,0,1040 --close > "$scratch/near.csv"
volley --pairs 9 --case 2,3,1040 --close > "$scratch/battle.csv"
volley --pairs 2 --case 2,0,1450 --close > "$scratch/chest.csv"
volley --pairs 3 --case 2,3,1050 > "$scratch/rapid.csv"
python3 tools/perf/volley-summary.py --paired docs/performance-burst-cpu-final.csv
python3 tools/perf/volley-summary.py docs/performance-burst-cpu-final.csv
```

Use either summary command on a new scenario CSV to compare it with the archived results.

## Next steps toward 50 ms

1. **Identify what the first hit touches.** The rifle replay builds an in-memory suit on the same thread and counts cells on the plate just before the timer. A fresh server session has only warmed up the roster, poses and inventory. Compare an undamaged chest hit with the same hit 400 ms after a verified miss above the helmet. Keep the suit intact and log all phases by round ID. The current slow-strike threshold of 25 ms hides hits that already exceed the roughly 16 ms budget. Record page faults and CPU time as well as wall time.
2. **Eliminate redundant weapon reads during explosions.** In the reference Ring profile, calculating the remaining shape of a held weapon appeared in 32 of 1,809 samples. In the Yard, finding a stowed weapon appeared in 70 of 2,621. [Weapon wear](../game/src/items.rs) can potentially use Fold3's existing per-material cell counts to avoid decoding a complete weapon on each fragment. Preserve the scan for partial weapons, verify mismatched model indices and test an intervening gear change. A separate opportunity is to avoid looking through an entire inventory again if the strike has already established that there is no stowed item.
3. **Keep the live capability check where it matters.** In the Ring, 135 stacks included the live capability read inside equipment release. Damage can affect grip in this very transaction. A lodged arrow, damaged nerve or loss of consciousness must still make a fighter let go. Trace how much incremental view maintenance a live read forces, and how much of it would otherwise happen at commit, before moving this check.
4. **Test the worst live sequence in staging.** Measure the upper tail on moving targets, respawns, a warmed process, real network delay and a browser frame clock. Include the larger four-grenade case, player damage and bot pose gaps. Keep the server's sequence of effects as the reference when comparing any change in scheduling. The shared combat code also runs outside Shellshock. This pass has no live Deathmatch measurements.
