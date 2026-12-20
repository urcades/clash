# Can cheaper Fold3 transactions get the next shot under 50 ms?

**With an armoured fighter beside the target, every completed match missed the 50 ms deadline for shot two, even with zero bots.** The server spent more than the full available time on CPU work alone. This is the same kind of queueing that produced the [earlier half-second wait](performance-burst-cpu.md#a-half-second-delay-round-by-round). The live fights vary, so the earlier worst case is not a baseline for calculating a speedup.

This follows the [armour and collision profile](https://github.com/urcades/clash/blob/perf/clash-deflection/docs/performance-deflection.md#what-is-still-expensive). **Reference** is the [existing game](performance-aftershock.md) with the locked Fold3 dependency. **Empty** avoids opening a transaction handle for every untouched table when checking for changes. **Unused** also skips copying rows to outputs that no operator consumes.

**Keep both patches opt-in.** Empty was the more consistent improvement across different combat replays. It cut median paired time by 4.8% and won 25 of 32 comparisons. A 40.6% reduction in a simple database transaction translated to a much smaller benefit in combat. Unused slowed the median moving case. Neither result justifies changing the dependency for everyone. This branch includes [the patches and staging tool](../tools/perf/fold3), measurement code and results. The normal server build is unchanged. These are local Shellshock tests and controlled simulations. Production latency and Deathmatch were not measured.

## Live Shellshock

[Full match records](performance-fold-feeds-live.csv) include every attempt. Each of the three layouts runs six triplets, one in each build order. The server has logical CPUs 0 and 1. The WebSocket clients run on CPU 3. The local Yard match fires 12 rounds at 90 ms intervals from 28.3 m away after a 1.8 s warm-up. Duel has two players. With bots adds three bots to those two players. Nearby adds a stationary armoured rifleman 2.13 m from the target, with no bots.

The clock starts at the trigger and ends when the client receives the authoritative impact result. Contact time starts later, at trajectory submission. The approximately 34 ms simulated flight leaves about 16 ms for the rest of a 50 ms response. A trigger acknowledgement alone doesn't qualify. All times are milliseconds. The first and second columns show medians of individual positions. The p95 uses nearest rank over all rounds in the stated group. Shots within a volley are correlated.

### Every complete match

| Layout | Build | Complete | Fragment hits | First | Second | Second ≤50 | Trigger p95 | Trigger ≤50 | Contact p95 | Slowest |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Duel | reference | 5/6 | 120.0 | 64.7 | 64.2 | 1/5 | 79.4 | 51/60 | 44.9 | 100.1 |
| Duel | empty | 6/6 | 120.0 | 63.4 | 42.7 | 4/6 | 63.5 | 64/72 | 28.5 | 90.6 |
| Duel | unused | 6/6 | 120.0 | 62.3 | 37.6 | 6/6 | 65.0 | 62/72 | 30.9 | 116.7 |
| With bots | reference | 6/6 | 120.0 | 51.4 | 39.1 | 5/6 | 51.9 | 66/72 | 17.5 | 113.3 |
| With bots | empty | 4/6 | 120.0 | 50.2 | 41.3 | 4/4 | 52.4 | 44/48 | 18.1 | 97.8 |
| With bots | unused | 5/6 | 120.0 | 49.2 | 37.1 | 5/5 | 50.3 | 55/60 | 15.8 | 75.3 |
| Nearby | reference | 4/6 | 217.5 | 61.9 | 247.3 | 0/4 | 256.0 | 31/48 | 221.1 | 381.6 |
| Nearby | empty | 6/6 | 215.5 | 54.4 | 175.3 | 0/6 | 174.5 | 54/72 | 139.9 | 251.6 |
| Nearby | unused | 6/6 | 242.0 | 64.5 | 159.0 | 0/6 | 259.0 | 51/72 | 224.2 | 467.1 |

Of 54 attempts, 48 produced all twelve responses. Four failed the rifle deadline, one shooter was retching and another started without the expected rifle in the benchmark inventory. The six incomplete attempts remain in the CSV and are excluded from the response tables. For a failed volley, successful replies are stored in arrival order. After the first missing round the column number can differ from the actual round. No completed match recorded a cgroup throttling event.

Nearby had **zero on-time second shots in 16 complete matches**. Its median second confirmation fell from 247.3 to 175.3 ms with Empty and 159.0 ms with Unused. These groups include different numbers of explosions. The worst wait was on Unused. In trial 5, shot two took **467.1 ms**. The server waited 428.1 ms to dispatch the contact, then needed only 3.2 ms to prepare the impact reply. Shot one's follow-up took 503.0 ms, including 336.9 ms running on a CPU and 153.0 ms runnable but waiting. The third and fourth confirmations were still late at 381.3 and 268.7 ms.

### Comparable workloads across all three builds

For the first two layouts, all three matches in a triplet must record exactly two 60-hit bursts and 120 completed and timed fragment hits. Nearby requires all three to record four bursts, with all hits accounted for, and permits different counts. The [existing workload definitions](../tools/perf/volley-summary.py) still apply. This table takes the intersection of **all three** builds. Pairwise reports may therefore show more matches. Gear and starting positions are controlled. The time of the hit changes the fragment directions, and live injuries and bot activity vary.

| Layout | Build | Triplets | Fragment hits | First | Second | Second ≤50 | Trigger p95 | Trigger ≤50 | Contact p95 | Slowest |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Duel | reference | 5 | 120.0 | 64.7 | 64.2 | 1/5 | 79.4 | 51/60 | 44.9 | 100.1 |
| Duel | empty | 5 | 120.0 | 63.5 | 46.1 | 3/5 | 63.5 | 53/60 | 28.5 | 90.6 |
| Duel | unused | 5 | 120.0 | 62.2 | 36.9 | 5/5 | 62.3 | 51/60 | 27.9 | 116.7 |
| With bots | reference | 3 | 120.0 | 56.2 | 48.9 | 2/3 | 56.2 | 33/36 | 21.0 | 60.1 |
| With bots | empty | 3 | 120.0 | 48.3 | 38.4 | 3/3 | 58.3 | 33/36 | 23.1 | 97.8 |
| With bots | unused | 3 | 120.0 | 49.2 | 37.9 | 3/3 | 49.2 | 35/36 | 14.2 | 50.1 |
| Nearby | reference | 1 | 229.0 | 65.8 | 256.0 | 0/1 | 256.0 | 7/12 | 221.1 | 256.0 |
| Nearby | empty | 1 | 277.0 | 53.3 | 176.0 | 0/1 | 176.0 | 9/12 | 141.6 | 176.0 |
| Nearby | unused | 1 | 283.0 | 90.1 | 259.0 | 0/1 | 259.0 | 8/12 | 224.2 | 259.0 |

The clearest improvement is the second shot in the five matched duels. The median fell from 64.2 to 46.1 ms with Empty and 36.9 ms with Unused. That last build confirmed all five second shots in time. Across all twelve positions, however, it still met the target on just 51 of 60 rounds, the same as Reference. Its slowest confirmation took 116.7 ms. An improvement at one point in the volley need not improve the worst stalls.

With bots, only three triplets qualified. Both candidates met the second-shot target in all three. Just one Nearby triplet had four explosions on all three builds. Even there the hit counts spanned 229 to 283. That is too little evidence to rank the builds in the hardest layout. Use the controlled seed sweeps below for comparisons with identical outcomes.

The following medians use the same matched triplets. Follow-up measures the opening handler's remaining work after its impact reply. Runnable is time waiting to run on a CPU during that work. Dispatch runs from receiving the next contact to entering its handler. Tail sums fragment commit and cleanup time across the match, which can include bot activity.

| Layout | Build | Triplets | Follow-up | CPU | Runnable | Second dispatch | Second handler | Tail |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Duel | reference | 5 | 86.0 | 63.0 | 11.5 | 28.3 | 1.8 | 16.5 |
| Duel | empty | 5 | 69.5 | 55.0 | 15.6 | 9.0 | 2.3 | 12.4 |
| Duel | unused | 5 | 62.0 | 52.3 | 9.8 | 0.4 | 1.7 | 10.4 |
| With bots | reference | 3 | 79.1 | 69.0 | 10.0 | 12.2 | 1.9 | 15.7 |
| With bots | empty | 3 | 68.9 | 61.6 | 7.9 | 0.1 | 2.2 | 11.6 |
| With bots | unused | 3 | 64.5 | 49.8 | 14.1 | 0.2 | 2.2 | 11.3 |
| Nearby | reference | 1 | 277.7 | 211.5 | 63.5 | 219.4 | 1.4 | 54.4 |
| Nearby | empty | 1 | 209.2 | 191.0 | 18.8 | 138.8 | 1.2 | 31.3 |
| Nearby | unused | 1 | 257.9 | 204.8 | 53.0 | 222.6 | 1.3 | 41.2 |

### Can scheduling alone do it?

For each complete match, add 50 ms to the actual gap between the first two triggers. Subtract the time from the first trigger to the first trajectory submission. That's the most time available to confirm shot two, even with free transport. Compare with the serving thread's CPU time for the two primary impacts plus shot one's follow-up. This deliberately ignores all other costs, including the second fire handler. Each row reports medians over matches, with differences and required cuts calculated individually first. Linux scheduler counters can lag a tick.

| Layout | Build | Matches | Available ms | Serial CPU ms | Over budget | CPU minus available ms | Minimum cut (%) |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Duel | reference | 5 | 104.2 | 98.6 | 1 | -5.6 | 0.0 |
| Duel | empty | 6 | 103.9 | 78.8 | 0 | -25.1 | 0.0 |
| Duel | unused | 6 | 104.6 | 77.8 | 0 | -27.5 | 0.0 |
| With bots | reference | 6 | 105.0 | 70.8 | 0 | -33.7 | 0.0 |
| With bots | empty | 4 | 104.9 | 74.2 | 0 | -30.3 | 0.0 |
| With bots | unused | 5 | 104.7 | 64.9 | 0 | -41.8 | 0.0 |
| Nearby | reference | 4 | 105.2 | 230.9 | 4 | 125.4 | 54.2 |
| Nearby | empty | 6 | 104.5 | 200.5 | 6 | 96.4 | 48.1 |
| Nearby | unused | 6 | 104.4 | 196.6 | 6 | 92.3 | 46.9 |

In Nearby the median minimum cut to serial CPU time is 54.2% on Reference, 48.1% on Empty and 46.9% on Unused. The two-player layouts frequently have enough spare CPU budget for scheduling improvements to matter. Nearby has no such headroom. Even if the serving thread could run continuously, it would still miss the deadline in every complete Nearby run. The second hit itself is inexpensive. In the matched duels its own handler takes about two milliseconds, but it waits behind the first hit's consequences.

An intervening explosion can incapacitate the shooter, damage the target or destroy cover. Confirming a later impact against old state would risk reporting the wrong result. Keep those changes in order. Test compiler profile-guided optimization across the whole simulation, then look at preparing geometry searches ahead of time, with an explicit check for changed pose, armour and tissue before consuming each result. Compare with the serial implementation over different fragment patterns, including moving targets. Keep the flight and the complete trigger-to-confirmation clock in the live test.

## A missing shot has a different failure mode

The clearest [rejection trace](performance-fold-feeds-rejection.txt) is **Nearby 5 on Reference**. The benchmark recorded **87.83 ms** between the first two triggers. The fresh rifle's first accepted round set the next deadline 83 ms after the first receipt. Round two failed with 42 ms remaining. That implies only **41 ms between server stamps**, about 47 ms less than the client gap. The first fire acknowledgement took 54.18 ms, of which just 0.24 ms elapsed waiting for dispatch and 4.42 ms preparing the reply. The discrepancy is consistent with delayed delivery of the first command to the reader. A complete trace is needed to tell why.

In duel 3 on Reference, the gun refused round 9438955 as 37 ms early. Its contact then failed because the projectile was never in flight. The same pair of errors appeared in Nearby trial 3, with 33 ms left on the clock. Dropping incomplete matches from timing statistics hides these failures. A player could reasonably describe either one as a shot having no effect.

- The client scheduled rounds every 90 ms. In duel 3 the 11 trigger gaps had a median of 89.4 ms and maximum of 91.9 ms. The aggregate does **not** establish the exact gap between rounds four and five.
- The server [timestamps each full frame in the reader](../game/src/session.rs#L666) and [backs out queue time](../game/src/session.rs#L1110) before [calling the weapon code](../game/src/session.rs#L2111). The [rifle](../game/src/gun.rs#L247) cycles every 83 ms. Its [deadline rule](../game/src/gun.rs#L917) accepts at most 27 ms early and carries at most 17 ms of lateness. After the fourth accepted shot the next deadline is 66–110 ms beyond its receipt stamp. If that deadline is 37 ms away at round five, the server stamps are only 29–73 ms apart, assuming no intervening reset.
- Round four's fire acknowledgement took 61.24 ms. Server dispatch and reply preparation accounted for 15.51 and 2.87 ms. That leaves about 42.86 ms outside the measured server interval. This could include time before the reader received the frame, outbound delivery and client processing. The totals cannot locate the stall. The [WebSocket already sets TCP_NODELAY](../crates/kit/src/ws.rs#L601).

The next useful measurement is a per-round timeline for both accepted and rejected requests. Record send start and end, socket backlog, reader gap, deadline relative to receipt, response enqueue time and client receipt. Match each by round ID, even after a failure. This would separate a late reader wake-up from uneven client sends. The weapon cadence, injury rules and server authority stay unchanged.

## What the game is asking Fold3 to do

Clash pins [Fold3 at 81cc070](https://github.com/flowercomputers/bog/tree/81cc0704ad7f4d69d1255e05b4145428697577b7) in [game/Cargo.toml](../game/Cargo.toml). Each fragment is a separate strike and its committed effects can change the next one. A read of derived state during a write can [run the graph](https://github.com/flowercomputers/bog/blob/81cc0704ad7f4d69d1255e05b4145428697577b7/src/schema/read.rs#L278) before [commit runs it again](https://github.com/flowercomputers/bog/blob/81cc0704ad7f4d69d1255e05b4145428697577b7/src/database.rs#L162). A graph run is therefore a different unit from a strike or a commit.

[OpDag::run](https://github.com/flowercomputers/bog/blob/81cc0704ad7f4d69d1255e05b4145428697577b7/src/dataflow/graph.rs#L727) visits the game's 68 stored sources. It asks each to supply the rows that changed in the transaction since the previous run. A feed looks up [the transaction's keyspace](https://github.com/flowercomputers/bog/blob/81cc0704ad7f4d69d1255e05b4145428697577b7/src/store/txn.rs#L940). On first access it allocates a handle for the table even if there is nothing to report. The rest of the graph already schedules operators incrementally.

For the [untimed counts](performance-fold-feeds-counts.csv), the [instrumented engine](../tools/perf/fold3/count.patch) measures how many handles appear in the transaction during the loop over the feeds. It also counts feeds with rows in the staging buffer. The [replay](../game/examples/perf-chain.rs) marks the boundary around `apply_shot` to exclude startup, seat creation and state verification. These are fixed-seed runs of the original algorithm. Each timing comparison below uses a separate release build with the counters absent.

| Scenario | Strikes | Graph runs | Feed checks | Handles opened in feed loop | Nonempty checks | Nonempty share |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Ring chain | 123 | 376 | 25,568 | 7,493 | 650 | 2.5% |
| Nearby fighter | 285 | 434 | 29,512 | 17,500 | 1,391 | 4.7% |
| Close crossfire | 489 | 826 | 56,168 | 28,890 | 2,626 | 4.7% |

A handle opened here has no prior writes. Some of those tables may later need a handle in the same transaction. These counts therefore give an upper bound on avoided allocations. Checking an empty source is cheap relative to processing a real change. The [previous profile](https://github.com/urcades/clash/blob/perf/clash-deflection/docs/performance-deflection.md#what-is-still-expensive) found a Fold3 commit in roughly one in five samples, including storage and materializing actual changes. Even eliminating the entire commit cost in that sample would leave a large gap in a four-grenade fight.

### Two isolated engine changes

1. **Empty** applies [skip-empty.patch](../tools/perf/fold3/skip-empty.patch). An ordinary table or multiset can ask for the changes on a handle that already exists. If no handle exists, check the declaration and types, then return without allocating one. The underlying hash map may still reserve capacity. An earlier read may have opened a handle. In that case keep the existing logic for out-of-order writes, cancellations and repeated graph runs. A missing handle must never discard staged rebuild input.
2. **Unused** adds [skip-unused.patch](../tools/perf/fold3/skip-unused.patch). A source with no downstream graph operator still settles its writes before the operators run. That preserves the order of memory accounting. It can skip copying changed keys and values into a buffer whose output nobody consumes. Rebuild staging, commit, persistent storage and subscriber notifications keep their existing paths. The reported scratch space retained by the graph can fall. This relies on downstream graph nodes being the only observers of the transient output buffer.

Neither experiment skips a strike, merges transactions, reduces bot updates or changes injury calculations. The [staging tool](../tools/perf/fold3/stage.py) makes a throwaway workspace and a copy of the exact dependency, refusing a different pin. The default game manifest, lockfile, Cargo cache sources and upstream repository are untouched.

## How to interpret the timing comparisons

All runs were on one Linux cloud machine. The [driver](../tools/perf/fold-feeds.py) uses every permutation of the three builds equally often. Reference is the pinned server, Empty is the first patch, and Unused is both patches. Synthetic and replay comparisons exclude a warm-up triplet. The change for each candidate is the median percentage change within matched trials. “Faster” counts individual wins against Reference. The three separate time columns are medians and need not imply the same percentage change. The two candidates are each compared with Reference. Their percentages shouldn't be added.

### Database-only writes

The [synthetic case](../tools/perf/fold3/feeds.rs) declares 68 small tables with a count and sum derived from the first four or all 68. It changes the same key on one, eight or all tables. Each [measurement](performance-fold-feeds-writes.csv) covers 1,000 commits after 50 warm-up commits and verifies the final contents and aggregate. Each row has 18 timed triplets. The cases isolate sparse and dense updates. They do not model the size or type of a Clash injury.

| Changed tables | Tables with children | Reference µs | Empty µs | Unused µs | Empty change | Faster | Unused change | Faster |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 4 | 7.82 | 4.70 | 4.39 | -40.6% | 17/18 | -45.7% | 18/18 |
| 8 | 4 | 12.32 | 9.58 | 8.36 | -22.1% | 16/18 | -30.8% | 17/18 |
| 68 | 4 | 51.62 | 52.99 | 47.55 | +2.3% | 6/18 | -10.0% | 15/18 |
| 68 | 68 | 64.66 | 64.80 | 66.55 | -0.3% | 10/18 | +2.8% | 4/18 |

For one changed table the combined patch took 4.39 µs per write versus 7.82 µs. With all tables written and no unused outputs it was slower in 14 of 18 triplets. A reduction of 3.43 µs across 400 commits would save about 1.4 ms. The large relative improvement in a sparse synthetic case says little about the total cost of a live fight.

### Fixed combat replays

[These measurements](performance-fold-feeds-fixed.csv) cover the entire simulation after the input has been admitted. Each row has 18 timed triplets using one fixed seed. Standing, stepping and turning are single rifle impacts. Bare and power each include 60 fragment hits. The last three cases include a rifle impact, several bursts and the pressure damage. Timers exclude client delivery and the projectile flight.

| Case | Reference ms | Empty ms | Unused ms | Empty change | Faster | Unused change | Faster |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| standing | 5.02 | 5.42 | 5.94 | +6.3% | 7/18 | +8.5% | 6/18 |
| stepping | 5.28 | 5.38 | 5.21 | +0.9% | 7/18 | -1.0% | 10/18 |
| turning | 8.50 | 7.94 | 8.58 | -7.7% | 15/18 | -3.4% | 12/18 |
| bare | 54.05 | 55.55 | 54.49 | +3.0% | 9/18 | -1.5% | 11/18 |
| power | 66.72 | 66.95 | 76.44 | -0.2% | 9/18 | +11.2% | 6/18 |
| chain | 100.15 | 91.20 | 89.38 | -3.3% | 11/18 | -3.9% | 10/18 |
| nearby | 188.79 | 168.69 | 185.92 | -8.6% | 12/18 | -1.2% | 10/18 |
| crossfire | 346.59 | 326.95 | 312.81 | -4.2% | 10/18 | -9.6% | 14/18 |

The larger fights improved more consistently than the individual hits. Empty reduced the nearby median by 20.1 ms. Unused reduced the close crossfire median by 33.8 ms. The original standing impact remained faster than both. The slower 60-hit power-armour case with Unused is one reason to keep the extra change separate.

### Replaying different fragment patterns

The [seed sweeps](performance-fold-feeds-varied.csv) cover two poses for 16 fragment patterns each. “Nearby” keeps the same pose. “Moving” alternates the articulated pose during fragments with the resting pose during pressure. Replays check every ordered combat log entry and selected state and event fingerprints, including on the warm-up. For each build and seed, take the median over six repetitions. Then weight each seed and pose equally. “Four” is the subset with four bursts. The fixed replays ran on CPU 0 while the seed comparisons ran on CPU 1.

| Poses | Bursts | Reference ms | Empty ms | Unused ms | Empty change | Faster | Unused change | Faster |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| nearby | All | 180.57 | 164.60 | 166.64 | -8.8% | 14/16 | -6.8% | 14/16 |
| nearby | Four | 191.00 | 177.83 | 172.18 | -9.5% | 9/10 | -8.7% | 10/10 |
| moving | All | 164.64 | 162.62 | 169.69 | -3.0% | 11/16 | +3.0% | 7/16 |
| moving | Four | 166.06 | 163.93 | 171.69 | -2.2% | 9/14 | +3.0% | 6/14 |
| both | All | 168.01 | 162.62 | 168.30 | -4.8% | 25/32 | -2.7% | 21/32 |
| both | Four | 178.41 | 172.08 | 171.69 | -3.7% | 18/24 | -2.3% | 16/24 |

The **Empty** patch reduced elapsed time on 25/32 seed and pose combinations and improved thread CPU time on 25/32. The median paired reductions were 4.8% elapsed and 5.3% CPU. **Unused** improved elapsed time in 21/32, including only 7/16 moving cases. The median moving case rose by 3.0% in the paired comparison. This is weaker evidence for the extra change. Across all 192 timed triplets each build produced 49,182 identical ordered blow entries. The fixed seeds are deliberately difficult cases and are not independent live matches.

### Where the time went

A [separate run with the existing stage timers](performance-fold-feeds-stages.csv) compared each candidate with Reference seven times for each scenario. All times are median milliseconds. The first four columns of times sum the measured work across fragment strikes within a replay. The [tail](../game/src/benchstat.rs) includes commit, hooks and cleanup. The full simulation also includes the original shot, explosions and pressure. Timings here were on CPU 1 during unrelated functional tests on CPUs 2 and 3. Reference was measured again for each candidate. The other timing runs excluded builds, tests and profiling.

| Case | Patch | Setup | Contact | Damage | Tail | Full simulation | Shorter tail |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| chain | empty | 8.56 → 8.63 | 13.53 → 12.57 | 32.49 → 31.37 | 6.64 → 5.69 | 80.57 → 77.17 | 7/7 |
| chain | unused | 8.82 → 8.53 | 13.16 → 13.03 | 34.50 → 32.82 | 6.66 → 5.79 | 82.73 → 79.05 | 7/7 |
| nearby | empty | 21.00 → 21.60 | 30.46 → 28.25 | 36.31 → 34.21 | 19.69 → 14.94 | 163.25 → 153.00 | 7/7 |
| nearby | unused | 22.22 → 22.70 | 29.03 → 29.86 | 36.11 → 35.70 | 20.86 → 16.15 | 169.52 → 163.03 | 6/7 |
| crossfire | empty | 33.34 → 39.28 | 52.35 → 57.68 | 131.43 → 147.00 | 35.56 → 31.70 | 311.16 → 333.79 | 5/7 |
| crossfire | unused | 36.76 → 39.01 | 55.07 → 53.85 | 144.03 → 143.33 | 38.17 → 31.42 | 327.62 → 318.60 | 7/7 |

The tail improved in 39/42 pairs. In the nearby case the median fell by 4.75 ms with Empty and 4.71 ms with Unused. Both patches can affect mid-strike graph runs as well, so their effect need not be confined to the tail. The higher crossfire time with Empty despite a shorter tail illustrates why the stage timer alone cannot establish the gameplay result.

To repeat this diagnostic, run the following from the shell used in the reproduction section. The command compares the reference and each candidate in alternating order.

```bash
for flag in '' --nearby --crossfire; do
  for bin in "${bins[@]:1}"; do
    CLASH_STATS=1 CLASH_REPLAY_SESSION=1 CLASH_REPLAY_SCHED=1 taskset -c 1 \
      node tools/perf/fragments.mjs "${bins[0]}/perf-chain" "$bin/perf-chain" 7 $flag
  done
done
```

## Correctness and scope

- Both engine variants passed all selected Fold3 tests. Empty passed 92 library and 21 integration tests. Unused passed 94 library and 21 integration tests. New coverage includes a multiset, repeated graph runs in one transaction, out-of-order cancellation, staged rows during rebuilds, transaction rejection, undeclared and mistyped handles, memory accounting, subscriber delivery and recovery from disk.
- The Empty workspace also passed the locked game check and 338 selected Clash tests, including schema reopen, rollback and a separately run timing-sensitive heat test. I used the shared release replays, live servers and engine tests for Unused. The full Clash workspace suite was not run. The [known kill-credit assertion](performance-aftershock.md#verification) was outside the selection.
- Both candidate release binaries embedded the same client WebAssembly and scripts. Four 16-seed suites matched all 16,952 combat log entries in order and the selected final state and strike fingerprints on each build. They cover the Ring, crossfire and two nearby poses. This checks the simulated outcomes for these cases. It cannot prove every possible interaction is identical.
- Thirteen Python tests passed. These cover replay parsing, the CPU budget, the counted interval, balanced execution order, missing traces, invalid match retention and the source pin. The existing two-build summary for the [earlier experiment](https://github.com/urcades/clash/blob/perf/clash-deflection/docs/performance-deflection.md) was unchanged when run without the new build selector.

## Reproduce

Use the Clash checkout with the current client files, Python 3.11 or later, GNU patch and an already fetched Cargo cache. I used Rust 1.93.1, Python 3.12 and Node 24 on Linux. Run from the repository root. The reference here can be rebuilt from this branch. For my runs I reused the release server and library built at 547af1e. The game sources, browser assets, crates and dependency lock match [99a28ba](https://github.com/urcades/clash/commit/99a28ba). All three libraries used the same current replay source. A local path dependency can change Rust code generation relative to a Git dependency. The staging script also offers an unmodified `control` for testing that variation.

```bash
set -eu
work=$(mktemp -d)
for variant in count skip-empty skip-unused; do
  python3 tools/perf/fold3/stage.py "$variant" "$work/$variant"
done

# Counts use a separate binary, never a timed build.
(cd "$work/count/project" && CARGO_PROFILE_DEV_DEBUG=0 CARGO_INCREMENTAL=0 \
  cargo build --locked --offline -p duel --example perf-chain)
for name in chain nearby crossfire; do
  flags=()
  if [ "$name" != chain ]; then flags=("--$name"); fi
  CLASH_REPLAY_SESSION=1 CLASH_REPLAY_FEEDS=1 \
    "$work/count/project/target/debug/examples/perf-chain" "${flags[@]}" 1 \
    >"$work/$name.log" 2>"$work/$name-counts.log"
done
python3 tools/perf/fold3/count.py "$work"/{chain,nearby,crossfire}-counts.log

cargo build --release --locked --offline -p duel --bin duel --lib --example perf-seed
for variant in skip-empty skip-unused; do
  (cd "$work/$variant/project" && cargo build --release --locked --offline -p duel --bin duel --lib)
done
for variant in reference skip-empty skip-unused; do
  dir="$work/$variant/project/target/release"
  if [ "$variant" = reference ]; then dir="$PWD/target/release"; fi
  dest="$work/bin-$variant"
  mkdir "$dest"
  cp "$dir/duel" "$dest/duel"
  for kind in primary fragments chain; do
    rustc --edition=2024 -O -L dependency="$dir/deps" --extern "duel=$dir/libduel.rlib" \
      "game/examples/perf-$kind.rs" -o "$dest/perf-$kind"
  done
  libs=("$dir"/deps/libfold3-*.rlib)
  test "${#libs[@]}" = 1
  rustc --edition=2024 -O -L dependency="$dir/deps" --extern "fold3=${libs[0]}" \
    tools/perf/fold3/feeds.rs -o "$dest/feeds"
done
bins=("$work"/bin-{reference,skip-empty,skip-unused})
for flags in '--sweep' '--crossfire --sweep' '--nearby --sweep' '--nearby --posed-sweep'; do
  for bin in "${bins[@]}"; do
    "$bin/perf-chain" $flags | grep -E '^(seed=|blow: )' >"$bin/events"
    diff -q "${bins[0]}/events" "$bin/events"
  done
done
driver=tools/perf/fold-feeds.py
taskset -c 0 python3 "$driver" writes "${bins[@]}" --repeats 18 >"$work/writes.csv"
taskset -c 1 python3 "$driver" varied "${bins[@]}" --repeats 6 >"$work/varied.csv" &
varied=$!
taskset -c 0 python3 "$driver" fixed "${bins[@]}" --repeats 18 >"$work/fixed.csv"
wait "$varied"
WARMUP_MS=1800 PORT=19856 SERVER_CPU=0,1 CLIENT_CPU=3 taskset -c 3 python3 "$driver" \
  live "${bins[@]}" --seed target/release/examples/perf-seed --repeats 6 >"$work/live.csv"
python3 tools/perf/volley-summary.py "$work/live.csv" --builds reference empty unused --budget
python3 tools/perf/volley-summary.py "$work/live.csv" --builds reference empty unused --paired --budget
for build in empty unused; do
  python3 tools/perf/volley-summary.py "$work/live.csv" --builds reference "$build" --budget
  python3 tools/perf/volley-summary.py "$work/live.csv" --builds reference "$build" --budget --paired
done
python3 -B -m unittest discover -s tools/perf
```

For the separate Fold3 tests, use each staged `engine` directory. The original engine lock referenced uncached crate versions here. I regenerated only the scratch engine lock with `cargo generate-lockfile --offline` and verified the selected registry dependencies against Clash's lockfile. Run `cargo test --locked --offline --lib --test derive --test ledger --test search --test shop --test sources` there. The crash harness was excluded. The staged **game** builds retain all locked versions. The staging tool removes only the two Git source lines replaced by local engine paths.
